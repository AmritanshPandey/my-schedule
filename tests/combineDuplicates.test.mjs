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

const { combineDuplicateTasks } = await import("@/packages/core/lib/combineDuplicates.ts");
const { getSlots } = await import("@/packages/core/lib/taskMutations.ts");

const empty = () => ({ plans: [], categories: [], milestones: [], notes: [], activities: { monday: [], tuesday: [], wednesday: [], thursday: [], friday: [], saturday: [], sunday: [] }, preferences: {} });
const slot = (startTime, endTime) => ({ startTime, endTime });
const gym = (id, startTime, endTime, over = {}) => ({ id, title: "Gym", planId: "p", categoryId: "c", startTime, endTime, ...over });
const ev = (taskId, completedAt, completionType = "task", extra = {}) => ({ id: `${taskId}-${completedAt}`, taskId, completedAt, completionType, ...extra });
const allIds = (s) => new Set(Object.values(s.activities).flat().map((t) => t.id));

test("a block split across days becomes one task, each day keeping its time", () => {
  const s = empty();
  s.activities.monday = [gym("b", "06:00 AM", "07:00 AM")];
  s.activities.wednesday = [gym("a", "07:00 AM", "08:00 AM")];
  s.activities.friday = [gym("c", "06:00 AM", "07:00 AM", { title: " gym " })];
  const { schedule, combined } = combineDuplicateTasks(s);
  assert.deepEqual(allIds(schedule), new Set(["a"]));
  assert.deepEqual(getSlots(schedule.activities.wednesday[0]), [slot("07:00 AM", "08:00 AM")]);
  assert.deepEqual(getSlots(schedule.activities.monday[0]), [slot("06:00 AM", "07:00 AM")]);
  assert.deepEqual(combined, [{ title: "Gym", count: 3, survivorId: "a" }]);
  assert.equal(schedule.activities.friday[0].title, "Gym", "every day carries the surviving task's title");
});

test("two times on the same day become one task with both times", () => {
  const s = empty();
  s.activities.monday = [gym("a", "06:00 AM", "07:00 AM"), gym("b", "06:00 PM", "07:00 PM")];
  const { schedule } = combineDuplicateTasks(s);
  assert.equal(schedule.activities.monday.length, 1);
  assert.deepEqual(getSlots(schedule.activities.monday[0]), [slot("06:00 AM", "07:00 AM"), slot("06:00 PM", "07:00 PM")]);
});

test("on a shared day, each task's done record becomes a done time, not a whole done day", () => {
  const s = empty();
  s.activities.monday = [
    gym("a", "06:00 AM", "07:00 AM", { completionHistory: [ev("a", "2026-11-23T06:40:00")] }),
    gym("b", "06:00 PM", "07:00 PM", { completed: true, completedAt: "2026-11-23T18:30:00", completionHistory: [ev("b", "2026-11-23T18:30:00")] }),
  ];
  const t = combineDuplicateTasks(s).schedule.activities.monday[0];
  const byIndex = t.completionHistory.map((e) => [e.completionType, e.slotIndex, e.taskId]).sort();
  assert.deepEqual(byIndex, [["slot", 0, "a"], ["slot", 1, "a"]]);
  assert.deepEqual(t.completedSlotIndices, [1]);
  assert.notEqual(t.completed, true, "only the evening time was done today");
});

test("times that overlap on the same day stay separate tasks, every time", () => {
  const s = empty();
  s.activities.monday = [gym("a", "06:00 AM", "07:00 AM"), gym("b", "06:30 AM", "07:30 AM")];
  const first = combineDuplicateTasks(s);
  assert.equal(first.schedule, s);
  assert.deepEqual(first.combined, []);
  assert.equal(combineDuplicateTasks(first.schedule).schedule, s);
});

test("different lists on a shared day stay separate; an empty list joins", () => {
  const s = empty();
  s.activities.monday = [gym("a", "06:00 AM", "07:00 AM", { subtasks: [{ id: "1", title: "Bench" }] }), gym("b", "06:00 PM", "07:00 PM", { subtasks: [{ id: "2", title: "Squat" }] })];
  assert.equal(combineDuplicateTasks(s).schedule, s);
  const t = empty();
  t.activities.monday = [gym("a", "06:00 AM", "07:00 AM", { subtasks: [{ id: "1", title: "Bench" }] }), gym("b", "06:00 PM", "07:00 PM")];
  assert.deepEqual(combineDuplicateTasks(t).schedule.activities.monday[0].subtasks, [{ id: "1", title: "Bench" }]);
});

test("a different plan, category or type, a one-off, an every-other-week task or a dated session is never combined", () => {
  const variants = [
    { planId: "q" }, { categoryId: "d" }, { taskType: "session" },
    { recurrence: { type: "once", dateISO: "2026-11-25" } },
    { recurrence: { type: "weekly", interval: 2, anchorISO: "2026-11-02" } },
  ];
  for (const v of variants) {
    const s = empty();
    s.activities.monday = [gym("a", "06:00 AM", "07:00 AM")];
    s.activities.wednesday = [gym("b", "06:00 AM", "07:00 AM", v)];
    assert.equal(combineDuplicateTasks(s).schedule, s, JSON.stringify(v));
  }
  const wk1 = gym("a", "06:00 PM", "07:00 PM", { recurrence: { type: "once", dateISO: "2026-01-08" }, subtasks: [{ id: "s1", title: "Week 1" }] });
  const wk12 = gym("b", "06:00 PM", "07:00 PM", { recurrence: { type: "once", dateISO: "2026-03-26" }, subtasks: [{ id: "s2", title: "Week 12" }] });
  const c = empty();
  c.activities.thursday = [wk1, wk12];
  assert.equal(combineDuplicateTasks(c).schedule, c);
});

test("history, milestone links and notes all move to the surviving task", () => {
  const s = empty();
  s.activities.monday = [gym("a", "06:00 AM", "07:00 AM", { description: "Warm up first" })];
  s.activities.wednesday = [gym("b", "07:00 AM", "08:00 AM", { description: "Bring chalk", completionHistory: [ev("b", "2026-11-25T07:30:00")] })];
  s.milestones = [{ id: "m", planId: "p", linkedActivities: ["b"] }];
  s.notes = [{ id: "n", linkedTaskIds: ["b"] }];
  const out = combineDuplicateTasks(s).schedule;
  assert.equal(out.activities.wednesday[0].completionHistory[0].taskId, "a");
  assert.deepEqual(out.milestones[0].linkedActivities, ["a"]);
  assert.deepEqual(out.notes[0].linkedTaskIds, ["a"]);
  for (const day of ["monday", "wednesday"]) assert.equal(out.activities[day][0].description, "Warm up first\n\nBring chalk", day);
});

test("nothing to combine returns the same schedule; a second pass changes nothing", () => {
  const s = empty();
  s.activities.monday = [gym("a", "06:00 AM", "07:00 AM")];
  const none = combineDuplicateTasks(s);
  assert.equal(none.schedule, s);
  assert.deepEqual(none.combined, []);
  const d = empty();
  d.activities.monday = [gym("b", "06:00 AM", "07:00 AM")];
  d.activities.tuesday = [gym("a", "06:00 PM", "07:00 PM")];
  const once = combineDuplicateTasks(d).schedule;
  const twice = combineDuplicateTasks(once);
  assert.equal(twice.schedule, once);
  assert.deepEqual(twice.combined, []);
});
