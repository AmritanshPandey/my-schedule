import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { IconX } from '@tabler/icons-react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { acceptSuggestion, dismissSuggestion, isSuggestionCurrent, pickTodaySuggestion, type TodaySuggestion } from '@planr/core/lib/todaySuggestion';
import { revertChange } from '@planr/core/lib/revertChange';
import { haptic } from '../lib/haptics';
import Button from './ui/Button';
import IconButton, { ICON_BUTTON_TONE } from './ui/IconButton';
import { Icon } from './ui/Icon';
import { CARD } from './ui/surfaces';
import { Text } from './ui/Text';

type Toast = string | { message: string; actionLabel?: string; onAction?: () => void };

/**
 * The one change suggested at the top of Today (lib/todaySuggestion.ts).
 *
 * Chosen as Today opens, before it draws, and never swapped while it's on
 * screen: it can leave, but a new one waits for the next time Today opens, so
 * rows don't move under a thumb.
 */
export default function TodaySuggestionCard({
  schedule,
  setSchedule,
  hidden,
  onEdit,
  onToast,
}: {
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  /** Out of the way while the day is being edited. */
  hidden: boolean;
  onEdit: (target: TodaySuggestion['edit']) => void;
  onToast: (toast: Toast) => void;
}) {
  const [picked, setPicked] = useState(() => pickTodaySuggestion(schedule));
  const current = picked && isSuggestionCurrent(schedule, picked) ? picked : null;

  // Coming back to the app is opening Today again. One still true stays put.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setPicked((was) => (was && isSuggestionCurrent(schedule, was) ? was : pickTodaySuggestion(schedule)));
    });
    return () => sub.remove();
  }, [schedule]);

  if (hidden || !current) return null;

  function accept(s: TodaySuggestion) {
    const before = schedule;
    const after = acceptSuggestion(before, s);
    if (after === before) {
      setPicked(null);
      onToast('That no longer fits, so nothing changed');
      return;
    }
    haptic('medium');
    setSchedule((prev) => (prev === before ? after : acceptSuggestion(prev, s)));
    onToast({ message: s.done, actionLabel: 'Undo', onAction: () => { haptic('light'); setSchedule((prev) => revertChange(prev, before, after)); } });
  }

  return (
    <View testID="today-suggestion" className={`${CARD} mb-3 px-4 pb-3 pt-2`}>
      <View className="flex-row items-start gap-2">
        <Text accessibilityRole="header" className="min-w-0 flex-1 pt-2 text-[16px] font-semibold leading-snug text-neutral-950 dark:text-white">
          {current.title}
        </Text>
        <View className="-mr-2">
          <IconButton
            label="Not now"
            accessibilityHint="Hides this suggestion"
            variant="ghost"
            onPress={() => {
              haptic('light');
              setSchedule((prev) => dismissSuggestion(prev, current));
            }}
          >
            <Icon icon={IconX} size={18} strokeWidth={2} className={ICON_BUTTON_TONE.ghost} />
          </IconButton>
        </View>
      </View>
      <Text className="text-[15px] font-medium leading-snug text-neutral-800 dark:text-neutral-200">{current.change}</Text>
      <Text className="mt-0.5 text-[14px] font-medium leading-snug text-neutral-600 dark:text-neutral-400">{current.reason}</Text>
      <View className="mt-3 flex-row flex-wrap items-center gap-1.5">
        <Button size="md" onPress={() => accept(current)}>{current.label}</Button>
        <Button
          size="md"
          variant="ghost"
          onPress={() => {
            haptic('light');
            onEdit(current.edit);
          }}
        >
          Edit
        </Button>
      </View>
    </View>
  );
}
