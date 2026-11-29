"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import {
  IconArrowLeft,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconCopy,
  IconCopyPlus,
  IconMinus,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import { parseGeneratedSubtasks } from "@/lib/aiActions";
import AIActionSheet, { type ResultItem } from "@/components/ai/AIActionSheet";
import { useAIActions } from "@/lib/ai/useAIActions";
import { useAuth } from "@/contexts/AuthProvider";
import { useAIEnabled } from "@/lib/ai/useAIEnabled";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import Input, { FORM_LABEL, Textarea } from "@/components/ui/Input";
import AddRowButton from "@/components/ui/AddRowButton";
import SegmentedControl from "@/components/ui/SegmentedControl";
import WeekdayPicker from "@/components/ui/WeekdayPicker";
import { ChipRow, ChoiceChip, choiceChipTone } from "@/components/ui/FormChips";
import { typography } from "@/components/ui/Typography";
import { defaultSubtaskMode, subtaskModeOf, withoutMark, type SubtaskMode } from "@/lib/subtaskMode";
import { SUBTASK_MODE_HINT, SUBTASK_MODE_LABEL } from "@/lib/subtaskModeCopy";
import TimeSlotPicker, { type EditableSlot } from "@/components/TimeSlotPicker";
import { CategorySelector } from "./CategorySelector";
import CategorySheet, { type CategoryDraft } from "@/components/category/CategorySheet";
import { haptic } from "@/lib/haptics";
import { getReminderSettings } from "@/lib/reminders";
import { REMINDER_LEAD_OPTIONS, leadLabel } from "@planr/core/lib/reminders";
import type { DayKey, Plan, ProgressTracker, Schedule, Task, TaskCategory, TaskRecurrence, TaskTypeValue } from "@/lib/useScheduleDB";
import { findAvailableSlots, suggestSlots } from "@/lib/availableSlots";
import { computeUsualTimeSlot } from "@/lib/usualTimeSlot";
import { mergeCandidates, findMergePartner } from "@/lib/taskMerge";
import { DAYS, DAY_LABELS } from "@/lib/useScheduleDB";
import { DAY_FULL_LABELS } from "@/lib/scheduleConstants";
import { localISODate, formatDate } from "@/lib/dateUtils";
import type { ScheduleEntry } from "@/components/ScheduleItem";
import {
  uid,
  displayToInputTime,
  inputToDisplayTime,
  getSlots,
  newTimesForTask,
} from "@/lib/taskMutations";
import { formatTimingChip, parseTaskTiming, type ParsedTiming } from "@/lib/taskTiming";
import { findMatchingBlock, guessTaskDefaults } from "@/lib/taskGuess";
import TimingChip from "./TimingChip";
import ExistingBlockOffer from "./ExistingBlockOffer";
import type { TaskSlot } from "@/lib/useScheduleDB";
import { parseTimeToMinutes, formatMinutes, minutesToInputTime } from "@/lib/timeUtils";
import { detailsDurationMinutes, detailsToFormValues, formValuesToDetails, showsStrengthFields, taskFieldTemplate } from "@/lib/taskFields";
import TaskDetailsFields from "@/components/task/TaskDetailsFields";
import { resolveOccurrence } from "@/lib/taskOccurrence";
import { constrainTaskToPlanWindow } from "@/lib/planTaskWindow";
import { PlanSelector } from "./PlanSelector";
import SubtaskDraftRow from "./SubtaskDraftRow";
import { entryToSubtaskDraft, subtaskDraftToEntry, type SubtaskDraft } from "@/lib/subtaskDraft";
import { validateTaskSlots } from "@/lib/scheduleRules";
import BuilderHints from "@/components/intelligence/BuilderHints";
import { buildTaskReviewContext, reviewTaskDraft, type BuilderHint } from "@/lib/intelligence/builderChecks";
import DateInput from "@/components/ui/DateInput";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface TaskSaveData {
  taskDraft: Omit<Task, "id">;
  taskId?: string;          // only present in edit mode
  repeatDays: DayKey[];
  planItems: {
    planId: string;
    items: ScheduleEntry[];
  } | null;
  /** "occurrence" = apply edits to just `occurrenceDateISO` (per-date override). */
  scope?: "all" | "occurrence";
  /** Recurrence rule (absent = plain weekly on the repeatDays). */
  recurrence?: TaskRecurrence;
  /**
   * When set, each listed weekday gets its own slots (custom-per-day). Routes to
   * updateTaskPerDay. Absent = the uniform slots on `taskDraft` apply to all days.
   */
  perDaySlots?: Partial<Record<DayKey, TaskSlot[]>>;
}

const JS_DAYS: DayKey[] = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function weekdayOfISO(iso: string): DayKey {
  return JS_DAYS[new Date(iso + "T00:00:00").getDay()];
}

/** Matches PlanDetailView.tsx's formatPlanRange wording, so a plan's active
 *  window reads identically wherever it's surfaced. */
function formatPlanRange(plan: Pick<Plan, "startDate" | "endDate"> | null): string {
  if (!plan || (!plan.startDate && !plan.endDate)) return "";
  if (plan.startDate && plan.endDate) return `${formatDate(plan.startDate)} – ${formatDate(plan.endDate)}`;
  if (plan.startDate) return `Starts ${formatDate(plan.startDate)}`;
  return `Ends ${formatDate(plan.endDate ?? "")}`;
}

export interface TaskSheetProps {
  mode: "create" | "edit";
  task?: Task | null;
  plans: Plan[];
  /** Owns every task's icon and colour; see lib/taskCategories.ts. */
  categories: TaskCategory[];
  /** Every tracker, for a Finance task's "Log amount to" (filtered to the plan). */
  trackers?: ProgressTracker[];
  /** Persist a category created from inside this sheet, returning its id. */
  onCreateCategory: (draft: CategoryDraft) => string;
  /**
   * Rename / recolour an existing category without leaving the task. Omitted →
   * the picker rows show no pencil.
   */
  onUpdateCategory?: (id: string, draft: CategoryDraft) => void;
  /** Omitted → no trash on the picker rows. Guarded by `categoryUsage`. */
  onDeleteCategory?: (id: string) => void;
  /**
   * Task counts per category, from `categoryUsageCounts`. Deleting one that is
   * in use is blocked rather than cascading, and the count is what makes the
   * refusal explainable.
   */
  categoryUsage?: ReadonlyMap<string, number>;
  activeDay: DayKey;
  activeDays?: DayKey[];
  /** All weekday task lists — lets edit mode load each day's own slots (per-day times). */
  activities?: Partial<Record<DayKey, Task[]>>;
  /** Enables the "Suggested times" chip row (see lib/availableSlots.ts).
   *  Omitted → the row is hidden, existing callers unaffected. */
  preferences?: Schedule["preferences"];
  isOpen: boolean;
  initialPlanId?: string | null;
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
  onSave: (data: TaskSaveData) => void;
  /**
   * Add days or times to an existing task, keeping it one task — the edit
   * form's "Add days or times" and the new-task form's existing-block offer.
   */
  onAddTimes?: (taskId: string, additions: Partial<Record<DayKey, TaskSlot[]>>) => void;
  /** A genuinely separate copy ("Copy of …"), a new task. */
  onMakeCopy?: (data: TaskSaveData) => void;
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
  /**
   * Pair this task with another overlapping-time task so the calendar renders
   * them as one combined block (lib/taskMerge.ts). Persists immediately, same
   * as onCopySubtaskToTasks. Omitted → the "Occurs with" section is hidden.
   */
  onMergeTask?: (taskId: string, partnerId: string) => void;
  /** Dissolve this task's merge pair (both sides). */
  onUnmergeTask?: (taskId: string) => void;
  presentation?: "sheet" | "page";
}

// ── Segmented option tables ──────────────────────────────────────────────────
// Hoisted so the arrays keep a stable identity across renders, and so the copy
// for every mode switch in this sheet reads in one place.

const SCOPE_OPTIONS = [
  { value: "all", label: "All days" },
  { value: "occurrence", label: "This day only" },
] as const satisfies readonly { value: "all" | "occurrence"; label: string }[];

const TYPE_OPTIONS = [
  { value: "task", label: "Task" },
  { value: "session", label: "Session" },
  { value: "commitment", label: "Commitment" },
] as const satisfies readonly { value: TaskTypeValue; label: string }[];

const PER_DAY_OPTIONS = [
  { value: "same", label: "Same every day" },
  { value: "custom", label: "Custom per day" },
] as const;

// "Every N wks" carried a placeholder letter and an abbreviation. "Every few
// weeks" fixed the words but overflowed a third of a 375px sheet and truncated
// to "Every few w…". "Multi-week" says the same thing in the space available,
// and the stepper directly below names the actual interval.
const REPEAT_OPTIONS = [
  { value: "weekly", label: "Weekly" },
  { value: "interval", label: "Multi-week" },
  { value: "once", label: "One-off" },
] as const;

function isValidInputTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** Convert a task's display-format time blocks into editable (input-format) slots. */
function toInputSlots(source: { startTime: string; endTime: string; slots?: TaskSlot[] }): EditableSlot[] {
  return getSlots(source).map((s) => ({
    startTime: displayToInputTime(s.startTime),
    endTime: displayToInputTime(s.endTime),
  }));
}

/** Convert editable (input-format) slots back into display-format time blocks. */
function toDisplaySlots(slots: EditableSlot[]): TaskSlot[] {
  return slots.map((s) => ({
    startTime: inputToDisplayTime(s.startTime),
    endTime: inputToDisplayTime(s.endTime),
  }));
}

function slotsAllValid(slots: EditableSlot[]): boolean {
  return slots.length > 0 && slots.every((s) => isValidInputTime(s.startTime) && isValidInputTime(s.endTime));
}

// ── Main sheet ────────────────────────────────────────────────────────────────

/** Free time on today starts from now; any other day, from its start. */
function slotSearchFrom(dateISO: string) {
  const now = new Date();
  return dateISO === localISODate(now) ? { notBeforeMinutes: now.getHours() * 60 + now.getMinutes() } : undefined;
}

/** "18:00" + 30 → "18:30", wrapping past midnight (24-hour input time). */
function plusMinutes(inputTime: string, minutes: number): string {
  const [h, m] = inputTime.split(":").map(Number);
  const total = (((h * 60 + m + minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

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
  presentation = "sheet",
}: TaskSheetProps) {
  // ── AI ────────────────────────────────────────────────────────────────────
  const ai = useAIActions();
  const { isGuest } = useAuth();
  const aiEnabled = useAIEnabled();
  const keepBackdropLight = mode === "create" && (!!initialStartTime || !!initialEndTime);
  // Needs AI switched on, a signed-in user, and a provider that can actually
  // run here — hidden rather than shown-and-blocked, since this is a small
  // inline affordance with no room for its own gate card. `ai.available` is
  // what keeps this off in iOS Safari / the PWA, where loading the on-device
  // model would crash the tab (lib/ai/deviceCapability.ts).
  const canExpand = aiEnabled && !isGuest && ai.available;

  // ── Form state ─────────────────────────────────────────────────────────────
  const [planId, setPlanId] = useState("");
  const [expandSheetOpen, setExpandSheetOpen] = useState(false);
  const [taskType, setTaskType] = useState<TaskTypeValue>("task");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  // Time blocks in HTML input format ("HH:MM"). One = single block; many = phases.
  const [slots, setSlots] = useState<EditableSlot[]>([{ startTime: "", endTime: "" }]);
  // Custom-per-day: when false, `slots` applies to every repeat day. When true,
  // each repeat day has its own slots (editDay picks which one the editor edits).
  const [sameEveryDay, setSameEveryDay] = useState(true);
  const [perDaySlots, setPerDaySlots] = useState<Partial<Record<DayKey, EditableSlot[]>>>({});
  const [editDay, setEditDay] = useState<DayKey>(activeDay);
  const [repeatDays, setRepeatDays] = useState<DayKey[]>([activeDay]);
  const [subtasks, setSubtasks] = useState<SubtaskDraft[]>([]);
  // Null until the user picks: the default follows one-off vs repeating.
  const [pickedMode, setPickedMode] = useState<SubtaskMode | null>(null);
  // Standard rest inserted between session steps. Session-only; counts toward
  // the step total (and the allotted-time check) but never moves the task's
  // own start/end — see `Task.stepBufferMinutes`.
  const [stepBuffer, setStepBuffer] = useState<number | undefined>(undefined);
  // Minutes before the start to remind; undefined = the Settings default.
  const [reminderLead, setReminderLead] = useState<number | undefined>(undefined);
  // Read when the sheet opens, so "Default" names what the default currently is.
  const defaultLead = useMemo(() => (isOpen ? getReminderSettings().leadMinutes ?? 0 : 0), [isOpen]);
  const [focusNewSubtask, setFocusNewSubtask] = useState(false);
  const [duplicateStep, setDuplicateStep] = useState<"idle" | "picking">("idle");
  const [duplicateDays, setDuplicateDays] = useState<DayKey[]>([]);
  const [editScope, setEditScope] = useState<"all" | "occurrence">("all");
  // Recurrence: weekly (every matching weekday), interval (every N weeks), or once (single date).
  // Identity comes from the task's category, so there is nothing to pick here
  // beyond which category it is. See components/category/CategorySheet.tsx.
  const [categoryId, setCategoryId] = useState<string>("");
  // The category's own fields (lib/taskFields.ts), as typed strings.
  const [details, setDetails] = useState<Record<string, string>>({});
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  /** Non-null puts the category sheet in edit mode for that category. */
  const [editingCategory, setEditingCategory] = useState<TaskCategory | null>(null);
  const [repeatMode, setRepeatMode] = useState<"weekly" | "interval" | "once">("weekly");
  const [intervalWeeks, setIntervalWeeks] = useState(2);
  const [onceDate, setOnceDate] = useState("");
  // Optional active window — the task only appears within [activeFrom, activeUntil].
  const [activeFrom, setActiveFrom] = useState("");
  const [activeUntil, setActiveUntil] = useState("");

  const titleRef = useRef<HTMLInputElement>(null);

  // ── Faster adding (create only): typed times, guesses, the existing-block
  // offer. See lib/taskTiming.ts and lib/taskGuess.ts.
  const isCreate = mode === "create";
  const daysRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLDivElement>(null);
  const planRef = useRef<HTMLDivElement>(null);
  /** The time and days the title set, and what they were before, for ✕. */
  const [timing, setTiming] = useState<{ parsed: ParsedTiming; before: { slots: EditableSlot[]; days: DayKey[] }; guess?: GuessSnapshot | null } | null>(null);
  /** After ✕, or a time or day set by hand: the title isn't read until it's cleared. */
  const [timingOff, setTimingOff] = useState(false);
  /** Fields changed by hand. Guesses and the offer respect them. */
  const touchedRef = useRef<Set<string>>(new Set());
  const [touchedTick, setTouchedTick] = useState(0);
  const [guessNote, setGuessNote] = useState<string | null>(null);
  /** What guessed fields held before the first guess, so a title that stops matching puts them back. */
  const guessBeforeRef = useRef<GuessSnapshot | null>(null);
  /** The title (typed time removed) once typing pauses — what guesses read. */
  const [settledTitle, setSettledTitle] = useState("");
  const [moreOpen, setMoreOpenState] = useState(false);
  /** The "Add days or times" sheet's time. */
  const [addSlots, setAddSlots] = useState<EditableSlot[]>([{ startTime: "", endTime: "" }]);

  function markTouched(field: "plan" | "category" | "note" | "type" | "list" | "time" | "days") {
    touchedRef.current.add(field);
    setTouchedTick((n) => n + 1);
    if (field === "plan" || field === "category") setGuessNote(null);
  }

  function setMoreOpen(open: boolean) {
    setMoreOpenState(open);
    try { sessionStorage.setItem("planr.taskSheet.more", open ? "1" : "0"); } catch { /* private mode: fine */ }
  }

  // Anchor for "every N weeks" + default date for a one-off: the viewed date, else today.
  const baseDateISO = occurrenceDateISO || localISODate(new Date());

  // The "This day only" scope is offered when editing an existing task on a known
  // current/future date. Per-date overrides cover title/time/note (not subtasks).
  const canScopeToOccurrence = mode === "edit" && !!occurrenceDateISO && canEditOccurrence;
  const isOccurrenceScope = canScopeToOccurrence && editScope === "occurrence";
  const occurrenceDateLabel = occurrenceDateISO
    ? new Date(occurrenceDateISO + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })
    : "";
  const hasOccurrenceOverride = !!(
    task && occurrenceDateISO && (() => {
      const ex = task.exceptions?.[occurrenceDateISO];
      return ex && (ex.title !== undefined || ex.startTime !== undefined || ex.endTime !== undefined || ex.description !== undefined);
    })()
  );

  // ── Initialise on open ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!isOpen) return;

    if (mode === "edit" && task) {
      const linkedPlan = plans.find((p) => p.id === task.planId);
      const selectedDays = activeDays && activeDays.length > 0 ? activeDays : [activeDay];
      setPlanId(task.planId);
      setTaskType(task.taskType ?? "task");
      setTitle(task.title);
      setDescription(task.description ?? "");
      // Load each weekday's own slots so per-day differences round-trip; detect
      // whether they're all identical to preselect Same-vs-Custom.
      const perDay: Partial<Record<DayKey, EditableSlot[]>> = {};
      for (const d of selectedDays) {
        const dayTask = activities?.[d]?.find((t) => t.id === task.id);
        perDay[d] = toInputSlots(dayTask ?? task);
      }
      const baseSlots = toInputSlots(task);
      const uniform = selectedDays.every(
        (d) => JSON.stringify(perDay[d]) === JSON.stringify(baseSlots)
      );
      setSlots(baseSlots);
      setPerDaySlots(perDay);
      setSameEveryDay(uniform);
      setEditDay(selectedDays.includes(activeDay) ? activeDay : selectedDays[0]);
      setRepeatDays(selectedDays);
      setCategoryId(task.categoryId ?? "");
      setDetails(detailsToFormValues(task.details));
      // Load per-task subtasks; fall back to plan template for tasks created before this fix
      const taskSubtasks = task.subtasks ?? linkedPlan?.items ?? [];
      setSubtasks(taskSubtasks.map(entryToSubtaskDraft));
      setPickedMode(task.subtasks?.length ? subtaskModeOf(task) : null);
      setStepBuffer(task.stepBufferMinutes);
      setReminderLead(task.reminderLeadMinutes);
      const r = task.recurrence;
      if (r?.type === "once") { setRepeatMode("once"); setOnceDate(r.dateISO); }
      else if (r?.type === "weekly" && r.interval > 1) { setRepeatMode("interval"); setIntervalWeeks(r.interval); setOnceDate(baseDateISO); }
      else { setRepeatMode("weekly"); setOnceDate(baseDateISO); }
      setActiveFrom(task.activeFrom ?? "");
      setActiveUntil(task.activeUntil ?? "");
    } else {
      const pid = initialPlanId ?? plans[0]?.id ?? "";
      setPlanId(pid);
      setTaskType(initialTaskType ?? "task");
      setTitle("");
      setDescription("");
      setSlots([{ startTime: initialStartTime ?? "", endTime: initialEndTime ?? "" }]);
      setPerDaySlots({});
      setSameEveryDay(true);
      setEditDay(activeDay);
      setRepeatDays([activeDay]);
      setSubtasks([]);
      setPickedMode(null);
      setStepBuffer(undefined);
      setReminderLead(undefined);
      // Seed from the category matching the plan's icon when the user already
      // has one — a fresh task then lands in the right bucket without a pick.
      const seedIcon = plans.find((p) => p.id === pid)?.emoji || "";
      setCategoryId(categories.find((c) => c.icon === seedIcon)?.id ?? "");
      setDetails({});
      setRepeatMode("weekly");
      setIntervalWeeks(2);
      setOnceDate(baseDateISO);
      setActiveFrom("");
      setActiveUntil("");
    }
    setFocusNewSubtask(false);
    setTiming(null);
    setTimingOff(false);
    touchedRef.current = new Set();
    setGuessNote(null);
    guessBeforeRef.current = null;
    setSettledTitle("");
    try { setMoreOpenState(sessionStorage.getItem("planr.taskSheet.more") === "1"); } catch { setMoreOpenState(false); }
    setDuplicateStep("idle");
    setEditScope("all");
    setTimeout(() => titleRef.current?.focus(), 80);
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Switching scope reloads the editable fields from the matching base: the
  // recurring template for "all", or this date's resolved occurrence for "this
  // day only" (so an existing per-date override pre-fills).
  function applyScope(scope: "all" | "occurrence") {
    setEditScope(scope);
    if (mode !== "edit" || !task) return;
    const src = scope === "occurrence" && occurrenceDateISO ? resolveOccurrence(task, occurrenceDateISO) : task;
    setTitle(src.title);
    setDescription(src.description ?? "");
    // Per-date overrides cover a single block only; slots stay a template concept.
    if (scope === "occurrence") {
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
    markTouched("list");
    setSubtasks((prev) => [...prev, { id: uid(), title: "", info: "", duration: "" }]);
    setFocusNewSubtask(true);
  }

  const updateSubtask = useCallback((id: string, updated: SubtaskDraft) => {
    setSubtasks((prev) => prev.map((s) => (s.id === id ? updated : s)));
  }, []);

  const removeSubtask = useCallback((id: string) => {
    setSubtasks((prev) => prev.filter((s) => s.id !== id));
  }, []);

  // Duplicate a subtask within this task — insert a fresh-id copy right below it.
  const duplicateSubtask = useCallback((id: string) => {
    setSubtasks((prev) => {
      const i = prev.findIndex((s) => s.id === id);
      if (i === -1) return prev;
      const copy: SubtaskDraft = { ...prev[i], id: uid() };
      return [...prev.slice(0, i + 1), copy, ...prev.slice(i + 1)];
    });
  }, []);

  // Copy a subtask into *other* tasks — opens a picker of candidate tasks.
  const [copySubtaskId, setCopySubtaskId] = useState<string | null>(null);
  const [copyTargetIds, setCopyTargetIds] = useState<string[]>([]);

  // Every other task (deduped across weekday buckets), for the copy-to picker.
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
    if (draft && draft.title.trim()) {
      onCopySubtaskToTasks(subtaskDraftToEntry(draft), copyTargetIds);
    }
    setCopySubtaskId(null);
    setCopyTargetIds([]);
  }

  const subtaskSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const subtaskIds = useMemo(() => subtasks.map((s) => s.id), [subtasks]);

  function handleSubtasksDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    setSubtasks((prev) => {
      const oldIndex = prev.findIndex((s) => s.id === active.id);
      const newIndex = prev.findIndex((s) => s.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return prev;
      return arrayMove(prev, oldIndex, newIndex);
    });
  }

  async function* subtaskStream(goal: string, picks: string[]): AsyncGenerator<string> {
    if (!title.trim()) return;
    const hints = [goal.trim(), ...picks].filter(Boolean).join(". ");
    const taskLabel = hints ? `${title.trim()} — ${hints}` : title.trim();
    yield* ai.streamSubtasks(taskLabel, selectedPlan?.title);
  }

  function parseSubtaskResults(raw: string): ResultItem[] {
    return parseGeneratedSubtasks(raw).map((s, i) => ({ id: String(i), label: s }));
  }

  function commitSubtasks(items: ResultItem[]) {
    setSubtasks((prev) => [
      ...prev,
      ...items.map((r) => ({ id: uid(), title: r.label, info: "", duration: "" })),
    ]);
  }

  // ── Save ───────────────────────────────────────────────────────────────────
  const selectedPlan = plans.find((p) => p.id === planId) ?? null;

  // Custom-per-day is only meaningful when the task spans >1 weekday.
  const canCustomizePerDay = !isOccurrenceScope && repeatMode !== "once" && repeatDays.length > 1;
  const perDayActive = canCustomizePerDay && !sameEveryDay;
  const showRepeatDays = !isOccurrenceScope && repeatMode !== "once" && !perDayActive;
  const resolvedEditDay = repeatDays.includes(editDay) ? editDay : repeatDays[0] ?? activeDay;

  // Which slots the picker edits, and where edits are written.
  const editorSlots = perDayActive ? perDaySlots[resolvedEditDay] ?? slots : slots;
  function setEditorSlots(next: EditableSlot[]) {
    // A start with no end gets 30 minutes, so picking a start is enough to
    // save; before, Save stayed disabled with nothing saying an end was missing.
    next = next.map((slot, i) =>
      slot.startTime && !slot.endTime && !editorSlots[i]?.startTime
        ? { ...slot, endTime: plusMinutes(slot.startTime, 30) }
        : slot,
    );
    if (perDayActive) setPerDaySlots((prev) => ({ ...prev, [resolvedEditDay]: next }));
    else setSlots(next);
  }

  // ── Builder intelligence ─────────────────────────────────────────────────
  // Evidence from this person's own record (lib/intelligence/builderChecks.ts):
  // a slot they rarely finish in, sessions that are too long for them, a week
  // they've never completed. The schedule-wide models are built once per open;
  // only the cheap draft check re-runs as the form changes.
  const reviewContext = useMemo(() => {
    if (!isOpen || !activities) return null;
    // The checks read only plans, activities and preferences.
    return buildTaskReviewContext({ plans, activities, preferences } as unknown as Schedule);
  }, [isOpen, activities, plans, preferences]);

  const builderHints = useMemo(() => {
    if (!reviewContext || perDayActive || slots.length !== 1) return [];
    // A single date — one day of a recurring task, or a one-off — is checked
    // on that date alone (clashes and duplicates); a weekly task on its days.
    const dateISO = isOccurrenceScope ? occurrenceDateISO : repeatMode === "once" ? onceDate || undefined : undefined;
    if (repeatMode === "once" && !isOccurrenceScope && !dateISO) return [];
    return reviewTaskDraft(
      {
        title,
        taskType,
        days: dateISO ? [weekdayOfISO(dateISO)] : repeatDays,
        dateISO,
        startTime: slots[0].startTime,
        endTime: slots[0].endTime,
        taskId: mode === "edit" ? task?.id : undefined,
      },
      reviewContext,
    );
  }, [reviewContext, isOccurrenceScope, occurrenceDateISO, onceDate, repeatMode, perDayActive, slots, title, taskType, repeatDays, mode, task?.id]);

  const clashHints = builderHints.filter((h) => h.id === "task-overlap");
  const otherHints = builderHints.filter((h) => h.id !== "task-overlap");

  function applyBuilderHint(hint: BuilderHint) {
    if (hint.action?.kind === "set_time") {
      setSlots([{ startTime: hint.action.startTime, endTime: hint.action.endTime }]);
    }
  }

  // "Suggested times" — open gaps in the day being edited, sized to whatever
  // duration the first slot already has (or 30min for a not-yet-sized task).
  // Targets only the first slot on a multi-slot task; see PlanR's
  // slot-recommendation plan notes for why that's an accepted v1 limitation.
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

  // "Your usual time" — the median start/duration of the user's other tasks
  // in the same category (or plan, when no category is set yet). Only
  // surfaced when it actually fits a free gap on the day being edited, so it
  // never suggests a slot that would double-book. See lib/usualTimeSlot.ts.
  const usualTimeSlot = useMemo(() => {
    if (!activities || !planId) return null;
    const candidate = computeUsualTimeSlot(
      activities,
      { categoryId: categoryId || undefined, planId },
      task?.id,
    );
    if (!candidate) return null;
    const dayTasks = activities[resolvedEditDay] ?? activities[activeDay] ?? [];
    const gaps = findAvailableSlots(dayTasks, baseDateISO, preferences, slotSearchFrom(baseDateISO));
    const fits = gaps.some((g) => candidate.startMinutes >= g.startMinutes && candidate.endMinutes <= g.endMinutes);
    return fits ? candidate : null;
  }, [activities, categoryId, planId, task?.id, resolvedEditDay, activeDay, baseDateISO, preferences]);

  // "Occurs with" — pair this task with another overlapping-time task so the
  // calendar renders them as one combined block instead of splitting into
  // lanes (lib/taskMerge.ts). Only meaningful for an already-saved task on its
  // recurring template (not a per-date occurrence override, same reasoning as
  // hiding the category picker in that scope — see below).
  const mergePartner = useMemo(
    () => (task ? findMergePartner(task, activities ?? {}) : null),
    [task, activities]
  );
  const mergeCandidateTasks = useMemo(() => {
    if (!task || task.mergeGroupId || !activities) return [];
    const dayTasks = activities[resolvedEditDay] ?? activities[activeDay] ?? [];
    return mergeCandidates(task, dayTasks);
  }, [activities, task, resolvedEditDay, activeDay]);

  // Validate every day that will be written (each day's own slots in custom mode).
  const daysToValidate: EditableSlot[][] = isOccurrenceScope || !perDayActive
    ? [slots]
    : repeatDays.map((d) => perDaySlots[d] ?? slots);
  const allSlotsValidNow = daysToValidate.every(slotsAllValid);
  const timeError = allSlotsValidNow
    ? daysToValidate
        .map((ds) => validateTaskSlots(ds, { title: title.trim() || "Task", day: activeDay }))
        .find(Boolean) ?? null
    : null;

  // Subtask times must add up to no more than the task's allotted time. Only the
  // dedicated `timeMinutes` field counts — the free-text `duration` holds
  // reps/notes and is deliberately ignored here. Subtasks without a time are
  // simply not counted, so we only block when the *entered* times overflow.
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

  // How many real steps exist (titled, whether or not they carry a time) —
  // drives both the buffer picker's visibility and the gap count below.
  const stepCount = useMemo(() => subtasks.filter((s) => s.title.trim().length > 0).length, [subtasks]);

  // Standard rest between steps, session-only. It's a flat add-on to the total
  // — one gap per pair of consecutive steps — and never touches the task's own
  // start/end time.
  const stepBufferTotalMinutes =
    taskType === "session" && stepBuffer && stepCount > 1 ? stepBuffer * (stepCount - 1) : 0;

  // The figure actually shown/compared: subtask time plus buffer, whenever
  // either is present. Always visible once there are steps, independent of
  // whether the task has a valid time slot to compare against.
  const combinedStepMinutes =
    subtaskTotalMinutes != null || stepBufferTotalMinutes > 0
      ? (subtaskTotalMinutes ?? 0) + stepBufferTotalMinutes
      : null;

  const allottedMinutes = useMemo(() => {
    let total = 0;
    for (const s of slots) {
      const start = parseTimeToMinutes(s.startTime);
      let end = parseTimeToMinutes(s.endTime);
      if (start == null || end == null) continue;
      if (end < start) end += 1440; // overnight
      if (end > start) total += end - start;
    }
    return total > 0 ? total : null;
  }, [slots]);

  const subtaskDurationError =
    taskType !== "commitment" &&
    combinedStepMinutes != null &&
    allottedMinutes != null &&
    combinedStepMinutes > allottedMinutes
      ? `${taskType === "session" ? "Steps" : "Subtasks"} add up to ${formatMinutes(combinedStepMinutes)}${
          stepBufferTotalMinutes > 0 ? ` (incl. ${formatMinutes(stepBufferTotalMinutes)} buffer)` : ""
        }, but this task only has ${formatMinutes(allottedMinutes)}. Trim durations or extend the time.`
      : null;

  // The active window only applies to recurring tasks (a one-off already has its
  // single date). Guard against an inverted range.
  const showActiveWindow = !isOccurrenceScope && repeatMode !== "once";
  const dateWindowError =
    showActiveWindow && activeFrom && activeUntil && activeFrom > activeUntil
      ? "Start date must be on or before the end date."
      : null;

  const repeatOk = isOccurrenceScope
    ? true
    : repeatMode === "once"
      ? !!onceDate
      : repeatDays.length > 0;
  // A commitment is held time, not project work: it belongs to no plan, so the
  // plan requirement is lifted for it.
  const isCommitment = taskType === "commitment";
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
      ? "Add a title to save."
      : !isCommitment && !selectedPlan
        ? "Pick a plan to save."
        : !allSlotsValidNow
          ? "Set a start time to save."
          : !repeatOk
            ? "Pick at least one day to save."
            : null;

  const fieldTemplate = useMemo(() => (categoryId ? taskFieldTemplate({ categoryId }, categories) : null), [categoryId, categories]);
  // Strength work, not cardio: its exercises open with sets and weight.
  const showStrength = taskType === "task" && showsStrengthFields(categories.find((c) => c.id === categoryId));

  /**
   * One detail typed. A duration field (study, prep + cook, estimated…) also
   * sets the task's end time from its start, when the task is one block.
   */
  function handleDetailChange(key: string, value: string) {
    const next = { ...details, [key]: value };
    setDetails(next);
    if (!fieldTemplate?.fields.some((f) => f.key === key && f.role === "duration")) return;
    const total = detailsDurationMinutes(fieldTemplate, formValuesToDetails(fieldTemplate, next));
    if (!total || slots.length !== 1) return;
    const start = parseTimeToMinutes(slots[0].startTime);
    if (start === null) return;
    setSlots([{ ...slots[0], endTime: minutesToInputTime((start + total) % (24 * 60)) }]);
  }

  const subtaskMode: SubtaskMode = pickedMode ?? defaultSubtaskMode(repeatMode === "once");

  function handleSave() {
    if (!canSave || (!isCommitment && !selectedPlan)) return;

    const validSubtasks = subtasks
      .filter((s) => s.title.trim().length > 0)
      .map((draft) => subtaskDraftToEntry(draft));

    // Resolve the recurrence rule + which weekday bucket(s) host the task.
    let recurrence: TaskRecurrence | undefined;
    let effectiveRepeatDays = repeatDays;
    if (repeatMode === "once") {
      recurrence = { type: "once", dateISO: onceDate };
      effectiveRepeatDays = [weekdayOfISO(onceDate)];
    } else if (repeatMode === "interval") {
      recurrence = { type: "weekly", interval: intervalWeeks, anchorISO: baseDateISO };
    } // weekly → undefined (every matching weekday)

    // Uniform slots (base). In custom-per-day mode the base is the first repeat
    // day's slots; per-day overrides ride in `perDaySlots`.
    const baseDisplaySlots = toDisplaySlots(slots);
    const primary = baseDisplaySlots[0] ?? { startTime: inputToDisplayTime(slots[0]?.startTime ?? ""), endTime: inputToDisplayTime(slots[0]?.endTime ?? "") };

    let perDaySlotsOut: Partial<Record<DayKey, TaskSlot[]>> | undefined;
    if (perDayActive) {
      perDaySlotsOut = {};
      for (const d of effectiveRepeatDays) {
        perDaySlotsOut[d] = toDisplaySlots(perDaySlots[d] ?? slots);
      }
    }

    const taskWindow = selectedPlan
      ? constrainTaskToPlanWindow(
          {
            activeFrom: showActiveWindow && activeFrom ? activeFrom : undefined,
            activeUntil: showActiveWindow && activeUntil ? activeUntil : undefined,
          },
          selectedPlan
        )
      : { activeFrom: undefined, activeUntil: undefined };
    const taskDraft: Omit<Task, "id"> = {
      details: formValuesToDetails(fieldTemplate, details),
      title: savedTitle,
      description: description.trim() || undefined,
      startTime: primary.startTime,
      endTime: primary.endTime,
      slots: baseDisplaySlots.length > 1 ? baseDisplaySlots : undefined,
      // A commitment belongs to no plan, but it may still be categorised:
      // "Commute" is a real kind of time and reads better in the day breakdown
      // than an anonymous grey wedge. Leaving it blank keeps the old behaviour
      // (neutral block, pooled into "Held time"), so this stays optional.
      categoryId: categoryId || undefined,
      planId: isCommitment ? "" : selectedPlan!.id,
      taskType,
      // Store subtasks on the task itself so each task has an independent list.
      // For edits, an empty array must be persisted explicitly to override any
      // plan template fallback and delete subtasks from this task only.
      subtasks:
        mode === "edit"
          ? validSubtasks
          : validSubtasks.length > 0
          ? validSubtasks
          : undefined,
      subtaskMode: taskType === "task" && validSubtasks.length > 0 ? subtaskMode : undefined,
      recurrence,
      // Active window only applies to recurring tasks; a one-off carries its own date.
      activeFrom: taskWindow.activeFrom,
      activeUntil: taskWindow.activeUntil,
      stepBufferMinutes: taskType === "session" && stepBuffer ? stepBuffer : undefined,
      reminderLeadMinutes: reminderLead,
    };

    onSave({
      taskDraft,
      taskId: mode === "edit" ? task?.id : undefined,
      repeatDays: effectiveRepeatDays,
      // Only update the plan template if the user explicitly added subtasks
      planItems:
        mode === "create" && taskType === "task" && selectedPlan && validSubtasks.length > 0
          ? { planId: selectedPlan.id, items: validSubtasks }
          : null,
      scope: isOccurrenceScope ? "occurrence" : "all",
      recurrence,
      perDaySlots: perDaySlotsOut,
    });
  }

  function openDuplicatePicker() {
    setDuplicateDays([]);
    setAddSlots(editorSlots.length ? editorSlots : [{ startTime: "", endTime: "" }]);
    setDuplicateStep("picking");
  }

  /** "Add days or times": the picked days (or extra times on days it runs) join this task. */
  function confirmAddTimes() {
    if (!task || !onAddTimes || duplicateDays.length === 0) return;
    const display = toDisplaySlots(addSlots.filter((s) => s.startTime && s.endTime));
    if (display.length === 0) return;
    onAddTimes(task.id, Object.fromEntries(duplicateDays.map((d) => [d, display])));
    setDuplicateStep("idle");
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
      if (g.fields.has("time")) {
        setSlots(g.slots);
        setSameEveryDay(g.same);
        setPerDaySlots(g.perDay);
      } else setSlots(t.before.slots);
      setRepeatDays(g.fields.has("days") ? g.days : t.before.days);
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

  /** ✕ on the chip: back to the time and days from before, and stop reading the title. */
  function undoTiming() {
    if (timing) clearTiming(timing);
    setTiming(null);
    setTimingOff(true);
  }

  /** A time or day set by hand wins; the typed text then stays in the title. */
  function userSetTime() {
    setTiming(null);
    setTimingOff(true);
    markTouched("time");
  }
  function userSetDays() {
    setTiming(null);
    setTimingOff(true);
    markTouched("days");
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

  useEffect(() => {
    if (!isOpen || !isCreate || !settledTitle) return;
    const guess = guessTaskDefaults(scheduleLike, settledTitle, todayISOValue);
    const touched = touchedRef.current;
    if (guess.source === "default") {
      // The title no longer matches a block: put back what the guess replaced.
      const before = guessBeforeRef.current;
      if (before) {
        if (before.fields.has("plan") && !touched.has("plan")) setPlanId(before.planId);
        if (before.fields.has("category") && !touched.has("category")) setCategoryId(before.categoryId);
        if (before.fields.has("days") && !touched.has("days") && !timing?.parsed.days) setRepeatDays(before.days);
        if (before.fields.has("time") && !touched.has("time") && !timing?.parsed.startTime) {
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
    if (guess.source !== "match") {
      const before = guessBeforeRef.current;
      if (applying.has("days") && !touched.has("days") && !timing?.parsed.days) setRepeatDays(before.days);
      if (applying.has("time") && !touched.has("time") && !timing?.parsed.startTime) {
        setSlots(before.slots);
        setSameEveryDay(before.same);
        setPerDaySlots(before.perDay);
      }
      if (before.list) {
        const guessedList = before.list;
        setSubtasks((cur) => (cur === guessedList ? [] : cur));
        before.list = undefined;
      }
      applying.delete("days");
      applying.delete("time");
    }
    let applied = false;
    if (guess.planId && !initialPlanId && !touched.has("plan") && guess.planId !== planId) {
      setPlanId(guess.planId);
      applying.add("plan");
      applied = true;
    }
    // A guessed category comes with its plan: never against a plan that was
    // pinned (opened from a plan's page) or picked by hand.
    const planGuessed = !!guess.planId && !initialPlanId && !touched.has("plan");
    if (!touched.has("category") && (planGuessed || !guess.planId || guess.planId === planId)) {
      // The last plan brings its own category, as the first plan does on open.
      const category = guess.source === "last-plan"
        ? categories.find((c) => c.icon === plans.find((p) => p.id === guess.planId)?.emoji)?.id ?? ""
        : guess.categoryId ?? "";
      if (category !== categoryId) {
        setCategoryId(category);
        applying.add("category");
        applied = true;
      }
    }
    if (guess.source === "match") {
      if (guess.days && !touched.has("days") && !timing?.parsed.days) {
        setRepeatDays(guess.days);
        applying.add("days");
        applied = true;
      }
      if (guess.slots?.length && !initialStartTime && !touched.has("time") && !timing?.parsed.startTime) {
        const asInput = (list: TaskSlot[]) => toInputSlots({ startTime: list[0].startTime, endTime: list[0].endTime, slots: list });
        setSlots(asInput(guess.slots));
        if (guess.uniform === false && guess.perDaySlots) {
          // Different times on different days: carry each day's own.
          setSameEveryDay(false);
          setPerDaySlots(Object.fromEntries(Object.entries(guess.perDaySlots).map(([d, list]) => [d, asInput(list!)])));
        } else {
          setSameEveryDay(true);
        }
        applying.add("time");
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
        guess.source === "match" ? `Suggested from your "${match?.task.title.trim() ?? settledTitle}" block`
          : guess.source === "similar" ? "Plan and category suggested from a similar block"
            : "Suggested: the plan you last added to",
      );
    } else {
      setGuessNote(null);
    }
  }, [settledTitle]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The existing-block offer ─────────────────────────────────────────────
  const match = useMemo(
    () => (isOpen && isCreate && settledTitle ? findMatchingBlock((activities ?? {}) as Schedule["activities"], settledTitle, todayISOValue) : null),
    [isOpen, isCreate, settledTitle, activities, todayISOValue],
  );

  const offer = useMemo(() => {
    if (!match || !onAddTimes || repeatMode !== "weekly") return null;
    if (["plan", "category", "list", "note", "type"].some((f) => touchedRef.current.has(f))) return null;
    if (taskType !== (match.task.taskType ?? "task")) return null;
    const additions: Partial<Record<DayKey, TaskSlot[]>> = {};
    for (const day of repeatDays) {
      const daySlots = (perDayActive ? perDaySlots[day] ?? slots : slots).filter((x) => x.startTime && x.endTime);
      if (daySlots.length === 0) return null;
      additions[day] = toDisplaySlots(daySlots);
    }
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
      return {
        message: `${name} already runs ${runs}${first ? ` ${time(first)}` : ""}.`,
        actionLabel: "Open it",
        onAction: () => onOpenTask(match.task),
      };
    }
    const names = newDays.map((d) => DAY_FULL_LABELS[d]);
    const dayList = names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return {
      message: `Add ${dayList} ${time(fresh[newDays[0]]![0])} to your ${name}?`,
      actionLabel: "Add",
      onAction: () => onAddTimes(match.task.id, fresh),
    };
    // touchedTick: a hand edit to plan, category, list, note or type hides the offer.
  }, [match, onAddTimes, onOpenTask, repeatMode, taskType, repeatDays, perDayActive, perDaySlots, slots, scheduleLike, touchedTick]); // eslint-disable-line react-hooks/exhaustive-deps

  function confirmDuplicate() {
    if (!canSave || !selectedPlan || !onMakeCopy) return;
    const validSubtasks = subtasks
      .filter((s) => s.title.trim().length > 0)
      .map((draft) => subtaskDraftToEntry(draft));
    const dupSlots = toDisplaySlots(slots);
    onMakeCopy({
      taskDraft: {
        title: `Copy of ${title.trim()}`,
        description: description.trim() || undefined,
        startTime: dupSlots[0]?.startTime ?? "",
        endTime: dupSlots[0]?.endTime ?? "",
        slots: dupSlots.length > 1 ? dupSlots : undefined,
        categoryId: categoryId || undefined,
        planId: selectedPlan.id,
        taskType,
        // A copy is new work: nothing in it is finished yet.
        subtasks: validSubtasks.length > 0 ? validSubtasks.map(withoutMark) : undefined,
        subtaskMode: taskType === "task" && validSubtasks.length > 0 ? subtaskMode : undefined,
        details: formValuesToDetails(fieldTemplate, details),
      },
      taskId: undefined,
      repeatDays: duplicateDays.length > 0 ? duplicateDays : repeatDays,
      planItems: null,
    });
    setDuplicateStep("idle");
  }

  function handleClose() {
    onClose();
  }

  /** The save hint's tap: scroll to (and focus) whatever is missing. */
  function focusMissing() {
    const target =
      title.trim().length === 0 ? titleRef.current
        : !isCommitment && !selectedPlan ? planRef.current
          : !allSlotsValidNow ? timeRef.current
            : daysRef.current;
    let smooth = true;
    try { smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { /* old browser: animate */ }
    target?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "center" });
    if (target === titleRef.current) titleRef.current?.focus();
    else target?.querySelector<HTMLElement>("button, input")?.focus({ preventScroll: true });
  }

  function handleTitleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    handleSave();
  }

  function handleDescriptionKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      handleSave();
    }
  }

  const eyebrow = mode === "create" ? "Add" : "Edit";
  const headingTitle = mode === "create" ? "New task" : (task?.title ?? "Task");

  const scopeSection = (
    <>
      {/* Edit scope — all occurrences vs just this date */}
      {canScopeToOccurrence && (
        <div>
          <p className={FORM_LABEL}>Apply changes to</p>
          <SegmentedControl
            ariaLabel="Apply changes to"
            options={SCOPE_OPTIONS}
            value={editScope}
            onChange={applyScope}
          />
          {isOccurrenceScope && (
            <p className="mt-2 text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
              Changes apply only to {occurrenceDateLabel} — title, time &amp; note.
              {hasOccurrenceOverride && onResetOccurrence && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => { haptic("light"); onResetOccurrence(); }}
                    className="font-semibold text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                  >
                    Reset this day
                  </button>
                </>
              )}
            </p>
          )}
        </div>
      )}
    </>
  );
  const typeSection = (
    <>
      {/* Task type toggle */}
      {!isOccurrenceScope && (
      <div>
        <p className={FORM_LABEL}>Type</p>
        <SegmentedControl
          ariaLabel="Task type"
          options={TYPE_OPTIONS}
          value={taskType}
          onChange={(t) => { markTouched("type"); setTaskType(t); }}
        />
        {/* Every type says what it is, so the choice isn't jargon to a newcomer. */}
        <p className="mt-2 text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
          {taskType === "commitment"
            ? "Blocks your calendar but is never tracked — no checkbox, and it stays out of your streak, consistency and completion stats."
            : taskType === "session"
              ? "A timed block made of steps, like a workout or a study set, checked off as you go."
              : "Something to get done. Check it off when it is."}
        </p>
      </div>
      )}
    </>
  );
  const planSection = (
    <>
      {/* Plan selector — held time belongs to no plan. */}
      {!isOccurrenceScope && !isCommitment && (
        <PlanSelector
          plans={plans}
          selectedId={planId}
          onSelect={(p) => { markTouched("plan"); handleSelectPlan(p); }}
        />
      )}
    </>
  );
  const titleSection = (
    <div>
                    {/* Title */}
                    <Input
                      ref={titleRef}
                      label="Title"
                      value={title}
                      onChange={(e) => handleTitleChange(e.target.value)}
                      placeholder="What are you working on?"
                      onKeyDown={handleTitleKeyDown}
                      autoComplete="off"
                      enterKeyHint="done"
                      spellCheck
                      aria-label="Task title"
                      aria-invalid={title.length > 0 && title.trim().length === 0}
                    />
      {isCreate && timing && <TimingChip label={formatTimingChip(timing.parsed)} onUndo={undoTiming} />}
      {offer && <ExistingBlockOffer message={offer.message} actionLabel={offer.actionLabel} onAction={offer.onAction} />}
    </div>
  );
  const categorySection = (
    <>
      {/* Category carries the icon and colour. Hidden in occurrence
          scope only: identity belongs to the template, not to a single
          date's override. Commitments DO get to pick one — optional for
          them (see `canSave`), because held time is often genuinely
          anonymous, but "Commute" is a real kind of time and deserves a
          wedge of its own in the day breakdown. */}
      {!isOccurrenceScope && (
        <CategorySelector
          categories={categories}
          selectedId={categoryId}
          onSelect={(category) => { markTouched("category"); setCategoryId(category.id); }}
          onClear={() => { markTouched("category"); setCategoryId(""); }}
          onCreate={() => { setEditingCategory(null); setCategorySheetOpen(true); }}
          onEdit={onUpdateCategory ? (category) => { setEditingCategory(category); setCategorySheetOpen(true); } : undefined}
          onDelete={
            onDeleteCategory
              ? (category) => {
                  onDeleteCategory(category.id);
                  // The field would otherwise point at an id that no
                  // longer resolves, which renders as neutral with no
                  // explanation.
                  if (categoryId === category.id) setCategoryId("");
                }
              : undefined
          }
          usage={categoryUsage}
          optional
          emptyLabel={isCommitment ? undefined : "None (adds an icon and colour)"}
        />
      )}
    </>
  );
  const detailsSection = (
    <>
      {/* The category's own fields (Study: subject, topic…). Template
          identity, like the category itself, so not per-date. */}
      {!isOccurrenceScope && fieldTemplate && taskType !== "commitment" && (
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
      {/* Occurs with — pair this task with another overlapping-time
          task so the calendar draws them as one combined block. Each
          side keeps its own category/completion/stats; see
          lib/taskMerge.ts. Same occurrence-scope gate as the category
          picker above: merging is a template concept, not a per-date
          override. */}
      {!isOccurrenceScope && task && (onMergeTask || onUnmergeTask) && (
        <div>
          <p className={FORM_LABEL}>Occurs with</p>
          {mergePartner ? (
            <div className="flex items-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 dark:border-white/10">
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-neutral-800 dark:text-neutral-200">
                {mergePartner.title}
              </span>
              {onUnmergeTask && (
                <button
                  type="button"
                  onClick={() => onUnmergeTask(task.id)}
                  className="shrink-0 text-[12.5px] font-bold text-rose-600 dark:text-rose-400"
                >
                  Unmerge
                </button>
              )}
            </div>
          ) : onMergeTask && mergeCandidateTasks.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {mergeCandidateTasks.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onMergeTask(task.id, c.id)}
                  className="rounded-full border border-neutral-200 px-3 py-1.5 text-[12.5px] font-semibold text-neutral-600 hover:border-neutral-300 hover:bg-neutral-50 dark:border-white/10 dark:text-neutral-300 dark:hover:border-white/20 dark:hover:bg-white/[0.04]"
                >
                  + {c.title}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-neutral-400 dark:text-neutral-500">
              No overlapping tasks scheduled
            </p>
          )}
        </div>
      )}
    </>
  );
  const noteSection = (
    <>
      {/* Description */}
      <Textarea
        label="Note (optional)"
        value={description}
        onChange={(e) => { markTouched("note"); setDescription(e.target.value); }}
        placeholder="Short note or context…"
        onKeyDown={handleDescriptionKeyDown}
        autoComplete="off"
        spellCheck
        aria-label="Task note"
      />
    </>
  );
  const perDaySection = (
    <>
      {/* Same-vs-custom schedule per day (only when spanning >1 weekday) */}
      {canCustomizePerDay && (
        <div>
          <p className={FORM_LABEL}>Schedule</p>
          <SegmentedControl
            ariaLabel="Schedule"
            options={PER_DAY_OPTIONS}
            value={sameEveryDay ? "same" : "custom"}
            onChange={(value) => setSameEveryDay(value === "same")}
          />
          {/* Which day's times are being edited — a single choice, so
              a radiogroup rather than the toggles WeekdayPicker draws. */}
          {perDayActive && (
            <div role="radiogroup" aria-label="Day to edit" className="mt-3 grid max-w-[392px] grid-cols-7 gap-1.5">
              {DAYS.filter((d) => repeatDays.includes(d)).map((day) => {
                const active = resolvedEditDay === day;
                return (
                  <button
                    key={day}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={DAY_FULL_LABELS[day]}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setEditDay(day)}
                    className={`flex h-11 min-w-0 items-center justify-center rounded-full border text-[14px] font-semibold transition-colors lg:h-10 lg:text-[13px] ${choiceChipTone(active)}`}
                  >
                    {DAY_LABELS[day]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
  const timeSection = (
    <>
      {/* Time slot */}
      <TimeSlotPicker
        slots={editorSlots}
        onSlotsChange={(next) => { userSetTime(); setEditorSlots(next); }}
        suggestedSlots={suggestedSlots}
        usualTimeSlot={usualTimeSlot}
      />
      {timeError && (
        <p className="-mt-3 text-[12px] font-semibold text-rose-500 dark:text-rose-400">
          {timeError.message}
        </p>
      )}
      {/* A clash sits with the time that causes it, not with the
          advice further down the form. */}
      <BuilderHints hints={clashHints} onAction={applyBuilderHint} />
    </>
  );
  const reminderSection = (
    <>
      {/* When this task's reminder comes — the whole task's setting, so
          not offered while editing a single day. */}
      {!isOccurrenceScope && (
        <ChipRow label="Reminder">
          {/* A chip equal to the default would only repeat it — unless this task
              already chose it explicitly. */}
          {[undefined, ...REMINDER_LEAD_OPTIONS.filter((m) => m !== defaultLead || reminderLead === m)].map((m) => (
            <ChoiceChip
              key={m ?? "default"}
              active={reminderLead === m}
              label={m === undefined ? `Default (${leadLabel(defaultLead).toLowerCase()})` : m === 0 ? "At start" : `${m}m before`}
              onClick={() => { haptic("light"); setReminderLead(m); }}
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
      {/* Active window — optional start/end dates for a recurring task */}
      {showActiveWindow && (
        <div className="space-y-2">
          <div className="mb-1.5 flex items-baseline justify-between gap-2">
            <p className={typography.eyebrow}>Active dates (optional)</p>
            {selectedPlan && formatPlanRange(selectedPlan) && (
              <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Plan: {formatPlanRange(selectedPlan)}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={FORM_LABEL} htmlFor="task-active-from">Starts</label>
              <DateInput
                value={activeFrom}
                onChange={(v) => setActiveFrom(v)}
                max={activeUntil || undefined}
                id="task-active-from"
                ariaLabel="Task start date"
              />
            </div>
            <div>
              <label className={FORM_LABEL} htmlFor="task-active-until">Ends</label>
              <DateInput
                value={activeUntil}
                onChange={(v) => setActiveUntil(v)}
                min={activeFrom || undefined}
                id="task-active-until"
                ariaLabel="Task end date"
              />
            </div>
          </div>
          {(activeFrom || activeUntil) && (
            <div className="flex items-center justify-between">
              <p className="text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
                Only shows on the schedule within this range.
              </p>
              <button
                type="button"
                onClick={() => { setActiveFrom(""); setActiveUntil(""); }}
                className="text-[12px] font-semibold text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
              >
                Clear
              </button>
            </div>
          )}
          {dateWindowError && (
            <p className="text-[12px] font-semibold text-rose-500 dark:text-rose-400">
              {dateWindowError}
            </p>
          )}
        </div>
      )}
    </>
  );
  const listSection = (
    <>
      {/* Subtasks / Session Steps */}
      {/* Commitments have nothing to check off, so no subtask list. */}
      {!isOccurrenceScope && taskType !== "commitment" && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <p className={typography.eyebrow}>
              {taskType === "session" ? "Session steps" : fieldTemplate?.listLabel ?? "Subtasks"}
            </p>
            {canExpand && title.trim().length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setExpandSheetOpen(true)} icon={<IconSparkles size={15} strokeWidth={2} />}>
                Expand
              </Button>
            )}
          </div>

          {/* What a tick means. Only once there is something to tick. */}
          {taskType === "task" && stepCount > 0 && (
            <div data-testid="subtask-mode">
              <SegmentedControl<SubtaskMode>
                ariaLabel="What happens to ticked subtasks"
                options={[
                  { value: "checklist", label: SUBTASK_MODE_LABEL.checklist },
                  { value: "steps", label: SUBTASK_MODE_LABEL.steps },
                ]}
                value={subtaskMode}
                onChange={(next) => { haptic("light"); setPickedMode(next); }}
              />
              <p className="mt-1.5 text-[12px] leading-snug text-neutral-500 dark:text-neutral-400">
                {SUBTASK_MODE_HINT[subtaskMode]}
              </p>
            </div>
          )}

          <DndContext sensors={subtaskSensors} onDragEnd={handleSubtasksDragEnd}>
            <SortableContext items={subtaskIds} strategy={verticalListSortingStrategy}>
              {subtasks.map((s, i) => (
                <m.div
                  key={s.id}
                  layout
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  transition={{ duration: 0.18, ease: "easeInOut" }}
                  style={{ overflow: "hidden" }}
                >
                  <SubtaskDraftRow
                    draft={s}
                    autoFocus={focusNewSubtask && i === subtasks.length - 1}
                    showDeadline={taskType === "task"}
                    itemFields={taskType === "task" ? fieldTemplate?.itemFields : undefined}
                    showStrength={showStrength}
                    onChange={updateSubtask}
                    onDelete={removeSubtask}
                    onDuplicate={duplicateSubtask}
                    onCopyToTask={
                      onCopySubtaskToTasks && copyCandidates.length > 0 ? openCopyToTask : undefined
                    }
                  />
                </m.div>
              ))}
            </SortableContext>
          </DndContext>

          <AddRowButton
            label={taskType === "session" ? "Add step" : fieldTemplate ? `Add ${fieldTemplate.itemLabel}` : "Add subtask"}
            onClick={addSubtask}
          />

          {/* Standard rest between steps — session-only, and purely additive:
              it feeds the total below but never nudges the task's own time. */}
          {taskType === "session" && stepCount > 0 && (
            <ChipRow label="Buffer between steps">
              {[0, 1, 2, 5, 10].map((m) => (
                <ChoiceChip
                  key={m}
                  active={(stepBuffer ?? 0) === m}
                  label={m === 0 ? "None" : `${m}m`}
                  onClick={() => { haptic("light"); setStepBuffer(m === 0 ? undefined : m); }}
                />
              ))}
            </ChipRow>
          )}

          {/* Total step/subtask time — always visible once there's anything
              to add up, whether or not the task has a valid time slot yet. */}
          {(stepCount > 0 || combinedStepMinutes != null) && (
            <div
              className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
                subtaskDurationError
                  ? "border-rose-300/60 bg-rose-50/60 dark:border-rose-400/25 dark:bg-rose-500/[0.06]"
                  : "border-blue-200/60 bg-blue-50/50 dark:border-blue-400/20 dark:bg-blue-500/[0.06]"
              }`}
            >
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">
                <IconClock size={13} strokeWidth={2.2} className={subtaskDurationError ? "text-rose-500 dark:text-rose-400" : "text-blue-500 dark:text-blue-400"} />
                Total {taskType === "session" ? "step" : "subtask"} time
                {stepBufferTotalMinutes > 0 && ` (incl. ${formatMinutes(stepBufferTotalMinutes)} buffer)`}
              </span>
              <span
                className={`text-[13px] font-extrabold tabular-nums ${
                  subtaskDurationError
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-blue-600 dark:text-blue-400"
                }`}
              >
                {combinedStepMinutes != null ? formatMinutes(combinedStepMinutes) : "—"}
                {allottedMinutes != null && (
                  <span className="text-neutral-500 dark:text-neutral-400"> / {formatMinutes(allottedMinutes)}</span>
                )}
              </span>
            </div>
          )}
          {subtaskDurationError && (
            <p className="text-[12px] font-semibold text-rose-500 dark:text-rose-400">
              {subtaskDurationError}
            </p>
          )}
        </section>
      )}
    </>
  );

  // Which days it runs, or its one date. The repeat mode itself lives under More.
  const daysSection = !isOccurrenceScope && (
    <div ref={daysRef}>
      {repeatMode === "once" ? (
        <div>
          <label className={FORM_LABEL} htmlFor="task-once-date">Date</label>
          <DateInput
            value={onceDate}
            onChange={(v) => setOnceDate(v)}
            id="task-once-date"
            aria-invalid={!onceDate}
            ariaLabel="One-off task date"
          />
        </div>
      ) : showRepeatDays ? (
        <div>
          <p className={FORM_LABEL}>{repeatMode === "interval" ? `Every ${intervalWeeks} weeks on` : "When"}</p>
          <WeekdayPicker selected={repeatDays} onChange={(d) => { userSetDays(); setRepeatDays(d); }} allDaysOption fallbackDay={activeDay} />
        </div>
      ) : null}
    </div>
  );

  // Weekly, multi-week or one-off. Weekly is the default, so this sits under More.
  const repeatModeSection = !isOccurrenceScope && (
    <div className="space-y-2">
      <p className={FORM_LABEL}>Repeat</p>
      <SegmentedControl
        ariaLabel="Repeat"
        options={REPEAT_OPTIONS}
        value={repeatMode}
        onChange={setRepeatMode}
      />
      {repeatMode === "interval" && (
        <div className="flex items-center gap-2 pt-1">
          <span className="text-[13px] text-neutral-500 dark:text-neutral-400">Every</span>
          <IconButton label="Fewer weeks" size="sm" onClick={() => setIntervalWeeks((n) => Math.max(2, n - 1))} disabled={intervalWeeks <= 2}>
            <IconMinus size={16} strokeWidth={2.5} />
          </IconButton>
          <span className="w-6 text-center text-[16px] font-bold tabular-nums text-neutral-900 dark:text-white">{intervalWeeks}</span>
          <IconButton label="More weeks" size="sm" onClick={() => setIntervalWeeks((n) => Math.min(8, n + 1))} disabled={intervalWeeks >= 8}>
            <IconPlus size={16} strokeWidth={2.5} />
          </IconButton>
          <span className="text-[13px] text-neutral-500 dark:text-neutral-400">weeks</span>
        </div>
      )}
    </div>
  );

  // The list sits in the open when the category names it (Exercises,
  // Ingredients…), for a session, or once it has items; otherwise under More.
  const listInOpen = !isOccurrenceScope && taskType !== "commitment" &&
    (taskType === "session" || (fieldTemplate != null && fieldTemplate.listLabel !== "Checklist") || subtasks.length > 0);

  // What More holds that is set, for its summary line — and for opening by itself.
  const moreSummary = [
    taskType !== "task" ? (taskType === "session" ? "Session" : "Commitment") : null,
    repeatMode === "once" ? "One-off" : repeatMode === "interval" ? `Every ${intervalWeeks} weeks` : null,
    description.trim() ? "note" : null,
    reminderLead !== undefined ? "reminder" : null,
    // Saving fills the plan's own start in; only dates the user chose count.
    (activeFrom && activeFrom !== selectedPlan?.startDate) || (activeUntil && activeUntil !== selectedPlan?.endDate) ? "dates" : null,
    Object.values(details).some((v) => v.trim()) ? "details" : null,
    mergePartner ? "paired" : null,
  ].filter(Boolean) as string[];
  const moreVisible = moreOpen || moreSummary.length > 0;

  const sheetContent = (
    <>
      <AnimatePresence mode="wait" initial={false}>

        {/* ── Duplicate day-picker ─────────────────────────────────────────── */}
        {duplicateStep === "picking" && (
          <m.div
            key="picker"
            initial={{ opacity: 0, x: 32 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 32 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={`flex flex-col px-5 pb-6 ${presentation === "page" ? "pt-[calc(env(safe-area-inset-top)+16px)]" : "pt-4"}`}
          >
            {/* Header */}
            <div className="mb-5 flex items-center gap-3">
              <IconButton
                label="Back"
                variant="secondary"
                size="md"
                onClick={() => setDuplicateStep("idle")}
                className="text-neutral-600 dark:text-neutral-300"
              >
                <IconArrowLeft size={18} strokeWidth={2} />
              </IconButton>
              <p className="text-[18px] font-bold text-neutral-900 dark:text-white">Add days or times</p>
            </div>

            <p className="mb-5 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
              They join {title.trim() || "this task"}: one task, with each day and time you add.
            </p>

            <div className="mb-5">
              <p className={`mb-2.5 ${typography.eyebrow}`}>Days</p>
              <WeekdayPicker selected={duplicateDays} onChange={setDuplicateDays} allowEmpty />
            </div>

            <div className="mb-6">
              <TimeSlotPicker slots={addSlots} onSlotsChange={setAddSlots} />
            </div>

            {onAddTimes && (
              <Button
                fullWidth
                onClick={confirmAddTimes}
                disabled={duplicateDays.length === 0 || !addSlots.some((x) => x.startTime && x.endTime)}
              >
                <IconPlus size={16} strokeWidth={2.5} />
                Add days or times
              </Button>
            )}
            {onMakeCopy && (
              <Button
                fullWidth
                variant="ghost"
                className="mt-2"
                onClick={confirmDuplicate}
              >
                <IconCopy size={15} />
                Make a separate copy
              </Button>
            )}
          </m.div>
        )}

        {/* ── Main form ───────────────────────────────────────────────────── */}
        {duplicateStep === "idle" && (
          <m.div
            key="form"
            initial={{ opacity: 0, x: -32 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -32 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={`flex flex-col px-5 ${presentation === "page" ? "pb-28" : "pt-4 pb-6"}`}
          >
            {/* As a full page, the header owns the status-bar strip: its own
                top padding clears the notch and its fill sits behind the clock,
                so scrolling content never slides under the status bar. (A
                padded scroll container can't do this: a sticky child pins to
                the container's very top, padding included.) */}
            <SheetHeader
              eyebrow={eyebrow}
              title={headingTitle}
              onClose={handleClose}
              className={
                presentation === "page"
                  ? "sticky top-0 z-20 -mx-5 border-b border-neutral-200 bg-white px-5 pb-3 pt-[calc(env(safe-area-inset-top)+12px)] dark:border-white/[0.08] dark:bg-neutral-950"
                  : ""
              }
            />

            <div className={`mt-4 space-y-7 ${presentation === "page" ? "pb-4" : ""}`}>
              {scopeSection}
              {titleSection}
              {daysSection}
              {perDaySection}
              <div ref={timeRef} className="space-y-7">{timeSection}</div>
              {!isOccurrenceScope && (
                <div ref={planRef} className="space-y-2">
                  {guessNote && (
                    <p className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">{guessNote}</p>
                  )}
                  <div className="grid gap-7 sm:grid-cols-2 sm:gap-3">
                    {planSection}
                    {categorySection}
                  </div>
                </div>
              )}
              {listInOpen && listSection}
              {otherHintsSection}

              {!isOccurrenceScope && (
                <section>
                  <button
                    type="button"
                    aria-expanded={moreVisible}
                    onClick={() => setMoreOpen(!moreVisible)}
                    className="flex h-11 w-full items-center justify-between rounded-xl px-1 text-left text-[14px] font-semibold text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white"
                  >
                    <span>
                      More
                      <span className="font-medium text-neutral-500 dark:text-neutral-400">
                        {moreSummary.length ? ` · ${moreSummary.join(" · ")}` : " · type, note, reminder, dates"}
                      </span>
                    </span>
                    <IconChevronDown size={16} strokeWidth={2} className={`shrink-0 transition-transform motion-reduce:transition-none ${moreVisible ? "rotate-180" : ""}`} />
                  </button>
                  {moreVisible && (
                    <div className="mt-4 space-y-7">
                      {typeSection}
                      {detailsSection}
                      {noteSection}
                      {reminderSection}
                      {repeatModeSection}
                      {activeSection}
                      {occursSection}
                      {!listInOpen && listSection}
                    </div>
                  )}
                </section>
              )}
              {/* Occurrence scope keeps only what a single date can change. */}
              {isOccurrenceScope && noteSection}
            </div>

            {/* Footer — pinned in both, so the save stays in view over a long
                form and, as the sheet shrinks to the visual viewport, above
                the keyboard. */}
            <div
              className={
                presentation === "page"
                  ? "fixed inset-x-0 bottom-0 z-30 flex flex-wrap items-center gap-2 border-t border-neutral-200 bg-white px-5 pt-3 dark:border-white/[0.08] dark:bg-neutral-950"
                  : "sticky bottom-0 z-20 -mx-5 mt-6 flex flex-wrap items-center gap-2 border-t border-neutral-200 bg-white px-5 py-3 dark:border-white/[0.08] dark:bg-neutral-900"
              }
              style={presentation === "page" ? { paddingBottom: "max(12px, env(safe-area-inset-bottom))" } : undefined}
            >
              {saveHint && (
                <button
                  type="button"
                  onClick={focusMissing}
                  aria-live="polite"
                  className="w-full text-center text-[12px] font-medium text-neutral-500 underline-offset-2 hover:text-neutral-800 hover:underline dark:text-neutral-400 dark:hover:text-neutral-200"
                >
                  {saveHint}
                </button>
              )}
              <Button className="min-w-0 flex-1" onClick={handleSave} disabled={!canSave}>
                <IconCheck size={18} strokeWidth={2.5} />
                <span className="truncate">
                  {mode === "create" ? "Add task" : isOccurrenceScope ? "Save this day" : "Save changes"}
                </span>
              </Button>
              {mode === "edit" && !isOccurrenceScope && (onAddTimes || onMakeCopy) && (
                <Button
                  variant="secondary"
                  onClick={openDuplicatePicker}
                  disabled={!canSave}
                  aria-label="Add days or times"
                  className="h-12 w-12 shrink-0 !px-0 text-neutral-700 shadow-sm ring-1 ring-black/[0.03] hover:border-neutral-300 hover:bg-neutral-100 dark:bg-white/[0.06] dark:text-neutral-200 dark:ring-white/[0.06] dark:hover:bg-white/[0.10]"
                >
                  <IconCopyPlus size={20} strokeWidth={2} />
                </Button>
              )}
              {mode === "edit" && !isOccurrenceScope && onDelete && (
                <Button
                  variant="destructiveSecondary"
                  onClick={() => { haptic("light"); onDelete(); }}
                  aria-label="Delete task"
                  className="h-12 w-12 shrink-0 !px-0 text-rose-500 shadow-sm ring-1 ring-rose-500/10 hover:border-rose-300 hover:bg-rose-500/10 dark:bg-rose-500/[0.08] dark:text-rose-300 dark:ring-rose-400/10 dark:hover:border-rose-400/25 dark:hover:bg-rose-500/15"
                >
                  <IconTrash size={20} strokeWidth={2} />
                </Button>
              )}
            </div>
          </m.div>
        )}

      </AnimatePresence>

      {/* AI expand subtasks sheet */}
      {canExpand && (
        <AIActionSheet
          open={expandSheetOpen}
          onClose={() => setExpandSheetOpen(false)}
          title="Expand task"
          contextLabel={title.trim() || undefined}
          inputPlaceholder="Any specific focus? e.g. beginner-friendly, step-by-step breakdown…"
          quickPicks={[
            "Step-by-step",
            "Be specific",
            "Include timing",
            "Keep it simple",
            "Practical steps",
          ]}
          ctaLabel="Build steps"
          resultSingular="step"
          resultPlural="steps"
          onGenerate={subtaskStream}
          onParseResults={parseSubtaskResults}
          onAdd={commitSubtasks}
        />
      )}
    </>
  );

  // Creating a category without leaving the task — otherwise a user who hasn't
  // set one up yet is stuck at a disabled Save with no way forward.
  const categorySheet = (
    <CategorySheet
      open={categorySheetOpen}
      // Was hardcoded to null, which pinned this sheet to create-only even
      // though CategorySheet has been dual-mode all along.
      category={editingCategory}
      onClose={() => { setCategorySheetOpen(false); setEditingCategory(null); }}
      onSave={(draft) => {
        if (editingCategory) onUpdateCategory?.(editingCategory.id, draft);
        // Creating from inside the task also selects the new category —
        // otherwise the user makes one and still faces an empty field.
        else setCategoryId(onCreateCategory(draft));
        setCategorySheetOpen(false);
        setEditingCategory(null);
      }}
    />
  );

  // Copy-a-subtask-into-other-tasks picker. Rendered as a sibling sheet (like
  // categorySheet) so it layers over the form without disturbing draft state.
  const copySubtaskSheet = (
    <BottomSheet open={copySubtaskId !== null} onClose={() => setCopySubtaskId(null)}>
      <div className="flex flex-col px-5 pb-6 pt-4">
        <SheetHeader
          eyebrow="Copy subtask"
          title="Add to other tasks"
          onClose={() => setCopySubtaskId(null)}
        />
        <p className="mb-3 mt-3 text-[13px] text-neutral-500 dark:text-neutral-400">
          Pick the tasks that should also get this subtask.
        </p>
        <div className="mb-5 max-h-[46vh] space-y-2 overflow-y-auto">
          {copyCandidates.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-neutral-500 dark:text-neutral-400">
              No other tasks to copy into yet.
            </p>
          ) : (
            copyCandidates.map((c) => {
              const sel = copyTargetIds.includes(c.id);
              const planTitle = plans.find((p) => p.id === c.planId)?.title;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    setCopyTargetIds((prev) =>
                      sel ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                    )
                  }
                  className={`flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors ${
                    sel
                      ? "border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900"
                      : "border-neutral-200 bg-white text-neutral-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200"
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      sel ? "border-transparent bg-white/20 dark:bg-black/10" : "border-neutral-300 dark:border-white/20"
                    }`}
                  >
                    {sel && <IconCheck size={13} strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">{c.title}</span>
                    {planTitle && (
                      <span className={`block truncate text-[12px] ${sel ? "opacity-70" : "text-neutral-500 dark:text-neutral-400"}`}>
                        {planTitle}
                      </span>
                    )}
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
            className="fixed inset-0 z-40 h-dvh overflow-y-auto overscroll-contain bg-[#F3F4F1] text-neutral-900 dark:bg-[#0E0E0E] dark:text-white"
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
        onClose={duplicateStep === "picking" ? () => setDuplicateStep("idle") : handleClose}
        backdropClassName={keepBackdropLight ? "bg-black/24" : undefined}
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
