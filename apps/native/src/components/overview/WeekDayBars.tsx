import { Pressable, View } from 'react-native';
import { IconCheck } from '@tabler/icons-react-native';
import type { WeekDayStatus } from '@planr/core/lib/overview';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

const HEIGHT = 76;

/**
 * Native port of components/overview/WeekDayBars.tsx: seven columns filled to
 * how much of each day got done, ticked when all of it did. A day with nothing
 * done keeps a rose foot, so it doesn't look like a day off.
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
            accessibilityLabel={`${day.label}: ${day.done} of ${day.total} done${day.partial ? `, ${day.partial} partly done` : ''}${day.missed ? `, ${day.missed} missed` : ''}`}
            onPress={() => onOpenDay(day.dateISO)}
            className={`min-w-0 flex-1 items-center rounded-lg py-1.5 active:opacity-70 ${day.isToday ? 'bg-neutral-100/70 dark:bg-white/[0.05]' : ''}`}
          >
            <View
              className={`w-full justify-end overflow-hidden rounded-md ${recorded ? 'bg-neutral-100 dark:bg-white/[0.08]' : 'bg-neutral-100/70 dark:bg-white/[0.03]'}`}
              style={{ height: HEIGHT, maxWidth: 24 }}
            >
              {recorded && day.pct > 0 && <View className="w-full rounded-t-[4px] bg-emerald-600 dark:bg-emerald-500" style={{ height: `${Math.min(100, Math.max(day.pct, 5))}%` }} />}
              {allMissed && <View className="h-1 w-full bg-rose-500" />}
              {recorded && day.pct >= 100 && (
                <View className="absolute inset-x-0 top-1.5 items-center">
                  <Icon icon={IconCheck} size={14} strokeWidth={3} className="text-white dark:text-neutral-950" />
                </View>
              )}
            </View>
            <Text maxFontSizeMultiplier={1.2} className={`mt-2 text-[13px] leading-4 ${caption}`}>{day.label}</Text>
            <Text maxFontSizeMultiplier={1.2} className={`readout text-[13px] leading-[18px] ${caption}`}>{day.total > 0 ? `${day.done}/${day.total}` : '–'}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
