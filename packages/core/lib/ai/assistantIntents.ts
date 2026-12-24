/**
 * What the Assistant can do besides building a new plan:
 *  - today: what's on, in a couple of sentences;
 *  - catchUp: move missed sessions into free time this week;
 *  - adjustPlan: make a plan lighter or heavier, or move it to another part of the day;
 *  - progress: how things are going.
 *
 * The model routes a request to one of these and, for adjustPlan, drafts the
 * change per task. Everything else is the app: which tasks were missed, where
 * the free time is, what the new days and times become. Ids the model gives
 * back are kept only if they're the person's own. Nothing changes until the
 * person confirms a card.
 *
 * Pure and React-free.
 */

import { DAYS, type DayKey } from "../scheduleConstants";
import type { Schedule, Task } from "../scheduleTypes";
import { addDaysToISO, localISODate } from "../dateUtils";
import { findAvailableSlots } from "../availableSlots";
import { selectNeedsAttention } from "../needsAttention";
import { rescheduleMissedTaskOnce } from "../missedRecovery";
import { anytimeGoesFirst, selectTodayTasks } from "../todayTasks";
import { getSlots, updateTaskDays } from "../taskMutations";
import { taskDurationMinutes } from "../intelligence/taskStats";
import { parseTimeToMinutes } from "../timeUtils";
import { isPlanTask } from "../planTasks";
import { displayTime, firstFreeStart, spreadDays, type PartOfDay, type Taken } from "./assistantBuild";
import { PART_WINDOWS } from "./assistantContext";

export const INTENTS = ["newPlan", "today", "catchUp", "adjustPlan", "progress", "unclear"] as const;
/** "routine": they want one of their routines stopped or changed, which the Assistant can't do. */
export type IntentKind = (typeof INTENTS)[number] | "routine";

export interface Intent {
  kind: IntentKind;
  planId?: string;
}

export function checkIntent(raw: unknown, planIds: readonly string[], routineMeant = false): Intent {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // Never guess a new plan from something unreadable: ask instead.
  const kind = (r.kind === "routine" && routineMeant) || (INTENTS as readonly string[]).includes(r.kind as string) ? (r.kind as IntentKind) : "unclear";
  const planId = typeof r.planId === "string" && planIds.includes(r.planId) ? r.planId : undefined;
  return kind === "adjustPlan" ? { kind, planId } : { kind };
}

const SHORT: Record<DayKey, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };
const weekdayOf = (iso: string): DayKey => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const unpad = (t: string) => t.replace(/^0/, "");

// ── Today ────────────────────────────────────────────────────────────────────

export interface TodayFacts {
  lines: string[];
  nextSteps: string[];
  tasks: Task[];
}

export function todayFacts(schedule: Schedule, now: Date = new Date()): TodayFacts {
  const todayISO = localISODate(now);
  const { tasks, done, total } = selectTodayTasks(schedule, todayISO, weekdayOf(todayISO));
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const left = tasks.filter((t) => !t.completed);
  // Same rule as the Overview's Next up: an any-time task fills the gap.
  const anytime = left.find((t) => t.allDay);
  const timed = left.filter((t) => !t.allDay);
  const upcoming = timed.find((t) => (parseTimeToMinutes(t.endTime) ?? 0) > nowMin) ?? timed[0];
  const next = anytime && anytimeGoesFirst(upcoming ? parseTimeToMinutes(upcoming.startTime) : null, nowMin) ? anytime : upcoming;
  const lines = total === 0 ? ["Nothing is planned today"] : [`${total} ${total === 1 ? "thing" : "things"} planned today, ${done} done`];
  // An any-time task carries a placeholder time; saying it would be wrong.
  if (next) lines.push(next.allDay ? `Next: ${next.title}, any time` : `Next: ${next.title} at ${unpad(next.startTime)}, ${taskDurationMinutes(next)} min`);
  if (left.length > 1) lines.push(`Still to do after that: ${left.filter((t) => t !== next).map((t) => t.title).slice(0, 4).join(", ")}`);
  return { lines, nextSteps: [], tasks };
}

export const TODAY_PROMPT =
  "Write 1-2 short sentences telling the person what's on today, from the facts only. Copy numbers and times exactly. No greeting, no lists.";

// ── Catch up ────────────────────────────────────────────────────────────────

export interface CatchUpMove {
  taskId: string;
  task: Task;
  title: string;
  missedDateISO: string;
  toDateISO: string;
  startMinutes: number;
  minutes: number;
}

/**
 * For each session missed in the last week, the first free time from now
 * through the next 7 days (not before 7:00, not after 21:30, never two moves
 * on top of each other). Sessions with no free time anywhere are left out.
 */
export function catchUpMoves(schedule: Schedule, now: Date = new Date()): CatchUpMove[] {
  const todayISO = localISODate(now);
  const missed = selectNeedsAttention(schedule, todayISO, weekdayOf(todayISO)).missedTasks;
  const taken: Record<string, [number, number][]> = {};
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const out: CatchUpMove[] = [];
  for (const m of missed) {
    if (m.task.allDay) continue;
    const minutes = Math.max(10, taskDurationMinutes(m.task));
    let placed: CatchUpMove | null = null;
    for (let d = 0; d < 7 && !placed; d++) {
      const date = addDaysToISO(todayISO, d);
      const day = weekdayOf(date);
      const notBefore = d === 0 ? Math.ceil((nowMin + 15) / 15) * 15 : 0;
      const gaps = findAvailableSlots(schedule.activities[day] ?? [], date, schedule.preferences, { minDurationMinutes: minutes, notBeforeMinutes: notBefore });
      for (let s = Math.max(7 * 60, notBefore); s + minutes <= 21 * 60 + 30 && !placed; s += 15) {
        const fits = gaps.some((g) => g.startMinutes <= s && g.endMinutes >= s + minutes);
        const clash = (taken[date] ?? []).some(([a, b]) => s < b && s + minutes > a);
        if (fits && !clash) {
          placed = { taskId: m.task.id, task: m.task, title: m.task.title, missedDateISO: m.dateISO, toDateISO: date, startMinutes: s, minutes };
          (taken[date] ??= []).push([s, s + minutes]);
        }
      }
    }
    if (placed) out.push(placed);
  }
  return out;
}

export function describeMove(m: CatchUpMove, todayISO: string): string {
  const when = m.toDateISO === todayISO ? "Today" : m.toDateISO === addDaysToISO(todayISO, 1) ? "Tomorrow" : SHORT[weekdayOf(m.toDateISO)];
  return `${when} ${unpad(displayTime(m.startMinutes))} · ${m.minutes} min · missed ${SHORT[weekdayOf(m.missedDateISO)]}`;
}

export function applyCatchUp(moves: readonly CatchUpMove[]): (prev: Schedule) => Schedule {
  return (prev) => moves.reduce((s, m) => rescheduleMissedTaskOnce(s, m.task, m.missedDateISO, m.toDateISO, m.startMinutes), prev);
}

// ── Adjust a plan ────────────────────────────────────────────────────────────

export interface PlanTask {
  taskId: string;
  title: string;
  days: DayKey[];
  minutes: number;
  startMinutes: number;
  part: PartOfDay;
}

function partOf(start: number): PartOfDay {
  if (start < PART_WINDOWS.midday[0]) return "morning";
  if (start < PART_WINDOWS.evening[0] - 60) return "midday";
  return "evening";
}

/** The recurring, timed tasks of a plan, once each, with their days. */
export function planTasks(schedule: Schedule, planId: string, todayISO: string): PlanTask[] {
  const byId = new Map<string, PlanTask>();
  for (const day of DAYS) {
    for (const t of schedule.activities[day] ?? []) {
      if (!isPlanTask(t, planId) || t.allDay || t.recurrence?.type === "once") continue;
      if (t.activeUntil && t.activeUntil < todayISO) continue;
      const start = parseTimeToMinutes(getSlots(t)[0]?.startTime ?? t.startTime);
      if (start === null) continue;
      const hit = byId.get(t.id);
      if (hit) hit.days.push(day);
      else byId.set(t.id, { taskId: t.id, title: t.title, days: [day], minutes: Math.max(5, taskDurationMinutes(t)), startMinutes: start, part: partOf(start) });
    }
  }
  return [...byId.values()];
}

export function describePlanTasks(tasks: readonly PlanTask[]): string {
  return tasks.map((t) => `${t.taskId} = ${t.title}: ${t.days.length}x a week, ${t.minutes} min, ${t.part}`).join("\n");
}

export interface TaskChange {
  taskId: string;
  sessionsPerWeek?: number;
  minutes?: number;
  partOfDay?: PartOfDay;
}

/** Only the plan's own tasks, sane values, and only what actually changes. */
export function checkChanges(raw: unknown, tasks: readonly PlanTask[]): TaskChange[] {
  const list = Array.isArray(raw) ? raw : [];
  const byId = new Map(tasks.map((t) => [t.taskId, t]));
  const out: TaskChange[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const t = typeof r.taskId === "string" ? byId.get(r.taskId) : undefined;
    if (!t || seen.has(t.taskId)) continue;
    const c: TaskChange = { taskId: t.taskId };
    const n = Number(r.sessionsPerWeek);
    if (Number.isFinite(n) && Math.round(n) !== t.days.length) c.sessionsPerWeek = Math.min(7, Math.max(1, Math.round(n)));
    const m = Number(r.minutes);
    if (Number.isFinite(m) && Math.round(m / 5) * 5 !== t.minutes) c.minutes = Math.min(240, Math.max(5, Math.round(m / 5) * 5));
    if (typeof r.partOfDay === "string" && r.partOfDay in PART_WINDOWS && r.partOfDay !== t.part) c.partOfDay = r.partOfDay as PartOfDay;
    if (c.sessionsPerWeek === undefined && c.minutes === undefined && c.partOfDay === undefined) continue;
    seen.add(t.taskId);
    out.push(c);
  }
  return out;
}

export interface TaskAdjustment {
  taskId: string;
  title: string;
  before: { days: DayKey[]; startMinutes: number; minutes: number };
  after: { days: DayKey[]; startMinutes: number; minutes: number };
}

/** Fewer days keeps an even spread of the current ones; more adds days that fill the gaps. */
export function resizeDays(current: readonly DayKey[], n: number): DayKey[] {
  const sorted = [...current].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));
  if (n === sorted.length) return sorted;
  if (n < sorted.length) {
    const keep = Array.from({ length: n }, (_, i) => sorted[Math.floor((i * sorted.length) / n)]);
    return [...new Set(keep)];
  }
  const out = new Set(sorted);
  for (let offset = 0; offset < 7 && out.size < n; offset++) {
    for (const d of spreadDays(n, offset)) {
      if (out.size >= n) break;
      out.add(d);
    }
  }
  return [...out].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));
}

/**
 * New days and times for each change. Times are recomputed only when the days,
 * length or part of the day change, in free time (the task itself not counting
 * as busy), keeping the old start when it still fits.
 */
export function proposeAdjustments(schedule: Schedule, tasks: readonly PlanTask[], changes: readonly TaskChange[], todayISO: string): TaskAdjustment[] {
  const out: TaskAdjustment[] = [];
  const taken: Taken = {};
  for (const c of changes) {
    const t = tasks.find((x) => x.taskId === c.taskId);
    if (!t) continue;
    const without = {
      ...schedule,
      activities: Object.fromEntries(DAYS.map((d) => [d, (schedule.activities[d] ?? []).filter((x) => x.id !== t.taskId)])) as Schedule["activities"],
    };
    const days = c.sessionsPerWeek !== undefined ? resizeDays(t.days, c.sessionsPerWeek) : [...t.days];
    const minutes = c.minutes ?? t.minutes;
    const part = c.partOfDay ?? t.part;
    const window = PART_WINDOWS[part];
    const keep = part === t.part ? firstFreeStart(without, days, minutes, [t.startMinutes, t.startMinutes + minutes], todayISO, taken) : null;
    const start = keep ?? firstFreeStart(without, days, minutes, window, todayISO, taken) ?? window[0];
    for (const d of days) (taken[d] ??= []).push([start, start + minutes]);
    out.push({
      taskId: t.taskId,
      title: t.title,
      before: { days: t.days, startMinutes: t.startMinutes, minutes: t.minutes },
      after: { days, startMinutes: start, minutes },
    });
  }
  return out;
}

export function describeSlot(s: { days: DayKey[]; startMinutes: number; minutes: number }): string {
  return `${s.days.length === 7 ? "Every day" : s.days.map((d) => SHORT[d]).join(" ")} · ${unpad(displayTime(s.startMinutes))} · ${s.minutes} min`;
}

/** One change: every adjusted task's days and time, keeping its steps and history. */
export function applyAdjustments(adjustments: readonly TaskAdjustment[]): (prev: Schedule) => Schedule {
  return (prev) =>
    adjustments.reduce((s, a) => {
      const stored = DAYS.flatMap((d) => s.activities[d] ?? []).find((t) => t.id === a.taskId);
      if (!stored) return s;
      const { id: _id, ...rest } = stored;
      const startTime = displayTime(a.after.startMinutes);
      const endTime = displayTime(a.after.startMinutes + a.after.minutes);
      return updateTaskDays(a.taskId, { ...rest, startTime, endTime, slots: undefined }, a.after.days, null)(s);
    }, prev);
}

export const ADJUST_INSTRUCTIONS =
  "You change an existing plan's weekly sessions as the person asks. For each session that should change, give its taskId exactly as listed and only the fields that change: sessionsPerWeek, minutes, partOfDay. Leave out sessions that stay the same.";

export const INTENT_INSTRUCTIONS =
  "Decide what the person wants: newPlan (start working toward something new), today (what's on today), catchUp (they fell behind or missed sessions), adjustPlan (change an existing plan: lighter, heavier, other times), progress (how they are doing). For adjustPlan, give the planId from the list if one fits. Choose unclear when it is none of these: random words, a question about something else, or too little to tell what they want. Only choose newPlan when they name something to work toward.";

const ROUTINE_INTENT = " Choose routine (stop, pause or change something they already do) when it is about one of their routines and not a new goal.";

/** What the model is asked when the rules can't sort a message. */
export function routePrompt(text: string, plans: readonly { id: string; title: string }[], routines: readonly { title: string }[]): string {
  return [
    INTENT_INSTRUCTIONS + (routines.length ? ROUTINE_INTENT : ""),
    `Their plans: ${plans.map((p) => `${p.id} = ${p.title}`).join("; ") || "none"}`,
    ...(routines.length ? [`Their routines: ${routines.slice(0, 15).map((r) => r.title).join("; ")}`] : []),
    `They said: ${text}`,
  ].join("\n");
}

/** The one-off session that sorts a message: no schedule and no history, so it answers fast. */
export const ROUTE_INSTRUCTIONS = "You sort one message sent to a personal planning app into the kind of request it is.";
