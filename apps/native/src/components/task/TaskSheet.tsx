import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AccessibilityInfo, Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconCheck, IconCopy } from '@tabler/icons-react-native';
import type { DayKey, Goal, Plan, ProgressTracker, Routine, Schedule, Task, TaskCategory, TaskSlot, TaskTypeValue } from '@planr/core/lib/scheduleTypes';
import type { ScheduleEntry } from '@planr/core/lib/scheduleEntry';
import { DAYS, DAY_FULL_LABELS, dayKeyOfISO } from '@planr/core/lib/scheduleConstants';
import { buildTaskSave, goalOfDraft, goalOptions, pickPlace, placeCheck, placeChips, placeValue, withFittingGuess, withGoal, type TaskSave } from '@planr/core/lib/taskPlace';
import { subtaskWords } from '@planr/core/lib/subtaskLine';
import { findAvailableSlots, suggestSlots } from '@planr/core/lib/availableSlots';
import { mergeCandidates, findMergePartner } from '@planr/core/lib/taskMerge';
import { localISODate } from '@planr/core/lib/dateUtils';
import { newTimesForTask } from '@planr/core/lib/taskMutations';
import { formatTimingChip, parseTaskTiming, type ParsedTiming } from '@planr/core/lib/taskTiming';
import { findMatchingBlock, guessTaskDefaults } from '@planr/core/lib/taskGuess';
import { displayToInputTime, inputToDisplayTime, minutesToInputTime, parseTimeToMinutes } from '@planr/core/lib/timeUtils';
import { detailsDurationMinutes, formValuesToDetails, subtaskFieldsFor, taskFieldTemplate, type TaskFieldTemplate } from '@planr/core/lib/taskFields';
import type { SubtaskFieldKey } from '@planr/core/lib/scheduleTypes';
import { resolveOccurrence } from '@planr/core/lib/taskOccurrence';
import { displayTime } from '@planr/core/lib/ai/assistantBuild';
import { readTaskTitle, sayDate, sayRepeat, type AssistantAction, type TitleReading } from '@planr/core/lib/ai/assistantActions';
import { subtaskDraftToEntry, type SubtaskDraft } from '@planr/core/lib/subtaskDraft';
import { withoutMark } from '@planr/core/lib/subtaskMode';
import { validateTaskSlots } from '@planr/core/lib/scheduleRules';
import { buildTaskReviewContext, reviewTaskDraft, type BuilderHint } from '@planr/core/lib/intelligence/builderChecks';
import {
  applyGuess,
  applyTiming,
  applyTitleReading,
  detailChips,
  draftFromTask,
  draftToSave,
  emptyDraft,
  guessNote as guessNoteText,
  moreChips,
  optionsWithValue,
  pastEndText,
  planChips,
  stopsText,
  subtaskChips,
  undoFill,
  validateDraft,
  type DraftSchedule,
  type DraftSlot,
  type FillSnapshot,
  type TaskDraft,
} from '@planr/core/lib/taskDraft/index';
import { haptic } from '../../lib/haptics';
import { getReminderSettings } from '../../lib/reminders';
import { ModalNestingContext, useModalTurn } from '../../lib/modalTurn';
import BottomSheet, { SheetHeaderSlotContext, SheetScrollContext } from '../ui/BottomSheet';
import { GlassDock } from '../ui/GlassDock';
import SheetHeader from '../ui/SheetHeader';
import Button, { BUTTON_TEXT } from '../ui/Button';
import { Icon } from '../ui/Icon';
import { Text, type TextInputRef } from '../ui/Text';
import TimeSlotPicker, { type EditableSlot } from '../TimeSlotPicker';
import { Textarea } from '../ui/Input';
import CategorySheet, { type CategoryDraft } from '../category/CategorySheet';
import TimingChip from './TimingChip';
import { AIFillButton, AIFillChip } from './AIFillChip';
import { draftTask, useOnDeviceAI } from '../../lib/ai/onDeviceAI';
import ExistingBlockOffer from './ExistingBlockOffer';
import BuilderHints from '../intelligence/BuilderHints';
import { SheetPager } from './sheet/SheetPager';
import { FooterHost, HeaderBar, SheetFooterContext, createOverlayStore } from './sheet/SheetSlots';
import MainPage, { type MainPageRows, type SubPage } from './sheet/MainPage';
import CategoryPage from './sheet/CategoryPage';
import GoalPage from './sheet/GoalPage';
import WhenRow from './sheet/WhenRow';
import AllDayRow from './sheet/AllDayRow';
import DayAllocationPage, { type DayAllocationEnv } from './sheet/DayAllocationPage';
import DetailsPage from './sheet/DetailsPage';
import SubtasksPage, { subtaskTimeCheck } from './sheet/SubtasksPage';
import MorePage from './sheet/MorePage';
import AddTimesPage from './sheet/AddTimesPage';
import { nextDateOn, slotMinutes } from './sheet/slots';

export type { TaskSave };

export type TaskFill = Extract<AssistantAction, { kind: 'add' | 'move' }>;

const slotAt = (start: number, minutes: number) => ({ startTime: displayTime(start), endTime: displayTime((start + minutes) % 1440) });

export interface TaskSheetProps {
  mode: 'create' | 'edit';
  task?: Task | null;
  plans: Plan[];
  routines?: Routine[];
  /** What a task can be for; see core taskPlace.ts for where it is then kept. */
  goals?: Goal[];
  categories: TaskCategory[];
  /** Trackers, for a Finance task's "Log amount to". */
  trackers?: ProgressTracker[];
  onCreateCategory: (draft: CategoryDraft) => string;
  /** Change which fields the category's subtasks show; it acts at once, outside Save. */
  onSetCategorySubtaskFields?: (categoryId: string, fields: SubtaskFieldKey[] | undefined) => void;
  activeDay: DayKey;
  activeDays?: DayKey[];
  activities?: Partial<Record<DayKey, Task[]>>;
  preferences?: Schedule['preferences'];
  isOpen: boolean;
  initialPlanId?: string | null;
  /** Opened from a routine: a new task starts in it. */
  initialRoutineId?: string | null;
  /** Opened from a goal: the task is for it, and the sheet says so. */
  initialGoalId?: string | null;
  initialTaskType?: TaskTypeValue;
  initialStartTime?: string;
  initialEndTime?: string;
  /** A new task, or a one-off's new time, already described to the Assistant: the form opens filled in with it. */
  fill?: TaskFill | null;
  occurrenceDateISO?: string;
  canEditOccurrence?: boolean;
  onClose: () => void;
  onSave: (data: TaskSave) => void;
  /** Add days or times to an existing task, keeping it one task. */
  onAddTimes?: (taskId: string, additions: Partial<Record<DayKey, TaskSlot[]>>) => void;
  /** A genuinely separate copy ("Copy of …"), a new task. */
  onMakeCopy?: (data: TaskSave) => void;
  /** Switch the form to editing an existing task ("Open it"). */
  onOpenTask?: (task: Task) => void;
  onCopySubtaskToTasks?: (entry: ScheduleEntry, targetTaskIds: string[]) => void;
  onDelete?: () => void;
  onResetOccurrence?: () => void;
  onMergeTask?: (taskId: string, partnerId: string) => void;
  onUnmergeTask?: (taskId: string) => void;
  presentation?: 'sheet' | 'page';
  /** Open an edit on this sub-page (the task page's "Add details"). */
  initialPage?: 'details';
  /** Rendered over the page editor (inside its modal) — the shell's toast,
   *  which would otherwise sit unseen in the window underneath. */
  overlay?: ReactNode;
}

type Page = 'main' | SubPage | 'addTimes';

/** Free time on today starts from now; any other day, from its start. */
function slotSearchFrom(dateISO: string) {
  const now = new Date();
  return dateISO === localISODate(now) ? { notBeforeMinutes: now.getHours() * 60 + now.getMinutes() } : undefined;
}

/** "18:00" + 30 → "18:30", wrapping past midnight (24-hour input time). */
function plusMinutes(inputTime: string, minutes: number): string {
  const [h, mm] = inputTime.split(':').map(Number);
  return minutesToInputTime((((h * 60 + mm + minutes) % 1440) + 1440) % 1440);
}

const toInputSlots = (slots: DraftSlot[]): EditableSlot[] => slots.map((s) => ({ startTime: displayToInputTime(s.startTime), endTime: displayToInputTime(s.endTime) }));
const toDisplaySlots = (slots: EditableSlot[]): DraftSlot[] => slots.map((s) => ({ startTime: inputToDisplayTime(s.startTime), endTime: inputToDisplayTime(s.endTime) }));
const isInputTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

const sameJSON = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const without = (set: TaskDraft['guessed'], ...fields: Parameters<TaskDraft['guessed']['delete']>[0][]) => {
  const next = new Set(set);
  for (const f of fields) next.delete(f);
  return next;
};

/** A duration field (study, prep + cook…) also sets a one-block task's end from its start. */
function withDetailsDuration(d: TaskDraft, template: TaskFieldTemplate | null): TaskDraft {
  if (!template) return d;
  const total = detailsDurationMinutes(template, formValuesToDetails(template, d.details));
  const sch = d.schedule;
  if (!total || sch.mode === 'custom' || sch.slots.length !== 1) return d;
  const start = parseTimeToMinutes(sch.slots[0].startTime);
  if (start === null) return d;
  const endTime = inputToDisplayTime(minutesToInputTime((start + total) % 1440));
  return { ...d, schedule: { ...sch, slots: [{ ...sch.slots[0], endTime }] } };
}

/**
 * Native port of components/task/TaskSheet.tsx — create/edit a task as a
 * name and when it happens, with the rest behind "More options": each option
 * opens a sub-page inside the same sheet. All the
 * form's logic runs on the shared `TaskDraft` (@planr/core taskDraft), so
 * this and the web sheet can't drift. Sub-pages edit a copy: Back drops it,
 * Save commits it. The title field stays uncontrolled (see below).
 */
export function TaskSheet({
  mode,
  task,
  plans,
  routines = [],
  goals = [],
  categories,
  trackers = [],
  onCreateCategory,
  onSetCategorySubtaskFields,
  activeDay,
  activeDays,
  activities,
  preferences,
  isOpen,
  initialPlanId,
  initialRoutineId,
  initialGoalId,
  initialTaskType,
  initialStartTime,
  initialEndTime,
  fill,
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
  initialPage,
  overlay,
}: TaskSheetProps) {
  const insets = useSafeAreaInsets();
  // The page's footer floats over the form: the scroll pads by its height.
  const [dockHeight, setDockHeight] = useState(88);
  const pageScroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollPageToEnd = useCallback(() => pageScroller.current?.scrollToEnd({ animated: true }), []);
  // The page editor is a root-level modal: it waits its turn on iOS (lib/modalTurn).
  const pageTurn = useModalTurn(presentation === 'page' && isOpen, 450);

  // ── Draft and pages ─────────────────────────────────────────────────────────
  const isCreate = mode === 'create';
  const todayISOValue = localISODate(new Date());
  // A new task lands on the viewed date: the occurrence's, else the next date on the active weekday.
  const baseDateISO = occurrenceDateISO || nextDateOn([activeDay], todayISOValue);
  const [draft, setDraft] = useState<TaskDraft>(() => emptyDraft({ activeDay, todayISO: baseDateISO, anyTime: true }));
  /** The draft as an edit opened it: a save moves a task between plan and routine only when what it asks for changed. */
  const loadedRef = useRef<TaskDraft | undefined>(undefined);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** Sets the draft and the ref together, so a handler that runs again before the next render reads it. */
  const put = (d: TaskDraft) => {
    draftRef.current = d;
    setDraft(d);
  };
  const [page, setPage] = useState<Page>('main');
  const [editScope, setEditScope] = useState<'all' | 'occurrence'>('all');
  const titleRef = useRef<TextInputRef | null>(null);
  // The title field is uncontrolled: it is handed its text only when the form
  // sets it (on open, on switching edit scope, or on coming back to the main
  // page), via `key` + `defaultValue`. A controlled `value` is written back
  // into the native field on every render, stamped with the last keystroke JS
  // has seen; when iOS is still holding the change callbacks for keys already
  // typed (as it does while the keyboard moves, e.g. on the first hardware
  // key), that write-back matches native's event count and replaces the typed
  // text: "Meet at 7-8pm" became "M".
  const [titleField, setTitleField] = useState({ key: 0, initial: '' });
  const resetTitle = useCallback((next: string) => setTitleField((f) => ({ key: f.key + 1, initial: next })), []);
  /** The page last opened from the main page, whose row gets focus back on return. */
  const [returnTo, setReturnTo] = useState<SubPage | 'addTimes' | null>(null);
  /** Whether More options is open: it stays as it was across a visit to another page. */
  const [optionsOpen, setOptionsOpen] = useState(false);
  const openPage = (next: SubPage | 'addTimes') => {
    setReturnTo(next);
    // The row just left stays in view even if it was emptied.
    if (next !== 'schedule' && next !== 'addTimes') setOptionsOpen(true);
    setPage(next);
  };
  /** Back on the main page: its title field is new, so it is handed the title as typed. */
  const showMain = () => {
    resetTitle(draftRef.current.title);
    setPage('main');
  };
  const defaultLead = useMemo(() => (isOpen ? getReminderSettings().leadMinutes ?? 0 : 0), [isOpen]);

  // Each page's pinned footer (and, full-page, its header) are published here.
  const [footerStore] = useState(createOverlayStore);
  const [headerStore] = useState(createOverlayStore);

  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  /** Picks a category created from the Category page on that page. */
  const selectNewCategoryRef = useRef<((id: string) => void) | null>(null);
  /** The subtask being copied into other tasks (a snapshot: the page it came from may hold unsaved ones). */
  const [copySubtask, setCopySubtask] = useState<SubtaskDraft | null>(null);
  const [copyTargetIds, setCopyTargetIds] = useState<string[]>([]);

  // ── Smart fill (create only): times typed in the title, guesses, the offer ──
  /** The timing read from the title and the snapshot from before it, for ✕. */
  const [timing, setTiming] = useState<{ parsed: ParsedTiming; before: FillSnapshot } | null>(null);
  const timingRef = useRef(timing);
  timingRef.current = timing;
  /** After ✕, or a time or day set by hand: the title isn't read until it's cleared. */
  const [timingOff, setTimingOff] = useState(false);
  /** Fields changed by hand. Guesses and the offer respect them. */
  const touchedRef = useRef<Set<string>>(new Set());
  const [touchedTick, setTouchedTick] = useState(0);
  const [guessNote, setGuessNote] = useState<Parameters<typeof guessNoteText>[1] | string | null>(null);
  // Quick add: the form is filled from a sentence, undoably.
  const ai = useOnDeviceAI();
  const [aiFill, setAiFill] = useState<{ before: TaskDraft; marked: string[]; label: string } | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  /** The first guess's `before`, kept across successive guesses; null once none is in force. */
  const guessBeforeRef = useRef<FillSnapshot | null>(null);
  const lastGuessSourceRef = useRef<string | null>(null);
  /** The title (typed time removed) once typing pauses — what guesses read. */
  const [settledTitle, setSettledTitle] = useState('');

  function markTouched(...fields: string[]) {
    for (const f of fields) touchedRef.current.add(f);
    setTouchedTick((n) => n + 1);
  }

  const canScopeToOccurrence = mode === 'edit' && !!occurrenceDateISO && canEditOccurrence;
  const isOccurrenceScope = canScopeToOccurrence && editScope === 'occurrence';

  // ── The schedule as the shared helpers read it ─────────────────────────────
  const source = useMemo(() => ({ goals, plans, routines }), [goals, plans, routines]);

  function loadFromTask(t: Task): TaskDraft {
    const days = activeDays && activeDays.length > 0 ? activeDays : [activeDay];
    const copies = Object.fromEntries(days.map((d) => [d, activities?.[d]?.find((x) => x.id === t.id) ?? t])) as Partial<Record<DayKey, Task>>;
    // The real today: a start that only looks "in the future" because the sheet was opened from a later date would hide the task's past.
    const d = withGoal(draftFromTask(t, copies, todayISOValue, plans), source);
    loadedRef.current = d;
    return d;
  }

  // ── Initialise on open ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;
    touchedRef.current = new Set();
    if (mode === 'edit' && task) {
      const d = loadFromTask(task);
      if (fill?.kind === 'move') {
        d.schedule.dateISO = fill.toISO;
        d.schedule.days = [dayKeyOfISO(fill.toISO)];
        if (fill.start !== undefined) {
          d.schedule.allDay = false;
          d.schedule.slots = [{ ...d.schedule.slots[0], ...slotAt(fill.start, fill.minutes ?? 60) }];
        }
        d.schedule.touched = true;
      }
      put(d);
      resetTitle(d.title);
    } else {
      loadedRef.current = undefined;
      // Opened from a plan: that plan. Otherwise none; a task doesn't need one.
      const planId = initialPlanId ?? '';
      const timed = !!initialStartTime && isInputTime(initialStartTime);
      const d = emptyDraft({ activeDay: dayKeyOfISO(baseDateISO), todayISO: baseDateISO, planId, anyTime: !timed });
      d.taskType = initialTaskType ?? 'task';
      // Seed from the category matching the plan's icon, as the first plan does.
      const seedIcon = plans.find((p) => p.id === planId)?.emoji || '';
      d.categoryId = categories.find((c) => c.icon === seedIcon)?.id ?? '';
      if (initialStartTime && isInputTime(initialStartTime)) {
        const end = initialEndTime && isInputTime(initialEndTime) ? initialEndTime : plusMinutes(initialStartTime, 30);
        d.schedule.slots = toDisplaySlots([{ startTime: initialStartTime, endTime: end }]);
        d.schedule.touched = true;
        touchedRef.current.add('time');
      }
      // A plan the sheet was opened from is pinned: guesses leave it.
      if (initialPlanId) touchedRef.current.add('plan');
      // Opened from a routine: the task starts in it, and no guess moves it.
      if (initialRoutineId && !initialPlanId) {
        d.routineId = initialRoutineId;
        touchedRef.current.add('plan');
      }
      if (initialGoalId && !initialPlanId && !initialRoutineId) {
        d.goalId = initialGoalId;
        touchedRef.current.add('plan');
      }
      if (fill?.kind === 'add') {
        d.title = fill.title;
        d.categoryId = fill.categoryId ?? d.categoryId;
        d.schedule.dateISO = fill.dateISO;
        d.schedule.days = fill.repeat?.days ?? [dayKeyOfISO(fill.dateISO)];
        if (fill.repeat) {
          d.schedule.mode = 'repeat';
          d.schedule.every = { unit: fill.repeat.unit, interval: fill.repeat.interval };
        }
        d.schedule.allDay = fill.start === undefined;
        if (fill.start !== undefined) d.schedule.slots = [slotAt(fill.start, fill.minutes)];
        d.schedule.touched = true;
        for (const f of ['time', 'days']) touchedRef.current.add(f);
      }
      put(withGoal(d, source));
      resetTitle(d.title);
    }
    // "Add details" on the task page lands on that page; Back goes to the main page.
    const startOn = mode === 'edit' && initialPage === 'details' ? initialPage : null;
    setPage(startOn ?? 'main');
    setReturnTo(startOn);
    setOptionsOpen(!!startOn);
    setEditScope('all');
    setTiming(null);
    setTimingOff(false);
    setGuessNote(null);
    setAiFill(null);
    setAiBusy(false);
    guessBeforeRef.current = null;
    lastGuessSourceRef.current = null;
    setSettledTitle('');
    setTouchedTick(0);
    // As a sheet, the title is focused once the sheet is up (onPresented):
    // a keyboard raised mid-presentation isn't seen by the sheet's footer.
    if (mode === 'create' && presentation === 'page') {
      const t = setTimeout(() => titleRef.current?.focus(), 350);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  /** "This day only" edits the date's resolved occurrence; "All days" reloads the template. */
  function applyScope(scope: 'all' | 'occurrence') {
    setEditScope(scope);
    if (mode !== 'edit' || !task) return;
    if (scope === 'all') {
      const d = loadFromTask(task);
      put(d);
      resetTitle(d.title);
      return;
    }
    const src = occurrenceDateISO ? resolveOccurrence(task, occurrenceDateISO) : task;
    const d = draftRef.current;
    put({
      ...d,
      title: src.title,
      note: src.description ?? '',
      // Per-date overrides cover a single block only, so the date's draft is one
      // plain block: a Custom (per-day) task would otherwise save its groups' times.
      // An all-day task stays all-day on its day: no slot, whatever day bounds it stores.
      schedule: { ...d.schedule, mode: 'repeat', allDay: task.allDay === true, groups: [], slots: task.allDay ? [] : [{ startTime: src.startTime, endTime: src.endTime }] },
    });
    resetTitle(src.title);
  }

  // ── Derived ────────────────────────────────────────────────────────────────
  const s = draft.schedule;
  const fieldTemplate = useMemo(() => (draft.categoryId ? taskFieldTemplate({ categoryId: draft.categoryId }, categories) : null), [draft.categoryId, categories]);
  const categorySubtaskFields = useMemo(() => subtaskFieldsFor(categories.find((c) => c.id === draft.categoryId)), [categories, draft.categoryId]);

  const allottedMinutes = useMemo(() => {
    if (s.mode === 'custom' || s.allDay) return null;
    const total = s.slots.reduce((sum, x) => sum + (slotMinutes(x) ?? 0), 0);
    return total > 0 ? total : null;
  }, [s.mode, s.allDay, s.slots]);
  const subtaskCheck = subtaskTimeCheck(draft.subtasks, draft.taskType, draft.stepBuffer, allottedMinutes);

  const validation = validateDraft(draft, loadedRef.current);
  /** The draft with the place it will really be saved in: a guess that ends too soon is left out. */
  const placed = withFittingGuess(draft, source, todayISOValue);
  const timeError = useMemo(() => {
    const lists = s.mode === 'custom' ? s.groups.filter((g) => !g.allDay).map((g) => g.slots) : s.allDay ? [] : [s.slots];
    for (const list of lists) {
      if (list.length === 0) continue;
      const err = validateTaskSlots(list, { title: draft.title.trim() || 'Task', day: activeDay });
      if (err) return err;
    }
    return null;
  }, [s.mode, s.groups, s.allDay, s.slots, draft.title, activeDay]);

  const occurrenceSlot = s.slots[0];
  const occurrenceOk = s.allDay || (!!occurrenceSlot && parseTimeToMinutes(occurrenceSlot.startTime) !== null && parseTimeToMinutes(occurrenceSlot.endTime) !== null);
  const place = isOccurrenceScope ? { past: null, stops: null } : placeCheck(draft, source, todayISOValue, loadedRef.current);
  const past = place.past && pastEndText(place.past);
  const canSave = isOccurrenceScope ? draft.title.trim().length > 0 && occurrenceOk : validation.ok && !timeError && !subtaskCheck.error && !place.past;

  // Why the button is off, said next to it; a tap goes to what's missing.
  const saveHint = canSave
    ? null
    : !draft.title.trim()
      ? 'Add a name to save.'
      : isOccurrenceScope
        ? 'Set a time to save.'
        : !validation.ok
          ? validation.missing === 'schedule'
            ? 'Pick at least one day to save.'
            : validation.missing === 'range'
              ? 'The range has to end after it starts.'
              : validation.missing === 'end'
                ? 'The repeat has to end after it starts.'
                : validation.missing === 'time'
                  ? 'Set the time to hold.'
                  : 'Add a time slot to save.'
          : timeError
            ? timeError.message
            : subtaskCheck.error
              ? "Step times run past the task's time."
              : place.past
                ? 'Move the end, or pick an earlier day.'
                : null;

  function focusMissing() {
    if (!draft.title.trim()) {
      titleRef.current?.focus();
      return;
    }
    if (isOccurrenceScope) return;
    if (!validation.ok || timeError) openPage('schedule');
    else if (subtaskCheck.error) openPage('subtasks');
    else if (past) AccessibilityInfo.announceForAccessibility(past.message);
  }

  // ── Builder intelligence (builderChecks) ───────────────────────────────────
  const reviewContext = useMemo(() => {
    if (!isOpen || !activities) return null;
    return buildTaskReviewContext({ plans, activities, preferences } as unknown as Schedule);
  }, [isOpen, activities, plans, preferences]);

  const builderHints = useMemo(() => {
    if (!reviewContext || s.mode === 'custom' || s.allDay || s.slots.length !== 1) return [];
    // A single date (one day of a recurring task, or a one-off) is checked on that date alone.
    const dateISO = isOccurrenceScope ? occurrenceDateISO : s.mode === 'once' ? s.dateISO : undefined;
    const days = dateISO ? [dayKeyOfISO(dateISO)] : s.mode === 'range' && !s.rangeWeekdaysOn ? [...DAYS] : s.days;
    return reviewTaskDraft(
      {
        title: draft.title,
        taskType: draft.taskType,
        days,
        dateISO,
        startTime: displayToInputTime(s.slots[0].startTime),
        endTime: displayToInputTime(s.slots[0].endTime),
        taskId: mode === 'edit' ? task?.id : undefined,
      },
      reviewContext,
    );
  }, [reviewContext, isOccurrenceScope, occurrenceDateISO, s, draft.title, draft.taskType, mode, task?.id]);

  function applyBuilderHint(hint: BuilderHint) {
    if (hint.action?.kind !== 'set_time') return;
    const slots = toDisplaySlots([{ startTime: hint.action.startTime, endTime: hint.action.endTime }]);
    markTouched('time');
    setTiming(null);
    setTimingOff(true);
    setDraft((d) => ({ ...d, schedule: { ...d.schedule, slots, allDay: false, touched: true }, guessed: without(d.guessed, 'time') }));
  }

  // ── Free time for the slot editor ──────────────────────────────────────────
  const dayEnv: DayAllocationEnv = {
    todayISO: todayISOValue,
    freeSlotsOn: (dateISO) => {
      if (!preferences) return undefined;
      const dayTasks = (activities?.[dayKeyOfISO(dateISO)] ?? []).filter((t) => t.id !== task?.id);
      const gaps = findAvailableSlots(dayTasks, dateISO, preferences, slotSearchFrom(dateISO));
      return (minutes) => suggestSlots(gaps, minutes);
    },
    defaultMinutes: fieldTemplate ? detailsDurationMinutes(fieldTemplate, formValuesToDetails(fieldTemplate, draft.details)) ?? undefined : undefined,
  };

  // ── Typed times and days ───────────────────────────────────────────────────
  const timingContext = { dayStartTime: preferences?.dayStartTime, sleepHours: preferences?.sleepHours, todayISO: todayISOValue };
  const clearTiming = (d: TaskDraft, t: NonNullable<typeof timing>) => applyTiming(d, null, t.before, guessBeforeRef.current).draft;

  /** As `put`: the next key can arrive before the next render. */
  const putTiming = (t: typeof timing) => {
    timingRef.current = t;
    setTiming(t);
  };

  function handleTitleChange(next: string) {
    let d: TaskDraft = { ...draftRef.current, title: next };
    if (!isCreate) return put(d);
    const current = timingRef.current;
    if (!next.trim()) {
      if (current) d = clearTiming(d, current);
      putTiming(null);
      setTimingOff(false);
      return put(d);
    }
    if (timingOff) return put(d);
    const parsed = parseTaskTiming(next, timingContext);
    if (!parsed) {
      if (current) {
        d = clearTiming(d, current);
        putTiming(null);
      }
      return put(d);
    }
    const r = applyTiming(d, parsed, current?.before ?? null, guessBeforeRef.current);
    put(r.draft);
    if (r.before) putTiming({ parsed, before: r.before });
  }

  /**
   * "Fill in from title": the sentence reader takes the day, time and length
   * wherever they are ("gym friday 7am for an hour"). When the title says none,
   * the on-device model tries, and its answer is checked (onDeviceChecks.ts).
   * Either only fills the form; the user still saves.
   */
  async function fillFromTitle() {
    const text = draftRef.current.title;
    haptic('light');
    let res: TitleReading | null = readTaskTitle(text, scheduleLike, draftRef.current.schedule.dateISO);
    if (!res && ai.ready) {
      setAiBusy(true);
      res = await draftTask(text, { todayISO: todayISOValue, categories: categories.map((c) => ({ id: c.id, title: c.title })) });
      setAiBusy(false);
    }
    if (!res) {
      setGuessNote("Couldn't read a time or day from that. Set them below.");
      return;
    }
    const before = draftRef.current;
    const { draft: next, filled } = applyTitleReading(before, res);
    const parts: string[] = [];
    if (res.repeat) parts.push(sayRepeat(res.repeat));
    else if (res.dateISO) parts.push(sayDate(res.dateISO, todayISOValue));
    const slot = next.schedule.slots[0];
    if (filled.includes('time') && slot) parts.push(`${slot.startTime.replace(/^0/, '')}${res.durationMinutes ? ` · ${res.durationMinutes} min` : ''}`);
    const category = categories.find((x) => x.id === res.categoryId);
    if (category) parts.push(category.title);
    const marked = filled.filter((f) => !touchedRef.current.has(f));
    markTouched(...marked);
    put(next);
    resetTitle(res.title);
    setGuessNote(null);
    setAiFill({ before, marked, label: parts.length ? parts.join(' · ') : 'Title tidied' });
  }

  function undoAIFill() {
    if (!aiFill) return;
    for (const f of aiFill.marked) touchedRef.current.delete(f);
    put(aiFill.before);
    resetTitle(aiFill.before.title);
    setAiFill(null);
  }

  /** ✕ on the chip: back to the time and days from before, and stop reading the title. */
  function undoTiming() {
    if (timing) put(clearTiming(draftRef.current, timing));
    setTiming(null);
    setTimingOff(true);
  }

  // ── Guesses from the user's own blocks ─────────────────────────────────────
  const scheduleLike = useMemo(
    () => ({ activities: activities ?? {}, goals, plans, routines, categories, preferences }) as unknown as Schedule,
    [activities, goals, plans, routines, categories, preferences],
  );

  useEffect(() => {
    if (!isOpen || !isCreate) return;
    const next = timing ? timing.parsed.title : draft.title.trim();
    const t = setTimeout(() => setSettledTitle(next), 400);
    return () => clearTimeout(t);
  }, [draft.title, timing, isOpen, isCreate]);

  const match = useMemo(
    () => (isOpen && isCreate && settledTitle ? findMatchingBlock((activities ?? {}) as Schedule['activities'], settledTitle, todayISOValue) : null),
    [isOpen, isCreate, settledTitle, activities, todayISOValue],
  );

  useEffect(() => {
    if (!isOpen || !isCreate || !settledTitle) return;
    const guess = guessTaskDefaults(scheduleLike, settledTitle, todayISOValue);
    const prev = guessBeforeRef.current;
    let d = draftRef.current;
    if (guess.source === 'default') {
      // The title no longer matches a block: put back what the guess replaced.
      if (prev) put(undoFill(d, prev));
      guessBeforeRef.current = null;
      lastGuessSourceRef.current = null;
      setGuessNote(null);
      return;
    }
    // Days and times come only from an exact match: a weaker guess first hands back what one set.
    if (prev && lastGuessSourceRef.current === 'match' && guess.source !== 'match') d = undoFill(d, prev);
    const touched = new Set(touchedRef.current);
    if (timingRef.current) {
      touched.add('time');
      touched.add('days');
    }
    const r = applyGuess(d, guess, touched, { plans, categories });
    guessBeforeRef.current = prev ?? r.before;
    lastGuessSourceRef.current = guess.source;
    put(r.draft);
    setGuessNote({
      source: guess.source,
      title: match?.task.title.trim() ?? settledTitle,
      place: placeChips(r.draft, source).at(-1)?.label,
      category: categories.find((c) => c.id === r.draft.categoryId)?.title,
    });
  }, [settledTitle]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The existing-block offer ───────────────────────────────────────────────
  const offer = useMemo(() => {
    if (!match || !onAddTimes) return null;
    if (s.mode !== 'repeat' || s.every.unit !== 'week' || s.every.interval !== 1 || s.end.kind !== 'never' || s.allDay) return null;
    if (['plan', 'category', 'list', 'note', 'type'].some((f) => touchedRef.current.has(f))) return null;
    if (draft.taskType !== (match.task.taskType ?? 'task')) return null;
    const timed = s.slots.filter((x) => x.startTime && x.endTime);
    if (timed.length === 0 || s.days.length === 0) return null;
    const additions: Partial<Record<DayKey, TaskSlot[]>> = Object.fromEntries(s.days.map((day) => [day, timed]));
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
    return { message: `Add ${dayList} ${time(fresh[newDays[0]]![0])} to your ${name}?`, actionLabel: 'Add', onAction: () => onAddTimes(match.task.id, fresh) };
    // touchedTick: a hand edit to plan, category, list, note or type hides the offer.
  }, [match, onAddTimes, onOpenTask, s, draft.taskType, scheduleLike, touchedTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sub-page commits ───────────────────────────────────────────────────────
  function commitGoal(value: string) {
    const d = draftRef.current;
    const next = pickPlace(d, value, source);
    if (next !== d) {
      markTouched('plan');
      setGuessNote(null);
      put(next);
    } else if (d.guessed.has('plan')) {
      // Picking what was guessed makes it theirs.
      markTouched('plan');
      put({ ...d, guessed: without(d.guessed, 'plan') });
    }
    showMain();
  }

  function commitCategory(next: TaskDraft) {
    if (next.categoryId !== draft.categoryId) {
      markTouched('category');
      setGuessNote(null);
      put({ ...next, guessed: without(next.guessed, 'category') });
    }
    showMain();
  }

  function changeSchedule(b: DraftSchedule) {
    const d = draftRef.current;
    const a = d.schedule;
    const timeChanged = !sameJSON([a.slots, a.allDay, a.groups], [b.slots, b.allDay, b.groups]);
    const daysChanged = a.mode !== b.mode || a.dateISO !== b.dateISO || !sameJSON([a.days, a.every], [b.days, b.every]) || a.rangeWeekdaysOn !== b.rangeWeekdaysOn;
    const fields: ('time' | 'days')[] = [];
    if (timeChanged) fields.push('time');
    if (daysChanged) fields.push('days');
    let title = d.title;
    if (fields.length) {
      markTouched(...fields);
      // What was typed is in the When row now, so it leaves the title: "Gym 7am" moved to 8 must not still say 7am.
      if (timing) title = timing.parsed.title || title;
      setTiming(null);
      setTimingOff(true);
    }
    put({ ...d, title, schedule: b, guessed: without(d.guessed, ...fields) });
    if (title !== d.title) resetTitle(title);
  }

  function commitSchedule(next: TaskDraft) {
    changeSchedule(next.schedule);
    showMain();
  }

  function setType(taskType: TaskTypeValue) {
    markTouched('type');
    // Held time is for nothing (placeForTask); its goal is only put aside, in case it turns back into a task.
    put({ ...draftRef.current, taskType });
  }

  function commitDetails(next: TaskDraft) {
    const durationChanged =
      !!fieldTemplate && fieldTemplate.fields.some((f) => f.role === 'duration' && (next.details[f.key] ?? '') !== (draft.details[f.key] ?? ''));
    put(durationChanged ? withDetailsDuration(next, fieldTemplate) : next);
    showMain();
  }

  function commitSubtasks(next: TaskDraft, listChanged: boolean) {
    if (listChanged) {
      markTouched('list');
      put({ ...next, guessed: without(next.guessed, 'list') });
    } else {
      put(next);
    }
    showMain();
  }

  function commitMore(next: TaskDraft) {
    if (next.note !== draft.note) markTouched('note');
    put(next);
    showMain();
  }

  // ── Save ───────────────────────────────────────────────────────────────────
  function handleSave() {
    if (!canSave) return;
    // The time typed in the title leaves it only now.
    const title = timing ? timing.parsed.title : draft.title.trim();
    const taskId = mode === 'edit' ? task?.id : undefined;
    if (isOccurrenceScope && task && occurrenceDateISO) {
      const data = draftToSave({ ...draft, title }, { plans, categories, dayStartTime: preferences?.dayStartTime, sleepHours: preferences?.sleepHours, todayISO: todayISOValue, taskId });
      // The day bounds an any-time task stores are not an edit: send them back as they were.
      const src = task.allDay ? resolveOccurrence(task, occurrenceDateISO) : null;
      const taskDraft = src ? { ...data.taskDraft, startTime: src.startTime, endTime: src.endTime } : data.taskDraft;
      return onSave({ ...data, taskDraft, id: task.id, scope: 'occurrence' });
    }
    onSave(buildTaskSave({ ...draft, title }, scheduleLike, { todayISO: todayISOValue, taskId, loaded: loadedRef.current }));
  }

  /**
   * Return can come before the last keys have been rendered, so the draft takes
   * the field's own text first. Saving waits for that render: whether it can
   * save, and what, is then read from the final name.
   */
  const [returns, setReturns] = useState(0);
  function submitTitle(text: string) {
    if (text !== draftRef.current.title) handleTitleChange(text);
    // A guess still in force from an earlier name goes, unless this name makes the same one.
    const name = timingRef.current ? timingRef.current.parsed.title : draftRef.current.title.trim();
    const guessFor = (title: string) => JSON.stringify(guessTaskDefaults(scheduleLike, title, todayISOValue));
    if (guessBeforeRef.current && name !== settledTitle && guessFor(name) !== guessFor(settledTitle)) {
      put(undoFill(draftRef.current, guessBeforeRef.current));
      guessBeforeRef.current = null;
      lastGuessSourceRef.current = null;
      setGuessNote(null);
    }
    setReturns((n) => n + 1);
  }
  useEffect(() => {
    if (returns === 0) return;
    if (canSave) handleSave();
    else focusMissing();
  }, [returns]); // eslint-disable-line react-hooks/exhaustive-deps

  /** "Add days or times": the picked days (or extra times on days it runs) join this task. */
  function confirmAddTimes(days: DayKey[], slots: EditableSlot[]) {
    if (!task || !onAddTimes || days.length === 0) return;
    const display = toDisplaySlots(slots.filter((x) => x.startTime && x.endTime));
    if (display.length === 0) return;
    onAddTimes(task.id, Object.fromEntries(days.map((d) => [d, display])));
    showMain();
  }

  function confirmMakeCopy(days: DayKey[]) {
    if (!onMakeCopy || !draft.title.trim()) return;
    const data = buildTaskSave({ ...draft, title: `Copy of ${draft.title.trim()}` }, scheduleLike, { todayISO: todayISOValue });
    onMakeCopy({
      ...data,
      taskDraft: {
        ...data.taskDraft,
        // A copy is new work: nothing in it is finished yet.
        subtasks: data.taskDraft.subtasks?.map(withoutMark),
        // Picked days replace the schedule's own, so its rule no longer applies.
        recurrence: days.length > 0 ? undefined : data.taskDraft.recurrence,
      },
      repeatDays: days.length > 0 ? days : data.repeatDays,
      planItems: null,
      // Picked days replace the schedule's own, so per-day times only carry over when the days are the schedule's.
      perDaySlots: days.length > 0 ? undefined : data.perDaySlots,
      perDayAllDay: days.length > 0 ? undefined : data.perDayAllDay,
    });
    showMain();
  }

  // ── Copy a subtask into other tasks ────────────────────────────────────────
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

  function confirmCopyToTask() {
    if (!copySubtask || !onCopySubtaskToTasks || copyTargetIds.length === 0) return;
    if (copySubtask.title.trim()) onCopySubtaskToTasks(subtaskDraftToEntry(copySubtask), copyTargetIds);
    setCopySubtask(null);
    setCopyTargetIds([]);
  }

  // ── Merge ("Occurs with") ──────────────────────────────────────────────────
  const mergePartner = useMemo(() => (task ? findMergePartner(task, activities ?? {}) : null), [task, activities]);
  const mergeCandidateTasks = useMemo(() => {
    if (!task || task.mergeGroupId || !activities) return [];
    return mergeCandidates(task, activities[activeDay] ?? []);
  }, [activities, task, activeDay]);

  // ── Rendering ──────────────────────────────────────────────────────────────
  const rows: MainPageRows = {
    goal: placeChips(placed, source),
    category: planChips(draft, [], categories),
    details: fieldTemplate && fieldTemplate.fields.length > 0 ? detailChips(draft, fieldTemplate) : null,
    subtasks: subtaskChips(draft),
    more: moreChips(draft),
  };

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

  // The reader needs no model; the model is only worth asking about a whole sentence.
  const canFill = useMemo(
    () => isOpen && isCreate && ((ai.ready && draft.title.trim().split(/\s+/).length >= 3) || readTaskTitle(draft.title, scheduleLike, s.dateISO) !== null),
    [isOpen, isCreate, ai.ready, draft.title, scheduleLike, s.dateISO],
  );

  const noteText = guessNote && typeof guessNote === 'object' ? guessNoteText(placed, guessNote) : guessNote;
  const titleExtras = (
    <>
      {isCreate && timing ? <TimingChip label={formatTimingChip(timing.parsed)} onUndo={undoTiming} /> : null}
      {isCreate && aiFill ? <AIFillChip label={aiFill.label} onUndo={undoAIFill} /> : null}
      {isCreate && !timing && !aiFill && canFill ? (
        <AIFillButton busy={aiBusy} onPress={() => void fillFromTitle()} />
      ) : null}
      {offer ? <ExistingBlockOffer message={offer.message} actionLabel={offer.actionLabel} onAction={offer.onAction} /> : null}
      {noteText ? <Text className="mt-2 text-[13px] font-medium text-neutral-600 dark:text-neutral-400">{noteText}</Text> : null}
    </>
  );

  const occurrenceFields = (
    <View className="gap-7">
      {s.allDay ? (
        <AllDayRow on onChange={() => {}} readOnly />
      ) : (
      <TimeSlotPicker
        slots={toInputSlots(s.slots.slice(0, 1))}
        onSlotsChange={(next) =>
          setDraft((d) => {
            // A start with no end gets 30 minutes, so picking a start is enough to save.
            const prev = d.schedule.slots[0];
            const slot = next[0]?.startTime && !next[0].endTime && !prev?.startTime ? { ...next[0], endTime: plusMinutes(next[0].startTime, 30) } : next[0];
            return { ...d, schedule: { ...d.schedule, slots: slot ? toDisplaySlots([slot]) : [] } };
          })
        }
      />
      )}
      <Textarea
        label="Note (optional)"
        value={draft.note}
        onChangeText={(v) => setDraft((d) => ({ ...d, note: v }))}
        placeholder="Short note or context…"
        autoComplete="off"
        accessibilityLabel="Task note"
      />
    </View>
  );

  const goalId = goalOfDraft(placed, source);
  // A goal's trackers sit on its plans.
  const trackerPlanIds = goalId ? plans.filter((p) => p.goalId === goalId).map((p) => p.id) : placed.planId ? [placed.planId] : null;
  const when = (
    <View className="gap-3">
      <WhenRow schedule={s} env={dayEnv} typed={timing?.parsed.matched} onChange={changeSchedule} onOpenSchedule={() => openPage('schedule')} />
      {past ? (
        <View accessibilityLiveRegion="polite" className="items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-50 p-3.5 dark:border-amber-400/30 dark:bg-amber-400/[0.08]">
          <Text className="text-[15px] font-medium leading-snug text-neutral-900 dark:text-white">{past.message}</Text>
          <Button variant="secondary" size="md" onPress={() => put({ ...draftRef.current, extendEndISO: place.past!.lastISO })}>
            {past.action}
          </Button>
        </View>
      ) : null}
      {place.stops ? <Text className="text-[14px] text-neutral-600 dark:text-neutral-400">{stopsText(placeChips(placed, source).at(-1)?.label ?? '', place.stops)}</Text> : null}
    </View>
  );

  const back = showMain;
  const pageNode = (
    <SheetPager pageKey={page} depth={page === 'main' ? 0 : 1}>
      {page === 'main' ? (
        <MainPage
          mode={mode}
          taskType={draft.taskType}
          onTypeChange={setType}
          titleKey={titleField.key}
          titleInitial={titleField.initial}
          titleRef={titleRef}
          onTitleChange={handleTitleChange}
          onTitleEnter={submitTitle}
          titleExtras={titleExtras}
          scope={
            canScopeToOccurrence
              ? {
                  value: editScope,
                  onChange: applyScope,
                  note: isOccurrenceScope ? (
                    <Text className="mt-2 text-[13px] leading-snug text-neutral-600 dark:text-neutral-400">
                      Changes apply only to {occurrenceDateLabel}: title, time & note.
                      {hasOccurrenceOverride && onResetOccurrence ? (
                        <Text
                          accessibilityRole="button"
                          onPress={() => {
                            haptic('light');
                            onResetOccurrence();
                          }}
                          className="font-semibold text-emerald-700 dark:text-emerald-400"
                        >
                          {' '}
                          Reset this day
                        </Text>
                      ) : null}
                    </Text>
                  ) : undefined,
                }
              : undefined
          }
          occurrenceFields={occurrenceFields}
          when={when}
          rows={rows}
          shown={optionsWithValue(placed, { merged: !!mergePartner })}
          stepsTitle={subtaskWords(fieldTemplate).heading}
          onOpen={openPage}
          returnFocusTo={returnTo}
          optionsOpen={optionsOpen}
          onOptionsOpen={setOptionsOpen}
          hints={<BuilderHints hints={builderHints} onAction={applyBuilderHint} />}
          saveLabel={mode === 'create' ? 'Add task' : isOccurrenceScope ? 'Save this day' : 'Save changes'}
          canSave={canSave}
          saveHint={saveHint}
          onSave={handleSave}
          onFocusMissing={focusMissing}
          onAddTimes={mode === 'edit' && !isOccurrenceScope && (onAddTimes || onMakeCopy) ? () => openPage('addTimes') : undefined}
          onDelete={
            mode === 'edit' && !isOccurrenceScope && onDelete
              ? () => {
                  haptic('light');
                  onDelete();
                }
              : undefined
          }
          onClose={onClose}
        />
      ) : null}
      {page === 'goal' ? <GoalPage options={goalOptions(source, placed)} value={placeValue(placed, source)} onPick={commitGoal} onBack={back} /> : null}
      {page === 'category' ? (
        <CategoryPage
          draft={draft}
          categories={categories}
          onNewCategory={(select) => {
            selectNewCategoryRef.current = select;
            setCategorySheetOpen(true);
          }}
          onCommit={commitCategory}
          onBack={back}
        />
      ) : null}
      {page === 'schedule' ? <DayAllocationPage draft={draft} env={dayEnv} onCommit={commitSchedule} onBack={back} /> : null}
      {page === 'details' && fieldTemplate ? (
        <DetailsPage draft={draft} template={fieldTemplate} trackers={trackers.filter((t) => !trackerPlanIds || trackerPlanIds.includes(t.planId ?? ''))} onCommit={commitDetails} onBack={back} />
      ) : null}
      {page === 'subtasks' ? (
        <SubtasksPage
          draft={draft}
          fieldTemplate={fieldTemplate}
          categoryFields={categorySubtaskFields}
          category={categories.find((c) => c.id === draft.categoryId)}
          onSetCategorySubtaskFields={onSetCategorySubtaskFields}
          allottedMinutes={allottedMinutes}
          onCopyToTask={
            onCopySubtaskToTasks && copyCandidates.length > 0
              ? (sub) => {
                  setCopySubtask(sub);
                  setCopyTargetIds([]);
                }
              : undefined
          }
          onCommit={commitSubtasks}
          onBack={back}
        />
      ) : null}
      {page === 'more' ? (
        <MorePage
          draft={draft}
          defaultLead={defaultLead}
          merge={
            task && (onMergeTask || onUnmergeTask)
              ? {
                  partner: mergePartner,
                  candidates: mergeCandidateTasks,
                  onMerge: onMergeTask ? (partnerId) => onMergeTask(task.id, partnerId) : undefined,
                  onUnmerge: onUnmergeTask ? () => onUnmergeTask(task.id) : undefined,
                }
              : undefined
          }
          onCommit={commitMore}
          onBack={back}
        />
      ) : null}
      {page === 'addTimes' ? (
        <AddTimesPage
          taskName={draft.title.trim()}
          initialSlots={toInputSlots(s.mode === 'custom' ? s.groups[0]?.slots ?? [] : s.slots)}
          onAddTimes={onAddTimes ? confirmAddTimes : undefined}
          onMakeCopy={onMakeCopy ? confirmMakeCopy : undefined}
          onBack={back}
        />
      ) : null}
    </SheetPager>
  );

  // Creating a category without leaving the task; it is picked on the Category page.
  const categorySheet = (
    <CategorySheet
      open={categorySheetOpen}
      category={null}
      categories={categories}
      onClose={() => {
        setCategorySheetOpen(false);
        selectNewCategoryRef.current = null;
      }}
      onSave={(catDraft) => {
        const id = onCreateCategory(catDraft);
        selectNewCategoryRef.current?.(id);
        selectNewCategoryRef.current = null;
        setCategorySheetOpen(false);
      }}
    />
  );

  const copySubtaskSheet = (
    <BottomSheet open={copySubtask !== null} onClose={() => setCopySubtask(null)}>
      <View className="px-5 pb-6 pt-4">
        <SheetHeader eyebrow="Copy step" title="Add to other tasks" onClose={() => setCopySubtask(null)} />
        <Text className="mb-3 mt-3 text-[14px] text-neutral-500 dark:text-neutral-400">Pick the tasks that should also get this step.</Text>
        <View className="mb-5 gap-2">
          {copyCandidates.length === 0 ? (
            <Text className="py-6 text-center text-[14px] text-neutral-500 dark:text-neutral-400">No other tasks to copy into yet.</Text>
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
                    {sel ? <Icon icon={IconCheck} size={13} strokeWidth={3} className="text-white dark:text-neutral-900" /> : null}
                  </View>
                  <View className="min-w-0 flex-1">
                    <Text className={`truncate text-[15px] font-semibold ${sel ? 'text-white dark:text-neutral-900' : 'text-neutral-700 dark:text-neutral-200'}`}>{c.title}</Text>
                    {planTitle ? (
                      <Text className={`truncate text-[13px] ${sel ? 'text-white/70 dark:text-neutral-900/70' : 'text-neutral-500 dark:text-neutral-400'}`}>{planTitle}</Text>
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

  // A swipe or the hardware back on a sub-page goes back, as its back button does (Android);
  // an iOS sheet that was swiped away is gone either way, so that is always a close.
  const onSheetClose = page === 'main' || Platform.OS === 'ios' ? onClose : back;

  if (presentation === 'page') {
    // The iOS shell's full-screen editor: sticky header, scrolling form,
    // pinned footer — the web's `presentation="page"` layout.
    return (
      <Modal visible={pageTurn} animationType="slide" presentationStyle="fullScreen" onRequestClose={onSheetClose}>
        <ModalNestingContext.Provider value>
          <SheetFooterContext.Provider value={footerStore}>
            <SheetHeaderSlotContext.Provider value={headerStore}>
              <View className="flex-1 bg-[#F0F3F2] dark:bg-[#060807]" style={{ paddingTop: insets.top }}>
                <View className="border-b border-neutral-200 bg-white pb-1 dark:border-white/[0.08] dark:bg-neutral-950">
                  <HeaderBar store={headerStore} />
                </View>
                <ScrollView ref={pageScroller} className="flex-1" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ paddingBottom: dockHeight }}>
                  <SheetScrollContext.Provider value={scrollPageToEnd}>{pageNode}</SheetScrollContext.Provider>
                </ScrollView>
                <GlassDock onHeight={setDockHeight} page={{ light: '#F0F3F2', dark: '#060807' }}>
                  <View className="min-w-0 flex-1 gap-2">
                    <FooterHost store={footerStore} />
                  </View>
                </GlassDock>
                {categorySheet}
                {copySubtaskSheet}
                {overlay}
              </View>
            </SheetHeaderSlotContext.Provider>
          </SheetFooterContext.Provider>
        </ModalNestingContext.Provider>
      </Modal>
    );
  }

  return (
    <SheetFooterContext.Provider value={footerStore}>
      {/* Full height, with the save pinned in the sheet's footer: the form is
          long, and the field being typed in and the save both stay above the
          keyboard (BottomSheet). */}
      <BottomSheet open={isOpen} onClose={onSheetClose} fullHeight footer={<FooterHost store={footerStore} />} onPresented={mode === 'create' ? () => titleRef.current?.focus() : undefined}>
        {pageNode}
        {/* Nested inside the sheet so they present over it on iOS (lib/modalTurn). */}
        {categorySheet}
        {copySubtaskSheet}
      </BottomSheet>
    </SheetFooterContext.Provider>
  );
}
