import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { Text } from '../ui/Text';

/** Whole reveal stays under this, however long the text. */
const MAX_MS = 1200;
const PER_WORD_MS = 38;

/**
 * Assistant text that writes itself in, word by word, with a caret. Only new
 * messages animate (`animate`); restored ones and Reduce Motion show at once.
 * Screen readers get the whole text straight away.
 */
export function TypedText({
  text,
  animate,
  className,
  onDone,
  onGrow,
}: {
  text: string;
  animate: boolean;
  className?: string;
  onDone?: () => void;
  /** Called every few words, so the conversation can follow the text down. */
  onGrow?: () => void;
}) {
  const reduced = useReducedMotion();
  const words = text.split(' ');
  const run = animate && !reduced && words.length > 1;
  const [shown, setShown] = useState(run ? 0 : words.length);
  const done = useRef(!run);

  useEffect(() => {
    if (!run) {
      setShown(words.length);
      if (!done.current) {
        done.current = true;
        onDone?.();
      }
      return;
    }
    const step = Math.max(12, Math.min(PER_WORD_MS, MAX_MS / words.length));
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      setShown(n);
      if (n % 8 === 0) onGrow?.();
      if (n >= words.length) {
        clearInterval(t);
        done.current = true;
        onGrow?.();
        onDone?.();
      }
    }, step);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, run]);

  const typing = shown < words.length;
  return (
    <Text accessibilityLabel={text} className={className}>
      {typing ? words.slice(0, shown).join(' ') : text}
      {typing ? <Text className="text-green-600 dark:text-green-400">{' ▍'}</Text> : null}
    </Text>
  );
}

/** Text the model is writing right now, with a blinking caret. */
export function StreamingText({ text, className }: { text: string; className?: string }) {
  const reduced = useReducedMotion();
  const blink = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.15, duration: 450, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 450, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, blink]);
  return (
    <Text className={className} accessibilityLabel={text}>
      {text}
      <Animated.Text style={{ opacity: blink, color: '#00A63E' }}>
        {' ▍'}
      </Animated.Text>
    </Text>
  );
}

/** A card that fades and rises into place when it first appears. */
export function RiseIn({ animate, delay = 0, children }: { animate: boolean; delay?: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  const run = animate && !reduced;
  const v = useRef(new Animated.Value(run ? 0 : 1)).current;
  useEffect(() => {
    if (!run) return;
    Animated.timing(v, { toValue: 1, duration: 220, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [run, v, delay]);
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] });
  return <Animated.View style={{ opacity: v, transform: [{ translateY }] }}>{children}</Animated.View>;
}
