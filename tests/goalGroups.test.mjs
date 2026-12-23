/**
 * Coverage for lib/goalGroups.ts, the Goals tab: every plan and routine shown
 * once, under its goal, with a goal and its only plan shown as one item when
 * they share a name.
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
        return resolveWithTsFallback(url, context, nextResolve);
      }
      throw error;
    }
  },
});

const { selectGoalGroups, goalTargetReading, planRowLabel, planNextLine, addRoutineToGoal } = await import("@/packages/core/lib/goalGroups.ts");
const goalForm = await import("@/packages/core/lib/goalForm.ts");
const { selectGoalPace } = await import("@/packages/core/lib/overview.ts");
const { routinesForGoal } = await import("@/packages/core/lib/planTasks.ts");

const NOW = new Date("2026-09-19T12:00:00");
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const goal = (id, title, over = {}) => ({ id, title, status: "active", createdAt: "", updatedAt: "", schemaVersion: 1, ...over });
const plan = (id, title, over = {}) => ({ id, title, category: "fitness", emoji: "run", color: "emerald", items: [], ...over });
const schedule = (over = {}) => ({
  goals: [], goalConnections: [], plans: [], categories: [], activities: Object.fromEntries(DAYS.map((d) => [d, []])),
  progressTrackers: [], metricEntries: [], milestones: [], routines: [], notes: [], events: [], preferences: {}, ...over,
});
const milestone = (id, planId, plannedEndDate, over = {}) => ({
  id, planId, title: id, startDate: "2026-09-01", plannedEndDate, plannedDurationDays: 7, status: "upcoming", sortOrder: 0, ...over,
});
const routine = (over = {}) => ({ title: "Stretch", time: "08:00", anyTime: true, recurrence: { kind: "daily" }, ...over });

test("each plan is listed once: under its goal, or with no goal", () => {
  const s = schedule({
    goals: [goal("g1", "Run a marathon"), goal("g2", "Old", { status: "completed" })],
    plans: [plan("a", "Base", { goalId: "g1" }), plan("b", "Speed", { goalId: "g1" }), plan("c", "Loose"), plan("d", "Orphan", { goalId: "gone" }), plan("e", "Past", { goalId: "g2" })],
  });
  const r = selectGoalGroups(s, NOW);
  assert.deepEqual(r.active.map((g) => [g.goal.id, g.plans.map((p) => p.id)]), [["g1", ["a", "b"]]]);
  assert.deepEqual(r.finished.map((g) => [g.goal.id, g.plans.map((p) => p.id)]), [["g2", ["e"]]]);
  assert.deepEqual(r.unlinkedPlans.map((p) => p.id), ["c", "d"]);
});

test("a goal and its only plan are one item only when they share a name and nothing else serves the goal", () => {
  const one = (plans, extra = {}) => selectGoalGroups(schedule({ goals: [goal("g1", "Marathon Training")], plans, ...extra }), NOW).active[0].merged?.id;
  assert.equal(one([plan("a", " marathon training ", { goalId: "g1" })]), "a");
  assert.equal(one([plan("a", "Base", { goalId: "g1" })]), undefined);
  assert.equal(one([plan("a", "Marathon Training", { goalId: "g1" }), plan("b", "Speed", { goalId: "g1" })]), undefined);
  const withRoutine = addRoutineToGoal(routine(), "g1", undefined, NOW)(schedule({ goals: [goal("g1", "Marathon Training")], plans: [plan("a", "Marathon Training", { goalId: "g1" })] }));
  assert.equal(selectGoalGroups(withRoutine, NOW).active[0].merged, null);
});

test("a plan sharing its goal's name is labelled by what it is", () => {
  const g = goal("g1", "Spanish");
  assert.equal(planRowLabel(g, plan("a", "Spanish", { endDate: "2026-10-11" })), "Plan until Oct 11");
  assert.equal(planRowLabel(g, plan("a", "Spanish")), "Plan");
  assert.equal(planRowLabel(g, plan("a", "Vocabulary", { endDate: "2026-10-11" })), "Vocabulary");
});

test("the next line names the soonest open milestone, and says when it was due", () => {
  const p = plan("a", "Base");
  const line = (milestones, over = {}) => planNextLine(schedule({ plans: [p], milestones }), { ...p, ...over }, NOW);
  assert.equal(line([milestone("Later", "a", "2026-10-20"), milestone("Soon", "a", "2026-09-27")]), "Next: Soon, Sep 27");
  assert.equal(line([milestone("Late", "a", "2026-09-10")]), "Next: Late, was due Sep 10");
  assert.equal(line([milestone("Today", "a", "2026-09-19")]), "Next: Today, due today");
  assert.equal(line([milestone("Done", "a", "2026-09-10", { status: "completed", completedAt: "2026-09-10" })]), "All milestones done");
  assert.equal(line([]), "No milestones yet");
  assert.equal(line([milestone("Soon", "a", "2026-09-27")], { status: "paused" }), "Paused");
});

test("a target reads as where you are against where you're going", () => {
  const read = (direction, entries, value = 35) => goalTargetReading(schedule({
    goals: [goal("g1", "G", { target: { kind: "metric", trackerId: "t", value, direction } })],
    progressTrackers: [{ id: "t", planId: "", goalId: "g1", title: "Distance", type: "number", unit: "km", startingValue: direction === "decrease_good" ? 45 : 0 }],
    metricEntries: entries.map((v, i) => ({ id: `e${i}`, planId: "", trackerId: "t", value: v, date: "2026-09-18" })),
  }), "g1", NOW);
  assert.deepEqual(read("increase_good", [28]), { text: "28 of 35 km", pct: 80 });
  assert.deepEqual(read("decrease_good", [40]), { text: "40 km now, down to 35 km", pct: 50 });
  assert.deepEqual(read("increase_good", []), { text: "Reach 35 km", pct: null });
  assert.equal(goalTargetReading(schedule({ goals: [goal("g1", "G")] }), "g1", NOW), null);
  assert.deepEqual(goalTargetReading(schedule({ goals: [goal("g1", "G", { target: { kind: "done" } })] }), "g1", NOW), { text: "Just get it done", pct: null });
});

test("a routine made for a goal shows under it", () => {
  let id;
  const s = addRoutineToGoal(routine(), "g1", (x) => { id = x; }, NOW)(schedule({ goals: [goal("g1", "G")] }));
  assert.deepEqual(routinesForGoal(s, "g1", "2026-09-19").map((r) => r.title), ["Stretch"]);
  assert.equal(s.activities.monday[0].id, id);
});

test("a new goal can be made with a known id, so its page can open", () => {
  const { openGoalForm, saveGoal } = goalForm;
  const s = schedule();
  const opened = openGoalForm(s, null);
  assert.equal(saveGoal(s, null, opened, { ...opened, title: "Learn piano" }, "new-1").goals[0].id, "new-1");
});

test("the Overview lists a goal once, however many plans it has", () => {
  const s = schedule({
    goals: [goal("g1", "Run a marathon")],
    plans: [plan("a", "Base", { goalId: "g1" }), plan("b", "Speed", { goalId: "g1" }), plan("c", "Loose")],
  });
  const { rows, totalCount } = selectGoalPace(s, { now: NOW });
  assert.deepEqual(rows.map((r) => r.title).sort(), ["Loose", "Run a marathon"]);
  assert.equal(totalCount, 2);
  const g = rows.find((r) => r.goal);
  assert.equal(g.opensGoal, true);
  const twin = selectGoalPace(schedule({ goals: [goal("g1", "Base")], plans: [plan("a", "Base", { goalId: "g1" })] }), { now: NOW }).rows[0];
  assert.equal(twin.opensGoal, false);
});

test("the Overview's bar is the goal's target, as on the Goals tab, never a milestone's under the goal's name", () => {
  const tracker = { id: "t", planId: "a", goalId: "g1", title: "Words", type: "number", unit: "words", goalValue: 2000, goalDirection: "increase_good" };
  const s = schedule({
    goals: [goal("g1", "Speak Spanish", { target: { kind: "metric", trackerId: "t", metric: "Words", value: 2000, unit: "words", direction: "increase_good" } })],
    plans: [plan("a", "Speak Spanish", { goalId: "g1" }), plan("b", "Kitchen")],
    progressTrackers: [tracker],
    // Progress from 640 to 2,000: 65.22%, shown rounded.
    metricEntries: [{ id: "e0", trackerId: "t", value: 640, date: "2026-09-02" }, { id: "e", trackerId: "t", value: 1527, date: "2026-09-18" }],
    milestones: [milestone("Chat", "a", "2026-09-10"), milestone("Tiles", "b", "2026-09-25")],
  });
  const rows = Object.fromEntries(selectGoalPace(s, { now: NOW }).rows.map((r) => [r.title, r]));
  const onTab = selectGoalGroups(s, NOW).active[0];
  assert.deepEqual(rows["Speak Spanish"].progress, { pct: onTab.target.pct, label: "65%" });
  assert.equal(rows["Speak Spanish"].next, planNextLine(s, s.plans[0], NOW));
  assert.equal(rows["Speak Spanish"].next, "Next: Chat, was due Sep 10");
  const kitchen = rows.Kitchen;
  if (kitchen.progress) assert.match(kitchen.progress.label, /% of milestone$/);
});
