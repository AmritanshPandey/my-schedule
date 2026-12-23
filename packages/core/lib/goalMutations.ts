/**
 * Pure Goal domain operations — no React, no IndexedDB, no auth. Mirrors the
 * shape of lib/taskMutations.ts: each function takes a `Schedule` and returns
 * a new one, so callers just do `setSchedule((prev) => createGoal(prev, ...))`.
 *
 * A Goal never stores its own Plan ids; `plansForGoal` derives them by
 * filtering `schedule.plans` on `plan.goalId`. Deleting a Goal clears
 * `goalId` on every Plan, Tracker and Routine that named it, and changes
 * nothing else about them.
 */
import type { Goal, GoalStatus, GoalTarget, Plan, ProgressTracker, Schedule } from "./scheduleTypes";
import { pushEvent } from "./scheduleEvents";
import { goalOfTracker, listedPlans } from "./goalTarget";
import { uid } from "./id";
import { addTracker, retarget } from "./trackerMutations";

export interface CreateGoalInput {
  title: string;
  description?: string;
  startDate?: string;
  targetDate?: string;
}

/** Only `title` is mandatory. Returns `schedule` unchanged if title is blank. */
export function createGoal(schedule: Schedule, input: CreateGoalInput, id: string = uid()): Schedule {
  const title = input.title.trim();
  if (!title) return schedule;
  const now = new Date().toISOString();
  const goal: Goal = {
    id,
    title,
    description: input.description?.trim() || undefined,
    status: "active",
    startDate: input.startDate || undefined,
    targetDate: input.targetDate || undefined,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 1,
  };
  return {
    ...schedule,
    goals: [...(schedule.goals ?? []), goal],
    events: pushEvent(schedule.events, "GOAL_CREATED", goal.id, now, { title: goal.title }),
  };
}

export interface UpdateGoalInput {
  title?: string;
  description?: string;
  startDate?: string;
  targetDate?: string;
}

/** Edits title/description/dates only — never touches `status`. No-op if the
 * Goal doesn't exist or the new title would be blank. */
export function updateGoal(schedule: Schedule, goalId: string, input: UpdateGoalInput): Schedule {
  const existing = (schedule.goals ?? []).find((g) => g.id === goalId);
  if (!existing) return schedule;
  const trimmedTitle = input.title !== undefined ? input.title.trim() : undefined;
  if (input.title !== undefined && !trimmedTitle) return schedule;
  const now = new Date().toISOString();
  const updated: Goal = {
    ...existing,
    ...(trimmedTitle !== undefined ? { title: trimmedTitle } : {}),
    ...(input.description !== undefined ? { description: input.description.trim() || undefined } : {}),
    ...(input.startDate !== undefined ? { startDate: input.startDate || undefined } : {}),
    ...(input.targetDate !== undefined ? { targetDate: input.targetDate || undefined } : {}),
    updatedAt: now,
  };
  return {
    ...schedule,
    goals: (schedule.goals ?? []).map((g) => (g.id === goalId ? updated : g)),
    events: pushEvent(schedule.events, "GOAL_UPDATED", goalId, now),
  };
}

function sameTarget(a: GoalTarget | undefined, b: GoalTarget | undefined): boolean {
  if (a?.kind !== "metric" || b?.kind !== "metric") return a?.kind === b?.kind;
  return a.trackerId === b.trackerId && a.value === b.value && a.direction === b.direction;
}

/**
 * Sets a goal's finish line, or clears it with null. A number is also written
 * to the tracker it names, which then belongs to the goal, so the two can't
 * differ. Clearing it, or choosing "done", leaves every tracker's own figure.
 *
 * Ignored when the tracker is missing or another goal's, or the figure isn't a
 * finite number.
 */
export function setGoalTarget(schedule: Schedule, goalId: string, target: GoalTarget | null): Schedule {
  const goal = schedule.goals.find((g) => g.id === goalId);
  if (!goal) return schedule;
  const next = target ?? undefined;
  let progressTrackers = schedule.progressTrackers;

  if (next?.kind === "metric") {
    const { trackerId, value, direction } = next;
    const tracker = progressTrackers.find((t) => t.id === trackerId);
    if (!tracker || !Number.isFinite(value)) return schedule;
    const elsewhere = schedule.goals.some(
      (g) => g.id !== goalId && g.target?.kind === "metric" && g.target.trackerId === trackerId,
    );
    if (elsewhere || (goalOfTracker(schedule, tracker) ?? goalId) !== goalId) return schedule;
    if (tracker.goalId !== goalId || tracker.goalValue !== value || tracker.goalDirection !== direction) {
      const updated: ProgressTracker = { ...tracker, goalId, goalValue: value, goalDirection: direction };
      progressTrackers = progressTrackers.map((t) => (t === tracker ? updated : t));
    }
  }

  const linked = progressTrackers === schedule.progressTrackers ? schedule : { ...schedule, progressTrackers };
  return retarget(linked, (g) => (g.id === goalId && !sameTarget(g.target, next) ? next : g.target));
}

export interface CreateGoalTrackerInput {
  title: string;
  unit?: string;
  startingValue?: number;
}

/**
 * Adds a tracker that belongs to the goal and to no plan. The returned id is ""
 * when nothing was added: no such goal, or a blank title.
 */
export function createGoalTracker(
  schedule: Schedule,
  goalId: string,
  input: CreateGoalTrackerInput,
): { schedule: Schedule; trackerId: string } {
  const title = input.title.trim();
  if (!title || !schedule.goals.some((g) => g.id === goalId)) return { schedule, trackerId: "" };
  const unit = input.unit?.trim();
  const trackerId = uid();
  const tracker: ProgressTracker = {
    id: trackerId,
    planId: "",
    goalId,
    title,
    type: "number",
    ...(unit ? { unit } : {}),
    ...(Number.isFinite(input.startingValue) ? { startingValue: input.startingValue } : {}),
  };
  return { schedule: addTracker(schedule, tracker), trackerId };
}

function setGoalStatus(
  schedule: Schedule,
  goalId: string,
  status: GoalStatus,
  eventType: "GOAL_COMPLETED" | "GOAL_ARCHIVED",
): Schedule {
  const existing = (schedule.goals ?? []).find((g) => g.id === goalId);
  if (!existing) return schedule;
  const now = new Date().toISOString();
  return {
    ...schedule,
    goals: (schedule.goals ?? []).map((g) => (g.id === goalId ? { ...g, status, updatedAt: now } : g)),
    events: pushEvent(schedule.events, eventType, goalId, now),
  };
}

/** Explicit user action only — never inferred from task/milestone completion
 * or target date (see PlanR Improvement 03 §17). */
export function completeGoal(schedule: Schedule, goalId: string): Schedule {
  return setGoalStatus(schedule, goalId, "completed", "GOAL_COMPLETED");
}

/** Prefer this over deleteGoal for normal use — Plans/Tasks/Milestones are
 * left completely untouched. */
export function archiveGoal(schedule: Schedule, goalId: string): Schedule {
  return setGoalStatus(schedule, goalId, "archived", "GOAL_ARCHIVED");
}

/**
 * Deletes the Goal itself. Every Plan, Tracker and Routine naming it has
 * `goalId` cleared and is never touched otherwise: trackers keep their figures.
 *
 * Connections touching the Goal go with it. `normalizeSchedule` also prunes
 * dangling rows on load, but relying on that alone would leave the in-memory
 * schedule rendering a relationship to a goal that no longer exists until the
 * next reload.
 */
export function deleteGoal(schedule: Schedule, goalId: string): Schedule {
  const existing = (schedule.goals ?? []).find((g) => g.id === goalId);
  if (!existing) return schedule;
  const now = new Date().toISOString();
  const unlink = <T extends { goalId?: string }>(item: T): T =>
    item.goalId === goalId ? { ...item, goalId: undefined } : item;
  return {
    ...schedule,
    goals: (schedule.goals ?? []).filter((g) => g.id !== goalId),
    goalConnections: (schedule.goalConnections ?? []).filter(
      (c) => c.fromGoalId !== goalId && c.toGoalId !== goalId,
    ),
    plans: schedule.plans.map(unlink),
    progressTrackers: schedule.progressTrackers.map(unlink),
    routines: schedule.routines?.map(unlink),
    events: pushEvent(schedule.events, "GOAL_DELETED", goalId, now),
  };
}

/** Derives a Goal's listed Plans — the authoritative relationship is Plan.goalId,
 * never a reverse list stored on Goal. */
export function plansForGoal(schedule: Schedule, goalId: string): Plan[] {
  return listedPlans(schedule.plans).filter((p) => p.goalId === goalId);
}
