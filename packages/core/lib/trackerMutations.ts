/**
 * Pure tracker operations, in the shape of goalMutations.ts. The figure a
 * tracker moves toward is stored twice: on the goal whose finish line it is
 * (which readers prefer, see goalTarget.ts) and on the tracker's own
 * `goalValue`/`goalDirection`. Every add, edit and delete of a tracker goes
 * through here so the two can't drift apart.
 */
import type { Goal, GoalTarget, ProgressTracker, Schedule } from "./scheduleTypes";
import { goalOfTracker, trackerDirection, trackerTarget } from "./goalTarget";
import { pushEvent } from "./scheduleEvents";

function names(goal: Goal, trackerId: string): goal is Goal & { target: Extract<GoalTarget, { kind: "metric" }> } {
  return goal.target?.kind === "metric" && goal.target.trackerId === trackerId;
}

/** Give each goal the target `next` returns for it. Goals that keep theirs aren't touched. */
export function retarget(schedule: Schedule, next: (goal: Goal) => GoalTarget | undefined): Schedule {
  const now = new Date().toISOString();
  let events = schedule.events;
  const goals = schedule.goals.map((goal) => {
    const target = next(goal);
    if (target === goal.target) return goal;
    events = pushEvent(events, "GOAL_UPDATED", goal.id, now);
    return { ...goal, target, updatedAt: now };
  });
  return events === schedule.events ? schedule : { ...schedule, goals, events };
}

/**
 * Adds a tracker, owned by the goal it names, else its plan's goal. A goal that
 * doesn't exist is ignored. It never sets the goal's finish line. No-op if a tracker with this id is already there.
 */
export function addTracker(schedule: Schedule, tracker: ProgressTracker): Schedule {
  if (schedule.progressTrackers.some((t) => t.id === tracker.id)) return schedule;
  const { goalId: _named, ...rest } = tracker;
  const goalId = goalOfTracker(schedule, tracker);
  return {
    ...schedule,
    progressTrackers: [...schedule.progressTrackers, goalId ? { ...rest, goalId } : rest],
  };
}

export type UpdateTrackerInput = Partial<Omit<ProgressTracker, "id" | "planId" | "goalId" | "type">>;

/**
 * Edits a tracker. A new figure or direction also goes to the goal whose
 * finish line this tracker is; a `goalValue` key holding no number clears the
 * figure, and that goal's target with it.
 *
 * Forms save every field, so a figure or direction equal to the one in effect
 * isn't an edit. That leaves the goal alone on a rename, and keeps a figure
 * that a "done" goal is hiding.
 */
export function updateTracker(schedule: Schedule, trackerId: string, input: UpdateTrackerInput): Schedule {
  const existing = schedule.progressTrackers.find((t) => t.id === trackerId);
  if (!existing) return schedule;

  const { goalValue, goalDirection, ...rest } = input;
  const shownValue = trackerTarget(schedule, existing)?.value;
  const shownDirection = trackerDirection(schedule, existing);
  const value = !("goalValue" in input) ? shownValue : Number.isFinite(goalValue) ? goalValue : undefined;
  const direction = goalDirection ?? shownDirection;
  const valueChanged = value !== shownValue;
  const directionChanged = direction !== shownDirection;
  // One edit brings both of a finish-line tracker's own fields up to date.
  const both = (valueChanged || directionChanged) && schedule.goals.some((g) => names(g, trackerId));

  const updated: ProgressTracker = {
    ...existing,
    ...rest,
    ...("unit" in rest ? { unit: rest.unit || undefined } : {}),
    ...(valueChanged || both ? { goalValue: value } : {}),
    ...(directionChanged || both ? { goalDirection: direction } : {}),
  };
  const next = {
    ...schedule,
    progressTrackers: schedule.progressTrackers.map((t) => (t.id === trackerId ? updated : t)),
  };
  if (!both) return next;
  return retarget(next, (goal) => {
    if (!names(goal, trackerId)) return goal.target;
    if (value === undefined) return undefined;
    const { target } = goal;
    const to = direction ?? target.direction;
    return target.value === value && target.direction === to ? target : { ...target, value, direction: to };
  });
}

/** What deleting this tracker takes with it, for the confirmation to say. */
export function deleteTrackerNote(schedule: Schedule, trackerId: string): string {
  const goal = schedule.goals.find((g) => names(g, trackerId));
  const entries = "All logged entries for this tracker will also be deleted.";
  return goal ? `${entries} It also clears the finish line on "${goal.title}".` : entries;
}

/** Deletes trackers and their entries, and clears any goal target naming one. */
export function deleteTrackers(schedule: Schedule, trackerIds: readonly string[]): Schedule {
  const gone = new Set(trackerIds);
  if (!schedule.progressTrackers.some((t) => gone.has(t.id))) return schedule;
  return retarget(
    {
      ...schedule,
      progressTrackers: schedule.progressTrackers.filter((t) => !gone.has(t.id)),
      metricEntries: schedule.metricEntries.filter((e) => !gone.has(e.trackerId)),
    },
    (goal) => (goal.target?.kind === "metric" && gone.has(goal.target.trackerId) ? undefined : goal.target),
  );
}
