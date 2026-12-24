/**
 * The single definition of "today's tasks" for the Overview dashboard.
 *
 * Desktop and the iOS shell each grew their own copy of this selector and drifted
 * apart in three ways that were real bugs, not styling. This module takes the
 * correct half of each divergence:
 *
 *  - **Occurrence overrides are applied** (iOS did, desktop didn't). A task
 *    retimed or renamed for a single date used to show its stale template values
 *    on desktop.
 *  - **Only tracked tasks are listed** (desktop did, iOS didn't). iOS rendered
 *    commitments but excluded them from the count, so its list length and its
 *    `done/total` badge disagreed. Held time still shows on Today and in the
 *    day-breakdown donut, which is where it belongs.
 *  - **`sortTasksByTime` orders the list** (iOS did, desktop didn't). Desktop's
 *    hand-rolled comparator ignored explicit `sortOrder`, so a manually
 *    reordered task stayed put on the dashboard, and it broke ties arbitrarily.
 *
 * Which of the day's tasks are on at all, a paused plan's included, is
 * lib/dayTasks.ts's answer, so this list and the Today tab can't disagree.
 *
 * Pure and React-free so it can be unit-tested directly.
 */

import type { DayKey, Schedule, Task } from "./scheduleTypes";
import { selectDayTasks } from "./dayTasks";
import { getTaskSubtaskSummary, isTaskCompleted, isTrackedTask } from "./taskCompletion";
import { sortTasksByTime } from "./taskMutations";

export interface TodayTasks {
  /** Occurrence-resolved, tracked-only, sorted by schedule-day start time. */
  tasks: Task[];
  done: number;
  total: number;
}

export function selectTodayTasks(
  schedule: Schedule,
  todayISO: string,
  todayKey: DayKey,
): TodayTasks {
  const plansById = new Map(schedule.plans.map((plan) => [plan.id, plan]));

  // Sorted again once resolved: a per-date exception can retime the occurrence, and
  // sorting the template's time would place the row in the wrong slot.
  const tasks = sortTasksByTime(
    selectDayTasks(schedule, todayISO, todayKey, todayISO).filter(isTrackedTask),
  );

  const done = tasks.filter((task) => {
    const plan = task.planId ? plansById.get(task.planId) ?? null : null;
    return isTaskCompleted(task, getTaskSubtaskSummary(task, plan).totalCount);
  }).length;

  return { tasks, done, total: tasks.length };
}

/** A timed task or run takes over as Next up this long before it starts. */
export const NEXT_UP_LEAD_MINUTES = 30;

/**
 * Whether an any-time task should be next, given the first timed thing still
 * open: yes until that one is close or has started. Without a clock, timed
 * work comes first. The iOS widget applies the same rule against its own clock
 * (PlanRWidget/Provider.swift); keep the two in step.
 */
export function anytimeGoesFirst(timedStart: number | null, nowMinutes?: number): boolean {
  if (timedStart === null) return true;
  return nowMinutes !== undefined && timedStart > nowMinutes + NEXT_UP_LEAD_MINUTES;
}
