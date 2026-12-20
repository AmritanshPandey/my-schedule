/**
 * Reads single values out of a model's JSON reply. A value that can't be real
 * (25:99, "next spring", an empty title) comes back as missing, so callers ask
 * for it or leave it out instead of saving it to the schedule.
 *
 * Pure — no React, no DB.
 */

import { parseFigure } from "../figure";
import { DAYS, type DayKey } from "../scheduleConstants";

const TITLE_MAX = 120;
/** A task that runs past midnight, like sleep, may be this long at most. */
const OVERNIGHT_MAX_MINUTES = 12 * 60;

export function readTitle(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, TITLE_MAX).trim() : null;
}

/** "07:00", "7:00", "7 PM" and "7:30pm" as 24-hour HH:MM. */
export function readTime(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const m = v.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*([ap])?\.?m?\.?$/);
  if (!m || (!m[2] && !m[3])) return undefined;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3]) {
    if (h < 1 || h > 12) return undefined;
    h = (h % 12) + (m[3] === "p" ? 12 : 0);
  }
  if (h > 23 || min > 59) return undefined;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

export function addMinutes(time: string, add: number): string {
  const m = (minutesOf(time) + add) % (24 * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Both times, with the end dropped when it comes before the start (unless it plausibly runs overnight). */
export function readTimeRange(start: unknown, end: unknown): { startTime?: string; endTime?: string } {
  const startTime = readTime(start);
  const endTime = readTime(end);
  if (!startTime || !endTime) return { startTime, endTime };
  const length = minutesOf(endTime) - minutesOf(startTime);
  const overnight = length < 0 && minutesOf(startTime) >= 20 * 60 && length + 24 * 60 <= OVERNIGHT_MAX_MINUTES;
  return length > 0 || overnight ? { startTime, endTime } : { startTime };
}

export function readDay(v: unknown): DayKey | undefined {
  if (typeof v !== "string") return undefined;
  const d = v.trim().toLowerCase();
  return DAYS.find((x) => x === d || (d.length >= 3 && x.startsWith(d)));
}

export function readDays(v: unknown): DayKey[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(readDay).filter((d): d is DayKey => !!d))];
}

/** A real calendar date as YYYY-MM-DD. */
export function readDate(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const m = v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return undefined;
  const iso = m[0];
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? undefined : iso;
}

/** A number, or one written as text by the rules typed figures follow: "7,5" is 7.5, and "10,000" can't be read. */
export function readNumber(v: unknown): number | undefined {
  const n = typeof v === "string" ? parseFigure(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
}

/** The figures written as text that `readNumber` can't read, by field, so the review can show them and ask. */
export function unreadFigures(p: Record<string, unknown>, keys: readonly string[]): { _unread?: Record<string, string> } {
  const unread = keys.flatMap((k) => {
    const v = p[k];
    return typeof v === "string" && v.trim() && readNumber(v) === undefined ? [[k, v.trim().slice(0, 40)]] : [];
  });
  return unread.length ? { _unread: Object.fromEntries(unread) } : {};
}
