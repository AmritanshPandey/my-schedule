import type { Plan, Routine, Task, TaskCategory } from "./scheduleTypes";
import { getTaskSubtaskSummary, resolveTaskState, type TaskState } from "./taskCompletion";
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
    const item: AllDayItem = {
      task,
      category: taskIdentity(task, categoryMap).category,
      state: resolveTaskState(task, getTaskSubtaskSummary(task, plan).totalCount),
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

function formatNumber(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/** "750/2000 ml", "0.5/2 L", or "12 pages" when there's no target. */
export function formatAmountProgress(amount: AllDayAmount): string {
  const figures = amount.target === null ? formatNumber(amount.logged) : `${formatNumber(amount.logged)}/${formatNumber(amount.target)}`;
  return amount.unit ? `${figures} ${amount.unit}` : figures;
}
