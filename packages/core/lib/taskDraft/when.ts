/**
 * The task sheet's "When" row: the day, the time and how it repeats, each as
 * one short label and one choice. Pure, shared by web and iOS.
 */

import { DAYS, DAY_FULL_LABELS, dayKeyOfISO, type DayKey } from "../scheduleConstants";
import { formatDisplayTime } from "../timeUtils";
import { cloneSchedule, switchMode } from "./schedule";
import { addDays, everyLabel } from "./summary";
import type { DraftSchedule, DraftSlot } from "./types";

const WEEKDAYS = DAYS.slice(0, 5);
const sameDays = (a: readonly DayKey[], b: readonly DayKey[]) => a.length === b.length && b.every((d) => a.includes(d));

/** Moves a one-off to a date, or a repeat's start. A repeat on one weekday follows the date. */
export function pickDay(s: DraftSchedule, dateISO: string): DraftSchedule {
  const next = cloneSchedule(s);
  next.touched = true;
  if (s.mode === "custom") {
    next.startISO = dateISO;
    return next;
  }
  next.dateISO = dateISO;
  next.anchorISO = undefined;
  if (s.mode === "once" || s.days.length === 1) next.days = [dayKeyOfISO(dateISO)];
  return next;
}

// ── Repeats ─────────────────────────────────────────────────────────────────

/** "current" keeps a rule that isn't one of the presets; "custom" opens the full page. */
export type RepeatValue = "none" | "day" | "weekdays" | "week" | "month" | "current" | "custom";

export function repeatValue(s: DraftSchedule): RepeatValue {
  if (s.mode === "once") return "none";
  if (s.mode !== "repeat") return "current";
  if (s.every.unit === "month") return "month";
  if (s.every.interval > 1) return "current";
  if (s.every.unit === "day" || s.days.length === DAYS.length) return "day";
  if (sameDays(s.days, WEEKDAYS)) return "weekdays";
  return s.days.length === 1 ? "week" : "current";
}

/** The weekday "Every Monday" means: the one it repeats on, else the date's. */
const weekdayOf = (s: DraftSchedule): DayKey => (s.mode === "repeat" && s.days.length === 1 ? s.days[0] : dayKeyOfISO(s.dateISO));

function currentLabel(s: DraftSchedule): string {
  if (s.mode === "custom") return "Different each day";
  return everyLabel(s.every, s.mode === "range" && !s.rangeWeekdaysOn ? [] : s.days);
}

export function repeatOptions(s: DraftSchedule): { value: RepeatValue; label: string }[] {
  return [
    { value: "none", label: "Doesn't repeat" },
    ...(repeatValue(s) === "current" ? [{ value: "current" as const, label: currentLabel(s) }] : []),
    { value: "day", label: "Every day" },
    { value: "weekdays", label: "Weekdays" },
    { value: "week", label: `Every ${DAY_FULL_LABELS[weekdayOf(s)]}` },
    { value: "month", label: "Every month" },
    { value: "custom", label: "Custom…" },
  ];
}

/** The first date on or after `fromISO` that falls on one of `days`. */
function firstOn(days: readonly DayKey[], fromISO: string): string {
  for (let i = 0; i < 7; i++) {
    const date = addDays(fromISO, i);
    if (days.includes(dayKeyOfISO(date))) return date;
  }
  return fromISO;
}

/** Sets a preset. The times stay, and so does the end, unless it stops repeating. */
export function applyRepeat(s: DraftSchedule, value: RepeatValue, todayISO: string): DraftSchedule {
  if (value === "current" || value === "custom" || value === repeatValue(s)) return s;
  const weekday = weekdayOf(s);
  const until = s.mode === "range" || s.mode === "custom" ? s.untilISO : undefined;
  const next = switchMode(cloneSchedule(s), value === "none" ? "once" : "repeat");
  next.touched = true;
  if (value === "none") {
    const from = s.dateISO > todayISO ? s.dateISO : todayISO;
    const runsOn = s.mode === "custom" ? s.groups.flatMap((g) => g.days) : s.every.unit === "week" ? s.days : [];
    next.dateISO = runsOn.length > 0 ? firstOn(runsOn, from) : from;
    next.days = [dayKeyOfISO(next.dateISO)];
    next.end = { kind: "never" };
    next.untilISO = undefined;
    return next;
  }
  if (until !== undefined) {
    next.end = { kind: "on", dateISO: until };
    next.untilISO = undefined;
  }
  next.anchorISO = undefined;
  next.monthDay = undefined;
  next.every = value === "month" ? { unit: "month" } : { unit: "week", interval: 1 };
  next.days = value === "day" ? [...DAYS] : value === "weekdays" ? [...WEEKDAYS] : [weekday];
  return next;
}

// ── Time ────────────────────────────────────────────────────────────────────

function slotLabel(slot: DraftSlot): string {
  const from = formatDisplayTime(slot.startTime);
  const to = formatDisplayTime(slot.endTime);
  if (!to) return from;
  return from.slice(-2) === to.slice(-2) ? `${from.slice(0, -3)} – ${to}` : `${from} – ${to}`;
}

/** "Any time", "7:00 – 7:30 AM", "7:00 – 7:30 AM +1". */
export function timeLabel(s: DraftSchedule): string {
  if (s.mode === "custom") return "Different times";
  if (s.allDay || s.slots.length === 0) return "Any time";
  const first = slotLabel(s.slots[0]);
  return s.slots.length > 1 ? `${first} +${s.slots.length - 1}` : first;
}
