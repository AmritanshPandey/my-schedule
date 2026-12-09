import { View } from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { formatChartValue, weekLabel, type AnalysisWeek } from '@planr/core/lib/categoryAnalysis';

/**
 * Native port of components/tracking/WeeklyBars.tsx: one bar per week, the
 * current week last and solid, earlier weeks lighter.
 */
export default function WeeklyBars({
  weeks,
  color,
  unit,
  label,
}: {
  weeks: readonly AnalysisWeek[];
  color: string;
  unit: string;
  label: string;
}) {
  const { colorScheme } = useColorScheme();
  const dark = colorScheme === 'dark';
  const ink = dark ? '#FFFFFF' : '#171717';
  const muted = dark ? '#A3A3A3' : '#737373';
  const rule = dark ? 'rgba(255,255,255,0.10)' : '#E5E5E5';

  const width = 320;
  const height = 120;
  const top = 18;
  const bottom = 20;
  const gap = weeks.length > 8 ? 4 : 8;
  const barW = (width - gap * (weeks.length - 1)) / weeks.length;
  const max = Math.max(...weeks.map((w) => w.value), unit === '%' ? 100 : 0, 1);
  const plot = height - top - bottom;
  const summary = weeks.map((w) => `${weekLabel(w.weekStart)}: ${formatChartValue(w.value, unit)}`).join(', ');
  const labelEvery = weeks.length > 6 ? Math.ceil(weeks.length / 4) : 1;

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label} per week. ${summary}`}>
      <Svg width="100%" height={undefined} viewBox={`0 0 ${width} ${height}`} style={{ aspectRatio: width / height }}>
        <Line x1={0} x2={width} y1={top + plot} y2={top + plot} stroke={rule} strokeWidth={1} />
        {weeks.map((w, i) => {
          const h = w.value > 0 ? Math.max(3, (w.value / max) * plot) : 0;
          const x = i * (barW + gap);
          const last = i === weeks.length - 1;
          const showLabel = last || (weeks.length - 1 - i) % labelEvery === 0;
          return (
            <G key={w.weekStart}>
              {h === 0 ? (
                <Rect x={x} y={top + plot - 2} width={barW} height={2} rx={1} fill={rule} />
              ) : (
                <Rect x={x} y={top + plot - h} width={barW} height={h} rx={Math.min(6, barW / 2)} fill={color} opacity={last ? 1 : 0.45} />
              )}
              {last && w.value > 0 && (
                <SvgText x={x + barW / 2} y={top + plot - h - 5} textAnchor="middle" fontSize={10} fontWeight="700" fill={ink}>
                  {formatChartValue(w.value, unit)}
                </SvgText>
              )}
              {showLabel && (
                <SvgText x={x + barW / 2} y={height - 5} textAnchor="middle" fontSize={10} fontWeight="600" fill={muted}>
                  {last ? 'This wk' : weekLabel(w.weekStart)}
                </SvgText>
              )}
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
