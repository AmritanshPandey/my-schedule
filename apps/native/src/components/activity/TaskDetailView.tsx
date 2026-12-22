import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActionSheetIOS, Pressable, ScrollView, View } from 'react-native';
import { IconChevronUp, IconChevronDown, IconCircleCheckFilled, IconArrowBackUp, IconBan, IconCheck, IconDots, IconEdit, IconListCheck, IconNotes, IconPlayerPlay, IconPlayerPlayFilled, IconX } from '@tabler/icons-react-native';
import type { Plan, ProgressTracker, Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import { filledFields, formatFieldValue, isRoundsStep, taskFieldTemplate } from '@planr/core/lib/taskFields';
import type { ScheduleEntry } from '@planr/core/lib/scheduleEntry';
import { todayISO } from '@planr/core/lib/dateUtils';
import { compareDeadline } from '@planr/core/lib/subtaskDeadline';
import { doneSubtaskIds, isOneOffTask, isStepsTask } from '@planr/core/lib/subtaskMode';
import { subtaskCountLabel } from '@planr/core/lib/subtaskModeCopy';
import { calculateTaskProgress, isTrackedTask, phaseProgress, resolveSlotState, resolveTaskState } from '@planr/core/lib/taskCompletion';
import { getSlots } from '@planr/core/lib/taskMutations';
import { formatDisplayTime, formatDuration } from '@planr/core/lib/timeUtils';
import TaskChecklistItem from './TaskChecklistItem';
import TaskStatusCheckbox from '../task/TaskStatusCheckbox';
import DetailHeader from '../ui/DetailHeader';
import { DockButton, DockCapsule, DockPill, GlassDock } from '../ui/GlassDock';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import Pill from '../ui/Pill';
import ProgressBar from '../ui/ProgressBar';
import { Icon } from '../ui/Icon';
import { Text, TextInput } from '../ui/Text';
import AddRowButton from '../ui/AddRowButton';
import Button, { BUTTON_TEXT } from '../ui/Button';
import LogSetsSheet from './LogSetsSheet';
import ProgressionCard from './ProgressionCard';
import type { ProgressionSuggestion } from '@planr/core/lib/subtaskProgression';
import type { ProgressionStep, SetLog } from '@planr/core/lib/scheduleTypes';
import { currentTargets, hasStrengthTargets } from '@planr/core/lib/subtaskTargets';
import { lastSessionLabel, previousSetLog, setLogFor, setLogSummary } from '@planr/core/lib/setLogs';
import { focusLeads, formatFocused } from '@planr/core/lib/focusLogs';
import { formatClock, totalElapsedMs, type FocusState } from '@planr/core/lib/focusSession';
import { useNowTick } from '../../lib/useFocusSession';

export interface TaskDetailViewProps {
  task: Task | null;
  linkedPlan: Plan | null;
  readOnly?: boolean;
  onClose: () => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onToggleComplete: (taskId: string, allSubtaskIds: string[]) => void;
  onToggleSlot?: (taskId: string, slotIndex: number) => void;
  onMissed?: (taskId: string, allSubtaskIds: string[]) => void;
  onSnooze?: (taskId: string) => void;
  onSkip?: (taskId: string) => void;
  skipped?: boolean;
  canSkip?: boolean;
  dayNote?: string;
  onSaveDayNote?: (taskId: string, note: string) => void;
  dayLabel?: string;
  /** Open the edit sheet; `initialPage: 'details'` lands on the category fields ("Add details"). */
  onEdit?: (opts?: { initialPage?: 'details' }) => void;
  presentation?: 'sheet' | 'page';
  /** ISO date of the occurrence shown — where logged sets are filed. Defaults to today. */
  dateISO?: string;
  /** Categories and trackers, for the task's category-specific fields (lib/taskFields.ts). */
  categories?: readonly TaskCategory[];
  trackers?: readonly ProgressTracker[];
  /** Every logged session, for Previous and today's summary. */
  setLogs?: readonly SetLog[];
  /** Accepted progression steps — raise a subtask's targets on read. */
  progressionSteps?: readonly ProgressionStep[];
  /** Save a session of sets. Absent = no "Log sets" on the rows. */
  onSaveSetLog?: (log: SetLog) => void;
  /** Open focus mode for this occurrence. Absent = no "Start focus". */
  onStartFocus?: () => void;
  /** This occurrence's focus session, when one is running: the button says "Resume · 12:40". */
  focusSession?: FocusState | null;
  /** Time already saved on this occurrence, in seconds: "Focused 52m". */
  focusedSeconds?: number;
  /** End a repeating task whose steps are all done. Absent = not offered. */
  onFinishTask?: (taskId: string) => void;
  /** Carry a one-off's remaining steps to another day. Absent = not offered. */
  onContinue?: () => void;
  /** Progression steps ready to suggest today, with the user's answer. */
  suggestions?: readonly ProgressionSuggestion[];
  onDecideProgression?: (suggestion: ProgressionSuggestion, decision: 'accepted' | 'held') => void;
}

/**
 * Native port of components/activity/TaskDetailView.tsx — a task's
 * occurrence: progress, per-block checkboxes for split tasks, the day note,
 * the subtask checklist and the outcome actions (Done / Later today / Skip /
 * Missed). Same rules as the web, including the `!done` guards that stop
 * Done and Missed from silently undoing a finished task.
 */
export default function TaskDetailView({
  task,
  linkedPlan,
  readOnly = false,
  onClose,
  onToggleSubtask,
  onToggleComplete,
  onToggleSlot,
  onMissed,
  onSnooze,
  onSkip,
  skipped = false,
  canSkip = false,
  dayNote,
  onSaveDayNote,
  dayLabel,
  onEdit,
  presentation = 'sheet',
  dateISO,
  categories,
  trackers,
  setLogs,
  progressionSteps,
  onSaveSetLog,
  onStartFocus,
  focusSession,
  focusedSeconds = 0,
  onFinishTask,
  onContinue,
  suggestions,
  onDecideProgression,
}: TaskDetailViewProps) {
  // The dock floats over the page: the scroll pads by its height.
  const [dockHeight, setDockHeight] = useState(88);

  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const taskId = task?.id;
  useEffect(() => {
    setNoteDraft(null);
  }, [taskId, dayLabel]);

  function commitNote() {
    if (noteDraft === null || !taskId || !onSaveDayNote) return;
    const next = noteDraft.trim();
    setNoteDraft(null);
    if (next !== (dayNote ?? '')) onSaveDayNote(taskId, next);
  }

  const items: ScheduleEntry[] = useMemo(() => {
    if (!task) return [];
    if (!isTrackedTask(task)) return [];
    const base = task.subtasks !== undefined ? task.subtasks : linkedPlan?.items ?? [];
    return [...base].sort(compareDeadline);
  }, [task, linkedPlan]);

  const today = todayISO();
  const occurrenceISO = dateISO ?? today;
  // Which subtask's Log sets sheet is open; the last one is kept through the
  // close so the sheet slides away showing it rather than going blank.
  const [loggingId, setLoggingId] = useState<string | null>(null);
  const [lastLoggingId, setLastLoggingId] = useState<string | null>(null);
  useEffect(() => { setLoggingId(null); }, [task?.id, occurrenceISO]);
  const steps = !!task && isStepsTask(task);
  const oneOff = !!task && isOneOffTask(task);
  const doneIds = useMemo(() => new Set(task ? doneSubtaskIds(task) : []), [task]);
  // Finished steps fold away, so the list is what's left to do. A checklist
  // keeps its order — you tick down it.
  const openItems = steps ? items.filter((item) => !doneIds.has(item.id)) : items;
  const finishedItems = steps ? items.filter((item) => doneIds.has(item.id)) : [];
  const [showFinished, setShowFinished] = useState(false);
  useEffect(() => { setShowFinished(false); }, [task?.id]);
  const allIds = useMemo(() => items.map((item) => item.id), [items]);
  const { completedCount, totalCount, pct } = useMemo(() => calculateTaskProgress(task ?? ({} as Task), items.length), [task, items.length]);
  const state = task ? resolveTaskState(task, items.length) : 'incomplete';
  const phases = task ? phaseProgress(task) : { total: 1, done: 0, isMultiPhase: false, nextIndex: 0, allDone: false };
  const slots = task ? getSlots(task) : [];

  const completePrimary = () => {
    if (!task) return;
    if (phases.isMultiPhase && onToggleSlot) onToggleSlot(task.id, phases.nextIndex);
    else onToggleComplete(task.id, allIds);
  };
  const done = state === 'completed';
  /** On a split task, Done finishes the next block, and says which. */
  const doneLabel = phases.isMultiPhase && !phases.allDone ? `Done · block ${phases.nextIndex + 1}` : 'Done';
  const duration = task && !task.allDay ? formatDuration(task.startTime, task.endTime) : '';
  const barPct = done && items.length === 0 ? 100 : pct;

  if (!task) return null;

  /** "Log sets" on rows with strength targets, plus today's logged recap. */
  const category = task?.categoryId ? categories?.find((c) => c.id === task.categoryId) ?? null : null;

  function logProps(item: ScheduleEntry): { onLogSets?: () => void; logSummary?: string } {
    if (!task) return {};
    const log = setLogFor(setLogs, task.id, item.id, occurrenceISO);
    const summary = log ? setLogSummary(log) : null;
    const logSummary =
      summary && summary.sets > 0
        ? `${summary.sets} ${summary.sets === 1 ? 'set' : 'sets'} logged${summary.topWeight != null ? ` · top ${summary.topWeight} ${log?.weightUnit ?? 'kg'}` : ''}`
        : lastSessionLabel(previousSetLog(setLogs, task.id, item.id, occurrenceISO)) ?? undefined;
    // Cardio rounds are ticked in focus, not logged as sets.
    const rounds = isRoundsStep(category, currentTargets(item, task.id, progressionSteps));
    const canLog = !!onSaveSetLog && !readOnly && !rounds && (hasStrengthTargets(item.targets) || !!log);
    return {
      onLogSets: canLog
        ? () => {
            setLastLoggingId(item.id);
            setLoggingId(item.id);
          }
        : undefined,
      logSummary,
    };
  }

  const loggingItem = (loggingId ?? lastLoggingId) ? items.find((item) => item.id === (loggingId ?? lastLoggingId)) ?? null : null;
  const logSheet = onSaveSetLog ? (
    <LogSetsSheet
      open={!!loggingId}
      onClose={() => setLoggingId(null)}
      taskId={task.id}
      entry={loggingItem}
      values={loggingItem ? currentTargets(loggingItem, task.id, progressionSteps) : {}}
      dateISO={occurrenceISO}
      setLogs={setLogs}
      onSave={(log, allDone) => {
        onSaveSetLog(log);
        // Logging every working set is doing the subtask: tick it, once.
        if (allDone && loggingItem && !doneIds.has(loggingItem.id)) onToggleSubtask(task.id, loggingItem.id);
      }}
    />
  ) : null;

  const tracked = isTrackedTask(task);
  const eyebrow = linkedPlan?.title ?? (tracked ? 'Task' : 'Block');


  const skipToggle =
    onSkip && canSkip ? (
      <Button
        variant="secondary"
        size="md"
        onPress={() => {
          onSkip(task.id);
          onClose();
        }}
        icon={<Icon icon={skipped ? IconArrowBackUp : IconBan} size={16} strokeWidth={2.2} className={BUTTON_TEXT.secondary} />}
        className="flex-1"
      >
        {skipped ? 'Restore this day' : 'Skip this day'}
      </Button>
    ) : null;

  const summary = (
    <>
      {/* The page's one way to finish is the Done button below; the plan
          sits with the time rather than on a row of its own. */}
      {presentation === 'page' && (
        <View className="flex-row items-center gap-1.5">
          {/* With no progress bar to carry it, a finished task says so here, as an icon. */}
          {done && items.length === 0 ? (
            <Icon icon={IconCircleCheckFilled} size={18} className="text-green-600 dark:text-green-500" />
          ) : null}
          <Text numberOfLines={1} className="min-w-0 flex-1 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">
            {done && items.length === 0 ? `Done · ${eyebrow}` : eyebrow}
          </Text>
        </View>
      )}

      {phases.isMultiPhase ? (
        // A split task is finished by its blocks, so the bar is the blocks:
        // one segment each, the tick only once every block is done.
        <View
          accessible
          accessibilityLabel={`${phases.done} of ${phases.total} blocks done`}
          className="flex-row items-center gap-3"
        >
          <View className="min-w-0 flex-1 flex-row gap-1.5">
            {slots.map((slot, i) => (
              <View
                key={`seg-${slot.startTime}-${i}`}
                className={`h-[10px] flex-1 rounded-full ${resolveSlotState(task, i) === 'completed' ? 'bg-green-600' : 'bg-neutral-200 dark:bg-white/10'}`}
              />
            ))}
          </View>
          {phases.allDone ? (
            <View className="w-10 shrink-0 items-end">
              <Icon icon={IconCircleCheckFilled} size={24} className="text-green-600 dark:text-green-500" />
            </View>
          ) : (
            <Text className="w-10 shrink-0 text-right text-[14px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
              {phases.done}/{phases.total}
            </Text>
          )}
        </View>
      ) : items.length > 0 ? (
        <View className="flex-row items-center gap-3">
          <View className="min-w-0 flex-1">
            <ProgressBar pct={barPct} height={10} fillClassName="bg-green-600" />
          </View>
          {/* Finished, the bar ends in a tick instead of "100%". */}
          {barPct >= 100 ? (
            <View accessible accessibilityLabel="All done" className="w-10 shrink-0 items-end">
              <Icon icon={IconCircleCheckFilled} size={24} className="text-green-600 dark:text-green-500" />
            </View>
          ) : (
            <Text className="w-10 shrink-0 text-right text-[14px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">{barPct}%</Text>
          )}
        </View>
      ) : null}

      {!phases.isMultiPhase && (
      <View className="flex-row items-center gap-3">
        {task.allDay ? (
          <Text className="text-[16px] font-bold text-neutral-900 dark:text-white">All day</Text>
        ) : (task.startTime || task.endTime) && !phases.isMultiPhase ? (
          <Text className="text-[16px] font-bold text-neutral-900 dark:text-white">
            {formatDisplayTime(task.startTime)}
            {task.endTime ? ` – ${formatDisplayTime(task.endTime)}` : ''}
          </Text>
        ) : null}
        {duration ? (
          <Pill variant="neutral" size="md">
            {duration}
          </Pill>
        ) : null}
        {items.length > 0 && (
          <View className="ml-auto flex-row items-center gap-1.5">
            <Icon icon={IconListCheck} size={16} strokeWidth={2} className="text-neutral-500 dark:text-neutral-400" />
            <Text className="text-[14px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
              {subtaskCountLabel(steps ? 'steps' : 'checklist', completedCount, totalCount)}
            </Text>
          </View>
        )}
      </View>
      )}

      {focusedSeconds > 0 ? (
        <Text className="-mt-2 text-[14px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">{`Focused ${formatFocused(focusedSeconds)}`}</Text>
      ) : null}

      {phases.isMultiPhase && (
        <View className="mt-1 gap-2">
          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">Today's blocks</Text>
            <Text className="text-[13px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
              {phases.done} of {phases.total} done
            </Text>
          </View>
          {slots.map((slot, i) => {
            const slotDone = resolveSlotState(task, i) === 'completed';
            return (
              // The same row and checkbox as a step below, so a block and a step finish the same way.
              <Pressable
                key={`${slot.startTime}-${i}`}
                disabled={readOnly || !onToggleSlot}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: slotDone }}
                accessibilityLabel={`${slotDone ? 'Mark not done' : 'Mark done'}: block ${i + 1} of ${phases.total}, ${formatDisplayTime(slot.startTime)} to ${formatDisplayTime(slot.endTime)}`}
                onPress={() => onToggleSlot?.(task.id, i)}
                className={`min-h-[60px] w-full flex-row items-center gap-3.5 rounded-2xl px-3.5 py-3 active:opacity-70 ${readOnly || !onToggleSlot ? 'opacity-60' : ''} ${
                  slotDone ? 'bg-transparent' : 'bg-neutral-100/70 dark:bg-white/[0.03]'
                }`}
              >
                <View pointerEvents="none">
                  <TaskStatusCheckbox state={slotDone ? 'completed' : 'incomplete'} checked={slotDone} size="lg" readOnly label="" onClick={() => {}} />
                </View>
                <Text
                  className={`min-w-0 flex-1 text-[16px] font-semibold ${slotDone ? 'text-neutral-400 line-through dark:text-neutral-500' : 'text-neutral-800 dark:text-neutral-200'}`}
                >
                  {formatDisplayTime(slot.startTime)} – {formatDisplayTime(slot.endTime)}
                </Text>
                {!slotDone && i === phases.nextIndex ? (
                  <Text className="text-[13px] font-bold text-[#008236] dark:text-[#2FD46E]">Next</Text>
                ) : (
                  <Text className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">Block {i + 1}</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      )}
    </>
  );

  const noteLabel = dayLabel ? `Note for ${dayLabel}` : 'Note for this day';
  const dayNoteBlock =
    !onSaveDayNote || (readOnly && !dayNote) ? null : (
      <View className="rounded-xl bg-neutral-50 px-3.5 py-3 dark:bg-white/[0.04]">
        <View className="flex-row items-center gap-1.5">
          <Icon icon={IconNotes} size={12} strokeWidth={2.2} className="shrink-0 text-neutral-500 dark:text-neutral-400" />
          <Text className="text-[11px] font-bold uppercase tracking-[0.07em] text-neutral-500 dark:text-neutral-400">{noteLabel}</Text>
        </View>
        {noteDraft !== null ? (
          <TextInput
            autoFocus
            multiline
            value={noteDraft}
            onChangeText={setNoteDraft}
            onBlur={commitNote}
            placeholder="What happened today?"
            accessibilityLabel={noteLabel}
            textAlignVertical="top"
            className="mt-2 min-h-[76px] w-full rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-[16px] leading-relaxed text-neutral-900 focus:border-emerald-500/70 dark:border-white/[0.10] dark:bg-neutral-900 dark:text-white"
          />
        ) : dayNote ? (
          <Pressable accessibilityRole="button" disabled={readOnly} onPress={() => setNoteDraft(dayNote)} className="mt-1.5 w-full">
            <Text className="text-[14px] leading-relaxed text-neutral-700 dark:text-neutral-200">{dayNote}</Text>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setNoteDraft('')} className="mt-1.5">
            <Text className="text-[14px] text-neutral-500 dark:text-neutral-400">Add a note for this day</Text>
          </Pressable>
        )}
      </View>
    );

  const fieldTemplate = taskFieldTemplate(task, categories);
  const detailRows = fieldTemplate ? filledFields(fieldTemplate, task.details) : [];

  const finishedOpen = showFinished || openItems.length === 0;
  const row = (item: ScheduleEntry) => (
    <TaskChecklistItem
      key={item.id}
      item={item}
      isDone={doneIds.has(item.id)}
      state={state === 'missed' && !steps ? 'missed' : 'incomplete'}
      today={today}
      readOnly={readOnly}
      onToggle={() => onToggleSubtask(task.id, item.id)}
      values={currentTargets(item, task.id, progressionSteps)}
      rounds={isRoundsStep(category, currentTargets(item, task.id, progressionSteps))}
      {...logProps(item)}
    />
  );

  const checklist = (
    <>
      {task.description ? <Text className="text-[14px] leading-relaxed text-neutral-500 dark:text-neutral-400">{task.description}</Text> : null}
      {dayNoteBlock}
      {/* The category's own fields: a Details card of the ones filled in; empty ones stay hidden. */}
      {detailRows.length > 0 && (
        <View testID="task-details" className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
          <Text accessibilityRole="header" className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">
            Details
          </Text>
          <View className="gap-2">
            {detailRows.map(({ def, value }) => (
              <View key={def.key} accessible className="flex-row gap-4">
                <Text className="w-28 shrink-0 text-[13px] font-medium leading-5 text-neutral-600 dark:text-neutral-400">{def.label}</Text>
                <Text className="min-w-0 flex-1 text-[14px] font-semibold leading-5 text-neutral-900 dark:text-white">
                  {formatFieldValue(def, value, (id) => trackers?.find((t) => t.id === id)?.title)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
      {detailRows.length === 0 && fieldTemplate && fieldTemplate.fields.length > 0 && onEdit && !readOnly && (
        <AddRowButton
          label="Add details"
          align="start"
          onClick={() => {
            onEdit({ initialPage: 'details' });
            onClose();
          }}
        />
      )}
      {!readOnly && onDecideProgression
        ? suggestions?.map((suggestion) => {
            const entry = items.find((item) => item.id === suggestion.subtaskId);
            return entry?.progression ? (
              <ProgressionCard
                key={suggestion.subtaskId}
                suggestion={suggestion}
                name={entry.task}
                cadence={entry.progression.cadence}
                onDecide={(decision) => onDecideProgression(suggestion, decision)}
              />
            ) : null;
          })
        : null}
      {items.length > 0 && phases.isMultiPhase ? (
        <View className="-mb-1 flex-row items-center justify-between">
          <Text className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">
            {fieldTemplate && fieldTemplate.listLabel !== 'Checklist' ? fieldTemplate.listLabel : steps ? 'Steps' : 'Checklist'}
          </Text>
          <Text className="text-[13px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
            {completedCount} of {totalCount} done
          </Text>
        </View>
      ) : null}
      {items.length > 0 && !phases.isMultiPhase && fieldTemplate && fieldTemplate.listLabel !== 'Checklist' && (
        <Text className="-mb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">{fieldTemplate.listLabel}</Text>
      )}
      {items.length > 0 && (
        <View className="gap-2">
          {openItems.map(row)}
          {finishedItems.length > 0 && (
            <View testID="finished-steps" className="gap-2">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: finishedOpen }}
                onPress={() => setShowFinished((open) => !open)}
                className="min-h-[44px] flex-row items-center gap-2"
              >
                <Icon icon={finishedOpen ? IconChevronUp : IconChevronDown} size={16} strokeWidth={2.2} className="text-neutral-600 dark:text-neutral-400" />
                <Text className="text-[14px] font-bold text-neutral-600 dark:text-neutral-400">{`Done (${finishedItems.length})`}</Text>
              </Pressable>
              {finishedOpen && finishedItems.map(row)}
            </View>
          )}
        </View>
      )}
      {steps && !oneOff && openItems.length === 0 && onFinishTask && !readOnly && !task.activeUntil ? (
        <View testID="finish-task" className="rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
          <Text className="text-[14px] font-bold text-neutral-900 dark:text-white">Every step is done</Text>
          <Text className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">Finish this task to stop it repeating, or add more steps.</Text>
          <Button variant="secondary" size="md" className="mt-2.5 self-start" onPress={() => onFinishTask(task.id)}>
            Finish this task
          </Button>
        </View>
      ) : null}
      {steps && oneOff && openItems.length > 0 && onContinue && (readOnly || completedCount > 0) ? (
        <Button variant="secondary" size="md" fullWidth onPress={onContinue}>
          Continue on another day
        </Button>
      ) : null}
    </>
  );

  /** Everything rarer than Done, behind one ⋯ (iOS's own action sheet). */
  const moreActions: Array<{ label: string; destructive?: boolean; run: () => void }> = [
    ...(tracked && !done && onSnooze ? [{ label: 'Later today', run: () => onSnooze(task.id) }] : []),
    ...(onSkip && canSkip ? [{ label: skipped ? 'Restore this day' : 'Skip this day', run: () => onSkip(task.id) }] : []),
    ...(tracked && !done && onMissed ? [{ label: 'Mark as missed', destructive: true, run: () => onMissed(task.id, allIds) }] : []),
  ];
  function openMore() {
    const options = [...moreActions.map((a) => a.label), 'Cancel'];
    const destructive = moreActions.findIndex((a) => a.destructive);
    ActionSheetIOS.showActionSheetWithOptions(
      { options, cancelButtonIndex: options.length - 1, ...(destructive >= 0 ? { destructiveButtonIndex: destructive } : {}) },
      (index) => {
        const action = moreActions[index];
        if (!action) return;
        action.run();
        onClose();
      },
    );
  }
  const moreButton = moreActions.length ? (
    <IconButton label="More actions" variant="secondary" size="lg" onPress={openMore}>
      <Icon icon={IconDots} size={20} strokeWidth={2.2} className={ICON_BUTTON_TONE.secondary} />
    </IconButton>
  ) : null;

  const canFocus = tracked && !done && !!onStartFocus;
  // Working on it is the main action when there's a time or steps, or a session
  // is already under way. Ink, since green is for completing.
  const focusFirst = canFocus && (!!focusSession || focusLeads(task, items.length));
  const startButton = (size: 'lg' | 'xl') => (
    <Button
      variant="primary"
      size={size}
      className="min-w-0 flex-1"
      onPress={onStartFocus}
      icon={<Icon icon={IconPlayerPlayFilled} size={16} className={BUTTON_TEXT.primary} />}
    >
      {focusSession ? <FocusResumeLabel state={focusSession} size={size} /> : 'Start'}
    </Button>
  );
  const markDone = () => {
    completePrimary();
    onClose();
  };

  const actions: ReactNode = readOnly ? (
    skipToggle ? (
      <View className="mt-1 flex-row">{skipToggle}</View>
    ) : (
      <View className="mt-1 rounded-full bg-neutral-100 py-3 dark:bg-white/[0.04]">
        <Text className="text-center text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">Read-only — past day</Text>
      </View>
    )
  ) : (
    // One row: Start with Done beside it (or just Done, or Undo), and ⋯ for the rest.
    <View className="mt-1 flex-row items-center gap-2.5">
      {focusFirst ? startButton('lg') : null}
      {tracked ? (
        <Button
          variant={done || focusFirst ? 'secondary' : 'cta'}
          className={focusFirst ? 'shrink-0' : 'min-w-0 flex-1'}
          onPress={markDone}
          icon={
            <Icon icon={done ? IconArrowBackUp : IconCheck} size={18} strokeWidth={2.6} className={done || focusFirst ? BUTTON_TEXT.secondary : BUTTON_TEXT.cta} />
          }
        >
          {done ? 'Undo done' : doneLabel}
        </Button>
      ) : (
        <View className="flex-1" />
      )}
      {canFocus && !focusFirst ? (
        <IconButton label="Start focus" variant="secondary" size="lg" onPress={onStartFocus}>
          <Icon icon={IconPlayerPlay} size={20} strokeWidth={2.4} className={ICON_BUTTON_TONE.secondary} />
        </IconButton>
      ) : null}
      {moreButton}
    </View>
  );

  // The page's dock, iOS-toolbar style: the main action as a pill, the quieter
  // ones (focus, ⋯) together in one glass capsule beside it.
  const dock: ReactNode = readOnly ? (
    skipToggle ? (
      <View className="min-w-0 flex-1 flex-row">{skipToggle}</View>
    ) : (
      <View className="min-w-0 flex-1 rounded-full bg-neutral-100 py-3 dark:bg-white/[0.06]">
        <Text className="text-center text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">Read-only — past day</Text>
      </View>
    )
  ) : (
    <>
      {tracked ? (
        done ? (
          <DockPill
            label="Undo done"
            icon={IconArrowBackUp}
            onPress={() => {
              completePrimary();
              onClose();
            }}
          />
        ) : focusFirst ? (
          <>
            {startButton('xl')}
            <DockPill compact label={doneLabel} icon={IconCheck} onPress={markDone} />
          </>
        ) : (
          <View className="min-w-0 flex-1">
            <Button
              variant="cta"
              size="xl"
              fullWidth
              onPress={markDone}
              icon={<Icon icon={IconCheck} size={18} strokeWidth={2.6} className={BUTTON_TEXT.cta} />}
            >
              {doneLabel}
            </Button>
          </View>
        )
      ) : (
        <View className="flex-1" />
      )}
      {(canFocus && !focusFirst) || moreActions.length ? (
        <DockCapsule>
          {canFocus && !focusFirst ? (
            <DockButton label="Start focus" onPress={onStartFocus!}>
              <Icon icon={IconPlayerPlayFilled} size={20} className="text-neutral-900 dark:text-white" />
            </DockButton>
          ) : null}
          {moreActions.length ? (
            <DockButton label="More actions" onPress={openMore}>
              <Icon icon={IconDots} size={22} strokeWidth={2.2} className="text-neutral-900 dark:text-white" />
            </DockButton>
          ) : null}
        </DockCapsule>
      ) : null}
    </>
  );

  if (presentation === 'page') {
    return (
      <View className="flex-1 bg-white dark:bg-neutral-950">
        <DetailHeader
          title={task.title}
          onBack={onClose}
          actions={
            onEdit
              ? [
                  {
                    icon: IconEdit,
                    label: 'Edit task',
                    onClick: () => {
                      onEdit();
                      onClose();
                    },
                  },
                ]
              : undefined
          }
        />
        <ScrollView className="min-h-0 flex-1" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: dockHeight + 8 }}>
          <View className="gap-4 px-5 pb-4 pt-5">
            {summary}
            {checklist}
          </View>
        </ScrollView>
        <GlassDock onHeight={setDockHeight}>{dock}</GlassDock>
        {logSheet}
      </View>
    );
  }

  return (
    <View className="relative gap-4 px-5 pb-8 pt-5">
      <View className="absolute right-4 top-4 z-10 flex-row items-center gap-1">
        {onEdit && (
          <IconButton
            label="Edit task"
            variant="secondary"
            size="md"
            onPress={() => {
              onEdit();
              onClose();
            }}
          >
            <Icon icon={IconEdit} size={18} strokeWidth={2.2} className={ICON_BUTTON_TONE.secondary} />
          </IconButton>
        )}
        <IconButton label="Close" variant="secondary" size="md" onPress={onClose}>
          <Icon icon={IconX} size={18} strokeWidth={2.2} className={ICON_BUTTON_TONE.secondary} />
        </IconButton>
      </View>
      <View className="flex-row items-start gap-2.5 pr-9">
        {tracked && (
          <View className="mt-0.5">
            <TaskStatusCheckbox
              state={state}
              readOnly={readOnly}
              label={done ? 'Mark task not done' : 'Mark task done'}
              onClick={() => {
                completePrimary();
                onClose();
              }}
            />
          </View>
        )}
        <View className="min-w-0 flex-1">
          <Text className="truncate text-[20px] font-bold leading-tight text-neutral-900 dark:text-white">{task.title}</Text>
          <Text className="text-[13px] font-semibold text-neutral-600 dark:text-neutral-400">{eyebrow}</Text>
        </View>
      </View>
      {summary}
      {checklist}
      {actions}
      {logSheet}
    </View>
  );
}

/** "Resume · 12:40", ticking while the session runs. */
function FocusResumeLabel({ state, size }: { state: FocusState; size: 'lg' | 'xl' }) {
  const now = useNowTick(state.runningSince != null);
  // A component child isn't wrapped by Button, so it brings its own Text.
  return <Text numberOfLines={1} className={`${size === 'xl' ? 'text-[17px]' : 'text-[16px]'} font-semibold ${BUTTON_TEXT.primary}`} style={{ fontVariant: ['tabular-nums'] }}>Resume · {formatClock(totalElapsedMs(state, now))}</Text>;
}
