import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { nearestPoint } from '@planr/core/lib/chartReading';
import { formatDateShort } from '@planr/core/lib/dateUtils';
import { chartPath, figurePlaces, formatFigure, trackerChart } from '@planr/core/lib/trackerDisplay';
import type { TrackerStat } from '@planr/core/lib/trackerStats';
import ChartTip from '../ui/ChartTip';
import { Text } from '../ui/Text';

const HEIGHT = 168;
const CAPTION = 'text-[13px] font-medium text-neutral-500 dark:text-neutral-400';

/** One tracker's line in ink, the plan (or target) dashed behind it. Tap to read the nearest entry. Geometry: lib/trackerDisplay. */
export default function TrackerChart({ stat, path }: { stat: TrackerStat; path: ReadonlyArray<{ date: string; value: number }> | null }) {
  const dark = useColorScheme().colorScheme === 'dark';
  const ink = dark ? '#FFFFFF' : '#0A0A0A';
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const chart = trackerChart(stat, path, width || 320, HEIGHT);
  if (!chart) return null;
  const { line } = chart;
  const active = picked !== null && picked < line.length ? picked : null;
  const shown = line[active ?? line.length - 1];
  const unit = stat.tracker.unit?.trim() ? ` ${stat.tracker.unit.trim()}` : '';
  const figure = (i: number) => `${formatFigure(stat.points[i].value, figurePlaces(stat))}${unit}`;
  const step = (by: number) => setPicked(Math.min(line.length - 1, Math.max(0, (active ?? line.length - 1) + by)));

  return (
    // Room for the reading, which sits above the plot, clear of the verdict.
    <View className="mt-3">
      <Pressable
        disabled={line.length === 0}
        accessibilityRole={line.length > 0 ? 'adjustable' : 'image'}
        accessibilityLabel={chart.summary}
        accessibilityValue={active === null ? undefined : { text: `${figure(active)} on ${formatDateShort(stat.points[active].date)}` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
        onPress={(e) => {
          const next = nearestPoint(line, e.nativeEvent.locationX);
          setPicked(next === active ? null : next);
        }}
        style={{ height: HEIGHT }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {width > 0 && (
          <View pointerEvents="none">
          <Svg width={width} height={HEIGHT}>
            {chart.reference.length > 1 && (
              <Path d={chartPath(chart.reference)} fill="none" stroke={dark ? '#8A8A8A' : '#8F8F8F'} strokeWidth={1.25} strokeDasharray="3 5" />
            )}
            {chart.line.length > 1 && <Path d={chartPath(chart.line)} fill="none" stroke={ink} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />}
            {active !== null && <Line x1={shown.x} x2={shown.x} y1={0} y2={HEIGHT} stroke={dark ? '#737373' : '#A3A3A3'} strokeWidth={1} />}
            {shown && <Circle cx={shown.x} cy={shown.y} r={5} fill={ink} stroke={dark ? '#060807' : '#F0F3F2'} strokeWidth={2} />}
          </Svg>
          </View>
        )}
        {active !== null && <ChartTip x={shown.x} top={6} width={width} value={figure(active)} note={formatDateShort(stat.points[active].date)} />}
      </Pressable>
      <View className={`mt-1 flex-row items-center ${chart.end ? 'justify-between' : 'justify-center'}`}>
        <Text className={CAPTION}>{chart.start}</Text>
        {chart.referenceLabel && chart.end && <Text className={CAPTION}>{`┄ ${chart.referenceLabel}`}</Text>}
        {chart.end && <Text className={CAPTION}>{chart.end}</Text>}
      </View>
    </View>
  );
}
