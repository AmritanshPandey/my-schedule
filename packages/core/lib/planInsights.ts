/**
 * Shared plan card calculations.
 * Pure functions — no React, no side-effects.
 */

// DAYS comes from scheduleConstants, not from useScheduleDB's re-export: that
// re-export is a *runtime* import, and it drags React and AuthProvider in behind
// it — which breaks the "no React, no side-effects" promise above and makes this
// file unloadable under the node test runner. The type imports are erased, so
// they can stay.
import { DAYS } from "./scheduleConstants";
import type { Task, Plan, Milestone } from "./scheduleTypes";
import type { DayKey } from "./scheduleTypes";
import { isTaskCompleted, isTrackedTask } from "./taskCompletion";
import { isTaskScheduledOn } from "./taskOccurrence";
import { addDaysToISO, localISODate } from "./dateUtils";
import { isOffTracking, trackingStartOf, type TrackingScope } from "./vacation";
import { planEffectiveEndDate } from "./roadmapDates";
import { isPlanTask } from "./planTasks";

// ── Types ─────────────────────────────────────────────────────────────────────

export type PlanDayState = "incomplete" | "partial" | "complete";

// ── Today's execution state ───────────────────────────────────────────────────

/**
 * Determines today's execution state from linked tasks scheduled today.
 * incomplete = nothing done, partial = some done, complete = all done.
 */
export function resolvePlanDayState(
  todayTasks: Task[],
  fallbackSubtaskCount: number
): PlanDayState {
  if (todayTasks.length === 0) return "incomplete";
  const done = todayTasks.filter((task) => {
    // Own subtasks (even an empty list) win over the plan template, as in getTaskCheckableItems.
    const totalSubtasks = task.subtasks !== undefined ? task.subtasks.length : fallbackSubtaskCount;
    return isTaskCompleted(task, totalSubtasks);
  }).length;
  if (done === 0) return "incomplete";
  if (done >= todayTasks.length) return "complete";
  return "partial";
}

// ── Consistency ───────────────────────────────────────────────────────────────

/**
 * Builds a Set of ISO date strings where at least one task-level
 * completion event was recorded for this plan.
 */
function buildCompletionDateSet(
  planId: string,
  activities: Record<string, Task[]>
): Set<string> {
  const dates = new Set<string>();

  for (const day of DAYS) {
    for (const task of activities[day as DayKey] ?? []) {
      if (!isPlanTask(task, planId)) continue;

      if (Array.isArray(task.completionHistory)) {
        for (const event of task.completionHistory) {
          if (event.completionType === "task") {
            dates.add(localISODate(new Date(event.completedAt)));
          }
        }
      } else if (task.completedAt && task.completed) {
        dates.add(localISODate(new Date(task.completedAt)));
      }
    }
  }

  return dates;
}

/**
 * Returns 0–100: of the days this plan asked for something, how many had at
 * least one task done.
 *
 * Rest days and time off asked for nothing, so they don't count; today counts
 * once something is done, since until then it is still open. A day with work
 * done counts even if none was planned.
 *
 * Fixed-date plans: window = startDate → min(endDate, today).
 * Indefinite plans: window = last 30 days.
 */
export function calculateConsistency(
  planId: string,
  activities: Record<string, Task[]>,
  plan: Plan,
  /** Tracking start and time off (vacation.ts) — those days are never measured. */
  tracking?: TrackingScope,
  /** This plan's milestones, so the window can follow the roadmap's real end. */
  milestones?: Milestone[],
): number {
  const completedDates = buildCompletionDateSet(planId, activities);
  if (completedDates.size === 0) return 0;

  const today = localISODate(new Date());
  let from = plan.startDate ?? addDaysToISO(today, -29);
  const trackingStart = trackingStartOf(tracking);
  if (trackingStart && trackingStart > from) from = trackingStart;

  // The roadmap's end, not the typed one. A plan whose milestones run past its
  // stored endDate is still running, and truncating the window there would
  // score it as finished — reporting a consistency figure for a period the user
  // is still in the middle of.
  const effectiveEnd = planEffectiveEndDate(plan, milestones ?? []);
  const to = effectiveEnd && effectiveEnd < today ? effectiveEnd : today;

  const tasksByDay = DAYS.map((day) => (activities[day] ?? []).filter((t) => isPlanTask(t, planId) && isTrackedTask(t)));
  let asked = 0;
  let active = 0;
  for (let date = from; date <= to; date = addDaysToISO(date, 1)) {
    if (isOffTracking(tracking, date)) continue;
    if (completedDates.has(date)) {
      asked++;
      active++;
    } else if (date !== today) {
      const weekday = (new Date(`${date}T12:00:00`).getDay() + 6) % 7;
      if (tasksByDay[weekday].some((t) => isTaskScheduledOn(t, date, true))) asked++;
    }
  }
  return asked === 0 ? 0 : Math.round((active / asked) * 100);
}

// ── Combined stats ────────────────────────────────────────────────────────────

export interface PlanCardStats {
  dayState: PlanDayState;
  consistency: number;
}

export function getPlanCardStats(
  plan: Plan,
  activities: Record<string, Task[]>,
  todayKey: DayKey,
  /** Tracking start and time off (vacation.ts) — analytics ignore those days. */
  tracking?: TrackingScope,
  /** Every milestone in the schedule; filtered to this plan's here. */
  milestones?: Milestone[],
): PlanCardStats {
  const todayISO = localISODate(new Date());
  const todayTasks = (activities[todayKey] ?? []).filter(
    (t) => isPlanTask(t, plan.id) && isTaskScheduledOn(t, todayISO, true, tracking) && isTrackedTask(t)
  );
  const dayState = resolvePlanDayState(todayTasks, plan.items.length);
  const consistency = calculateConsistency(
    plan.id,
    activities,
    plan,
    tracking,
    milestones?.filter((m) => m.planId === plan.id),
  );
  return { dayState, consistency };
}
