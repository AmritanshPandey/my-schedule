import { Pressable, View } from 'react-native';
import { IconCheck, IconX } from '@tabler/icons-react-native';
import type { Routine, Task } from '@planr/core/lib/scheduleTypes';
import { formatAmountProgress, groupAllDay, type AllDayItem } from '@planr/core/lib/allDayItems';
import { categoryHex } from '@planr/core/lib/colorSystem';
import { isTrackedTask } from '@planr/core/lib/taskCompletion';
import { haptic } from '../../lib/haptics';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

export type IOSAllDayStripItem = AllDayItem;

interface IOSAllDayStripProps {
  items: IOSAllDayStripItem[];
  /** Live routines, to group their tasks under their names. */
  routines: readonly Routine[];
  /** Open the task (its detail, where Focus starts). */
  onOpen: (task: Task) => void;
  /** Quick-log an amount on a counted task. Absent: counted tasks open like any other. */
  onLog?: (task: Task) => void;
}

/**
 * Any-time tasks, above the day's rows. They hold the day rather than a
 * stretch of it, so they sit here as compact chips in the category colour,
 * grouped under their routine's name. A counted task shows its progress
 * ("0.5/2 L") and a tap logs to it; a long press opens it. A finished one is
 * ticked and struck through.
 */
export default function IOSAllDayStrip({ items, routines, onOpen, onLog }: IOSAllDayStripProps) {
  if (items.length === 0) return null;
  const groups = groupAllDay(items, routines);
  const grouped = groups.some((g) => g.routineId !== null);
  return (
    <View accessibilityLabel="Any time" className="pb-3">
      <Text className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">Any time</Text>
      <View className="gap-2.5">
        {groups.map((group) => (
          <View key={group.routineId ?? 'loose'}>
            {grouped ? (
              <Text className="mb-1 text-[12px] font-semibold text-neutral-700 dark:text-neutral-300">{group.title ?? 'Other'}</Text>
            ) : null}
            <View className="flex-row flex-wrap gap-2">
              {group.items.map((item) => (
                <Chip key={item.task.id} item={item} onOpen={onOpen} onLog={onLog} />
              ))}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function Chip({ item, onOpen, onLog }: { item: AllDayItem; onOpen: (task: Task) => void; onLog?: (task: Task) => void }) {
  const { task, category, state, amount } = item;
  const hex = category && isTrackedTask(task) ? categoryHex(category.color) : null;
  const done = state === 'completed';
  const missed = state === 'missed';
  const status = done ? 'done' : missed ? 'missed' : state === 'partial' ? 'in progress' : '';
  const progress = amount ? formatAmountProgress(amount) : null;
  const logs = !!(amount && onLog);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, any time${progress ? `, ${progress}` : ''}${status ? `, ${status}` : ''}`}
      accessibilityHint={logs ? 'Logs an amount. Long press to open.' : undefined}
      onPress={() => {
        haptic('light');
        if (logs) onLog!(task);
        else onOpen(task);
      }}
      onLongPress={
        logs
          ? () => {
              haptic('medium');
              onOpen(task);
            }
          : undefined
      }
      className={`min-h-11 max-w-full flex-row items-center gap-2 rounded-xl border px-3.5 active:opacity-80 ${
        hex ? 'border-transparent' : 'border-neutral-200/70 bg-neutral-100 dark:border-white/[0.07] dark:bg-white/[0.05]'
      } ${done || missed ? 'opacity-70' : ''}`}
      style={hex ? { backgroundColor: `${hex}26`, borderLeftWidth: 3, borderLeftColor: hex } : undefined}
    >
      {done ? <Icon icon={IconCheck} size={15} strokeWidth={3} className="text-emerald-600 dark:text-emerald-400" /> : null}
      {missed ? <Icon icon={IconX} size={15} strokeWidth={3} className="text-rose-600 dark:text-rose-400" /> : null}
      <Text
        numberOfLines={1}
        className={`shrink text-[14px] font-bold text-neutral-900 dark:text-white ${done || missed ? 'line-through' : ''}`}
      >
        {task.title}
      </Text>
      {progress ? (
        <Text className="text-[13px] font-semibold tabular-nums text-neutral-600 dark:text-neutral-300">{progress}</Text>
      ) : null}
    </Pressable>
  );
}
