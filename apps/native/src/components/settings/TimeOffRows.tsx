import { useState } from 'react';
import { View } from 'react-native';
import { IconBeach, IconTrash } from '@tabler/icons-react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { addVacation, endVacationEarly, removeVacation, vacationOn } from '@planr/core/lib/vacation';
import { vacationDaysLabel, vacationRangeLabel } from '@planr/core/lib/vacationLabels';
import { addDaysToISO, localISODate } from '@planr/core/lib/dateUtils';
import { haptic } from '../../lib/haptics';
import DateInput from '../ui/DateInput';
import Button from '../ui/Button';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/**
 * Settings → Time off (mirrors components/settings/TimeOffRows.tsx). Book a
 * break by date; while it runs nothing is expected — no misses, no streak
 * breaks, no reminders.
 */
export default function TimeOffRows({
  schedule,
  setSchedule,
}: {
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
}) {
  const today = localISODate(new Date());
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addDaysToISO(today, 6));
  const vacations = schedule.preferences?.vacations ?? [];
  const current = vacationOn(vacations, today);
  const upcoming = vacations.filter((v) => v.endISO >= today);
  const valid = !!start && !!end && end >= start;

  return (
    <View>
      {upcoming.map((v) => {
        const running = current?.id === v.id;
        return (
          <View key={v.id} className="flex-row items-center gap-3 border-b border-neutral-100 px-4 py-3 dark:border-white/[0.05]">
            <Icon icon={IconBeach} size={20} strokeWidth={1.9} className="text-sky-700 dark:text-sky-300" />
            <View className="min-w-0 flex-1">
              <Text className="text-[13px] font-semibold text-neutral-800 dark:text-white">{vacationRangeLabel(v)}</Text>
              <Text className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {running ? 'On now' : 'Booked'} · {vacationDaysLabel(v)}
              </Text>
            </View>
            {running ? (
              <Button variant="secondary" size="md" onPress={() => { haptic('light'); setSchedule((prev) => endVacationEarly(prev, v.id, today)); }}>
                Back early
              </Button>
            ) : (
              <IconButton label={`Cancel break ${vacationRangeLabel(v)}`} size="lg" onPress={() => { haptic('light'); setSchedule((prev) => removeVacation(prev, v.id)); }}>
                <Icon icon={IconTrash} size={18} strokeWidth={2} className={ICON_BUTTON_TONE.secondary} />
              </IconButton>
            )}
          </View>
        );
      })}
      <View className="gap-3 px-4 py-3.5">
        <View className="flex-row items-start gap-2">
          <View className="min-w-0 flex-1">
            <DateInput value={start} onChange={setStart} min={today} label="From" />
          </View>
          <View className="min-w-0 flex-1">
            <DateInput value={end} onChange={setEnd} min={start || today} label="Until" />
          </View>
        </View>
        <Button
          variant="primary"
          size="md"
          disabled={!valid}
          onPress={() => { haptic('medium'); setSchedule((prev) => addVacation(prev, start, end)); }}
        >
          Book time off
        </Button>
        <Text className="text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">
          No misses, reminders or streak breaks while you’re away.
        </Text>
      </View>
    </View>
  );
}
