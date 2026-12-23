/**
 * A new user's first minute. One question, "What do you want to get done?",
 * becomes a goal, with a plan inside it that already has work in it and one small
 * step for today. The two share a name, so the Goals tab shows them as one item.
 *
 * That step is untimed and dated today, so it can be done whatever the hour or
 * the weekday. The starter's own tasks begin tomorrow: a morning workout added at
 * 8 PM would otherwise be a miss before the user has done anything.
 *
 * Pure and React-free.
 */

import type { DayKey, Plan, Schedule, Task } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { colorFromIcon } from "./colorSystem";
import { addDaysToISO, localISODate } from "./dateUtils";
import { createGoal } from "./goalMutations";
import { uid } from "./id";
import { isPlanRunning } from "./planLifecycle";
import { inputToDisplayTime, minutesToInputTime } from "./timeUtils";
import { TEMPLATES, applyTemplate, type Template, type TemplateTask } from "./templates";

/** How long a plan runs when the user's own words are all there is to go on. */
export const FIRST_PLAN_DAYS = 30;

export interface FirstPlanStarter {
  id: string;
  /** What the chip says, and the plan's name when it's tapped. */
  label: string;
  /** Something small enough to do right now. */
  firstStep: string;
  timeOfDay: TimeOfDay;
  /** The task it starts with, then an optional one. Timed by `starterTasks`. */
  tasks: readonly StarterTask[];
  template: Template;
}

/** When in the day the starter's tasks go. The user picks; each starter has a likely one. */
export type TimeOfDay = "morning" | "midday" | "evening";

export const TIMES_OF_DAY: readonly { id: TimeOfDay; label: string; startMinutes: number }[] = [
  { id: "morning", label: "Morning", startMinutes: 8 * 60 },
  { id: "midday", label: "Midday", startMinutes: 12 * 60 + 30 },
  { id: "evening", label: "Evening", startMinutes: 19 * 60 },
];

interface StarterTask {
  title: string;
  minutes: number;
  days: DayKey[];
}

interface StarterCopy {
  id: string;
  label: string;
  firstStep: string;
  words: RegExp;
  description: string;
  timeOfDay: TimeOfDay;
  /** The one task a new plan starts with, small enough for an ordinary day. */
  task: StarterTask;
  /** Offered unticked, for someone who wants more. */
  extra: StarterTask;
  subtasks?: Template["subtasks"];
  milestones?: Template["milestones"];
}

const MON_WED_FRI: DayKey[] = ["monday", "wednesday", "friday"];
const TUE_THU: DayKey[] = ["tuesday", "thursday"];
const WEEKDAYS: DayKey[] = ["monday", "tuesday", "wednesday", "thursday", "friday"];

// In matching order: "workout" is fitness before "work" is work.
//
// The templates these borrow from (lib/templates.ts) are full programmes: two
// hours of study a day, a 6 AM workout all week. Someone choosing one from the
// Templates sheet has seen that. A first plan is lighter, because the second
// day decides whether there is a third.
const COPY: StarterCopy[] = [
  {
    id: "morning-fitness", label: "Get fit", firstStep: "Lay out your workout clothes",
    words: /\b(fit|fitness|gym|work ?outs?|exercis\w*|muscles?|strength|stronger|lose weight)\b/i,
    description: "Three short workouts a week.",
    timeOfDay: "morning",
    task: { title: "Short workout", minutes: 20, days: MON_WED_FRI },
    extra: { title: "Brisk walk", minutes: 20, days: TUE_THU },
    subtasks: [
      { title: "Push-ups, 3 sets", duration: "5m" },
      { title: "Squats, 3 sets", duration: "5m" },
      { title: "Plank hold", duration: "2m" },
    ],
    milestones: [
      { title: "First week done", offsetDays: 7 },
      { title: "30 days in", offsetDays: 30 },
      { title: "Halfway, 45 days", offsetDays: 45 },
      { title: "90 days done", offsetDays: 90 },
    ],
  },
  {
    id: "study-plan", label: "Learn something new", firstStep: "List what you want to learn",
    words: /\b(learn\w*|study\w*|exams?|course|class|language)\b/i,
    description: "A short study session on weekdays.",
    timeOfDay: "evening",
    task: { title: "Study session", minutes: 25, days: WEEKDAYS },
    extra: { title: "Quick review", minutes: 10, days: WEEKDAYS },
  },
  {
    id: "coding-project", label: "Finish a coding project", firstStep: "Write down what to build next",
    words: /\b(cod(e|ing)|apps?|website|software|programming)\b/i,
    description: "Three focused sessions a week.",
    timeOfDay: "evening",
    task: { title: "Work on the project", minutes: 45, days: MON_WED_FRI },
    extra: { title: "Plan the next session", minutes: 10, days: MON_WED_FRI },
    milestones: [
      { title: "First week done", offsetDays: 7 },
      { title: "Main feature working", offsetDays: 21 },
      { title: "First version done", offsetDays: 30 },
    ],
  },
  {
    id: "daily-wellness", label: "Feel calmer", firstStep: "Take ten slow breaths",
    words: /\b(calm\w*|stress\w*|meditat\w*|mindful\w*|relax\w*|anxi\w*)\b/i,
    description: "A few quiet minutes a day.",
    timeOfDay: "morning",
    task: { title: "Short meditation", minutes: 10, days: [...DAYS] },
    extra: { title: "Easy walk", minutes: 15, days: [...DAYS] },
    milestones: [
      { title: "First week done", offsetDays: 7 },
      { title: "Three weeks in", offsetDays: 21 },
      { title: "30 days done", offsetDays: 30 },
    ],
  },
  {
    id: "work-routine", label: "Get organised at work", firstStep: "List your top three priorities",
    words: /\b(work|job|office|productiv\w*|focus)\b/i,
    description: "Ten minutes of planning each workday.",
    timeOfDay: "morning",
    task: { title: "Plan the day", minutes: 10, days: WEEKDAYS },
    extra: { title: "Clear your inbox", minutes: 15, days: WEEKDAYS },
  },
];

const clock = (minutes: number) => inputToDisplayTime(minutesToInputTime(minutes));

/** A starter's tasks at the chosen time, the second straight after the first. */
export function starterTasks(starter: FirstPlanStarter, timeOfDay: TimeOfDay = starter.timeOfDay): TemplateTask[] {
  let at = TIMES_OF_DAY.find((t) => t.id === timeOfDay)!.startMinutes;
  return starter.tasks.map(({ title, minutes, days }) => {
    const startTime = clock(at);
    at += minutes;
    return { title, days, startTime, endTime: clock(at) };
  });
}

export const FIRST_PLAN_STARTERS: FirstPlanStarter[] = COPY.flatMap((copy) => {
  const base = TEMPLATES.find((t) => t.id === copy.id);
  if (!base) return [];
  const { id, label, firstStep, timeOfDay } = copy;
  const template: Template = {
    ...base,
    description: copy.description,
    tasks: [], // starterTasks() fills these in, at the time the user picks
    subtasks: copy.subtasks ?? [],
    milestones: copy.milestones ?? base.milestones,
  };
  return [{ id, label, firstStep, timeOfDay, tasks: [copy.task, copy.extra], template }];
});

/** The tasks ticked to begin with: only the first. */
export const STARTER_DEFAULT_TASKS: readonly number[] = [0];

/** The starter these words point at, or null when none clearly does. */
export function starterFor(text: string): FirstPlanStarter | null {
  const wanted = text.trim();
  const match = wanted && COPY.find((c) => c.label.toLowerCase() === wanted.toLowerCase() || c.words.test(wanted));
  return match ? FIRST_PLAN_STARTERS.find((s) => s.id === match.id) ?? null : null;
}

/** "Every day · 6:00 – 7:00 AM", for a task offered in the preview. */
export function starterTaskWhen(task: TemplateTask): string {
  const days = task.days.length === 7 ? "Every day" : task.days.length === 5 ? "Weekdays" : `${task.days.length} days a week`;
  const tidy = (time: string) => time.replace(/^0/, "");
  const [from, to] = [tidy(task.startTime), tidy(task.endTime)];
  const sameHalf = from.slice(-2) === to.slice(-2);
  return `${days} · ${sameHalf ? from.slice(0, -3) : from} – ${to}`;
}

/** The last day a first plan runs, shown before it is made. */
export function firstPlanEndISO(starter: FirstPlanStarter | null, now: Date = new Date()): string {
  return addDaysToISO(localISODate(now), starter?.template.durationDays ?? FIRST_PLAN_DAYS);
}

/** Nothing planned at all: the only time the question is asked. */
export function needsFirstPlan(schedule: Schedule): boolean {
  return (
    schedule.plans.length === 0 &&
    (schedule.routines?.length ?? 0) === 0 &&
    (schedule.goals?.length ?? 0) === 0 &&
    !Object.values(schedule.activities).some((tasks) => (tasks?.length ?? 0) > 0)
  );
}

export interface FirstPlanInput {
  title: string;
  firstStep: string;
  starterId: string | null;
  /** Which of the starter's tasks to add. STARTER_DEFAULT_TASKS when left out. */
  taskIndexes?: readonly number[];
  /** When those tasks happen. The starter's own when left out. */
  timeOfDay?: TimeOfDay;
  /** Repeat the first step daily. For a goal with no starter. */
  everyDay?: boolean;
  now?: Date;
}

/** A Schedule updater that adds the goal, its plan and tasks, and today's first step. */
export function startFirstPlan(input: FirstPlanInput): (prev: Schedule) => Schedule {
  const now = input.now ?? new Date();
  const todayISO = localISODate(now);
  // Made once, out here: React may run the updater twice.
  const goalId = uid();
  const planId = uid();
  const title = input.title.trim();
  const starter = FIRST_PLAN_STARTERS.find((s) => s.id === input.starterId) ?? null;
  const endDate = firstPlanEndISO(starter, now);

  const step: Task = {
    id: uid(),
    title: input.firstStep.trim(),
    startTime: "",
    endTime: "",
    planId,
    subtasks: [], // its own empty list, or it would borrow the starter's checklist
    ...(input.everyDay ? {} : { recurrence: { type: "once" as const, dateISO: todayISO } }),
    activeFrom: todayISO,
    activeUntil: endDate,
  };
  const todayKey: DayKey = DAYS[(now.getDay() + 6) % 7];
  const stepDays = input.everyDay ? DAYS : [todayKey];

  const addPlan = starter
    ? applyTemplate({ ...starter.template, tasks: starterTasks(starter, input.timeOfDay) }, { title, taskIndexes: input.taskIndexes ?? STARTER_DEFAULT_TASKS, tasksStartInDays: 1, planId, now })
    : (prev: Schedule): Schedule => {
        const plan: Plan = {
          id: planId, title, startDate: todayISO, endDate,
          category: "routine", emoji: "star", color: colorFromIcon("star"), items: [],
        };
        return { ...prev, plans: [...prev.plans, plan] };
      };

  return (prev) => {
    // No target date: the user hasn't set one.
    const next = addPlan(createGoal(prev, { title }, goalId));
    const plans = next.plans.map((p) => (p.id === planId ? { ...p, goalId } : p));
    const activities = { ...next.activities };
    for (const day of stepDays) activities[day] = [...(activities[day] ?? []), step];
    // The record starts today. Left to the first rollover, a first visit shorter
    // than a minute would leave the days after it unrecorded, and the week
    // would read 100%.
    const preferences = { ...next.preferences, lastRolloverISO: next.preferences?.lastRolloverISO ?? todayISO };
    return { ...next, plans, activities, preferences };
  };
}

/**
 * The plan a new task starts on: the user's only plan, while nothing at all is
 * scheduled. After that a new task starts with none (lib/taskGuess.ts).
 */
export function defaultPlanForNewTask(schedule: Schedule): string | null {
  const [plan, ...others] = schedule.plans;
  if (!plan || others.length > 0 || !isPlanRunning(plan)) return null;
  return Object.values(schedule.activities).some((tasks) => (tasks?.length ?? 0) > 0) ? null : plan.id;
}
