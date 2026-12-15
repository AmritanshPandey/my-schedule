/**
 * Model v3: a goal owns its finish line and its trackers.
 *
 * Before v3 the figure to reach sat on a plan's tracker (`goalValue`). From v3
 * it is `Goal.target`, and a tracker names the goal it belongs to
 * (`ProgressTracker.goalId`). Nothing is removed: the old fields stay readable
 * until v4. See docs/superpowers/specs/2026-12-13-core-model-design.md,
 * "Phase 3".
 *
 * Pure, with no clock and no random ids: ids, timestamps and sync stamps all
 * come from the data, so two devices converting the same schedule write the
 * same records. Already converted data comes back untouched.
 */
import { MAX_SCHEDULE_EVENTS } from "./scheduleConstants";
import { NS, entityKey } from "./stampSchedule";
import type { Goal, Plan, ProgressTracker, Schedule, ScheduleEvent } from "./scheduleTypes";

/** The id of the goal created for a plan that had a target but no goal. */
export function goalIdForPlan(planId: string): string {
  return `goal_${planId}`;
}

/** Records that the migration changed `key`, using what the entities in `sources` say. */
type Touch = (key: string, sources: string[]) => void;

/** One step of the migration. Returns `schedule` itself when it changes nothing. */
type Step = (schedule: Schedule, touch: Touch) => Schedule;

function hasTarget(tracker: ProgressTracker): tracker is ProgressTracker & { goalValue: number } {
  return typeof tracker.goalValue === "number" && Number.isFinite(tracker.goalValue);
}

const trackerKey = (t: ProgressTracker) => entityKey(NS.tracker, t.id);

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
    const withTarget = schedule.progressTrackers.filter((t) => t.planId === plan.id && hasTarget(t));
    if (withTarget.length === 0) return plan;

    const goalId = goalIdForPlan(plan.id);
    const planKey = entityKey(NS.plan, plan.id);
    const sources = [planKey, ...withTarget.map(trackerKey)];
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
      touch(entityKey(NS.goal, goalId), sources);
    }
    touch(planKey, sources);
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
    touch(trackerKey(tracker), [entityKey(NS.plan, tracker.planId)]);
    changed = true;
    return { ...tracker, goalId };
  });
  return changed ? { ...schedule, progressTrackers } : schedule;
};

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
    touch(entityKey(NS.goal, goal.id), [trackerKey(first)]);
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

const STEPS: Step[] = [createGoalsForPlans, assignTrackersToGoals, setFinishLines];

/**
 * The sync stamp of a record the migration changed: its own last edit plus a
 * fraction of a second.
 *
 * - Less than a second, so any real edit made since (stamps are whole seconds)
 *   still wins, as does a deletion, however late this device migrates.
 * - More than nothing, so the converted record beats an unconverted copy of
 *   the same edit. A record never stamped, or just created, gets only the
 *   fraction: above `PLACEHOLDER_STAMP`, below every real edit.
 * - Larger for newer `sources`, so when two devices converted different data
 *   (one had an offline edit) both settle on what the newer data gave.
 */
function migratedStamp(own: number | undefined, newestSource: number): number {
  return (own ?? 0) + 0.5 + newestSource / 1e10;
}

/** Move targets and trackers onto goals. See the file header. */
export function migrateTargetsToGoals(schedule: Schedule): Schedule {
  // Always read from the stamps the data came with, never from ones set here.
  // `syncMeta` is unvalidated at this point in the load.
  const stored = schedule.syncMeta?.updated;
  const stampOf = (key: string): number | undefined => {
    const at: unknown = stored?.[key];
    return typeof at === "number" && Number.isFinite(at) ? at : undefined;
  };
  const stamps: Record<string, number> = {};
  const touch: Touch = (key, sources) => {
    const newest = Math.max(0, ...sources.map((s) => stampOf(s) ?? 0));
    stamps[key] = Math.max(stamps[key] ?? 0, migratedStamp(stampOf(key), newest));
  };

  const out = STEPS.reduce((s, step) => step(s, touch), schedule);
  if (out === schedule) return schedule;
  return { ...out, syncMeta: { ...schedule.syncMeta, updated: { ...stored, ...stamps } } };
}
