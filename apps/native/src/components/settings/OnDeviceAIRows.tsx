import { View } from 'react-native';
import { IconSparkles } from '@tabler/icons-react-native';
import { setAIEnabled, useOnDeviceAI } from '../../lib/ai/onDeviceAI';
import Toggle from '../ui/Toggle';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * Settings → On-device AI. Apple's own model, run on the phone: nothing is
 * sent anywhere. Says plainly why it's off when the phone can't run it.
 */
export default function OnDeviceAIRows() {
  const ai = useOnDeviceAI();
  const available = ai.availability === 'available';

  return (
    <View className="flex-row items-center gap-3 px-4 py-3.5">
      <View className="h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-neutral-100 bg-neutral-50 dark:border-white/[0.06] dark:bg-white/[0.04]">
        <Icon icon={IconSparkles} size={14} strokeWidth={2} className="text-neutral-500 dark:text-neutral-300" />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] font-semibold text-neutral-900 dark:text-white">On-device AI</Text>
        <Text className="text-[12.5px] font-medium text-neutral-500 dark:text-neutral-400">
          {available
            ? 'Notes, step ideas and quick add, written on this iPhone. Nothing leaves it.'
            : ai.message ?? 'Checking…'}
        </Text>
      </View>
      <Toggle on={available && ai.enabled} onChange={setAIEnabled} label="On-device AI" disabled={!available} />
    </View>
  );
}
