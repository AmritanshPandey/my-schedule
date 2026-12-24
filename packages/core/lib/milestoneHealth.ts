/**
 * Live Milestone health — task/consistency/metric progress, expected-vs-
 * actual pace, and a forecasted completion date, all derived from existing
 * data (linked tasks + a linked tracker's logged values). Nothing here is
 * stored: like lib/planProgress.ts's milestone progress, this is a pure,
 * read-only layer recomputed on every render from the raw Schedule — there
 * is no event system to wire up, React's own render cycle already reruns
 * whatever useMemo calls calculateMilestoneState whenever a linked task, a
 * tracker entry, or the milestone itself changes.
 *
 * Mirrors lib/health.ts's doingHealth for the health-derivation
 * shape: a small ordered enum, a grace period before a new/quiet milestone
 * can read as failing, and every threshold centralized here as a named
 * constant rather than scattered through the UI.
 *
 * Pure and React-free, matching planProgress.ts / planInsights.ts / roadmapDates.ts.
 */

import type { Goal, Milestone, Plan, Task, ProgressTracker, MetricEntry, DayKey, Ritual, RitualCompletion } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { isTaskScheduledOn } from "./taskOccurrence";
import { isTrackedTask } from "./taskCompletion";
import { calculateMilestoneProgress } from "./planProgress";
import { addDaysToISO, localISODate, formatDateShort } from "./dateUtils";
import { trackerPace, milestonePace, type PaceGap } from "./paceModel";
import { ritualScheduledOnDate } from "./consistency/calculateRitualStreak";
import { isOffTracking, offTrackingDays, trackingStartOf, type TrackingScope } from "./vacation";
import { ritualDayProgress } from "./consistency/ritualDayStatus";
import { trackerDirection } from "./goalTarget";
import { milestoneSpan, type MilestoneSpan } from "./milestoneTargets";
import { autoLinkedKinds, withAutoLinks, type AutoLinked } from "./milestoneAutoLinks";

// ── Types ─────────────────────────────────────────────────────────────────────

export type MilestoneHealth =
  | "not_started" | "getting_started" | "ahead" | "on_track" | "at_risk" | "delayed" | "completed";

export interface MilestoneState {
  milestoneId: string;
  health: MilestoneHealth;
  /** False = neither a linked task nor a linked tracker — setup guidance, not fake progress. */
  hasData: boolean;
  /** Which of the links behind these numbers were filled automatically from
   *  the plan (lib/milestoneAutoLinks.ts) rather than picked by hand. */
  autoLinked: AutoLinked;
  /** 0-100, from the existing calculateMilestoneProgress (lib/planProgress.ts). Null = no linked tasks. */
  taskProgress: number | null;
  /** 0-100 — linked routines' followed due days ÷ due days across the whole window. Null = none linked. */
  routineProgress: number | null;
  /** Each source the headline % blends, in a fixed order (metric, tasks, routines). */
  progressSources: ProgressSource[];
  /** 0-100 rolling cadence of linked tasks within the milestone's elapsed window. Null = not enough signal yet. */
  consistency: number | null;
  /** 0-100 clamped display value for the primary linked tracker. Null = no linked tracker or no entries yet. */
  metricProgress: number | null;
  /** Uncapped — can exceed 100 (target exceeded) — for "ahead" math and detail display. */
  metricProgressRaw: number | null;
  /** True when the metric has moved further from the target since starting, never surfaced as a negative %. */
  metricMovedWrongDirection: boolean;
  /** Display-ready values for the primary linked tracker — null when none is linked or logged yet. */
  metricCurrentValue: number | null;
  metricTargetValue: number | null;
  metricUnit: string | undefined;
  /** The ONE headline % — the equal-weight mean of `progressSources`. Null = no data. */
  overallProgress: number | null;
  /** 0-100 — how far along the milestone "should" be by now. */
  expectedProgress: number | null;
  /** ISO date this milestone is projected to actually finish. Null = not enough data to project. */
  forecastDate: string | null;
  /** plannedEndDate - forecastDate, in days. Positive = ahead of target, negative = behind. Null if no forecast. */
  daysAheadBehind: number | null;
  /**
   * The "success metric" target-matching signal (lib/paceModel.ts) — required
   * vs. actual rate, with a confidence fit. Null when there's too little data
   * (or too scattered a trend) for a trustworthy rate; health then falls back
   * to the plain forecastDate/daysAheadBehind derivation above, same as
   * before this field existed.
   */
  paceGap: PaceGap | null;
  /** A contextual sentence referencing the milestone's real dates/numbers — never a generic canned line. */
  statusMessage: string;
}

export interface ProgressSource {
  kind: "metric" | "tasks" | "routines";
  pct: number;
}

/**
 * Linked routines need the routine collections to be measured. Optional on
 * every function below so callers that predate routine links keep working —
 * they simply see no routine signal.
 */
export interface RoutineInputs {
  rituals: readonly Ritual[];
  completions: readonly RitualCompletion[];
  /** Tracking start and time off (vacation.ts) — nothing was due on those days. */
  trackingStart?: TrackingScope;
}

// ── Thresholds — centralized here, nothing hardcoded inline in the UI ──────────

/** Days a milestone gets before "nothing logged yet" reads as at-risk/delayed
 *  rather than just getting started — mirrors lib/health.ts's PROVING_DAYS. */
export const GETTING_STARTED_DAYS = 7;
/** A short milestone gets a shorter grace period — about the first third of
 *  it, never under this — so a one-week milestone can still warn in time. */
export const MIN_GETTING_STARTED_DAYS = 2;

/** How many days a milestone reads "Getting started" before it can be graded
 *  at risk or delayed: GETTING_STARTED_DAYS, or the first ~30% of a short one. */
export function gettingStartedDays(milestone: Pick<Milestone, "startDate" | "plannedEndDate">): number {
  const length = daysBetweenInclusive(milestone.startDate, milestone.plannedEndDate);
  return Math.min(GETTING_STARTED_DAYS, Math.max(MIN_GETTING_STARTED_DAYS, Math.ceil(length * 0.3)));
}

/**
 * A plan in its own first week. Its first milestone is often a week long, and
 * the short grace above would call it off track after one skipped day, before
 * the plan itself is judged (lib/health.ts waits PROVING_DAYS). Later milestones
 * keep the short grace, and so does a plan too short to spend a week waiting.
 */
export function isPlanNew(plan: Pick<Plan, "startDate" | "endDate">, todayISO: string): boolean {
  if (!plan.startDate || todayISO < plan.startDate) return false;
  if (plan.endDate && daysBetweenInclusive(plan.startDate, plan.endDate) < GETTING_STARTED_DAYS * 2) return false;
  return daysBetweenInclusive(plan.startDate, todayISO) <= GETTING_STARTED_DAYS;
}

/** Forecast this many days (or more) before the target reads "ahead". */
export const AHEAD_BUFFER_DAYS = 5;
/** Forecast up to this many days after the target still reads "at_risk", not "delayed". */
export const AT_RISK_BUFFER_DAYS = 10;
/** Minimum elapsed days before a consistency % is trusted — one missed
 *  occurrence on day one must not read as "0% consistent" (spec: avoid false alerts). */
export const CONSISTENCY_MIN_WINDOW_DAYS = 3;
/** Consistency-only fallback thresholds, used only when a forecast can't be computed at all. */
export const CONSISTENCY_ON_TRACK_THRESHOLD = 75;
export const CONSISTENCY_AT_RISK_THRESHOLD = 60;
/** Trailing window used to compute a metric's rate of change (grows from MIN to MAX when sparse). */
export const METRIC_TREND_MIN_WINDOW_DAYS = 7;
export const METRIC_TREND_MAX_WINDOW_DAYS = 30;
/** Trailing window used to compute a task-completion rate for forecasting. */
export const TASK_RATE_WINDOW_DAYS = 14;

// ── Date helpers (file-local, mirrors the parseISODate convention in roadmapDates.ts) ──

function parseISO(iso: string): number {
  return new Date(`${iso}T00:00:00`).getTime();
}
/** Whole days from fromISO to toISO, inclusive of both ends (a single day = 1). */
function daysBetweenInclusive(fromISO: string, toISO: string): number {
  return Math.round((parseISO(toISO) - parseISO(fromISO)) / 86_400_000) + 1;
}
/** toISO - fromISO in days, signed (not inclusive — a date-arithmetic delta). */
function daysBetweenSigned(fromISO: string, toISO: string): number {
  return Math.round((parseISO(toISO) - parseISO(fromISO)) / 86_400_000);
}
function clampISO(iso: string, min: string, max: string): string {
  if (iso < min) return min;
  if (iso > max) return max;
  return iso;
}

const JS_TO_DAY: DayKey[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function dayKeyFor(dateISO: string): DayKey {
  return JS_TO_DAY[new Date(`${dateISO}T00:00:00`).getDay()];
}

// ── Linked-task occurrence counting ─────────────────────────────────────────
// Mirrors lib/planProgress.ts's findTaskCopies/durable-completion approach,
// but per-date (expected vs completed on each day) rather than "ever done".

function copiesById(taskId: string, activities: Record<string, Task[]>): Task[] {
  return DAYS.flatMap((d) => activities[d] ?? []).filter((t) => t.id === taskId);
}

/** Every ISO date this task has a durable "task" completion event on,
 *  across every weekday-bucket copy sharing its id. */
function completedDatesFor(copies: Task[]): Set<string> {
  const dates = new Set<string>();
  for (const copy of copies) {
    for (const event of copy.completionHistory ?? []) {
      if (event.completionType === "task") dates.add(localISODate(new Date(event.completedAt)));
    }
  }
  return dates;
}

export interface OccurrenceCounts { expected: number; completed: number; }

/** Expected-vs-completed occurrences for one linked task within [fromISO, toISO]. */
function occurrenceCounts(taskId: string, activities: Record<string, Task[]>, fromISO: string, toISO: string, tracking?: TrackingScope): OccurrenceCounts {
  const copies = copiesById(taskId, activities);
  if (copies.length === 0 || !isTrackedTask(copies[0])) return { expected: 0, completed: 0 };
  const completedDates = completedDatesFor(copies);

  let expected = 0;
  let completed = 0;
  let cursor = fromISO;
  while (cursor <= toISO) {
    const dayKey = dayKeyFor(cursor);
    const bucketCopy = (activities[dayKey] ?? []).find((t) => t.id === taskId);
    if (bucketCopy && isTaskScheduledOn(bucketCopy, cursor, true, tracking)) {
      expected++;
      if (completedDates.has(cursor)) completed++;
    }
    cursor = addDaysToISO(cursor, 1);
  }
  return { expected, completed };
}

/**
 * Expected-vs-completed occurrences across every linked task, from the
 * milestone's start to `toISO`.
 *
 * Exported so lib/paceModel.ts can express the same counts as a sessions-per-
 * week rate without reimplementing the recurrence and exception rules that
 * decide what "expected" means — two implementations of that would disagree
 * the first time either changed.
 */
export function aggregateOccurrences(
  milestone: Milestone,
  activities: Record<string, Task[]>,
  toISO: string,
  routines?: RoutineInputs,
  /** Tracking start and time off, for the linked tasks. Routines carry their own. */
  tracking?: TrackingScope,
): OccurrenceCounts {
  let expected = 0;
  let completed = 0;
  for (const taskId of milestone.linkedActivities ?? []) {
    const c = occurrenceCounts(taskId, activities, milestone.startDate, toISO, tracking);
    expected += c.expected;
    completed += c.completed;
  }
  if (routines) {
    const r = routineOccurrences(milestone, routines, milestone.startDate, toISO);
    expected += r.expected;
    completed += r.completed;
  }
  return { expected, completed };
}

// ── Linked-routine occurrence counting ──────────────────────────────────────

function linkedRituals(milestone: Milestone, routines: RoutineInputs | undefined): Ritual[] {
  if (!routines) return [];
  const ids = new Set(milestone.linkedRituals ?? []);
  return routines.rituals.filter((r) => ids.has(r.id));
}

/**
 * Due-vs-followed routine days within [fromISO, toISO]. A due day is one the
 * routine is scheduled on (ritualScheduledOnDate, honouring trackingStart); a
 * done day counts its `followed` share, so "75% followed" advances the
 * milestone by three quarters of a day rather than a whole one. `completed`
 * can therefore be fractional.
 */
export function routineOccurrences(
  milestone: Milestone,
  routines: RoutineInputs,
  fromISO: string,
  toISO: string,
): OccurrenceCounts {
  let expected = 0;
  let completed = 0;
  for (const ritual of linkedRituals(milestone, routines)) {
    const byDate = new Map<string, RitualCompletion[]>();
    for (const c of routines.completions) {
      if (c.ritualId !== ritual.id || c.date < fromISO || c.date > toISO) continue;
      const list = byDate.get(c.date);
      if (list) list.push(c);
      else byDate.set(c.date, [c]);
    }
    let cursor = fromISO;
    while (cursor <= toISO) {
      if (ritualScheduledOnDate(ritual, cursor, routines.trackingStart)) {
        expected++;
        const entries = byDate.get(cursor);
        if (entries) {
          const day = ritualDayProgress(ritual, entries);
          if (day.complete) completed += (day.followed ?? 100) / 100;
        }
      }
      cursor = addDaysToISO(cursor, 1);
    }
  }
  return { expected, completed };
}

/** Whether anything activity-shaped (a task or, when measurable, a routine) is linked. */
function hasActivityLinks(milestone: Milestone, routines: RoutineInputs | undefined): boolean {
  return (milestone.linkedActivities?.length ?? 0) > 0 || linkedRituals(milestone, routines).length > 0;
}

/** Linked routines' followed due days ÷ all due days across the whole window. */
export function calculateRoutineProgress(milestone: Milestone, routines: RoutineInputs | undefined): number | null {
  if (!routines || linkedRituals(milestone, routines).length === 0) return null;
  const { expected, completed } = routineOccurrences(milestone, routines, milestone.startDate, milestone.plannedEndDate);
  if (expected === 0) return null;
  return Math.round(Math.min(100, (completed / expected) * 100));
}

// ── Consistency ───────────────────────────────────────────────────────────────

/**
 * Rolling cadence of linked recurring tasks within the milestone's elapsed
 * window: completed occurrences ÷ expected occurrences so far. Null when
 * nothing is linked, the milestone hasn't started, or the window is still
 * too short to mean anything (avoids a false alarm from one missed task).
 */
export function calculateConsistency(
  milestone: Milestone,
  activities: Record<string, Task[]>,
  now: Date = new Date(),
  routines?: RoutineInputs,
  tracking?: TrackingScope,
): number | null {
  const todayStr = localISODate(now);
  if (todayStr < milestone.startDate) return null;
  if (!hasActivityLinks(milestone, routines)) return null;

  const toISO = clampISO(todayStr, milestone.startDate, milestone.plannedEndDate);
  const elapsedDays = daysBetweenInclusive(milestone.startDate, toISO);
  if (elapsedDays < CONSISTENCY_MIN_WINDOW_DAYS) return null;

  const { expected, completed } = aggregateOccurrences(milestone, activities, toISO, routines, tracking);
  if (expected === 0) return null;
  return Math.round((completed / expected) * 100);
}

// ── Expected progress ───────────────────────────────────────────────────────

/**
 * How far along the milestone "should" be by now. Activity-based (expected
 * occurrences elapsed ÷ expected occurrences for the whole window) when
 * tasks are linked — matching the spec's "40 workouts / 10 weeks" example —
 * falling back to plain elapsed-time only when there's nothing activity-based
 * to expect from at all.
 */
export function calculateExpectedProgress(
  milestone: Milestone,
  activities: Record<string, Task[]>,
  now: Date = new Date(),
  routines?: RoutineInputs,
  tracking?: TrackingScope,
): number | null {
  const todayStr = localISODate(now);
  if (todayStr < milestone.startDate) return 0;
  const toISO = clampISO(todayStr, milestone.startDate, milestone.plannedEndDate);

  if (hasActivityLinks(milestone, routines)) {
    const total = aggregateOccurrences(milestone, activities, milestone.plannedEndDate, routines, tracking);
    if (total.expected === 0) return null;
    const elapsed = aggregateOccurrences(milestone, activities, toISO, routines, tracking);
    return Math.round(Math.min(100, (elapsed.expected / total.expected) * 100));
  }

  const totalDays = daysBetweenInclusive(milestone.startDate, milestone.plannedEndDate);
  if (totalDays <= 0) return null;
  const elapsedDays = daysBetweenInclusive(milestone.startDate, toISO);
  return Math.round(Math.min(100, (elapsedDays / totalDays) * 100));
}

// ── Metric progress ──────────────────────────────────────────────────────────

/** The milestone's headline tracker. Exported so callers deriving their own
 *  metric readings (e.g. lib/paceModel.ts's rate gap) resolve the same one
 *  this module's progress and forecast already use. */
export function resolvePrimaryTracker(milestone: Milestone, trackers: ProgressTracker[]): ProgressTracker | null {
  const id = milestone.linkedTrackers?.[0];
  if (!id) return null;
  return trackers.find((t) => t.id === id) ?? null;
}

/**
 * `trackingStart` is honoured here for the same reason the Tracking page
 * honours it: the setting promises streaks, trends and consistency ignore
 * everything before it, and metric entries were the one thing it never
 * actually filtered. Milestone health and the Tracking page must agree about
 * the same tracker, so the filter lives at both readers' single entry point.
 */
function entriesForTracker(trackerId: string, metricEntries: MetricEntry[], trackingStart?: string): MetricEntry[] {
  return metricEntries
    .filter((e) => e.trackerId === trackerId && (!trackingStart || e.date >= trackingStart))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export interface MetricProgressResult {
  progress: number | null;      // 0-100, clamped
  raw: number | null;           // uncapped
  wrongDirection: boolean;
  current: number | null;
  startingValue: number | null;
}

/**
 * Progress toward the milestone's primary linked tracker's target, per
 * the spec's increase/decrease formula. `startingValue` falls back to the
 * tracker's earliest logged entry when not explicitly set. Clamped 0-100 for
 * display; `raw` is preserved uncapped so "target exceeded" reads as ahead,
 * not a nonsensical >100% bar.
 */
export function calculateMetricProgress(
  milestone: Milestone,
  trackers: ProgressTracker[],
  goals: readonly Goal[],
  metricEntries: MetricEntry[],
  now: Date = new Date(),
  trackingStart?: string,
  /** Sibling milestones, so this one is measured over its own stretch of the
   *  tracker's planned path (lib/milestoneTargets.ts). Absent = the tracker's
   *  own startingValue → overall target, as before milestones had figures. */
  milestones?: readonly Milestone[],
): MetricProgressResult {
  const tracker = resolvePrimaryTracker(milestone, trackers);
  if (!tracker) return EMPTY_METRIC;
  const span = milestoneSpan(milestone, tracker, goals, milestones, metricEntries, trackingStart);
  return metricProgressOver(tracker, goals, span, metricEntries, now, trackingStart);
}

const EMPTY_METRIC: MetricProgressResult = { progress: null, raw: null, wrongDirection: false, current: null, startingValue: null };

/** Progress for one tracker over one span — shared by the primary tracker and the blend's secondary ones. */
function metricProgressOver(
  tracker: ProgressTracker,
  goals: readonly Goal[],
  span: MilestoneSpan | null,
  metricEntries: MetricEntry[],
  now: Date,
  trackingStart?: string,
): MetricProgressResult {
  if (!span) return EMPTY_METRIC;
  const nowStr = localISODate(now);
  const entries = entriesForTracker(tracker.id, metricEntries, trackingStart).filter((e) => e.date <= nowStr);
  if (entries.length === 0) return EMPTY_METRIC;

  const current = entries[entries.length - 1].value;
  const startingValue = span.from;
  const direction = trackerDirection({ goals }, tracker) ?? "increase_good";
  const target = span.to;

  let raw: number;
  if (direction === "decrease_good") {
    const span = startingValue - target;
    raw = span !== 0 ? ((startingValue - current) / span) * 100 : current <= target ? 100 : 0;
  } else {
    const span = target - startingValue;
    raw = span !== 0 ? ((current - startingValue) / span) * 100 : current >= target ? 100 : 0;
  }
  const rounded = Math.round(raw);
  // "Moved away from your target since you started" is about the real
  // starting figure, not this span's planned start: a milestone that opens
  // slightly behind its checkpoint (79.1 kg against a planned 78.79) is
  // behind the plan, not moving the wrong way.
  const origin = tracker.startingValue ?? entries[0].value;
  const wrongDirection = direction === "decrease_good" ? current > origin : current < origin;
  return {
    progress: Math.max(0, Math.min(100, rounded)),
    raw: rounded,
    wrongDirection,
    current,
    startingValue,
  };
}

// ── Forecast ──────────────────────────────────────────────────────────────────

function forecastMetricDate(
  milestone: Milestone,
  trackers: ProgressTracker[],
  goals: readonly Goal[],
  metricEntries: MetricEntry[],
  now: Date,
  trackingStart?: string,
  milestones?: readonly Milestone[],
): string | null {
  const tracker = resolvePrimaryTracker(milestone, trackers);
  if (!tracker) return null;
  const span = milestoneSpan(milestone, tracker, goals, milestones, metricEntries, trackingStart);
  if (!span) return null;
  const nowStr = localISODate(now);
  const entries = entriesForTracker(tracker.id, metricEntries, trackingStart).filter((e) => e.date <= nowStr);
  if (entries.length === 0) return null;

  const direction = trackerDirection({ goals }, tracker) ?? "increase_good";
  const current = entries[entries.length - 1].value;
  const target = span.to;
  const remaining = direction === "decrease_good" ? current - target : target - current;
  if (remaining <= 0) return nowStr; // target already reached or exceeded

  if (entries.length < 2) return null; // need at least two points for a rate

  let windowEntries = entries.filter((e) => e.date >= addDaysToISO(nowStr, -METRIC_TREND_MIN_WINDOW_DAYS));
  if (windowEntries.length < 2) {
    windowEntries = entries.filter((e) => e.date >= addDaysToISO(nowStr, -METRIC_TREND_MAX_WINDOW_DAYS));
  }
  if (windowEntries.length < 2) return null;

  const first = windowEntries[0];
  const last = windowEntries[windowEntries.length - 1];
  const weeks = daysBetweenSigned(first.date, last.date) / 7;
  if (weeks <= 0) return null;

  const rawRatePerWeek = (last.value - first.value) / weeks;
  const goodPacePerWeek = direction === "decrease_good" ? -rawRatePerWeek : rawRatePerWeek;
  if (goodPacePerWeek <= 0) return null; // not moving in the right direction

  const weeksNeeded = remaining / goodPacePerWeek;
  return addDaysToISO(nowStr, Math.ceil(weeksNeeded * 7));
}

function forecastTaskDate(milestone: Milestone, activities: Record<string, Task[]>, now: Date, routines?: RoutineInputs, tracking?: TrackingScope): string | null {
  const nowStr = localISODate(now);
  if (nowStr < milestone.startDate) return null;

  const total = aggregateOccurrences(milestone, activities, milestone.plannedEndDate, routines, tracking);
  const elapsedToNow = aggregateOccurrences(milestone, activities, clampISO(nowStr, milestone.startDate, milestone.plannedEndDate), routines, tracking);
  const remaining = total.expected - elapsedToNow.completed;
  if (remaining <= 0) return nowStr;

  // The rate is read over the last TASK_RATE_WINDOW_DAYS, but never from
  // before the milestone began: one session on day one is one a day, not one
  // a fortnight (which forecast a one-week milestone months late).
  const windowStart = addDaysToISO(nowStr, -(TASK_RATE_WINDOW_DAYS - 1));
  const rateFrom = windowStart > milestone.startDate ? windowStart : milestone.startDate;
  // Time off says nothing about the pace, so it isn't part of the window either.
  const windowDays = daysBetweenInclusive(rateFrom, nowStr) - offTrackingDays(tracking, rateFrom, nowStr);
  if (windowDays <= 0) return null;
  let recentCompleted = 0;
  for (const taskId of milestone.linkedActivities ?? []) {
    const copies = copiesById(taskId, activities);
    if (copies.length === 0) continue;
    for (const d of completedDatesFor(copies)) {
      if (d >= rateFrom && d <= nowStr && !isOffTracking(tracking, d)) recentCompleted++;
    }
  }
  if (routines) {
    recentCompleted += routineOccurrences(milestone, routines, rateFrom, nowStr).completed;
  }
  const ratePerWeek = recentCompleted / (windowDays / 7);
  if (ratePerWeek <= 0) return null;

  const weeksNeeded = remaining / ratePerWeek;
  return addDaysToISO(nowStr, Math.ceil(weeksNeeded * 7));
}

/**
 * Projected completion date — metric trend when a tracker is linked
 * (spec: "use the user's recent measurable trend"), else recent
 * task-completion rate. Null when there isn't enough data yet to project.
 */
export function calculateForecastDate(
  milestone: Milestone,
  activities: Record<string, Task[]>,
  trackers: ProgressTracker[],
  goals: readonly Goal[],
  metricEntries: MetricEntry[],
  now: Date = new Date(),
  tracking?: TrackingScope,
  routines?: RoutineInputs,
  milestones?: readonly Milestone[],
): string | null {
  if ((milestone.linkedTrackers?.length ?? 0) > 0) {
    return forecastMetricDate(milestone, trackers, goals, metricEntries, now, trackingStartOf(tracking), milestones);
  }
  if (hasActivityLinks(milestone, routines)) {
    return forecastTaskDate(milestone, activities, now, routines, tracking);
  }
  return null;
}

// ── Health ────────────────────────────────────────────────────────────────────

/** Ordered so "worse" always compares lower — used to combine the pace and
 *  consistency signals into one joint verdict below. */
const HEALTH_RANK: Record<"delayed" | "at_risk" | "on_track" | "ahead", number> = {
  delayed: 0, at_risk: 1, on_track: 2, ahead: 3,
};

/**
 * The pace half of the joint gate: the target-matching signal
 * (paceGap.level, lib/paceModel.ts) when there's a trustworthy rate, else
 * the older two-point forecast-vs-target-date bucket. Null when neither can
 * be computed yet.
 */
function paceBucket(
  paceGap: PaceGap | null,
  forecastDate: string | null,
  daysAheadBehind: number | null,
): "ahead" | "on_track" | "at_risk" | "delayed" | null {
  if (paceGap) {
    switch (paceGap.level) {
      case "ahead": return "ahead";
      case "on_pace": return "on_track";
      case "behind": return "at_risk";
      case "wrong_way": return "delayed";
    }
  }
  if (forecastDate !== null && daysAheadBehind !== null) {
    if (daysAheadBehind >= AHEAD_BUFFER_DAYS) return "ahead";
    if (daysAheadBehind >= 0) return "on_track";
    if (daysAheadBehind >= -AT_RISK_BUFFER_DAYS) return "at_risk";
    return "delayed";
  }
  return null;
}

/**
 * The consistency half of the joint gate. Capped at "on_track" — there is no
 * "ahead" of 100% consistent, so it never invents a tier the pace side
 * already owns (see the "ahead" carve-out in calculateMilestoneHealth below).
 */
function consistencyBucket(consistency: number | null): "on_track" | "at_risk" | "delayed" | null {
  if (consistency === null) return null;
  if (consistency >= CONSISTENCY_ON_TRACK_THRESHOLD) return "on_track";
  if (consistency >= CONSISTENCY_AT_RISK_THRESHOLD) return "at_risk";
  return "delayed";
}

/**
 * The milestone's live standing — a joint gate: hitting the target (pace)
 * AND keeping the linked tasks consistent both have to hold for a milestone
 * to read on_track/ahead. A good metric trend no longer outruns a collapsed
 * completion cadence, and vice versa — whichever signal is worse wins,
 * except "ahead" is a pace-only bonus tier (consistency has no equivalent of
 * "ahead of 100%") that only survives when consistency isn't itself a
 * problem. Mirrors lib/health.ts's doingHealth in shape (small
 * enum, grace period, named thresholds).
 */
export function calculateMilestoneHealth(input: {
  milestone: Milestone;
  now?: Date;
  hasData: boolean;
  overallProgress: number | null;
  consistency: number | null;
  forecastDate: string | null;
  daysAheadBehind: number | null;
  /** The target-matching signal (lib/paceModel.ts). Optional/absent = pace
   *  falls back to forecastDate/daysAheadBehind, same as before this field
   *  existed — existing callers that don't pass it are unaffected. */
  paceGap?: PaceGap | null;
  /** Whether anything has been logged toward this milestone yet (a linked
   *  task completed or a tracker entry). Optional/absent = unknown, and the
   *  grace-period check below is skipped, same as before this field existed. */
  hasLoggedActivity?: boolean;
  /** The plan is in its first week (isPlanNew), so nothing is graded yet. */
  planIsNew?: boolean;
}): MilestoneHealth {
  const { milestone, hasData, overallProgress, consistency, forecastDate, daysAheadBehind } = input;
  const paceGap = input.paceGap ?? null;
  const now = input.now ?? new Date();
  const todayStr = localISODate(now);

  if (milestone.status === "completed" || milestone.actualCompletedDate) return "completed";
  if (todayStr < milestone.startDate) return "not_started";
  if (!hasData) return "getting_started";

  const elapsedDays = daysBetweenInclusive(milestone.startDate, todayStr);
  const stillEarly = !!input.planIsNew || elapsedDays < gettingStartedDays(milestone);
  if (overallProgress === null && stillEarly) return "getting_started";
  // Nothing logged yet inside the grace period: a zero rate on day one is
  // not evidence of falling behind, so it can't read as at_risk/delayed.
  if (stillEarly && input.hasLoggedActivity === false) return "getting_started";

  // A repeating task's bar is full after its first tick, with weeks of it
  // still due. In the first days that is no more a verdict than any other tick.
  if (stillEarly && paceGap && paceGap.remaining > 0) return "getting_started";

  // Target reached: the work is done and only closing the milestone is left,
  // so it can't read as behind (a red "Delayed" next to a full bar), whatever
  // the day-by-day consistency or the date.
  // This is the bar's own number: a tracker that hit its figure while linked
  // tasks are still open is not the milestone done.
  if ((overallProgress ?? 0) >= 100) return "on_track";

  // Target date passed and not completed: never reads on_track/ahead past the deadline.
  if (todayStr > milestone.plannedEndDate) return "delayed";

  // Inside the grace period a few days of rate is too little to grade either
  // way: one tick on day one would read as ahead, one gap as at risk.
  if (stillEarly) return "getting_started";

  const pace = paceBucket(paceGap, forecastDate, daysAheadBehind);
  const cadence = consistencyBucket(consistency);

  if (pace === null && cadence === null) return "delayed";
  if (pace === "ahead" && (cadence === null || HEALTH_RANK[cadence] >= HEALTH_RANK.on_track)) return "ahead";
  return pace === null ? cadence! : cadence === null ? pace : HEALTH_RANK[pace] <= HEALTH_RANK[cadence] ? pace : cadence;
}

// ── Status message ───────────────────────────────────────────────────────────

function buildStatusMessage(
  health: MilestoneHealth,
  milestone: Milestone,
  forecastDate: string | null,
  /** True when consistency (not the metric/pace) is the reason health isn't
   *  higher — the metric alone would have read better. Lets the sentence
   *  name the actual limiting factor instead of always describing pace. */
  consistencyLimited: boolean,
  consistency: number | null,
  hasLoggedActivity: boolean,
  todayStr: string,
  /** What "consistency" is measured over — named so the sentence points at
   *  the thing that actually slipped. */
  cadenceLabel: string = "task consistency",
  /** Whether a tracker is behind the pace. Without one there is no metric to credit. */
  hasMetric = true,
): string {
  const cadence = hasMetric
    ? `Your metric is on pace, but ${cadenceLabel}`
    : cadenceLabel.charAt(0).toUpperCase() + cadenceLabel.slice(1);
  const target = formatDateShort(milestone.plannedEndDate);
  switch (health) {
    case "completed":
      return "Milestone completed.";
    case "not_started":
      return `Starts ${formatDateShort(milestone.startDate)}.`;
    case "getting_started":
      return "Too early to say. Check back after a few more days.";
    case "ahead":
      return forecastDate
        ? `You're ahead of pace and may reach this milestone by ${formatDateShort(forecastDate)}, before your ${target} target.`
        : "You're ahead of pace and may reach this milestone early.";
    case "on_track":
      return `You're on pace to reach this milestone by ${target}.`;
    case "at_risk":
      if (consistencyLimited) {
        return `${cadence} has dropped to ${consistency}%, and that's what's holding this back.`;
      }
      return forecastDate
        ? `Your current pace projects this milestone for ${formatDateShort(forecastDate)}, ${
            daysBetweenSigned(milestone.plannedEndDate, forecastDate) <= AT_RISK_BUFFER_DAYS ? "slightly behind" : "after"
          } your ${target} target.`
        : "Your recent consistency has dropped. You're slightly behind the pace needed to hit your target.";
    case "delayed":
      if (consistencyLimited) {
        return `${cadence} has fallen to ${consistency}%, which is pushing this off track.`;
      }
      return forecastDate
        ? `At your current pace, this milestone is projected to finish ${formatDateShort(forecastDate)}, after your ${target} target.`
        : todayStr > milestone.plannedEndDate
        ? `This milestone is past its target date of ${target}.`
        : hasLoggedActivity
        ? `You're behind the pace needed to hit your ${target} target.`
        : `Nothing logged yet, and you're behind the pace needed to hit your ${target} target.`;
  }
}

// ── Top-level orchestrator ──────────────────────────────────────────────────

export function calculateMilestoneState(params: {
  milestone: Milestone;
  plan: Plan;
  activities: Record<string, Task[]>;
  trackers: ProgressTracker[];
  /** Trackers read their target from the goal they belong to (lib/goalTarget.ts). */
  goals: readonly Goal[];
  metricEntries: MetricEntry[];
  now?: Date;
  /** `trackingScope(preferences)` — entries before the start aren't counted, and time off expects nothing. */
  trackingStart?: TrackingScope;
  /** Every milestone (or at least this one's siblings on its tracker), so the
   *  metric is measured over this milestone's own stretch of the planned path.
   *  Absent = the tracker's overall goal, as before. */
  milestones?: readonly Milestone[];
  /** Routine collections, so linked routines count. Absent = routines ignored. */
  rituals?: readonly Ritual[];
  ritualCompletions?: readonly RitualCompletion[];
}): MilestoneState {
  const { plan, activities, trackers, goals, metricEntries, trackingStart: tracking } = params;
  const trackingStart = trackingStartOf(tracking);
  // Hand-made links where there are any, the plan's own work where there
  // aren't — every number below reads the milestone this way.
  const milestone = withAutoLinks(params.milestone, activities, trackers);
  const unlinked = autoLinkedKinds(params.milestone);
  const autoLinked: AutoLinked = {
    tasks: unlinked.tasks && (milestone.linkedActivities?.length ?? 0) > 0,
    tracker: unlinked.tracker && (milestone.linkedTrackers?.length ?? 0) > 0,
  };
  // Siblings resolve their tracker the same way, so each milestone's stretch
  // of the planned path is measured against the same set.
  const milestones = params.milestones?.map((m) => withAutoLinks(m, undefined, trackers));
  const now = params.now ?? new Date();
  const routines: RoutineInputs | undefined = params.rituals
    ? { rituals: params.rituals, completions: params.ritualCompletions ?? [], trackingStart: tracking }
    : undefined;

  const hasTasks = (milestone.linkedActivities?.length ?? 0) > 0;
  const hasTracker = (milestone.linkedTrackers?.length ?? 0) > 0;
  const hasRoutines = linkedRituals(milestone, routines).length > 0;
  const hasActivity = hasTasks || hasRoutines;
  const hasData = hasTasks || hasTracker || hasRoutines;

  const taskProgressResult = calculateMilestoneProgress(milestone, activities, plan);
  const taskProgress = taskProgressResult.hasLinkedTasks ? taskProgressResult.pct : null;
  const routineProgress = calculateRoutineProgress(milestone, routines);

  const consistency = calculateConsistency(milestone, activities, now, routines, tracking);
  const expectedProgress = calculateExpectedProgress(milestone, activities, now, routines, tracking);
  const metric = calculateMetricProgress(milestone, trackers, goals, metricEntries, now, trackingStart, milestones);
  const primaryTracker = resolvePrimaryTracker(milestone, trackers);
  const primarySpan = primaryTracker ? milestoneSpan(milestone, primaryTracker, goals, milestones, metricEntries, trackingStart) : null;
  const forecastDate = calculateForecastDate(milestone, activities, trackers, goals, metricEntries, now, tracking, routines, milestones);
  const daysAheadBehind = forecastDate !== null ? daysBetweenSigned(forecastDate, milestone.plannedEndDate) : null;

  // The headline blends every linked source with equal weight: the metric
  // (averaged across linked trackers — the primary over this milestone's own
  // span, the rest over their overall goals), task completion, and routine
  // follow-through. Each is also returned on its own for the breakdown.
  const progressSources: ProgressSource[] = [];
  const metricPcts: number[] = [];
  if (metric.progress !== null) metricPcts.push(metric.progress);
  for (const id of (milestone.linkedTrackers ?? []).slice(1)) {
    const t = trackers.find((x) => x.id === id);
    if (!t) continue;
    const p = metricProgressOver(t, goals, milestoneSpan(milestone, t, goals, milestones, metricEntries, trackingStart), metricEntries, now, trackingStart).progress;
    if (p !== null) metricPcts.push(p);
  }
  if (metricPcts.length > 0) {
    progressSources.push({ kind: "metric", pct: Math.round(metricPcts.reduce((a, b) => a + b, 0) / metricPcts.length) });
  }
  if (taskProgress !== null) progressSources.push({ kind: "tasks", pct: taskProgress });
  if (routineProgress !== null) progressSources.push({ kind: "routines", pct: routineProgress });
  const overallProgress = progressSources.length > 0
    ? Math.round(progressSources.reduce((sum, s) => sum + s.pct, 0) / progressSources.length)
    : null;

  // The "success metric" target-matching signal — required vs. actual rate,
  // via the same primary tracker/span/occurrence counts as everything above,
  // so it never resolves a different tracker, target or "expected" than the
  // rest of this state does.
  const paceGap: PaceGap | null = primaryTracker && primarySpan
    ? trackerPace({
        tracker: primaryTracker,
        target: { value: primarySpan.to, direction: trackerDirection({ goals }, primaryTracker) ?? "increase_good" },
        entries: metricEntries,
        deadlineISO: milestone.plannedEndDate,
        now,
        trackingStart,
      })
    : hasActivity
    ? milestonePace({
        milestone,
        expectedTotal: aggregateOccurrences(milestone, activities, milestone.plannedEndDate, routines, tracking).expected,
        completedSoFar: aggregateOccurrences(milestone, activities, localISODate(now), routines, tracking).completed,
        tracking,
        now,
      })
    : null;

  const hasLoggedActivity =
    (hasActivity && aggregateOccurrences(milestone, activities, localISODate(now), routines, tracking).completed > 0) ||
    metric.current !== null;

  const health = calculateMilestoneHealth({
    milestone, now, hasData, overallProgress, consistency, forecastDate, daysAheadBehind, paceGap, hasLoggedActivity,
    planIsNew: isPlanNew(plan, localISODate(now)),
  });

  // Whether consistency (not pace) is the reason health isn't higher — lets
  // the status message name the actual limiting factor. Mirrors the same
  // pace/cadence buckets calculateMilestoneHealth just combined.
  const pace = paceBucket(paceGap, forecastDate, daysAheadBehind);
  const cadence = consistencyBucket(consistency);
  const consistencyLimited = pace !== null && cadence !== null && HEALTH_RANK[cadence] < HEALTH_RANK[pace];

  const cadenceLabel = hasTasks && hasRoutines ? "task and routine consistency" : hasRoutines ? "routine consistency" : "task consistency";
  const statusMessage = buildStatusMessage(
    health, milestone, forecastDate, consistencyLimited, consistency, hasLoggedActivity, localISODate(now), cadenceLabel, primaryTracker !== null,
  );

  return {
    milestoneId: milestone.id,
    health,
    hasData,
    autoLinked,
    taskProgress,
    routineProgress,
    progressSources,
    consistency,
    metricProgress: metric.progress,
    metricProgressRaw: metric.raw,
    metricMovedWrongDirection: metric.wrongDirection,
    metricCurrentValue: metric.current,
    metricTargetValue: primarySpan?.to ?? null,
    metricUnit: primaryTracker?.unit,
    overallProgress,
    expectedProgress,
    forecastDate,
    daysAheadBehind,
    paceGap,
    statusMessage,
  };
}

/**
 * The plan's headline % as the mean of its milestones' headline figures, so
 * the plan card and every milestone row speak the same number. A completed
 * milestone counts as 100; one with no data yet counts as 0. Null when no
 * milestone has anything to show (the caller falls back to consistency).
 */
export function planProgressFromMilestones(
  milestones: readonly Milestone[],
  stateById: ReadonlyMap<string, Pick<MilestoneState, "overallProgress">>,
): number | null {
  if (milestones.length === 0) return null;
  let sum = 0;
  let any = false;
  for (const m of milestones) {
    if (m.status === "completed" || m.completionStatus === "completed") {
      sum += 100;
      any = true;
      continue;
    }
    const pct = stateById.get(m.id)?.overallProgress ?? null;
    if (pct !== null) any = true;
    sum += pct ?? 0;
  }
  return any ? Math.round(sum / milestones.length) : null;
}

/**
 * One linked routine's follow-through on this milestone so far: due days from
 * the milestone's start to `todayISO` (capped at its planned end), and how
 * many of them were followed. Null before the milestone starts or when the
 * routine hasn't been due yet.
 */
export function linkedRoutineFollowThrough(
  milestone: Milestone,
  routines: RoutineInputs,
  ritualId: string,
  todayISO: string,
): { expected: number; completed: number; pct: number } | null {
  const to = todayISO < milestone.plannedEndDate ? todayISO : milestone.plannedEndDate;
  if (to < milestone.startDate) return null;
  const { expected, completed } = routineOccurrences(
    { ...milestone, linkedRituals: [ritualId] }, routines, milestone.startDate, to,
  );
  if (expected === 0) return null;
  return { expected, completed, pct: Math.round(Math.min(100, (completed / expected) * 100)) };
}
