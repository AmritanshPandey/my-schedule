import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconPlayerPlay } from '@tabler/icons-react-native';
import { formatClock, totalElapsedMs, type FocusState } from '@planr/core/lib/focusSession';
import { useNowTick } from '../../lib/useFocusSession';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * Native port of components/focus/FocusResumeBar.tsx: a running session you've
 * stepped away from, as one slim bar above the tab bar (or the screen's foot
 * when the tab bar is hidden). Shows only while the session runs in the
 * background for a task that still exists and isn't done.
 */
export default function FocusResumeBar({
  focus,
  taskTitle,
  aboveNav,
}: {
  focus: { state: FocusState | null; open: boolean; recap: unknown; reopen: () => void };
  taskTitle: string | null;
  /** The tab bar is showing: sit above it. */
  aboveNav: boolean;
}) {
  const insets = useSafeAreaInsets();
  const state = focus.state;
  const now = useNowTick(!!state && state.runningSince != null && !focus.open);
  if (!state || focus.open || focus.recap || !taskTitle) return null;
  const navBottom = Math.max(16, insets.bottom + 4);
  const bottom = aboveNav ? navBottom + 64 + 8 : navBottom;
  return (
    <View pointerEvents="box-none" className="absolute inset-x-0 z-40 items-center px-4" style={{ bottom }}>
      <View accessibilityRole="summary" className="w-full max-w-[420px] flex-row items-center gap-3 rounded-2xl bg-neutral-900 py-1.5 pl-4 pr-1.5 dark:bg-white">
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-[14px] font-bold text-white dark:text-neutral-950">{taskTitle}</Text>
          <Text className="text-[12px] font-semibold text-white/70 dark:text-neutral-600" style={{ fontVariant: ['tabular-nums'] }}>
            {state.runningSince == null ? 'Paused · ' : 'Focus · '}
            {formatClock(totalElapsedMs(state, now))}
          </Text>
        </View>
        <Pressable
          onPress={focus.reopen}
          accessibilityRole="button"
          accessibilityLabel={`Resume ${taskTitle}`}
          className="h-11 flex-row items-center gap-1.5 rounded-xl bg-white/15 px-4 active:bg-white/25 dark:bg-neutral-950/10"
        >
          <Icon icon={IconPlayerPlay} size={16} strokeWidth={2.6} className="text-white dark:text-neutral-950" />
          <Text className="text-[15px] font-bold text-white dark:text-neutral-950">Resume</Text>
        </Pressable>
      </View>
    </View>
  );
}
