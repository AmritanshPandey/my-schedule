import type { ComponentProps } from 'react';
import { Pressable, View } from 'react-native';
import { IconChevronRight, IconRepeat } from '@tabler/icons-react-native';
import type { Goal, Plan, Schedule } from '@planr/core/lib/scheduleTypes';
import { planNextLine, planRowLabel, routineRowLabel, type GoalGroup } from '@planr/core/lib/goalGroups';
import { haptic } from '../../lib/haptics';
import { SECTION_ICONS } from '../SectionIcons';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

type Glyph = ComponentProps<typeof Icon>['icon'];

/** A plan's own icon, the one its page and tasks carry. */
export function planIcon(plan: Plan): Glyph {
  return (SECTION_ICONS.find((entry) => entry.name === plan.emoji) ?? SECTION_ICONS[0]).icon;
}

function WorkRow({ icon, label, detail, divided, onPress }: { icon: Glyph; label: string; detail: string; divided: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${detail}`}
      onPress={() => {
        haptic('light');
        onPress();
      }}
      className={`min-h-[60px] flex-row items-center gap-3 px-4 py-3 active:bg-neutral-50 dark:active:bg-white/[0.03] ${divided ? 'border-t border-neutral-100 dark:border-white/[0.06]' : ''}`}
    >
      <Icon icon={icon} size={20} strokeWidth={1.7} className="shrink-0 text-neutral-500 dark:text-neutral-400" />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={1} className="text-[16px] font-medium text-neutral-950 dark:text-white">{label}</Text>
        <Text numberOfLines={1} className="mt-0.5 text-[14px] text-neutral-600 dark:text-neutral-400">{detail}</Text>
      </View>
      <Icon icon={IconChevronRight} size={16} strokeWidth={2.2} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
    </Pressable>
  );
}

/** Native port of components/goal/GoalWork.tsx: the plans and routines that serve a goal, each opening its own page. */
export default function GoalWork({
  schedule,
  goal,
  plans,
  routines,
  onOpenPlan,
  onOpenRoutine,
}: Pick<GoalGroup, 'plans' | 'routines'> & {
  schedule: Schedule;
  goal: Goal;
  onOpenPlan: (planId: string) => void;
  onOpenRoutine: (routineId: string) => void;
}) {
  return (
    <View>
      {plans.map((plan, i) => (
        <WorkRow key={plan.id} divided={i > 0} icon={planIcon(plan)} label={planRowLabel(goal, plan)} detail={planNextLine(schedule, plan)} onPress={() => onOpenPlan(plan.id)} />
      ))}
      {routines.map((routine, i) => (
        <WorkRow key={routine.id} divided={plans.length + i > 0} icon={IconRepeat} label={routineRowLabel(goal, routine)} detail="Ongoing, no end date" onPress={() => onOpenRoutine(routine.id)} />
      ))}
    </View>
  );
}
