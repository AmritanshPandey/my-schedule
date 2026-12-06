import { useState } from 'react';
import { View } from 'react-native';
import { IconArrowRight, IconCalendar, IconChevronDown } from '@tabler/icons-react-native';
import { DAYS, DAY_FULL_LABELS, dayKeyOfISO, type DayKey } from '@planr/core/lib/scheduleConstants';
import { uid } from '@planr/core/lib/id';
import { everyFromValue, everyOptions, everyValue, monthDayLabel, scheduleSummary, type DayGroup, type DraftSchedule, type ScheduleMode, type TaskDraft } from '@planr/core/lib/taskDraft/index';
import AddRowButton from '../../ui/AddRowButton';
import Button from '../../ui/Button';
import DateInput from '../../ui/DateInput';
import { Icon } from '../../ui/Icon';
import Select from '../../ui/Select';
import SegmentedControl from '../../ui/SegmentedControl';
import { Text } from '../../ui/Text';
import Toggle from '../../ui/Toggle';
import WeekdayPicker from '../../ui/WeekdayPicker';
import AllDayRow from './AllDayRow';
import DayGroupCard from './DayGroupCard';
import EndRepeat from './EndRepeat';
import TimeSlots, { type SlotEnv } from './TimeSlots';
import type { FreeSlotsFor } from './TimeSlotEditor';
import { PageLabel, SectionRule, SheetPage } from './SheetPager';
import { nextDateOn } from './slots';

const MODE_OPTIONS = [
  { value: 'once', label: 'Once' },
  { value: 'repeat', label: 'Repeat' },
  { value: 'range', label: 'Range' },
  { value: 'custom', label: 'Custom' },
] as const satisfies readonly { value: ScheduleMode; label: string }[];

export interface DayAllocationEnv {
  todayISO: string;
  /** Free windows on a date, or undefined when there's no schedule to read. */
  freeSlotsOn: (dateISO: string) => FreeSlotsFor | undefined;
  /** A length set by the category's fields. */
  defaultMinutes?: number;
}

const cloneSchedule = (s: DraftSchedule): DraftSchedule => ({
  ...s,
  days: [...s.days],
  every: { ...s.every },
  end: { ...s.end },
  slots: s.slots.map((x) => ({ ...x })),
  groups: s.groups.map((g) => ({ ...g, days: [...g.days], slots: g.slots.map((x) => ({ ...x })) })),
});

/** Weekdays of a schedule, whatever its mode. */
const daysOf = (s: DraftSchedule): DayKey[] => (s.mode === 'custom' ? DAYS.filter((d) => s.groups.some((g) => g.days.includes(d))) : s.days);

/** Switching modes keeps what carries over: the days, the times, and the window's start. */
export function switchMode(s: DraftSchedule, mode: ScheduleMode): DraftSchedule {
  if (mode === s.mode) return s;
  const next = cloneSchedule(s);
  next.mode = mode;
  if (s.mode === 'custom') {
    next.days = daysOf(s).length > 0 ? daysOf(s) : [dayKeyOfISO(s.dateISO)];
    next.slots = s.groups[0]?.slots.map((x) => ({ ...x })) ?? [];
    next.allDay = s.groups[0]?.allDay ?? false;
    next.groups = [];
    // Custom's window starts at startISO; the other modes keep it in dateISO.
    if (s.startISO) next.dateISO = s.startISO;
  }
  if (mode === 'once') next.days = [dayKeyOfISO(next.dateISO)];
  if (mode === 'custom') {
    // Per-weekday groups don't combine with a day or month rule.
    if (next.every.unit !== 'week') next.every = { unit: 'week', interval: 1 };
    next.groups = [{ id: uid(), days: next.days.length > 0 ? [...next.days] : [dayKeyOfISO(next.dateISO)], allDay: next.allDay, slots: next.slots.map((x) => ({ ...x })) }];
    next.startISO = s.mode === 'range' ? s.dateISO : s.startISO;
  }
  return next;
}

interface DayAllocationPageProps {
  draft: TaskDraft;
  env: DayAllocationEnv;
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
}

/** Day allocation: Once / Repeat / Range / Custom, on a local copy until Save. */
export default function DayAllocationPage({ draft, env, onCommit, onBack }: DayAllocationPageProps) {
  const [s, setS] = useState<DraftSchedule>(() => cloneSchedule(draft.schedule));
  const patch = (p: Partial<DraftSchedule>) => setS((prev) => ({ ...prev, ...p }));

  const later = (iso: string) => (iso > env.todayISO ? iso : env.todayISO);
  function envOn(dateISO: string): SlotEnv {
    return {
      freeLabel: dateISO === env.todayISO ? 'Free today' : `Free ${DAY_FULL_LABELS[dayKeyOfISO(dateISO)]}`,
      freeSlots: env.freeSlotsOn(dateISO),
      defaultMinutes: env.defaultMinutes,
    };
  }

  const summary = scheduleSummary({ ...draft, schedule: s });
  const slotsBlock = (dateISO: string) => (
    <>
      <AllDayRow on={s.allDay} onChange={(allDay) => patch({ allDay })} />
      {!s.allDay ? <TimeSlots slots={s.slots} onChange={(slots) => patch({ slots })} env={envOn(dateISO)} /> : null}
    </>
  );

  function updateGroup(id: string, group: DayGroup) {
    patch({ groups: s.groups.map((g) => (g.id === id ? group : g)) });
  }
  function addGroup(from?: DayGroup) {
    const group: DayGroup = { id: uid(), days: [], allDay: from?.allDay ?? false, slots: from?.slots.map((x) => ({ ...x })) ?? [] };
    if (!from) return patch({ groups: [...s.groups, group] });
    const i = s.groups.findIndex((g) => g.id === from.id);
    patch({ groups: [...s.groups.slice(0, i + 1), group, ...s.groups.slice(i + 1)] });
  }

  return (
    <SheetPage
      title="Day allocation"
      leading="back"
      onLeading={onBack}
      footer={
        <Button testID="page-save" size="lg" fullWidth onPress={() => onCommit({ ...draft, schedule: { ...s, touched: true } })}>
          Save
        </Button>
      }
    >
      <SegmentedControl ariaLabel="How often" options={MODE_OPTIONS} value={s.mode} onChange={(mode) => setS((prev) => switchMode(prev, mode))} />

      {s.mode === 'once' ? (
        <>
          <View>
            <PageLabel>Date</PageLabel>
            <DateInput ariaLabel="Date" value={s.dateISO} onChange={(v) => v && patch({ dateISO: v, days: [dayKeyOfISO(v)] })} />
          </View>
          <SectionRule />
          {slotsBlock(s.dateISO)}
        </>
      ) : null}

      {s.mode === 'repeat' ? (
        <>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="text-[15px] font-semibold text-neutral-900 dark:text-white">Repeat every</Text>
            <View className="w-40">
              <Select
                label="Repeat every"
                value={everyValue(s.every)}
                options={everyOptions(s.every)}
                onChange={(v) => patch({ every: everyFromValue(v) })}
                icon={IconChevronDown}
                className="h-11 pl-4"
              />
            </View>
          </View>
          {s.every.unit === 'week' ? <WeekdayPicker selected={s.days} onChange={(days) => patch({ days })} /> : null}
          <View>
            <PageLabel>Starts</PageLabel>
            {/* A new start re-anchors an every-N rule on it, and sets a month's day. */}
            <DateInput ariaLabel="Starts" value={s.dateISO} onChange={(v) => v && patch({ dateISO: v, anchorISO: undefined })} />
            {s.every.unit === 'month' ? <Text className="mt-1.5 text-[13px] text-neutral-600 dark:text-neutral-400">{monthDayLabel(s.dateISO)}</Text> : null}
          </View>
          <SectionRule />
          {slotsBlock(s.every.unit === 'week' ? nextDateOn(s.days, later(s.dateISO)) : later(s.dateISO))}
          <EndRepeat value={s.end} startISO={s.dateISO} onChange={(end) => patch({ end })} />
        </>
      ) : null}

      {s.mode === 'range' ? (
        <>
          <View>
            <PageLabel>Date range</PageLabel>
            <View accessibilityRole="none" className="flex-row items-center gap-2">
              <View className="min-w-0 flex-1">
                <DateInput compact ariaLabel="Range start" value={s.dateISO} max={s.untilISO} onChange={(v) => v && patch({ dateISO: v, anchorISO: undefined })} />
              </View>
              <Icon icon={IconArrowRight} size={18} strokeWidth={2} className="text-neutral-700 dark:text-neutral-300" />
              <View className="min-w-0 flex-1">
                <DateInput compact ariaLabel="Range end" value={s.untilISO ?? ''} min={s.dateISO} onChange={(v) => patch({ untilISO: v || undefined })} placeholder="End date" />
              </View>
            </View>
          </View>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="text-[15px] font-semibold text-neutral-900 dark:text-white">Repeat within range</Text>
            <Toggle on={s.rangeWeekdaysOn} onChange={(on) => patch({ rangeWeekdaysOn: on })} label="Repeat within range" />
          </View>
          {s.rangeWeekdaysOn ? <WeekdayPicker selected={s.days} onChange={(days) => patch({ days })} /> : null}
          <SectionRule />
          {slotsBlock(nextDateOn(s.rangeWeekdaysOn ? s.days : [...DAYS], later(s.dateISO)))}
        </>
      ) : null}

      {s.mode === 'custom' ? (
        <>
          <View>
            <Text className="text-[15px] font-semibold text-neutral-900 dark:text-white">Custom schedule</Text>
            <Text className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">Create day groups, each with its own time slots.</Text>
          </View>
          {s.groups.map((g) => (
            <DayGroupCard
              key={g.id}
              group={g}
              takenDays={s.groups.filter((o) => o.id !== g.id).flatMap((o) => o.days)}
              slotEnv={envOn(nextDateOn(g.days, env.todayISO))}
              onChange={(next) => updateGroup(g.id, next)}
              onDuplicate={() => addGroup(g)}
              onDelete={s.groups.length > 1 ? () => patch({ groups: s.groups.filter((o) => o.id !== g.id) }) : undefined}
            />
          ))}
          <AddRowButton label="Add group" onClick={() => addGroup()} />
        </>
      ) : null}

      <SectionRule />
      <View className="flex-row items-center gap-3.5 rounded-2xl border border-neutral-200/70 bg-white px-4 py-3.5 dark:border-white/[0.07] dark:bg-white/[0.04]">
        <Icon icon={IconCalendar} size={26} strokeWidth={1.75} className="text-neutral-900 dark:text-white" />
        <View accessibilityLiveRegion="polite" className="min-w-0 flex-1">
          <Text className="text-[15px] font-semibold text-neutral-900 dark:text-white">{summary.title}</Text>
          <Text className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">{summary.line}</Text>
        </View>
      </View>
    </SheetPage>
  );
}
