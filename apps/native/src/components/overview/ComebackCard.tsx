import { View } from 'react-native';
import { comebackLine, type Comeback } from '@planr/core/lib/comeback';
import { haptic } from '../../lib/haptics';
import Button from '../ui/Button';
import { Text } from '../ui/Text';

/** Native twin of components/overview/ComebackCard.tsx: start from today, or go through what slipped. */
export default function ComebackCard({ comeback, onStart, onReview }: { comeback: Comeback; onStart: () => void; onReview: () => void }) {
  return (
    <View testID="overview-comeback" className="rounded-[26px] bg-white p-5 dark:bg-neutral-900">
      <Text accessibilityRole="header" className="text-[16px] font-semibold text-neutral-950 dark:text-white">Pick up from today</Text>
      <Text className="mt-1 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">{comebackLine(comeback)}</Text>
      <View className="mt-4 flex-row flex-wrap gap-2">
        <Button variant="secondary" size="md" className="min-h-[44px]" onPress={() => { haptic('light'); onStart(); }}>Start from today</Button>
        <Button variant="ghost" size="md" className="min-h-[44px]" onPress={() => { haptic('light'); onReview(); }}>Review them</Button>
      </View>
    </View>
  );
}
