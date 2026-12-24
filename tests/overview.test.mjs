/**
 * Coverage for lib/overview.ts — the read model all three Overview shells
 * share (desktop web, mobile PWA, native iOS).
 *
 * What these protect:
 *  1. Next up is the first *open* task in Today's order. A missed task is
 *     resolved (it belongs to Needs attention), and a finished day says so
 *     rather than pointing at nothing.
 *  2. The week verdict only judges recorded outcomes: a Monday morning with
 *     nothing done yet, or a task added today, is not "Behind", and the ramp
 *     boundaries match DESIGN.md (70 / 40), not the old 35.
 *  3. Goal pace lists running plans worst-first, and mobile's
 *     milestone-only view drops plans with nothing to pace.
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

const {
  statusTone,
  selectNextUp,
  selectWeekStatus,
  weekDayReading,
  selectGoalPace,
  selectTodayPlan,
  selectTodayRoutines,
  selectActiveTracking,
  selectRoutineConsistency,
} = await import("@/lib/overview.ts");
const { weekOutcomes } = await import("@/lib/chartReading.ts");
const { withRoutinesConverted } = await import("@/lib/routineMigration.ts");

// ── Fixtures ─────────────────────────────────────────────────────────────────

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
// A Saturday; this week runs Monday 2026-09-14 → Sunday 2026-09-20.
const SATURDAY = "2026-09-19";

function emptyActivities() {
  return Object.fromEntries(ALL_DAYS.map((d) => [d, []]));
}

function plan(overrides = {}) {
  return { id: "p1", title: "Plan", category: "fitness", emoji: "🏃", color: "emerald", items: [], ...overrides };
}

function doneEvent(taskId, dateISO) {
  return { id: `${taskId}-${dateISO}`, taskId, completedAt: new Date(`${dateISO}T12:00:00`).toISOString(), completionType: "task" };
}

function task(id, overrides = {}) {
  return { id, title: id, startTime: "7:00 AM", endTime: "8:00 AM", planId: "p1", ...overrides };
}

function schedule(overrides = {}) {
  return withRoutinesConverted({
    goals: [],
    goalConnections: [],
    plans: [plan()],
    categories: [],
    activities: emptyActivities(),
    progressTrackers: [],
    metricEntries: [],
    milestones: [],
    rituals: [],
    ritualCompletions: [],
    notes: [],
    events: [],
    preferences: {},
    ...overrides,
  }, SATURDAY);
}

function daily(tasks) {
  const activities = emptyActivities();
  for (const t of tasks) for (const d of ALL_DAYS) activities[d].push(t);
  return activities;
}

function milestone(id, overrides = {}) {
  return {
    id,
    planId: "p1",
    title: id,
    startDate: "2026-08-01",
    plannedDurationDays: 30,
    plannedEndDate: "2026-12-31",
    status: "active",
    linkedActivities: [],
    linkedTrackers: [],
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    sortOrder: 0,
    ...overrides,
  };
}

// ── Any-time tasks in Next up ────────────────────────────────────────────────

/** An any-time task stores the waking day's bounds; they're a placeholder, not a time. */
const anytime = (id, over = {}) => task(id, { startTime: "5:00 AM", endTime: "9:00 PM", allDay: true, ...over });
const evening = () => {
  const activities = emptyActivities();
  activities.saturday = [anytime("bank"), task("deep", { startTime: "6:30 PM", endTime: "7:30 PM" }), task("walk", { startTime: "8:00 PM", endTime: "8:30 PM" })];
  return schedule({ activities });
};
const at = (h, m = 0) => h * 60 + m;

test("an any-time task fills the gap, and a timed one takes over 30 minutes before it starts", () => {
  const nextAt = (now) => selectNextUp(evening(), SATURDAY, "saturday", now).task.id;
  assert.equal(nextAt(at(17, 59)), "bank");
  assert.equal(nextAt(at(18, 0)), "deep");
  assert.equal(nextAt(at(18, 45)), "deep");
  assert.equal(nextAt(at(22)), "deep", "a late one still comes before any-time work");
  assert.equal(selectNextUp(evening(), SATURDAY, "saturday").task.id, "deep", "with no clock, timed work comes first");
});

test("an any-time task never shows its placeholder time", () => {
  assert.equal(selectNextUp(evening(), SATURDAY, "saturday", at(9)).timeLabel, "");
  const rows = selectTodayPlan(evening(), SATURDAY, "saturday").rows;
  assert.equal(rows.find((r) => r.task.id === "bank").timeLabel, "Any time");
  assert.equal(rows.find((r) => r.task.id === "deep").timeLabel, "6:30 PM");
});

test("a run follows the same rule: soon beats any-time, later waits", () => {
  const activities = emptyActivities();
  activities.saturday = [anytime("bank")];
  const run = { id: "run", planId: "p1", title: "Run", dateISO: SATURDAY, startTime: "18:00", tasks: [], status: "planned", createdAt: "", updatedAt: "" };
  const s = schedule({ activities, sessions: [run] });
  assert.equal(selectNextUp(s, SATURDAY, "saturday", at(12)).kind, "task");
  assert.equal(selectNextUp(s, SATURDAY, "saturday", at(17, 30)).kind, "session");
});

// ── Status ramp ──────────────────────────────────────────────────────────────

test("the status ramp breaks at 70 and 40, and zero is neutral", () => {
  assert.equal(statusTone(70), "good");
  assert.equal(statusTone(69), "warn");
  assert.equal(statusTone(40), "warn");
  assert.equal(statusTone(39), "bad");
  assert.equal(statusTone(1), "bad");
  assert.equal(statusTone(0), "none");
});

// ── Next up ──────────────────────────────────────────────────────────────────

test("next up is empty when nothing is scheduled today", () => {
  assert.deepEqual(selectNextUp(schedule(), SATURDAY, "saturday"), { kind: "empty" });
});

test("next up is the first open task in time order, skipping done and missed ones", () => {
  const activities = emptyActivities();
  activities.saturday = [
    task("late", { startTime: "6:00 PM", endTime: "7:00 PM" }),
    task("done", { startTime: "7:00 AM", endTime: "8:00 AM", completed: true }),
    task("missed", { startTime: "9:00 AM", endTime: "10:00 AM", missed: true }),
    task("noon", { startTime: "12:00 PM", endTime: "12:30 PM" }),
  ];
  const next = selectNextUp(schedule({ activities }), SATURDAY, "saturday");
  assert.equal(next.kind, "task");
  assert.equal(next.task.id, "noon");
  assert.equal(next.timeLabel, "12:00 PM");
  assert.equal(next.openCount, 2);
  assert.equal(next.remainingMinutes, 90);
  assert.equal(next.done, 1);
  assert.equal(next.total, 4);
  assert.equal(next.plan?.id, "p1");
});

test("next up reports a finished day instead of pointing at nothing", () => {
  const activities = emptyActivities();
  activities.saturday = [task("a", { completed: true }), task("b", { missed: true })];
  assert.deepEqual(selectNextUp(schedule({ activities }), SATURDAY, "saturday"), { kind: "day-done", done: 1, total: 2 });
});

test("next up on a multi-slot task points at its first open slot", () => {
  const activities = emptyActivities();
  activities.saturday = [
    task("split", {
      slots: [
        { startTime: "7:00 AM", endTime: "8:00 AM" },
        { startTime: "5:00 PM", endTime: "6:00 PM" },
      ],
      completedSlotIndices: [0],
    }),
  ];
  const next = selectNextUp(schedule({ activities }), SATURDAY, "saturday");
  assert.equal(next.kind, "task");
  assert.equal(next.slotIndex, 1);
  assert.equal(next.timeLabel, "5:00 PM");
});

test("every block ticked but still open: Mark done finishes the task, never un-ticks a block", () => {
  const activities = emptyActivities();
  activities.saturday = [
    task("split", {
      slots: [
        { startTime: "7:00 AM", endTime: "8:00 AM" },
        { startTime: "5:00 PM", endTime: "6:00 PM" },
      ],
      completedSlotIndices: [0, 1],
      completed: false,
    }),
  ];
  const next = selectNextUp(schedule({ activities }), SATURDAY, "saturday");
  assert.equal(next.slotIndex, undefined);
  assert.equal(next.timeLabel, "5:00 PM");
});

test("commitments never become next up", () => {
  const activities = emptyActivities();
  activities.saturday = [task("held", { taskType: "commitment" })];
  assert.deepEqual(selectNextUp(schedule({ activities }), SATURDAY, "saturday"), { kind: "empty" });
});

// ── Week status ──────────────────────────────────────────────────────────────

test("open work today is not late yet — a fresh Monday has no verdict", () => {
  const status = selectWeekStatus(schedule({ activities: daily([task("a")]) }), "2026-09-14");
  assert.equal(status.verdict, null);
  assert.equal(status.verdictNote, "Fresh week. Nothing finished yet.");
  assert.equal(status.days[0].isToday, true);
  assert.equal(status.days[1].isFuture, true);
  assert.equal(status.hasData, true);
});

function missedEvent(taskId, dateISO) {
  return { id: `${taskId}-${dateISO}-missed`, taskId, completedAt: new Date(`${dateISO}T23:00:00`).toISOString(), completionType: "missed" };
}

test("ticks from today alone are too early for a verdict", () => {
  const only = task("t1", { completed: true, completionHistory: [doneEvent("t1", SATURDAY)] });
  const status = selectWeekStatus(schedule({ activities: { ...emptyActivities(), saturday: [only] } }), SATURDAY);
  assert.equal(status.tasksDone, 1);
  assert.equal(status.verdict, null);
  assert.equal(status.verdictNote, "Too early to say. A verdict comes once a day is finished.");
});

test("the verdict judges recorded outcomes: done against missed", () => {
  const WEEKDAYS = ["2026-09-14", "2026-09-15", "2026-09-16", "2026-09-17", "2026-09-18"];
  const history = (doneDates) =>
    schedule({
      activities: daily([
        task("a", {
          completionHistory: WEEKDAYS.map((d) => (doneDates.includes(d) ? doneEvent("a", d) : missedEvent("a", d))),
        }),
      ]),
    });

  // Mon–Fri all done, Saturday still open → 5/5.
  const all = selectWeekStatus(history(WEEKDAYS), SATURDAY);
  assert.equal(all.verdict, "on_pace");
  assert.equal(all.verdictPct, 100);
  assert.equal(all.tasksDone, 5);
  assert.equal(all.tasksTotal, 7);

  // 2 done, 3 missed → exactly 40 → amber, not rose.
  const two = selectWeekStatus(history(WEEKDAYS.slice(0, 2)), SATURDAY);
  assert.equal(two.verdict, "behind");
  assert.equal(two.days[2].missed, 1);

  // 1 done, 4 missed → 20 → behind.
  assert.equal(selectWeekStatus(history(WEEKDAYS.slice(0, 1)), SATURDAY).verdict, "off_track");
});

test("a task added today doesn't make the past week read as missed", () => {
  // In every weekday bucket, but with no history at all: nothing was recorded
  // Mon–Fri, so there is nothing to judge yet.
  const status = selectWeekStatus(schedule({ activities: daily([task("new")]) }), SATURDAY);
  assert.equal(status.verdict, null);
});

test("a completion beats a missed mark on the same day, and today's misses count", () => {
  const sameDay = schedule({
    activities: daily([task("a", { completionHistory: [missedEvent("a", "2026-09-14"), doneEvent("a", "2026-09-14")] })]),
  });
  const status = selectWeekStatus(sameDay, SATURDAY);
  assert.equal(status.days[0].missed, 0);
  assert.equal(status.verdictPct, 100);

  const activities = emptyActivities();
  activities.friday = [task("y", { completionHistory: [doneEvent("y", "2026-09-18")] })];
  activities.saturday = [task("x", { missed: true })];
  const status2 = selectWeekStatus(schedule({ activities }), SATURDAY);
  assert.equal(status2.verdictPct, 50);
  assert.equal(status2.verdict, "behind");
});

test("the week's key splits what's settled from what's still to come", () => {
  const WEEKDAYS = ["2026-09-14", "2026-09-15", "2026-09-16", "2026-09-17", "2026-09-18"];
  // Mon and Tue done, Wed–Fri missed, Sat (today) and Sun still open.
  const s = schedule({
    activities: daily([
      task("a", {
        completionHistory: [...WEEKDAYS.slice(0, 2).map((d) => doneEvent("a", d)), ...WEEKDAYS.slice(2).map((d) => missedEvent("a", d))],
      }),
    ]),
  });
  const status = selectWeekStatus(s, SATURDAY);
  assert.deepEqual(weekOutcomes(status.days).map((o) => [o.count, o.text]), [[2, "done"], [3, "missed"], [2, "to go"]]);
  // Done over done + missed is the headline figure, so the card adds up.
  assert.equal(status.verdictPct, Math.round((2 / (2 + 3)) * 100));
});

test("a past day with nothing recorded is neither missed nor to go", () => {
  const status = selectWeekStatus(schedule({ activities: daily([task("new")]) }), SATURDAY);
  assert.deepEqual(weekOutcomes(status.days).map((o) => [o.count, o.text]), [[5, "not marked"], [2, "to go"]]);
});

test("a day reads out what happened, or what's planned when it hasn't come", () => {
  const day = (o) => ({ label: "Thu", done: 0, missed: 0, partial: 0, total: 4, isFuture: false, ...o });
  assert.equal(weekDayReading(day({ done: 1, partial: 1, missed: 2 })), "Thu: 1 of 4 done, 1 partly done, 2 missed");
  assert.equal(weekDayReading(day({ isFuture: true })), "Thu: 4 planned");
  assert.equal(weekDayReading(day({ total: 0 })), "Thu: nothing planned");
});

test("days before the tracking start are left out of the week", () => {
  const s = schedule({
    activities: daily([task("a", { completionHistory: ["2026-09-14", "2026-09-15", "2026-09-16"].map((d) => missedEvent("a", d)).concat(doneEvent("a", "2026-09-18")) })]),
    preferences: { startDate: "2026-09-17" },
  });
  const status = selectWeekStatus(s, SATURDAY);
  assert.deepEqual(status.days.slice(0, 3).map((d) => d.total), [0, 0, 0]);
  assert.equal(status.verdict, "on_pace");
  assert.equal(status.verdictPct, 100);
  assert.equal(status.missed, 0);
});

test("days run Monday first and an empty week has no data", () => {
  const status = selectWeekStatus(schedule(), SATURDAY);
  assert.deepEqual(status.days.map((d) => d.label), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.equal(status.days[5].isToday, true);
  assert.equal(status.hasData, false);
  assert.equal(status.verdict, null);
});

// ── Goal pace ────────────────────────────────────────────────────────────────

test("goal pace skips paused plans and, for mobile, plans with nothing to pace", () => {
  const s = schedule({
    plans: [plan(), plan({ id: "p2", title: "Paused", status: "paused" }), plan({ id: "p3", title: "No milestones" })],
    milestones: [milestone("m1"), milestone("m2", { planId: "p2" })],
  });
  const all = selectGoalPace(s, { now: new Date(`${SATURDAY}T12:00:00`) });
  assert.deepEqual(all.rows.map((r) => r.plan.id).sort(), ["p1", "p3"]);
  const p3 = all.rows.find((r) => r.plan.id === "p3");
  assert.equal(p3.milestone, null);
  assert.equal(p3.state, null);

  const mobile = selectGoalPace(s, { now: new Date(`${SATURDAY}T12:00:00`), withMilestoneOnly: true });
  assert.deepEqual(mobile.rows.map((r) => r.plan.id), ["p1"]);
});

test("goal pace picks the earliest unfinished milestone and counts finished ones", () => {
  const s = schedule({
    milestones: [
      milestone("third", { sortOrder: 2 }),
      milestone("first", { sortOrder: 0, status: "completed" }),
      milestone("second", { sortOrder: 1 }),
    ],
  });
  const [row] = selectGoalPace(s, { now: new Date(`${SATURDAY}T12:00:00`) }).rows;
  assert.equal(row.milestone.id, "second");
  assert.equal(row.milestonesDone, 1);
  assert.equal(row.milestonesTotal, 3);
});

test("goal pace sorts worst health first and honours the limit", () => {
  const s = schedule({
    activities: daily([task("work", { planId: "p2" })]),
    plans: [plan({ id: "p1", title: "Fresh" }), plan({ id: "p2", title: "Overdue" }), plan({ id: "p3", title: "Spare" })],
    milestones: [
      milestone("fresh", { planId: "p1", startDate: "2026-09-18", plannedEndDate: "2026-12-31" }),
      // Its window closed weeks ago with its linked task never done.
      milestone("overdue", { planId: "p2", startDate: "2026-06-01", plannedEndDate: "2026-07-01", linkedActivities: ["work"] }),
      milestone("spare", { planId: "p3", startDate: "2026-09-18", plannedEndDate: "2026-12-31" }),
    ],
  });
  const result = selectGoalPace(s, { now: new Date(`${SATURDAY}T12:00:00`), limit: 2 });
  assert.equal(result.totalCount, 3);
  assert.equal(result.rows.length, 2);
  assert.equal(result.rows[0].plan.id, "p2");
  assert.equal(result.rows[0].state.health, "delayed");
});

// ── Today's plan ─────────────────────────────────────────────────────────────

test("today's plan lists tracked tasks in time order with category, state and checklist", () => {
  const s = schedule({
    categories: [{ id: "c1", title: "Cardio", icon: "run", color: "orange" }],
    activities: daily([
      task("late", { startTime: "1:30 PM", endTime: "2:00 PM", categoryId: "c1", completed: true }),
      task("early", { startTime: "7:00 AM", subtasks: [{ id: "s1", title: "a" }, { id: "s2", title: "b" }], completedSubtaskIds: ["s1"] }),
      task("held", { taskType: "commitment" }),
    ]),
  });
  const plan = selectTodayPlan(s, SATURDAY, "saturday");
  assert.deepEqual(plan.rows.map((r) => r.task.id), ["early", "late"]);
  assert.equal(plan.rows[0].metaLabel, "Plan");
  assert.equal(plan.rows[1].metaLabel, "Cardio");
  assert.equal(plan.rows[0].state, "partial");
  assert.deepEqual(plan.rows[0].subtasks, { done: 1, total: 2 });
  assert.equal(plan.rows[1].subtasks, null);
  assert.equal(plan.done, 1);
  assert.equal(plan.total, 2);
  assert.equal(plan.pct, 50);
});

// ── Today's routines ─────────────────────────────────────────────────────────

test("today's routines lists what's due today, open ones first", () => {
  const s = schedule({
    rituals: [
      { id: "done", title: "Water" },
      { id: "open", title: "Protein", trackingType: "quantity", target: 120, unit: "g" },
      { id: "weekday", title: "Standup", recurrence: { kind: "weekdays" }, repeatDays: ["monday"] },
    ],
    ritualCompletions: [{ ritualId: "done", date: SATURDAY }],
  });
  const routines = selectTodayRoutines(s, SATURDAY);
  assert.deepEqual(routines.rows.map((r) => r.ritual.id), ["open", "done"]);
  assert.equal(routines.rows[0].cadenceLabel, "Every day");
  assert.equal(routines.done, 1);
  assert.equal(routines.total, 2);
});

// ── Active tracking ──────────────────────────────────────────────────────────

test("active tracking puts trackers due a check-in first", () => {
  const s = schedule({
    progressTrackers: [
      { id: "logged", planId: "p1", title: "Weight", type: "number", unit: "kg", cadence: "weekly" },
      { id: "due", planId: "p1", title: "Distance", type: "number", unit: "km", cadence: "weekly" },
    ],
    metricEntries: [{ id: "e1", planId: "p1", trackerId: "logged", value: 80, date: SATURDAY }],
  });
  const rows = selectActiveTracking(s, SATURDAY);
  assert.deepEqual(rows.map((r) => r.stat.tracker.id), ["due", "logged"]);
  assert.equal(rows[0].checkIn.due, true);
  assert.equal(rows[1].stat.latestValue, 80);
});

// ── Week status additions ────────────────────────────────────────────────────

test("week status carries routine counts and the change against last week", () => {
  const s = schedule({
    rituals: [{ id: "r", title: "Water" }],
    ritualCompletions: [{ ritualId: "r", date: "2026-09-14" }, { ritualId: "r", date: "2026-09-15" }],
  });
  const status = selectWeekStatus(s, SATURDAY);
  assert.equal(status.routinesTotal, 6);
  assert.equal(status.routinesDone, 2);
  // No task work either week, so there is nothing to compare.
  assert.equal(status.vsLastWeekPct, null);
});

// ── Routine consistency ──────────────────────────────────────────────────────

test("routine consistency marks each day of the week and leaves today open", () => {
  const s = schedule({
    rituals: [{ id: "r", title: "Water" }],
    ritualCompletions: [
      { ritualId: "r", date: "2026-09-14" },
      { ritualId: "r", date: "2026-09-16" },
    ],
  });
  const { rows, pct } = selectRoutineConsistency(s, SATURDAY);
  // Mon done, Tue missed, Wed done, Thu missed, Fri missed, Sat today (open), Sun future.
  assert.deepEqual(rows[0].days, ["done", "missed", "done", "missed", "missed", "future", "future"]);
  assert.equal(rows[0].pct, 40);
  assert.equal(pct, 40);
});

// ── Goal callout ─────────────────────────────────────────────────────────────

test("goal pace carries a start date and only calls out a slipping milestone", () => {
  const s = schedule({
    plans: [plan({ startDate: "2026-08-01" })],
    milestones: [milestone("m1")],
  });
  const { rows } = selectGoalPace(s, { now: new Date(`${SATURDAY}T12:00:00`) });
  assert.equal(rows[0].startDate, "2026-08-01");
  const slipping =
    rows[0].state &&
    (rows[0].state.health === "at_risk" || rows[0].state.health === "delayed") &&
    !(rows[0].state.paceGap ? rows[0].state.paceGap.remaining <= 0 : (rows[0].state.overallProgress ?? 0) >= 100);
  assert.equal(rows[0].callout !== null, !!slipping);
  if (rows[0].callout) assert.equal(rows[0].callout.milestoneId, "m1");
});
