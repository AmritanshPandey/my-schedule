import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconClock, IconPlus, IconX } from '@tabler/icons-react-native';
import { parseTimeToMinutes } from '@planr/core/lib/timeUtils';
import type { DraftSlot } from '@planr/core/lib/taskDraft/index';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/Text';
import TimeSlotEditor, { type FreeSlotsFor } from './TimeSlotEditor';
import { lengthLabel, slotMinutes, slotRange } from './slots';
import { PageLabel } from './SheetPager';

export interface SlotEnv {
  freeLabel: string;
  freeSlots?: FreeSlotsFor;
  defaultMinutes?: number;
}

const byStart = (a: DraftSlot, b: DraftSlot) => (parseTimeToMinutes(a.startTime) ?? 0) - (parseTimeToMinutes(b.startTime) ?? 0);

/** "Time slots": each slot as a removable row (tap to edit), then the dashed "+ Add new time slot". */
export default function TimeSlots({ slots, onChange, env }: { slots: DraftSlot[]; onChange: (slots: DraftSlot[]) => void; env: SlotEnv }) {
  const [editing, setEditing] = useState<number | 'new' | null>(null);

  function save(slot: DraftSlot) {
    const next = editing === 'new' || editing === null ? [...slots, slot] : slots.map((s, i) => (i === editing ? slot : s));
    onChange([...next].sort(byStart));
    setEditing(null);
  }

  return (
    <View>
      <PageLabel>Time slots</PageLabel>
      <View className="gap-2.5">
        {slots.map((slot, i) => {
          const minutes = slotMinutes(slot);
          return (
            <View key={`${slot.startTime}-${slot.endTime}-${i}`} className="h-11 flex-row items-center rounded-full border border-neutral-200 bg-white dark:border-white/10 dark:bg-white/[0.04]">
              <Pressable
                accessibilityRole="button"
                onPress={() => setEditing(i)}
                disabled={editing !== null}
                accessibilityLabel={`Edit time slot ${slotRange(slot)}`}
                className="h-full min-w-0 flex-1 flex-row items-center gap-2.5 rounded-full px-4"
              >
                <Icon icon={IconClock} size={18} strokeWidth={2} className="text-neutral-800 dark:text-neutral-100" />
                <Text numberOfLines={1} className="shrink text-[14px] font-semibold tabular-nums text-neutral-800 dark:text-neutral-100">
                  {slotRange(slot)}
                </Text>
                {minutes !== null ? <Text className="shrink-0 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">({lengthLabel(minutes)})</Text> : null}
              </Pressable>
              {/* Hidden while the editor is open: it holds a slot's index. */}
              {editing === null ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onChange(slots.filter((_, j) => j !== i))}
                  accessibilityLabel={`Remove time slot ${slotRange(slot)}`}
                  className="h-11 w-11 shrink-0 items-center justify-center rounded-full"
                >
                  <Icon icon={IconX} size={18} strokeWidth={2} className="text-neutral-700 dark:text-neutral-300" />
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </View>

      {editing !== null ? (
        <View className="mt-3">
          <TimeSlotEditor
            key={String(editing)}
            initial={editing === 'new' ? undefined : slots[editing]}
            defaultMinutes={env.defaultMinutes}
            freeLabel={env.freeLabel}
            freeSlots={env.freeSlots}
            onCancel={() => setEditing(null)}
            onSave={save}
          />
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add new time slot"
          onPress={() => setEditing('new')}
          className={`h-12 w-full flex-row items-center justify-center gap-2 rounded-full border border-dashed border-neutral-300 active:bg-black/[0.03] dark:border-white/20 dark:active:bg-white/[0.04] ${slots.length > 0 ? 'mt-2.5' : ''}`}
        >
          <Icon icon={IconPlus} size={18} strokeWidth={2.25} className="text-neutral-800 dark:text-neutral-100" />
          <Text className="text-[14px] font-semibold text-neutral-800 dark:text-neutral-100">Add new time slot</Text>
        </Pressable>
      )}
    </View>
  );
}
