import { localISODate } from "./dateUtils";
import { routineIdForPlan } from "./goalTargetMigration";
import { isPlanRunning } from "./planLifecycle";
import { expectedUntil, taskHistory } from "./routines";
import { DAYS, dayKeyOfISO, type DayKey } from "./scheduleConstants";
import type { DayActivities, Schedule, Task } from "./scheduleTypes";
import { deletePlanSessions } from "./sessions";
import { deleteTrackers } from "./trackerMutations";

/**
 * The end of a task no day was ever recorded for: before any day a screen can
 * show, so none of them counts as scheduled and no list offers the task.
 */
const NEVER_EXPECTED = "1970-01-01";

/** The task ending on a day, or on its own end when that is earlier. */
function endBy(task: Task, dateISO: string): Task {
  return task.activeUntil && task.activeUntil <= dateISO ? task : { ...task, activeUntil: dateISO };
}

/**
 * Delete a plan with everything that is its own: tasks, trackers, entries,
 * sessions and milestones.
 *
 * The routine its repeating tasks were moved to (lib/goalTargetMigration.ts) is
 * not the plan's to delete, so it stays with its tasks. A paused or completed
 * plan was holding those tasks back; with the plan gone nothing would, so each
 * ends on the last day it was expected, and the pause doesn't turn into missed
 * days. That is today when it was done today. Their history stays.
 */
export function deletePlan(schedule: Schedule, planId: string, todayISO: string): Schedule {
  const held = !isPlanRunning(schedule.plans.find((p) => p.id === planId));
  const routineId = routineIdForPlan(planId);
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const end = (task: Task, day: DayKey): Task => {
    if (!held || task.planId !== "" || task.routineId !== routineId) return task;
    const history = taskHistory(schedule, task.id);
    const last = expectedUntil(task, history, plansById, todayISO);
    const ended = endBy(task, last || NEVER_EXPECTED);
    if (last !== todayISO || day !== dayKeyOfISO(todayISO) || task.completed) return ended;
    // Done today, but the event sits on another weekday's copy: today's copy
    // has to hold it too, or the day would be asked for again and then missed.
    // Same id, so the merged history still has it once (routines.ts's taskHistory).
    const own = task.completionHistory ?? [];
    const today = history.filter((e) => localISODate(new Date(e.completedAt)) === todayISO);
    return {
      ...ended,
      completed: true,
      completedAt: today.find((e) => e.completionType === "task")?.completedAt,
      missed: false,
      completionHistory: [...own, ...today.filter((e) => !own.some((o) => o.id === e.id))],
    };
  };

  const rest = deleteTrackers(
    deletePlanSessions(schedule, planId),
    schedule.progressTrackers.filter((t) => t.planId === planId).map((t) => t.id),
  );
  return {
    ...rest,
    plans: rest.plans.filter((p) => p.id !== planId),
    activities: Object.fromEntries(
      DAYS.map((day) => [day, rest.activities[day].filter((t) => t.planId !== planId).map((t) => end(t, day))]),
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
