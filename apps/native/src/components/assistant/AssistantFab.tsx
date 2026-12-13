import { Pressable, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { IconSparkles } from '@tabler/icons-react-native';
import { haptic } from '../../lib/haptics';
import { Icon } from '../ui/Icon';

/** Same height as the floating nav, so the two sit as one row. */
export const FAB_SIZE = 64;

/**
 * The Assistant's button, floating beside the bottom nav: a sparkle on the
 * brand green, lit from below. Opens the Assistant in its own window.
 */
export default function AssistantFab({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open Assistant"
      testID="assistant-fab"
      onPress={() => {
        haptic('medium');
        onPress();
      }}
      className="active:scale-[0.94]"
      style={{
        width: FAB_SIZE,
        height: FAB_SIZE,
        borderRadius: FAB_SIZE / 2,
        shadowColor: '#00A63E',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.35,
        shadowRadius: 16,
        elevation: 10,
      }}
    >
      <View style={{ flex: 1, borderRadius: FAB_SIZE / 2, overflow: 'hidden' }}>
        <LinearGradient
          colors={['#008236', '#00A63E', '#2FD46E']}
          locations={[0, 0.45, 1]}
          start={{ x: 0.15, y: 1 }}
          end={{ x: 0.85, y: 0 }}
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
        >
          {/* A soft highlight on the top edge, so it reads as a lit object rather than a flat disc. */}
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)']}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 0.55 }}
            style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
          />
          <Icon icon={IconSparkles} size={27} strokeWidth={2} color="#FFFFFF" />
        </LinearGradient>
      </View>
    </Pressable>
  );
}
