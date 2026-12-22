import { useDeferredValue, useMemo } from 'react';
import { View } from 'react-native';
import { IconX } from '@tabler/icons-react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { declineWeek, draftWeek, draftWeekFor, isWeekAnswered, type WeekDraft } from '@planr/core/lib/weekDraft';
import { haptic } from '../../lib/haptics';
import Button from '../ui/Button';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import { Icon } from '../ui/Icon';
import { CARD } from '../ui/surfaces';
import { Text } from '../ui/Text';
import { isReviewTime } from './WeeklyReviewCard';

/** The draft to offer on Overview, or null: not the weekend, answered, or nothing to change. */
export function useWeekDraft(schedule: Schedule): WeekDraft | null {
  const deferred = useDeferredValue(schedule);
  const now = new Date();
  const due = isReviewTime(now) && !isWeekAnswered(schedule, draftWeekFor(now).weekStart);
  const draft = useMemo(() => (due ? draftWeek(deferred) : null), [due, deferred]);
  return draft?.changes.length ? draft : null;
}

/**
 * Saturday to Monday, on Overview: the week is drafted and ready to look over.
 * Gone once it's been used or put off, and never there with nothing to change.
 */
export default function WeekDraftCard({ draft, setSchedule, onOpen }: {
  draft: WeekDraft;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  onOpen: () => void;
}) {
  const { weekStart, isNextWeek } = draft;
  const count = draft.changes.length;

  return (
    <View testID="week-draft-card" className={`${CARD} px-4 pb-3 pt-2`}>
      <View className="flex-row items-start gap-2">
        <Text accessibilityRole="header" className="min-w-0 flex-1 pt-2 text-[16px] font-semibold leading-snug text-neutral-950 dark:text-white">
          {isNextWeek ? 'Next week is drafted' : 'This week is drafted'}
        </Text>
        <View className="-mr-2">
          <IconButton
            label="Not this week"
            variant="ghost"
            onPress={() => {
              haptic('light');
              setSchedule((prev) => declineWeek(prev, weekStart));
            }}
          >
            <Icon icon={IconX} size={18} strokeWidth={2} className={ICON_BUTTON_TONE.ghost} />
          </IconButton>
        </View>
      </View>
      <Text className="text-[14px] font-medium leading-snug text-neutral-600 dark:text-neutral-400">
        {`${count} ${count === 1 ? 'change' : 'changes'} that would make it easier to finish`}
      </Text>
      <View className="mt-3 flex-row">
        <Button size="md" onPress={() => { haptic('light'); onOpen(); }}>Look it over</Button>
      </View>
    </View>
  );
}
