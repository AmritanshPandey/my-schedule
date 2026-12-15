/**
 * Model v3: a goal owns its finish line and its trackers.
 *
 * Before v3 the figure to reach sat on a plan's tracker (`goalValue`). From v3
 * it is `Goal.target`, and a tracker names the goal it belongs to
 * (`ProgressTracker.goalId`). A running plan with no end date was really a
 * routine, so its repeating tasks move into one. Nothing is removed: the old fields and
 * every plan stay readable until v4. See
 * docs/superpowers/specs/2026-12-13-core-model-design.md, "Phase 3".
 *
 * Pure, with no clock and no random ids: ids, timestamps and sync stamps all
 * come from the data, so two devices converting the same schedule write the
 * same records. Already converted data comes back untouched.
 */
import { isPlanRunning } from "./planLifecycle";
import { isValidISODate, planEffectiveEndDate } from "./roadmapDates";
import { DAYS, MAX_SCHEDULE_EVENTS } from "./scheduleConstants";
import { NS, entityKey, taskKey } from "./stampSchedule";
import { allStepsDone, isOneOffTask } from "./subtaskMode";
import { CATEGORY_LABELS } from "./taskCategories";
import { isMultiSlot, isTrackedTask } from "./taskCompletion";
import type { DayActivities, Goal, Milestone, Plan, ProgressTracker, Routine, Schedule, ScheduleEvent, Task } from "./scheduleTypes";

/** The id of the goal created for a plan that had a target but no goal. */
export function goalIdForPlan(planId: string): string {
  return `goal_${planId}`;
}

/** The id of the routine an ongoing plan's tasks move into. */
export function routineIdForPlan(planId: string): string {
  return `rt_${planId}`;
}

/** The plan a routine id would have come from. Names no plan when it came from a ritual. */
export function planIdOfRoutine(routineId: string | undefined): string | undefined {
  return routineId?.startsWith("rt_") ? routineId.slice(3) : undefined;
}

/** Records that the migration changed or created the entity with this sync key. */
type Touch = (key: string) => void;

/** One step of the migration. Returns `schedule` itself when it changes nothing. */
type Step = (schedule: Schedule, touch: Touch) => Schedule;

function hasTarget(tracker: ProgressTracker): tracker is ProgressTracker & { goalValue: number } {
  return typeof tracker.goalValue === "number" && Number.isFinite(tracker.goalValue);
}

/** A plan has no creation time, so its goal counts as created at noon UTC on the day the plan starts. */
function createdAtFor(plan: Plan): string {
  return plan.startDate ? `${plan.startDate}T12:00:00.000Z` : "1970-01-01T00:00:00.000Z";
}

/** Rule 1: a plan with a target but no goal gets a goal of its own. */
const createGoalsForPlans: Step = (schedule, touch) => {
  const haveGoal = new Set(schedule.goals.map((g) => g.id));
  const goals: Goal[] = [];
  const events: ScheduleEvent[] = [];
  let linked = false;

  const plans = schedule.plans.map((plan) => {
    if (plan.goalId) return plan;
    if (!schedule.progressTrackers.some((t) => t.planId === plan.id && hasTarget(t))) return plan;

    const goalId = goalIdForPlan(plan.id);
    if (!haveGoal.has(goalId)) {
      const at = createdAtFor(plan);
      // A goal with a blank title is dropped on load, which would strand the plan.
      const title = plan.title.trim() ? plan.title : "Untitled goal";
      goals.push({
        id: goalId,
        title,
        status: "active",
        ...(plan.startDate ? { startDate: plan.startDate } : {}),
        ...(plan.endDate ? { targetDate: plan.endDate } : {}),
        createdAt: at,
        updatedAt: at,
        schemaVersion: 1,
      });
      events.push({ id: `${goalId}~created`, type: "GOAL_CREATED", entityId: goalId, timestamp: at, data: { title } });
      touch(entityKey(NS.goal, goalId));
    }
    touch(entityKey(NS.plan, plan.id));
    linked = true;
    return { ...plan, goalId };
  });

  if (!linked) return schedule;
  return { ...schedule, plans, goals: [...schedule.goals, ...goals], events: withEvents(schedule.events, events) };
};

/**
 * Add events where their timestamps put them, in the order `mergeEvents` uses.
 * These are backdated, so appending them would push newer ones out of a full log.
 */
function withEvents(events: ScheduleEvent[], added: ScheduleEvent[]): ScheduleEvent[] {
  if (added.length === 0) return events;
  const have = new Set(events.map((e) => e.id));
  return [...events, ...added.filter((e) => !have.has(e.id))]
    .sort((x, y) => (x.timestamp === y.timestamp ? x.id.localeCompare(y.id) : x.timestamp.localeCompare(y.timestamp)))
    .slice(-MAX_SCHEDULE_EVENTS);
}

/** Rule 2: a tracker belongs to its plan's goal. One that already has a goal stays there. */
const assignTrackersToGoals: Step = (schedule, touch) => {
  const goalOfPlan = new Map(schedule.plans.flatMap((p) => (p.goalId ? [[p.id, p.goalId] as const] : [])));
  let changed = false;
  const progressTrackers = schedule.progressTrackers.map((tracker) => {
    const goalId = goalOfPlan.get(tracker.planId);
    if (!goalId || tracker.goalId) return tracker;
    touch(entityKey(NS.tracker, tracker.id));
    changed = true;
    return { ...tracker, goalId };
  });
  return changed ? { ...schedule, progressTrackers } : schedule;
};

/** The latest valid end among a plan's milestones, or undefined. */
function latestEnd(planId: string, milestones: Milestone[]): string | undefined {
  const valid = (iso: string) => isValidISODate(iso) && !Number.isNaN(Date.parse(iso));
  return planEffectiveEndDate({}, milestones.filter((m) => m.planId === planId && valid(m.plannedEndDate)));
}

function routineFor(plan: Plan, sortOrder: number): Routine {
  return {
    id: routineIdForPlan(plan.id),
    title: plan.title,
    // Only a known icon name: anything else would show as the fallback star.
    ...(CATEGORY_LABELS[plan.emoji] ? { icon: plan.emoji } : {}),
    ...(plan.description ? { description: plan.description } : {}),
    ...(plan.goalId ? { goalId: plan.goalId } : {}),
    sortOrder,
  };
}

/**
 * A plan's task, in its routine. A task with no steps of its own was using the
 * plan's list, always as a checklist, so it takes a copy along.
 */
function intoRoutine(task: Task, plan: Plan): Task {
  return {
    ...task,
    planId: "",
    routineId: routineIdForPlan(plan.id),
    ...(task.subtasks === undefined && plan.items.length > 0
      ? { subtasks: plan.items, subtaskMode: "checklist" as const }
      : {}),
  };
}

/**
 * Whether a one-off was done. It happens once, so any record of finishing it
 * counts, whatever its date: the answer can't change with today's date or the
 * device's time zone.
 */
function isFinishedOneOff(task: Task): boolean {
  if (!isOneOffTask(task)) return false;
  return (
    !!task.completed ||
    (task.completionHistory ?? []).some((e) => e.completionType === "task") ||
    (!isMultiSlot(task) && allStepsDone(task))
  );
}

/**
 * A running plan with no end date hands its repeating tasks to a routine of its
 * own. With milestones it stays a plan, ending when the last of them does.
 * Without, it is hidden (`convertedToRoutineId`), unless something that still
 * needs the plan stays on it: an unfinished one-off or a commitment. Then it
 * stays listed and undated. Left alone: paused and completed plans (their tasks
 * would be expected again) and plans with nothing that repeats (an empty routine
 * shows nowhere).
 */
export function convertOngoingPlans(schedule: Schedule, touch: Touch = () => {}): Schedule {
  const ongoing = new Map(
    schedule.plans
      .filter((p) => !p.endDate && !p.convertedToRoutineId && isPlanRunning(p))
      .map((p) => [p.id, p] as const),
  );

  const moved = new Map<string, Set<string>>();
  const stillNeeded = new Set<string>();
  const activities = { ...schedule.activities } as DayActivities;
  for (const day of DAYS) {
    activities[day] = activities[day].map((task) => {
      const plan = ongoing.get(task.planId);
      if (!plan) return task;
      if (!isTrackedTask(task) || isOneOffTask(task)) {
        if (!isFinishedOneOff(task)) stillNeeded.add(plan.id);
        return task;
      }
      touch(taskKey(day, task.id));
      moved.set(plan.id, (moved.get(plan.id) ?? new Set()).add(task.id));
      return intoRoutine(task, plan);
    });
  }
  if (moved.size === 0) return schedule;

  const routines = [...(schedule.routines ?? [])];
  const plans = schedule.plans.map((plan) => {
    if (!moved.has(plan.id)) return plan;
    const routineId = routineIdForPlan(plan.id);
    if (!routines.some((r) => r.id === routineId)) {
      routines.push(routineFor(plan, Math.max(-1, ...routines.map((r) => r.sortOrder ?? -1)) + 1));
      touch(entityKey(NS.routine, routineId));
    }
    const hasMilestones = schedule.milestones.some((m) => m.planId === plan.id);
    const endDate = latestEnd(plan.id, schedule.milestones);
    if (hasMilestones ? !endDate : stillNeeded.has(plan.id)) return plan;
    touch(entityKey(NS.plan, plan.id));
    return hasMilestones ? { ...plan, endDate } : { ...plan, convertedToRoutineId: routineId };
  });

  const milestones = schedule.milestones.map((m) => {
    const own = moved.get(m.planId);
    // An old link to another plan's task counted for nothing. Now that the task
    // is in a routine it would (milestoneAutoLinks.ts), so it goes.
    const kept = m.linkedActivities.filter(
      (id) => own?.has(id) || ![...moved.values()].some((ids) => ids.has(id)),
    );
    const linkedActivities = [...new Set([...kept, ...(own ?? [])])];
    if (linkedActivities.length === m.linkedActivities.length && kept.length === m.linkedActivities.length) return m;
    touch(entityKey(NS.milestone, m.id));
    return { ...m, linkedActivities };
  });

  return { ...schedule, activities, routines, plans, milestones };
}

/**
 * Settle a merge where only one device converted a plan, or each converted it
 * differently. The plan record that won decides, since the records of one
 * conversion merge one by one:
 *
 * - A plan that is paused or completed, and not converted, has its tasks back
 *   if a device still held them on it that way: in the routine they would be
 *   expected again. A plan stopped after it converted keeps its routine.
 * - A hidden plan shows again when it has milestones after all (dated by them),
 *   or an unfinished task that no device hiding it knew about. One they did know
 *   was finished when they hid it, even if its record has since been trimmed.
 *
 * `sides` are the two schedules that were merged.
 */
export function settleConvertedPlans(merged: Schedule, sides: readonly Schedule[]): Schedule {
  let out = merged;
  // A side can come from a partial snapshot (see mergeSchedules).
  const tasksOf = (s: Schedule) => DAYS.flatMap((day) => s.activities?.[day] ?? []);

  const known = new Map<string, Set<string>>();
  for (const side of sides) {
    const hiding = new Set((side.plans ?? []).filter((p) => p.convertedToRoutineId).map((p) => p.id));
    for (const t of tasksOf(side)) {
      if (hiding.has(t.planId)) known.set(t.planId, (known.get(t.planId) ?? new Set()).add(t.id));
    }
  }
  const needed = new Set(
    tasksOf(merged)
      .filter((t) => t.planId && !known.get(t.planId)?.has(t.id) && !isFinishedOneOff(t))
      .map((t) => t.planId),
  );
  const resurfaced = (p: Plan) => !!p.convertedToRoutineId && (needed.has(p.id) || !!latestEnd(p.id, merged.milestones));
  if (merged.plans.some(resurfaced)) {
    const plans = merged.plans.map((plan) => {
      if (!resurfaced(plan)) return plan;
      const { convertedToRoutineId: _hidden, ...rest } = plan;
      const endDate = latestEnd(plan.id, merged.milestones);
      return endDate ? { ...rest, endDate } : rest;
    });
    out = { ...out, plans };
  }

  const stopped = (s: Schedule) =>
    new Set((s.plans ?? []).filter((p) => !isPlanRunning(p) && !p.endDate && !p.convertedToRoutineId).map((p) => p.id));
  const heldBy = sides.map((side) => {
    const ids = stopped(side);
    return new Set(tasksOf(side).filter((t) => ids.has(t.planId)).map((t) => `${t.planId}|${t.id}`));
  });
  const stoppedNow = stopped(merged);
  const planToRejoin = (t: Task): string | undefined => {
    const planId = t.planId ? undefined : planIdOfRoutine(t.routineId);
    return planId && stoppedNow.has(planId) && heldBy.some((held) => held.has(`${planId}|${t.id}`)) ? planId : undefined;
  };
  if (stoppedNow.size > 0 && tasksOf(merged).some(planToRejoin)) {
    const activities = { ...merged.activities } as DayActivities;
    for (const day of DAYS) {
      activities[day] = activities[day].map((task) => {
        const planId = planToRejoin(task);
        if (!planId) return task;
        const { routineId: _left, ...rest } = task;
        return { ...rest, planId };
      });
    }
    out = { ...out, activities };
  }
  return out;
}

/** Dated plans first, earliest start first. Equal ones keep their list order. */
function byStart(a: Plan, b: Plan): number {
  if (a.startDate === b.startDate) return 0;
  if (!a.startDate) return 1;
  if (!b.startDate) return -1;
  return a.startDate < b.startDate ? -1 : 1;
}

/** Rules 3 and 4: a goal with no target takes the first one its plans' trackers have. */
const setFinishLines: Step = (schedule, touch) => {
  let changed = false;
  const goals = schedule.goals.map((goal) => {
    if (goal.target) return goal;
    const first = schedule.plans
      .filter((p) => p.goalId === goal.id)
      .sort(byStart)
      .flatMap((p) => schedule.progressTrackers.filter((t) => t.planId === p.id && t.goalId === goal.id))
      .find(hasTarget);
    if (!first) return goal;
    touch(entityKey(NS.goal, goal.id));
    changed = true;
    return {
      ...goal,
      target: {
        kind: "metric" as const,
        trackerId: first.id,
        value: first.goalValue,
        direction: first.goalDirection ?? "increase_good",
      },
    };
  });
  return changed ? { ...schedule, goals } : schedule;
};

const STEPS: Step[] = [createGoalsForPlans, assignTrackersToGoals, convertOngoingPlans, setFinishLines];

/**
 * The sync stamp of a record the migration changed: its own last edit plus half
 * a second.
 *
 * - Less than a second, so any real edit made since (stamps are whole seconds)
 *   still wins, as does a deletion, however late this device migrates.
 * - More than nothing, so the converted record beats an unconverted copy of
 *   the same edit. A record never stamped, or just created, gets only the half:
 *   above `PLACEHOLDER_STAMP`, below every real edit.
 *
 * Two devices that converted different data (one had an offline edit) therefore
 * tie, and the merge settles that by which source records are newer: see
 * `tieSourcesOf` in mergeSchedule.ts.
 */
function migratedStamp(own: unknown): number {
  return (typeof own === "number" && Number.isFinite(own) ? own : 0) + 0.5;
}

/** Move targets and trackers onto goals, and ongoing plans into routines. See the file header. */
export function migrateTargetsToGoals(schedule: Schedule): Schedule {
  // Always read from the stamps the data came with, never from ones set here,
  // so a record two steps change is stamped once. `syncMeta` is unvalidated at
  // this point in the load.
  const stored = schedule.syncMeta?.updated;
  const stamps: Record<string, number> = {};
  const touch: Touch = (key) => {
    stamps[key] = migratedStamp(stored?.[key]);
  };

  const out = STEPS.reduce((s, step) => step(s, touch), schedule);
  if (out === schedule) return schedule;
  return { ...out, syncMeta: { ...schedule.syncMeta, updated: { ...stored, ...stamps } } };
}
