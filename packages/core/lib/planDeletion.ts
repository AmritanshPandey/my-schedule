import { addDaysToISO } from "./dateUtils";
import { routineIdForPlan } from "./goalTargetMigration";
import { isPlanRunning } from "./planLifecycle";
import { expectedUntil, taskHistory } from "./routines";
import { DAYS } from "./scheduleConstants";
import type { DayActivities, Schedule, Task } from "./scheduleTypes";
import { deletePlanSessions } from "./sessions";
import { deleteTrackers } from "./trackerMutations";

/**
 * Delete a plan with everything that is its own: tasks, trackers, entries,
 * sessions and milestones.
 *
 * The routine its repeating tasks were moved to (lib/goalTargetMigration.ts) is
 * not the plan's to delete, so it stays with its tasks. A paused or completed
 * plan was holding those tasks back; with the plan gone nothing would, so each
 * ends on the last day it was expected, and the pause doesn't turn into missed
 * days. That is yesterday at the latest, and yesterday when no day was ever
 * recorded. Their history stays.
 */
export function deletePlan(schedule: Schedule, planId: string, todayISO: string): Schedule {
  const held = !isPlanRunning(schedule.plans.find((p) => p.id === planId));
  const yesterday = addDaysToISO(todayISO, -1);
  const routineId = routineIdForPlan(planId);
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const end = (task: Task): Task => {
    if (!held || task.planId !== "" || task.routineId !== routineId) return task;
    const last = expectedUntil(task, taskHistory(schedule, task.id), plansById, todayISO) || yesterday;
    const until = last < yesterday ? last : yesterday;
    return task.activeUntil && task.activeUntil <= until ? task : { ...task, activeUntil: until };
  };

  const rest = deleteTrackers(
    deletePlanSessions(schedule, planId),
    schedule.progressTrackers.filter((t) => t.planId === planId).map((t) => t.id),
  );
  return {
    ...rest,
    plans: rest.plans.filter((p) => p.id !== planId),
    activities: Object.fromEntries(
      DAYS.map((day) => [day, rest.activities[day].filter((t) => t.planId !== planId).map(end)]),
    ) as DayActivities,
    metricEntries: rest.metricEntries.filter((e) => e.planId !== planId),
    milestones: rest.milestones.filter((m) => m.planId !== planId),
  };
}

/**
 * The confirmation's words for a plan whose routine stays behind, or null when
 * everything on the plan goes and the usual words are right.
 */
export function keptRoutineDeletionCopy(schedule: Schedule, planId: string): string | null {
  const routine = schedule.routines.find((r) => r.id === routineIdForPlan(planId) && !r.archived);
  if (!routine || !DAYS.some((day) => schedule.activities[day].some((t) => t.routineId === routine.id && !t.planId))) return null;

  const gone = "The plan, its trackers, entries, and any other tasks will be deleted.";
  return isPlanRunning(schedule.plans.find((p) => p.id === planId))
    ? `${gone} The "${routine.title}" routine and its tasks stay.`
    : `${gone} The "${routine.title}" routine keeps its history, but this plan's tasks in it won't be due.`;
}
