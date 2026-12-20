import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconSquare, IconSquareCheckFilled } from '@tabler/icons-react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { addDaysToISO, formatDateShort } from '@planr/core/lib/dateUtils';
import { STRETCH_RATIO } from '@planr/core/lib/capacityModel';
import { formatDuration } from '@planr/core/lib/intelligence/patterns';
import { minutesToInputTime, parseTimeToMinutes, toScheduleDayMinutes } from '@planr/core/lib/timeUtils';
import { revertChange } from '@planr/core/lib/revertChange';
import { GROUP_TITLE, acceptWeek, applyWeek, dayMinutes, draftWeek, placementClash, sayPlacement, shortDay, weekIsFine, type LeftOver, type Placement, type WeekChange, type WeekGroup } from '@planr/core/lib/weekDraft';
import { haptic } from '../lib/haptics';
import ActionBar from './ui/ActionBar';
import BottomSheet from './ui/BottomSheet';
import SheetHeader from './ui/SheetHeader';
import TimeInput from './ui/TimeInput';
import { Icon } from './ui/Icon';
import { CARD } from './ui/surfaces';
import { Text } from './ui/Text';

type Toast = { message: string; actionLabel?: string; onAction?: () => void };
const LABEL = 'mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400';
const GROUPS: WeekGroup[] = ['left_over', 'lighter', 'better_times', 'pause'];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const spell = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' });

/** The week, drafted (lib/weekDraft.ts): untick what you don't want, then use it. Nothing changes before that. */
export default function WeekDraftSheet({ open, onClose, schedule, setSchedule, onToast }: {
  open: boolean;
  onClose: () => void;
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  onToast: (toast: Toast) => void;
}) {
  // A fresh body each time it opens, kept while the sheet leaves.
  const [opened, setOpened] = useState(0);
  const [was, setWas] = useState(open);
  if (was !== open) {
    setWas(open);
    if (open) setOpened((n) => n + 1);
  }
  if (!opened && !open) return null;
  return <Draft key={opened} open={open} onClose={onClose} schedule={schedule} setSchedule={setSchedule} onToast={onToast} />;
}

function Draft({ open, onClose, schedule, setSchedule, onToast }: Parameters<typeof WeekDraftSheet>[0]) {
  // What's on screen stays put once the answer is in, while the sheet leaves.
  const [answered, setAnswered] = useState<Schedule | null>(null);
  const base = answered ?? schedule;
  const draft = useMemo(() => draftWeek(base), [base]);
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [places, setPlaces] = useState<Record<string, Placement>>({});
  const [editing, setEditing] = useState<string | null>(null);

  const changes = useMemo(() => draft.changes.map((c): WeekChange => (c.kind === 'place' && places[c.id] ? { ...c, ...places[c.id] } : c)), [draft, places]);
  const isOn = (c: WeekChange) => ticks[c.id] ?? c.on;
  const ticked = changes.filter(isOn);
  const days = useMemo(() => dayMinutes(applyWeek(base, ticked), draft.weekStart), [base, draft, changes, ticks]); // eslint-disable-line react-hooks/exhaustive-deps
  const before = useMemo(() => dayMinutes(base, draft.weekStart), [base, draft]);
  const now = sum(days);
  const week = draft.isNextWeek ? 'Next week' : 'This week';

  function use() {
    const after = acceptWeek(schedule, draft, ticked);
    setAnswered(schedule);
    haptic('medium');
    setSchedule((prev) => (prev === schedule ? after : acceptWeek(prev, draft, ticked)));
    onClose();
    onToast({
      message: ticked.length ? `${week} is set` : `${week} stays as it is`,
      actionLabel: 'Undo',
      onAction: () => { haptic('light'); setSchedule((prev) => revertChange(prev, schedule, after)); },
    });
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      fullHeight
      footer={<ActionBar primary={{ label: ticked.length || !changes.length ? 'Use this week' : 'Keep it as it is', onPress: use, disabled: !changes.length, testID: 'week-draft-use' }} />}
    >
      <View className="px-5 pb-6 pt-4">
        <SheetHeader eyebrow="Drafted for you" title={week} onClose={onClose} />
        <Text className="text-center text-[13px] font-medium text-neutral-600 dark:text-neutral-400">
          {`${formatDateShort(draft.weekStart)} – ${formatDateShort(addDaysToISO(draft.weekStart, 6))}`}
        </Text>

        {changes.length === 0 ? (
          <Text className="mt-6 text-[15px] font-medium leading-relaxed text-neutral-800 dark:text-neutral-200">{weekIsFine(draft)}</Text>
        ) : (
          <View className="mt-5">
            <Text className="text-[17px] font-semibold leading-snug text-neutral-950 dark:text-white">
              {`${formatDuration(draft.planned)} planned.${draft.usual !== null ? ` You usually finish ${formatDuration(draft.usual)}.` : ''}`}
            </Text>
            {now !== draft.planned && (
              <Text accessibilityLiveRegion="polite" className="mt-1 text-[15px] font-medium leading-snug text-neutral-700 dark:text-neutral-300">{`With these changes: ${formatDuration(now)}.`}</Text>
            )}
            {draft.usual !== null && now >= draft.usual * STRETCH_RATIO && changes.every(isOn) && (
              <Text className="mt-1 text-[13px] font-medium leading-snug text-neutral-600 dark:text-neutral-400">
                Still more than you usually finish. The rest is work you keep up with, or can’t tell about yet.
              </Text>
            )}
          </View>
        )}

        {GROUPS.map((group) => {
          const rows = changes.filter((c) => c.group === group);
          if (!rows.length) return null;
          return (
            <View key={group} className="mt-6">
              <Text accessibilityRole="header" className={LABEL}>{GROUP_TITLE[group]}</Text>
              <View className={`${CARD} px-4`}>
                {rows.map((c, i) => (
                  <View key={c.id} className={i ? 'border-t border-neutral-200/70 dark:border-white/[0.07]' : ''}>
                    <ChangeRow
                      change={c}
                      on={isOn(c)}
                      onToggle={() => { haptic('light'); setTicks((t) => ({ ...t, [c.id]: !isOn(c) })); }}
                      editing={editing === c.id}
                      onEdit={() => { haptic('light'); setEditing((e) => (e === c.id ? null : c.id)); }}
                    />
                    {c.kind === 'place' && editing === c.id && (
                      <PlaceEditor change={c} dates={draft.dates} onChange={(p) => { setPlaces((all) => ({ ...all, [c.id]: p })); setTicks((t) => ({ ...t, [c.id]: true })); }} />
                    )}
                    {c.kind === 'place' && places[c.id] && isOn(c) ? <Clash change={c} schedule={base} others={ticked.filter((x) => x.id !== c.id)} /> : null}
                  </View>
                ))}
              </View>
            </View>
          );
        })}

        {changes.length > 0 && (
          <View className="mt-6">
            <Text accessibilityRole="header" className={LABEL}>Day by day</Text>
            <View className={`${CARD} px-4 py-2`}>
              {days.map((m, i) => {
                const iso = addDaysToISO(draft.weekStart, i);
                const changed = m !== before[i];
                return (
                  <View key={iso} accessible accessibilityLabel={`${spell(iso)}, ${m ? formatDuration(m) : 'free'}${changed ? `, was ${before[i] ? formatDuration(before[i]) : 'free'}` : ''}`} className="min-h-[32px] flex-row items-center gap-3 py-1">
                    <Text className="w-11 text-[14px] font-semibold text-neutral-900 dark:text-neutral-100">{shortDay(iso)}</Text>
                    <Text className={`text-[14px] font-medium tabular-nums ${changed ? 'text-neutral-950 dark:text-white' : 'text-neutral-600 dark:text-neutral-400'}`}>{m ? formatDuration(m) : 'Free'}</Text>
                    {changed ? <Text className="text-[13px] font-medium tabular-nums text-neutral-600 dark:text-neutral-400">{`was ${before[i] ? formatDuration(before[i]) : 'free'}`}</Text> : null}
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

function ChangeRow({ change: c, on, onToggle, editing, onEdit }: { change: WeekChange; on: boolean; onToggle: () => void; editing: boolean; onEdit: () => void }) {
  const where = c.kind === 'place' ? sayPlacement(c) : null;
  return (
    <View className="flex-row items-center gap-2">
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on }}
        accessibilityLabel={[c.title, where, c.reason].filter(Boolean).join(', ')}
        onPress={onToggle}
        className="min-h-[44px] min-w-0 flex-1 flex-row items-start gap-3 py-3"
      >
        <Icon icon={on ? IconSquareCheckFilled : IconSquare} size={20} strokeWidth={2} className={on ? 'text-neutral-950 dark:text-white' : 'text-neutral-500 dark:text-neutral-400'} />
        <View className="min-w-0 flex-1">
          <Text className="text-[14.5px] font-semibold leading-snug text-neutral-950 dark:text-white">{c.title}</Text>
          {where ? <Text className="mt-0.5 text-[13px] font-medium tabular-nums text-neutral-800 dark:text-neutral-200">{where}</Text> : null}
          <Text className="mt-0.5 text-[13px] font-medium leading-snug text-neutral-600 dark:text-neutral-400">{c.reason}</Text>
        </View>
      </Pressable>
      {c.kind === 'place' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Change when, ${c.title}`}
          accessibilityState={{ expanded: editing }}
          onPress={onEdit}
          className="-mr-2 min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-2 active:bg-black/[0.05] dark:active:bg-white/[0.08]"
        >
          <Text className="text-[14px] font-semibold text-neutral-700 dark:text-neutral-300">{editing ? 'Done' : 'Edit'}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function PlaceEditor({ change: c, dates, onChange }: { change: LeftOver; dates: string[]; onChange: (p: Placement) => void }) {
  return (
    <View className="gap-3 pb-4">
      <View className="flex-row flex-wrap gap-1.5">
        {dates.map((iso) => {
          const on = iso === c.dateISO;
          return (
            <Pressable
              key={iso}
              accessibilityRole="button"
              accessibilityLabel={spell(iso)}
              accessibilityState={{ selected: on }}
              onPress={() => { haptic('light'); onChange({ dateISO: iso, start: c.start }); }}
              className={`h-11 min-w-[44px] items-center justify-center rounded-xl px-2.5 ${on ? 'bg-neutral-950 dark:bg-white' : 'bg-black/[0.05] dark:bg-white/[0.08]'}`}
            >
              <Text className={`text-[13px] font-semibold ${on ? 'text-white dark:text-neutral-950' : 'text-neutral-800 dark:text-neutral-200'}`}>{shortDay(iso)}</Text>
            </Pressable>
          );
        })}
      </View>
      {c.start !== null && (
        <TimeInput
          ariaLabel="Start time"
          value={minutesToInputTime(c.start % 1440)}
          onChange={(v) => {
            const m = parseTimeToMinutes(v);
            if (m !== null) onChange({ dateISO: c.dateISO, start: toScheduleDayMinutes(m) });
          }}
        />
      )}
    </View>
  );
}

/** What a time they chose runs into, with the other ticked changes made. */
function Clash({ change, schedule, others }: { change: LeftOver; schedule: Schedule; others: WeekChange[] }) {
  const clash = placementClash(applyWeek(schedule, others), change);
  return clash ? <Text accessibilityLiveRegion="polite" className="pb-3 text-[13px] font-semibold text-amber-700 dark:text-amber-400">{clash}</Text> : null;
}
