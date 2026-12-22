import { View } from 'react-native';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCircleCheck,
  IconCircleDashed,
  IconCircleDot,
  IconPlayerPause,
} from '@tabler/icons-react-native';
import { HEALTH_LABEL } from '@planr/core/lib/health';
import type { GoalHealth } from '@planr/core/lib/goalProgress';
import { Icon, type TablerIcon } from './Icon';
import { Text } from './Text';

/**
 * Native port of components/ui/HealthBadge.tsx — the one health badge, shared
 * by plans, milestones and goals so they all read the same words.
 * Each web className is split into its fill and its text color.
 */
export const HEALTH_BADGE: Record<GoalHealth, { Icon: TablerIcon; label: string; box: string; text: string }> = {
  done: { Icon: IconCircleCheck, label: HEALTH_LABEL.done, box: 'bg-neutral-100 dark:bg-white/[0.06]', text: 'text-neutral-600 dark:text-neutral-400' },
  not_started: { Icon: IconCircleDashed, label: HEALTH_LABEL.not_started, box: 'bg-neutral-100 dark:bg-white/[0.06]', text: 'text-neutral-600 dark:text-neutral-400' },
  no_plans: { Icon: IconCircleDashed, label: 'Not set up', box: 'bg-neutral-100 dark:bg-white/[0.06]', text: 'text-neutral-600 dark:text-neutral-400' },
  paused: { Icon: IconPlayerPause, label: 'Paused', box: 'bg-neutral-100 dark:bg-white/[0.06]', text: 'text-neutral-600 dark:text-neutral-400' },
  too_early: { Icon: IconCircleDot, label: HEALTH_LABEL.too_early, box: 'bg-neutral-100 dark:bg-white/[0.06]', text: 'text-neutral-600 dark:text-neutral-400' },
  on_pace: { Icon: IconCircleCheck, label: HEALTH_LABEL.on_pace, box: 'bg-green-50 dark:bg-green-500/10', text: 'text-green-700 dark:text-green-400' },
  behind: { Icon: IconAlertTriangle, label: HEALTH_LABEL.behind, box: 'bg-amber-50 dark:bg-amber-500/10', text: 'text-amber-700 dark:text-amber-400' },
  off_track: { Icon: IconAlertCircle, label: HEALTH_LABEL.off_track, box: 'bg-rose-50 dark:bg-rose-500/10', text: 'text-rose-700 dark:text-rose-400' },
};

/** The fill colour a progress bar should use for a given health. */
export const HEALTH_FILL: Record<GoalHealth, string> = {
  done: 'bg-neutral-400 dark:bg-neutral-500',
  not_started: 'bg-neutral-300 dark:bg-neutral-600',
  no_plans: 'bg-neutral-300 dark:bg-neutral-600',
  paused: 'bg-neutral-300 dark:bg-neutral-600',
  too_early: 'bg-neutral-400 dark:bg-neutral-500',
  on_pace: 'bg-emerald-500',
  behind: 'bg-amber-500',
  off_track: 'bg-rose-500',
};

export default function HealthBadge({ health, size = 'sm' }: { health: GoalHealth; size?: 'sm' | 'md' }) {
  const cfg = HEALTH_BADGE[health];
  // No accessibilityLabel: the text is the name, and a row that holds the badge
  // would read both.
  return (
    <View
      className={`shrink-0 flex-row items-center gap-1 self-start rounded-full ${cfg.box} ${size === 'md' ? 'px-2.5 py-1' : 'px-2 py-0.5'}`}
    >
      <Icon icon={cfg.Icon} size={size === 'md' ? 14 : 12} strokeWidth={2.2} className={`shrink-0 ${cfg.text}`} />
      <Text className={`font-bold ${cfg.text} ${size === 'md' ? 'text-[13px]' : 'text-[13px]'}`}>{cfg.label}</Text>
    </View>
  );
}
