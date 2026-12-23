import { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Easing, View, type LayoutChangeEvent } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { useReducedMotion } from '../../lib/useReducedMotion';

/** Track thickness in px. Row bars, standard bars, and a screen's main bar. */
const BAR_HEIGHT = { sm: 8, md: 10, lg: 14 } as const;

interface ProgressBarProps {
  pct: number;
  /** Thickness: `sm` in list rows, `md` in cards (default), `lg` for a screen's main bar. */
  size?: keyof typeof BAR_HEIGHT;
  fillClassName?: string;
  fillColor?: string;
  rounded?: string;
  minVisible?: boolean;
  animate?: boolean;
  animateOnMount?: boolean;
  className?: string;
  trackClassName?: string;
  /** Explicit track color, for a bar on a dark or tinted surface where the default gray track would glare. */
  trackColor?: string;
  /** A left-to-right gradient for the filled part, in place of a flat fill. */
  fillGradient?: [string, string];
}

/**
 * Native port of components/ui/ProgressBar.tsx — the one progress bar.
 *
 * The fill is the track's full width, slid left by the unfilled share
 * (`translateX`), rather than an animated `width`: width can't run on the
 * native driver, so every bar's animation would tick on the JS thread, and
 * one task toggle animates several bars at once. The track's rounded,
 * clipped edge stands in for the fill's left end, so it reads the same.
 */
export default function ProgressBar({
  pct,
  size = 'md',
  fillClassName = 'bg-emerald-500',
  fillColor,
  rounded = 'rounded-full',
  minVisible = true,
  animate = true,
  animateOnMount = false,
  className = '',
  trackClassName = '',
  trackColor,
  fillGradient,
}: ProgressBarProps) {
  const height = BAR_HEIGHT[size];
  const clamped = Math.max(0, Math.min(100, pct));
  const width = clamped <= 0 ? 0 : minVisible ? Math.max(clamped, 6) : clamped;
  const value = useRef(new Animated.Value(animateOnMount ? 0 : width)).current;
  const [trackWidth, setTrackWidth] = useState(0);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (!animate || reducedMotion) {
      value.setValue(width);
      return;
    }
    Animated.timing(value, { toValue: width, duration: 450, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [animate, reducedMotion, value, width]);

  const onLayout = useCallback((e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width), []);

  return (
    <View
      className={`relative w-full overflow-hidden bg-neutral-200 dark:bg-white/10 ${rounded} ${trackClassName} ${className}`}
      style={trackColor ? { height, backgroundColor: trackColor } : { height }}
      onLayout={onLayout}
    >
      <Animated.View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          width: '100%',
          // Hidden until the track is measured, so it never flashes full.
          opacity: trackWidth > 0 ? 1 : 0,
          transform: [{ translateX: value.interpolate({ inputRange: [0, 100], outputRange: [-trackWidth, 0] }) }],
        }}
      >
        {fillGradient ? (
          // The fill is the track's width slid left, so the visible part is its
          // right-hand `width`%: the gradient runs across just that part.
          <LinearGradient
            colors={fillGradient}
            start={{ x: Math.max(0, 1 - width / 100), y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ flex: 1 }}
          />
        ) : (
          <View className={`flex-1 ${rounded} ${fillColor ? '' : fillClassName}`} style={fillColor ? { backgroundColor: fillColor } : undefined} />
        )}
      </Animated.View>
    </View>
  );
}
