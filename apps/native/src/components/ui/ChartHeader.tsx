import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from './Text';

/** Native port of components/ui/ChartHeader.tsx: what a chart shows in gray, the figure it comes to, a hairline. */
export default function ChartHeader({ label, figure, note, right, children }: {
  label: string;
  figure?: string;
  note?: string;
  right?: ReactNode;
  /** One line under the figure, such as how it compares with last week. */
  children?: ReactNode;
}) {
  return (
    <View className="border-b border-neutral-100 pb-3 dark:border-white/[0.07]">
      <View className="flex-row items-start justify-between gap-3">
        <Text accessibilityRole="header" className="min-w-0 flex-1 text-[14px] font-medium leading-6 text-neutral-500 dark:text-neutral-400">{label}</Text>
        {right}
      </View>
      {(!!figure || !!note) && (
        <View className="mt-1 flex-row flex-wrap items-baseline gap-x-2">
          {!!figure && <Text className="readout text-[24px] font-semibold leading-8 text-neutral-950 dark:text-white">{figure}</Text>}
          {!!note && <Text className="shrink text-[14px] font-medium text-neutral-600 dark:text-neutral-300">{note}</Text>}
        </View>
      )}
      {children}
    </View>
  );
}
