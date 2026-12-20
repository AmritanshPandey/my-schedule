import type { DayActivities, Plan, Task } from "./scheduleTypes";

/**
 * The end of a task no day was ever recorded for (planDeletion.ts): before any
 * day a screen can show, so none of them counts as scheduled and no list offers
 * the task. Never a date to show.
 */
export const NEVER_EXPECTED = "1970-01-01";

type TaskWindow = Pick<Task, "activeFrom" | "activeUntil">;

function laterDate(first?: string, second?: string): string | undefined {
  if (!first) return second;
  if (!second) return first;
  return first > second ? first : second;
}

function earlierDate(first?: string, second?: string): string | undefined {
  if (!first) return second;
  if (!second) return first;
  return first < second ? first : second;
}

export function constrainTaskToPlanWindow<T extends TaskWindow>(
  task: T,
  plan: Pick<Plan, "startDate" | "endDate">
): T {
  return {
    ...task,
    activeFrom: laterDate(task.activeFrom, plan.startDate),
    activeUntil: earlierDate(task.activeUntil, plan.endDate),
  };
}

/**
 * Every task on the plan, kept inside its dates. Only tasks that name the plan:
 * the ones in its routine repeat without an end, so its dates don't bound them.
 *
 * `previousEnd` is the plan's end date until now. When the end moves later, a
 * task that stopped on exactly that day stopped because the plan did, so it
 * follows. A task with any other end keeps it, and starts never move earlier.
 */
export function setPlanWindow(
  activities: DayActivities,
  planId: string,
  plan: Pick<Plan, "startDate" | "endDate">,
  previousEnd: string | undefined,
): DayActivities {
  const { endDate } = plan;
  const later = !!endDate && !!previousEnd && endDate > previousEnd;
  return Object.fromEntries(
    Object.entries(activities).map(([day, tasks]) => [
      day,
      tasks.map((task) => {
        if (task.planId !== planId) return task;
        const follows = later && task.activeUntil === previousEnd;
        return constrainTaskToPlanWindow(follows ? { ...task, activeUntil: endDate } : task, plan);
      }),
    ]),
  ) as DayActivities;
}
