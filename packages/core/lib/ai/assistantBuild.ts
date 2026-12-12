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
import type { Milestone, Plan, Schedule, Task } from "../scheduleTypes";
import type { ScheduleEntry } from "../scheduleEntry";
import { addDaysToISO } from "../dateUtils";
import { categoryFromIcon, colorFromIcon } from "../colorSystem";
import { ensureCategoryIn } from "../taskCategories";
import { recalculateRoadmapTimeline } from "../roadmapDates";
import { findAvailableSlots } from "../availableSlots";
import { inputToDisplayTime, minutesToInputTime } from "../timeUtils";
import { createGoal } from "../goalMutations";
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
  tasks: TaskPlanDraft[];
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

/** 2-6 milestones, in order, each inside the plan, no two in the same week. */
export function checkMilestones(raw: unknown, weeks: number): MilestoneDraft[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: MilestoneDraft[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const title = capitalise(text(r.title, LIMITS.titleMax));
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

/**
 * Days and one shared start time for each task: the earliest start in the
 * chosen part of the day that is free on every one of its days, counting the
 * tasks this build already placed. With no such gap, the window's start.
 */
export function placeTasks(schedule: Pick<Schedule, "activities" | "preferences">, tasks: TaskPlanDraft[], prefs: SchedulePrefs, startISO: string): TaskPlanDraft[] {
  const [winStart, winEnd] = WINDOWS[prefs.partOfDay];
  const taken: Partial<Record<DayKey, [number, number][]>> = {};
  const offered = spreadDays(prefs.daysPerWeek);
  let rotate = 0;
  return tasks.map((t) => {
    // Pick this task's days out of the ones offered, rotating so tasks share the load.
    const idx = Array.from({ length: t.sessionsPerWeek }, (_, i) => Math.floor((i * offered.length) / t.sessionsPerWeek));
    const days = [...new Set(idx.map((i) => offered[(i + rotate) % offered.length]))].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b));
    rotate += 1;

    const gapsByDay = days.map((day) => ({
      day,
      gaps: findAvailableSlots(schedule.activities[day] ?? [], nextDateOn(day, startISO), schedule.preferences, { minDurationMinutes: t.minutes }),
    }));
    const freeAt = (start: number) =>
      gapsByDay.every(
        ({ day, gaps }) =>
          gaps.some((g) => g.startMinutes <= start && g.endMinutes >= start + t.minutes) &&
          !(taken[day] ?? []).some(([s, e]) => start < e && start + t.minutes > s),
      );
    let start = winStart;
    for (let m = winStart; m + t.minutes <= winEnd; m += 15) {
      if (freeAt(m)) {
        start = m;
        break;
      }
    }
    for (const day of days) (taken[day] ??= []).push([start, start + t.minutes]);
    return {
      ...t,
      days,
      startTime: inputToDisplayTime(minutesToInputTime(start)),
      endTime: inputToDisplayTime(minutesToInputTime(start + t.minutes)),
    };
  });
}

// ── Creating it ──────────────────────────────────────────────────────────────

/**
 * One schedule change for the whole confirmed build: the goal, its plan, the
 * milestones on the plan's roadmap, and each task on its days with its steps.
 * Every task counts toward every milestone (they run the whole plan).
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

    const taskIds = build.tasks.map(() => uid());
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
          linkedActivities: [...taskIds],
          linkedTrackers: [],
          createdAt: now,
          updatedAt: now,
          completionStatus: "pending",
          sortOrder: i,
        } as Milestone;
      }),
      build.startISO,
    );

    const activities = { ...withGoal.activities };
    build.tasks.forEach((t, i) => {
      if (!t.days?.length || !t.startTime || !t.endTime) return;
      const subtasks: ScheduleEntry[] | undefined = t.steps?.length
        ? t.steps.map((s) => ({
            id: uid(),
            task: s.title,
            ...(s.sets || s.reps || s.weight ? { targets: { sets: s.sets, reps: s.reps, weight: s.weight, weightUnit: s.weight ? ("kg" as const) : undefined } } : {}),
            ...(s.minutes ? { timeMinutes: s.minutes } : {}),
          }))
        : undefined;
      const task: Task = {
        id: taskIds[i],
        title: t.title,
        startTime: t.startTime,
        endTime: t.endTime,
        planId,
        categoryId,
        activeFrom: build.startISO,
        ...(subtasks ? { subtasks } : {}),
      } as Task;
      for (const day of t.days) activities[day] = [...(activities[day] ?? []), { ...task }];
    });

    return {
      ...withGoal,
      categories,
      plans: [...withGoal.plans, plan],
      milestones: [...withGoal.milestones, ...milestones],
      activities,
    };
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
