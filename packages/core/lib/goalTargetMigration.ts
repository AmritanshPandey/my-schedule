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
import { DAYS, MAX_SCHEDULE_EVENTS, type DayKey } from "./scheduleConstants";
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

/** Rule 1: a plan with a target but no goal gets a goal of its own, completed if the plan is. */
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
        status: plan.status === "completed" ? "completed" : "active",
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

/** Where a task lives: the plan and the routine it names. */
type Home = Pick<Task, "planId" | "routineId">;

const homeKey = (t: Home) => JSON.stringify([t.planId, t.routineId ?? ""]);

/**
 * A copy moved to another home. One that leaves a plan for a routine takes the
 * plan's steps along, as in `intoRoutine`.
 */
function withHome(task: Task, home: Home, plansById: Map<string, Plan>): Task {
  const { routineId: _left, ...rest } = task;
  const left = task.planId !== home.planId ? plansById.get(task.planId) : undefined;
  return {
    ...rest,
    planId: home.planId,
    ...(home.routineId ? { routineId: home.routineId } : {}),
    ...(home.routineId && left?.items.length && task.subtasks === undefined
      ? { subtasks: left.items, subtaskMode: "checklist" as const }
      : {}),
  };
}

/**
 * The stamp of a record a merge repaired: above the copy it came from, so a
 * device still holding that copy can't undo the repair, and below the next whole
 * second, so any later edit wins.
 */
function repairedStamp(own: number): number {
  return own + (Math.floor(own) + 1 - own) / 2;
}

/**
 * How far apart the stamps of one edit's records can be. Each is its own, and one
 * changed twice in a second is stamped ahead of the clock (stampSchedule.ts).
 */
const ONE_EDIT_SECONDS = 60;

/**
 * Settle what a record-by-record merge can't see. A plan, its routine and each
 * weekday copy of its tasks merge separately, so one device's conversion and the
 * other's offline edits can leave them contradicting each other. In order:
 *
 * 1. Copies of one task name one plan and routine. A move writes every weekday
 *    copy and a tick writes one, so it is the side whose whole task was written
 *    later (by its oldest stamp) that decides, not the copy edited last. A side
 *    whose own copies disagree counts as holding its newest copy's. A plan or
 *    routine that is gone never wins over one that isn't.
 * 2. A routine a task still names is kept, though the other device deleted it.
 *    If neither device has it, the task goes back to the plan the routine came
 *    from, or stands alone: a missing routine would silence it.
 * 3. A plan that is paused or completed takes its tasks back from its routine,
 *    where they would be expected again, if a device stopped it while they were
 *    still on it. Not when the other device, its plan stopped too, has moved them
 *    to the routine since.
 * 4. A hidden plan shows again when it has milestones after all (dated by them),
 *    or an unfinished task that no device hiding it knew about. One they did
 *    know was finished when they hid it, even if its record has since been
 *    trimmed.
 * 5. A weekday copy that won with an edit made before its device saw the other's
 *    change to the plan takes the end that change gave the rest of the week: the
 *    plan's later end, or the one set when the paused plan was deleted.
 *
 * Every repaired record is stamped (`repairedStamp`). `sides` are the two
 * schedules that were merged; their order doesn't matter.
 */
export function settleConvertedPlans(merged: Schedule, sides: readonly Schedule[]): Schedule {
  // A side can come from a partial snapshot (see mergeSchedules).
  const tasksOf = (s: Schedule) => DAYS.flatMap((day) => s.activities?.[day] ?? []);
  const stampIn = (s: Schedule, key: string) => s.syncMeta?.updated?.[key] ?? 0;
  const plansById = new Map(merged.plans.map((p) => [p.id, p]));
  const stamps: Record<string, number> = {};
  const touch = (key: string, over = 0) => {
    stamps[key] = repairedStamp(Math.max(stampIn(merged, key), over));
  };

  let activities = merged.activities;
  const rehome = (homeFor: (task: Task) => Home | undefined) => {
    const next = { ...activities } as DayActivities;
    let changed = false;
    for (const day of DAYS) {
      next[day] = activities[day].map((task) => {
        const home = homeFor(task);
        if (!home || homeKey(home) === homeKey(task)) return task;
        changed = true;
        touch(taskKey(day, task.id));
        return withHome(task, home, plansById);
      });
    }
    if (changed) activities = next;
  };

  // 1. One home per task.
  const routineIds = new Set([merged, ...sides].flatMap((s) => (s.routines ?? []).map((r) => r.id)));
  const exists = (t: Home) => (!t.planId || plansById.has(t.planId)) && (!t.routineId || routineIds.has(t.routineId));
  type Claim = { home: Home; oldest: number; newest: number };
  const strongest = (claims: Claim[]) =>
    claims.reduce((a, b) => {
      const order = Number(exists(b.home)) - Number(exists(a.home)) || b.oldest - a.oldest || b.newest - a.newest;
      return order > 0 || (order === 0 && homeKey(b.home) < homeKey(a.home)) ? b : a;
    });
  const claims = new Map<string, Claim[]>();
  for (const side of sides) {
    const copies = new Map<string, Claim[]>();
    for (const day of DAYS) {
      for (const t of side.activities?.[day] ?? []) {
        const at = stampIn(side, taskKey(day, t.id));
        copies.set(t.id, [...(copies.get(t.id) ?? []), { home: t, oldest: at, newest: at }]);
      }
    }
    for (const [id, own] of copies) {
      const claim = { home: strongest(own).home, oldest: Math.min(...own.map((c) => c.oldest)), newest: Math.max(...own.map((c) => c.newest)) };
      claims.set(id, [...(claims.get(id) ?? []), claim]);
    }
  }
  const homes = new Map([...claims].map(([id, both]) => [id, strongest(both).home]));
  rehome((t) => homes.get(t.id));

  // 2. No task names a routine that isn't there.
  let routines = merged.routines ?? [];
  const have = new Set(routines.map((r) => r.id));
  const missing = new Set(DAYS.flatMap((d) => activities[d]).flatMap((t) => (t.routineId && !have.has(t.routineId) ? [t.routineId] : [])));
  for (const id of [...missing].sort()) {
    const side = sides.find((s) => s.routines?.some((r) => r.id === id));
    const routine = side?.routines?.find((r) => r.id === id);
    if (!side || !routine) continue;
    const key = entityKey(NS.routine, id);
    routines = [...routines, routine];
    missing.delete(id);
    touch(key, Math.max(stampIn(side, key), ...sides.map((s) => s.syncMeta?.deleted?.[key] ?? 0)));
  }
  if (missing.size > 0) {
    rehome((t) => {
      if (!t.routineId || !missing.has(t.routineId)) return undefined;
      const planId = planIdOfRoutine(t.routineId) ?? "";
      return { planId: t.planId || (plansById.has(planId) ? planId : "") };
    });
  }

  // 3. A stopped plan's tasks are not expected.
  const stoppedIn = (s: Schedule, planId: string) => {
    const plan = s.plans?.find((p) => p.id === planId);
    return !!plan && !isPlanRunning(plan);
  };
  // Moving a task to a routine writes every weekday copy; a tick or a one-day
  // edit writes one. Only an edit leaves a whole-second stamp: a conversion or a
  // repair doesn't.
  const movedSince = (s: Schedule, id: string, routineId: string, since: number) => {
    const held = DAYS.flatMap((day) =>
      (s.activities?.[day] ?? []).filter((t) => t.id === id).map((t) => ({ t, at: stampIn(s, taskKey(day, id)) })));
    return held.every(({ t, at }) => t.routineId === routineId && at > since) && held.some(({ at }) => Number.isInteger(at));
  };
  const stillStopped = (t: Task): string | undefined => {
    const planId = t.planId ? undefined : planIdOfRoutine(t.routineId);
    if (!planId || !stoppedIn(merged, planId)) return undefined;
    const held = sides.some((side) => {
      if (!stoppedIn(side, planId) || !tasksOf(side).some((x) => x.id === t.id && x.planId === planId)) return false;
      const stoppedAt = stampIn(side, entityKey(NS.plan, planId));
      return !sides.some((other) =>
        other !== side
        && stoppedIn(other, planId)
        && movedSince(other, t.id, t.routineId as string, stoppedAt));
    });
    return held ? planId : undefined;
  };
  rehome((t) => {
    const planId = stillStopped(t);
    return planId ? { planId } : undefined;
  });

  /** The end a task should have taken from a change to its plan, or undefined when its own stands. */
  const endFromPlan = (task: Task, day: DayKey, plans: Plan[]): string | undefined => {
    const until = task.activeUntil;
    const key = taskKey(day, task.id);
    const copies = () => sides.flatMap((side) => {
      const copy = side.activities?.[day]?.find((t) => t.id === task.id);
      return copy ? [{ side, until: copy.activeUntil, at: stampIn(side, key) }] : [];
    });
    const planIn = (s: Schedule, id: string) => s.plans?.find((p) => p.id === id);

    if (task.planId) {
      // Extended. Only a copy that still ended with the plan, by its own device's
      // account, follows: any other end is the person's (planTaskWindow.ts).
      const planEnd = plans.find((p) => p.id === task.planId)?.endDate;
      if (!until || !planEnd || planEnd <= until) return undefined;
      const won = copies().filter((c) => c.at === stampIn(merged, key) && c.until === until);
      return won.length > 0 && won.every((c) => planIn(c.side, task.planId)?.endDate === until) ? planEnd : undefined;
    }

    // Deleted while paused (planDeletion.ts). A device that has seen the deletion
    // and gave the task another end since did so on purpose.
    const planId = planIdOfRoutine(task.routineId);
    if (!planId || plansById.has(planId) || !sides.some((s) => planIn(s, planId))) return undefined;
    const all = copies();
    if (!all.some((c) => c.at === stampIn(merged, key) && planIn(c.side, planId))) return undefined;
    const ended = all.find((c) => {
      const deletedAt = c.side.syncMeta?.deleted?.[entityKey(NS.plan, planId)];
      return !!c.until && deletedAt !== undefined && !planIn(c.side, planId) && c.at >= deletedAt - ONE_EDIT_SECONDS;
    });
    return ended?.until && (!until || ended.until < until) ? ended.until : undefined;
  };

  // 4. A hidden plan with something left on it is shown.
  const known = new Map<string, Set<string>>();
  for (const side of sides) {
    const hiding = new Set((side.plans ?? []).filter((p) => p.convertedToRoutineId).map((p) => p.id));
    for (const t of tasksOf(side)) {
      if (hiding.has(t.planId)) known.set(t.planId, (known.get(t.planId) ?? new Set()).add(t.id));
    }
  }
  const needed = new Set(
    DAYS.flatMap((day) => activities[day])
      .filter((t) => t.planId && !known.get(t.planId)?.has(t.id) && !isFinishedOneOff(t))
      .map((t) => t.planId),
  );
  let plans = merged.plans;
  const resurfaced = (p: Plan) => !!p.convertedToRoutineId && (needed.has(p.id) || !!latestEnd(p.id, merged.milestones));
  if (plans.some(resurfaced)) {
    plans = plans.map((plan) => {
      if (!resurfaced(plan)) return plan;
      touch(entityKey(NS.plan, plan.id));
      const { convertedToRoutineId: _hidden, ...rest } = plan;
      const endDate = latestEnd(plan.id, merged.milestones);
      return endDate ? { ...rest, endDate } : rest;
    });
  }

  // 5. An end the winning copy hadn't heard of.
  const followed = { ...activities } as DayActivities;
  let endsChanged = false;
  for (const day of DAYS) {
    followed[day] = activities[day].map((task) => {
      const end = endFromPlan(task, day, plans);
      if (!end) return task;
      endsChanged = true;
      touch(taskKey(day, task.id));
      return { ...task, activeUntil: end };
    });
  }
  if (endsChanged) activities = followed;

  // One that won only a tie against a copy that hides it must not lose the next.
  for (const plan of plans) {
    const key = entityKey(NS.plan, plan.id);
    if (plan.convertedToRoutineId || key in stamps) continue;
    const tied = sides.some((s) => stampIn(s, key) === stampIn(merged, key) && s.plans?.some((p) => p.id === plan.id && p.convertedToRoutineId));
    if (tied) touch(key);
  }

  if (Object.keys(stamps).length === 0) return merged;
  const deleted = Object.fromEntries(Object.entries(merged.syncMeta?.deleted ?? {}).filter(([key]) => !(key in stamps)));
  return {
    ...merged,
    activities,
    plans,
    ...(routines === merged.routines ? {} : { routines }),
    syncMeta: {
      updated: { ...merged.syncMeta?.updated, ...stamps },
      ...(Object.keys(deleted).length > 0 ? { deleted } : {}),
    },
  };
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
