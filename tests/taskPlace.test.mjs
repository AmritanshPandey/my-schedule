/**
 * Coverage for lib/taskPlace.ts: which plan or routine a task goes in when it
 * is added to a goal, the one save behind the task sheet, and the "When" row.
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

const { buildTaskSave, saveTask, placeCheck, withFittingGuess, goalOptions, placeValue, pickPlace, placeChips } = await import("@/packages/core/lib/taskPlace.ts");
const { emptyDraft, draftFromTask, pickDay, repeatOptions, repeatValue, applyRepeat, timeLabel, applyTiming } = await import("@/packages/core/lib/taskDraft/index.ts");
const { calculateGoalProgress } = await import("@/packages/core/lib/goalProgress.ts");
const { addDaysToISO } = await import("@/packages/core/lib/dateUtils.ts");
const { goalIdOfTask, routinesForGoal } = await import("@/packages/core/lib/planTasks.ts");

const TODAY = "2026-11-30"; // a Monday
const NOW = new Date("2026-11-30T12:00:00");
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const goal = (id, title, over = {}) => ({ id, title, status: "active", createdAt: "", updatedAt: "", schemaVersion: 1, ...over });
const plan = (id, title, over = {}) => ({ id, title, category: "fitness", emoji: "run", color: "emerald", items: [], startDate: "2026-11-01", endDate: "2026-12-31", ...over });
const schedule = (over = {}) => ({
  goals: [goal("g1", "Get fit")], goalConnections: [], plans: [], categories: [], activities: Object.fromEntries(DAYS.map((d) => [d, []])),
  progressTrackers: [], metricEntries: [], milestones: [], routines: [], notes: [], events: [], preferences: {}, ...over,
});
const newDraft = (over = {}, sch = {}) => {
  const d = emptyDraft({ activeDay: "monday", todayISO: TODAY });
  return { ...d, title: "Gym", ...over, schedule: { ...d.schedule, allDay: true, ...sch } };
};
const forever = { mode: "repeat", days: ["monday", "wednesday"] };
const save = (s, draft, extra = {}) => saveTask(buildTaskSave(draft, s, { todayISO: TODAY, ...extra }), NOW)(s);
const tasks = (s) => [...new Map(DAYS.flatMap((d) => s.activities[d]).map((t) => [t.id, t])).values()];
const goalOf = (s, t) => goalIdOfTask(t, new Map(s.plans.map((p) => [p.id, p])), new Map(s.routines.map((r) => [r.id, r])));
const load = (s, t) => {
  const copies = Object.fromEntries(DAYS.flatMap((d) => s.activities[d].filter((x) => x.id === t.id).map((x) => [d, x])));
  const d = draftFromTask(t, copies, TODAY, s.plans);
  return { ...d, goalId: goalOf(s, t) };
};
const event = (taskId, dateISO) => ({ id: `e-${dateISO}`, taskId, completedAt: new Date(`${dateISO}T12:00:00`).toISOString(), completionType: "task" });

test("a task that repeats with no end gets its own routine on the goal", () => {
  const s = save(schedule({ plans: [plan("p1", "Get fit", { goalId: "g1" })] }), newDraft({ goalId: "g1" }, forever));
  const [t] = tasks(s);
  assert.equal(t.planId, "");
  assert.equal(s.routines.length, 1);
  assert.deepEqual([s.routines[0].id, s.routines[0].title, s.routines[0].goalId], [t.routineId, "Gym", "g1"]);
  assert.equal(t.activeFrom, TODAY, "days before it was made are not misses");
  assert.equal(routinesForGoal(s, "g1", TODAY).length, 1);
});

test("a one-off, or a repeat until a date, joins the goal's running plan", () => {
  const base = schedule({ plans: [plan("p1", "Base", { goalId: "g1", items: [{ id: "x", title: "Borrowed" }] })] });
  for (const sch of [{}, { ...forever, end: { kind: "on", dateISO: "2026-12-20" } }]) {
    const s = save(base, newDraft({ goalId: "g1" }, sch));
    const [t] = tasks(s);
    assert.equal(t.planId, "p1");
    assert.equal(t.routineId, undefined);
    assert.equal(s.plans.length, 1);
    assert.deepEqual(t.subtasks, [], "it never borrows the plan's list");
  }
});

test("with no running plan one is made with the goal's name, to its target date or 30 days out", () => {
  const paused = plan("p0", "Old", { goalId: "g1", status: "completed" });
  const a = save(schedule({ plans: [paused] }), newDraft({ goalId: "g1" }));
  const made = a.plans.find((p) => p.id !== "p0");
  assert.deepEqual([made.title, made.goalId, made.startDate, made.endDate], ["Get fit", "g1", TODAY, "2026-12-30"]);
  assert.equal(tasks(a)[0].planId, made.id);
  const b = save(schedule({ goals: [goal("g1", "Get fit", { targetDate: "2027-02-01" })] }), newDraft({ goalId: "g1" }));
  assert.equal(b.plans[0].endDate, "2027-02-01");
  // Nobody chose the 30 days, so a later date just makes it longer.
  const far = newDraft({ goalId: "g1" }, { dateISO: "2027-03-01", days: ["monday"] });
  assert.equal(placeCheck(far, schedule(), TODAY).past, null);
  assert.equal(save(schedule(), far).plans[0].endDate, "2027-03-01");
});

test("of several running plans, the one whose dates cover the task, latest-ending first", () => {
  const plans = [
    plan("short", "A", { goalId: "g1", endDate: "2026-12-05" }),
    plan("long", "B", { goalId: "g1", endDate: "2027-01-31" }),
    plan("mid", "C", { goalId: "g1", endDate: "2026-12-31" }),
    plan("later", "D", { goalId: "g1", startDate: "2027-02-01", endDate: "2027-06-01" }),
  ];
  assert.equal(tasks(save(schedule({ plans }), newDraft({ goalId: "g1" })))[0].planId, "long");
  assert.equal(tasks(save(schedule({ plans }), newDraft({ goalId: "g1" }, { dateISO: "2027-02-08", days: ["monday"] })))[0].planId, "later");
});

test("a date after the plan's end is never cut short: the sheet is told, and moving the end is one save", () => {
  const s0 = schedule({ goals: [goal("g1", "Get fit", { targetDate: "2026-12-31" })], plans: [plan("p1", "Get fit", { goalId: "g1" })] });
  const d = newDraft({ goalId: "g1" }, { dateISO: "2027-01-11", days: ["monday"] });
  assert.deepEqual(placeCheck(d, s0, TODAY).past, { name: "Get fit", endISO: "2026-12-31", lastISO: "2027-01-11" });
  const moved = { ...d, extendEndISO: "2027-01-11" };
  assert.equal(placeCheck(moved, s0, TODAY).past, null);
  const s = save(s0, moved);
  assert.equal(s.plans[0].endDate, "2027-01-11");
  assert.equal(s.goals[0].targetDate, "2027-01-11");
  const [t] = tasks(s);
  assert.equal(t.activeUntil, "2027-01-11");
  // A yes to one date is not a yes to a later one.
  assert.ok(placeCheck({ ...moved, schedule: { ...moved.schedule, dateISO: "2027-01-18" } }, s0, TODAY).past);
});

test("the same check covers a task added from a plan's own page, and moving its end", () => {
  const s0 = schedule({ plans: [plan("p1", "Kitchen")] });
  const d = newDraft({ planId: "p1" }, { dateISO: "2027-01-11", days: ["monday"] });
  assert.equal(placeCheck(d, s0, TODAY).past.name, "Kitchen");
  const s = save(s0, { ...d, extendEndISO: "2027-01-11" });
  assert.equal(s.plans[0].endDate, "2027-01-11");
  assert.equal(tasks(s)[0].activeUntil, "2027-01-11");
  // Added from the plan, a repeat with no end stays in it, and the sheet says when it stops.
  const stays = newDraft({ planId: "p1" }, forever);
  assert.equal(placeCheck(stays, s0, TODAY).stops, "2026-12-31");
  assert.equal(tasks(save(s0, stays))[0].planId, "p1");
});

test("a plan starting later opens in time for a task before it", () => {
  const s = save(schedule({ plans: [plan("p1", "A", { goalId: "g1", startDate: "2026-12-10" })] }), newDraft({ goalId: "g1" }));
  assert.equal(s.plans[0].startDate, TODAY);
  assert.equal(tasks(s)[0].activeFrom, TODAY);
});

test("no goal is a loose task, and a block belongs to nothing", () => {
  const loose = save(schedule(), newDraft({}, forever));
  assert.deepEqual([tasks(loose)[0].planId, tasks(loose)[0].routineId, loose.routines.length, loose.plans.length], ["", undefined, 0, 0]);
  const block = save(schedule(), newDraft({ goalId: "g1", taskType: "commitment" }, forever));
  assert.deepEqual([block.routines.length, block.plans.length], [0, 0]);
});

test("a plan guessed from a similar task means its goal, so the rule decides", () => {
  const s0 = schedule({ plans: [plan("p1", "Base", { goalId: "g1" }), plan("p2", "Kitchen")] });
  const guess = (planId) => save(s0, newDraft({ planId, guessed: new Set(["plan"]) }, forever));
  assert.equal(guess("p1").routines[0].goalId, "g1");
  assert.equal(tasks(guess("p2"))[0].planId, "p2");
});

test("changing repeats moves a task between the two, keeping its id and every day of history", () => {
  let s = save(schedule({ plans: [plan("p1", "Base", { goalId: "g1" })] }), newDraft({ goalId: "g1" }, forever));
  const id = tasks(s)[0].id;
  s = { ...s, activities: { ...s.activities, monday: [{ ...s.activities.monday[0], completionHistory: [event(id, "2026-11-23")] }], wednesday: [{ ...s.activities.wednesday[0], completionHistory: [event(id, "2026-11-25")] }] } };
  const loaded = load(s, tasks(s)[0]);
  const once = save(s, { ...loaded, schedule: { ...loaded.schedule, mode: "once", dateISO: "2026-12-04", days: ["friday"] } }, { taskId: id, loaded });
  const [t] = tasks(once);
  assert.deepEqual([t.id, t.planId, t.routineId, once.routines.length], [id, "p1", undefined, 0], "the empty routine goes with it");
  assert.deepEqual(t.completionHistory.map((e) => e.id).sort(), ["e-2026-11-23", "e-2026-11-25"]);

  const loadedOnce = load(once, t);
  const back = save(once, { ...loadedOnce, schedule: { ...loadedOnce.schedule, mode: "repeat", days: ["tuesday"], end: { kind: "never" } } }, { taskId: id, loaded: loadedOnce });
  const [b] = tasks(back);
  assert.deepEqual([b.id, b.planId, back.routines[0].id === b.routineId], [id, "", true]);
  assert.equal(b.completionHistory.length, 2);
  assert.equal(b.activeFrom, "2026-11-23", "it was already going by then");
});

test("an edit that changes neither the goal nor how it repeats stays where it is", () => {
  // A plan's own weekly task loads as "no end": renaming it must not turn it into a routine.
  const inPlan = { id: "t1", title: "Run", startTime: "07:00 AM", endTime: "08:00 AM", planId: "p1", activeFrom: "2026-11-01", activeUntil: "2026-12-31" };
  const s0 = schedule({ plans: [plan("p1", "Base", { goalId: "g1" })], activities: { ...schedule().activities, monday: [inPlan] } });
  const loaded = load(s0, inPlan);
  const s = save(s0, { ...loaded, title: "Long run", schedule: { ...loaded.schedule, days: ["monday", "friday"] } }, { taskId: "t1", loaded });
  assert.deepEqual([tasks(s)[0].planId, tasks(s)[0].title, s.routines.length], ["p1", "Long run", 0]);
});

test("dropping a weekday keeps what was done on it", () => {
  const copy = (d) => ({ id: "t1", title: "Run", startTime: "07:00 AM", endTime: "08:00 AM", planId: "", completionHistory: [event("t1", d)] });
  const s0 = schedule({ activities: { ...schedule().activities, monday: [copy("2026-11-23")], tuesday: [copy("2026-11-24")] } });
  const loaded = load(s0, s0.activities.monday[0]);
  const s = save(s0, { ...loaded, schedule: { ...loaded.schedule, days: ["monday"] } }, { taskId: "t1", loaded });
  assert.deepEqual(s.activities.monday[0].completionHistory.map((e) => e.id), ["e-2026-11-23", "e-2026-11-24"]);
  assert.equal(s.activities.tuesday.length, 0);
});

test("a new task with different times per day keeps each day's own", () => {
  const groups = [
    { id: "a", days: ["monday"], allDay: false, slots: [{ startTime: "07:00 AM", endTime: "08:00 AM" }] },
    { id: "b", days: ["friday"], allDay: false, slots: [{ startTime: "06:00 PM", endTime: "07:00 PM" }] },
  ];
  const s = save(schedule(), newDraft({}, { mode: "custom", allDay: false, groups }));
  assert.equal(s.activities.monday[0].startTime, "07:00 AM");
  assert.equal(s.activities.friday[0].startTime, "06:00 PM");
  assert.equal(s.activities.monday[0].id, s.activities.friday[0].id);
});

test("the goal picker lists goals, a goal's plans only when it has several, then what is in no goal", () => {
  const s = schedule({
    goals: [goal("g1", "Get fit"), goal("g2", "Learn"), goal("g3", "Done", { status: "completed" })],
    plans: [plan("p1", "Base", { goalId: "g1" }), plan("p2", "Peak", { goalId: "g1" }), plan("p3", "Learn", { goalId: "g2" }), plan("p4", "Kitchen")],
    routines: [{ id: "r1", title: "Stretch" }, { id: "r2", title: "Yoga", goalId: "g1" }],
  });
  const o = goalOptions(s, newDraft());
  assert.deepEqual(o.map((x) => [x.value, x.label]), [
    ["", "No goal"], ["goal:g1", "Get fit"], ["goal:g2", "Learn"],
    ["plan:p1", "Base"], ["plan:p2", "Peak"], ["plan:p4", "Kitchen"], ["routine:r1", "Stretch"],
  ]);
  assert.equal(o.find((x) => x.value === "plan:p1").group, "Get fit");
  assert.equal(placeValue(newDraft({ planId: "p3" }), s), "goal:g2");
  assert.equal(placeValue(newDraft({ planId: "p2", goalId: "g1" }), s), "plan:p2");
  assert.equal(placeValue(newDraft({ routineId: "r2", goalId: "g1" }), s), "goal:g1");
  const picked = pickPlace(newDraft({ planId: "p4" }), "goal:g1", s);
  assert.deepEqual([picked.planId, picked.routineId, picked.goalId], ["", undefined, "g1"]);
  const same = newDraft({ planId: "p3" });
  assert.equal(pickPlace(same, "goal:g2", s), same, "picking what is already chosen moves nothing");
  assert.deepEqual(placeChips(newDraft({ planId: "p3" }), s).map((c) => c.label), ["Learn"]);
  assert.deepEqual(placeChips(newDraft({ planId: "p4" }), s).map((c) => c.label), ["Kitchen"]);
  // A finished goal is still named on a task already in it.
  assert.ok(goalOptions(s, newDraft({ goalId: "g3" })).some((x) => x.value === "goal:g3"));
});

test("picking a day moves a one-off, or a repeat's start with its only weekday", () => {
  const once = pickDay(newDraft().schedule, "2026-12-02");
  assert.deepEqual([once.dateISO, once.days, once.touched], ["2026-12-02", ["wednesday"], true]);
  const weekly = pickDay(newDraft({}, { mode: "repeat", days: ["monday"] }).schedule, "2026-12-02");
  assert.deepEqual(weekly.days, ["wednesday"]);
  const mwf = pickDay(newDraft({}, { mode: "repeat", days: ["monday", "wednesday", "friday"] }).schedule, "2026-12-02");
  assert.deepEqual([mwf.dateISO, mwf.days.length], ["2026-12-02", 3]);
});

test("the repeat menu says what is set, and each choice sets it", () => {
  const s = newDraft().schedule;
  assert.equal(repeatValue(s), "none");
  assert.deepEqual(repeatOptions(s).map((o) => o.label), ["Doesn't repeat", "Every day", "Weekdays", "Every Monday", "Every month", "Custom…"]);
  for (const v of ["day", "weekdays", "week", "month"]) assert.equal(repeatValue(applyRepeat(s, v, TODAY)), v);
  const typed = { ...s, mode: "repeat", days: ["monday", "wednesday", "friday"] };
  assert.equal(repeatValue(typed), "current");
  assert.equal(repeatOptions(typed).find((o) => o.value === "current").label, "Every Mon, Wed, Fri");
  // Back to once lands on the next day it would have run, not on a day it never did.
  const once = applyRepeat({ ...typed, days: ["thursday"] }, "none", TODAY);
  assert.deepEqual([once.mode, once.dateISO, once.days], ["once", "2026-12-03", ["thursday"]]);
  const ended = applyRepeat({ ...typed, end: { kind: "on", dateISO: "2026-12-20" } }, "day", TODAY);
  assert.equal(ended.end.kind, "on", "the end set is kept");
});

test("the time control reads Any time until one is set", () => {
  const d = newDraft();
  assert.equal(timeLabel(d.schedule), "Any time");
  const typed = applyTiming(d, { title: "Gym", matched: "7am", startTime: "07:00 AM", endTime: "07:30 AM" }, null);
  assert.equal(timeLabel(typed.draft.schedule), "7:00 – 7:30 AM");
  const tomorrow = applyTiming({ ...d, schedule: { ...d.schedule, mode: "repeat" } }, { title: "Gym", matched: "tomorrow", dateISO: "2026-12-01" }, null).draft.schedule;
  assert.deepEqual([tomorrow.mode, tomorrow.dateISO, tomorrow.days], ["once", "2026-12-01", ["tuesday"]]);
  assert.equal(timeLabel(applyTiming(typed.draft, null, typed.before).draft.schedule), "Any time");
});

test("a goal's verdict counts its tasks in a plan and in a routine", () => {
  // Each repeats daily from three weeks back: one inside the plan, one in its own routine.
  const from = "2026-11-09";
  const days = Array.from({ length: 21 }, (_, i) => addDaysToISO(from, i));
  const task = (id, over, done) => ({
    id, title: id, startTime: "07:00 AM", endTime: "08:00 AM", planId: "", activeFrom: from, ...over,
    completionHistory: days.map((d) => ({ ...event(id, d), completionType: done ? "task" : "missed" })),
  });
  const world = (planDone, routineDone) => {
    const copies = [
      ...(planDone === null ? [] : [task("p", { planId: "p1" }, planDone)]),
      ...(routineDone === null ? [] : [task("r", { routineId: "rt" }, routineDone)]),
    ];
    return schedule({
      plans: planDone === null ? [] : [plan("p1", "Base", { goalId: "g1", startDate: from })],
      routines: [{ id: "rt", title: "r", goalId: "g1" }],
      activities: Object.fromEntries(DAYS.map((d) => [d, copies])),
    });
  };
  const health = (...done) => { const s = world(...done); return calculateGoalProgress(s, s.goals[0], NOW).health; };
  assert.equal(health(true, true), "on_pace");
  assert.equal(health(true, false), "off_track", "the routine's misses count");
  assert.equal(health(false, true), "off_track", "and so do the plan's");
  assert.equal(health(null, true), "on_pace", "a goal with only repeating tasks is judged too");
});

test("renaming a routine's only task renames the routine, and leaves a shared one alone", () => {
  const s0 = save(schedule(), newDraft({ goalId: "g1" }, forever));
  const [t] = tasks(s0);
  const loaded = load(s0, t);
  assert.equal(save(s0, { ...loaded, title: "Weights" }, { taskId: t.id, loaded }).routines[0].title, "Weights");
  const shared = { ...s0, activities: { ...s0.activities, friday: [{ ...t, id: "other", title: "Stretch" }] } };
  assert.equal(save(shared, { ...loaded, title: "Weights" }, { taskId: t.id, loaded }).routines[0].title, "Gym");
});

test("a guess whose plan ends too soon is dropped, never a reason not to save", () => {
  const s0 = schedule({ plans: [plan("p1", "Gym class", { goalId: "g1", endDate: "2026-12-10" }), plan("p2", "Loose plan", { endDate: "2026-12-10" })] });
  for (const planId of ["p1", "p2"]) {
    const late = newDraft({ planId, guessed: new Set(["plan", "category"]) }, { dateISO: "2027-01-20" });
    assert.deepEqual(placeCheck(late, s0, TODAY), { past: null, stops: null });
    const shown = withFittingGuess(late, s0, TODAY);
    assert.equal(placeValue(shown, s0), placeValue(newDraft(), s0));
    assert.deepEqual([...shown.guessed], ["category"], "the note no longer names it");
    const after = save(s0, late);
    const [t] = tasks(after);
    assert.deepEqual([t.planId, t.routineId, after.plans.map((p) => p.endDate)], ["", undefined, ["2026-12-10", "2026-12-10"]]);
  }
  // On a day it covers, the guess stands; one picked by hand still warns.
  const fits = newDraft({ planId: "p1", guessed: new Set(["plan"]) }, { dateISO: "2026-12-02" });
  assert.equal(withFittingGuess(fits, s0, TODAY), fits);
  assert.equal(placeCheck(newDraft({ goalId: "g1" }, { dateISO: "2027-01-20" }), s0, TODAY).past.endISO, "2026-12-10");
});

test("a routine someone made stays when its last task leaves", () => {
  const made = (over) => {
    const s0 = schedule({ plans: [plan("p1", "Gym plan", { goalId: "g1" })], routines: [{ id: "r1", title: "Morning reset", goalId: "g1", ...over }] });
    const s1 = save(s0, newDraft({ routineId: "r1", goalId: "g1" }, forever));
    const [t] = tasks(s1);
    const copies = Object.fromEntries(DAYS.flatMap((d) => s1.activities[d].filter((x) => x.id === t.id).map((x) => [d, x])));
    const loaded = { ...draftFromTask(t, copies, TODAY, s1.plans), goalId: "g1" };
    const next = { ...loaded, schedule: { ...loaded.schedule, mode: "once", dateISO: "2026-12-02" } };
    return save(s1, next, { taskId: t.id, loaded }).routines.map((r) => r.id);
  };
  assert.deepEqual(made({ description: "Ten quiet minutes" }), ["r1"]);
  assert.deepEqual(made({}), ["r1"]);
  assert.deepEqual(made({ title: "Gym", description: "Ten quiet minutes" }), ["r1"]);
  assert.deepEqual(made({ title: "Gym" }), [], "one that is only this task goes with it");
});
