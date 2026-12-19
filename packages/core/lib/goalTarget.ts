import type { Goal, GoalDirection, Plan, ProgressTracker, Schedule } from "./scheduleTypes";

/** Where a tracker's target is looked up. A whole `Schedule` fits. */
export interface GoalsSource {
  goals: readonly Goal[];
}

/** The fields a target or direction is read from. */
export type TargetedTracker = Pick<ProgressTracker, "id" | "goalId" | "goalValue" | "goalDirection">;

/**
 * The target a tracker is measured against. The owning goal's metric target
 * wins when it names this tracker; otherwise the tracker's legacy `goalValue`
 * and `goalDirection` (default increase_good) still apply. A goal whose target
 * is "done" gives no figure for the trackers it owns. Every reader goes through
 * here so the legacy fields can be dropped without touching readers again.
 */
export function trackerTarget(
  schedule: GoalsSource,
  tracker: TargetedTracker,
): { value: number; direction: GoalDirection } | null {
  for (const goal of schedule.goals) {
    const target = goal.target;
    if (target?.kind === "metric" && target.trackerId === tracker.id) {
      return { value: target.value, direction: target.direction };
    }
  }
  // A "done" goal has no figure to chase: its own trackers report none, even
  // if an old goalValue is still stored on them.
  const owner = tracker.goalId ? schedule.goals.find((g) => g.id === tracker.goalId) : undefined;
  if (owner?.target?.kind === "done") return null;
  if (typeof tracker.goalValue === "number") {
    return { value: tracker.goalValue, direction: tracker.goalDirection ?? "increase_good" };
  }
  return null;
}

/**
 * Which way is good for this tracker, figure or not: the goal's direction when
 * its metric target names this tracker, else the tracker's own, else undefined
 * (nobody has said, so each reader keeps its own default).
 *
 * A tracker with a `goalValue` but no direction was copied onto its goal as
 * increase_good (goalTargetMigration.ts). That default was nobody's choice, so
 * while the copied figure is unedited it still reads as undefined.
 */
export function trackerDirection(schedule: GoalsSource, tracker: TargetedTracker): GoalDirection | undefined {
  for (const goal of schedule.goals) {
    const target = goal.target;
    if (target?.kind !== "metric" || target.trackerId !== tracker.id) continue;
    const defaulted =
      !tracker.goalDirection && target.direction === "increase_good" && tracker.goalValue === target.value;
    return defaulted ? undefined : target.direction;
  }
  return tracker.goalDirection;
}

/**
 * Why a tracker of this goal has no figure to set, or null when it can have one.
 * A form shows this in place of a figure `trackerTarget` would go on ignoring.
 */
export function doneGoalNote(schedule: GoalsSource, goalId: string | undefined): string | null {
  const goal = schedule.goals.find((g) => g.id === goalId);
  if (goal?.target?.kind !== "done") return null;
  return `"${goal.title}" is set to "Just get it done", so this tracker has no number to reach.`;
}

/** The tracker a goal's metric finish line measures, or null. */
export function goalFinishTracker(schedule: Schedule, goalId: string): ProgressTracker | null {
  const target = schedule.goals.find((g) => g.id === goalId)?.target;
  if (target?.kind !== "metric") return null;
  return schedule.progressTrackers.find((t) => t.id === target.trackerId) ?? null;
}

/** The goal a tracker belongs to: its own, else its plan's. Ids naming no goal don't count. */
export function goalOfTracker(
  schedule: Pick<Schedule, "goals" | "plans">,
  tracker: Pick<ProgressTracker, "planId" | "goalId">,
): string | undefined {
  const planGoalId = schedule.plans.find((p) => p.id === tracker.planId)?.goalId;
  return [tracker.goalId, planGoalId].find((id) => !!id && schedule.goals.some((g) => g.id === id));
}

/** Trackers owned by a goal, via `ProgressTracker.goalId`. */
export function trackersForGoal(schedule: Schedule, goalId: string): ProgressTracker[] {
  return schedule.progressTrackers.filter((t) => t.goalId === goalId);
}

/** Converted ongoing plans are kept for old references but not listed. */
export function isListedPlan(plan: Plan): boolean {
  return !plan.convertedToRoutineId;
}

/** Whether a tracker can be edited on its plan's page. One with no plan, or whose plan isn't listed, has none. */
export function hasPlanPage(plans: readonly Plan[], tracker: Pick<ProgressTracker, "planId">): boolean {
  return plans.some((p) => p.id === tracker.planId && isListedPlan(p));
}

const listedCache = new WeakMap<readonly Plan[], Plan[]>();

/**
 * The plans to show in a list, a count, a search or an AI prompt. Look a plan up
 * by id in the full list instead: old items still name converted ones. The same
 * input gives the same array, so it is safe in a hook's dependencies.
 */
export function listedPlans(plans: Plan[]): Plan[] {
  if (plans.every(isListedPlan)) return plans;
  let listed = listedCache.get(plans);
  if (!listed) listedCache.set(plans, (listed = plans.filter(isListedPlan)));
  return listed;
}

/** The plans a picker offers: the listed ones, plus the one already chosen, so it isn't silently cleared. */
export function offeredPlans(plans: Plan[], selectedId?: string | null): Plan[] {
  const listed = listedPlans(plans);
  const chosen = selectedId && !listed.some((p) => p.id === selectedId) ? plans.find((p) => p.id === selectedId) : undefined;
  return chosen ? [...listed, chosen] : listed;
}
