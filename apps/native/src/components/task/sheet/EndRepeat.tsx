import { Pressable, View } from 'react-native';
import { IconMinus, IconPlus } from '@tabler/icons-react-native';
import type { RepeatEnd } from '@planr/core/lib/taskDraft/index';
import DateInput from '../../ui/DateInput';
import { Icon } from '../../ui/Icon';
import IconButton, { ICON_BUTTON_TONE } from '../../ui/IconButton';
import { Text } from '../../ui/Text';
import { PageLabel } from './SheetPager';

const KINDS = [
  { kind: 'never', label: 'Never' },
  { kind: 'on', label: 'On date' },
  { kind: 'after', label: 'After' },
] as const;

/** "End repeat": Never / On date (a date row) / After (a count stepper). */
export default function EndRepeat({ value, startISO, onChange }: { value: RepeatEnd; startISO: string; onChange: (end: RepeatEnd) => void }) {
  function pick(kind: RepeatEnd['kind']) {
    if (kind === value.kind) return;
    if (kind === 'never') onChange({ kind: 'never' });
    else if (kind === 'on') onChange({ kind: 'on', dateISO: startISO });
    else onChange({ kind: 'after', count: 4 });
  }

  return (
    <View>
      <PageLabel>End repeat</PageLabel>
      <View accessibilityRole="radiogroup" accessibilityLabel="End repeat" className="flex-row gap-2">
        {KINDS.map(({ kind, label }) => {
          const active = value.kind === kind;
          return (
            <Pressable
              key={kind}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              onPress={() => pick(kind)}
              className={`h-11 flex-1 items-center justify-center rounded-full border ${
                active ? 'border-neutral-900 bg-neutral-900 dark:border-white dark:bg-white' : 'border-neutral-200 bg-white dark:border-white/10 dark:bg-white/[0.04]'
              }`}
            >
              <Text className={`text-[14px] font-semibold ${active ? 'text-white dark:text-neutral-900' : 'text-neutral-700 dark:text-neutral-200'}`}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
      {value.kind === 'on' ? (
        <View className="mt-3">
          <DateInput ariaLabel="End repeat on" value={value.dateISO} min={startISO} onChange={(v) => v && onChange({ kind: 'on', dateISO: v })} />
        </View>
      ) : null}
      {value.kind === 'after' ? (
        <View className="mt-3 flex-row items-center gap-3">
          <IconButton label="Fewer times" size="lg" onPress={() => onChange({ kind: 'after', count: Math.max(1, value.count - 1) })} disabled={value.count <= 1}>
            <Icon icon={IconMinus} size={18} strokeWidth={2.5} className={ICON_BUTTON_TONE.secondary} />
          </IconButton>
          <Text accessibilityLiveRegion="polite" className="min-w-[88px] text-center text-[15px] font-semibold tabular-nums text-neutral-900 dark:text-white">
            {value.count} {value.count === 1 ? 'time' : 'times'}
          </Text>
          <IconButton label="More times" size="lg" onPress={() => onChange({ kind: 'after', count: Math.min(365, value.count + 1) })}>
            <Icon icon={IconPlus} size={18} strokeWidth={2.5} className={ICON_BUTTON_TONE.secondary} />
          </IconButton>
        </View>
      ) : null}
    </View>
  );
}
