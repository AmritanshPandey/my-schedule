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

const { migrateTargetsToGoals, goalIdForPlan } = await import("@/packages/core/lib/goalTargetMigration.ts");
const { trackerTarget } = await import("@/packages/core/lib/goalTarget.ts");
const { migrate, safeMigrate, emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { mergeSchedules } = await import("@/packages/core/lib/mergeSchedule.ts");
const { stampSchedule } = await import("@/packages/core/lib/stampSchedule.ts");
const { validateSchedule } = await import("@/packages/core/lib/scheduleSchema.ts");
const { updateGoal, deleteGoal } = await import("@/packages/core/lib/goalMutations.ts");
const { MODEL_VERSION } = await import("@/packages/core/lib/modelVersion.ts");
const { MAX_SCHEDULE_EVENTS } = await import("@/packages/core/lib/scheduleConstants.ts");

// Edits are stamped relative to now: normalizeSyncMeta ages tombstones out.
const T0 = Date.now() - 10 * 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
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
  assert.equal(MODEL_VERSION, 3);
  assert.equal(loaded.modelVersion, 3);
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

test("a tracker with neither a plan nor a goal is still rejected", () => {
  for (const over of [{ planId: "" }, { planId: "", goalId: "" }, { planId: undefined, goalId: "g1" }]) {
    const s = { ...emptySchedule(), progressTrackers: [tracker(over)] };
    assert.equal(migrate(s).progressTrackers.length, 0);
    assert.equal(validateSchedule(s).success, false);
  }
});
