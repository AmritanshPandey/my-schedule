/**
 * A new user's second day: a skipped day in a plan's first week is not a
 * verdict, and coming back after a gap is one choice, not a list of misses.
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

const { FIRST_PLAN_STARTERS, startFirstPlan } = await import("../packages/core/lib/firstPlan.ts");
const { applyAutoMissed } = await import("../packages/core/lib/consistency/autoMiss.ts");
const { comebackLine, selectComeback, startFromToday, withoutMissedTasks } = await import("../packages/core/lib/comeback.ts");
const { emptySchedule } = await import("../packages/core/lib/scheduleMigrate.ts");
const { planHealth } = await import("../packages/core/lib/health.ts");
const { isPlanNew } = await import("../packages/core/lib/milestoneHealth.ts");
const { selectWeekStatus } = await import("../packages/core/lib/overview.ts");
const { selectNeedsAttention } = await import("../packages/core/lib/needsAttention.ts");

const iso = (d) => `2027-01-${String(d).padStart(2, "0")}`;
const at = (d, time = "20:30:00") => new Date(`${iso(d)}T${time}`);

/** Started Monday 4 January, today's step done, nothing since. */
function away(starter, untilDay, extra = {}) {
  let s = startFirstPlan({ title: starter.label, firstStep: starter.firstStep, starterId: starter.id, now: at(4), ...extra })(emptySchedule());
  s = {
    ...s,
    activities: Object.fromEntries(Object.entries(s.activities).map(([day, tasks]) => [day, tasks.map((t) =>
      t.title === starter.firstStep
        ? { ...t, completionHistory: [{ id: "e", completedAt: at(4).toISOString(), completionType: "task" }] }
        : t)])),
  };
  return applyAutoMissed(s, at(untilDay));
}

test("no starter is called behind or off track in its first week, however much was skipped", () => {
  for (const starter of FIRST_PLAN_STARTERS) {
    for (const extra of [{}, { taskIndexes: [0, 1] }]) {
      for (let day = 4; day <= 10; day++) {
        const s = away(starter, day, extra);
        assert.equal(planHealth(s, s.plans[0], at(day)).health, "too_early", `${starter.id} day ${day}`);
        assert.equal(selectWeekStatus(s, iso(day)).verdict, null, `${starter.id} week, day ${day}`);
        // Day one is finished here, so the note must not promise a verdict for finishing a day.
        assert.doesNotMatch(selectWeekStatus(s, iso(day)).verdictNote, /once a day is finished/);
        const a = selectNeedsAttention(s, iso(day));
        assert.equal(a.atRiskMilestones.length + a.overdueMilestones.length, 0, `${starter.id} day ${day}`);
      }
    }
  }
});

test("after the first week a plan that stopped is off track again", () => {
  for (const starter of FIRST_PLAN_STARTERS) {
    const s = away(starter, 13);
    assert.equal(planHealth(s, s.plans[0], at(13)).health, "off_track", starter.id);
    assert.equal(selectWeekStatus(s, iso(13)).verdict, "off_track", starter.id);
  }
});

test("a plan is new for seven days, unless it is too short to wait", () => {
  const plan = { startDate: iso(4), endDate: iso(31) };
  assert.equal(isPlanNew(plan, iso(3)), false);
  assert.equal(isPlanNew(plan, iso(4)), true);
  assert.equal(isPlanNew(plan, iso(10)), true);
  assert.equal(isPlanNew(plan, iso(11)), false);
  assert.equal(isPlanNew({ ...plan, endDate: iso(13) }, iso(6)), false);
  assert.equal(isPlanNew({ startDate: undefined, endDate: undefined }, iso(6)), false);
});

test("days away become one choice, and starting from today keeps the record", () => {
  const study = FIRST_PLAN_STARTERS.find((s) => s.id === "study-plan");
  const s = away(study, 8);
  const attention = selectNeedsAttention(s, iso(8));
  const comeback = selectComeback(s, attention, iso(8));
  assert.equal(comeback.missedCount, 3);
  assert.match(comebackLine(comeback), /^3 tasks slipped/);
  assert.equal(withoutMissedTasks(attention).total, attention.total - 3);

  const next = startFromToday(s, attention);
  assert.equal(selectNeedsAttention(next, iso(8)).missedTasks.length, 0);
  assert.deepEqual(next.activities, s.activities);
});

test("one missed day, or a day with something done, is not a comeback", () => {
  const study = FIRST_PLAN_STARTERS.find((s) => s.id === "study-plan");
  const oneDay = away(study, 6, { taskIndexes: [0, 1] });
  assert.equal(selectNeedsAttention(oneDay, iso(6)).missedTasks.length, 2);
  assert.equal(selectComeback(oneDay, selectNeedsAttention(oneDay, iso(6)), iso(6)), null);

  const s = away(study, 8);
  s.activities.thursday = [...s.activities.thursday, {
    id: "x", title: "Other", startTime: "", endTime: "", planId: "", subtasks: [],
    completionHistory: [{ id: "y", completedAt: at(7).toISOString(), completionType: "task" }],
  }];
  assert.equal(selectComeback(s, selectNeedsAttention(s, iso(8)), iso(8)), null);
});
