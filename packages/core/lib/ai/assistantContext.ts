/**
 * What the Assistant's on-device model can learn about the person, and how a
 * long conversation is squeezed back into the model's small context window.
 *
 * `buildAssistantSnapshot` turns the schedule into a few plain lines, and
 * `scheduleBrief` writes them into the model's instructions. They used to be
 * tools the model called; it kept calling them (20+ times for one message)
 * and often never answered, so it now has the facts from the start. `bestPartOfDay` lets the app pre-pick the time of day the
 * person actually follows through in. `summarizeConvo` writes the confirmed
 * state of a conversation as a short brief, for reopening a session after
 * the context fills up or the app restarts.
 *
 * Pure and React-free.
 */

import { DAYS, type DayKey } from "../scheduleConstants";
import type { Schedule, Task } from "../scheduleTypes";
import { addDaysToISO, localISODate } from "../dateUtils";
import { findAvailableSlots } from "../availableSlots";
import { computeTaskStats } from "../intelligence/taskStats";
import { parseTimeToMinutes } from "../timeUtils";
import { isPlanTask, standaloneRoutines } from "../planTasks";
import { listedPlans } from "../goalTarget";
import { formatMinutes } from "../categoryAnalysis";
import type { PartOfDay } from "./assistantBuild";

export interface AssistantSnapshot {
  /** Per part of day, one line: "Mon 2h, Tue 45m, Wed none, …". */
  freeTime: Record<PartOfDay, string>;
  /** Active goals, plans and routines, one per line. */
  plans: string;
  /** Per category title, one line on how reliably it gets done. */
  records: Record<string, string>;
}

export const PART_WINDOWS: Record<PartOfDay, [number, number]> = {
  morning: [6 * 60, 11 * 60],
  midday: [11 * 60, 15 * 60],
  evening: [17 * 60, 21 * 60 + 30],
};

const SHORT: Record<DayKey, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };

/** The next date (today included) that falls on `day`. */
export function nextDateOn(day: DayKey, fromISO: string): string {
  const from = (new Date(`${fromISO}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDaysToISO(fromISO, (DAYS.indexOf(day) - from + 7) % 7);
}

type SnapshotSchedule = Pick<Schedule, "activities" | "preferences" | "plans" | "goals" | "categories"> & Partial<Schedule>;

/** Free minutes inside one part of the day on the next `day`. */
export function freeMinutesIn(schedule: SnapshotSchedule, day: DayKey, part: PartOfDay, fromISO: string): number {
  const [ws, we] = PART_WINDOWS[part];
  const gaps = findAvailableSlots(schedule.activities[day] ?? [], nextDateOn(day, fromISO), schedule.preferences, { minDurationMinutes: 10 });
  return gaps.reduce((sum, g) => sum + Math.max(0, Math.min(g.endMinutes, we) - Math.max(g.startMinutes, ws)), 0);
}

function sessionsPerWeekOf(schedule: SnapshotSchedule, mine: (task: Task) => boolean): string {
  let n = 0;
  for (const day of DAYS) n += (schedule.activities[day] ?? []).filter(mine).length;
  return `${n} session${n === 1 ? "" : "s"} a week`;
}

export function buildAssistantSnapshot(schedule: SnapshotSchedule, now: Date = new Date()): AssistantSnapshot {
  const today = localISODate(now);

  const freeTime = {} as Record<PartOfDay, string>;
  for (const part of Object.keys(PART_WINDOWS) as PartOfDay[]) {
    freeTime[part] = DAYS.map((d) => {
      const m = freeMinutesIn(schedule, d, part, today);
      return `${SHORT[d]} ${m >= 10 ? formatMinutes(m) : "none"}`;
    }).join(", ");
  }

  const lines: string[] = [];
  for (const g of schedule.goals ?? []) {
    if (g.status !== "active") continue;
    lines.push(`Goal: ${g.title}${g.targetDate ? `, by ${g.targetDate}` : ""}`);
  }
  const plans = listedPlans(schedule.plans).filter((p) => !p.endDate || p.endDate >= today);
  for (const p of plans) {
    const weeksLeft = p.endDate ? Math.max(0, Math.ceil((Date.parse(`${p.endDate}T12:00:00`) - Date.parse(`${today}T12:00:00`)) / (7 * 86_400_000))) : null;
    lines.push(`Plan: ${p.title}${weeksLeft !== null ? `, ${weeksLeft} weeks left` : ""}, ${sessionsPerWeekOf(schedule, (t) => isPlanTask(t, p.id))}`);
  }
  // What they already do without a plan named above, an old ongoing plan included, so it isn't suggested again.
  for (const r of standaloneRoutines(schedule, today, plans)) {
    lines.push(`Routine: ${r.title}, ${sessionsPerWeekOf(schedule, (t) => t.routineId === r.id && !(t.activeUntil && t.activeUntil < today))}`);
  }

  // How reliably each category gets done, over the last four weeks.
  const records: Record<string, string> = {};
  const stats = schedule.setLogs ? computeTaskStats(schedule as Schedule, now, { lookbackDays: 28 }) : [];
  for (const c of schedule.categories) {
    const mine = stats.filter((s) => s.task.categoryId === c.id);
    const resolved = mine.reduce((n, s) => n + s.resolved, 0);
    if (!mine.length || !resolved) continue;
    const done = mine.reduce((n, s) => n + s.completed, 0);
    const planned = mine.reduce((n, s) => n + s.days.length, 0);
    const best = Math.max(...mine.map((s) => s.currentRun));
    records[c.title] =
      `planned ${planned} sessions a week; did ${done} of ${resolved} in the last 4 weeks (${Math.round((done / resolved) * 100)}%), about ${Math.round((done / 4) * 10) / 10} a week` +
      (best >= 2 ? `; current streak ${best}` : "");
  }

  return { freeTime, plans: lines.join("\n") || "No active goals or plans.", records };
}

/**
 * The part of the day the person follows through in most, from their last
 * four weeks; null when there is too little history to say.
 */
export function bestPartOfDay(schedule: Schedule, now: Date = new Date()): PartOfDay | null {
  const tally: Record<PartOfDay, { done: number; resolved: number }> = {
    morning: { done: 0, resolved: 0 },
    midday: { done: 0, resolved: 0 },
    evening: { done: 0, resolved: 0 },
  };
  for (const s of computeTaskStats(schedule, now, { lookbackDays: 28 })) {
    const start = parseTimeToMinutes(s.task.startTime);
    if (start === null || s.task.allDay) continue;
    const part = (Object.keys(PART_WINDOWS) as PartOfDay[]).find((p) => start >= PART_WINDOWS[p][0] - 60 && start < PART_WINDOWS[p][1]);
    if (!part) continue;
    tally[part].done += s.completed;
    tally[part].resolved += s.resolved;
  }
  let best: PartOfDay | null = null;
  let bestRate = -1;
  for (const p of Object.keys(tally) as PartOfDay[]) {
    const { done, resolved } = tally[p];
    if (resolved < 6) continue;
    const rate = done / resolved;
    if (rate > bestRate) {
      best = p;
      bestRate = rate;
    }
  }
  return best;
}

// ── Memory ───────────────────────────────────────────────────────────────────

export interface ConvoMemory {
  request?: string;
  /** What the person told the intake questions, as "question: answer". */
  profile?: string[];
  goal?: { goalTitle: string; planTitle: string; weeks: number };
  prefs?: { daysPerWeek: number; partOfDay: PartOfDay };
  milestones?: { title: string; week: number }[];
  stage: string;
}

/** A short brief of what's settled so far, for a fresh model session. Kept under ~120 words. */
export function summarizeConvo(m: ConvoMemory): string {
  const out: string[] = ["Conversation so far (already agreed with the person):"];
  if (m.request) out.push(`- They want: ${m.request}`);
  for (const p of (m.profile ?? []).slice(0, 4)) out.push(`- ${p}`);
  if (m.goal) out.push(`- Goal: ${m.goal.goalTitle}. Plan: ${m.goal.planTitle}, ${m.goal.weeks} weeks.`);
  if (m.prefs) out.push(`- ${m.prefs.daysPerWeek} days a week, ${m.prefs.partOfDay}.`);
  if (m.milestones?.length) out.push(`- Milestones: ${m.milestones.map((x) => `${x.title} (wk ${x.week})`).join("; ")}`);
  out.push(`- Now working on: ${m.stage}.`);
  return out.join("\n");
}

/** Plans and goals past this many would crowd the model's 4K-token context. */
const BRIEF_PLAN_LINES = 10;

/** The snapshot as plain lines for the model's instructions. */
export function scheduleBrief(s: AssistantSnapshot): string {
  const records = Object.entries(s.records);
  return [
    "Their schedule right now:",
    `Free in the morning: ${s.freeTime.morning}`,
    `Free in the middle of the day: ${s.freeTime.midday}`,
    `Free in the evening: ${s.freeTime.evening}`,
    "Goals, plans and routines they already have:",
    s.plans.split("\n").slice(0, BRIEF_PLAN_LINES).join("\n"),
    "How reliably they do planned sessions:",
    records.length ? records.slice(0, 8).map(([title, line]) => `${title}: ${line}`).join("\n") : "No history yet.",
  ].join("\n");
}
