/**
 * Saved focus time: what a finished session is worth, and how it reads.
 *
 * A clock can be left running, so a length well past the plan is never saved
 * quietly: the finish screen asks, and until it's answered (or where there is
 * no screen to ask on) the planned length stands in.
 */

import type { FocusLog, Schedule, Task } from "./scheduleTypes";
import { totalElapsedMs, type FocusState } from "./focusSession";
import { taskMinutes } from "./focusView";
import { resolveOccurrence } from "./taskOccurrence";
import { formatMinutes, parseTimeToMinutes } from "./timeUtils";

const MINUTE = 60;
/** Below this a session was a mis-tap, not work. */
export const MIN_FOCUS_SECONDS = MINUTE;
/** With no planned length, longer than this is probably a forgotten clock. */
export const MAX_OPEN_FOCUS_SECONDS = 4 * 60 * MINUTE;

type Timed = Pick<Task, "startTime" | "endTime" | "allDay" | "slots" | "exceptions">;

/**
 * Whether working on a task is the obvious next thing, ahead of ticking it: it
 * has a time or steps. "Pay rent" at any time is just ticked.
 */
export function focusLeads(task: Pick<Task, "startTime" | "allDay">, stepCount: number): boolean {
  return stepCount > 0 || (!task.allDay && !!task.startTime);
}

/** The task's planned length in minutes, over all its times; null when it has none. */
export function plannedMinutes(task: Timed): number | null {
  if (task.allDay) return null;
  if (task.slots && task.slots.length > 1) {
    const total = task.slots.reduce((sum, s) => {
      const start = parseTimeToMinutes(s.startTime);
      const end = parseTimeToMinutes(s.endTime);
      return start == null || end == null ? sum : sum + ((end - start + 1440) % 1440);
    }, 0);
    return total > 0 ? total : null;
  }
  return taskMinutes({ id: "", title: "", startTime: task.startTime, endTime: task.endTime });
}

export interface FocusTime {
  /** What the clock says, in seconds. */
  seconds: number;
  planned: number | null;
  /** What to save without asking; 0 for nothing. */
  save: number;
  /** The clock is well past the plan: ask before saving what it says. */
  ask: boolean;
}

export function focusTime(state: FocusState, task: Timed, now: number): FocusTime {
  const seconds = Math.floor(totalElapsedMs(state, now) / 1000);
  // Today's own times, when just this day was changed.
  const planned = plannedMinutes(resolveOccurrence(task as Task, state.dateISO));
  if (seconds < MIN_FOCUS_SECONDS) return { seconds, planned, save: 0, ask: false };
  const plan = planned != null ? planned * MINUTE : null;
  const ask = plan != null ? seconds > plan * 2 && seconds - plan >= 30 * MINUTE : seconds > MAX_OPEN_FOCUS_SECONDS;
  return { seconds, planned, save: ask ? plan ?? 0 : seconds, ask };
}

/** The row for a session. An older build's session has no start, so it is worked back from the clock. */
export function focusLogFor(state: FocusState, seconds: number, now: number): FocusLog {
  const startedAt = new Date(state.startedAt ?? now - totalElapsedMs(state, now)).toISOString();
  return { id: `${state.taskId}~${startedAt}`, taskId: state.taskId, dateISO: state.dateISO, startedAt, seconds };
}

export function upsertFocusLog<S extends Pick<Schedule, "focusLogs">>(schedule: S, log: FocusLog): S {
  const rest = (schedule.focusLogs ?? []).filter((l) => l.id !== log.id);
  return { ...schedule, focusLogs: log.seconds > 0 ? [...rest, log] : rest };
}

/** Save a session that ends with no screen to ask on: ticked done elsewhere, or another task started. */
export function saveFocusQuietly<S extends Pick<Schedule, "focusLogs" | "activities">>(schedule: S, state: FocusState, now: number): S {
  const task = schedule.activities[state.day as keyof Schedule["activities"]]?.find((t) => t.id === state.taskId);
  if (!task) return schedule;
  const { save } = focusTime(state, task, now);
  return save > 0 ? upsertFocusLog(schedule, focusLogFor(state, save, now)) : schedule;
}

/** Seconds focused on a task on one day, over every session. */
export function focusedSecondsOn(logs: readonly FocusLog[] | undefined, taskId: string, dateISO: string): number {
  return (logs ?? []).reduce((sum, l) => (l.taskId === taskId && l.dateISO === dateISO ? sum + l.seconds : sum), 0);
}

/** "52m", "1h 5m": whole minutes, as the clock had passed them. */
export function formatFocused(seconds: number): string {
  return formatMinutes(Math.max(1, Math.floor(seconds / MINUTE)));
}

/** "4h 10m" and "1h": the two answers to an over-long session; null for "Don't save". */
export function longSessionChoices(time: FocusTime): { all: string; planned: string | null } {
  return { all: formatFocused(time.seconds), planned: time.planned != null ? formatMinutes(time.planned) : null };
}

/** The cloud copy keeps recent sessions; the device keeps them all. */
export function trimFocusLogsForSync(logs: readonly FocusLog[] | undefined, cutoffISO: string): FocusLog[] | undefined {
  return logs?.filter((l) => l.dateISO >= cutoffISO);
}
