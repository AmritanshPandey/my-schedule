"use client";

import { useCallback, useMemo, useState } from "react";
import {
  IconScale,
} from "@tabler/icons-react";
import type { DayKey, ProgressTracker, Schedule, Task } from "@/lib/useScheduleDB";
import DayBreakdownCard from "@/components/DayBreakdownCard";
import type { InsightToast } from "@/components/intelligence/InsightsCard";
import { selectNeedsAttention, type MissedTask, type NeedsAttention, type UnreliableSlotTask } from "@/lib/needsAttention";
import {
  computeCapacityModel,
  plannedWeeklyMinutes,
  assessPlannedLoad,
  heaviestDay,
  type LoadVerdict,
} from "@/lib/capacityModel";
import CompletionTrendCard from "@/components/analytics/CompletionTrendCard";
import { typography } from "@/components/ui/Typography";
import {
  selectActiveTracking,
  selectGoalPace,
  selectRoutineConsistency,
  selectTodayPlan,
  selectTodayRoutines,
  selectWeekStatus,
} from "@/lib/overview";
import FirstPlanCard from "@/components/onboarding/FirstPlanCard";
import { needsFirstPlan } from "@/lib/firstPlan";
import WeekStatusCard from "@/components/overview/WeekStatusCard";
import GoalPaceCard from "@/components/overview/GoalPaceCard";
import StreakPill from "@/components/overview/StreakPill";
import TodayPlanCard from "@/components/overview/TodayPlanCard";
import TodayRoutineCard from "@/components/overview/TodayRoutineCard";
import ActiveTrackingCard from "@/components/overview/ActiveTrackingCard";
import RoutineConsistencyCard from "@/components/overview/RoutineConsistencyCard";
import { localISODate } from "@/lib/dateUtils";
import { CARD } from "@/components/ui/surfaces";

interface OverviewDashboardProps {
  schedule: Schedule;
  todayKey: DayKey;
  onNavigate: (tab: number) => void;
  onMarkTaskDone: (taskId: string, subtaskIds: string[]) => void;
  onToggleSlot: (taskId: string, slotIndex: number) => void;
  /** Opens a task's detail — on desktop, the only place to tick its subtasks. */
  onOpenSubtasks?: (taskId: string) => void;
  /** Opens one plan's detail (Goals & milestones rows). Falls back to the Plans tab. */
  onOpenPlan?: (planId: string) => void;
  onOpenGoal?: (goalId: string) => void;
  completedRitualIds: Set<string>;
  onLogTracker: (tracker: ProgressTracker) => void;
  /** Today's routine ring: mark done (fully followed) or take the mark back. */
  onMarkRitualDone?: (ritualId: string) => void;
  onUnmarkRitualDone?: (ritualId: string) => void;
  onOpenRitual?: (ritualId: string) => void;
  /** Hold a task's checkbox to mark it missed. */
  onMissedTask?: (taskId: string, subtaskIds: string[]) => void;
  /** The empty day's "Add a task". */
  onAddTask?: () => void;
  /** Desktop shows today's runs read-only: tapping one opens its detail. */
  onOpenSession?: (sessionId: string) => void;
  /** Open the recovery sheet for a missed task in "Needs attention". */
  onHandleMissed?: (missed: MissedTask) => void;
  /** Open the adaptation sheet for an off-pace milestone. */
  onAdaptMilestone?: (milestoneId: string) => void;
  /** Open the edit sheet for a task parked in an unreliable time slot. */
  onReviewUnreliableSlot?: (row: UnreliableSlotTask) => void;
  /** Dismiss every row on the "Needs attention" card. The data is passed up
   *  because this component is the one that computed it — asking the parent to
   *  re-derive it would risk the two disagreeing about what was cleared. */
  onClearAttention?: (data: NeedsAttention) => void;
  onDismissAttentionOne?: (key: string) => void;
  /** Enables the weekly read (components/intelligence/InsightsCard.tsx) —
   *  its suggestions write to the schedule. Omitted → the card is hidden. */
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  /** Opens the "Run a 5K" setup, one of the first plan's choices. */
  onRun5k: () => void;
  onToast?: (toast: InsightToast) => void;
  onReviewTask?: (task: Task) => void;
  onReviewDay?: (day: DayKey) => void;
  /** Opens "new task" pre-filled into a free slot from "Where the day goes". */
  onCreateTaskAtTime?: (day: DayKey, startMinutes: number, endMinutes: number) => void;
}

/** Keyed by DayKey, for the capacity check's prose. */
const DAY_LABELS_FULL: Record<string, string> = {
  monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday", thursday: "Thursday",
  friday: "Friday", saturday: "Saturday", sunday: "Sunday",
};

function formatHoursShort(minutes: number): string {
  return `${Math.round((minutes / 60) * 10) / 10}h`;
}

/**
 * What this week ASKS FOR, against what this person has actually sustained
 * (lib/capacityModel.ts). The week card reports what happened; this is the
 * only line that says whether the week ahead is one they have ever actually
 * done. Pure arithmetic over completion history, silent when it is too thin.
 */
function CapacityCheck({ load, heaviest }: { load: LoadVerdict | null; heaviest: ReturnType<typeof heaviestDay> }) {
  if (!load || load.level === "comfortable") return null;
  return (
    <div
      data-testid="overview-capacity-check"
      className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 ${
        load.level === "unrealistic"
          ? "border-amber-200 bg-amber-50 dark:border-amber-500/20 dark:bg-amber-500/[0.08]"
          : "border-neutral-200 bg-neutral-50 dark:border-white/10 dark:bg-white/[0.04]"
      }`}
    >
      <IconScale
        size={14}
        strokeWidth={2}
        className={`mt-0.5 shrink-0 ${
          load.level === "unrealistic"
            ? "text-amber-600 dark:text-amber-400"
            : "text-neutral-500 dark:text-neutral-400"
        }`}
      />
      <div className="min-w-0">
        <p
          className={`text-[12.5px] leading-relaxed ${
            load.level === "unrealistic"
              ? "text-amber-900 dark:text-amber-200"
              : "text-neutral-600 dark:text-neutral-300"
          }`}
        >
          {load.message}
        </p>
        {/* Lumpiness is a different failure from a heavy week: 20h is fine
            spread out and impossible if 9h lands on one day. */}
        {heaviest && (
          <p className="mt-0.5 text-[11.5px] text-neutral-500 dark:text-neutral-400">
            {DAY_LABELS_FULL[heaviest.day]} is the tightest — {formatHoursShort(heaviest.plannedMinutes)} against your usual {formatHoursShort(heaviest.usualMinutes)}.
          </p>
        )}
      </div>
    </div>
  );
}

export default function OverviewDashboard({
  schedule,
  todayKey,
  onNavigate,
  onMarkTaskDone,
  onToggleSlot,
  onOpenSubtasks,
  onOpenPlan,
  onOpenGoal,
  completedRitualIds,
  onLogTracker,
  onMarkRitualDone,
  onUnmarkRitualDone,
  onOpenRitual,
  onMissedTask,
  onAddTask,
  onOpenSession,
  onHandleMissed,
  onAdaptMilestone,
  onReviewUnreliableSlot,
  onClearAttention,
  onDismissAttentionOne,
  setSchedule,
  onRun5k,
  onToast,
  onReviewTask,
  onReviewDay,
  onCreateTaskAtTime,
}: OverviewDashboardProps) {
  const todayISO = localISODate(new Date());

  // The design's nine modules (docs: ~/Documents/Over View.pdf), all read from
  // lib/overview.ts so the phone shells show the same numbers.
  const todayPlan = useMemo(() => selectTodayPlan(schedule, todayISO, todayKey), [schedule, todayISO, todayKey]);
  const todayRoutines = useMemo(() => selectTodayRoutines(schedule, todayISO), [schedule, todayISO]);
  const tracking = useMemo(() => selectActiveTracking(schedule, todayISO), [schedule, todayISO]);
  const routineConsistency = useMemo(() => selectRoutineConsistency(schedule, todayISO), [schedule, todayISO]);

  // Only its at-risk routines are used now: the rest of Needs attention folds
  // into Goals & milestones (the callout) and Active tracking (the Due badge).
  const atRiskRitualIds = useMemo(
    () => new Set(selectNeedsAttention(schedule, todayISO, todayKey, completedRitualIds).atRiskRituals.map((row) => row.ritual.id)),
    [schedule, todayISO, todayKey, completedRitualIds],
  );

  const weekStatus = useMemo(() => selectWeekStatus(schedule, todayISO), [schedule, todayISO]);
  const goalPace = useMemo(() => selectGoalPace(schedule), [schedule]);

  // The observed weekly ceiling, and how the coming week measures against it.
  // One walk over completion history, shared by both readings.
  const capacity = useMemo(() => computeCapacityModel(schedule), [schedule]);
  const weekLoad = useMemo(
    () => assessPlannedLoad(capacity, plannedWeeklyMinutes(schedule)),
    [capacity, schedule],
  );
  const weekHeaviestDay = useMemo(() => heaviestDay(schedule, capacity), [schedule, capacity]);

  const hasScheduledTasks = useMemo(() => Object.values(schedule.activities).some((tasks) => tasks.length > 0), [schedule]);

  // "I'll do this later" holds on this device.
  const [setupDismissed, setSetupDismissed] = useState(() => {
    try {
      return localStorage.getItem("planr-getting-started-dismissed") === "1";
    } catch {
      return false;
    }
  });
  const dismissGettingStarted = useCallback(() => {
    setSetupDismissed(true);
    try {
      localStorage.setItem("planr-getting-started-dismissed", "1");
    } catch {
      // storage unavailable — dismissal just won't persist
    }
  }, []);

  const showFirstPlan = !setupDismissed && needsFirstPlan(schedule);

  const openPlan = (planId: string) => (onOpenPlan ? onOpenPlan(planId) : onNavigate(1));

  return (
    <div data-testid="overview-dashboard" className="pb-24">
      <div className="mx-auto w-full max-w-[1320px] px-4 pt-5 lg:px-0 lg:pt-4">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className={typography.pageContext}>
              {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </p>
            <h1 className={`mt-0.5 ${typography.pageTitle}`}>Overview</h1>
          </div>
          <StreakPill streak={weekStatus.streak} />
        </div>

        {showFirstPlan ? (
          <FirstPlanCard onStart={setSchedule} onRun5k={onRun5k} onDismiss={dismissGettingStarted} />
        ) : (
          <div className="stagger-rise flex flex-col gap-4">
            {/* Two stacks on a wide screen, so a short card never leaves a hole
                under it: today, the day's shape and the week; then routines, numbers,
                goals and the longer trend. Narrower, everything runs in reading order. */}
            <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
              <div className="contents xl:flex xl:flex-col xl:gap-4">
                <div className="min-w-0">
                  <TodayPlanCard
                    plan={todayPlan}
                    plans={schedule.plans}
                    onMarkDone={onMarkTaskDone}
                    onToggleSlot={onToggleSlot}
                    onMissed={onMissedTask}
                    onOpenSubtasks={onOpenSubtasks}
                    onAddTask={onAddTask ?? (() => onNavigate(0))}
                    onOpenSession={onOpenSession}
                  />
                </div>
                {hasScheduledTasks && (
                  <div className={`${CARD} min-w-0 overflow-hidden max-xl:order-1 md:max-xl:col-span-2`}>
                    <DayBreakdownCard
                      activities={schedule.activities}
                      plans={schedule.plans}
                      categories={schedule.categories}
                      todayKey={todayKey}
                      todayISO={todayISO}
                      preferences={schedule.preferences}
                      onFillSlot={onCreateTaskAtTime}
                    />
                  </div>
                )}
                <div className="min-w-0 max-xl:order-3">
                  <WeekStatusCard status={weekStatus}>
                    <CapacityCheck load={weekLoad} heaviest={weekHeaviestDay} />
                  </WeekStatusCard>
                </div>
              </div>
              <div className="contents xl:col-span-2 xl:flex xl:flex-col xl:gap-4">
                <div className="contents xl:grid xl:grid-cols-2 xl:items-start xl:gap-4">
                  <TodayRoutineCard
                    rows={todayRoutines.rows}
                    done={todayRoutines.done}
                    total={todayRoutines.total}
                    atRiskIds={atRiskRitualIds}
                    onToggle={(id, done) => (done ? onUnmarkRitualDone?.(id) : onMarkRitualDone?.(id))}
                    onOpenRitual={(id) => onOpenRitual?.(id)}
                    onOpenRoutine={() => onNavigate(2)}
                  />
                  <ActiveTrackingCard
                    rows={tracking}
                    onLogTracker={onLogTracker}
                    onOpenTracking={() => onNavigate(8)}
                    onSetUp={() => onNavigate(1)}
                  />
                </div>
                <div className="min-w-0 max-xl:order-2 md:max-xl:col-span-2">
                  <GoalPaceCard
                    rows={goalPace.rows}
                    totalCount={goalPace.totalCount}
                    onOpenPlan={openPlan}
                    onOpenGoal={(goalId) => (onOpenGoal ? onOpenGoal(goalId) : onNavigate(1))}
                    onSeeAll={() => onNavigate(1)}
                    onAdaptMilestone={onAdaptMilestone}
                  />
                </div>
                <div className="contents xl:grid xl:grid-cols-2 xl:items-start xl:gap-4">
                  <div className="min-w-0 max-xl:order-3">
                    <RoutineConsistencyCard rows={routineConsistency.rows} pct={routineConsistency.pct} />
                  </div>
                  {hasScheduledTasks && (
                    <div data-testid="overview-progress-card" className="min-w-0 max-xl:order-3">
                      <CompletionTrendCard schedule={schedule} days={weekStatus.days} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
