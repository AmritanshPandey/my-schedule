/**
 * Recovery actions for a missed task shown in "Needs attention".
 *
 * A missed occurrence is a durable `"missed"` event in the task's
 * `completionHistory` — it stays there so trends/analytics keep counting it.
 * "Handling" a real miss therefore never edits that event; it either:
 *
 *  - **dismisses** it (records `taskId|dateISO` in `preferences.acknowledgedMisses`
 *    so `selectNeedsAttention` hides it), or
 *  - **reschedules** it — clones the task as a fresh one-off on a chosen date/time
 *    and dismisses the original miss.
 *
 * The one exception is a miss that never happened: the rollover marks anything
 * left unticked as missed, so a task that was done but not ticked is corrected
 * with `markMissedDone`, which replaces that day's events with a completion.
 *
 * Pure and dependency-light so it can be unit-tested directly.
 */

import type { Schedule, Task } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { getSlots } from "./taskMutations";
import { toggleTaskCompleteForDate } from "./taskCompletion";
import { localISODate } from "./dateUtils";
import { parseTimeToMinutes, minutesToInputTime, inputToDisplayTime } from "./timeUtils";
import { uid } from "./id";
import { isStepsTask, subtaskModeOf } from "./subtaskMode";
import { stepsWithMarks } from "./stepMarks";
import { resolveWakingWindow } from "./timeline/sleepWindow";

/** The stable key identifying one missed occurrence. */
export function missKey(taskId: string, dateISO: string): string {
  return `${taskId}|${dateISO}`;
}

/** The weekday bucket ("monday"…"sunday") a calendar date falls in. */
function weekdayKeyOf(dateISO: string): (typeof DAYS)[number] {
  return DAYS[(new Date(`${dateISO}T00:00:00`).getDay() + 6) % 7];
}

/**
 * Hide a missed occurrence from Needs Attention without deleting its history
 * event. Idempotent.
 */
export function acknowledgeMiss(schedule: Schedule, taskId: string, dateISO: string): Schedule {
  const key = missKey(taskId, dateISO);
  const existing = schedule.preferences?.acknowledgedMisses ?? [];
  if (existing.includes(key)) return schedule;
  return {
    ...schedule,
    preferences: { ...schedule.preferences, acknowledgedMisses: [...existing, key] },
  };
}

/** The task's own length, starting at `startMinutes`. */
function timedAt(task: Task, startMinutes: number): Pick<Task, "startTime" | "endTime" | "slots"> {
  const first = getSlots(task)[0];
  const srcStart = parseTimeToMinutes(first?.startTime ?? "") ?? startMinutes;
  let srcEnd = parseTimeToMinutes(first?.endTime ?? "") ?? srcStart;
  if (srcEnd < srcStart) srcEnd += 24 * 60; // overnight
  const startTime = inputToDisplayTime(minutesToInputTime(startMinutes));
  const endTime = inputToDisplayTime(minutesToInputTime(startMinutes + Math.max(0, srcEnd - srcStart)));
  return { startTime, endTime, slots: [{ startTime, endTime }] };
}

/** Any time: the waking day as its bounds, as the task sheet saves it. */
function anyTime({ preferences }: Schedule): Pick<Task, "startTime" | "endTime" | "slots" | "allDay"> {
  const waking = resolveWakingWindow(preferences?.dayStartTime, preferences?.sleepHours);
  const startTime = inputToDisplayTime(minutesToInputTime(waking.startMinutes));
  const endTime = inputToDisplayTime(minutesToInputTime(waking.endMinutes));
  return { startTime, endTime, slots: [{ startTime, endTime }], allDay: true };
}

/**
 * Reschedule a missed task: add a fresh one-off occurrence on `targetDateISO`
 * starting at `startMinutes` (preserving the original duration), or at any time
 * that day when it's null, and dismiss the
 * original miss (`missedDateISO`). The clone keeps identity (title, category,
 * plan, subtasks, kind) but resets all completion state — except finished steps,
 * which are never done twice.
 */
export function rescheduleMissedTaskOnce(
  schedule: Schedule,
  task: Task,
  missedDateISO: string,
  targetDateISO: string,
  startMinutes: number | null,
): Schedule {
  // The stored task, not the caller's: a detail page holds a copy with one
  // date's state spread over it, and a list may be a render behind.
  task = schedule.activities[weekdayKeyOf(missedDateISO)]?.find((t) => t.id === task.id) ?? task;
  // An all-day task stays all-day on the new date, with its own day bounds.
  const timing = task.allDay
    ? { startTime: task.startTime, endTime: task.endTime, slots: task.slots }
    : startMinutes === null ? anyTime(schedule) : timedAt(task, startMinutes);
  const clone: Task = {
    ...task,
    id: uid(),
    ...timing,
    recurrence: { type: "once", dateISO: targetDateISO },
    // A one-off defaults to Steps, so a moved gym session has to say it's still
    // a checklist. Steps keep what's finished, and stay the original's steps.
    subtaskMode: task.subtasks?.length ? subtaskModeOf(task) : task.subtaskMode,
    ...(isStepsTask(task)
      ? { subtasks: stepsWithMarks(task), continuesTaskId: task.continuesTaskId ?? task.id }
      : { continuesTaskId: undefined }),
    // A catch-up copy stands on its own — drop the source's per-date overrides
    // and active window, and start with clean completion state.
    exceptions: undefined,
    activeFrom: undefined,
    activeUntil: undefined,
    completed: false,
    completedAt: undefined,
    completedSubtaskIds: [],
    completedSlotIndices: [],
    missed: false,
    missedAt: undefined,
    completionHistory: [],
  };

  const weekday = weekdayKeyOf(targetDateISO);
  const activities = {
    ...schedule.activities,
    [weekday]: [...(schedule.activities[weekday] ?? []), clone],
  };
  return acknowledgeMiss({ ...schedule, activities }, task.id, missedDateISO);
}

/**
 * "I did it": the task was done on `missedDateISO` but never ticked, so the
 * rollover recorded a miss. Replace everything recorded for that day (the
 * miss, and any partial ticks) with a whole-task completion, so streaks and
 * trends count it, and hide the row from Needs attention.
 */
export function markMissedDone(schedule: Schedule, task: Task, missedDateISO: string): Schedule {
  const weekday = weekdayKeyOf(missedDateISO);
  const bucket = schedule.activities[weekday] ?? [];
  const stored = bucket.find((t) => t.id === task.id);
  if (!stored) return acknowledgeMiss(schedule, task.id, missedDateISO);

  const cleared: Task = {
    ...stored,
    completionHistory: (stored.completionHistory ?? []).filter((e) => localISODate(new Date(e.completedAt)) !== missedDateISO),
  };
  const allSubtaskIds = (cleared.subtasks ?? []).map((s) => s.id);
  const done: Task = { ...cleared, ...toggleTaskCompleteForDate(cleared, allSubtaskIds, missedDateISO) };

  const activities = { ...schedule.activities, [weekday]: bucket.map((t) => (t.id === task.id ? done : t)) };
  return acknowledgeMiss({ ...schedule, activities }, task.id, missedDateISO);
}
