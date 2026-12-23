import { Pressable, View } from 'react-native';
import { IconChevronRight, IconTargetArrow } from '@tabler/icons-react-native';
import type { Plan, Schedule } from '@planr/core/lib/scheduleTypes';
import { goalTargetReading, sameName } from '@planr/core/lib/goalGroups';
import { haptic } from '../../lib/haptics';
import { CARD } from '../ui/surfaces';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/** Native port of components/goal/WorksToward.tsx: the goal a plan serves, at the top of the plan's page. */
export default function WorksToward({ schedule, plan, onOpenGoal }: { schedule: Schedule; plan: Plan; onOpenGoal: (goalId: string) => void }) {
  const goal = (schedule.goals ?? []).find((g) => g.id === plan.goalId);
  if (!goal) return null;
  const target = goalTargetReading(schedule, goal.id);
  // The page already says the name when the plan shares it: lead with the target instead.
  const lead = target && sameName(goal.title, plan.title) ? target.text : goal.title;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Works toward this goal: ${goal.title}${target ? `, ${target.text}` : ''}`}
      onPress={() => {
        haptic('light');
        onOpenGoal(goal.id);
      }}
      className={`min-h-[60px] flex-row items-center gap-3 px-4 py-3 active:bg-neutral-50 dark:active:bg-white/[0.03] ${CARD}`}
    >
      <Icon icon={IconTargetArrow} size={20} strokeWidth={1.7} className="shrink-0 text-neutral-500 dark:text-neutral-400" />
      <View className="min-w-0 flex-1">
        <Text className="text-[14px] text-neutral-600 dark:text-neutral-400">Works toward this goal</Text>
        <Text numberOfLines={1} className="text-[16px] font-semibold tabular-nums text-neutral-950 dark:text-white">{lead}</Text>
        {target && lead !== target.text ? <Text numberOfLines={1} className="mt-0.5 text-[14px] tabular-nums text-neutral-600 dark:text-neutral-400">{target.text}</Text> : null}
      </View>
      <Icon icon={IconChevronRight} size={16} strokeWidth={2.2} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
    </Pressable>
  );
}
