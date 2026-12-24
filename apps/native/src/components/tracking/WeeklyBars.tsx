import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { formatChartValue, weekLabel, type AnalysisWeek } from '@planr/core/lib/categoryAnalysis';
import { barScale, nearestPoint } from '@planr/core/lib/chartReading';
import ChartScale, { DashedLine } from '../ui/ChartScale';
import ChartTip from '../ui/ChartTip';
import { Text } from '../ui/Text';

const PLOT = 112;
/** Room above the bars for the reading. */
const TOP = 44;
const GUTTER = 44;

/** Native port of components/tracking/WeeklyBars.tsx: one strong green bar, the rest pale. Tap a week to read it, tap it again to let go. */
export default function WeeklyBars({ weeks, unit, label }: { weeks: readonly AnalysisWeek[]; unit: string; label: string }) {
  const dark = useColorScheme().colorScheme === 'dark';
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const scale = barScale(Math.max(...weeks.map((w) => w.value), unit === '%' ? 100 : 0));
  const heightOf = (value: number) => (value > 0 ? Math.max(3, Math.min(1, value / scale[2]) * PLOT) : 0);
  const last = weeks.length - 1;
  const active = picked !== null && picked <= last ? picked : null;
  const shown = active ?? last;
  const centres = weeks.map((_, i) => ({ x: GUTTER + ((i + 0.5) / weeks.length) * Math.max(0, width - GUTTER) }));
  const figure = formatChartValue(weeks[shown].value, unit);
  const note = shown === last ? 'This week' : `Week of ${weekLabel(weeks[shown].weekStart)}`;
  const labelEvery = weeks.length > 6 ? Math.ceil(weeks.length / 4) : 1;

  // An empty plot would need a made-up scale.
  if (weeks.every((w) => w.value === 0)) {
    return <Text className="py-4 text-[14px] text-neutral-600 dark:text-neutral-400">{`Nothing in the last ${weeks.length} weeks yet.`}</Text>;
  }

  return (
    <View>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={`${label} per week`}
        accessibilityValue={{ text: `${note}: ${figure}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => setPicked(Math.min(last, Math.max(0, shown + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
        onPress={(e) => {
          const next = nearestPoint(centres, e.nativeEvent.locationX);
          setPicked(next === active ? null : next);
        }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        style={{ height: TOP + PLOT }}
      >
        <ChartScale scale={scale} unit={unit === '%' ? '%' : ''} top={TOP} plot={PLOT} gutter={GUTTER} />
        <View pointerEvents="none" className="absolute inset-y-0 right-0 flex-row items-end" style={{ left: GUTTER }}>
          {weeks.map((w, i) => (
            <View key={w.weekStart} className="min-w-0 flex-1 items-center">
              <View className={`w-3/5 rounded-t-[4px] ${i === shown ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-emerald-600/25 dark:bg-emerald-500/30'}`} style={{ maxWidth: 24, height: heightOf(w.value) }} />
            </View>
          ))}
        </View>
        {width > 0 && (
          <>
            <View pointerEvents="none" className="absolute" style={{ left: centres[shown].x, top: TOP - 8, height: 8 + PLOT - heightOf(weeks[shown].value) }}>
              <DashedLine down color={dark ? '#A3A3A3' : '#737373'} dash="3 3" />
            </View>
            <ChartTip x={centres[shown].x} top={TOP} width={width} value={figure} note={note} />
          </>
        )}
      </Pressable>
      <View className="mt-1.5 flex-row" style={{ paddingLeft: GUTTER }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {weeks.map((w, i) => (
          <View key={w.weekStart} className="min-w-0 flex-1 items-center">
            <Text numberOfLines={1} maxFontSizeMultiplier={1.2} className="w-16 text-center text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
              {(last - i) % labelEvery === 0 ? (i === last ? 'This wk' : weekLabel(w.weekStart)) : ''}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
