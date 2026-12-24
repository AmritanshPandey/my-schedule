/**
 * Moving everything that was missed to today, in one go.
 *
 * Each task keeps its usual time when that is still ahead and free, or else
 * goes to any time, so a pile of misses never overlaps the day already there.
 * A task missed twice comes back once, and one that is on today anyway isn't
 * added again. The misses stay in the history (missedRecovery.ts).
 *
 * Pure and React-free.
 */

import { taskDurationMinutes } from "./intelligence/taskStats";
import { acknowledgeMiss, rescheduleMissedTaskOnce } from "./missedRecovery";
import type { MissedTask } from "./needsAttention";
import type { Schedule, Task } from "./scheduleTypes";
import { getSlots } from "./taskMutations";
import { parseTimeToMinutes, toScheduleDayMinutes } from "./timeUtils";
import { alreadyToday, freeStarts } from "./todaySuggestion";
import { isOffTracking, trackingScope } from "./vacation";

/** One missed task has its own sheet, one tap away. */
export const CATCH_UP_MIN_MISSED = 2;

export interface CatchUp {
  /** Tasks that would be added to today. */
  count: number;
  /** Missed tasks that are on today anyway. */
  alreadyThere: number;
}

/** The same task, however many days it was missed. Matches `alreadyToday`. */
const nameOf = (task: Task) => task.title.trim().toLowerCase();

/** What the button would do, or null when there is nothing worth offering. */
export function selectCatchUp(schedule: Schedule, missed: readonly MissedTask[], todayISO: string): CatchUp | null {
  if (missed.length < CATCH_UP_MIN_MISSED || isOffTracking(trackingScope(schedule.preferences), todayISO)) return null;
  const toMove = new Set<string>();
  const there = new Set<string>();
  for (const { task } of missed) (alreadyToday(schedule, task, todayISO) ? there : toMove).add(nameOf(task));
  return toMove.size > 0 ? { count: toMove.size, alreadyThere: there.size } : null;
}

/** Its usual start if that is still ahead and free today, or null for any time. */
function usualStart(schedule: Schedule, task: Task, todayISO: string, now: Date): number | null {
  const at = task.allDay ? null : parseTimeToMinutes(getSlots(task)[0]?.startTime ?? "");
  const minutes = taskDurationMinutes(task);
  if (at === null || minutes <= 0) return null;
  const start = toScheduleDayMinutes(at);
  return freeStarts(schedule, todayISO, minutes, now)(start) ? start : null;
}

/** Move them all. One update, so it is one undo. */
export function moveMissedToToday(schedule: Schedule, missed: readonly MissedTask[], todayISO: string, now: Date): Schedule {
  // One at a time: each sees the tasks moved before it, so no two share a time.
  return missed.reduce(
    (next, { task, dateISO }) =>
      alreadyToday(next, task, todayISO)
        ? acknowledgeMiss(next, task.id, dateISO)
        : rescheduleMissedTaskOnce(next, task, dateISO, todayISO, usualStart(next, task, todayISO, now)),
    schedule,
  );
}

export function catchUpLabel({ count }: CatchUp): string {
  return `Move ${count} missed to today`;
}

/** Short enough for one line beside Undo. */
export function catchUpDoneLine({ count, alreadyThere }: CatchUp): string {
  return alreadyThere ? `${count} moved, ${alreadyThere} already there` : `${count} moved to today`;
}
