import { forwardRef, type ComponentRef, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { IconChevronRight } from '@tabler/icons-react-native';
import type { Chip } from '@planr/core/lib/taskDraft/index';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/Text';
import ChipList from './ChipList';

interface RowCardProps {
  icon: ReactNode;
  title: string;
  /** Shown while nothing is set. */
  subtitle: string;
  chips?: Chip[];
  onPress: () => void;
  testID?: string;
}

/** One of the main page's rows: what it is, what's set, and a way in. */
const RowCard = forwardRef<ComponentRef<typeof View>, RowCardProps>(function RowCard({ icon, title, subtitle, chips = [], onPress, testID }, ref) {
  return (
    <Pressable
      ref={ref}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={subtitle}
      accessibilityValue={chips.length > 0 ? { text: chips.map((c) => c.label).join(', ') } : undefined}
      onPress={onPress}
      className="min-h-[64px] w-full flex-row items-center gap-3.5 rounded-2xl border border-neutral-200/70 bg-white px-4 py-3.5 active:bg-neutral-50 dark:border-white/[0.07] dark:bg-white/[0.04] dark:active:bg-white/[0.07]"
    >
      <View className="h-6 w-6 shrink-0 items-center justify-center">{icon}</View>
      <View className="min-w-0 flex-1">
        <Text className="text-[15px] font-semibold text-neutral-900 dark:text-white">{title}</Text>
        {chips.length > 0 ? (
          <ChipList chips={chips} />
        ) : (
          <Text className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">{subtitle}</Text>
        )}
      </View>
      <Icon icon={IconChevronRight} size={20} strokeWidth={2} className="shrink-0 text-neutral-700 dark:text-neutral-300" />
    </Pressable>
  );
});

export default RowCard;
