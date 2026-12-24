/**
 * What the short task sheet says and shows, shared by web and iOS: which
 * options are in view without opening "More options", the "When" row's words,
 * and the note under a guess. Pure.
 */

import { formatDate, formatDateShort } from "../dateUtils";
import { addDays } from "./summary";
import type { DraftSchedule, TaskDraft } from "./types";

/** The rows behind "More options". `more` is note, reminder, streak, buffer and merge; `hold` is "Just hold this time". */
export type SheetOption = "goal" | "category" | "details" | "steps" | "more" | "hold";

/** The options that hold something the person set: these show without opening More options. A guess is named in its note instead. */
export function optionsWithValue(d: TaskDraft, ctx: { merged?: boolean } = {}): Set<SheetOption> {
  const set = new Set<SheetOption>();
  const held = d.taskType === "commitment";
  if (held) set.add("hold");
  if (!held && (d.goalId || d.planId || d.routineId) && !d.guessed.has("plan")) set.add("goal");
  if (d.categoryId && !d.guessed.has("category")) set.add("category");
  if (!held && Object.values(d.details).some((v) => v?.trim())) set.add("details");
  const steps = d.subtasks.filter((s) => s.title.trim()).length;
  if (!held && steps > 0 && !d.guessed.has("list")) set.add("steps");
  if (d.note.trim() || d.reminderLead !== undefined || ctx.merged || (!held && (d.streak || (d.stepBuffer && steps > 1)))) set.add("more");
  return set;
}

/** "Jan 22", with its year once that is more than a year of `fromISO` away. */
export function dayLabel(iso: string, fromISO: string): string {
  const [y, rest] = [Number(fromISO.slice(0, 4)), fromISO.slice(4)];
  return iso < `${y + 1}${rest}` && iso > `${y - 1}${rest}` ? formatDateShort(iso) : withYear(iso);
}
const withYear = (iso: string) => formatDate(iso, { month: "short", day: "numeric", year: "numeric" });

// ── When ────────────────────────────────────────────────────────────────────

export const whenHeading = (s: DraftSchedule) => (s.mode === "once" ? "When" : "Starts");

export function dayChoice(s: DraftSchedule, todayISO: string): "today" | "tomorrow" | "other" {
  if (s.dateISO === todayISO) return "today";
  return s.dateISO === addDays(todayISO, 1) ? "tomorrow" : "other";
}

/** A repeat already going keeps its start out of reach of one tap: moving it would drop the days before. It's on the full page. */
export function showsDayChoice(s: DraftSchedule, todayISO: string): boolean {
  if (s.mode === "once") return true;
  // Loaded with no stored start: the date is only where the form opened.
  const running = s.loadedDateISO !== undefined && !s.hadActiveFrom;
  return s.mode !== "custom" && !running && s.dateISO >= todayISO;
}

/** "Until Dec 20", "10 times", or null for a repeat with no end. */
export function repeatEndNote(s: DraftSchedule): string | null {
  if (s.mode === "once") return null;
  if (s.mode === "repeat" && s.end.kind === "after") return `${s.end.count} ${s.end.count === 1 ? "time" : "times"}`;
  const until = s.mode === "repeat" ? (s.end.kind === "on" ? s.end.dateISO : undefined) : s.untilISO;
  if (until === undefined) return null;
  return until ? `Until ${formatDateShort(until)}` : "Ended";
}

export function pastEndText(past: { name: string; endISO: string; lastISO: string }): { message: string; action: string } {
  const day = past.endISO.slice(0, 4) === past.lastISO.slice(0, 4) ? formatDateShort : withYear;
  return {
    message: `This is after ${past.name} ends on ${day(past.endISO)}.`,
    action: `Move the end to ${day(past.lastISO)}`,
  };
}

/** A task with no end of its own, in something that ends: "Stops when Get fit ends on Jan 22." */
export const stopsText = (name: string, endISO: string) => `Stops when ${name} ends on ${formatDateShort(endISO)}.`;

// ── Guesses ─────────────────────────────────────────────────────────────────

/** Names what a guess filled in, so nothing is filed out of sight. */
export function guessNote(d: TaskDraft, guess: { source: string; title?: string; place?: string; category?: string }): string | null {
  const g = d.guessed;
  if (!["plan", "category", "time", "days", "list"].some((f) => g.has(f as never))) return null;
  const filled = [g.has("plan") && guess.place, g.has("category") && guess.category].filter(Boolean).join(", ");
  const from = guess.source === "match" ? `Same as your ${guess.title ?? ""} task` : "Suggested from a similar task";
  return filled ? `${from}: ${filled}.` : `${from}.`;
}
