/**
 * Checks for what Apple's on-device model hands back, before anyone sees it.
 *
 * The phone's model (Foundation Models, ~3B parameters) returns typed
 * structures through guided generation, so the shape is right — but the values
 * are a small model's guesses. These checks keep only what makes sense for the
 * user's own data: their categories, sane set and rep counts, real times. What
 * fails is dropped, never "fixed" into something the user didn't ask for, and
 * nothing here is applied: the UI shows the result for the user to confirm.
 *
 * Pure and React-free.
 */

import { DAYS, type DayKey } from "../scheduleConstants";
import { addDaysToISO } from "../dateUtils";
import type { AnalysisKind } from "../categoryAnalysis";

// ── Suggested steps ──────────────────────────────────────────────────────────

/** One step as the model returns it. Every field may be missing or nonsense. */
export interface RawStep {
  title?: unknown;
  sets?: unknown;
  reps?: unknown;
  weightKg?: unknown;
  minutes?: unknown;
}

export interface StepDraft {
  title: string;
  sets?: number;
  reps?: number;
  /** Kilograms. */
  weight?: number;
  minutes?: number;
}

export const STEP_LIMITS = {
  min: 2,
  max: 8,
  titleMax: 60,
  sets: [1, 10],
  reps: [1, 50],
  weightKg: [1, 400],
  minutes: [1, 240],
} as const;

function wholeIn(v: unknown, [lo, hi]: readonly [number, number]): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  const r = Math.round(n);
  return r >= lo && r <= hi ? r : undefined;
}

function weightIn(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  // Plates come in 0.5 kg steps; anything finer is the model's noise.
  const r = Math.round(n * 2) / 2;
  return r >= STEP_LIMITS.weightKg[0] && r <= STEP_LIMITS.weightKg[1] ? r : undefined;
}

function cleanTitle(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.。]+$/, "")
    .slice(0, max)
    .trim();
}

/**
 * Keep the steps worth showing. Strength steps may carry sets, reps and a
 * weight; other kinds only a time. Steps the task already has are dropped.
 * Returns [] when fewer than two good steps are left — one step is not a
 * breakdown, and the UI then says so instead of showing a lone suggestion.
 */
export function checkSteps(raw: unknown, opts: { kind: AnalysisKind; existing?: string[] }): StepDraft[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set((opts.existing ?? []).map((t) => t.trim().toLowerCase()));
  const out: StepDraft[] = [];
  for (const item of raw as RawStep[]) {
    if (!item || typeof item !== "object") continue;
    const title = cleanTitle(item.title, STEP_LIMITS.titleMax);
    const key = title.toLowerCase();
    if (!title || seen.has(key)) continue;
    seen.add(key);
    const step: StepDraft = { title };
    if (opts.kind === "strength") {
      const sets = wholeIn(item.sets, STEP_LIMITS.sets);
      const reps = wholeIn(item.reps, STEP_LIMITS.reps);
      const weight = weightIn(item.weightKg);
      if (sets !== undefined) step.sets = sets;
      if (reps !== undefined) step.reps = reps;
      if (weight !== undefined) step.weight = weight;
    } else {
      const minutes = wholeIn(item.minutes, STEP_LIMITS.minutes);
      if (minutes !== undefined) step.minutes = minutes;
    }
    out.push(step);
    if (out.length === STEP_LIMITS.max) break;
  }
  return out.length >= STEP_LIMITS.min ? out : [];
}

/** What the phone's model is told about the task it breaks down. */
export function buildStepsRequest(input: {
  title: string;
  categoryTitle?: string;
  kind: AnalysisKind;
  durationMinutes?: number;
  existing?: string[];
}): string {
  const lines = [`Task: ${input.title.trim()}`];
  if (input.categoryTitle) lines.push(`Category: ${input.categoryTitle}`);
  lines.push(
    input.kind === "strength"
      ? "Type: weight training. Each step is one exercise with sets, reps and a starting weight in kg."
      : input.kind === "cardio"
        ? "Type: cardio. Each step is one part of the session (warm-up, main effort, cool-down) with minutes."
        : "Type: general. Each step is one concrete action, with minutes if it takes a set time.",
  );
  if (input.durationMinutes) lines.push(`Time available: ${input.durationMinutes} minutes in total`);
  if (input.existing?.length) lines.push(`Already listed (do not repeat): ${input.existing.join("; ")}`);
  return lines.join("\n");
}

export const STEPS_INSTRUCTIONS =
  "You break one task from a personal schedule into 3-6 concrete steps, in the order they are done. " +
  "Titles are short (2-6 words), plain, and start with a verb or an exercise name. " +
  "Fit the steps into the time available. Use realistic beginner-to-intermediate figures. No explanations.";

// ── Quick add ────────────────────────────────────────────────────────────────

/** A task draft as the model returns it. */
export interface RawTaskDraft {
  title?: unknown;
  weekday?: unknown;
  dateOffsetDays?: unknown;
  startTime?: unknown;
  durationMinutes?: unknown;
  categoryId?: unknown;
}

export interface TaskDraft {
  title: string;
  /** The day it lands on, when the text named one. */
  dateISO?: string;
  day?: DayKey;
  /** "HH:MM", 24-hour. */
  startTime?: string;
  durationMinutes?: number;
  categoryId?: string;
}

export const DRAFT_LIMITS = { titleMax: 80, minutes: [5, 480], offsetDays: [0, 13] } as const;

function dayOf(iso: string): DayKey {
  // DAYS starts on Monday; getUTCDay() starts on Sunday.
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay();
  return DAYS[(d + 6) % 7];
}

function cleanTime(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const m = v.trim().match(/^(\d{1,2})[:.](\d{2})$/);
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return undefined;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

function weekdayFrom(v: unknown): DayKey | undefined {
  if (typeof v !== "string") return undefined;
  const w = v.trim().toLowerCase();
  if (!w) return undefined;
  return DAYS.find((d) => d === w || (w.length >= 3 && d.startsWith(w)));
}

/**
 * Keep a draft only if it has a title; every other field is kept only when it
 * is valid and, for the category, one of the user's own. An explicit offset
 * ("tomorrow") wins over a weekday; a weekday alone means its next occurrence
 * (today counts).
 */
export function checkTaskDraft(raw: unknown, ctx: { todayISO: string; categoryIds: string[] }): TaskDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as RawTaskDraft;
  const title = cleanTitle(r.title, DRAFT_LIMITS.titleMax);
  if (!title) return null;
  const draft: TaskDraft = { title: title.charAt(0).toUpperCase() + title.slice(1) };

  const offset = wholeIn(r.dateOffsetDays, DRAFT_LIMITS.offsetDays);
  const weekday = weekdayFrom(r.weekday);
  if (offset !== undefined && !(offset === 0 && weekday && weekday !== dayOf(ctx.todayISO))) {
    draft.dateISO = addDaysToISO(ctx.todayISO, offset);
  } else if (weekday) {
    const todayIdx = DAYS.indexOf(dayOf(ctx.todayISO));
    draft.dateISO = addDaysToISO(ctx.todayISO, (DAYS.indexOf(weekday) - todayIdx + 7) % 7);
  }
  if (draft.dateISO) draft.day = dayOf(draft.dateISO);

  const time = cleanTime(r.startTime);
  if (time) draft.startTime = time;
  const minutes = wholeIn(r.durationMinutes, DRAFT_LIMITS.minutes);
  if (minutes !== undefined) draft.durationMinutes = minutes;
  if (typeof r.categoryId === "string" && ctx.categoryIds.includes(r.categoryId)) draft.categoryId = r.categoryId;
  return draft;
}

/** What the model is told so it can only pick days and categories that exist. */
export function buildTaskDraftContext(todayISO: string, categories: { id: string; title: string }[]): string {
  const today = dayOf(todayISO);
  return [
    `Today is ${today} ${todayISO}.`,
    `Categories (use the id, or leave it empty if none fits): ${categories.map((c) => `${c.id} = ${c.title}`).join("; ")}`,
  ].join("\n");
}

export const TASK_DRAFT_INSTRUCTIONS =
  "You turn one short sentence into a task for a personal schedule. " +
  "Title: the activity in 2-6 words, without the day or time. " +
  "dateOffsetDays: 0 for today, 1 for tomorrow, and so on; leave it out if no day is said. " +
  "weekday: only if a weekday is named. startTime: 24-hour HH:MM, only if a time is said. " +
  "durationMinutes: only if a length is said. categoryId: one id from the list, only if it clearly fits.";
