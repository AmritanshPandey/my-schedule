import type { ComponentRef, ReactNode, Ref } from 'react';
import { View } from 'react-native';
import Button, { BUTTON_TEXT } from './Button';
import { DockButton, DockCapsule } from './GlassDock';
import { Icon, type TablerIcon } from './Icon';

/**
 * The one bottom action row for every sheet and page — DESIGN.md §5 Buttons.
 * The main action is a full-width 52pt pill (`Button size="xl"`); quieter
 * actions (copy, delete, focus, more) sit beside it as icons in one glass
 * capsule, the way an iOS toolbar groups them, never as their own filled
 * circles. A destructive one is tinted red inside the capsule.
 *
 * Use it as a BottomSheet's `footer` or inside a page's GlassDock.
 */
export interface BarAction {
  label: string;
  icon: TablerIcon;
  onPress: () => void;
  destructive?: boolean;
  disabled?: boolean;
  /** A ref to the action's wrapper, for returning screen-reader focus to it. */
  ref?: Ref<ComponentRef<typeof View>>;
}

interface ActionBarProps {
  /** The main action. Omit for a bar of icon actions only. */
  primary?: {
    label: string;
    onPress: () => void;
    /** 'cta' (green) only for completing work: Done, Save run. */
    variant?: 'primary' | 'cta';
    icon?: TablerIcon;
    disabled?: boolean;
    /**
     * Looks disabled but still takes the tap (a save that takes you to what's
     * missing). Reported to screen readers as disabled.
     */
    unready?: boolean;
    loading?: boolean;
    testID?: string;
  };
  /** Custom main control in place of `primary` (Undo done, a read-only notice). */
  main?: ReactNode;
  actions?: (BarAction | false | null | undefined)[];
  /** A line under the row (an export status). */
  note?: ReactNode;
}

export default function ActionBar({ primary, main, actions = [], note }: ActionBarProps) {
  const shown = actions.filter((a): a is BarAction => !!a);
  const variant = primary?.variant ?? 'primary';
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-3">
        {main ??
          (primary ? (
            <Button
              testID={primary.testID}
              variant={variant}
              size="xl"
              className={`min-w-0 flex-1 ${primary.unready ? 'opacity-40' : ''}`}
              disabled={primary.disabled}
              loading={primary.loading}
              // Set in full: a spread `undefined` would drop Button's own state.
              accessibilityState={{ disabled: !!(primary.disabled || primary.unready), busy: !!primary.loading }}
              onPress={primary.onPress}
              icon={primary.icon ? <Icon icon={primary.icon} size={18} strokeWidth={2.5} className={BUTTON_TEXT[variant]} /> : undefined}
            >
              {primary.label}
            </Button>
          ) : null)}
        {shown.length ? (
          <DockCapsule>
            {shown.map((a) => (
              <View key={a.label} ref={a.ref}>
                <DockButton label={a.label} disabled={a.disabled} onPress={a.onPress}>
                  <Icon
                    icon={a.icon}
                    size={21}
                    strokeWidth={2}
                    className={a.destructive ? 'text-[#E11D48] dark:text-[#FB7185]' : 'text-neutral-900 dark:text-white'}
                  />
                </DockButton>
              </View>
            ))}
          </DockCapsule>
        ) : null}
      </View>
      {note}
    </View>
  );
}
