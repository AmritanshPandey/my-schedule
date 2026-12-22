import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { IconChevronLeft, IconChevronRight, IconLayoutGrid, IconPlus } from '@tabler/icons-react-native';
import type { DayKey, Task } from '@planr/core/lib/scheduleTypes';
import { todayISO } from '@planr/core/lib/dateUtils';
import { isPlanTask } from '@planr/core/lib/planTasks';
import { planMonth, type PlanCalendarStatus } from '@planr/core/lib/planCalendar';
import type { TrackingScope } from '@planr/core/lib/vacation';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import Button, { BUTTON_TEXT } from '../ui/Button';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import { SectionTitle } from '../ui/Typography';

// ── Constants ─────────────────────────────────────────────────────────────────

const DOW_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function cellStyles(status: PlanCalendarStatus): { box: string; text: string } {
  switch (status) {
    case 'completed':
      return { box: 'bg-emerald-100 dark:bg-emerald-500/[0.18]', text: 'text-emerald-900 dark:text-emerald-300' };
    case 'missed':
      return { box: 'bg-red-100 dark:bg-red-500/[0.18]', text: 'text-red-700 dark:text-red-300' };
    case 'partial':
      return { box: 'bg-amber-100 dark:bg-amber-500/[0.18]', text: 'text-amber-800 dark:text-amber-300' };
    case 'upcoming':
      return { box: 'bg-neutral-100 dark:bg-white/[0.05]', text: 'text-neutral-500 dark:text-neutral-400' };
    case 'none':
      return { box: '', text: 'text-neutral-400 dark:text-neutral-500' };
  }
}

const CELL = { width: `${100 / 7}%` as const, padding: 3 };

/**
 * Native port of components/plan/AccuracyCalendar.tsx — a plan's month grid of
 * completed / partial / missed / upcoming days with the month accuracy.
 */
export default function AccuracyCalendar({
  planId,
  activities,
  planStartDate,
  planEndDate,
  trackingStart,
  onAddTask,
}: {
  planId: string;
  activities: Record<DayKey, Task[]>;
  planStartDate?: string;
  planEndDate?: string;
  trackingStart?: TrackingScope;
  onAddTask: () => void;
}) {
  const today = useMemo(() => todayISO(), []);
  const now = new Date(today + 'T00:00:00');

  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());

  const stats = useMemo(
    () => planMonth({ year, month, planId, activities, today, planStart: planStartDate, planEnd: planEndDate, trackingStart }),
    [year, month, planId, activities, today, planStartDate, planEndDate, trackingStart],
  );
  const { days: calDays, scheduled } = stats;
  const firstDow = new Date(year, month, 1).getDay();

  const hasTasks = useMemo(() => Object.values(activities).some((tasks) => tasks.some((t) => isPlanTask(t, planId))), [activities, planId]);

  function prevMonth() {
    if (month === 0) {
      setYear((y) => y - 1);
      setMonth(11);
    } else setMonth((m) => m - 1);
  }
  function nextMonth() {
    if (month === 11) {
      setYear((y) => y + 1);
      setMonth(0);
    } else setMonth((m) => m + 1);
  }

  if (!hasTasks) {
    return (
      <View className="items-center rounded-2xl border border-neutral-200 bg-white px-6 py-10 dark:border-white/[0.08] dark:bg-neutral-900">
        <View className="mb-3 h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 dark:bg-white/[0.06]">
          <Icon icon={IconLayoutGrid} size={24} strokeWidth={1.8} className="text-neutral-500 dark:text-neutral-400" />
        </View>
        <Text className="mb-1 text-[15px] font-semibold text-neutral-900 dark:text-white">No linked tasks yet</Text>
        <Text className="mb-4 max-w-[200px] text-center text-[14px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          Link activities to this plan to start tracking accuracy.
        </Text>
        <Button
          variant="secondary"
          size="md"
          onPress={onAddTask}
          icon={<Icon icon={IconPlus} size={16} strokeWidth={2.5} className={BUTTON_TEXT.secondary} />}
        >
          Add activity
        </Button>
      </View>
    );
  }

  const statCell = (value: number, label: string, dot: string) => (
    <View className="flex-1 items-center" accessible accessibilityLabel={`${value} ${label.toLowerCase()}`}>
      <Text className={`text-[20px] font-extrabold leading-none tabular-nums ${value > 0 ? 'text-neutral-950 dark:text-white' : 'text-neutral-500 dark:text-neutral-400'}`}>{value}</Text>
      <View className="mt-1.5 flex-row items-center gap-1">
        <View className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
        <Text className="text-[13px] font-medium text-neutral-600 dark:text-neutral-400">{label}</Text>
      </View>
    </View>
  );

  return (
    <View>
      <View className="mb-3 flex-row items-start justify-between">
        <View>
          <SectionTitle>Accuracy</SectionTitle>
          <Text className="mt-0.5 text-[14px] font-medium text-neutral-500 dark:text-neutral-400">
            {MONTHS[month]} · {scheduled === 0 ? (stats.upcoming > 0 ? 'nothing due yet' : 'nothing scheduled') : `${scheduled} scheduled day${scheduled === 1 ? '' : 's'}`}
          </Text>
        </View>
        {scheduled > 0 ? (
          <Text className="text-[24px] font-extrabold leading-none tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">{stats.accuracy}%</Text>
        ) : null}
      </View>

      <View className="rounded-2xl border border-neutral-200 bg-white dark:border-white/[0.08] dark:bg-neutral-900">
        <View className="px-4 pb-4 pt-3">
          <View className="mb-2 flex-row items-center justify-between">
            <IconButton label="Previous month" variant="ghost" size="lg" className="-ml-2" onPress={prevMonth}>
              <Icon icon={IconChevronLeft} size={20} strokeWidth={2} className={ICON_BUTTON_TONE.ghost} />
            </IconButton>
            <Text className="text-[17px] font-bold tracking-[-0.3px] text-neutral-900 dark:text-white">
              {MONTHS[month]} {year}
            </Text>
            <IconButton label="Next month" variant="ghost" size="lg" className="-mr-2" onPress={nextMonth}>
              <Icon icon={IconChevronRight} size={20} strokeWidth={2} className={ICON_BUTTON_TONE.ghost} />
            </IconButton>
          </View>

          <View className="mb-2 flex-row">
            {DOW_LABELS.map((label) => (
              <View key={label} style={CELL}>
                <Text className="py-1 text-center text-[13px] font-medium text-neutral-500 dark:text-neutral-400">{label}</Text>
              </View>
            ))}
          </View>

          <View className="flex-row flex-wrap">
            {Array.from({ length: firstDow }, (_, i) => (
              <View key={`blank-${i}`} style={CELL} />
            ))}
            {calDays.map(({ day, dateISO, status }) => {
              const tone = cellStyles(status);
              return (
                <View key={dateISO} style={CELL}>
                  <View accessibilityLabel={`${dateISO} ${status}`} className={`aspect-square items-center justify-center rounded-[10px] ${tone.box} ${dateISO === today ? 'border-[1.5px] border-neutral-950 dark:border-white' : ''}`}>
                    <Text className={`text-[14px] font-semibold ${tone.text}`}>{day}</Text>
                  </View>
                </View>
              );
            })}
          </View>

          {/* Counts, each carrying its cell colour, so the row is the legend too */}
          <View className="mt-4 flex-row gap-2 border-t border-neutral-100 pt-4 dark:border-white/[0.06]">
            {statCell(stats.completed, 'Done', 'bg-emerald-500 dark:bg-emerald-400')}
            {statCell(stats.partial, 'Partial', 'bg-amber-500 dark:bg-amber-400')}
            {statCell(stats.missed, 'Missed', 'bg-red-500 dark:bg-red-400')}
            {statCell(stats.upcoming, 'Upcoming', 'bg-neutral-300 dark:bg-white/25')}
          </View>
        </View>
      </View>
    </View>
  );
}
