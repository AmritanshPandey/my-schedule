import { View } from 'react-native';
import type { Goal } from '@planr/core/lib/scheduleTypes';
import { Text } from '../ui/Text';

const LABEL: Record<Goal['status'], string> = { active: 'Active', completed: 'Completed', paused: 'Paused', archived: 'Archived' };

/** Where a goal stands when it isn't being judged: finished, paused or put away. */
export default function GoalStatusPill({ status }: { status: Goal['status'] }) {
  return (
    <View className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 dark:bg-white/[0.06]">
      <Text className="text-[13px] font-semibold text-neutral-600 dark:text-neutral-400">{LABEL[status]}</Text>
    </View>
  );
}
