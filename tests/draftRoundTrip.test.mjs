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

const { emptyDraft, draftFromTask, draftToSave, scheduleChips, scheduleSummary, validateDraft, switchMode, cloneSchedule, everyFromValue } = await import("@/packages/core/lib/taskDraft/index.ts");

const REAL_TODAY = "2026-12-07"; // a Monday
const DAYS_ALL = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const slot = (startTime, endTime) => ({ startTime, endTime });
const noPlan = { id: "p0", title: "Plain" };
const pastPlan = { id: "p1", title: "Plan", startDate: "2026-11-01", endDate: "2027-02-28" };
const EVERY = {
  day: { unit: "day", interval: 1 },
  week: { unit: "week", interval: 1 },
  "week-2": { unit: "week", interval: 2 },
  month: { unit: "month" },
};

const draftFor = (plan, schedule) => {
  const d = emptyDraft({ activeDay: "monday", todayISO: REAL_TODAY, planId: plan.id });
  return { ...d, title: "Thing", schedule: { ...d.schedule, touched: true, ...schedule } };
};

/** What a host stores: the saved Task, one copy per weekday (custom groups get their own slots). */
function stored(save) {
  const base = { id: "t", ...save.taskDraft };
  const copies = {};
  for (const day of save.repeatDays) {
    const own = save.perDaySlots?.[day];
    const allDay = save.perDayAllDay ? save.perDayAllDay[day] === true : base.allDay === true;
    copies[day] = own ? { ...base, slots: own.length > 1 ? own : undefined, startTime: own[0]?.startTime ?? "", endTime: own[0]?.endTime ?? "", allDay: allDay || undefined } : base;
  }
  return { task: base, copies };
}

const shape = (save) => ({
  recurrence: save.taskDraft.recurrence,
  activeFrom: save.taskDraft.activeFrom,
  activeUntil: save.taskDraft.activeUntil,
  slots: save.taskDraft.slots,
  startTime: save.taskDraft.startTime,
  endTime: save.taskDraft.endTime,
  allDay: save.taskDraft.allDay,
  days: save.repeatDays,
  perDaySlots: save.perDaySlots,
  perDayAllDay: save.perDayAllDay,
});

const timed = [slot("06:30 AM", "07:15 AM")];

function scheduleFor(mode, unit, allDay, start) {
  const base = { mode, every: EVERY[unit], allDay, slots: allDay ? [] : timed, days: ["tuesday", "thursday"], dateISO: start };
  if (mode === "range") return { ...base, untilISO: "2027-01-31", rangeWeekdaysOn: unit === "week" || unit === "week-2" };
  if (mode === "custom") {
    return {
      ...base,
      startISO: start,
      untilISO: "2027-01-31",
      groups: [
        { id: "g1", days: ["monday", "wednesday"], allDay, slots: allDay ? [] : timed },
        { id: "g2", days: ["friday"], allDay: !allDay, slots: allDay ? timed : [] },
      ],
    };
  }
  if (mode === "once") return { ...base, dateISO: "2026-12-09", days: ["wednesday"] };
  return base;
}

const cases = [];
for (const mode of ["once", "repeat", "range", "custom"]) {
  for (const unit of mode === "once" ? ["week"] : Object.keys(EVERY)) {
    for (const allDay of [false, true]) {
      for (const plan of [noPlan, pastPlan]) {
        for (const start of ["2026-11-06", "2026-12-14"]) {
          for (const today of [REAL_TODAY, "2026-12-10"]) cases.push({ mode, unit, allDay, plan, start, today });
        }
      }
    }
  }
}

test(`load, save unchanged: ${cases.length} combinations of mode, unit, all day, plan window, start and today`, () => {
  const failures = [];
  for (const c of cases) {
    const label = `${c.mode}/${c.unit}/${c.allDay ? "allDay" : "timed"}/${c.plan.startDate ? "plan" : "noPlan"}/start ${c.start}/today ${c.today}`;
    const ctx = { plans: [noPlan, pastPlan], todayISO: c.today };
    const original = draftToSave(draftFor(c.plan, scheduleFor(c.mode, c.unit, c.allDay, c.start)), ctx);
    const { task, copies } = stored(original);
    const back = draftFromTask(task, copies, c.today, [noPlan, pastPlan]);
    const again = draftToSave(back, { ...ctx, taskId: "t" });
    try {
      assert.deepEqual(shape(again), shape(original));
    } catch (e) {
      failures.push(`${label}\n${e.message.split("\n").slice(0, 14).join("\n")}`);
    }
  }
  assert.equal(failures.length, 0, `${failures.length} of ${cases.length} changed:\n${failures.slice(0, 4).join("\n---\n")}`);
});

test("a plain Mon/Thu task edited (title only) from a future occurrence gets no activeFrom", () => {
  const first = draftToSave(draftFor(noPlan, { mode: "repeat", days: ["monday", "thursday"], slots: timed, dateISO: REAL_TODAY }), { plans: [noPlan], todayISO: REAL_TODAY });
  const { task, copies } = stored(first);
  // The host passes the real today, whatever date the occurrence was opened from.
  const draft = { ...draftFromTask(task, copies, REAL_TODAY, [noPlan]), title: "Renamed" };
  const save = draftToSave(draft, { plans: [noPlan], todayISO: REAL_TODAY, taskId: "t" });
  assert.equal(save.taskDraft.activeFrom, undefined);
  assert.equal(save.taskDraft.title, "Renamed");
});

test("the old bug: loading with the occurrence's date as today would have written activeFrom", () => {
  // The guard now holds even then: nothing the user changed, so no start is written.
  const first = draftToSave(draftFor(noPlan, { mode: "repeat", days: ["monday", "thursday"], slots: timed, dateISO: REAL_TODAY }), { plans: [noPlan], todayISO: REAL_TODAY });
  const { task, copies } = stored(first);
  const draft = draftFromTask(task, copies, "2026-12-10", [noPlan]);
  assert.equal(draftToSave(draft, { plans: [noPlan], todayISO: REAL_TODAY, taskId: "t" }).taskDraft.activeFrom, undefined);
});

test("moving Starts to a future date on an edit does write activeFrom", () => {
  const first = draftToSave(draftFor(noPlan, { mode: "repeat", days: ["monday"], slots: timed, dateISO: REAL_TODAY }), { plans: [noPlan], todayISO: REAL_TODAY });
  const { task, copies } = stored(first);
  const draft = draftFromTask(task, copies, REAL_TODAY, [noPlan]);
  draft.schedule = { ...draft.schedule, dateISO: "2026-12-21" };
  assert.equal(draftToSave(draft, { plans: [noPlan], todayISO: REAL_TODAY, taskId: "t" }).taskDraft.activeFrom, "2026-12-21");
});

test("monthly plan task round-trips unchanged", () => {
  const first = draftToSave(draftFor(pastPlan, { mode: "repeat", every: EVERY.month, dateISO: "2026-11-06", slots: timed }), { plans: [pastPlan], todayISO: REAL_TODAY });
  assert.deepEqual(first.taskDraft.recurrence, { type: "monthly", dayOfMonth: 6, anchorISO: "2026-11-06" });
  assert.equal(first.taskDraft.activeFrom, "2026-11-01");
  const { task, copies } = stored(first);
  const back = draftFromTask(task, copies, REAL_TODAY, [pastPlan]);
  assert.equal(back.schedule.mode, "repeat");
  const again = draftToSave(back, { plans: [pastPlan], todayISO: REAL_TODAY, taskId: "t" });
  assert.deepEqual(again.taskDraft.recurrence, first.taskDraft.recurrence);
  assert.equal(again.taskDraft.activeFrom, "2026-11-01");
});

test("editing a monthly task's start moves its day of the month", () => {
  const first = draftToSave(draftFor(noPlan, { mode: "repeat", every: EVERY.month, dateISO: "2026-11-06", slots: timed }), { plans: [noPlan], todayISO: REAL_TODAY });
  const { task, copies } = stored(first);
  const draft = draftFromTask(task, copies, REAL_TODAY, [noPlan]);
  draft.schedule = { ...draft.schedule, dateISO: "2026-11-20" };
  assert.deepEqual(draftToSave(draft, { plans: [noPlan], todayISO: REAL_TODAY, taskId: "t" }).taskDraft.recurrence, { type: "monthly", dayOfMonth: 20, anchorISO: "2026-11-20" });
});

test("plain weekly plan task opens as Repeat", () => {
  const first = draftToSave(draftFor(pastPlan, { mode: "repeat", days: ["tuesday"], slots: timed, dateISO: REAL_TODAY }), { plans: [pastPlan], todayISO: REAL_TODAY });
  assert.equal(first.taskDraft.activeFrom, "2026-11-01");
  const { task, copies } = stored(first);
  const back = draftFromTask(task, copies, REAL_TODAY, [pastPlan]);
  assert.equal(back.schedule.mode, "repeat");
  assert.deepEqual(back.schedule.end, { kind: "never" });
});

test("a task with its own range inside a plan still opens as Range", () => {
  const first = draftToSave(draftFor(pastPlan, { mode: "range", dateISO: "2026-11-10", untilISO: "2027-01-31", days: ["tuesday"], rangeWeekdaysOn: true, slots: timed }), { plans: [pastPlan], todayISO: REAL_TODAY });
  const { task, copies } = stored(first);
  assert.equal(draftFromTask(task, copies, REAL_TODAY, [pastPlan]).schedule.mode, "range");
});

test("weekly-2 plan task round-trips unchanged", () => {
  const first = draftToSave(draftFor(pastPlan, { mode: "repeat", every: EVERY["week-2"], days: ["tuesday"], dateISO: "2026-11-03", slots: timed }), { plans: [pastPlan], todayISO: REAL_TODAY });
  const { task, copies } = stored(first);
  const again = draftToSave(draftFromTask(task, copies, REAL_TODAY, [pastPlan]), { plans: [pastPlan], todayISO: REAL_TODAY, taskId: "t" });
  assert.deepEqual(again.taskDraft.recurrence, { type: "weekly", interval: 2, anchorISO: "2026-11-03" });
  assert.equal(again.taskDraft.activeFrom, first.taskDraft.activeFrom);
  assert.equal(again.taskDraft.activeUntil, first.taskDraft.activeUntil);
});

test("a range with a monthly rule says so in its summary, not 'Every day'", () => {
  const d = draftFor(noPlan, { mode: "range", every: EVERY.month, dateISO: "2026-11-06", untilISO: "2027-01-31", slots: timed });
  assert.match(scheduleSummary(d).line, /Every month/);
  const two = draftFor(noPlan, { mode: "range", every: EVERY["week-2"], dateISO: "2026-11-06", untilISO: "2027-01-31", slots: timed });
  assert.match(scheduleSummary(two).line, /Every 2 weeks/);
});

test("a repeat that ends before it starts is not valid", () => {
  const d = draftFor(noPlan, { mode: "repeat", days: ["tuesday"], slots: timed, dateISO: "2026-12-14", end: { kind: "on", dateISO: "2026-12-08" } });
  assert.deepEqual(validateDraft(d), { ok: false, missing: "end" });
  assert.equal(validateDraft({ ...d, schedule: { ...d.schedule, end: { kind: "on", dateISO: "2026-12-14" } } }).ok, true);
});

test("editing a categorised commitment keeps its category", () => {
  const d = { ...draftFor(noPlan, { mode: "once", slots: timed, dateISO: "2026-12-09", days: ["wednesday"] }), taskType: "commitment", categoryId: "c1" };
  const first = draftToSave(d, { plans: [noPlan] });
  assert.equal(first.taskDraft.categoryId, "c1");
  assert.equal(first.taskDraft.planId, "");
  const { task, copies } = stored(first);
  const back = draftFromTask(task, copies, REAL_TODAY, [noPlan]);
  assert.equal(back.categoryId, "c1");
  assert.equal(draftToSave(back, { plans: [noPlan], taskId: "t" }).taskDraft.categoryId, "c1");
});

test("cloneSchedule copies deeply", () => {
  const a = draftFor(noPlan, { mode: "custom", groups: [{ id: "g", days: ["monday"], allDay: false, slots: timed }], slots: timed }).schedule;
  const b = cloneSchedule(a);
  b.groups[0].days.push("friday");
  b.slots[0].startTime = "09:00 AM";
  b.every.interval = 9;
  assert.deepEqual(a.groups[0].days, ["monday"]);
  assert.equal(a.slots[0].startTime, "06:30 AM");
  assert.equal(a.every.interval, 1);
});

test("switchMode carries days, times and the window start between modes", () => {
  const repeat = draftFor(noPlan, { mode: "repeat", days: ["tuesday", "thursday"], slots: timed, dateISO: "2026-12-14" }).schedule;
  const custom = switchMode(repeat, "custom");
  assert.deepEqual(custom.groups.map((g) => [g.days, g.slots]), [[["tuesday", "thursday"], timed]]);
  const range = switchMode(custom, "range");
  assert.deepEqual(range.days, ["tuesday", "thursday"]);
  assert.deepEqual(range.slots, timed);
  assert.equal(range.groups.length, 0);
  assert.equal(switchMode(range, "range"), range);
  assert.deepEqual(switchMode(repeat, "once").days, ["monday"]); // 14 Dec 2026 is a Monday
  // Custom has no day or month rule.
  const month = { ...repeat, every: { unit: "month" } };
  assert.deepEqual(switchMode(month, "custom").every, { unit: "week", interval: 1 });
});

test("Week to Month to Day to Week saves as a plain weekly task again", () => {
  let d = draftFor(noPlan, { mode: "repeat", days: ["tuesday"], slots: timed, dateISO: REAL_TODAY, every: EVERY["week-2"] });
  const save = (draft) => draftToSave(draft, { plans: [noPlan], todayISO: REAL_TODAY });
  const setEvery = (value) => { d = { ...d, schedule: { ...d.schedule, every: everyFromValue(value) } }; return save(d); };
  assert.equal(save(d).taskDraft.recurrence.type, "weekly");
  const month = setEvery("month");
  assert.equal(month.taskDraft.recurrence.type, "monthly");
  assert.equal(month.repeatDays.length, 7);
  const day = setEvery("day");
  assert.equal(day.taskDraft.recurrence.type, "daily");
  assert.equal(day.repeatDays.length, 7);
  const week = setEvery("week-1");
  assert.equal(week.taskDraft.recurrence, undefined);
  assert.deepEqual(week.repeatDays, ["tuesday"]);
});

test("a plan is optional: a task, a session and a block all save without one", () => {
  const d = { ...draftFor(noPlan, { mode: "once", slots: timed, dateISO: "2026-12-09", days: ["wednesday"] }), planId: "" };
  assert.equal(validateDraft(d).ok, true);
  assert.equal(validateDraft({ ...d, taskType: "session" }).ok, true);
  assert.equal(validateDraft({ ...d, taskType: "commitment" }).ok, true);
});

// ── A task that ended before any day a screen can show ──────────────────────
// Deleting a paused plan ends its routine's never-done tasks on NEVER_EXPECTED
// (planTaskWindow.ts). That is not a date to show.

const { NEVER_EXPECTED } = await import("@/packages/core/lib/planTaskWindow.ts");

test("an ended task shows that it has ended, never 1970, and saving it untouched keeps the stored end", () => {
  const rules = {
    weekly: {}, "every 2 weeks": { recurrence: { type: "weekly", interval: 2, anchorISO: "2026-11-03" } },
    daily: { recurrence: { type: "daily", interval: 3, anchorISO: "2026-11-03" } },
    monthly: { recurrence: { type: "monthly", dayOfMonth: 3, anchorISO: "2026-11-03" } },
    range: { activeFrom: "2026-11-03" },
    "range starting later": { activeFrom: "2027-02-01" },
  };
  for (const [name, over] of Object.entries(rules)) {
    for (const perDay of [false, true]) {
      const base = { id: "t", title: "Lift", planId: "", routineId: "rt_p1", startTime: "07:00 AM", endTime: "08:00 AM", activeUntil: NEVER_EXPECTED, ...over };
      const copies = { monday: base, tuesday: perDay ? { ...base, startTime: "09:00 AM", endTime: "10:00 AM" } : base };
      const label = `${name}${perDay ? ", per day" : ""}`;
      const draft = draftFromTask(base, copies, REAL_TODAY, []);
      const { title, line } = scheduleSummary(draft);
      const shown = [title, line, ...scheduleChips(draft).map((c) => c.label)].join(" | ");
      assert.doesNotMatch(shown, /1970|\/70|NaN|undefined|1 Jan/, label);
      assert.match(`${title} ${line}`, /Ended/, label);
      assert.ok(scheduleChips(draft).some((c) => c.label === "Ended"), label);
      assert.ok(!JSON.stringify(draft.schedule).includes("1970"), label);
      assert.equal(validateDraft(draft).ok, true, label);
      assert.equal(draftToSave(draft, { plans: [], todayISO: REAL_TODAY, taskId: "t" }).taskDraft.activeUntil, NEVER_EXPECTED, label);
    }
  }
});

test("an ended task can be given a new end, or none", () => {
  const base = { id: "t", title: "Lift", planId: "", startTime: "07:00 AM", endTime: "08:00 AM", activeUntil: NEVER_EXPECTED };
  const draft = draftFromTask(base, { monday: base }, REAL_TODAY, []);
  const until = (end) => draftToSave({ ...draft, schedule: { ...draft.schedule, end } }, { plans: [], todayISO: REAL_TODAY, taskId: "t" }).taskDraft.activeUntil;
  assert.equal(until({ kind: "never" }), undefined);
  assert.equal(until({ kind: "on", dateISO: "2027-03-01" }), "2027-03-01");
});
