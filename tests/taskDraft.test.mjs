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

const { emptyDraft, draftFromTask, draftToSave, groupsFromPerDay, perDayFromGroups, endAfterToUntil, planChips, scheduleChips, scheduleSummary, detailChips, subtaskChips, moreChips, validateDraft, applyTiming, applyGuess, undoFill } = await import("@/packages/core/lib/taskDraft/index.ts");

const TODAY = "2026-11-30"; // a Monday
const DAYS_ALL = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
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
  const save = draftToSave(draftWith({ mode: "repeat", days: ["monday"], allDay: true }), { ...ctx, dayStartTime: "05:00", sleepHours: 7 });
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

test("endAfterToUntil: after N respects interval", () => {
  assert.equal(endAfterToUntil("2026-12-01", { unit: "week", interval: 2 }, ["tuesday", "thursday"], 3), "2026-12-15");
});

test("endAfterToUntil: after N daily, weekly interval 1 and monthly clamp", () => {
  assert.equal(endAfterToUntil("2026-12-01", { unit: "day", interval: 1 }, [], 5), "2026-12-05");
  assert.equal(endAfterToUntil("2026-12-01", { unit: "day", interval: 3 }, [], 2), "2026-12-04");
  assert.equal(endAfterToUntil("2026-12-01", { unit: "week", interval: 1 }, ["tuesday", "thursday"], 3), "2026-12-08");
  assert.equal(endAfterToUntil("2026-01-31", { unit: "month" }, [], 2), "2026-02-28");
  assert.equal(endAfterToUntil("2026-01-31", { unit: "month" }, [], 3), "2026-03-31");
  assert.equal(endAfterToUntil("2026-12-01", { unit: "day", interval: 1 }, [], 1), "2026-12-01");
});

test("repeat saves end on and after as activeUntil", () => {
  const on = draftToSave(draftWith({ mode: "repeat", dateISO: "2026-12-01", days: ["tuesday"], end: { kind: "on", dateISO: "2027-01-05" }, slots: [slot("06:30 AM", "07:15 AM")] }), ctx);
  assert.equal(on.taskDraft.activeUntil, "2027-01-05");
  const after = draftToSave(draftWith({ mode: "repeat", dateISO: "2026-12-01", days: ["tuesday", "thursday"], every: { unit: "week", interval: 2 }, end: { kind: "after", count: 3 }, slots: [slot("06:30 AM", "07:15 AM")] }), ctx);
  assert.equal(after.taskDraft.activeUntil, "2026-12-15");
});

const rangeSched = { mode: "range", dateISO: "2026-05-12", untilISO: "2026-06-12", rangeWeekdaysOn: true, days: ["tuesday", "thursday"], slots: [slot("6:30 AM", "7:15 AM"), slot("6:00 PM", "6:30 PM")] };

test("scheduleChips range", () => {
  assert.deepEqual(
    scheduleChips(draftWith({ ...rangeSched, slots: [slot("06:30 AM", "07:15 AM")] })).map((c) => c.label),
    ["12/05/26 – 12/06/26", "1 month", "6:30 AM – 7:15 AM", "45 min"],
  );
  assert.deepEqual(
    scheduleChips(draftWith({ mode: "range", dateISO: "2026-05-12", untilISO: "2026-06-01", slots: [slot("06:30 AM", "07:15 AM")] })).map((c) => c.label)[1],
    "3 weeks",
  );
  assert.equal(scheduleChips(draftWith({ mode: "once", allDay: true })).at(-1).label, "Any time");
});

test("scheduleSummary range", () => {
  assert.deepEqual(scheduleSummary(draftWith(rangeSched)), { title: "12 May – 12 Jun, 2026", line: "Every Tue, Thu · 2 time slots" });
});

test("custom summary counts groups", () => {
  const groups = [
    { id: "a", days: ["monday"], allDay: false, slots: [slot("06:00 AM", "07:00 AM")] },
    { id: "b", days: ["friday"], allDay: true, slots: [] },
  ];
  assert.equal(scheduleSummary(draftWith({ mode: "custom", groups })).title, "2 schedule groups");
});

test("plan, subtask, detail and more chips", () => {
  const d = draftWith({}, { planId: "p1", categoryId: "c1", subtasks: Array.from({ length: 8 }, (_, i) => ({ id: String(i), title: `s${i}` })), reminderLead: 10, streak: true, subtaskMode: "checklist" });
  d.guessed = new Set(["plan"]);
  const chips = planChips(d, plans, [{ id: "c1", title: "Fitness", icon: "x", color: "teal" }]);
  assert.equal(chips[0].label, "Strength");
  assert.equal(chips[0].guessed, true);
  assert.deepEqual([chips[1].label, chips[1].tone, chips[1].color], ["Fitness", "category", "teal"]);
  assert.deepEqual(subtaskChips(d).map((c) => c.label), ["8 steps", "Start fresh"]);
  assert.deepEqual(moreChips(d).map((c) => c.label), ["Reminder 10 min before", "Streak"]);
  const tpl = { kind: "custom", label: "x", listLabel: "", itemLabel: "", itemFields: [], fields: ["a", "b", "c", "d", "e"].map((k) => ({ key: k, label: k.toUpperCase(), type: "text" })) };
  const dc = detailChips({ ...d, details: { a: "1", b: "2", c: "3", d: "4", e: "5" } }, tpl).map((c) => c.label);
  assert.equal(dc.length, 4);
  assert.equal(dc[3], "+2");
  assert.deepEqual(detailChips(d, null), []);
});

test("validate needs title", () => {
  assert.deepEqual(validateDraft(draftWith({ slots: [slot("06:00 AM", "07:00 AM")] }, { title: "  " })), { ok: false, missing: "title" });
});

test("validate needs a slot unless all day", () => {
  assert.deepEqual(validateDraft(draftWith({})), { ok: false, missing: "slots" });
  assert.deepEqual(validateDraft(draftWith({ allDay: true })), { ok: true });
  // Held time holds something: a new one needs its time, one that was already all day stays as it is.
  const held = draftWith({ allDay: true }, { taskType: "commitment" });
  assert.deepEqual(validateDraft(held), { ok: false, missing: "time" });
  assert.deepEqual(validateDraft(held, held), { ok: true });
  assert.deepEqual(validateDraft(held, draftWith({ allDay: true })), { ok: false, missing: "time" });
  assert.deepEqual(validateDraft(draftWith({ mode: "repeat", days: [], slots: [slot("06:00 AM", "07:00 AM")] })), { ok: false, missing: "schedule" });
  assert.deepEqual(validateDraft(draftWith({ mode: "custom", groups: [] })), { ok: false, missing: "schedule" });
});

test("validate rejects range end before start", () => {
  assert.deepEqual(validateDraft(draftWith({ ...rangeSched, untilISO: "2026-05-01" })), { ok: false, missing: "range" });
  assert.deepEqual(validateDraft(draftWith(rangeSched)), { ok: true });
});

const blank = () => emptyDraft({ activeDay: "monday", todayISO: TODAY });
const matchGuess = { planId: "p1", categoryId: "c1", days: ["monday", "wednesday"], slots: [slot("07:00 AM", "08:00 AM")], uniform: true, source: "match" };

test("typed time beats guess and undo restores", () => {
  const guessed = applyGuess(blank(), matchGuess, new Set());
  assert.deepEqual(guessed.draft.schedule.slots, [slot("07:00 AM", "08:00 AM")]);
  assert.deepEqual(guessed.draft.schedule.days, ["monday", "wednesday"]);
  const typed = applyTiming({ ...guessed.draft, title: "Run 6:30am" }, { title: "Run", startTime: "06:30 AM", endTime: "07:30 AM", matched: "6:30am" }, null);
  assert.deepEqual(typed.draft.schedule.slots, [slot("06:30 AM", "07:30 AM")]);
  assert.equal(typed.draft.title, "Run 6:30am");
  assert.equal(typed.draft.guessed.has("time"), false);
  assert.deepEqual(typed.before.schedule.slots, [slot("07:00 AM", "08:00 AM")]);
  const cleared = applyTiming(typed.draft, null, typed.before);
  assert.deepEqual(cleared.draft.schedule.slots, [slot("07:00 AM", "08:00 AM")]);
  assert.equal(cleared.draft.guessed.has("time"), true);
  assert.equal(cleared.before, null);
});

test("typed timing keeps the first snapshot across keystrokes, and sets days", () => {
  const first = applyTiming(blank(), { title: "Gym", startTime: "06:00 AM", endTime: "07:00 AM", days: ["monday", "friday"], matched: "6-7 MF" }, null);
  assert.deepEqual(first.draft.schedule.days, ["monday", "friday"]);
  assert.equal(first.draft.schedule.mode, "repeat");
  assert.equal(first.draft.schedule.touched, true);
  const again = applyTiming(first.draft, { title: "Gym", startTime: "06:00 AM", endTime: "08:00 AM", matched: "6-8" }, first.before);
  assert.deepEqual(again.draft.schedule.slots, [slot("06:00 AM", "08:00 AM")]);
  assert.deepEqual(again.draft.schedule.days, ["monday"]);
  assert.equal(again.before, first.before);
  assert.deepEqual(applyTiming(again.draft, null, again.before).draft.schedule.slots, []);
});

test("guess fills plan and category and marks them guessed", () => {
  const { draft, before } = applyGuess(blank(), { planId: "p1", categoryId: "c1", source: "similar" }, new Set());
  assert.equal(draft.planId, "p1");
  assert.equal(draft.categoryId, "c1");
  assert.deepEqual([...draft.guessed].sort(), ["category", "plan"]);
  assert.equal(draft.schedule.slots.length, 0);
  assert.equal(before.planId, "");
  const undone = undoFill(draft, before);
  assert.equal(undone.planId, "");
  assert.equal(undone.guessed.size, 0);
});

test("touched plan is not overwritten", () => {
  const d = { ...blank(), planId: "mine" };
  const { draft } = applyGuess(d, { planId: "p1", categoryId: "c1", source: "similar" }, new Set(["plan"]));
  assert.equal(draft.planId, "mine");
  assert.equal(draft.categoryId, "");
  assert.equal(draft.guessed.has("plan"), false);
  const t = applyGuess(blank(), matchGuess, new Set(["time", "days"])).draft;
  assert.equal(t.schedule.slots.length, 0);
});

test("non-uniform guess becomes custom groups", () => {
  const perDaySlots = { monday: [slot("07:00 AM", "08:00 AM")], wednesday: [slot("07:00 AM", "08:00 AM")], friday: [slot("05:00 PM", "06:00 PM")] };
  const { draft } = applyGuess(blank(), { ...matchGuess, slots: perDaySlots.monday, perDaySlots, uniform: false }, new Set());
  assert.equal(draft.schedule.mode, "custom");
  assert.deepEqual(draft.schedule.groups.map((g) => [g.days, g.slots]), [
    [["monday", "wednesday"], [slot("07:00 AM", "08:00 AM")]],
    [["friday"], [slot("05:00 PM", "06:00 PM")]],
  ]);
  assert.equal(draft.guessed.has("time"), true);
});

test("guess subtasks fill only an empty untouched list; default guess is a no-op", () => {
  const g = { ...matchGuess, subtasks: [{ id: "e1", task: "Warm up" }] };
  const { draft } = applyGuess(blank(), g, new Set());
  assert.deepEqual(draft.subtasks.map((s) => s.title), ["Warm up"]);
  assert.equal(draft.guessed.has("list"), true);
  assert.equal(applyGuess(blank(), g, new Set(["list"])).draft.subtasks.length, 0);
  const own = { ...blank(), subtasks: [{ id: "x", title: "Mine" }] };
  assert.equal(applyGuess(own, g, new Set()).draft.subtasks[0].title, "Mine");
  const noop = applyGuess(blank(), { planId: "p1", source: "default" }, new Set());
  assert.equal(noop.draft.planId, "");
});

test("clearing typed timing falls back past a guess that was dropped (Gym, Run)", () => {
  const gym = applyGuess(blank(), matchGuess, new Set());
  const typed = applyTiming({ ...gym.draft, title: "Gym 6-7" }, { title: "Gym", startTime: "06:00 AM", endTime: "07:00 AM", matched: "6-7" }, null, gym.before);
  // Title became "Run 6-7": Gym's guess is gone, the typed time stays.
  const dropped = undoFill(typed.draft, gym.before);
  assert.deepEqual(dropped.schedule.slots, [slot("06:00 AM", "07:00 AM")]);
  const cleared = applyTiming(dropped, null, typed.before, null);
  assert.deepEqual(cleared.draft.schedule.slots, []);
  assert.deepEqual(cleared.draft.schedule.days, ["monday"]);
  assert.equal(cleared.draft.guessed.has("time"), false);
  assert.equal(cleared.draft.guessed.has("days"), false);
  // With the guess still active, clearing hands back its values.
  const kept = applyTiming(typed.draft, null, typed.before, gym.before);
  assert.deepEqual(kept.draft.schedule.slots, [slot("07:00 AM", "08:00 AM")]);
  assert.equal(kept.draft.guessed.has("time"), true);
});

test("undoFill reverts guessed days and time independently", () => {
  const g = applyGuess(blank(), matchGuess, new Set());
  const timeTyped = applyTiming(g.draft, { title: "x", startTime: "06:00 AM", endTime: "07:00 AM", matched: "6-7" }, null, g.before).draft;
  const a = undoFill(timeTyped, g.before);
  assert.deepEqual(a.schedule.slots, [slot("06:00 AM", "07:00 AM")]);
  assert.deepEqual(a.schedule.days, ["monday"]);
  const daysTyped = applyTiming(g.draft, { title: "x", days: ["friday"], matched: "F" }, null, g.before).draft;
  const b = undoFill(daysTyped, g.before);
  assert.deepEqual(b.schedule.days, ["friday"]);
  assert.deepEqual(b.schedule.slots, []);
});

test("non-uniform guess respects touched days; uniform guess on custom derives days", () => {
  const perDaySlots = { monday: [slot("07:00 AM", "08:00 AM")], friday: [slot("05:00 PM", "06:00 PM")] };
  const d = blank();
  const r = applyGuess(d, { ...matchGuess, slots: perDaySlots.monday, perDaySlots, uniform: false }, new Set(["days"])).draft;
  assert.deepEqual(r.schedule.groups.flatMap((g) => g.days), ["monday"]);
  assert.equal(r.guessed.has("days"), false);
  const custom = applyGuess(blank(), { ...matchGuess, slots: perDaySlots.monday, perDaySlots, uniform: false }, new Set()).draft;
  const u = applyGuess(custom, { source: "match", slots: [slot("09:00 AM", "10:00 AM")], uniform: true }, new Set()).draft;
  assert.equal(u.schedule.mode, "repeat");
  assert.deepEqual(u.schedule.days, ["monday", "friday"]);
});

// ── Fix round 1 ─────────────────────────────────────────────────────────────

test("repeat with a future start saves it as activeFrom; today or earlier never does", () => {
  const base = { mode: "repeat", days: ["tuesday"], slots: [slot("06:30 AM", "07:15 AM")] };
  const future = draftToSave(draftWith({ ...base, dateISO: "2026-12-08" }), { ...ctx, todayISO: TODAY });
  assert.equal(future.taskDraft.activeFrom, "2026-12-08");
  const today = draftToSave(draftWith({ ...base, dateISO: TODAY }), { ...ctx, todayISO: TODAY });
  assert.equal(today.taskDraft.activeFrom, undefined);
  const past = draftToSave(draftWith({ ...base, dateISO: "2026-11-01" }), { ...ctx, todayISO: TODAY });
  assert.equal(past.taskDraft.activeFrom, undefined);
  // Without today in the context nothing is written.
  assert.equal(draftToSave(draftWith({ ...base, dateISO: "2026-12-08" }), ctx).taskDraft.activeFrom, undefined);
});

test("a future repeat start round-trips, and After N counts from it", () => {
  const draft = draftWith({ mode: "repeat", dateISO: "2026-12-08", days: ["tuesday", "thursday"], end: { kind: "after", count: 4 }, slots: [slot("06:30 AM", "07:15 AM")] });
  const save = draftToSave(draft, { ...ctx, todayISO: TODAY });
  assert.equal(save.taskDraft.activeFrom, "2026-12-08");
  assert.equal(save.taskDraft.activeUntil, "2026-12-17");
  const task = { id: "t", ...save.taskDraft, activeUntil: undefined };
  const back = draftFromTask(task, { tuesday: task, thursday: task }, TODAY, plans);
  assert.equal(back.schedule.mode, "repeat");
  assert.equal(back.schedule.dateISO, "2026-12-08");
  assert.deepEqual(back.schedule.days, ["tuesday", "thursday"]);
  // A start already passed stays a range, so an edit keeps its window.
  const old = draftFromTask({ ...task, activeFrom: "2026-11-01" }, { tuesday: task }, TODAY, plans);
  assert.equal(old.schedule.mode, "range");
});

test("a future-start repeat with an end is stored the same as a range, so it reloads as a range and saves unchanged", () => {
  // Nothing in the stored task tells Repeat (start + "After N" / "On date") from Range
  // (+ "Repeat within range"): both are activeFrom, activeUntil and the weekdays. So the
  // load stays a Range, and the round trip is lossless.
  const repeat = draftWith({ mode: "repeat", dateISO: "2026-12-08", days: ["tuesday", "thursday"], end: { kind: "on", dateISO: "2026-12-31" }, slots: [slot("06:30 AM", "07:15 AM")] });
  const first = draftToSave(repeat, { ...ctx, todayISO: TODAY });
  const task = { id: "t", ...first.taskDraft };
  const back = draftFromTask(task, { tuesday: task, thursday: task }, TODAY, plans);
  assert.equal(back.schedule.mode, "range");
  assert.equal(back.schedule.dateISO, "2026-12-08");
  assert.equal(back.schedule.untilISO, "2026-12-31");
  assert.equal(back.schedule.rangeWeekdaysOn, true);
  assert.deepEqual(back.schedule.days, ["tuesday", "thursday"]);
  const second = draftToSave(back, { ...ctx, todayISO: TODAY });
  assert.deepEqual(second.taskDraft, first.taskDraft);
  assert.deepEqual(second.repeatDays, first.repeatDays);
  // A range over every day keeps "Repeat within range" off.
  const all = { ...task, activeFrom: "2026-12-08", activeUntil: "2026-12-31" };
  const everyDay = draftFromTask(all, Object.fromEntries(DAYS_ALL.map((d) => [d, all])), TODAY, plans);
  assert.equal(everyDay.schedule.mode, "range");
  assert.equal(everyDay.schedule.rangeWeekdaysOn, false);
});

test("commitments keep their category, and no plan", () => {
  const d = draftWith({ mode: "once", slots: [slot("06:30 AM", "07:15 AM")] }, { taskType: "commitment", categoryId: "c1" });
  const save = draftToSave(d, ctx);
  assert.equal(save.taskDraft.categoryId, "c1");
  assert.equal(save.taskDraft.planId, "");
});

test("scheduleChips shows how a repeat ends", () => {
  const base = { mode: "repeat", days: ["tuesday", "thursday"], slots: [slot("06:30 AM", "07:15 AM")] };
  assert.deepEqual(scheduleChips(draftWith({ ...base, end: { kind: "after", count: 4 } })).map((c) => c.label), ["Every Tue, Thu", "4 times", "6:30 AM – 7:15 AM", "45 min"]);
  assert.equal(scheduleChips(draftWith({ ...base, end: { kind: "on", dateISO: "2027-01-12" } }))[1].label, "Until 12 Jan");
  assert.equal(scheduleChips(draftWith(base)).length, 3);
});

test("scheduleChips marks only guessed parts, never typed timing", () => {
  const base = { mode: "repeat", days: ["tuesday"], slots: [slot("06:30 AM", "07:15 AM")] };
  const typed = applyTiming(draftWith(base), { title: "Run", matched: "6:30am", startTime: "06:30 AM", endTime: "07:00 AM" }, null).draft;
  assert.ok(scheduleChips(typed).every((c) => !c.guessed));
  const guessedTime = scheduleChips(draftWith(base, { guessed: new Set(["time"]) }));
  assert.deepEqual(guessedTime.map((c) => !!c.guessed), [false, true, true]);
  const guessedDays = scheduleChips(draftWith(base, { guessed: new Set(["days"]) }));
  assert.deepEqual(guessedDays.map((c) => !!c.guessed), [true, false, false]);
});

test("the Repeat every dropdown lists its units and shows a loaded unusual interval", async () => {
  const { everyOptions, everyValue, everyFromValue, monthDayLabel } = await import("@/packages/core/lib/taskDraft/index.ts");
  const labels = (e) => everyOptions(e).map((o) => o.label);
  assert.deepEqual(labels({ unit: "week", interval: 1 }), ["Day", "Week", "2 weeks", "3 weeks", "4 weeks", "Month"]);
  assert.deepEqual(labels({ unit: "week", interval: 6 }), ["Day", "Week", "2 weeks", "3 weeks", "4 weeks", "6 weeks", "Month"]);
  assert.deepEqual(labels({ unit: "day", interval: 2 }), ["Day", "2 days", "Week", "2 weeks", "3 weeks", "4 weeks", "Month"]);
  for (const e of [{ unit: "day", interval: 1 }, { unit: "day", interval: 2 }, { unit: "week", interval: 3 }, { unit: "week", interval: 6 }, { unit: "month" }]) {
    assert.deepEqual(everyFromValue(everyValue(e)), e);
    assert.ok(everyOptions(e).some((o) => o.value === everyValue(e)), "the current value is always an option");
  }
  assert.equal(monthDayLabel("2026-12-31"), "Day 31 of the month");
  assert.equal(monthDayLabel("2026-12-05"), "Day 5 of the month");
});

test("planChips names a task's live routine, and leaves an archived one out", () => {
  const d = draftWith({}, { planId: "", categoryId: "", routineId: "r1" });
  const chips = planChips(d, plans, [], [{ id: "r1", title: "Morning routine", icon: "sun" }]);
  assert.deepEqual(chips.map((c) => c.label), ["Morning routine"]);
  assert.equal(chips[0].icon, "sun");
  assert.deepEqual(planChips(d, plans, [], [{ id: "r1", title: "Old", archived: true }]), []);
  assert.deepEqual(planChips(d, plans, []), []);
});

test("draftToSave writes routineId even when cleared, so an edit leaves the routine", () => {
  const inRoutine = draftToSave(draftWith({}, { routineId: "r1" }), ctx);
  assert.equal(inRoutine.taskDraft.routineId, "r1");
  const cleared = draftToSave(draftWith({}, { routineId: undefined }), { ...ctx, taskId: "t1" });
  assert.ok("routineId" in cleared.taskDraft);
  assert.equal(cleared.taskDraft.routineId, undefined);
});
