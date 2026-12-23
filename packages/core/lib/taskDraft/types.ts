/**
 * The task sheet's working copy of a task, and the shape the sheet hands the
 * host on save. Pure data: the web and iOS sheets both edit a `TaskDraft` and
 * convert it with `draftToSave` (io.ts).
 */

import type { DayKey } from "../scheduleConstants";
import type { Plan, Task, TaskAmount, TaskCategory, TaskRecurrence, TaskSlot, TaskTypeValue } from "../scheduleTypes";
import type { ScheduleEntry } from "../scheduleEntry";
import type { SubtaskDraft } from "../subtaskDraft";
import type { SubtaskMode } from "../subtaskMode";

export type ScheduleMode = "once" | "repeat" | "range" | "custom";
export type RepeatEvery =
  | { unit: "day"; interval: number }
  | { unit: "week"; interval: number }
  | { unit: "month" };
export type RepeatEnd =
  | { kind: "never" }
  /** "" = it has ended, on no date there is to show (`NEVER_EXPECTED`). Kept as that end on save. */
  | { kind: "on"; dateISO: string }
  | { kind: "after"; count: number };

/** A time block in display format ("06:30 AM"), as `Task` stores it. */
export interface DraftSlot {
  startTime: string;
  endTime: string;
}

/** Custom mode: weekdays that share the same times (or the same all-day). */
export interface DayGroup {
  id: string;
  days: DayKey[];
  allDay: boolean;
  slots: DraftSlot[];
}

export interface DraftSchedule {
  mode: ScheduleMode;
  /** once: the date; repeat/range: the start/anchor. */
  dateISO: string;
  /** Range end; custom: end of the active window. "" = ended, as in `RepeatEnd`. */
  untilISO?: string;
  /** Custom: start of the active window (range uses dateISO). */
  startISO?: string;
  /** Anchor of an every-N-weeks rule; falls back to dateISO. Kept apart because a range's dateISO is its start. */
  anchorISO?: string;
  /** Repeat (week unit) / range weekdays. */
  days: DayKey[];
  /** Range: "Repeat within range". */
  rangeWeekdaysOn: boolean;
  every: RepeatEvery;
  end: RepeatEnd;
  allDay: boolean;
  slots: DraftSlot[];
  /** Custom only. */
  groups: DayGroup[];
  /** The row shows "Schedule" chips once true. */
  touched: boolean;
  /**
   * Set when the draft was loaded from a saved task: the start it loaded with. A
   * saved start that differs means the user edited "Starts"; until then the stored
   * rule (month day, anchor) and window are kept as they were.
   */
  loadedDateISO?: string;
  /** The loaded task already held a start date of its own (not one clamped in from its plan). */
  hadActiveFrom?: boolean;
  /** A loaded monthly rule's day of the month, kept while the start is unedited. */
  monthDay?: number;
}

export interface TaskDraft {
  taskType: TaskTypeValue;
  title: string;
  planId: string;
  categoryId: string;
  schedule: DraftSchedule;
  details: Record<string, string>;
  subtasks: SubtaskDraft[];
  subtaskMode: SubtaskMode | null;
  note: string;
  reminderLead?: number;
  streak: boolean;
  stepBuffer?: number;
  /** Carried through an edit untouched: the sheet doesn't edit these yet, and must not drop them. */
  routineId?: string;
  /**
   * The goal the task is for. Which plan or routine holds it is worked out on
   * save (lib/taskPlace.ts); `planId` or `routineId` beside it is where it is now.
   */
  goalId?: string;
  /** The user agreed to move the goal's or plan's end to this date, so the task fits. */
  extendEndISO?: string;
  amount?: TaskAmount;
  guessed: Set<"plan" | "category" | "time" | "days" | "list">;
}

export interface TaskSaveData {
  taskDraft: Omit<Task, "id">;
  /** Only present in edit mode. */
  taskId?: string;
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
  /** Weekdays whose copy is all-day (custom groups can differ). */
  perDayAllDay?: Partial<Record<DayKey, boolean>>;
}

export interface SaveContext {
  taskId?: string;
  plans: Plan[];
  /** Resolves the category's own fields for `details`. */
  categories?: TaskCategory[];
  /** "HH:MM", the configured day start. */
  dayStartTime?: string;
  /** Hours of sleep; with `dayStartTime` it sets where the waking day ends. */
  sleepHours?: number;
  /** Today's date. A repeat starting after it, or new to a routine, saves its start as `activeFrom`. */
  todayISO?: string;
}
