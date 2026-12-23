/**
 * The Goals tab: every goal with the plans and routines that serve it, then the
 * plans that serve none. A plan is listed exactly once.
 *
 * A goal and its only plan often share a name (a plan with a target was given a
 * goal named after it, goalTargetMigration.ts). `merged` is that plan, so the
 * list can show the pair as one item. Nothing stored changes.
 *
 * Pure and React-free.
 */

import type { Goal, Milestone, Plan, Ritual, Routine, Schedule } from "./scheduleTypes";
import { formatDateShort, localISODate } from "./dateUtils";
import { plansForGoal } from "./goalMutations";
import { calculateGoalProgress, type GoalProgressState } from "./goalProgress";
import { goalFinishTracker, listedPlans } from "./goalTarget";
import { isPlanRunning, planLifecycleLabel } from "./planLifecycle";
import { routinesForGoal } from "./planTasks";
import { resolveMilestoneStatus } from "./roadmapDates";
import { addRoutine } from "./routines";
import { figurePlaces, formatFigure } from "./trackerDisplay";
import { buildTrackerStat } from "./trackerStats";

export interface GoalGroup {
  goal: Goal;
  progress: GoalProgressState;
  target: GoalTargetReading | null;
  plans: Plan[];
  routines: Routine[];
  /** The goal's only plan, when it has the goal's name and nothing else serves the goal. */
  merged: Plan | null;
}

export interface GoalTargetReading {
  /** "30.8 of 35 km", or what to reach when nothing is logged yet. */
  text: string;
  /** 0 to 100, or null when there is nothing to measure yet. */
  pct: number | null;
}

/** Whether a goal and something under it carry the same name. */
export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The goal's only plan when the two read as one thing. */
export function mergedPlan(goal: Goal, plans: readonly Plan[], routines: readonly Routine[]): Plan | null {
  return plans.length === 1 && routines.length === 0 && sameName(plans[0].title, goal.title) ? plans[0] : null;
}

export function goalTargetReading(schedule: Schedule, goalId: string, now: Date = new Date()): GoalTargetReading | null {
  const target = schedule.goals.find((g) => g.id === goalId)?.target;
  if (target?.kind === "done") return { text: "Just get it done", pct: null };
  const tracker = goalFinishTracker(schedule, goalId);
  if (target?.kind !== "metric" || !tracker) return null;
  const stat = buildTrackerStat(tracker, schedule.goals, schedule.metricEntries, localISODate(now), schedule.preferences?.startDate);
  const places = figurePlaces(stat);
  const unit = tracker.unit ? ` ${tracker.unit}` : "";
  const goalFigure = `${formatFigure(target.value, places)}${unit}`;
  // A daily tracker starts over each day, so it has no standing value.
  if (stat.isDaily || stat.latestValue === null) return { text: `Reach ${goalFigure}`, pct: null };
  const latest = formatFigure(stat.latestValue, places);
  return {
    text: target.direction === "decrease_good" ? `${latest}${unit} now, down to ${goalFigure}` : `${latest} of ${goalFigure}`,
    pct: stat.percent,
  };
}

function groupOf(schedule: Schedule, goal: Goal, now: Date): GoalGroup {
  const plans = plansForGoal(schedule, goal.id);
  const routines = routinesForGoal(schedule, goal.id, localISODate(now));
  return {
    goal,
    progress: calculateGoalProgress(schedule, goal, now),
    target: goalTargetReading(schedule, goal.id, now),
    plans,
    routines,
    merged: mergedPlan(goal, plans, routines),
  };
}

export function selectGoalGroups(
  schedule: Schedule,
  now: Date = new Date(),
): { active: GoalGroup[]; finished: GoalGroup[]; unlinkedPlans: Plan[] } {
  const goals = schedule.goals ?? [];
  const ids = new Set(goals.map((g) => g.id));
  const groups = goals.map((goal) => groupOf(schedule, goal, now));
  const isFinished = ({ goal }: GoalGroup) => goal.status === "completed" || goal.status === "archived";
  return {
    active: groups.filter((g) => !isFinished(g)),
    finished: groups.filter(isFinished),
    unlinkedPlans: listedPlans(schedule.plans).filter((p) => !p.goalId || !ids.has(p.goalId)),
  };
}

/** A plan under its goal: its own name, or what it is when that only repeats the goal's. */
export function planRowLabel(goal: Goal, plan: Plan): string {
  if (!sameName(plan.title, goal.title)) return plan.title;
  return plan.endDate ? `Plan until ${formatDateShort(plan.endDate)}` : "Plan";
}

export function routineRowLabel(goal: Goal, routine: Routine): string {
  return sameName(routine.title, goal.title) ? "Routine" : routine.title;
}

/** "Next: Tiles, Sep 25", or that its day is today or gone. */
export function milestoneLine(milestone: Pick<Milestone, "title" | "plannedEndDate">, todayISO: string): string {
  const day = formatDateShort(milestone.plannedEndDate);
  const due = milestone.plannedEndDate === todayISO ? "due today" : milestone.plannedEndDate < todayISO ? `was due ${day}` : day;
  return `Next: ${milestone.title}, ${due}`;
}

/** What comes next on a plan, in one line. */
export function planNextLine(schedule: Schedule, plan: Plan, now: Date = new Date()): string {
  if (!isPlanRunning(plan)) return planLifecycleLabel(plan);
  const today = localISODate(now);
  const all = (schedule.milestones ?? []).filter((m) => m.planId === plan.id);
  if (all.length === 0) return "No milestones yet";
  const next = all
    .filter((m) => resolveMilestoneStatus(m, today) !== "completed")
    .sort((a, b) => a.plannedEndDate.localeCompare(b.plannedEndDate))[0];
  if (!next) return "All milestones done";
  return milestoneLine(next, today);
}

/** The routine task a goal's routine row opens, or null when it has none left. */
export function routineTaskId(schedule: Pick<Schedule, "activities">, routineId: string): string | null {
  return Object.values(schedule.activities).flat().find((t) => t.routineId === routineId)?.id ?? null;
}

/** `addRoutine`, with the new routine working toward a goal. No goal is a plain `addRoutine`. */
export function addRoutineToGoal(
  data: Omit<Ritual, "id">,
  goalId: string | null | undefined,
  onId?: (taskId: string) => void,
  now: Date = new Date(),
): (prev: Schedule) => Schedule {
  return (prev) => {
    const next = addRoutine(data, onId, now)(prev);
    if (!goalId || !next.goals.some((g) => g.id === goalId)) return next;
    const known = new Set((prev.routines ?? []).map((r) => r.id));
    return { ...next, routines: next.routines?.map((r) => (known.has(r.id) ? r : { ...r, goalId })) };
  };
}
