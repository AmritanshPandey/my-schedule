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

const R = await import("../lib/routines.ts");
const { migrateRitualsToRoutines } = await import("../lib/routineMigration.ts");
const { buildDemoSchedule } = await import("../lib/demoData.ts");
const { calculateRitualStats } = await import("../lib/consistency/calculateRitualStreak.ts");
const { ritualDayProgress } = await import("../lib/consistency/ritualDayStatus.ts");
const { completionForDate } = await import("../lib/taskCompletion.ts");
const { DAYS, dayKeyOfISO } = await import("../lib/scheduleConstants.ts");
const { localISODate } = await import("../lib/dateUtils.ts");

const NOW = new Date("2026-12-14T10:00:00"); // Monday
const TODAY = localISODate(NOW);
const emptyDays = () => Object.fromEntries(DAYS.map((d) => [d, []]));
const base = () => ({ goals: [], plans: [], categories: [], activities: emptyDays(), progressTrackers: [], metricEntries: [], milestones: [], routines: [], rituals: [], ritualCompletions: [], notes: [], events: [], preferences: {} });
const dayOf = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return localISODate(d); };
const doneOn = (s, id, iso) => {
  const c = s.activities[dayKeyOfISO(iso)].find((t) => t.id === id);
  return c ? completionForDate(c, iso).completed : false;
};

test("the demo's routines read the same through the new view as from the old store", () => {
  const s = buildDemoSchedule(NOW);
  assert.ok(s.rituals.length > 0);
  const view = R.routineView(s);
  // The demo's plans without an end bring routines of their own.
  const fromPlans = view.rituals.filter((r) => r.id.startsWith("demo-task-"));
  assert.equal(view.rituals.length - fromPlans.length, s.rituals.length);
  for (const old of s.rituals) {
    const now = view.rituals.find((r) => r.id === old.id);
    assert.ok(now, old.id);
    assert.equal(now.title, old.title);
    assert.equal(now.anyTime ?? false, old.anyTime ?? false, old.id);
    assert.equal(now.target, old.target);
    assert.equal(now.unit, old.unit);
    for (const upto of [TODAY, dayOf(TODAY, -1), dayOf(TODAY, -9)]) {
      const before = calculateRitualStats(old, s.ritualCompletions, upto);
      const after = calculateRitualStats(now, view.ritualCompletions, upto);
      assert.equal(after.streak, before.streak, `${old.id} streak @${upto}`);
      assert.equal(after.adherencePct, before.adherencePct, `${old.id} adherence @${upto}`);
      assert.deepEqual(after.dots, before.dots, `${old.id} dots @${upto}`);
    }
    for (let i = 0; i < 20; i++) {
      const iso = dayOf(TODAY, -i);
      const b = ritualDayProgress(old, s.ritualCompletions.filter((c) => c.ritualId === old.id && c.date === iso));
      const a = ritualDayProgress(now, view.ritualCompletions.filter((c) => c.ritualId === old.id && c.date === iso));
      assert.equal(a.complete, b.complete, `${old.id} complete ${iso}`);
      assert.equal(a.value, b.value, `${old.id} value ${iso}`);
    }
  }
});

function withRoutine(ritual) {
  const s = base();
  const out = migrateRitualsToRoutines({ rituals: [ritual], ritualCompletions: [], routines: [], activities: s.activities, milestones: [] }, TODAY, { startTime: "06:00 AM", endTime: "10:00 PM" });
  return { ...s, ...out };
}

test("logging up to the target makes the day done; undoing takes it back", () => {
  let s = withRoutine({ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 1000, unit: "ml" });
  s = R.logRoutineAmount("w", TODAY, 500, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), false);
  s = R.logRoutineAmount("w", TODAY, 500, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), true);
  const mon = s.activities.monday.find((t) => t.id === "w");
  assert.equal(mon.completed, true, "today's live flag follows");
  s = R.undoLastRoutineLog("w", TODAY, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), false);
  assert.equal(s.activities.monday.find((t) => t.id === "w").completed, undefined);
});

test("a past day's log lands on that weekday's copy", () => {
  let s = withRoutine({ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 300 });
  const fri = "2026-12-11";
  s = R.logRoutineAmount("w", fri, 300, NOW)(s);
  assert.equal(doneOn(s, "w", fri), true);
  assert.equal(s.activities.friday.find((t) => t.id === "w").completed, undefined, "a past day never sets live flags");
});

test("mark done records the rating, ticks every item, and unmark takes both back", () => {
  let s = withRoutine({ id: "am", title: "Morning", time: "06:00", trackingType: "checklist", steps: [{ id: "a", label: "Stretch" }, { id: "b", label: "Journal" }] });
  s = R.toggleRoutineStep("am", "a", TODAY, NOW)(s);
  s = R.markRoutineDone("am", TODAY, 70, NOW)(s);
  const view = R.routineView(s);
  const rows = view.ritualCompletions.filter((c) => c.date === TODAY);
  assert.equal(rows.find((c) => c.stepId === undefined && c.value === undefined).followed, 70);
  assert.deepEqual(s.activities.monday.find((t) => t.id === "am").completedSubtaskIds, ["a", "b"]);
  s = R.markRoutineDone("am", TODAY, 100, NOW)(s);
  assert.equal(R.routineView(s).ritualCompletions.filter((c) => c.date === TODAY && c.stepId === undefined).length, 1, "re-marking updates, never adds");
  s = R.unmarkRoutineDone("am", TODAY, NOW)(s);
  assert.equal(doneOn(s, "am", TODAY), false);
  assert.deepEqual(s.activities.monday.find((t) => t.id === "am").completedSubtaskIds, ["a"], "the item ticked by hand stays");
});

test("ticking every item makes the day done", () => {
  let s = withRoutine({ id: "am", title: "Morning", time: "06:00", trackingType: "checklist", steps: [{ id: "a", label: "x" }, { id: "b", label: "y" }] });
  s = R.toggleRoutineStep("am", "a", TODAY, NOW)(s);
  s = R.toggleRoutineStep("am", "b", TODAY, NOW)(s);
  assert.equal(doneOn(s, "am", TODAY), true);
  s = R.toggleRoutineStep("am", "b", TODAY, NOW)(s);
  assert.equal(doneOn(s, "am", TODAY), false);
});

test("the plain toggle marks a day and clears it", () => {
  let s = withRoutine({ id: "g", title: "Gym", time: "07:00" });
  s = R.toggleRoutineDay("g", TODAY, NOW)(s);
  assert.equal(doneOn(s, "g", TODAY), true);
  s = R.toggleRoutineDay("g", TODAY, NOW)(s);
  assert.equal(doneOn(s, "g", TODAY), false);
});

test("add, edit and delete a routine", () => {
  let id;
  let s = R.addRoutine({ title: "Read", time: "21:00", duration: 30, repeatDays: ["monday", "tuesday"], trackingType: "count", target: 20, unit: "pages", color: "sky" }, (x) => (id = x))(base());
  assert.deepEqual(R.daysOfTask(s, id), ["monday", "tuesday"]);
  assert.equal(s.routines.length, 1);
  assert.deepEqual(s.activities.monday[0].amount, { kind: "count", target: 20, unit: "pages" });
  s = R.logRoutineAmount(id, TODAY, 5, NOW)(s);

  s = R.updateRoutine(id, { title: "Read more", time: "21:00", repeatDays: ["tuesday", "wednesday"], color: "rose" })(s);
  assert.deepEqual(R.daysOfTask(s, id), ["tuesday", "wednesday"]);
  const tue = s.activities.tuesday.find((t) => t.id === id);
  assert.equal(tue.title, "Read more");
  assert.equal(tue.amount, undefined, "turning tracking off removes the amount");
  assert.equal(s.routines[0].title, "Read more");
  assert.equal(s.routines[0].color, "rose");
  assert.equal(R.taskHistory(s, id).filter((e) => e.completionType === "log").length, 1, "the dropped Monday's history moved, not lost");

  s = R.deleteRoutineTask(id)(s);
  assert.equal(R.daysOfTask(s, id).length, 0);
  assert.equal(s.routines.length, 0);
});

test("removing one logged entry by id", () => {
  let s = withRoutine({ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 500 });
  s = R.logRoutineAmount("w", TODAY, 500, NOW)(s);
  const id = R.taskHistory(s, "w").find((e) => e.completionType === "log").id;
  s = R.removeRoutineLog(id, NOW)(s);
  assert.equal(doneOn(s, "w", TODAY), false);
});

test("routineTitles maps live routines to their names and leaves archived ones out", async () => {
  const { routineTitles } = await import("@/lib/routines.ts");
  const titles = routineTitles([
    { id: "r1", title: "Morning routine" },
    { id: "r2", title: "Old", archived: true },
  ]);
  assert.equal(titles.get("r1"), "Morning routine");
  assert.equal(titles.has("r2"), false);
  assert.equal(routineTitles(undefined).size, 0);
});

// ── Each task's own dates and repeat rules ───────────────────────────────────

const { ritualScheduledOnDate } = await import("../lib/consistency/calculateRitualStreak.ts");
const { buildAllRoutinesMonthDays } = await import("../lib/consistency/ritualCalendar.ts");
const { groupRitualsByTime } = await import("../lib/timeline/groupRitualsByTime.ts");
const { selectNeedsAttention } = await import("../lib/needsAttention.ts");
const { isTaskScheduledOn } = await import("../lib/taskOccurrence.ts");

const rtTask = (id, over = {}) => ({ id, title: id, planId: "", routineId: "rt", startTime: "08:00 PM", endTime: "09:00 PM", ...over });
const inRoutine = (byDay, routine = {}) => ({
  ...base(), routines: [{ id: "rt", title: "Diet", ...routine }], activities: { ...emptyDays(), ...byDay },
});
const everyDay = (task) => Object.fromEntries(DAYS.map((d) => [d, [task]]));
const shim = (s, id) => R.routineView(s).rituals.find((r) => r.id === id);
const doneEvent = (id, iso) => ({ id: `${id}~${iso}`, taskId: id, completedAt: new Date(`${iso}T12:00:00`).toISOString(), completionType: "task" });

test("a routine task is due on exactly the dates the timeline says", () => {
  const rules = [
    {},
    { activeFrom: "2026-12-10" },
    { activeUntil: "2026-12-20" },
    { recurrence: { type: "weekly", interval: 2, anchorISO: "2026-12-01" } },
    { recurrence: { type: "daily", interval: 3, anchorISO: "2026-12-02" } },
    { recurrence: { type: "monthly", dayOfMonth: 31, anchorISO: "2026-11-01" } },
    { recurrence: { type: "once", dateISO: "2026-12-16" } },
    { exceptions: { "2026-12-15": { skipped: true } } },
  ];
  for (const rule of rules) {
    const t = rtTask("t", rule);
    const ritual = shim(inRoutine(everyDay(t)), "t");
    for (let i = -45; i < 60; i++) {
      const iso = dayOf(TODAY, i);
      assert.equal(ritualScheduledOnDate(ritual, iso), isTaskScheduledOn(t, iso, true), `${JSON.stringify(rule)} ${iso}`);
    }
  }
});

test("each weekday's copy keeps its own dates", () => {
  const s = inRoutine({ monday: [rtTask("t", { activeUntil: "2026-12-01" })], tuesday: [rtTask("t")] });
  assert.equal(ritualScheduledOnDate(shim(s, "t"), "2026-12-14"), false);
  assert.equal(ritualScheduledOnDate(shim(s, "t"), "2026-12-15"), true);
  assert.equal(ritualScheduledOnDate(shim(s, "t"), "2026-12-16"), false);
});

test("days before a task started or after it ended are not misses, and what was done still counts", () => {
  const history = [dayOf(TODAY, -3), dayOf(TODAY, -2), dayOf(TODAY, -1)];
  const started = inRoutine(Object.fromEntries(DAYS.map((d) => [d, [rtTask("t", {
    activeFrom: history[0],
    completionHistory: history.filter((iso) => dayKeyOfISO(iso) === d).map((iso) => doneEvent("t", iso)),
  })]])));
  const view = R.routineView(started);
  const stats = calculateRitualStats(view.rituals[0], view.ritualCompletions, history[2]);
  assert.equal(stats.streak, 3);
  assert.equal(stats.adherencePct, 100);

  const ended = inRoutine(Object.fromEntries(DAYS.map((d) => [d, [rtTask("t", {
    activeUntil: history[1],
    completionHistory: history.slice(0, 2).filter((iso) => dayKeyOfISO(iso) === d).map((iso) => doneEvent("t", iso)),
  })]])));
  const ev = R.routineView(ended);
  const days = buildAllRoutinesMonthDays(ev.rituals, ev.ritualCompletions, 2026, 11, TODAY);
  const on = (iso) => days.find((d) => d.dateISO === iso).status;
  assert.equal(on(history[1]), "complete");
  assert.equal(on(history[2]), "not-scheduled");
  assert.equal(groupRitualsByTime(ev.rituals, TODAY, 0, 1440, 0, 60).length, 0);
});

test("an ended routine's streak is not at risk", () => {
  const history = [1, 2, 3, 4, 5].map((n) => dayOf(TODAY, -n));
  const make = (over) => inRoutine(Object.fromEntries(DAYS.map((d) => [d, [rtTask("t", {
    ...over, completionHistory: history.filter((iso) => dayKeyOfISO(iso) === d).map((iso) => doneEvent("t", iso)),
  })]])));
  const at = (s) => JSON.stringify(selectNeedsAttention(s, TODAY, dayKeyOfISO(TODAY), new Set())).includes('"t"');
  assert.equal(at(make({})), true, "a live streak is");
  assert.equal(at(make({ activeUntil: dayOf(TODAY, -1) })), false);
});

test("ended tasks leave the current list for a date; ones not started yet stay", () => {
  const s = inRoutine({
    monday: [
      rtTask("ended", { activeUntil: "2026-12-01" }),
      rtTask("lastDay", { activeUntil: TODAY }),
      rtTask("later", { activeFrom: "2027-01-01" }),
      rtTask("past", { recurrence: { type: "once", dateISO: "2026-12-07" } }),
      rtTask("live"),
      rtTask("half", { activeUntil: "2026-12-01" }),
    ],
    tuesday: [rtTask("half")],
  });
  const { rituals } = R.routineView(s);
  const ids = (iso) => R.currentRituals(rituals, iso).map((r) => r.id);
  assert.deepEqual(ids(TODAY), ["lastDay", "later", "live", "half"]);
  assert.deepEqual(ids("2026-11-30"), ["ended", "lastDay", "later", "past", "live", "half"], "a past day still lists what ran then");
  assert.equal(rituals.length, 6, "the view itself keeps them");
  assert.equal(ritualScheduledOnDate(shim(s, "later"), TODAY), false);
});

// ── Editing a routine task ───────────────────────────────────────────────────

/** What the routine form sends back for a ritual it was opened with (RitualSheet's fields). */
const formOf = ({ id: _id, copies: _copies, quickAmounts: _quick, ...r }) => ({ notes: undefined, recurrence: { kind: "daily" }, ...r, trackingType: r.trackingType === "checkbox" ? undefined : r.trackingType });
const copyOf = (s, day, id = "t") => s.activities[day].find((t) => t.id === id);

test("editing a task renames its routine only when it is the only one and shared the name", () => {
  const rename = (s, id = "t") => R.updateRoutine(id, { ...formOf(shim(s, id)), title: "New" })(s);
  let s = rename(inRoutine({ monday: [rtTask("t")] }, { title: "t" }));
  assert.equal(s.routines[0].title, "New");
  s = rename(inRoutine({ monday: [rtTask("t")] }));
  assert.equal(s.routines[0].title, "Diet", "named differently: only the task is renamed");
  assert.equal(copyOf(s, "monday").title, "New");
  s = rename(inRoutine({ monday: [rtTask("t"), rtTask("u")] }, { title: "t" }));
  assert.equal(s.routines[0].title, "t", "several tasks: only the task is renamed");
  assert.equal(copyOf(s, "monday").title, "New");
});

test("saving the form unchanged changes nothing the form can't show", () => {
  const slots = [{ startTime: "08:00 AM", endTime: "08:30 AM" }, { startTime: "06:00 PM", endTime: "06:30 PM" }];
  const tasks = [
    rtTask("t", { slots, startTime: "08:00 AM", endTime: "08:30 AM", reminderLeadMinutes: 10 }),
    rtTask("t", { recurrence: { type: "monthly", dayOfMonth: 5, anchorISO: "2026-01-01" } }),
    rtTask("t", { recurrence: { type: "weekly", interval: 2, anchorISO: "2026-01-01" }, activeUntil: "2027-01-01" }),
    rtTask("t", { subtaskMode: "steps", subtasks: [{ id: "a", task: "A", duration: "5 min", mark: { done: true, at: "2026-12-01T10:00:00.000Z" } }] }),
    rtTask("t", { amount: { target: 500, unit: "ml", quickAmounts: [100] } }),
  ];
  for (const t of tasks) {
    const s = inRoutine(everyDay(t));
    assert.deepEqual(R.updateRoutine("t", formOf(shim(s, "t")))(s).activities, s.activities, JSON.stringify(t));
  }
  const perDay = inRoutine({ monday: [rtTask("t")], tuesday: [rtTask("t", { startTime: "06:00 AM", endTime: "07:00 AM" })] });
  assert.deepEqual(R.updateRoutine("t", { ...formOf(shim(perDay, "t")), title: "New" })(perDay).activities.tuesday[0].startTime, "06:00 AM");
});

test("changing the time moves the first block and keeps the others", () => {
  const slots = [{ startTime: "08:00 AM", endTime: "08:30 AM" }, { startTime: "06:00 PM", endTime: "06:30 PM" }];
  const s = inRoutine({ monday: [rtTask("t", { slots, startTime: "08:00 AM", endTime: "08:30 AM" })] });
  const t = copyOf(R.updateRoutine("t", { ...formOf(shim(s, "t")), time: "09:00" })(s), "monday");
  assert.deepEqual(t.slots, [{ startTime: "09:00 AM", endTime: "09:30 AM" }, slots[1]]);
  assert.deepEqual([t.startTime, t.endTime], ["09:00 AM", "09:30 AM"]);
  const anytime = copyOf(R.updateRoutine("t", { ...formOf(shim(s, "t")), anyTime: true })(s), "monday");
  assert.equal(anytime.allDay, true);
  assert.equal(anytime.slots, undefined);
});

test("editing one item keeps the others' details", () => {
  const s = inRoutine({ monday: [rtTask("t", { subtasks: [{ id: "a", task: "A", duration: "5 min" }, { id: "b", task: "B", duration: "9 min" }] })] });
  const form = formOf(shim(s, "t"));
  const t = copyOf(R.updateRoutine("t", { ...form, steps: [{ id: "a", label: "A2" }, form.steps[1], { id: "c", label: "C" }] })(s), "monday");
  assert.deepEqual(t.subtasks, [{ id: "a", task: "A2", duration: "5 min" }, { id: "b", task: "B", duration: "9 min" }, { id: "c", task: "C" }]);
});

test("picking weekdays replaces a rule that only made sense on every day", () => {
  const s = inRoutine(everyDay(rtTask("t", { recurrence: { type: "monthly", dayOfMonth: 5, anchorISO: "2026-01-01" } })));
  const out = R.updateRoutine("t", { ...formOf(shim(s, "t")), repeatDays: ["monday"], recurrence: { kind: "custom", days: ["monday"] } })(s);
  assert.deepEqual(R.daysOfTask(out, "t"), ["monday"]);
  assert.equal(copyOf(out, "monday").recurrence, undefined);
  assert.equal("copies" in copyOf(out, "monday"), false);
});

test("an ended routine isn't highlighted or listed this week, but its past days count", async () => {
  const { buildRoutineInsights } = await import("../lib/consistency/routineInsights.ts");
  const { selectRoutineConsistency } = await import("../lib/overview.ts");
  // TODAY is a Monday: it ended on Saturday, after five done days.
  const done = [2, 3, 4, 5, 6].map((n) => dayOf(TODAY, -n));
  const s = inRoutine(Object.fromEntries(DAYS.map((d) => [d, [rtTask("t", {
    activeFrom: done[4], activeUntil: done[0], completionHistory: done.filter((iso) => dayKeyOfISO(iso) === d).map((iso) => doneEvent("t", iso)),
  })]])));
  const view = R.routineView(s);
  const insights = buildRoutineInsights(view.rituals, view.ritualCompletions, TODAY);
  assert.equal(insights.overallPct, 100);
  assert.equal(insights.mostConsistent, null);
  assert.deepEqual(selectRoutineConsistency(s, TODAY), { rows: [], pct: 0 });
  assert.equal(selectRoutineConsistency(s, done[0]).rows.length, 1, "the week it ended still lists it");
});

// ── Steps tasks: the day's task event is what "done" means ──────────────────

const { toggleSubtaskCompleteForDate } = await import("../lib/taskCompletion.ts");
const { convertOngoingPlans } = await import("../packages/core/lib/goalTargetMigration.ts");
const { completedRitualIdsOn } = await import("../lib/consistency/ritualDayStatus.ts");
const twoSteps = { subtasks: [{ id: "a", task: "Read" }, { id: "b", task: "Write" }] };
/** Tick item "a" on each date, the way the timeline does. */
const tickA = (s, id, dates) => dates.reduce((acc, iso) => {
  const day = dayKeyOfISO(iso);
  return { ...acc, activities: { ...acc.activities, [day]: acc.activities[day].map((t) => (t.id === id ? { ...t, ...toggleSubtaskCompleteForDate(t, "a", ["a", "b"], iso) } : t)) } };
}, s);
const doneDays = (s, id) => {
  const { rituals, ritualCompletions } = R.routineView(s);
  return Array.from({ length: 14 }, (_, i) => dayOf(TODAY, i - 13)).filter((iso) => completedRitualIdsOn(rituals, ritualCompletions, iso).has(id));
};

test("a Steps task's done days and streak survive its plan becoming a routine", () => {
  const ticked = [1, 2, 3, 5].map((n) => dayOf(TODAY, -n)).sort();
  for (const [subtaskMode, days, streak] of [["steps", ticked, 3], ["checklist", [], 0]]) {
    const task = rtTask("t", { planId: "p1", routineId: undefined, activeFrom: dayOf(TODAY, -13), subtaskMode, ...twoSteps });
    const before = tickA({ ...base(), plans: [{ id: "p1", title: "Book", category: "x", emoji: "x", color: "x", items: [] }], activities: everyDay(task) }, "t", ticked);
    assert.deepEqual(Array.from({ length: 14 }, (_, i) => dayOf(TODAY, i - 13)).filter((iso) => doneOn(before, "t", iso)), days, `${subtaskMode} before`);
    const after = convertOngoingPlans(before);
    assert.equal(after.activities.monday[0].routineId, "rt_p1");
    assert.deepEqual(doneDays(after, "t"), days, `${subtaskMode} after`);
    const { rituals, ritualCompletions } = R.routineView(after);
    assert.equal(calculateRitualStats(rituals[0], ritualCompletions, dayOf(TODAY, -1)).streak, streak, subtaskMode);
  }
});

test("a Steps day reads as done, not as marked by hand, and shows the steps ticked", () => {
  const yesterday = dayOf(TODAY, -1);
  const s = tickA(inRoutine(everyDay(rtTask("t", { subtaskMode: "steps", ...twoSteps }))), "t", [yesterday]);
  const p = ritualDayProgress(shim(s, "t"), R.routineView(s).ritualCompletions.filter((c) => c.date === yesterday));
  assert.deepEqual([p.complete, p.markedDone, p.followed, p.stepsDone, p.stepsTotal], [true, false, 100, 1, 2]);
});

test("one tick settles a repeating Steps day; unticking it takes that back", () => {
  let s = inRoutine(everyDay(rtTask("t", { subtaskMode: "steps", ...twoSteps })));
  s = R.toggleRoutineStep("t", "a", TODAY, NOW)(s);
  assert.equal(doneOn(s, "t", TODAY), true);
  assert.deepEqual(doneDays(s, "t"), [TODAY]);
  s = R.toggleRoutineStep("t", "b", TODAY, NOW)(s);
  s = R.toggleRoutineStep("t", "a", TODAY, NOW)(s);
  assert.deepEqual(doneDays(s, "t"), [TODAY], "b is still ticked");
  s = R.toggleRoutineStep("t", "b", TODAY, NOW)(s);
  assert.deepEqual(doneDays(s, "t"), []);
});

test("settling a split Steps day keeps what its blocks finished", () => {
  const auto = { ...doneEvent("t", TODAY), auto: true };
  const task = rtTask("t", { subtaskMode: "steps", ...twoSteps, slots: [{ startTime: "08:00 AM", endTime: "09:00 AM" }, { startTime: "08:00 PM", endTime: "09:00 PM" }], completionHistory: [auto] });
  const count = (t) => t.completionHistory.filter((e) => e.completionType === "task").length;
  assert.equal(count(R.settleDay(task, TODAY, TODAY)), 1);
  assert.equal(count(R.settleDay({ ...task, completionHistory: [] }, TODAY, TODAY)), 0);
});

test("a routine's wording says how often it really runs", async () => {
  const { describeRecurrence } = await import("@/packages/core/lib/ritualRecurrence.ts");
  const said = (days, over) => {
    const t = { id: "t", title: "T", startTime: "7:00 AM", endTime: "8:00 AM", planId: "", routineId: "rt_t", ...over };
    const activities = Object.fromEntries(all.map((d) => [d, days.includes(d) ? [t] : []]));
    return describeRecurrence(R.routineView({ activities, routines: [{ id: "rt_t", title: "T" }], plans: [] }).rituals[0]);
  };
  const all = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
  const anchorISO = "2026-11-03";
  for (const [days, recurrence, words] of [
    [all, undefined, "Every day"],
    [all, { type: "daily", interval: 1, anchorISO }, "Every day"],
    [all, { type: "daily", interval: 3, anchorISO }, "Every 3 days"],
    [all, { type: "monthly", dayOfMonth: 3, anchorISO }, "Every month"],
    [all, { type: "weekly", interval: 2, anchorISO }, "Every 2 weeks"],
    [["tuesday", "thursday"], { type: "weekly", interval: 2, anchorISO }, "Every 2 weeks on Tue, Thu"],
    [["tuesday"], { type: "once", dateISO: anchorISO }, "One time"],
    [["monday", "tuesday", "wednesday", "thursday", "friday"], undefined, "Weekdays"],
    [["tuesday", "thursday"], { type: "weekly", interval: 1, anchorISO }, "Tu · Th"],
  ]) {
    assert.equal(said(days, { recurrence }), words);
  }
});

// ── What was recorded stays recorded ─────────────────────────────────────────

const { buildRoutineInsights: insightsOf } = await import("../lib/consistency/routineInsights.ts");
const { applyAutoMissed } = await import("../lib/consistency/autoMiss.ts");
const { selectTodayRoutines } = await import("../lib/overview.ts");
const water = (over = {}) => ({ id: "w", title: "Water", time: "08:00", anyTime: true, trackingType: "quantity", target: 2000, unit: "ml", ...over });
const list = (steps) => ({ id: "c", title: "Morning", time: "06:00", trackingType: "checklist", steps });
const edit = (s, id, over, now = NOW) => R.updateRoutine(id, { ...formOf(shim(s, id)), ...over }, now)(s);
const past = (n) => Array.from({ length: n }, (_, i) => dayOf(TODAY, -i - 1));
const viewDone = (s, id, iso) => {
  const { rituals, ritualCompletions } = R.routineView(s);
  return completedRitualIdsOn(rituals, ritualCompletions, iso).has(id);
};
const agree = (s, id, iso, expected, note) => {
  assert.equal(doneOn(s, id, iso), expected, `${note ?? iso}: Today`);
  assert.equal(viewDone(s, id, iso), expected, `${note ?? iso}: Routine tab`);
};
const missedEvent = (id, iso) => ({ ...doneEvent(id, iso), id: `${id}~${iso}~missed`, completionType: "missed" });
const withMissed = (s, id, iso) => {
  const day = dayKeyOfISO(iso);
  return { ...s, activities: { ...s.activities, [day]: s.activities[day].map((t) => (t.id === id ? { ...t, completionHistory: [...(t.completionHistory ?? []), missedEvent(id, iso)] } : t)) } };
};

test("a new routine starts today: the days before it aren't misses", () => {
  for (const data of [
    { title: "Read", time: "21:00" },
    { title: "Run", time: "07:00", recurrence: { kind: "interval", intervalDays: 2, anchorDate: "2026-12-10" } },
  ]) {
    let id;
    let s = R.addRoutine(data, (x) => (id = x), NOW)(base());
    s = R.markRoutineDone(id, TODAY, 100, NOW)(s);
    const { rituals, ritualCompletions } = R.routineView(s);
    const stats = calculateRitualStats(rituals[0], ritualCompletions, TODAY);
    assert.deepEqual([stats.adherencePct, stats.followedPct, stats.streak], [100, 100, 1], data.title);
    assert.equal(buildAllRoutinesMonthDays(rituals, ritualCompletions, 2026, 11, TODAY).filter((d) => d.status === "missed").length, 0);
    assert.equal(insightsOf(rituals, ritualCompletions, TODAY).needsAttention, null);
  }
});

test("a task added to a routine from the task sheet starts today too", async () => {
  const { draftToSave } = await import("../packages/core/lib/taskDraft/io.ts");
  const schedule = { mode: "repeat", dateISO: TODAY, days: [...DAYS], rangeWeekdaysOn: false, every: { unit: "week", interval: 1 }, end: { kind: "never" }, allDay: false, slots: [{ startTime: "08:00 AM", endTime: "09:00 AM" }], groups: [], touched: true };
  const draft = { taskType: "task", title: "Stretch", planId: "", categoryId: "", schedule, details: {}, subtasks: [], subtaskMode: null, note: "", streak: false, guessed: new Set() };
  const ctx = { plans: [], categories: [], todayISO: TODAY };
  const from = (over, sched = {}, c = {}) => draftToSave({ ...draft, ...over, schedule: { ...schedule, ...sched } }, { ...ctx, ...c }).taskDraft.activeFrom;
  assert.equal(from({ routineId: "rt" }), TODAY);
  assert.equal(from({ routineId: "rt" }, { dateISO: "2026-12-20" }), "2026-12-20");
  assert.equal(from({ routineId: "rt" }, { mode: "once" }), undefined);
  assert.equal(from({ routineId: "rt" }, {}, { taskId: "t" }), undefined, "an edit never hides the past");
  assert.equal(from({}), undefined);
});

test("changing the goal leaves past days as they were recorded", () => {
  let s = withRoutine(water());
  for (const iso of past(5)) s = R.logRoutineAmount("w", iso, 2000, NOW)(s);
  for (const target of [3000, 1000, undefined]) {
    const out = edit(s, "w", { target });
    const { rituals, ritualCompletions } = R.routineView(out);
    const stats = calculateRitualStats(rituals[0], ritualCompletions, dayOf(TODAY, -1));
    assert.equal(stats.streak, 5, `target ${target}`);
    const p = ritualDayProgress(rituals[0], ritualCompletions.filter((c) => c.date === dayOf(TODAY, -1)));
    assert.deepEqual([p.complete, p.markedDone, p.followed, p.value], [true, false, 100, 2000]);
  }
  // Lowering it doesn't finish a day that closed short of the goal.
  const short = dayOf(TODAY, -6);
  let low = withMissed(R.logRoutineAmount("w", short, 1200, NOW)(s), "w", short);
  low = edit(low, "w", { target: 1000 });
  agree(low, "w", short, false, "short day");
  // Logging more on a day already recorded done keeps it done.
  const more = R.logRoutineAmount("w", dayOf(TODAY, -1), 100, NOW)(edit(s, "w", { target: 3000 }));
  agree(more, "w", dayOf(TODAY, -1), true, "logged more");
});

test("changing the items leaves past days as they were recorded", () => {
  const items = [{ id: "a", label: "A" }, { id: "b", label: "B" }];
  let s = withRoutine(list(items));
  for (const iso of past(4)) for (const { id } of items) s = R.toggleRoutineStep("c", id, iso, NOW)(s);
  const short = dayOf(TODAY, -5);
  s = withMissed(R.toggleRoutineStep("c", "a", short, NOW)(s), "c", short);
  const more = edit(s, "c", { steps: [...items, { id: "x", label: "X" }] });
  for (const iso of past(4)) agree(more, "c", iso, true);
  const fewer = edit(s, "c", { steps: [items[0]] });
  for (const iso of past(4)) agree(fewer, "c", iso, true);
  agree(fewer, "c", short, false, "short day");
});

test("a day two devices finished between them closes as done", () => {
  const iso = dayOf(TODAY, -1);
  const s = withRoutine(water());
  const log = (n) => ({ ...doneEvent("w", iso), id: `log${n}`, completionType: "log", value: 1000 });
  s.activities.sunday = s.activities.sunday.map((t) => ({ ...t, completionHistory: [log(1), log(2)] }));
  const out = applyAutoMissed({ ...s, preferences: { lastRolloverISO: iso } }, NOW);
  agree(out, "w", iso, true);
  assert.equal(R.taskHistory(out, "w").some((e) => e.completionType === "missed"), false);
});

test("changing today's goal or items changes today on every screen", () => {
  let s = R.logRoutineAmount("w", TODAY, 1200, NOW)(withRoutine(water()));
  agree(s, "w", TODAY, false, "before");
  s = edit(s, "w", { target: 1000 });
  agree(s, "w", TODAY, true, "lowered");
  assert.equal(copyOf(s, "monday", "w").completed, true);
  s = edit(s, "w", { target: 3000 });
  agree(s, "w", TODAY, false, "raised");
  assert.equal(copyOf(s, "monday", "w").completed, undefined);
  agree(edit(s, "w", { trackingType: undefined, target: undefined, unit: undefined }), "w", TODAY, false, "tracking off");

  let c = withRoutine(list([{ id: "a", label: "A" }, { id: "b", label: "B" }]));
  c = R.toggleRoutineStep("c", "a", TODAY, NOW)(c);
  c = edit(c, "c", { steps: [{ id: "a", label: "A" }] });
  agree(c, "c", TODAY, true, "item removed");
  c = edit(c, "c", { steps: [{ id: "a", label: "A" }, { id: "z", label: "Z" }] });
  agree(c, "c", TODAY, false, "item added");
  agree(edit(R.markRoutineDone("c", TODAY, 100, NOW)(c), "c", { steps: [{ id: "q", label: "Q" }] }), "c", TODAY, true, "marked by hand");
});

test("a weekday taken out and put back gets its days back", () => {
  let s = R.markRoutineDone("g", TODAY, 80, NOW)(withRoutine({ id: "g", title: "Gym", time: "07:00" }));
  const days = (...d) => ({ repeatDays: d, recurrence: { kind: "custom", days: d } });
  s = edit(s, "g", days("tuesday", "wednesday"));
  assert.equal(R.taskHistory(s, "g").length, 1);
  s = edit(s, "g", days("monday", "tuesday"));
  agree(s, "g", TODAY, true, "put back");
  assert.equal(copyOf(s, "monday", "g").completed, true, "today's live flag too");
  assert.equal(copyOf(s, "tuesday", "g").completionHistory?.length ?? 0, 0);
  s = R.unmarkRoutineDone("g", TODAY, NOW)(s);
  agree(s, "g", TODAY, false, "unmarked");
});

test("a day whose record already sits on another weekday can be cleared", () => {
  const stray = () => inRoutine({ monday: [rtTask("t")], tuesday: [rtTask("t", { completionHistory: [doneEvent("t", TODAY)] })] });
  for (const [name, change] of [["unmark", R.unmarkRoutineDone], ["toggle", R.toggleRoutineDay]]) {
    const s = change("t", TODAY, NOW)(stray());
    agree(s, "t", TODAY, false, name);
    assert.equal(R.taskHistory(s, "t").length, 0, name);
  }
  const rated = R.markRoutineDone("t", TODAY, 60, NOW)(stray());
  assert.deepEqual(R.taskHistory(rated, "t").map((e) => e.followed), [60], "re-rated, not marked twice");
  agree(rated, "t", TODAY, true, "re-rated");
});

test("an overnight routine keeps its length when it moves", () => {
  const s = inRoutine(everyDay(rtTask("t", { startTime: "11:00 PM", endTime: "07:00 AM" })));
  assert.equal(shim(s, "t").duration, 480);
  const t = copyOf(edit(s, "t", { time: "22:30" }), "monday");
  assert.deepEqual([t.startTime, t.endTime], ["10:30 PM", "06:30 AM"]);
});

test("today's row says whether its tick can be taken back", () => {
  const today = localISODate(new Date());
  const row = (s) => selectTodayRoutines(s, today).rows[0];
  const s = withRoutine(water({ target: 500 }));
  assert.deepEqual([row(s).done, row(s).markedDone], [false, false]);
  const logged = row(R.logRoutineAmount("w", today, 500)(s));
  assert.deepEqual([logged.done, logged.markedDone], [true, false]);
  const marked = row(R.markRoutineDone("w", today)(s));
  assert.deepEqual([marked.done, marked.markedDone], [true, true]);
});

test("today still open doesn't count against the week", () => {
  let s = inRoutine(everyDay(rtTask("t")));
  for (const iso of past(13)) s = R.markRoutineDone("t", iso, 100, NOW)(s);
  const at = (x) => { const v = R.routineView(x); return insightsOf(v.rituals, v.ritualCompletions, TODAY); };
  assert.deepEqual([at(s).overallPct, at(s).deltaVsLastWeek], [100, 0]);
  const first = inRoutine(everyDay(rtTask("t", { activeFrom: TODAY })));
  assert.equal(at(first).overallPct, null);
  assert.equal(at(R.markRoutineDone("t", TODAY, 100, NOW)(first)).overallPct, 100);
});

test("a day that hasn't come can't be done, but an old mark on one can be cleared", () => {
  const tomorrow = dayOf(TODAY, 1);
  const s = withRoutine(water());
  assert.equal(R.markRoutineDone("w", tomorrow, 100, NOW)(s), s);
  assert.equal(R.toggleRoutineDay("w", tomorrow, NOW)(s), s);
  assert.equal(R.logRoutineAmount("w", tomorrow, 2000, NOW)(s), s);
  const c = withRoutine(list([{ id: "a", label: "A" }]));
  assert.equal(R.toggleRoutineStep("c", "a", tomorrow, NOW)(c), c);
  const marked = inRoutine(everyDay(rtTask("t", { completionHistory: [doneEvent("t", tomorrow)] })));
  assert.equal(viewDone(R.unmarkRoutineDone("t", tomorrow, NOW)(marked), "t", tomorrow), false);
});
