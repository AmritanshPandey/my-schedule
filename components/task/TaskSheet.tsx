"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useAIActions } from "@/lib/ai/useAIActions";
import { useAuth } from "@/contexts/AuthProvider";
import { useAIEnabled } from "@/lib/ai/useAIEnabled";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Input";
import TimeSlotPicker, { type EditableSlot } from "@/components/TimeSlotPicker";
import CategorySheet from "@/components/category/CategorySheet";
import BuilderHints from "@/components/intelligence/BuilderHints";
import { haptic } from "@/lib/haptics";
import { getReminderSettings } from "@/lib/reminders";
import type { DayKey, Goal, Plan, ProgressTracker, Schedule, Task, TaskCategory, TaskSlot, TaskTypeValue } from "@/lib/useScheduleDB";
import type { Routine } from "@planr/core/lib/scheduleTypes";
import type { CategoryDraft } from "@/components/category/CategorySheet";
import { findAvailableSlots, suggestSlots } from "@/lib/availableSlots";
import { mergeCandidates, findMergePartner } from "@/lib/taskMerge";
import { DAYS, DAY_FULL_LABELS, dayKeyOfISO } from "@/lib/scheduleConstants";
import { buildTaskSave, goalOfDraft, goalOptions, pickPlace, placeCheck, placeChips, placeValue, withFittingGuess, withGoal, type TaskSave } from "@/lib/taskPlace";
import { subtaskWords } from "@/lib/subtaskLine";
import { localISODate } from "@/lib/dateUtils";
import type { ScheduleEntry } from "@/components/ScheduleItem";
import { newTimesForTask } from "@/lib/taskMutations";
import { displayToInputTime, inputToDisplayTime, minutesToInputTime, parseTimeToMinutes } from "@/lib/timeUtils";
import { formatTimingChip, parseTaskTiming, type ParsedTiming } from "@/lib/taskTiming";
import { findMatchingBlock, guessIsStale, guessTaskDefaults } from "@/lib/taskGuess";
import { detailsDurationMinutes, formValuesToDetails, subtaskFieldsFor, taskFieldTemplate, type TaskFieldTemplate } from "@/lib/taskFields";
import type { SubtaskFieldKey } from "@planr/core/lib/scheduleTypes";
import { resolveOccurrence } from "@/lib/taskOccurrence";
import { subtaskDraftToEntry, type SubtaskDraft } from "@/lib/subtaskDraft";
import { withoutMark } from "@/lib/subtaskMode";
import { validateTaskSlots } from "@/lib/scheduleRules";
import { buildTaskReviewContext, reviewTaskDraft, type BuilderHint } from "@/lib/intelligence/builderChecks";
import {
  applyGuess,
  applyTiming,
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
} from "@/lib/taskDraft";
import TimingChip from "./TimingChip";
import ExistingBlockOffer from "./ExistingBlockOffer";
import { SheetPager } from "./sheet/SheetPager";
import MainPage, { type MainPageRows, type SubPage } from "./sheet/MainPage";
import CategoryPage from "./sheet/CategoryPage";
import GoalPage from "./sheet/GoalPage";
import WhenRow from "./sheet/WhenRow";
import AllDayRow from "./sheet/AllDayRow";
import DayAllocationPage, { type DayAllocationEnv } from "./sheet/DayAllocationPage";
import DetailsPage from "./sheet/DetailsPage";
import SubtasksPage, { subtaskTimeCheck } from "./sheet/SubtasksPage";
import MorePage from "./sheet/MorePage";
import AddTimesPage from "./sheet/AddTimesPage";
import { nextDateOn, slotMinutes } from "./sheet/slots";

// ── Types ─────────────────────────────────────────────────────────────────────

export type { TaskSave };

export interface TaskSheetProps {
  mode: "create" | "edit";
  task?: Task | null;
  plans: Plan[];
  routines?: Routine[];
  /** What a task can be for; see lib/taskPlace.ts for where it is then kept. */
  goals?: Goal[];
  /** Owns every task's icon and colour; see lib/taskCategories.ts. */
  categories: TaskCategory[];
  /** Every tracker, for a Finance task's "Log amount to" (filtered to the plan). */
  trackers?: ProgressTracker[];
  /** Persist a category created from inside this sheet, returning its id. */
  onCreateCategory: (draft: CategoryDraft) => string;
  /** Change which fields the category's subtasks show; it acts at once, outside Save. */
  onSetCategorySubtaskFields?: (categoryId: string, fields: SubtaskFieldKey[] | undefined) => void;
  activeDay: DayKey;
  activeDays?: DayKey[];
  /** All weekday task lists — lets edit mode load each day's own slots (per-day times). */
  activities?: Partial<Record<DayKey, Task[]>>;
  /** Enables "Free today" in the time-slot editor (see lib/availableSlots.ts). */
  preferences?: Schedule["preferences"];
  isOpen: boolean;
  initialPlanId?: string | null;
  /** Opened from a routine: a new task starts in it. */
  initialRoutineId?: string | null;
  /** Opened from a goal: the task is for it, and the sheet says so. */
  initialGoalId?: string | null;
  initialTaskType?: TaskTypeValue;
  /** Pre-fill start time on create (HH:MM 24-hour format, e.g. "09:30"). */
  initialStartTime?: string;
  /** Pre-fill end time on create (HH:MM 24-hour format, e.g. "10:30"). */
  initialEndTime?: string;
  /** The specific date being edited — enables the "This day only" scope toggle. */
  occurrenceDateISO?: string;
  /** Whether editing just this occurrence is allowed (today/future only). */
  canEditOccurrence?: boolean;
  onClose: () => void;
  onSave: (data: TaskSave) => void;
  /**
   * Add days or times to an existing task, keeping it one task — the edit
   * form's "Add days or times" and the new-task form's existing-block offer.
   */
  onAddTimes?: (taskId: string, additions: Partial<Record<DayKey, TaskSlot[]>>) => void;
  /** A genuinely separate copy ("Copy of …"), a new task. */
  onMakeCopy?: (data: TaskSave) => void;
  /** Switch the form to editing an existing task ("Open it"). */
  onOpenTask?: (task: Task) => void;
  /**
   * Copy a subtask into other existing tasks. Persists immediately (outside this
   * sheet's draft) via the parent's schedule reducer. Omitted → the row's
   * "copy to another task" affordance is hidden.
   */
  onCopySubtaskToTasks?: (entry: ScheduleEntry, targetTaskIds: string[]) => void;
  onDelete?: () => void;
  /** Clear this date's per-date override (restore the recurring template). */
  onResetOccurrence?: () => void;
  /** Pair this task with another overlapping-time task (lib/taskMerge.ts). */
  onMergeTask?: (taskId: string, partnerId: string) => void;
  /** Dissolve this task's merge pair (both sides). */
  onUnmergeTask?: (taskId: string) => void;
  presentation?: "sheet" | "page";
  /** Open an edit on this sub-page (the task page's "Add details"). */
  initialPage?: "details";
}

type Page = "main" | SubPage | "addTimes";

/** Free time on today starts from now; any other day, from its start. */
function slotSearchFrom(dateISO: string) {
  const now = new Date();
  return dateISO === localISODate(now) ? { notBeforeMinutes: now.getHours() * 60 + now.getMinutes() } : undefined;
}

/** "18:00" + 30 → "18:30", wrapping past midnight (24-hour input time). */
function plusMinutes(inputTime: string, minutes: number): string {
  const [h, mm] = inputTime.split(":").map(Number);
  return minutesToInputTime((((h * 60 + mm + minutes) % 1440) + 1440) % 1440);
}

const toInputSlots = (slots: DraftSlot[]): EditableSlot[] =>
  slots.map((s) => ({ startTime: displayToInputTime(s.startTime), endTime: displayToInputTime(s.endTime) }));
const toDisplaySlots = (slots: EditableSlot[]): DraftSlot[] =>
  slots.map((s) => ({ startTime: inputToDisplayTime(s.startTime), endTime: inputToDisplayTime(s.endTime) }));
const isInputTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

const sameJSON = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const without = (set: TaskDraft["guessed"], ...fields: Parameters<TaskDraft["guessed"]["delete"]>[0][]) => {
  const next = new Set(set);
  for (const f of fields) next.delete(f);
  return next;
};

/** A duration field (study, prep + cook…) also sets a one-block task's end from its start. */
function withDetailsDuration(d: TaskDraft, template: TaskFieldTemplate | null): TaskDraft {
  if (!template) return d;
  const total = detailsDurationMinutes(template, formValuesToDetails(template, d.details));
  const sch = d.schedule;
  if (!total || sch.mode === "custom" || sch.slots.length !== 1) return d;
  const start = parseTimeToMinutes(sch.slots[0].startTime);
  if (start === null) return d;
  const endTime = inputToDisplayTime(minutesToInputTime((start + total) % 1440));
  return { ...d, schedule: { ...sch, slots: [{ ...sch.slots[0], endTime }] } };
}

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
  presentation = "sheet",
  initialPage,
}: TaskSheetProps) {
  // ── AI ────────────────────────────────────────────────────────────────────
  const ai = useAIActions();
  const { isGuest } = useAuth();
  const aiEnabled = useAIEnabled();
  const keepBackdropLight = mode === "create" && (!!initialStartTime || !!initialEndTime);
  // Hidden where the on-device model can't run (iOS Safari / the PWA).
  const canExpand = aiEnabled && !isGuest && ai.available;

  // ── Draft and pages ─────────────────────────────────────────────────────────
  const isCreate = mode === "create";
  const todayISOValue = localISODate(new Date());
  // A new task lands on the viewed date: the occurrence's, else the next date on the active weekday.
  const baseDateISO = occurrenceDateISO || nextDateOn([activeDay], todayISOValue);
  const [draft, setDraft] = useState<TaskDraft>(() => emptyDraft({ activeDay, todayISO: baseDateISO, anyTime: true }));
  /** The draft as an edit opened it: a save moves a task between plan and routine only when what it asks for changed. */
  const loadedRef = useRef<TaskDraft | undefined>(undefined);
  const [page, setPage] = useState<Page>("main");
  const [editScope, setEditScope] = useState<"all" | "occurrence">("all");
  const titleRef = useRef<HTMLInputElement>(null);
  /** The page last opened from the main page, whose row gets focus back on return. */
  const [returnTo, setReturnTo] = useState<SubPage | "addTimes" | null>(null);
  /** Whether More options is open: it stays as it was across a visit to another page. */
  const [optionsOpen, setOptionsOpen] = useState(false);
  const openPage = (next: SubPage | "addTimes") => {
    setReturnTo(next);
    // The row just left stays in view even if it was emptied.
    if (next !== "schedule" && next !== "addTimes") setOptionsOpen(true);
    setPage(next);
  };
  const defaultLead = useMemo(() => (isOpen ? getReminderSettings().leadMinutes ?? 0 : 0), [isOpen]);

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
  const [guessNote, setGuessNote] = useState<Parameters<typeof guessNoteText>[1] | null>(null);
  /** The first guess's `before`, kept across successive guesses; null once none is in force. */
  const guessBeforeRef = useRef<FillSnapshot | null>(null);
  const lastGuessSourceRef = useRef<string | null>(null);
  /** The title (typed time removed) once typing pauses — what guesses read. */
  const [settledTitle, setSettledTitle] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;

  function markTouched(...fields: string[]) {
    for (const f of fields) touchedRef.current.add(f);
    setTouchedTick((n) => n + 1);
  }

  const canScopeToOccurrence = mode === "edit" && !!occurrenceDateISO && canEditOccurrence;
  const isOccurrenceScope = canScopeToOccurrence && editScope === "occurrence";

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
    if (mode === "edit" && task) {
      setDraft(loadFromTask(task));
    } else {
      loadedRef.current = undefined;
      // Opened from a plan: that plan. Otherwise none; a task doesn't need one.
      const planId = initialPlanId ?? "";
      const timed = !!initialStartTime && isInputTime(initialStartTime);
      const d = emptyDraft({ activeDay: dayKeyOfISO(baseDateISO), todayISO: baseDateISO, planId, anyTime: !timed });
      d.taskType = initialTaskType ?? "task";
      // Seed from the category matching the plan's icon, as the first plan does.
      const seedIcon = plans.find((p) => p.id === planId)?.emoji || "";
      d.categoryId = categories.find((c) => c.icon === seedIcon)?.id ?? "";
      if (initialStartTime && isInputTime(initialStartTime)) {
        const end = initialEndTime && isInputTime(initialEndTime) ? initialEndTime : plusMinutes(initialStartTime, 30);
        d.schedule.slots = toDisplaySlots([{ startTime: initialStartTime, endTime: end }]);
        d.schedule.touched = true;
        touchedRef.current.add("time");
      }
      // A plan the sheet was opened from is pinned: guesses leave it.
      if (initialPlanId) touchedRef.current.add("plan");
      // Opened from a routine: the task starts in it, and no guess moves it.
      if (initialRoutineId && !initialPlanId) {
        d.routineId = initialRoutineId;
        touchedRef.current.add("plan");
      }
      if (initialGoalId && !initialPlanId && !initialRoutineId) {
        d.goalId = initialGoalId;
        touchedRef.current.add("plan");
      }
      setDraft(withGoal(d, source));
    }
    // "Add details" on the task page lands on that page; Back goes to the main page.
    const startOn = mode === "edit" && initialPage === "details" ? initialPage : null;
    setPage(startOn ?? "main");
    setReturnTo(startOn);
    setOptionsOpen(!!startOn);
    setEditScope("all");
    setTiming(null);
    setTimingOff(false);
    setGuessNote(null);
    guessBeforeRef.current = null;
    lastGuessSourceRef.current = null;
    setSettledTitle("");
    setTouchedTick(0);
    const t = setTimeout(() => titleRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  /** "This day only" edits the date's resolved occurrence; "All days" reloads the template. */
  function applyScope(scope: "all" | "occurrence") {
    setEditScope(scope);
    if (mode !== "edit" || !task) return;
    if (scope === "all") {
      setDraft(loadFromTask(task));
      return;
    }
    const src = occurrenceDateISO ? resolveOccurrence(task, occurrenceDateISO) : task;
    setDraft((d) => ({
      ...d,
      title: src.title,
      note: src.description ?? "",
      // Per-date overrides cover a single block only, so the date's draft is one
      // plain block: a Custom (per-day) task would otherwise save its groups' times.
      // An all-day task stays all-day on its day: no slot, whatever day bounds it stores.
      schedule: { ...d.schedule, mode: "repeat", allDay: task.allDay === true, groups: [], slots: task.allDay ? [] : [{ startTime: src.startTime, endTime: src.endTime }] },
    }));
  }

  // ── Derived ────────────────────────────────────────────────────────────────
  const s = draft.schedule;
  const fieldTemplate = useMemo(() => (draft.categoryId ? taskFieldTemplate({ categoryId: draft.categoryId }, categories) : null), [draft.categoryId, categories]);
  const categorySubtaskFields = useMemo(() => subtaskFieldsFor(categories.find((c) => c.id === draft.categoryId)), [categories, draft.categoryId]);

  const allottedMinutes = useMemo(() => {
    if (s.mode === "custom" || s.allDay) return null;
    const total = s.slots.reduce((sum, x) => sum + (slotMinutes(x) ?? 0), 0);
    return total > 0 ? total : null;
  }, [s.mode, s.allDay, s.slots]);
  const subtaskCheck = subtaskTimeCheck(draft.subtasks, draft.taskType, draft.stepBuffer, allottedMinutes);

  const validation = validateDraft(draft, loadedRef.current);
  /** The draft with the place it will really be saved in: a guess that ends too soon is left out. */
  const placed = withFittingGuess(draft, source, todayISOValue);
  const timeError = useMemo(() => {
    const lists = s.mode === "custom" ? s.groups.filter((g) => !g.allDay).map((g) => g.slots) : s.allDay ? [] : [s.slots];
    for (const list of lists) {
      if (list.length === 0) continue;
      const err = validateTaskSlots(list, { title: draft.title.trim() || "Task", day: activeDay });
      if (err) return err;
    }
    return null;
  }, [s.mode, s.groups, s.allDay, s.slots, draft.title, activeDay]);

  const occurrenceSlot = s.slots[0];
  const occurrenceOk = s.allDay || (!!occurrenceSlot && parseTimeToMinutes(occurrenceSlot.startTime) !== null && parseTimeToMinutes(occurrenceSlot.endTime) !== null);
  const place = isOccurrenceScope ? { past: null, stops: null } : placeCheck(draft, source, todayISOValue, loadedRef.current);
  const canSave = isOccurrenceScope
    ? draft.title.trim().length > 0 && occurrenceOk
    : validation.ok && !timeError && !subtaskCheck.error && !place.past;

  // Why the button is off, said next to it; a tap goes to what's missing.
  const saveHint = canSave
    ? null
    : !draft.title.trim()
      ? "Add a name to save."
      : isOccurrenceScope
        ? "Set a time to save."
        : !validation.ok
          ? validation.missing === "schedule"
            ? "Pick at least one day to save."
            : validation.missing === "range"
              ? "The range has to end after it starts."
              : validation.missing === "end"
                ? "The repeat has to end after it starts."
                : validation.missing === "time"
                  ? "Set the time to hold."
                  : "Add a time slot to save."
          : timeError
            ? timeError.message
            : subtaskCheck.error
              ? "Step times run past the task's time."
              : place.past
                ? "Move the end, or pick an earlier day."
                : null;

  function focusMissing() {
    if (!draft.title.trim()) {
      let smooth = true;
      try { smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* old browser: animate */ }
      titleRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
      titleRef.current?.focus();
      return;
    }
    if (isOccurrenceScope) return;
    if (!validation.ok || timeError) openPage("schedule");
    else if (subtaskCheck.error) openPage("subtasks");
    else if (place.past) document.getElementById("task-past-end")?.focus();
  }

  // ── Builder intelligence (lib/intelligence/builderChecks.ts) ───────────────
  const reviewContext = useMemo(() => {
    if (!isOpen || !activities) return null;
    return buildTaskReviewContext({ plans, activities, preferences } as unknown as Schedule);
  }, [isOpen, activities, plans, preferences]);

  const builderHints = useMemo(() => {
    if (!reviewContext || s.mode === "custom" || s.allDay || s.slots.length !== 1) return [];
    // A single date (one day of a recurring task, or a one-off) is checked on that date alone.
    const dateISO = isOccurrenceScope ? occurrenceDateISO : s.mode === "once" ? s.dateISO : undefined;
    const days = dateISO ? [dayKeyOfISO(dateISO)] : s.mode === "range" && !s.rangeWeekdaysOn ? [...DAYS] : s.days;
    return reviewTaskDraft(
      {
        title: draft.title,
        taskType: draft.taskType,
        days,
        dateISO,
        startTime: displayToInputTime(s.slots[0].startTime),
        endTime: displayToInputTime(s.slots[0].endTime),
        taskId: mode === "edit" ? task?.id : undefined,
      },
      reviewContext,
    );
  }, [reviewContext, isOccurrenceScope, occurrenceDateISO, s, draft.title, draft.taskType, mode, task?.id]);

  function applyBuilderHint(hint: BuilderHint) {
    if (hint.action?.kind !== "set_time") return;
    const slots = toDisplaySlots([{ startTime: hint.action.startTime, endTime: hint.action.endTime }]);
    markTouched("time");
    setTiming(null);
    setTimingOff(true);
    setDraft((d) => ({ ...d, schedule: { ...d.schedule, slots, allDay: false, touched: true }, guessed: without(d.guessed, "time") }));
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

  function handleTitleChange(next: string) {
    let d: TaskDraft = { ...draft, title: next };
    if (!isCreate) return setDraft(d);
    if (!next.trim()) {
      if (timing) d = clearTiming(d, timing);
      setTiming(null);
      setTimingOff(false);
      return setDraft(d);
    }
    if (timingOff) return setDraft(d);
    const parsed = parseTaskTiming(next, timingContext);
    if (!parsed) {
      if (timing) {
        d = clearTiming(d, timing);
        setTiming(null);
      }
      return setDraft(d);
    }
    const r = applyTiming(d, parsed, timing?.before ?? null, guessBeforeRef.current);
    setDraft(r.draft);
    if (r.before) setTiming({ parsed, before: r.before });
  }

  /** ✕ on the chip: back to the time and days from before, and stop reading the title. */
  function undoTiming() {
    if (timing) setDraft(clearTiming(draft, timing));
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
    () => (isOpen && isCreate && settledTitle ? findMatchingBlock((activities ?? {}) as Schedule["activities"], settledTitle, todayISOValue) : null),
    [isOpen, isCreate, settledTitle, activities, todayISOValue],
  );

  useEffect(() => {
    if (!isOpen || !isCreate || !settledTitle) return;
    const guess = guessTaskDefaults(scheduleLike, settledTitle, todayISOValue);
    const prev = guessBeforeRef.current;
    let d = draftRef.current;
    if (guess.source === "default") {
      // The title no longer matches a block: put back what the guess replaced.
      if (prev) setDraft(undoFill(d, prev));
      guessBeforeRef.current = null;
      lastGuessSourceRef.current = null;
      setGuessNote(null);
      return;
    }
    // Days and times come only from an exact match: a weaker guess first hands back what one set.
    if (prev && lastGuessSourceRef.current === "match" && guess.source !== "match") d = undoFill(d, prev);
    const touched = new Set(touchedRef.current);
    if (timingRef.current) {
      touched.add("time");
      touched.add("days");
    }
    const r = applyGuess(d, guess, touched, { plans, categories });
    guessBeforeRef.current = prev ?? r.before;
    lastGuessSourceRef.current = guess.source;
    setDraft(r.draft);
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
    if (s.mode !== "repeat" || s.every.unit !== "week" || s.every.interval !== 1 || s.end.kind !== "never" || s.allDay) return null;
    if (["plan", "category", "list", "note", "type"].some((f) => touchedRef.current.has(f))) return null;
    if (draft.taskType !== (match.task.taskType ?? "task")) return null;
    const timed = s.slots.filter((x) => x.startTime && x.endTime);
    if (timed.length === 0 || s.days.length === 0) return null;
    const additions: Partial<Record<DayKey, TaskSlot[]>> = Object.fromEntries(s.days.map((day) => [day, timed]));
    const name = match.task.title.trim();
    const fresh = newTimesForTask(scheduleLike, match.task.id, additions);
    const newDays = DAYS.filter((d) => fresh[d]);
    const time = (slot: TaskSlot) => formatTimingChip({ title: "", matched: "", ...slot });
    if (newDays.length === 0) {
      if (!onOpenTask) return null;
      // A block with different times per day is named by its days alone.
      const sameTimes = new Set(match.days.map((d) => JSON.stringify(match.perDaySlots[d]))).size <= 1;
      const first = sameTimes ? match.perDaySlots[match.days[0]]?.[0] : undefined;
      const runs = formatTimingChip({ title: "", matched: "", days: match.days });
      return { message: `${name} already runs ${runs}${first ? ` ${time(first)}` : ""}.`, actionLabel: "Open it", onAction: () => onOpenTask(match.task) };
    }
    const names = newDays.map((d) => DAY_FULL_LABELS[d]);
    const dayList = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return { message: `Add ${dayList} ${time(fresh[newDays[0]]![0])} to your ${name}?`, actionLabel: "Add", onAction: () => onAddTimes(match.task.id, fresh) };
    // touchedTick: a hand edit to plan, category, list, note or type hides the offer.
  }, [match, onAddTimes, onOpenTask, s, draft.taskType, scheduleLike, touchedTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Sub-page commits ───────────────────────────────────────────────────────
  function commitGoal(value: string) {
    const next = pickPlace(draft, value, source);
    if (next !== draft) {
      markTouched("plan");
      setGuessNote(null);
      setDraft(next);
    } else if (draft.guessed.has("plan")) {
      // Picking what was guessed makes it theirs.
      markTouched("plan");
      setDraft({ ...draft, guessed: without(draft.guessed, "plan") });
    }
    setPage("main");
  }

  function commitCategory(next: TaskDraft) {
    if (next.categoryId !== draft.categoryId) {
      markTouched("category");
      setGuessNote(null);
      setDraft({ ...next, guessed: without(next.guessed, "category") });
    }
    setPage("main");
  }

  function changeSchedule(b: DraftSchedule) {
    const a = draft.schedule;
    const timeChanged = !sameJSON([a.slots, a.allDay, a.groups], [b.slots, b.allDay, b.groups]);
    const daysChanged = a.mode !== b.mode || a.dateISO !== b.dateISO || !sameJSON([a.days, a.every], [b.days, b.every]) || a.rangeWeekdaysOn !== b.rangeWeekdaysOn;
    const fields: ("time" | "days")[] = [];
    if (timeChanged) fields.push("time");
    if (daysChanged) fields.push("days");
    let title = draft.title;
    if (fields.length) {
      markTouched(...fields);
      // What was typed is in the When row now, so it leaves the title: "Gym 7am" moved to 8 must not still say 7am.
      if (timing) title = timing.parsed.title || title;
      setTiming(null);
      setTimingOff(true);
    }
    setDraft({ ...draft, title, schedule: b, guessed: without(draft.guessed, ...fields) });
  }

  function commitSchedule(next: TaskDraft) {
    changeSchedule(next.schedule);
    setPage("main");
  }

  function setType(taskType: TaskTypeValue) {
    markTouched("type");
    // Held time is for nothing (placeForTask); its goal is only put aside, in case it turns back into a task.
    setDraft((d) => ({ ...d, taskType }));
  }

  function commitDetails(next: TaskDraft) {
    const durationChanged =
      !!fieldTemplate && fieldTemplate.fields.some((f) => f.role === "duration" && (next.details[f.key] ?? "") !== (draft.details[f.key] ?? ""));
    setDraft(durationChanged ? withDetailsDuration(next, fieldTemplate) : next);
    setPage("main");
  }

  function commitSubtasks(next: TaskDraft, listChanged: boolean) {
    if (listChanged) {
      markTouched("list");
      setDraft({ ...next, guessed: without(next.guessed, "list") });
    } else {
      setDraft(next);
    }
    setPage("main");
  }

  function commitMore(next: TaskDraft) {
    if (next.note !== draft.note) markTouched("note");
    setDraft(next);
    setPage("main");
  }

  // ── Save ───────────────────────────────────────────────────────────────────
  /**
   * Enter or the button. A guess still in force from an earlier name goes first,
   * unless this name makes the same one. Saving waits for that to be rendered,
   * so whether it can save, and what, is read without it.
   */
  const [submits, setSubmits] = useState(0);
  function submit() {
    const name = timing ? timing.parsed.title : draft.title.trim();
    if (guessBeforeRef.current && guessIsStale(scheduleLike, settledTitle, name, todayISOValue)) {
      setDraft(undoFill(draft, guessBeforeRef.current));
      guessBeforeRef.current = null;
      lastGuessSourceRef.current = null;
      setGuessNote(null);
    }
    setSubmits((n) => n + 1);
  }
  useEffect(() => {
    if (submits === 0) return;
    if (canSave) handleSave();
    else focusMissing();
  }, [submits]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSave() {
    if (!canSave) return;
    // The time typed in the title leaves it only now.
    const title = timing ? timing.parsed.title : draft.title.trim();
    const taskId = mode === "edit" ? task?.id : undefined;
    if (isOccurrenceScope && task && occurrenceDateISO) {
      const data = draftToSave({ ...draft, title }, { plans, categories, dayStartTime: preferences?.dayStartTime, sleepHours: preferences?.sleepHours, todayISO: todayISOValue, taskId });
      // The day bounds an any-time task stores are not an edit: send them back as they were.
      const src = task.allDay ? resolveOccurrence(task, occurrenceDateISO) : null;
      const taskDraft = src ? { ...data.taskDraft, startTime: src.startTime, endTime: src.endTime } : data.taskDraft;
      return onSave({ ...data, taskDraft, id: task.id, scope: "occurrence" });
    }
    onSave(buildTaskSave({ ...draft, title }, scheduleLike, { todayISO: todayISOValue, taskId, loaded: loadedRef.current }));
  }

  /** "Add days or times": the picked days (or extra times on days it runs) join this task. */
  function confirmAddTimes(days: DayKey[], slots: EditableSlot[]) {
    if (!task || !onAddTimes || days.length === 0) return;
    const display = toDisplaySlots(slots.filter((x) => x.startTime && x.endTime));
    if (display.length === 0) return;
    onAddTimes(task.id, Object.fromEntries(days.map((d) => [d, display])));
    setPage("main");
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
    setPage("main");
  }

  // ── Subtask helpers (AI expand, copy to another task) ──────────────────────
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

  async function* subtaskStream(goal: string, picks: string[]): AsyncGenerator<string> {
    if (!draft.title.trim()) return;
    const hints = [goal.trim(), ...picks].filter(Boolean).join(". ");
    const taskLabel = hints ? `${draft.title.trim()} — ${hints}` : draft.title.trim();
    yield* ai.streamSubtasks(taskLabel, placeChips(placed, source).at(-1)?.label);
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
    ? new Date(occurrenceDateISO + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
    : "";
  const hasOccurrenceOverride = !!(task && occurrenceDateISO && (() => {
    const ex = task.exceptions?.[occurrenceDateISO];
    return ex && (ex.title !== undefined || ex.startTime !== undefined || ex.endTime !== undefined || ex.description !== undefined);
  })());

  const noteText = guessNote && guessNoteText(placed, guessNote);
  const titleExtras = (
    <>
      {isCreate && timing && <TimingChip label={formatTimingChip(timing.parsed)} onUndo={undoTiming} />}
      {offer && <ExistingBlockOffer message={offer.message} actionLabel={offer.actionLabel} onAction={offer.onAction} />}
      {noteText && <p className="mt-2 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">{noteText}</p>}
    </>
  );

  const occurrenceFields = (
    <div className="space-y-7">
      {s.allDay ? (
        <AllDayRow on onChange={() => {}} readOnly />
      ) : (
        <TimeSlotPicker
          slots={toInputSlots(s.slots.slice(0, 1))}
          onSlotsChange={(next) => setDraft((d) => ({ ...d, schedule: { ...d.schedule, slots: toDisplaySlots(next.slice(0, 1)) } }))}
        />
      )}
      <Textarea
        label="Note (optional)"
        value={draft.note}
        onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
        placeholder="Short note or context…"
        autoComplete="off"
        spellCheck
        aria-label="Task note"
      />
    </div>
  );

  const goalId = goalOfDraft(placed, source);
  // A goal's trackers sit on its plans.
  const trackerPlanIds = goalId ? plans.filter((p) => p.goalId === goalId).map((p) => p.id) : placed.planId ? [placed.planId] : null;
  const placeName = placeChips(placed, source).at(-1)?.label ?? "";
  const past = place.past && pastEndText(place.past);
  const when = (
    <div className="space-y-3">
      <WhenRow schedule={s} env={dayEnv} typed={timing?.parsed.matched} onChange={changeSchedule} onOpenSchedule={() => openPage("schedule")} />
      {past && (
        <div role="alert" className="rounded-2xl border border-amber-500/40 bg-amber-50 p-3.5 dark:border-amber-400/30 dark:bg-amber-400/[0.08]">
          <p className="text-[14px] font-medium leading-snug text-neutral-900 dark:text-white">{past.message}</p>
          <Button id="task-past-end" variant="secondary" size="md" className="mt-2.5" onClick={() => setDraft((d) => ({ ...d, extendEndISO: place.past!.lastISO }))}>
            {past.action}
          </Button>
        </div>
      )}
      {place.stops && <p className="text-[14px] text-neutral-600 dark:text-neutral-400">{stopsText(placeName, place.stops)}</p>}
    </div>
  );

  const back = () => setPage("main");
  const sheetContent = (
    <>
      <SheetPager pageKey={page} depth={page === "main" ? 0 : 1}>
        {page === "main" && (
          <MainPage
            mode={mode}
            presentation={presentation}
            taskType={draft.taskType}
            onTypeChange={setType}
            title={draft.title}
            titleRef={titleRef}
            onTitleChange={handleTitleChange}
            onTitleEnter={submit}
            titleExtras={titleExtras}
            scope={
              canScopeToOccurrence
                ? {
                    value: editScope,
                    onChange: applyScope,
                    note: isOccurrenceScope ? (
                      <p className="mt-2 text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">
                        Changes apply only to {occurrenceDateLabel}: title, time &amp; note.
                        {hasOccurrenceOverride && onResetOccurrence && (
                          <>
                            {" "}
                            <button type="button" onClick={() => { haptic("light"); onResetOccurrence(); }} className="font-semibold text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400">
                              Reset this day
                            </button>
                          </>
                        )}
                      </p>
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
            saveLabel={mode === "create" ? "Add task" : isOccurrenceScope ? "Save this day" : "Save changes"}
            canSave={canSave}
            saveHint={saveHint}
            onSave={submit}
            onFocusMissing={focusMissing}
            onAddTimes={mode === "edit" && !isOccurrenceScope && (onAddTimes || onMakeCopy) ? () => openPage("addTimes") : undefined}
            onDelete={mode === "edit" && !isOccurrenceScope && onDelete ? () => { haptic("light"); onDelete(); } : undefined}
            onClose={onClose}
          />
        )}
        {page === "goal" && (
          <GoalPage options={goalOptions(source, placed)} value={placeValue(placed, source)} onPick={commitGoal} onBack={back} presentation={presentation} />
        )}
        {page === "category" && (
          <CategoryPage
            draft={draft}
            categories={categories}
            onNewCategory={(select) => { selectNewCategoryRef.current = select; setCategorySheetOpen(true); }}
            onCommit={commitCategory}
            onBack={back}
            presentation={presentation}
          />
        )}
        {page === "schedule" && <DayAllocationPage draft={draft} env={dayEnv} onCommit={commitSchedule} onBack={back} presentation={presentation} />}
        {page === "details" && fieldTemplate && (
          <DetailsPage
            draft={draft}
            template={fieldTemplate}
            trackers={trackers.filter((t) => !trackerPlanIds || trackerPlanIds.includes(t.planId ?? ""))}
            onCommit={commitDetails}
            onBack={back}
            presentation={presentation}
          />
        )}
        {page === "subtasks" && (
          <SubtasksPage
            draft={draft}
            fieldTemplate={fieldTemplate}
            categoryFields={categorySubtaskFields}
            category={categories.find((c) => c.id === draft.categoryId)}
            onSetCategorySubtaskFields={onSetCategorySubtaskFields}
            allottedMinutes={allottedMinutes}
            expand={canExpand && draft.title.trim() ? { contextLabel: draft.title.trim(), stream: subtaskStream } : undefined}
            onCopyToTask={onCopySubtaskToTasks && copyCandidates.length > 0 ? (sub) => { setCopySubtask(sub); setCopyTargetIds([]); } : undefined}
            onCommit={commitSubtasks}
            onBack={back}
            presentation={presentation}
          />
        )}
        {page === "more" && (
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
            presentation={presentation}
          />
        )}
        {page === "addTimes" && (
          <AddTimesPage
            taskName={draft.title.trim()}
            initialSlots={toInputSlots(s.mode === "custom" ? s.groups[0]?.slots ?? [] : s.slots)}
            onAddTimes={onAddTimes ? confirmAddTimes : undefined}
            onMakeCopy={onMakeCopy ? confirmMakeCopy : undefined}
            onBack={back}
            presentation={presentation}
          />
        )}
      </SheetPager>

    </>
  );

  // Creating a category without leaving the task; it is picked on the Category page.
  const categorySheet = (
    <CategorySheet
      open={categorySheetOpen}
      category={null}
      categories={categories}
      onClose={() => { setCategorySheetOpen(false); selectNewCategoryRef.current = null; }}
      onSave={(catDraft) => {
        const id = onCreateCategory(catDraft);
        selectNewCategoryRef.current?.(id);
        selectNewCategoryRef.current = null;
        setCategorySheetOpen(false);
      }}
    />
  );

  // Copy-a-subtask-into-other-tasks picker, layered over the form.
  const copySubtaskSheet = (
    <BottomSheet open={copySubtask !== null} onClose={() => setCopySubtask(null)}>
      <div className="flex flex-col px-5 pb-6 pt-4">
        <SheetHeader eyebrow="Copy step" title="Add to other tasks" onClose={() => setCopySubtask(null)} />
        <p className="mb-3 mt-3 text-[14px] text-neutral-600 dark:text-neutral-400">Pick the tasks that should also get this step.</p>
        <div className="mb-5 max-h-[46vh] space-y-2 overflow-y-auto">
          {copyCandidates.length === 0 ? (
            <p className="py-6 text-center text-[14px] text-neutral-600 dark:text-neutral-400">No other tasks to copy into yet.</p>
          ) : (
            copyCandidates.map((c) => {
              const sel = copyTargetIds.includes(c.id);
              const planTitle = plans.find((p) => p.id === c.planId)?.title;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => setCopyTargetIds((prev) => (sel ? prev.filter((id) => id !== c.id) : [...prev, c.id]))}
                  className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors ${
                    sel
                      ? "border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900"
                      : "border-neutral-200 bg-white text-neutral-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200"
                  }`}
                >
                  <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${sel ? "border-transparent bg-white/20 dark:bg-black/10" : "border-neutral-300 dark:border-white/20"}`}>
                    {sel && <IconCheck size={13} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">{c.title}</span>
                    {planTitle && <span className={`block truncate text-[12px] ${sel ? "opacity-70" : "text-neutral-600 dark:text-neutral-400"}`}>{planTitle}</span>}
                  </span>
                </button>
              );
            })
          )}
        </div>
        <Button fullWidth onClick={confirmCopyToTask} disabled={copyTargetIds.length === 0}>
          <IconCopy size={15} />
          Copy to {copyTargetIds.length || ""} task{copyTargetIds.length === 1 ? "" : "s"}
        </Button>
      </div>
    </BottomSheet>
  );

  if (presentation === "page") {
    return (
      <AnimatePresence>
        {isOpen && (
          <m.div
            key="task-page"
            initial={{ opacity: 0, x: 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 28 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-40 h-dvh overflow-y-auto overscroll-contain bg-ground text-neutral-900 dark:text-white"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            {sheetContent}
            {categorySheet}
            {copySubtaskSheet}
          </m.div>
        )}
      </AnimatePresence>
    );
  }

  return (
    <>
      <BottomSheet
        open={isOpen}
        // Esc or the backdrop on a sub-page goes back (discarding it), as its back button does.
        onClose={page === "main" ? onClose : back}
        backdropClassName={keepBackdropLight ? "bg-black/24" : undefined}
        desktopMinWidth={768}
        desktopWidth="max-w-[560px]"
        // A field scrolled into view above the keyboard clears the pinned footer.
        className="scroll-pb-24"
      >
        {sheetContent}
      </BottomSheet>
      {categorySheet}
      {copySubtaskSheet}
    </>
  );
}
