/**
 * How something is going: the one place a plan, a milestone or a goal gets its
 * verdict, in the one set of words every screen uses.
 *
 * Nothing here is a new score. Milestones keep their own engine
 * (milestoneHealth.ts) and goal figures theirs (paceModel.ts); this turns each
 * into the shared words and says which one speaks for a plan or a goal:
 *
 *  - Plan: its worst milestone under way. With none under way, how much of the
 *    last two weeks' work got done. A milestone on pace can't cover for work
 *    that has stopped.
 *  - Goal: its figure, when it has one with a trend worth trusting. Otherwise
 *    the worst of its running plans and its repeating tasks, taken together.
 *
 * Bad news and good news both wait for a week of record (PROVING_DAYS): one
 * tick on day one is 100%, and means nothing.
 *
 * Pure and React-free.
 */

import type { Goal, Milestone, Plan, Schedule, Task } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { addDaysToISO, formatDateShort, localISODate } from "./dateUtils";
import { calculateMilestoneState, type MilestoneHealth, type MilestoneState } from "./milestoneHealth";
import { goalFinishTracker, trackerTarget } from "./goalTarget";
import { plansForGoal } from "./goalMutations";
import { MIN_TRUSTWORTHY_FIT, trackerPace } from "./paceModel";
import { isPlanRunning } from "./planLifecycle";
import { isPlanTask, routinesForGoal } from "./planTasks";
import { routinesOf } from "./routines";
import { sessionState } from "./sessions";
import { isTrackedTask } from "./taskCompletion";
import { isTaskScheduledOn } from "./taskOccurrence";
import { collectOccurrences, type OccurrenceProgress } from "./taskProgress";
import { isOffTracking, trackingScope } from "./vacation";

// ── Words ────────────────────────────────────────────────────────────────────

export type Health = "not_started" | "too_early" | "on_pace" | "behind" | "off_track" | "done";

export const HEALTH_LABEL: Record<Health, string> = {
  not_started: "Not started",
  too_early: "Too early to say",
  on_pace: "On pace",
  behind: "Behind",
  off_track: "Off track",
  done: "Done",
};

/** Worst first. A real verdict always outranks having none. */
export const HEALTH_RANK: Record<Health, number> = {
  off_track: 0,
  behind: 1,
  on_pace: 2,
  too_early: 3,
  not_started: 4,
  done: 5,
};

export interface HealthReading {
  health: Health;
  /** One sentence on why, or "" when there is nothing to say. */
  reason: string;
  /** Share of the last two weeks' work that got done, 0 to 100. Null when none was recorded. */
  followThroughPct: number | null;
  /** The milestone that decided it, or null. */
  milestoneId: string | null;
}

/** Behind or off track: the two that ask for something. */
export function needsAttention(health: string): boolean {
  return health === "behind" || health === "off_track";
}

// ── Thresholds ───────────────────────────────────────────────────────────────

/** Days of record before anything is judged. */
export const PROVING_DAYS = 7;
/** How far back "lately" reaches when judging the work itself. */
export const DOING_WINDOW_DAYS = 14;
export const DOING_ON_PACE_PCT = 70;
export const DOING_BEHIND_PCT = 35;
/** A goal's figure landing this many days late is behind; any later is off track. */
export const RESULT_BEHIND_GRACE_DAYS = 14;

// ── Milestones ───────────────────────────────────────────────────────────────

const FROM_MILESTONE: Record<MilestoneHealth, Health> = {
  ahead: "on_pace",
  on_track: "on_pace",
  at_risk: "behind",
  delayed: "off_track",
  completed: "done",
  not_started: "not_started",
  getting_started: "too_early",
};

export function healthFromMilestone(health: MilestoneHealth): Health {
  return FROM_MILESTONE[health];
}

// A schedule is never edited in place, so what was worked out for one stays
// true. The Overview, a goal and its plan all ask about the same milestones.
const stateCache = new WeakMap<Schedule, Map<string, MilestoneState | null>>();

/** A milestone's full state, or null when its plan is gone. */
export function milestoneStateOf(schedule: Schedule, milestone: Milestone, now: Date = new Date()): MilestoneState | null {
  let states = stateCache.get(schedule);
  if (!states) stateCache.set(schedule, (states = new Map()));
  const key = `${milestone.id}|${localISODate(now)}`;
  const known = states.get(key);
  if (known !== undefined) return known;
  const plan = schedule.plans.find((p) => p.id === milestone.planId);
  const view = routinesOf(schedule);
  const state = plan
    ? calculateMilestoneState({
        milestone,
        plan,
        activities: schedule.activities,
        goals: schedule.goals ?? [],
        trackers: schedule.progressTrackers ?? [],
        metricEntries: schedule.metricEntries ?? [],
        now,
        trackingStart: trackingScope(schedule.preferences),
        milestones: schedule.milestones,
        rituals: view.rituals,
        ritualCompletions: view.ritualCompletions,
      })
    : null;
  states.set(key, state);
  return state;
}

// ── The work ─────────────────────────────────────────────────────────────────

/** `pct` null = nothing to judge. `daysOfRecord` is how long there has been anything to go on. */
export function doingHealth(pct: number | null, daysOfRecord: number): Health {
  if (pct === null) return "not_started";
  if (daysOfRecord < PROVING_DAYS) return "too_early";
  if (pct >= DOING_ON_PACE_PCT) return "on_pace";
  return pct >= DOING_BEHIND_PCT ? "behind" : "off_track";
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

const occurrenceCache = new WeakMap<Schedule, Map<string, OccurrenceProgress>>();
function occurrencesOf(schedule: Schedule): Map<string, OccurrenceProgress> {
  let all = occurrenceCache.get(schedule);
  if (!all) occurrenceCache.set(schedule, (all = collectOccurrences(schedule)));
  return all;
}

const reading = (health: Health, reason = "", followThroughPct: number | null = null, milestoneId: string | null = null): HealthReading =>
  ({ health, reason, followThroughPct, milestoneId });

/** A stream of work to judge: which tasks, when it began, and whose sessions count with it. */
interface Work {
  owns: (task: Task) => boolean;
  startDate?: string;
  planId?: string;
}

/**
 * How some work has gone lately, from what was recorded: done against missed, a
 * partly done day counting its share. Days that asked for nothing (rest days,
 * time off) aren't in it.
 */
function workDoing(schedule: Schedule, { owns, startDate, planId }: Work, todayISO: string): HealthReading {
  if (startDate && startDate > todayISO) return reading("not_started", `Starts ${formatDateShort(startDate)}.`);

  const from = addDaysToISO(todayISO, -(DOING_WINDOW_DAYS - 1));
  const scope = trackingScope(schedule.preferences);
  const taskIds = new Set<string>();
  for (const day of DAYS) {
    for (const task of schedule.activities[day] ?? []) if (owns(task)) taskIds.add(task.id);
  }

  let firstRecord: string | null = null;
  let done = 0;
  let total = 0;
  let credit = 0;
  const add = (dateISO: string, share: number, isDone: boolean) => {
    if (dateISO > todayISO || (startDate && dateISO < startDate) || isOffTracking(scope, dateISO)) return;
    if (firstRecord === null || dateISO < firstRecord) firstRecord = dateISO;
    if (dateISO < from) return;
    total++;
    credit += share;
    if (isDone) done++;
  };
  for (const [key, outcome] of occurrencesOf(schedule)) {
    const cut = key.lastIndexOf("|");
    if (!taskIds.has(key.slice(0, cut))) continue;
    const dateISO = key.slice(cut + 1);
    // Part of today done is a day still open, not a partly done one.
    if (outcome.state === "partial" && dateISO === todayISO) continue;
    add(dateISO, outcome.credit, outcome.state === "done");
  }
  for (const session of schedule.sessions ?? []) {
    if (!planId || session.planId !== planId) continue;
    const state = sessionState(session, todayISO);
    if (state === "done" || state === "missed") add(session.dateISO, state === "done" ? 1 : 0, state === "done");
  }

  const start = firstRecord as string | null;
  if (total > 0) {
    const pct = Math.round((credit / total) * 100);
    const health = doingHealth(pct, daysBetween(start!, todayISO));
    return health === "too_early"
      ? reading(health, "A verdict comes after a week of record.", pct)
      : reading(health, `${done} of ${total} done in the last 2 weeks.`, pct);
  }

  // Nothing recorded lately. That is only a problem if something was due.
  const begun = startDate ?? start;
  if (begun === null) return reading("not_started");
  // Dates listed first, not stepped in a for loop: Turbopack's dev build left
  // addDaysToISO unresolved in that loop's step and Overview crashed.
  // tests/e2e/first-run.spec.ts reaches this line in a browser.
  const wasDue = Array.from({ length: DOING_WINDOW_DAYS - 1 }, (_, i) => addDaysToISO(from, i)).some((dateISO) => {
    if (startDate && dateISO < startDate) return false;
    const day = DAYS[(new Date(`${dateISO}T12:00:00`).getDay() + 6) % 7];
    return (schedule.activities[day] ?? []).some(
      (task) => owns(task) && isTrackedTask(task) && isTaskScheduledOn(task, dateISO, true, scope),
    );
  });
  if (wasDue) {
    return daysBetween(begun, todayISO) < PROVING_DAYS
      ? reading("too_early", "A verdict comes after a week of record.")
      : reading("off_track", "Nothing done in the last 2 weeks.");
  }
  if (start !== null) return reading("too_early", "Nothing was due in the last 2 weeks.");
  return reading(taskIds.size > 0 && startDate === todayISO ? "too_early" : "not_started");
}

// ── Plans ────────────────────────────────────────────────────────────────────

export function planHealth(schedule: Schedule, plan: Plan, now: Date = new Date()): HealthReading {
  const milestones = (schedule.milestones ?? []).filter((m) => m.planId === plan.id).sort((a, b) => a.sortOrder - b.sortOrder);
  const states = milestones.map((m) => milestoneStateOf(schedule, m, now)).filter((s): s is MilestoneState => s !== null);
  const open = states.filter((s) => s.health !== "completed");
  if (states.length > 0 && open.length === 0) {
    return reading("done", states.length === 1 ? "Its milestone is done." : `All ${states.length} milestones done.`);
  }

  const doing = workDoing(schedule, { owns: (t) => isPlanTask(t, plan.id), startDate: plan.startDate, planId: plan.id }, localISODate(now));
  // One with nothing to measure, or not begun, can't speak for the plan.
  const underWay = open.filter((s) => s.hasData && s.health !== "not_started");
  if (underWay.length === 0) return doing;
  const worst = underWay.reduce((a, b) =>
    HEALTH_RANK[healthFromMilestone(b.health)] < HEALTH_RANK[healthFromMilestone(a.health)] ? b : a,
  );
  const verdict = reading(healthFromMilestone(worst.health), worst.statusMessage, doing.followThroughPct, worst.milestoneId);
  return combineHealth(verdict, doing, "The milestone looks on pace, but the work has stopped.");
}

// ── Goals ────────────────────────────────────────────────────────────────────

/** A goal's own figure against its target date, or null when there is no trend to trust yet. */
export function resultHealth(schedule: Schedule, goal: Goal, now: Date = new Date()): HealthReading | null {
  const tracker = goalFinishTracker(schedule, goal.id);
  const target = tracker && trackerTarget(schedule, tracker);
  if (!tracker || !target || !goal.targetDate) return null;
  const todayISO = localISODate(now);
  const trackingStart = schedule.preferences?.startDate;
  const entries = (schedule.metricEntries ?? []).filter(
    (e) => e.trackerId === tracker.id && e.date <= todayISO && (!trackingStart || e.date >= trackingStart),
  );
  const pace = trackerPace({ tracker, target, entries, deadlineISO: goal.targetDate, now });
  if (!pace) return null;
  if (pace.remaining <= 0) return reading("on_pace", "You've reached your target.");
  const dates = entries.map((e) => e.date).sort();
  if (pace.fit < MIN_TRUSTWORTHY_FIT || daysBetween(dates[0], dates[dates.length - 1]) < PROVING_DAYS) return null;

  const by = formatDateShort(goal.targetDate);
  if (pace.projectedDateISO === null) return reading("off_track", `${tracker.title} isn't moving toward your ${by} target.`);
  const late = daysBetween(goal.targetDate, pace.projectedDateISO);
  const lands = `At this pace you get there ${formatDateShort(pace.projectedDateISO)}`;
  if (late <= 0) return reading("on_pace", `${lands}, by your ${by} target.`);
  return reading(late <= RESULT_BEHIND_GRACE_DAYS ? "behind" : "off_track", `${lands}, after your ${by} target.`);
}

/** The result speaks when there is one, except that it can't cover for work that has stopped. */
export function combineHealth(
  result: HealthReading | null,
  work: HealthReading,
  stopped = "Results are on pace, but the work has stopped.",
): HealthReading {
  if (!result) return work;
  if (result.health === "on_pace" && work.health === "off_track") {
    return { ...result, health: "behind", reason: stopped, milestoneId: null };
  }
  return result;
}

/** A goal's repeating tasks, judged together: they have no plan to speak for them. */
function repeatingWork(schedule: Schedule, goalId: string, todayISO: string): HealthReading | null {
  const routines = new Set(routinesForGoal(schedule, goalId, todayISO).map((r) => r.id));
  if (routines.size === 0) return null;
  const owns = (task: Task) => !task.planId && !!task.routineId && routines.has(task.routineId);
  // It began with the first of them. Without a date on any, only a record can say.
  const starts = DAYS.flatMap((day) => (schedule.activities[day] ?? []).filter(owns)).map((t) => t.activeFrom).filter((d): d is string => !!d);
  return workDoing(schedule, { owns, startDate: starts.sort()[0] }, todayISO);
}

export function goalHealth(schedule: Schedule, goal: Goal, now: Date = new Date()): HealthReading {
  const plans = plansForGoal(schedule, goal.id).filter(isPlanRunning).map((plan) => planHealth(schedule, plan, now));
  const worst = (all: HealthReading[]) => all.reduce((a, b) => (HEALTH_RANK[b.health] < HEALTH_RANK[a.health] ? b : a), all[0] ?? reading("not_started"));
  const repeating = repeatingWork(schedule, goal.id, localISODate(now));
  const planned = worst(plans);
  // Every plan finished is the result, whatever still repeats.
  const work = repeating && planned.health !== "done" ? worst([...plans, repeating]) : planned;
  return combineHealth(resultHealth(schedule, goal, now), work);
}

// ── The Plans page's headline ────────────────────────────────────────────────

export interface PlansSignal {
  headline: string;
  detail: string;
}

/** One line over the plans: how many need focus, by the same verdicts their cards show. */
export function plansSignal(schedule: Schedule, plans: readonly Plan[], now: Date = new Date()): PlansSignal {
  const rows = plans.filter(isPlanRunning).map((plan) => ({ plan, reading: planHealth(schedule, plan, now) }));
  if (rows.length === 0) return { headline: "Nothing running", detail: "Every plan here is paused or finished." };
  const focus = rows.filter((row) => needsAttention(row.reading.health)).length;
  const steady = rows
    .filter((row) => row.reading.health === "on_pace")
    .sort((a, b) => (b.reading.followThroughPct ?? 0) - (a.reading.followThroughPct ?? 0));
  const top = steady[0];

  const headline = focus > 0
    ? `${focus} ${focus === 1 ? "needs" : "need"} focus`
    : top ? "All steady"
    : rows.every((row) => row.reading.health === "done") ? "All done"
    : "Too early to say";
  const lower = (text: string) => (/^\d/.test(text) ? `: ${text}` : `. ${text}`);
  const detail = top
    ? `${top.plan.title}${rows.length > 1 ? " is going best" : ""}${lower(top.reading.reason)}`
    : focus > 0 ? `Open ${focus === 1 ? "it" : "one"} to see what's slipping.`
    : headline === "All done" ? "Every milestone is finished."
    : "A plan needs a week of record before it can be judged.";
  return { headline, detail };
}
