import type { GoalDirection, Plan, ProgressTracker, Schedule } from "./scheduleTypes";

/**
 * The target a tracker is measured against. The owning goal's metric target
 * wins when it names this tracker; otherwise the tracker's legacy `goalValue`
 * and `goalDirection` still apply. A goal whose target is "done" gives no
 * figure for any tracker. Every reader goes through here so the legacy fields
 * can be dropped without touching readers again.
 */
export function trackerTarget(
  schedule: Pick<Schedule, "goals">,
  tracker: ProgressTracker,
): { value: number; direction: GoalDirection } | null {
  for (const goal of schedule.goals) {
    const target = goal.target;
    if (target?.kind === "metric" && target.trackerId === tracker.id) {
      return { value: target.value, direction: target.direction };
    }
  }
  if (typeof tracker.goalValue === "number" && tracker.goalDirection) {
    return { value: tracker.goalValue, direction: tracker.goalDirection };
  }
  return null;
}

/** The tracker a goal's metric finish line measures, or null. */
export function goalFinishTracker(schedule: Schedule, goalId: string): ProgressTracker | null {
  const target = schedule.goals.find((g) => g.id === goalId)?.target;
  if (target?.kind !== "metric") return null;
  return schedule.progressTrackers.find((t) => t.id === target.trackerId) ?? null;
}

/** Trackers owned by a goal, via `ProgressTracker.goalId`. */
export function trackersForGoal(schedule: Schedule, goalId: string): ProgressTracker[] {
  return schedule.progressTrackers.filter((t) => t.goalId === goalId);
}

/** Converted ongoing plans are kept for old references but not listed. */
export function isListedPlan(plan: Plan): boolean {
  return !plan.convertedToRoutineId;
}
