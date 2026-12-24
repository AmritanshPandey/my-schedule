import { useEffect, useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { IconChevronDown, IconChevronUp, IconClock, IconRepeat } from '@tabler/icons-react-native';
import { addDaysToISO } from '@planr/core/lib/dateUtils';
import { DAY_FULL_LABELS, dayKeyOfISO } from '@planr/core/lib/scheduleConstants';
import {
  applyRepeat,
  dayChoice,
  dayLabel,
  pickDay,
  repeatEndNote,
  repeatOptions,
  repeatValue,
  showsDayChoice,
  timeLabel,
  whenHeading,
  type DraftSchedule,
  type RepeatValue,
} from '@planr/core/lib/taskDraft/index';
import { haptic } from '../../../lib/haptics';
import Button from '../../ui/Button';
import DateInput from '../../ui/DateInput';
import { ChoiceChip, chipClass, chipTextClass } from '../../ui/FormChips';
import { Icon } from '../../ui/Icon';
import Select from '../../ui/Select';
import { Text } from '../../ui/Text';
import type { DayAllocationEnv } from './DayAllocationPage';
import { PageLabel } from './SheetPager';
import TimeSlotEditor from './TimeSlotEditor';
import { nextDateOn } from './slots';

interface WhenRowProps {
  schedule: DraftSchedule;
  env: DayAllocationEnv;
  /** What the title was read as. When it changes, the time panel closes: it would show the old time. */
  typed?: string;
  onChange: (next: DraftSchedule) => void;
  /** The full schedule page: several times a day, an end, a date range, different times per day. */
  onOpenSchedule: () => void;
}

/** When a task happens: the day, the time and how it repeats, each one tap. Twin of the web's WhenRow. */
export default function WhenRow({ schedule: s, env, typed, onChange, onOpenSchedule }: WhenRowProps) {
  const [timeOpen, setTimeOpen] = useState(false);
  useEffect(() => setTimeOpen(false), [typed, s.mode]);

  const choice = dayChoice(s, env.todayISO);
  const daysShown = showsDayChoice(s, env.todayISO);
  // More than one time, or times that differ by day, need the full page.
  const manyTimes = s.mode === 'custom' || s.slots.length > 1;
  const timed = !s.allDay && s.slots.length > 0;
  const slotDate = s.mode === 'repeat' && s.every.unit === 'week' ? nextDateOn(s.days, s.dateISO > env.todayISO ? s.dateISO : env.todayISO) : s.dateISO;
  const end = repeatEndNote(s);

  const setDay = (iso: string) => {
    haptic('light');
    onChange(pickDay(s, iso));
  };
  function setRepeat(value: RepeatValue) {
    if (value === 'custom') return onOpenSchedule();
    haptic('light');
    onChange(applyRepeat(s, value, env.todayISO));
  }

  return (
    <View>
      <PageLabel>{daysShown ? whenHeading(s) : 'When'}</PageLabel>
      {daysShown ? (
        <View className="mb-2.5 flex-row flex-wrap gap-2">
          <ChoiceChip active={choice === 'today'} label="Today" onPress={() => setDay(env.todayISO)} />
          <ChoiceChip active={choice === 'tomorrow'} label="Tomorrow" onPress={() => setDay(addDaysToISO(env.todayISO, 1))} />
          <DateInput
            value={s.dateISO}
            onChange={(v) => v && setDay(v)}
            ariaLabel="Pick a day"
            chip={{ active: choice === 'other', label: choice === 'other' ? dayLabel(s.dateISO, env.todayISO) : 'Pick a day' }}
          />
        </View>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Time, ${timeLabel(s)}`}
          accessibilityState={manyTimes ? undefined : { expanded: timeOpen }}
          onPress={() => {
            Keyboard.dismiss();
            if (manyTimes) onOpenSchedule();
            else setTimeOpen((v) => !v);
          }}
          className={chipClass(false)}
        >
          <Icon icon={IconClock} size={16} strokeWidth={2} className={chipTextClass(false)} />
          <Text numberOfLines={1} className={chipTextClass(false)}>{timeLabel(s)}</Text>
          <Icon icon={timeOpen ? IconChevronUp : IconChevronDown} size={16} strokeWidth={2} className={chipTextClass(false)} />
        </Pressable>
        <Select label="Repeats" value={repeatValue(s)} options={repeatOptions(s)} onChange={(v) => setRepeat(v as RepeatValue)} icon={IconChevronDown} chip={IconRepeat} />
      </View>

      {timeOpen && !manyTimes ? (
        <View className="mt-4 gap-4">
          <TimeSlotEditor
            live
            initial={timed ? s.slots[0] : undefined}
            defaultMinutes={env.defaultMinutes}
            freeLabel={slotDate === env.todayISO ? 'Free today' : `Free ${DAY_FULL_LABELS[dayKeyOfISO(slotDate)]}`}
            freeSlots={env.freeSlotsOn(slotDate)}
            onSave={(slot) => onChange({ ...s, slots: [slot], allDay: false, touched: true })}
          />
          {timed ? (
            <Button
              variant="secondary"
              fullWidth
              accessibilityLabel="Set to any time"
              onPress={() => {
                haptic('light');
                setTimeOpen(false);
                onChange({ ...s, slots: [], allDay: true, touched: true });
              }}
            >
              Set to any time
            </Button>
          ) : null}
        </View>
      ) : null}

      {end ? <Text className="mt-2 text-[14px] text-neutral-600 dark:text-neutral-400">{end}</Text> : null}
    </View>
  );
}
