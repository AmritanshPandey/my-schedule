/**
 * Pure plan edits, in the shape of goalMutations.ts. A plan's trackers and the
 * routine made from it belong to the plan's goal, so they follow it when that
 * changes.
 */
import { categoryFromIcon, type AccentColor } from "./colorSystem";
import { goalOfTracker } from "./goalTarget";
import { routineIdForPlan } from "./goalTargetMigration";
import { planEndDateError } from "./planDates";
import { setPlanWindow } from "./planTaskWindow";
import { daysBetweenISO, isValidISODate, shiftMilestones } from "./roadmapDates";
import type { Goal, Plan, ProgressTracker, Schedule } from "./scheduleTypes";
import { retarget } from "./trackerMutations";

/** The goal a stored id names, or undefined when there is none. */
function liveGoalId(schedule: Schedule, goalId: string | undefined): string | undefined {
  return schedule.goals.some((g) => g.id === goalId) ? goalId : undefined;
}

/** The trackers that leave with a plan: those that belong where the plan did. */
function trackersMoving(schedule: Schedule, plan: Plan): ProgressTracker[] {
  const from = liveGoalId(schedule, plan.goalId);
  return schedule.progressTrackers.filter((t) => t.planId === plan.id && goalOfTracker(schedule, t) === from);
}

/** Whether this goal's finish line is measured by a tracker that moves to another goal. */
function losesFinishLine(goal: Goal, moving: readonly ProgressTracker[], nextGoalId: string | undefined): boolean {
  const { target } = goal;
  return goal.id !== nextGoalId && target?.kind === "metric" && moving.some((t) => t.id === target.trackerId);
}

/**
 * Link a plan to another goal, or to none. Its trackers and its routine go with
 * it if they were on the old goal. A finish line measured by one of those
 * trackers is cleared. Ignored when the new goal doesn't exist.
 */
export function setPlanGoal(schedule: Schedule, planId: string, goalId: string | undefined): Schedule {
  const plan = schedule.plans.find((p) => p.id === planId);
  const next = goalId || undefined;
  if (!plan || (plan.goalId || undefined) === next || next !== liveGoalId(schedule, next)) return schedule;
  const from = liveGoalId(schedule, plan.goalId);
  const moving = trackersMoving(schedule, plan);
  const routineId = routineIdForPlan(planId);
  return retarget(
    {
      ...schedule,
      plans: schedule.plans.map((p) => (p === plan ? { ...p, goalId: next } : p)),
      progressTrackers: schedule.progressTrackers.map((t) => (moving.includes(t) ? { ...t, goalId: next } : t)),
      routines: schedule.routines?.map((r) =>
        r.id === routineId && liveGoalId(schedule, r.goalId) === from ? { ...r, goalId: next } : r,
      ),
    },
    (goal) => (losesFinishLine(goal, moving, next) ? undefined : goal.target),
  );
}

/** What linking this plan to another goal would clear, for the form to say first. Null when nothing. */
export function planGoalChangeNote(schedule: Schedule, planId: string, nextGoalId: string | undefined): string | null {
  const plan = schedule.plans.find((p) => p.id === planId);
  if (!plan || (plan.goalId || "") === (nextGoalId || "")) return null;
  const moving = trackersMoving(schedule, plan);
  for (const goal of schedule.goals) {
    if (goal.target?.kind !== "metric" || !losesFinishLine(goal, moving, nextGoalId || undefined)) continue;
    const { trackerId } = goal.target;
    const tracker = moving.find((t) => t.id === trackerId);
    return `Saving clears the finish line on "${goal.title}", because this plan's "${tracker?.title}" tracker measures it.`;
  }
  return null;
}

export interface UpdatePlanInput {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  icon: string;
  color: AccentColor;
  /** "" = no goal. */
  goalId: string;
}

/**
 * Saves the plan form. Ignored when the title is blank or the dates aren't
 * sound (`planEndDateError`). Moving the start moves the plan's milestones by as
 * many days; nothing else here touches their dates. Task colours are the user's
 * own and stay as they are.
 */
export function updatePlan(schedule: Schedule, planId: string, input: UpdatePlanInput): Schedule {
  const title = input.title.trim();
  const { endDate } = input;
  const startDate = input.startDate || undefined;
  if (!title || planEndDateError(startDate, endDate)) return schedule;
  const plan = schedule.plans.find((p) => p.id === planId);
  if (!plan) return schedule;
  const moved = setPlanGoal(schedule, planId, input.goalId);
  // A start added or cleared isn't a move: the milestones already have their dates.
  const shiftDays = isValidISODate(plan.startDate) && startDate ? daysBetweenISO(plan.startDate, startDate) : 0;
  return {
    ...moved,
    plans: moved.plans.map((p) =>
      p.id === planId
        ? {
            ...p,
            title,
            description: input.description.trim() || undefined,
            startDate,
            endDate,
            emoji: input.icon,
            color: input.color,
            category: categoryFromIcon(input.icon),
          }
        : p,
    ),
    activities: setPlanWindow(moved.activities, planId, { startDate, endDate }, plan.endDate),
    milestones: [
      ...moved.milestones.filter((m) => m.planId !== planId),
      ...shiftMilestones(moved.milestones.filter((m) => m.planId === planId), shiftDays),
    ],
  };
}
