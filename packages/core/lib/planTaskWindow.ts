import type { DayActivities, Plan, Task } from "./scheduleTypes";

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
 */
export function setPlanWindow(
  activities: DayActivities,
  planId: string,
  plan: Pick<Plan, "startDate" | "endDate">,
): DayActivities {
  return Object.fromEntries(
    Object.entries(activities).map(([day, tasks]) => [
      day,
      tasks.map((task) => (task.planId === planId ? constrainTaskToPlanWindow(task, plan) : task)),
    ]),
  ) as DayActivities;
}
