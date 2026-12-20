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

/**
 * A running, undated plan's repeating tasks live in a routine (model v3), but
 * they are still the plan's work. `before` is the plan as it was; `after` is
 * the same data through the migration. Every figure and every "is this
 * expected" answer for the plan must be the same for both.
 */
const { migrateTargetsToGoals } = await import("@/packages/core/lib/goalTargetMigration.ts");
const { isPlanTask, planOfTask, isTaskRunning } = await import("@/packages/core/lib/planTasks.ts");
const { deletePlan, keptRoutineDeletionCopy } = await import("@/packages/core/lib/planDeletion.ts");
const { pausePlan, resumePlan, completePlan } = await import("@/packages/core/lib/planLifecycle.ts");
const { getPlanCardStats, calculateConsistency } = await import("@/packages/core/lib/planInsights.ts");
const { computeRoadmapStats } = await import("@/packages/core/lib/roadmapEngine.ts");
const { calculateCurrentWeekStats, buildPlanCompletionDates } = await import("@/packages/core/lib/consistency/calculateDailyStats.ts");
const { calculateWeeklyHistory } = await import("@/packages/core/lib/consistency/calculateWeeklyStats.ts");
const { calculateRitualStats, ritualScheduledOnDate } = await import("@/packages/core/lib/consistency/calculateRitualStreak.ts");
const { buildRoutineInsights } = await import("@/packages/core/lib/consistency/routineInsights.ts");
const { buildRitualMonthDays, buildAllRoutinesMonthDays } = await import("@/packages/core/lib/consistency/ritualCalendar.ts");
const { applyAutoMissed } = await import("@/packages/core/lib/consistency/autoMiss.ts");
const { buildAssistantSnapshot } = await import("@/packages/core/lib/ai/assistantContext.ts");
const { planTasks } = await import("@/packages/core/lib/ai/assistantIntents.ts");
const { weeklyLoadMinutes } = await import("@/packages/core/lib/goalConnections.ts");
const { computeUsualTimeSlot } = await import("@/packages/core/lib/usualTimeSlot.ts");
const { computeTaskStats } = await import("@/packages/core/lib/intelligence/taskStats.ts");
const { analyzeExecution } = await import("@/packages/core/lib/intelligence/patterns.ts");
const { buildPlanWeekContext } = await import("@/packages/core/lib/intelligence/progressFacts.ts");
const { selectGoalPace, selectTodayRoutines, selectRoutineConsistency, selectWeekStatus } = await import("@/packages/core/lib/overview.ts");
const { selectTodayTasks } = await import("@/packages/core/lib/todayTasks.ts");
const { selectDayShape } = await import("@/packages/core/lib/dayShape.ts");
const { selectNeedsAttention } = await import("@/packages/core/lib/needsAttention.ts");
const { plannedWeeklyMinutes } = await import("@/packages/core/lib/capacityModel.ts");
const { computeSlotReliability } = await import("@/packages/core/lib/slotReliability.ts");
const { collectRemindersFor, DEFAULT_REMINDER_SETTINGS } = await import("@/packages/core/lib/reminders.ts");
const { routinesOf, currentRituals, taskHistory } = await import("@/packages/core/lib/routines.ts");
const { constrainTaskToPlanWindow } = await import("@/packages/core/lib/planTaskWindow.ts");
const { stampSchedule } = await import("@/packages/core/lib/stampSchedule.ts");
const { TaskSchema } = await import("@/packages/core/lib/scheduleSchema.ts");
const { selectDayTasks } = await import("@/packages/core/lib/dayTasks.ts");
const { emptySchedule, migrate } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { DAYS } = await import("@/packages/core/lib/scheduleConstants.ts");
const { todayISO, addDaysToISO, localISODate } = await import("@/packages/core/lib/dateUtils.ts");

// ── Fixtures ─────────────────────────────────────────────────────────────────
// Dated from the real today: several of these readers use the clock.

const TODAY = todayISO();
const NOON = new Date(`${TODAY}T12:00:00`);
const ago = (n) => addDaysToISO(TODAY, -n);
const dayOf = (iso) => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const OLD = "2026-01-01T00:00:00.000Z";

const event = (taskId, dateISO, completionType) => ({
  id: `${taskId}-${dateISO}`, taskId, completedAt: new Date(`${dateISO}T12:00:00`).toISOString(), completionType,
});

/** A daily task from 30 days back, done except every third day, which was missed. Nothing today yet. */
function daily(id, over = {}) {
  const copies = {};
  for (const day of DAYS) {
    const history = [];
    for (let n = 30; n >= 1; n--) {
      if (dayOf(ago(n)) === day) history.push(event(id, ago(n), n % 3 === 0 ? "missed" : "task"));
    }
    copies[day] = { id, title: id, startTime: "6:00 PM", endTime: "7:00 PM", planId: "p1", activeFrom: ago(30), completionHistory: history, ...over };
  }
  return copies;
}

const oneOff = (over = {}) => ({
  id: "once", title: "Book a check-up", startTime: "9:00 AM", endTime: "9:30 AM", planId: "p1",
  recurrence: { type: "once", dateISO: addDaysToISO(TODAY, 5) }, completionHistory: [], ...over,
});

function build({ tasks = [daily("run"), daily("stretch", { startTime: "7:00 AM", endTime: "7:20 AM" })], once = true, ...over } = {}) {
  const activities = Object.fromEntries(DAYS.map((d) => [d, tasks.map((t) => t[d])]));
  if (once) activities[dayOf(addDaysToISO(TODAY, 5))].push(oneOff());
  return {
    ...emptySchedule(),
    goals: [{ id: "g1", title: "Get fit", status: "active", createdAt: OLD, updatedAt: OLD, schemaVersion: 1 }],
    plans: [
      { id: "p1", title: "Fitness", category: "fitness", emoji: "barbell", color: "emerald", items: [], goalId: "g1", startDate: ago(30) },
      { id: "p2", title: "Reading", category: "learning", emoji: "book", color: "sky", items: [], endDate: addDaysToISO(TODAY, 60) },
    ],
    activities,
    ...over,
  };
}

const milestone = () => ({
  id: "m1", planId: "p1", title: "Base", startDate: ago(20), plannedDurationDays: 41, plannedEndDate: addDaysToISO(TODAY, 20),
  status: "active", linkedActivities: [], linkedTrackers: [], createdAt: OLD, updatedAt: OLD, sortOrder: 0,
});

/** Kept because an unfinished one-off still needs it. The plan record itself is unchanged. */
const before = build();
const after = migrateTargetsToGoals(before);
/** Kept because it has a milestone. */
const beforeM = build({ once: false, milestones: [milestone()] });
const afterM = migrateTargetsToGoals(beforeM);

const plan = (s, id = "p1") => s.plans.find((p) => p.id === id);
const tasksOf = (s, id) => DAYS.flatMap((d) => s.activities[d]).filter((t) => t.id === id);
const byId = (s) => new Map(s.plans.map((p) => [p.id, p]));
const settings = { ...DEFAULT_REMINDER_SETTINGS, enabled: true };

test("the fixtures are kept plans whose repeating tasks are in their routine", () => {
  for (const s of [after, afterM]) {
    assert.equal(plan(s).convertedToRoutineId, undefined);
    assert.ok(tasksOf(s, "run").every((t) => t.planId === "" && t.routineId === "rt_p1"));
  }
  assert.equal(tasksOf(after, "once")[0].planId, "p1");
});

// ── The helper ───────────────────────────────────────────────────────────────

test("a task is a plan's when it names the plan or sits in the plan's converted routine", () => {
  assert.equal(isPlanTask({ planId: "p1" }, "p1"), true);
  assert.equal(isPlanTask({ planId: "", routineId: "rt_p1" }, "p1"), true);
  assert.equal(isPlanTask({ planId: "", routineId: "rt_p2" }, "p1"), false);
  assert.equal(isPlanTask({ planId: "" }, "p1"), false);
  assert.equal(isPlanTask({ planId: "p2" }, "p1"), false);
});

test("a task answers to the plan it names, else the plan its routine came from, else none", () => {
  const plans = new Map([["p1", { id: "p1" }], ["p2", { id: "p2", status: "paused" }]]);
  assert.equal(planOfTask({ planId: "p1", routineId: "rt_p2" }, plans).id, "p1");
  assert.equal(planOfTask({ planId: "", routineId: "rt_p2" }, plans).id, "p2");
  assert.equal(planOfTask({ planId: "", routineId: "rt_water" }, plans), undefined);
  assert.equal(planOfTask({ planId: "" }, plans), undefined);
  assert.equal(isTaskRunning({ planId: "", routineId: "rt_p2" }, plans), false);
  assert.equal(isTaskRunning({ planId: "", routineId: "rt_p1" }, plans), true);
  assert.equal(isTaskRunning({ planId: "", routineId: "rt_water" }, plans), true, "a routine of its own is always expected");
  assert.equal(isTaskRunning({ planId: "" }, plans), true);
});

// ── Figures ──────────────────────────────────────────────────────────────────

const FIGURES = {
  "card stats": (s) => getPlanCardStats(plan(s), s.activities, dayOf(TODAY), undefined, s.milestones),
  consistency: (s) => calculateConsistency("p1", s.activities, plan(s), undefined, s.milestones),
  "roadmap stats": (s) => computeRoadmapStats("p1", s.activities, s.milestones, plan(s)),
  "this week's days": (s) => calculateCurrentWeekStats("p1", s.activities, TODAY),
  "completion dates": (s) => [...buildPlanCompletionDates("p1", s.activities)].sort(),
  "weekly history": (s) => calculateWeeklyHistory("p1", s.activities, TODAY),
  "assistant's adjustable tasks": (s) => planTasks(s, "p1", TODAY),
  "goal's weekly minutes": (s) => weeklyLoadMinutes(s, "g1"),
  "usual time": (s) => computeUsualTimeSlot(s.activities, { planId: "p1" }, undefined),
  "assistant's week context": (s) => buildPlanWeekContext(analyzeExecution(s, NOON), plan(s)),
  "goal pace": (s) => selectGoalPace(s, { now: NOON }).rows.find((r) => r.plan.id === "p1").consistency,
};
for (const [name, figure] of Object.entries(FIGURES)) {
  test(`a kept plan's ${name}: the same before and after conversion`, () => {
    assert.deepEqual(figure(after), figure(before));
    assert.deepEqual(figure(afterM), figure(beforeM));
  });
}

test("the figures compared above are not empty ones", () => {
  assert.ok(FIGURES.consistency(before) > 0);
  // Two daily tasks; on a Monday or Tuesday the one-off, five days ahead, is in this week too.
  const onceThisWeek = addDaysToISO(TODAY, 5) <= addDaysToISO(TODAY, 6 - DAYS.indexOf(dayOf(TODAY)));
  const scheduled = FIGURES["this week's days"](before).map((d) => d.scheduled).sort();
  assert.deepEqual(scheduled, [2, 2, 2, 2, 2, 2, onceThisWeek ? 3 : 2]);
  assert.equal(FIGURES["assistant's adjustable tasks"](before).length, 2);
  assert.ok(FIGURES["goal's weekly minutes"](before) > 0);
  assert.notEqual(FIGURES["usual time"](before), null);
});

test("the assistant counts a kept plan's sessions, its routine's included", () => {
  assert.equal(buildAssistantSnapshot(after, NOON).plans, buildAssistantSnapshot(before, NOON).plans);
  assert.match(buildAssistantSnapshot(after, NOON).plans, /Plan: Fitness, 15 sessions a week/);
});

test("a kept plan that has gone quiet is still noticed, and pausing it is offered", () => {
  const missed = (id) => {
    const t = daily(id);
    for (const d of DAYS) t[d].completionHistory = t[d].completionHistory.map((e) => ({ ...e, completionType: "missed" }));
    return t;
  };
  const quiet = build({ tasks: [missed("run"), daily("read", { planId: "p2" })] });
  const ids = (s) => analyzeExecution(s, NOON).all.map((i) => i.id).filter((id) => id.startsWith("stalled"));
  assert.deepEqual(ids(quiet), ["stalled_plan:p1"]);
  assert.deepEqual(ids(migrateTargetsToGoals(quiet)), ["stalled_plan:p1"]);
});

// ── Pausing ──────────────────────────────────────────────────────────────────

const stops = { paused: pausePlan, completed: completePlan };
for (const [word, stop] of Object.entries(stops)) {
  const held = stop(after, "p1");
  const heldBefore = stop(before, "p1");

  test(`a ${word} kept plan: its routine's tasks are not expected today, anywhere`, () => {
    assert.equal(selectTodayTasks(after, TODAY, dayOf(TODAY)).total, 2);
    assert.equal(selectTodayTasks(held, TODAY, dayOf(TODAY)).total, 0);
    assert.equal(selectTodayRoutines(after, TODAY).total, 2);
    assert.equal(selectTodayRoutines(held, TODAY).total, 0);
    assert.equal(selectDayShape(after, TODAY, dayOf(TODAY)).blocks.length, 2);
    assert.equal(selectDayShape(held, TODAY, dayOf(TODAY)).blocks.length, 0);
    const tomorrow = addDaysToISO(TODAY, 1);
    for (const r of routinesOf(held).rituals) {
      assert.equal(ritualScheduledOnDate(r, TODAY), false);
      assert.equal(ritualScheduledOnDate(r, tomorrow), false);
    }
    assert.deepEqual(currentRituals(routinesOf(held).rituals, TODAY), [], "off the day list, like a routine that ended");
  });

  test(`a ${word} kept plan: no misses accrue`, () => {
    const roll = (s) => applyAutoMissed({ ...s, preferences: { lastRolloverISO: TODAY } }, new Date(`${addDaysToISO(TODAY, 3)}T12:00:00`));
    const misses = (s) => tasksOf(s, "run").flatMap((t) => t.completionHistory).filter((e) => e.completionType === "missed").length;
    assert.equal(misses(roll(after)) - misses(after), 3);
    assert.equal(misses(roll(held)) - misses(held), 0);
  });

  test(`a ${word} kept plan: no reminders and no evening nudge`, () => {
    const at = new Date(`${TODAY}T05:00:00`);
    assert.equal(collectRemindersFor(after, settings, at).length, 3, "two routines and the nudge");
    assert.deepEqual(collectRemindersFor(held, settings, at), []);
    assert.deepEqual(collectRemindersFor(heldBefore, settings, at), [], "nor for tasks still on the plan");
  });

  test(`a ${word} kept plan: no streak at risk`, () => {
    assert.equal(selectNeedsAttention(after, TODAY, dayOf(TODAY)).atRiskRituals.length, 2);
    const held2 = selectNeedsAttention(held, TODAY, dayOf(TODAY));
    assert.deepEqual([held2.atRiskRituals.length, held2.unreliableSlotTasks.length, held2.missedTasks.length], [0, 0, 0]);
  });

  test(`a ${word} kept plan: out of capacity, slot reliability, patterns and the goal's load`, () => {
    assert.ok(plannedWeeklyMinutes(after, NOON) > 0);
    for (const read of [
      (s) => plannedWeeklyMinutes(s, NOON),
      (s) => computeSlotReliability(s, NOON).sampleSize,
      (s) => computeTaskStats(s, NOON).length,
      (s) => weeklyLoadMinutes(s, "g1"),
    ]) assert.equal(read(held), read(heldBefore));
  });
}

test("figures for a paused kept plan read as they did before conversion", () => {
  for (const name of ["card stats", "this week's days", "weekly history", "consistency"]) {
    assert.deepEqual(FIGURES[name](pausePlan(after, "p1")), FIGURES[name](pausePlan(before, "p1")), name);
  }
});

test("pausing leaves the days before it as they were on the routine screens", () => {
  const held = pausePlan(after, "p1");
  const ritual = (s) => routinesOf(s).rituals.find((r) => r.id === "run");
  const rows = routinesOf(after).ritualCompletions;
  const past = (s) => Array.from({ length: 30 }, (_, i) => ritualScheduledOnDate(ritual(s), ago(i + 1)));
  assert.deepEqual(past(held), past(after));
  assert.deepEqual(past(held), Array(30).fill(true));
  const stats = (s) => calculateRitualStats(ritual(s), rows, ago(1));
  assert.deepEqual(stats(held), stats(after));
  const month = (s) => {
    const d = new Date(`${ago(1)}T12:00:00`);
    return buildRitualMonthDays(ritual(s), rows, d.getFullYear(), d.getMonth(), TODAY).filter((x) => x.dateISO < TODAY);
  };
  assert.deepEqual(month(held), month(after));
  assert.ok(selectRoutineConsistency(held, TODAY).rows.every((r) => r.days.every((d) => d !== "future")));
  assert.equal(selectWeekStatus(held, TODAY).routinesDone, selectWeekStatus(after, TODAY).routinesDone);
});

test("days inside a pause are neither misses nor a broken streak while it lasts", () => {
  // Paused four days ago: the last recorded day is five days back.
  const cut = { ...after, activities: Object.fromEntries(DAYS.map((d) => [d, after.activities[d].map((t) => ({
    ...t, completionHistory: (t.completionHistory ?? []).filter((e) => e.completedAt < new Date(`${ago(4)}T00:00:00`).toISOString()),
  }))])) };
  const ritual = (s) => routinesOf(s).rituals.find((r) => r.id === "run");
  const held = pausePlan(cut, "p1");
  assert.equal(ritualScheduledOnDate(ritual(held), ago(5)), true);
  for (let n = 4; n >= 0; n--) assert.equal(ritualScheduledOnDate(ritual(held), ago(n)), false, `${n} days ago`);
  // Days 5 and 4 before... the run up to the last recorded miss is untouched.
  assert.equal(calculateRitualStats(ritual(held), routinesOf(held).ritualCompletions).streak, 1);
});

test("what was done today stays done after pausing; what was only started, or missed, is not asked for", () => {
  const today = dayOf(TODAY);
  const withToday = (e, over = {}) => ({ ...after, activities: { ...after.activities, [today]: after.activities[today].map((t) =>
    t.id === "run" ? { ...t, ...over, completionHistory: [...t.completionHistory, e] } : t) } });
  const at = new Date(`${TODAY}T05:00:00`);
  const done = pausePlan(withToday(event("run", TODAY, "task"), { completed: true }), "p1");
  assert.equal(ritualScheduledOnDate(routinesOf(done).rituals.find((r) => r.id === "run"), TODAY), true);
  for (const type of ["log", "missed"]) {
    const s = pausePlan(withToday({ ...event("run", TODAY, type), value: 1 }), "p1");
    assert.equal(ritualScheduledOnDate(routinesOf(s).rituals.find((r) => r.id === "run"), TODAY), false, type);
    assert.deepEqual(collectRemindersFor(s, settings, at), [], type);
  }
});

test("resuming brings everything back as it was", () => {
  const back = resumePlan(pausePlan(after, "p1"), "p1");
  assert.equal(selectTodayTasks(back, TODAY, dayOf(TODAY)).total, 2);
  assert.equal(selectTodayRoutines(back, TODAY).total, 2);
  assert.equal(collectRemindersFor(back, settings, new Date(`${TODAY}T05:00:00`)).length, 3);
  assert.equal(selectNeedsAttention(back, TODAY, dayOf(TODAY)).atRiskRituals.length, 2);
  assert.equal(plannedWeeklyMinutes(back, NOON), plannedWeeklyMinutes(after, NOON));
});

test("pausing one plan leaves other routines alone", () => {
  const held = pausePlan(after, "p2");
  assert.equal(selectTodayRoutines(held, TODAY).total, 2);
  assert.equal(selectTodayTasks(held, TODAY, dayOf(TODAY)).total, 2);
});

// ── Deleting ─────────────────────────────────────────────────────────────────

test("deleting a running kept plan keeps its routine and tasks as they are", () => {
  const out = deletePlan(after, "p1", TODAY);
  assert.equal(plan(out), undefined);
  assert.deepEqual(tasksOf(out, "run"), tasksOf(after, "run"));
  assert.deepEqual(tasksOf(out, "once"), [], "what was still on the plan goes with it");
  assert.deepEqual(out.routines, after.routines);
  assert.equal(selectTodayRoutines(out, TODAY).total, 2);
});

test("deleting a paused or completed kept plan ends its routine's tasks and keeps their history", () => {
  for (const stop of Object.values(stops)) {
    const out = deletePlan(stop(after, "p1"), "p1", TODAY);
    for (const t of tasksOf(out, "run")) assert.equal(t.activeUntil, ago(1));
    assert.deepEqual(tasksOf(out, "run").map((t) => t.completionHistory), tasksOf(after, "run").map((t) => t.completionHistory));
    assert.equal(selectTodayRoutines(out, TODAY).total, 0);
    assert.equal(selectTodayTasks(out, TODAY, dayOf(TODAY)).total, 0);
  }
});

/**
 * A plan stopped `n` days ago, beside a routine of its own that kept going:
 * nothing is recorded for the plan's tasks since. "run" was never missed and
 * "stretch" stopped three days before it, so each has its own last day.
 */
function stoppedDaysAgo(n, stop) {
  const fill = (id, to, over) => {
    const copies = daily(id, over);
    for (const day of DAYS) {
      copies[day].completionHistory = [];
      for (let d = 30; d >= to; d--) if (dayOf(ago(d)) === day) copies[day].completionHistory.push(event(id, ago(d), "task"));
    }
    return copies;
  };
  const s = migrateTargetsToGoals(build({ tasks: [fill("run", n), fill("stretch", n + 3)] }));
  const water = fill("water", 1, { planId: "", routineId: "rt_water" });
  return stop({
    ...s,
    routines: [...s.routines, { ...s.routines[0], id: "rt_water", title: "Water", goalId: undefined }],
    activities: Object.fromEntries(DAYS.map((d) => [d, [...s.activities[d], water[d]]])),
  }, "p1");
}

/** Everything the routine screens say, for every routine. */
function routineFigures(s) {
  const { rituals, ritualCompletions } = routinesOf(s);
  const months = [0, 1].map((back) => { const d = new Date(`${TODAY}T12:00:00`); d.setDate(1); d.setMonth(d.getMonth() - back); return [d.getFullYear(), d.getMonth()]; });
  const { overallPct, lastWeekPct, deltaVsLastWeek, mostConsistent, needsAttention } = buildRoutineInsights(rituals, ritualCompletions, TODAY);
  return {
    calendar: rituals.map((r) => months.map(([y, m]) => buildRitualMonthDays(r, ritualCompletions, y, m, TODAY))),
    allRoutines: months.map(([y, m]) => buildAllRoutinesMonthDays(rituals, ritualCompletions, y, m, TODAY)),
    insights: [overallPct, lastWeekPct, deltaVsLastWeek, mostConsistent?.ritual.id, mostConsistent?.streak, needsAttention?.ritual.id],
    stats: rituals.map((r) => [r.id, calculateRitualStats(r, ritualCompletions)]),
    statsAtStop: rituals.map((r) => [r.id, calculateRitualStats(r, ritualCompletions, ago(12))]),
    week: selectRoutineConsistency(s, TODAY).rows.map((r) => [r.ritual.id, r.days, r.pct]),
    routines: [selectWeekStatus(s, TODAY).routinesDone, selectWeekStatus(s, TODAY).routinesTotal],
  };
}

for (const [word, stop] of Object.entries(stops)) {
  test(`deleting a ${word} plan leaves the calendar, insights, streaks and adherence as they were`, () => {
    const held = stoppedDaysAgo(12, stop);
    const was = routineFigures(held);
    assert.equal(was.statsAtStop.find(([id]) => id === "run")[1].streak, 19, "a real streak to lose");
    const out = deletePlan(held, "p1", TODAY);
    const now = routineFigures(out);
    for (const key of Object.keys(was)) assert.deepEqual(now[key], was[key], key);
    assert.ok(tasksOf(out, "run").every((t) => t.activeUntil === ago(12)));
    assert.ok(tasksOf(out, "stretch").every((t) => t.activeUntil === ago(15)), "each task ends on its own last day");
    assert.deepEqual(tasksOf(out, "water"), tasksOf(held, "water"));
  });
}

/**
 * A routine holding one of everything, for a plan stopped today: a task with a
 * record, ones never done (with a start, without one, already ended, not yet
 * started), one done today, one done today whose event sits on another
 * weekday's copy, and one that had ended. Beside "water", which is no plan's.
 */
function mixedRoutine(stop) {
  const today = dayOf(TODAY);
  const other = DAYS.find((d) => d !== today);
  const none = { completionHistory: [] };
  const s = migrateTargetsToGoals(build({ once: false, milestones: [milestone()], tasks: [
    daily("record"),
    daily("never", none),
    daily("neverNoStart", { ...none, activeFrom: undefined }),
    daily("neverEnded", { ...none, activeUntil: ago(10) }),
    daily("notStarted", { ...none, activeFrom: addDaysToISO(TODAY, 3) }),
    daily("doneToday"),
    daily("doneElsewhere"),
    daily("ended", { activeUntil: ago(10) }),
    daily("water", { planId: "", routineId: "rt_water" }),
  ] }));
  const activities = Object.fromEntries(DAYS.map((d) => [d, s.activities[d].map((t) => {
    if (t.id === "ended") return { ...t, completionHistory: t.completionHistory.filter((e) => localDate(e) <= ago(10)) };
    if (t.id === "doneToday" && d === today) return { ...t, completed: true, completedAt: event(t.id, TODAY, "task").completedAt, completionHistory: [...t.completionHistory, event(t.id, TODAY, "task")] };
    if (t.id === "doneElsewhere" && d === other) return { ...t, completionHistory: [...t.completionHistory, event(t.id, TODAY, "task")] };
    return t;
  })]));
  return stop({ ...s, activities, routines: [...s.routines, { ...s.routines[0], id: "rt_water", title: "Water", goalId: undefined }] }, "p1");
}
const localDate = (e) => localISODate(new Date(e.completedAt));

for (const [word, stop] of Object.entries(stops)) {
  test(`deleting a ${word} plan with a mixed routine leaves every routine figure as it was, and undo restores it`, () => {
    const t = Date.parse("2026-10-01T10:00:00Z");
    const held = stampSchedule(emptySchedule(), mixedRoutine(stop), t);
    const was = routineFigures(held);
    const deleted = stampSchedule(held, deletePlan(held, "p1", TODAY), t + 60_000);
    const now = routineFigures(deleted);
    for (const key of Object.keys(was)) assert.deepEqual(now[key], was[key], key);
    const rituals = (s) => routinesOf(s).rituals;
    for (const r of rituals(held)) {
      const r2 = rituals(deleted).find((x) => x.id === r.id);
      for (let n = -14; n <= 60; n++) assert.equal(ritualScheduledOnDate(r2, ago(n)), ritualScheduledOnDate(r, ago(n)), `${r.id}, ${n} days ago`);
    }
    assert.deepEqual(currentRituals(rituals(deleted), TODAY).map((r) => r.id).sort(), currentRituals(rituals(held), TODAY).map((r) => r.id).sort());
    const undone = stampSchedule(deleted, held, t + 120_000);
    assert.deepEqual(undone.activities, held.activities);
    assert.deepEqual(undone.plans, held.plans);
    assert.deepEqual(routineFigures(undone), was);
  });

  test(`deleting a ${word} plan: a task done today stays done today, and nothing is asked for again`, () => {
    const held = mixedRoutine(stop);
    const out = deletePlan(held, "p1", TODAY);
    const ids = (tasks) => tasks.map((x) => x.id).sort();
    const today = selectTodayTasks(out, TODAY, dayOf(TODAY));
    assert.deepEqual(ids(today.tasks), ["doneElsewhere", "doneToday", "water"]);
    assert.equal(today.done, 2);
    const week = (s) => selectWeekStatus(s, TODAY).days.filter((d) => d.dateISO >= TODAY).map((d) => [d.dateISO, d.done, d.total]);
    assert.deepEqual(week(out).slice(1), week(held).slice(1), "the week status counts nothing of it later on");
    assert.deepEqual(week(out)[0], [TODAY, 2, 3]);
    const at = new Date(`${TODAY}T05:00:00`);
    assert.deepEqual(collectRemindersFor(out, settings, at), collectRemindersFor(held, settings, at));
    for (let n = 1; n <= 14; n++) {
      const iso = addDaysToISO(TODAY, n);
      assert.deepEqual(ids(selectDayTasks(out, iso, dayOf(iso), TODAY)), ["water"]);
    }
    const rolled = applyAutoMissed({ ...out, preferences: { lastRolloverISO: TODAY } }, new Date(`${addDaysToISO(TODAY, 3)}T12:00:00`));
    for (const id of ["record", "never", "neverNoStart", "neverEnded", "notStarted", "doneToday", "doneElsewhere", "ended"]) {
      assert.deepEqual(tasksOf(rolled, id), tasksOf(out, id), id);
      assert.deepEqual(taskHistory(out, id), taskHistory(held, id), `${id}'s record`);
    }
  });
}

test("the dates a deleted plan's tasks end on survive validation, migration and a reload", () => {
  const out = deletePlan(mixedRoutine(pausePlan), "p1", TODAY);
  for (const t of DAYS.flatMap((d) => out.activities[d])) assert.equal(TaskSchema.safeParse(t).success, true, t.id);
  const window = (s) => DAYS.flatMap((d) => s.activities[d]).map((t) => [t.id, t.activeFrom, t.activeUntil]);
  assert.deepEqual(window(migrate(JSON.parse(JSON.stringify(out)))), window(out));
});

test("a routine task that already ended keeps its earlier end", () => {
  const s = pausePlan(build({ tasks: [daily("run", { activeUntil: ago(10) }), daily("stretch")] }), "p1");
  const moved = { ...migrateTargetsToGoals(resumePlan(s, "p1")) };
  const out = deletePlan(pausePlan(moved, "p1"), "p1", TODAY);
  assert.ok(tasksOf(out, "run").every((t) => t.activeUntil === ago(10)));
  assert.ok(tasksOf(out, "stretch").every((t) => t.activeUntil === ago(1)));
});

test("undoing the deletion restores everything", () => {
  const t = Date.parse("2026-10-01T10:00:00Z");
  const held = stampSchedule(emptySchedule(), stoppedDaysAgo(12, pausePlan), t);
  const deleted = stampSchedule(held, deletePlan(held, "p1", TODAY), t + 60_000);
  const undone = stampSchedule(deleted, held, t + 120_000);
  assert.deepEqual(undone.plans, held.plans);
  assert.deepEqual(undone.activities, held.activities);
  assert.deepEqual(undone.routines, held.routines);
  assert.deepEqual(routineFigures(undone), routineFigures(held));
  assert.equal(undone.syncMeta.deleted?.["p|p1"], undefined);
});

test("the delete dialog says what stays, only for a plan with a routine", () => {
  assert.equal(keptRoutineDeletionCopy(before, "p1"), null);
  assert.equal(keptRoutineDeletionCopy(after, "p2"), null);
  assert.match(keptRoutineDeletionCopy(after, "p1"), /The "Fitness" routine and its tasks stay\.$/);
  assert.match(keptRoutineDeletionCopy(pausePlan(after, "p1"), "p1"), /The "Fitness" routine keeps its history, but this plan's tasks in it won't be due\.$/);
  const ended = pausePlan(migrateTargetsToGoals(build({ tasks: [daily("run", { activeUntil: ago(10) })] })), "p1");
  assert.doesNotMatch(keptRoutineDeletionCopy(ended, "p1") ?? "", /end now/, "they ended already");
});

// ── Editing dates ────────────────────────────────────────────────────────────

test("editing a kept plan's dates leaves its routine's tasks alone", async () => {
  const { setPlanWindow } = await import("@/packages/core/lib/planTaskWindow.ts");
  const window = { startDate: ago(5), endDate: addDaysToISO(TODAY, 5) };
  const out = setPlanWindow(after.activities, "p1", window, undefined);
  assert.deepEqual(DAYS.flatMap((d) => out[d]).filter((t) => t.id === "run"), tasksOf(after, "run"));
  const once = DAYS.flatMap((d) => out[d]).find((t) => t.id === "once");
  assert.deepEqual([once.activeFrom, once.activeUntil], [window.startDate, window.endDate]);
  assert.deepEqual(once, constrainTaskToPlanWindow(oneOff(), window));
});
