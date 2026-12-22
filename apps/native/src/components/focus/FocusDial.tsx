import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import type { FocusDialView } from '@planr/core/lib/focusView';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { Text } from '../ui/Text';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const STROKE = 16;
/** Room around the ring for the head dot. */
const PAD = 8;
const DOT = STROKE + 6;
/** The gap between segments, in degrees. */
const GAP = 4;

/** A point on the ring, 0° at twelve o'clock, running clockwise. */
function polar(c: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: c + r * Math.cos(a), y: c + r * Math.sin(a) };
}

function arcPath(c: number, r: number, from: number, to: number): string {
  const p0 = polar(c, r, from);
  const p1 = polar(c, r, to);
  return `M ${p0.x} ${p0.y} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${p1.x} ${p1.y}`;
}

/**
 * The focus dial: what you are doing now, as one ring. Segments when it
 * counts something (reps, rounds, steps), a smooth arc when it is a clock.
 * Done is green — the one place green appears here, because it is progress;
 * rest is drawn in ink, since waiting is not progress. Tap it to pause.
 */
export default function FocusDial({
  dial,
  running,
  onToggle,
}: {
  dial: FocusDialView;
  running: boolean;
  onToggle?: () => void;
}) {
  const { width } = useWindowDimensions();
  const SIZE = Math.min(width - 96, 300);
  const R = (SIZE - STROKE) / 2 - PAD;
  const C = 2 * Math.PI * R;
  const CENTER = SIZE / 2;
  const reduced = useReducedMotion();
  const dark = useColorScheme().colorScheme === 'dark';

  const rest = dial.tone === 'rest';
  const accent = rest ? (dark ? '#FFFFFF' : '#0A0A0A') : dark ? '#2FD46E' : '#00A63E';
  const track = dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)';
  const fraction = Math.max(0, Math.min(1, dial.fraction));

  // The smooth arc glides a second to where the next tick lands, so a clock never stutters.
  const arc = useRef(new Animated.Value(fraction)).current;
  const head = useRef(new Animated.Value(fraction)).current;
  const last = useRef(fraction);
  useEffect(() => {
    // A lap (a new minute) or a reset jumps rather than sweeping backwards round the dial.
    const jump = reduced || !running || fraction < last.current - 0.25;
    last.current = fraction;
    if (jump) {
      arc.stopAnimation();
      head.stopAnimation();
      arc.setValue(fraction);
      head.setValue(fraction);
      return;
    }
    const cfg = { toValue: fraction, duration: 1000, easing: Easing.linear };
    Animated.parallel([Animated.timing(arc, { ...cfg, useNativeDriver: false }), Animated.timing(head, { ...cfg, useNativeDriver: true })]).start();
  }, [fraction, running, reduced, arc, head]);

  const dashoffset = arc.interpolate({ inputRange: [0, 1], outputRange: [C, 0] });
  const rotate = head.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const dim = running ? 1 : 0.5;

  const segments = dial.segments;
  const ring = (
    <View style={{ width: SIZE, height: SIZE }} className="items-center justify-center" testID="focus-dial">
      <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
        {segments != null ? (
          Array.from({ length: segments }, (_, i) => {
            const span = 360 / segments;
            // One segment is a whole ring: no gap to leave.
            const gap = segments > 1 ? GAP : 0;
            const from = i * span + gap / 2;
            const to = (i + 1) * span - gap / 2 - (segments === 1 ? 0.01 : 0);
            return (
              <Path
                key={i}
                d={arcPath(CENTER, R, from, to)}
                stroke={i < dial.filled ? accent : track}
                strokeOpacity={i < dial.filled ? dim : 1}
                strokeWidth={STROKE}
                strokeLinecap={segments > 1 ? 'butt' : 'round'}
                fill="none"
              />
            );
          })
        ) : (
          <>
            <Circle cx={CENTER} cy={CENTER} r={R} stroke={track} strokeWidth={STROKE} fill="none" />
            <AnimatedCircle
              cx={CENTER}
              cy={CENTER}
              r={R}
              stroke={accent}
              strokeOpacity={dim}
              strokeWidth={STROKE}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${C} ${C}`}
              strokeDashoffset={dashoffset}
              transform={`rotate(-90 ${CENTER} ${CENTER})`}
            />
          </>
        )}
      </Svg>
      {segments == null ? (
        // The arc's head: a ringed dot riding its end, so a clock reads as moving.
        <Animated.View pointerEvents="none" style={{ position: 'absolute', width: SIZE, height: SIZE, transform: [{ rotate }] }}>
          <View
            style={{
              position: 'absolute',
              left: CENTER - DOT / 2,
              top: PAD + STROKE / 2 - DOT / 2,
              width: DOT,
              height: DOT,
              borderRadius: DOT / 2,
              backgroundColor: dark ? '#0A0A0A' : '#FFFFFF',
              borderWidth: 4,
              borderColor: accent,
              opacity: fraction > 0 ? dim : 0,
            }}
          />
        </Animated.View>
      ) : null}
      <View className="items-center px-12">
        <Text
          className={`text-[13px] font-bold uppercase tracking-[0.14em] ${
            running && !rest ? 'text-[#008236] dark:text-[#2FD46E]' : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {dial.label}
        </Text>
        <View className="mt-1 flex-row items-baseline">
          <Text className="text-[64px] font-extrabold leading-none tracking-[-2px] text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
            {dial.value}
          </Text>
          {dial.of ? (
            <Text className="ml-0.5 text-[26px] font-bold text-neutral-400 dark:text-neutral-500" style={{ fontVariant: ['tabular-nums'] }}>
              {dial.of}
            </Text>
          ) : null}
        </View>
        {dial.sub ? (
          <Text numberOfLines={1} className="mt-2 text-[16px] font-semibold text-neutral-500 dark:text-neutral-400" style={{ fontVariant: ['tabular-nums'] }}>
            {dial.sub}
          </Text>
        ) : null}
      </View>
    </View>
  );

  return (
    <View className="items-center" accessibilityLiveRegion="polite">
      {onToggle ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={dial.a11y}
          accessibilityHint={running ? 'Double-tap to pause' : 'Double-tap to resume'}
          onPress={onToggle}
          className="rounded-full active:scale-[0.98]"
        >
          {ring}
        </Pressable>
      ) : (
        <View accessible accessibilityLabel={dial.a11y}>
          {ring}
        </View>
      )}
    </View>
  );
}
