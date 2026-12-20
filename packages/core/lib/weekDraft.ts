/**
 * A week, drafted: the few changes that would make it one this person can
 * finish, for them to approve together.
 *
 * Next week already exists, because tasks repeat. What nobody checks is
 * whether it's realistic. So, at most MAX_CHANGES:
 *  - left over: one-off tasks not done in the last week, put in free time;
 *  - lighter: when the week asks for more than they usually finish, skip the
 *    sessions they finish least, that week only;
 *  - better times: a slipping task's new time or shorter session, as Insights
 *    would suggest, every time it repeats;
 *  - pause: a plan gone quiet.
 *
 * Every time offered is free whichever of the other changes are ticked, so
 * any mix of ticks is safe. The draft is worked out when asked for and never
 * stored; only the answer is, in `acknowledgedAttention`. Pure and React-free.
 */

import { clock, sayTime } from "./ai/assistantActions";
import { appendAttentionKeys } from "./attentionDismissal";
import { findAvailableSlots } from "./availableSlots";
import { completedMinutesOn, computeCapacityModel, plannedMinutesOn, STRETCH_RATIO, weekStartISO } from "./capacityModel";
import { addDaysToISO, localISODate } from "./dateUtils";
import { analyzeExecution, formatDuration } from "./intelligence/patterns";
import { applySuggestion, insightDismissKey, isInsightDismissed } from "./intelligence/suggestions";
import { taskDurationMinutes } from "./intelligence/taskStats";
import { isAppliable, type Insight } from "./intelligence/types";
import { rescheduleMissedTaskOnce } from "./missedRecovery";
import { selectNeedsAttention, type MissedTask } from "./needsAttention";
import { isTaskRunning } from "./planTasks";
import { DAYS, type DayKey } from "./scheduleConstants";
import type { Schedule, Task } from "./scheduleTypes";
import { isOneOffTask } from "./subtaskMode";
import { isMultiSlot, isTrackedTask } from "./taskCompletion";
import { getSlots, setTaskException } from "./taskMutations";
import { isTaskScheduledOn, resolveOccurrence } from "./taskOccurrence";
import { parseTimeToMinutes, toScheduleDayMinutes } from "./timeUtils";
import { missDismissedKey } from "./todaySuggestion";
import { isOffTracking, trackingScope } from "./vacation";

// ── Tuning ───────────────────────────────────────────────────────────────────

export const MAX_CHANGES = 6;
/** Left-overs can't crowd out the rest; any others stay in Needs attention. */
export const MAX_LEFT_OVER = 3;
export const MAX_FIXES = 2;
/** Cut down to this much of a usual week, and no further. */
export const LIGHT_RATIO = 1.1;
/** Anything finished this often is never offered as a cut. */
export const KEPT_RATE = 0.7;
/** A plan with a milestone this close keeps all its sessions. */
export const MILESTONE_DAYS = 14;
const MAX_EXTRA_CUTS = 2;
const EARLIEST = 7 * 60;
const LATEST = 21 * 60 + 30;

// ── Types ────────────────────────────────────────────────────────────────────

export type WeekGroup = "left_over" | "lighter" | "better_times" | "pause";

export const GROUP_TITLE: Record<WeekGroup, string> = {
  left_over: "Left over",
  lighter: "A lighter week",
  better_times: "Better fit",
  pause: "Gone quiet",
};

interface ChangeBase {
  id: string;
  group: WeekGroup;
  title: string;
  reason: string;
  /** Ticked to begin with. */
  on: boolean;
}
export type LeftOver = ChangeBase & { kind: "place"; task: Task; missedISO: string; dateISO: string; /** Schedule-day minutes; null for an any-time task. */ start: number | null; minutes: number };
export type WeekChange =
  | LeftOver
  | (ChangeBase & { kind: "skip"; taskId: string; dates: string[] })
  | (ChangeBase & { kind: "fix"; insight: Insight });

/** A day and time chosen for a left-over task instead of the drafted one. */
export interface Placement {
  dateISO: string;
  start: number | null;
}

export interface WeekDraft {
  /** Monday. */
  weekStart: string;
  isNextWeek: boolean;
  /** Days that can still change. */
  dates: string[];
  changes: WeekChange[];
  /** Minutes the week asks for now. */
  planned: number;
  /** Minutes they usually finish in a week, once there's enough history. */
  usual: number | null;
}

// ── Small helpers ────────────────────────────────────────────────────────────

const dayOf = (iso: string): DayKey => DAYS[(new Date(`${iso}T12:00:00`).getDay() + 6) % 7];
const SHORT: Record<DayKey, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };
const FULL: Record<DayKey, string> = { monday: "Monday", tuesday: "Tuesday", wednesday: "Wednesday", thursday: "Thursday", friday: "Friday", saturday: "Saturday", sunday: "Sunday" };
export const shortDay = (iso: string) => SHORT[dayOf(iso)];
const weekDates = (weekStart: string) => DAYS.map((_, i) => addDaysToISO(weekStart, i));
const list = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const bucket = (s: Schedule, iso: string) => s.activities[dayOf(iso)] ?? [];

/** Friday on, the week to plan is the next one. Before that, it's the rest of this one. */
export function draftWeekFor(now: Date): { weekStart: string; isNextWeek: boolean } {
  const monday = weekStartISO(localISODate(now));
  const isNextWeek = now.getDay() === 0 || now.getDay() >= 5;
  return { weekStart: isNextWeek ? addDaysToISO(monday, 7) : monday, isNextWeek };
}

/** Each day's minutes: what was done on days gone by, what's planned from today on. */
export function dayMinutes(schedule: Schedule, weekStart: string, now: Date = new Date()): number[] {
  const todayISO = localISODate(now);
  return weekDates(weekStart).map((iso) => (iso < todayISO ? bucket(schedule, iso).reduce((sum, t) => sum + completedMinutesOn(t, iso), 0) : plannedMinutesOn(schedule, iso)));
}
const total = (minutes: number[]) => minutes.reduce((a, b) => a + b, 0);

/** Whether `start` is free that day, for everything but `exceptId`. Planned runs count as taken. */
function isFree(schedule: Schedule, iso: string, start: number, minutes: number, exceptId?: string): boolean {
  const gaps = findAvailableSlots(bucket(schedule, iso).filter((t) => t.id !== exceptId), iso, schedule.preferences, { minDurationMinutes: minutes });
  if (!gaps.some((g) => g.startMinutes <= start && start + minutes <= g.endMinutes)) return false;
  return !(schedule.sessions ?? []).some((x) => {
    const at = x.dateISO === iso && x.status === "planned" && x.startTime ? parseTimeToMinutes(x.startTime) : null;
    if (at === null) return false;
    const from = toScheduleDayMinutes(at);
    return start < from + (x.estimatedMinutes ?? 60) && from < start + minutes;
  });
}

// ── The draft ────────────────────────────────────────────────────────────────

/** Whether it has already been put back on the calendar somewhere ahead. */
function alreadyAhead(schedule: Schedule, task: Task, todayISO: string): boolean {
  const root = task.continuesTaskId ?? task.id;
  const name = task.title.trim().toLowerCase();
  return DAYS.some((d) =>
    (schedule.activities[d] ?? []).some(
      (t) => t.recurrence?.type === "once" && t.recurrence.dateISO >= todayISO && (t.continuesTaskId === root || t.title.trim().toLowerCase() === name),
    ),
  );
}

function draftFixes(schedule: Schedule, insights: readonly Insight[], dates: string[], weekStart: string, todayISO: string): { changes: WeekChange[]; after: Schedule } {
  const changes: WeekChange[] = [];
  let after = schedule;
  for (const insight of insights) {
    const fix = insight.suggestion;
    if (changes.length >= MAX_FIXES) break;
    if (!fix || !isAppliable(fix) || isInsightDismissed(schedule, insight.id, todayISO) || isInsightDismissed(schedule, insight.id, weekStart)) continue;
    const reason = insight.detail.replace(/\.$/, "");
    if (fix.kind === "pause_plan") {
      const plan = schedule.plans.find((p) => p.id === fix.planId);
      if (plan) changes.push({ id: insight.id, group: "pause", kind: "fix", on: true, insight, title: `Pause ${plan.title}`, reason });
    } else {
      const start = toScheduleDayMinutes(parseTimeToMinutes(fix.to.startTime) ?? 0);
      const minutes = taskDurationMinutes(fix.to);
      const task = DAYS.flatMap((d) => schedule.activities[d] ?? []).find((t) => t.id === fix.taskId);
      if (!task) continue;
      // Insights checked its next dates; this week's have to be free too, beside the other fix.
      const runs = dates.filter((iso) => bucket(schedule, iso).some((t) => t.id === fix.taskId && isTaskScheduledOn(t, iso, true, trackingScope(schedule.preferences))));
      if (fix.kind === "retime" && !runs.every((iso) => isFree(schedule, iso, start, minutes, fix.taskId) && isFree(after, iso, start, minutes, fix.taskId))) continue;
      const title = fix.kind === "retime" ? `${task.title} to ${clock(start)}` : `${task.title} down to ${formatDuration(minutes)}`;
      changes.push({ id: insight.id, group: "better_times", kind: "fix", on: true, insight, title: `${title}, every time it repeats`, reason });
    }
    after = applySuggestion(after, insight, todayISO);
  }
  return { changes, after };
}

function draftLeftOvers(schedule: Schedule, fixed: Schedule, dates: string[], todayISO: string): LeftOver[] {
  const declined = new Set(schedule.preferences?.acknowledgedAttention ?? []);
  const load = new Map(dates.map((iso) => [iso, plannedMinutesOn(schedule, iso)]));
  const taken: { iso: string; from: number; to: number }[] = [];
  const out: LeftOver[] = [];

  const place = ({ task, dateISO: missedISO, stepsLeft }: MissedTask) => {
    const minutes = taskDurationMinutes(task);
    if (!task.allDay && (minutes <= 0 || isMultiSlot(task))) return;
    const usual = task.allDay ? null : toScheduleDayMinutes(parseTimeToMinutes(getSlots(task)[0].startTime) ?? EARLIEST);
    for (const iso of [...dates].sort((a, b) => load.get(a)! - load.get(b)! || a.localeCompare(b))) {
      let start: number | null = null;
      if (usual !== null) {
        const fits = (s: number) =>
          isFree(schedule, iso, s, minutes) && isFree(fixed, iso, s, minutes) && !taken.some((t) => t.iso === iso && s < t.to && t.from < s + minutes);
        if (fits(usual)) start = usual;
        for (let s = EARLIEST; start === null && s + minutes <= LATEST; s += 15) if (fits(s)) start = s;
        if (start === null) continue;
        taken.push({ iso, from: start, to: start + minutes });
      }
      load.set(iso, load.get(iso)! + minutes);
      const day = FULL[dayOf(missedISO)];
      out.push({
        id: `left:${task.id}|${missedISO}`, group: "left_over", kind: "place", on: true, title: task.title,
        reason: stepsLeft ? `${stepsLeft} ${stepsLeft === 1 ? "step" : "steps"} left from ${day}` : `Not done on ${day}`,
        task, missedISO, dateISO: iso, start, minutes,
      });
      return;
    }
  };

  for (const m of selectNeedsAttention(schedule, todayISO, dayOf(todayISO)).missedTasks) {
    if (out.length >= MAX_LEFT_OVER) break;
    if (!isOneOffTask(m.task) || declined.has(missDismissedKey(m.task.id, m.dateISO)) || alreadyAhead(schedule, m.task, todayISO)) continue;
    if (out.some((c) => c.task.id === m.task.id)) continue;
    place(m);
  }
  return out;
}

function draftCuts(schedule: Schedule, report: ReturnType<typeof analyzeExecution>, over: number, dates: string[], weekStart: string, todayISO: string, busyIds: ReadonlySet<string>, room: number): WeekChange[] {
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const near = addDaysToISO(todayISO, MILESTONE_DAYS);
  const guarded = new Set(schedule.milestones.filter((m) => m.status !== "completed" && m.plannedEndDate >= todayISO && m.plannedEndDate <= near).map((m) => m.planId));
  const scope = trackingScope(schedule.preferences);
  const runsOn = (id: string, iso: string) => bucket(schedule, iso).find((t) => t.id === id && isTaskScheduledOn(t, iso, true, scope));

  const candidates = report.taskStats
    .filter((s) => s.rate !== null && s.rate < KEPT_RATE && !busyIds.has(s.taskId) && !isOneOffTask(s.task) && !s.task.allDay && isTrackedTask(s.task) && isTaskRunning(s.task, plansById) && !(s.task.planId && guarded.has(s.task.planId)))
    .map((s) => {
      const all = weekDates(weekStart).filter((iso) => runsOn(s.taskId, iso));
      const rateOn = (iso: string) => {
        const t = s.byWeekday[dayOf(iso)];
        return t?.resolved ? t.completed / t.resolved : s.rate!;
      };
      // Worst days first, and always one session left in the week.
      const open = all.filter((iso) => dates.includes(iso)).sort((a, b) => rateOn(a) - rateOn(b) || a.localeCompare(b));
      return { s, open: open.slice(0, Math.max(0, all.length - 1)) };
    })
    .filter((c) => c.open.length > 0 && c.s.durationMinutes > 0)
    .sort((a, b) => a.s.rate! - b.s.rate! || b.s.durationMinutes - a.s.durationMinutes);

  const out: WeekChange[] = [];
  let extras = 0;
  for (const { s, open } of candidates) {
    if (out.length >= room) break;
    const needed = over > 0;
    if (!needed && ++extras > MAX_EXTRA_CUTS) break;
    const dates = needed ? open.slice(0, Math.ceil(over / s.durationMinutes)) : open.slice(0, 1);
    dates.sort();
    over -= dates.length * s.durationMinutes;
    out.push({
      id: `skip:${s.taskId}`, group: "lighter", kind: "skip", on: needed, taskId: s.taskId, dates,
      title: `Skip ${s.task.title}, ${list(dates.map(shortDay))}`,
      reason: `Done ${s.completed} of the last ${s.resolved}`,
    });
  }
  return out;
}

const ORDER: WeekGroup[] = ["left_over", "lighter", "better_times", "pause"];

export function draftWeek(schedule: Schedule, now: Date = new Date()): WeekDraft {
  const todayISO = localISODate(now);
  const { weekStart, isNextWeek } = draftWeekFor(now);
  const scope = trackingScope(schedule.preferences);
  const dates = weekDates(weekStart).filter((iso) => iso > todayISO && !isOffTracking(scope, iso));
  const planned = total(dayMinutes(schedule, weekStart, now));
  const capacity = computeCapacityModel(schedule, now);
  const usual = capacity.hasEnoughData && capacity.sustainedWeeklyMinutes ? capacity.sustainedWeeklyMinutes : null;
  const draft: WeekDraft = { weekStart, isNextWeek, dates, changes: [], planned, usual };
  if (dates.length === 0) return draft;

  const report = analyzeExecution(schedule, now);
  const fixes = draftFixes(schedule, report.all.filter((i) => i.tone !== "win"), dates, weekStart, todayISO);
  const left = draftLeftOvers(schedule, fixes.after, dates, todayISO);
  const soFar: WeekChange[] = [...left, ...fixes.changes];

  let cuts: WeekChange[] = [];
  if (usual !== null) {
    const after = applyWeek(schedule, soFar, now);
    const asks = total(dayMinutes(after, weekStart, now));
    if (asks >= usual * STRETCH_RATIO) {
      const fixed = new Set(fixes.changes.flatMap((c) => (c.kind === "fix" && c.insight.subjectId ? [c.insight.subjectId] : [])));
      cuts = draftCuts(after, report, asks - usual * LIGHT_RATIO, dates, weekStart, todayISO, fixed, MAX_CHANGES - soFar.length);
    }
  }
  draft.changes = [...soFar, ...cuts].sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group));
  return draft;
}

// ── Saying it ────────────────────────────────────────────────────────────────

/** "Tue 5:00–5:30 PM", or "Tue, any time". */
export function sayPlacement(c: Pick<LeftOver, "dateISO" | "start" | "minutes">): string {
  return c.start === null ? `${shortDay(c.dateISO)}, any time` : `${shortDay(c.dateISO)} ${sayTime(c.start, c.minutes)}`;
}

/** What a chosen time runs into, other than what the draft itself would move. */
export function placementClash(schedule: Schedule, c: LeftOver): string | null {
  if (c.start === null || isFree(schedule, c.dateISO, c.start, c.minutes)) return null;
  const start = c.start;
  const hit = bucket(schedule, c.dateISO).find((t) => {
    if (!isTaskScheduledOn(t, c.dateISO, true, trackingScope(schedule.preferences))) return false;
    const on = resolveOccurrence(t, c.dateISO);
    return !on.allDay && getSlots(on).some((slot) => {
      const [a, b] = [parseTimeToMinutes(slot.startTime), parseTimeToMinutes(slot.endTime)];
      if (a === null || b === null) return false;
      const from = toScheduleDayMinutes(a);
      return start < from + (b > a ? b - a : b - a + 1440) && from < start + c.minutes;
    });
  });
  return hit ? `Overlaps ${resolveOccurrence(hit, c.dateISO).title}` : "Outside your free time";
}

/** The Assistant's answer when there's nothing to change. */
export function weekIsFine({ planned, usual, isNextWeek }: WeekDraft): string {
  const which = isNextWeek ? "Next week" : "This week";
  if (planned === 0) return `${which} has nothing planned yet. Tell me what you'd like to fit in.`;
  const compare = usual === null ? "" : planned >= usual * STRETCH_RATIO ? `, more than the ${formatDuration(usual)} you usually finish, but it's all work you keep up with or can't wait` : planned >= usual * 0.85 ? ", about what you usually finish" : `, less than the ${formatDuration(usual)} you usually finish`;
  return `${which} looks fine as it is: ${formatDuration(planned)} planned${compare}.`;
}

const PLAN_WEEK = /^(?:(?:can|could|would) you |please |help me |let'?s )*(?:plan|draft|prep|prepare|organi[sz]e|sort(?: out)?|look over|set up)(?: out)? (?:my|the|this|next|our|the rest of (?:my|the|this))(?: (?:coming|next|whole|upcoming))? week(?: ahead| out)?(?: for me)?(?: please)?$/i;

/** "Plan my week", and nothing more: "plan next week's trip" is something else. */
export function asksForWeekPlan(text: string): boolean {
  return PLAN_WEEK.test(text.trim().replace(/[’`]/g, "'").replace(/[\s.!?]+$/, ""));
}

// ── Answering ────────────────────────────────────────────────────────────────

/** The chosen changes, made. Nothing is remembered: see `acceptWeek`. */
export function applyWeek(schedule: Schedule, changes: readonly WeekChange[], now: Date = new Date()): Schedule {
  const todayISO = localISODate(now);
  return changes.reduce((s, c) => {
    switch (c.kind) {
      case "place":
        return rescheduleMissedTaskOnce(s, c.task, c.missedISO, c.dateISO, (c.start ?? 0) % 1440);
      case "skip":
        return c.dates.reduce((x, iso) => setTaskException(c.taskId, iso, { skipped: true })(x), s);
      case "fix":
        return applySuggestion(s, c.insight, todayISO);
    }
  }, schedule);
}

const answeredKey = (weekStart: string) => `week-draft|${weekStart}`;

export function isWeekAnswered(schedule: Schedule, weekStart: string): boolean {
  return (schedule.preferences?.acknowledgedAttention ?? []).includes(answeredKey(weekStart));
}

/** Make the ticked changes. What was left unticked stays quiet through that week, everywhere. */
export function acceptWeek(schedule: Schedule, draft: WeekDraft, ticked: readonly WeekChange[], now: Date = new Date()): Schedule {
  const todayISO = localISODate(now);
  const kept = new Set(ticked.map((c) => c.id));
  const quiet = draft.changes.filter((c) => !kept.has(c.id)).flatMap((c) => {
    if (c.kind === "place") return [missDismissedKey(c.task.id, c.missedISO)];
    return c.kind === "fix" ? [insightDismissKey(c.insight.id, todayISO), insightDismissKey(c.insight.id, draft.weekStart)] : [];
  });
  return appendAttentionKeys(applyWeek(schedule, ticked, now), [answeredKey(draft.weekStart), ...quiet], todayISO);
}

/** Hide the draft for that week. Nothing on the schedule changes. */
export function declineWeek(schedule: Schedule, weekStart: string, now: Date = new Date()): Schedule {
  return appendAttentionKeys(schedule, [answeredKey(weekStart)], localISODate(now));
}
