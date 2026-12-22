/**
 * Execution analytics — weekly task-completion trend.
 *
 * Derives an N-week (default 8) completion-rate series from the append-only
 * task completion log. One source of truth for the Overview + Review trend.
 *
 * Method & honest limitations:
 * - `completed` for a week = the number of *distinct* occurrences (task id +
 *   date) with a whole-task completion (`completionType === "task"`) dated in
 *   that week. A task toggled done several times on a day counts once, and a
 *   log shared by a task's weekday copies counts once, not once per copy.
 * - `partial` = occurrences with some of it done. They add their share to `pct`
 *   ("4 of 5" is 80% of one task) and are never counted as missed.
 * - `missed` = distinct occurrences with a dated miss and nothing done, capped so
 *   `completed + partial + missed` never exceeds `scheduled`.
 * - Nothing dated before the tracking start (`preferences.startDate`) counts.
 * - Weeks before the first recorded outcome aren't in the trend: nobody was
 *   using the app yet. The first week counts as "full" only when the record
 *   began on its Monday, and only full weeks feed the average and the claims.
 * - The week in progress is compared with the same days of last week, up to
 *   yesterday, never with all seven.
 * - `scheduled` = the current count of scheduled tasks across all weekday
 *   buckets. The data model stores recurring weekday templates with no history,
 *   so we cannot reconstruct what the schedule looked like weeks ago — every
 *   week is measured against today's task set. This is the one approximation.
 */

import { trackingScope } from "./vacation";
import type { Schedule } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { localISODate } from "./dateUtils";
import { expectedTasks } from "./dayTasks";
import { isTaskScheduledOn } from "./taskOccurrence";
import { isTrackedTask } from "./taskCompletion";
import { collectOccurrences, occurrenceKey } from "./taskProgress";

export interface ExecutionWeek {
  monStr: string;        // ISO date of that week's Monday
  sunStr: string;        // ISO date of that week's Sunday
  label: string;         // "May 12"
  completed: number;     // distinct tasks completed that week
  partial: number;       // occurrences partly done, once their day was over
  missed: number;        // occurrences with nothing done (auto or manual)
  scheduled: number;     // scheduled tasks per week (current schedule)
  pct: number;           // 0..100, clamped; a partly done task adds its share
  isCurrentWeek: boolean;
}

export interface ExecutionTrend {
  weeks: ExecutionWeek[]; // oldest → newest
  current: ExecutionWeek;
  previous: ExecutionWeek;
  history: ExecutionWeek[]; // finished weeks with a full record and work due
  soFarPct: number | null; // Monday through yesterday; null when nothing was due
  deltaPct: number | null; // soFarPct − the same days last week; null when there's no fair comparison
  averagePct: number;     // mean pct over `history` (this week's when it's empty)
  bestPct: number;        // best single week
  totalCompleted: number; // sum of completed across the window
  totalMissed: number;    // sum of missed across the window
  currentMissed: number;  // tasks missed this week
  currentPartial: number; // tasks partly done this week
  scheduled: number;      // tasks scheduled per week
}

function mondayOf(d: Date): Date {
  const dow = d.getDay();
  const back = dow === 0 ? 6 : dow - 1;
  const m = new Date(d);
  m.setDate(d.getDate() - back);
  m.setHours(0, 0, 0, 0);
  return m;
}

/**
 * `now` is injectable so callers that build a schedule around a fixed date can
 * measure against that same date. Reading the real clock unconditionally made
 * this untestable against any fixture: the demo dataset is generated relative
 * to a pinned date, so as real time moved past it the trend window drifted off
 * the end of the data and the test started failing on a calendar boundary
 * rather than on a code change. Production callers pass nothing and get the
 * real clock, exactly as before.
 */
export function computeExecutionTrend(schedule: Schedule, weeksCount = 8, now: Date = new Date()): ExecutionTrend {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const todayISO = localISODate(today);
  const currentMonday = mondayOf(today);
  // Settings → Tracking → "Tracking starts": nothing before it counts — not
  // its scheduled days, and not done or missed events dated before it.
  const trackingStart = schedule.preferences?.startDate;
  // Vacation days expected nothing, so they add nothing to "scheduled".
  const scope = trackingScope(schedule.preferences);

  // Scheduled occurrences in a week = sum over that week's 7 dates of the tasks
  // due on each (honors skips + recurrence intervals/one-off, so a biweekly task
  // only counts on its weeks). mon is a Monday → DAYS[di] is that date's weekday.
  // `dayCount` stops early, for the part of a week that's over.
  const scheduledInWeek = (mon: Date, dayCount = 7): number => {
    let count = 0;
    for (let di = 0; di < dayCount; di++) {
      const d = new Date(mon);
      d.setDate(mon.getDate() + di);
      const dateISO = localISODate(d);
      for (const task of expectedTasks(schedule, dateISO, DAYS[di], todayISO)) {
        if (isTaskScheduledOn(task, dateISO, true, scope) && isTrackedTask(task)) count++;
      }
    }
    return count;
  };

  // An occurrence is a task on a date; lib/taskProgress.ts counts each once
  // however many weekday copies hold it, and gives a partly done one its share.
  const weekMondayOf = (iso: string): string => localISODate(mondayOf(new Date(iso + "T00:00:00")));
  interface Tally { completed: number; missed: number; partial: number; partialCredit: number }
  const byWeek = new Map<string, Tally>();
  const tally = (dateISO: string): Tally => {
    const wk = weekMondayOf(dateISO);
    let t = byWeek.get(wk);
    if (!t) byWeek.set(wk, (t = { completed: 0, missed: 0, partial: 0, partialCredit: 0 }));
    return t;
  };
  // What each date earned, for comparing part of a week with part of another.
  const creditByDate = new Map<string, number>();
  const addCredit = (dateISO: string, credit: number) =>
    creditByDate.set(dateISO, (creditByDate.get(dateISO) ?? 0) + credit);
  let recordStart: string | null = null;
  const noteRecord = (dateISO: string) => {
    if (recordStart === null || dateISO < recordStart) recordStart = dateISO;
  };
  const occurrences = collectOccurrences(schedule);
  for (const [key, { state, credit }] of occurrences) {
    const dateISO = key.slice(key.lastIndexOf("|") + 1);
    const t = tally(dateISO);
    noteRecord(dateISO);
    addCredit(dateISO, state === "done" ? 1 : state === "missed" ? 0 : credit);
    if (state === "done") t.completed++;
    else if (state === "missed") t.missed++;
    else {
      // Today's share counts as it grows, but today isn't "partly done" yet.
      t.partialCredit += credit;
      if (dateISO < todayISO) t.partial++;
    }
  }
  // Legacy fallback: completed flag with no event history.
  const legacyDone = new Set<string>();
  for (const day of DAYS) {
    for (const task of schedule.activities[day] ?? []) {
      if (!isTrackedTask(task) || !task.completed || !task.completedAt) continue;
      if ((task.completionHistory ?? []).some((e) => e.completionType === "task")) continue;
      const dateISO = localISODate(new Date(task.completedAt));
      const key = occurrenceKey(task.id, dateISO);
      if ((trackingStart && dateISO < trackingStart) || legacyDone.has(key)) continue;
      legacyDone.add(key);
      const seen = occurrences.get(key);
      if (seen?.state === "done") continue;
      const t = tally(dateISO);
      t.completed++;
      noteRecord(dateISO);
      addCredit(dateISO, 1 - (seen?.state === "partial" ? seen.credit : 0));
      if (seen?.state === "missed") t.missed--;
      if (seen?.state === "partial") {
        t.partialCredit -= seen.credit;
        if (dateISO < todayISO) t.partial--;
      }
    }
  }

  // Weeks that finish before the tracking start or the first recorded outcome
  // are dropped: they predate the user's adoption and would drag the average
  // down with zeroes.
  const firstRecord = recordStart as string | null;

  const weeks: ExecutionWeek[] = [];
  for (let i = weeksCount - 1; i >= 0; i--) {
    const mon = new Date(currentMonday);
    mon.setDate(currentMonday.getDate() - i * 7);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    const monStr = localISODate(mon);
    // The current week always survives, so the trend is never empty even if
    // the tracking start is set to a future date.
    if (i !== 0 && trackingStart && localISODate(sun) < trackingStart) continue;
    if (i !== 0 && (firstRecord === null || localISODate(sun) < firstRecord)) continue;
    const scheduled = scheduledInWeek(mon);
    const t = byWeek.get(monStr) ?? { completed: 0, missed: 0, partial: 0, partialCredit: 0 };
    // Done + partial + missed can never exceed what was scheduled.
    const cap = scheduled || Infinity;
    const completed = Math.min(t.completed, cap);
    const partial = Math.min(t.partial, Math.max(0, cap - completed));
    const missed = Math.min(t.missed, Math.max(0, cap - completed - partial));
    const credit = Math.min(completed + t.partialCredit, cap);
    const pct = scheduled > 0 ? Math.min(100, Math.round((credit / scheduled) * 100)) : 0;
    weeks.push({
      monStr,
      sunStr: localISODate(sun),
      label: mon.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      completed,
      partial,
      missed,
      scheduled,
      pct,
      isCurrentWeek: i === 0,
    });
  }

  const current = weeks[weeks.length - 1];
  const previous = weeks[weeks.length - 2] ?? current;
  const history = weeks.filter((w) => !w.isCurrentWeek && w.scheduled > 0 && firstRecord !== null && firstRecord <= w.monStr);
  const averagePct = history.length > 0
    ? Math.round(history.reduce((s, w) => s + w.pct, 0) / history.length)
    : current.pct;

  // Monday through yesterday: today isn't over, so it can't be behind yet.
  const daysOver = (today.getDay() + 6) % 7;
  const pctSoFar = (mon: Date): number | null => {
    const due = scheduledInWeek(mon, daysOver);
    if (due === 0) return null;
    let credit = 0;
    for (let di = 0; di < daysOver; di++) {
      const d = new Date(mon);
      d.setDate(mon.getDate() + di);
      credit += creditByDate.get(localISODate(d)) ?? 0;
    }
    return Math.min(100, Math.round((credit / due) * 100));
  };
  const lastMonday = new Date(currentMonday);
  lastMonday.setDate(currentMonday.getDate() - 7);
  const soFarPct = pctSoFar(currentMonday);
  const lastSoFarPct = firstRecord !== null && firstRecord <= localISODate(lastMonday) ? pctSoFar(lastMonday) : null;
  const bestPct = weeks.reduce((m, w) => Math.max(m, w.pct), 0);
  const totalCompleted = weeks.reduce((s, w) => s + w.completed, 0);
  const totalMissed = weeks.reduce((s, w) => s + w.missed, 0);

  return {
    weeks,
    current,
    previous,
    history,
    soFarPct,
    deltaPct: soFarPct !== null && lastSoFarPct !== null ? soFarPct - lastSoFarPct : null,
    averagePct,
    bestPct,
    totalCompleted,
    totalMissed,
    currentMissed: current.missed,
    currentPartial: current.partial,
    scheduled: current.scheduled,
  };
}

export interface WeekComparison {
  direction: "up" | "down" | "level";
  text: string;
}

/** The week-on-week change in words, for every card that shows it. */
export function weekComparison(deltaPct: number | null): WeekComparison | null {
  if (deltaPct === null) return null;
  if (deltaPct === 0) return { direction: "level", text: "Level with the same days last week" };
  const size = Math.abs(deltaPct);
  const points = `${size} ${size === 1 ? "point" : "points"}`;
  return deltaPct > 0
    ? { direction: "up", text: `Up ${points} on the same days last week` }
    : { direction: "down", text: `Down ${points} on the same days last week` };
}

/** Full weeks needed before the trend says anything about itself. */
const MIN_HISTORY_WEEKS = 2;

/**
 * One honest, motivating sentence summarizing the trend — or null when there's
 * no real signal (nothing scheduled, no completions, or fewer than two full
 * weeks to compare with), so the caller hides the line. Earned, not gamified:
 * it never invents momentum that isn't there, and never calls a week that's
 * still running a bad one for being unfinished.
 */
export function trendNarrative(trend: ExecutionTrend): string | null {
  const { history, current, soFarPct, deltaPct, averagePct, scheduled, totalCompleted } = trend;
  if (scheduled <= 0 || totalCompleted <= 0 || history.length < MIN_HISTORY_WEEKS) return null;

  const past = history.map((w) => w.pct);
  const last = past[past.length - 1];
  const bestPast = Math.max(...past);

  if (current.pct > bestPast) {
    return `Best week in ${past.length + 1} weeks.`;
  }

  // Rises among the most recent four week-over-week steps. The week in
  // progress joins only once it's already ahead; until then it proves nothing.
  const recent = (current.pct > last ? [...past, current.pct] : past).slice(-5);
  const rises = recent.filter((pct, i) => i > 0 && pct > recent[i - 1]).length;
  if (rises >= 3) {
    return `Up ${rises} of the last ${recent.length - 1} weeks.`;
  }
  if (last >= 80 && past[past.length - 2] >= 80 && (soFarPct === null || soFarPct >= 80)) {
    return "On a strong run.";
  }
  if (deltaPct !== null && deltaPct < 0 && soFarPct !== null && soFarPct < averagePct) {
    const low = past.findIndex((pct, i) => i > 0 && pct < past[i - 1]);
    const recovered = low > 0 && past.slice(low + 1).some((pct, i) => pct > past[low + i]);
    return recovered ? "In a dip — you've bounced back before." : "Below your usual so far this week.";
  }
  if (bestPast - Math.min(...past) <= 12 && last > 0 && (soFarPct === null || Math.abs(soFarPct - averagePct) <= 12)) {
    return "Steady rhythm.";
  }
  return null;
}
