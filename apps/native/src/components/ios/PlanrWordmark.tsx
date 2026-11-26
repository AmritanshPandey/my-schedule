import { View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import { useColorScheme } from 'nativewind';
import { Text } from '../ui/Text';

/**
 * The planr. wordmark — the app icon's full-stop mark (two bars and the
 * green dot) and the name — at the top of
 * the main tabs. Native twin of components/ios/PlanrWordmark.tsx.
 */
export default function PlanrWordmark() {
  const { colorScheme } = useColorScheme();
  const ink = colorScheme === 'dark' ? '#FFFFFF' : '#0A0A0A';
  const green = colorScheme === 'dark' ? '#2FD46E' : '#008236';
  return (
    <View accessible accessibilityLabel="planr." className="flex-row items-center gap-2.5 pl-1">
      <Svg width={20} height={20} viewBox="0 0 496 496">
        <Rect x={0} y={0} width={496} height={124} rx={62} fill={ink} />
        <Rect x={0} y={186} width={320} height={124} rx={62} fill={ink} />
        <Circle cx={62} cy={434} r={62} fill={green} />
      </Svg>
      <Text className="text-[26px] font-bold tracking-[-0.8px] text-neutral-950 dark:text-white">planr.</Text>
    </View>
  );
}
