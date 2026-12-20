import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { chartPath, trackerChart } from '@planr/core/lib/trackerDisplay';
import type { TrackerStat } from '@planr/core/lib/trackerStats';
import { Text } from '../ui/Text';

const HEIGHT = 168;
const CAPTION = 'text-[12px] font-medium text-neutral-500 dark:text-neutral-400';

/** One tracker's line in ink, the plan (or target) dashed behind it. Geometry: lib/trackerDisplay. */
export default function TrackerChart({ stat, path }: { stat: TrackerStat; path: ReadonlyArray<{ date: string; value: number }> | null }) {
  const dark = useColorScheme().colorScheme === 'dark';
  const ink = dark ? '#FFFFFF' : '#0A0A0A';
  const [width, setWidth] = useState(0);
  const chart = trackerChart(stat, path, width || 320, HEIGHT);
  if (!chart) return null;
  const last = chart.line[chart.line.length - 1];

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={chart.summary}>
      <View style={{ height: HEIGHT }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && (
          <Svg width={width} height={HEIGHT}>
            {chart.reference.length > 1 && (
              <Path d={chartPath(chart.reference)} fill="none" stroke={dark ? '#8A8A8A' : '#8F8F8F'} strokeWidth={1.25} strokeDasharray="3 5" />
            )}
            {chart.line.length > 1 && <Path d={chartPath(chart.line)} fill="none" stroke={ink} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />}
            {last && <Circle cx={last.x} cy={last.y} r={4.5} fill={ink} />}
          </Svg>
        )}
      </View>
      <View className={`mt-1 flex-row items-center ${chart.end ? 'justify-between' : 'justify-center'}`}>
        <Text className={CAPTION}>{chart.start}</Text>
        {chart.referenceLabel && chart.end && <Text className={CAPTION}>{`┄ ${chart.referenceLabel}`}</Text>}
        {chart.end && <Text className={CAPTION}>{chart.end}</Text>}
      </View>
    </View>
  );
}
