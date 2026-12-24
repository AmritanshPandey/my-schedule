import { Pressable, View } from 'react-native';
import { haptic } from '../../../lib/haptics';
import { Text } from '../../ui/Text';

interface AllDayRowProps {
  on: boolean;
  onChange: (on: boolean) => void;
  /** "This day only" on an any-time task: shown on, not changeable. */
  readOnly?: boolean;
}

/** "Any time" switch: the task has no set time, so no time slots. The whole
 *  row is the switch (a ≥44px target); the track inside is purely visual. */
export default function AllDayRow({ on, onChange, readOnly }: AllDayRowProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel="Any time"
      onPress={() => {
        if (readOnly) return;
        haptic('light');
        onChange(!on);
      }}
      className="min-h-11 flex-row items-center justify-between gap-3"
    >
      <View className="min-w-0 flex-1">
        <Text className="text-[16px] font-semibold text-neutral-900 dark:text-white">Any time</Text>
        <Text className="mt-0.5 text-[14px] text-neutral-600 dark:text-neutral-400">{readOnly ? 'No set time on this day.' : 'No set time. Do it when it suits you.'}</Text>
      </View>
      <View className={`relative h-[26px] w-[44px] shrink-0 rounded-full ${on ? 'bg-[#00A63E]' : 'bg-neutral-200 dark:bg-white/[0.12]'}`}>
        <View className={`absolute top-[3px] h-5 w-5 rounded-full bg-white ${on ? 'left-[21px]' : 'left-[3px]'}`} />
      </View>
    </Pressable>
  );
}
