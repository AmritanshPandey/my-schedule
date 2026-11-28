import { View } from 'react-native';
import { IconBeach } from '@tabler/icons-react-native';
import type { VacationRange } from '@planr/core/lib/scheduleTypes';
import { vacationUntilLabel } from '@planr/core/lib/vacationLabels';
import Button from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/** Today on a day off (mirrors components/vacation/VacationBanner.tsx). */
export default function VacationBanner({
  vacation,
  isToday,
  onEndEarly,
  className = '',
}: {
  vacation: VacationRange;
  isToday: boolean;
  onEndEarly: () => void;
  className?: string;
}) {
  return (
    <View
      accessibilityRole="summary"
      testID="vacation-banner"
      className={`flex-row items-center gap-3 rounded-2xl bg-sky-500/10 px-4 py-3 dark:bg-sky-400/10 ${className}`}
    >
      <Icon icon={IconBeach} size={22} strokeWidth={1.9} className="text-sky-700 dark:text-sky-300" />
      <View className="min-w-0 flex-1">
        <Text className="text-[14px] font-semibold leading-tight text-neutral-900 dark:text-white">{vacationUntilLabel(vacation)}</Text>
        <Text className="mt-0.5 text-[12px] leading-snug text-neutral-600 dark:text-neutral-300">Nothing expected · streak held</Text>
      </View>
      {isToday && (
        <Button variant="secondary" size="md" onPress={onEndEarly}>
          Back early
        </Button>
      )}
    </View>
  );
}
