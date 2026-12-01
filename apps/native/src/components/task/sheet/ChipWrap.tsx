import type { ReactNode } from 'react';
import { View } from 'react-native';

/** A group of choice chips that wraps onto more lines, so every choice is in view (pages are narrow). */
export default function ChipWrap({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row flex-wrap gap-2">
      {children}
    </View>
  );
}
