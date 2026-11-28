import { Pressable, View } from 'react-native';
import { IconCheck, IconX } from '@tabler/icons-react-native';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * What the form understood from the end of the title ("6:00–7:00 AM · Mo We
 * Fr"), with ✕ to put the time and days back. Shown only while that text is
 * what set them; the text leaves the title only on save.
 */
export default function TimingChip({ label, onUndo }: { label: string; onUndo: () => void }) {
  return (
    <View
      accessibilityLiveRegion="polite"
      className="mt-2 flex-row items-center gap-1.5 self-start rounded-full border border-emerald-600/25 bg-emerald-50 py-0.5 pl-3 pr-0.5 dark:border-emerald-400/25 dark:bg-emerald-500/10"
    >
      <Icon icon={IconCheck} size={14} strokeWidth={2.5} className="text-emerald-800 dark:text-emerald-200" />
      <Text numberOfLines={1} className="shrink text-[13px] font-semibold text-emerald-800 dark:text-emerald-200" style={{ fontVariant: ['tabular-nums'] }}>
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Undo time from title"
        onPress={onUndo}
        className="h-11 w-11 items-center justify-center rounded-full active:bg-emerald-600/10"
      >
        <Icon icon={IconX} size={15} strokeWidth={2.5} className="text-emerald-700 dark:text-emerald-300" />
      </Pressable>
    </View>
  );
}
