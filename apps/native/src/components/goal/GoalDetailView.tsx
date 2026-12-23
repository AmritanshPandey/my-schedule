import { useMemo } from 'react';
import { View } from 'react-native';
import { IconArchive, IconCheck, IconPlus } from '@tabler/icons-react-native';
import type { Goal, Schedule } from '@planr/core/lib/scheduleTypes';
import { goalTargetReading } from '@planr/core/lib/goalGroups';
import { archiveGoal, completeGoal, plansForGoal } from '@planr/core/lib/goalMutations';
import { calculateGoalProgress, showsGoalHealth } from '@planr/core/lib/goalProgress';
import { routinesForGoal } from '@planr/core/lib/planTasks';
import { formatDateShort, todayISO } from '@planr/core/lib/dateUtils';
import Button, { BUTTON_TEXT } from '../ui/Button';
import HealthBadge, { HEALTH_FILL } from '../ui/HealthBadge';
import ProgressBar from '../ui/ProgressBar';
import { CARD } from '../ui/surfaces';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import GoalConnectionsSection from './GoalConnectionsSection';
import GoalStatusPill from './GoalStatusPill';
import GoalWork from './GoalWork';

const HEADING = 'text-[16px] font-semibold text-neutral-950 dark:text-white';

/**
 * Native port of components/goal/GoalDetailView.tsx: a goal's target, how it's
 * going, and the plans and routines that get there. The shell's header has the
 * title, back, edit and delete.
 */
export default function GoalDetailView({
  goal,
  schedule,
  setSchedule,
  onEdit,
  onOpenPlan,
  onOpenRoutine,
  onAddTask,
  onAddPlan,
  onAddRoutine,
}: {
  goal: Goal;
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  onEdit: () => void;
  onOpenPlan: (planId: string) => void;
  onOpenRoutine: (routineId: string) => void;
  /** A new task for this goal; where it is kept is worked out from how it repeats. */
  onAddTask: () => void;
  onAddPlan: () => void;
  onAddRoutine: () => void;
}) {
  const progress = useMemo(() => calculateGoalProgress(schedule, goal), [schedule, goal]);
  const target = goalTargetReading(schedule, goal.id);
  const plans = plansForGoal(schedule, goal.id);
  const routines = routinesForGoal(schedule, goal.id, todayISO());
  const judged = goal.status === 'active' && showsGoalHealth(progress);
  const hasWork = plans.length + routines.length > 0;
  const plus = <Icon icon={IconPlus} size={16} strokeWidth={2.2} className={BUTTON_TEXT.secondary} />;

  return (
    <View className="gap-4 px-4 pb-8">
      {goal.description ? <Text className="text-[17px] leading-relaxed text-neutral-700 dark:text-neutral-300">{goal.description}</Text> : null}

      <View className={`p-4 ${CARD}`}>
        <View className="flex-row items-center justify-between gap-3">
          <Text accessibilityRole="header" className={HEADING}>Target</Text>
          {judged ? <HealthBadge health={progress.health} size="md" /> : goal.status !== 'active' ? <GoalStatusPill status={goal.status} /> : null}
        </View>
        {target ? (
          <Text className="mt-2 readout text-[24px] font-medium leading-tight text-neutral-950 dark:text-white">{target.text}</Text>
        ) : (
          <View className="mt-2 flex-row flex-wrap items-center justify-between gap-2">
            <Text className="text-[15px] text-neutral-600 dark:text-neutral-400">No target yet</Text>
            <Button size="md" variant="secondary" onPress={onEdit}>Set a target</Button>
          </View>
        )}
        {target && target.pct !== null ? (
          <View className="mt-3">
            <ProgressBar pct={target.pct} height={6} fillClassName={HEALTH_FILL[progress.health]} />
          </View>
        ) : null}
        {goal.targetDate ? <Text className="mt-2 text-[14px] text-neutral-600 dark:text-neutral-400">{`By ${formatDateShort(goal.targetDate)}`}</Text> : null}
        {hasWork ? <Text className="mt-3 text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300">{progress.statusMessage}</Text> : null}
      </View>

      <View className={`overflow-hidden ${CARD}`}>
        <Text accessibilityRole="header" className={`px-4 pb-1 pt-4 ${HEADING}`}>How you'll get there</Text>
        {hasWork ? (
          <GoalWork schedule={schedule} goal={goal} plans={plans} routines={routines} onOpenPlan={onOpenPlan} onOpenRoutine={onOpenRoutine} />
        ) : (
          <Text className="px-4 pb-3 text-[15px] leading-relaxed text-neutral-600 dark:text-neutral-400">
            Add a task and it counts toward this goal. A plan adds an end date and milestones.
          </Text>
        )}
        <View className="flex-row flex-wrap gap-2 border-t border-neutral-100 p-3 dark:border-white/[0.06]">
          <Button size="md" icon={<Icon icon={IconPlus} size={16} strokeWidth={2.2} className={BUTTON_TEXT.primary} />} onPress={onAddTask}>Add task</Button>
          <Button size="md" variant="secondary" icon={plus} onPress={onAddPlan}>Add plan</Button>
          <Button size="md" variant="secondary" icon={plus} onPress={onAddRoutine}>Add routine</Button>
        </View>
      </View>

      <GoalConnectionsSection goal={goal} schedule={schedule} setSchedule={setSchedule} />

      <View className="flex-row flex-wrap gap-2 pt-2">
        {goal.status === 'active' ? (
          <Button size="md" variant="secondary" icon={<Icon icon={IconCheck} size={16} strokeWidth={2.2} className={BUTTON_TEXT.secondary} />} onPress={() => setSchedule((prev) => completeGoal(prev, goal.id))}>
            Mark complete
          </Button>
        ) : null}
        {goal.status !== 'archived' ? (
          <Button size="md" variant="ghost" icon={<Icon icon={IconArchive} size={16} strokeWidth={2} className={BUTTON_TEXT.ghost} />} onPress={() => setSchedule((prev) => archiveGoal(prev, goal.id))}>
            Archive
          </Button>
        ) : null}
      </View>
    </View>
  );
}
