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

const { trackerTarget, trackerDirection, goalFinishTracker, trackersForGoal, isListedPlan } =
  await import("@/packages/core/lib/goalTarget.ts");
const { migrate } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { mergeSchedules } = await import("@/packages/core/lib/mergeSchedule.ts");

const T0 = Date.UTC(2026, 7, 20, 9, 0, 0);
const iso = (ms) => new Date(ms).toISOString();
const sec = (ms) => Math.floor(ms / 1000);

function goal(over = {}) {
  return {
    id: "g1",
    title: "Get lean",
    status: "active",
    createdAt: iso(T0),
    updatedAt: iso(T0),
    schemaVersion: 1,
    ...over,
  };
}

function tracker(over = {}) {
  return { id: "tr1", planId: "p1", title: "Weight", type: "number", unit: "kg", ...over };
}

const metric = (over = {}) => ({ kind: "metric", trackerId: "tr1", value: 70, direction: "decrease_good", ...over });

test("trackerTarget prefers the goal's target", () => {
  const schedule = { goals: [goal({ target: metric() })] };
  const t = tracker({ goalValue: 90, goalDirection: "increase_good" });
  assert.deepEqual(trackerTarget(schedule, t), { value: 70, direction: "decrease_good" });
});

test("trackerTarget falls back to goalValue", () => {
  const schedule = { goals: [goal({ target: metric({ trackerId: "other" }) })] };
  const t = tracker({ goalValue: 90, goalDirection: "increase_good" });
  assert.deepEqual(trackerTarget(schedule, t), { value: 90, direction: "increase_good" });
});

test("a tracker keeps its own goalValue when its goal's finish line is another tracker", () => {
  const schedule = { goals: [goal({ target: metric({ trackerId: "other" }) })] };
  const owned = tracker({ goalId: "g1", goalValue: 90, goalDirection: "increase_good" });
  assert.deepEqual(trackerTarget(schedule, owned), { value: 90, direction: "increase_good" });
});

test("trackerTarget is null with neither", () => {
  assert.equal(trackerTarget({ goals: [goal()] }, tracker()), null);
});

test("trackerTarget defaults the direction to increase_good", () => {
  const t = tracker({ goalValue: 90 });
  assert.deepEqual(trackerTarget({ goals: [goal()] }, t), { value: 90, direction: "increase_good" });
});

test("a done target gives null for every tracker the goal owns", () => {
  const schedule = { goals: [goal({ target: { kind: "done" } })] };
  const owned = tracker({ goalId: "g1", goalValue: 90, goalDirection: "increase_good" });
  const owned2 = tracker({ id: "tr2", goalId: "g1", goalValue: 5 });
  const unowned = tracker({ id: "tr3", goalValue: 40, goalDirection: "decrease_good" });
  assert.equal(trackerTarget(schedule, owned), null);
  assert.equal(trackerTarget(schedule, owned2), null);
  assert.deepEqual(trackerTarget(schedule, unowned), { value: 40, direction: "decrease_good" });
});

test("goalFinishTracker and trackersForGoal follow the goal", () => {
  const schedule = {
    goals: [goal({ target: metric() })],
    progressTrackers: [tracker({ goalId: "g1" }), tracker({ id: "tr2" })],
  };
  assert.equal(goalFinishTracker(schedule, "g1").id, "tr1");
  assert.equal(goalFinishTracker(schedule, "nope"), null);
  assert.deepEqual(trackersForGoal(schedule, "g1").map((t) => t.id), ["tr1"]);
});

test("isListedPlan hides converted plans", () => {
  assert.equal(isListedPlan({ id: "p1" }), true);
  assert.equal(isListedPlan({ id: "p1", convertedToRoutineId: "rt_p1" }), false);
});

test("migrate keeps Goal.target, tracker goalId and convertedToRoutineId", () => {
  const out = migrate({
    activities: Object.fromEntries(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].map((d) => [d, []])),
    goals: [goal({ target: metric() }), goal({ id: "g2", target: { kind: "done" } }), goal({ id: "g3", target: { kind: "metric", value: "x" } })],
    plans: [{ id: "p1", title: "Diet", emoji: "🥗", items: [], convertedToRoutineId: "rt_p1" }],
    progressTrackers: [tracker({ goalId: "g1" })],
  });
  assert.deepEqual(out.goals.find((g) => g.id === "g1").target, metric());
  assert.deepEqual(out.goals.find((g) => g.id === "g2").target, { kind: "done" });
  assert.equal(out.goals.find((g) => g.id === "g3").target, undefined);
  assert.equal(out.progressTrackers[0].goalId, "g1");
  assert.equal(out.plans[0].convertedToRoutineId, "rt_p1");
});

test("mergeSchedules keeps a goal target set on either side", () => {
  const base = { goals: [goal()], plans: [], progressTrackers: [], metricEntries: [] };
  const withTarget = (target, ms) => ({
    schedule: { ...base, goals: [goal({ target, updatedAt: iso(ms) })], syncMeta: { updated: { "g|g1": sec(ms) } } },
    lastUpdated: ms,
  });
  const older = withTarget(metric({ value: 80 }), T0);
  const newer = withTarget(metric({ value: 70 }), T0 + 60_000);
  const unset = { schedule: { ...base, syncMeta: { updated: { "g|g1": sec(T0 - 60_000) } } }, lastUpdated: T0 - 60_000 };
  for (const [x, y] of [[older, newer], [newer, older]]) {
    assert.equal(mergeSchedules(x, y).goals[0].target.value, 70);
  }
  for (const [x, y] of [[older, unset], [unset, older]]) {
    assert.equal(mergeSchedules(x, y).goals[0].target.value, 80);
  }
});

test("trackerDirection: the goal's when it names the tracker, else the tracker's own, else undefined", () => {
  const schedule = { goals: [goal({ target: metric() })] };
  assert.equal(trackerDirection(schedule, tracker({ goalDirection: "increase_good" })), "decrease_good");
  assert.equal(trackerDirection(schedule, tracker({ id: "tr2", goalDirection: "increase_good" })), "increase_good");
  assert.equal(trackerDirection(schedule, tracker({ id: "tr2" })), undefined);
  // A direction with no figure still counts, under a "done" goal too.
  const done = { goals: [goal({ target: { kind: "done" } })] };
  assert.equal(trackerDirection(done, tracker({ goalId: "g1", goalDirection: "decrease_good" })), "decrease_good");
});

test("trackerDirection stays undefined when the migration only filled in the default", () => {
  // goalValue with no goalDirection: the copied target says increase_good,
  // but nobody chose it, so the trend stays neutral.
  const schedule = { goals: [goal({ target: metric({ direction: "increase_good" }) })] };
  assert.equal(trackerDirection(schedule, tracker({ goalValue: 70 })), undefined);
  assert.equal(trackerDirection(schedule, tracker({ goalValue: 60 })), "increase_good", "the figure was set since");
  assert.equal(trackerDirection(schedule, tracker()), "increase_good", "no legacy fields: the goal is all there is");
});
