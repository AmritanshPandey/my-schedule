import { View } from 'react-native';
import { IconSparkles } from '@tabler/icons-react-native';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * The one mark on text Apple's on-device model wrote: quiet, so the note reads
 * as the app's own voice, but honest about who worded it.
 */
export default function OnDeviceLabel({ className = 'mt-1' }: { className?: string }) {
  return (
    <View className={`flex-row items-center gap-1 ${className}`} accessibilityLabel="Written on device by Apple Intelligence">
      <Icon icon={IconSparkles} size={11} strokeWidth={2} className="text-neutral-500 dark:text-neutral-400" />
      <Text className="text-[11.5px] font-semibold text-neutral-500 dark:text-neutral-400">Written on device</Text>
    </View>
  );
}
