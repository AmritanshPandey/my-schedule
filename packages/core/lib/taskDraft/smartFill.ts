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

import type { Plan, TaskCategory } from "../scheduleTypes";
import type { SubtaskDraft } from "../subtaskDraft";
import { entryToSubtaskDraft } from "../subtaskDraft";
import type { TaskGuess } from "../taskGuess";
import type { ParsedTiming } from "../taskTiming";
import { groupsFromPerDay } from "./groups";
import type { DayGroup, DraftSchedule, DraftSlot, TaskDraft } from "./types";

export interface FillSnapshot {
  schedule: DraftSchedule;
  planId: string;
  categoryId: string;
  subtasks: SubtaskDraft[];
  guessed: TaskDraft["guessed"];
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

/** A one-off date only repeats on weekdays once days are chosen. */
const repeatsOnDays = (mode: DraftSchedule["mode"]): DraftSchedule["mode"] => (mode === "once" ? "repeat" : mode);

/**
 * Applies times/days typed in the title. With no `before` it snapshots the
 * draft first and returns that snapshot; pass it back on later keystrokes so
 * the original times survive. `parsed` null with a `before` clears the
 * timing: the schedule goes back as it was (plan, category and subtasks are
 * left alone, a guess may have changed them meanwhile).
 */
export function applyTiming(
  d: TaskDraft,
  parsed: ParsedTiming | null,
  before: FillSnapshot | null,
): { draft: TaskDraft; before: FillSnapshot | null } {
  if (!parsed) {
    if (!before) return { draft: d, before: null };
    const guessed = new Set(d.guessed);
    for (const f of ["time", "days"] as const) {
      if (before.guessed.has(f)) guessed.add(f);
      else guessed.delete(f);
    }
    return { draft: { ...d, schedule: cloneSchedule(before.schedule), guessed }, before: null };
  }

  const snap = before ?? snapshotOf(d);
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
  if (changed) schedule.touched = true;

  return { draft: { ...d, schedule, guessed }, before: snap };
}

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
    const category =
      guess.source === "last-plan"
        ? ctx.categories?.find((c) => c.icon === ctx.plans?.find((p) => p.id === guess.planId)?.emoji)?.id ?? ""
        : guess.categoryId ?? "";
    if (category !== d.categoryId) {
      next.categoryId = category;
      next.guessed.add("category");
    }
  }

  if (guess.source === "match") {
    const s = next.schedule;
    if (guess.days && !touched.has("days") && s.mode !== "custom") {
      s.days = [...guess.days];
      s.mode = repeatsOnDays(s.mode);
      next.guessed.add("days");
    }
    if (guess.slots?.length && !touched.has("time")) {
      s.allDay = false;
      if (guess.uniform === false && guess.perDaySlots) {
        const perDay = Object.fromEntries(
          Object.entries(guess.perDaySlots).map(([day, list]) => [day, { slots: cloneSlots(list ?? []), allDay: false }]),
        );
        s.mode = "custom";
        s.groups = groupsFromPerDay(perDay);
        s.slots = cloneSlots(guess.slots);
      } else {
        if (s.mode === "custom") {
          s.mode = "repeat";
          s.groups = [];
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
  if (d.guessed.has("time") || d.guessed.has("days")) {
    next.schedule = cloneSchedule(before.schedule);
    next.guessed.delete("time");
    next.guessed.delete("days");
  }
  if (d.guessed.has("list")) {
    next.subtasks = before.subtasks.map((s) => ({ ...s }));
    next.guessed.delete("list");
  }
  return next;
}
