import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useColorScheme } from 'nativewind';
import { IconCheck, IconCircle, IconCircleCheckFilled, IconCircleDashed, IconPlayerStopFilled } from '@tabler/icons-react-native';
import { thinkingWords, type ThinkingTopic } from '@planr/core/lib/ai/thinkingWords';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { CARD } from '../ui/surfaces';
import { Icon } from '../ui/Icon';
import IconButton from '../ui/IconButton';
import ProgressBar from '../ui/ProgressBar';
import { Text } from '../ui/Text';
import AssistantAvatar, { AVATAR_GUTTER } from './AssistantAvatar';
import { StreamingText } from './TypedText';

const WORD_MS = 1600;
/** What the glint is painted in, so it reads as light passing over the word. */
const BG = {
  sheet: { light: '247,247,245', dark: '28,28,30' },
  card: { light: '255,255,255', dark: '23,23,23' },
};
const BODY = 'pr-6 text-[15px] font-medium leading-relaxed text-neutral-800 dark:text-neutral-200';

/** A word for the kind of thinking, changing every couple of seconds, with a glint sweeping across it. */
function ShimmerWord({ topic, on, className }: { topic: ThinkingTopic; on: keyof typeof BG; className: string }) {
  const reduced = useReducedMotion();
  const { colorScheme } = useColorScheme();
  const seed = useRef(Date.now()).current;
  const words = useMemo(() => thinkingWords(topic, seed), [topic, seed]);
  const [i, setI] = useState(0);
  const enter = useRef(new Animated.Value(1)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);

  useEffect(() => {
    setI(0);
    const t = setInterval(() => setI((n) => n + 1), WORD_MS);
    return () => clearInterval(t);
  }, [topic]);

  useEffect(() => {
    if (reduced) return;
    enter.setValue(0);
    Animated.timing(enter, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [i, reduced, enter]);

  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduced, sweep]);

  const word = words[i % words.length];
  const rgb = BG[on][colorScheme === 'dark' ? 'dark' : 'light'];
  const glint = 56;
  const translateX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-glint, Math.max(width, 80) + glint] });
  const rise = enter.interpolate({ inputRange: [0, 1], outputRange: [5, 0] });

  return (
    <Animated.View
      accessible
      accessibilityLabel={`${word}…`}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ opacity: reduced ? 1 : enter, transform: [{ translateY: reduced ? 0 : rise }], overflow: 'hidden', alignSelf: 'flex-start' }}
    >
      <Text className={className}>{`${word}…`}</Text>
      {reduced ? null : (
        <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: glint, transform: [{ translateX }] }}>
          <LinearGradient colors={[`rgba(${rgb},0)`, `rgba(${rgb},0.85)`, `rgba(${rgb},0)`]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={{ flex: 1 }} />
        </Animated.View>
      )}
    </Animated.View>
  );
}

/** A schedule lookup the model made, ticked off as it happens. */
function Step({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    Animated.timing(v, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [reduced, v]);
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] });
  return (
    <Animated.View style={{ opacity: v, transform: [{ translateX }] }}>
      <View className="flex-row items-center gap-1.5">
        <Icon icon={IconCheck} size={13} strokeWidth={2.5} className="text-green-600 dark:text-green-400" />
        <Text className="text-[13.5px] font-medium text-neutral-500 dark:text-neutral-400">{text}</Text>
      </View>
    </Animated.View>
  );
}

/**
 * What the Assistant shows while the model works on anything but a plan:
 * the breathing avatar and a shimmering word, then its lookups and its reply
 * as it's written.
 */
export default function ThinkingLine({ topic, steps, preview, streamingText }: { topic: ThinkingTopic; steps: string[]; preview: string[]; streamingText: string | null }) {
  return (
    <View accessibilityLiveRegion="polite" className="gap-2 py-1">
      <View className="flex-row items-center">
        <View style={{ width: AVATAR_GUTTER }}>
          <AssistantAvatar thinking />
        </View>
        <ShimmerWord topic={topic} on="sheet" className="text-[15px] font-semibold text-neutral-600 dark:text-neutral-300" />
      </View>
      {steps.length || streamingText || preview.length ? (
        <View className="gap-1.5" style={{ paddingLeft: AVATAR_GUTTER }}>
          {steps.map((s) => (
            <Step key={s} text={s} />
          ))}
          {streamingText ? <StreamingText text={streamingText} className={BODY} /> : null}
          {preview.map((t, k) => (
            <Text key={`${t}-${k}`} className="text-[13.5px] font-medium text-neutral-400 dark:text-neutral-500">{`· ${t}`}</Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

// ── Building a plan ──────────────────────────────────────────────────────────

export const PLAN_FLOW: { topic: ThinkingTopic; label: string }[] = [
  { topic: 'intake', label: 'Ask a few questions about you' },
  { topic: 'goal', label: 'Frame the goal and how long it takes' },
  { topic: 'milestones', label: 'Set checkpoints along the way' },
  { topic: 'phases', label: 'Build up your weeks in your free time' },
  { topic: 'steps', label: 'Break each session into steps' },
];

export const isPlanTopic = (t: ThinkingTopic) => PLAN_FLOW.some((s) => s.topic === t);

/** The step being worked on: a dashed ring that turns slowly. */
function Working() {
  const reduced = useReducedMotion();
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: 2400, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduced, spin]);
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <Icon icon={IconCircleDashed} size={22} strokeWidth={1.8} className="text-neutral-500 dark:text-neutral-400" />
    </Animated.View>
  );
}

/**
 * While a plan is being built: the whole route as a checklist (done, the
 * one being worked on, still to come), what the model is doing right now,
 * how far along it is, and a button to stop.
 */
export function PlanProgressCard({
  title,
  topic,
  steps,
  streamingText,
  onStop,
}: {
  title: string;
  topic: ThinkingTopic;
  steps: string[];
  streamingText: string | null;
  onStop: () => void;
}) {
  const at = Math.max(0, PLAN_FLOW.findIndex((s) => s.topic === topic));
  const pct = Math.round(((at + 0.5) / PLAN_FLOW.length) * 100);
  return (
    <View accessibilityLiveRegion="polite" className="gap-3">
      <View className={`${CARD} gap-3.5 p-5`}>
        <Text numberOfLines={2} className="text-[17px] font-bold text-neutral-950 dark:text-white">
          {title}
        </Text>
        <View className="gap-3">
          {PLAN_FLOW.map((s, i) => (
            <View key={s.topic} className="gap-1.5">
              <View className="flex-row items-start gap-3">
                <View className="pt-px">
                  {i < at ? (
                    <Icon icon={IconCircleCheckFilled} size={22} className="text-neutral-950 dark:text-white" />
                  ) : i === at ? (
                    <Working />
                  ) : (
                    <Icon icon={IconCircle} size={22} strokeWidth={1.6} className="text-neutral-300 dark:text-neutral-600" />
                  )}
                </View>
                <Text
                  className={`flex-1 text-[15px] leading-snug ${
                    i === at ? 'font-semibold text-neutral-950 dark:text-white' : i < at ? 'font-medium text-neutral-800 dark:text-neutral-200' : 'font-medium text-neutral-400 dark:text-neutral-500'
                  }`}
                >
                  {s.label}
                </Text>
              </View>
              {i === at && steps.length ? (
                <View className="gap-1 pl-[34px]">
                  {steps.map((x) => (
                    <Step key={x} text={x} />
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </View>
        <View className="mt-1 gap-3">
          <ShimmerWord topic={topic} on="card" className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400" />
          <View className="flex-row items-center gap-3">
            <View className="flex-1">
              <ProgressBar pct={pct} height={4} fillClassName="bg-neutral-950 dark:bg-white" />
            </View>
            <IconButton label="Stop" variant="secondary" size="lg" onPress={onStop}>
              <Icon icon={IconPlayerStopFilled} size={14} className="text-neutral-900 dark:text-white" />
            </IconButton>
          </View>
        </View>
      </View>
      {streamingText ? (
        <View className="flex-row">
          <View style={{ width: AVATAR_GUTTER }}>
            <AssistantAvatar thinking />
          </View>
          <View className="flex-1">
            <StreamingText text={streamingText} className={BODY} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
