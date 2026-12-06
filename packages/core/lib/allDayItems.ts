import type { Plan, Task, TaskCategory } from "./scheduleTypes";
import { getTaskSubtaskSummary, resolveTaskState, type TaskState } from "./taskCompletion";
import { taskIdentity } from "./taskIdentity";

/** An all-day task as the day's strip draws it. */
export interface AllDayItem {
  task: Task;
  category: TaskCategory | null;
  state: TaskState;
}

/**
 * Splits a day's tasks: all-day ones leave the hours/rows for the strip above
 * them, so each surface lists `timed` and hands `allDay` to its strip.
 */
export function splitAllDay(
  tasks: readonly Task[],
  plansById: ReadonlyMap<string, Plan>,
  categoryMap: ReadonlyMap<string, TaskCategory>,
): { allDay: AllDayItem[]; timed: Task[] } {
  const allDay: AllDayItem[] = [];
  const timed: Task[] = [];
  for (const task of tasks) {
    if (!task.allDay) {
      timed.push(task);
      continue;
    }
    const plan = task.planId ? plansById.get(task.planId) ?? null : null;
    allDay.push({
      task,
      category: taskIdentity(task, categoryMap).category,
      state: resolveTaskState(task, getTaskSubtaskSummary(task, plan).totalCount),
    });
  }
  return { allDay, timed };
}
