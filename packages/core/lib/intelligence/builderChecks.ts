/**
 * Intelligence while building — a second pair of eyes on goals, milestones and
 * tasks as they're written, before they become a plan that quietly fails.
 *
 * Two kinds of check, both instant and model-free (so they work on iPhone,
 * where no language model may run):
 *
 *  - **Text checks** — light NLP over what was typed: vague verbs ("get
 *    better at…"), nothing measurable, two goals glued together with "and",
 *    a missing or impossible deadline, a near-duplicate of something that
 *    already exists.
 *  - **Evidence checks** — the user's own record, from the pattern engine:
 *    "you finish 24% of what you schedule late at night", "your 90-minute
 *    sessions get done a third as often as shorter ones", "this takes the
 *    week past anything you've completed".
 *
 * Hints are advisory and never block saving. At most a couple are shown at a
 * time (`MAX_HINTS`), most useful first — a form that lectures stops being read.
 *
 * Pure and React-free.
 */

import type { DayKey, Milestone, Schedule } from "../scheduleTypes";
import { concernAdvice, goalConcern, weeksBetween, type GoalFigures } from "../ai/assistantSafety";
import { DAY_FULL_LABELS } from "../scheduleConstants";
import { localISODate } from "../dateUtils";
import { formatDisplayTime, inputToDisplayTime, minutesToInputTime, parseTimeToMinutes } from "../timeUtils";
import { detectMeasurableGoal } from "../milestoneIntelligence";
import { bandForMinutes, computeSlotReliability, suggestBetterBand, type SlotReliability } from "../slotReliability";
import { computeCapacityModel, plannedWeeklyMinutes, UNREALISTIC_RATIO, type CapacityModel } from "../capacityModel";
import { computeTaskStats, taskDurationMinutes, type TaskExecutionStats } from "./taskStats";
import { bandPhrase, findRetimeTarget, formatDuration, pct } from "./patterns";
import { getSlots } from "../taskMutations";
import { isTaskScheduledOn, resolveOccurrence } from "../taskOccurrence";
import { addDaysToISO } from "../dateUtils";
import { toScheduleDayMinutes } from "../timeUtils";
import { resolveWakingWindow } from "../timeline/sleepWindow";
import type { Task } from "../scheduleTypes";

export const MAX_HINTS = 2;

export interface BuilderHint {
  id: string;
  /** warn = likely to cause trouble; tip = would make it better. */
  tone: "warn" | "tip";
  message: string;
  /** Optional one-tap fix. Times are HTML input values ("07:30"). */
  action?: { kind: "set_time"; label: string; startTime: string; endTime: string };
}

// ── Text helpers ─────────────────────────────────────────────────────────────

const STOPWORDS = new Set(["a", "an", "the", "my", "to", "for", "of", "and", "in", "on", "at", "with", "every", "each", "daily"]);

/** Lowercased content words — enough to notice "Morning run" ≈ "Run (morning)". */
export function titleTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

/** Jaccard overlap of content words, 0–1. */
export function titleSimilarity(a: string, b: string): number {
  const ta = new Set(titleTokens(a));
  const tb = new Set(titleTokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

export const DUPLICATE_SIMILARITY = 0.75;

/** Phrases that describe an effort rather than a result. */
const VAGUE = /\b(get better at|get better|improve|be (?:more|less|better)|work on|try to|focus on|learn about|get into|get (?:fit|healthy|organi[sz]ed)|build (?:a |the )?(?:\w+ )?habit|stay (?:on top|consistent))\b/i;

/** Verbs that start a second outcome in "Lose 5kg and learn Spanish". */
const OUTCOME_VERBS = /^(lose|gain|learn|run|read|write|build|launch|ship|start|finish|save|earn|get|pass|complete|publish|hire|grow|cut|quit|reach|land|apply|study|practice|practise|train|master)\b/i;

export function findVaguePhrase(text: string): string | null {
  return VAGUE.exec(text)?.[0] ?? null;
}

export function isMeasurable(text: string): boolean {
  return detectMeasurableGoal(text) !== null || /\d/.test(text);
}

/** "Lose 5kg and learn Spanish" → true; "Read and summarise 10 papers" → false. */
export function looksCompound(title: string): boolean {
  const parts = title.split(/\s+(?:and|&|\+)\s+/i);
  if (parts.length < 2) return false;
  return parts.slice(1).some((part, i) => {
    const before = parts[i].trim().split(/\s+/);
    return before.length >= 2 && OUTCOME_VERBS.test(part.trim());
  });
}

// ── Goals ────────────────────────────────────────────────────────────────────

export interface GoalDraft {
  title: string;
  description?: string;
  startDate?: string;
  targetDate?: string;
  /** A finish line is chosen in the form, so the wording needn't hold one. */
  hasFinishLine?: boolean;
  /** Where that finish line starts and ends (finishFigures in goalForm.ts). */
  figures?: GoalFigures & { sinceISO?: string };
}

/** The Assistant's safety check, on the goal's words, figures and dates together. */
function unsafeGoal(draft: GoalDraft, todayISO: string): BuilderHint[] {
  const { title, startDate, targetDate, figures } = draft;
  const weeksFrom = (fromISO: string) => (targetDate && targetDate > fromISO ? weeksBetween(fromISO, targetDate) : null);
  const concern = goalConcern(title, weeksFrom(startDate || todayISO)) ?? (figures ? goalConcern(title, weeksFrom(figures.sinceISO ?? (startDate || todayISO)), figures) : null);
  return concern ? [{ id: "goal-unsafe", tone: "warn", message: concernAdvice(concern) }] : [];
}

export function reviewGoalDraft(draft: GoalDraft, now: Date = new Date()): BuilderHint[] {
  const title = draft.title.trim();
  const todayISO = localISODate(now);
  const hints = unsafeGoal(draft, todayISO);
  if (title.length < 4) return hints;
  const text = `${title} ${draft.description ?? ""}`;

  if (draft.targetDate && draft.startDate && draft.targetDate < draft.startDate) {
    hints.push({ id: "goal-dates", tone: "warn", message: "The target date is before the start date." });
  } else if (draft.targetDate && draft.targetDate < todayISO) {
    hints.push({ id: "goal-past", tone: "warn", message: "That target date has already passed." });
  }

  if (looksCompound(title)) {
    hints.push({
      id: "goal-compound",
      tone: "tip",
      message: "This reads like two goals. Split them so each gets its own milestones and its own progress.",
    });
  }

  const checkable = !!draft.hasFinishLine || isMeasurable(text);
  const vague = findVaguePhrase(text);
  if (vague && !checkable) {
    hints.push({
      id: "goal-vague",
      tone: "tip",
      message: `"${vague}" has no finish line. Name the result that would prove it — "Run 5K in under 30 min" beats "get fitter".`,
    });
  } else if (!checkable) {
    hints.push({
      id: "goal-measure",
      tone: "tip",
      message: "Add something you can check — a number, a score, a date it ships. It's what milestones and tracking will measure.",
    });
  }

  if (!draft.targetDate) {
    hints.push({
      id: "goal-deadline",
      tone: "tip",
      message: "Add a target date. A deadline is what lets PlanR pace the milestones and flag slippage early.",
    });
  }

  return hints.slice(0, MAX_HINTS);
}

// ── Milestones ───────────────────────────────────────────────────────────────

export interface MilestoneDraft {
  title: string;
  description?: string;
  startDate: string;
  plannedDurationDays: number;
  plannedEndDate: string;
}

export const MILESTONE_MIN_DAYS = 3;
export const MILESTONE_MAX_DAYS = 90;

export function reviewMilestoneDraft(
  draft: MilestoneDraft,
  siblings: readonly Pick<Milestone, "id" | "title">[],
  options: { mode: "create" | "edit"; editingId?: string; now?: Date },
): BuilderHint[] {
  const title = draft.title.trim();
  if (title.length < 3) return [];
  const todayISO = localISODate(options.now ?? new Date());
  const text = `${title} ${draft.description ?? ""}`;
  const hints: BuilderHint[] = [];

  const duplicate = siblings.find(
    (m) => m.id !== options.editingId && titleSimilarity(m.title, title) >= DUPLICATE_SIMILARITY,
  );
  if (duplicate) {
    hints.push({ id: "ms-duplicate", tone: "warn", message: `This plan already has "${duplicate.title}".` });
  }

  if (options.mode === "create" && draft.plannedEndDate && draft.plannedEndDate < todayISO) {
    hints.push({ id: "ms-past", tone: "warn", message: "With these dates the milestone would already be over." });
  }

  const vague = findVaguePhrase(text);
  if (vague && !isMeasurable(text)) {
    hints.push({
      id: "ms-vague",
      tone: "tip",
      message: `Make the finish line checkable — "Run 5K without stopping" rather than "${vague}".`,
    });
  }

  if (draft.plannedDurationDays > 0 && draft.plannedDurationDays < MILESTONE_MIN_DAYS) {
    hints.push({
      id: "ms-short",
      tone: "tip",
      message: `Under ${MILESTONE_MIN_DAYS} days is closer to a task than a milestone — one missed session and it's gone.`,
    });
  } else if (draft.plannedDurationDays > MILESTONE_MAX_DAYS) {
    hints.push({
      id: "ms-long",
      tone: "tip",
      message: "That's a long stretch with no checkpoint. Splitting it gives you a win to aim for every few weeks.",
    });
  }

  return hints.slice(0, MAX_HINTS);
}

// ── Tasks ────────────────────────────────────────────────────────────────────

/** Everything the task check reads from the schedule, computed once per open. */
export interface TaskReviewContext {
  schedule: Schedule;
  reliability: SlotReliability;
  capacity: CapacityModel;
  plannedMinutes: number;
  taskStats: TaskExecutionStats[];
  todayISO: string;
}

export function buildTaskReviewContext(schedule: Schedule, now: Date = new Date()): TaskReviewContext {
  return {
    schedule,
    reliability: computeSlotReliability(schedule, now),
    capacity: computeCapacityModel(schedule, now),
    plannedMinutes: plannedWeeklyMinutes(schedule, now),
    taskStats: computeTaskStats(schedule, now),
    todayISO: localISODate(now),
  };
}

export interface TaskDraft {
  title: string;
  taskType?: "task" | "session" | "commitment";
  days: DayKey[];
  /** HTML input values ("07:30"); one block. */
  startTime: string;
  endTime: string;
  /** The task being edited, if any. */
  taskId?: string;
  /** A one-off's date. Set, only the date-free checks run (clash, duplicate). */
  dateISO?: string;
}

/** Sessions this long or longer are compared against shorter ones. */
export const LONG_SESSION_MINUTES = 90;
const LONG_MIN_SAMPLES = 8;
const LONG_GAP = 0.25;

function inputMinutes(value: string): number | null {
  return parseTimeToMinutes(value);
}

function draftDuration(draft: TaskDraft): number {
  const start = inputMinutes(draft.startTime);
  const end = inputMinutes(draft.endTime);
  if (start === null || end === null) return 0;
  return end >= start ? end - start : end + 24 * 60 - start;
}


// ── Clashes ──────────────────────────────────────────────────────────────────

/** How many weeks ahead a recurring draft looks for a clash on its weekdays. */
const CLASH_WEEKS = 4;
const DAY = 24 * 60;

const DAY_INDEX: Record<DayKey, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

/** The next `count` dates (from `fromISO`, inclusive) that fall on `day`. */
function upcomingDates(day: DayKey, fromISO: string, count: number): string[] {
  let cursor = fromISO;
  for (let i = 0; i < 7 && new Date(`${cursor}T00:00:00`).getDay() !== DAY_INDEX[day]; i++) cursor = addDaysToISO(cursor, 1);
  return Array.from({ length: count }, (_, i) => addDaysToISO(cursor, i * 7));
}

/** A slot as schedule-day minutes, an end past midnight carried into the next day. */
function slotSpan(startTime: string, endTime: string): { start: number; end: number } | null {
  const rawStart = parseTimeToMinutes(startTime);
  const rawEnd = parseTimeToMinutes(endTime);
  if (rawStart === null || rawEnd === null) return null;
  const start = toScheduleDayMinutes(rawStart);
  let end = toScheduleDayMinutes(rawEnd);
  if (end <= start) end += DAY;
  return { start, end };
}

interface Clash { task: Task; day: DayKey; start: number; end: number }

/**
 * The other tasks this draft would sit on top of, on the days it runs. A task
 * merged with the one being edited ("Occurs with") is meant to overlap and is
 * left out, as is anything that no longer runs (ended, or a past one-off).
 */
export function findDraftClashes(draft: TaskDraft, schedule: Schedule, todayISO: string): Clash[] {
  const start = parseTimeToMinutes(draft.startTime);
  if (start === null) return [];
  const span = slotSpan(draft.startTime, draft.endTime);
  if (!span) return [];
  const editing = draft.taskId
    ? draft.days.flatMap((d) => schedule.activities[d] ?? []).find((t) => t.id === draft.taskId)
    : undefined;
  const clashes: Clash[] = [];
  for (const day of draft.days) {
    const dates = draft.dateISO ? [draft.dateISO] : upcomingDates(day, todayISO, CLASH_WEEKS);
    for (const other of schedule.activities[day] ?? []) {
      if (other.id === draft.taskId || other.allDay) continue;
      if (editing?.mergeGroupId && other.mergeGroupId === editing.mergeGroupId) continue;
      if (!dates.some((d) => isTaskScheduledOn(other, d, true, schedule.preferences?.startDate))) continue;
      // On a known date, that date's own times (a moved occurrence) count.
      for (const slot of getSlots(draft.dateISO ? resolveOccurrence(other, draft.dateISO) : other)) {
        const o = slotSpan(slot.startTime, slot.endTime);
        if (o && o.start < span.end && span.start < o.end) clashes.push({ task: other, day, ...o });
      }
    }
  }
  return clashes;
}

/**
 * The earliest start, from the draft's own time onward, at which it fits clear
 * of every task on every day it runs — before the waking day ends. Null when
 * the rest of the day has no gap that long.
 */
function nextFreeStart(draft: TaskDraft, schedule: Schedule, todayISO: string, duration: number): number | null {
  const span = slotSpan(draft.startTime, draft.endTime);
  if (!span) return null;
  const dayEnd = resolveWakingWindow(schedule.preferences?.dayStartTime, schedule.preferences?.sleepHours).endMinutes;
  const busy: Array<{ start: number; end: number }> = [];
  for (const day of draft.days) {
    const dates = draft.dateISO ? [draft.dateISO] : upcomingDates(day, todayISO, CLASH_WEEKS);
    for (const other of schedule.activities[day] ?? []) {
      if (other.id === draft.taskId || other.allDay) continue;
      if (!dates.some((d) => isTaskScheduledOn(other, d, true, schedule.preferences?.startDate))) continue;
      for (const slot of getSlots(draft.dateISO ? resolveOccurrence(other, draft.dateISO) : other)) {
        const o = slotSpan(slot.startTime, slot.endTime);
        if (o) busy.push(o);
      }
    }
  }
  const candidates = [span.start, ...busy.map((b) => b.end)].filter((c) => c >= span.start).sort((a, b) => a - b);
  for (const c of candidates) {
    if (c + duration > Math.max(dayEnd, span.start + duration)) break;
    if (!busy.some((b) => b.start < c + duration && c < b.end)) return c;
  }
  return null;
}

function clashHint(draft: TaskDraft, schedule: Schedule, todayISO: string, duration: number): BuilderHint | null {
  const clashes = findDraftClashes(draft, schedule, todayISO);
  if (clashes.length === 0) return null;
  const first = clashes[0];
  const range = `${formatDisplayTime(minutesToInputTime(first.start % DAY))}–${formatDisplayTime(minutesToInputTime(first.end % DAY))}`;
  const days = [...new Set(clashes.filter((c) => c.task.id === first.task.id).map((c) => c.day))];
  const others = new Set(clashes.map((c) => c.task.id)).size - 1;
  const where = draft.dateISO ? "" : ` on ${days.map((d) => DAY_FULL_LABELS[d]).join(", ")}`;
  const more = others > 0 ? ` and ${others} more` : "";
  const free = nextFreeStart(draft, schedule, todayISO, duration);
  return {
    id: "task-overlap",
    tone: "warn",
    message: `Overlaps "${first.task.title}" (${range})${where}${more}.`,
    action: free !== null
      ? {
          kind: "set_time",
          label: `Move to ${formatDisplayTime(minutesToInputTime(free % DAY))}`,
          startTime: minutesToInputTime(free % DAY),
          endTime: minutesToInputTime((free + duration) % DAY),
        }
      : undefined,
  };
}

export function reviewTaskDraft(draft: TaskDraft, ctx: TaskReviewContext): BuilderHint[] {
  const hints: BuilderHint[] = [];
  const title = draft.title.trim();
  const tracked = draft.taskType !== "commitment";

  // Near-duplicate on a day it would share — new tasks only.
  if (!draft.taskId && title.length >= 3) {
    const twin = draft.days
      .flatMap((day) => ctx.schedule.activities[day] ?? [])
      .find((t) => titleSimilarity(t.title, title) >= DUPLICATE_SIMILARITY);
    if (twin) {
      const shared = draft.days.filter((d) => (ctx.schedule.activities[d] ?? []).some((t) => t.id === twin.id));
      hints.push({
        id: "task-duplicate",
        tone: "warn",
        message: `You already have "${twin.title}" on ${shared.map((d) => DAY_FULL_LABELS[d]).join(", ")}.`,
      });
    }
  }

  const start = inputMinutes(draft.startTime);
  const duration = draftDuration(draft);

  // A clash is the most concrete problem a draft can have, so it leads — and
  // it applies to every kind of block, held time included.
  if (start !== null && duration > 0 && draft.days.length > 0) {
    const clash = clashHint(draft, ctx.schedule, ctx.todayISO, duration);
    if (clash) hints.unshift(clash);
  }

  // A one-off is checked only for clashes and duplicates: the evidence checks
  // below read a weekly pattern it doesn't have.
  if (draft.dateISO || !tracked || start === null || duration <= 0 || draft.days.length === 0) return hints.slice(0, MAX_HINTS);

  // When this person actually finishes work — with a free better slot.
  const draftSlot = { startTime: inputToDisplayTime(draft.startTime) };
  const better = suggestBetterBand(ctx.reliability, draftSlot);
  if (better) {
    const target = findRetimeTarget(
      ctx.schedule,
      { taskId: draft.taskId ?? "__draft__", days: draft.days, durationMinutes: duration },
      better.to.band,
      ctx.taskStats,
      ctx.todayISO,
    );
    hints.push({
      id: "task-band",
      tone: "warn",
      message: `You finish ${pct(better.from.rate)} of what you schedule ${bandPhrase(better.from.band)}, ${pct(better.to.rate)} ${bandPhrase(better.to.band)}.`,
      action: target !== null && bandForMinutes(target) === better.to.band
        ? {
            kind: "set_time",
            label: `Move to ${formatDisplayTime(minutesToInputTime(target))}`,
            startTime: minutesToInputTime(target),
            endTime: minutesToInputTime(target + duration),
          }
        : undefined,
    });
  }

  // Long sessions, if this person's record says they're the ones that slip.
  if (duration >= LONG_SESSION_MINUTES) {
    const others = ctx.taskStats.filter((s) => s.taskId !== draft.taskId);
    const long = others.filter((s) => taskDurationMinutes(s.task) >= LONG_SESSION_MINUTES);
    const short = others.filter((s) => taskDurationMinutes(s.task) < LONG_SESSION_MINUTES);
    const rate = (list: TaskExecutionStats[]) => {
      const resolved = list.reduce((n, s) => n + s.resolved, 0);
      return resolved >= LONG_MIN_SAMPLES ? list.reduce((n, s) => n + s.completed, 0) / resolved : null;
    };
    const longRate = rate(long);
    const shortRate = rate(short);
    if (longRate !== null && shortRate !== null && shortRate - longRate >= LONG_GAP) {
      hints.push({
        id: "task-long",
        tone: "tip",
        message: `Your sessions of ${formatDuration(LONG_SESSION_MINUTES)} or more get done ${pct(longRate)} of the time; shorter ones ${pct(shortRate)}. A smaller block may stick better.`,
      });
    }
  }

  // Does this tip the week past anything this person sustains?
  const sustained = ctx.capacity.sustainedWeeklyMinutes;
  if (ctx.capacity.hasEnoughData && sustained && sustained > 0) {
    const existing = draft.taskId
      ? ctx.taskStats.find((s) => s.taskId === draft.taskId)
      : undefined;
    const existingWeekly = existing ? existing.durationMinutes * existing.days.length : 0;
    const added = duration * draft.days.length - existingWeekly;
    const after = ctx.plannedMinutes + added;
    if (added > 0 && after / sustained >= UNREALISTIC_RATIO) {
      const hours = (m: number) => `${Math.round((m / 60) * 10) / 10}h`;
      hints.push({
        id: "task-capacity",
        tone: "warn",
        message: `With this, the week asks for ${hours(after)}. You typically complete ${hours(sustained)}.`,
      });
    }
  }

  return hints.slice(0, MAX_HINTS);
}
