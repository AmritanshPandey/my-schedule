import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconArrowLeft, IconCheck, IconChevronDown, IconClock, IconCopy, IconCopyPlus, IconMinus, IconPlus, IconTrash } from '@tabler/icons-react-native';
import type { DayKey, Plan, ProgressTracker, Schedule, Task, TaskCategory, TaskRecurrence, TaskSlot, TaskTypeValue } from '@planr/core/lib/scheduleTypes';
import type { ScheduleEntry } from '@planr/core/lib/scheduleEntry';
import { DAYS, DAY_LABELS, DAY_FULL_LABELS } from '@planr/core/lib/scheduleConstants';
import { findAvailableSlots, suggestSlots } from '@planr/core/lib/availableSlots';
import { computeUsualTimeSlot } from '@planr/core/lib/usualTimeSlot';
import { mergeCandidates, findMergePartner } from '@planr/core/lib/taskMerge';
import { localISODate, formatDate } from '@planr/core/lib/dateUtils';
import { uid } from '@planr/core/lib/id';
import { getSlots, newTimesForTask } from '@planr/core/lib/taskMutations';
import { formatTimingChip, parseTaskTiming, type ParsedTiming } from '@planr/core/lib/taskTiming';
import { findMatchingBlock, guessTaskDefaults } from '@planr/core/lib/taskGuess';
import { displayToInputTime, inputToDisplayTime, parseTimeToMinutes, formatMinutes, minutesToInputTime } from '@planr/core/lib/timeUtils';
import { detailsDurationMinutes, detailsToFormValues, formValuesToDetails, showsStrengthFields, taskFieldTemplate } from '@planr/core/lib/taskFields';
import { resolveOccurrence } from '@planr/core/lib/taskOccurrence';
import { constrainTaskToPlanWindow } from '@planr/core/lib/planTaskWindow';
import { defaultSubtaskMode, subtaskModeOf, withoutMark, type SubtaskMode } from '@planr/core/lib/subtaskMode';
import { SUBTASK_MODE_HINT, SUBTASK_MODE_LABEL } from '@planr/core/lib/subtaskModeCopy';
import { validateTaskSlots } from '@planr/core/lib/scheduleRules';
import { buildTaskReviewContext, reviewTaskDraft, type BuilderHint } from '@planr/core/lib/intelligence/builderChecks';
import { haptic } from '../../lib/haptics';
import { getReminderSettings } from '../../lib/reminders';
import { REMINDER_LEAD_OPTIONS, leadLabel } from '@planr/core/lib/reminders';
import { ModalNestingContext, useModalTurn } from '../../lib/modalTurn';
import BottomSheet from '../ui/BottomSheet';
import SheetHeader from '../ui/SheetHeader';
import Button, { BUTTON_TEXT } from '../ui/Button';
import IconButton, { ICON_BUTTON_TONE } from '../ui/IconButton';
import Input, { FORM_LABEL, Textarea } from '../ui/Input';
import AddRowButton from '../ui/AddRowButton';
import SegmentedControl from '../ui/SegmentedControl';
import WeekdayPicker from '../ui/WeekdayPicker';
import { ChipRow, ChoiceChip } from '../ui/FormChips';
import DateInput from '../ui/DateInput';
import { typography } from '../ui/Typography';
import { Icon } from '../ui/Icon';
import { Text, type TextInputRef } from '../ui/Text';
import TimeSlotPicker, { type EditableSlot } from '../TimeSlotPicker';
import { CategorySelector } from './CategorySelector';
import CategorySheet, { type CategoryDraft } from '../category/CategorySheet';
import { PlanSelector } from './PlanSelector';
import SubtaskDraftRow from './SubtaskDraftRow';
import TaskDetailsFields from './TaskDetailsFields';
import TimingChip from './TimingChip';
import ExistingBlockOffer from './ExistingBlockOffer';
import { entryToSubtaskDraft, subtaskDraftToEntry, type SubtaskDraft } from '@planr/core/lib/subtaskDraft';
import BuilderHints from '../intelligence/BuilderHints';

export interface TaskSaveData {
  taskDraft: Omit<Task, 'id'>;
  taskId?: string;
  repeatDays: DayKey[];
  planItems: { planId: string; items: ScheduleEntry[] } | null;
  scope?: 'all' | 'occurrence';
  recurrence?: TaskRecurrence;
  perDaySlots?: Partial<Record<DayKey, TaskSlot[]>>;
}

const JS_DAYS: DayKey[] = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function weekdayOfISO(iso: string): DayKey {
  return JS_DAYS[new Date(iso + 'T00:00:00').getDay()];
}

function formatPlanRange(plan: Pick<Plan, 'startDate' | 'endDate'> | null): string {
  if (!plan || (!plan.startDate && !plan.endDate)) return '';
  if (plan.startDate && plan.endDate) return `${formatDate(plan.startDate)} – ${formatDate(plan.endDate)}`;
  if (plan.startDate) return `Starts ${formatDate(plan.startDate)}`;
  return `Ends ${formatDate(plan.endDate ?? '')}`;
}

export interface TaskSheetProps {
  mode: 'create' | 'edit';
  task?: Task | null;
  plans: Plan[];
  categories: TaskCategory[];
  /** Trackers, for a Finance task's "Log amount to". */
  trackers?: ProgressTracker[];
  onCreateCategory: (draft: CategoryDraft) => string;
  onUpdateCategory?: (id: string, draft: CategoryDraft) => void;
  onDeleteCategory?: (id: string) => void;
  categoryUsage?: ReadonlyMap<string, number>;
  activeDay: DayKey;
  activeDays?: DayKey[];
  activities?: Partial<Record<DayKey, Task[]>>;
  preferences?: Schedule['preferences'];
  isOpen: boolean;
  initialPlanId?: string | null;
  initialTaskType?: TaskTypeValue;
  initialStartTime?: string;
  initialEndTime?: string;
  occurrenceDateISO?: string;
  canEditOccurrence?: boolean;
  onClose: () => void;
  onSave: (data: TaskSaveData) => void;
  /** Add days or times to an existing task, keeping it one task. */
  onAddTimes?: (taskId: string, additions: Partial<Record<DayKey, TaskSlot[]>>) => void;
  /** A genuinely separate copy ("Copy of …"), a new task. */
  onMakeCopy?: (data: TaskSaveData) => void;
  /** Switch the form to editing an existing task ("Open it"). */
  onOpenTask?: (task: Task) => void;
  onCopySubtaskToTasks?: (entry: ScheduleEntry, targetTaskIds: string[]) => void;
  onDelete?: () => void;
  onResetOccurrence?: () => void;
  onMergeTask?: (taskId: string, partnerId: string) => void;
  onUnmergeTask?: (taskId: string) => void;
  presentation?: 'sheet' | 'page';
  /** Rendered over the page editor (inside its modal) — the shell's toast,
   *  which would otherwise sit unseen in the window underneath. */
  overlay?: ReactNode;
}

const SCOPE_OPTIONS = [
  { value: 'all', label: 'All days' },
  { value: 'occurrence', label: 'This day only' },
] as const satisfies readonly { value: 'all' | 'occurrence'; label: string }[];

const TYPE_OPTIONS = [
  { value: 'task', label: 'Task' },
  { value: 'session', label: 'Session' },
  { value: 'commitment', label: 'Commitment' },
] as const satisfies readonly { value: TaskTypeValue; label: string }[];

const PER_DAY_OPTIONS = [
  { value: 'same', label: 'Same every day' },
  { value: 'custom', label: 'Custom per day' },
] as const;

const REPEAT_OPTIONS = [
  { value: 'weekly', label: 'Weekly' },
  { value: 'interval', label: 'Multi-week' },
  { value: 'once', label: 'One-off' },
] as const;
const SUBTASK_MODE_OPTIONS = [
  { value: 'checklist', label: SUBTASK_MODE_LABEL.checklist },
  { value: 'steps', label: SUBTASK_MODE_LABEL.steps },
] as const satisfies readonly { value: SubtaskMode; label: string }[];

function isValidInputTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function toInputSlots(source: { startTime: string; endTime: string; slots?: TaskSlot[] }): EditableSlot[] {
  return getSlots(source).map((s) => ({ startTime: displayToInputTime(s.startTime), endTime: displayToInputTime(s.endTime) }));
}

function toDisplaySlots(slots: EditableSlot[]): TaskSlot[] {
  return slots.map((s) => ({ startTime: inputToDisplayTime(s.startTime), endTime: inputToDisplayTime(s.endTime) }));
}

function slotsAllValid(slots: EditableSlot[]): boolean {
  return slots.length > 0 && slots.every((s) => isValidInputTime(s.startTime) && isValidInputTime(s.endTime));
}

/** Free time on today starts from now; any other day, from its start. */
function slotSearchFrom(dateISO: string) {
  const now = new Date();
  return dateISO === localISODate(now) ? { notBeforeMinutes: now.getHours() * 60 + now.getMinutes() } : undefined;
}

/** "18:00" + 30 → "18:30", wrapping past midnight (24-hour input time). */
function plusMinutes(inputTime: string, minutes: number): string {
  const [h, m] = inputTime.split(':').map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Native port of components/task/TaskSheet.tsx — create/edit a task: type,
 * plan, title, category, "Occurs with" merging, note, same-vs-custom per-day
 * times, time slots with presets, repeat (weekly / multi-week / one-off),
 * active window, subtasks or session steps with the time-budget check,
 * "This day only" scoped edits, duplicate, and delete. Validation and the
 * saved shape match the web exactly (the shell's handlers are shared logic).
 */
/** What a guess replaced, so it can be put back. */
type GuessSnapshot = { fields: Set<string>; planId: string; categoryId: string; days: DayKey[]; slots: EditableSlot[]; same: boolean; perDay: Partial<Record<DayKey, EditableSlot[]>>; list?: SubtaskDraft[] };

export function TaskSheet({
  mode,
  task,
  plans,
  categories,
  trackers = [],
  onCreateCategory,
  onUpdateCategory,
  onDeleteCategory,
  categoryUsage,
  activeDay,
  activeDays,
  activities,
  preferences,
  isOpen,
  initialPlanId,
  initialTaskType,
  initialStartTime,
  initialEndTime,
  occurrenceDateISO,
  canEditOccurrence = false,
  onClose,
  onSave,
  onAddTimes,
  onMakeCopy,
  onOpenTask,
  onCopySubtaskToTasks,
  onDelete,
  onResetOccurrence,
  onMergeTask,
  onUnmergeTask,
  presentation = 'sheet',
  overlay,
}: TaskSheetProps) {
  const insets = useSafeAreaInsets();
  // The page editor is a root-level modal: it waits its turn on iOS (lib/modalTurn).
  const pageTurn = useModalTurn(presentation === 'page' && isOpen, 450);

  // ── Form state ─────────────────────────────────────────────────────────────
  const [planId, setPlanId] = useState('');
  const [taskType, setTaskType] = useState<TaskTypeValue>('task');
  const [title, setTitle] = useState('');
  // The title field is uncontrolled: it is handed its text only when the form
  // sets it (on open, or on switching edit scope), via `key` + `defaultValue`.
  // A controlled `value` is written back into the native field on every render,
  // stamped with the last keystroke JS has seen; when iOS is still holding the
  // change callbacks for keys already typed (as it does while the keyboard
  // moves, e.g. on the first hardware key), that write-back matches native's
  // event count and replaces the typed text: "Meet at 7-8pm" became "M".
  const [titleField, setTitleField] = useState({ key: 0, initial: '' });
  const resetTitle = useCallback((next: string) => {
    setTitle(next);
    setTitleField((f) => ({ key: f.key + 1, initial: next }));
  }, []);
  const [description, setDescription] = useState('');
  const [slots, setSlots] = useState<EditableSlot[]>([{ startTime: '', endTime: '' }]);
  const [sameEveryDay, setSameEveryDay] = useState(true);
  const [perDaySlots, setPerDaySlots] = useState<Partial<Record<DayKey, EditableSlot[]>>>({});
  const [editDay, setEditDay] = useState<DayKey>(activeDay);
  const [repeatDays, setRepeatDays] = useState<DayKey[]>([activeDay]);
  const [subtasks, setSubtasks] = useState<SubtaskDraft[]>([]);
  // Null until the user picks: the default follows one-off vs repeating.
  const [pickedMode, setPickedMode] = useState<SubtaskMode | null>(null);
  const [stepBuffer, setStepBuffer] = useState<number | undefined>(undefined);
  // Minutes before the start to remind; undefined = the Settings default.
  const [reminderLead, setReminderLead] = useState<number | undefined>(undefined);
  // Read when the sheet opens, so "Default" names what the default currently is.
  const defaultLead = useMemo(() => (isOpen ? getReminderSettings().leadMinutes ?? 0 : 0), [isOpen]);
  const [focusNewSubtask, setFocusNewSubtask] = useState(false);
  const [duplicateStep, setDuplicateStep] = useState<'idle' | 'picking'>('idle');
  const [duplicateDays, setDuplicateDays] = useState<DayKey[]>([]);
  const [editScope, setEditScope] = useState<'all' | 'occurrence'>('all');
  const [categoryId, setCategoryId] = useState<string>('');
  const [details, setDetails] = useState<Record<string, string>>({});
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<TaskCategory | null>(null);
  const [repeatMode, setRepeatMode] = useState<'weekly' | 'interval' | 'once'>('weekly');
  const [intervalWeeks, setIntervalWeeks] = useState(2);
  const [onceDate, setOnceDate] = useState('');
  const [activeFrom, setActiveFrom] = useState('');
  const [activeUntil, setActiveUntil] = useState('');

  const titleRef = useRef<TextInputRef | null>(null);

  // ── Faster adding (create only): typed times, guesses, the existing-block
  // offer. See @planr/core/lib/taskTiming.ts and taskGuess.ts.
  const isCreate = mode === 'create';
  const [timing, setTiming] = useState<{ parsed: ParsedTiming; before: { slots: EditableSlot[]; days: DayKey[] }; guess?: GuessSnapshot | null } | null>(null);
  const [timingOff, setTimingOff] = useState(false);
  const touchedRef = useRef<Set<string>>(new Set());
  const [touchedTick, setTouchedTick] = useState(0);
  const [guessNote, setGuessNote] = useState<string | null>(null);
  /** What guessed fields held before the first guess, so a title that stops matching puts them back. */
  const guessBeforeRef = useRef<GuessSnapshot | null>(null);
  const [settledTitle, setSettledTitle] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [addSlots, setAddSlots] = useState<EditableSlot[]>([{ startTime: '', endTime: '' }]);

  function markTouched(field: 'plan' | 'category' | 'note' | 'type' | 'list' | 'time' | 'days') {
    touchedRef.current.add(field);
    setTouchedTick((n) => n + 1);
    if (field === 'plan' || field === 'category') setGuessNote(null);
  }

  const baseDateISO = occurrenceDateISO || localISODate(new Date());

  const canScopeToOccurrence = mode === 'edit' && !!occurrenceDateISO && canEditOccurrence;
  const isOccurrenceScope = canScopeToOccurrence && editScope === 'occurrence';
  const occurrenceDateLabel = occurrenceDateISO
    ? new Date(occurrenceDateISO + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    : '';
  const hasOccurrenceOverride = !!(
    task &&
    occurrenceDateISO &&
    (() => {
      const ex = task.exceptions?.[occurrenceDateISO];
      return ex && (ex.title !== undefined || ex.startTime !== undefined || ex.endTime !== undefined || ex.description !== undefined);
    })()
  );

  // ── Initialise on open ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;

    if (mode === 'edit' && task) {
      const linkedPlan = plans.find((p) => p.id === task.planId);
      const selectedDays = activeDays && activeDays.length > 0 ? activeDays : [activeDay];
      setPlanId(task.planId);
      setTaskType(task.taskType ?? 'task');
      resetTitle(task.title);
      setDescription(task.description ?? '');
      const perDay: Partial<Record<DayKey, EditableSlot[]>> = {};
      for (const d of selectedDays) {
        const dayTask = activities?.[d]?.find((t) => t.id === task.id);
        perDay[d] = toInputSlots(dayTask ?? task);
      }
      const baseSlots = toInputSlots(task);
      const uniform = selectedDays.every((d) => JSON.stringify(perDay[d]) === JSON.stringify(baseSlots));
      setSlots(baseSlots);
      setPerDaySlots(perDay);
      setSameEveryDay(uniform);
      setEditDay(selectedDays.includes(activeDay) ? activeDay : selectedDays[0]);
      setRepeatDays(selectedDays);
      setCategoryId(task.categoryId ?? '');
      setDetails(detailsToFormValues(task.details));
      const taskSubtasks = task.subtasks ?? linkedPlan?.items ?? [];
      setSubtasks(taskSubtasks.map(entryToSubtaskDraft));
      setPickedMode(task.subtasks?.length ? subtaskModeOf(task) : null);
      setStepBuffer(task.stepBufferMinutes);
      setReminderLead(task.reminderLeadMinutes);
      const r = task.recurrence;
      if (r?.type === 'once') {
        setRepeatMode('once');
        setOnceDate(r.dateISO);
      } else if (r?.type === 'weekly' && r.interval > 1) {
        setRepeatMode('interval');
        setIntervalWeeks(r.interval);
        setOnceDate(baseDateISO);
      } else {
        setRepeatMode('weekly');
        setOnceDate(baseDateISO);
      }
      setActiveFrom(task.activeFrom ?? '');
      setActiveUntil(task.activeUntil ?? '');
    } else {
      const pid = initialPlanId ?? plans[0]?.id ?? '';
      setPlanId(pid);
      setTaskType(initialTaskType ?? 'task');
      resetTitle('');
      setDescription('');
      setSlots([{ startTime: initialStartTime ?? '', endTime: initialEndTime ?? '' }]);
      setPerDaySlots({});
      setSameEveryDay(true);
      setEditDay(activeDay);
      setRepeatDays([activeDay]);
      setSubtasks([]);
      setPickedMode(null);
      setStepBuffer(undefined);
      setReminderLead(undefined);
      const seedIcon = plans.find((p) => p.id === pid)?.emoji || '';
      setCategoryId(categories.find((c) => c.icon === seedIcon)?.id ?? '');
      setDetails({});
      setRepeatMode('weekly');
      setIntervalWeeks(2);
      setOnceDate(baseDateISO);
      setActiveFrom('');
      setActiveUntil('');
    }
    setFocusNewSubtask(false);
    setTiming(null);
    setTimingOff(false);
    touchedRef.current = new Set();
    setGuessNote(null);
    guessBeforeRef.current = null;
    setSettledTitle('');
    setMoreOpen(false);
    setDuplicateStep('idle');
    setEditScope('all');
    // As a sheet, the title is focused once the sheet is up (onPresented):
    // a keyboard raised mid-presentation isn't seen by the sheet's footer.
    if (mode === 'create' && presentation === 'page') setTimeout(() => titleRef.current?.focus(), 350);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyScope(scope: 'all' | 'occurrence') {
    setEditScope(scope);
    if (mode !== 'edit' || !task) return;
    const src = scope === 'occurrence' && occurrenceDateISO ? resolveOccurrence(task, occurrenceDateISO) : task;
    resetTitle(src.title);
    setDescription(src.description ?? '');
    if (scope === 'occurrence') {
      setSlots([{ startTime: displayToInputTime(src.startTime), endTime: displayToInputTime(src.endTime) }]);
    } else {
      setSlots(toInputSlots(task));
    }
  }

  function handleSelectPlan(plan: Plan) {
    setPlanId(plan.id);
  }

  // ── Subtask management ─────────────────────────────────────────────────────
  function addSubtask() {
    markTouched('list');
    setSubtasks((prev) => [...prev, { id: uid(), title: '', info: '', duration: '' }]);
    setFocusNewSubtask(true);
  }

  const updateSubtask = useCallback((id: string, updated: SubtaskDraft) => {
    setSubtasks((prev) => prev.map((s) => (s.id === id ? updated : s)));
  }, []);

  const removeSubtask = useCallback((id: string) => {
    setSubtasks((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const duplicateSubtask = useCallback((id: string) => {
    setSubtasks((prev) => {
      const i = prev.findIndex((s) => s.id === id);
      if (i === -1) return prev;
      const copy: SubtaskDraft = { ...prev[i], id: uid() };
      return [...prev.slice(0, i + 1), copy, ...prev.slice(i + 1)];
    });
  }, []);

  /** The web's drag-to-reorder, as move up/down. */
  const moveSubtask = useCallback((id: string, direction: 'up' | 'down') => {
    setSubtasks((prev) => {
      const i = prev.findIndex((s) => s.id === id);
      const j = direction === 'up' ? i - 1 : i + 1;
      if (i === -1 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }, []);

  const [copySubtaskId, setCopySubtaskId] = useState<string | null>(null);
  const [copyTargetIds, setCopyTargetIds] = useState<string[]>([]);

  const copyCandidates = useMemo(() => {
    const map = new Map<string, { id: string; title: string; planId: string }>();
    for (const day of DAYS) {
      for (const t of activities?.[day] ?? []) {
        if (t.id === task?.id) continue;
        if (!map.has(t.id)) map.set(t.id, { id: t.id, title: t.title, planId: t.planId });
      }
    }
    return [...map.values()];
  }, [activities, task?.id]);

  function openCopyToTask(id: string) {
    setCopySubtaskId(id);
    setCopyTargetIds([]);
  }

  function confirmCopyToTask() {
    if (!copySubtaskId || !onCopySubtaskToTasks || copyTargetIds.length === 0) return;
    const draft = subtasks.find((s) => s.id === copySubtaskId);
    if (draft && draft.title.trim()) onCopySubtaskToTasks(subtaskDraftToEntry(draft), copyTargetIds);
    setCopySubtaskId(null);
    setCopyTargetIds([]);
  }

  // ── Derived ────────────────────────────────────────────────────────────────
  const selectedPlan = plans.find((p) => p.id === planId) ?? null;

  const canCustomizePerDay = !isOccurrenceScope && repeatMode !== 'once' && repeatDays.length > 1;
  const perDayActive = canCustomizePerDay && !sameEveryDay;
  const showRepeatDays = !isOccurrenceScope && repeatMode !== 'once' && !perDayActive;
  const resolvedEditDay = repeatDays.includes(editDay) ? editDay : repeatDays[0] ?? activeDay;

  const editorSlots = perDayActive ? perDaySlots[resolvedEditDay] ?? slots : slots;
  function setEditorSlots(next: EditableSlot[]) {
    // A start with no end gets 30 minutes, so picking a start is enough to
    // save; before, Save stayed disabled with nothing saying an end was missing.
    next = next.map((slot, i) =>
      slot.startTime && !slot.endTime && !editorSlots[i]?.startTime ? { ...slot, endTime: plusMinutes(slot.startTime, 30) } : slot,
    );
    if (perDayActive) setPerDaySlots((prev) => ({ ...prev, [resolvedEditDay]: next }));
    else setSlots(next);
  }

  const suggestedSlots = useMemo(() => {
    if (!preferences) return undefined;
    const dayTasks = activities?.[resolvedEditDay] ?? activities?.[activeDay] ?? [];
    const gaps = findAvailableSlots(dayTasks, baseDateISO, preferences, slotSearchFrom(baseDateISO));
    const firstSlot = editorSlots[0];
    const start = firstSlot ? parseTimeToMinutes(firstSlot.startTime) : null;
    const end = firstSlot ? parseTimeToMinutes(firstSlot.endTime) : null;
    const activeDuration = start !== null && end !== null && end > start ? end - start : 30;
    return suggestSlots(gaps, activeDuration);
  }, [activities, resolvedEditDay, activeDay, baseDateISO, preferences, editorSlots]);

  const usualTimeSlot = useMemo(() => {
    if (!activities || !planId) return null;
    const candidate = computeUsualTimeSlot(activities, { categoryId: categoryId || undefined, planId }, task?.id);
    if (!candidate) return null;
    const dayTasks = activities[resolvedEditDay] ?? activities[activeDay] ?? [];
    const gaps = findAvailableSlots(dayTasks, baseDateISO, preferences, slotSearchFrom(baseDateISO));
    const fits = gaps.some((g) => candidate.startMinutes >= g.startMinutes && candidate.endMinutes <= g.endMinutes);
    return fits ? candidate : null;
  }, [activities, categoryId, planId, task?.id, resolvedEditDay, activeDay, baseDateISO, preferences]);

  // ── Builder intelligence ─────────────────────────────────────────────────
  // Evidence from this person's own record (builderChecks): a slot they
  // rarely finish in, sessions that are too long for them, a week they've
  // never completed. The schedule-wide models are built once per open; only
  // the cheap draft check re-runs as the form changes. Same rules as the PWA.
  const reviewContext = useMemo(() => {
    if (!isOpen || !activities) return null;
    // The checks read only plans, activities and preferences.
    return buildTaskReviewContext({ plans, activities, preferences } as unknown as Schedule);
  }, [isOpen, activities, plans, preferences]);

  const builderHints = useMemo(() => {
    if (!reviewContext || perDayActive || slots.length !== 1) return [];
    // A single date — one day of a recurring task, or a one-off — is checked
    // on that date alone (clashes and duplicates); a weekly task on its days.
    const dateISO = isOccurrenceScope ? occurrenceDateISO : repeatMode === 'once' ? onceDate || undefined : undefined;
    if (repeatMode === 'once' && !isOccurrenceScope && !dateISO) return [];
    return reviewTaskDraft(
      {
        title,
        taskType,
        days: dateISO ? [weekdayOfISO(dateISO)] : repeatDays,
        dateISO,
        startTime: slots[0].startTime,
        endTime: slots[0].endTime,
        taskId: mode === 'edit' ? task?.id : undefined,
      },
      reviewContext,
    );
  }, [reviewContext, isOccurrenceScope, occurrenceDateISO, onceDate, repeatMode, perDayActive, slots, title, taskType, repeatDays, mode, task?.id]);

  const clashHints = builderHints.filter((h) => h.id === 'task-overlap');
  const otherHints = builderHints.filter((h) => h.id !== 'task-overlap');

  function applyBuilderHint(hint: BuilderHint) {
    if (hint.action?.kind === 'set_time') {
      setSlots([{ startTime: hint.action.startTime, endTime: hint.action.endTime }]);
    }
  }

  const mergePartner = useMemo(() => (task ? findMergePartner(task, activities ?? {}) : null), [task, activities]);
  const mergeCandidateTasks = useMemo(() => {
    if (!task || task.mergeGroupId || !activities) return [];
    const dayTasks = activities[resolvedEditDay] ?? activities[activeDay] ?? [];
    return mergeCandidates(task, dayTasks);
  }, [activities, task, resolvedEditDay, activeDay]);

  const daysToValidate: EditableSlot[][] = isOccurrenceScope || !perDayActive ? [slots] : repeatDays.map((d) => perDaySlots[d] ?? slots);
  const allSlotsValidNow = daysToValidate.every(slotsAllValid);
  const timeError = allSlotsValidNow
    ? daysToValidate.map((ds) => validateTaskSlots(ds, { title: title.trim() || 'Task', day: activeDay })).find(Boolean) ?? null
    : null;

  const subtaskTotalMinutes = useMemo(() => {
    let total = 0;
    let any = false;
    for (const s of subtasks) {
      if (!s.title.trim()) continue;
      if (s.timeMinutes != null && s.timeMinutes > 0) {
        total += s.timeMinutes;
        any = true;
      }
    }
    return any ? total : null;
  }, [subtasks]);

  const stepCount = useMemo(() => subtasks.filter((s) => s.title.trim().length > 0).length, [subtasks]);
  const stepBufferTotalMinutes = taskType === 'session' && stepBuffer && stepCount > 1 ? stepBuffer * (stepCount - 1) : 0;
  const combinedStepMinutes = subtaskTotalMinutes != null || stepBufferTotalMinutes > 0 ? (subtaskTotalMinutes ?? 0) + stepBufferTotalMinutes : null;

  const allottedMinutes = useMemo(() => {
    let total = 0;
    for (const s of slots) {
      const start = parseTimeToMinutes(s.startTime);
      let end = parseTimeToMinutes(s.endTime);
      if (start == null || end == null) continue;
      if (end < start) end += 1440;
      if (end > start) total += end - start;
    }
    return total > 0 ? total : null;
  }, [slots]);

  const subtaskDurationError =
    taskType !== 'commitment' && combinedStepMinutes != null && allottedMinutes != null && combinedStepMinutes > allottedMinutes
      ? `${taskType === 'session' ? 'Steps' : 'Subtasks'} add up to ${formatMinutes(combinedStepMinutes)}${
          stepBufferTotalMinutes > 0 ? ` (incl. ${formatMinutes(stepBufferTotalMinutes)} buffer)` : ''
        }, but this task only has ${formatMinutes(allottedMinutes)}. Trim durations or extend the time.`
      : null;

  const showActiveWindow = !isOccurrenceScope && repeatMode !== 'once';
  const dateWindowError = showActiveWindow && activeFrom && activeUntil && activeFrom > activeUntil ? 'Start date must be on or before the end date.' : null;

  const repeatOk = isOccurrenceScope ? true : repeatMode === 'once' ? !!onceDate : repeatDays.length > 0;
  const isCommitment = taskType === 'commitment';
  const canSave =
    // Category is optional: it adds the icon and colour, but a brand-new
    // user has none, and requiring one blocked the very first task.
    (isCommitment || !!selectedPlan) &&
    title.trim().length > 0 &&
    allSlotsValidNow &&
    !timeError &&
    !subtaskDurationError &&
    !dateWindowError &&
    repeatOk;

  // Why Save is off, said next to it rather than left to guesswork.
  const saveHint = canSave
    ? null
    : title.trim().length === 0
      ? 'Add a title to save.'
      : !isCommitment && !selectedPlan
        ? 'Pick a plan to save.'
        : !allSlotsValidNow
          ? 'Set a start time to save.'
          : !repeatOk
            ? 'Pick at least one day to save.'
            : null;

  const fieldTemplate = useMemo(() => (categoryId ? taskFieldTemplate({ categoryId }, categories) : null), [categoryId, categories]);
  // Strength work, not cardio: its exercises open with sets and weight.
  const showStrength = taskType === 'task' && showsStrengthFields(categories.find((c) => c.id === categoryId));

  /** A duration field (prep + cook, study time…) sets the end time from the start. */
  function handleDetailChange(key: string, value: string) {
    const next = { ...details, [key]: value };
    setDetails(next);
    if (!fieldTemplate?.fields.some((f) => f.key === key && f.role === 'duration')) return;
    const total = detailsDurationMinutes(fieldTemplate, formValuesToDetails(fieldTemplate, next));
    if (!total || slots.length !== 1) return;
    const start = parseTimeToMinutes(slots[0].startTime);
    if (start === null) return;
    setSlots([{ ...slots[0], endTime: minutesToInputTime((start + total) % (24 * 60)) }]);
  }

  const subtaskMode: SubtaskMode = pickedMode ?? defaultSubtaskMode(repeatMode === 'once');

  function handleSave() {
    if (!canSave || (!isCommitment && !selectedPlan)) return;
    const validSubtasks = subtasks.filter((s) => s.title.trim().length > 0).map((draft) => subtaskDraftToEntry(draft));

    let recurrence: TaskRecurrence | undefined;
    let effectiveRepeatDays = repeatDays;
    if (repeatMode === 'once') {
      recurrence = { type: 'once', dateISO: onceDate };
      effectiveRepeatDays = [weekdayOfISO(onceDate)];
    } else if (repeatMode === 'interval') {
      recurrence = { type: 'weekly', interval: intervalWeeks, anchorISO: baseDateISO };
    }

    const baseDisplaySlots = toDisplaySlots(slots);
    const primary = baseDisplaySlots[0] ?? {
      startTime: inputToDisplayTime(slots[0]?.startTime ?? ''),
      endTime: inputToDisplayTime(slots[0]?.endTime ?? ''),
    };

    let perDaySlotsOut: Partial<Record<DayKey, TaskSlot[]>> | undefined;
    if (perDayActive) {
      perDaySlotsOut = {};
      for (const d of effectiveRepeatDays) perDaySlotsOut[d] = toDisplaySlots(perDaySlots[d] ?? slots);
    }

    const taskWindow = selectedPlan
      ? constrainTaskToPlanWindow(
          {
            activeFrom: showActiveWindow && activeFrom ? activeFrom : undefined,
            activeUntil: showActiveWindow && activeUntil ? activeUntil : undefined,
          },
          selectedPlan,
        )
      : { activeFrom: undefined, activeUntil: undefined };
    const taskDraft: Omit<Task, 'id'> = {
      title: savedTitle,
      description: description.trim() || undefined,
      startTime: primary.startTime,
      endTime: primary.endTime,
      slots: baseDisplaySlots.length > 1 ? baseDisplaySlots : undefined,
      categoryId: categoryId || undefined,
      planId: isCommitment ? '' : selectedPlan!.id,
      taskType,
      subtasks: mode === 'edit' ? validSubtasks : validSubtasks.length > 0 ? validSubtasks : undefined,
      subtaskMode: taskType === 'task' && validSubtasks.length > 0 ? subtaskMode : undefined,
      recurrence,
      activeFrom: taskWindow.activeFrom,
      activeUntil: taskWindow.activeUntil,
      stepBufferMinutes: taskType === 'session' && stepBuffer ? stepBuffer : undefined,
      reminderLeadMinutes: reminderLead,
      details: formValuesToDetails(fieldTemplate, details),
    };

    onSave({
      taskDraft,
      taskId: mode === 'edit' ? task?.id : undefined,
      repeatDays: effectiveRepeatDays,
      planItems: mode === 'create' && taskType === 'task' && selectedPlan && validSubtasks.length > 0 ? { planId: selectedPlan.id, items: validSubtasks } : null,
      scope: isOccurrenceScope ? 'occurrence' : 'all',
      recurrence,
      perDaySlots: perDaySlotsOut,
    });
  }

  function openDuplicatePicker() {
    setDuplicateDays([]);
    setAddSlots(editorSlots.length ? editorSlots : [{ startTime: '', endTime: '' }]);
    setDuplicateStep('picking');
  }

  /** "Add days or times": the picked days (or extra times on days it runs) join this task. */
  function confirmAddTimes() {
    if (!task || !onAddTimes || duplicateDays.length === 0) return;
    const display = toDisplaySlots(addSlots.filter((x) => x.startTime && x.endTime));
    if (display.length === 0) return;
    onAddTimes(task.id, Object.fromEntries(duplicateDays.map((d) => [d, display])));
    setDuplicateStep('idle');
  }

  // ── Typed times and days ─────────────────────────────────────────────────
  const timingContext = { dayStartTime: preferences?.dayStartTime, sleepHours: preferences?.sleepHours };

  /**
   * Put back the time and days from before a typed timing. When a guess had
   * filled them and that guess has since been dropped (the title moved on to
   * something else), go back past the guess too: "Gym" → "Gym 6-7" →
   * "Run 6-7" → "Run" must not end with Gym's time.
   */
  function clearTiming(t: NonNullable<typeof timing>) {
    const g = t.guess;
    if (g && guessBeforeRef.current !== g) {
      if (g.fields.has('time')) {
        setSlots(g.slots);
        setSameEveryDay(g.same);
        setPerDaySlots(g.perDay);
      } else setSlots(t.before.slots);
      setRepeatDays(g.fields.has('days') ? g.days : t.before.days);
      return;
    }
    restoreTiming(t.before);
  }

  function restoreTiming(before: { slots: EditableSlot[]; days: DayKey[] }) {
    setSlots(before.slots);
    setRepeatDays(before.days);
  }

  function handleTitleChange(next: string) {
    setTitle(next);
    if (!isCreate) return;
    if (!next.trim()) {
      if (timing) clearTiming(timing);
      setTiming(null);
      setTimingOff(false);
      return;
    }
    if (timingOff) return;
    const parsed = parseTaskTiming(next, timingContext);
    if (!parsed) {
      if (timing) {
        clearTiming(timing);
        setTiming(null);
      }
      return;
    }
    const before = timing?.before ?? { slots, days: repeatDays };
    if (parsed.startTime && parsed.endTime) {
      setSameEveryDay(true);
      setSlots([{ startTime: displayToInputTime(parsed.startTime), endTime: displayToInputTime(parsed.endTime) }]);
    } else {
      setSlots(before.slots);
    }
    setRepeatDays(parsed.days?.length ? parsed.days : before.days);
    setTiming({ parsed, before, guess: timing ? timing.guess : guessBeforeRef.current });
  }

  function undoTiming() {
    if (timing) clearTiming(timing);
    setTiming(null);
    setTimingOff(true);
  }
  function userSetTime() {
    setTiming(null);
    setTimingOff(true);
    markTouched('time');
  }
  function userSetDays() {
    setTiming(null);
    setTimingOff(true);
    markTouched('days');
  }

  const savedTitle = timing ? timing.parsed.title : title.trim();

  // ── Guesses from the user's own blocks ───────────────────────────────────
  const todayISOValue = localISODate(new Date());
  const scheduleLike = useMemo(
    () => ({ activities: activities ?? {}, plans, categories, preferences }) as unknown as Schedule,
    [activities, plans, categories, preferences],
  );

  useEffect(() => {
    if (!isOpen || !isCreate) return;
    const next = timing ? timing.parsed.title : title.trim();
    const t = setTimeout(() => setSettledTitle(next), 400);
    return () => clearTimeout(t);
  }, [title, timing, isOpen, isCreate]);

  const match = useMemo(
    () => (isOpen && isCreate && settledTitle ? findMatchingBlock((activities ?? {}) as Schedule['activities'], settledTitle, todayISOValue) : null),
    [isOpen, isCreate, settledTitle, activities, todayISOValue],
  );

  useEffect(() => {
    if (!isOpen || !isCreate || !settledTitle) return;
    const guess = guessTaskDefaults(scheduleLike, settledTitle, todayISOValue);
    const touched = touchedRef.current;
    if (guess.source === 'default') {
      // The title no longer matches a block: put back what the guess replaced.
      const before = guessBeforeRef.current;
      if (before) {
        if (before.fields.has('plan') && !touched.has('plan')) setPlanId(before.planId);
        if (before.fields.has('category') && !touched.has('category')) setCategoryId(before.categoryId);
        if (before.fields.has('days') && !touched.has('days') && !timing?.parsed.days) setRepeatDays(before.days);
        if (before.fields.has('time') && !touched.has('time') && !timing?.parsed.startTime) {
          setSlots(before.slots);
          setSameEveryDay(before.same);
          setPerDaySlots(before.perDay);
        }
        if (before.list) setSubtasks((cur) => (cur === before.list ? [] : cur));
        guessBeforeRef.current = null;
      }
      setGuessNote(null);
      return;
    }
    if (!guessBeforeRef.current) {
      guessBeforeRef.current = { fields: new Set(), planId, categoryId, days: repeatDays, slots, same: sameEveryDay, perDay: perDaySlots };
    }
    const applying = guessBeforeRef.current.fields;
    // Days and time come only from an exact match: a weaker guess hands back
    // whatever an earlier, exact one set.
    if (guess.source !== 'match') {
      const before = guessBeforeRef.current;
      if (applying.has('days') && !touched.has('days') && !timing?.parsed.days) setRepeatDays(before.days);
      if (applying.has('time') && !touched.has('time') && !timing?.parsed.startTime) {
        setSlots(before.slots);
        setSameEveryDay(before.same);
        setPerDaySlots(before.perDay);
      }
      if (before.list) {
        const guessedList = before.list;
        setSubtasks((cur) => (cur === guessedList ? [] : cur));
        before.list = undefined;
      }
      applying.delete('days');
      applying.delete('time');
    }
    let applied = false;
    if (guess.planId && !initialPlanId && !touched.has('plan') && guess.planId !== planId) {
      setPlanId(guess.planId);
      applying.add('plan');
      applied = true;
    }
    // A guessed category comes with its plan: never against a pinned or hand-picked plan.
    const planGuessed = !!guess.planId && !initialPlanId && !touched.has('plan');
    if (!touched.has('category') && (planGuessed || !guess.planId || guess.planId === planId)) {
      const category = guess.source === 'last-plan'
        ? categories.find((c) => c.icon === plans.find((p) => p.id === guess.planId)?.emoji)?.id ?? ''
        : guess.categoryId ?? '';
      if (category !== categoryId) {
        setCategoryId(category);
        applying.add('category');
        applied = true;
      }
    }
    if (guess.source === 'match') {
      if (guess.days && !touched.has('days') && !timing?.parsed.days) {
        setRepeatDays(guess.days);
        applying.add('days');
        applied = true;
      }
      if (guess.slots?.length && !initialStartTime && !touched.has('time') && !timing?.parsed.startTime) {
        const asInput = (list: TaskSlot[]) => toInputSlots({ startTime: list[0].startTime, endTime: list[0].endTime, slots: list });
        setSlots(asInput(guess.slots));
        if (guess.uniform === false && guess.perDaySlots) {
          // Different times on different days: carry each day's own.
          setSameEveryDay(false);
          setPerDaySlots(Object.fromEntries(Object.entries(guess.perDaySlots).map(([d, list]) => [d, asInput(list!)])));
        } else {
          setSameEveryDay(true);
        }
        applying.add('time');
        applied = true;
      }
      if (guess.subtasks?.length && subtasks.length === 0) {
        const list = guess.subtasks.map(entryToSubtaskDraft);
        setSubtasks(list);
        guessBeforeRef.current.list = list;
      }
    }
    if (applied) {
      setGuessNote(
        guess.source === 'match' ? `Suggested from your "${match?.task.title.trim() ?? settledTitle}" block`
          : guess.source === 'similar' ? 'Plan and category suggested from a similar block'
            : 'Suggested: the plan you last added to',
      );
    } else {
      setGuessNote(null);
    }
  }, [settledTitle]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The existing-block offer ─────────────────────────────────────────────
  const offer = useMemo(() => {
    if (!match || !onAddTimes || repeatMode !== 'weekly') return null;
    if (['plan', 'category', 'list', 'note', 'type'].some((f) => touchedRef.current.has(f))) return null;
    if (taskType !== (match.task.taskType ?? 'task')) return null;
    const additions: Partial<Record<DayKey, TaskSlot[]>> = {};
    for (const day of repeatDays) {
      const daySlots = (perDayActive ? perDaySlots[day] ?? slots : slots).filter((x) => x.startTime && x.endTime);
      if (daySlots.length === 0) return null;
      additions[day] = toDisplaySlots(daySlots);
    }
    const name = match.task.title.trim();
    const fresh = newTimesForTask(scheduleLike, match.task.id, additions);
    const newDays = DAYS.filter((d) => fresh[d]);
    const time = (slot: TaskSlot) => formatTimingChip({ title: '', matched: '', ...slot });
    if (newDays.length === 0) {
      if (!onOpenTask) return null;
      // A block with different times per day is named by its days alone.
      const sameTimes = new Set(match.days.map((d) => JSON.stringify(match.perDaySlots[d]))).size <= 1;
      const first = sameTimes ? match.perDaySlots[match.days[0]]?.[0] : undefined;
      const runs = formatTimingChip({ title: '', matched: '', days: match.days });
      return { message: `${name} already runs ${runs}${first ? ` ${time(first)}` : ''}.`, actionLabel: 'Open it', onAction: () => onOpenTask(match.task) };
    }
    const names = newDays.map((d) => DAY_FULL_LABELS[d]);
    const dayList = names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return {
      message: `Add ${dayList} ${time(fresh[newDays[0]]![0])} to your ${name}?`,
      actionLabel: 'Add',
      onAction: () => onAddTimes(match.task.id, fresh),
    };
    // touchedTick: a hand edit to plan, category, list, note or type hides the offer.
  }, [match, onAddTimes, onOpenTask, repeatMode, taskType, repeatDays, perDayActive, perDaySlots, slots, scheduleLike, touchedTick]); // eslint-disable-line react-hooks/exhaustive-deps

  function confirmDuplicate() {
    if (!canSave || !selectedPlan || !onMakeCopy) return;
    const validSubtasks = subtasks.filter((s) => s.title.trim().length > 0).map((draft) => subtaskDraftToEntry(draft));
    const dupSlots = toDisplaySlots(slots);
    onMakeCopy({
      taskDraft: {
        title: `Copy of ${title.trim()}`,
        description: description.trim() || undefined,
        startTime: dupSlots[0]?.startTime ?? '',
        endTime: dupSlots[0]?.endTime ?? '',
        slots: dupSlots.length > 1 ? dupSlots : undefined,
        categoryId: categoryId || undefined,
        planId: selectedPlan.id,
        taskType,
        // A copy is new work: nothing in it is finished yet.
        subtasks: validSubtasks.length > 0 ? validSubtasks.map(withoutMark) : undefined,
        subtaskMode: taskType === 'task' && validSubtasks.length > 0 ? subtaskMode : undefined,
        details: formValuesToDetails(fieldTemplate, details),
      },
      taskId: undefined,
      repeatDays: duplicateDays.length > 0 ? duplicateDays : repeatDays,
      planItems: null,
    });
    setDuplicateStep('idle');
  }

  const eyebrow = mode === 'create' ? 'Add' : 'Edit';
  const headingTitle = mode === 'create' ? 'New task' : task?.title ?? 'Task';
  const saveLabel = mode === 'create' ? 'Add task' : isOccurrenceScope ? 'Save this day' : 'Save changes';

  // ── Duplicate day-picker ───────────────────────────────────────────────────
  const duplicatePicker = (
    <View className="px-5 pb-6 pt-4">
      <View className="mb-5 flex-row items-center gap-3">
        <IconButton label="Back" variant="secondary" size="md" onPress={() => setDuplicateStep('idle')}>
          <Icon icon={IconArrowLeft} size={18} strokeWidth={2} className="text-neutral-600 dark:text-neutral-300" />
        </IconButton>
        <Text className="text-[18px] font-bold text-neutral-900 dark:text-white">Add days or times</Text>
      </View>
      <Text className="mb-5 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
        They join {title.trim() || 'this task'}: one task, with each day and time you add.
      </Text>
      <View className="mb-5">
        <Text className={`mb-2.5 ${typography.eyebrow}`}>Days</Text>
        <WeekdayPicker selected={duplicateDays} onChange={setDuplicateDays} allowEmpty />
      </View>
      <View className="mb-6">
        <TimeSlotPicker slots={addSlots} onSlotsChange={setAddSlots} />
      </View>
      {onAddTimes ? (
        <Button fullWidth onPress={confirmAddTimes} disabled={duplicateDays.length === 0 || !addSlots.some((x) => x.startTime && x.endTime)}>
          <Icon icon={IconPlus} size={16} strokeWidth={2.5} className={BUTTON_TEXT.primary} />
          Add days or times
        </Button>
      ) : null}
      {onMakeCopy ? (
        <Button fullWidth variant="ghost" className="mt-2" onPress={confirmDuplicate}>
          <Icon icon={IconCopy} size={15} className="text-neutral-700 dark:text-neutral-200" />
          Make a separate copy
        </Button>
      ) : null}
    </View>
  );

  const scopeSection = (
    <>
      {canScopeToOccurrence && (
        <View>
          <Text className={FORM_LABEL}>Apply changes to</Text>
          <SegmentedControl ariaLabel="Apply changes to" options={SCOPE_OPTIONS} value={editScope} onChange={applyScope} />
          {isOccurrenceScope && (
            <Text className="mt-2 text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
              Changes apply only to {occurrenceDateLabel} — title, time & note.
              {hasOccurrenceOverride && onResetOccurrence ? (
                <Text
                  accessibilityRole="button"
                  onPress={() => {
                    haptic('light');
                    onResetOccurrence();
                  }}
                  className="font-semibold text-emerald-600 dark:text-emerald-400"
                >
                  {' '}
                  Reset this day
                </Text>
              ) : null}
            </Text>
          )}
        </View>
      )}
    </>
  );
  const typeSection = (
    <>
      {!isOccurrenceScope && (
        <View>
          <Text className={FORM_LABEL}>Type</Text>
          <SegmentedControl ariaLabel="Task type" options={TYPE_OPTIONS} value={taskType} onChange={(t) => { markTouched('type'); setTaskType(t); }} />
          {/* Every type says what it is, so the choice isn't jargon to a newcomer. */}
          <Text className="mt-2 text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
            {taskType === 'commitment'
              ? 'Blocks your calendar but is never tracked — no checkbox, and it stays out of your streak, consistency and completion stats.'
              : taskType === 'session'
                ? 'A timed block made of steps, like a workout or a study set, checked off as you go.'
                : 'Something to get done. Check it off when it is.'}
          </Text>
        </View>
      )}
    </>
  );
  const planSection = (
    <>
      {!isOccurrenceScope && !isCommitment && <PlanSelector plans={plans} selectedId={planId} onSelect={(p) => { markTouched('plan'); handleSelectPlan(p); }} />}
    </>
  );
  const titleSection = (
    <View>
            <Input
              key={titleField.key}
              ref={titleRef}
              label="Title"
              defaultValue={titleField.initial}
              onChangeText={handleTitleChange}
              placeholder="What are you working on?"
              onSubmitEditing={handleSave}
              autoComplete="off"
              returnKeyType="done"
              accessibilityLabel="Task title"
            />
      {isCreate && timing ? <TimingChip label={formatTimingChip(timing.parsed)} onUndo={undoTiming} /> : null}
      {offer ? <ExistingBlockOffer message={offer.message} actionLabel={offer.actionLabel} onAction={offer.onAction} /> : null}
    </View>
  );
  const categorySection = (
    <>
      {!isOccurrenceScope && (
        <CategorySelector
          categories={categories}
          selectedId={categoryId}
          onSelect={(category) => { markTouched('category'); setCategoryId(category.id); }}
          onClear={() => { markTouched('category'); setCategoryId(''); }}
          onCreate={() => {
            setEditingCategory(null);
            setCategorySheetOpen(true);
          }}
          onEdit={
            onUpdateCategory
              ? (category) => {
                  setEditingCategory(category);
                  setCategorySheetOpen(true);
                }
              : undefined
          }
          onDelete={
            onDeleteCategory
              ? (category) => {
                  onDeleteCategory(category.id);
                  if (categoryId === category.id) setCategoryId('');
                }
              : undefined
          }
          usage={categoryUsage}
          optional
          emptyLabel={isCommitment ? undefined : 'None (adds an icon and colour)'}
        />
      )}
    </>
  );
  const detailsSection = (
    <>
      {!isOccurrenceScope && fieldTemplate && taskType !== 'commitment' && (
        <TaskDetailsFields
          template={fieldTemplate}
          values={details}
          onChange={handleDetailChange}
          trackers={trackers.filter((t) => !selectedPlan || t.planId === selectedPlan.id)}
        />
      )}
    </>
  );
  const occursSection = (
    <>
      {!isOccurrenceScope && task && (onMergeTask || onUnmergeTask) && (
        <View>
          <Text className={FORM_LABEL}>Occurs with</Text>
          {mergePartner ? (
            <View className="flex-row items-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 dark:border-white/10">
              <Text className="min-w-0 flex-1 truncate text-[14px] font-semibold text-neutral-800 dark:text-neutral-200">{mergePartner.title}</Text>
              {onUnmergeTask && (
                <Pressable accessibilityRole="button" onPress={() => onUnmergeTask(task.id)} className="shrink-0">
                  <Text className="text-[12.5px] font-bold text-rose-600 dark:text-rose-400">Unmerge</Text>
                </Pressable>
              )}
            </View>
          ) : onMergeTask && mergeCandidateTasks.length > 0 ? (
            <View className="flex-row flex-wrap gap-1.5">
              {mergeCandidateTasks.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  onPress={() => onMergeTask(task.id, c.id)}
                  className="rounded-full border border-neutral-200 px-3 py-1.5 active:bg-neutral-50 dark:border-white/10 dark:active:bg-white/[0.04]"
                >
                  <Text className="text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-300">+ {c.title}</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Text className="text-[13px] text-neutral-400 dark:text-neutral-500">No overlapping tasks scheduled</Text>
          )}
        </View>
      )}
    </>
  );
  const noteSection = (
    <>
      <Textarea label="Note (optional)" value={description} onChangeText={(v) => { markTouched('note'); setDescription(v); }} placeholder="Short note or context…" autoComplete="off" accessibilityLabel="Task note" />
    </>
  );
  const perDaySection = (
    <>
      {canCustomizePerDay && (
        <View>
          <Text className={FORM_LABEL}>Schedule</Text>
          <SegmentedControl
            ariaLabel="Schedule"
            options={PER_DAY_OPTIONS}
            value={sameEveryDay ? 'same' : 'custom'}
            onChange={(value) => setSameEveryDay(value === 'same')}
          />
          {perDayActive && (
            <View accessibilityRole="radiogroup" accessibilityLabel="Day to edit" className="mt-3 flex-row gap-1.5">
              {DAYS.filter((d) => repeatDays.includes(d)).map((day) => {
                const on = resolvedEditDay === day;
                return (
                  <Pressable
                    key={day}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={DAY_FULL_LABELS[day]}
                    onPress={() => setEditDay(day)}
                    className={`h-11 min-w-0 flex-1 items-center justify-center rounded-full border ${
                      on ? 'border-neutral-900 bg-neutral-900 dark:border-white dark:bg-white' : 'border-neutral-200 bg-white dark:border-white/10 dark:bg-white/[0.04]'
                    }`}
                  >
                    <Text numberOfLines={1} className={`w-full text-center text-[14px] font-semibold ${on ? 'text-white dark:text-neutral-900' : 'text-neutral-700 dark:text-neutral-200'}`}>{DAY_LABELS[day]}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      )}
    </>
  );
  const timeSection = (
    <>
      <View>
        <TimeSlotPicker slots={editorSlots} onSlotsChange={(next) => { userSetTime(); setEditorSlots(next); }} suggestedSlots={suggestedSlots} usualTimeSlot={usualTimeSlot} />
        {timeError && <Text className="mt-2 text-[12px] font-semibold text-rose-500 dark:text-rose-400">{timeError.message}</Text>}
        {/* A clash sits with the time that causes it. */}
        <BuilderHints hints={clashHints} onAction={applyBuilderHint} />
      </View>
    </>
  );
  const reminderSection = (
    <>
      {/* When this task's reminder comes — the whole task's setting, so not
          offered while editing a single day. */}
      {!isOccurrenceScope && (
        <ChipRow label="Reminder">
          {/* A chip equal to the default would only repeat it — unless this task
              already chose it explicitly. */}
          {[undefined, ...REMINDER_LEAD_OPTIONS.filter((m) => m !== defaultLead || reminderLead === m)].map((m) => (
            <ChoiceChip
              key={m ?? 'default'}
              active={reminderLead === m}
              label={m === undefined ? `Default (${leadLabel(defaultLead).toLowerCase()})` : m === 0 ? 'At start' : `${m}m before`}
              onPress={() => {
                haptic('light');
                setReminderLead(m);
              }}
            />
          ))}
        </ChipRow>
      )}
    </>
  );
  const otherHintsSection = (
    <>
      <BuilderHints hints={otherHints} onAction={applyBuilderHint} />
    </>
  );
  const activeSection = (
    <>
      {showActiveWindow && (
        <View className="gap-2">
          <View className="mb-1.5 flex-row items-baseline justify-between gap-2">
            <Text className={typography.eyebrow}>Active dates (optional)</Text>
            {selectedPlan && formatPlanRange(selectedPlan) ? (
              <Text className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">Plan: {formatPlanRange(selectedPlan)}</Text>
            ) : null}
          </View>
          <View className="flex-row gap-2">
            <View className="flex-1">
              <DateInput label="Starts" value={activeFrom} max={activeUntil || undefined} onChange={setActiveFrom} placeholder="Any" />
            </View>
            <View className="flex-1">
              <DateInput label="Ends" value={activeUntil} min={activeFrom || undefined} onChange={setActiveUntil} placeholder="Any" />
            </View>
          </View>
          {!!(activeFrom || activeUntil) && (
            <View className="flex-row items-center justify-between">
              <Text className="text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">Only shows on the schedule within this range.</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setActiveFrom('');
                  setActiveUntil('');
                }}
              >
                <Text className="text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">Clear</Text>
              </Pressable>
            </View>
          )}
          {dateWindowError && <Text className="text-[12px] font-semibold text-rose-500 dark:text-rose-400">{dateWindowError}</Text>}
        </View>
      )}
    </>
  );
  const listSection = (
    <>
      {!isOccurrenceScope && taskType !== 'commitment' && (
        <View className="gap-3">
          <Text className={typography.eyebrow}>{taskType === 'session' ? 'Session steps' : fieldTemplate?.listLabel ?? 'Subtasks'}</Text>
          {/* What a tick means. Only once there is something to tick. */}
          {taskType === 'task' && stepCount > 0 && (
            <View testID="subtask-mode">
              <SegmentedControl<SubtaskMode>
                ariaLabel="What happens to ticked subtasks"
                options={SUBTASK_MODE_OPTIONS}
                value={subtaskMode}
                onChange={(next) => {
                  haptic('light');
                  setPickedMode(next);
                }}
              />
              <Text className="mt-1.5 text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">{SUBTASK_MODE_HINT[subtaskMode]}</Text>
            </View>
          )}
          {subtasks.map((s, i) => (
            <SubtaskDraftRow
              key={s.id}
              draft={s}
              autoFocus={focusNewSubtask && i === subtasks.length - 1}
              showDeadline={taskType === 'task'}
              itemFields={taskType === 'task' ? fieldTemplate?.itemFields : undefined}
              showStrength={showStrength}
              onChange={updateSubtask}
              onDelete={removeSubtask}
              onDuplicate={duplicateSubtask}
              onMove={moveSubtask}
              canMoveUp={i > 0}
              canMoveDown={i < subtasks.length - 1}
              onCopyToTask={onCopySubtaskToTasks && copyCandidates.length > 0 ? openCopyToTask : undefined}
            />
          ))}
          <AddRowButton label={taskType === 'session' ? 'Add step' : fieldTemplate ? `Add ${fieldTemplate.itemLabel}` : 'Add subtask'} onClick={addSubtask} />

          {taskType === 'session' && stepCount > 0 && (
            <ChipRow label="Buffer between steps">
              {[0, 1, 2, 5, 10].map((m) => (
                <ChoiceChip
                  key={m}
                  active={(stepBuffer ?? 0) === m}
                  label={m === 0 ? 'None' : `${m}m`}
                  onPress={() => {
                    haptic('light');
                    setStepBuffer(m === 0 ? undefined : m);
                  }}
                />
              ))}
            </ChipRow>
          )}

          {(stepCount > 0 || combinedStepMinutes != null) && (
            <View
              className={`flex-row items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
                subtaskDurationError
                  ? 'border-rose-300/60 bg-rose-50/60 dark:border-rose-400/25 dark:bg-rose-500/[0.06]'
                  : 'border-blue-200/60 bg-blue-50/50 dark:border-blue-400/20 dark:bg-blue-500/[0.06]'
              }`}
            >
              <View className="flex-1 flex-row items-center gap-1.5">
                <Icon icon={IconClock} size={13} strokeWidth={2.2} className={subtaskDurationError ? 'text-rose-500 dark:text-rose-400' : 'text-blue-500 dark:text-blue-400'} />
                <Text className="flex-1 text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">
                  Total {taskType === 'session' ? 'step' : 'subtask'} time
                  {stepBufferTotalMinutes > 0 ? ` (incl. ${formatMinutes(stepBufferTotalMinutes)} buffer)` : ''}
                </Text>
              </View>
              <Text
                className={`text-[13px] font-extrabold tabular-nums ${subtaskDurationError ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'}`}
              >
                {combinedStepMinutes != null ? formatMinutes(combinedStepMinutes) : '—'}
                {allottedMinutes != null ? <Text className="text-neutral-500 dark:text-neutral-400"> / {formatMinutes(allottedMinutes)}</Text> : null}
              </Text>
            </View>
          )}
          {subtaskDurationError && <Text className="text-[12px] font-semibold text-rose-500 dark:text-rose-400">{subtaskDurationError}</Text>}
        </View>
      )}
    </>
  );

  // Which days it runs, or its one date. The repeat mode itself lives under More.
  const daysSection = !isOccurrenceScope ? (
    repeatMode === 'once' ? (
      <DateInput label="Date" value={onceDate} onChange={setOnceDate} />
    ) : showRepeatDays ? (
      <View>
        <Text className={FORM_LABEL}>{repeatMode === 'interval' ? `Every ${intervalWeeks} weeks on` : 'When'}</Text>
        <WeekdayPicker selected={repeatDays} onChange={(d) => { userSetDays(); setRepeatDays(d); }} allDaysOption fallbackDay={activeDay} />
      </View>
    ) : null
  ) : null;

  // Weekly, multi-week or one-off. Weekly is the default, so this sits under More.
  const repeatModeSection = !isOccurrenceScope ? (
    <View className="gap-2">
      <Text className={FORM_LABEL}>Repeat</Text>
      <SegmentedControl ariaLabel="Repeat" options={REPEAT_OPTIONS} value={repeatMode} onChange={setRepeatMode} />
      {repeatMode === 'interval' && (
        <View className="flex-row items-center gap-2 pt-1">
          <Text className="text-[13px] text-neutral-500 dark:text-neutral-400">Every</Text>
          <IconButton label="Fewer weeks" size="sm" onPress={() => setIntervalWeeks((n) => Math.max(2, n - 1))} disabled={intervalWeeks <= 2}>
            <Icon icon={IconMinus} size={16} strokeWidth={2.5} className={ICON_BUTTON_TONE.secondary} />
          </IconButton>
          <Text className="w-6 text-center text-[16px] font-bold tabular-nums text-neutral-900 dark:text-white">{intervalWeeks}</Text>
          <IconButton label="More weeks" size="sm" onPress={() => setIntervalWeeks((n) => Math.min(8, n + 1))} disabled={intervalWeeks >= 8}>
            <Icon icon={IconPlus} size={16} strokeWidth={2.5} className={ICON_BUTTON_TONE.secondary} />
          </IconButton>
          <Text className="text-[13px] text-neutral-500 dark:text-neutral-400">weeks</Text>
        </View>
      )}
    </View>
  ) : null;

  // The list sits in the open when the category names it, for a session, or once it has items.
  const listInOpen = !isOccurrenceScope && taskType !== 'commitment' &&
    (taskType === 'session' || (fieldTemplate != null && fieldTemplate.listLabel !== 'Checklist') || subtasks.length > 0);

  const moreSummary = [
    taskType !== 'task' ? (taskType === 'session' ? 'Session' : 'Commitment') : null,
    repeatMode === 'once' ? 'One-off' : repeatMode === 'interval' ? `Every ${intervalWeeks} weeks` : null,
    description.trim() ? 'note' : null,
    reminderLead !== undefined ? 'reminder' : null,
    // Saving fills the plan's own start in; only dates the user chose count.
    (activeFrom && activeFrom !== selectedPlan?.startDate) || (activeUntil && activeUntil !== selectedPlan?.endDate) ? 'dates' : null,
    Object.values(details).some((v) => v.trim()) ? 'details' : null,
    mergePartner ? 'paired' : null,
  ].filter(Boolean) as string[];
  const moreVisible = moreOpen || moreSummary.length > 0;

  // ── Main form ──────────────────────────────────────────────────────────────
  const formBody = (
    <View className="mt-4 gap-7">
      {scopeSection}
      {titleSection}
      {daysSection}
      {perDaySection}
      {timeSection}
      {!isOccurrenceScope && (
        <View className="gap-2">
          {guessNote ? <Text className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">{guessNote}</Text> : null}
          <View className="gap-7">
            {planSection}
            {categorySection}
          </View>
        </View>
      )}
      {listInOpen && listSection}
      {otherHintsSection}
      {!isOccurrenceScope && (
        <View>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: moreVisible }}
            onPress={() => setMoreOpen(!moreVisible)}
            className="min-h-11 flex-row items-center justify-between px-1"
          >
            <Text className="flex-1 text-[14px] font-semibold text-neutral-700 dark:text-neutral-300">
              More
              <Text className="font-medium text-neutral-500 dark:text-neutral-400">
                {moreSummary.length ? ` · ${moreSummary.join(' · ')}` : ' · type, note, reminder, dates'}
              </Text>
            </Text>
            <Icon icon={IconChevronDown} size={16} strokeWidth={2} className={`text-neutral-500 ${moreVisible ? 'rotate-180' : ''}`} />
          </Pressable>
          {moreVisible && (
            <View className="mt-4 gap-7">
              {typeSection}
              {detailsSection}
              {noteSection}
              {reminderSection}
              {repeatModeSection}
              {activeSection}
              {occursSection}
              {!listInOpen && listSection}
            </View>
          )}
        </View>
      )}
      {isOccurrenceScope && noteSection}
    </View>
  );

  const footer = (
    <View className="flex-row flex-wrap items-center gap-2">
      {!!saveHint && (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={title.trim() ? undefined : 'button'}
          onPress={title.trim() ? undefined : () => titleRef.current?.focus()}
          className="w-full text-center text-[12px] font-medium text-neutral-500 dark:text-neutral-400"
        >
          {saveHint}
        </Text>
      )}
      <Button className="min-w-0 flex-1" onPress={handleSave} disabled={!canSave}>
        <Icon icon={IconCheck} size={18} strokeWidth={2.5} className={BUTTON_TEXT.primary} />
        {saveLabel}
      </Button>
      {mode === 'edit' && !isOccurrenceScope && (onAddTimes || onMakeCopy) && (
        <Button
          variant="secondary"
          onPress={openDuplicatePicker}
          disabled={!canSave}
          accessibilityLabel="Add days or times"
          className="h-12 w-12 shrink-0 px-0 dark:bg-white/[0.06]"
        >
          <Icon icon={IconCopyPlus} size={20} strokeWidth={2} className="text-neutral-700 dark:text-neutral-200" />
        </Button>
      )}
      {mode === 'edit' && !isOccurrenceScope && onDelete && (
        <Button
          variant="destructiveSecondary"
          onPress={() => {
            haptic('light');
            onDelete();
          }}
          accessibilityLabel="Delete task"
          className="h-12 w-12 shrink-0 px-0 dark:bg-rose-500/[0.08]"
        >
          <Icon icon={IconTrash} size={20} strokeWidth={2} className="text-rose-500 dark:text-rose-300" />
        </Button>
      )}
    </View>
  );

  const categorySheet = (
    <CategorySheet
      open={categorySheetOpen}
      category={editingCategory}
      onClose={() => {
        setCategorySheetOpen(false);
        setEditingCategory(null);
      }}
      onSave={(draft) => {
        if (editingCategory) onUpdateCategory?.(editingCategory.id, draft);
        else setCategoryId(onCreateCategory(draft));
        setCategorySheetOpen(false);
        setEditingCategory(null);
      }}
    />
  );

  const copySubtaskSheet = (
    <BottomSheet open={copySubtaskId !== null} onClose={() => setCopySubtaskId(null)}>
      <View className="px-5 pb-6 pt-4">
        <SheetHeader eyebrow="Copy subtask" title="Add to other tasks" onClose={() => setCopySubtaskId(null)} />
        <Text className="mb-3 mt-3 text-[13px] text-neutral-500 dark:text-neutral-400">Pick the tasks that should also get this subtask.</Text>
        <View className="mb-5 gap-2">
          {copyCandidates.length === 0 ? (
            <Text className="py-6 text-center text-[13px] text-neutral-500 dark:text-neutral-400">No other tasks to copy into yet.</Text>
          ) : (
            copyCandidates.map((c) => {
              const sel = copyTargetIds.includes(c.id);
              const planTitle = plans.find((p) => p.id === c.planId)?.title;
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: sel }}
                  onPress={() => setCopyTargetIds((prev) => (sel ? prev.filter((id) => id !== c.id) : [...prev, c.id]))}
                  className={`w-full flex-row items-center gap-3 rounded-2xl border px-4 py-3 ${
                    sel ? 'border-neutral-900 bg-neutral-900 dark:border-white dark:bg-white' : 'border-neutral-200 bg-white dark:border-white/10 dark:bg-white/[0.04]'
                  }`}
                >
                  <View
                    className={`h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      sel ? 'border-transparent bg-white/20 dark:bg-black/10' : 'border-neutral-300 dark:border-white/20'
                    }`}
                  >
                    {sel && <Icon icon={IconCheck} size={13} strokeWidth={3} className="text-white dark:text-neutral-900" />}
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text className={`truncate text-[14px] font-semibold ${sel ? 'text-white dark:text-neutral-900' : 'text-neutral-700 dark:text-neutral-200'}`}>{c.title}</Text>
                    {planTitle ? (
                      <Text className={`truncate text-[12px] ${sel ? 'text-white/70 dark:text-neutral-900/70' : 'text-neutral-500 dark:text-neutral-400'}`}>{planTitle}</Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })
          )}
        </View>
        <Button fullWidth onPress={confirmCopyToTask} disabled={copyTargetIds.length === 0}>
          <Icon icon={IconCopy} size={15} className={BUTTON_TEXT.primary} />
          {`Copy to ${copyTargetIds.length || ''} task${copyTargetIds.length === 1 ? '' : 's'}`}
        </Button>
      </View>
    </BottomSheet>
  );

  if (presentation === 'page') {
    // The iOS shell's full-screen editor: sticky header, scrolling form,
    // pinned footer — the web's `presentation="page"` layout.
    return (
      <Modal visible={pageTurn} animationType="slide" presentationStyle="fullScreen" onRequestClose={duplicateStep === 'picking' ? () => setDuplicateStep('idle') : onClose}>
        <ModalNestingContext.Provider value>
        <View className="flex-1 bg-[#F3F4F1] dark:bg-[#0E0E0E]" style={{ paddingTop: insets.top }}>
          {duplicateStep === 'picking' ? (
            <ScrollView keyboardShouldPersistTaps="handled">{duplicatePicker}</ScrollView>
          ) : (
            <>
              <View className="border-b border-neutral-200 bg-white px-5 py-3 dark:border-white/[0.08] dark:bg-neutral-950">
                <SheetHeader eyebrow={eyebrow} title={headingTitle} onClose={onClose} />
              </View>
              <ScrollView className="flex-1" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
                <View className="px-5 pb-8 pt-0">{formBody}</View>
              </ScrollView>
              <View
                className="border-t border-neutral-200 bg-white px-5 pt-3 dark:border-white/[0.08] dark:bg-neutral-950"
                style={{ paddingBottom: Math.max(12, insets.bottom) }}
              >
                {footer}
              </View>
            </>
          )}
          {categorySheet}
          {copySubtaskSheet}
          {overlay}
        </View>
        </ModalNestingContext.Provider>
      </Modal>
    );
  }

  return (
    <>
      {/* Full height, with the save pinned in the sheet's footer: the form is
          long, and the field being typed in and the save both stay above the
          keyboard (BottomSheet). */}
      <BottomSheet
        open={isOpen}
        onClose={duplicateStep === 'picking' ? () => setDuplicateStep('idle') : onClose}
        fullHeight
        footer={duplicateStep === 'picking' ? null : footer}
        onPresented={mode === 'create' ? () => titleRef.current?.focus() : undefined}
      >
        {duplicateStep === 'picking' ? (
          duplicatePicker
        ) : (
          <View className="px-5 pb-6 pt-4">
            <SheetHeader eyebrow={eyebrow} title={headingTitle} onClose={onClose} />
            {formBody}
          </View>
        )}
        {/* Nested inside the sheet so they present over it on iOS (lib/modalTurn). */}
        {categorySheet}
        {copySubtaskSheet}
      </BottomSheet>
    </>
  );
}

