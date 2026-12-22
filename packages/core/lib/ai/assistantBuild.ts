/**
 * The Assistant tab's plan builder: a conversation that turns one sentence
 * ("Run a half marathon by April") into a goal, a plan, its milestones, its
 * weekly tasks and their steps — one step at a time, each confirmed by the
 * user before the next.
 *
 * Who decides what:
 *  - The on-device model drafts words and rough sizes: titles, how many
 *    weeks, milestone order, how many sessions a week and how long.
 *  - These checks keep only drafts that fit: the user's own categories, sane
 *    counts and lengths, milestones inside the plan.
 *  - The app, not the model, picks the days (spread through the week) and the
 *    times (free gaps in the user's real schedule, in the part of the day they
 *    chose). A 3B model is poor at fitting things into a week; the schedule
 *    already knows.
 *  - Nothing is created until the user says so: `applyAssistantBuild` turns
 *    the confirmed build into one schedule change.
 *
 * Pure and React-free.
 */

import { DAYS, type DayKey } from "../scheduleConstants";
import type { Milestone, Plan, ProgressTracker, Schedule, Task } from "../scheduleTypes";
import type { MeasureDraft, PhaseDraft } from "./assistantPhases";
import type { ScheduleEntry } from "../scheduleEntry";
import { addDaysToISO } from "../dateUtils";
import { categoryFromIcon, colorFromIcon } from "../colorSystem";
import { ensureCategoryIn } from "../taskCategories";
import { recalculateRoadmapTimeline } from "../roadmapDates";
import { findAvailableSlots } from "../availableSlots";
import { inputToDisplayTime, minutesToInputTime } from "../timeUtils";
import { createGoal, setGoalTarget } from "../goalMutations";
import { uid } from "../id";
import type { StepDraft } from "./onDeviceChecks";

// ── Drafts ───────────────────────────────────────────────────────────────────

/** Icons a plan may take when none of the user's categories fits. */
export const PLAN_ICONS = ["run", "barbell", "book", "school", "brain", "code", "briefcase", "sleep", "star"] as const;
export type PlanIcon = (typeof PLAN_ICONS)[number];

export interface GoalDraft {
  goalTitle: string;
  planTitle: string;
  /** One sentence on what the plan works toward. */
  summary: string;
  weeks: number;
  /** One of the user's categories, when one fits. */
  categoryId?: string;
  /** Else the kind of work, which picks or creates a category. */
  icon: PlanIcon;
}

export interface MilestoneDraft {
  title: string;
  /** Week of the plan it should be reached by (1-based). */
  week: number;
  /** Where the plan's measure should be by then, when it has one. */
  target?: number;
}

export interface TaskPlanDraft {
  title: string;
  sessionsPerWeek: number;
  minutes: number;
  /** Filled in by the app: the days and the time it lands on. */
  days?: DayKey[];
  startTime?: string; // "07:00 AM"
  endTime?: string;
  /** Filled in at the steps stage. */
  steps?: StepDraft[];
}

export type PartOfDay = "morning" | "midday" | "evening";

export interface SchedulePrefs {
  daysPerWeek: number;
  partOfDay: PartOfDay;
}

export interface AssistantBuild {
  goal: GoalDraft;
  prefs: SchedulePrefs;
  milestones: MilestoneDraft[];
  /** Sessions for the whole plan, when there are no phases. */
  tasks: TaskPlanDraft[];
  /** Sessions per milestone, aligned with `milestones` (assistantPhases.ts). */
  phases?: PhaseDraft[];
  /** What the plan measures, for a progress tracker. */
  measure?: MeasureDraft;
  /** First day of the plan. */
  startISO: string;
}

// ── Checks ───────────────────────────────────────────────────────────────────

const LIMITS = {
  titleMax: 60,
  summaryMax: 160,
  weeks: [2, 52] as const,
  milestones: [2, 6] as const,
  tasks: [1, 4] as const,
  sessions: [1, 7] as const,
  minutes: [10, 180] as const,
};

function text(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v.replace(/\s+/g, " ").trim().replace(/^["'“]+|["'”]+$/g, "").replace(/[.。]+$/, "").slice(0, max).trim();
}

function whole(v: unknown, [lo, hi]: readonly [number, number]): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}

function capitalise(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

export function checkGoalDraft(raw: unknown, ctx: { categoryIds: string[] }): GoalDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const goalTitle = capitalise(text(r.goalTitle, LIMITS.titleMax));
  if (!goalTitle) return null;
  const planTitle = capitalise(text(r.planTitle, LIMITS.titleMax)) || goalTitle;
  const icon = (PLAN_ICONS as readonly string[]).includes(r.icon as string) ? (r.icon as PlanIcon) : "star";
  const draft: GoalDraft = {
    goalTitle,
    planTitle,
    summary: capitalise(text(r.summary, LIMITS.summaryMax)),
    weeks: whole(r.weeks, LIMITS.weeks) ?? 8,
    icon,
  };
  if (typeof r.categoryId === "string" && ctx.categoryIds.includes(r.categoryId)) draft.categoryId = r.categoryId;
  return draft;
}

/** "Week 4: Weigh 76 kg": the card shows the week itself. */
const WEEK_LABEL = /^week \d+ ?[:.–—-] ?/i;

/** 2-6 milestones, in order, each inside the plan, no two in the same week. */
export function checkMilestones(raw: unknown, weeks: number): MilestoneDraft[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: MilestoneDraft[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const title = capitalise(text(r.title, LIMITS.titleMax).replace(WEEK_LABEL, ""));
    const week = whole(r.week, [1, weeks]);
    if (!title || week === undefined || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    out.push({ title, week });
  }
  out.sort((a, b) => a.week - b.week);
  // Two milestones due the same week: push the later one on, inside the plan.
  for (let i = 1; i < out.length; i++) {
    if (out[i].week <= out[i - 1].week) out[i].week = Math.min(weeks, out[i - 1].week + 1);
  }
  const unique = out.filter((m, i) => i === 0 || m.week > out[i - 1].week).slice(0, LIMITS.milestones[1]);
  // The last milestone is the goal itself: it lands at the end of the plan.
  if (unique.length) unique[unique.length - 1].week = weeks;
  return unique.length >= LIMITS.milestones[0] ? unique : [];
}

/** 1-4 weekly tasks with sane counts; sessions never exceed the days offered. */
export function checkTaskPlans(raw: unknown, prefs: SchedulePrefs): TaskPlanDraft[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: TaskPlanDraft[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const title = capitalise(text(r.title, LIMITS.titleMax));
    if (!title || seen.has(title.toLowerCase())) continue;
    seen.add(title.toLowerCase());
    const sessions = Math.min(prefs.daysPerWeek, whole(r.sessionsPerWeek, LIMITS.sessions) ?? 1);
    const minutes = Math.round((whole(r.minutes, LIMITS.minutes) ?? 30) / 5) * 5;
    out.push({ title, sessionsPerWeek: sessions, minutes });
    if (out.length === LIMITS.tasks[1]) break;
  }
  return out;
}

// ── Days and times (the app's job) ───────────────────────────────────────────

/**
 * `n` days spread through the week, starting `offset` days in, so a second
 * task fills the gaps the first left: 3 → Mon Wed Fri, then 2 → Tue Thu.
 */
export function spreadDays(n: number, offset = 0): DayKey[] {
  const count = Math.max(1, Math.min(7, n));
  const picks = new Set<number>();
  for (let i = 0; i < count; i++) {
    let idx = (Math.floor((i * 7) / count) + offset) % 7;
    while (picks.has(idx)) idx = (idx + 1) % 7;
    picks.add(idx);
  }
  return [...picks].sort((a, b) => a - b).map((i) => DAYS[i]);
}

const WINDOWS: Record<PartOfDay, [number, number]> = {
  morning: [6 * 60, 11 * 60],
  midday: [11 * 60, 15 * 60],
  evening: [17 * 60, 21 * 60 + 30],
};

function nextDateOn(day: DayKey, fromISO: string): string {
  const d = new Date(`${fromISO}T12:00:00Z`).getUTCDay();
  const from = (d + 6) % 7;
  return addDaysToISO(fromISO, (DAYS.indexOf(day) - from + 7) % 7);
}

export type Taken = Partial<Record<DayKey, [number, number][]>>;

/**
 * The earliest start, in 15-minute steps inside `window`, that is free on
 * every one of `days` (their next dates from `startISO`) and clear of what's
 * in `taken`. Null when nothing fits.
 */
export function firstFreeStart(
  schedule: Pick<Schedule, "activities" | "preferences">,
  days: readonly DayKey[],
  minutes: number,
  window: [number, number],
  startISO: string,
  taken: Taken = {},
): number | null {
  const gapsByDay = days.map((day) => ({
    day,
    gaps: findAvailableSlots(schedule.activities[day] ?? [], nextDateOn(day, startISO), schedule.preferences, { minDurationMinutes: minutes }),
  }));
  const freeAt = (start: number) =>
    gapsByDay.every(
      ({ day, gaps }) =>
        gaps.some((g) => g.startMinutes <= start && g.endMinutes >= start + minutes) &&
        !(taken[day] ?? []).some(([s, e]) => start < e && start + minutes > s),
    );
  for (let m = window[0]; m + minutes <= window[1]; m += 15) if (freeAt(m)) return m;
  return null;
}

export function displayTime(minutes: number): string {
  return inputToDisplayTime(minutesToInputTime(minutes));
}

/**
 * `n` of the offered days for one task: the least-loaded first, and among
 * equals the one farthest (round the week) from the days already picked, so
 * 2 easy runs + 1 long run on Mon/Wed/Fri become Mon Wed + Fri, not Wed twice.
 */
export function pickDays(offered: readonly DayKey[], load: ReadonlyMap<DayKey, number>, n: number): DayKey[] {
  const picked: DayKey[] = [];
  const gap = (d: DayKey) =>
    picked.length ? Math.min(...picked.map((p) => { const x = Math.abs(DAYS.indexOf(p) - DAYS.indexOf(d)); return Math.min(x, 7 - x); })) : 0;
  for (let i = 0; i < Math.min(n, offered.length); i++) {
    const best = offered
      .filter((d) => !picked.includes(d))
      .sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0) || gap(b) - gap(a) || DAYS.indexOf(a) - DAYS.indexOf(b))[0];
    if (best) picked.push(best);
  }
  return picked.sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));
}

/**
 * Days and one shared start time for each task: the earliest start in the
 * chosen part of the day that is free on every one of its days, counting the
 * tasks this build already placed. With no such gap, the window's start.
 * A task that already has days and a time (set by hand) keeps them.
 */
export function placeTasks(schedule: Pick<Schedule, "activities" | "preferences">, tasks: TaskPlanDraft[], prefs: SchedulePrefs, startISO: string): TaskPlanDraft[] {
  const window = WINDOWS[prefs.partOfDay];
  const taken: Taken = {};
  const offered = spreadDays(prefs.daysPerWeek);
  const load = new Map<DayKey, number>(offered.map((d) => [d, 0]));
  return tasks.map((t) => {
    const days = pickDays(offered, load, t.sessionsPerWeek);
    for (const d of days) load.set(d, (load.get(d) ?? 0) + 1);
    const start = firstFreeStart(schedule, days, t.minutes, window, startISO, taken) ?? window[0];
    for (const day of days) (taken[day] ??= []).push([start, start + t.minutes]);
    return { ...t, days, startTime: displayTime(start), endTime: displayTime(start + t.minutes) };
  });
}

// ── Creating it ──────────────────────────────────────────────────────────────

function subtasksFor(t: TaskPlanDraft): ScheduleEntry[] | undefined {
  return t.steps?.length
    ? t.steps.map((s) => ({
        id: uid(),
        task: s.title,
        ...(s.sets || s.reps || s.weight ? { targets: { sets: s.sets, reps: s.reps, weight: s.weight, weightUnit: s.weight ? ("kg" as const) : undefined } } : {}),
        ...(s.minutes ? { timeMinutes: s.minutes } : {}),
      }))
    : undefined;
}

/**
 * Steps added after the plan exists: each of the plan's sessions with that
 * title gets them, on every day it repeats, unless it already has steps.
 */
export function applySteps(planId: string, stepsByTitle: Record<string, StepDraft[]>): (prev: Schedule) => Schedule {
  return (prev) => {
    const made = new Map<string, ScheduleEntry[]>();
    const activities = { ...prev.activities };
    for (const day of Object.keys(activities) as DayKey[]) {
      activities[day] = (activities[day] ?? []).map((task) => {
        const steps = task.planId === planId && !task.subtasks?.length ? stepsByTitle[task.title] : undefined;
        if (!steps?.length) return task;
        if (!made.has(task.id)) made.set(task.id, subtasksFor({ title: task.title, sessionsPerWeek: 1, minutes: 0, steps } as TaskPlanDraft) ?? []);
        return { ...task, subtasks: made.get(task.id)!.map((s) => ({ ...s })) };
      });
    }
    return made.size ? { ...prev, activities } : prev;
  };
}

/**
 * One schedule change for the whole confirmed build: the goal, its plan, the
 * milestones on the plan's roadmap, and the sessions on their days with their
 * steps. With phases, each phase's sessions run from the day after the
 * previous milestone to their own milestone, and count toward it; without,
 * the sessions run the whole plan and count toward every milestone. With a
 * measure, the plan gets a progress tracker and each milestone its target.
 */
export function applyAssistantBuild(build: AssistantBuild): (prev: Schedule) => Schedule {
  return (prev) => {
    const withGoal = createGoal(prev, {
      title: build.goal.goalTitle,
      description: build.goal.summary || undefined,
      startDate: build.startISO,
      targetDate: addDaysToISO(build.startISO, build.goal.weeks * 7),
    });
    const goalId = withGoal.goals?.[withGoal.goals.length - 1]?.id;

    const categories = [...withGoal.categories];
    const existing = build.goal.categoryId ? categories.find((c) => c.id === build.goal.categoryId) : undefined;
    const icon = existing?.icon ?? build.goal.icon;
    const categoryId = existing?.id ?? ensureCategoryIn(categories, build.goal.icon);

    const planId = uid();
    const plan: Plan = {
      id: planId,
      title: build.goal.planTitle,
      description: build.goal.summary || undefined,
      startDate: build.startISO,
      endDate: addDaysToISO(build.startISO, build.goal.weeks * 7),
      category: categoryFromIcon(icon),
      emoji: icon,
      color: existing?.color ?? colorFromIcon(icon),
      items: [],
      goalId,
    };

    // What runs when: one group per phase, or one group for the whole plan.
    const groups: { sessions: TaskPlanDraft[]; from: string; until?: string }[] = build.phases?.length
      ? build.phases.map((p, i) => ({
          sessions: p.sessions,
          from: i === 0 ? build.startISO : addDaysToISO(build.startISO, build.milestones[i - 1].week * 7),
          until: addDaysToISO(build.startISO, (build.milestones[i]?.week ?? build.goal.weeks) * 7 - 1),
        }))
      : [{ sessions: build.tasks, from: build.startISO }];
    const groupIds = groups.map((g) => g.sessions.map(() => uid()));
    const allIds = groupIds.flat();

    const tracker: ProgressTracker | undefined = build.measure
      ? {
          id: uid(),
          planId,
          ...(goalId ? { goalId } : {}),
          title: build.measure.label,
          type: "number",
          unit: build.measure.unit,
          goalDirection: build.measure.goal >= build.measure.start ? "increase_good" : "decrease_good",
          goalValue: build.measure.goal,
          startingValue: build.measure.start,
          cadence: "weekly",
        }
      : undefined;

    const now = new Date().toISOString();
    const milestones = recalculateRoadmapTimeline(
      build.milestones.map((m, i): Milestone => {
        const prevWeek = i === 0 ? 0 : build.milestones[i - 1].week;
        return {
          id: uid(),
          planId,
          title: m.title,
          startDate: build.startISO,
          plannedDurationDays: Math.max(1, (m.week - prevWeek) * 7),
          plannedEndDate: build.startISO,
          status: "upcoming",
          linkedActivities: build.phases?.length ? [...(groupIds[i] ?? [])] : [...allIds],
          linkedTrackers: tracker ? [tracker.id] : [],
          ...(tracker && m.target !== undefined ? { trackerTargets: { [tracker.id]: m.target } } : {}),
          createdAt: now,
          updatedAt: now,
          completionStatus: "pending",
          sortOrder: i,
        } as Milestone;
      }),
      build.startISO,
    );

    const activities = { ...withGoal.activities };
    groups.forEach((g, gi) => {
      g.sessions.forEach((t, i) => {
        if (!t.days?.length || !t.startTime || !t.endTime) return;
        const subtasks = subtasksFor(t);
        const task: Task = {
          id: groupIds[gi][i],
          title: t.title,
          startTime: t.startTime,
          endTime: t.endTime,
          planId,
          categoryId,
          activeFrom: g.from,
          ...(g.until ? { activeUntil: g.until } : {}),
          ...(subtasks ? { subtasks } : {}),
        } as Task;
        for (const day of t.days) activities[day] = [...(activities[day] ?? []), { ...task }];
      });
    });

    const built = {
      ...withGoal,
      categories,
      plans: [...withGoal.plans, plan],
      milestones: [...withGoal.milestones, ...milestones],
      progressTrackers: tracker ? [...(withGoal.progressTrackers ?? []), tracker] : withGoal.progressTrackers,
      activities,
    };
    if (!goalId || !tracker || tracker.goalValue === undefined) return built;
    return setGoalTarget(built, goalId, {
      kind: "metric",
      trackerId: tracker.id,
      value: tracker.goalValue,
      direction: tracker.goalDirection ?? "increase_good",
    });
  };
}

// ── What the model is told ───────────────────────────────────────────────────

export const GOAL_INSTRUCTIONS =
  "You help someone turn what they want to achieve into a goal and a plan for a personal schedule app. " +
  "goalTitle: the outcome in 3-8 words. planTitle: the plan that gets there, 2-5 words. " +
  "summary: one plain sentence on what the plan works on. weeks: a realistic length for the plan (2-52); use the date they give if any. " +
  "categoryId: one id from the list only if it clearly fits. icon: the kind of work. No hype, no emojis.";

export function buildGoalPrompt(request: string, ctx: { todayISO: string; categories: { id: string; title: string }[] }): string {
  return [
    `Today is ${ctx.todayISO}.`,
    `Their categories: ${ctx.categories.map((c) => `${c.id} = ${c.title}`).join("; ") || "none"}`,
    `What they want: ${request.trim()}`,
  ].join("\n");
}

export const MILESTONE_INSTRUCTIONS =
  "You split a plan into 3-5 milestones: checkpoints someone can tell they have reached. " +
  "Each title is short (3-8 words) and concrete, e.g. 'Run 10 km without stopping'. " +
  "week: the week of the plan it should be reached by. The last one is the goal itself, in the final week.";

export function buildMilestonePrompt(goal: GoalDraft): string {
  return [`Goal: ${goal.goalTitle}`, `Plan: ${goal.planTitle} — ${goal.summary}`, `Length: ${goal.weeks} weeks`].join("\n");
}

export const TASK_PLAN_INSTRUCTIONS =
  "You choose the 1-3 kinds of weekly session that make a plan work. " +
  "Each title is short (2-5 words) and names the activity, e.g. 'Easy run', 'Vocabulary drills'. " +
  "sessionsPerWeek: how many times a week. minutes: how long each session takes. " +
  "Together they must fit in the days a week given. Do not choose days or times.";

export function buildTaskPlanPrompt(goal: GoalDraft, milestones: MilestoneDraft[], prefs: SchedulePrefs): string {
  return [
    `Goal: ${goal.goalTitle}`,
    `Plan: ${goal.planTitle} — ${goal.summary}`,
    `Milestones: ${milestones.map((m) => `${m.title} (week ${m.week})`).join("; ")}`,
    `They can give it ${prefs.daysPerWeek} days a week, in the ${prefs.partOfDay === "midday" ? "middle of the day" : prefs.partOfDay}.`,
  ].join("\n");
}

/** A change the user typed, applied to the draft they were shown. */
export function buildRevisionPrompt(basePrompt: string, shown: string, change: string): string {
  return `${basePrompt}\n\nYou suggested:\n${shown}\n\nThey asked for this change: ${change.trim()}\nGive the full revised answer.`;
}

// ── How drafts read in the conversation ──────────────────────────────────────

const SHORT: Record<DayKey, string> = { monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun" };

export function describeDays(days: DayKey[]): string {
  if (days.length === 7) return "Every day";
  return days.map((d) => SHORT[d]).join(" ");
}

export function describeMilestones(ms: MilestoneDraft[]): string {
  return ms.map((m) => `${m.title} (week ${m.week})`).join("; ");
}

export function describeTasks(ts: TaskPlanDraft[]): string {
  return ts.map((t) => `${t.title}: ${t.sessionsPerWeek}x a week, ${t.minutes} min`).join("; ");
}

export function describeTime(t: TaskPlanDraft): string {
  const unpad = (s: string) => s.replace(/^0/, "");
  return t.days && t.startTime && t.endTime ? `${describeDays(t.days)} · ${unpad(t.startTime)}–${unpad(t.endTime)}` : `${t.sessionsPerWeek}× a week`;
}
