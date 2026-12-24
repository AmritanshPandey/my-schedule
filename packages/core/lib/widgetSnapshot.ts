/**
 * What the iOS home-screen and Lock Screen widget shows, worked out here and
 * handed to the widget as JSON (docs/superpowers/specs/2026-11-08-ios-widget-design.md).
 *
 * The widget runs in its own process and can't run this code, so it only
 * draws: every rule lives here, and it is the Overview's own rule, save one that
 * needs the clock: when an any-time task fills a gap (anytimeGoesFirst), which
 * Provider.swift repeats. The counts are selectNextUp's counts, so the widget and
 * the app can never disagree about what's next.
 *
 * Today and tomorrow are both included, so the widget turns the day at
 * midnight without the app being opened. Times are plain minutes after
 * midnight; the widget decides "Now · ends 7:45" against its own clock.
 *
 * Pure and React-free so it can be unit-tested directly.
 */

import type { DayKey, Plan, Schedule, Session, Task } from "./scheduleTypes";
import { addDaysToISO } from "./dateUtils";
import { parseTimeToMinutes } from "./timeUtils";
import { getSlots } from "./taskMutations";
import { categoryHex } from "./colorSystem";
import { getTaskSubtaskSummary, isTaskCompleted, isTaskResolved } from "./taskCompletion";
import { selectTodayTasks } from "./todayTasks";
import { sessionsForDate } from "./sessions";
import { calculateExecutionStreak } from "./consistency/calculateExecutionStreak";

export const WIDGET_SNAPSHOT_VERSION = 1;

/** Next up plus the ones after it: all a medium widget has room for. */
export const WIDGET_MAX_ITEMS = 4;

/** How much of the day the mini timeline gets; the widget windows it. */
export const WIDGET_MAX_AGENDA = 12;

export interface WidgetItem {
  /** The task's id, or the session's for a planned run. The app looks up both
   *  when the widget sends it back (a Done tap or the deep link). */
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

/** One stop on the medium widget's mini timeline: every task and run of the day,
 *  done or not, so the widget reads like the Today tab in miniature. */
export interface WidgetAgendaItem extends WidgetItem {
  status: "open" | "done" | "missed";
}

export interface WidgetDay {
  dateISO: string;
  state: "task" | "day-done" | "empty";
  done: number;
  total: number;
  /** Open tasks and runs, timed ones first. The widget moves the first any-time
   *  one to the front while the next timed one is far off (anytimeGoesFirst). */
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
  // An any-time task stores the waking day's bounds: a placeholder, not a time.
  const start = task.allDay ? null : parseTimeToMinutes(slot.startTime);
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

/** A planned run, with the app's own neutral run icon. No time = any time that day. */
function sessionItem(session: Session, plan: Plan | null, dateISO: string): WidgetItem {
  const start = session.startTime ? parseTimeToMinutes(session.startTime) : null;
  return {
    id: session.id,
    dateISO,
    title: session.title,
    ...(plan ? { planTitle: plan.title } : {}),
    ...(start !== null ? { startMinutes: start } : {}),
    ...(start !== null && session.estimatedMinutes ? { endMinutes: Math.min(start + session.estimatedMinutes, 24 * 60 - 1) } : {}),
    icon: "run",
  };
}

/** The first few open items. A day full of timed work still sends one any-time
 *  item, so the widget can offer it while the next timed one is far off. */
function widgetItems(open: WidgetItem[]): WidgetItem[] {
  const first = open.slice(0, WIDGET_MAX_ITEMS);
  const anytime = open.find((item) => item.startMinutes === undefined);
  if (!anytime || first.includes(anytime)) return first;
  return [...first.slice(0, -1), anytime];
}

export function selectWidgetDay(schedule: Schedule, dateISO: string): WidgetDay {
  const today = selectTodayTasks(schedule, dateISO, dayKeyForISO(dateISO));
  const { tasks } = today;
  // Runs sit alongside tasks, as in selectNextUp; a skipped one is off the list.
  const sessions = sessionsForDate(schedule, dateISO).filter((s) => s.status !== "skipped");
  const done = today.done + sessions.filter((s) => s.status === "done").length;
  const total = today.total + sessions.length;
  if (total === 0) return { dateISO, state: "empty", done: 0, total: 0, items: [] };

  const plansById = new Map(schedule.plans.map((plan) => [plan.id, plan]));
  const planFor = (task: Task) => (task.planId ? plansById.get(task.planId) ?? null : null);
  // Missed counts as resolved: it belongs to Needs attention, not to "next".
  const resolved = (task: Task) => isTaskResolved(task, getTaskSubtaskSummary(task, planFor(task)).totalCount);
  const completed = (task: Task) => isTaskCompleted(task, getTaskSubtaskSummary(task, planFor(task)).totalCount);

  const statusOf = (task: Task, slot: { index?: number }): WidgetAgendaItem["status"] => {
    if (slot.index !== undefined) {
      if ((task.completedSlotIndices ?? []).includes(slot.index)) return "done";
      if ((task.missedSlotIndices ?? []).includes(slot.index)) return "missed";
    }
    return task.missed ? "missed" : completed(task) ? "done" : "open";
  };

  // Every block of every task, then the runs, in time order: a split task's
  // blocks each get a row, so ticking the morning block leaves the afternoon
  // one next. The sort is stable, so a task goes before a run at the same time.
  const rows = [
    ...tasks.flatMap((task) =>
      slotRows(task).map((slot) => {
        const status = statusOf(task, slot);
        return { item: toItem(task, planFor(task), dateISO, schedule, slot), status, open: status === "open" && !resolved(task) };
      }),
    ),
    ...sessions.map((session) => {
      const open = session.status === "planned";
      return { item: sessionItem(session, plansById.get(session.planId) ?? null, dateISO), status: open ? ("open" as const) : ("done" as const), open };
    }),
  ].sort((a, b) => (a.item.startMinutes ?? 24 * 60) - (b.item.startMinutes ?? 24 * 60));

  const agenda = rows.slice(0, WIDGET_MAX_AGENDA).map(({ item, status }): WidgetAgendaItem => ({ ...item, status }));
  const open = rows.filter((row) => row.open);
  if (open.length === 0) return { dateISO, state: "day-done", done, total, items: [], agenda };

  return {
    dateISO,
    state: "task",
    done,
    total,
    items: widgetItems(open.map((row) => row.item)),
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
