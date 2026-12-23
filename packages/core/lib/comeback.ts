/**
 * Coming back after days away.
 *
 * Every day away adds its own missed rows to Needs attention, so the longer the
 * gap, the longer the list that greets you. Past a point that is a reason to
 * close the app again. When nothing was done for the last two days and misses
 * piled up over at least two, the Overview folds them into one choice: start
 * from today, or go through them.
 *
 * Starting from today only hides the misses (missedRecovery.ts). They stay in
 * the record, so consistency and pace still count them.
 *
 * Pure and React-free.
 */

import type { Schedule } from "./scheduleTypes";
import type { NeedsAttention } from "./needsAttention";
import { buildActiveDates } from "./consistency/calculateExecutionStreak";
import { addDaysToISO } from "./dateUtils";
import { acknowledgeMiss } from "./missedRecovery";

/** Fewer than this is a list short enough to just read. */
export const COMEBACK_MIN_MISSED = 2;

export interface Comeback {
  /** Missed tasks waiting in Needs attention. */
  missedCount: number;
}

export function selectComeback(schedule: Schedule, attention: NeedsAttention, todayISO: string): Comeback | null {
  const { missedTasks } = attention;
  if (missedTasks.length < COMEBACK_MIN_MISSED) return null;
  if (new Set(missedTasks.map((m) => m.dateISO)).size < 2) return null;
  const active = buildActiveDates(schedule);
  if (active.has(addDaysToISO(todayISO, -1)) || active.has(addDaysToISO(todayISO, -2))) return null;
  return { missedCount: missedTasks.length };
}

/** Needs attention with the missed tasks taken out, while the comeback card speaks for them. */
export function withoutMissedTasks(attention: NeedsAttention): NeedsAttention {
  return { ...attention, missedTasks: [], total: attention.total - attention.missedTasks.length };
}

/** Hide every missed task the card stood for. Nothing leaves the history. */
export function startFromToday(schedule: Schedule, attention: NeedsAttention): Schedule {
  return attention.missedTasks.reduce((next, m) => acknowledgeMiss(next, m.task.id, m.dateISO), schedule);
}

export function comebackLine({ missedCount }: Comeback): string {
  return `${missedCount} tasks slipped while you were away. They stay in your history.`;
}
