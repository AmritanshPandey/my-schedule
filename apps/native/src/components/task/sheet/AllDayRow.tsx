import { View } from 'react-native';
import { Text } from '../../ui/Text';
import Toggle from '../../ui/Toggle';

interface AllDayRowProps {
  on: boolean;
  onChange: (on: boolean) => void;
}

/** "All day" switch: the task lasts the whole day, so no time slots. */
export default function AllDayRow({ on, onChange }: AllDayRowProps) {
  return (
    <View className="min-h-11 flex-row items-center justify-between gap-3">
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] font-semibold text-neutral-900 dark:text-white">All day</Text>
        <Text className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">The task lasts the whole day.</Text>
      </View>
      <Toggle on={on} onChange={onChange} label="All day" />
    </View>
  );
}
