import { View } from 'react-native';
import { IconRefreshAlert } from '@tabler/icons-react-native';
import { Icon } from './ui/Icon';
import { Text } from './ui/Text';

/**
 * Shown when this build is older than the data it found (lib/modelVersion.ts).
 * The app stays readable but stops saving, so it can't overwrite what a newer
 * version wrote. Says what happened and the one way out.
 */
export default function UpdateRequiredBanner({ className = '' }: { className?: string }) {
  return (
    <View
      accessibilityRole="alert"
      testID="update-required-banner"
      className={`flex-row items-center gap-3 rounded-2xl bg-amber-500/10 px-4 py-3 dark:bg-amber-400/10 ${className}`}
    >
      <Icon icon={IconRefreshAlert} size={22} strokeWidth={1.9} className="text-amber-700 dark:text-amber-300" />
      <View className="min-w-0 flex-1">
        <Text className="text-[14px] font-semibold leading-tight text-neutral-900 dark:text-white">Update PlanR to keep going</Text>
        <Text className="mt-0.5 text-[12px] leading-snug text-neutral-600 dark:text-neutral-300">
          Your data was saved by a newer version. You can look around, but changes are paused until you update.
        </Text>
      </View>
    </View>
  );
}
