/**
 * Coverage for lib/executionAnalytics.ts — the weekly done/missed counts on
 * the "Task completion trend" card and the Overview's "N missed".
 *
 * What these protect:
 *  1. One occurrence is counted once. A recurring task lives in several
 *     weekday buckets under one id, and those copies can carry the same
 *     completion log; counting per bucket multiplied a single miss by the
 *     number of copies (6 missed beside 3 of 6 done).
 *  2. Done + missed never exceeds what was scheduled.
 *  3. Nothing before the tracking start counts — not its days, not its
 *     done or missed events — so moving the start date actually resets the
 *     week, as the setting promises.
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

const { computeExecutionTrend, trendNarrative, weekComparison } = await import("@/lib/executionAnalytics.ts");
const { selectWeekStatus } = await import("@/lib/overview.ts");
const { analyzeExecution } = await import("@/packages/core/lib/intelligence/patterns.ts");
const { buildProgressFacts } = await import("@/packages/core/lib/intelligence/progressFacts.ts");

const ALL_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
// Sunday 2026-11-01: this week runs Monday 2026-10-26 → today.
const NOW = new Date("2026-11-01T18:00:00");
const WEEK = ["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01"];

function ev(type, dateISO, hour = 12) {
  return { id: `${type}-${dateISO}`, taskId: "t", completedAt: new Date(`${dateISO}T${String(hour).padStart(2, "0")}:00:00`).toISOString(), completionType: type };
}

function schedule(activities, preferences = {}) {
  return {
    goals: [], goalConnections: [], plans: [], categories: [], progressTrackers: [], metricEntries: [],
    milestones: [], rituals: [], ritualCompletions: [], notes: [], events: [], preferences,
    activities: { ...Object.fromEntries(ALL_DAYS.map((d) => [d, []])), ...activities },
  };
}

/** One daily task whose every weekday copy carries the same log. */
function dailySharedHistory(history) {
  const task = { id: "t", title: "Daily", startTime: "7:00 AM", endTime: "8:00 AM", completionHistory: history };
  return Object.fromEntries(ALL_DAYS.map((d) => [d, [{ ...task }]]));
}

test("a shared log across weekday copies counts each occurrence once", () => {
  const history = [ev("missed", WEEK[0]), ev("task", WEEK[1]), ev("missed", WEEK[2])];
  const trend = computeExecutionTrend(schedule(dailySharedHistory(history)), 2, NOW);
  assert.equal(trend.current.scheduled, 7);
  assert.equal(trend.current.completed, 1);
  assert.equal(trend.current.missed, 2);
  assert.equal(trend.currentMissed, 2);
});

test("done plus missed never exceeds scheduled", () => {
  const history = WEEK.flatMap((d) => [ev("missed", d), ev("task", d)]);
  const trend = computeExecutionTrend(schedule(dailySharedHistory(history)), 2, NOW);
  // A completion wins over a miss for the same occurrence.
  assert.equal(trend.current.completed, 7);
  assert.equal(trend.current.missed, 0);
});

test("a late-night tick still counts for its task", () => {
  // Monday's 11 PM task ticked at 00:30 Tuesday lives only in Monday's bucket.
  const activities = { monday: [{ id: "late", title: "Late", startTime: "11:00 PM", endTime: "11:30 PM", completionHistory: [{ ...ev("task", WEEK[1], 0), taskId: "late" }] }] };
  const trend = computeExecutionTrend(schedule(activities), 2, NOW);
  assert.equal(trend.current.completed, 1);
});

test("days and events before the tracking start don't count", () => {
  const history = [ev("missed", WEEK[0]), ev("missed", WEEK[1]), ev("missed", WEEK[2]), ev("task", WEEK[4])];
  // Tracking starts Thursday: Thu–Sun are scheduled, and only Friday's done counts.
  const trend = computeExecutionTrend(schedule(dailySharedHistory(history), { startDate: WEEK[3] }), 2, NOW);
  assert.equal(trend.current.scheduled, 4);
  assert.equal(trend.current.completed, 1);
  assert.equal(trend.current.missed, 0);
});

// ── No claim without evidence ────────────────────────────────────────────────

/** ISO date `n` days after Monday 2026-10-26. */
function day(n) {
  const d = new Date("2026-10-26T12:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const at = (n, hour = 18) => new Date(`${day(n)}T${String(hour).padStart(2, "0")}:00:00`);
/** A daily task: done on each day of `done`, missed on each day of `missed`. */
const daily = (done, missed = []) =>
  schedule(dailySharedHistory([...done.map((n) => ev("task", day(n))), ...missed.map((n) => ev("missed", day(n)))]));
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

test("weeks before the first recorded outcome aren't part of the trend", () => {
  const trend = computeExecutionTrend(daily([1]), 8, at(1));
  assert.deepEqual(trend.weeks.map((w) => w.monStr), [day(0)]);
  assert.equal(trend.averagePct, trend.current.pct);
  assert.equal(trend.deltaPct, null);
});

test("one tick on the first day earns no praise", () => {
  assert.equal(trendNarrative(computeExecutionTrend(daily([1]), 8, at(1))), null);
  assert.equal(selectWeekStatus(daily([1]), day(1)).vsLastWeekPct, null);
});

test("a part-finished week is compared with the same days last week", () => {
  // Last week: all 7 done. This week: Monday and Tuesday done, now Wednesday.
  const trend = computeExecutionTrend(daily([...range(-7, -1), 0, 1]), 8, at(2));
  assert.equal(trend.deltaPct, 0);
  // Tuesday slipped: 1 of 2 against 2 of 2.
  assert.equal(computeExecutionTrend(daily([...range(-7, -1), 0], [1]), 8, at(2)).deltaPct, -50);
});

test("today's open work doesn't pull the comparison down", () => {
  assert.equal(computeExecutionTrend(daily([...range(-7, -1), 0]), 8, at(1, 8)).deltaPct, 0);
});

test("on Monday there's nothing to compare yet", () => {
  assert.equal(computeExecutionTrend(daily([...range(-7, -1), 0]), 8, at(0)).deltaPct, null);
});

test("a first week that began midweek isn't compared or averaged", () => {
  // Started last Thursday; this week every day done, now Wednesday.
  const trend = computeExecutionTrend(daily([...range(-4, -1), 0, 1]), 8, at(2));
  assert.equal(trend.deltaPct, null);
  assert.equal(trend.history.length, 0);
  assert.equal(trendNarrative(trend), null);
});

test("no trend claim before two full weeks, then the count is the real one", () => {
  const oneFull = daily([-7, -6, ...range(0, 6)]);
  assert.equal(trendNarrative(computeExecutionTrend(oneFull, 8, at(6))), null);
  const twoFull = daily([-14, -13, -7, -6, ...range(0, 6)]);
  assert.equal(trendNarrative(computeExecutionTrend(twoFull, 8, at(6))), "Best week in 3 weeks.");
});

test("a steady week in progress is never called a dip", () => {
  const steady = computeExecutionTrend(daily(range(-21, 1)), 8, at(2, 8));
  assert.notEqual(trendNarrative(steady), null);
  assert.doesNotMatch(trendNarrative(steady), /dip/);
});

test("the comparison says what it compared", () => {
  assert.equal(weekComparison(null), null);
  assert.deepEqual(weekComparison(8), { direction: "up", text: "Up 8 points on the same days last week" });
  assert.deepEqual(weekComparison(-1), { direction: "down", text: "Down 1 point on the same days last week" });
  assert.deepEqual(weekComparison(0), { direction: "level", text: "Level with the same days last week" });
});

test("the written summary doesn't grade weeks before the first full one", () => {
  const facts = (s, n) => buildProgressFacts(analyzeExecution(s, at(n)), s);
  // Started last Sunday: 1 of 7 would read as "last week 14% done".
  const f = facts(daily([-1, 0]), 1);
  assert.equal(f.lastWeekPct, null);
  assert.equal(facts(daily([-7, 0]), 1).previousWeekPct, null);
});
