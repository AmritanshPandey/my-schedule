/**
 * Plan figures count the days a plan asked for: rest days and time off are
 * neither misses nor missing work, and a task that repeats on several weekdays
 * counts all of its history.
 */
import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/assistantSchedule.mjs";

const core = (path) => import(`../packages/core/lib/${path}.ts`);
const { calculateConsistency } = await core("planInsights");
const { computeRoadmapStats } = await core("roadmapEngine");
const { calculateMilestoneState } = await core("milestoneHealth");
const { milestoneCriteria } = await core("milestoneCriteria");
const { computeCapacityModel } = await core("capacityModel");
const { trackingScope } = await core("vacation");
const { addDaysToISO, todayISO } = await core("dateUtils");

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const TODAY = todayISO();
const ago = (n) => addDaysToISO(TODAY, -n);
const dayOf = (iso) => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const plan = { id: "p", title: "Sample plan", items: [], startDate: ago(42), endDate: addDaysToISO(TODAY, 60) };

/** One hour-long task on `days`; each weekday's copy holds only its own history, as the app saves it. */
function activitiesOn(days, isDone) {
  const activities = Object.fromEntries(DAYS.map((d) => [d, []]));
  for (const day of days) {
    const completionHistory = [];
    for (let n = 42; n >= 1; n--) {
      const iso = ago(n);
      if (dayOf(iso) !== day || !isDone(iso)) continue;
      completionHistory.push({ id: `e-${iso}`, taskId: "t", completedAt: new Date(`${iso}T12:00:00`).toISOString(), completionType: "task" });
    }
    activities[day].push({ id: "t", title: "Sample run", planId: "p", startTime: "07:00 AM", endTime: "08:00 AM", completionHistory });
  }
  return activities;
}

const MWF = ["monday", "wednesday", "friday"];
const away = [{ id: "v", startISO: ago(20), endISO: ago(7) }];
const onTrip = (iso) => iso >= ago(20) && iso <= ago(7);
const scope = trackingScope({ vacations: away });

const everyFigure = (activities, tracking) => ({
  card: calculateConsistency("p", activities, plan, tracking),
  detail: computeRoadmapStats("p", activities, [], plan, tracking).consistencyPct,
});

test("a plan done on every day it asked for is 100%, rest days and all", () => {
  assert.deepEqual(everyFigure(activitiesOn(MWF, () => true)), { card: 100, detail: 100 });
});

test("missing half the days it asked for is about half", () => {
  let n = 0;
  const half = activitiesOn(DAYS, (iso) => (n = Math.round((new Date(`${iso}T12:00:00`) - new Date(`${ago(42)}T12:00:00`)) / 86_400_000)) % 2 === 0);
  assert.deepEqual(everyFigure(half), { card: 50, detail: 50 });
});

test("time off doesn't lower a plan's consistency", () => {
  const activities = activitiesOn(DAYS, (iso) => !onTrip(iso));
  assert.deepEqual(everyFigure(activities, scope), { card: 100, detail: 100 });
  assert.ok(everyFigure(activities).card < 100, "without the time off, those days are misses");
});

const milestone = {
  id: "m", planId: "p", title: "Sample milestone", startDate: ago(42), plannedDurationDays: 63, plannedEndDate: addDaysToISO(TODAY, 20),
  status: "active", linkedActivities: ["t"], linkedTrackers: [], consistencyTarget: 90, sortOrder: 0,
};
const now = new Date(`${TODAY}T06:00:00`);

test("time off doesn't put a milestone behind", () => {
  const activities = activitiesOn(DAYS, (iso) => !onTrip(iso));
  const state = calculateMilestoneState({ milestone, plan, activities, goals: [], trackers: [], metricEntries: [], now, trackingStart: scope });
  // Today is still open, so one of the 29 days so far isn't done.
  assert.equal(state.consistency, 97);
  assert.ok(["on_track", "ahead"].includes(state.health), state.health);
  assert.ok(state.forecastDate <= addDaysToISO(milestone.plannedEndDate, 5), state.forecastDate);
});

test("time off isn't owed to a milestone's consistency goal", () => {
  const activities = activitiesOn(DAYS, (iso) => !onTrip(iso));
  const [goal] = milestoneCriteria(milestone, { activities, goals: [], trackers: [], metricEntries: [], trackingStart: scope }, now);
  assert.equal(goal.expectedTotal, 63 - 14);
});

test("what you usually finish counts every weekday a task repeats on", () => {
  const model = computeCapacityModel({ activities: activitiesOn(MWF, () => true), plans: [plan], preferences: {} });
  assert.equal(model.sustainedWeeklyMinutes, 180);
  assert.equal(model.bestWeekMinutes, 180);
});
