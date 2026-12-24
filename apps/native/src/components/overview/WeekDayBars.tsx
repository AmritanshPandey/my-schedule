import { Pressable, View } from 'react-native';
import { barScale, dayParts, weekOutcomes, type WeekOutcome } from '@planr/core/lib/chartReading';
import type { WeekDayStatus } from '@planr/core/lib/overview';
import ChartScale from '../ui/ChartScale';
import { Text } from '../ui/Text';

const HEIGHT = 96;
/** The cells' own padding above the plot, which the scale has to clear too. */
const PAD = 6;
const GUTTER = 24;

const OUTCOME_FILL: Record<WeekOutcome['key'], string> = {
  done: 'bg-emerald-600 dark:bg-emerald-500',
  partial: 'bg-amber-500 dark:bg-amber-400',
  missed: 'bg-rose-600 dark:bg-rose-400',
  unmarked: 'bg-neutral-400 dark:bg-neutral-500',
  left: 'bg-neutral-200 dark:bg-white/[0.16]',
};

/**
 * Native port of components/overview/WeekDayBars.tsx: seven columns, each as tall
 * as its day was full and stacked by how its tasks turned out. Every day prints
 * its count and the key counts every outcome, so colour is never the only reading.
 */
export default function WeekDayBars({ days, onOpenDay }: { days: WeekDayStatus[]; onOpenDay: (dateISO: string) => void }) {
  const scale = barScale(Math.max(0, ...days.map((day) => day.total)));
  return (
    <View>
      <View style={{ paddingLeft: GUTTER }}>
        <ChartScale scale={scale} top={PAD} plot={HEIGHT} gutter={GUTTER} />
        <View className="flex-row gap-1">
          {days.map((day) => {
            const parts = dayParts(day);
            const open = day.isToday || day.isFuture;
            // Top to bottom: what's done stands on the baseline.
            const stack: Array<[WeekOutcome['key'], number]> = [
              [open ? 'left' : 'unmarked', parts.left], ['missed', parts.missed], ['partial', parts.partial], ['done', parts.done],
            ];
            const caption = day.isToday ? 'font-semibold text-neutral-950 dark:text-white' : 'font-medium text-neutral-500 dark:text-neutral-400';
            return (
              <Pressable
                key={day.day}
                accessibilityRole="button"
                accessibilityState={{ selected: day.isToday }}
                accessibilityLabel={`${day.label}: ${day.done} of ${day.total} done${day.partial ? `, ${day.partial} partly done` : ''}${day.missed ? `, ${day.missed} missed` : ''}`}
                onPress={() => onOpenDay(day.dateISO)}
                className={`min-w-0 flex-1 items-center rounded-lg py-1.5 active:opacity-70 ${day.isToday ? 'bg-neutral-950/[0.04] dark:bg-white/[0.06]' : ''}`}
              >
                <View className="w-full justify-end" style={{ height: HEIGHT, maxWidth: 24 }}>
                  <View className="w-full" style={{ gap: 2, height: Math.min(1, day.total / scale[2]) * HEIGHT }}>
                    {stack.filter(([, count]) => count > 0).map(([key, count]) => (
                      <View key={key} className={`w-full rounded-[4px] ${OUTCOME_FILL[key]}`} style={{ flexGrow: count, flexBasis: 0 }} />
                    ))}
                  </View>
                </View>
                <Text maxFontSizeMultiplier={1.2} className={`mt-2 text-[13px] leading-4 ${caption}`}>{day.label}</Text>
                <Text maxFontSizeMultiplier={1.2} className={`readout text-[13px] leading-[18px] ${caption}`}>{day.total > 0 ? `${day.done}/${day.total}` : '–'}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View className="mt-3 flex-row flex-wrap gap-x-3 gap-y-1">
        {weekOutcomes(days).map((outcome) => (
          <View key={outcome.key} className="flex-row items-center gap-1.5">
            <View className={`h-2 w-2 rounded-full ${OUTCOME_FILL[outcome.key]}`} />
            <Text className="text-[13px] font-medium text-neutral-600 dark:text-neutral-400">{`${outcome.count} ${outcome.text}`}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
