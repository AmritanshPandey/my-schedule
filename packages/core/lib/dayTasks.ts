/**
 * The single definition of "what is on this day", for every screen that lists
 * or counts a day's tasks.
 *
 * A paused or completed plan asks for nothing from today on, so its unfinished
 * tasks, and those of the routine it was converted into, are held back: off the
 * list and out of the count. What was done that day stays and counts. Days that
 * have passed are a record, so a stopped plan holds nothing back from them. A task
 * that has ended is off every day after its end, past or not.
 *
 * All-day tasks and commitments are tasks here and follow the same rule; a
 * commitment is never "done", so a held plan's are simply off. Sessions have
 * the same rule in `sessionsForDate` (lib/sessions.ts).
 */
import { addDaysToISO } from "./dateUtils";
import { isTaskRunning } from "./planTasks";
import { DAYS } from "./scheduleConstants";
import type { DayKey, Plan, Schedule, Task } from "./scheduleTypes";
import { completionForDate, getTaskSubtaskSummary, isTaskCompleted } from "./taskCompletion";
import { sortTasksByTime } from "./taskMutations";
import { isTaskScheduledOn, resolveOccurrence } from "./taskOccurrence";

type DaySource = Pick<Schedule, "activities" | "plans" | "preferences">;

/** The task with its state on a date: the live flags are today's, any other day is read from the history. */
function onDate(task: Task, dateISO: string, todayISO: string): Task {
  return dateISO === todayISO ? task : { ...task, ...completionForDate(task, dateISO) };
}

function isDoneOn(task: Task, dateISO: string, todayISO: string, plansById: ReadonlyMap<string, Plan>): boolean {
  const plan = task.planId ? plansById.get(task.planId) ?? null : null;
  return isTaskCompleted(onDate(task, dateISO, todayISO), getTaskSubtaskSummary(task, plan).totalCount);
}

/**
 * A weekday's stored tasks for a date, without the ones held back or the ones
 * that ended before it: the week status checks no dates itself, and must not
 * count an ended task as missed work. Still templates: the caller checks the
 * recurrence and resolves the occurrence.
 *
 * `landsOnISO` is the day they are shown on, when that isn't their own: an
 * overnight tail is drawn the day after, so that day decides.
 */
export function expectedTasks(
  schedule: Pick<Schedule, "activities" | "plans">,
  dateISO: string,
  day: DayKey,
  todayISO: string,
  landsOnISO: string = dateISO,
): Task[] {
  const tasks = schedule.activities[day] ?? [];
  const past = landsOnISO < todayISO;
  const plansById = new Map(schedule.plans.map((plan) => [plan.id, plan]));
  const ended = (task: Task) => !!task.activeUntil && task.activeUntil < dateISO;
  return tasks.filter((task) =>
    ((past || isTaskRunning(task, plansById)) && !ended(task)) || isDoneOn(task, dateISO, todayISO, plansById));
}

/** A day's tasks, sorted, resolved to that date, with that date's completion. */
export function selectDayTasks(schedule: DaySource, dateISO: string, day: DayKey, todayISO: string): Task[] {
  return sortTasksByTime(expectedTasks(schedule, dateISO, day, todayISO))
    .filter((task) => isTaskScheduledOn(task, dateISO, true, schedule.preferences?.startDate))
    .map((task) => onDate(task, dateISO, todayISO))
    .map((task) => resolveOccurrence(task, dateISO));
}

/**
 * The previous day's tasks, resolved to the date they ran on, whose overnight
 * tails may finish inside this one.
 */
export function selectCarryIn(schedule: DaySource, dateISO: string, day: DayKey, todayISO: string): Task[] {
  const prevDay = DAYS[(DAYS.indexOf(day) + 6) % 7];
  const prevISO = addDaysToISO(dateISO, -1);
  return expectedTasks(schedule, prevISO, prevDay, todayISO, dateISO)
    .filter((task) => isTaskScheduledOn(task, prevISO, true, schedule.preferences?.startDate))
    .map((task) => resolveOccurrence(task, prevISO));
}
