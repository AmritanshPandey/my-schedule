import { ActivityIndicator, Pressable, View } from 'react-native';
import { IconSparkles, IconX } from '@tabler/icons-react-native';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * Quick add with Apple's on-device model. Before: a button that offers to
 * fill the form from what was typed. After: what it filled in, with ✕ to put
 * the form back — the same shape as TimingChip, which reads typed times
 * without a model.
 */
export function AIFillButton({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      testID="ai-fill"
      accessibilityRole="button"
      accessibilityLabel="Fill in the form from the title, on device"
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      className="mt-2 min-h-[44px] flex-row items-center gap-1.5 self-start rounded-full border border-neutral-200 px-3.5 active:bg-neutral-100 dark:border-white/[0.10] dark:active:bg-white/[0.06]"
    >
      {busy ? <ActivityIndicator size="small" /> : <Icon icon={IconSparkles} size={14} strokeWidth={2} className="text-neutral-600 dark:text-neutral-300" />}
      <Text className="text-[13px] font-semibold text-neutral-700 dark:text-neutral-200">{busy ? 'Reading…' : 'Fill in from title'}</Text>
    </Pressable>
  );
}

export function AIFillChip({ label, onUndo }: { label: string; onUndo: () => void }) {
  return (
    <View
      accessibilityLiveRegion="polite"
      className="mt-2 flex-row items-center gap-1.5 self-start rounded-full border border-neutral-300 bg-neutral-50 py-0.5 pl-3 pr-0.5 dark:border-white/[0.12] dark:bg-white/[0.05]"
    >
      <Icon icon={IconSparkles} size={13} strokeWidth={2} className="text-neutral-600 dark:text-neutral-300" />
      <Text numberOfLines={1} className="shrink text-[13px] font-semibold text-neutral-800 dark:text-neutral-100" style={{ fontVariant: ['tabular-nums'] }}>
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Undo fill from title"
        onPress={onUndo}
        className="h-11 w-11 items-center justify-center rounded-full active:bg-neutral-200/60 dark:active:bg-white/10"
      >
        <Icon icon={IconX} size={15} strokeWidth={2.5} className="text-neutral-600 dark:text-neutral-300" />
      </Pressable>
    </View>
  );
}
