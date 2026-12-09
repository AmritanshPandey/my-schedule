import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconCheck, IconTrophy } from '@tabler/icons-react-native';
import { formatClock, formatVolume, type FocusRecap } from '@planr/core/lib/focusSession';
import Button from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/** "+2.5 kg" against last time; nothing when there's no last time or no change. */
export function weightChange(topWeight: number | null, prevTopWeight: number | null, unit: string): string | null {
  if (topWeight == null || prevTopWeight == null) return null;
  const diff = Math.round((topWeight - prevTopWeight) * 100) / 100;
  if (diff === 0) return null;
  return `${diff > 0 ? '+' : '−'}${Math.abs(diff)} ${unit}`;
}

/**
 * Native port of components/focus/FocusRecapView.tsx: what the session added
 * up to, after Finish. Plain figures, no celebration; completion was applied
 * on Finish, so closing loses nothing.
 */
export default function FocusRecapView({ title, recap, onClose }: { title: string; recap: FocusRecap; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const complete = recap.stepsTotal === 0 || recap.stepsDone >= recap.stepsTotal;
  return (
    <View className="absolute inset-0 z-50 bg-white dark:bg-neutral-950" style={{ paddingTop: insets.top }} accessibilityViewIsModal>
      <ScrollView className="min-h-0 flex-1" contentContainerStyle={{ padding: 20, paddingTop: 40, gap: 24 }}>
        <View>
          <View className={`h-11 w-11 items-center justify-center rounded-full ${complete ? 'bg-green-600 dark:bg-green-500' : 'bg-neutral-200 dark:bg-white/10'}`}>
            <Icon icon={IconCheck} size={22} strokeWidth={2.8} className={complete ? 'text-white dark:text-neutral-950' : 'text-neutral-700 dark:text-neutral-200'} />
          </View>
          <Text accessibilityRole="header" className="mt-4 text-[26px] font-extrabold leading-tight text-neutral-950 dark:text-white">
            {title}
          </Text>
          <Text className="mt-1 text-[15px] font-semibold text-neutral-500 dark:text-neutral-400" style={{ fontVariant: ['tabular-nums'] }}>
            {formatClock(recap.totalMs)}
            {recap.stepsTotal > 0 ? ` · ${recap.stepsDone} of ${recap.stepsTotal} steps` : ''}
            {recap.volume > 0 ? ` · ${formatVolume(recap.volume, recap.weightUnit)}` : ''}
          </Text>
        </View>
        {recap.lifts.length > 0 ? (
          <View className="rounded-2xl border border-neutral-200 dark:border-white/[0.08]">
            {recap.lifts.map((lift, i) => {
              const change = weightChange(lift.topWeight, lift.prevTopWeight, lift.weightUnit);
              return (
                <View key={lift.subtaskId} className={`flex-row items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-neutral-200 dark:border-white/[0.08]' : ''}`}>
                  <View className="min-w-0 flex-1 flex-row items-center gap-2">
                    <Text numberOfLines={1} className="min-w-0 shrink text-[16px] font-semibold text-neutral-900 dark:text-white">{lift.name}</Text>
                    {lift.record ? (
                      <View
                        accessible
                        accessibilityLabel="Personal record"
                        className="flex-row items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 dark:bg-amber-400/15"
                      >
                        <Icon icon={IconTrophy} size={12} strokeWidth={2.4} className="text-amber-700 dark:text-amber-300" />
                        <Text className="text-[11px] font-bold text-amber-800 dark:text-amber-200">PR</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text className="text-[15px] font-semibold text-neutral-600 dark:text-neutral-300" style={{ fontVariant: ['tabular-nums'] }}>
                    {lift.sets} {lift.sets === 1 ? 'set' : 'sets'}
                    {lift.topWeight != null ? ` · ${lift.topWeight} ${lift.weightUnit}` : lift.reps > 0 ? ` · ${lift.reps} reps` : ''}
                  </Text>
                  {change ? <Text className="text-[14px] font-bold text-neutral-900 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>{change}</Text> : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </ScrollView>
      <View className="px-5 pt-3" style={{ paddingBottom: Math.max(12, insets.bottom) }}>
        <Button variant="primary" fullWidth onPress={onClose}>
          Close
        </Button>
      </View>
    </View>
  );
}
