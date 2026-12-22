import { View } from 'react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { plansForGoal } from '@planr/core/lib/goalMutations';
import { routinesForGoal } from '@planr/core/lib/planTasks';
import { todayISO } from '@planr/core/lib/dateUtils';
import { typography } from '../ui/Typography';
import { Text } from '../ui/Text';

/** The plans and routines working toward a goal. Read-only: each is linked from its own form. */
export default function GoalWork({ schedule, goalId }: { schedule: Schedule; goalId: string }) {
  const groups = [
    { label: 'Plans', items: plansForGoal(schedule, goalId) },
    { label: 'Routines', items: routinesForGoal(schedule, goalId, todayISO()) },
  ].filter((g) => g.items.length > 0);
  if (groups.length === 0) {
    return (
      <View>
        <Text className={`mb-2 ${typography.eyebrow}`}>Plans</Text>
        <Text className="text-[14px] text-neutral-500 dark:text-neutral-400">No plans linked yet — link one from a Plan's Goal field.</Text>
      </View>
    );
  }
  return (
    <View className="gap-4">
      {groups.map((group) => (
        <View key={group.label}>
          <Text className={`mb-2 ${typography.eyebrow}`}>{group.label}</Text>
          <View className="gap-1.5">
            {group.items.map((item) => (
              <View key={item.id} className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
                <Text className="text-[14px] font-medium text-neutral-700 dark:text-neutral-300">{item.title}</Text>
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
