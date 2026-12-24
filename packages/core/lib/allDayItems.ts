import type { Plan, Routine, Task, TaskCategory } from "./scheduleTypes";
import { getTaskCheckableItems, getTaskSubtaskSummary, isTrackedTask, resolveTaskState, type TaskState } from "./taskCompletion";
import { taskIdentity } from "./taskIdentity";
import { loggedOn } from "./routines";

/** How much of a counted task (water, pages, minutes) is logged on the day. */
export interface AllDayAmount {
  logged: number;
  /** Null when the task counts without a target. */
  target: number | null;
  unit: string;
}

/** An all-day task as the day's strip draws it. */
export interface AllDayItem {
  task: Task;
  category: TaskCategory | null;
  state: TaskState;
  /** Set for a task with an amount, when the caller passed the day's date. */
  amount?: AllDayAmount;
  /** Subtask ids, for the shell's mark-done handler. */
  checkableIds?: string[];
  /** Steps done so far, when the task has any. */
  steps?: { done: number; total: number };
}

/** One routine's any-time items, or the loose ones (`routineId: null`). */
export interface AllDayGroup {
  routineId: string | null;
  /** The routine's name; null for everything else. */
  title: string | null;
  items: AllDayItem[];
}


/**
 * Splits a day's tasks: all-day ones leave the hours/rows for the strip above
 * them, so each surface lists `timed` and hands `allDay` to its strip. With
 * `dateISO`, counted tasks also carry what's logged that day.
 */
export function splitAllDay(
  tasks: readonly Task[],
  plansById: ReadonlyMap<string, Plan>,
  categoryMap: ReadonlyMap<string, TaskCategory>,
  dateISO?: string,
): { allDay: AllDayItem[]; timed: Task[] } {
  const allDay: AllDayItem[] = [];
  const timed: Task[] = [];
  for (const task of tasks) {
    if (!task.allDay) {
      timed.push(task);
      continue;
    }
    const plan = task.planId ? plansById.get(task.planId) ?? null : null;
    const summary = getTaskSubtaskSummary(task, plan);
    const item: AllDayItem = {
      task,
      category: taskIdentity(task, categoryMap).category,
      state: resolveTaskState(task, summary.totalCount),
      checkableIds: getTaskCheckableItems(task, plan).map((step) => step.id),
      ...(summary.hasItems ? { steps: { done: summary.completedCount, total: summary.totalCount } } : {}),
    };
    if (task.amount && dateISO) {
      item.amount = {
        logged: loggedOn(task.completionHistory ?? [], dateISO),
        target: typeof task.amount.target === "number" ? task.amount.target : null,
        unit: task.amount.unit ?? "",
      };
    }
    allDay.push(item);
  }
  return { allDay, timed };
}

/**
 * The strip's sections: each live routine's items under its name, in the
 * routines' own order, then everything else. A routine that is archived or
 * gone reads as loose, so its task never vanishes from the day, and so does
 * a one-task routine named like its task (its heading would only repeat it).
 */
export function groupAllDay(items: readonly AllDayItem[], routines: readonly Routine[]): AllDayGroup[] {
  const live = routines
    .filter((r) => !r.archived)
    .slice()
    .sort((a, b) => (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title));
  const byRoutine = new Map<string, AllDayItem[]>();
  const loose: AllDayItem[] = [];
  const liveIds = new Set(live.map((r) => r.id));
  for (const item of items) {
    const id = item.task.routineId;
    if (id && liveIds.has(id)) {
      const list = byRoutine.get(id);
      if (list) list.push(item);
      else byRoutine.set(id, [item]);
    } else {
      loose.push(item);
    }
  }
  const groups: AllDayGroup[] = [];
  const solo: AllDayItem[] = [];
  for (const r of live) {
    const list = byRoutine.get(r.id);
    if (!list) continue;
    // A one-task routine shares its task's name: a heading would only repeat
    // the chip, so it sits with the loose items instead.
    if (list.length === 1 && list[0].task.title === r.title) solo.push(list[0]);
    else groups.push({ routineId: r.id, title: r.title, items: list });
  }
  const rest = [...solo, ...loose];
  if (rest.length > 0) groups.push({ routineId: null, title: null, items: rest });
  return groups;
}

export interface AnytimeRow {
  item: AllDayItem;
  /** The routine it belongs to, unless that would only repeat its own name. */
  routineTitle: string | null;
}

export interface AnytimeList {
  rows: AnytimeRow[];
  /** Finished ones, folded behind "N done". */
  folded: AnytimeRow[];
  done: number;
  total: number;
}

/**
 * The Any time list on Today: loose tasks first, then each routine's together.
 * Held time is listed but never counted. With `fold`, finished ones leave the
 * rows; a day that's over keeps them in place (`fold` false).
 */
export function anytimeList(items: readonly AllDayItem[], routines: readonly Routine[], fold: boolean): AnytimeList {
  const groups = groupAllDay(items, routines);
  const all = [...groups.filter((g) => g.routineId === null), ...groups.filter((g) => g.routineId !== null)].flatMap((g) =>
    g.items.map((item): AnytimeRow => ({ item, routineTitle: g.title === item.task.title ? null : g.title })),
  );
  const isDone = (row: AnytimeRow) => row.item.state === "completed";
  return {
    rows: fold ? all.filter((row) => !isDone(row)) : all,
    folded: fold ? all.filter(isDone) : [],
    done: all.filter(isDone).length,
    total: all.filter((row) => isTrackedTask(row.item.task)).length,
  };
}

function formatNumber(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** "750 of 2000 ml", "0.5 of 2 L", or "12 pages" when there's no target. */
export function formatAmountProgress(amount: AllDayAmount): string {
  const figures = amount.target === null ? formatNumber(amount.logged) : `${formatNumber(amount.logged)} of ${formatNumber(amount.target)}`;
  return amount.unit ? `${figures} ${amount.unit}` : figures;
}
