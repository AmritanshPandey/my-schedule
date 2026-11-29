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

const { addTimesToTask, newTimesForTask, duplicateTaskSlot, duplicateDay, getSlots } = await import("@/packages/core/lib/taskMutations.ts");

const empty = () => ({ plans: [], categories: [], activities: { monday: [], tuesday: [], wednesday: [], thursday: [], friday: [], saturday: [], sunday: [] }, preferences: {} });
const slot = (startTime, endTime) => ({ startTime, endTime });
const SIX = slot("06:00 AM", "07:00 AM");
const gym = (over = {}) => ({ id: "gym", title: "Gym", planId: "p", startTime: "06:00 AM", endTime: "07:00 AM", subtasks: [{ id: "s1", title: "Bench" }], ...over });
const ids = (s) => new Set(Object.values(s.activities).flat().map((t) => t.id));

function monWed() {
  const s = empty();
  s.activities.monday = [gym({ completed: true, completionHistory: [{ id: "e1", taskId: "gym", completedAt: "2026-11-23T06:30:00", completionType: "task" }] })];
  s.activities.wednesday = [gym()];
  return s;
}

test("a new day joins the same task, with its list and a clean slate", () => {
  const s = monWed();
  const next = addTimesToTask("gym", { friday: [SIX] })(s);
  const fri = next.activities.friday[0];
  assert.equal(fri.id, "gym");
  assert.deepEqual(fri.subtasks, [{ id: "s1", title: "Bench" }]);
  assert.equal(fri.completed, undefined);
  assert.equal(fri.completionHistory, undefined);
  assert.equal(next.activities.monday[0], s.activities.monday[0], "Monday is untouched");
  assert.equal(next.activities.wednesday[0], s.activities.wednesday[0], "Wednesday is untouched");
});

test("a second time on a day it already runs becomes an extra slot", () => {
  const next = addTimesToTask("gym", { monday: [slot("06:00 PM", "07:00 PM")] })(monWed());
  assert.equal(next.activities.monday.length, 1);
  assert.deepEqual(getSlots(next.activities.monday[0]), [SIX, slot("06:00 PM", "07:00 PM")]);
  assert.deepEqual(getSlots(next.activities.wednesday[0]), [SIX]);
});

test("adding a day to a block that is custom per day leaves the other days' times alone", () => {
  const s = empty();
  s.activities.monday = [gym()];
  s.activities.wednesday = [gym({ startTime: "07:00 AM", endTime: "08:00 AM" })];
  const next = addTimesToTask("gym", { friday: [slot("05:00 PM", "06:00 PM")] })(s);
  assert.deepEqual(getSlots(next.activities.monday[0]), [SIX]);
  assert.deepEqual(getSlots(next.activities.wednesday[0]), [slot("07:00 AM", "08:00 AM")]);
  assert.deepEqual(getSlots(next.activities.friday[0]), [slot("05:00 PM", "06:00 PM")]);
});

test("a time the day already has changes nothing", () => {
  const s = monWed();
  assert.equal(addTimesToTask("gym", { monday: [SIX] })(s), s);
  assert.equal(addTimesToTask("nope", { friday: [SIX] })(s), s);
});

test("newTimesForTask reports only what isn't there yet", () => {
  const s = monWed();
  assert.deepEqual(newTimesForTask(s, "gym", { monday: [SIX], friday: [SIX] }), { friday: [SIX] });
  assert.deepEqual(newTimesForTask(s, "gym", { monday: [SIX] }), {});
});

test("copy-dragging onto a day the task runs adds a slot to the same task", () => {
  const next = duplicateTaskSlot("gym", "monday", 0, "monday", "2026-11-23", "06:00 PM", "07:00 PM")(monWed());
  assert.equal(next.activities.monday.length, 1);
  assert.equal(getSlots(next.activities.monday[0]).length, 2);
  assert.deepEqual(ids(next), new Set(["gym"]));
});

test("copy-dragging onto a new day adds that day to the same task", () => {
  const next = duplicateTaskSlot("gym", "monday", 0, "friday", "2026-11-27", "07:00 AM", "08:00 AM")(monWed());
  assert.equal(next.activities.friday[0].id, "gym");
  assert.deepEqual(getSlots(next.activities.friday[0]), [slot("07:00 AM", "08:00 AM")]);
  assert.deepEqual(ids(next), new Set(["gym"]));
});

test("copying a day adds those days to the same tasks, and a busy day gains an extra time", () => {
  const s = monWed();
  s.activities.tuesday = [gym({ startTime: "06:00 PM", endTime: "07:00 PM" })];
  const next = duplicateDay("monday", ["tuesday", "thursday"])(s);
  assert.equal(next.activities.thursday[0].id, "gym");
  assert.equal(next.activities.tuesday.length, 1);
  assert.deepEqual(getSlots(next.activities.tuesday[0]), [SIX, slot("06:00 PM", "07:00 PM")]);
  assert.deepEqual(ids(next), new Set(["gym"]));
});

test("a one-off copied to another date is still a separate task", () => {
  const s = empty();
  s.activities.monday = [gym({ id: "once", recurrence: { type: "once", dateISO: "2026-11-23" } })];
  const next = duplicateTaskSlot("once", "monday", 0, "wednesday", "2026-11-25", "06:00 AM", "07:00 AM")(s);
  assert.notEqual(next.activities.wednesday[0].id, "once");
  assert.deepEqual(next.activities.wednesday[0].recurrence, { type: "once", dateISO: "2026-11-25" });
});

const { removeTaskSlot } = await import("@/packages/core/lib/taskMutations.ts");

test("deleting one time keeps every other time's records on the right time", () => {
  const s = empty();
  s.activities.monday = [gym({
    slots: [slot("06:00 AM", "07:00 AM"), slot("12:00 PM", "01:00 PM"), slot("06:00 PM", "07:00 PM")],
    missedSlotIndices: [2],
    completedSlotIndices: [0],
    completionHistory: [
      { id: "e0", taskId: "gym", completedAt: "2026-11-23T06:30:00", completionType: "slot", slotIndex: 0 },
      { id: "e1", taskId: "gym", completedAt: "2026-11-23T12:30:00", completionType: "slot", slotIndex: 1 },
      { id: "e2", taskId: "gym", completedAt: "2026-11-23T19:30:00", completionType: "missed", slotIndex: 2 },
    ],
  })];
  const t = removeTaskSlot("gym", "monday", 1)(s).activities.monday[0];
  assert.deepEqual(t.missedSlotIndices, [1]);
  assert.deepEqual(t.completedSlotIndices, [0]);
  assert.deepEqual(t.completionHistory.map((e) => [e.id, e.slotIndex]), [["e0", 0], ["e2", 1]]);
});

test("a time that overlaps one the task already has on that day isn't added", () => {
  // Mon/Wed 6–7 AM. 6:30–7:30 on Monday would double-book the same task.
  const overlap = slot("06:30 AM", "07:30 AM");
  assert.deepEqual(newTimesForTask(monWed(), "gym", { monday: [overlap] }), {});
  const s = monWed();
  assert.equal(addTimesToTask("gym", { monday: [overlap] })(s), s, "nothing new: the same schedule back");
  // Touching end-to-start is fine, and the same time on a new day is fine.
  assert.deepEqual(newTimesForTask(monWed(), "gym", { monday: [slot("07:00 AM", "08:00 AM")] }), { monday: [slot("07:00 AM", "08:00 AM")] });
  assert.deepEqual(newTimesForTask(monWed(), "gym", { friday: [overlap] }), { friday: [overlap] });
  // Two new times that overlap each other: only the first is kept.
  assert.deepEqual(
    newTimesForTask(monWed(), "gym", { friday: [slot("09:00 AM", "10:00 AM"), slot("09:30 AM", "10:30 AM")] }),
    { friday: [slot("09:00 AM", "10:00 AM")] },
  );
});
