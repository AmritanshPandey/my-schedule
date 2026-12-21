import { View } from 'react-native';
import { formatChartValue, weekLabel, type AnalysisWeek } from '@planr/core/lib/categoryAnalysis';
import { Text } from '../ui/Text';

const PLOT = 96;

/** Native port of components/tracking/WeeklyBars.tsx: one slim bar per week, the current one in ink. */
export default function WeeklyBars({ weeks, unit, label }: { weeks: readonly AnalysisWeek[]; unit: string; label: string }) {
  const max = Math.max(...weeks.map((w) => w.value), unit === '%' ? 100 : 0, 1);
  const summary = weeks.map((w) => `${weekLabel(w.weekStart)}: ${formatChartValue(w.value, unit)}`).join(', ');
  const labelEvery = weeks.length > 6 ? Math.ceil(weeks.length / 4) : 1;

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label} per week. ${summary}`} className="flex-row">
      {weeks.map((w, i) => {
        const last = i === weeks.length - 1;
        return (
          <View key={w.weekStart} className="min-w-0 flex-1 items-center">
            <View className="w-full items-center justify-end border-b border-neutral-200 dark:border-white/10" style={{ height: PLOT + 24 }}>
              {/* Wider than its column when there are twelve: centred on the bar, spilling evenly. */}
              {last && w.value > 0 && (
                <Text numberOfLines={1} maxFontSizeMultiplier={1.2} className="mb-1 w-16 text-center text-[12px] font-semibold tabular-nums text-neutral-950 dark:text-white">
                  {formatChartValue(w.value, unit)}
                </Text>
              )}
              {w.value > 0 && (
                <View
                  className={`w-1/2 rounded-t-md ${last ? 'bg-neutral-950 dark:bg-white' : 'bg-neutral-300 dark:bg-neutral-600'}`}
                  style={{ maxWidth: 24, height: Math.max(3, (w.value / max) * PLOT) }}
                />
              )}
            </View>
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} className="mt-1.5 w-16 text-center text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
              {last || (weeks.length - 1 - i) % labelEvery === 0 ? (last ? 'This wk' : weekLabel(w.weekStart)) : ''}
            </Text>
          </View>
        );
      })}
    </View>
  );
}
