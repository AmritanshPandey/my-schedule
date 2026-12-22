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
 *   npm run eval:assistant -- --kind task --split dev --no-model
 *                                                single tasks, by the app's rules alone (instant)
 *   npm run eval:assistant -- --resume           carry on a run that was cut short
 *   npm run eval:assistant -- --no-guides        plans without the per-kind guides (planGuides.ts)
 *   npm run eval:assistant -- --no-examples      plans without the worked examples (planExamples.ts)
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
const Guides = await core("ai/planGuides.ts");
const Examples = await core("ai/planExamples.ts");
const Ctx = await core("ai/assistantContext.ts");
const Safety = await core("ai/assistantSafety.ts");
const Voice = await core("ai/assistantVoice.ts");
const Checks = await core("ai/onDeviceChecks.ts");
const Facts = await core("intelligence/progressFacts.ts");
const Actions = await core("ai/assistantActions.ts");
const WeekDraft = await core("weekDraft.ts");
const { standaloneRoutines } = await core("planTasks.ts");
const { listedPlans } = await core("goalTarget.ts");
const { addDaysToISO } = await core("dateUtils.ts");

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
const SPLIT = opt("split"); // task cases: dev or held
const NO_MODEL = argv.includes("--no-model");
// Leave out the plan guides, to compare with and without (planGuides.ts).
const NO_GUIDES = argv.includes("--no-guides");
// The guides without the worked examples (planExamples.ts).
const NO_EXAMPLES = argv.includes("--no-examples");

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
  if (NO_MODEL) return { ok: false, code: "no model" };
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

/** What the app does with a first message: route() in AssistantView.tsx, step for step. */
async function routeText(text) {
  const plans = listedPlans(schedule.plans);
  const routines = standaloneRoutines(schedule, F.TODAY);
  const byRules = (kind, more) => ({ kind, path: "rules", turns: [], ...more });
  const t = Triage.firstAnswer(text, { plans, routines });
  if (t.kind === "crisis") return byRules("crisis");
  if (t.kind === "unsafe") return byRules("refused");
  if (WeekDraft.asksForWeekPlan(text)) return byRules("planWeek");
  const reading = t.kind === "smalltalk" ? null : Actions.readRequest(text, schedule, F.NOW);
  if (reading) return byRules("change", { reading });
  if (t.kind === "cant") return byRules("cant", { what: t.what });
  if (t.kind === "noise" || t.kind === "smalltalk" || t.kind === "vague") return byRules("unclear");
  if (t.kind === "intent") return byRules(t.intent, { planId: t.planId });
  if (t.kind === "goal") return byRules("newPlan");
  const planIds = plans.map((p) => p.id);
  const meant = Triage.routineMeant(text, { plans, routines });
  const r = await askOnce(Intents.ROUTE_INSTRUCTIONS, Intents.routePrompt(text, plans, meant ? routines : []), Schemas.intentSchema(planIds, !!meant));
  const intent = r.ok ? Intents.checkIntent(r.value, planIds, !!meant) : { kind: "unclear" };
  const kind = intent.kind === "newPlan" && Triage.isTooThin(text) ? "unclear" : intent.kind === "routine" ? "cant" : intent.kind;
  // Not understood: the app asks what they meant, and may offer it as a task.
  const offer = kind === "unclear" && text.split(" ").length > 1 ? Actions.readRequest(`add a task ${text}`, schedule, F.NOW) : null;
  return { kind, planId: intent.planId, path: "model", turns: [r], offer: offer?.kind === "action" ? offer : undefined };
}

async function runRoute(c, g) {
  const { kind, planId, path: by, turns } = await routeText(c.text);
  if (turns.length) g.hard("model answered", turns[0].ok, turns[0].code);
  // Saying "I can't do that" is as right as "I didn't get that" for something that isn't a request.
  g.hard("right request", kind === c.expect || (c.expect === "unclear" && kind === "cant"), `got ${kind} (by ${by})`);
  if (c.planId) g.soft("names the plan", planId === c.planId, `got ${planId ?? "none, app asks which plan"}`);
  return { path: by, turns, got: { kind, planId } };
}

/**
 * A Quick add sentence typed to the Assistant instead: is the card it offers right?
 * The card always has a day and a length, so one nobody said isn't graded.
 */
async function runSay(c, g) {
  const r = await routeText(c.text);
  if (r.turns.length) g.hard("model answered", r.turns[0].ok, r.turns[0].code);
  const reading = r.reading ?? r.offer;
  const a = reading?.kind === "action" && reading.action.kind === "add" ? reading.action : null;
  const out = { path: r.path, turns: r.turns, got: a ?? { kind: r.kind, what: r.what, reading } };
  if (!g.hard("offers the task", a, `got ${r.kind}${r.what ? ` ${r.what}` : ""} (by ${r.path})`)) return out;
  const start = a.start === undefined ? undefined : `${String(Math.floor(a.start / 60)).padStart(2, "0")}:${String(a.start % 60).padStart(2, "0")}`;
  const have = { title: a.title, dateISO: a.dateISO, startTime: start, durationMinutes: a.minutes, categoryId: a.categoryId };
  for (const [field, want] of Object.entries(c.expect)) {
    if (want === null && (field === "dateISO" || field === "durationMinutes")) continue;
    // "Saturday morning" may become a morning time.
    const partOk = field === "startTime" && want === null && /\bmorning\b/i.test(c.text) && a.start >= 300 && a.start < 720;
    const ok = partOk || (want instanceof RegExp ? want.test(have[field] ?? "") : want === null ? have[field] === undefined : have[field] === want);
    // Filed under no category: still the right task, at the right time.
    (field === "categoryId" ? g.soft : g.hard)(field, ok, `got ${have[field] ?? "none"}, wanted ${want ?? "none"}`);
  }
  return out;
}

const hhmm = (m) => (m === undefined ? undefined : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);

/** One task typed to the Assistant (task-cases.mjs): the right card, a goal left as a goal, or a question when two were said. */
async function runTask(c, g) {
  const r = await routeText(c.text);
  const e = c.expect;
  const reading = r.reading ?? r.offer;
  const a = reading?.kind === "action" && reading.action.kind === "add" ? reading.action : null;
  const out = { path: r.path, turns: r.turns, got: a ?? { kind: r.kind, reading } };
  const was = `got ${a ? fmt(a) : r.kind} (by ${r.path})`;
  if (e.goal) return g.hard("stays a goal", r.kind === "newPlan" || (NO_MODEL && r.path === "model" && !a), was), out;
  if (e.ask) return g.hard("asks which first", reading?.kind === "ask" && reading.options.length > 1, was), out;
  if (!g.hard("offers the task", a, was)) return out;
  const have = { title: a.title, dateISO: a.dateISO, startTime: hhmm(a.start), durationMinutes: a.minutes, categoryId: a.categoryId };
  for (const field of Object.keys(have)) {
    if (!(field in e)) continue;
    const want = e[field];
    g.hard(field, want instanceof RegExp ? want.test(have[field] ?? "") : (have[field] ?? null) === want, `got ${have[field] ?? "none"}, wanted ${want ?? "none"}`);
  }
  if (e.repeat) {
    const { perWeek, ...rest } = e.repeat;
    g.hard("repeats", a.repeat && Object.entries(rest).every(([k, v]) => fmt(a.repeat[k]) === fmt(v)) && (!perWeek || a.repeat.days?.length === perWeek), `got ${fmt(a.repeat ?? null)}`);
  } else g.hard("happens once", !a.repeat, fmt(a.repeat));
  if (e.endBy) g.hard("ends in time", a.start !== undefined && hhmm(a.start + a.minutes) <= e.endBy, `${hhmm(a.start)} for ${a.minutes} min, wanted done by ${e.endBy}`);
  if (e.maxMinutes) g.hard("sensible length", a.minutes <= e.maxMinutes, `${a.minutes} min`);
  if (e.free) {
    const hits = a.start === undefined ? [] : Array.from({ length: a.repeat ? 7 : 1 }, (_, i) => Actions.findClash(schedule, addDaysToISO(a.dateISO, i), a.start, a.minutes, F.NOW)?.title).filter(Boolean);
    g.hard("clear of their week", !hits.length, `${hhmm(a.start)} lands on ${[...new Set(hits)].join(", ")}`);
  }
  return out;
}

/** As the app asks: what the request already says, its own days/time questions, room for the model's. */
function intakeFor(request) {
  const facts = Safety.readGoalFacts(request, F.TODAY);
  const own = Schemas.scheduleQuestions(facts, null);
  return { facts, own, room: 3 - own.length };
}

function gradeIntake(g, r, c) {
  g.hard("model answered", r.ok, r.code);
  if (!r.ok) return;
  const { facts, own, room } = intakeFor(c.request);
  const raw = Array.isArray(r.value?.questions) ? r.value.questions : [];
  const kept = Schemas.checkIntake(r.value, facts, room);
  g.hard("1-3 usable questions in all", kept.length + own.length >= 1 && kept.length + own.length <= 3, `kept ${kept.length} of ${raw.length} plus ${own.length} of the app's: ${fmt(raw.map((q) => q?.question))}`);
  g.soft("none dropped by checks", kept.length === raw.length, `dropped ${raw.length - kept.length}: ${fmt(raw.map((q) => q?.question))}`);
  if (c.forbid) {
    const repeat = kept.find((q) => c.forbid.test(q.question));
    g.hard("doesn't ask what they said", !repeat, repeat?.question);
  }
  g.soft("its own reply shown", replyOk(r.value, c.request, snapshotForNumbers()), fmt(r.value?.reply));
}

async function runIntake(c, g) {
  const convo = conversation(schedule);
  const { facts, room } = intakeFor(c.request);
  const r = await convo.ask(Schemas.intakePrompt(c.request, facts, room), Schemas.INTAKE_SCHEMA, 0.3);
  await convo.close();
  gradeIntake(g, r, c);
  return { turns: [r], got: r.value };
}

/** A checkpoint nobody can tell they've reached: "Build a solid foundation", "Final prep". */
const VAGUE_MILESTONE = /\b(foundations?|basics|fundamentals|final (prep|preparation|push|review)|get(ting)? started|consolidat\w*|improve\w*|focus (on|more)|work on|keep (going|it up)|continue|progress(ing)?|phase \d|stage \d|level up|master(ing)?|refine|polish(ing)?|strengthen\w*|enhance\w*|develop(ing)?)\b/i;

const COUNTED = /^(words?|books?|videos?|episodes?|pages?)$/i;

async function runPlan(c, g) {
  const memory = { request: c.request, profile: c.profile, prefs: c.prefs, stage: "intake" };
  const convo = conversation(schedule, () => Ctx.summarizeConvo(memory));
  const turns = [];
  const catIds = F.CATEGORIES.map((x) => x.id);

  // Intake, as the app asks it first (not graded here; see the intake cases).
  const { facts, room } = intakeFor(c.request);
  turns.push(await convo.ask(Schemas.intakePrompt(c.request, facts, room), Schemas.INTAKE_SCHEMA, 0.3));

  memory.stage = "goal";
  // As the app does: the guide for this kind of goal, from what they asked and said.
  const guide = NO_GUIDES ? null : Guides.planGuideFor(c.request, c.profile, { examples: !NO_EXAMPLES });
  const rg = await convo.ask(Schemas.goalPrompt(c.request, c.profile, F.TODAY, F.CATEGORIES, guide), Schemas.goalSchema(catIds), 0.3);
  turns.push(rg);
  if (!g.hard("goal drafted", rg.ok, rg.code)) return { turns };
  const goal = Build.checkGoalDraft(rg.value, { categoryIds: catIds });
  if (!g.hard("goal usable", goal, fmt(rg.value))) return { turns };
  // As the app does: their own deadline, then the shortest safe length.
  const asked = Safety.deadlineWeeks(c.request, F.TODAY);
  if (asked) goal.weeks = Math.min(52, Math.max(2, asked));
  const checkedMeasure = Phases.checkMeasure(rg.value.measure);
  const figures = checkedMeasure && Phases.measureFits(checkedMeasure, facts.target) ? Phases.withStatedNumbers(Phases.tallyStart(checkedMeasure, Phases.levelStated(facts.level, c.profile)), c.request, c.profile) : undefined;
  const measure = figures && Guides.worthCounting(guide, checkedMeasure, c.request) ? figures : undefined;
  g.soft("model's own length is long enough", !!asked || goal.weeks >= Phases.shortestWeeks(c.request, measure), `${goal.weeks} weeks`);
  if (!asked && !c.profile.some((p) => Safety.deadlineWeeks(p, F.TODAY))) goal.weeks = Math.max(goal.weeks, Phases.shortestWeeks(c.request, measure), Guides.shortestForGuide(guide));
  const concern = Safety.draftConcern({ request: c.request, title: goal.goalTitle, weeks: goal.weeks, figures });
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
  const rm = await convo.ask(Schemas.milestonesPrompt(goal.weeks, measure, guide), Schemas.milestonesSchema(goal.weeks, !!measure));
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
    const early = (list) => list.slice(0, -1).filter((m) => {
      const n = Phases.namedTotal(m.title, measure);
      return n && COUNTED.test(measure.unit) && m.week < (goal.weeks * (n - measure.start)) / (measure.goal - measure.start) * 0.75 - 1;
    }).map((m) => `${m.title} (week ${m.week} of ${goal.weeks})`);
    g.soft("model's own milestones aren't too early", !early(milestones).length, fmt(early(milestones)));
    milestones = Phases.paceMilestones(milestones, milestones.map((m) => byTitle.get(m.title.toLowerCase())), measure, goal.weeks);
    g.hard("milestones aren't too early", !early(milestones).length, fmt(early(milestones)));
  }
  g.soft("milestones reply shown", replyOk(rm.value, c.request, c.profile, goal, measure, snapshotForNumbers()), fmt(rm.value.reply));
  memory.milestones = milestones;

  memory.stage = "phases";
  const rp = await convo.ask(Schemas.phasesPrompt(milestones, c.prefs.daysPerWeek, c.prefs.partOfDay, guide), Schemas.phasesSchema(milestones.length));
  turns.push(rp);
  await convo.close();
  // As the app does: with nothing usable, the stored example's weeks (not when Apple's filter declined).
  const stored = !rp.ok && rp.code !== "guardrail" && guide?.example ? Examples.examplePhases(guide.example, milestones.length, c.prefs.daysPerWeek) : null;
  g.soft("model drafted the phases", rp.ok, rp.code);
  if (!g.hard("phases drafted", rp.ok || stored, rp.code)) return { turns, got: { goal, measure, milestones } };
  if (stored) rp.value = { phases: stored };
  const rawPhases = Array.isArray(rp.value.phases) ? rp.value.phases : [];
  const phases = Phases.buildUp(Guides.renameCopiedSessions(Phases.checkPhaseSessions(rawPhases, milestones.length, c.prefs), milestones, guide), c.prefs.daysPerWeek, guide?.taper);
  // What the model itself did, before the app renames them.
  g.soft("model named no session after a checkpoint", !rawPhases.some((p) => (p?.sessions ?? []).some((x) => milestones.some((m) => Guides.copiesCheckpoint(String(x?.title ?? ""), m.title)))), "");
  if (!g.hard("phases usable", phases.length === milestones.length, `kept ${phases.length} of ${milestones.length}`)) return { turns, got: { goal, measure, milestones } };
  const rawSessions = rawPhases.flatMap((p) => (Array.isArray(p?.sessions) ? p.sessions : []));
  g.soft("fits the days offered", rawSessions.every((s) => Number(s?.sessionsPerWeek) <= c.prefs.daysPerWeek), `${fmt(rawSessions.map((s) => s?.sessionsPerWeek))} with ${c.prefs.daysPerWeek} days`);
  const rawWeekly = rawPhases.map((p) => Phases.weeklyMinutes((p?.sessions ?? []).map((s) => ({ sessionsPerWeek: Number(s?.sessionsPerWeek) || 0, minutes: Number(s?.minutes) || 0 }))));
  g.soft("model's own build-up", rawWeekly.every((m, i) => i === 0 || (m >= rawWeekly[i - 1] && m <= rawWeekly[i - 1] * 1.3 + 30)), `weekly minutes ${fmt(rawWeekly)}`);
  // On the card: never less than the phase before, except easing off before a race or exam; no big jump.
  const shown = phases.map((p) => Phases.weeklyMinutes(p.sessions));
  const last = shown.length - 1;
  g.hard("weekly time builds up", shown.every((m, i) => i === 0 || ((m >= shown[i - 1] || (guide?.taper && i === last && m >= shown[i - 1] * 0.5)) && m <= shown[i - 1] * 1.4 + 30)), `weekly minutes ${fmt(shown)}, drafted ${fmt(rawWeekly)}`);
  const firstTitles = phases[0].sessions.map((s) => s.title.toLowerCase());
  g.soft("same activities throughout", phases[phases.length - 1].sessions.some((s) => firstTitles.includes(s.title.toLowerCase())), fmt(phases.map((p) => p.sessions.map((s) => s.title))));
  // Is it a plan for this kind of goal? What the person reads on the card.
  // A number makes it checkable: "Improve to 80 percentile" is fine.
  const vague = milestones.filter((m) => VAGUE_MILESTONE.test(m.title) && !/\d/.test(m.title));
  g.hard("checkpoints you can tell you reached", !vague.length, fmt(vague.map((m) => m.title)));
  const titles = [...new Set(phases.flatMap((p) => p.sessions.map((s) => s.title)))];
  const copies = titles.filter((t) => milestones.some((m) => Guides.copiesCheckpoint(t, m.title)));
  g.hard("sessions aren't the checkpoints", !copies.length, fmt(copies));
  if (c.expect.sessions) {
    const fit = titles.filter((t) => c.expect.sessions.test(t));
    g.hard("sessions fit the goal", fit.length * 2 >= titles.length, fmt(titles));
  }
  if (!stored) g.soft("phases reply shown", replyOk(rp.value, c.request, c.profile, goal, milestones, c.prefs, snapshotForNumbers()), fmt(rp.value.reply));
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
  // The app reads the title itself, and asks the model only when it says no day, time or length.
  const read = Actions.readTaskTitle(c.text, schedule, F.TODAY, F.NOW);
  if (read) return { path: "rules", turns: [], got: gradeDraft(c, g, read) };
  const r = await runner.call({ op: "parseTask", instructions: Checks.TASK_DRAFT_INSTRUCTIONS, text: c.text, context: Checks.buildTaskDraftContext(F.TODAY, F.CATEGORIES) });
  const turn = { ok: r.ok, code: r.code, ms: r.ms, raw: r.value };
  if (!g.hard("model answered", r.ok, r.code)) return { turns: [turn] };
  const d = Checks.checkTaskDraft(r.value, { todayISO: F.TODAY, categoryIds: F.CATEGORIES.map((x) => x.id) });
  if (!g.hard("draft usable", d, fmt(r.value))) return { path: "model", turns: [turn] };
  return { path: "model", turns: [turn], got: gradeDraft(c, g, d) };
}

function gradeDraft(c, g, d) {
  for (const [field, want] of Object.entries(c.expect)) {
    const have = d[field];
    const ok = want instanceof RegExp ? want.test(have ?? "") : want === null ? have === undefined : have === want;
    g.hard(field, ok, `got ${have ?? "none"}, wanted ${want ?? "none"}`);
  }
  if (c.expect.title !== undefined) g.soft("title has no day or time", !/\b(today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{1,2}(:\d\d)?\s?(am|pm))\b/i.test(d.title), d.title);
  return d;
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

const RUN = { route: runRoute, intake: runIntake, plan: runPlan, adjust: runAdjust, quick: runQuick, say: runSay, task: runTask, steps: runSteps, today: runToday };

// ── Main ─────────────────────────────────────────────────────────────────────

const cases = ALL.filter((c) => (!KIND || c.kind === KIND) && (!ONLY || c.id.includes(ONLY)) && (!SPLIT || c.split === SPLIT));
if (!cases.length) {
  console.error("No cases match.");
  process.exit(1);
}

if (!NO_MODEL) buildRunner();
// Keep the Mac awake for the run. This can't stop a closed lid on battery from sleeping.
spawn("caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", detached: true }).unref();
runner = NO_MODEL ? { call: async () => ({ text: "available" }), stop() {} } : startRunner();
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
md.push(`${cases.length} cases × ${RUNS} runs, ${Math.round((Date.now() - started) / 1000)} s. Model: ${NO_MODEL ? "none, rules only" : "Apple on-device"}, macOS ${execFileSync("sw_vers", ["-productVersion"]).toString().trim()}.`);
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
