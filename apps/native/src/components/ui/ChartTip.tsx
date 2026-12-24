import { useState } from 'react';
import { View } from 'react-native';
import { Text } from './Text';

/** The line of every chart: the progress green, by theme. */
export const chartGreen = (dark: boolean) => (dark ? '#00C950' : '#00A63E');

/** The reading over a tapped point: the figure first, then the day it's from. Kept inside the chart's width. */
export default function ChartTip({ x, top, width, value, note }: { x: number; top: number; width: number; value: string; note: string }) {
  const [own, setOwn] = useState({ width: 0, height: 0 });
  return (
    <View
      pointerEvents="none"
      onLayout={(e) => setOwn(e.nativeEvent.layout)}
      className="absolute flex-row items-center gap-2 rounded-lg bg-neutral-950 px-2.5 py-1.5 dark:bg-white"
      style={{ left: width > 0 ? (x / width) * (width - own.width) : 0, top: top - 8 - own.height, opacity: own.width > 0 ? 1 : 0 }}
    >
      <Text className="readout text-[14px] font-semibold text-white dark:text-neutral-950">{value}</Text>
      <Text className="text-[13px] text-neutral-300 dark:text-neutral-600">{note}</Text>
    </View>
  );
}
