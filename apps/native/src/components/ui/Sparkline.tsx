import Svg, { Circle, Defs, LinearGradient, Polygon, Polyline, Stop } from 'react-native-svg';
import { useColorScheme } from 'nativewind';

/**
 * Native port of components/ui/Sparkline.tsx: a static trend line for a dense
 * list row. SVG can't read a text colour class, so the tone picks the colour.
 * Renders nothing below 2 points.
 */
const TONES = {
  good: { light: '#00A63E', dark: '#00C950' },
  negative: { light: '#F43F5E', dark: '#FB7185' },
} as const;

export type SparklineTone = keyof typeof TONES;

export default function Sparkline({
  values,
  tone = 'good',
  width = 56,
  height = 26,
}: {
  values: number[];
  tone?: SparklineTone;
  width?: number;
  height?: number;
}) {
  const { colorScheme } = useColorScheme();
  if (values.length < 2) return null;

  const color = TONES[tone][colorScheme === 'dark' ? 'dark' : 'light'];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  // Room for the end dot.
  const inset = 3;
  const stepX = (width - inset) / (values.length - 1);
  const lastY = inset + (1 - (values[values.length - 1] - min) / range) * (height - inset * 2);
  const points = values
    .map((v, i) => `${(i * stepX).toFixed(1)},${(inset + (1 - (v - min) / range) * (height - inset * 2)).toFixed(1)}`)
    .join(' ');

  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={0.24} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Polygon points={`0,${height} ${points} ${width - inset},${height}`} fill="url(#wash)" />
      <Polyline points={points} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={width - inset} cy={lastY} r={2.5} fill={color} />
    </Svg>
  );
}
