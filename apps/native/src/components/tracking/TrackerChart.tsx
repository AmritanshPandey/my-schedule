import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { nearestPoint } from '@planr/core/lib/chartReading';
import { formatDateShort } from '@planr/core/lib/dateUtils';
import { chartPath, figurePlaces, formatFigure, trackerChart } from '@planr/core/lib/trackerDisplay';
import type { TrackerStat } from '@planr/core/lib/trackerStats';
import ChartTip, { chartGreen } from '../ui/ChartTip';
import { Text } from '../ui/Text';

const HEIGHT = 212;
/** Room for the scale at the side and the reading above. */
const PAD = { left: 44, right: 10, top: 48, bottom: 6 };
const CAPTION = 'text-[12px] font-medium text-neutral-500 dark:text-neutral-400';

/** One tracker's line in green over its scale, the plan (or target) dashed behind it. Tap to read the nearest entry. Geometry: lib/trackerDisplay. */
export default function TrackerChart({ stat, path }: { stat: TrackerStat; path: ReadonlyArray<{ date: string; value: number }> | null }) {
  const dark = useColorScheme().colorScheme === 'dark';
  const green = chartGreen(dark);
  const muted = dark ? '#A3A3A3' : '#666B69';
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const chart = trackerChart(stat, path, width || 320, HEIGHT, PAD);
  if (!chart) return null;
  const { line, baseY } = chart;
  const active = picked !== null && picked < line.length ? picked : null;
  const index = active ?? line.length - 1;
  const shown = line[index];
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
            <Defs>
              <LinearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={green} stopOpacity={0.18} />
                <Stop offset="1" stopColor={green} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {chart.ticks.map((tick) => (
              <G key={tick.value}>
                <Line x1={PAD.left} x2={width - PAD.right} y1={tick.y} y2={tick.y} stroke={dark ? 'rgba(255,255,255,0.12)' : '#D3D7D5'} strokeWidth={1} strokeDasharray="3 4" />
                <SvgText x={PAD.left - 8} y={tick.y + 4} textAnchor="end" fontSize={12} fontFamily="Geist Mono" fill={muted}>{formatFigure(tick.value)}</SvgText>
              </G>
            ))}
            {line.length > 1 && <Path d={`${chartPath(line)} L ${line[line.length - 1].x} ${baseY} L ${line[0].x} ${baseY} Z`} fill="url(#wash)" />}
            {chart.reference.length > 1 && (
              <Path d={chartPath(chart.reference)} fill="none" stroke={muted} strokeWidth={1.5} strokeDasharray="6 4" />
            )}
            {chart.line.length > 1 && <Path d={chartPath(chart.line)} fill="none" stroke={green} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />}
            {shown && <Line x1={shown.x} x2={shown.x} y1={PAD.top - 8} y2={baseY} stroke={muted} strokeWidth={1} strokeDasharray="3 3" />}
            {shown && <Circle cx={shown.x} cy={shown.y} r={5} fill={green} stroke={dark ? '#060807' : '#F0F3F2'} strokeWidth={2} />}
          </Svg>
          </View>
        )}
        {width > 0 && shown && <ChartTip x={shown.x} top={PAD.top} width={width} value={figure(index)} note={formatDateShort(stat.points[index].date)} />}
      </Pressable>
      <View style={{ paddingLeft: PAD.left, paddingRight: PAD.right }} className={`mt-1 flex-row items-center ${chart.end ? 'justify-between' : 'justify-center'}`}>
        <Text className={CAPTION}>{chart.start}</Text>
        {chart.referenceLabel && chart.end && <Text className={CAPTION}>{`┄ ${chart.referenceLabel}`}</Text>}
        {chart.end && <Text className={CAPTION}>{chart.end}</Text>}
      </View>
    </View>
  );
}
