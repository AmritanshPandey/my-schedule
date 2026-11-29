import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Appearance, Easing, StyleSheet, View } from 'react-native';

/** ios/PlanRNative/Images.xcassets/SplashBackground — keep the two in step. */
const BACKGROUND = { light: '#F3F4F1', dark: '#0E0E0E' } as const;
const INK = { light: '#0A0A0A', dark: '#FFFFFF' } as const;
const GREEN = { light: '#008236', dark: '#2FD46E' } as const;

/**
 * The app icon's "full stop" mark at 72pt, as in ios/…/SplashMark.imageset and
 * scripts/generate-brand-assets.mjs (a 496-unit square: bars 124 tall with 62
 * gaps, 496 and 320 wide, then a 124 dot), so frame one matches the storyboard.
 */
const SIZE = 72;
const U = SIZE / 496;
const BAR_H = 124 * U;
const BARS = [496 * U, 320 * U];

/** The sweep: each bar fills green left to right, then the dot settles. */
export const SWEEP_MS = 600;

/**
 * The launch screen, continued in JS. It mounts showing exactly what
 * LaunchScreen.storyboard shows, then plays a short sweep — the plan's bars
 * fill with progress and the full stop lands — while the schedule loads.
 *
 * The sweep never holds the app back: the moment `ready` flips, the overlay
 * fades out wherever the sweep has got to. With Reduce Motion on there is no
 * sweep and the overlay simply goes when ready.
 *
 * Follows the system appearance, as the storyboard does (it can't read the
 * app's own theme setting), so the hand-off itself never changes colour.
 */
export default function LaunchOverlay({ ready }: { ready: boolean }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const fills = useRef(BARS.map(() => new Animated.Value(0))).current;
  const dot = useRef(new Animated.Value(0)).current;
  // null until the OS setting has been read, so the sweep never starts and
  // then gets cut for someone with Reduce Motion on.
  const [reducedMotion, setReducedMotion] = useState<boolean | null>(null);
  const [gone, setGone] = useState(false);
  const scheme = Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => !cancelled && setReducedMotion(value))
      .catch(() => !cancelled && setReducedMotion(true));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (reducedMotion !== false) return;
    const ease = Easing.out(Easing.cubic);
    const sweep = Animated.parallel([
      Animated.timing(fills[0], { toValue: 1, duration: 300, easing: ease, useNativeDriver: true }),
      Animated.timing(fills[1], { toValue: 1, duration: 260, delay: 140, easing: ease, useNativeDriver: true }),
      Animated.timing(dot, { toValue: 1, duration: 240, delay: SWEEP_MS - 240, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]);
    sweep.start();
    return () => sweep.stop();
  }, [reducedMotion, fills, dot]);

  useEffect(() => {
    if (!ready) return;
    if (reducedMotion !== false) {
      setGone(true);
      return;
    }
    const fade = Animated.timing(opacity, { toValue: 0, duration: 220, easing: Easing.out(Easing.quad), useNativeDriver: true });
    fade.start(({ finished }) => {
      if (finished) setGone(true);
    });
    return () => fade.stop();
  }, [ready, reducedMotion, opacity]);

  if (gone) return null;

  const ink = INK[scheme];
  const green = GREEN[scheme];
  const dotScale = dot.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.22, 1] });
  return (
    <Animated.View
      testID="launch-overlay"
      pointerEvents={ready ? 'none' : 'auto'}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: BACKGROUND[scheme], opacity }]}
    >
      <View style={styles.mark}>
        {BARS.map((width, i) => (
          <View key={i} style={[styles.bar, { width, backgroundColor: ink }]}>
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                {
                  backgroundColor: green,
                  borderRadius: BAR_H / 2,
                  transform: [{ translateX: fills[i].interpolate({ inputRange: [0, 1], outputRange: [-width, 0] }) }],
                },
              ]}
            />
          </View>
        ))}
        <Animated.View style={[styles.dot, { backgroundColor: green, transform: [{ scale: dotScale }] }]} />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  mark: { width: SIZE, height: SIZE, justifyContent: 'space-between', alignItems: 'flex-start' },
  bar: { height: BAR_H, borderRadius: BAR_H / 2, overflow: 'hidden' },
  dot: { width: BAR_H, height: BAR_H, borderRadius: BAR_H / 2 },
});
