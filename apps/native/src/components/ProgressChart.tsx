import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import type { MetricEntry } from '@planr/core/lib/scheduleTypes';
import { categoryHex, type AccentColor } from '@planr/core/lib/colorSystem';
import { formatDateShort } from '@planr/core/lib/dateUtils';
import { nearestPoint, progressChart } from '@planr/core/lib/chartReading';
import { chartPath, formatFigure } from '@planr/core/lib/trackerDisplay';
import ChartTip from './ui/ChartTip';

const HEIGHT = 184;
const BOX = { height: HEIGHT, left: 44, right: 10, top: 28, bottom: 28 };

/**
 * Native port of components/ProgressChart.tsx: the log in the plan's colour, the
 * goal dashed across it, words in ink. Tap to read the nearest entry, tap it
 * again to let go. Geometry: lib/chartReading.
 */
export default function ProgressChart({ entries, color, metric, goalValue }: {
  /** Sorted by date, oldest first. */
  entries: MetricEntry[];
  color: AccentColor;
  metric: { name: string; unit: string };
  goalValue?: number;
}) {
  const dark = useColorScheme().colorScheme === 'dark';
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const chart = progressChart(entries, goalValue, { ...BOX, width: width || 320 });
  if (!chart) return null;

  const { points, ticks, goalY, baseY } = chart;
  const active = picked !== null && picked < points.length ? picked : null;
  const stroke = categoryHex(color);
  const muted = dark ? '#A3A3A3' : '#666B69';
  const grid = dark ? 'rgba(255,255,255,0.07)' : '#E5E7E6';
  const last = points[points.length - 1];
  const shown = active === null ? last : points[active];
  const right = width - BOX.right;
  const unit = metric.unit ? ` ${metric.unit}` : '';
  const figure = (i: number) => `${formatFigure(entries[i].value)}${unit}`;
  const reading = (i: number) => `${figure(i)} on ${formatDateShort(entries[i].date)}`;
  // The goal's name sits at whichever end the line isn't.
  const goalAtStart = goalY !== null && Math.abs(last.y - goalY) < 24;
  const step = (by: number) => setPicked(Math.min(points.length - 1, Math.max(0, (active ?? points.length - 1) + by)));

  return (
    <Pressable
      accessibilityRole="adjustable"
      accessibilityLabel={`${metric.name} chart${goalValue === undefined ? '' : `, target ${formatFigure(goalValue)}${unit}`}`}
      accessibilityValue={{ text: reading(active ?? points.length - 1) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onPress={(e) => {
        const next = nearestPoint(points, e.nativeEvent.locationX);
        setPicked(next === active ? null : next);
      }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: HEIGHT }}
    >
      {width > 0 && (
        <View pointerEvents="none">
          <Svg width={width} height={HEIGHT}>
            <Defs>
              <LinearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={stroke} stopOpacity={0.18} />
                <Stop offset="1" stopColor={stroke} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {ticks.map((tick) => (
              <G key={tick.value}>
                <Line x1={BOX.left} x2={right} y1={tick.y} y2={tick.y} stroke={grid} strokeWidth={1} />
                <SvgText x={BOX.left - 8} y={tick.y + 4} textAnchor="end" fontSize={12} fontFamily="Geist Mono" fill={muted}>{formatFigure(tick.value)}</SvgText>
              </G>
            ))}
            {points.length > 1 && (
              <>
                <Path d={`${chartPath(points)} L ${last.x} ${baseY} L ${points[0].x} ${baseY} Z`} fill="url(#wash)" />
                <Path d={chartPath(points)} fill="none" stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
              </>
            )}
            {goalY !== null && (
              <>
                <Line x1={BOX.left} x2={right} y1={goalY} y2={goalY} stroke={muted} strokeWidth={1.5} strokeDasharray="6 4" />
                {active === null && (
                  <SvgText x={goalAtStart ? BOX.left : right} y={goalY - 8} textAnchor={goalAtStart ? 'start' : 'end'} fontSize={12} fontFamily="Geist" fill={dark ? '#D4D4D4' : '#404040'}>
                    {`Target ${formatFigure(goalValue!)}`}
                  </SvgText>
                )}
              </>
            )}
            {active !== null && <Line x1={shown.x} x2={shown.x} y1={BOX.top} y2={baseY} stroke={muted} strokeWidth={1} />}
            <Circle cx={shown.x} cy={shown.y} r={5} fill={stroke} stroke={dark ? '#111514' : '#FFFFFF'} strokeWidth={2} />
            <SvgText x={points.length > 1 ? BOX.left : last.x} y={HEIGHT - 6} textAnchor={points.length > 1 ? 'start' : 'middle'} fontSize={12} fontFamily="Geist" fill={muted}>{formatDateShort(entries[0].date)}</SvgText>
            {points.length > 1 && <SvgText x={right} y={HEIGHT - 6} textAnchor="end" fontSize={12} fontFamily="Geist" fill={muted}>{formatDateShort(entries[entries.length - 1].date)}</SvgText>}
          </Svg>
        </View>
      )}
      {active !== null && <ChartTip x={shown.x} top={BOX.top} width={width} value={figure(active)} note={formatDateShort(entries[active].date)} />}
    </Pressable>
  );
}
