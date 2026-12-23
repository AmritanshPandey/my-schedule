/**
 * Derived Goal progress — the rollup that turns a Goal from a label into a
 * measurable outcome.
 *
 * A Goal deliberately stores nothing about its own progress (see the `Goal`
 * interface in lib/useScheduleDB.ts): the authoritative relationship is
 * `Plan.goalId`, so everything here is computed downward — goal → its plans →
 * their milestones → the existing milestone health engine. Nothing is stored
 * and nothing is written; like lib/milestoneHealth.ts and lib/planProgress.ts
 * this is a pure read-only layer recomputed on render, so it can never drift
 * from the tasks and trackers it summarizes.
 *
 * It deliberately adds no new signal of its own. The verdict is
 * lib/health.ts's `goalHealth`, the same measure its plans and milestones use,
 * and every number comes from `calculateMilestoneState`, so a goal can't
 * disagree with the rows underneath it.
 *
 * Pure and React-free, so it is unit-testable directly.
 */

import type { Goal, Milestone, Plan, Schedule } from "./scheduleTypes";
import { plansForGoal } from "./goalMutations";
import { isPlanRunning } from "./planLifecycle";
import { routinesForGoal } from "./planTasks";
import { goalHealth, healthFromMilestone, milestoneStateOf, needsAttention, type Health } from "./health";
import { resolveMilestoneStatus } from "./roadmapDates";
import { localISODate, formatDateShort } from "./dateUtils";

// ── Types ─────────────────────────────────────────────────────────────────────

/**
 * Goal-level health: the shared words (lib/health.ts) plus two that aren't
 * verdicts. `no_plans` is a goal with nothing to measure yet, a setup gap, and
 * `paused` is one whose plans are all on hold.
 */
export type GoalHealth = Health | "no_plans" | "paused";

export interface GoalNextMilestone {
  milestone: Milestone;
  plan: Plan;
  /** Whole days until `plannedEndDate`. Negative = already past it. */
  daysUntil: number;
}

export interface GoalProgressState {
  goalId: string;
  health: GoalHealth;
  /** Listed plans pointing at this goal via `Plan.goalId`, paused ones included. */
  planCount: number;
  /**
   * How many of those are paused. Paused plans contribute no milestones to
   * the rollup — a goal must not read "off track" because of work the user
   * explicitly put on hold — so this is reported separately to keep
   * `planCount` factually honest.
   */
  pausedPlanCount: number;
  /**
   * Routines working toward this goal with no listed plan behind them
   * (`routinesForGoal`). They have no milestones to measure, but a goal that
   * has one isn't waiting to be set up.
   */
  routineCount: number;
  /** Milestones across all those plans. */
  milestoneTotal: number;
  milestonesCompleted: number;
  /** Milestones currently reading behind or off track — the actionable count. */
  milestonesOffTrack: number;
  /**
   * False = nothing measurable is linked yet (no plans, or plans with no
   * milestones). Callers must render setup guidance rather than a 0% bar,
   * which would read as failure where there is simply nothing to measure.
   */
  hasData: boolean;
  /**
   * 0-100, the equal-weight mean of each milestone's own headline progress.
   * Equal weight (rather than by duration) is a deliberate legibility choice:
   * "3 of 6 milestones' worth of progress" is a sentence a user can verify by
   * looking at the list. Null — never a false 0 — when nothing is measurable.
   */
  progress: number | null;
  /** The soonest unfinished milestone across the goal's plans. */
  nextMilestone: GoalNextMilestone | null;
  /** Whole days until `goal.targetDate`. Negative = past it. Null = no target set. */
  daysToTarget: number | null;
  /** A sentence referencing this goal's real counts and dates — never canned. */
  statusMessage: string;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Whole days between two ISO dates (b - a), via UTC noon to dodge DST. */
function daysBetweenISO(a: string, b: string): number {
  const toUTC = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), 12);
  return Math.round((toUTC(b) - toUTC(a)) / 86_400_000);
}

function buildStatusMessage(
  state: Omit<GoalProgressState, "statusMessage">,
  goal: Goal,
  reason = "",
  decidedByMilestone = false,
): string {
  const { health, planCount, milestoneTotal, milestonesCompleted, milestonesOffTrack, nextMilestone, daysToTarget } = state;

  if (goal.status === "completed") return "Goal completed.";
  if (goal.status === "archived") return "Archived.";
  if (goal.status === "paused") return "Paused — nothing is being tracked while this is on hold.";

  if (health === "no_plans" || health === "paused") {
    const { routineCount } = state;
    if (routineCount > 0 && state.pausedPlanCount === planCount) {
      const next =
        planCount === 0
          ? "Link a plan with milestones to measure progress."
          : planCount === 1
            ? "Its only plan is paused."
            : `All ${planCount} linked plans are paused.`;
      return `${routineCount} ongoing routine${routineCount === 1 ? "" : "s"} working toward this goal. ${next}`;
    }
    if (planCount === 0) return "No plans linked yet — link a plan to start tracking this goal.";
    // Every linked plan is on hold. Saying "no milestones yet" here would be a
    // lie about the cause and would push the user to add milestones they
    // already have.
    if (state.pausedPlanCount === planCount) {
      return planCount === 1
        ? "Its only plan is paused — nothing is being tracked until you resume it."
        : `All ${planCount} linked plans are paused — nothing is being tracked until you resume one.`;
    }
    return `${planCount} plan${planCount === 1 ? "" : "s"} linked, but no milestones yet — add milestones to track progress.`;
  }

  const target = goal.targetDate ? formatDateShort(goal.targetDate) : null;
  const targetClause =
    daysToTarget === null || target === null
      ? ""
      : daysToTarget < 0
        ? ` Your ${target} target passed ${Math.abs(daysToTarget)} day${Math.abs(daysToTarget) === 1 ? "" : "s"} ago.`
        : ` ${daysToTarget} day${daysToTarget === 1 ? "" : "s"} until your ${target} target.`;

  if (health === "done") {
    return `All ${milestoneTotal} milestone${milestoneTotal === 1 ? "" : "s"} done. Mark the goal complete when you're ready.`;
  }

  // Judged on its work or its own figure, with no milestones to count. Milestones need a running plan.
  if (milestoneTotal === 0) return `${reason}${planCount > state.pausedPlanCount ? " Add milestones to measure progress." : ""}${targetClause}`;

  const next = nextMilestone ? ` Next up: "${nextMilestone.milestone.title}".` : "";
  if (health === "not_started") return `Nothing started yet.${next}${targetClause}`;

  const done = `${milestonesCompleted} of ${milestoneTotal} milestones done`;
  if (health === "too_early") return `Too early to say. ${done}.${next}${targetClause}`;
  if (health === "on_pace") return `You're on pace, with ${done}.${next}${targetClause}`;

  // Behind or off track: name the milestones when they're why, else the reason.
  if (decidedByMilestone && milestonesOffTrack > 0) {
    return `${done}, and ${milestonesOffTrack} ${milestonesOffTrack === 1 ? "is" : "are"} off pace.${next}${targetClause}`;
  }
  return `${reason} ${done}.${next}${targetClause}`;
}

/** What is linked to the goal, for a goal row: "2 plans", "1 routine", "1 plan · 1 routine". */
export function goalWorkLabel({ planCount, routineCount }: Pick<GoalProgressState, "planCount" | "routineCount">): string {
  const plans = `${planCount} ${planCount === 1 ? "plan" : "plans"}`;
  if (routineCount === 0) return plans;
  const routines = `${routineCount} ${routineCount === 1 ? "routine" : "routines"}`;
  return planCount === 0 ? routines : `${plans} · ${routines}`;
}

/** Whether the goal's health says anything: "Not set up" would be wrong for one with a routine at work. */
export function showsGoalHealth({ health, routineCount }: Pick<GoalProgressState, "health" | "routineCount">): boolean {
  return health !== "no_plans" || routineCount === 0;
}

// ── Top-level selector ───────────────────────────────────────────────────────

/**
 * Roll a Goal's linked plans up into one progress state.
 *
 * Takes the whole `Schedule` (rather than pre-resolved plans) because the
 * milestone engine needs activities, trackers and metric entries anyway, and
 * making the caller assemble those is how the two surfaces drift apart.
 */
export function calculateGoalProgress(
  schedule: Schedule,
  goal: Goal,
  now: Date = new Date(),
): GoalProgressState {
  const todayISO = localISODate(now);
  const plans = plansForGoal(schedule, goal.id);
  // Only running plans feed the rollup; see `pausedPlanCount`.
  const runningPlans = plans.filter(isPlanRunning);
  const plansById = new Map(runningPlans.map((p) => [p.id, p]));

  const milestones = (schedule.milestones ?? []).filter((m) => plansById.has(m.planId));

  const base = {
    goalId: goal.id,
    planCount: plans.length,
    pausedPlanCount: plans.length - runningPlans.length,
    routineCount: routinesForGoal(schedule, goal.id, todayISO).length,
    milestoneTotal: milestones.length,
    daysToTarget: goal.targetDate ? daysBetweenISO(todayISO, goal.targetDate) : null,
  };

  const verdict = goalHealth(schedule, goal, now);

  // Plans with work but no milestones still have a verdict, the one their own
  // cards show. With nothing to judge, it's a setup gap (or on hold).
  const judged = needsAttention(verdict.health) || verdict.health === "on_pace" || verdict.health === "too_early";
  if (milestones.length === 0) {
    // On hold, not waiting to be set up. A routine at work means it isn't on hold.
    const onHold = runningPlans.length === 0 && base.routineCount === 0 && plans.some((p) => p.status === "paused");
    const empty: Omit<GoalProgressState, "statusMessage"> = {
      ...base,
      health: goal.status === "completed" ? "done" : onHold ? "paused" : judged ? verdict.health : "no_plans",
      milestonesCompleted: 0,
      milestonesOffTrack: 0,
      hasData: false,
      progress: null,
      nextMilestone: null,
    };
    return { ...empty, statusMessage: buildStatusMessage(empty, goal, verdict.reason) };
  }

  const states = milestones.map((milestone) => ({
    milestone,
    plan: plansById.get(milestone.planId)!,
    state: milestoneStateOf(schedule, milestone, now)!,
  }));

  const milestonesCompleted = states.filter(({ state }) => state.health === "completed").length;
  const milestonesOffTrack = states.filter(
    ({ state }) => needsAttention(healthFromMilestone(state.health)),
  ).length;

  // A completed milestone is 100% by definition — its own `overallProgress`
  // can still be null when it was finished without linked tasks or a tracker,
  // and letting that null drop out of the mean would make finishing a
  // milestone *lower* the goal's percentage.
  const contributions = states
    .map(({ state }) => (state.health === "completed" ? 100 : state.overallProgress))
    .filter((value): value is number => value !== null);

  const progress =
    contributions.length > 0
      ? Math.round(contributions.reduce((sum, v) => sum + v, 0) / contributions.length)
      : null;

  const nextMilestone =
    states
      .filter(({ milestone }) => resolveMilestoneStatus(milestone, todayISO) !== "completed")
      .sort((a, b) => a.milestone.plannedEndDate.localeCompare(b.milestone.plannedEndDate))
      .map(({ milestone, plan }) => ({
        milestone,
        plan,
        daysUntil: daysBetweenISO(todayISO, milestone.plannedEndDate),
      }))[0] ?? null;

  const health: GoalHealth = goal.status === "completed" ? "done" : verdict.health;

  const resolved: Omit<GoalProgressState, "statusMessage"> = {
    ...base,
    health,
    milestonesCompleted,
    milestonesOffTrack,
    hasData: true,
    progress,
    nextMilestone,
  };

  return { ...resolved, statusMessage: buildStatusMessage(resolved, goal, verdict.reason, verdict.milestoneId !== null) };
}

/** Whether this goal is worth surfacing in a "needs attention" context. */
export function goalNeedsAttention(state: GoalProgressState): boolean {
  return needsAttention(state.health);
}
