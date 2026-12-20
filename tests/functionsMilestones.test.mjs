/**
 * functions/src/milestones.ts against what the app shows: the app loads the
 * same stored data, then asks calculateMilestoneState with its routines.
 * (functions/ has no test setup of its own.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith("./") || specifier.startsWith("../")) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});

const { computeAllMilestoneStates } = await import("../functions/src/milestones.ts");
const { calculateMilestoneState } = await import("@planr/core/lib/milestoneHealth");
const { safeMigrate } = await import("@planr/core/lib/scheduleMigrate");
const { routinesOf } = await import("@planr/core/lib/routines");
const { buildDemoSchedule } = await import("@planr/core/lib/demoData");
const { addDaysToISO, localISODate } = await import("@planr/core/lib/dateUtils");

const now = new Date();
const today = localISODate(now);
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const noon = (daysAgo) => new Date(`${addDaysToISO(today, -daysAgo)}T12:00:00`).toISOString();

function appStates(stored) {
  const schedule = safeMigrate(structuredClone(stored));
  const { rituals, ritualCompletions } = routinesOf(schedule);
  return schedule.milestones.map((milestone) => calculateMilestoneState({
    milestone, plan: schedule.plans.find((p) => p.id === milestone.planId),
    activities: schedule.activities, goals: schedule.goals, trackers: schedule.progressTrackers,
    metricEntries: schedule.metricEntries, now, trackingStart: schedule.preferences?.startDate,
    milestones: schedule.milestones, rituals, ritualCompletions,
  }));
}

/** One milestone linked to a daily routine done on 10 of the last 20 days. */
function stored(modelVersion, over = {}) {
  return {
    modelVersion, goals: [], progressTrackers: [], metricEntries: [], notes: [], categories: [], rituals: [], ritualCompletions: [], routines: [],
    preferences: { startDate: addDaysToISO(today, -20) },
    plans: [{ id: "p", title: "Read more", category: "learning", emoji: "book", color: "sky", items: [], metaFields: [], summary: [], goals: [], startDate: addDaysToISO(today, -20), endDate: addDaysToISO(today, 20) }],
    milestones: [{
      id: "m", planId: "p", title: "Read daily", description: "", startDate: addDaysToISO(today, -20), plannedDurationDays: 40, plannedEndDate: addDaysToISO(today, 20),
      status: "active", sortOrder: 0, linkedActivities: [], linkedTrackers: [], linkedRituals: ["r"], createdAt: noon(20), updatedAt: noon(20),
    }],
    activities: Object.fromEntries(DAYS.map((d) => [d, []])),
    ...over,
  };
}
const doneDays = Array.from({ length: 10 }, (_, i) => i + 1);
const v1 = () => stored(undefined, {
  rituals: [{ id: "r", title: "Read", time: "07:00" }],
  ritualCompletions: doneDays.map((n) => ({ ritualId: "r", date: addDaysToISO(today, -n) })),
});
/** The same routine as tasks; the old collections still hold their frozen copy. */
const asTasks = (modelVersion) => {
  const at = (day) => doneDays.filter((n) => DAYS[(new Date(noon(n)).getDay() + 6) % 7] === day);
  const raw = stored(modelVersion, {
    rituals: [{ id: "r", title: "Read", time: "07:00" }],
    routines: [{ id: "rt_r", title: "Read" }],
    activities: Object.fromEntries(DAYS.map((day) => [day, [{
      id: "r", title: "Read", planId: "", routineId: "rt_r", startTime: "7:00 AM", endTime: "7:30 AM",
      completionHistory: at(day).map((n) => ({ id: `e${n}`, taskId: "r", completedAt: noon(n), completionType: "task" })),
    }]])),
  });
  raw.milestones[0].linkedRituals = [];
  raw.milestones[0].linkedActivities = ["r"];
  return raw;
};

for (const [name, raw] of [["v1", v1()], ["v2", asTasks(2)], ["v3", asTasks(3)], ["demo", JSON.parse(JSON.stringify(buildDemoSchedule(now)))]]) {
  test(`functions give the app's milestone states for ${name} data`, () => {
    const before = JSON.stringify(raw);
    const states = computeAllMilestoneStates(raw, now).map((m) => m.state);
    assert.equal(JSON.stringify(raw), before, "the stored data is left as it was");
    assert.ok(states.length > 0);
    assert.deepEqual(states, appStates(raw));
  });
}

test("a routine's completions count towards its milestone, whichever version stored them", () => {
  const [first, ...rest] = [v1(), asTasks(2), asTasks(3)].map((raw) => {
    const { hasData, consistency, overallProgress, health } = computeAllMilestoneStates(raw, now)[0].state;
    return { hasData, consistency, overallProgress, health };
  });
  assert.equal(first.hasData, true);
  assert.ok(first.consistency > 0);
  for (const state of rest) assert.deepEqual(state, first);
});

test("data from a newer app, or that can't be read, gives nothing and says why", () => {
  const reasons = [];
  for (const raw of [asTasks(99), "garbage", { hello: 1 }]) {
    assert.deepEqual(computeAllMilestoneStates(raw, now, (reason) => reasons.push(reason)), []);
  }
  assert.equal(reasons.length, 3);
  assert.match(reasons[0], /model 99/);
});
