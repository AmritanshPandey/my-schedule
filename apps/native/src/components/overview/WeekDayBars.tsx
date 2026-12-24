import { Pressable, View } from 'react-native';
import { IconCheck } from '@tabler/icons-react-native';
import { weekDayReading, type WeekDayStatus } from '@planr/core/lib/overview';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

const HEIGHT = 84;

/**
 * Native port of components/overview/WeekDayBars.tsx (`roomy`): seven columns filled to
 * how much of each day got done, ticked when all of it did. A day with nothing
 * done keeps a rose foot, so it doesn't look like a day off, and a day with
 * nothing to read yet is a flat mark over its planned count.
 */
export default function WeekDayBars({ days, onOpenDay }: { days: WeekDayStatus[]; onOpenDay: (dateISO: string) => void }) {
  return (
    <View className="flex-row gap-1">
      {days.map((day) => {
        const recorded = !day.isFuture && day.total > 0;
        const allMissed = recorded && day.credit === 0 && day.missed > 0;
        const caption = day.isToday ? 'font-semibold text-neutral-950 dark:text-white' : 'font-medium text-neutral-500 dark:text-neutral-400';
        return (
          <Pressable
            key={day.day}
            accessibilityRole="button"
            accessibilityState={{ selected: day.isToday }}
            accessibilityLabel={weekDayReading(day)}
            onPress={() => onOpenDay(day.dateISO)}
            className={`min-w-0 flex-1 items-center rounded-2xl px-1 pb-2 pt-1.5 active:opacity-70 ${day.isToday ? 'bg-neutral-100 dark:bg-white/[0.07]' : ''}`}
          >
            <View
              className={`w-full justify-end overflow-hidden rounded-[10px] ${day.isToday ? 'bg-neutral-200 dark:bg-white/[0.12]' : 'bg-neutral-100 dark:bg-white/[0.08]'}`}
              style={recorded ? { height: HEIGHT, maxWidth: 32 } : { height: 6, marginTop: HEIGHT - 6, maxWidth: 32 }}
            >
              {recorded && day.pct > 0 && <View className="w-full rounded-t-[4px] bg-emerald-600 dark:bg-emerald-500" style={{ height: `${Math.min(100, Math.max(day.pct, 5))}%` }} />}
              {allMissed && <View className="h-1.5 w-full bg-rose-500" />}
              {recorded && day.pct >= 100 && (
                <View className="absolute inset-x-0 top-1.5 items-center">
                  <Icon icon={IconCheck} size={14} strokeWidth={3} className="text-white dark:text-neutral-950" />
                </View>
              )}
            </View>
            <Text maxFontSizeMultiplier={1.2} className={`mt-2 text-[12px] leading-4 ${caption}`}>{day.label}</Text>
            <Text maxFontSizeMultiplier={1.2} className={`readout text-[12px] leading-4 ${caption}`}>{day.total === 0 ? '–' : !recorded && day.done === 0 ? day.total : `${day.done}/${day.total}`}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
