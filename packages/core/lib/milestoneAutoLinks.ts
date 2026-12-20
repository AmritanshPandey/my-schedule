/**
 * Which work a milestone counts — derived, not hand-picked.
 *
 * A milestone is a stretch of its plan's timeline, so:
 *
 *  - tasks: every tracked task due at least once between its start and end
 *    dates that is in its plan, in the routine its plan's tasks moved into
 *    (`rt_<planId>`, lib/goalTargetMigration.ts), or in another routine and
 *    named by a stored link (`linkedActivities`: routines linked before they
 *    became tasks, lib/routineMigration.ts). A stored link to a task outside
 *    any routine is ignored — there is no per-task linking.
 *  - trackers: the ones it sets a target for (`trackerTargets`, or the legacy
 *    single `targetValue` on `linkedTrackers[0]`). With no target at all, the
 *    plan's only tracker counts, measured against its goal spread across the
 *    milestones by date; with several and no target, none does.
 *  - routines: hand-picked in the milestone sheet (`linkedRituals`), since a
 *    routine doesn't belong to a plan.
 *
 * The set is derived on read, so a task added to the plan or its routine next
 * week starts counting the moment it exists.
 *
 * Pure and React-free, so it is unit-testable directly.
 */

import type { DayKey, Milestone, ProgressTracker, Task } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { isTaskScheduledOn } from "./taskOccurrence";
import { isTrackedTask } from "./taskCompletion";
import { addDaysToISO } from "./dateUtils";
import { isPlanTask } from "./planTasks";
import { linkItem, unlinkItem, type MilestoneLinkKind } from "./milestoneLinks";

/** Which of a milestone's links are derived rather than hand-made. */
export interface AutoLinked {
  tasks: boolean;
  tracker: boolean;
}

type Activities = Record<string, Task[]>;

// Derived per `activities` object: the app replaces it on every edit, so a
// stale entry is never read back, and renders between edits stay cheap.
const taskCache = new WeakMap<Activities, Map<string, string[]>>();

/** Monday-first, like DAYS; JS getDay() is Sunday-first. */
function dayKeyOf(dateISO: string): DayKey {
  return DAYS[(new Date(`${dateISO}T00:00:00`).getDay() + 6) % 7];
}

/** Whether this weekday copy of a task is due on any date in the window. */
function dueBetween(task: Task, day: DayKey, fromISO: string, toISO: string): boolean {
  // Start on the first date that falls on this copy's weekday, then step a week.
  let cursor = fromISO;
  for (let i = 0; i < 7 && cursor <= toISO && dayKeyOf(cursor) !== day; i++) cursor = addDaysToISO(cursor, 1);
  for (; cursor <= toISO; cursor = addDaysToISO(cursor, 7)) {
    if (isTaskScheduledOn(task, cursor, true)) return true;
  }
  return false;
}

/** The tracked tasks this milestone counts (see the file header), due at least once inside its dates. */
export function autoTaskIds(milestone: Milestone, activities: Activities): string[] {
  const stored = milestone.linkedActivities ?? [];
  const key = JSON.stringify([milestone.planId, milestone.startDate, milestone.plannedEndDate, stored]);
  let byMilestone = taskCache.get(activities);
  const cached = byMilestone?.get(key);
  if (cached) return cached;

  const ids: string[] = [];
  const seen = new Set<string>();
  const linked = new Set(stored);
  const counts = (task: Task) => isPlanTask(task, milestone.planId) || (!!task.routineId && linked.has(task.id));
  for (const day of DAYS) {
    for (const task of activities[day] ?? []) {
      if (seen.has(task.id) || !counts(task) || !isTrackedTask(task)) continue;
      // A weekly task lives in one bucket per weekday it runs on; any one of
      // them being due in the window is enough.
      if (dueBetween(task, day, milestone.startDate, milestone.plannedEndDate)) {
        seen.add(task.id);
        ids.push(task.id);
      }
    }
  }

  if (!byMilestone) {
    byMilestone = new Map();
    taskCache.set(activities, byMilestone);
  }
  byMilestone.set(key, ids);
  return ids;
}

/** The milestone each task counts toward on `dateISO`, by task id; the later one when two overlap. */
export function milestonesByTask(milestones: readonly Milestone[], activities: Activities, dateISO: string): Map<string, Milestone> {
  const map = new Map<string, Milestone>();
  for (const m of [...milestones].sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (m.startDate > dateISO || m.plannedEndDate < dateISO) continue;
    for (const id of autoTaskIds(m, activities)) map.set(id, m);
  }
  return map;
}

/** The plan's only tracker, or none when it has zero or several. */
export function autoTrackerIds(milestone: Milestone, trackers: readonly ProgressTracker[]): string[] {
  const own = trackers.filter((t) => t.planId === milestone.planId);
  return own.length === 1 ? [own[0].id] : [];
}

/**
 * The targets this milestone sets, tracker id → figure. Reads the legacy
 * single `targetValue` (on `linkedTrackers[0]`) when there is no map yet.
 */
export function milestoneTrackerTargets(milestone: Milestone): Record<string, number> {
  if (milestone.trackerTargets && Object.keys(milestone.trackerTargets).length > 0) return milestone.trackerTargets;
  const legacy = milestone.linkedTrackers?.[0];
  if (legacy && typeof milestone.targetValue === "number" && Number.isFinite(milestone.targetValue)) {
    return { [legacy]: milestone.targetValue };
  }
  return {};
}

/** Whether the tracker set came from the plan rather than from targets. */
export function autoLinkedKinds(milestone: Milestone): AutoLinked {
  return { tasks: true, tracker: Object.keys(milestoneTrackerTargets(milestone)).length === 0 };
}

/**
 * The milestone as every progress number should read it: the tasks it counts
 * (`autoTaskIds`), and the trackers it sets targets for (else the plan's only
 * tracker). `targetValue` mirrors the first tracker's target, which is what
 * the planned-path code reads for the primary tracker.
 *
 * A routine task counted there is dropped from `linkedRituals`, so one linked
 * both ways isn't counted twice.
 *
 * `activities` undefined leaves the task set as stored — for sibling lists
 * that only need their trackers resolved.
 */
export function withAutoLinks(
  milestone: Milestone,
  activities: Activities | undefined,
  trackers?: readonly ProgressTracker[],
): Milestone {
  const targets = milestoneTrackerTargets(milestone);
  const targetIds = Object.keys(targets).filter((id) => !trackers || trackers.some((t) => t.id === id));
  const trackerIds = targetIds.length ? targetIds : trackers ? autoTrackerIds(milestone, trackers) : milestone.linkedTrackers ?? [];
  const tasks = activities ? autoTaskIds(milestone, activities) : milestone.linkedActivities ?? [];
  return {
    ...milestone,
    linkedActivities: tasks,
    ...(activities && milestone.linkedRituals
      ? { linkedRituals: milestone.linkedRituals.filter((id) => !tasks.includes(id)) }
      : {}),
    linkedTrackers: trackerIds,
    linkedTrackerId: trackerIds[0],
    trackerTargets: targetIds.length ? Object.fromEntries(targetIds.map((id) => [id, targets[id]])) : undefined,
    targetValue: trackerIds[0] !== undefined ? targets[trackerIds[0]] : undefined,
  };
}

/**
 * The routines to list on a milestone as linked, and those still to offer
 * (`routineTaskIds`: every routine task shown, in order). A link is in
 * `linkedRituals`, or in `linkedActivities` when the routine was linked before
 * it became a task. Tasks in the plan's own routine are in neither list: they
 * count because of the plan, so there is nothing to link or unlink.
 */
export function milestoneRoutineLinks(
  milestone: Milestone,
  activities: Activities,
  routineTaskIds: readonly string[],
): { linked: string[]; linkable: string[] } {
  const own = new Set<string>();
  for (const day of DAYS) {
    for (const task of activities[day] ?? []) {
      if (isPlanTask(task, milestone.planId)) own.add(task.id);
    }
  }
  const stored = (milestone.linkedActivities ?? []).filter((id) => routineTaskIds.includes(id));
  const linked = [...new Set([...(milestone.linkedRituals ?? []), ...stored])].filter((id) => !own.has(id));
  return { linked, linkable: routineTaskIds.filter((id) => !own.has(id) && !linked.includes(id)) };
}

/**
 * Link or unlink an item on a milestone by hand. Only routines are linked
 * this way (a routine doesn't belong to a plan); a tracker counts by its
 * target and tasks by their dates and plan. A stored tracker link is never
 * read for progress; a task link only when it names a routine task, so
 * unlinking a routine drops that one too.
 */
export function setMilestoneLink(
  schedule: { milestones?: Milestone[] },
  milestoneId: string,
  kind: MilestoneLinkKind,
  itemId: string,
  linked: boolean,
): Milestone[] {
  const milestones = schedule.milestones ?? [];
  if (linked) return linkItem(milestones, milestoneId, kind, itemId);
  const next = unlinkItem(milestones, milestoneId, kind, itemId);
  return kind === "ritual" ? unlinkItem(next, milestoneId, "task", itemId) : next;
}
