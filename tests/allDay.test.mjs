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


const { plannedWeeklyMinutes } = await import("@/packages/core/lib/capacityModel.ts");
const { findAvailableSlots } = await import("@/packages/core/lib/availableSlots.ts");
const { collectRemindersFor } = await import("@/packages/core/lib/reminders.ts");
const { updateTaskPerDay, updateTaskDays } = await import("@/packages/core/lib/taskMutations.ts");
const { combineDuplicateTasks } = await import("@/packages/core/lib/combineDuplicates.ts");
const { taskDurationMinutes } = await import("@/packages/core/lib/intelligence/taskStats.ts");
const { taskDayMinutes } = await import("@/packages/core/lib/dayBreakdown.ts");
const { rescheduleMissedTaskOnce } = await import("@/packages/core/lib/missedRecovery.ts");
const { computeUsualTimeSlot } = await import("@/packages/core/lib/usualTimeSlot.ts");
const { normalizeTasks } = await import("@/packages/core/lib/scheduleNormalize.ts");
const { emptyDraft, draftFromTask, draftToSave } = await import("@/packages/core/lib/taskDraft/index.ts");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const MONDAY = "2026-12-07";
const emptyActivities = () => Object.fromEntries(DAYS.map((d) => [d, []]));
const task = (o = {}) => ({ id: "t1", title: "Trip", startTime: "6:00 AM", endTime: "11:00 PM", planId: "p1", ...o });
const schedule = (activities) => ({
  goals: [], goalConnections: [], plans: [{ id: "p1", title: "Plan", category: "x", emoji: "x", color: "emerald", items: [] }],
  categories: [], activities: { ...emptyActivities(), ...activities }, progressTrackers: [], metricEntries: [],
  milestones: [], rituals: [], ritualCompletions: [], notes: [], events: [], preferences: {},
});

test("all-day task adds no planned minutes", () => {
  const timed = task({ id: "a", startTime: "9:00 AM", endTime: "10:00 AM" });
  const s = schedule({ monday: [timed, task({ id: "b", allDay: true })] });
  assert.equal(plannedWeeklyMinutes(s, new Date(`${MONDAY}T12:00:00`)), 60);
  assert.equal(taskDurationMinutes(task({ allDay: true })), 0);
  assert.deepEqual(taskDayMinutes(task({ allDay: true })), { sameDay: 0, overflow: 0 });
});

test("all-day task leaves the day free in findAvailableSlots", () => {
  const free = findAvailableSlots([], MONDAY, undefined);
  const withAllDay = findAvailableSlots([task({ allDay: true, recurrence: { type: "once", dateISO: MONDAY } })], MONDAY, undefined);
  assert.deepEqual(withAllDay, free);
  assert.ok(withAllDay.length > 0);
});

test("all-day reminder fires at day start", () => {
  const s = schedule({ monday: [task({ allDay: true, reminderLeadMinutes: 30 })] });
  s.preferences = { dayStartTime: "07:00" };
  const settings = { enabled: true, tasks: true, rituals: false, streakNudge: false, nudgeTime: "19:00", leadMinutes: 15, endingSoon: true };
  const out = collectRemindersFor(s, settings, new Date(`${MONDAY}T05:00:00`));
  assert.equal(out.length, 1, "one reminder, no ending-soon");
  assert.equal(out[0].body, "Any time today");
  assert.equal(out[0].atMs, new Date(`${MONDAY}T07:00:00`).getTime(), "lead is ignored");
});

test("updateTaskPerDay sets allDay per weekday", () => {
  const base = task({ allDay: undefined });
  const { id, ...updates } = base;
  const s = schedule({});
  const next = updateTaskPerDay(
    "t1",
    updates,
    { monday: [{ startTime: "6:00 AM", endTime: "11:00 PM" }], tuesday: [{ startTime: "9:00 AM", endTime: "10:00 AM" }] },
    ["monday", "tuesday"],
    null,
    { monday: true },
  )(s);
  assert.equal(next.activities.monday[0].allDay, true);
  assert.equal(next.activities.tuesday[0].allDay, undefined);
  // Editing back to timed clears the flag.
  const again = updateTaskPerDay("t1", updates, { monday: [{ startTime: "9:00 AM", endTime: "10:00 AM" }] }, ["monday"], null, { monday: false })(next);
  assert.equal(again.activities.monday[0].allDay, undefined);
});

test("draft all day saves day bounds and flag, and loads back", () => {
  const d = emptyDraft({ activeDay: "monday", todayISO: MONDAY, planId: "p1" });
  const draft = { ...d, title: "Trip", schedule: { ...d.schedule, touched: true, mode: "once", dateISO: MONDAY, allDay: true } };
  const save = draftToSave(draft, { plans: [], dayStartTime: "07:00", sleepHours: 9 });
  assert.equal(save.taskDraft.allDay, true);
  assert.equal(save.taskDraft.startTime, "07:00 AM");
  assert.equal(save.taskDraft.endTime, "10:00 PM");
  const back = draftFromTask({ id: "t1", ...save.taskDraft }, { monday: { id: "t1", ...save.taskDraft } }, MONDAY);
  assert.equal(back.schedule.allDay, true);
  assert.deepEqual(back.schedule.slots, []);

  const timed = draftToSave({ ...draft, schedule: { ...draft.schedule, allDay: false, slots: [{ startTime: "9:00 AM", endTime: "10:00 AM" }] } }, { plans: [] });
  assert.ok("allDay" in timed.taskDraft && timed.taskDraft.allDay === undefined, "key present so an edit clears the flag");
});

test("custom groups save and load per-weekday all-day", () => {
  const d = emptyDraft({ activeDay: "monday", todayISO: MONDAY, planId: "p1" });
  const draft = {
    ...d, title: "Trip",
    schedule: {
      ...d.schedule, touched: true, mode: "custom",
      groups: [
        { id: "g1", days: ["monday"], allDay: true, slots: [] },
        { id: "g2", days: ["tuesday"], allDay: false, slots: [{ startTime: "9:00 AM", endTime: "10:00 AM" }] },
      ],
    },
  };
  const save = draftToSave(draft, { plans: [] });
  assert.deepEqual(save.perDayAllDay, { monday: true });
  assert.equal(save.taskDraft.allDay, true, "base copy follows the first day");
  const mon = { id: "t1", ...save.taskDraft, slots: save.perDaySlots.monday };
  const tue = { id: "t1", ...save.taskDraft, allDay: undefined, slots: undefined, startTime: "9:00 AM", endTime: "10:00 AM" };
  const back = draftFromTask(mon, { monday: mon, tuesday: tue }, MONDAY);
  assert.equal(back.schedule.mode, "custom");
  assert.deepEqual(back.schedule.groups.map((g) => [g.days, g.allDay, g.slots.length]), [[["monday"], true, 0], [["tuesday"], false, 1]]);
});

test("all-day is never combined with a timed task", () => {
  const timed = task({ id: "a", startTime: "9:00 AM", endTime: "10:00 AM" });
  const allDay = task({ id: "b", allDay: true });
  const s = schedule({ monday: [timed, allDay] });
  const { combined } = combineDuplicateTasks(s);
  assert.equal(combined.length, 0);
});

test("normalizeTasks keeps allDay only when true", () => {
  const [a, b] = normalizeTasks([{ ...task({ id: "a" }), allDay: true }, { ...task({ id: "b" }), allDay: false }], "p1");
  assert.equal(a.allDay, true);
  assert.equal(b.allDay, undefined);
});

test("draftToSave then updateTaskPerDay: Mon all-day, Tue timed leaves Tue without allDay", () => {
  const d = emptyDraft({ activeDay: "monday", todayISO: MONDAY, planId: "p1" });
  const draft = {
    ...d, title: "Trip",
    schedule: {
      ...d.schedule, touched: true, mode: "custom",
      groups: [
        { id: "g1", days: ["monday"], allDay: true, slots: [] },
        { id: "g2", days: ["tuesday"], allDay: false, slots: [{ startTime: "9:00 AM", endTime: "10:00 AM" }] },
      ],
    },
  };
  const data = draftToSave(draft, { plans: [] });
  const next = updateTaskPerDay("t1", data.taskDraft, data.perDaySlots, data.repeatDays, data.planItems, data.perDayAllDay)(schedule({}));
  assert.equal(next.activities.monday[0].allDay, true);
  assert.equal(next.activities.tuesday[0].allDay, undefined);
  assert.equal(next.activities.tuesday[0].startTime, "9:00 AM");
});

test("updateTaskDays with a draft-built update clears a previously-true allDay", () => {
  const d = emptyDraft({ activeDay: "monday", todayISO: MONDAY, planId: "p1" });
  const draft = { ...d, title: "Trip", schedule: { ...d.schedule, touched: true, mode: "repeat", days: ["monday"], allDay: false, slots: [{ startTime: "9:00 AM", endTime: "10:00 AM" }] } };
  const data = draftToSave(draft, { plans: [] });
  const before = schedule({ monday: [task({ allDay: true })] });
  const after = updateTaskDays("t1", data.taskDraft, data.repeatDays, null)(before);
  assert.equal(after.activities.monday[0].allDay, undefined);
});

test("rescheduling a missed all-day task keeps it all-day with its day bounds", () => {
  const missed = task({ allDay: true, recurrence: { type: "once", dateISO: MONDAY } });
  const s = schedule({ monday: [missed] });
  const out = rescheduleMissedTaskOnce(s, missed, MONDAY, "2026-12-09", 14 * 60);
  const clone = out.activities.wednesday.find((t) => t.id !== "t1");
  assert.equal(clone.allDay, true);
  assert.equal(clone.startTime, "6:00 AM");
  assert.equal(clone.endTime, "11:00 PM");
});

test("computeUsualTimeSlot ignores all-day tasks", () => {
  const timed = (id, start, end) => task({ id, startTime: start, endTime: end });
  const activities = { monday: [timed("a", "9:00 AM", "10:00 AM"), timed("b", "9:00 AM", "10:00 AM"), task({ id: "c", allDay: true })] };
  const slot = computeUsualTimeSlot(activities, { planId: "p1" }, undefined);
  assert.equal(slot.sampleSize, 2);
  assert.equal(slot.startMinutes, 9 * 60);
});
