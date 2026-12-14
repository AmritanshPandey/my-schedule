import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, Pressable, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Stop } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { Text } from '../ui/Text';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const STROKE = 14;
/** Room around the ring for the head dot and the glow. */
const PAD = 10;
const DOT = STROKE + 8;

/** The dial's geometry at a given size, with one tick a second (longer every five), like a watch face. */
function geometry(size: number) {
  const r = (size - STROKE) / 2 - PAD;
  const center = size / 2;
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const major = i % 5 === 0;
    const a = (i / 60) * 2 * Math.PI - Math.PI / 2;
    const outer = r - STROKE / 2 - 9;
    const inner = outer - (major ? 9 : 5);
    return { major, x1: center + outer * Math.cos(a), y1: center + outer * Math.sin(a), x2: center + inner * Math.cos(a), y2: center + inner * Math.sin(a) };
  });
  return { r, c: 2 * Math.PI * r, center, ticks };
}

export type RingTone = 'focus' | 'rest';

interface FocusRingProps {
  /** 0–1: how much of the arc is drawn. A drop back to 0 (a new minute) jumps rather than sweeping back. */
  progress: number;
  tone: RingTone;
  running: boolean;
  label: string;
  time: string;
  sub?: string;
  /** Tapping the dial pauses or resumes. */
  onToggle?: () => void;
  toggleLabel?: string;
}

/**
 * Focus mode's clock: a watch-like dial whose arc sweeps smoothly between the
 * once-a-second ticks of the session, with a bright head and a soft halo that
 * breathes while the clock runs. Green for work, ink for rest. Under Reduce
 * Motion the arc jumps and nothing breathes.
 */
export default function FocusRing({ progress, tone, running, label, time, sub, onToggle, toggleLabel }: FocusRingProps) {
  const { colorScheme } = useColorScheme();
  const dark = colorScheme === 'dark';
  const reduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(1, progress));
  // As big as the screen comfortably allows: it is the one thing on it.
  const { width } = useWindowDimensions();
  const SIZE = Math.round(Math.min(width - 56, 340));
  const { r: R, c: C, center: CENTER, ticks: TICKS } = useMemo(() => geometry(SIZE), [SIZE]);

  // Two drivers, one value each: SVG props need the JS driver, the head's
  // rotation runs on the native one.
  const arc = useRef(new Animated.Value(clamped)).current;
  const head = useRef(new Animated.Value(clamped)).current;
  const last = useRef(clamped);
  useEffect(() => {
    // A wrap (a new minute) or a reset jumps rather than sweeping backwards round the dial.
    const jump = reduced || !running || clamped < last.current - 0.25;
    last.current = clamped;
    if (jump) {
      // Stop any glide first, or the native-driven head finishes it and runs past the arc.
      arc.stopAnimation();
      head.stopAnimation();
      arc.setValue(clamped);
      head.setValue(clamped);
      return;
    }
    // A one-second glide to where the next tick lands, so the arc never stops.
    const cfg = { toValue: clamped, duration: 1000, easing: Easing.linear };
    Animated.parallel([Animated.timing(arc, { ...cfg, useNativeDriver: false }), Animated.timing(head, { ...cfg, useNativeDriver: true })]).start();
  }, [clamped, running, reduced, arc, head]);

  // The halo breathes while the clock runs; it rests dim when paused.
  const breath = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!running || reduced) {
      breath.stopAnimation();
      breath.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [running, reduced, breath]);

  const focusTone = tone === 'focus';
  const accent = focusTone ? (dark ? '#2FD46E' : '#00A63E') : dark ? '#FFFFFF' : '#0A0A0A';
  const accentFrom = focusTone ? (dark ? '#1FAF57' : '#008236') : dark ? '#A3A3A3' : '#404040';
  const track = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
  const tick = dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.14)';
  const tickMajor = dark ? 'rgba(255,255,255,0.32)' : 'rgba(0,0,0,0.28)';

  const dashoffset = arc.interpolate({ inputRange: [0, 1], outputRange: [C, 0] });
  const rotate = head.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const haloOpacity = running ? breath.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.9] }) : 0.2;

  const dial = (
    <View style={{ width: SIZE, height: SIZE }} className="items-center justify-center">
      {/* Halo: a soft coloured shadow behind the dial. */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          // Inside the track, so its edge hides under the ring and only the glow shows.
          width: R * 2 - STROKE,
          height: R * 2 - STROKE,
          borderRadius: R - STROKE / 2,
          backgroundColor: dark ? '#0A0A0A' : '#FFFFFF',
          shadowColor: accent,
          shadowOpacity: focusTone ? 0.45 : 0.18,
          shadowRadius: 22,
          shadowOffset: { width: 0, height: 0 },
          opacity: haloOpacity,
        }}
      />
      <Svg width={SIZE} height={SIZE} style={{ position: 'absolute' }}>
        <Defs>
          <LinearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={accentFrom} />
            <Stop offset="1" stopColor={accent} />
          </LinearGradient>
        </Defs>
        {TICKS.map((t, i) => (
          <Line key={i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={t.major ? tickMajor : tick} strokeWidth={t.major ? 2 : 1.25} strokeLinecap="round" />
        ))}
        <Circle cx={CENTER} cy={CENTER} r={R} stroke={track} strokeWidth={STROKE} fill="none" />
        <AnimatedCircle
          cx={CENTER}
          cy={CENTER}
          r={R}
          stroke="url(#ring)"
          strokeWidth={STROKE}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${C} ${C}`}
          strokeDashoffset={dashoffset}
          opacity={running ? 1 : 0.45}
          // Start at twelve o'clock and run clockwise.
          transform={`rotate(-90 ${CENTER} ${CENTER})`}
        />
      </Svg>
      {/* The arc's head: a bright dot riding the ring's end. */}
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
            opacity: clamped > 0 ? (running ? 1 : 0.6) : 0,
            shadowColor: accent,
            shadowOpacity: 0.6,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 0 },
          }}
        />
      </Animated.View>
      <View className="items-center px-10">
        <Text className={`text-[12px] font-bold uppercase tracking-[0.14em] ${running ? (focusTone ? 'text-[#008236] dark:text-[#2FD46E]' : 'text-neutral-700 dark:text-neutral-200') : 'text-neutral-500 dark:text-neutral-400'}`}>
          {label}
        </Text>
        <Text className="mt-1 text-[54px] font-extrabold leading-none tracking-[-1.5px] text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
          {time}
        </Text>
        {sub ? (
          <Text className="mt-2 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400" style={{ fontVariant: ['tabular-nums'] }}>
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  );

  return (
    <View className="items-center py-2" accessibilityLiveRegion="polite">
      {onToggle ? (
        <Pressable accessibilityRole="button" accessibilityLabel={toggleLabel} accessibilityHint={`${label} ${time}`} onPress={onToggle} className="active:scale-[0.98]">
          {dial}
        </Pressable>
      ) : (
        dial
      )}
    </View>
  );
}
