/**
 * The one change worth suggesting at the top of Today, if there is one.
 *
 * In order:
 *  1. a task still ahead today, at a time this person rarely finishes, when a
 *     better time later today is free (unless a lasting fix for that task is
 *     on offer, which wins);
 *  2. something missed in the last few days that fits today;
 *  3. a task that keeps slipping, with a new time or a shorter session;
 *  4. a plan gone quiet, to pause.
 *
 * Only things with a change to accept belong here. Wins, check-ins and
 * milestone warnings live on Overview. One a day: accepting or dismissing is
 * remembered in `acknowledgedAttention`, the synced, date-pruned set every
 * other dismissal uses, so an answer on one device counts on the others.
 *
 * Rules choose and write it, so it is instant and every number is real.
 * Nothing changes until `acceptSuggestion`. Pure and React-free.
 */

import { applyAction, clock, sayTime } from "./ai/assistantActions";
import { appendAttentionKeys, slotRiskKey } from "./attentionDismissal";
import { findAvailableSlots } from "./availableSlots";
import { computeCapacityModel, plannedMinutesOn } from "./capacityModel";
import { addDaysToISO, localISODate } from "./dateUtils";
import { analyzeExecution, bandPhrase, formatDuration, pct } from "./intelligence/patterns";
import { applySuggestion, dismissInsight, isInsightDismissed } from "./intelligence/suggestions";
import { taskDurationMinutes } from "./intelligence/taskStats";
import { isAppliable, type AppliableSuggestion, type Insight } from "./intelligence/types";
import { missKey, rescheduleMissedTaskOnce } from "./missedRecovery";
import { selectNeedsAttention, type MissedTask, type UnreliableSlotTask } from "./needsAttention";
import { isPlanRunning } from "./planLifecycle";
import { isTaskRunning } from "./planTasks";
import { DAYS, type DayKey } from "./scheduleConstants";
import type { Plan, Schedule, Task } from "./scheduleTypes";
import { TIME_BANDS, type TimeBandId } from "./slotReliability";
import { completionForDate, isMultiSlot } from "./taskCompletion";
import { getSlots } from "./taskMutations";
import { isTaskScheduledOn, resolveOccurrence } from "./taskOccurrence";
import { parseTimeToMinutes, toScheduleDayMinutes } from "./timeUtils";
import { isOffTracking, trackingScope } from "./vacation";

/** Older misses than this read as a backlog, not as something to do today. */
export const MISSED_DAYS = 3;
/** A missed task needs a moment to start, and belongs to the waking day. */
const LEAD_MINUTES = 15;
const EARLIEST = 7 * 60;
const LATEST = 21 * 60 + 30;

export interface TodaySuggestion {
  /** The subject: the same problem keeps the same id. */
  id: string;
  /** What happened. */
  title: string;
  /** The change, in full. */
  change: string;
  /** Why, in real numbers. */
  reason: string;
  /** The main button. */
  label: string;
  /** Said once it's applied. */
  done: string;
  /** Where Edit goes. */
  edit: { kind: "task"; task: Task } | { kind: "missed"; missed: MissedTask } | { kind: "plan"; planId: string };
  apply:
    | { kind: "retimeToday"; taskId: string; title: string; fromStart: string; start: number; minutes: number; dateISO: string }
    | { kind: "redo"; task: Task; missedISO: string; dateISO: string; start: number; minutes: number }
    | { kind: "insight"; insight: Insight; fix: AppliableSuggestion };
}

// ── Keys ─────────────────────────────────────────────────────────────────────

const ANSWERED = "today-suggestion|";

const answeredKey = (id: string, todayISO: string) => `${ANSWERED}${id}|${todayISO}`;
/** Ends in the day of the miss, so it lasts as long as the miss could be suggested. */
const missDismissedKey = (taskId: string, missedISO: string) => `today-miss|${taskId}|${missedISO}`;

const keysOf = (schedule: Schedule) => schedule.preferences?.acknowledgedAttention ?? [];

/** The suggestion already accepted or dismissed today, if any. */
function answeredToday(schedule: Schedule, todayISO: string): string | null {
  const key = keysOf(schedule).find((k) => k.startsWith(ANSWERED) && k.endsWith(`|${todayISO}`));
  return key ? key.slice(ANSWERED.length, -todayISO.length - 1) : null;
}

// ── Time ─────────────────────────────────────────────────────────────────────

const dayOf = (iso: string): DayKey => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const minutesNow = (now: Date) => toScheduleDayMinutes(now.getHours() * 60 + now.getMinutes());

/** Where the task sits on that date, in schedule-day minutes, or null when it isn't on or has no set time. */
function startOn(schedule: Schedule, taskId: string, dateISO: string): { task: Task; start: number } | null {
  const task = (schedule.activities[dayOf(dateISO)] ?? []).find((t) => t.id === taskId);
  if (!task || !isTaskScheduledOn(task, dateISO, true, trackingScope(schedule.preferences))) return null;
  const on = resolveOccurrence(task, dateISO);
  const at = on.allDay ? null : parseTimeToMinutes(getSlots(on)[0]?.startTime ?? "");
  return at === null ? null : { task: on, start: toScheduleDayMinutes(at) };
}

/** Whether a start is still ahead and free today, leaving `exceptId` out of the way. */
function freeStarts(schedule: Schedule, todayISO: string, minutes: number, now: Date, exceptId?: string): (start: number) => boolean {
  const earliest = minutesNow(now) + LEAD_MINUTES;
  const gaps = findAvailableSlots(
    (schedule.activities[dayOf(todayISO)] ?? []).filter((t) => t.id !== exceptId),
    todayISO,
    schedule.preferences,
    { minDurationMinutes: minutes },
  );
  return (start) => start >= earliest && gaps.some((g) => g.startMinutes <= start && start + minutes <= g.endMinutes);
}

const bandStart = (id: TimeBandId) => TIME_BANDS.find((b) => b.id === id)!;

// ── 1. A bad time today ──────────────────────────────────────────────────────

function fromSlot(schedule: Schedule, row: UnreliableSlotTask, now: Date, todayISO: string): TodaySuggestion | null {
  const { task, from, to } = row;
  // A time set just for today is a decision already made.
  if (isMultiSlot(task) || task.exceptions?.[todayISO]) return null;
  const on = startOn(schedule, task.id, todayISO);
  const minutes = taskDurationMinutes(task);
  if (!on || minutes <= 0 || on.start <= minutesNow(now)) return null;

  const band = bandStart(to.band);
  const free = freeStarts(schedule, todayISO, minutes, now, task.id);
  // An hour into the band is an ordinary time for it; then the nearest that fits.
  const anchor = band.startMinutes + 60;
  let start: number | null = null;
  // All of it inside the band: a start just before the good hours end is no better.
  for (let s = band.startMinutes; s + minutes <= band.endMinutes; s += 15) {
    if (free(s) && (start === null || Math.abs(s - anchor) < Math.abs(start - anchor))) start = s;
  }
  if (start === null) return null;

  const at = clock(start);
  return {
    id: `slot:${task.id}`,
    title: `${task.title} is at ${clock(on.start)}`,
    change: `Move it to ${sayTime(start, minutes)}, today only`,
    reason: `You finish ${pct(from.rate)} of what you plan ${bandPhrase(from.band)}, ${pct(to.rate)} ${bandPhrase(to.band)}`,
    label: `Move to ${at}`,
    done: `${task.title} is at ${at} today`,
    edit: { kind: "task", task },
    apply: { kind: "retimeToday", taskId: task.id, title: task.title, fromStart: getSlots(on.task)[0].startTime, start, minutes, dateISO: todayISO },
  };
}

// ── 2. Something missed that fits today ──────────────────────────────────────

const WEEKDAY: Record<DayKey, string> = { monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday", thursday: "Thursday", friday: "Friday", saturday: "Saturday", sunday: "Sunday" };

/** Whether today already has this task in it, as itself or as a catch-up copy. */
function alreadyToday(schedule: Schedule, task: Task, todayISO: string): boolean {
  const root = task.continuesTaskId ?? task.id;
  const name = task.title.trim().toLowerCase();
  return (schedule.activities[dayOf(todayISO)] ?? []).some(
    (t) => (t.id === task.id || t.continuesTaskId === root || t.title.trim().toLowerCase() === name) && isTaskScheduledOn(t, todayISO, true, trackingScope(schedule.preferences)),
  );
}

/** Today already holds more than this person finishes on this weekday. Unknown without enough history. */
function todayIsFull(schedule: Schedule, now: Date, todayISO: string): boolean {
  const capacity = computeCapacityModel(schedule, now);
  return capacity.hasEnoughData && plannedMinutesOn(schedule, todayISO) > capacity.byWeekday[dayOf(todayISO)];
}

function fromMiss(schedule: Schedule, missed: MissedTask, now: Date, todayISO: string): TodaySuggestion | null {
  const { task, dateISO, daysAgo, stepsLeft } = missed;
  if (daysAgo > MISSED_DAYS || task.allDay || isMultiSlot(task)) return null;
  if (keysOf(schedule).includes(missDismissedKey(task.id, dateISO)) || alreadyToday(schedule, task, todayISO)) return null;
  const minutes = taskDurationMinutes(task);
  if (minutes <= 0) return null;

  const free = freeStarts(schedule, todayISO, minutes, now);
  const fits = (s: number) => s >= EARLIEST && s + minutes <= LATEST && free(s);
  // Its usual time if that's still ahead, or else the first that fits.
  const usual = toScheduleDayMinutes(parseTimeToMinutes(getSlots(task)[0].startTime) ?? 0);
  let start: number | null = free(usual) ? usual : null;
  for (let s = EARLIEST; start === null && s + minutes <= LATEST; s += 15) if (fits(s)) start = s;
  if (start === null) return null;

  const when = daysAgo === 1 ? "yesterday" : `on ${WEEKDAY[dayOf(dateISO)]}`;
  return {
    id: `miss:${missKey(task.id, dateISO)}`,
    title: stepsLeft ? `${task.title} was left half done ${when}` : `${task.title} slipped ${when}`,
    change: `${stepsLeft ? "Finish" : "Do"} it today, ${sayTime(start, minutes)}`,
    reason: stepsLeft ? `${stepsLeft} ${stepsLeft === 1 ? "step" : "steps"} left, and you're free then` : "You're free then",
    label: stepsLeft ? "Finish it today" : "Do it today",
    done: `${task.title} is on today at ${clock(start)}`,
    edit: { kind: "missed", missed },
    apply: { kind: "redo", task, missedISO: dateISO, dateISO: todayISO, start, minutes },
  };
}

// ── 3 and 4. What the pattern engine would change ────────────────────────────

const startMinutes = (t: { startTime: string }) => parseTimeToMinutes(t.startTime) ?? 0;

function fromInsight(schedule: Schedule, insight: Insight): TodaySuggestion | null {
  const fix = insight.suggestion;
  if (!fix || !isAppliable(fix)) return null;
  const base = { id: `insight:${insight.id}`, title: insight.title, reason: insight.detail.replace(/\.$/, ""), label: fix.label, apply: { kind: "insight" as const, insight, fix } };
  if (fix.kind === "pause_plan") {
    const plan = schedule.plans.find((p) => p.id === fix.planId);
    if (!plan) return null;
    return { ...base, change: "Pause it until you're ready. Nothing is deleted", done: `Paused ${plan.title}`, edit: { kind: "plan", planId: plan.id } };
  }
  const task = DAYS.flatMap((d) => schedule.activities[d] ?? []).find((t) => t.id === fix.taskId);
  if (!task) return null;
  const minutes = taskDurationMinutes({ ...fix.to, slots: undefined });
  const every = "every time it repeats";
  return fix.kind === "retime"
    ? { ...base, change: `Move it to ${sayTime(startMinutes(fix.to), minutes)}, ${every}`, done: `${task.title} is now at ${clock(startMinutes(fix.to))}`, edit: { kind: "task", task } }
    : { ...base, change: `Shorten it to ${formatDuration(minutes)}, ${every}`, done: `${task.title} is now ${formatDuration(minutes)}`, edit: { kind: "task", task } };
}

// ── Choosing ─────────────────────────────────────────────────────────────────

/** The suggestion for today, or null: nothing worth changing, one already answered today, or time off. */
export function pickTodaySuggestion(schedule: Schedule, now: Date = new Date()): TodaySuggestion | null {
  const todayISO = localISODate(now);
  if (isOffTracking(trackingScope(schedule.preferences), todayISO) || answeredToday(schedule, todayISO)) return null;

  let found: Insight[] | null = null;
  const insights = () =>
    (found ??= analyzeExecution(schedule, now).all.filter((i) => i.tone !== "win" && i.suggestion && isAppliable(i.suggestion) && !isInsightDismissed(schedule, i.id, todayISO)));

  const attention = selectNeedsAttention(schedule, todayISO, dayOf(todayISO));
  for (const row of attention.unreliableSlotTasks) {
    const s = fromSlot(schedule, row, now, todayISO);
    if (!s) continue;
    // A change that lasts fixes the cause; moving today only doesn't.
    const lasting = insights().find((i) => i.subjectId === row.task.id);
    return (lasting && fromInsight(schedule, lasting)) || s;
  }

  let full: boolean | null = null;
  for (const missed of attention.missedTasks) {
    const s = fromMiss(schedule, missed, now, todayISO);
    if (s && !(full ??= todayIsFull(schedule, now, todayISO))) return s;
  }

  for (const i of insights()) {
    const s = fromInsight(schedule, i);
    if (s) return s;
  }
  return null;
}

/**
 * Whether a suggestion picked earlier still holds: not answered, its task not
 * done, moved or deleted since, and its time still free and ahead. Cheap
 * enough to ask on every render.
 */
export function isSuggestionCurrent(schedule: Schedule, s: TodaySuggestion, now: Date = new Date()): boolean {
  const todayISO = localISODate(now);
  if (answeredToday(schedule, todayISO) || isOffTracking(trackingScope(schedule.preferences), todayISO)) return false;
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const a = s.apply;
  switch (a.kind) {
    case "retimeToday": {
      const on = a.dateISO === todayISO ? startOn(schedule, a.taskId, todayISO) : null;
      if (!on || on.task.completed || on.task.missed || getSlots(on.task)[0].startTime !== a.fromStart || !isTaskRunning(on.task, plansById)) return false;
      return taskDurationMinutes(on.task) === a.minutes && freeStarts(schedule, todayISO, a.minutes, now, a.taskId)(a.start);
    }
    case "redo": {
      const task = (schedule.activities[dayOf(a.missedISO)] ?? []).find((t) => t.id === a.task.id);
      if (a.dateISO !== todayISO || !task || !isTaskRunning(task, plansById) || completionForDate(task, a.missedISO).completed) return false;
      if ((schedule.preferences?.acknowledgedMisses ?? []).includes(missKey(task.id, a.missedISO)) || alreadyToday(schedule, task, todayISO)) return false;
      return taskDurationMinutes(task) === a.minutes && freeStarts(schedule, todayISO, a.minutes, now)(a.start);
    }
    case "insight": {
      const { insight, fix } = a;
      if (isInsightDismissed(schedule, insight.id, todayISO)) return false;
      if (fix.kind === "pause_plan") {
        const plan = plansById.get(fix.planId);
        return !!plan && isPlanRunning(plan);
      }
      const copies = DAYS.flatMap((d) => schedule.activities[d] ?? []).filter((t) => t.id === fix.taskId);
      return copies.length > 0 && copies.every((t) => isTaskRunning(t, plansById) && getSlots(t).length === 1 && t.startTime === fix.from.startTime && t.endTime === fix.from.endTime);
    }
  }
}

// ── Answering ────────────────────────────────────────────────────────────────

/** Make the change. Unchanged when it no longer holds. */
export function acceptSuggestion(schedule: Schedule, s: TodaySuggestion, now: Date = new Date()): Schedule {
  if (!isSuggestionCurrent(schedule, s, now)) return schedule;
  const todayISO = localISODate(now);
  const a = s.apply;
  const next =
    a.kind === "retimeToday"
      ? applyAction({ kind: "move", taskId: a.taskId, title: a.title, fromISO: a.dateISO, toISO: a.dateISO, start: a.start % 1440, minutes: a.minutes }, now)(schedule)
      : a.kind === "redo"
        ? rescheduleMissedTaskOnce(schedule, a.task, a.missedISO, a.dateISO, a.start % 1440)
        : applySuggestion(schedule, a.insight, todayISO);
  return next === schedule ? schedule : appendAttentionKeys(next, [answeredKey(s.id, todayISO)], todayISO);
}

/** Not now. Nothing on the schedule changes. */
export function dismissSuggestion(schedule: Schedule, s: TodaySuggestion, now: Date = new Date()): Schedule {
  const todayISO = localISODate(now);
  const a = s.apply;
  const keys = [answeredKey(s.id, todayISO)];
  if (a.kind === "retimeToday") keys.push(slotRiskKey(a.taskId, todayISO));
  if (a.kind === "redo") keys.push(missDismissedKey(a.task.id, a.missedISO));
  const next = appendAttentionKeys(schedule, keys, todayISO);
  return a.kind === "insight" ? dismissInsight(next, a.insight, todayISO) : next;
}

/**
 * Take back one change: everything that went from `before` to `after` goes
 * back, and anything edited since, elsewhere, stays.
 */
export function revertSuggestion(current: Schedule, before: Schedule, after: Schedule): Schedule {
  const activities = { ...current.activities };
  for (const day of DAYS) {
    const [was, then] = [before.activities[day] ?? [], after.activities[day] ?? []];
    if (was === then) continue;
    const now = new Map((current.activities[day] ?? []).map((t) => [t.id, t]));
    const wasIds = new Set(was.map((t) => t.id));
    const thenById = new Map(then.map((t) => [t.id, t]));
    activities[day] = [
      ...was.flatMap((t) => {
        if (thenById.get(t.id) !== t) return [t]; // what the change touched or took away
        const kept = now.get(t.id);
        return kept ? [kept] : []; // deleted since
      }),
      ...[...now.values()].filter((t) => !wasIds.has(t.id) && !thenById.has(t.id)),
    ];
  }
  const plansBefore = new Map(before.plans.map((p) => [p.id, p]));
  const withStatus = ({ status: _s, ...plan }: Plan, status: Plan["status"]): Plan => (status ? { ...plan, status } : plan);
  const touched = new Set(after.plans.filter((p) => plansBefore.get(p.id) !== p).map((p) => p.id));
  const undo = (list: "acknowledgedAttention" | "acknowledgedMisses") => {
    const had = before.preferences?.[list];
    const added = new Set((after.preferences?.[list] ?? []).filter((k) => !had?.includes(k)));
    const left = (current.preferences?.[list] ?? []).filter((k) => !added.has(k));
    return left.length || had ? left : undefined;
  };
  const preferences = { ...current.preferences };
  for (const list of ["acknowledgedAttention", "acknowledgedMisses"] as const) {
    const left = undo(list);
    if (left) preferences[list] = left;
    else delete preferences[list];
  }
  return {
    ...current,
    activities,
    plans: touched.size ? current.plans.map((p) => (touched.has(p.id) ? withStatus(p, plansBefore.get(p.id)?.status) : p)) : current.plans,
    ...(current.preferences && (before.preferences || Object.keys(preferences).length) ? { preferences } : { preferences: before.preferences }),
  };
}

/**
 * The Assistant's openers that would repeat, or work against, what Today shows
 * or has had answered today: not "make up your Spanish" beside "pause Spanish".
 * Catching up still comes up when something else was missed too.
 */
export function noticesOnToday(schedule: Schedule, now: Date = new Date()): string[] {
  const todayISO = localISODate(now);
  const id = answeredToday(schedule, todayISO) ?? pickTodaySuggestion(schedule, now)?.id;
  if (!id) return [];
  const [kind, ...rest] = id.split(":");
  const subject = kind === "insight" ? rest.slice(1).join(":") : rest.join(":");
  const covered = (m: MissedTask) => (kind === "miss" ? missKey(m.task.id, m.dateISO) === subject : m.task.id === subject || m.task.planId === subject);
  const { missedTasks } = selectNeedsAttention(schedule, todayISO, dayOf(todayISO));
  const ids = kind === "insight" ? [id] : kind === "slot" ? [`insight:chronic_miss:${subject}`] : [];
  return missedTasks.length > 0 && missedTasks.every(covered) ? [...ids, `catchup:${todayISO}`] : ids;
}
