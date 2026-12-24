"use client";

import { useMemo, useState } from "react";
import type { DayKey, ProgressTracker, Schedule, Task } from "@/lib/useScheduleDB";
import type { MissedTask, NeedsAttention, UnreliableSlotTask } from "@/lib/needsAttention";
import {
  selectGoalPace,
  selectNextUp,
  selectTodayPlan,
  selectWeekStatus,
} from "@/lib/overview";
import { selectDayShape } from "@/lib/dayShape";
import { dueCheckIns } from "@/lib/trackerCadence";
import { DAYS } from "@/lib/scheduleConstants";
import { localISODate } from "@/lib/dateUtils";
import { haptic } from "@/lib/haptics";
import GoalPaceCard from "@/components/overview/GoalPaceCard";
import { AttentionCard, CheckInsCard, OverviewHero, WeekBarsCard, YourDayCard } from "@/components/overview/MobileOverviewCards";
import ComebackCard from "@/components/overview/ComebackCard";
import ReminderOffer from "@/components/overview/ReminderOffer";
import { selectCatchUp } from "@planr/core/lib/catchUp";
import { selectComeback, startFromToday, withoutMissedTasks } from "@planr/core/lib/comeback";
import FirstPlanCard from "@/components/onboarding/FirstPlanCard";
import { needsFirstPlan } from "@/lib/firstPlan";
import InsightsCard, { type InsightToast } from "@/components/intelligence/InsightsCard";

/** Goal rows on the phone: enough to see what's slipping, not a second Plans tab. */
const MOBILE_GOAL_ROWS = 3;
/** Trackers on the phone; the rest are a tap away on Tracking. */
const MOBILE_TRACKER_ROWS = 2;

/**
 * The phone's Overview, top to bottom: the next thing to do (hero), what
 * slipped, what to log, where the day goes, how the week is going, goal
 * pace, and the week's read. Every number comes from lib/overview.ts and
 * friends, so it matches desktop and native.
 * Each block is short and taps through to the screen that owns the detail.
 * apps/native/src/components/ios/IOSOverview.tsx is the native twin — keep
 * the two in step.
 */
export default function IOSOverview({
  schedule,
  setSchedule,
  todayKey,
  needsAttention,
  setupDismissed,
  onDismissSetup,
  onNavigate,
  onAddTask,
  onOpenSession,
  onToggleSession,
  onRun5k,
  onOpenPlan,
  onOpenGoal,
  onMarkDone,
  onToggleSlot,
  onHandleMissed,
  onAdaptMilestone,
  onReviewUnreliableSlot,
  onClearAttention,
  onCatchUp,
  onDismissAttentionOne,
  onLogTracker,
  onToast,
  onOpenTask,
  nowMinutes,
  onReviewTask,
  onReviewDay,
}: {
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  todayKey: DayKey;
  needsAttention: NeedsAttention;
  setupDismissed: boolean;
  onDismissSetup: () => void;
  onNavigate: (tab: number) => void;
  /** Opens the new-task sheet for today (the empty day's "Add a task"). */
  onAddTask: () => void;
  /** A run on today's plan: open it, or toggle it done. */
  onOpenSession?: (sessionId: string) => void;
  onToggleSession?: (sessionId: string) => void;
  /** Opens the "Run a 5K" setup, one of the first plan's choices. */
  onRun5k: () => void;
  onOpenPlan: (planId: string) => void;
  onOpenGoal: (goalId: string) => void;
  onMarkDone: (taskId: string, checkableIds: string[]) => void;
  onToggleSlot: (taskId: string, slotIndex: number) => void;
  onHandleMissed: (missed: MissedTask) => void;
  onAdaptMilestone: (milestoneId: string) => void;
  onReviewUnreliableSlot: (row: UnreliableSlotTask) => void;
  onClearAttention: () => void;
  /** Move every missed task to today. */
  onCatchUp: () => void;
  onDismissAttentionOne: (key: string) => void;
  onLogTracker: (tracker: ProgressTracker) => void;
  /** Hold a task's checkbox to mark it missed. */
  onMissedTask: (taskId: string, subtaskIds: string[]) => void;
  /** Today's routine ring: mark done (fully followed) or take the mark back. */
  onMarkRitualDone: (ritualId: string) => void;
  onUnmarkRitualDone: (ritualId: string) => void;
  onToast: (toast: InsightToast) => void;
  onReviewTask: (task: Task) => void;
  onReviewDay: (day: DayKey) => void;
  /** Opens a task's detail (checklist, focus). */
  onOpenTask: (taskId: string) => void;
  /** Minutes since midnight, for Your day's now line. */
  nowMinutes: number;
}) {
  const todayISO = localISODate(new Date());
  const todayPlan = useMemo(() => selectTodayPlan(schedule, todayISO, todayKey), [schedule, todayISO, todayKey]);
  const nextUp = useMemo(() => selectNextUp(schedule, todayISO, todayKey, nowMinutes), [schedule, todayISO, todayKey, nowMinutes]);
  const weekStatus = useMemo(() => selectWeekStatus(schedule, todayISO), [schedule, todayISO]);
  const dayShape = useMemo(() => selectDayShape(schedule, todayISO, todayKey), [schedule, todayISO, todayKey]);
  const checkIns = useMemo(
    () => dueCheckIns(schedule.progressTrackers, schedule.metricEntries ?? [], todayISO, schedule.preferences?.startDate, schedule.plans),
    [schedule, todayISO],
  );
  const nextSubtasks = nextUp.kind === "task"
    ? todayPlan.rows.find((row) => row.task.id === nextUp.task.id)?.subtasks ?? null
    : null;
  const goalPace = useMemo(
    () => selectGoalPace(schedule, { limit: MOBILE_GOAL_ROWS, withMilestoneOnly: true }),
    [schedule],
  );

  // Back after days away: one choice stands in for the pile of missed rows.
  const [reviewingMissed, setReviewingMissed] = useState(false);
  const comeback = useMemo(() => selectComeback(schedule, needsAttention, todayISO), [schedule, needsAttention, todayISO]);
  const foldMissed = comeback !== null && !reviewingMissed;
  const catchUp = useMemo(() => selectCatchUp(schedule, needsAttention.missedTasks, todayISO), [schedule, needsAttention, todayISO]);
  function handleStartFromToday() {
    const previous = schedule.preferences;
    setSchedule((prev) => startFromToday(prev, needsAttention));
    onToast({
      message: "Starting from today",
      actionLabel: "Undo",
      onAction: () => setSchedule((prev) => ({ ...prev, preferences: previous })),
    });
  }

  // Someone with nothing yet gets the question alone, not a page of empty cards.
  if (!setupDismissed && needsFirstPlan(schedule)) {
    return (
      <div data-testid="overview-dashboard" className="space-y-4 px-4 pt-5">
        <FirstPlanCard onStart={setSchedule} onRun5k={onRun5k} onDismiss={onDismissSetup} />
      </div>
    );
  }

  return (
    <div data-testid="overview-dashboard" className="space-y-4 px-4 pt-5">
      <OverviewHero
        next={nextUp}
        subtasks={nextSubtasks}
        streak={weekStatus.streak}
        onMarkDone={onMarkDone}
        onToggleSlot={onToggleSlot}
        onOpenTask={onOpenTask}
        onOpenToday={() => onNavigate(0)}
        onAddTask={onAddTask}
        onOpenSession={onOpenSession}
        onToggleSession={onToggleSession}
      />

      {nextUp.kind === "day-done" ? <ReminderOffer /> : null}

      {foldMissed ? <ComebackCard comeback={comeback} onStart={handleStartFromToday} onReview={() => setReviewingMissed(true)} /> : null}

      <AttentionCard
        data={foldMissed ? withoutMissedTasks(needsAttention) : needsAttention}
        catchUp={foldMissed ? null : catchUp}
        onCatchUp={onCatchUp}
        onNavigate={onNavigate}
        onHandleMissed={onHandleMissed}
        onAdaptMilestone={onAdaptMilestone}
        onReviewUnreliableSlot={onReviewUnreliableSlot}
        onClearAll={onClearAttention}
        onDismissOne={onDismissAttentionOne}
      />

      <CheckInsCard rows={checkIns} limit={MOBILE_TRACKER_ROWS} onLog={onLogTracker} onOpenTracking={() => onNavigate(8)} />

      <YourDayCard shape={dayShape} nowMinutes={nowMinutes} />

      <WeekBarsCard
        status={weekStatus}
        onOpenDay={(dateISO) => onReviewDay(DAYS[(new Date(`${dateISO}T00:00:00`).getDay() + 6) % 7])}
      />

      <GoalPaceCard
        rows={goalPace.rows}
        totalCount={goalPace.totalCount}
        compact
        onOpenPlan={onOpenPlan}
        onOpenGoal={onOpenGoal}
        onSeeAll={() => onNavigate(1)}
        onAdaptMilestone={onAdaptMilestone}
      />

      <InsightsCard
        schedule={schedule}
        setSchedule={setSchedule}
        onToast={onToast}
        onReviewTask={onReviewTask}
        onReviewDay={onReviewDay}
        bare
      />
    </div>
  );
}
