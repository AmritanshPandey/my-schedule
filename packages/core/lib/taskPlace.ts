/**
 * Where a task is kept, and the one save behind the task sheet.
 *
 * People choose a goal; they are never asked "plan or routine?". The rule:
 *
 * - repeats with no end: a routine of its own, linked to the goal;
 * - happens once, or repeats until a date: the goal's running plan, the one
 *   whose dates cover it (the latest-ending of several), made if there is none.
 *
 * Changing how a task repeats can move it between the two. It keeps its id and
 * every day of its history, and the whole save is one Schedule update, so one undo.
 *
 * A task added from a plan's or a routine's own page stays where it was put.
 * Pure and React-free.
 */

import { colorFromIcon } from "./colorSystem";
import { addDaysToISO, localISODate } from "./dateUtils";
import { FIRST_PLAN_DAYS, defaultPlanForNewTask } from "./firstPlan";
import { updateGoal, plansForGoal } from "./goalMutations";
import { isListedPlan, listedPlans } from "./goalTarget";
import { uid } from "./id";
import { isPlanRunning } from "./planLifecycle";
import { setPlanWindow } from "./planTaskWindow";
import { goalIdOfTask, planOfTask } from "./planTasks";
import { routineIdForRitual } from "./routineMigration";
import { daysOfTask, tasksOfRoutine, uniqueTasks } from "./routines";
import { DAYS, dayKeyOfISO, type DayKey } from "./scheduleConstants";
import { RITUAL_COLORS, type Plan, type Routine, type Schedule, type TaskCompletionEvent } from "./scheduleTypes";
import { draftToSave } from "./taskDraft/io";
import type { Chip } from "./taskDraft/summary";
import type { DraftSchedule, TaskDraft, TaskSaveData } from "./taskDraft/types";
import { updateTaskDays, updateTaskPerDay } from "./taskMutations";

type Source = Pick<Schedule, "goals" | "plans" | "routines">;

// ── The rule ────────────────────────────────────────────────────────────────

export type TaskPlace =
  | { kind: "none" }
  /** `byRule`: chosen for its goal, not picked by hand. */
  | { kind: "plan"; planId: string; byRule: boolean }
  | { kind: "newPlan"; goalId: string }
  | { kind: "routine"; routineId: string }
  | { kind: "newRoutine"; goalId: string };

/** Whether a schedule goes on with no end. */
function isEndless(s: DraftSchedule): boolean {
  if (s.mode === "once") return false;
  return s.mode === "repeat" ? s.end.kind === "never" : s.untilISO === undefined;
}

/** The first and last date a draft asks for, before any plan bounds it. `last` is absent when it has no end. */
function spanOf(draft: TaskDraft, todayISO: string, taskId?: string): { first: string; last?: string } {
  const { taskDraft } = draftToSave({ ...draft, planId: "", routineId: undefined }, { plans: [], todayISO, taskId });
  if (taskDraft.recurrence?.type === "once") return { first: taskDraft.recurrence.dateISO, last: taskDraft.recurrence.dateISO };
  return { first: taskDraft.activeFrom ?? todayISO, last: taskDraft.activeUntil };
}

const covers = (p: Plan, span: { first: string; last?: string }) =>
  (!p.startDate || p.startDate <= span.first) && (!p.endDate || !span.last || p.endDate >= span.last);

const FAR = "9999-12-31";
const latestFirst = (a: Plan, b: Plan) => (b.endDate ?? FAR).localeCompare(a.endDate ?? FAR);

/** The goal's running plan for these dates: the one it's in, else the latest-ending that covers them, else the nearest fit. */
function runningPlanFor(schedule: Source, goalId: string, span: { first: string; last?: string }, currentId?: string): Plan | undefined {
  const running = plansForGoal(schedule as Schedule, goalId).filter(isPlanRunning).sort(latestFirst);
  const covering = running.filter((p) => covers(p, span));
  return (
    covering.find((p) => p.id === currentId) ??
    covering[0] ??
    running.find((p) => !span.last || !p.endDate || p.endDate >= span.last) ??
    running[0]
  );
}

const samePlace = (a: TaskDraft, b: TaskDraft) =>
  a.planId === b.planId && (a.routineId ?? "") === (b.routineId ?? "") && (a.goalId ?? "") === (b.goalId ?? "");

/** Which plan or routine holds this draft. `loaded` is the draft as an edit opened it. */
export function placeForTask(draft: TaskDraft, schedule: Source, todayISO: string, loaded?: TaskDraft): TaskPlace {
  if (draft.taskType === "commitment") return { kind: "none" };
  const plan = schedule.plans.find((p) => p.id === draft.planId);
  const goalOf = (id?: string) => (id && schedule.goals.some((g) => g.id === id) ? id : undefined);
  const goalId = goalOf(draft.goalId ?? (draft.guessed.has("plan") ? plan?.goalId : undefined));

  // Picked by hand, or already there: it stays, unless an edit changed whether it ends.
  const asked = loaded
    ? !(samePlace(draft, loaded) && isEndless(draft.schedule) !== isEndless(loaded.schedule))
    : !draft.guessed.has("plan");
  if (asked || !goalId) {
    if (draft.routineId) return { kind: "routine", routineId: draft.routineId };
    if (plan) return { kind: "plan", planId: plan.id, byRule: false };
  }
  if (!goalId) return { kind: "none" };
  if (isEndless(draft.schedule)) return { kind: "newRoutine", goalId };
  const target = runningPlanFor(schedule, goalId, spanOf(draft, todayISO), draft.planId);
  return target ? { kind: "plan", planId: target.id, byRule: true } : { kind: "newPlan", goalId };
}

export interface PlaceCheck {
  /** The task runs past this end. Say so, and offer to move it: never cut it short silently. */
  past: { name: string; endISO: string; lastISO: string } | null;
  /** A task with no end of its own stops with its plan, on this date. */
  stops: string | null;
}

/**
 * The draft without a guessed place that ends before the task does. Only a
 * place someone picked is worth a question; a guess just stops being offered,
 * and is back if the day moves to one it covers.
 */
export function withFittingGuess(draft: TaskDraft, schedule: Source, todayISO: string): TaskDraft {
  if (!draft.guessed.has("plan") || !endCheck(draft, schedule, todayISO).past) return draft;
  const guessed = new Set(draft.guessed);
  guessed.delete("plan");
  return { ...draft, planId: "", routineId: undefined, goalId: undefined, guessed };
}

/** What the sheet has to say about a goal's or a plan's end before saving. */
export function placeCheck(draft: TaskDraft, schedule: Source, todayISO: string, loaded?: TaskDraft): PlaceCheck {
  return endCheck(withFittingGuess(draft, schedule, todayISO), schedule, todayISO, loaded);
}

function endCheck(draft: TaskDraft, schedule: Source, todayISO: string, loaded?: TaskDraft): PlaceCheck {
  const none: PlaceCheck = { past: null, stops: null };
  // An edit that moved neither the task nor its dates has nothing new to say.
  if (loaded && samePlace(draft, loaded) && JSON.stringify(draft.schedule) === JSON.stringify(loaded.schedule)) return none;
  const place = placeForTask(draft, schedule, todayISO, loaded);
  if (place.kind !== "plan" && place.kind !== "newPlan") return none;
  const plan = place.kind === "plan" ? schedule.plans.find((p) => p.id === place.planId) : undefined;
  const goal = schedule.goals.find((g) => g.id === (place.kind === "newPlan" ? place.goalId : plan?.goalId));
  // With no plan yet, only a date the goal has set is an end. Thirty days out is nobody's choice.
  const endISO = plan ? plan.endDate : goal?.targetDate && goal.targetDate >= todayISO ? goal.targetDate : undefined;
  const { last } = spanOf(draft, todayISO, loaded ? "edit" : undefined);
  if (!endISO) return none;
  if (!last) return { past: null, stops: endISO };
  if (last <= endISO || (draft.extendEndISO && draft.extendEndISO >= last)) return none;
  // The goal can end later than this plan of it does; then it's the plan that ends.
  const name = goal && !(plan && goal.targetDate && goal.targetDate > endISO) ? goal.title : plan?.title ?? "";
  return { past: { name, endISO, lastISO: last }, stops: null };
}

// ── Saving ──────────────────────────────────────────────────────────────────

/** What the sheet hands the host: the task, and what its place needs. */
export interface TaskSave extends TaskSaveData {
  /** A plan or a routine to make with it. */
  addPlan?: Plan;
  addRoutine?: Routine;
  /** New dates for the plan it joins. */
  planWindow?: { planId: string; startDate?: string; endDate?: string };
  /** The goal's own end moves with its plan's. */
  goalEnd?: { goalId: string; endDate: string };
  /** The task's id, new or existing. */
  id: string;
}

export interface TaskSaveOptions {
  todayISO: string;
  taskId?: string;
  loaded?: TaskDraft;
}

export function buildTaskSave(asked: TaskDraft, schedule: Schedule, { todayISO, taskId, loaded }: TaskSaveOptions): TaskSave {
  const draft = withFittingGuess(asked, schedule, todayISO);
  const id = taskId ?? uid();
  const place = placeForTask(draft, schedule, todayISO, loaded);
  const span = spanOf(draft, todayISO, taskId);
  const extra: Pick<TaskSave, "addPlan" | "addRoutine" | "planWindow" | "goalEnd"> = {};
  let plans = schedule.plans;
  let planId = "";
  let routineId: string | undefined;

  if (place.kind === "routine") routineId = place.routineId;
  if (place.kind === "newRoutine") {
    const own = routineIdForRitual(id);
    const taken = (schedule.routines ?? []).find((r) => r.id === own);
    if (taken && !taken.archived && taken.goalId === place.goalId) routineId = own;
    else {
      const category = schedule.categories.find((c) => c.id === draft.categoryId);
      const color = RITUAL_COLORS.find((c) => c === category?.color);
      const routine: Routine = {
        id: taken ? routineIdForRitual(uid()) : own,
        title: draft.title.trim(),
        ...(category ? { icon: category.icon } : {}),
        ...(color ? { color } : {}),
        goalId: place.goalId,
      };
      extra.addRoutine = routine;
      routineId = routine.id;
    }
  }

  const extend = draft.extendEndISO && span.last && draft.extendEndISO >= span.last ? span.last : undefined;
  if (place.kind === "newPlan") {
    const goal = schedule.goals.find((g) => g.id === place.goalId)!;
    const target = goal.targetDate && goal.targetDate >= todayISO ? goal.targetDate : undefined;
    const usual = target ?? addDaysToISO(todayISO, FIRST_PLAN_DAYS);
    const wanted = target ? extend : span.last;
    const endDate = wanted && wanted > usual ? wanted : usual;
    const plan: Plan = {
      id: uid(), title: goal.title, goalId: goal.id, startDate: span.first < todayISO ? span.first : todayISO, endDate,
      category: "routine", emoji: "star", color: colorFromIcon("star"), items: [],
    };
    extra.addPlan = plan;
    if (target && endDate > target) extra.goalEnd = { goalId: goal.id, endDate };
    plans = [...plans, plan];
    planId = plan.id;
  }
  if (place.kind === "plan") {
    const plan = schedule.plans.find((p) => p.id === place.planId)!;
    planId = plan.id;
    const endDate = extend && plan.endDate && extend > plan.endDate ? extend : undefined;
    // A plan that starts later opens in time for the task; a repeat put in it by hand waits for it.
    const early = !!plan.startDate && span.first < plan.startDate && (place.byRule || draft.schedule.mode === "once");
    if (endDate || early) {
      extra.planWindow = { planId, startDate: early ? span.first : plan.startDate, endDate: endDate ?? plan.endDate };
      plans = plans.map((p) => (p.id === planId ? { ...p, startDate: extra.planWindow!.startDate, endDate: extra.planWindow!.endDate } : p));
    }
    const goal = schedule.goals.find((g) => g.id === plan.goalId);
    if (endDate && goal?.targetDate && goal.targetDate < endDate) extra.goalEnd = { goalId: goal.id, endDate };
  }

  const data = draftToSave(
    { ...draft, planId, routineId },
    {
      taskId,
      plans,
      categories: schedule.categories,
      dayStartTime: schedule.preferences?.dayStartTime,
      sleepHours: schedule.preferences?.sleepHours,
      todayISO,
    },
  );
  const chosen = place.kind === "plan" && !place.byRule;
  let { taskDraft } = data;
  // A plan nobody picked never lends its list, nor takes the task's as its own.
  if (planId && !chosen) taskDraft = { ...taskDraft, subtasks: taskDraft.subtasks ?? [] };
  // A task moved into a routine was already going, so its past days still count.
  if (taskId && place.kind === "newRoutine" && !taskDraft.activeFrom) {
    const [first] = historyOf(schedule, taskId).map((e) => localISODate(new Date(e.completedAt)));
    taskDraft = { ...taskDraft, activeFrom: first && first < todayISO ? first : todayISO };
  }
  return { ...data, ...extra, taskDraft, planItems: chosen ? data.planItems : null, id };
}

/** Everything recorded for a task, on any weekday's copy, oldest first. */
function historyOf(schedule: Pick<Schedule, "activities">, taskId: string): TaskCompletionEvent[] {
  const byId = new Map<string, TaskCompletionEvent>();
  for (const day of DAYS) {
    for (const t of schedule.activities[day] ?? []) {
      if (t.id === taskId) for (const e of t.completionHistory ?? []) byId.set(e.id, e);
    }
  }
  return [...byId.values()].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
}

/**
 * Each weekday's copy holds its own days. After the days change, what was done
 * on a day that is gone moves to the first copy, and a day that is back gets
 * its own again.
 */
function keepHistory(prev: Schedule, next: Schedule, taskId: string): Schedule {
  const before = daysOfTask(prev, taskId);
  const after = daysOfTask(next, taskId);
  if (before.length === 0 || after.length === 0 || before.join() === after.join()) return next;
  const gone = Object.fromEntries(DAYS.map((d) => [d, after.includes(d) ? [] : prev.activities[d] ?? []])) as Schedule["activities"];
  const events = new Map([...historyOf({ activities: gone }, taskId), ...historyOf(next, taskId)].map((e) => [e.id, e]));
  const byDay = new Map<DayKey, TaskCompletionEvent[]>();
  for (const e of [...events.values()].sort((a, b) => a.completedAt.localeCompare(b.completedAt))) {
    const own = dayKeyOfISO(localISODate(new Date(e.completedAt)));
    const home = after.includes(own) ? own : after[0];
    byDay.set(home, [...(byDay.get(home) ?? []), e]);
  }
  const activities = { ...next.activities };
  for (const day of after) {
    activities[day] = activities[day].map((t) => {
      if (t.id !== taskId) return t;
      const { completionHistory: _h, ...copy } = t;
      return byDay.has(day) ? { ...copy, completionHistory: byDay.get(day) } : copy;
    });
  }
  return { ...next, activities };
}

/** A routine that is only its one task goes when that task leaves, and is renamed with it. One someone named or described stays. */
function tidyRoutine(prev: Schedule, next: Schedule, taskId: string): Schedule {
  const was = uniqueTasks(prev, (t) => t.id === taskId)[0];
  const routine = (prev.routines ?? []).find((r) => r.id === was?.routineId);
  if (!was || !routine) return next;
  const now = tasksOfRoutine(next, routine.id);
  if (now.length === 0 && routine.title === was.title && !routine.description?.trim()) return { ...next, routines: (next.routines ?? []).filter((r) => r.id !== routine.id) };
  if (now.length !== 1 || now[0].id !== taskId || routine.title !== was.title || now[0].title === was.title) return next;
  return { ...next, routines: (next.routines ?? []).map((r) => (r.id === routine.id ? { ...r, title: now[0].title } : r)) };
}

/** The whole save as one Schedule update: the task, its plan or routine, and any end that moves. */
export function saveTask(save: TaskSave): (prev: Schedule) => Schedule {
  return (prev) => {
    let next = prev;
    if (save.addPlan) next = { ...next, plans: [...next.plans, save.addPlan] };
    if (save.addRoutine) next = { ...next, routines: [...(next.routines ?? []), save.addRoutine] };
    if (save.planWindow) {
      const { planId, ...dates } = save.planWindow;
      const previousEnd = next.plans.find((p) => p.id === planId)?.endDate;
      next = {
        ...next,
        plans: next.plans.map((p) => (p.id === planId ? { ...p, ...dates } : p)),
        activities: setPlanWindow(next.activities, planId, dates, previousEnd),
      };
    }
    if (save.goalEnd) next = updateGoal(next, save.goalEnd.goalId, { targetDate: save.goalEnd.endDate });
    next = save.perDaySlots
      ? updateTaskPerDay(save.id, save.taskDraft, save.perDaySlots, save.repeatDays, save.planItems, save.perDayAllDay)(next)
      : updateTaskDays(save.id, save.taskDraft, save.repeatDays, save.planItems)(next);
    if (save.taskId) return tidyRoutine(prev, keepHistory(prev, next, save.id), save.id);
    // The new-task form's next guess: the plan last added to (lib/taskGuess.ts).
    const { planId } = save.taskDraft;
    return planId ? { ...next, preferences: { ...next.preferences, lastTaskPlanId: planId } } : next;
  };
}

// ── The Goal picker ─────────────────────────────────────────────────────────

export interface GoalOption {
  /** "", "goal:<id>", "plan:<id>" or "routine:<id>". */
  value: string;
  label: string;
  /** The goal a plan is part of, when the goal has several. */
  group?: string;
}

const planGoal = (schedule: Source, plan: Plan | undefined) => schedule.goals.find((g) => g.id === plan?.goalId);
const listedOf = (schedule: Source, goalId: string) => listedPlans(schedule.plans).filter((p) => p.goalId === goalId);

/** The goal a draft works toward, as stored: its own, its plan's or its routine's. */
export function goalOfDraft(d: TaskDraft, schedule: Source): string | undefined {
  if (d.goalId) return d.goalId;
  return goalIdOfTask(
    { planId: d.planId, routineId: d.routineId },
    new Map(schedule.plans.map((p) => [p.id, p])),
    new Map((schedule.routines ?? []).map((r) => [r.id, r])),
  );
}

/** The option a draft is on. A goal's plan shows as the goal, unless the goal has several. */
export function placeValue(d: TaskDraft, schedule: Source): string {
  const plan = schedule.plans.find((p) => p.id === d.planId);
  const goal = schedule.goals.find((g) => g.id === goalOfDraft(d, schedule));
  if (plan && (!goal || listedOf(schedule, goal.id).length > 1)) return `plan:${plan.id}`;
  if (goal) return `goal:${goal.id}`;
  return (schedule.routines ?? []).some((r) => r.id === d.routineId) ? `routine:${d.routineId}` : "";
}

/** Goals first, then a goal's plans where there are several, then the plans and routines in no goal. */
export function goalOptions(schedule: Source, d: TaskDraft): GoalOption[] {
  const current = placeValue(d, schedule);
  const plansById = new Map(schedule.plans.map((p) => [p.id, p]));
  const routinesById = new Map((schedule.routines ?? []).map((r) => [r.id, r]));
  const goals = schedule.goals.filter((g) => g.status === "active" || current === `goal:${g.id}`);
  const plans = listedPlans(schedule.plans);
  const plan = (p: Plan, group?: string): GoalOption => ({ value: `plan:${p.id}`, label: p.title, ...(group ? { group } : {}) });
  const loose = (r: Routine) => {
    const membership = { planId: "", routineId: r.id };
    const behind = planOfTask(membership, plansById);
    return !r.archived && !goalIdOfTask(membership, plansById, routinesById) && !(behind && isListedPlan(behind));
  };
  const options: GoalOption[] = [
    { value: "", label: "No goal" },
    ...goals.map((g) => ({ value: `goal:${g.id}`, label: g.title })),
    ...goals.flatMap((g) => {
      const own = plans.filter((p) => p.goalId === g.id);
      return own.length > 1 ? own.map((p) => plan(p, g.title)) : [];
    }),
    ...plans.filter((p) => !planGoal(schedule, p)).map((p) => plan(p)),
    ...(schedule.routines ?? []).filter(loose).map((r) => ({ value: `routine:${r.id}`, label: r.title })),
  ];
  if (options.some((o) => o.value === current)) return options;
  const [kind, id] = [current.slice(0, current.indexOf(":")), current.slice(current.indexOf(":") + 1)];
  const label = kind === "plan" ? plansById.get(id)?.title : routinesById.get(id)?.title;
  return [...options, { value: current, label: label ?? "" }];
}

/** Puts a draft in the option picked. Picking the one it's on changes nothing. */
export function pickPlace(d: TaskDraft, value: string, schedule: Source): TaskDraft {
  if (value === placeValue(d, schedule)) return d;
  const { routineId: _r, goalId: _g, extendEndISO: _e, ...rest } = d;
  const guessed = new Set(d.guessed);
  guessed.delete("plan");
  const id = value.slice(value.indexOf(":") + 1);
  const next: TaskDraft = { ...rest, planId: "", guessed };
  if (value.startsWith("goal:")) return { ...next, goalId: id };
  if (value.startsWith("routine:")) return { ...next, routineId: id };
  if (!value.startsWith("plan:")) return next;
  const goalId = planGoal(schedule, schedule.plans.find((p) => p.id === id))?.id;
  return { ...next, planId: id, ...(goalId ? { goalId } : {}) };
}

/** The Goal row's chip: what the task is for, by the name people gave it. */
export function placeChips(d: TaskDraft, schedule: Source): Chip[] {
  const value = placeValue(d, schedule);
  if (!value) return [];
  const option = goalOptions(schedule, d).find((o) => o.value === value);
  if (!option) return [];
  const guessed = d.guessed.has("plan") || undefined;
  return [...(option.group ? [option.group] : []), option.label].map((label) => ({ label, guessed }));
}

/** Where a new task starts when nothing says otherwise: the goal of the user's only plan, while nothing is scheduled. */
export function placeForNewTask(schedule: Schedule): { planId?: string; goalId?: string } {
  const planId = defaultPlanForNewTask(schedule);
  if (!planId) return {};
  const goal = planGoal(schedule, schedule.plans.find((p) => p.id === planId));
  return goal ? { goalId: goal.id } : { planId };
}

/** An existing task's copy in a draft keeps its goal beside its plan or routine. */
export function withGoal(d: TaskDraft, schedule: Source): TaskDraft {
  const goalId = goalOfDraft(d, schedule);
  return goalId && schedule.goals.some((g) => g.id === goalId) ? { ...d, goalId } : d;
}

