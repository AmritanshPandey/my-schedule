/**
 * Applying the iOS widget's Done taps.
 *
 * The widget runs in its own process and can't edit the schedule, so a tap on
 * its ✓ only queues `{ taskId, dateISO, slotIndex }` in the shared App Group
 * (and hides the row in the widget at once). The app drains that queue the
 * next time it runs and applies each tap here.
 *
 * A tap only ever completes: if the task was already done or marked missed
 * in the app since, nothing changes, so a stale tap can never un-tick a task.
 * A tap from a day that has since rolled over lands in that day's history, in
 * place of the miss the rollover recorded for it. A planned run's row carries
 * its session id as `taskId`, and a tap marks that run done.
 *
 * Pure and React-free so it can be unit-tested directly.
 */

import type { DayKey, Schedule, Task } from "./scheduleTypes";
import { localISODate } from "./dateUtils";
import { getSlots } from "./taskMutations";
import { completionForDate, getTaskCheckableItems, getTaskSubtaskSummary, isTaskResolved, isTrackedTask, toggleSlotCompleteForDate } from "./taskCompletion";
import { toggleSlotOn, toggleTaskOn } from "./taskActions";
import { markMissedDone } from "./missedRecovery";
import { markSessionDone } from "./sessions";

export interface WidgetCompletion {
  /** A task's id, or a session's for a planned run. */
  taskId: string;
  /** The date the widget showed the task on. */
  dateISO: string;
  /** Set when the task is split into blocks: the block the widget showed. */
  slotIndex?: number;
}

const JS_DAY_KEYS: DayKey[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function dayKeyForISO(iso: string): DayKey {
  return JS_DAY_KEYS[new Date(`${iso}T00:00:00`).getDay()];
}

/** Parse the queue the widget wrote; anything malformed is dropped, not thrown. */
export function parseWidgetCompletions(json: string | null | undefined): WidgetCompletion[] {
  if (!json) return [];
  try {
    const raw: unknown = JSON.parse(json);
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((entry): WidgetCompletion[] => {
      if (!entry || typeof entry !== "object") return [];
      const { taskId, dateISO, slotIndex } = entry as Record<string, unknown>;
      if (typeof taskId !== "string" || typeof dateISO !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return [];
      return [{ taskId, dateISO, ...(typeof slotIndex === "number" && Number.isInteger(slotIndex) ? { slotIndex } : {}) }];
    });
  } catch {
    return [];
  }
}

export function applyWidgetCompletion(schedule: Schedule, tap: WidgetCompletion, todayISO: string): Schedule {
  // Today's widget never shows a day that hasn't started.
  if (tap.dateISO > todayISO) return schedule;
  // Only while it's still planned for the day the widget showed.
  const session = schedule.sessions?.find((s) => s.id === tap.taskId);
  if (session) {
    if (session.status !== "planned" || session.dateISO !== tap.dateISO) return schedule;
    return markSessionDone(schedule, session.id, new Date().toISOString());
  }
  const day = dayKeyForISO(tap.dateISO);
  const task = schedule.activities[day]?.find((t) => t.id === tap.taskId);
  if (!task || !isTrackedTask(task)) return schedule;
  const slotCount = getSlots(task).length;
  const slot = tap.slotIndex !== undefined && tap.slotIndex >= 0 && tap.slotIndex < slotCount && slotCount > 1 ? tap.slotIndex : undefined;

  if (tap.dateISO === todayISO) {
    if (slot !== undefined) {
      const settled = new Set([...(task.completedSlotIndices ?? []), ...(task.missedSlotIndices ?? [])]);
      return settled.has(slot) ? schedule : toggleSlotOn(day, task.id, slot)(schedule);
    }
    const plan = task.planId ? schedule.plans.find((p) => p.id === task.planId) ?? null : null;
    if (isTaskResolved(task, getTaskSubtaskSummary(task, plan).totalCount)) return schedule;
    return toggleTaskOn(day, task.id, getTaskCheckableItems(task, plan).map((item) => item.id))(schedule);
  }

  // A day that's over: write it into that day's history.
  const onDate = completionForDate(task, tap.dateISO);
  if (onDate.completed) return schedule;
  if (slot === undefined) return markMissedDone(schedule, task, tap.dateISO);
  if (onDate.completedSlotIndices.includes(slot)) return schedule;
  const onTapDate = (completedAt: string) => localISODate(new Date(completedAt)) === tap.dateISO;
  const cleared: Task = {
    ...task,
    // The rollover's miss for this block goes; the block is done instead.
    completionHistory: (task.completionHistory ?? []).filter(
      (e) => !(e.completionType === "missed" && e.slotIndex === slot && onTapDate(e.completedAt)),
    ),
  };
  const updated: Task = { ...cleared, ...toggleSlotCompleteForDate(cleared, slot, slotCount, tap.dateISO) };
  return {
    ...schedule,
    activities: { ...schedule.activities, [day]: schedule.activities[day].map((t) => (t.id === task.id ? updated : t)) },
  };
}

/** Apply every queued tap, oldest first. */
export function applyWidgetCompletions(schedule: Schedule, taps: WidgetCompletion[], todayISO: string): Schedule {
  return taps.reduce((next, tap) => applyWidgetCompletion(next, tap, todayISO), schedule);
}
