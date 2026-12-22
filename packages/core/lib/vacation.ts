/**
 * Vacation mode — dated time off that pauses the whole schedule.
 *
 * A vacation day is treated exactly like a day before Settings → Tracking →
 * "Tracking starts": nothing was expected. So it can't manufacture a miss
 * (lib/consistency/autoMiss.ts), can't start or break a streak (execution and
 * routine streaks), doesn't count toward adherence, and fires no reminder
 * (client, native and the push worker).
 *
 * Stored as `preferences.vacations`: inclusive `startISO`–`endISO` ranges,
 * sorted and non-overlapping. Dated rather than an on/off switch on purpose —
 * auto-miss runs after the fact (on the next load), so a switch flipped back
 * on before opening the app would still turn the trip into misses. A dated
 * range answers "was this day off?" the same way whenever it is asked.
 *
 * Pure and dependency-light (only `uid`), so the worker can mirror it and the
 * node test runner can load it.
 */

import type { Schedule, SchedulePreferences, VacationRange } from "./scheduleTypes";
import { uid } from "./id";

export type { VacationRange } from "./scheduleTypes";

/** Keeps preferences small; nobody needs fifty separate breaks on file. */
export const MAX_VACATIONS = 50;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function isISODate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO.test(value)) return false;
  const d = new Date(`${value}T00:00:00`);
  return !Number.isNaN(d.getTime());
}

function shiftISO(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// ── Queries ──────────────────────────────────────────────────────────────────

/** The break covering `dateISO`, if any. */
export function vacationOn(ranges: readonly VacationRange[] | undefined, dateISO: string): VacationRange | undefined {
  return ranges?.find((v) => v.startISO <= dateISO && dateISO <= v.endISO);
}

export function isOnVacation(ranges: readonly VacationRange[] | undefined, dateISO: string): boolean {
  return vacationOn(ranges, dateISO) !== undefined;
}

/** The soonest break that starts after `todayISO` (an ongoing one isn't "next"). */
export function nextVacation(ranges: readonly VacationRange[] | undefined, todayISO: string): VacationRange | undefined {
  let best: VacationRange | undefined;
  for (const v of ranges ?? []) {
    if (v.startISO > todayISO && (!best || v.startISO < best.startISO)) best = v;
  }
  return best;
}

/** Inclusive day count of a break. */
export function vacationLength(v: Pick<VacationRange, "startISO" | "endISO">): number {
  const a = new Date(`${v.startISO}T00:00:00`).getTime();
  const b = new Date(`${v.endISO}T00:00:00`).getTime();
  return Math.round((b - a) / 86_400_000) + 1;
}

// ── Tracking scope ───────────────────────────────────────────────────────────
//
// Every "was this expected?" check already takes an optional tracking-start
// string. Widening that one parameter to also carry the breaks lets each
// counting site honour vacations without a second argument — and every
// existing caller that passes a plain string keeps behaving identically.

export interface TrackingWindow {
  start?: string;
  off?: readonly VacationRange[];
}

export type TrackingScope = string | TrackingWindow | undefined;

/** The scope a schedule's preferences describe: tracking start plus breaks. */
export function trackingScope(prefs: Pick<SchedulePreferences, "startDate" | "vacations"> | undefined): TrackingScope {
  if (!prefs?.vacations?.length) return prefs?.startDate;
  return { start: prefs.startDate, off: prefs.vacations };
}

/** True when nothing could have been expected on `dateISO`. */
export function isOffTracking(scope: TrackingScope, dateISO: string): boolean {
  if (!scope) return false;
  if (typeof scope === "string") return dateISO < scope;
  if (scope.start && dateISO < scope.start) return true;
  return isOnVacation(scope.off, dateISO);
}

/** How many days from `fromISO` to `toISO`, both included, expected nothing. */
export function offTrackingDays(scope: TrackingScope, fromISO: string, toISO: string): number {
  if (!scope) return 0;
  let days = 0;
  for (let d = fromISO; d <= toISO; d = shiftISO(d, 1)) if (isOffTracking(scope, d)) days++;
  return days;
}

/** Just the floor date, for the few callers that only want that. */
export function trackingStartOf(scope: TrackingScope): string | undefined {
  return typeof scope === "string" ? scope : scope?.start;
}

// ── Normalising ──────────────────────────────────────────────────────────────

/** Sort and fold overlapping or touching ranges into one. Keeps the first id. */
function coalesce(ranges: VacationRange[]): VacationRange[] {
  const sorted = [...ranges].sort((a, b) => a.startISO.localeCompare(b.startISO) || a.endISO.localeCompare(b.endISO));
  const out: VacationRange[] = [];
  for (const v of sorted) {
    const last = out[out.length - 1];
    if (last && v.startISO <= shiftISO(last.endISO, 1)) {
      if (v.endISO > last.endISO) out[out.length - 1] = { ...last, endISO: v.endISO };
    } else {
      out.push({ ...v });
    }
  }
  return out;
}

/**
 * Load-time repair: drop anything malformed, put reversed dates right, give
 * id-less entries an id, merge overlaps, and keep the newest MAX_VACATIONS.
 * Returns undefined when nothing valid is left, so the key stays absent.
 */
export function normalizeVacations(raw: unknown): VacationRange[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid: VacationRange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const { id, startISO, endISO } = item as Record<string, unknown>;
    if (!isISODate(startISO) || !isISODate(endISO)) continue;
    const [s, e] = startISO <= endISO ? [startISO, endISO] : [endISO, startISO];
    valid.push({ id: typeof id === "string" && id ? id : uid(), startISO: s, endISO: e });
  }
  const merged = coalesce(valid);
  const capped = merged.length > MAX_VACATIONS ? merged.slice(merged.length - MAX_VACATIONS) : merged;
  return capped.length ? capped : undefined;
}

// ── Mutations ────────────────────────────────────────────────────────────────

function withVacations(schedule: Schedule, ranges: VacationRange[]): Schedule {
  const prefs: SchedulePreferences = { ...(schedule.preferences ?? {}) };
  if (ranges.length) prefs.vacations = ranges;
  else delete prefs.vacations;
  return { ...schedule, preferences: prefs };
}

/** Book a break. Reversed dates are swapped; invalid dates change nothing. */
export function addVacation(schedule: Schedule, startISO: string, endISO: string, id: string = uid()): Schedule {
  if (!isISODate(startISO) || !isISODate(endISO)) return schedule;
  const [s, e] = startISO <= endISO ? [startISO, endISO] : [endISO, startISO];
  const next = coalesce([...(schedule.preferences?.vacations ?? []), { id, startISO: s, endISO: e }]);
  return withVacations(schedule, next.slice(-MAX_VACATIONS));
}

export function removeVacation(schedule: Schedule, id: string): Schedule {
  const current = schedule.preferences?.vacations ?? [];
  if (!current.some((v) => v.id === id)) return schedule;
  return withVacations(schedule, current.filter((v) => v.id !== id));
}

/**
 * Come back early. Days already taken stay off (they were genuinely away);
 * today and everything after become normal days again. A break that hasn't
 * started yet, or starts today, is simply cancelled.
 */
export function endVacationEarly(schedule: Schedule, id: string, todayISO: string): Schedule {
  const current = schedule.preferences?.vacations ?? [];
  const target = current.find((v) => v.id === id);
  if (!target) return schedule;
  if (target.startISO >= todayISO) return removeVacation(schedule, id);
  if (target.endISO < todayISO) return schedule; // already over
  return withVacations(
    schedule,
    current.map((v) => (v.id === id ? { ...v, endISO: shiftISO(todayISO, -1) } : v)),
  );
}
