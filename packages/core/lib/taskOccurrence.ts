/**
 * Per-date occurrence resolution for recurring (weekday-template) tasks.
 *
 * Tasks recur by weekday — the same task object lives in each weekday bucket of
 * `schedule.activities`. `Task.exceptions[dateISO]` layers per-date overrides on
 * top of that template so a single dated occurrence can be skipped or edited
 * without touching every weekday copy. These helpers are pure (no React, no
 * side-effects) and compose with `completionForDate` (lib/taskCompletion.ts),
 * which already supplies the dated completion overlay.
 */

import { isOffTracking, type TrackingScope } from "./vacation";
import type { Task, TaskException } from "./scheduleTypes";

/** The override (if any) for a specific date. */
export function exceptionFor(task: Task, dateISO: string): TaskException | undefined {
  return task.exceptions?.[dateISO];
}

/** Monday (local) of the week containing an ISO date, at 00:00. */
function mondayOf(dateISO: string): Date {
  const d = new Date(dateISO + "T00:00:00");
  const dow = d.getDay(); // 0=Sun
  d.setDate(d.getDate() - (dow === 0 ? 6 : dow - 1));
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Whole calendar weeks between two ISO dates (by their Monday), signed. */
export function weeksBetween(anchorISO: string, dateISO: string): number {
  const ms = mondayOf(dateISO).getTime() - mondayOf(anchorISO).getTime();
  return Math.round(ms / (7 * 24 * 60 * 60 * 1000));
}

/** Whole days from `fromISO` to `toISO`, signed (UTC arithmetic, so DST never shifts a day). */
export function daysBetween(fromISO: string, toISO: string): number {
  const ms = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(toISO) - ms(fromISO)) / 86_400_000);
}

/** The day of the month a monthly rule lands on in `dateISO`'s month: `dayOfMonth`, or the month's last day when shorter. */
function monthlyDayIn(dateISO: string, dayOfMonth: number): number {
  const [y, m] = dateISO.split("-").map(Number);
  return Math.min(dayOfMonth, new Date(Date.UTC(y, m, 0)).getUTCDate());
}

/**
 * Whether the task should appear on a given date.
 *
 * `weekdayHasTask` is whether the task is present in that date's weekday bucket
 * (the caller already knows this — it read the bucket). Honors per-date skips
 * and the recurrence rule: a `once` task is due only on its date; a `weekly`
 * task with interval > 1 is due only on weeks that are a multiple of the
 * interval from its anchor; a `daily` task every `interval` days from its anchor
 * (inclusive); a `monthly` task on its day of the month (the last day when the
 * month is shorter), never before its anchor. Absent recurrence = every
 * matching weekday.
 *
 * `trackingStart` is Settings → Tracking → "Tracking starts"
 * (`schedule.preferences?.startDate`) — a schedule-wide floor, distinct from
 * `activeFrom`'s per-task window. Optional and checked last so every existing
 * call site keeps compiling and behaving identically until it's updated to
 * pass it through.
 */
export function isTaskScheduledOn(task: Task, dateISO: string, weekdayHasTask: boolean, trackingStart?: TrackingScope): boolean {
  if (!weekdayHasTask) return false;
  if (task.exceptions?.[dateISO]?.skipped) return false;

  // Active window (inclusive). ISO "YYYY-MM-DD" strings compare correctly
  // lexicographically, so no Date parsing is needed.
  if (task.activeFrom && dateISO < task.activeFrom) return false;
  if (task.activeUntil && dateISO > task.activeUntil) return false;
  // Before tracking starts, or on a vacation day: nothing was expected.
  if (isOffTracking(trackingStart, dateISO)) return false;

  const r = task.recurrence;
  if (r) {
    if (r.type === "once") return dateISO === r.dateISO;
    if (r.type === "weekly" && r.interval > 1) {
      const weeks = weeksBetween(r.anchorISO, dateISO);
      if (weeks < 0 || weeks % r.interval !== 0) return false;
    }
    if (r.type === "daily") {
      const days = daysBetween(r.anchorISO, dateISO);
      if (days < 0 || days % Math.max(1, r.interval) !== 0) return false;
    }
    if (r.type === "monthly") {
      if (dateISO < r.anchorISO) return false;
      if (Number(dateISO.slice(8, 10)) !== monthlyDayIn(dateISO, r.dayOfMonth)) return false;
    }
  }
  return true;
}

/**
 * The task as it should render on `dateISO` — the template with this date's
 * field overrides merged on top. Identity and history are never overridden.
 * Returns the original reference unchanged when there's no exception (so callers
 * can rely on referential stability for memoization).
 */
export function resolveOccurrence(task: Task, dateISO: string): Task {
  const ex = task.exceptions?.[dateISO];
  if (!ex) return task;
  const merged: Task = { ...task };
  if (ex.startTime !== undefined) merged.startTime = ex.startTime;
  if (ex.endTime !== undefined) merged.endTime = ex.endTime;
  if (ex.title !== undefined) merged.title = ex.title;
  if (ex.description !== undefined) merged.description = ex.description;
  return merged;
}

/** The overridable display fields of a task occurrence. */
export type OccurrenceFields = Pick<TaskException, "title" | "startTime" | "endTime" | "description">;

/**
 * The minimal per-date override: only the fields whose `draft` value differs
 * from the `original` task. Writing just the changed fields keeps the exception
 * small and lets unchanged fields keep tracking the recurring template. An empty
 * result means nothing changed (the caller can skip writing an exception).
 */
export function diffException(original: Task, draft: OccurrenceFields): OccurrenceFields {
  const out: OccurrenceFields = {};
  if (draft.title !== undefined && draft.title !== original.title) out.title = draft.title;
  if (draft.startTime !== undefined && draft.startTime !== original.startTime) out.startTime = draft.startTime;
  if (draft.endTime !== undefined && draft.endTime !== original.endTime) out.endTime = draft.endTime;
  if (draft.description !== undefined && draft.description !== original.description) out.description = draft.description;
  return out;
}

/**
 * This date's note, if the user wrote one.
 *
 * Read separately rather than merged into the task by `resolveOccurrence`,
 * because it is additive: the occurrence keeps the task's own description AND
 * carries its own note for the day. Merging it in would mean choosing one, and
 * `TaskException.description` already exists for callers that want the override.
 */
export function occurrenceNote(task: Task, dateISO: string): string | undefined {
  const note = task.exceptions?.[dateISO]?.note;
  return note && note.trim() ? note : undefined;
}
