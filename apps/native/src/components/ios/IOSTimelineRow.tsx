import { subtaskModeOf } from '@planr/core/lib/subtaskMode';
import { partlyDoneLabel } from '@planr/core/lib/subtaskModeCopy';
import { memo } from 'react';
import { sameRowProps } from '../../lib/sameRowProps';
import type { ReactNode } from 'react';
import { Pressable, View, type TextStyle } from 'react-native';
import { IconArrowBackUp, IconCheck, IconMinus, IconEdit, IconListCheck, IconPlayerPlayFilled, IconX } from '@tabler/icons-react-native';
import type { Plan, Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import {
  calculateTaskProgress,
  getTaskCheckableItems,
  getTaskSubtaskSummary,
  isTrackedTask,
  resolveSlotState,
  resolveTaskState,
} from '@planr/core/lib/taskCompletion';
import { getSlots } from '@planr/core/lib/taskMutations';
import { formatSlotsDuration, formatDisplayTime } from '@planr/core/lib/timeUtils';
import { haptic } from '../../lib/haptics';
import CheckDraw from '../ui/CheckDraw';
import Pill from '../ui/Pill';
import { categoryHex } from '@planr/core/lib/colorSystem';
import Pulse from '../ui/Pulse';
import Button, { BUTTON_TEXT } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import SwipeActions from '../ui/SwipeActions';

/** "10:30 AM" → digits at full size, the period a step smaller beside them,
 *  on one line — the way iOS Calendar sets it, so the gutter never wraps. */
function TimeLabel({ value, className, style }: { value: string; className: string; style?: TextStyle }) {
  const match = /^(.*?)\s*(AM|PM)$/i.exec(value);
  return (
    <Text numberOfLines={1} className={className} style={style}>
      {match ? match[1] : value}
      {match && <Text className="text-[10px] font-bold">{` ${match[2].toUpperCase()}`}</Text>}
    </Text>
  );
}

/** Matches lib/useLongPress.ts's MISSED_LONG_PRESS_MS — the platform hold value. */
const MISSED_LONG_PRESS_MS = 500;

interface IOSTimelineRowProps {
  task: Task;
  linkedPlan: Plan | null;
  category: TaskCategory | null;
  /** The routine this task belongs to, shown first in the meta line. */
  routineTitle?: string;
  slotIndex?: number;
  isCurrent?: boolean;
  isPast?: boolean;
  isLast?: boolean;
  isFirst?: boolean;
  readOnly?: boolean;
  editMode?: boolean;
  onToggleComplete: (taskId: string, allSubtaskIds: string[]) => void;
  onMissed?: (taskId: string, allSubtaskIds: string[]) => void;
  onToggleSlot?: (taskId: string, slotIndex: number) => void;
  onEdit: () => void;
  onOpenSubtasks?: () => void;
  onQuickRetime?: () => void;
  /** Start (or go back to) focus on this row's task. Offered on the task under way now. */
  onStartFocus?: () => void;
  /** This task's session is already running: the button says Resume. */
  focusRunning?: boolean;
}

/**
 * Native port of components/ios/IOSTimelineRow.tsx — one row of Today's
 * timeline: time label (tap to quick-retime), the rail node that toggles
 * completion (hold to mark missed), the progress spine, and the card (swipe
 * right for done, left for missed; VoiceOver gets "Mark missed" as an action).
 */
function IOSTimelineRow({
  task,
  linkedPlan,
  category,
  routineTitle,
  slotIndex,
  isCurrent = false,
  isPast = false,
  isLast = false,
  isFirst = false,
  readOnly = false,
  editMode = true,
  onToggleComplete,
  onMissed,
  onToggleSlot,
  onEdit,
  onOpenSubtasks,
  onQuickRetime,
  onStartFocus,
  focusRunning = false,
}: IOSTimelineRowProps) {
  const summary = getTaskSubtaskSummary(task, linkedPlan);
  const itemCount = summary.totalCount;
  const allSubtaskIds = getTaskCheckableItems(task, linkedPlan).map((i) => i.id);
  const { completedCount, totalCount } = calculateTaskProgress(task, itemCount);
  const tracked = isTrackedTask(task);
  const mode = subtaskModeOf(task);

  const slots = getSlots(task);
  const singleSlot = slotIndex != null && slotIndex >= 0 && slotIndex < slots.length;
  const slot = singleSlot ? slots[slotIndex!] : slots[0];

  const state = singleSlot && tracked ? resolveSlotState(task, slotIndex!) : resolveTaskState(task, itemCount);
  const done = state === 'completed';
  const missed = state === 'missed';
  // A day that's over with some of it done. Today's progress keeps its count.
  const partlyDone = state === 'partial' && readOnly;

  const duration = singleSlot ? formatSlotsDuration([slots[slotIndex!]]) : formatSlotsDuration(slots);
  const timeLabel = formatDisplayTime(slot?.startTime ?? '');
  // Category colour + duration at a glance; the plan name goes to screen
  // readers (and the detail sheet). Commitments keep their category name
  // visible: it's the only identity they have.
  const dotColor = category ? categoryHex(category.color) : null;
  const visibleLabel = !tracked ? category?.title ?? '' : '';
  const srLabel = linkedPlan?.title || (tracked ? category?.title : '') || '';
  // A one-task routine shares its task's name; saying it twice adds nothing.
  const routineLabel = routineTitle && routineTitle !== task.title ? routineTitle : '';
  const hasItems = itemCount > 0;
  // One tap can't say which block of a split task, so those start from the task page.
  const canStart = !!onStartFocus && isCurrent && tracked && !readOnly && !done && !missed && slots.length <= 1;
  const countText = mode === 'steps' ? `${completedCount} of ${totalCount}` : `${completedCount}/${totalCount || itemCount}`;
  // Start takes the count's place, so the count joins the line under the title.
  const metaCount = canStart && hasItems ? countText : '';
  const metaText = [routineLabel, visibleLabel, duration, metaCount].filter(Boolean).join(' · ');
  // Any tracked task opens its detail — that's where focus mode starts, and a
  // task with no subtasks or description still has a timer to run.
  const hasDetail = hasItems || !!task.description?.trim() || tracked;

  const toggle = () => {
    if (readOnly || !tracked) return;
    haptic('medium');
    if (singleSlot) onToggleSlot?.(task.id, slotIndex!);
    else onToggleComplete(task.id, allSubtaskIds);
  };
  const canMiss = tracked && !readOnly && !done && !singleSlot && !!onMissed;
  // Swipe right does what a tap on the node does (done, or undo a mark);
  // swipe left marks it missed. The swipe gives its own haptic.
  const commitToggle = () => {
    if (singleSlot) onToggleSlot?.(task.id, slotIndex!);
    else onToggleComplete(task.id, allSubtaskIds);
  };
  const swipeRight = tracked && !readOnly
    ? done || missed
      ? { label: done ? 'Not done' : 'Not missed', icon: IconArrowBackUp, tone: 'neutral' as const, onCommit: commitToggle }
      : { label: 'Done', icon: IconCheck, tone: 'done' as const, onCommit: commitToggle }
    : null;
  const swipeLeft = canMiss && !missed
    ? { label: 'Missed', icon: IconX, tone: 'missed' as const, onCommit: () => onMissed?.(task.id, allSubtaskIds) }
    : null;

  const openDetail = () => {
    if (hasDetail && onOpenSubtasks) {
      haptic('light');
      onOpenSubtasks();
    }
  };

  // ── Rail node ───────────────────────────────────────────────────────────────
  let node: ReactNode;
  if (!tracked) {
    node = (
      <View className="h-7 w-7 items-center justify-center">
        <View className={`h-2.5 w-2.5 rounded-full ${isPast ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-neutral-300 dark:bg-white/25'}`} />
      </View>
    );
  } else {
    const nodeClass = done
      ? 'border-transparent bg-emerald-500'
      : missed
        ? 'border-transparent bg-rose-500'
        : partlyDone
        ? 'border-transparent bg-amber-600'
        : isCurrent
          ? 'border-2 border-emerald-500 bg-white dark:bg-neutral-950'
          : 'border-2 border-neutral-300 bg-white dark:border-white/25 dark:bg-neutral-950';
    node = (
      <Pressable
        disabled={readOnly}
        accessibilityRole="checkbox"
        accessibilityLabel={partlyDone ? partlyDoneLabel(completedCount, totalCount) : done ? 'Mark not done' : 'Mark done'}
        accessibilityHint={canMiss ? 'Hold to mark missed' : undefined}
        accessibilityState={{ checked: partlyDone ? 'mixed' : done, disabled: readOnly }}
        onPress={toggle}
        onLongPress={
          canMiss
            ? () => {
                haptic('medium');
                onMissed?.(task.id, allSubtaskIds);
              }
            : undefined
        }
        delayLongPress={MISSED_LONG_PRESS_MS}
        hitSlop={8}
        className={`relative h-7 w-7 items-center justify-center rounded-full ${nodeClass}`}
      >
        <CheckDraw visible={done} size={15} strokeWidth={3} className="text-white" />
        {missed && <Icon icon={IconX} size={14} strokeWidth={3} className="text-white" />}
        {partlyDone && <Icon icon={IconMinus} size={14} strokeWidth={3} className="text-white" />}
        {isCurrent && !done && !missed && (
          <Pulse>
            <View className="h-2 w-2 rounded-full bg-emerald-500" />
          </Pulse>
        )}
      </Pressable>
    );
  }

  const connectorClass = missed
    ? 'bg-rose-500/50'
    : isCurrent || done || isPast
      ? 'bg-emerald-500/70'
      : 'bg-neutral-200 dark:bg-white/10';

  // ── Trailing status ─────────────────────────────────────────────────────────
  let trailing: ReactNode = null;
  // Done, missed and in progress are carried by the rail node, the card tint
  // and the title, so they spend no words (screen readers get `stateLabel`).
  // Chips stay only where they hold a number.
  const stateLabel = done ? 'Completed' : missed ? 'Missed' : partlyDone ? partlyDoneLabel(completedCount, totalCount) : isCurrent ? 'In progress' : '';
  if (done && mode === 'steps' && completedCount < totalCount) {
    trailing = (
      <Pill variant="success" size="sm">
        {`${completedCount}/${totalCount}`}
      </Pill>
    );
  } else if (done || missed) {
    trailing = null;
  } else if (partlyDone) {
    trailing = (
      <View className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1">
        <Text className="text-[12px] font-semibold tabular-nums text-amber-800 dark:text-amber-300">{`${completedCount}/${totalCount}`}</Text>
      </View>
    );
  } else if (canStart) {
    trailing = (
      <Button
        size="sm"
        hitSlop={8}
        accessibilityLabel={`${focusRunning ? 'Resume' : 'Start'} ${task.title}`}
        onPress={() => {
          haptic('medium');
          onStartFocus?.();
        }}
        icon={<Icon icon={IconPlayerPlayFilled} size={13} className={BUTTON_TEXT.primary} />}
      >
        {focusRunning ? 'Resume' : 'Start'}
      </Button>
    );
  } else if (hasItems) {
    trailing = (
      <View className="shrink-0 flex-row items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-2.5 py-1 dark:border-white/[0.10] dark:bg-white/[0.04]">
        <Icon icon={IconListCheck} size={13} strokeWidth={2} className="text-neutral-500 dark:text-neutral-400" />
        <Text className="text-[12px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
          {countText}
        </Text>
      </View>
    );
  }

  // ── Card tint ────────────────────────────────────────────────────────────────
  const cardClass = !tracked
    ? 'border-neutral-200/70 bg-neutral-100/60 dark:border-white/[0.07] dark:bg-white/[0.03]'
    : done
      ? 'border-emerald-500/25 bg-emerald-500/[0.06]'
      : missed
        ? 'border-rose-500/25 bg-rose-500/[0.06]'
        : isCurrent
          ? 'border-emerald-500/40 bg-white dark:bg-neutral-900'
          : 'border-neutral-200/70 bg-white dark:border-white/[0.07] dark:bg-neutral-900';

  const timeText = 'text-right text-[13px] font-semibold tabular-nums leading-none text-neutral-500 dark:text-neutral-400';

  return (
    <View className="flex-row items-stretch gap-3 pb-3">
      {!readOnly && !singleSlot && onQuickRetime ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Change time, ${timeLabel}`}
          onPress={() => {
            haptic('light');
            onQuickRetime();
          }}
          className="w-[56px] shrink-0 items-end justify-center"
        >
          <TimeLabel value={timeLabel} className={timeText} style={{ textDecorationLine: 'underline', textDecorationStyle: 'dotted' }} />
        </Pressable>
      ) : (
        <View className="w-[56px] shrink-0 items-end justify-center">
          <TimeLabel value={timeLabel} className={timeText} />
        </View>
      )}

      <View className="relative w-7 shrink-0 items-center justify-center">
        <View
          pointerEvents="none"
          className={`absolute w-[1.5px] rounded-full ${connectorClass} ${isFirst ? 'top-1/2' : 'top-0'} ${isLast ? 'bottom-1/2' : '-bottom-3'}`}
          style={{ left: 13.25 }}
        />
        <View className="relative z-10">{node}</View>
      </View>

      <SwipeActions right={swipeRight} left={swipeLeft} className="min-w-0 flex-1">
        <Pressable
          disabled={!hasDetail}
          accessibilityRole={hasDetail ? 'button' : undefined}
          // VoiceOver reads the card as one item, so what's inside it is offered as actions.
          accessibilityLabel={[task.title, stateLabel, srLabel, duration, hasItems && !missed ? `${countText} steps done` : ''].filter(Boolean).join(', ')}
          accessibilityActions={[
            ...(canStart ? [{ name: 'start', label: focusRunning ? 'Resume' : 'Start' }] : []),
            ...(canMiss && !missed ? [{ name: 'markMissed', label: 'Mark missed' }] : []),
            ...(editMode ? [{ name: 'edit', label: 'Edit task' }] : []),
          ]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'start') onStartFocus?.();
            if (e.nativeEvent.actionName === 'markMissed') onMissed?.(task.id, allSubtaskIds);
            if (e.nativeEvent.actionName === 'edit') onEdit();
          }}
          onPress={openDetail}
          className={`flex-row items-start justify-between gap-3 rounded-2xl border px-4 py-3 ${cardClass} ${hasDetail ? 'active:scale-[0.995]' : ''}`}
          style={
            isCurrent
              ? { shadowColor: '#00C950', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } }
              : undefined
          }
        >
          <View className="min-w-0 flex-1">
            <Text
              className={`line-clamp-2 text-[16px] font-bold leading-tight ${
                !tracked || done
                  ? 'text-neutral-500 dark:text-neutral-400'
                  : missed
                    ? 'text-neutral-500 line-through dark:text-neutral-400'
                    : 'text-neutral-900 dark:text-white'
              }`}
            >
              {task.title}
            </Text>
            {dotColor || metaText ? (
              <View className="mt-0.5 flex-row items-center gap-1.5">
                {dotColor ? <View className="h-2 w-2 rounded-full" style={{ backgroundColor: dotColor }} /> : null}
                {metaText ? <Text className="truncate text-[12.5px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{metaText}</Text> : null}
              </View>
            ) : null}
          </View>
          <View className="shrink-0 flex-row items-center gap-1.5">
            {trailing}
            {editMode && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit task"
                hitSlop={6}
                onPress={() => {
                  haptic('light');
                  onEdit();
                }}
                className="h-8 w-8 items-center justify-center rounded-full border border-black/10 bg-white/60 active:bg-white/80 dark:border-white/[0.10] dark:bg-white/[0.08]"
              >
                <Icon icon={IconEdit} size={15} strokeWidth={2} className="text-neutral-600 dark:text-neutral-200" />
              </Pressable>
            )}
          </View>
        </Pressable>
      </SwipeActions>
    </View>
  );
}

// Today re-renders on every tick and edit; untouched rows skip it.
export default memo(IOSTimelineRow, sameRowProps);
