import { useState } from 'react';
import { View } from 'react-native';
import { IconCopy, IconPlus } from '@tabler/icons-react-native';
import type { DayKey } from '@planr/core/lib/scheduleTypes';
import Button, { BUTTON_TEXT } from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/Text';
import { typography } from '../../ui/Typography';
import WeekdayPicker from '../../ui/WeekdayPicker';
import TimeSlotPicker, { type EditableSlot } from '../../TimeSlotPicker';
import { SheetPage } from './SheetPager';

interface AddTimesPageProps {
  taskName: string;
  initialSlots: EditableSlot[];
  /** Picked days and times join this task. */
  onAddTimes?: (days: DayKey[], slots: EditableSlot[]) => void;
  /** A separate copy, on the picked days (or the task's own). */
  onMakeCopy?: (days: DayKey[]) => void;
  onBack: () => void;
}

/** Edit mode's "Add days or times", with "Make a separate copy". */
export default function AddTimesPage({ taskName, initialSlots, onAddTimes, onMakeCopy, onBack }: AddTimesPageProps) {
  const [days, setDays] = useState<DayKey[]>([]);
  const [slots, setSlots] = useState<EditableSlot[]>(initialSlots.length ? initialSlots : [{ startTime: '', endTime: '' }]);

  return (
    <SheetPage
      title="Add days or times"
      leading="back"
      onLeading={onBack}
      footer={
        <>
          {onAddTimes ? (
            <Button fullWidth onPress={() => onAddTimes(days, slots)} disabled={days.length === 0 || !slots.some((x) => x.startTime && x.endTime)}>
              <Icon icon={IconPlus} size={16} strokeWidth={2.5} className={BUTTON_TEXT.primary} />
              Add days or times
            </Button>
          ) : null}
          {onMakeCopy ? (
            <Button fullWidth variant="ghost" onPress={() => onMakeCopy(days)}>
              <Icon icon={IconCopy} size={15} className="text-neutral-700 dark:text-neutral-200" />
              Make a separate copy
            </Button>
          ) : null}
        </>
      }
    >
      <Text className="text-[13px] leading-snug text-neutral-600 dark:text-neutral-400">
        They join {taskName || 'this task'}: one task, with each day and time you add.
      </Text>
      <View>
        <Text className={`mb-2.5 ${typography.eyebrow}`}>Days</Text>
        <WeekdayPicker selected={days} onChange={setDays} allowEmpty />
      </View>
      <TimeSlotPicker slots={slots} onSlotsChange={setSlots} />
    </SheetPage>
  );
}
