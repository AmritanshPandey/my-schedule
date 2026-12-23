import { useMemo } from 'react';
import { Pressable, View } from 'react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { planNextLine, selectGoalGroups, type GoalGroup } from '@planr/core/lib/goalGroups';
import { showsGoalHealth } from '@planr/core/lib/goalProgress';
import { planHealth } from '@planr/core/lib/health';
import { isPlanRunning } from '@planr/core/lib/planLifecycle';
import { haptic } from '../../lib/haptics';
import Button from '../ui/Button';
import HealthBadge, { HEALTH_FILL } from '../ui/HealthBadge';
import ProgressBar from '../ui/ProgressBar';
import { CARD } from '../ui/surfaces';
import { Text } from '../ui/Text';
import GoalStatusPill from './GoalStatusPill';
import GoalWork from './GoalWork';

interface GoalsListProps {
  schedule: Schedule;
  onOpenGoal: (goalId: string) => void;
  onOpenPlan: (planId: string) => void;
  onOpenRoutine: (routineId: string) => void;
  /** "Add goal" on a plan that serves none. */
  onAddGoalToPlan: (planId: string) => void;
}

const HEAD = 'p-4 active:bg-neutral-50 dark:active:bg-white/[0.03]';
const TITLE = 'min-w-0 flex-1 text-[18px] font-semibold leading-snug text-neutral-950 dark:text-white';
const DETAIL = 'mt-1 text-[15px] leading-snug text-neutral-600 dark:text-neutral-400';
const SECTION = 'mt-3 px-1 text-[16px] font-semibold text-neutral-700 dark:text-neutral-300';
const RULE = 'border-t border-neutral-100 dark:border-white/[0.06]';

function GoalCard({ group, schedule, onOpenGoal, onOpenPlan, onOpenRoutine }: { group: GoalGroup } & Omit<GoalsListProps, 'onAddGoalToPlan'>) {
  const { goal, progress, target, plans, routines, merged } = group;
  const judged = goal.status === 'active' && showsGoalHealth(progress);
  const hasWork = plans.length + routines.length > 0;
  return (
    <View className={`overflow-hidden ${CARD}`}>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          haptic('light');
          if (merged) onOpenPlan(merged.id);
          else onOpenGoal(goal.id);
        }}
        className={HEAD}
      >
        <View className="flex-row items-start justify-between gap-3">
          <Text className={TITLE}>{goal.title}</Text>
          {judged ? <HealthBadge health={progress.health} /> : goal.status !== 'active' ? <GoalStatusPill status={goal.status} /> : null}
        </View>
        {target ? <Text className={`tabular-nums ${DETAIL}`}>{target.text}</Text> : null}
        {target && target.pct !== null ? (
          <View className="mb-1.5 mt-3">
            <ProgressBar pct={target.pct} height={5} fillClassName={HEALTH_FILL[progress.health]} />
          </View>
        ) : null}
        {merged ? <Text className={DETAIL}>{planNextLine(schedule, merged)}</Text> : null}
        {!hasWork ? <Text className={DETAIL}>No plan or routine yet. Open it to add one.</Text> : null}
      </Pressable>
      {!merged && hasWork ? (
        <View className={RULE}>
          <GoalWork schedule={schedule} goal={goal} plans={plans} routines={routines} onOpenPlan={onOpenPlan} onOpenRoutine={onOpenRoutine} />
        </View>
      ) : null}
    </View>
  );
}

/** Native port of components/goal/GoalsList.tsx: every goal with the plans and routines inside it, then the plans that serve no goal. */
export default function GoalsList({ schedule, onAddGoalToPlan, ...open }: GoalsListProps) {
  const { active, finished, unlinkedPlans } = useMemo(() => selectGoalGroups(schedule), [schedule]);
  const card = (group: GoalGroup) => <GoalCard key={group.goal.id} group={group} schedule={schedule} {...open} />;
  return (
    <View className="gap-3">
      {active.map(card)}
      {unlinkedPlans.length > 0 ? (
        <>
          <Text accessibilityRole="header" className={SECTION}>No goal</Text>
          {unlinkedPlans.map((plan) => (
            <View key={plan.id} className={`overflow-hidden ${CARD}`}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  haptic('light');
                  open.onOpenPlan(plan.id);
                }}
                className={HEAD}
              >
                <View className="flex-row items-start justify-between gap-3">
                  <Text className={TITLE}>{plan.title}</Text>
                  {isPlanRunning(plan) ? <HealthBadge health={planHealth(schedule, plan).health} /> : null}
                </View>
                <Text className={DETAIL}>{planNextLine(schedule, plan)}</Text>
              </Pressable>
              <View className={`flex-row py-1 ${RULE}`}>
                <Button
                  variant="ghost"
                  size="md"
                  accessibilityLabel={`Add a goal to ${plan.title}`}
                  onPress={() => {
                    haptic('light');
                    onAddGoalToPlan(plan.id);
                  }}
                >
                  Add goal
                </Button>
              </View>
            </View>
          ))}
        </>
      ) : null}
      {finished.length > 0 ? (
        <>
          <Text accessibilityRole="header" className={SECTION}>Finished</Text>
          {finished.map(card)}
        </>
      ) : null}
    </View>
  );
}
