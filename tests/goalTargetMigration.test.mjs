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

const { migrateTargetsToGoals, convertOngoingPlans, goalIdForPlan, routineIdForPlan } = await import("@/packages/core/lib/goalTargetMigration.ts");
const { trackerTarget } = await import("@/packages/core/lib/goalTarget.ts");
const { migrate, safeMigrate, emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { mergeSchedules } = await import("@/packages/core/lib/mergeSchedule.ts");
const { stampSchedule } = await import("@/packages/core/lib/stampSchedule.ts");
const { validateSchedule } = await import("@/packages/core/lib/scheduleSchema.ts");
const { updateGoal, deleteGoal } = await import("@/packages/core/lib/goalMutations.ts");
const { MODEL_VERSION } = await import("@/packages/core/lib/modelVersion.ts");
const { calculateMilestoneState } = await import("@/packages/core/lib/milestoneHealth.ts");
const { calculatePlanProgress } = await import("@/packages/core/lib/planProgress.ts");
const { autoTaskIds } = await import("@/packages/core/lib/milestoneAutoLinks.ts");
const { getTaskCheckableItems, isTaskCompleted } = await import("@/packages/core/lib/taskCompletion.ts");
const { subtaskModeOf } = await import("@/packages/core/lib/subtaskMode.ts");
const { isListedPlan } = await import("@/packages/core/lib/goalTarget.ts");
const { pausePlan } = await import("@/packages/core/lib/planLifecycle.ts");
const { updatePlan } = await import("@/packages/core/lib/planMutations.ts");
const { deletePlan } = await import("@/packages/core/lib/planDeletion.ts");
const { MAX_SCHEDULE_EVENTS, DAYS } = await import("@/packages/core/lib/scheduleConstants.ts");

// Edits are stamped relative to now: normalizeSyncMeta ages tombstones out.
const T0 = Date.now() - 10 * 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const MIN = 60 * 1000;
const sec = (ms) => Math.floor(ms / 1000);
const iso = (ms) => new Date(ms).toISOString();
const clone = (v) => JSON.parse(JSON.stringify(v));

const plan = (over = {}) => ({
  id: "p1", title: "Cut", category: "health", emoji: "barbell", color: "emerald", items: [],
  startDate: "2026-09-01", endDate: "2026-12-31", ...over,
});
const tracker = (over = {}) => ({
  id: "t1", planId: "p1", title: "Weight", type: "number", unit: "kg",
  goalValue: 70, goalDirection: "decrease_good", ...over,
});
const goal = (over = {}) => ({
  id: "g1", title: "Get lean", status: "active", createdAt: iso(T0), updatedAt: iso(T0), schemaVersion: 1, ...over,
});
/** A schedule as a v2 build stored it. */
const v2 = (over = {}) => ({ ...emptySchedule(), modelVersion: 2, ...over });
const side = (schedule, lastUpdated) => ({ schedule, lastUpdated });
const bothWays = (a, b, check) => {
  check(mergeSchedules(a, b));
  check(mergeSchedules(b, a));
};
const target70 = { kind: "metric", trackerId: "t1", value: 70, direction: "decrease_good" };

// ── Rules ───────────────────────────────────────────────────────────────────

test("rule 1: a plan with a target but no goal gets goal_<planId>, with its title and dates", () => {
  const out = migrateTargetsToGoals(v2({ plans: [plan()], progressTrackers: [tracker()] }));
  assert.equal(goalIdForPlan("p1"), "goal_p1");
  assert.equal(out.goals.length, 1);
  const [g] = out.goals;
  assert.equal(g.id, "goal_p1");
  assert.equal(g.title, "Cut");
  assert.equal(g.startDate, "2026-09-01");
  assert.equal(g.targetDate, "2026-12-31");
  assert.equal(g.status, "active");
  assert.deepEqual(g.target, target70);
  assert.equal(out.plans[0].goalId, "goal_p1");
  assert.equal(out.events.length, 1);
  assert.equal(out.events[0].type, "GOAL_CREATED");
  assert.equal(out.events[0].entityId, "goal_p1");
});

test("rule 1: a plan whose trackers have no target gets no goal", () => {
  const input = v2({ plans: [plan()], progressTrackers: [tracker({ goalValue: undefined })] });
  assert.equal(migrateTargetsToGoals(input), input);
});

test("rule 1: a target of 0 counts as a target", () => {
  const out = migrateTargetsToGoals(v2({ plans: [plan()], progressTrackers: [tracker({ goalValue: 0 })] }));
  assert.equal(out.goals[0].target.value, 0);
});

test("rule 1: a plan with a blank title still gets a goal that loads again", () => {
  const once = safeMigrate(v2({ plans: [plan({ title: " " })], progressTrackers: [tracker()] }));
  const twice = safeMigrate(clone(once));
  assert.equal(twice.goals[0].id, "goal_p1");
});

test("rule 2: every tracker of a plan with a goal is owned by that goal and keeps its planId", () => {
  const out = migrateTargetsToGoals(v2({
    goals: [goal()],
    plans: [plan({ goalId: "g1" }), plan({ id: "p2" })],
    progressTrackers: [
      tracker(),
      tracker({ id: "t2", goalValue: undefined }),
      tracker({ id: "t3", planId: "p2", goalValue: undefined }),
    ],
  }));
  assert.deepEqual(out.progressTrackers.map((t) => [t.planId, t.goalId]), [["p1", "g1"], ["p1", "g1"], ["p2", undefined]]);
});

test("rule 2: a tracker already owned by another goal stays there", () => {
  const out = migrateTargetsToGoals(v2({
    goals: [goal(), goal({ id: "g2" })],
    plans: [plan({ goalId: "g1" })],
    progressTrackers: [tracker({ goalId: "g2" })],
  }));
  assert.equal(out.progressTrackers[0].goalId, "g2");
  assert.equal(out.goals[0].target, undefined);
});

test("rule 3: the first tracker with a target becomes the finish line; direction defaults to increase_good", () => {
  const out = migrateTargetsToGoals(v2({
    goals: [goal()],
    plans: [plan({ goalId: "g1" })],
    progressTrackers: [
      tracker({ id: "t0", goalValue: undefined }),
      tracker({ goalDirection: undefined }),
      tracker({ id: "t2", goalValue: 5 }),
    ],
  }));
  assert.deepEqual(out.goals[0].target, { ...target70, direction: "increase_good" });
});

test("rule 3: no tracker with a target leaves the goal's target unset", () => {
  const out = migrateTargetsToGoals(v2({
    goals: [goal()], plans: [plan({ goalId: "g1" })], progressTrackers: [tracker({ goalValue: undefined })],
  }));
  assert.equal("target" in out.goals[0], false);
});

test("two plans with targets: the earlier plan's tracker wins, the other keeps its goalValue", () => {
  const out = migrateTargetsToGoals(v2({
    goals: [goal()],
    plans: [
      plan({ id: "undated", goalId: "g1", startDate: undefined }),
      plan({ id: "late", goalId: "g1", startDate: "2026-10-01" }),
      plan({ id: "early", goalId: "g1", startDate: "2026-09-01" }),
    ],
    progressTrackers: [
      tracker({ id: "tu", planId: "undated", goalValue: 1 }),
      tracker({ id: "tl", planId: "late", goalValue: 2 }),
      tracker({ id: "te", planId: "early", goalValue: 3 }),
    ],
  }));
  assert.equal(out.goals[0].target.trackerId, "te");
  const late = out.progressTrackers.find((t) => t.id === "tl");
  assert.equal(late.goalValue, 2);
  assert.equal(trackerTarget(out, late).value, 2);
});

test("plans starting the same day: the first in the list wins", () => {
  const out = migrateTargetsToGoals(v2({
    goals: [goal()],
    plans: [plan({ id: "a", goalId: "g1" }), plan({ id: "b", goalId: "g1" })],
    progressTrackers: [tracker({ id: "tb", planId: "b" }), tracker({ id: "ta", planId: "a" })],
  }));
  assert.equal(out.goals[0].target.trackerId, "ta");
});

test("rule 4: a goal that already has a target keeps it", () => {
  for (const target of [{ kind: "done" }, { kind: "metric", trackerId: "other", value: 3, direction: "increase_good" }]) {
    const out = migrateTargetsToGoals(v2({
      goals: [goal({ target })], plans: [plan({ goalId: "g1" })], progressTrackers: [tracker()],
    }));
    assert.deepEqual(out.goals[0].target, target);
    assert.equal(out.progressTrackers[0].goalId, "g1");
  }
});

test("nothing is deleted: plans, trackers and their old target fields all stay", () => {
  const input = v2({ plans: [plan(), plan({ id: "p2" })], progressTrackers: [tracker({ dailyTarget: 4 })] });
  const before = clone(input);
  const out = migrateTargetsToGoals(input);
  assert.deepEqual(clone(input), before, "the input is not mutated");
  assert.deepEqual(clone(out.progressTrackers.map(({ goalId, ...t }) => t)), before.progressTrackers);
  assert.deepEqual(clone(out.plans.map(({ goalId, ...p }) => p)), before.plans);
});

// ── Idempotence and loading ─────────────────────────────────────────────────

test("runs twice → same result", () => {
  const once = migrateTargetsToGoals(v2({ plans: [plan()], progressTrackers: [tracker()] }));
  assert.equal(migrateTargetsToGoals(once), once);
});

test("every id, event id and timestamp is the same whenever the migration runs", (t) => {
  const input = v2({
    plans: [plan(), plan({ id: "p2", startDate: undefined })],
    progressTrackers: [tracker(), tracker({ id: "t2", planId: "p2" })],
    syncMeta: { updated: { "p|p1": sec(T0) } },
  });
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const first = JSON.stringify(migrateTargetsToGoals(clone(input)));
  t.mock.timers.setTime(T0 + 5 * HOUR);
  assert.equal(JSON.stringify(migrateTargetsToGoals(clone(input))), first);
});

test("the goal-created event doesn't push a newer event out of a full log", () => {
  const events = Array.from({ length: MAX_SCHEDULE_EVENTS }, (_, i) => ({
    id: `e${i}`, type: "GOAL_UPDATED", entityId: "x", timestamp: iso(T0 + i * 1000),
  }));
  const out = migrateTargetsToGoals(v2({ plans: [plan({ startDate: undefined })], progressTrackers: [tracker()], events }));
  assert.equal(out.events.at(-1).id, `e${MAX_SCHEDULE_EVENTS - 1}`);
  assert.equal(out.events.filter((e) => e.type === "GOAL_UPDATED").length, MAX_SCHEDULE_EVENTS);
});

test("stored v2 data loads as v3 through migrate()", () => {
  const raw = clone(v2({ plans: [plan()], progressTrackers: [tracker()] }));
  assert.equal(migrate(raw).goals[0].id, "goal_p1");
  const loaded = safeMigrate(raw);
  assert.ok(MODEL_VERSION >= 3);
  assert.equal(loaded.modelVersion, MODEL_VERSION);
  assert.deepEqual(loaded.goals[0].target, target70);
  assert.equal(loaded.plans[0].goalId, "goal_p1");
  assert.equal(loaded.progressTrackers[0].goalId, "goal_p1");
  assert.equal(JSON.stringify(safeMigrate(clone(loaded))), JSON.stringify(loaded));
});

test("data already at v3 is not converted again", () => {
  const loaded = safeMigrate(clone({ ...v2({ plans: [plan()], progressTrackers: [tracker()] }), modelVersion: 3 }));
  assert.equal(loaded.goals.length, 0);
  assert.equal(loaded.plans[0].goalId, undefined);
});

// ── Two devices ─────────────────────────────────────────────────────────────

const shared = (over = {}) => clone(v2({
  plans: [plan()],
  progressTrackers: [tracker()],
  syncMeta: { updated: { "p|p1": sec(T0), "k|t1": sec(T0) } },
  ...over,
}));

test("two devices converting the same data merge without duplicates", () => {
  const a = safeMigrate(shared());
  const b = safeMigrate(shared());
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  bothWays(side(a, T0), side(b, T0 + HOUR), (m) => {
    assert.equal(m.goals.length, 1);
    assert.equal(m.events.length, 1);
    assert.deepEqual(m.goals, a.goals);
    assert.deepEqual(m.plans, a.plans);
    assert.deepEqual(m.progressTrackers, a.progressTrackers);
  });
});

for (const [name, over] of [
  ["created by the migration", {}],
  ["that already existed, unstamped", { goals: [goal({ id: "goal_p1" })], plans: [plan({ goalId: "goal_p1" })] }],
  ["that already existed, stamped", {
    goals: [goal({ id: "goal_p1" })], plans: [plan({ goalId: "goal_p1" })],
    syncMeta: { updated: { "g|goal_p1": sec(T0) } },
  }],
]) {
  test(`a device that migrates late keeps the other's edit to a goal ${name}`, () => {
    const a0 = safeMigrate(shared(over));
    const edited = updateGoal(a0, "goal_p1", { title: "Edited on A" });
    edited.goals[0].target = { ...edited.goals[0].target, value: 65 };
    const a = stampSchedule(a0, edited, T0 + HOUR);
    const b = safeMigrate(shared(over));
    // B's document is newer: only the per-entity stamps can save A's edit.
    bothWays(side(a, T0 + HOUR), side(b, T0 + 48 * HOUR), (m) => {
      assert.equal(m.goals.length, 1);
      assert.equal(m.goals[0].title, "Edited on A");
      assert.equal(m.goals[0].target.value, 65);
    });
  });
}

test("a goal deleted on one device is not brought back by a late migration", () => {
  const a0 = safeMigrate(shared());
  const a = stampSchedule(a0, deleteGoal(a0, "goal_p1"), T0 + HOUR);
  const b = safeMigrate(shared());
  bothWays(side(a, T0 + HOUR), side(b, T0 + 48 * HOUR), (m) => {
    assert.equal(m.goals.length, 0);
    assert.equal(m.plans[0].goalId, undefined);
  });
});

test("an edit made to a plan and tracker after migrating survives a late migration", () => {
  const a0 = safeMigrate(shared());
  const a = stampSchedule(a0, {
    ...a0,
    plans: [{ ...a0.plans[0], title: "Renamed" }],
    progressTrackers: [{ ...a0.progressTrackers[0], title: "Morning weight" }],
  }, T0 + HOUR);
  bothWays(side(a, T0 + HOUR), side(safeMigrate(shared()), T0 + 48 * HOUR), (m) => {
    assert.equal(m.plans[0].title, "Renamed");
    assert.equal(m.progressTrackers[0].title, "Morning weight");
  });
});

test("an edit made offline before migrating survives, and keeps the new link", () => {
  const a = safeMigrate(shared());
  const raw = shared();
  raw.plans[0].title = "Renamed offline";
  raw.syncMeta.updated["p|p1"] = sec(T0 + 2 * HOUR);
  const b = safeMigrate(raw);
  bothWays(side(a, T0 + 48 * HOUR), side(b, T0), (m) => {
    assert.equal(m.plans[0].title, "Renamed offline");
    assert.equal(m.plans[0].goalId, "goal_p1");
    assert.equal(m.goals[0].title, "Renamed offline");
  });
});

for (const [name, over] of [
  ["a created goal", {}],
  ["an existing goal", {
    goals: [goal({ id: "goal_p1" })], plans: [plan({ goalId: "goal_p1" })],
    syncMeta: { updated: { "g|goal_p1": sec(T0), "k|t1": sec(T0) } },
  }],
]) {
  test(`${name} takes its finish line from the newer tracker figure, on both devices`, () => {
    const a = safeMigrate(shared(over));
    const raw = shared(over);
    raw.progressTrackers[0].goalValue = 75;
    raw.syncMeta.updated["k|t1"] = sec(T0 + 2 * HOUR);
    const b = safeMigrate(raw);
    bothWays(side(a, T0 + 48 * HOUR), side(b, T0), (m) => {
      assert.equal(m.goals[0].target.value, 75);
      assert.equal(m.progressTrackers[0].goalValue, 75);
    });
  });
}

/**
 * What each device ends up with when it is the local side of the merge. Its
 * own clock is the time of its last write, and the cloud's is the time of a
 * push, so each device can see the other as the newer document, or the older.
 */
function settle(a, b) {
  const results = [];
  for (const [mine, theirs] of [[T0, T0 + HOUR], [T0 + HOUR, T0]]) {
    results.push(mergeSchedules(side(a, mine), side(b, theirs)), mergeSchedules(side(b, mine), side(a, theirs)));
  }
  const pick = (m) => clone({ plans: m.plans, goals: m.goals, trackers: m.progressTrackers });
  for (const r of results) assert.deepEqual(pick(r), pick(results[0]));
  // The goal's finish line and the figure on its tracker say the same.
  const [m] = results;
  assert.equal(m.goals[0].target.value, m.progressTrackers[0].goalValue);
  return m;
}

for (const minutes of [5, 20, 60]) {
  test(`a figure changed ${minutes} minutes after its last edit reaches an already stamped goal on both devices`, () => {
    const over = {
      goals: [goal({ id: "goal_p1" })], plans: [plan({ goalId: "goal_p1" })],
      syncMeta: { updated: { "g|goal_p1": sec(T0), "k|t1": sec(T0) } },
    };
    const raw = shared(over);
    raw.progressTrackers[0].goalValue = 75;
    raw.syncMeta.updated["k|t1"] = sec(T0) + minutes * 60;
    assert.equal(settle(safeMigrate(shared(over)), safeMigrate(raw)).goals[0].target.value, 75);
  });
}

test("records that were never stamped and already differ settle the same on both devices", () => {
  for (const [title, goalValue] of [["Alpha", 75], ["Zeta", 75], ["Alpha", 7], ["Zeta", 700]]) {
    const raw = shared({ syncMeta: undefined, plans: [plan({ title })] });
    raw.progressTrackers[0].goalValue = goalValue;
    settle(safeMigrate(shared({ syncMeta: undefined })), safeMigrate(raw));
  }
});

test("a later plan rename doesn't bring back the old figure on a created goal", () => {
  const rawA = shared();
  rawA.plans[0].title = "Renamed on A";
  rawA.syncMeta.updated["p|p1"] = sec(T0 + 4 * HOUR);
  const rawB = shared();
  rawB.progressTrackers[0].goalValue = 75;
  rawB.syncMeta.updated["k|t1"] = sec(T0 + 3 * HOUR);
  const m = settle(safeMigrate(rawA), safeMigrate(rawB));
  assert.equal(m.plans[0].title, "Renamed on A");
  assert.equal(trackerTarget(m, m.progressTrackers[0]).value, 75);
});

test("a tracker whose plan moved to another goal offline follows the newer link on both devices", () => {
  const over = { goals: [goal(), goal({ id: "g2" })], plans: [plan({ goalId: "g2" })] };
  const raw = shared(over);
  raw.plans[0].goalId = "g1";
  raw.syncMeta.updated["p|p1"] = sec(T0 + 5 * 60_000);
  const a = safeMigrate(shared(over));
  const b = safeMigrate(raw);
  bothWays(side(a, T0), side(b, T0), (m) => {
    assert.equal(m.plans[0].goalId, "g1");
    assert.equal(m.progressTrackers[0].goalId, "g1");
  });
});

test("an unconverted copy with the same stamps never wipes the converted one", () => {
  // cloudSync's push merges with the stored cloud document as it is.
  for (const syncMeta of [undefined, { updated: { "p|p1": sec(T0), "k|t1": sec(T0), "g|g1": sec(T0) } }]) {
    const over = { goals: [goal()], plans: [plan({ goalId: "g1" }), plan({ id: "p2" })],
      progressTrackers: [tracker(), tracker({ id: "t2", planId: "p2" })], syncMeta };
    const raw = shared(over);
    bothWays(side(safeMigrate(shared(over)), T0), side(raw, T0 + 48 * HOUR), (m) => {
      assert.deepEqual(m.goals.find((g) => g.id === "g1").target, target70);
      assert.equal(m.plans.find((p) => p.id === "p2").goalId, "goal_p2");
      assert.deepEqual(m.progressTrackers.map((t) => t.goalId), ["g1", "goal_p2"]);
    });
  }
});

// ── Trackers without a plan ─────────────────────────────────────────────────

test("a goal-owned tracker with no plan survives load and validation, with its entries", () => {
  const raw = clone({
    ...v2({
      goals: [goal()],
      progressTrackers: [tracker({ planId: "", goalId: "g1" }), tracker({ id: "t2", planId: "", goalId: "g1" })],
      metricEntries: [
        { id: "e1", planId: "", trackerId: "t2", value: 80, date: "2026-12-01" },
        { id: "e2", planId: "", value: 80, date: "2026-12-01" },
      ],
    }),
    modelVersion: 3,
  });
  assert.deepEqual(migrate(raw).progressTrackers.map((t) => t.id), ["t1", "t2"]);
  const loaded = safeMigrate(raw);
  assert.ok(loaded);
  assert.equal(loaded.progressTrackers[0].planId, "");
  assert.equal(loaded.progressTrackers[0].goalId, "g1");
  // e2 names neither a plan nor a tracker, so there is nothing to attach it to.
  assert.deepEqual(loaded.metricEntries.map((e) => [e.id, e.trackerId]), [["e1", "t2"]]);
  assert.equal(validateSchedule(loaded).success, true);
});

test("a tracker left with neither a plan nor a goal is kept; one that never said is rejected", () => {
  // deleteGoal leaves a goal-only tracker like this, with its figures and entries.
  for (const over of [{ planId: "" }, { planId: "", goalId: "" }]) {
    const s = { ...emptySchedule(), progressTrackers: [tracker(over)] };
    assert.deepEqual(migrate(s).progressTrackers.map((t) => [t.planId, t.goalId]), [["", undefined]]);
    assert.equal(validateSchedule(s).success, true);
  }
  const s = { ...emptySchedule(), progressTrackers: [tracker({ planId: undefined, goalId: "g1" })] };
  assert.equal(migrate(s).progressTrackers.length, 0);
  assert.equal(validateSchedule(s).success, false);
});

// ── Ongoing plans become routines ───────────────────────────────────────────
// September 2026: the 1st is a Tuesday.

const NOW = new Date("2026-09-20T12:00:00");
const event = (id, date, over = {}) => ({ id, taskId: "eat", completedAt: new Date(`${date}T08:00:00`).toISOString(), completionType: "task", ...over });
const task = (id, over = {}) => ({ id, title: id, planId: "diet", startTime: "08:00 AM", endTime: "09:00 AM", ...over });
const milestone = (id, over = {}) => ({
  id, planId: "diet", title: id, startDate: "2026-09-01", plannedDurationDays: 30, plannedEndDate: "2026-09-30",
  status: "active", linkedActivities: [], linkedTrackers: [], linkedRituals: [],
  createdAt: iso(T0), updatedAt: iso(T0), sortOrder: 0, ...over,
});
/** The seeded Diet plan (scheduleMigrate.ts, defaultPlans), in use: no end date. */
const diet = (over = {}) => ({
  id: "diet", title: "Diet", description: "Track meals, hydration, and daily nutrition.", category: "health",
  emoji: "sleep", color: "emerald", items: [], metaFields: ["Calories", "Protein"], ...over,
});
const week = (byDay = {}) => ({ ...emptySchedule().activities, ...byDay });
const dietActivities = () => week({
  monday: [task("eat", { completionHistory: [event("e1", "2026-09-07"), event("e2", "2026-09-14")] }), task("cook")],
  wednesday: [task("eat", { completionHistory: [event("e3", "2026-09-09")] })],
  friday: [task("loose", { planId: "" })],
});
const seeded = (over = {}) => clone(v2({
  plans: [diet()],
  progressTrackers: [
    tracker({ id: "diet-tracker-calories", planId: "diet", title: "Calories", goalValue: 2000 }),
    tracker({ id: "diet-tracker-protein", planId: "diet", title: "Protein", goalValue: undefined }),
  ],
  activities: dietActivities(),
  ...over,
}));
const allTasks = (s) => DAYS.flatMap((d) => s.activities[d].map((t) => ({ day: d, ...t })));
const eventsByCopy = (s) => Object.fromEntries(allTasks(s).map((t) => [`${t.day}|${t.id}`, t.completionHistory]));
const stateOf = (s, m) => calculateMilestoneState({
  milestone: m, plan: s.plans.find((p) => p.id === m.planId), activities: s.activities,
  goals: s.goals, trackers: s.progressTrackers, metricEntries: s.metricEntries, milestones: s.milestones, now: NOW,
});

test("seeded Diet plan converts without loss", () => {
  const raw = seeded();
  const out = safeMigrate(clone(raw));
  assert.deepEqual(clone(eventsByCopy(out)), clone(eventsByCopy(raw)));
  assert.deepEqual(allTasks(out).map((t) => [t.day, t.id, t.planId, t.routineId]), [
    ["monday", "eat", "", "rt_diet"], ["monday", "cook", "", "rt_diet"],
    ["wednesday", "eat", "", "rt_diet"], ["friday", "loose", "", undefined],
  ]);
  assert.equal(out.goals[0].target.trackerId, "diet-tracker-calories");
  assert.deepEqual(out.progressTrackers.map((t) => [t.planId, t.goalId]), [["diet", "goal_diet"], ["diet", "goal_diet"]]);
  assert.deepEqual(out.routines, [{
    id: "rt_diet", title: "Diet", icon: "sleep", description: "Track meals, hydration, and daily nutrition.",
    goalId: "goal_diet", sortOrder: 0,
  }]);
});

test("plan without milestones is hidden and its routine sits under the goal", () => {
  const out = migrateTargetsToGoals(seeded({ goals: [goal()], plans: [diet({ goalId: "g1" })] }));
  assert.equal(out.plans.length, 1);
  assert.equal(out.plans[0].convertedToRoutineId, "rt_diet");
  assert.equal(out.plans[0].endDate, undefined);
  assert.equal(isListedPlan(out.plans[0]), false);
  assert.equal(out.routines[0].goalId, "g1");
});

test("plan with milestones stays dated and listed, with endDate = latest milestone end, and milestones link the moved tasks", () => {
  const out = migrateTargetsToGoals(seeded({ milestones: [
    milestone("late", { plannedEndDate: "2026-11-15", linkedActivities: ["eat"] }), milestone("early"),
    milestone("bad", { plannedEndDate: "someday" }),
  ] }));
  assert.equal(out.plans[0].endDate, "2026-11-15");
  assert.equal(out.plans[0].convertedToRoutineId, undefined);
  assert.equal(isListedPlan(out.plans[0]), true);
  assert.deepEqual(out.milestones.map((m) => m.linkedActivities), [["eat", "cook"], ["eat", "cook"], ["eat", "cook"]]);
});

test("a plan whose milestones have no valid end stays undated and listed", () => {
  const out = migrateTargetsToGoals(seeded({ milestones: [milestone("m", { plannedEndDate: "2026-99-99" })] }));
  assert.equal("endDate" in out.plans[0], false);
  assert.equal(out.plans[0].convertedToRoutineId, undefined);
  assert.equal(migrateTargetsToGoals(out), out);
});

test("a dated plan is untouched", () => {
  const input = seeded({ plans: [diet({ endDate: "2026-12-31" })], progressTrackers: [] });
  assert.equal(convertOngoingPlans(input), input);
});

test("paused and completed plans are untouched", () => {
  for (const status of ["paused", "completed"]) {
    const input = seeded({ plans: [diet({ status })], milestones: [milestone("m")] });
    assert.equal(convertOngoingPlans(input), input);
    assert.deepEqual(safeMigrate(clone(input)).activities.monday.map((t) => t.planId), ["diet", "diet"]);
  }
});

test("a plan with no tasks, or only commitments, is untouched", () => {
  for (const activities of [week(), week({ monday: [task("fast", { taskType: "commitment" })] })]) {
    const input = seeded({ activities });
    assert.equal(convertOngoingPlans(input), input);
  }
});

test("commitments stay on their plan when its tasks move", () => {
  const out = migrateTargetsToGoals(seeded({
    activities: week({ monday: [task("fast", { taskType: "commitment" }), task("eat")] }), milestones: [milestone("m")],
  }));
  assert.deepEqual(out.activities.monday.map((t) => [t.planId, t.routineId]), [["diet", undefined], ["", "rt_diet"]]);
  assert.deepEqual(out.milestones[0].linkedActivities, ["eat"]);
});

const oneOff = (id, over = {}) => task(id, { recurrence: { type: "once", dateISO: "2026-09-07" }, ...over });
const finished = (id) => oneOff(id, { completionHistory: [event(`${id}-done`, "2026-09-07", { taskId: id })] });

test("one-off tasks stay on their plan; only repeating ones move", () => {
  const out = migrateTargetsToGoals(seeded({ activities: week({ monday: [oneOff("party"), task("eat")] }), milestones: [milestone("m")] }));
  assert.deepEqual(out.activities.monday.map((t) => [t.planId, t.routineId]), [["diet", undefined], ["", "rt_diet"]]);
  assert.equal(out.plans[0].endDate, out.milestones[0].plannedEndDate, "a plan with milestones is dated whatever stays on it");
});

test("a plan holding only one-offs and commitments is untouched, finished or not", () => {
  for (const monday of [[oneOff("a")], [finished("a")], [finished("a"), task("fast", { taskType: "commitment" })]]) {
    const input = seeded({ activities: week({ monday }) });
    assert.equal(convertOngoingPlans(input), input);
  }
});

test("a plan is hidden only when all that stays on it is finished one-offs", () => {
  const steps = (done) => oneOff("s", { subtasks: [{ id: "x", task: "X", mark: { done, at: "2026-09-07T10:00:00.000Z" } }] });
  const cases = [
    [[finished("a")], true],
    [[steps(true)], true],
    [[oneOff("a", { completed: true })], true],
    [[steps(false)], false],
    [[oneOff("a")], false],
    [[oneOff("a", { recurrence: { type: "once", dateISO: "2020-01-01" } })], false],
    [[oneOff("a", { completionHistory: [event("m", "2026-09-07", { completionType: "missed" })] })], false],
    [[finished("a"), oneOff("b")], false],
    [[task("fast", { taskType: "commitment" })], false],
  ];
  for (const [left, hidden] of cases) {
    const input = seeded({ activities: week({ monday: [task("eat"), ...left] }) });
    const out = migrateTargetsToGoals(clone(input));
    assert.equal(out.activities.monday[0].routineId, "rt_diet");
    assert.equal(out.plans[0].convertedToRoutineId, hidden ? "rt_diet" : undefined, JSON.stringify(left));
    if (!hidden) assert.equal(convertOngoingPlans(input).plans[0], input.plans[0], "the plan stays as it was: listed and undated");
    assert.equal(migrateTargetsToGoals(out), out);
    assert.equal(convertOngoingPlans(out), out);
  }
});

test("a task that used the plan's own steps keeps them", () => {
  const items = [{ id: "s1", task: "Plan meals" }, { id: "s2", task: "Shop" }];
  const input = seeded({
    plans: [diet({ items })],
    activities: week({ monday: [
      task("eat", { completedSubtaskIds: ["s1", "s2"] }),
      task("some", { completedSubtaskIds: ["s1"] }),
      task("own", { subtasks: [] }),
    ] }),
  });
  const out = migrateTargetsToGoals(input);
  input.activities.monday.forEach((before, i) => {
    const after = out.activities.monday[i];
    assert.deepEqual(getTaskCheckableItems(after, null), getTaskCheckableItems(before, input.plans[0]));
    assert.equal(subtaskModeOf(after), subtaskModeOf(before));
    assert.equal(isTaskCompleted(after, getTaskCheckableItems(after, null).length), isTaskCompleted(before, getTaskCheckableItems(before, input.plans[0]).length));
  });
});

test("a routine takes the plan's icon only when it is a known one, and sorts after the others", () => {
  const out = convertOngoingPlans(seeded({ plans: [diet({ emoji: "🥗" })], routines: [{ id: "rt_x", title: "X", sortOrder: 4 }] }));
  assert.deepEqual(out.routines[1], { id: "rt_diet", title: "Diet", description: diet().description, sortOrder: 5 });
});

test("converting ongoing plans is idempotent and uses no clock", (t) => {
  const input = seeded({
    plans: [diet(), diet({ id: "workout", title: "Workout", emoji: "barbell" })],
    milestones: [milestone("m")],
    activities: week({ monday: [task("eat"), task("lift", { planId: "workout" })] }),
  });
  t.mock.timers.enable({ apis: ["Date"], now: T0 });
  const once = migrateTargetsToGoals(clone(input));
  assert.equal(migrateTargetsToGoals(once), once);
  t.mock.timers.setTime(T0 + 5 * HOUR);
  assert.equal(JSON.stringify(migrateTargetsToGoals(clone(input))), JSON.stringify(once));
});

test("every changed or created record is stamped under its own sync key, and nothing else", () => {
  const out = migrateTargetsToGoals(seeded({
    goals: [goal({ target: { kind: "done" } })], plans: [diet({ goalId: "g1" })], progressTrackers: [], milestones: [milestone("m")],
    syncMeta: { updated: { "a|monday|eat": 100 } },
  }));
  assert.deepEqual(out.syncMeta.updated, {
    "a|monday|eat": 100.5, "a|monday|cook": 0.5, "a|wednesday|eat": 0.5, "rt|rt_diet": 0.5, "m|m": 0.5, "p|diet": 0.5,
  });
});

test("milestone progress and consistency are the same before and after conversion", () => {
  const items = [{ id: "s1", task: "Plan meals" }, { id: "s2", task: "Shop" }];
  for (const over of [{}, { plans: [diet({ items })] }]) {
    const before = seeded({
      milestones: [
        milestone("m"),
        milestone("next", { startDate: "2026-10-01", plannedEndDate: "2026-10-30", sortOrder: 1 }),
        // An old hand link to another plan's task, which no figure reads.
        milestone("other", { planId: "run", linkedActivities: ["eat"] }),
      ],
      ...over,
    });
    before.plans.push(plan({ id: "run", goalId: "g1" }));
    before.activities.tuesday = [task("jog", { planId: "run" })];
    const after = migrateTargetsToGoals(clone(before));
    assert.equal(after.routines.length, 1);
    before.milestones.forEach((m, i) => {
      const was = stateOf(before, m);
      assert.ok(was.hasData);
      assert.deepEqual(stateOf(after, after.milestones[i]), was);
    });
    before.plans.forEach((p, i) => assert.deepEqual(
      calculatePlanProgress(after.plans[i], after.milestones, after.activities),
      calculatePlanProgress(p, before.milestones, before.activities),
    ));
    if (!over.plans) assert.ok(stateOf(before, before.milestones[0]).consistency > 0);
  }
});

test("a task added to the routine afterwards counts toward the milestone", () => {
  const out = migrateTargetsToGoals(seeded({ milestones: [milestone("m")] }));
  const activities = { ...out.activities, tuesday: [task("new", { planId: "", routineId: routineIdForPlan("diet") })] };
  assert.deepEqual(autoTaskIds(out.milestones[0], activities).sort(), ["cook", "eat", "new"]);
});

test("a milestone with a routine linked before M2 still counts it after v1 → v3", () => {
  const raw = seeded({
    milestones: [milestone("m", { linkedRituals: ["water"] })],
    rituals: [{ id: "water", title: "Water", time: "09:00" }],
    ritualCompletions: [{ id: "w1", ritualId: "water", date: "2026-12-07" }],
    plans: [diet({ endDate: "2026-12-31" })],
  });
  delete raw.modelVersion;
  const out = safeMigrate(raw);
  assert.deepEqual(out.milestones[0].linkedActivities, ["water"]);
  assert.deepEqual(autoTaskIds(out.milestones[0], out.activities).sort(), ["cook", "eat", "water"]);
});

test("the oldest stored shape converts too, keeping the diet list as steps", () => {
  const activities = Object.fromEntries(DAYS.map((d) => [d, []]));
  activities.monday = [task("eat")];
  const out = safeMigrate({ activities, diet: [{ id: "s1", task: "Breakfast" }], workout: [] });
  assert.equal(out.plans.find((p) => p.id === "diet").convertedToRoutineId, "rt_diet");
  assert.equal(out.plans.find((p) => p.id === "workout").convertedToRoutineId, undefined);
  assert.equal(out.activities.monday[0].routineId, "rt_diet");
  assert.deepEqual(out.activities.monday[0].subtasks.map((s) => s.task), ["Breakfast"]);
});

// ── Ongoing plans on two devices ────────────────────────────────────────────

const stamped = (over = {}) => seeded({
  milestones: [milestone("m")],
  syncMeta: { updated: {
    "p|diet": sec(T0), "m|m": sec(T0), "a|monday|eat": sec(T0), "a|monday|cook": sec(T0), "a|wednesday|eat": sec(T0),
  } },
  ...over,
});
/** Both devices as the local side, each with either clock ahead: one result. */
function converge(a, b) {
  const all = [[T0, T0 + HOUR], [T0 + HOUR, T0]].flatMap(([mine, theirs]) => [
    mergeSchedules(side(a, mine), side(b, theirs)), mergeSchedules(side(b, mine), side(a, theirs)),
  ]);
  const pick = (m) => clone({ plans: m.plans, routines: m.routines, milestones: m.milestones, activities: m.activities });
  for (const m of all) assert.deepEqual(pick(m), pick(all[0]));
  // Merging the result again with either side changes nothing.
  for (const s of [a, b]) assert.deepEqual(pick(mergeSchedules(side(all[0], T0), side(s, T0))), pick(all[0]));
  return all[0];
}

test("two devices converting the same ongoing plan merge to the same thing", () => {
  const a = safeMigrate(stamped());
  const m = converge(a, safeMigrate(stamped()));
  assert.deepEqual(clone(m.routines), clone(a.routines));
  assert.deepEqual(clone(m.activities), clone(a.activities));
  assert.deepEqual(clone(m.plans), clone(a.plans));
});

test("a task edited on an unmigrated device after the other converted keeps the edit and the routine", () => {
  const raw = stamped();
  raw.activities.monday[0].title = "Eat well";
  raw.activities.monday[0].completionHistory.push(event("e4", "2026-09-21"));
  raw.syncMeta.updated["a|monday|eat"] = sec(T0 + 2 * HOUR);
  const a0 = safeMigrate(stamped());
  const a = stampSchedule(a0, { ...a0, activities: { ...a0.activities, wednesday: [{ ...a0.activities.wednesday[0], title: "Lunch" }] } }, T0 + HOUR);
  const m = converge(a, safeMigrate(raw));
  const [eat] = m.activities.monday;
  assert.deepEqual([eat.title, eat.planId, eat.routineId], ["Eat well", "", "rt_diet"]);
  assert.deepEqual(eat.completionHistory.map((e) => e.id), ["e1", "e2", "e4"]);
  assert.equal(m.activities.wednesday[0].title, "Lunch");
  assert.equal(m.routines.length, 1);
});

test("a plan renamed offline gives its new name to the routine on both devices", () => {
  for (const title of ["A diet", "Zen diet"]) {
    const raw = stamped({ plans: [diet({ title })] });
    raw.syncMeta.updated["p|diet"] = sec(T0 + 2 * HOUR);
    const m = converge(safeMigrate(stamped()), safeMigrate(raw));
    assert.equal(m.routines[0].title, title);
  }
});

test("a plan paused on an unmigrated device takes its tasks back, so paused work stays paused", () => {
  for (const milestones of [[milestone("m")], []]) {
    const raw = pausePlan(stamped({ milestones }), "diet");
    raw.syncMeta.updated["p|diet"] = sec(T0 + 2 * HOUR);
    const m = converge(safeMigrate(stamped({ milestones })), safeMigrate(raw));
    assert.equal(m.plans[0].status, "paused");
    assert.equal(isListedPlan(m.plans[0]), true);
    for (const t of allTasks(m).filter((x) => x.id !== "loose")) assert.deepEqual([t.planId, t.routineId], ["diet", undefined]);
  }
});

test("a milestone added on an unmigrated device keeps its plan listed and dated", () => {
  for (const renamed of [false, true]) {
    const rawA = stamped({ milestones: [] });
    if (renamed) {
      rawA.plans[0].title = "Food";
      rawA.syncMeta.updated["p|diet"] = sec(T0 + 3 * HOUR);
    }
    const raw = stamped();
    raw.syncMeta.updated["m|m"] = sec(T0 + 2 * HOUR);
    const b = safeMigrate(raw);
    const m = converge(safeMigrate(rawA), b);
    assert.equal(m.plans[0].convertedToRoutineId, undefined);
    assert.equal(m.plans[0].endDate, b.milestones[0].plannedEndDate);
  }
});

test("pausing a plan that stayed listed after converting leaves its routine alone", () => {
  const raw = () => {
    const s = stamped({ milestones: [] });
    s.activities.monday.push(oneOff("party"));
    return s;
  };
  const a = safeMigrate(raw());
  const b = pausePlan(safeMigrate(raw()), "diet");
  b.syncMeta.updated["p|diet"] = sec(T0 + 2 * HOUR);
  const m = converge(a, b);
  assert.equal(m.plans[0].status, "paused");
  assert.equal(m.activities.monday.find((t) => t.id === "eat").routineId, "rt_diet");
  assert.equal(m.activities.monday.find((t) => t.id === "party").planId, "diet");
});

test("an unfinished one-off or commitment added offline brings its hidden plan back, undated", () => {
  for (const added of [oneOff("party"), task("fast", { taskType: "commitment" })]) {
    const raw = stamped({ milestones: [] });
    raw.activities.monday.push(added);
    raw.syncMeta.updated[`a|monday|${added.id}`] = sec(T0 + 2 * HOUR);
    const m = converge(safeMigrate(stamped({ milestones: [] })), safeMigrate(raw));
    assert.equal(isListedPlan(m.plans[0]), true);
    assert.equal(m.plans[0].endDate, undefined);
    assert.equal(m.activities.monday.find((t) => t.id === "eat").routineId, "rt_diet");
  }
});

test("a plan stays hidden when the other copy only lost an old completion to the cloud's history trim", () => {
  const raw = (left) => {
    const s = stamped({ milestones: [] });
    s.activities.monday.push(left);
    return s;
  };
  const full = safeMigrate(raw(finished("party")));
  const trimmed = safeMigrate(raw(oneOff("party")));
  assert.equal(full.plans[0].convertedToRoutineId, "rt_diet");
  assert.equal(converge(full, trimmed).plans[0].convertedToRoutineId, "rt_diet");
  // The same, on a device that only ever sees trimmed copies.
  const hiddenTrimmed = clone(full);
  for (const t of hiddenTrimmed.activities.monday) if (t.id === "party") delete t.completionHistory;
  assert.equal(converge(hiddenTrimmed, trimmed).plans[0].convertedToRoutineId, "rt_diet");
});

test("a milestone moved on an unmigrated device gives the plan its new end", () => {
  for (const days of [20, 60]) {
    const raw = stamped({ milestones: [milestone("m", { plannedDurationDays: days })] });
    raw.syncMeta.updated["m|m"] = sec(T0 + 2 * HOUR);
    const m = converge(safeMigrate(stamped()), safeMigrate(raw));
    assert.equal(m.plans[0].endDate, m.milestones[0].plannedEndDate);
  }
});

// ── Readers: unedited data looks the same after migrating ───────────────────

test("migrated, unedited data gives the same figures, colours, pace and milestone health", async () => {
  const { buildTrackerStat } = await import("@/packages/core/lib/trackerStats.ts");
  const { plannedTrackerPath, planGap } = await import("@/packages/core/lib/milestoneTargets.ts");
  const { milestoneCriteria } = await import("@/packages/core/lib/milestoneCriteria.ts");
  const today = "2026-09-29";
  const now = new Date(`${today}T12:00:00`);
  const log = (trackerId, values) => values.map((value, i) => ({
    id: `${trackerId}-${i}`, planId: "p1", trackerId, value, date: `2026-09-${String(1 + i * 7).padStart(2, "0")}`,
  }));
  const before = v2({
    plans: [plan()],
    progressTrackers: [
      // The finish line, a second target, a direction only, and no direction at all.
      tracker({ startingValue: 80 }),
      tracker({ id: "t2", title: "Protein", unit: "g", goalValue: 150, goalDirection: "increase_good" }),
      tracker({ id: "t3", title: "Waist", unit: "cm", goalValue: undefined }),
      tracker({ id: "t4", title: "Steps", goalValue: undefined, goalDirection: undefined }),
    ],
    metricEntries: [
      ...log("t1", [80, 79, 78, 77.5, 77]), ...log("t2", [90, 100, 110, 120, 125]),
      ...log("t3", [90, 89, 88, 87, 86]), ...log("t4", [5, 6, 7, 8, 9]),
    ],
    milestones: [
      milestone("m1", { planId: "p1", startDate: "2026-09-01", plannedEndDate: "2026-10-15", trackerTargets: { t1: 75, t2: 120 }, linkedTrackers: ["t1", "t2"] }),
      milestone("m2", { planId: "p1", startDate: "2026-10-16", plannedEndDate: "2026-12-31", linkedTrackers: ["t1"], trackerTargets: { t1: 71, t3: 80 } }),
    ],
  });
  const read = (s) => ({
    trackers: s.progressTrackers.map((t) => {
      const path = plannedTrackerPath(t, s.goals, s.milestones, s.metricEntries);
      const { tracker: _, ...stat } = buildTrackerStat(t, s.goals, s.metricEntries, today);
      return { target: trackerTarget(s, t), stat, path, gap: planGap(t, s.goals, path, s.metricEntries, today) };
    }),
    milestones: s.milestones.map((m) => ({
      state: calculateMilestoneState({
        milestone: m, plan: s.plans[0], activities: s.activities, goals: s.goals, trackers: s.progressTrackers,
        metricEntries: s.metricEntries, milestones: s.milestones, now,
      }),
      criteria: milestoneCriteria(m, { activities: s.activities, goals: s.goals, trackers: s.progressTrackers, metricEntries: s.metricEntries }, now),
    })),
  });
  const after = migrateTargetsToGoals(before);
  assert.equal(after.goals[0].target.trackerId, "t1");
  const legacy = read(before);
  assert.deepEqual(read(after), legacy);
  // Guards against comparing nothing with nothing.
  assert.equal(legacy.trackers[0].stat.trend.state, "positive");
  assert.equal(legacy.trackers[3].stat.trend.state, "neutral");
  assert.ok(legacy.milestones[0].state.paceGap);

  // The plan's only tracker, whose overall figure is what the milestones spread.
  const bare = before.milestones.map((m) => ({ ...m, linkedTrackers: [], trackerTargets: undefined }));
  const only = v2({ ...before, progressTrackers: [tracker({ startingValue: 80 })], milestones: bare });
  assert.deepEqual(read(migrateTargetsToGoals(only)), read(only));
  assert.equal(read(only).milestones[1].state.metricTargetValue, 70);
  assert.ok(read(only).milestones[0].state.paceGap);

  // A finish-line tracker whose direction was never chosen stays neutral too.
  const undirected = v2({ ...only, progressTrackers: [tracker({ goalValue: 200, goalDirection: undefined })] });
  const moved = migrateTargetsToGoals(undirected);
  assert.equal(moved.goals[0].target.direction, "increase_good");
  assert.deepEqual(read(moved), read(undirected));
  assert.equal(read(moved).trackers[0].stat.trend.state, "neutral");
});

// ── Ends that follow a plan, across devices ─────────────────────────────────

const WEEK = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const tickEvent = (id, ms) => ({ id, taskId: "lift", completedAt: iso(ms), completionType: "task" });
const everyCopy = (s) => WEEK.flatMap((d) => s.activities[d]).filter((t) => t.id === "lift");
const patchDay = (s, day, patch) => ({
  ...s, activities: { ...s.activities, [day]: s.activities[day].map((t) => (t.id === "lift" ? { ...t, ...patch } : t)) },
});
const daily = (over = {}) => Object.fromEntries(WEEK.map((d) => [d, [
  { id: "lift", title: "Lift", startTime: "7:00 AM", endTime: "8:00 AM", planId: "p1", completionHistory: [], ...over },
]]));
const extendPlan = (s, endDate) => {
  const { title, startDate, emoji, color } = s.plans[0];
  return updatePlan(s, "p1", { title, description: "", startDate, endDate, icon: emoji, color, goalId: "" });
};
/** One record both devices hold, stamped at T0. */
const sharedStart = (over) => stampSchedule(emptySchedule(), { ...emptySchedule(), ...over }, T0);
const syncedEnds = (a, b, check) => {
  for (const [x, y] of [[0, HOUR], [HOUR, 0]]) bothWays(side(a, T0 + x), side(b, T0 + y), check);
};

test("a plan extended on one device moves every weekday, also one ticked on the other", () => {
  const start = sharedStart({ plans: [plan({ endDate: "2026-12-25" })], activities: daily({ activeUntil: "2026-12-25" }) });
  const extend = (s, ms) => stampSchedule(s, extendPlan(s, "2027-01-29"), ms);
  const tick = (s, ms) => stampSchedule(s, patchDay(s, "monday", { completed: true, completionHistory: [tickEvent("m", ms)] }), ms);
  for (const [extended, ticked] of [[T0 + HOUR, T0 + 2 * HOUR], [T0 + 2 * HOUR, T0 + HOUR]]) {
    const a = extend(start, extended);
    assert.ok(everyCopy(a).every((t) => t.activeUntil === "2027-01-29"));
    const b = tick(start, ticked);
    syncedEnds(a, b, (m) => {
      assert.deepEqual(everyCopy(m).map((t) => t.activeUntil), WEEK.map(() => "2027-01-29"));
      assert.equal(m.activities.monday[0].completionHistory.length, 1, "the tick is kept");
      // Neither device's older copy can undo it.
      for (const old of [a, b]) bothWays(side(m, T0), side(old, T0 + 9 * HOUR), (again) => {
        assert.ok(everyCopy(again).every((t) => t.activeUntil === "2027-01-29"));
      });
    });
  }
});

test("a task given its own earlier end keeps it when the plan is extended elsewhere", () => {
  const start = sharedStart({ plans: [plan({ endDate: "2026-12-25" })], activities: daily({ activeUntil: "2026-12-25" }) });
  const own = (s, iso, ms) => stampSchedule(s, WEEK.reduce((acc, d) => patchDay(acc, d, { activeUntil: iso }), s), ms);
  const a = stampSchedule(start, extendPlan(start, "2027-01-29"), T0 + HOUR);
  // Set on the device that didn't extend it.
  syncedEnds(a, own(start, "2026-12-10", T0 + 2 * HOUR), (m) => {
    assert.ok(everyCopy(m).every((t) => t.activeUntil === "2026-12-10"));
  });
  // Set back to the old end on the device that did, where it is a choice.
  syncedEnds(own(a, "2026-12-25", T0 + 2 * HOUR), start, (m) => {
    assert.ok(everyCopy(m).every((t) => t.activeUntil === "2026-12-25"));
  });
});

test("a tick made offline doesn't revive a task that ended with its paused plan", () => {
  const start = sharedStart({
    plans: [plan({ endDate: "2026-12-25" })],
    routines: [{ id: "rt_p1", title: "Cut", sortOrder: 0 }],
    activities: daily({ planId: "", routineId: "rt_p1" }),
  });
  for (const gap of [MIN, 0]) {
    const paused = stampSchedule(start, pausePlan(start, "p1"), T0 + HOUR);
    const a = stampSchedule(paused, deletePlan(paused, "p1", "2026-09-29"), T0 + HOUR + gap);
    const end = a.activities.monday[0].activeUntil;
    assert.ok(end, "deleting ended it");
    const tickedAt = T0 + 5 * HOUR;
    const b = stampSchedule(start, patchDay(start, "monday", { completed: true, completionHistory: [tickEvent("m", tickedAt)] }), tickedAt);
    syncedEnds(a, b, (m) => {
      assert.deepEqual(m.plans, []);
      assert.deepEqual(everyCopy(m).map((t) => t.activeUntil), WEEK.map(() => end));
      assert.deepEqual(m.activities.monday[0].completionHistory.map((e) => e.id), ["m"], "the tick is kept");
      bothWays(side(m, T0), side(b, T0 + 9 * HOUR), (again) => assert.equal(again.activities.monday[0].activeUntil, end));
    });
  }
});

test("a task brought back after its plan was deleted stays back", () => {
  const start = sharedStart({
    plans: [plan({ status: "paused" })], routines: [{ id: "rt_p1", title: "Cut", sortOrder: 0 }],
    activities: daily({ planId: "", routineId: "rt_p1" }),
  });
  const a = stampSchedule(start, deletePlan(start, "p1", "2026-09-29"), T0 + HOUR);
  const b = stampSchedule(a, WEEK.reduce((acc, d) => patchDay(acc, d, { activeUntil: undefined }), a), T0 + 2 * HOUR);
  syncedEnds(a, b, (m) => assert.ok(everyCopy(m).every((t) => t.activeUntil === undefined)));
});

test("an end set by hand on a running plan's routine task isn't put back by deleting the plan", () => {
  const start = sharedStart({
    plans: [plan()], routines: [{ id: "rt_p1", title: "Cut", sortOrder: 0 }],
    activities: daily({ planId: "", routineId: "rt_p1", activeUntil: "2026-10-31" }),
  });
  const a = stampSchedule(start, deletePlan(start, "p1", "2026-09-29"), T0 + HOUR);
  const b = stampSchedule(start, WEEK.reduce((acc, d) => patchDay(acc, d, { activeUntil: "2026-11-30" }), start), T0 + 2 * HOUR);
  syncedEnds(a, b, (m) => assert.ok(everyCopy(m).every((t) => t.activeUntil === "2026-11-30")));
});

// ── A plan that isn't running ───────────────────────────────────────────────

test("rule 1: a completed plan's goal is completed, a paused one's is active, and a second run changes nothing", () => {
  for (const [status, expected] of [["completed", "completed"], ["paused", "active"], ["active", "active"], [undefined, "active"]]) {
    const input = clone(v2({ plans: [plan({ status })], progressTrackers: [tracker()] }));
    const out = migrateTargetsToGoals(input);
    assert.equal(out.goals[0].status, expected, String(status));
    assert.deepEqual(migrateTargetsToGoals(clone(input)), out);
    assert.equal(migrateTargetsToGoals(out), out);
    bothWays(side(safeMigrate(input), T0), side(safeMigrate(clone(input)), T0 + HOUR), (m) => assert.equal(m.goals[0].status, expected));
  }
});
