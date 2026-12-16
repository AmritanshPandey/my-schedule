/**
 * Which plan a task belongs to.
 *
 * A plan's repeating tasks may live in the routine it was converted into
 * (goalTargetMigration.ts): they name that routine and no plan. They are still
 * the plan's work, so every figure computed for a plan, and every "is this
 * expected" check, asks here instead of comparing `task.planId`.
 *
 * `task.planId` itself still answers "whose label and steps does this show":
 * a task in a routine carries its own steps, and is labelled by its routine.
 */
import { planIdOfRoutine, routineIdForPlan } from "./goalTargetMigration";
import { isPlanRunning } from "./planLifecycle";
import type { Plan, Routine, Task } from "./scheduleTypes";

type Membership = Pick<Task, "planId" | "routineId">;

/** Whether the task is the plan's: on it, or in the routine it was converted into. */
export function isPlanTask(task: Membership, planId: string): boolean {
  return task.planId === planId || (!!task.routineId && task.routineId === routineIdForPlan(planId));
}

/** The plan a task answers to, or undefined for a task that answers to none. */
export function planOfTask(task: Membership, plansById: ReadonlyMap<string, Plan>): Plan | undefined {
  return plansById.get(task.planId || planIdOfRoutine(task.routineId) || "");
}

/**
 * Whether a task is expected at all: false while the plan it answers to is
 * paused or completed. A task that answers to no plan always is.
 */
export function isTaskRunning(task: Membership, plansById: ReadonlyMap<string, Plan>): boolean {
  return isPlanRunning(planOfTask(task, plansById));
}

/** The goal a task works toward: its plan's, else its routine's. */
export function goalIdOfTask(
  task: Membership,
  plansById: ReadonlyMap<string, Plan>,
  routinesById: ReadonlyMap<string, Routine>,
): string | undefined {
  const plan = planOfTask(task, plansById);
  return plan ? plan.goalId : routinesById.get(task.routineId ?? "")?.goalId;
}
