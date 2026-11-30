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

const { emptyDraft, draftFromTask, draftToSave, groupsFromPerDay, perDayFromGroups } = await import("@/packages/core/lib/taskDraft/index.ts");

const TODAY = "2026-11-30"; // a Monday
const plans = [{ id: "p1", title: "Strength", emoji: "barbell" }];
const ctx = { plans };
const draftWith = (schedule, over = {}) => {
  const d = emptyDraft({ activeDay: "monday", todayISO: TODAY, planId: "p1" });
  return { ...d, title: " Gym ", ...over, schedule: { ...d.schedule, touched: true, ...schedule } };
};
const slot = (startTime, endTime) => ({ startTime, endTime });

test("emptyDraft defaults to once on today with no slots", () => {
  const d = emptyDraft({ activeDay: "tuesday", todayISO: TODAY, planId: "p1" });
  assert.equal(d.schedule.mode, "once");
  assert.equal(d.schedule.dateISO, TODAY);
  assert.deepEqual(d.schedule.slots, []);
  assert.deepEqual(d.schedule.days, ["tuesday"]);
  assert.equal(d.planId, "p1");
  assert.equal(d.schedule.touched, false);
});

test("once saves recurrence once on the date's weekday", () => {
  const save = draftToSave(draftWith({ mode: "once", dateISO: "2026-12-02", slots: [slot("06:30 AM", "07:15 AM")] }), ctx);
  assert.deepEqual(save.recurrence, { type: "once", dateISO: "2026-12-02" });
  assert.deepEqual(save.repeatDays, ["wednesday"]);
  assert.equal(save.taskDraft.title, "Gym");
  assert.equal(save.taskDraft.startTime, "06:30 AM");
  assert.equal(save.taskDraft.endTime, "07:15 AM");
  assert.equal(save.perDaySlots, undefined);
});

test("weekly interval 1 saves no recurrence, interval 2 saves anchor", () => {
  const base = { mode: "repeat", days: ["monday", "thursday"], slots: [slot("06:30 AM", "07:15 AM")] };
  const one = draftToSave(draftWith(base), ctx);
  assert.equal(one.recurrence, undefined);
  assert.deepEqual(one.repeatDays, ["monday", "thursday"]);
  const two = draftToSave(draftWith({ ...base, every: { unit: "week", interval: 2 } }), ctx);
  assert.deepEqual(two.recurrence, { type: "weekly", interval: 2, anchorISO: TODAY });
  assert.deepEqual(two.taskDraft.recurrence, two.recurrence);
});

test("range with weekdays off saves all 7 days and the window", () => {
  const save = draftToSave(
    draftWith({ mode: "range", dateISO: "2026-12-01", untilISO: "2026-12-31", days: ["monday"], rangeWeekdaysOn: false, slots: [slot("08:00 AM", "09:00 AM")] }),
    ctx,
  );
  assert.equal(save.repeatDays.length, 7);
  assert.equal(save.taskDraft.activeFrom, "2026-12-01");
  assert.equal(save.taskDraft.activeUntil, "2026-12-31");
  const on = draftToSave(
    draftWith({ mode: "range", dateISO: "2026-12-01", untilISO: "2026-12-31", days: ["monday"], rangeWeekdaysOn: true, slots: [slot("08:00 AM", "09:00 AM")] }),
    ctx,
  );
  assert.deepEqual(on.repeatDays, ["monday"]);
});

test("all day saves the day window", () => {
  const save = draftToSave(draftWith({ mode: "repeat", days: ["monday"], allDay: true }), { ...ctx, dayStartTime: "05:00", dayEndTime: "22:00" });
  assert.equal(save.taskDraft.startTime, "05:00 AM");
  assert.equal(save.taskDraft.endTime, "10:00 PM");
});

test("round-trips per-day slots as groups", () => {
  const early = [slot("06:30 AM", "07:15 AM")];
  const sat = [slot("08:00 AM", "09:00 AM")];
  const base = { id: "t1", title: "Gym", planId: "p1", startTime: "06:30 AM", endTime: "07:15 AM" };
  const copies = {
    monday: { ...base, slots: undefined },
    wednesday: { ...base },
    friday: { ...base },
    saturday: { ...base, startTime: "08:00 AM", endTime: "09:00 AM" },
  };
  const draft = draftFromTask(copies.monday, copies, TODAY);
  assert.equal(draft.schedule.mode, "custom");
  assert.equal(draft.schedule.groups.length, 2);
  assert.deepEqual(draft.schedule.groups[0].days, ["monday", "wednesday", "friday"]);
  assert.deepEqual(draft.schedule.groups[1].days, ["saturday"]);
  const save = draftToSave(draft, { ...ctx, taskId: "t1" });
  assert.deepEqual(save.perDaySlots, { monday: early, wednesday: early, friday: early, saturday: sat });
  assert.deepEqual(save.repeatDays, ["monday", "wednesday", "friday", "saturday"]);
  assert.equal(save.perDayAllDay, undefined);
  assert.equal(save.taskId, "t1");
});

test("draftFromTask loads weekly, interval and once tasks", () => {
  const task = { id: "t", title: "Read", planId: "p1", startTime: "09:00 PM", endTime: "10:00 PM", recurrence: { type: "weekly", interval: 2, anchorISO: "2026-11-23" } };
  const d = draftFromTask(task, { monday: task, friday: task }, TODAY);
  assert.equal(d.schedule.mode, "repeat");
  assert.deepEqual(d.schedule.days, ["monday", "friday"]);
  assert.deepEqual(d.schedule.every, { unit: "week", interval: 2 });
  assert.equal(d.schedule.dateISO, "2026-11-23");
  const once = { ...task, recurrence: { type: "once", dateISO: "2026-12-05" } };
  const o = draftFromTask(once, { saturday: once }, TODAY);
  assert.equal(o.schedule.mode, "once");
  assert.equal(o.schedule.dateISO, "2026-12-05");
  const ranged = { ...task, recurrence: undefined, activeFrom: "2026-12-01", activeUntil: "2026-12-31" };
  const r = draftFromTask(ranged, { monday: ranged }, TODAY);
  assert.equal(r.schedule.mode, "range");
  assert.equal(r.schedule.untilISO, "2026-12-31");
  assert.equal(r.schedule.rangeWeekdaysOn, true);
});

test("groupsFromPerDay merges days with equal slots (order Mon to Sun)", () => {
  const a = [slot("06:30 AM", "07:15 AM")];
  const groups = groupsFromPerDay({
    sunday: { slots: [slot("09:00 AM", "10:00 AM")], allDay: false },
    friday: { slots: a, allDay: false },
    monday: { slots: a, allDay: false },
    saturday: { slots: [], allDay: true },
  });
  assert.deepEqual(groups.map((g) => g.days), [["monday", "friday"], ["saturday"], ["sunday"]]);
  assert.equal(groups[1].allDay, true);
  const back = perDayFromGroups(groups);
  assert.deepEqual(back.days, ["monday", "friday", "saturday", "sunday"]);
  assert.deepEqual(back.perDayAllDay, { monday: false, friday: false, saturday: true, sunday: false });
});

test("legacy task without its own subtasks inherits the plan's items on load", () => {
  const task = { id: "t", title: "Read", planId: "p1", startTime: "09:00 PM", endTime: "10:00 PM" };
  const items = [{ id: "e1", task: "Warm up" }];
  const d = draftFromTask(task, { monday: task }, TODAY, [{ id: "p1", title: "P", emoji: "x", items }]);
  assert.deepEqual(d.subtasks.map((x) => x.title), ["Warm up"]);
  assert.deepEqual(draftFromTask(task, { monday: task }, TODAY).subtasks, []);
});

test("every-2-weeks survives range and custom round trips", () => {
  const base = { id: "t", title: "Gym", planId: "p1", startTime: "06:30 AM", endTime: "07:15 AM", recurrence: { type: "weekly", interval: 2, anchorISO: "2026-11-23" } };
  const range = { ...base, activeFrom: "2026-12-01", activeUntil: "2026-12-31" };
  const rd = draftFromTask(range, { monday: range, friday: range }, TODAY);
  assert.equal(rd.schedule.mode, "range");
  const rs = draftToSave(rd, { ...ctx, taskId: "t" });
  assert.deepEqual(rs.recurrence, base.recurrence);
  assert.equal(rs.taskDraft.activeFrom, "2026-12-01");
  assert.equal(rs.taskDraft.activeUntil, "2026-12-31");
  const sat = { ...base, startTime: "08:00 AM", endTime: "09:00 AM" };
  const cd = draftFromTask(base, { monday: base, saturday: sat }, TODAY);
  assert.equal(cd.schedule.mode, "custom");
  const cs = draftToSave(cd, { ...ctx, taskId: "t" });
  assert.deepEqual(cs.recurrence, base.recurrence);
  assert.equal(Object.keys(cs.perDaySlots).length, 2);
});

test("custom keeps a lone activeFrom, and empty copies fall back to today's weekday", () => {
  const base = { id: "t", title: "Gym", planId: "p1", startTime: "06:30 AM", endTime: "07:15 AM", activeFrom: "2026-12-07" };
  const sat = { ...base, startTime: "08:00 AM", endTime: "09:00 AM" };
  const d = draftFromTask(base, { monday: base, saturday: sat }, TODAY);
  const s = draftToSave(d, { ...ctx, taskId: "t" });
  assert.equal(s.taskDraft.activeFrom, "2026-12-07");
  assert.equal(s.taskDraft.activeUntil, undefined);
  assert.deepEqual(draftFromTask(base, {}, TODAY).schedule.days, ["monday"]);
});
