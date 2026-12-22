import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, ScrollView, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconTrophy } from '@tabler/icons-react-native';
import { formatVolume, type FocusRecap } from '@planr/core/lib/focusSession';
import { MIN_FOCUS_SECONDS, formatFocused, longSessionChoices, type FocusTime } from '@planr/core/lib/focusLogs';
import { formatMinutes } from '@planr/core/lib/timeUtils';
import { useReducedMotion } from '../../lib/useReducedMotion';
import Button from '../ui/Button';
import CheckDraw from '../ui/CheckDraw';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

/** "+2.5 kg" against last time; nothing when there's no last time or no change. */
export function weightChange(topWeight: number | null, prevTopWeight: number | null, unit: string): string | null {
  if (topWeight == null || prevTopWeight == null) return null;
  const diff = Math.round((topWeight - prevTopWeight) * 100) / 100;
  if (diff === 0) return null;
  return `${diff > 0 ? '+' : '−'}${Math.abs(diff)} ${unit}`;
}

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SEAL = 104;
const RING = SEAL + 28;
const RING_R = RING / 2 - 3;
const RING_C = 2 * Math.PI * RING_R;

/**
 * The finish seal: a green disc that springs in while a thin ring draws once
 * around it, and the tick pops last. One beat, then still: earned, not a
 * party. Grey when steps were left. Under Reduce Motion it is simply there.
 */
function Seal({ complete }: { complete: boolean }) {
  const reduced = useReducedMotion();
  const { colorScheme } = useColorScheme();
  const dark = colorScheme === 'dark';
  const pop = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const draw = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) {
      pop.setValue(1);
      draw.setValue(1);
      return;
    }
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, stiffness: 260, damping: 15, mass: 0.8, useNativeDriver: true }),
      Animated.timing(draw, { toValue: 1, duration: 900, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
    ]).start();
  }, [reduced, pop, draw]);
  const green = dark ? '#2FD46E' : '#00A63E';
  return (
    <View style={{ width: RING, height: RING }} className="items-center justify-center">
      <Svg width={RING} height={RING} style={{ position: 'absolute' }}>
        <AnimatedCircle
          cx={RING / 2}
          cy={RING / 2}
          r={RING_R}
          stroke={complete ? green : dark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)'}
          strokeOpacity={0.35}
          strokeWidth={2}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${RING_C} ${RING_C}`}
          strokeDashoffset={draw.interpolate({ inputRange: [0, 1], outputRange: [RING_C, 0] })}
          transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
        />
      </Svg>
      <Animated.View
        style={{
          width: SEAL,
          height: SEAL,
          borderRadius: SEAL / 2,
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }) }],
          opacity: pop.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
          shadowColor: complete ? green : '#000',
          shadowOpacity: complete ? 0.4 : 0.1,
          shadowRadius: 22,
          shadowOffset: { width: 0, height: 8 },
        }}
        className={`items-center justify-center ${complete ? 'bg-[#00A63E] dark:bg-[#2FD46E]' : 'bg-neutral-200 dark:bg-white/10'}`}
      >
        <CheckDraw visible size={50} strokeWidth={2.6} className={complete ? 'text-white dark:text-neutral-950' : 'text-neutral-700 dark:text-neutral-200'} />
      </Animated.View>
    </View>
  );
}

/** One big figure with its label under it, for the stats row. */
function Stat({ label, value, first }: { label: string; value: string; first: boolean }) {
  return (
    <View className={`min-w-0 flex-1 items-center px-2 py-4 ${first ? '' : 'border-l border-neutral-200 dark:border-white/[0.08]'}`}>
      <Text className="text-[26px] font-extrabold tracking-[-0.5px] text-neutral-950 dark:text-white" numberOfLines={1} adjustsFontSizeToFit style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
      <Text className="mt-0.5 text-[12px] font-bold uppercase tracking-[0.1em] text-neutral-500 dark:text-neutral-400">{label}</Text>
    </View>
  );
}

/**
 * Native port of components/focus/FocusRecapView.tsx: what the session added
 * up to, after Finish. Centred around the seal, the figures large; no
 * confetti. Completion was applied on Finish, so closing loses nothing. A
 * clock left running far past the plan is the one thing it asks about; closing
 * without answering saves the planned length.
 */
export default function FocusRecapView({
  title,
  recap,
  time,
  onSaveTime,
  onClose,
}: {
  title: string;
  recap: FocusRecap;
  time: FocusTime;
  onSaveTime: (seconds: number) => void;
  onClose: () => void;
}) {
  /** Seconds chosen for an over-long session; null until it's answered. */
  const [answer, setAnswer] = useState<number | null>(null);
  const asking = time.ask && answer == null;
  const choices = longSessionChoices(time);
  const seconds = answer ?? time.seconds;
  const choose = (value: number) => {
    setAnswer(value);
    if (value > 0) onSaveTime(value);
  };
  const close = () => {
    if (asking && time.save > 0) onSaveTime(time.save);
    onClose();
  };
  const insets = useSafeAreaInsets();
  const complete = recap.stepsTotal === 0 || recap.stepsDone >= recap.stepsTotal;
  const stats = [
    { label: 'Time', value: answer === 0 ? 'Not saved' : seconds < MIN_FOCUS_SECONDS ? '<1m' : formatFocused(seconds) },
    time.planned != null ? { label: 'Planned', value: formatMinutes(time.planned) } : null,
    recap.stepsTotal > 0 ? { label: 'Steps', value: `${recap.stepsDone}/${recap.stepsTotal}` } : null,
    recap.volume > 0 ? { label: 'Volume', value: formatVolume(recap.volume, recap.weightUnit) } : null,
  ].filter((x): x is { label: string; value: string } => !!x);
  return (
    <View className="absolute inset-0 z-50 bg-white dark:bg-neutral-950" style={{ paddingTop: insets.top }} accessibilityViewIsModal>
      <ScrollView className="min-h-0 flex-1" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 28 }}>
        <View className="items-center">
          <Seal complete={complete} />
          <Text className={`mt-6 text-[13px] font-bold uppercase tracking-[0.14em] ${complete ? 'text-[#008236] dark:text-[#2FD46E]' : 'text-neutral-500 dark:text-neutral-400'}`}>
            {complete ? 'Session complete' : 'Session ended'}
          </Text>
          <Text accessibilityRole="header" className="mt-2 text-center text-[32px] font-extrabold leading-tight tracking-[-0.6px] text-neutral-950 dark:text-white">
            {title}
          </Text>
          {!complete ? (
            <Text className="mt-2 text-center text-[15px] font-semibold text-neutral-500 dark:text-neutral-400">
              {recap.stepsTotal - recap.stepsDone} {recap.stepsTotal - recap.stepsDone === 1 ? 'step' : 'steps'} left for next time
            </Text>
          ) : null}
        </View>
        <View className="flex-row rounded-3xl bg-neutral-100/80 dark:bg-white/[0.05]">
          {stats.map((st, i) => (
            <Stat key={st.label} label={st.label} value={st.value} first={i === 0} />
          ))}
        </View>
        {asking ? (
          <View className="gap-3 rounded-2xl border border-neutral-200 p-4 dark:border-white/[0.08]">
            <Text className="text-[16px] font-semibold text-neutral-900 dark:text-white">
              {choices.planned ? `That's longer than planned. Save ${choices.all}, or ${choices.planned}?` : `That's a long session. Save ${choices.all}?`}
            </Text>
            <View className="flex-row gap-2.5">
              <Button variant="secondary" className="min-w-0 flex-1" onPress={() => choose(time.save)}>
                {choices.planned ? `Save ${choices.planned}` : "Don't save"}
              </Button>
              <Button variant="secondary" className="min-w-0 flex-1" onPress={() => choose(time.seconds)}>
                {`Save ${choices.all}`}
              </Button>
            </View>
          </View>
        ) : null}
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
        <Button variant="primary" size="xl" fullWidth onPress={close}>
          Done
        </Button>
      </View>
    </View>
  );
}
