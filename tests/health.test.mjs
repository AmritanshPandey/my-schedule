/**
 * One health measure. A plan gets the same verdict on its card, its page, the
 * Overview and the Plans headline, because they all read lib/health.ts, and
 * nothing gets a verdict before there is enough of a record to have one.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

function resolveWithTsFallback(url, context, nextResolve) {
  try {
    return nextResolve(url, context);
  } catch {
    try {
      return nextResolve(`${url}.ts`, context);
    } catch {
      return nextResolve(`${url}.tsx`, context);
    }
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      return resolveWithTsFallback(url, context, nextResolve);
    }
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

const { healthFromMilestone, doingHealth, resultHealth, combineHealth, milestoneStateOf, planHealth, plansSignal, HEALTH_LABEL, needsAttention } =
  await import("@/packages/core/lib/health.ts");
const { calculateGoalProgress } = await import("@/packages/core/lib/goalProgress.ts");
const { selectGoalPace } = await import("@/packages/core/lib/overview.ts");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const NOW = new Date("2026-08-29T09:00:00");
const daysAgo = (n) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const ev = (id, iso, completionType = "task") => ({ id: `${id}-${iso}-${completionType}`, taskId: id, completedAt: new Date(`${iso}T12:00:00`).toISOString(), completionType });
const plan = (over = {}) => ({ id: "p1", title: "10K", items: [], color: "emerald", startDate: daysAgo(60), ...over });
/** A daily task with `done` and `missed` given as days ago. */
const daily = (id, done = [], missed = [], over = {}) => ({
  id, title: id, planId: "p1", startTime: "8:00 AM", endTime: "9:00 AM",
  completionHistory: [...done.map((n) => ev(id, daysAgo(n))), ...missed.map((n) => ev(id, daysAgo(n), "missed"))], ...over,
});
const milestone = (over = {}) => ({
  id: "m1", planId: "p1", title: "Run 5K", startDate: daysAgo(30), plannedEndDate: daysAgo(-30), plannedDurationDays: 60, status: "active",
  linkedActivities: [], linkedTrackers: [], createdAt: "", updatedAt: "", sortOrder: 0, ...over,
});
const schedule = (tasks = [], over = {}) => ({
  goals: [], plans: [plan()], categories: [], activities: Object.fromEntries(DAYS.map((d) => [d, tasks])),
  progressTrackers: [], metricEntries: [], milestones: [], routines: [], notes: [], events: [], preferences: {}, ...over,
});
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const healthOf = (s, p = s.plans[0]) => planHealth(s, p, NOW).health;

test("milestone states map onto the shared words", () => {
  const map = { ahead: "on_pace", on_track: "on_pace", at_risk: "behind", delayed: "off_track", completed: "done", not_started: "not_started", getting_started: "too_early" };
  for (const [from, to] of Object.entries(map)) assert.equal(healthFromMilestone(from), to);
  assert.deepEqual(HEALTH_LABEL, { not_started: "Not started", too_early: "Too early to say", on_pace: "On pace", behind: "Behind", off_track: "Off track", done: "Done" });
});

test("work done reads 70 / 35, and only after a week", () => {
  assert.equal(doingHealth(70, 60), "on_pace");
  assert.equal(doingHealth(69, 60), "behind");
  assert.equal(doingHealth(35, 60), "behind");
  assert.equal(doingHealth(34, 60), "off_track");
  assert.equal(doingHealth(100, 6), "too_early");
  assert.equal(doingHealth(0, 7), "off_track");
  assert.equal(doingHealth(null, 60), "not_started");
});

test("one tick on day one is too early, wherever the plan is shown", () => {
  const s = schedule([daily("run", [0])], { plans: [plan({ startDate: daysAgo(0) })] });
  assert.equal(healthOf(s), "too_early");
  assert.equal(plansSignal(s, s.plans, NOW).headline, "Too early to say");
  assert.equal(selectGoalPace(s, { now: NOW }).rows[0].health.health, "too_early");
});

test("a first tick on a plan dated weeks back is still too early", () => {
  assert.equal(healthOf(schedule([daily("run", [0])])), "too_early");
});

test("a plan that asks for three days a week and gets them is on pace", () => {
  const s = schedule([]);
  // Mon, Wed and Fri of the last two weeks, all done.
  const run = daily("run", [1, 3, 5, 8, 10, 12, 15]);
  for (const d of ["monday", "wednesday", "friday"]) s.activities[d] = [run];
  const reading = planHealth(s, s.plans[0], NOW);
  assert.equal(reading.health, "on_pace");
  assert.equal(reading.followThroughPct, 100);
  assert.equal(reading.reason, "6 of 6 done in the last 2 weeks.");
});

test("misses in the last two weeks count, older ones don't", () => {
  assert.equal(healthOf(schedule([daily("run", [1, 2, 3, 4, 5], range(6, 13))])), "behind");
  assert.equal(healthOf(schedule([daily("run", [1], range(2, 13))])), "off_track");
  assert.equal(healthOf(schedule([daily("run", range(1, 13), range(14, 40))])), "on_pace");
});

test("a long-running plan with nothing recorded is off track; one with no work is not started", () => {
  const idle = planHealth(schedule([daily("run")]), plan(), NOW);
  assert.equal(idle.health, "off_track");
  assert.equal(idle.reason, "Nothing done in the last 2 weeks.");
  assert.deepEqual([planHealth(schedule([]), plan(), NOW).health, planHealth(schedule([]), plan(), NOW).reason], ["not_started", ""]);
  assert.equal(healthOf(schedule([daily("run")], { plans: [plan({ startDate: daysAgo(-5) })] })), "not_started");
  assert.equal(healthOf(schedule([daily("run")], { plans: [plan({ startDate: undefined })] })), "not_started");
});

test("time off isn't held against a plan", () => {
  const s = schedule([daily("run", [20, 21, 22])], { preferences: { vacations: [{ id: "v", startISO: daysAgo(15), endISO: daysAgo(0) }] } });
  assert.notEqual(healthOf(s), "off_track");
});

test("a plan's planned runs count as its work", () => {
  const session = (n, status) => ({ id: `s${n}`, planId: "p1", dateISO: daysAgo(n), status, tasks: [], title: "Run" });
  const s = schedule([], { sessions: [session(9, "done"), session(6, "done"), session(3, "done"), session(2, "skipped")] });
  assert.equal(planHealth(s, s.plans[0], NOW).followThroughPct, 100);
});

test("the milestone under way decides, and the plan says what it says", () => {
  const s = schedule([daily("run", range(1, 13)), daily("swim")], { milestones: [milestone({ startDate: daysAgo(50), plannedEndDate: daysAgo(3), linkedActivities: ["swim"] })] });
  const reading = planHealth(s, s.plans[0], NOW);
  assert.equal(reading.health, healthFromMilestone(milestoneStateOf(s, s.milestones[0], NOW).health));
  assert.equal(reading.health, "off_track");
  assert.equal(reading.milestoneId, "m1");
  const row = selectGoalPace(s, { now: NOW }).rows[0];
  assert.equal(row.health.health, "off_track");
});

test("an overdue milestone isn't hidden by a healthy one listed before it", () => {
  const s = schedule([daily("run", range(0, 30))], {
    milestones: [milestone({ startDate: daysAgo(10) }), milestone({ id: "m2", sortOrder: 1, startDate: daysAgo(50), plannedEndDate: daysAgo(12) })],
  });
  for (const d of DAYS) s.activities[d] = [...s.activities[d], daily("swim", [], [], { activeUntil: daysAgo(12) })];
  assert.equal(healthOf(s), "off_track");
  assert.equal(selectGoalPace(s, { now: NOW }).rows[0].milestone.id, "m2");
});

test("a full milestone bar can't cover for work that stopped", () => {
  const s = schedule([daily("run", [13], range(1, 12))], { milestones: [milestone()] });
  assert.equal(healthFromMilestone(milestoneStateOf(s, s.milestones[0], NOW).health), "on_pace");
  assert.equal(healthOf(s), "behind");
});

test("a plan with no tracker isn't told its metric is fine", () => {
  const s = schedule([daily("run", range(1, 13)), daily("swim")], { milestones: [milestone()] });
  assert.match(planHealth(s, s.plans[0], NOW).reason, /^Task consistency has/);
});

test("between milestones, the work decides; with all of them done, the plan is done", () => {
  const next = milestone({ id: "m2", sortOrder: 1, startDate: daysAgo(-3), plannedEndDate: daysAgo(-30) });
  const s = schedule([daily("run", range(1, 13))], { milestones: [milestone({ status: "completed" }), next] });
  assert.equal(healthOf(s), "on_pace");
  assert.equal(healthOf(schedule([], { milestones: [milestone({ status: "completed" })] })), "done");
});

test("a milestone gets no good news from its first day either", () => {
  const s = schedule([daily("run", [0])], { plans: [plan({ startDate: daysAgo(0) })], milestones: [milestone({ startDate: daysAgo(0), plannedEndDate: daysAgo(-30) })] });
  assert.equal(milestoneStateOf(s, s.milestones[0], NOW).health, "getting_started");
  assert.equal(healthOf(s), "too_early");
});

// ── Goals ───────────────────────────────────────────────────────────────────

const goal = (over = {}) => ({ id: "g1", title: "Lose weight", status: "active", createdAt: "", updatedAt: "", schemaVersion: 1, ...over });
/** 80 kg falling by `perDay` over the last 20 days, wanted at 75. */
const weighing = (perDay, targetDate, wobble = 0) => schedule([], {
  plans: [plan({ goalId: "g1" })],
  goals: [goal({ targetDate, target: { kind: "metric", trackerId: "w", value: 75, direction: "decrease_good" } })],
  progressTrackers: [{ id: "w", planId: "p1", goalId: "g1", title: "Weight", unit: "kg" }],
  metricEntries: range(0, 20).map((n) => ({ id: `e${n}`, trackerId: "w", date: daysAgo(n), value: 80 + n * perDay + (n % 2 ? wobble : -wobble) })),
});

test("a goal's figure is on pace up to its date, behind for two weeks after, then off track", () => {
  // 5 kg at 0.1 a day is 50 days away.
  assert.equal(resultHealth(weighing(0.1, daysAgo(-51)), weighing(0.1, daysAgo(-51)).goals[0], NOW).health, "on_pace");
  const at = (days) => { const s = weighing(0.1, daysAgo(-days)); return resultHealth(s, s.goals[0], NOW).health; };
  assert.equal(at(40), "behind");
  assert.equal(at(30), "off_track");
});

test("a scattered or missing trend gives no result", () => {
  const noisy = weighing(0.01, daysAgo(-60), 3);
  assert.equal(resultHealth(noisy, noisy.goals[0], NOW), null);
  assert.equal(resultHealth(schedule(), goal(), NOW), null);
  const brief = weighing(0.1, daysAgo(-51));
  brief.metricEntries = brief.metricEntries.slice(0, 4);
  assert.equal(resultHealth(brief, brief.goals[0], NOW), null, "four days is not a trend");
});

test("good results with the work stopped is behind", () => {
  const r = (health) => ({ health, reason: health, followThroughPct: null, milestoneId: null });
  assert.equal(combineHealth(r("on_pace"), r("off_track")).health, "behind");
  assert.equal(combineHealth(r("on_pace"), r("off_track")).reason, "Results are on pace, but the work has stopped.");
  assert.equal(combineHealth(r("on_pace"), r("behind")).health, "on_pace");
  assert.equal(combineHealth(r("off_track"), r("on_pace")).health, "off_track");
  assert.equal(combineHealth(null, r("behind")).health, "behind");
});

test("a goal says what its one plan says", () => {
  const s = schedule([daily("run", [1], range(2, 13))], { plans: [plan({ goalId: "g1" })], goals: [goal()] });
  const state = calculateGoalProgress(s, s.goals[0], NOW);
  assert.equal(state.health, "off_track");
  assert.equal(state.health, healthOf(s));
  assert.match(state.statusMessage, /1 of 13 done in the last 2 weeks/);
});

// ── The Plans headline ──────────────────────────────────────────────────────

test("the Plans headline counts what the cards say, and leaves held plans out", () => {
  const s = schedule([daily("run", range(1, 13)), daily("piano", [1], range(2, 13), { planId: "p2" }), daily("chess", [1], range(2, 13), { planId: "p3" })], {
    plans: [plan(), plan({ id: "p2", title: "Piano" }), plan({ id: "p3", title: "Chess", status: "paused" })],
  });
  assert.deepEqual(plansSignal(s, s.plans, NOW), { headline: "1 needs focus", detail: "10K is going best: 13 of 13 done in the last 2 weeks." });
  assert.deepEqual(plansSignal(s, [s.plans[0]], NOW), { headline: "All steady", detail: "10K: 13 of 13 done in the last 2 weeks." });
  assert.deepEqual(plansSignal(s, [s.plans[1]], NOW), { headline: "1 needs focus", detail: "Open it to see what's slipping." });
  assert.equal(plansSignal(s, [s.plans[2]], NOW).headline, "Nothing running");
});

test("only behind and off track ask for attention", () => {
  assert.deepEqual(["not_started", "too_early", "on_pace", "behind", "off_track", "done"].filter(needsAttention), ["behind", "off_track"]);
});

test("time off isn't held against a milestone or its plan", () => {
  // Done every day but for eight days off in the middle.
  const done = [...range(0, 4), ...range(13, 28)];
  const m = milestone({ startDate: daysAgo(28), plannedEndDate: daysAgo(-14), linkedActivities: ["run"] });
  const at = (preferences) => {
    const s = schedule([daily("run", done)], { milestones: [m], preferences });
    const { consistency, health } = milestoneStateOf(s, m, NOW);
    return { consistency, milestone: healthFromMilestone(health), plan: healthOf(s) };
  };
  assert.ok(at({}).consistency < 100, "without the time off, the gap counts");
  assert.deepEqual(at({ vacations: [{ id: "v", startISO: daysAgo(12), endISO: daysAgo(5) }] }), { consistency: 100, milestone: "on_pace", plan: "on_pace" });
});
