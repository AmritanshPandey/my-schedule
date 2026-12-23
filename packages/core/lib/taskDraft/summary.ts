/**
 * Pure text for the task sheet: the row chips, the schedule summary card, and
 * the "End repeat: After N" date. No React, no storage.
 */

import type { AccentColor } from "../colorSystem";
import { DAYS, DAY_FULL_LABELS, dayKeyOfISO, type DayKey } from "../scheduleConstants";
import type { Plan, Routine, TaskCategory } from "../scheduleTypes";
import { formatFieldValue, type TaskFieldTemplate } from "../taskFields";
import { defaultSubtaskMode } from "../subtaskMode";
import { SUBTASK_MODE_LABEL } from "../subtaskModeCopy";
import { formatDisplayTime, formatMinutes, parseTimeToMinutes } from "../timeUtils";
import type { DraftSlot, RepeatEvery, TaskDraft } from "./types";

export type Chip = { label: string; tone?: "category"; color?: AccentColor; icon?: string; guessed?: boolean };

const MAX_DETAIL_CHIPS = 3;

// ── Dates (UTC arithmetic on ISO strings, so DST never shifts a day) ─────────

const parseISO = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d };
};
const toMs = (iso: string) => {
  const { y, m, d } = parseISO(iso);
  return Date.UTC(y, m - 1, d);
};
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const DAY_MS = 86_400_000;
export const addDays = (iso: string, n: number) => fromMs(toMs(iso) + n * DAY_MS);
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** `count` calendar months after `iso` on the same day-of-month, or the month's last day when shorter. */
function addMonths(iso: string, count: number): string {
  const { y, m, d } = parseISO(iso);
  const total = y * 12 + (m - 1) + count;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return fromMs(Date.UTC(ny, nm - 1, Math.min(d, daysInMonth(ny, nm))));
}

/** Monday-based weekday index of an ISO date (0 = Monday). */
const weekdayIndex = (iso: string) => DAYS.indexOf(dayKeyOfISO(iso));

/** ISO of the `count`-th occurrence of a repeat rule that starts on `start`. */
export function endAfterToUntil(start: string, every: RepeatEvery, days: DayKey[], count: number): string {
  const n = Math.max(1, Math.floor(count));
  if (every.unit === "day") return addDays(start, (n - 1) * Math.max(1, every.interval));
  if (every.unit === "month") return addMonths(start, n - 1);

  const interval = Math.max(1, every.interval);
  const wanted = new Set<DayKey>(days.length > 0 ? days : [dayKeyOfISO(start)]);
  const firstMonday = addDays(start, -weekdayIndex(start));
  let seen = 0;
  // Every day of the first matching week lies within `interval` weeks of the previous one.
  for (let offset = 0; offset < n * 7 * interval + 7; offset++) {
    const date = addDays(start, offset);
    const weekIndex = Math.floor((toMs(date) - toMs(firstMonday)) / DAY_MS / 7);
    if (weekIndex % interval === 0 && wanted.has(dayKeyOfISO(date))) {
      seen += 1;
      if (seen === n) return date;
    }
  }
  return start;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (iso: string) => `${parseISO(iso).d} ${MONTHS[parseISO(iso).m - 1]}`;
const numericDate = (iso: string) => {
  const { y, m, d } = parseISO(iso);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${pad(d)}/${pad(m)}/${pad(y % 100)}`;
};

function rangeTitle(from: string, until: string): string {
  const a = parseISO(from);
  const b = parseISO(until);
  return a.y === b.y
    ? `${shortDate(from)} – ${shortDate(until)}, ${b.y}`
    : `${shortDate(from)} ${a.y} – ${shortDate(until)} ${b.y}`;
}

/** Whole months when the end falls on the same day-of-month, else weeks or days (inclusive). */
function spanLabel(from: string, until: string): string | null {
  const a = parseISO(from);
  const b = parseISO(until);
  if (toMs(until) <= toMs(from)) return null;
  const months = (b.y - a.y) * 12 + (b.m - a.m);
  if (months >= 1 && a.d === b.d) return months === 1 ? "1 month" : `${months} months`;
  const days = (toMs(until) - toMs(from)) / DAY_MS + 1;
  if (days % 7 === 0) return days === 7 ? "1 week" : `${days / 7} weeks`;
  return days === 1 ? "1 day" : `${days} days`;
}

// ── Schedule ────────────────────────────────────────────────────────────────

const shortDay = (d: DayKey) => DAY_FULL_LABELS[d].slice(0, 3);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sortedDays = (days: DayKey[]) => DAYS.filter((d) => days.includes(d));

function slotMinutes(slots: DraftSlot[]): number {
  let total = 0;
  for (const s of slots) {
    const a = parseTimeToMinutes(s.startTime);
    let b = parseTimeToMinutes(s.endTime);
    if (a === null || b === null) continue;
    if (b < a) b += 1440;
    total += b - a;
  }
  return total;
}

const durationLabel = (minutes: number) => (minutes < 60 ? `${minutes} min` : formatMinutes(minutes));

/** "Every Tue, Thu", "Every day", "Every 2 weeks on Tue, Thu". No weekdays, or all of them, means any. */
export function everyLabel(e: RepeatEvery, weekdays: DayKey[]): string {
  if (e.unit === "day") return e.interval > 1 ? `Every ${e.interval} days` : "Every day";
  if (e.unit === "month") return "Every month";
  const days = sortedDays(weekdays);
  const list = days.length === 0 || days.length === DAYS.length ? null : days.map(shortDay).join(", ");
  if (e.interval > 1) return list ? `Every ${e.interval} weeks on ${list}` : `Every ${e.interval} weeks`;
  return list ? `Every ${list}` : "Every day";
}

function repeatLabel(d: TaskDraft): string {
  const s = d.schedule;
  return everyLabel(s.every, s.mode === "range" && !s.rangeWeekdaysOn ? [] : s.days);
}

/** The chip for a task that has ended with no date to show. */
const ENDED = "Ended";

function slotsLine(d: TaskDraft): string {
  const s = d.schedule;
  if (s.mode === "custom") {
    const n = s.groups.reduce((sum, g) => sum + (g.allDay ? 0 : g.slots.length), 0);
    return n > 0 ? plural(n, "time slot") : "Any time";
  }
  return s.allDay ? "Any time" : plural(s.slots.length, "time slot");
}

export function scheduleChips(d: TaskDraft): Chip[] {
  const s = d.schedule;
  const chips: Chip[] = [];
  switch (s.mode) {
    case "once":
      chips.push({ label: numericDate(s.dateISO) });
      break;
    case "repeat":
      chips.push({ label: repeatLabel(d), guessed: d.guessed.has("days") || undefined });
      if (s.end.kind === "after") chips.push({ label: plural(s.end.count, "time") });
      else if (s.end.kind === "on") chips.push({ label: s.end.dateISO ? `Until ${shortDate(s.end.dateISO)}` : ENDED });
      break;
    case "range": {
      if (s.untilISO) {
        chips.push({ label: `${numericDate(s.dateISO)} – ${numericDate(s.untilISO)}` });
        const span = spanLabel(s.dateISO, s.untilISO);
        if (span) chips.push({ label: span });
      } else {
        chips.push({ label: `From ${numericDate(s.dateISO)}` });
        if (s.untilISO === "") chips.push({ label: ENDED });
      }
      break;
    }
    case "custom":
      chips.push({ label: plural(s.groups.length, "schedule group") });
      if (s.untilISO === "") chips.push({ label: ENDED });
      break;
  }
  if (s.mode === "custom") return chips;
  if (s.allDay) {
    chips.push({ label: "Any time" });
  } else if (s.slots.length > 0) {
    // Only a guess is marked; times typed in the title are the user's own.
    const guessed = d.guessed.has("time") || undefined;
    chips.push({ label: s.slots.map((t) => `${formatDisplayTime(t.startTime)} – ${formatDisplayTime(t.endTime)}`).join(" · "), guessed });
    const minutes = slotMinutes(s.slots);
    if (minutes > 0) chips.push({ label: durationLabel(minutes), guessed });
  }
  return chips;
}

export function scheduleSummary(d: TaskDraft): { title: string; line: string } {
  const s = d.schedule;
  const ended = s.untilISO === "" ? `${ENDED} · ` : "";
  switch (s.mode) {
    case "once":
      return { title: `${shortDate(s.dateISO)}, ${parseISO(s.dateISO).y}`, line: `One time · ${slotsLine(d)}` };
    case "range":
      return {
        title: s.untilISO ? rangeTitle(s.dateISO, s.untilISO) : `From ${shortDate(s.dateISO)}, ${parseISO(s.dateISO).y}`,
        line: `${ended}${repeatLabel(d)} · ${slotsLine(d)}`,
      };
    case "custom": {
      const window = s.startISO && s.untilISO ? `${rangeTitle(s.startISO, s.untilISO)} · ` : ended;
      return { title: plural(s.groups.length, "schedule group"), line: `${window}${slotsLine(d)}` };
    }
    case "repeat": {
      const end =
        s.end.kind === "on" ? (s.end.dateISO ? ` · Until ${shortDate(s.end.dateISO)}, ${parseISO(s.end.dateISO).y}` : ` · ${ENDED}`) : s.end.kind === "after" ? ` · ${plural(s.end.count, "time")}` : "";
      return { title: repeatLabel(d), line: `From ${shortDate(s.dateISO)}${end} · ${slotsLine(d)}` };
    }
  }
}

// ── Row chips ───────────────────────────────────────────────────────────────

export function planChips(d: TaskDraft, plans: Plan[], categories: TaskCategory[], routines: readonly Routine[] = []): Chip[] {
  const chips: Chip[] = [];
  const routine = d.routineId ? routines.find((r) => r.id === d.routineId && !r.archived) : undefined;
  if (routine) chips.push({ label: routine.title, icon: routine.icon });
  const plan = plans.find((p) => p.id === d.planId);
  if (plan) chips.push({ label: plan.title, icon: plan.emoji, guessed: d.guessed.has("plan") || undefined });
  const category = categories.find((c) => c.id === d.categoryId);
  if (category) chips.push({ label: category.title, tone: "category", color: category.color, icon: category.icon, guessed: d.guessed.has("category") || undefined });
  return chips;
}

export function detailChips(d: TaskDraft, template: TaskFieldTemplate | null): Chip[] {
  if (!template) return [];
  const filled: Chip[] = [];
  for (const def of template.fields) {
    const raw = d.details[def.key]?.trim();
    if (!raw) continue;
    const numeric = def.type === "number" || def.type === "minutes" || def.type === "money" || def.type === "percent";
    const value = numeric && Number.isFinite(Number(raw)) ? Number(raw) : raw;
    filled.push({ label: `${def.label} ${formatFieldValue(def, value)}` });
  }
  if (filled.length <= MAX_DETAIL_CHIPS) return filled;
  return [...filled.slice(0, MAX_DETAIL_CHIPS), { label: `+${filled.length - MAX_DETAIL_CHIPS}` }];
}

export function subtaskChips(d: TaskDraft): Chip[] {
  const count = d.subtasks.filter((t) => t.title.trim().length > 0).length;
  if (count === 0) return [];
  const mode = d.subtaskMode ?? defaultSubtaskMode(d.schedule.mode === "once");
  return [{ label: plural(count, "step") }, { label: SUBTASK_MODE_LABEL[mode] }];
}

export function moreChips(d: TaskDraft): Chip[] {
  const chips: Chip[] = [];
  if (d.reminderLead !== undefined) chips.push({ label: d.reminderLead === 0 ? "Reminder at start" : `Reminder ${d.reminderLead} min before` });
  if (d.streak) chips.push({ label: "Streak" });
  if (d.stepBuffer && d.subtasks.filter((t) => t.title.trim().length > 0).length > 1) chips.push({ label: `${d.stepBuffer} min buffer` });
  if (d.note.trim()) chips.push({ label: "Note" });
  return chips;
}
