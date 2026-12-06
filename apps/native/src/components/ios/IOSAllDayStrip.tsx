import { Pressable, View } from 'react-native';
import { IconCheck, IconX } from '@tabler/icons-react-native';
import type { Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import { categoryHex } from '@planr/core/lib/colorSystem';
import { isTrackedTask, type TaskState } from '@planr/core/lib/taskCompletion';
import { haptic } from '../../lib/haptics';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';

export interface IOSAllDayStripItem {
  task: Task;
  category: TaskCategory | null;
  state: TaskState;
}

interface IOSAllDayStripProps {
  items: IOSAllDayStripItem[];
  /** Open the task (its detail, where Focus starts). */
  onOpen: (task: Task) => void;
}

/**
 * All-day tasks, above the day's rows. They hold the day rather than a stretch
 * of it, so they sit here as compact chips in the category colour. Each chip
 * opens its task; a finished one is ticked and struck through.
 */
export default function IOSAllDayStrip({ items, onOpen }: IOSAllDayStripProps) {
  if (items.length === 0) return null;
  return (
    <View accessibilityLabel="All day" className="pb-3">
      <Text className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">All day</Text>
      <View className="flex-row flex-wrap gap-2">
        {items.map(({ task, category, state }) => {
          const hex = category && isTrackedTask(task) ? categoryHex(category.color) : null;
          const done = state === 'completed';
          const missed = state === 'missed';
          const status = done ? 'done' : missed ? 'missed' : state === 'partial' ? 'in progress' : '';
          return (
            <Pressable
              key={task.id}
              accessibilityRole="button"
              accessibilityLabel={`${task.title}, all day${status ? `, ${status}` : ''}`}
              onPress={() => {
                haptic('light');
                onOpen(task);
              }}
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
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
