import { View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { formatFigure } from '@planr/core/lib/trackerDisplay';
import { Text } from './Text';

/** One dashed hairline. iOS draws a one-sided dashed border solid at some sizes, so it's a drawn line. */
export function DashedLine({ color, dash, down = false }: { color: string; dash: string; down?: boolean }) {
  return (
    <Svg width={down ? 1 : '100%'} height={down ? '100%' : 1}>
      <Line x1={down ? 0.5 : 0} y1={down ? 0 : 0.5} x2={down ? 0.5 : '100%'} y2={down ? '100%' : 0.5} stroke={color} strokeWidth={1} strokeDasharray={dash} />
    </Svg>
  );
}

/** The figures up the side of a bar chart and their light dashed lines. Fills its parent, whose plot starts at `top`. */
export default function ChartScale({ scale, unit = '', top, plot, gutter }: { scale: readonly number[]; unit?: string; top: number; plot: number; gutter: number }) {
  const dark = useColorScheme().colorScheme === 'dark';
  const max = scale[scale.length - 1];
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="absolute inset-0">
      {scale.map((value) => (
        <View key={value} className="absolute inset-x-0 h-4 flex-row items-center" style={{ top: top + plot * (1 - value / max) - 8 }}>
          <Text maxFontSizeMultiplier={1.2} numberOfLines={1} className="readout pr-2 text-right text-[12px] leading-4 text-neutral-500 dark:text-neutral-400" style={{ width: gutter }}>
            {`${formatFigure(value)}${unit}`}
          </Text>
          <View className="flex-1">
            {value === 0
              ? <View className="h-px bg-neutral-300 dark:bg-white/20" />
              : <DashedLine color={dark ? 'rgba(255,255,255,0.12)' : '#E5E5E5'} dash="3 4" />}
          </View>
        </View>
      ))}
    </View>
  );
}
