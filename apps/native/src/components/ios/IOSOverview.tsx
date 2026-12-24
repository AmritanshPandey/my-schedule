import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconChevronDown } from '@tabler/icons-react-native';
import type { DayKey, ProgressTracker, Schedule, Task } from '@planr/core/lib/scheduleTypes';
import type { MissedTask, NeedsAttention, UnreliableSlotTask } from '@planr/core/lib/needsAttention';
import {
  selectGoalPace,
  selectNextUp,
  selectTodayPlan,
  selectWeekStatus,
} from '@planr/core/lib/overview';
import { selectDayShape } from '@planr/core/lib/dayShape';
import { dueCheckIns } from '@planr/core/lib/trackerCadence';
import { DAYS } from '@planr/core/lib/scheduleConstants';
import { todayISO as currentISO } from '@planr/core/lib/dateUtils';
import { haptic } from '../../lib/haptics';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import FirstPlanCard from '../onboarding/FirstPlanCard';
import { needsFirstPlan } from '@planr/core/lib/firstPlan';
import InsightsCard, { type InsightToast } from '../intelligence/InsightsCard';
import { AttentionCard, CheckInsCard, GoalPaceMobileCard, OverviewHero, WeekBarsCard, YourDayCard } from '../overview/MobileOverviewCards';
import ComebackCard from '../overview/ComebackCard';
import ReminderOffer from '../overview/ReminderOffer';
import { selectCatchUp } from '@planr/core/lib/catchUp';
import { selectComeback, startFromToday, withoutMissedTasks } from '@planr/core/lib/comeback';
import WeekDraftCard, { useWeekDraft } from '../overview/WeekDraftCard';

/** Goal rows on the phone: enough to see what's slipping, not a second Goals tab. */
const MOBILE_GOAL_ROWS = 3;
/** Trackers on the phone; the rest are a tap away on Tracking. */
const MOBILE_TRACKER_ROWS = 2;

/**
 * Native twin of components/ios/IOSOverview.tsx — the daily-execution part of
 * the Overview design: today's tasks, routines and trackers, then the goals
 * and the week. Every number comes from @planr/core/lib/overview, so it
 * matches the web. Keep the two in step.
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
  onOpenWeekDraft,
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
  /** Today's routine ring: mark done (fully followed) or take the mark back. */
  onMarkRitualDone: (ritualId: string) => void;
  onUnmarkRitualDone: (ritualId: string) => void;
  onToast: (toast: InsightToast) => void;
  onOpenWeekDraft: () => void;
  onReviewTask: (task: Task) => void;
  onReviewDay: (day: DayKey) => void;
  /** Opens a task's detail (checklist, focus). */
  onOpenTask: (taskId: string) => void;
  /** Minutes since midnight, for Your day's now line. */
  nowMinutes: number;
}) {
  const todayISO = currentISO();
  const todayPlan = useMemo(() => selectTodayPlan(schedule, todayISO, todayKey), [schedule, todayISO, todayKey]);
  const nextUp = useMemo(() => selectNextUp(schedule, todayISO, todayKey, nowMinutes), [schedule, todayISO, todayKey, nowMinutes]);
  const weekDraft = useWeekDraft(schedule);
  const weekStatus = useMemo(() => selectWeekStatus(schedule, todayISO), [schedule, todayISO]);
  const dayShape = useMemo(() => selectDayShape(schedule, todayISO, todayKey), [schedule, todayISO, todayKey]);
  const checkIns = useMemo(
    () => dueCheckIns(schedule.progressTrackers, schedule.metricEntries ?? [], todayISO, schedule.preferences?.startDate, schedule.plans),
    [schedule, todayISO],
  );
  const nextSubtasks = nextUp.kind === 'task' ? todayPlan.rows.find((row) => row.task.id === nextUp.task.id)?.subtasks ?? null : null;
  const goalPace = useMemo(() => selectGoalPace(schedule, { limit: MOBILE_GOAL_ROWS, withMilestoneOnly: true }), [schedule]);
  const [showMore, setShowMore] = useState(false);

  // Back after days away: one choice stands in for the pile of missed rows.
  const [reviewingMissed, setReviewingMissed] = useState(false);
  const comeback = useMemo(() => selectComeback(schedule, needsAttention, todayISO), [schedule, needsAttention, todayISO]);
  const foldMissed = comeback !== null && !reviewingMissed;
  const catchUp = useMemo(() => selectCatchUp(schedule, needsAttention.missedTasks, todayISO), [schedule, needsAttention, todayISO]);
  function handleStartFromToday() {
    const previous = schedule.preferences;
    setSchedule((prev) => startFromToday(prev, needsAttention));
    onToast({
      message: 'Starting from today',
      actionLabel: 'Undo',
      onAction: () => setSchedule((prev) => ({ ...prev, preferences: previous })),
    });
  }

  // Someone with nothing yet gets the question alone, not a page of empty cards.
  if (!setupDismissed && needsFirstPlan(schedule)) {
    return (
      <View testID="overview-dashboard" className="gap-4 px-4 pt-5">
        <FirstPlanCard onStart={setSchedule} onRun5k={onRun5k} onDismiss={onDismissSetup} />
      </View>
    );
  }

  return (
    <View testID="overview-dashboard" className="gap-4 px-4 pt-5">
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

      {nextUp.kind === 'day-done' ? <ReminderOffer /> : null}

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

      <WeekBarsCard status={weekStatus} onOpenDay={(dateISO) => onReviewDay(DAYS[(new Date(`${dateISO}T00:00:00`).getDay() + 6) % 7])} />

      <GoalPaceMobileCard rows={goalPace.rows} onOpenPlan={onOpenPlan} onOpenGoal={onOpenGoal} />

      {weekDraft ? <WeekDraftCard draft={weekDraft} setSchedule={setSchedule} onOpen={onOpenWeekDraft} /> : null}

      {/* What to do comes first; the reading waits behind one row. */}
      <Pressable
        testID="overview-more"
        accessibilityRole="button"
        accessibilityState={{ expanded: showMore }}
        onPress={() => {
          haptic('light');
          setShowMore((v) => !v);
        }}
        className="min-h-[48px] flex-row items-center justify-center gap-1.5 active:opacity-70"
      >
        <Text className="text-[16px] font-semibold text-neutral-700 dark:text-neutral-300">{showMore ? 'Show less' : 'Your day and insights'}</Text>
        <View style={showMore ? { transform: [{ rotate: '180deg' }] } : undefined}>
          <Icon icon={IconChevronDown} size={18} strokeWidth={2.2} className="text-neutral-700 dark:text-neutral-300" />
        </View>
      </Pressable>
      {showMore ? (
        <>
          <YourDayCard shape={dayShape} nowMinutes={nowMinutes} />
          <InsightsCard schedule={schedule} drafted={weekDraft?.changes} setSchedule={setSchedule} onToast={onToast} onReviewTask={onReviewTask} onReviewDay={onReviewDay} onOpenTracking={() => onNavigate(8)} />
        </>
      ) : null}
    </View>
  );
}
