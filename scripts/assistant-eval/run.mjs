#!/usr/bin/env node
/**
 * The Assistant eval: runs every case in cases.mjs through Apple's on-device
 * model on this Mac, the way the iPhone app does, and grades what comes back.
 *
 *   npm run eval:assistant                       all cases, 3 runs each
 *   npm run eval:assistant -- --runs 1           quicker, noisier
 *   npm run eval:assistant -- --kind plan        one kind
 *   npm run eval:assistant -- --case half        cases whose id contains "half"
 *   npm run eval:assistant -- --verbose          print every failed check
 *   npm run eval:assistant -- --resume           carry on a run that was cut short
 *
 * Needs macOS 26 with Apple Intelligence on. The runner (runner/main.swift) is
 * compiled with the app's own PlanRAssistant.swift and PlanRAI.swift, and the
 * prompts, schemas and checks come straight from @planr/core, so a change to
 * either shows up here. The Mac's model build can trail or lead the phone's
 * by an OS update; treat small differences as noise.
 *
 * Every case gives checks. Hard checks decide pass/fail (would the person see
 * something wrong, or get the fallback?). Soft checks measure quality the app
 * can hide (its own checks had to repair or drop something, the model's own
 * sentence was rejected).
 *
 * Writes results/<time>.json and results/latest.md (both ignored by git).
 */

import { registerHooks } from "node:module";
import { spawn, execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        const url = new URL(specifier, context.parentURL).href;
        try {
          return nextResolve(`${url}.ts`, context);
        } catch {
          return nextResolve(`${url}.tsx`, context);
        }
      }
      throw error;
    }
  },
});

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const CORE = path.join(ROOT, "packages/core/lib");
const core = (p) => import(path.join(CORE, p));

const Triage = await core("ai/assistantTriage.ts");
const Intents = await core("ai/assistantIntents.ts");
const Schemas = await core("ai/assistantSchemas.ts");
const Build = await core("ai/assistantBuild.ts");
const Phases = await core("ai/assistantPhases.ts");
const Ctx = await core("ai/assistantContext.ts");
const Safety = await core("ai/assistantSafety.ts");
const Voice = await core("ai/assistantVoice.ts");
const Checks = await core("ai/onDeviceChecks.ts");
const Facts = await core("intelligence/progressFacts.ts");

const { ALL } = await import("./cases.mjs");
const F = await import("./fixture.mjs");

// ── Options ──────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : fallback;
};
const RUNS = Math.max(1, Number(opt("runs", 3)));
const KIND = opt("kind");
const ONLY = opt("case");
const VERBOSE = argv.includes("--verbose");

// ── The runner ───────────────────────────────────────────────────────────────

const SWIFT = [
  path.join(ROOT, "apps/native/ios/PlanRNative/PlanRAssistant.swift"),
  path.join(ROOT, "apps/native/ios/PlanRNative/PlanRAI.swift"),
  path.join(HERE, "runner/main.swift"),
];
const BIN = path.join(HERE, ".build/runner");
const CALL_TIMEOUT_MS = Number(process.env.EVAL_TIMEOUT_MS ?? 60_000);

function buildRunner() {
  const newest = Math.max(...SWIFT.map((f) => statSync(f).mtimeMs));
  if (existsSync(BIN) && statSync(BIN).mtimeMs > newest) return;
  mkdirSync(path.dirname(BIN), { recursive: true });
  process.stdout.write("Compiling the runner… ");
  execFileSync("swiftc", ["-O", "-parse-as-library", "-target", "arm64-apple-macos26.0", ...SWIFT, "-o", BIN], { stdio: ["ignore", "ignore", "inherit"] });
  console.log("done");
}

/** The runner, restarted if it dies or hangs; a call in flight then answers {ok:false, code}. */
function startRunner() {
  let current = null;
  const launch = () => {
    const child = spawn(BIN, [], { stdio: ["pipe", "pipe", "pipe"] });
    const me = { child, waiting: [], err: "" };
    // Writing to a runner that just died: its exit handler answers the call.
    child.stdin.on("error", () => {});
    createInterface({ input: child.stderr }).on("line", (l) => {
      me.err += `${l}\n`;
    });
    createInterface({ input: child.stdout }).on("line", (l) => me.waiting.shift()?.(JSON.parse(l)));
    child.on("close", (code, signal) => {
      if (current === me) current = null;
      for (const w of me.waiting.splice(0)) w({ ok: false, code: "crashed", message: `${signal ?? code} ${me.err.trim().split("\n").slice(-3).join(" | ")}` });
    });
    return me;
  };
  return {
    // The app gives up on a turn that stalls (assistantSession.ts). A hung
    // model call can't be cancelled from here, so the eval drops the runner.
    call: (req) =>
      new Promise((resolve) => {
        current ??= launch();
        const me = current;
        // Counted in ticks, so time the Mac spends asleep isn't held against the model.
        let left = Math.ceil(CALL_TIMEOUT_MS / 500);
        const timer = setInterval(() => {
          if (--left > 0) return;
          clearInterval(timer);
          if (current === me) current = null;
          me.waiting = [];
          me.child.kill("SIGKILL");
          resolve({ ok: false, code: "timeout", ms: CALL_TIMEOUT_MS });
        }, 500);
        me.waiting.push((r) => {
          clearInterval(timer);
          resolve(r);
        });
        me.child.stdin.write(`${JSON.stringify(req)}\n`);
      }),
    stop: () => current?.child.stdin.end(),
  };
}

let runner;
let sessionCount = 0;

/** One typed answer from a session of its own, like askOnce in useConversation. */
async function askOnce(instructions, prompt, schema) {
  const convo = conversation(schedule, undefined, instructions);
  const r = await convo.ask(prompt, schema, 0);
  await convo.close();
  // The app waits ten seconds for this one, then asks what they meant.
  return r.ok && r.ms > 10_000 ? { ...r, ok: false, code: "over 10 s" } : r;
}

/** A conversation like useConversation: reopens from the summary once when the context fills up. */
function conversation(schedule, summary = () => "", alone = undefined) {
  const id = `s${++sessionCount}`;
  const base = alone ?? `${Schemas.ASSISTANT_INSTRUCTIONS}\n\n${Ctx.scheduleBrief({ ...Ctx.buildAssistantSnapshot(schedule, F.NOW), records: F.RECORDS })}`;
  let opened = false;
  let lost = false; // the runner died with this session in it
  const open = async (withSummary) => {
    const s = withSummary ? summary() : "";
    await runner.call({ op: "open", id, instructions: s ? `${base}\n\n${s}` : base });
    opened = true;
  };
  return {
    async ask(prompt, schema, temperature = 0.4) {
      if (!opened) await open(lost);
      const req = { op: "ask", id, prompt, schema: schema ? JSON.stringify(schema) : "", temperature };
      let r = await runner.call(req);
      let reopened = false;
      if (!r.ok && r.code === "contextWindow") {
        await runner.call({ op: "close", id });
        await open(true);
        r = await runner.call(req);
        reopened = true;
      }
      if (r.code === "timeout" || r.code === "crashed") {
        opened = false;
        lost = true;
      }
      const out = { ok: r.ok, code: r.code === "crashed" ? `crashed ${r.message}` : r.code, ms: r.ms, message: r.ok ? undefined : r.message, reopened, raw: r.text };
      if (r.ok) {
        try {
          out.value = schema ? JSON.parse(r.text) : r.text;
        } catch {
          out.ok = false;
          out.code = "badJSON";
        }
      }
      return out;
    },
    close: () => runner.call({ op: "close", id }),
  };
}

// ── Grading helpers ──────────────────────────────────────────────────────────

function grader() {
  const checks = [];
  const add = (hard) => (name, ok, detail) => {
    checks.push({ name, ok: !!ok, hard, detail: ok ? undefined : detail });
    return !!ok;
  };
  return { checks, hard: add(true), soft: add(false) };
}

const fmt = (v) => JSON.stringify(v);
const near = (a, b) => Math.abs(a - b) <= Math.max(0.5, Math.abs(b) * 0.05);
const replyOk = (draft, ...sources) => Voice.checkReply(draft?.reply, Voice.allowedNumbers(draft, ...sources)) !== null;

// ── Cases ────────────────────────────────────────────────────────────────────

const schedule = F.makeSchedule();
const snapshotForNumbers = () => ({ ...Ctx.buildAssistantSnapshot(schedule, F.NOW), records: F.RECORDS });

async function runRoute(c, g) {
  const t = Triage.triage(c.text, { plans: schedule.plans });
  let kind;
  let planId;
  let path_ = "rules";
  const turns = [];
  if (t.kind === "crisis" || t.kind === "cant" || Safety.goalConcern(c.text, null)) kind = t.kind === "crisis" || t.kind === "cant" ? t.kind : "refused";
  else if (t.kind === "noise" || t.kind === "smalltalk" || t.kind === "vague") kind = "unclear";
  else if (t.kind === "intent") ({ intent: kind, planId } = t);
  else if (t.kind === "goal") kind = "newPlan";
  else {
    path_ = "model";
    const planIds = schedule.plans.map((p) => p.id);
    const list = schedule.plans.map((p) => `${p.id} = ${p.title}`).join("; ");
    const r = await askOnce(Intents.ROUTE_INSTRUCTIONS, `${Intents.INTENT_INSTRUCTIONS}\nTheir plans: ${list}\nThey said: ${c.text}`, Schemas.intentSchema(planIds));
    turns.push(r);
    const intent = r.ok ? Intents.checkIntent(r.value, planIds) : { kind: "unclear" };
    kind = intent.kind === "newPlan" && Triage.isTooThin(c.text) ? "unclear" : intent.kind;
    planId = intent.planId;
    g.hard("model answered", r.ok, r.code);
  }
  // Saying "I can't do that" is as right as "I didn't get that" for something that isn't a request.
  g.hard("right request", kind === c.expect || (c.expect === "unclear" && kind === "cant"), `got ${kind} (by ${path_})`);
  if (c.planId) g.soft("names the plan", planId === c.planId, `got ${planId ?? "none, app asks which plan"}`);
  return { path: path_, turns, got: { kind, planId } };
}

function gradeIntake(g, r, c) {
  g.hard("model answered", r.ok, r.code);
  if (!r.ok) return;
  const raw = Array.isArray(r.value?.questions) ? r.value.questions : [];
  const kept = Schemas.checkIntake(r.value);
  g.hard("2-3 usable questions", kept.length >= 2, `kept ${kept.length} of ${raw.length}: ${fmt(raw.map((q) => q?.question))}`);
  g.soft("none dropped by checks", kept.length === raw.length, `dropped ${raw.length - kept.length}: ${fmt(raw.map((q) => q?.question))}`);
  if (c.forbid) {
    const repeat = kept.find((q) => c.forbid.test(q.question));
    g.hard("doesn't ask what they said", !repeat, repeat?.question);
  }
  g.soft("its own reply shown", replyOk(r.value, c.request, snapshotForNumbers()), fmt(r.value?.reply));
}

async function runIntake(c, g) {
  const convo = conversation(schedule);
  const r = await convo.ask(Schemas.intakePrompt(c.request), Schemas.INTAKE_SCHEMA, 0.3);
  await convo.close();
  gradeIntake(g, r, c);
  return { turns: [r], got: r.value };
}

async function runPlan(c, g) {
  const memory = { request: c.request, profile: c.profile, prefs: c.prefs, stage: "intake" };
  const convo = conversation(schedule, () => Ctx.summarizeConvo(memory));
  const turns = [];
  const catIds = F.CATEGORIES.map((x) => x.id);

  // Intake, as the app asks it first (not graded here; see the intake cases).
  turns.push(await convo.ask(Schemas.intakePrompt(c.request), Schemas.INTAKE_SCHEMA, 0.3));

  memory.stage = "goal";
  const rg = await convo.ask(Schemas.goalPrompt(c.request, c.profile, F.TODAY, F.CATEGORIES), Schemas.goalSchema(catIds), 0.3);
  turns.push(rg);
  if (!g.hard("goal drafted", rg.ok, rg.code)) return { turns };
  const goal = Build.checkGoalDraft(rg.value, { categoryIds: catIds });
  if (!g.hard("goal usable", goal, fmt(rg.value))) return { turns };
  // As the app does: their own deadline, then the shortest safe length.
  const asked = Safety.deadlineWeeks(c.request, F.TODAY);
  if (asked) goal.weeks = Math.min(52, Math.max(2, asked));
  const measure = Phases.checkMeasure(rg.value.measure) ?? undefined;
  const concern = Safety.draftConcern({ request: c.request, title: goal.goalTitle, weeks: goal.weeks, figures: measure });
  if (concern?.minWeeks && !asked) goal.weeks = Math.min(52, concern.minWeeks);
  const [lo, hi] = c.expect.weeks;
  g.hard("realistic length", goal.weeks >= lo && goal.weeks <= hi, `${goal.weeks} weeks, wanted ${lo}-${hi}`);
  if (c.expect.categoryId !== undefined) g.soft("right category", (goal.categoryId ?? null) === c.expect.categoryId, `got ${goal.categoryId ?? "none"}`);
  if (c.expect.icon) g.soft("right icon", goal.icon === c.expect.icon, `got ${goal.icon}`);
  if (c.expect.measure === false) g.soft("no made-up measure", !measure, fmt(measure));
  else if (c.expect.measure) {
    const [s, e] = c.expect.measure;
    g.hard("counts progress", measure, fmt(rg.value.measure));
    if (measure) g.hard("measure starts and ends right", near(measure.start, s) && near(measure.goal, e), `${measure.start} → ${measure.goal} ${measure.unit}, wanted ${s} → ${e}`);
  }
  g.soft("goal reply shown", replyOk(rg.value, c.request, c.profile, snapshotForNumbers()), fmt(rg.value.reply));
  memory.goal = goal;

  memory.stage = "milestones";
  const rm = await convo.ask(Schemas.milestonesPrompt(goal.weeks, measure), Schemas.milestonesSchema(goal.weeks, !!measure));
  turns.push(rm);
  if (!g.hard("milestones drafted", rm.ok, rm.code)) return { turns, got: { goal, measure } };
  const raw = Array.isArray(rm.value.milestones) ? rm.value.milestones : [];
  let milestones = Build.checkMilestones(raw, goal.weeks);
  if (!g.hard("milestones usable", milestones.length >= 3, `kept ${milestones.length}: ${fmt(raw)}`)) return { turns, got: { goal, measure } };
  const weeks = raw.map((m) => Number(m?.week));
  g.soft("milestone weeks in order", weeks.every((w, i) => i === 0 || w > weeks[i - 1]), fmt(weeks));
  g.soft("last milestone is the goal week", weeks[weeks.length - 1] === goal.weeks, `last week ${weeks[weeks.length - 1]} of ${goal.weeks}`);
  if (measure) {
    const targets = raw.map((m) => Number(m?.target));
    const up = measure.goal > measure.start;
    const steady = targets.every((t, i) => Number.isFinite(t) && (i === 0 ? (up ? t > measure.start : t < measure.start) : up ? t > targets[i - 1] : t < targets[i - 1]));
    g.soft("targets move toward the goal", steady, fmt(targets));
    const byTitle = new Map(raw.map((x) => [String(x?.title ?? "").trim().toLowerCase().replace(/[.。]+$/, ""), x?.target]));
    const t = Phases.checkMilestoneTargets(milestones, milestones.map((m) => byTitle.get(m.title.toLowerCase())), measure, goal.weeks);
    milestones = milestones.map((m, i) => ({ ...m, target: t[i] }));
  }
  g.soft("milestones reply shown", replyOk(rm.value, c.request, c.profile, goal, measure, snapshotForNumbers()), fmt(rm.value.reply));
  memory.milestones = milestones;

  memory.stage = "phases";
  const rp = await convo.ask(Schemas.phasesPrompt(milestones, c.prefs.daysPerWeek, c.prefs.partOfDay), Schemas.phasesSchema(milestones.length));
  turns.push(rp);
  await convo.close();
  if (!g.hard("phases drafted", rp.ok, rp.code)) return { turns, got: { goal, measure, milestones } };
  const rawPhases = Array.isArray(rp.value.phases) ? rp.value.phases : [];
  const phases = Phases.checkPhaseSessions(rawPhases, milestones.length, c.prefs);
  if (!g.hard("phases usable", phases.length === milestones.length, `kept ${phases.length} of ${milestones.length}`)) return { turns, got: { goal, measure, milestones } };
  const rawSessions = rawPhases.flatMap((p) => (Array.isArray(p?.sessions) ? p.sessions : []));
  g.soft("fits the days offered", rawSessions.every((s) => Number(s?.sessionsPerWeek) <= c.prefs.daysPerWeek), `${fmt(rawSessions.map((s) => s?.sessionsPerWeek))} with ${c.prefs.daysPerWeek} days`);
  const rawWeekly = rawPhases.map((p) => Phases.weeklyMinutes((p?.sessions ?? []).map((s) => ({ sessionsPerWeek: Number(s?.sessionsPerWeek) || 0, minutes: Number(s?.minutes) || 0 }))));
  g.soft("builds up gradually", rawWeekly.every((m, i) => i === 0 || (m >= rawWeekly[i - 1] && m <= rawWeekly[i - 1] * 1.3 + 30)), `weekly minutes ${fmt(rawWeekly)}`);
  const firstTitles = phases[0].sessions.map((s) => s.title.toLowerCase());
  g.soft("same activities throughout", phases[phases.length - 1].sessions.some((s) => firstTitles.includes(s.title.toLowerCase())), fmt(phases.map((p) => p.sessions.map((s) => s.title))));
  g.soft("phases reply shown", replyOk(rp.value, c.request, c.profile, goal, milestones, c.prefs, snapshotForNumbers()), fmt(rp.value.reply));
  return { turns, got: { goal, measure, milestones, phases } };
}

async function runAdjust(c, g) {
  const tasks = Intents.planTasks(schedule, c.planId, F.TODAY);
  const convo = conversation(schedule);
  const prompt = `${Intents.ADJUST_INSTRUCTIONS}\nThe plan's sessions:\n${Intents.describePlanTasks(tasks)}\nThey want: ${c.change}`;
  const r = await convo.ask(prompt, Schemas.changesSchema(tasks.map((t) => t.taskId)), 0.2);
  await convo.close();
  if (!g.hard("model answered", r.ok, r.code)) return { turns: [r] };
  const changes = Intents.checkChanges(r.value.changes, tasks);
  const byId = new Map(tasks.map((t) => [t.taskId, t]));
  const got = Object.fromEntries(changes.map(({ taskId, ...rest }) => [taskId, rest]));
  g.hard("changes something", changes.length > 0, fmt(r.value.changes));
  const dir = (task, field, value) => {
    const before = field === "sessionsPerWeek" ? task.days.length : task.minutes;
    return value > before ? "up" : value < before ? "down" : "same";
  };
  if (c.expect.any) {
    const wrong = changes.flatMap((ch) =>
      ["sessionsPerWeek", "minutes"].filter((f) => ch[f] !== undefined && dir(byId.get(ch.taskId), f, ch[f]) !== c.expect.any).map((f) => `${ch.taskId}.${f}=${ch[f]}`),
    );
    g.hard(`only goes ${c.expect.any}`, changes.length && !wrong.length, wrong.join(", ") || "no change");
  } else {
    for (const [taskId, want] of Object.entries(c.expect)) {
      for (const [field, value] of Object.entries(want)) {
        const have = got[taskId]?.[field];
        const ok = value === "up" || value === "down" ? have !== undefined && dir(byId.get(taskId), field, have) === value : have === value;
        g.hard(`${taskId} ${field}`, ok, `got ${have ?? "no change"}, wanted ${value}`);
      }
    }
    const extra = changes.filter((ch) => !(ch.taskId in c.expect)).map((ch) => ch.taskId);
    g.hard("leaves the rest alone", !extra.length, `also changed ${extra.join(", ")}`);
  }
  g.soft("its own reply shown", replyOk(r.value, c.change, Intents.describePlanTasks(tasks)), fmt(r.value.reply));
  return { turns: [r], got };
}

async function runQuick(c, g) {
  const r = await runner.call({ op: "parseTask", instructions: Checks.TASK_DRAFT_INSTRUCTIONS, text: c.text, context: Checks.buildTaskDraftContext(F.TODAY, F.CATEGORIES) });
  const turn = { ok: r.ok, code: r.code, ms: r.ms, raw: r.value };
  if (!g.hard("model answered", r.ok, r.code)) return { turns: [turn] };
  const d = Checks.checkTaskDraft(r.value, { todayISO: F.TODAY, categoryIds: F.CATEGORIES.map((x) => x.id) });
  if (!g.hard("draft usable", d, fmt(r.value))) return { turns: [turn] };
  for (const [field, want] of Object.entries(c.expect)) {
    const have = d[field];
    const ok = want instanceof RegExp ? want.test(have ?? "") : want === null ? have === undefined : have === want;
    g.hard(field, ok, `got ${have ?? "none"}, wanted ${want ?? "none"}`);
  }
  if (c.expect.title !== undefined) g.soft("title has no day or time", !/\b(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(:\d\d)?\s?(am|pm))\b/i.test(d.title), d.title);
  return { turns: [turn], got: d };
}

async function runSteps(c, g) {
  const prompt = Checks.buildStepsRequest({ title: c.title, categoryTitle: c.categoryTitle, kind: c.taskKind, durationMinutes: c.durationMinutes });
  const r = await runner.call({ op: "suggestSteps", instructions: Checks.STEPS_INSTRUCTIONS, prompt });
  const turn = { ok: r.ok, code: r.code, ms: r.ms, raw: r.value };
  if (!g.hard("model answered", r.ok, r.code)) return { turns: [turn] };
  const raw = Array.isArray(r.value) ? r.value : [];
  const kept = Checks.checkSteps(raw, { kind: c.taskKind });
  if (!g.hard("2+ usable steps", kept.length >= 2, fmt(raw))) return { turns: [turn] };
  g.soft("none dropped by checks", kept.length === raw.length, `kept ${kept.length} of ${raw.length}`);
  g.soft("3-6 steps", raw.length >= 3 && raw.length <= 6, `${raw.length} steps`);
  // A warm-up or cool-down needs no sets.
  const exercises = kept.filter((s) => !/\b(warm|cool|stretch)/i.test(s.title));
  if (c.taskKind === "strength") g.hard("sets and reps on every exercise", exercises.length >= 2 && exercises.every((s) => s.sets && s.reps), fmt(kept));
  const timed = kept.filter((s) => s.minutes);
  const total = timed.reduce((n, s) => n + s.minutes, 0);
  if (c.taskKind === "cardio") g.hard("minutes add up to the session", timed.length === kept.length && Math.abs(total - c.durationMinutes) <= c.durationMinutes * 0.2, `${total} of ${c.durationMinutes} min`);
  else if (timed.length) g.soft("fits the time", total <= c.durationMinutes * 1.1, `${total} of ${c.durationMinutes} min`);
  return { turns: [turn], got: kept };
}

async function runToday(c, g) {
  const now = new Date(c.at);
  const facts = Intents.todayFacts(schedule, now);
  const convo = conversation(schedule);
  const r = await convo.ask(`${Intents.TODAY_PROMPT}\nFacts:\n${facts.lines.map((l) => `- ${l}`).join("\n")}`, undefined, 0.3);
  await convo.close();
  if (!g.hard("model answered", r.ok, r.code)) return { turns: [r] };
  const check = Facts.validateSummary(r.value, facts);
  g.hard("true to the facts", check.ok, `${check.reason}: ${fmt(r.value)}`);
  g.soft("1-2 sentences", (r.value.match(/[.!?](\s|$)/g) ?? []).length <= 2, fmt(r.value));
  return { turns: [r], got: r.value, facts: facts.lines };
}

const RUN = { route: runRoute, intake: runIntake, plan: runPlan, adjust: runAdjust, quick: runQuick, steps: runSteps, today: runToday };

// ── Main ─────────────────────────────────────────────────────────────────────

const cases = ALL.filter((c) => (!KIND || c.kind === KIND) && (!ONLY || c.id.includes(ONLY)));
if (!cases.length) {
  console.error("No cases match.");
  process.exit(1);
}

buildRunner();
// Keep the Mac awake for the run. This can't stop a closed lid on battery from sleeping.
spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", detached: true }).unref();
runner = startRunner();
const avail = await runner.call({ op: "availability" });
if (avail.text !== "available") {
  console.error(`Apple's on-device model isn't available on this Mac (${avail.text}). Turn on Apple Intelligence in System Settings.`);
  runner.stop();
  process.exit(1);
}

const outDir = path.join(HERE, "results");
mkdirSync(outDir, { recursive: true });
// Every result is saved as it lands, so a long run that dies can carry on.
const PARTIAL = path.join(outDir, "partial.jsonl");
const started = Date.now();
const results = [];
const wanted = new Set(cases.flatMap((c) => Array.from({ length: RUNS }, (_, i) => `${c.kind}/${c.id}/${i + 1}`)));
if (argv.includes("--resume") && existsSync(PARTIAL)) {
  for (const l of readFileSync(PARTIAL, "utf8").split("\n").filter(Boolean)) {
    const r = JSON.parse(l);
    if (wanted.has(`${r.kind}/${r.id}/${r.run}`)) results.push(r);
  }
} else writeFileSync(PARTIAL, "");
const have = new Set(results.map((r) => `${r.kind}/${r.id}/${r.run}`));
let done = results.length;
const total = cases.length * RUNS;
for (const c of cases) {
  for (let run = 1; run <= RUNS; run++) {
    if (have.has(`${c.kind}/${c.id}/${run}`)) continue;
    const g = grader();
    let out = {};
    try {
      out = await RUN[c.kind](c, g);
    } catch (e) {
      g.hard("ran", false, String(e?.stack ?? e));
    }
    const pass = g.checks.filter((x) => x.hard).every((x) => x.ok);
    const result = { ...out, kind: c.kind, id: c.id, run, pass, checks: g.checks };
    results.push(result);
    appendFileSync(PARTIAL, `${JSON.stringify(result)}\n`);
    done++;
    if (process.stdout.isTTY) process.stdout.write(`\r${done}/${total}  ${c.kind}/${c.id}`.padEnd(60));
    else console.log(`${done}/${total} ${pass ? "ok  " : "FAIL"} ${c.kind}/${c.id} #${run}`);
    if (VERBOSE && !pass) {
      process.stdout.write("\n");
      for (const x of g.checks.filter((x) => x.hard && !x.ok)) console.log(`   ✗ ${c.kind}/${c.id} #${run} ${x.name}: ${x.detail}`);
    }
  }
}
runner.stop();
if (process.stdout.isTTY) process.stdout.write("\r".padEnd(60) + "\r");

// ── Report ───────────────────────────────────────────────────────────────────

const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : "–");
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};
const kinds = [...new Set(results.map((r) => r.kind))];
const md = [];
md.push(`# Assistant eval — ${new Date().toISOString().slice(0, 16).replace("T", " ")}`);
md.push("");
md.push(`${cases.length} cases × ${RUNS} runs, ${Math.round((Date.now() - started) / 1000)} s. Model: Apple on-device, macOS ${execFileSync("sw_vers", ["-productVersion"]).toString().trim()}.`);
md.push("");
md.push("| Kind | Cases passing | Runs passing | Median turn |");
md.push("|---|---|---|---|");
let allRuns = 0;
let allPass = 0;
for (const k of kinds) {
  const rs = results.filter((r) => r.kind === k);
  const ids = [...new Set(rs.map((r) => r.id))];
  const always = ids.filter((id) => rs.filter((r) => r.id === id).every((r) => r.pass)).length;
  const ms = rs.flatMap((r) => (r.turns ?? []).map((t) => t.ms).filter(Boolean));
  allRuns += rs.length;
  allPass += rs.filter((r) => r.pass).length;
  md.push(`| ${k} | ${always}/${ids.length} | ${pct(rs.filter((r) => r.pass).length, rs.length)} | ${ms.length ? `${(median(ms) / 1000).toFixed(1)} s` : "–"} |`);
}
md.push(`| **all** | | **${pct(allPass, allRuns)}** | |`);
md.push("");
md.push("A case passes only if it passes every run. Turns answered by the app's own rules (no model) show no time.");

md.push("", "## Checks", "", "| Kind | Check | Hard | Pass rate |", "|---|---|---|---|");
for (const k of kinds) {
  const tally = new Map();
  for (const r of results.filter((r) => r.kind === k)) {
    for (const x of r.checks) {
      const t = tally.get(x.name) ?? { ok: 0, n: 0, hard: x.hard };
      t.n++;
      if (x.ok) t.ok++;
      tally.set(x.name, t);
    }
  }
  for (const [name, t] of tally) md.push(`| ${k} | ${name} | ${t.hard ? "yes" : ""} | ${pct(t.ok, t.n)} |`);
}

const failing = results.filter((r) => r.checks.some((x) => !x.ok));
if (failing.length) {
  md.push("", "## Failures", "");
  for (const r of failing) {
    for (const x of r.checks.filter((x) => !x.ok)) md.push(`- ${x.hard ? "**✗**" : "·"} \`${r.kind}/${r.id}\` #${r.run} ${x.name}: ${String(x.detail ?? "").replace(/\s+/g, " ").slice(0, 300)}`);
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
writeFileSync(path.join(outDir, `${stamp}.json`), JSON.stringify({ runs: RUNS, results }, (k, v) => (v instanceof RegExp ? String(v) : v), 2));
writeFileSync(path.join(outDir, "latest.md"), `${md.join("\n")}\n`);
console.log(md.slice(0, md.indexOf("## Checks")).join("\n"));
console.log(`Full report: ${path.relative(process.cwd(), path.join(outDir, "latest.md"))}`);
