import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useColorScheme } from 'nativewind';
import { IconCheck } from '@tabler/icons-react-native';
import { thinkingWords, type ThinkingTopic } from '@planr/core/lib/ai/thinkingWords';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import AssistantAvatar, { AVATAR_GUTTER } from './AssistantAvatar';
import { StreamingText } from './TypedText';

const WORD_MS = 1600;
/** The page behind the conversation, for the shimmer's glint. */
const PAGE = { light: '243,244,241', dark: '14,14,14' };

/**
 * What the Assistant shows while the model works: a word for the kind of
 * thinking that changes every couple of seconds with a glint sweeping across
 * it, the lookups the model really made, and its reply as it's written.
 */
export default function ThinkingLine({
  topic,
  steps,
  preview,
  streamingText,
}: {
  topic: ThinkingTopic;
  steps: string[];
  preview: string[];
  streamingText: string | null;
}) {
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
  const rgb = colorScheme === 'dark' ? PAGE.dark : PAGE.light;
  const glint = 56;
  const translateX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-glint, Math.max(width, 80) + glint] });
  const rise = enter.interpolate({ inputRange: [0, 1], outputRange: [5, 0] });

  return (
    <View accessibilityLiveRegion="polite" className="gap-2 py-1">
      <View className="flex-row items-center">
        <View style={{ width: AVATAR_GUTTER }}>
          <AssistantAvatar thinking />
        </View>
        <Animated.View
          accessible
          accessibilityLabel={`${word}…`}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ opacity: reduced ? 1 : enter, transform: [{ translateY: reduced ? 0 : rise }], overflow: 'hidden' }}
        >
          <Text className="text-[15px] font-semibold text-neutral-600 dark:text-neutral-300">{`${word}…`}</Text>
          {reduced ? null : (
            <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: glint, transform: [{ translateX }] }}>
              <LinearGradient
                colors={[`rgba(${rgb},0)`, `rgba(${rgb},0.85)`, `rgba(${rgb},0)`]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={{ flex: 1 }}
              />
            </Animated.View>
          )}
        </Animated.View>
      </View>

      {steps.length || streamingText || preview.length ? (
        <View className="gap-1.5" style={{ paddingLeft: AVATAR_GUTTER }}>
          {steps.map((s) => (
            <Step key={s} text={s} />
          ))}
          {streamingText ? <StreamingText text={streamingText} className="pr-6 text-[15px] font-medium leading-relaxed text-neutral-800 dark:text-neutral-200" /> : null}
          {preview.map((t, k) => (
            <Text key={`${t}-${k}`} className="text-[13.5px] font-medium text-neutral-400 dark:text-neutral-500">{`· ${t}`}</Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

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
