import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, PanResponder, StyleSheet, View } from 'react-native';
import { IconX } from '@tabler/icons-react-native';
import { haptic } from '../../lib/haptics';
import { Icon } from './Icon';
import { Text } from './Text';

/** Matches components/ui/SwipeToMiss.tsx (and the web's swipe-to-complete). */
export const SWIPE_MISS_THRESHOLD = 72;
const MAX_DRAG = 100;

/**
 * Native port of components/ui/SwipeToMiss.tsx. Swipe a card left to mark it
 * missed: past the threshold a "Missed" mark fades in behind the card and a
 * haptic ticks; releasing there commits, anywhere short of it springs back
 * with nothing changed. It only claims clearly horizontal drags, so the list
 * still scrolls and the card's own taps still work.
 */
export default function SwipeToMiss({ enabled, onMiss, children, className = '' }: { enabled: boolean; onMiss: () => void; children: ReactNode; className?: string }) {
  const x = useRef(new Animated.Value(0)).current;
  const armed = useRef(false);
  const reduceMotion = useRef(false);
  // The responder is built once; read the latest props through refs.
  const live = useRef({ enabled, onMiss });
  live.current = { enabled, onMiss };

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      reduceMotion.current = on;
    });
  }, []);

  const responder = useMemo(() => {
    const settle = () => {
      if (reduceMotion.current) x.setValue(0);
      else Animated.spring(x, { toValue: 0, useNativeDriver: true, stiffness: 400, damping: 30, mass: 1 }).start();
    };
    return PanResponder.create({
      // Capture phase: the card under the finger is a Pressable that already
      // holds the touch, so a clearly horizontal drag has to be taken from it.
      onMoveShouldSetPanResponderCapture: (_e, g) => live.current.enabled && g.dx < -8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_e, g) => {
        const next = Math.max(-MAX_DRAG, Math.min(0, g.dx));
        x.setValue(next);
        const past = next <= -SWIPE_MISS_THRESHOLD;
        if (past !== armed.current) {
          armed.current = past;
          if (past) haptic('light');
        }
      },
      onPanResponderRelease: (_e, g) => {
        const commit = g.dx <= -SWIPE_MISS_THRESHOLD;
        armed.current = false;
        settle();
        if (commit) {
          haptic('medium');
          live.current.onMiss();
        }
      },
      onPanResponderTerminate: () => {
        armed.current = false;
        settle();
      },
    });
  }, [x]);

  const revealOpacity = x.interpolate({ inputRange: [-SWIPE_MISS_THRESHOLD, -24, 0], outputRange: [1, 0, 0], extrapolate: 'clamp' });
  const revealScale = x.interpolate({ inputRange: [-SWIPE_MISS_THRESHOLD, 0], outputRange: [1, 0.5], extrapolate: 'clamp' });

  return (
    <View className={`relative ${className}`}>
      {enabled && (
        <Animated.View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={[StyleSheet.absoluteFill, { opacity: revealOpacity }]}
        >
          <View className="flex-1 flex-row items-center justify-end rounded-2xl bg-rose-500/15 pr-4 dark:bg-rose-500/20">
            <Animated.View style={{ transform: [{ scale: revealScale }] }}>
              <View className="flex-row items-center gap-1.5">
                <Icon icon={IconX} size={16} strokeWidth={2.6} className="text-rose-700 dark:text-rose-300" />
                <Text className="text-[13px] font-bold text-rose-700 dark:text-rose-300">Missed</Text>
              </View>
            </Animated.View>
          </View>
        </Animated.View>
      )}
      <Animated.View style={{ transform: [{ translateX: x }] }} {...(enabled ? responder.panHandlers : {})}>
        {children}
      </Animated.View>
    </View>
  );
}
