import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, PanResponder, StyleSheet, View } from 'react-native';
import { haptic } from '../../lib/haptics';
import { Icon, type TablerIcon } from './Icon';
import { Text } from './Text';

/** Matches components/ui/SwipeActions.tsx (and the web's swipe-to-complete). */
export const SWIPE_THRESHOLD = 72;
const MAX_DRAG = 100;

export type SwipeTone = 'done' | 'missed' | 'neutral';

export interface SwipeAction {
  label: string;
  icon: TablerIcon;
  tone: SwipeTone;
  onCommit: () => void;
}

const TONE: Record<SwipeTone, { bg: string; text: string }> = {
  done: { bg: 'bg-emerald-500/15 dark:bg-emerald-500/20', text: 'text-emerald-700 dark:text-emerald-300' },
  missed: { bg: 'bg-rose-500/15 dark:bg-rose-500/20', text: 'text-rose-700 dark:text-rose-300' },
  neutral: { bg: 'bg-neutral-200/80 dark:bg-white/[0.10]', text: 'text-neutral-700 dark:text-neutral-200' },
};

function Reveal({ action, side, x }: { action: SwipeAction; side: 'left' | 'right'; x: Animated.Value }) {
  // `side` is where the mark sits: a swipe right uncovers the left edge.
  const range = side === 'left' ? [0, 24, SWIPE_THRESHOLD] : [-SWIPE_THRESHOLD, -24, 0];
  const opacity = x.interpolate({ inputRange: range, outputRange: side === 'left' ? [0, 0, 1] : [1, 0, 0], extrapolate: 'clamp' });
  const scale = x.interpolate({
    inputRange: side === 'left' ? [0, SWIPE_THRESHOLD] : [-SWIPE_THRESHOLD, 0],
    outputRange: side === 'left' ? [0.5, 1] : [1, 0.5],
    extrapolate: 'clamp',
  });
  const { bg, text } = TONE[action.tone];
  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[StyleSheet.absoluteFill, { opacity }]}
    >
      <View className={`flex-1 flex-row items-center rounded-2xl ${bg} ${side === 'left' ? 'justify-start pl-4' : 'justify-end pr-4'}`}>
        <Animated.View style={{ transform: [{ scale }] }}>
          <View className="flex-row items-center gap-1.5">
            <Icon icon={action.icon} size={16} strokeWidth={2.6} className={text} />
            <Text className={`text-[14px] font-bold ${text}`}>{action.label}</Text>
          </View>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

/**
 * Native port of components/ui/SwipeActions.tsx. A card you swipe to act on:
 * right for one action (done), left for another (missed). Past the threshold
 * the action's mark fades in behind the card and a haptic ticks; releasing
 * there commits, anywhere short of it springs back with nothing changed. It
 * only claims clearly horizontal drags, so the list still scrolls and the
 * card's own taps still work.
 */
export default function SwipeActions({
  right,
  left,
  children,
  className = '',
}: {
  /** Swipe right (finger moves right) to commit. */
  right?: SwipeAction | null;
  /** Swipe left (finger moves left) to commit. */
  left?: SwipeAction | null;
  children: ReactNode;
  className?: string;
}) {
  const x = useRef(new Animated.Value(0)).current;
  const armed = useRef<'right' | 'left' | null>(null);
  const reduceMotion = useRef(false);
  // The responder is built once; read the latest actions through a ref.
  const live = useRef({ right, left });
  live.current = { right, left };
  const enabled = !!(right || left);
  // While the card moves it stays inside its own column: unclipped, it would
  // slide over whatever sits beside it (the timeline's status circle).
  // Clipped only then, so a resting card keeps its shadow.
  const [swiping, setSwiping] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((on) => {
      reduceMotion.current = on;
    });
  }, []);

  const responder = useMemo(() => {
    const clamp = (dx: number) => Math.max(live.current.left ? -MAX_DRAG : 0, Math.min(live.current.right ? MAX_DRAG : 0, dx));
    const zoneOf = (value: number) =>
      value >= SWIPE_THRESHOLD && live.current.right ? 'right' : value <= -SWIPE_THRESHOLD && live.current.left ? 'left' : null;
    const settle = () => {
      if (reduceMotion.current) {
        x.setValue(0);
        setSwiping(false);
      } else {
        Animated.spring(x, { toValue: 0, useNativeDriver: true, stiffness: 400, damping: 30, mass: 1 }).start(({ finished }) => {
          // Cut short means the card was caught again and is still off its
          // mark; that drag's own settle drops the clip.
          if (finished) setSwiping(false);
        });
      }
    };
    return PanResponder.create({
      // Capture phase: the card under the finger is a Pressable that already
      // holds the touch, so a clearly horizontal drag has to be taken from it.
      onMoveShouldSetPanResponderCapture: (_e, g) => {
        if (Math.abs(g.dx) < 8 || Math.abs(g.dx) < Math.abs(g.dy) * 1.5) return false;
        return g.dx > 0 ? !!live.current.right : !!live.current.left;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        // End a spring still running, so it can't finish under the finger.
        x.stopAnimation();
        setSwiping(true);
      },
      onPanResponderMove: (_e, g) => {
        const next = clamp(g.dx);
        x.setValue(next);
        const zone = zoneOf(next);
        if (zone !== armed.current) {
          armed.current = zone;
          if (zone) haptic('light');
        }
      },
      onPanResponderRelease: (_e, g) => {
        const zone = zoneOf(clamp(g.dx));
        armed.current = null;
        settle();
        const action = zone === 'right' ? live.current.right : zone === 'left' ? live.current.left : null;
        if (action) {
          haptic('medium');
          action.onCommit();
        }
      },
      onPanResponderTerminate: () => {
        armed.current = null;
        settle();
      },
    });
  }, [x]);

  return (
    <View className={`relative ${swiping ? 'overflow-hidden rounded-2xl' : ''} ${className}`}>
      {right && <Reveal action={right} side="left" x={x} />}
      {left && <Reveal action={left} side="right" x={x} />}
      <Animated.View style={{ transform: [{ translateX: x }] }} {...(enabled ? responder.panHandlers : {})}>
        {children}
      </Animated.View>
    </View>
  );
}
