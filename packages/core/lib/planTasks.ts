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
import { isListedPlan, listedPlans } from "./goalTarget";
import { planIdOfRoutine, routineIdForPlan } from "./goalTargetMigration";
import { isPlanRunning } from "./planLifecycle";
import { DAYS } from "./scheduleConstants";
import type { Plan, Routine, Schedule, Task } from "./scheduleTypes";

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

/** The goal a task works toward: its plan's, or its routine's when no listed plan is behind it. */
export function goalIdOfTask(
  task: Membership,
  plansById: ReadonlyMap<string, Plan>,
  routinesById: ReadonlyMap<string, Routine>,
): string | undefined {
  const plan = planOfTask(task, plansById);
  if (plan && isListedPlan(plan)) return plan.goalId;
  return routinesById.get(task.routineId ?? "")?.goalId ?? plan?.goalId;
}

/**
 * The routines with no listed plan behind them: one a plan was converted to, or
 * one made as a routine. A kept plan's routine is left out, since the plan
 * itself is listed. So is one with nothing left to do. `listed` is the plans the
 * caller shows, when it shows fewer.
 */
export function standaloneRoutines(
  schedule: Pick<Schedule, "plans" | "activities"> & Partial<Pick<Schedule, "routines">>,
  todayISO: string,
  listed: readonly Plan[] = listedPlans(schedule.plans),
): Routine[] {
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const live = new Set<string>();
  for (const day of DAYS) {
    for (const task of schedule.activities[day] ?? []) {
      if (!task.routineId || task.planId) continue;
      if (task.activeUntil && task.activeUntil < todayISO) continue;
      const plan = planOfTask(task, plansById);
      if (!plan || !listed.includes(plan)) live.add(task.routineId);
    }
  }
  return (schedule.routines ?? []).filter((r) => !r.archived && live.has(r.id));
}

/** The standalone routines working toward a goal. */
export function routinesForGoal(schedule: Schedule, goalId: string, todayISO: string): Routine[] {
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const routines = standaloneRoutines(schedule, todayISO);
  const routinesById = new Map(routines.map((r) => [r.id, r]));
  return routines.filter((r) => goalIdOfTask({ planId: "", routineId: r.id }, plansById, routinesById) === goalId);
}

/**
 * The plan a task made from a note joins: the one asked for, else the plan of
 * the first task linked to the note, else the first plan. Only listed plans: a
 * converted one takes no new tasks. Null when there is none.
 */
export function planForNoteTask(schedule: Schedule, linkedTaskIds: readonly string[], planId?: string): Plan | null {
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const tasks = DAYS.flatMap((day) => schedule.activities[day] ?? []);
  const linked = linkedTaskIds
    .map((id) => tasks.find((t) => t.id === id))
    .map((t) => (t ? planOfTask(t, plansById)?.id : undefined))
    .find(Boolean);
  const listed = listedPlans(schedule.plans);
  return listed.find((p) => p.id === (planId ?? linked)) ?? listed[0] ?? null;
}
