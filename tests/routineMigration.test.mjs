import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Resolves a bare URL by trying it as-is, then with a .ts extension, then
// .tsx — some imports we transitively pull in (e.g. useScheduleDB's
// `@/contexts/AuthProvider`) are .tsx files, and only ever reached via
// `import type`, but Node's module resolution still has to find *a* URL for
// them before the type-only statement is erased.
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

const { migrateRitualsToRoutines, routineIdForRitual } = await import("../lib/routineMigration.ts");
const { completionForDate } = await import("../lib/taskCompletion.ts");
const { DAYS, dayKeyOfISO } = await import("../lib/scheduleConstants.ts");

const WINDOW = { startTime: "06:00 AM", endTime: "10:00 PM" };
const TODAY = "2026-12-14"; // a Monday
const emptyDays = () => Object.fromEntries(DAYS.map((d) => [d, []]));

function run(rituals, ritualCompletions, extra = {}) {
  return migrateRitualsToRoutines(
    { rituals, ritualCompletions, routines: [], activities: emptyDays(), milestones: [], ...extra },
    TODAY,
    WINDOW,
  );
}

const copiesOf = (activities, id) => DAYS.flatMap((d) => activities[d].filter((t) => t.id === id).map((t) => ({ day: d, task: t })));
/** Done-or-not for a date, read the way Today and history read it: the copy in that weekday's bucket. */
const doneOn = (activities, id, dateISO) => {
  const copy = activities[dayKeyOfISO(dateISO)].find((t) => t.id === id);
  return copy ? completionForDate(copy, dateISO).completed : false;
};

test("a checkbox routine becomes one routine and one task copied into its weekdays", () => {
  const out = run([{ id: "gym", title: "Gym", time: "07:00", duration: 60, repeatDays: ["monday", "wednesday", "friday"], icon: "dumbbell", color: "sky" }], []);
  assert.deepEqual(out.routines, [{ id: "rt_gym", title: "Gym", icon: "dumbbell", color: "sky" }]);
  const copies = copiesOf(out.activities, "gym");
  assert.deepEqual(copies.map((c) => c.day), ["monday", "wednesday", "friday"]);
  const t = copies[0].task;
  assert.equal(t.routineId, "rt_gym");
  assert.equal(t.planId, "");
  assert.equal(t.startTime, "07:00 AM");
  assert.equal(t.endTime, "08:00 AM");
  assert.equal(t.allDay, undefined);
});

test("an any-time routine becomes an all-day task; no repeat days means every day", () => {
  const out = run([{ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 2000, unit: "ml", quickAmounts: [250, 500] }], []);
  const copies = copiesOf(out.activities, "w");
  assert.equal(copies.length, 7);
  assert.equal(copies[0].task.allDay, true);
  assert.deepEqual(copies[0].task.amount, { target: 2000, unit: "ml", quickAmounts: [250, 500] });
  assert.equal(copies[0].task.subtasks, undefined);
});

test("every interval routine copy carries a daily-interval recurrence", () => {
  const out = run([{ id: "i", title: "Haircut oil", time: "09:00", recurrence: { kind: "interval", intervalDays: 3, anchorDate: "2026-12-01" } }], []);
  const copies = copiesOf(out.activities, "i");
  assert.equal(copies.length, 7);
  assert.deepEqual(copies[0].task.recurrence, { type: "daily", interval: 3, anchorISO: "2026-12-01" });
});

test("no completed day is lost: checkbox, amount and checklist history read back as done", () => {
  const rituals = [
    { id: "gym", title: "Gym", time: "07:00", repeatDays: ["monday", "wednesday", "friday"] },
    { id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 1000, unit: "ml" },
    { id: "am", title: "Morning", time: "06:00", trackingType: "checklist", steps: [{ id: "s1", label: "Stretch" }, { id: "s2", label: "Journal" }] },
  ];
  const rows = [
    // gym: two marked days, one with a 60% rating
    { ritualId: "gym", date: "2026-12-07" },
    { ritualId: "gym", date: "2026-12-09", followed: 60 },
    // water: reached target on the 10th, fell short on the 11th
    { ritualId: "w", date: "2026-12-10", id: "a", value: 500, timestamp: "2026-12-10T09:00:00" },
    { ritualId: "w", date: "2026-12-10", id: "b", value: 500, timestamp: "2026-12-10T15:00:00" },
    { ritualId: "w", date: "2026-12-11", id: "c", value: 250 },
    // checklist: both steps on the 12th, one on the 13th
    { ritualId: "am", date: "2026-12-12", id: "x", stepId: "s1" },
    { ritualId: "am", date: "2026-12-12", id: "y", stepId: "s2" },
    { ritualId: "am", date: "2026-12-13", id: "z", stepId: "s1" },
  ];
  const out = run(rituals, rows);
  const a = out.activities;

  assert.equal(doneOn(a, "gym", "2026-12-07"), true);
  assert.equal(doneOn(a, "gym", "2026-12-09"), true);
  assert.equal(doneOn(a, "gym", "2026-12-11"), false);
  const rated = copiesOf(a, "gym").find((c) => c.day === "wednesday").task.completionHistory.find((e) => e.completionType === "task");
  assert.equal(rated.followed, 60);

  assert.equal(doneOn(a, "w", "2026-12-10"), true);
  assert.equal(doneOn(a, "w", "2026-12-11"), false);
  const thu = a.thursday.find((t) => t.id === "w");
  const logs = thu.completionHistory.filter((e) => e.completionType === "log");
  assert.deepEqual(logs.map((e) => e.value), [500, 500]);

  assert.equal(doneOn(a, "am", "2026-12-12"), true);
  assert.equal(doneOn(a, "am", "2026-12-13"), false);
  assert.deepEqual(completionForDate(a.sunday.find((t) => t.id === "am"), "2026-12-13").completedSubtaskIds, ["s1"]);

  // Count: every done day before is done after.
  const before = { gym: 2, w: 1, am: 1 };
  for (const [id, n] of Object.entries(before)) {
    const after = new Set(copiesOf(a, id).flatMap((c) => (c.task.completionHistory ?? []).filter((e) => e.completionType === "task").map((e) => e.completedAt.slice(0, 10))));
    assert.equal(after.size, n, id);
  }
});

test("a marked day on a checkbox routine with descriptive steps ticks every item", () => {
  const out = run([{ id: "h", title: "Hair", time: "21:00", trackingType: "checkbox", steps: [{ id: "o", label: "Oil" }, { id: "s", label: "Shampoo" }] }], [{ ritualId: "h", date: "2026-12-12" }]);
  const sat = out.activities.saturday.find((t) => t.id === "h");
  assert.equal(sat.subtaskMode, "checklist");
  assert.deepEqual(completionForDate(sat, "2026-12-12").completedSubtaskIds.sort(), ["o", "s"]);
});

test("today's copy carries today's live state", () => {
  const out = run([{ id: "gym", title: "Gym", time: "07:00" }], [{ ritualId: "gym", date: TODAY }]);
  const mon = out.activities.monday.find((t) => t.id === "gym");
  assert.equal(mon.completed, true);
  assert.ok(mon.completedAt);
  const tue = out.activities.tuesday.find((t) => t.id === "gym");
  assert.equal(tue.completed, undefined);
});

test("a row on a weekday the routine no longer runs on is kept on its first copy", () => {
  const out = run([{ id: "gym", title: "Gym", time: "07:00", repeatDays: ["monday"] }], [{ ritualId: "gym", date: "2026-12-10" }]);
  const mon = out.activities.monday.find((t) => t.id === "gym");
  assert.equal(mon.completionHistory.filter((e) => e.completionType === "task").length, 1);
});

test("running it twice changes nothing, and two devices produce identical ids", () => {
  const rituals = [{ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 500 }];
  const rows = [{ ritualId: "w", date: "2026-12-10", value: 500 }];
  const once = run(rituals, rows);
  const twice = migrateRitualsToRoutines({ rituals, ritualCompletions: rows, ...once }, TODAY, WINDOW);
  assert.deepEqual(twice, once);
  assert.deepEqual(run(rituals, rows), once);
});

test("milestone links to a routine move to its task", () => {
  const m = { id: "m1", planId: "p", title: "M", startDate: "2026-12-01", plannedDurationDays: 30, plannedEndDate: "2026-12-31", status: "active", linkedActivities: ["t1"], linkedTrackers: [], linkedRituals: ["gym", "other"] };
  const out = run([{ id: "gym", title: "Gym", time: "07:00" }], [], { milestones: [m] });
  assert.deepEqual(out.milestones[0].linkedActivities, ["t1", "gym"]);
  assert.deepEqual(out.milestones[0].linkedRituals, ["other"]);
});

test("routine ids are prefixed so they never collide with task ids", () => {
  assert.equal(routineIdForRitual("abc"), "rt_abc");
});
