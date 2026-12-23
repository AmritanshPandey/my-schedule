/**
 * Smart fill on the draft: times typed at the end of the title, and plan,
 * category, days, times and subtasks guessed from the user's own blocks.
 * Pure and immutable; both sheets run it and keep the snapshots it returns.
 *
 * Rules (as the web sheet always had them):
 * - a field in `touched` is never overwritten;
 * - typed timing beats a guess's days and times, so while a typed timing is
 *   active the caller includes "time" (and "days") in the `touched` it passes
 *   to `applyGuess`;
 * - fields a guess fills are added to `draft.guessed`.
 *
 * The draft's `title` is left as typed. `ParsedTiming.title` (the title minus
 * the matched text) is only for saving, which stays with the sheets.
 */

import { dayKeyOfISO, type DayKey } from "../scheduleConstants";
import type { Plan, TaskCategory } from "../scheduleTypes";
import type { SubtaskDraft } from "../subtaskDraft";
import { entryToSubtaskDraft } from "../subtaskDraft";
import type { TaskGuess } from "../taskGuess";
import type { ParsedTiming } from "../taskTiming";
import type { TitleReading } from "../ai/assistantActions";
import { inputToDisplayTime, minutesToInputTime, parseTimeToMinutes } from "../timeUtils";
import { groupsFromPerDay } from "./groups";
import type { DayGroup, DraftSchedule, DraftSlot, TaskDraft } from "./types";

export interface FillSnapshot {
  schedule: DraftSchedule;
  planId: string;
  categoryId: string;
  subtasks: SubtaskDraft[];
  guessed: TaskDraft["guessed"];
  /**
   * applyTiming only: the guess (its `before` from applyGuess) that was active
   * when typing began. Clearing the timing falls back past it once it is gone.
   */
  guess?: FillSnapshot | null;
}

const cloneSlots = (slots: DraftSlot[]): DraftSlot[] => slots.map((s) => ({ ...s }));
const cloneGroups = (groups: DayGroup[]): DayGroup[] => groups.map((g) => ({ ...g, days: [...g.days], slots: cloneSlots(g.slots) }));
const cloneSchedule = (s: DraftSchedule): DraftSchedule => ({
  ...s,
  days: [...s.days],
  every: { ...s.every },
  end: { ...s.end },
  slots: cloneSlots(s.slots),
  groups: cloneGroups(s.groups),
});

function snapshotOf(d: TaskDraft): FillSnapshot {
  return {
    schedule: cloneSchedule(d.schedule),
    planId: d.planId,
    categoryId: d.categoryId,
    subtasks: d.subtasks.map((s) => ({ ...s })),
    guessed: new Set(d.guessed),
  };
}

/** Copies one part of the schedule across: the weekdays, or the time blocks (with their mode). */
function restorePart(to: DraftSchedule, from: DraftSchedule, part: "time" | "days") {
  if (part === "days") {
    to.days = [...from.days];
    if (from.mode === "once" && to.mode === "repeat") to.mode = "once";
  } else {
    to.slots = cloneSlots(from.slots);
    to.allDay = from.allDay;
    to.groups = cloneGroups(from.groups);
    if (to.mode === "custom" || from.mode === "custom") to.mode = from.mode;
  }
}

/** A one-off date only repeats on weekdays once days are chosen. */
const repeatsOnDays = (mode: DraftSchedule["mode"]): DraftSchedule["mode"] => (mode === "once" ? "repeat" : mode);

/**
 * Applies times/days typed in the title. With no `before` it snapshots the
 * draft first and returns that snapshot; pass it back on later keystrokes so
 * the original times survive.
 *
 * `activeGuess` is the `before` that `applyGuess` returned for the guess that
 * is still in force (null when none, or once it was dropped). It is recorded
 * when typing begins; clearing the timing (`parsed` null with a `before`)
 * puts the schedule back, but falls back past a guess that is no longer the
 * active one to the values from before that guess ("Gym" > "Gym 6-7" >
 * "Run 6-7" > "Run" must not keep Gym's time). Plan, category and subtasks
 * are left alone.
 */
export function applyTiming(
  d: TaskDraft,
  parsed: ParsedTiming | null,
  before: FillSnapshot | null,
  activeGuess: FillSnapshot | null = null,
): { draft: TaskDraft; before: FillSnapshot | null } {
  if (!parsed) {
    if (!before) return { draft: d, before: null };
    const schedule = cloneSchedule(before.schedule);
    const guessed = new Set(d.guessed);
    const dropped = before.guess && before.guess !== activeGuess ? before.guess : null;
    for (const f of ["time", "days"] as const) {
      const source: FillSnapshot = dropped && before.guessed.has(f) ? dropped : before;
      if (source !== before) restorePart(schedule, source.schedule, f);
      if (source.guessed.has(f)) guessed.add(f);
      else guessed.delete(f);
    }
    return { draft: { ...d, schedule, guessed }, before: null };
  }

  const snap = before ?? { ...snapshotOf(d), guess: activeGuess };
  const schedule = cloneSchedule(snap.schedule);
  const guessed = new Set(snap.guessed);
  let changed = false;

  if ((parsed.startTime && parsed.endTime) || parsed.days?.length) {
    // Typed times are one block on shared weekdays, so groups collapse first.
    if (schedule.mode === "custom") {
      schedule.mode = "repeat";
      schedule.days = [...new Set(schedule.groups.flatMap((g) => g.days))];
      schedule.groups = [];
    }
    changed = true;
  }
  if (parsed.startTime && parsed.endTime) {
    schedule.slots = [{ startTime: parsed.startTime, endTime: parsed.endTime }];
    schedule.allDay = false;
    guessed.delete("time");
  }
  if (parsed.days?.length) {
    schedule.days = [...parsed.days];
    schedule.mode = repeatsOnDays(schedule.mode);
    guessed.delete("days");
  }
  if (parsed.dateISO) {
    // One day named is one day: it stops repeating, whatever a guess had it do.
    if (schedule.mode === "custom") schedule.groups = [];
    schedule.mode = "once";
    schedule.dateISO = parsed.dateISO;
    schedule.days = [dayKeyOfISO(parsed.dateISO)];
    guessed.delete("days");
    changed = true;
  }
  if (changed) schedule.touched = true;

  return { draft: { ...d, schedule, guessed }, before: snap };
}

/**
 * Fills the draft from a title that was read ("Fill in from title"). `filled`
 * lists what it set: the caller counts those as touched, so a guess from a
 * block with the same name can't replace what the title said.
 */
export function applyTitleReading(d: TaskDraft, read: TitleReading): { draft: TaskDraft; filled: ("days" | "time" | "category")[] } {
  const schedule = cloneSchedule(d.schedule);
  const filled: ("days" | "time" | "category")[] = [];
  if (read.dateISO && read.day) {
    schedule.mode = read.repeat ? "repeat" : "once";
    schedule.dateISO = read.dateISO;
    schedule.days = read.repeat?.days ? [...read.repeat.days] : [read.day];
    schedule.groups = [];
    if (read.repeat) schedule.every = { unit: read.repeat.unit, interval: read.repeat.interval };
    filled.push("days");
  }
  const start = parseTimeToMinutes(read.startTime ?? read.suggestedStart ?? "");
  if (start !== null) {
    schedule.slots = [{ startTime: displayAt(start), endTime: displayAt(start + (read.durationMinutes ?? 30)) }];
    schedule.allDay = false;
    filled.push("time");
  }
  if (read.categoryId) filled.push("category");
  if (filled.some((f) => f !== "category")) schedule.touched = true;
  const guessed = new Set(d.guessed);
  for (const f of filled) guessed.delete(f);
  return { draft: { ...d, title: read.title, categoryId: read.categoryId ?? d.categoryId, schedule, guessed }, filled };
}

const displayAt = (minutes: number) => inputToDisplayTime(minutesToInputTime(minutes % 1440));

/**
 * Applies a guess from the user's blocks. A "default" guess changes nothing
 * (undo an earlier one with `undoFill`). Days, times and subtasks come only
 * from an exact "match". `ctx` lets a "last-plan" guess bring its plan's own
 * category, as the first plan does on open.
 */
export function applyGuess(
  d: TaskDraft,
  guess: TaskGuess,
  touched: ReadonlySet<string>,
  ctx: { plans?: Plan[]; categories?: TaskCategory[] } = {},
): { draft: TaskDraft; before: FillSnapshot } {
  const before = snapshotOf(d);
  if (guess.source === "default") return { draft: d, before };

  const next: TaskDraft = { ...d, schedule: cloneSchedule(d.schedule), guessed: new Set(d.guessed) };

  const planGuessed = !!guess.planId && !touched.has("plan");
  if (planGuessed && guess.planId !== d.planId) {
    next.planId = guess.planId!;
    next.guessed.add("plan");
  }
  // A guessed category comes with its plan: never against a plan picked by hand.
  if (!touched.has("category") && (planGuessed || !guess.planId || guess.planId === d.planId)) {
    const category = guess.categoryId ?? "";
    if (category !== d.categoryId) {
      next.categoryId = category;
      next.guessed.add("category");
    }
  }

  if (guess.source === "match") {
    const s = next.schedule;
    const daysFree = !touched.has("days");
    const groupDays = [...new Set(s.groups.flatMap((g) => g.days))];
    if (guess.days && daysFree && s.mode !== "custom") {
      s.days = [...guess.days];
      s.mode = repeatsOnDays(s.mode);
      next.guessed.add("days");
    }
    if (guess.slots?.length && !touched.has("time")) {
      s.allDay = false;
      // Days set by hand limit a per-day guess to those days.
      const perDayEntries = Object.entries(guess.perDaySlots ?? {}).filter(([day]) => daysFree || s.days.includes(day as DayKey));
      if (guess.uniform === false && perDayEntries.length > 0) {
        const perDay = Object.fromEntries(perDayEntries.map(([day, list]) => [day, { slots: cloneSlots(list ?? []), allDay: false }]));
        s.mode = "custom";
        s.groups = groupsFromPerDay(perDay);
        s.slots = cloneSlots(guess.slots);
        if (daysFree) next.guessed.add("days");
      } else {
        if (s.mode === "custom") {
          // Collapsing to shared weekdays: the guess's days, else the groups' own.
          s.mode = "repeat";
          s.groups = [];
          s.days = guess.days && daysFree ? [...guess.days] : groupDays;
          if (guess.days && daysFree) next.guessed.add("days");
        }
        s.slots = cloneSlots(guess.slots);
      }
      next.guessed.add("time");
    }
    if (next.guessed.has("time") || next.guessed.has("days")) s.touched = true;
    if (guess.subtasks?.length && !touched.has("list") && d.subtasks.length === 0) {
      next.subtasks = guess.subtasks.map(entryToSubtaskDraft);
      next.guessed.add("list");
    }
  }

  return { draft: next, before };
}

/**
 * Puts back what a guess replaced. Only fields still marked guessed are
 * reverted, so anything the user has since set by hand stays.
 */
export function undoFill(d: TaskDraft, before: FillSnapshot): TaskDraft {
  const next: TaskDraft = { ...d, guessed: new Set(d.guessed) };
  if (d.guessed.has("plan")) {
    next.planId = before.planId;
    next.guessed.delete("plan");
  }
  if (d.guessed.has("category")) {
    next.categoryId = before.categoryId;
    next.guessed.delete("category");
  }
  const revertTime = d.guessed.has("time");
  const revertDays = d.guessed.has("days");
  if (revertTime || revertDays) {
    next.schedule = cloneSchedule(d.schedule);
    if (revertTime) restorePart(next.schedule, before.schedule, "time");
    if (revertDays) restorePart(next.schedule, before.schedule, "days");
    if (revertTime && revertDays) next.schedule.touched = before.schedule.touched;
    next.guessed.delete("time");
    next.guessed.delete("days");
  }
  if (d.guessed.has("list")) {
    next.subtasks = before.subtasks.map((s) => ({ ...s }));
    next.guessed.delete("list");
  }
  return next;
}
