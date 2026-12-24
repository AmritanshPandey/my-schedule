import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconCheck, IconChevronDown, IconChevronUp, IconMinus, IconPlus, IconX } from '@tabler/icons-react-native';
import type { Routine, Task } from '@planr/core/lib/scheduleTypes';
import { anytimeList, formatAmountProgress, type AllDayItem, type AnytimeRow } from '@planr/core/lib/allDayItems';
import { categoryHex } from '@planr/core/lib/colorSystem';
import { isTrackedTask } from '@planr/core/lib/taskCompletion';
import { haptic } from '../../lib/haptics';
import CheckDraw from '../ui/CheckDraw';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

interface IOSAnytimeListProps {
  items: AllDayItem[];
  /** Live routines, to name the one a task belongs to. */
  routines: readonly Routine[];
  /** Today: circles tick, and finished ones fold away. Other days only show what happened. */
  isToday: boolean;
  onToggle: (taskId: string, checkableIds: string[]) => void;
  /** Open the task (its detail, where Focus starts). */
  onOpen: (task: Task) => void;
  /** Quick-log an amount on a counted task. Absent: no log button. */
  onLog?: (task: Task) => void;
}

const DIVIDER = 'border-t border-neutral-100 dark:border-white/[0.07]';

/**
 * Native port of components/timeline/AnytimeList.tsx: any-time tasks as a plain
 * list above the day's timed ones. A circle ticks one off, its name opens it, a
 * counted task has a Log button, and finished ones fold into "N done".
 */
export default function IOSAnytimeList({ items, routines, isToday, onToggle, onOpen, onLog }: IOSAnytimeListProps) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const { rows, folded, done, total } = anytimeList(items, routines, isToday);
  const row = (entry: AnytimeRow, divided: boolean) => (
    <Row key={entry.item.task.id} entry={entry} divided={divided} readOnly={!isToday} onToggle={onToggle} onOpen={onOpen} onLog={onLog} />
  );
  return (
    <View testID="anytime-list" className="pb-4">
      <View className="mb-2 flex-row items-baseline justify-between gap-3 px-1">
        <Text accessibilityRole="header" className="text-[16px] font-semibold text-neutral-950 dark:text-white">Any time</Text>
        {total > 0 && (
          <Text className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400">
            <Text className="readout">{`${done}/${total}`}</Text> done
          </Text>
        )}
      </View>
      <View className="overflow-hidden rounded-2xl border border-neutral-200/70 bg-white dark:border-white/[0.07] dark:bg-neutral-900">
        {rows.map((entry, i) => row(entry, i > 0))}
        {folded.length > 0 && (
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              onPress={() => {
                haptic('light');
                setOpen((v) => !v);
              }}
              className={`min-h-12 flex-row items-center gap-3 px-3.5 active:opacity-70 ${rows.length > 0 ? DIVIDER : ''}`}
            >
              <View className="w-7 items-center">
                <Icon icon={IconCheck} size={17} strokeWidth={2.6} className="text-emerald-700 dark:text-emerald-400" />
              </View>
              <Text className="flex-1 text-[14px] font-medium text-neutral-600 dark:text-neutral-300">
                {rows.length === 0 && folded.length > 1 ? `All ${folded.length} done` : `${folded.length} done`}
              </Text>
              <Icon icon={open ? IconChevronUp : IconChevronDown} size={18} strokeWidth={2} className="text-neutral-500 dark:text-neutral-400" />
            </Pressable>
            {open && folded.map((entry) => row(entry, true))}
          </>
        )}
      </View>
    </View>
  );
}

function Row({
  entry,
  divided,
  readOnly,
  onToggle,
  onOpen,
  onLog,
}: { entry: AnytimeRow; divided: boolean; readOnly: boolean } & Pick<IOSAnytimeListProps, 'onToggle' | 'onOpen' | 'onLog'>) {
  const { item, routineTitle } = entry;
  const { task, category, state, amount, steps } = item;
  const tracked = isTrackedTask(task);
  const done = state === 'completed';
  const missed = state === 'missed';
  const partlyDone = state === 'partial' && readOnly;
  const progress = amount ? formatAmountProgress(amount) : steps ? `${steps.done} of ${steps.total} steps` : null;
  const meta = [progress, routineTitle, tracked ? null : category?.title].filter(Boolean).join(' · ');
  const status = done ? 'done' : missed ? 'missed' : partlyDone ? 'partly done' : '';
  return (
    <View className={`min-h-14 flex-row items-center gap-3 px-3.5 ${divided ? DIVIDER : ''}`}>
      {tracked ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`${done ? 'Mark not done' : 'Mark done'}: ${task.title}`}
          accessibilityState={{ checked: partlyDone ? 'mixed' : done, disabled: readOnly }}
          disabled={readOnly}
          hitSlop={8}
          onPress={() => {
            haptic('medium');
            onToggle(task.id, item.checkableIds ?? []);
          }}
          className={`h-7 w-7 items-center justify-center rounded-full ${
            done ? 'bg-emerald-500' : missed ? 'bg-rose-500' : partlyDone ? 'bg-amber-600' : 'border-2 border-neutral-300 dark:border-white/25'
          }`}
        >
          <CheckDraw visible={done} size={15} strokeWidth={3} className="text-white" />
          {missed && <Icon icon={IconX} size={14} strokeWidth={3} className="text-white" />}
          {partlyDone && <Icon icon={IconMinus} size={14} strokeWidth={3} className="text-white" />}
        </Pressable>
      ) : (
        <View className="w-7 items-center">
          <View className="h-2.5 w-2.5 rounded-full bg-neutral-300 dark:bg-white/25" />
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[task.title, meta, status].filter(Boolean).join(', ')}
        onPress={() => {
          haptic('light');
          onOpen(task);
        }}
        className="min-h-14 min-w-0 flex-1 justify-center py-2 active:opacity-70"
      >
        <Text
          numberOfLines={1}
          className={`text-[16px] font-semibold ${done || missed ? 'text-neutral-500 line-through dark:text-neutral-400' : 'text-neutral-950 dark:text-white'}`}
        >
          {task.title}
        </Text>
        {(!!meta || !!category) && (
          <View className="mt-0.5 flex-row items-center gap-1.5">
            {category && <View className="h-2 w-2 rounded-full" style={{ backgroundColor: categoryHex(category.color) }} />}
            <Text numberOfLines={1} className="shrink text-[14px] font-medium text-neutral-500 dark:text-neutral-400">
              {meta || category?.title}
            </Text>
          </View>
        )}
      </Pressable>
      {amount && onLog && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Log ${task.title}, ${progress} so far`}
          hitSlop={4}
          onPress={() => {
            haptic('light');
            onLog(task);
          }}
          className="h-9 flex-row items-center gap-1 rounded-full bg-neutral-100 px-3.5 active:opacity-70 dark:bg-white/[0.08]"
        >
          <Icon icon={IconPlus} size={15} strokeWidth={2.4} className="text-neutral-950 dark:text-white" />
          <Text className="text-[14px] font-semibold text-neutral-950 dark:text-white">Log</Text>
        </Pressable>
      )}
    </View>
  );
}
