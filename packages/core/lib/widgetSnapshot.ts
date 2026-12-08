/**
 * What the iOS home-screen and Lock Screen widget shows, worked out here and
 * handed to the widget as JSON (docs/superpowers/specs/2026-11-08-ios-widget-design.md).
 *
 * The widget runs in its own process and can't run this code, so it only
 * draws: every rule lives here, and it is the Overview's own rule. The first
 * item is selectNextUp's task, the counts are its counts, so the widget and
 * the app can never disagree about what's next.
 *
 * Today and tomorrow are both included, so the widget turns the day at
 * midnight without the app being opened. Times are plain minutes after
 * midnight; the widget decides "Now · ends 7:45" against its own clock.
 *
 * Pure and React-free so it can be unit-tested directly.
 */

import type { DayKey, Plan, Schedule, Task } from "./scheduleTypes";
import { addDaysToISO } from "./dateUtils";
import { parseTimeToMinutes } from "./timeUtils";
import { getSlots } from "./taskMutations";
import { categoryHex } from "./colorSystem";
import { getTaskSubtaskSummary, isTaskCompleted, isTaskResolved } from "./taskCompletion";
import { selectTodayTasks } from "./todayTasks";
import { calculateExecutionStreak } from "./consistency/calculateExecutionStreak";

export const WIDGET_SNAPSHOT_VERSION = 1;

/** Next up plus the ones after it: all a medium widget has room for. */
export const WIDGET_MAX_ITEMS = 4;

/** How much of the day the mini timeline gets; the widget windows it. */
export const WIDGET_MAX_AGENDA = 12;

export interface WidgetItem {
  id: string;
  /** The date this occurrence is on, for the deep link. */
  dateISO: string;
  title: string;
  planTitle?: string;
  /** Minutes after midnight of the open slot; absent for an anytime task. */
  startMinutes?: number;
  endMinutes?: number;
  /** The category's accent token ("emerald"), when the task has one. */
  accent?: string;
  /** The category's colour as the app draws it (colorSystem categoryHex). */
  accentHex?: string;
  /** The category's icon key (SectionIcons registry: "run", "code", …). */
  icon?: string;
  /** For a task split into blocks: which block this is, so the widget's
   *  Done ticks that block, not the whole task. */
  slotIndex?: number;
}

/** One stop on the medium widget's mini timeline: every task of the day,
 *  done or not, so the widget reads like the Today tab in miniature. */
export interface WidgetAgendaItem extends WidgetItem {
  status: "open" | "done" | "missed";
}

export interface WidgetDay {
  dateISO: string;
  state: "task" | "day-done" | "empty";
  done: number;
  total: number;
  /** Open tasks in Today's order; the first is Next up. */
  items: WidgetItem[];
  /** The whole day in time order (open, done and missed), for the mini
   *  timeline. Absent on an empty day. Older widgets ignore it. */
  agenda?: WidgetAgendaItem[];
}

export interface WidgetSnapshot {
  version: typeof WIDGET_SNAPSHOT_VERSION;
  generatedAt: string;
  /** Consecutive active days up to today, as the Overview shows it. */
  streak: number;
  /** Today, then tomorrow. */
  days: WidgetDay[];
}

const JS_DAY_KEYS: DayKey[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function dayKeyForISO(iso: string): DayKey {
  return JS_DAY_KEYS[new Date(`${iso}T00:00:00`).getDay()];
}

/** The rows a task makes: one per block for a task split into blocks (as
 *  the Today tab draws it), else one. `index` is set only when split. */
function slotRows(task: Task): { startTime: string; endTime: string; index?: number }[] {
  const slots = getSlots(task);
  if (slots.length <= 1) return [{ startTime: task.startTime, endTime: task.endTime }];
  return slots.map((slot, index) => ({ ...slot, index }));
}

function toItem(task: Task, plan: Plan | null, dateISO: string, schedule: Schedule, slot: { startTime: string; endTime: string; index?: number }): WidgetItem {
  const start = parseTimeToMinutes(slot.startTime);
  const end = parseTimeToMinutes(slot.endTime);
  const category = task.categoryId ? schedule.categories.find((c) => c.id === task.categoryId) : undefined;
  return {
    id: task.id,
    dateISO,
    title: task.title,
    ...(plan ? { planTitle: plan.title } : {}),
    ...(start !== null ? { startMinutes: start } : {}),
    ...(start !== null && end !== null ? { endMinutes: end } : {}),
    ...(category ? { accent: category.color, accentHex: categoryHex(category.color), icon: category.icon } : {}),
    ...(slot.index !== undefined ? { slotIndex: slot.index } : {}),
  };
}

export function selectWidgetDay(schedule: Schedule, dateISO: string): WidgetDay {
  const { tasks, done, total } = selectTodayTasks(schedule, dateISO, dayKeyForISO(dateISO));
  if (total === 0) return { dateISO, state: "empty", done: 0, total: 0, items: [] };

  const plansById = new Map(schedule.plans.map((plan) => [plan.id, plan]));
  const planFor = (task: Task) => (task.planId ? plansById.get(task.planId) ?? null : null);
  // Missed counts as resolved: it belongs to Needs attention, not to "next".
  const resolved = (task: Task) => isTaskResolved(task, getTaskSubtaskSummary(task, planFor(task)).totalCount);
  const completed = (task: Task) => isTaskCompleted(task, getTaskSubtaskSummary(task, planFor(task)).totalCount);

  // Every block of every task, in time order: a split task's blocks each get
  // a row, so ticking the morning block leaves the afternoon one next.
  const rows = tasks
    .flatMap((task) => slotRows(task).map((slot) => ({ task, slot })))
    .sort((a, b) => (parseTimeToMinutes(a.slot.startTime) ?? 24 * 60) - (parseTimeToMinutes(b.slot.startTime) ?? 24 * 60));
  const statusOf = ({ task, slot }: (typeof rows)[number]): WidgetAgendaItem["status"] => {
    if (slot.index !== undefined) {
      if ((task.completedSlotIndices ?? []).includes(slot.index)) return "done";
      if ((task.missedSlotIndices ?? []).includes(slot.index)) return "missed";
    }
    return task.missed ? "missed" : completed(task) ? "done" : "open";
  };

  const agenda = rows.slice(0, WIDGET_MAX_AGENDA).map((row): WidgetAgendaItem => ({
    ...toItem(row.task, planFor(row.task), dateISO, schedule, row.slot),
    status: statusOf(row),
  }));
  const open = rows.filter((row) => !resolved(row.task) && statusOf(row) === "open");
  if (open.length === 0) return { dateISO, state: "day-done", done, total, items: [], agenda };

  return {
    dateISO,
    state: "task",
    done,
    total,
    items: open.slice(0, WIDGET_MAX_ITEMS).map((row) => toItem(row.task, planFor(row.task), dateISO, schedule, row.slot)),
    agenda,
  };
}

export function selectWidgetSnapshot(schedule: Schedule, todayISO: string, now: Date = new Date()): WidgetSnapshot {
  return {
    version: WIDGET_SNAPSHOT_VERSION,
    generatedAt: now.toISOString(),
    streak: calculateExecutionStreak(schedule, todayISO).streak,
    days: [selectWidgetDay(schedule, todayISO), selectWidgetDay(schedule, addDaysToISO(todayISO, 1))],
  };
}
