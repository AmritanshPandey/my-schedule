import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { IconClock } from '@tabler/icons-react-native';
import { displayToInputTime, formatDisplayTime, minutesToInputTime, parseTimeToMinutes } from '@planr/core/lib/timeUtils';
import type { DraftSlot } from '@planr/core/lib/taskDraft/index';
import Button from '../../ui/Button';
import { ChoiceChip } from '../../ui/FormChips';
import { Icon } from '../../ui/Icon';
import { FORM_INPUT_CLASS } from '../../ui/Input';
import TimeInput from '../../ui/TimeInput';
import { Text, TextInput } from '../../ui/Text';
import { lengthLabel, slotFrom, slotMinutes, slotRange } from './slots';

const DURATIONS = [15, 30, 45, 60] as const;

/** Free windows on the day a slot is for, sized to a length (findAvailableSlots + suggestSlots). */
export type FreeSlotsFor = (minutes: number) => { startMinutes: number; endMinutes: number }[];

interface TimeSlotEditorProps {
  /** Editing an existing slot; absent for a new one. */
  initial?: DraftSlot;
  /** A length set by the category's fields (detailsDurationMinutes). */
  defaultMinutes?: number;
  /** "Free today" / "Free Tuesday". */
  freeLabel: string;
  freeSlots?: FreeSlotsFor;
  onCancel?: () => void;
  onSave: (slot: DraftSlot) => void;
  /** Applies every change at once, with no title, preview or buttons: the When row shows the time itself. */
  live?: boolean;
}

/** A label above a wrapping row of choice chips (the editor sits in a card, so it can't bleed to the sheet's edge). */
function Chips({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text className="mb-2 text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">{label}</Text>
      <View className="flex-row flex-wrap gap-2">{children}</View>
    </View>
  );
}

/** The inline "New time slot" panel: a length, a start, a preview, Cancel / Save. */
export default function TimeSlotEditor({ initial, defaultMinutes, freeLabel, freeSlots, onCancel, onSave, live }: TimeSlotEditorProps) {
  const initialMinutes = (initial && slotMinutes(initial)) || defaultMinutes || 30;
  const [minutes, setMinutes] = useState(initialMinutes);
  const [custom, setCustom] = useState(!DURATIONS.includes(initialMinutes as (typeof DURATIONS)[number]));
  const [start, setStart] = useState(initial ? displayToInputTime(initial.startTime) : '');

  const slotOf = (startValue: string, length: number) => {
    const at = parseTimeToMinutes(startValue);
    return at !== null && length > 0 ? slotFrom(at, length) : null;
  };
  const preview = slotOf(start, minutes);
  function change(nextStart: string, nextMinutes: number) {
    setStart(nextStart);
    setMinutes(nextMinutes);
    const slot = live ? slotOf(nextStart, nextMinutes) : null;
    if (slot) onSave(slot);
  }
  const free = freeSlots?.(minutes) ?? [];

  return (
    <View accessibilityLabel={initial ? 'Edit time slot' : 'New time slot'} className={live ? 'gap-4' : 'gap-4 border-t border-dashed border-neutral-300 pt-4 dark:border-white/15'}>
      {live ? null : (
        <Text accessibilityRole="header" className="text-[16px] font-semibold text-neutral-900 dark:text-white">
          {initial ? 'Edit time slot' : 'New time slot'}
        </Text>
      )}

      <Chips label="Duration">
        {DURATIONS.map((m) => (
          <ChoiceChip
            key={m}
            active={!custom && minutes === m}
            label={m === 60 ? '1h' : `${m}m`}
            accessibilityLabel={`${lengthLabel(m)} long`}
            onPress={() => {
              setCustom(false);
              change(start, m);
            }}
          />
        ))}
        <ChoiceChip active={custom} label="Custom" onPress={() => setCustom(true)} />
      </Chips>
      {custom ? (
        <View className="flex-row items-center gap-2">
          <Text className="text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">Minutes</Text>
          <TextInput
            accessibilityLabel="Custom minutes"
            keyboardType="number-pad"
            value={minutes ? String(minutes) : ''}
            onChangeText={(v) => change(start, Math.max(0, Math.min(1440, Math.round(Number(v.replace(/\D/g, '')) || 0))))}
            className={`${FORM_INPUT_CLASS} !w-28`}
          />
        </View>
      ) : null}

      {free.length > 0 ? (
        <Chips label={freeLabel}>
          {free.map((g) => {
            const value = minutesToInputTime(g.startMinutes);
            const label = `${formatDisplayTime(value)} – ${formatDisplayTime(minutesToInputTime(g.endMinutes % 1440))}`;
            return <ChoiceChip key={g.startMinutes} active={start === value} label={label} onPress={() => change(value, minutes)} />;
          })}
        </Chips>
      ) : null}

      <View className="gap-2">
        <Text className="text-[16px] font-semibold text-neutral-900 dark:text-white">Start at</Text>
        <TimeInput value={start} onChange={(v) => change(v, minutes)} ariaLabel="Start at" />
      </View>

      {preview && !live ? (
        <View accessibilityLiveRegion="polite" className="h-11 flex-row items-center gap-2.5 rounded-full border border-neutral-200 px-4 dark:border-white/10">
          <Icon icon={IconClock} size={18} strokeWidth={2} className="text-neutral-800 dark:text-neutral-100" />
          <Text className="text-[14px] font-semibold tabular-nums text-neutral-800 dark:text-neutral-100">
            {slotRange(preview)} <Text className="font-medium text-neutral-600 dark:text-neutral-400">({lengthLabel(minutes)})</Text>
          </Text>
        </View>
      ) : null}

      {live ? null : <View className="flex-row gap-3">
        <Button variant="secondary" className="flex-1" onPress={onCancel}>
          Cancel
        </Button>
        <Button testID="slot-save" className="flex-1" onPress={() => preview && onSave(preview)} disabled={!preview}>
          Save
        </Button>
      </View>}
    </View>
  );
}
