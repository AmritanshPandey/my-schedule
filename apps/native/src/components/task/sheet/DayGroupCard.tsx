import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconCalendar, IconCopy, IconDotsVertical, IconTrash } from '@tabler/icons-react-native';
import { DAY_FULL_LABELS, type DayKey } from '@planr/core/lib/scheduleConstants';
import type { DayGroup } from '@planr/core/lib/taskDraft/index';
import { haptic } from '../../../lib/haptics';
import IconButton, { ICON_BUTTON_TONE } from '../../ui/IconButton';
import { Icon } from '../../ui/Icon';
import { Text } from '../../ui/Text';
import WeekdayPicker from '../../ui/WeekdayPicker';
import AllDayRow from './AllDayRow';
import TimeSlots, { type SlotEnv } from './TimeSlots';
import { inWeekOrder, slotRange } from './slots';

function groupTitle(g: DayGroup): string {
  const days = inWeekOrder(g.days).map((d) => DAY_FULL_LABELS[d].slice(0, 3)).join(', ') || 'No days yet';
  const times = g.allDay ? 'Any time' : g.slots.length === 1 ? slotRange(g.slots[0]) : g.slots.length === 0 ? 'No time yet' : `${g.slots.length} time slots`;
  return `${days} · ${times}`;
}

interface DayGroupCardProps {
  group: DayGroup;
  /** Weekdays already in another group. */
  takenDays: DayKey[];
  slotEnv: SlotEnv;
  onChange: (group: DayGroup) => void;
  onDuplicate: () => void;
  onDelete?: () => void;
}

/** One Custom group: its weekdays and its own time slots, with a ⋮ menu (duplicate, delete). */
export default function DayGroupCard({ group, takenDays, slotEnv, onChange, onDuplicate, onDelete }: DayGroupCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <View accessibilityLabel={groupTitle(group)} className="gap-4 rounded-2xl border border-neutral-200/70 bg-white p-4 dark:border-white/[0.07] dark:bg-white/[0.04]">
      <View className="flex-row items-center gap-2.5">
        <Icon icon={IconCalendar} size={20} strokeWidth={2} className="text-neutral-800 dark:text-neutral-200" />
        <Text numberOfLines={1} className="min-w-0 flex-1 text-[16px] font-semibold tabular-nums text-neutral-900 dark:text-white">
          {groupTitle(group)}
        </Text>
        <IconButton label="Group options" variant="ghost" size="lg" accessibilityState={{ expanded: menuOpen }} onPress={() => setMenuOpen((v) => !v)}>
          <Icon icon={IconDotsVertical} size={20} strokeWidth={2} className={ICON_BUTTON_TONE.ghost} />
        </IconButton>
      </View>
      {menuOpen ? (
        <View className="flex-row gap-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Duplicate group"
            onPress={() => {
              haptic('light');
              setMenuOpen(false);
              onDuplicate();
            }}
            className="h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-black/[0.05] dark:bg-white/[0.08]"
          >
            <Icon icon={IconCopy} size={17} strokeWidth={2} className="text-neutral-800 dark:text-neutral-100" />
            <Text className="text-[14px] font-semibold text-neutral-800 dark:text-neutral-100">Duplicate</Text>
          </Pressable>
          {onDelete ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Delete group"
              onPress={() => {
                haptic('light');
                setMenuOpen(false);
                onDelete();
              }}
              className="h-11 flex-1 flex-row items-center justify-center gap-2 rounded-full bg-[#E11D48]/10 dark:bg-[#E11D48]/[0.14]"
            >
              <Icon icon={IconTrash} size={17} strokeWidth={2} className="text-rose-700 dark:text-rose-300" />
              <Text className="text-[14px] font-semibold text-rose-700 dark:text-rose-300">Delete</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <WeekdayPicker selected={group.days} onChange={(days) => onChange({ ...group, days })} allowEmpty disabledDays={takenDays} />

      <View className="h-px bg-neutral-200 dark:bg-white/[0.08]" />

      <AllDayRow on={group.allDay} onChange={(allDay) => onChange({ ...group, allDay })} />
      {!group.allDay ? <TimeSlots slots={group.slots} onChange={(slots) => onChange({ ...group, slots })} env={slotEnv} /> : null}
    </View>
  );
}
