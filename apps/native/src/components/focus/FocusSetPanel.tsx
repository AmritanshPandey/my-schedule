import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { IconChevronRight, IconMinus, IconPlus } from '@tabler/icons-react-native';
import type { LoggedSet } from '@planr/core/lib/scheduleTypes';
import { haptic } from '../../lib/haptics';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

const fmt = (n: number | undefined) => (n == null ? '–' : String(n));

/**
 * One figure with − and + either side. Holding a button keeps stepping,
 * slowly at first, so 60 → 100 kg is one press, not sixteen.
 */
function Stepper({ label, value, unit, onStep, step }: { label: string; value: number | undefined; unit?: string; onStep: (delta: number) => void; step: number }) {
  // The hold loop calls the newest onStep, which closes over the newest sets.
  const latest = useRef(onStep);
  latest.current = onStep;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  function hold(delta: number) {
    stop();
    const tick = (wait: number) => {
      timer.current = setTimeout(() => {
        haptic('light');
        latest.current(delta);
        tick(Math.max(70, wait * 0.8));
      }, wait);
    };
    tick(450);
  }
  const shown = `${fmt(value)}${unit && value != null ? ` ${unit}` : ''}`;
  const button = (delta: number, name: string, icon: typeof IconMinus) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name} ${label.toLowerCase()}`}
      onPress={() => {
        haptic('light');
        onStep(delta);
      }}
      onLongPress={() => hold(delta)}
      delayLongPress={350}
      onPressOut={stop}
      className="h-11 w-11 items-center justify-center rounded-full bg-white active:bg-neutral-200 dark:bg-white/[0.08] dark:active:bg-white/[0.16]"
    >
      <Icon icon={icon} size={18} strokeWidth={2.4} className="text-neutral-900 dark:text-white" />
    </Pressable>
  );
  return (
    <View className="min-w-0 flex-1 rounded-[22px] bg-neutral-100 px-2 py-2 dark:bg-white/[0.05]">
      <View className="flex-row items-center justify-between">
        {button(-step, 'Less', IconMinus)}
        <View className="min-w-0 flex-1 items-center" accessible accessibilityLabel={`${label} ${shown}`} accessibilityLiveRegion="polite">
          <Text numberOfLines={1} adjustsFontSizeToFit className="text-[22px] font-extrabold text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
            {fmt(value)}
            {unit && value != null ? <Text className="text-[14px] font-bold text-neutral-500 dark:text-neutral-400"> {unit}</Text> : null}
          </Text>
          <Text className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">{label}</Text>
        </View>
        {button(step, 'More', IconPlus)}
      </View>
    </View>
  );
}

/**
 * The current set, under the dial: its reps and weight to nudge, and a dot
 * per set with a way into the whole table (to fix an earlier set or add a
 * warm-up). Rounds have no figures, only the dots.
 */
export default function FocusSetPanel({
  sets,
  currentSet,
  setLabel,
  rounds,
  showWeight,
  weightUnit,
  weightStep,
  onAdjust,
  onOpenAll,
}: {
  sets: LoggedSet[];
  currentSet: number;
  setLabel: string;
  rounds: boolean;
  showWeight: boolean;
  weightUnit: string;
  weightStep: number;
  onAdjust: (field: 'reps' | 'weight', delta: number) => void;
  onOpenAll: () => void;
}) {
  const current = currentSet === -1 ? undefined : sets[currentSet];
  const doneCount = sets.filter((s) => s.done).length;
  return (
    <View className="gap-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${rounds ? 'All rounds' : 'All sets'}: ${doneCount} of ${sets.length} done`}
        onPress={onOpenAll}
        className="min-h-[44px] flex-row items-center gap-3"
      >
        <Text className="text-[15px] font-bold text-neutral-900 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
          {setLabel || (rounds ? 'All rounds done' : 'All sets done')}
        </Text>
        <View className="min-w-0 flex-1 flex-row flex-wrap items-center gap-1.5">
          {sets.map((s, i) => (
            <View
              key={i}
              className={`h-2.5 w-2.5 rounded-full ${
                s.done ? 'bg-green-600 dark:bg-green-500' : i === currentSet ? 'border-2 border-neutral-900 dark:border-white' : 'bg-neutral-200 dark:bg-white/15'
              }`}
            />
          ))}
        </View>
        <View className="flex-row items-center">
          <Text className="text-[14px] font-semibold text-neutral-600 dark:text-neutral-300">{rounds ? 'All rounds' : 'All sets'}</Text>
          <Icon icon={IconChevronRight} size={16} strokeWidth={2.2} className="text-neutral-500 dark:text-neutral-400" />
        </View>
      </Pressable>
      {!rounds && current ? (
        <View className="flex-row gap-2.5">
          <Stepper label="Reps" value={current.reps} step={1} onStep={(d) => onAdjust('reps', d)} />
          {showWeight ? <Stepper label="Weight" value={current.weight} unit={weightUnit} step={weightStep} onStep={(d) => onAdjust('weight', d)} /> : null}
        </View>
      ) : null}
    </View>
  );
}
