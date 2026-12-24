/**
 * The Overview screen's read model, shared by all three shells: desktop web
 * (components/OverviewDashboard.tsx), the mobile PWA (components/ios/IOSOverview.tsx)
 * and native iOS (apps/native/src/components/ios/IOSOverview.tsx).
 *
 * Every surface answers the same questions in the same order (see
 * docs/superpowers/specs/2026-10-31-overview-redesign-plan.md):
 * Next → Fix → Status → Goals → Patterns. Fix is selectNeedsAttention and
 * the check-ins card; Patterns is the pattern engine in ./intelligence. This
 * module owns the other three, so the shells only decide how deep to show
 * each answer and can no longer drift on what the numbers mean.
 *
 * Pure and React-free so it can be unit-tested directly.
 */

import { isOffTracking, trackingScope } from "./vacation";
import type { DayKey, Goal, Milestone, Plan, Ritual, Schedule, Session, Task } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { addDaysToISO, localISODate } from "./dateUtils";
import { formatDisplayTime, parseTimeToMinutes, toScheduleDayMinutes } from "./timeUtils";
import { headline, sessionState, sessionsForDate, type SessionState } from "./sessions";
import { isPlanRunning } from "./planLifecycle";
import { listedPlans } from "./goalTarget";
import { goalTargetReading, mergedPlan, milestoneLine } from "./goalGroups";
import { plansForGoal } from "./goalMutations";
import { routinesForGoal } from "./planTasks";
import { getPlanCardStats } from "./planInsights";
import { getSlots } from "./taskMutations";
import { getTaskCheckableItems, getTaskSubtaskSummary, isTaskCompleted, isTaskResolved, isTrackedTask, phaseProgress, primarySlotIndex, resolveTaskState, type TaskState } from "./taskCompletion";
import { expectedTasks } from "./dayTasks";
import { anytimeGoesFirst, selectTodayTasks } from "./todayTasks";
import { computeExecutionTrend } from "./executionAnalytics";
import { collectOccurrences, occurrenceKey } from "./taskProgress";
import { calculateExecutionStreak, type ExecutionStreak } from "./consistency/calculateExecutionStreak";
import { ritualScheduledOnDate } from "./consistency/calculateRitualStreak";
import { completedRitualIdsOn, isSentinelRow } from "./consistency/ritualDayStatus";
import { goalHealth, HEALTH_LABEL, HEALTH_RANK, healthFromMilestone, milestoneStateOf, needsAttention, planHealth, type HealthReading } from "./health";
import type { MilestoneState } from "./milestoneHealth";
import { taskDurationMinutes } from "./intelligence/taskStats";
import { categoriesById, taskIdentity } from "./taskIdentity";
import { describeRecurrence } from "./ritualRecurrence";
import { routineGoalLabel } from "./routineDetails";
import { buildTrackerStat, type TrackerStat } from "./trackerStats";
import { buildCheckIn, type CheckInState } from "./trackerCadence";
import { paceNarrative } from "./paceModel";
import { currentRituals, routinesOf } from "./routines";

// ── Status ramp ──────────────────────────────────────────────────────────────

export type StatusTone = "good" | "warn" | "bad" | "none";

/**
 * The one status ramp every Overview instrument reads on (DESIGN.md, "The
 * Instruments"): green ≥70, amber 40–69, rose below 40. Zero is "none", not
 * "bad" — an untouched bar is grey rather than shouting at a day that hasn't
 * started.
 */
export function statusTone(pct: number): StatusTone {
  if (pct >= 70) return "good";
  if (pct >= 40) return "warn";
  if (pct > 0) return "bad";
  return "none";
}

function ratioPct(done: number, total: number): number {
  return total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0;
}

/** "45m", "2h", "1h 30m" — the remaining-time figure beside Next up. */
export function formatMinutesBrief(minutes: number): string {
  if (minutes <= 0) return "0m";
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}

// ── Next ─────────────────────────────────────────────────────────────────────

export type NextUp =
  | {
      kind: "task";
      task: Task;
      plan: Plan | null;
      /** "9:30 AM", or "" for an untimed task. */
      timeLabel: string;
      /** Set for a multi-slot task: the first slot still open. Completing it goes through toggleSlot. */
      slotIndex?: number;
      /** Ids to pass to the shell's mark-done handler (same as TodayTaskList). */
      checkableIds: string[];
      /** Open tasks left today, including this one. */
      openCount: number;
      remainingMinutes: number;
      done: number;
      total: number;
    }
  | {
      kind: "session";
      session: Session;
      plan: Plan | null;
      /** "6:00 PM", or "" for an any-time session. */
      timeLabel: string;
      openCount: number;
      remainingMinutes: number;
      done: number;
      total: number;
    }
  | { kind: "day-done"; done: number; total: number }
  | { kind: "empty" };

/**
 * The one thing to do now. Timed work goes in time order, and an any-time task
 * fills the gap until the next timed one is close (anytimeGoesFirst). Missed
 * tasks count as resolved — they belong to Needs attention, not to "next".
 */
export function selectNextUp(schedule: Schedule, todayISO: string, todayKey: DayKey, nowMinutes?: number): NextUp {
  const today = selectTodayTasks(schedule, todayISO, todayKey);
  const { tasks } = today;
  // Today's sessions sit alongside tasks; a skipped one is off the list.
  const sessions = sessionsForDate(schedule, todayISO).filter((s) => s.status !== "skipped");
  const openSessions = sessions.filter((s) => s.status === "planned");
  const done = today.done + sessions.filter((s) => s.status === "done").length;
  const total = today.total + sessions.length;
  if (total === 0) return { kind: "empty" };

  const plansById = new Map(schedule.plans.map((plan) => [plan.id, plan]));
  const planFor = (task: Task) => (task.planId ? plansById.get(task.planId) ?? null : null);
  const open = tasks.filter((task) => !isTaskResolved(task, getTaskSubtaskSummary(task, planFor(task)).totalCount));
  if (open.length === 0 && openSessions.length === 0) return { kind: "day-done", done, total };

  const openCount = open.length + openSessions.length;
  const remainingMinutes =
    open.reduce((sum, item) => sum + taskDurationMinutes(item), 0) +
    openSessions.reduce((sum, s) => sum + (s.estimatedMinutes ?? 0), 0);
  const startOf = (time: string | undefined) => {
    const minutes = parseTimeToMinutes(time ?? "");
    return minutes === null ? null : toScheduleDayMinutes(minutes);
  };
  const taskStartOf = (task: Task) => (task.allDay ? null : startOf(nextSlotStart(task)));
  const timedTask = open
    .filter((task) => taskStartOf(task) !== null)
    .reduce<Task | undefined>((first, task) => (first && taskStartOf(first)! <= taskStartOf(task)! ? first : task), undefined);
  const anytimeTask = open.find((task) => taskStartOf(task) === null);
  const timedSession = openSessions.find((s) => startOf(s.startTime) !== null);
  const taskStart = timedTask ? taskStartOf(timedTask) : null;
  const sessionStart = timedSession ? startOf(timedSession.startTime) : null;
  // The first timed thing: a run only when it starts before the first task.
  const sessionLeads = sessionStart !== null && (taskStart === null || sessionStart < taskStart);
  const timedStart = sessionLeads ? sessionStart : taskStart;
  const anytimeSession = openSessions.find((s) => startOf(s.startTime) === null);
  const useAnytime = !!(anytimeTask || anytimeSession) && anytimeGoesFirst(timedStart, nowMinutes);
  const task = useAnytime ? anytimeTask : sessionLeads ? undefined : timedTask;
  const firstSession = useAnytime ? anytimeSession : timedSession;
  if (!task && firstSession) {
    return {
      kind: "session",
      session: firstSession,
      plan: plansById.get(firstSession.planId) ?? null,
      timeLabel: formatDisplayTime(firstSession.startTime),
      openCount,
      remainingMinutes,
      done,
      total,
    };
  }

  if (!task) return { kind: "day-done", done, total }; // unreachable: something is open
  const plan = planFor(task);
  const slotIndex = primarySlotIndex(task);
  const startTime = nextSlotStart(task);

  return {
    kind: "task",
    task,
    plan,
    timeLabel: task.allDay ? "" : formatDisplayTime(startTime),
    slotIndex,
    checkableIds: getTaskCheckableItems(task, plan).map((item) => item.id),
    openCount,
    remainingMinutes,
    done,
    total,
  };
}

/** The start time of a task's first open slot, or its last once all are ticked. */
function nextSlotStart(task: Task): string {
  const slots = getSlots(task);
  return slots.length <= 1 ? task.startTime : slots[phaseProgress(task).nextIndex].startTime;
}

// ── Status ───────────────────────────────────────────────────────────────────

/** The shared words (lib/health.ts), so "Behind" means the same on every card. */
export type WeekVerdict = "on_pace" | "behind" | "off_track";

export interface WeekDayStatus {
  day: DayKey;
  /** "Mon" … "Sun". */
  label: string;
  dateISO: string;
  done: number;
  /** Occurrences recorded as missed on that date (auto-miss rollover or by hand). */
  missed: number;
  /** Occurrences partly done once their day was over. Never in `missed`. */
  partial: number;
  /** Done plus each partly done occurrence's share — what the bar shows. */
  credit: number;
  total: number;
  pct: number;
  isToday: boolean;
  isFuture: boolean;
}

export interface WeekStatus {
  /** Monday-first. */
  days: WeekDayStatus[];
  /** Whole-week task completion (the figure the week bars add up to). */
  tasksPct: number;
  tasksDone: number;
  tasksTotal: number;
  /** Routine follow-through, Monday through today. */
  routinesPct: number;
  /** The counts behind routinesPct ("7/12"). */
  routinesDone: number;
  routinesTotal: number;
  /** This week so far against the same days last week, in points; null when
   *  there's no fair comparison (computeExecutionTrend.deltaPct). */
  vsLastWeekPct: number | null;
  /** Missed tasks this week — the same number the execution trend reports. */
  /** Partly done this week, days that are over — never counted in missed. */
  partial: number;
  missed: number;
  streak: ExecutionStreak;
  /**
   * How the week is going so far: done ÷ (done + partial + missed), with each
   * partly done occurrence worth its share, over recorded
   * outcomes only. Work still open today isn't late yet, and a past day with
   * nothing recorded proves nothing either way — the weekday buckets carry no
   * creation date, so a task added this morning would otherwise read as five
   * days missed. Null until a day before today has something done or missed:
   * today's ticks alone would read as 100%.
   */
  verdict: WeekVerdict | null;
  /** Why there is no verdict yet; null when there is one. */
  verdictNote: string | null;
  verdictPct: number;
  /** False when the week has no tasks and no routines at all. */
  hasData: boolean;
}

const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const WEEK_VERDICT_LABEL: Record<WeekVerdict, string> = HEALTH_LABEL;

export function selectWeekStatus(schedule: Schedule, todayISO: string): WeekStatus {
  const plansById = new Map(schedule.plans.map((plan) => [plan.id, plan]));
  const trackingStart = trackingScope(schedule.preferences);
  const todayIdx = new Date(`${todayISO}T00:00:00`).getDay();
  const monday = addDaysToISO(todayISO, -((todayIdx + 6) % 7));

  const occurrences = collectOccurrences(schedule);

  const days: WeekDayStatus[] = DAYS.map((day, i) => {
    // Commitments never count. This keeps the desktop week bar's long-standing
    // occurrence behaviour (no isTaskScheduledOn) so no existing number moves,
    // except that another week's one-off, a skipped session and a day outside
    // the task's own dates aren't due here.
    const dateISO = addDaysToISO(monday, i);
    // A day before the tracking start, or on a vacation, isn't part of the
    // record at all.
    const tracked = !isOffTracking(trackingStart, dateISO);
    const listed = tracked ? expectedTasks(schedule, dateISO, day, todayISO).filter(isTrackedTask) : [];
    const isToday = dateISO === todayISO;
    const outcome = (task: Task) => occurrences.get(occurrenceKey(task.id, dateISO));
    const isDone = (task: Task) =>
      isToday
        ? isTaskCompleted(task, getTaskSubtaskSummary(task, task.planId ? plansById.get(task.planId) ?? null : null).totalCount)
        : outcome(task)?.state === "done";
    const elsewhere = (task: Task) => (task.recurrence?.type === "once" && task.recurrence.dateISO !== dateISO) ||
      (!!task.activeFrom && dateISO < task.activeFrom) ||
      (!!task.activeUntil && dateISO > task.activeUntil) ||
      !!task.exceptions?.[dateISO]?.skipped;
    const tasks = listed.filter((task) => !elsewhere(task) || isDone(task));
    // Sessions count like tasks: done is done, a planned one whose day has
    // passed is missed, a skipped one is off the list.
    const sessions = tracked ? sessionsForDate(schedule, dateISO).filter((s) => s.status !== "skipped") : [];
    const sessionsDone = sessions.filter((s) => s.status === "done").length;
    const sessionsMissed = sessions.filter((s) => sessionState(s, todayISO) === "missed").length;
    const done = tasks.filter(isDone).length + sessionsDone;
    const missed =
      tasks.filter((task) => !isDone(task) && (isToday ? !!task.missed : outcome(task)?.state === "missed")).length + sessionsMissed;
    const partials = tasks.filter((task) => !isDone(task) && outcome(task)?.state === "partial");
    const credit = done + partials.reduce((sum, task) => sum + (outcome(task)?.credit ?? 0), 0);
    const total = tasks.length + sessions.length;
    return {
      day,
      label: DAY_SHORT[i],
      dateISO,
      done,
      missed,
      partial: isToday ? 0 : partials.length,
      credit,
      total,
      pct: ratioPct(credit, total),
      isToday,
      isFuture: dateISO > todayISO,
    };
  });

  const tasksTotal = days.reduce((sum, day) => sum + day.total, 0);
  const tasksDone = days.reduce((sum, day) => sum + day.done, 0);
  const tasksCredit = days.reduce((sum, day) => sum + day.credit, 0);

  let routinesDue = 0;
  let routinesDone = 0;
  for (const { dateISO } of days) {
    if (dateISO > todayISO) continue;
    const scheduled = routinesOf(schedule).rituals.filter((ritual) =>
      ritualScheduledOnDate(ritual, dateISO, trackingScope(schedule.preferences)),
    );
    routinesDue += scheduled.length;
    // trackingType-aware: a half-logged quantity routine is not done.
    const doneOn = completedRitualIdsOn(routinesOf(schedule).rituals, routinesOf(schedule).ritualCompletions, dateISO);
    routinesDone += scheduled.filter((ritual) => doneOn.has(ritual.id)).length;
  }

  let judgedDue = 0;
  let judgedDone = 0;
  for (const day of days) {
    if (day.isFuture) continue;
    // Today's open work isn't late yet, so only what's finished is judged.
    judgedDone += day.isToday ? day.done : day.credit;
    judgedDue += day.done + day.partial + day.missed;
  }
  const verdictPct = ratioPct(judgedDone, judgedDue);
  const dayFinished = days.some((day) => day.dateISO < todayISO && day.done + day.partial + day.missed > 0);
  const tone = statusTone(verdictPct);
  const trend = computeExecutionTrend(schedule, 8, new Date(`${todayISO}T12:00:00`));
  const verdict: WeekVerdict | null =
    !dayFinished ? null : tone === "good" ? "on_pace" : tone === "warn" ? "behind" : "off_track";

  return {
    days,
    tasksPct: ratioPct(tasksCredit, tasksTotal),
    tasksDone,
    tasksTotal,
    routinesPct: ratioPct(routinesDone, routinesDue),
    routinesDone,
    routinesTotal: routinesDue,
    vsLastWeekPct: trend.deltaPct,
    missed: trend.currentMissed,
    partial: trend.currentPartial,
    streak: calculateExecutionStreak(schedule, todayISO),
    verdict,
    verdictNote: verdict ? null : judgedDue > 0 ? "Too early to say. A verdict comes once a day is finished." : "Fresh week. Nothing finished yet.",
    verdictPct,
    hasData: tasksTotal > 0 || routinesDue > 0,
  };
}

/** What one day of the week says out loud, on every surface that draws it. */
export function weekDayReading(day: WeekDayStatus): string {
  if (day.total === 0) return `${day.label}: nothing planned`;
  if (day.isFuture && day.done === 0) return `${day.label}: ${day.total} planned`;
  return `${day.label}: ${day.done} of ${day.total} done${day.partial ? `, ${day.partial} partly done` : ""}${day.missed ? `, ${day.missed} missed` : ""}`;
}

/**
 * The week in counts that add up to the headline: verdictPct is done (plus
 * partial credit) over done + partly done + missed, and what's left is still
 * to go. A past day with nothing recorded is in none of them. Zeros are left
 * out, except done.
 */
export function weekTally(days: WeekDayStatus[]): { count: number; label: string }[] {
  const sum = (of: (day: WeekDayStatus) => number) => days.reduce((n, day) => n + of(day), 0);
  const open = (day: WeekDayStatus) => (day.isToday || day.isFuture ? day.total - day.done - day.partial - day.missed : 0);
  return [
    { count: sum((d) => d.done), label: "done" },
    { count: sum((d) => d.partial), label: "partly done" },
    { count: sum((d) => d.missed), label: "missed" },
    { count: sum(open), label: "to go" },
  ].filter((part) => part.label === "done" || part.count > 0);
}

// ── Goals ────────────────────────────────────────────────────────────────────

export interface GoalPaceRow {
  /** The goal's name, or the plan's when it serves none. */
  title: string;
  /** The goal this row is for. Null for a plan with no goal. */
  goal: Goal | null;
  /** Whether a tap opens the goal. False when the goal and its only plan are one item. */
  opensGoal: boolean;
  /** The plan with no goal, or the goal's plan doing worst: whose milestone this is. */
  plan: Plan;
  /** The goal's verdict, or the plan's when it has no goal (lib/health.ts). */
  health: HealthReading;
  /** The milestone holding the plan back, else the earliest unfinished one in roadmap order. Null = none left / none at all. */
  milestone: Milestone | null;
  state: MilestoneState | null;
  /** The milestone in one line, as the Goals tab words it. */
  next: string | null;
  /** The goal's target, as on the Goals tab; without one to measure, the milestone's own progress, and the label says so. */
  progress: { pct: number; label: string } | null;
  milestonesDone: number;
  milestonesTotal: number;
  /** % of days with at least one task done (calculateConsistency). */
  consistency: number;
  /** When the plan (or, failing that, its next milestone) started. */
  startDate: string | null;
  /**
   * The one thing to act on, when the next milestone is slipping: the pace
   * sentence (or the status message when the pace is too scattered to quote).
   * The Overview's "Update plan" opens the adapt-milestone flow for it. This is
   * the milestone half of the old Needs attention card, folded into the goal it
   * belongs to.
   */
  callout: { text: string; milestoneId: string } | null;
}

const worstFirst = (a: GoalPaceRow, b: GoalPaceRow) =>
  HEALTH_RANK[a.health.health] - HEALTH_RANK[b.health.health] || a.consistency - b.consistency;

/**
 * One row per goal with a running plan, and one per running plan with no goal:
 * its verdict, the same one the Goals tab shows, and the milestone behind it. A
 * goal speaks through its plan doing worst. `withMilestoneOnly` drops those with nothing left
 * to pace (mobile shows only milestones; desktop shows every plan).
 */
export function selectGoalPace(
  schedule: Schedule,
  options: { now?: Date; limit?: number; withMilestoneOnly?: boolean } = {},
): { rows: GoalPaceRow[]; totalCount: number } {
  const now = options.now ?? new Date();
  const todayKey = DAYS[(now.getDay() + 6) % 7];
  const allMilestones = schedule.milestones ?? [];

  const goalsById = new Map(
    // A finished goal is no longer being paced; a plan still running under it speaks for itself.
    (schedule.goals ?? []).filter((g) => g.status !== "completed" && g.status !== "archived").map((g) => [g.id, g]),
  );

  const planRows = listedPlans(schedule.plans)
    .filter((plan) => isPlanRunning(plan))
    .map((plan): GoalPaceRow => {
      const milestones = allMilestones
        .filter((milestone) => milestone.planId === plan.id)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const milestonesDone = milestones.filter((milestone) => milestone.status === "completed").length;
      const health = planHealth(schedule, plan, now);
      const holdingBack = needsAttention(health.health) ? milestones.find((m) => m.id === health.milestoneId) : undefined;
      const milestone = holdingBack ?? milestones.find((m) => m.status !== "completed") ?? null;
      const state = milestone ? milestoneStateOf(schedule, milestone, now) : null;
      const { consistency } = getPlanCardStats(
        plan,
        schedule.activities,
        todayKey,
        trackingScope(schedule.preferences),
        schedule.milestones,
      );
      // A milestone that has already hit its target needs closing, not re-planning.
      const gap = state?.paceGap ?? null;
      const targetReached = gap ? gap.remaining <= 0 : (state?.overallProgress ?? 0) >= 100;
      const slipping =
        !!milestone && !!state && needsAttention(healthFromMilestone(state.health)) && !targetReached;
      // The pace sentence only when it is about falling behind; "ahead" or
      // "on pace" under an amber flag would contradict the flag.
      const gapSaysBehind = !!gap && (gap.level === "behind" || gap.level === "wrong_way" || !Number.isFinite(gap.requiredPerWeek));
      const callout = slipping
        ? { text: (gapSaysBehind ? paceNarrative(gap) : null) ?? state!.statusMessage, milestoneId: milestone!.id }
        : null;
      const milestonePct = state?.overallProgress ?? null;
      return {
        next: milestone ? milestoneLine(milestone, localISODate(now)) : null,
        progress: milestonePct === null ? null : { pct: milestonePct, label: `${Math.round(milestonePct)}% of milestone` },
        title: plan.title,
        goal: goalsById.get(plan.goalId ?? "") ?? null,
        opensGoal: false,
        plan,
        health,
        milestone,
        state,
        milestonesDone,
        milestonesTotal: milestones.length,
        consistency,
        startDate: plan.startDate ?? milestone?.startDate ?? null,
        callout,
      };
    })
    .filter((row) => !options.withMilestoneOnly || row.milestone !== null)
    .sort(worstFirst);

  // Worst first, so the first plan met for a goal is the one it speaks through.
  const seen = new Set<string>();
  const rows = planRows
    .filter(({ goal }) => !goal || (!seen.has(goal.id) && !!seen.add(goal.id)))
    .map((row): GoalPaceRow => {
      if (!row.goal) return row;
      const opensGoal = !mergedPlan(row.goal, plansForGoal(schedule, row.goal.id), routinesForGoal(schedule, row.goal.id, localISODate(now)));
      const pct = goalTargetReading(schedule, row.goal.id, now)?.pct ?? null;
      const progress = pct === null ? row.progress : { pct, label: `${Math.round(pct)}%` };
      return { ...row, title: row.goal.title, opensGoal, progress, health: goalHealth(schedule, row.goal, now) };
    })
    .sort(worstFirst);

  return {
    rows: options.limit !== undefined ? rows.slice(0, options.limit) : rows,
    totalCount: rows.length,
  };
}

// ── Today's plan ─────────────────────────────────────────────────────────────

export interface TodayPlanRow {
  task: Task;
  plan: Plan | null;
  /** "7:00 AM", "Any time", or "" when the task has no time at all. */
  timeLabel: string;
  /** The task's category ("Cardio"), else its plan's title, else null. */
  metaLabel: string | null;
  state: TaskState;
  /** Checklist progress, or null when the task has no subtasks. */
  subtasks: { done: number; total: number } | null;
  /** Ids to pass to the shell's mark-done handler (same as TodayTaskList). */
  checkableIds: string[];
}

/** A session on today's plan: a run listed beside the tasks. */
export interface TodayPlanSessionRow {
  session: Session;
  plan: Plan | null;
  /** "6:00 PM", or "" for an any-time session. */
  timeLabel: string;
  state: SessionState;
  /** "1 km easy · 4 × 400 m @ 5:40/km · 1 km easy". */
  headline: string;
}

export interface TodayPlan {
  rows: TodayPlanRow[];
  /** Today's sessions (skipped ones left out), in the order Today shows them. */
  sessions: TodayPlanSessionRow[];
  done: number;
  total: number;
  pct: number;
}

/**
 * Today's tasks as the Overview's hero lists them: the same occurrence-resolved,
 * tracked-only, time-ordered list Today shows (selectTodayTasks), with each
 * row's meta line and checklist count worked out once for every shell.
 */
export function selectTodayPlan(schedule: Schedule, todayISO: string, todayKey: DayKey): TodayPlan {
  const { tasks, done, total } = selectTodayTasks(schedule, todayISO, todayKey);
  const plansById = new Map(schedule.plans.map((plan) => [plan.id, plan]));
  const categories = categoriesById(schedule.categories ?? []);
  const rows = tasks.map((task): TodayPlanRow => {
    const plan = task.planId ? plansById.get(task.planId) ?? null : null;
    const summary = getTaskSubtaskSummary(task, plan);
    const category = taskIdentity(task, categories).category;
    return {
      task,
      plan,
      timeLabel: task.allDay ? "Any time" : formatDisplayTime(task.startTime),
      metaLabel: category?.title ?? plan?.title ?? null,
      state: resolveTaskState(task, summary.totalCount),
      subtasks: summary.hasItems ? { done: summary.completedCount, total: summary.totalCount } : null,
      checkableIds: getTaskCheckableItems(task, plan).map((item) => item.id),
    };
  });
  const sessions = sessionsForDate(schedule, todayISO)
    .filter((s) => s.status !== "skipped")
    .map((session): TodayPlanSessionRow => ({
      session,
      plan: plansById.get(session.planId) ?? null,
      timeLabel: formatDisplayTime(session.startTime),
      state: sessionState(session, todayISO),
      headline: headline(session),
    }));
  const allDone = done + sessions.filter((r) => r.state === "done").length;
  const allTotal = total + sessions.length;
  return { rows, sessions, done: allDone, total: allTotal, pct: ratioPct(allDone, allTotal) };
}

// ── Today's routines ─────────────────────────────────────────────────────────

export interface TodayRoutineRow {
  ritual: Ritual;
  /** "Every day", "Mon, Wed, Fri" … */
  cadenceLabel: string;
  /** "Goal 120g", or null for a plain check-off routine. */
  goalLabel: string | null;
  done: boolean;
  /** Marked done by hand. A day finished by what was logged or ticked has no mark to take back. */
  markedDone: boolean;
}

/** The routines due today, open ones first, in their saved order otherwise. */
export function selectTodayRoutines(schedule: Schedule, todayISO: string): { rows: TodayRoutineRow[]; done: number; total: number } {
  const view = routinesOf(schedule);
  const rituals = view.rituals.filter((ritual) =>
    ritualScheduledOnDate(ritual, todayISO, trackingScope(schedule.preferences)),
  );
  const doneIds = completedRitualIdsOn(view.rituals, view.ritualCompletions, todayISO);
  const rows = rituals
    .map((ritual): TodayRoutineRow => ({
      ritual,
      cadenceLabel: describeRecurrence(ritual),
      goalLabel: routineGoalLabel(ritual),
      done: doneIds.has(ritual.id),
      markedDone: view.ritualCompletions.some((c) => c.ritualId === ritual.id && c.date === todayISO && isSentinelRow(c)),
    }))
    .sort((a, b) => Number(a.done) - Number(b.done));
  return { rows, done: rows.filter((row) => row.done).length, total: rows.length };
}

// ── Active tracking ──────────────────────────────────────────────────────────

export interface ActiveTrackingRow {
  stat: TrackerStat;
  checkIn: CheckInState;
}

/**
 * Every tracker with its headline numbers and check-in state, due ones first.
 * "Due" is the Check-ins due card folded into this list as a badge.
 */
export function selectActiveTracking(schedule: Schedule, todayISO: string): ActiveTrackingRow[] {
  const entries = schedule.metricEntries ?? [];
  const trackingStart = schedule.preferences?.startDate;
  return (schedule.progressTrackers ?? [])
    .map((tracker, index) => ({
      stat: buildTrackerStat(tracker, schedule.goals ?? [], entries, todayISO, trackingStart),
      checkIn: buildCheckIn(tracker, entries, todayISO, trackingStart, schedule.plans),
      index,
    }))
    .sort((a, b) => Number(b.checkIn.due) - Number(a.checkIn.due) || a.index - b.index)
    .map(({ stat, checkIn }) => ({ stat, checkIn }));
}

// ── Routine consistency ──────────────────────────────────────────────────────

export type RoutineDayMark = "done" | "missed" | "off" | "future";

export interface RoutineConsistencyRow {
  ritual: Ritual;
  /** Monday-first, one mark per day of this week. */
  days: RoutineDayMark[];
  pct: number;
}

/**
 * This week's follow-through per routine: done or missed on each day it was
 * due, "off" on days it wasn't, and the % over the days due so far.
 */
export function selectRoutineConsistency(schedule: Schedule, todayISO: string): { rows: RoutineConsistencyRow[]; pct: number } {
  const todayIdx = new Date(`${todayISO}T00:00:00`).getDay();
  const monday = addDaysToISO(todayISO, -((todayIdx + 6) % 7));
  const dates = DAYS.map((_, i) => addDaysToISO(monday, i));
  const { rituals: all, ritualCompletions } = routinesOf(schedule);
  const rituals = currentRituals(all, monday);
  const doneByDate = new Map(dates.map((dateISO) => [dateISO, completedRitualIdsOn(rituals, ritualCompletions, dateISO)]));
  let allDue = 0;
  let allDone = 0;
  const rows = rituals.map((ritual): RoutineConsistencyRow => {
    let due = 0;
    let done = 0;
    const days = dates.map((dateISO): RoutineDayMark => {
      if (!ritualScheduledOnDate(ritual, dateISO, trackingScope(schedule.preferences))) return "off";
      if (dateISO > todayISO) return "future";
      const isDone = doneByDate.get(dateISO)!.has(ritual.id);
      // Today isn't missed until it's over.
      if (dateISO === todayISO && !isDone) return "future";
      due += 1;
      if (isDone) done += 1;
      return isDone ? "done" : "missed";
    });
    allDue += due;
    allDone += done;
    return { ritual, days, pct: ratioPct(done, due) };
  });
  return { rows, pct: ratioPct(allDone, allDue) };
}

// ── Greeting ─────────────────────────────────────────────────────────────────

/** The Overview's title on the phone: a greeting by local time, not "Dashboard". */
export function overviewGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  return "Good evening";
}
