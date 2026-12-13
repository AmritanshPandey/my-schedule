import { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { IconSparkles } from '@tabler/icons-react-native';
import { useReducedMotion } from '../../lib/useReducedMotion';
import { Icon } from '../ui/Icon';

/** The Assistant's mark: a sparkle in a brand-green disc that breathes while it thinks. */
export const AVATAR_SIZE = 26;
/** Room the avatar takes beside a message (its width plus the gap). */
export const AVATAR_GUTTER = AVATAR_SIZE + 10;

export default function AssistantAvatar({ thinking = false }: { thinking?: boolean }) {
  const reduced = useReducedMotion();
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!thinking || reduced) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [thinking, reduced, pulse]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1] });
  const rotate = pulse.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '12deg'] });
  const halo = pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] });

  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}>
      <Animated.View
        style={{
          position: 'absolute',
          left: -4,
          top: -4,
          width: AVATAR_SIZE + 8,
          height: AVATAR_SIZE + 8,
          borderRadius: (AVATAR_SIZE + 8) / 2,
          backgroundColor: '#2FD46E',
          opacity: halo,
        }}
      />
      <Animated.View style={{ transform: [{ scale }], width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2, overflow: 'hidden' }}>
        <LinearGradient colors={['#00A63E', '#2FD46E']} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={{ transform: [{ rotate }] }}>
            <Icon icon={IconSparkles} size={15} strokeWidth={2.2} color="#FFFFFF" />
          </Animated.View>
        </LinearGradient>
      </Animated.View>
    </View>
  );
}
