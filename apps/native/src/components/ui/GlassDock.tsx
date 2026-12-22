import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import { useColorScheme } from 'nativewind';
import { Glass, GlassGroup } from './Glass';
import { Icon, type TablerIcon } from './Icon';
import { Text } from './Text';

/**
 * The bottom action dock of a full-screen page (task detail, focus): controls
 * float over the content the way iOS 26 toolbars do, with the content fading
 * out beneath them instead of stopping at a hairline bar. Absolutely placed:
 * the page's scroll pads its bottom by the height `onHeight` reports.
 */
export function GlassDock({
  children,
  above,
  onHeight,
  page,
}: {
  children: ReactNode;
  /** Something that rides above the controls (a rest timer). */
  above?: ReactNode;
  onHeight?: (height: number) => void;
  /** The page colour the content fades into, per scheme. */
  page?: { light: string; dark: string };
}) {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const bg = colorScheme === 'dark' ? page?.dark ?? '#0A0A0A' : page?.light ?? '#FFFFFF';
  return (
    <View
      pointerEvents="box-none"
      className="absolute inset-x-0 bottom-0"
      style={{ paddingBottom: Math.max(12, insets.bottom) }}
      onLayout={(e) => onHeight?.(e.nativeEvent.layout.height)}
    >
      <LinearGradient
        pointerEvents="none"
        colors={[`${bg}00`, `${bg}E6`, bg]}
        locations={[0, 0.35, 1]}
        style={{ position: 'absolute', left: 0, right: 0, top: -24, bottom: 0 }}
      />
      {above}
      <View className="flex-row items-center gap-3 px-4">{children}</View>
    </View>
  );
}

/** Secondary controls in one glass capsule, like a system toolbar: one glass layer, not one per button. */
export function DockCapsule({ children }: { children: ReactNode }) {
  return (
    <GlassGroup>
      <Glass className="flex-row items-center rounded-full p-1">{children}</Glass>
    </GlassGroup>
  );
}

/** A control inside a DockCapsule: a 44pt circle that washes on press, as in DetailHeader. */
export function DockButton({ label, disabled, onPress, children }: { label: string; disabled?: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`h-11 w-11 items-center justify-center rounded-full active:bg-black/[0.06] dark:active:bg-white/[0.1] ${disabled ? 'opacity-30' : ''}`}
    >
      {children}
    </Pressable>
  );
}

/** A labelled glass pill — the dock's main action when it isn't completing work (Undo done). */
/** `compact` is the second action beside a wide main button: only as wide as its label. */
export function DockPill({ label, icon, compact = false, onPress }: { label: string; icon?: TablerIcon; compact?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className={`${compact ? 'shrink-0' : 'min-w-0 flex-1'} active:scale-[0.97]`}>
      <Glass interactive className="h-[52px] flex-row items-center justify-center gap-1.5 rounded-full px-5">
        {icon ? <Icon icon={icon} size={18} strokeWidth={2.4} className="text-neutral-900 dark:text-white" /> : null}
        <Text className="text-[17px] font-semibold text-neutral-900 dark:text-white">{label}</Text>
      </Glass>
    </Pressable>
  );
}
