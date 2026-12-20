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

const { addTracker, updateTracker, deleteTrackers } = await import("@/packages/core/lib/trackerMutations.ts");
const { trackerTarget, trackerDirection } = await import("@/packages/core/lib/goalTarget.ts");
const { emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { stampSchedule } = await import("@/packages/core/lib/stampSchedule.ts");
const { applyAssistantBuild } = await import("@/packages/core/lib/ai/assistantBuild.ts");

const OLD = "2026-08-01T00:00:00.000Z";
const goal = (over = {}) => ({
  id: "g1", title: "Get lean", status: "active", createdAt: OLD, updatedAt: OLD, schemaVersion: 1,
  target: { kind: "metric", trackerId: "w", value: 70, direction: "decrease_good" }, ...over,
});
const weight = { id: "w", planId: "p1", goalId: "g1", title: "Weight", type: "number", unit: "kg", goalValue: 70, goalDirection: "decrease_good" };
const steps = { id: "s", planId: "p1", goalId: "g1", title: "Steps", type: "number", goalValue: 8000, goalDirection: "increase_good" };
const plan = (over = {}) => ({ id: "p1", title: "Cut", category: "health", emoji: "barbell", color: "emerald", items: [], goalId: "g1", ...over });
const entry = (trackerId, value) => ({ id: `${trackerId}-${value}`, planId: "p1", trackerId, value, date: "2026-09-01" });
const schedule = (over = {}) => ({
  ...emptySchedule(), goals: [goal()], plans: [plan()], progressTrackers: [weight, steps],
  metricEntries: [entry("w", 80), entry("s", 4000)], events: [], ...over,
});
const find = (s, id) => s.progressTrackers.find((t) => t.id === id);
/** What the plan page's form saves: every field, changed or not. */
const form = (t, over = {}) => ({
  title: t.title, unit: t.unit ?? "", goalValue: t.goalValue, goalDirection: t.goalDirection,
  startingValue: t.startingValue, dailyTarget: t.dailyTarget, cadence: "weekly", ...over,
});

// ── Editing ─────────────────────────────────────────────────────────────────

test("editing the figure updates the tracker and the goal that names it", () => {
  const out = updateTracker(schedule(), "w", form(weight, { goalValue: 68 }));
  assert.equal(find(out, "w").goalValue, 68);
  assert.deepEqual(out.goals[0].target, { kind: "metric", trackerId: "w", value: 68, direction: "decrease_good" });
  assert.ok(out.goals[0].updatedAt > OLD);
  assert.deepEqual(out.events.map((e) => [e.type, e.entityId]), [["GOAL_UPDATED", "g1"]]);
  assert.deepEqual(trackerTarget(out, find(out, "w")), { value: 68, direction: "decrease_good" });
});

test("editing the direction updates both too", () => {
  const out = updateTracker(schedule(), "w", form(weight, { goalDirection: "increase_good" }));
  assert.equal(find(out, "w").goalDirection, "increase_good");
  assert.deepEqual(out.goals[0].target, { kind: "metric", trackerId: "w", value: 70, direction: "increase_good" });
});

test("an edit leaves both copies the same when the tracker's own had drifted", () => {
  const s = schedule({ progressTrackers: [{ ...weight, goalValue: undefined, goalDirection: undefined }] });
  const out = updateTracker(s, "w", { goalValue: 68 });
  assert.equal(find(out, "w").goalValue, 68);
  assert.equal(find(out, "w").goalDirection, "decrease_good");
  assert.deepEqual(out.goals[0].target, { kind: "metric", trackerId: "w", value: 68, direction: "decrease_good" });
});

test("clearing the figure clears that goal's target and keeps the direction", () => {
  for (const cleared of [undefined, NaN]) {
    const out = updateTracker(schedule(), "w", form(weight, { goalValue: cleared }));
    assert.equal(find(out, "w").goalValue, undefined);
    assert.equal(out.goals[0].target, undefined);
    assert.ok(out.goals[0].updatedAt > OLD);
    assert.equal(trackerTarget(out, find(out, "w")), null);
    assert.equal(trackerDirection(out, find(out, "w")), "decrease_good");
  }
});

test("a tracker the goal doesn't name changes only itself", () => {
  const s = schedule();
  for (const goalValue of [9000, undefined]) {
    const out = updateTracker(s, "s", form(steps, { goalValue }));
    assert.equal(find(out, "s").goalValue, goalValue);
    assert.equal(out.goals, s.goals);
    assert.equal(out.events, s.events);
  }
});

test("renaming a tracker doesn't touch its goal", () => {
  const s = schedule();
  const out = updateTracker(s, "w", form(weight, { title: "Body weight", unit: "" }));
  assert.equal(find(out, "w").title, "Body weight");
  assert.equal(find(out, "w").unit, undefined);
  assert.equal(find(out, "w").cadence, "weekly");
  assert.equal(out.goals, s.goals);
  assert.equal(out.events, s.events);
});

test("a figure hidden by a done goal survives an edit that didn't touch it", () => {
  const s = schedule({ goals: [goal({ target: { kind: "done" } })] });
  // The form shows no figure, so that is what it saves.
  const out = updateTracker(s, "w", form(weight, { title: "Body weight", goalValue: undefined }));
  assert.equal(find(out, "w").title, "Body weight");
  assert.equal(find(out, "w").goalValue, 70);
  assert.deepEqual(out.goals[0].target, { kind: "done" });
});

test("updating a tracker that isn't there changes nothing", () => {
  const s = schedule();
  assert.equal(updateTracker(s, "nope", { goalValue: 1 }), s);
});

// ── Deleting ────────────────────────────────────────────────────────────────

test("deleting a tracker removes its entries and clears the goal target naming it", () => {
  const out = deleteTrackers(schedule(), ["w"]);
  assert.deepEqual(out.progressTrackers.map((t) => t.id), ["s"]);
  assert.deepEqual(out.metricEntries.map((e) => e.trackerId), ["s"]);
  assert.equal(out.goals[0].target, undefined);
  assert.ok(out.goals[0].updatedAt > OLD);
  assert.deepEqual(out.events.map((e) => e.type), ["GOAL_UPDATED"]);
});

test("deleting a tracker no goal names leaves the goals alone", () => {
  const s = schedule();
  const out = deleteTrackers(s, ["s"]);
  assert.equal(out.goals, s.goals);
  assert.equal(out.events, s.events);
  assert.equal(deleteTrackers(s, ["nope"]), s);
});

test("undoing a deletion brings the goal target back, and the undo wins a later sync", () => {
  // Both hooks undo by restoring the earlier snapshot through stampSchedule.
  const t = Date.UTC(2026, 8, 1);
  const before = stampSchedule(emptySchedule(), schedule(), t);
  const deleted = stampSchedule(before, deleteTrackers(before, ["w"]), t + 60_000);
  assert.ok(deleted.syncMeta.deleted["k|w"]);
  const undone = stampSchedule(deleted, before, t + 120_000);
  assert.deepEqual(undone.goals[0].target, goal().target);
  assert.deepEqual(trackerTarget(undone, find(undone, "w")), { value: 70, direction: "decrease_good" });
  assert.equal(undone.syncMeta.deleted?.["k|w"], undefined);
  assert.ok(undone.syncMeta.updated["g|g1"] > deleted.syncMeta.updated["g|g1"]);
});

// ── Adding ──────────────────────────────────────────────────────────────────

test("a new tracker joins its plan's goal and never sets the finish line", () => {
  const { goalId: _, ...fresh } = { ...weight, id: "new", goalValue: 60 };
  const s = schedule({ goals: [goal({ target: undefined })] });
  const out = addTracker(s, fresh);
  assert.equal(find(out, "new").goalId, "g1");
  assert.equal(out.goals, s.goals);
  assert.deepEqual(trackerTarget(out, find(out, "new")), { value: 60, direction: "decrease_good" });
});

test("a new tracker on a plan with no goal, or a goal that's gone, has no goalId", () => {
  const { goalId: _, ...fresh } = { ...weight, id: "new" };
  assert.equal("goalId" in find(addTracker(schedule({ plans: [plan({ goalId: undefined })] }), fresh), "new"), false);
  assert.equal("goalId" in find(addTracker(schedule({ plans: [plan({ goalId: "gone" })] }), fresh), "new"), false);
});

test("adding a tracker that's already there changes nothing", () => {
  const s = schedule();
  assert.equal(addTracker(s, { ...weight, goalValue: 1 }), s);
});

test("the assistant's tracker belongs to the goal it builds", () => {
  const out = applyAssistantBuild({
    goal: { goalTitle: "Run 21 km", planTitle: "Half", summary: "", weeks: 8, icon: "run" },
    milestones: [], tasks: [], measure: { label: "Longest run", unit: "km", start: 8, goal: 21 }, startISO: "2026-12-14",
  })(emptySchedule());
  assert.equal(out.progressTrackers[0].goalId, out.goals[0].id);
  assert.equal(out.goals[0].target.trackerId, out.progressTrackers[0].id);
  assert.equal(trackerTarget(out, out.progressTrackers[0]).value, 21);
});
