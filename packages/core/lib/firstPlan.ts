/**
 * A new user's first minute. One question, "What do you want to get done?",
 * becomes a plan with work already in it and one small step for today.
 *
 * That step is untimed and dated today, so it can be done whatever the hour or
 * the weekday. The starter's own tasks begin tomorrow: a 6 AM workout added at
 * 8 PM would otherwise be a miss before the user has done anything.
 *
 * Pure and React-free.
 */

import type { DayKey, Plan, Schedule, Task } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { colorFromIcon } from "./colorSystem";
import { addDaysToISO, localISODate } from "./dateUtils";
import { uid } from "./id";
import { isPlanRunning } from "./planLifecycle";
import { TEMPLATES, applyTemplate, type Template, type TemplateTask } from "./templates";

/** How long a plan runs when the user's own words are all there is to go on. */
export const FIRST_PLAN_DAYS = 30;

export interface FirstPlanStarter {
  id: string;
  /** What the chip says, and the plan's name when it's tapped. */
  label: string;
  /** Something small enough to do right now. */
  firstStep: string;
  template: Template;
}

interface StarterCopy {
  id: string;
  label: string;
  firstStep: string;
  words: RegExp;
}

// In matching order: "workout" is fitness before "work" is work.
const COPY: StarterCopy[] = [
  {
    id: "morning-fitness", label: "Get fit", firstStep: "Lay out your workout clothes",
    words: /\b(fit|fitness|gym|work ?outs?|exercis\w*|muscles?|strength|stronger|lose weight)\b/i,
  },
  {
    id: "study-plan", label: "Learn something new", firstStep: "List what you want to learn",
    words: /\b(learn\w*|study\w*|exams?|course|class|language)\b/i,
  },
  {
    id: "coding-project", label: "Finish a coding project", firstStep: "Write down what to build next",
    words: /\b(cod(e|ing)|apps?|website|software|programming)\b/i,
  },
  {
    id: "daily-wellness", label: "Feel calmer", firstStep: "Take ten slow breaths",
    words: /\b(calm\w*|stress\w*|meditat\w*|mindful\w*|relax\w*|anxi\w*)\b/i,
  },
  {
    id: "work-routine", label: "Get organised at work", firstStep: "List your top three priorities",
    words: /\b(work|job|office|productiv\w*|focus)\b/i,
  },
];

export const FIRST_PLAN_STARTERS: FirstPlanStarter[] = COPY.flatMap(({ id, label, firstStep }) => {
  const template = TEMPLATES.find((t) => t.id === id);
  return template ? [{ id, label, firstStep, template }] : [];
});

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
  /** Which of the starter's tasks to add. All when left out. */
  taskIndexes?: readonly number[];
  /** Repeat the first step daily. For a goal with no starter. */
  everyDay?: boolean;
  now?: Date;
}

/** A Schedule updater that adds the plan, its tasks and today's first step. */
export function startFirstPlan(input: FirstPlanInput): (prev: Schedule) => Schedule {
  const now = input.now ?? new Date();
  const todayISO = localISODate(now);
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
    ? applyTemplate(starter.template, { title, taskIndexes: input.taskIndexes, tasksStartInDays: 1, planId, now })
    : (prev: Schedule): Schedule => {
        const plan: Plan = {
          id: planId, title, startDate: todayISO, endDate,
          category: "routine", emoji: "star", color: colorFromIcon("star"), items: [],
        };
        return { ...prev, plans: [...prev.plans, plan] };
      };

  return (prev) => {
    const next = addPlan(prev);
    const activities = { ...next.activities };
    for (const day of stepDays) activities[day] = [...(activities[day] ?? []), step];
    return { ...next, activities };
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
