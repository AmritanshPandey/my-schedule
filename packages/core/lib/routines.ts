/**
 * Routines on top of tasks (model v2).
 *
 * A Routine is a named bundle of repeating tasks; the tasks hold the schedule
 * and every completion. This module is the routine side of that:
 *
 * - **Actions** (`Updater`s) a routine screen calls: mark a day done (with how
 *   closely it was followed), log an amount, tick a step, add, edit, delete.
 *   They write to the task's own `completionHistory`, so Today, Overview,
 *   analytics and streaks all read the same record.
 * - **The routine view** (`routineView`): each routine task shaped as the
 *   Ritual + RitualCompletion rows the Routine tab, its detail page and the
 *   consistency maths (lib/consistency/*) were written against. Those stay as
 *   they are; only where they get their data changed.
 *
 * "Done" on a date is always a `task` event on that date. Logging up to the
 * target, or ticking every item, adds an `auto` one; going back below removes
 * it. An explicit mark is a non-auto task event and is what "Mark not done"
 * takes back.
 */
import { DAYS, dayKeyOfISO, type DayKey } from "./scheduleConstants";
import type {
  Plan,
  Ritual,
  RitualCompletion,
  RitualTrackingType,
  Routine,
  Schedule,
  Task,
  TaskCompletionEvent,
} from "./scheduleTypes";
import { daysOf, routineIdForRitual, taskForRitual } from "./routineMigration";
import { unlinkEverywhere } from "./milestoneLinks";
import { displayToInputTime, parseTimeToMinutes } from "./timeUtils";
import { localISODate, todayISO } from "./dateUtils";
import { clearOccurrenceState, retimeSlot } from "./taskMutations";
import { isStepsTask } from "./subtaskMode";
import { isMultiSlot, stepsDayDone } from "./taskCompletion";
import { isRitualDayComplete } from "./consistency/ritualDayStatus";
import { isTaskRunning } from "./planTasks";
import { uid } from "./id";

type Updater = (prev: Schedule) => Schedule;

// ── Reading ──────────────────────────────────────────────────────────────────

function dateOf(e: TaskCompletionEvent): string {
  return localISODate(new Date(e.completedAt));
}

/** One task per id (the first copy found), in weekday order. */
export function uniqueTasks(schedule: Pick<Schedule, "activities">, filter: (t: Task) => boolean = () => true): Task[] {
  const seen = new Set<string>();
  const out: Task[] = [];
  for (const day of DAYS) {
    for (const t of schedule.activities?.[day] ?? []) {
      if (seen.has(t.id) || !filter(t)) continue;
      seen.add(t.id);
      out.push(t);
    }
  }
  return out;
}

/** The weekdays a task has a copy in. */
export function daysOfTask(schedule: Pick<Schedule, "activities">, taskId: string): DayKey[] {
  return DAYS.filter((d) => (schedule.activities?.[d] ?? []).some((t) => t.id === taskId));
}

/** A task's copies by the weekday each sits in. */
function copiesOfTask(schedule: Pick<Schedule, "activities">, taskId: string): Partial<Record<DayKey, Task>> {
  const copies: Partial<Record<DayKey, Task>> = {};
  for (const day of DAYS) {
    const copy = (schedule.activities?.[day] ?? []).find((t) => t.id === taskId);
    if (copy) copies[day] = copy;
  }
  return copies;
}

/** Every copy's history for one task, oldest first, each event once. */
export function taskHistory(schedule: Pick<Schedule, "activities">, taskId: string): TaskCompletionEvent[] {
  const byId = new Map<string, TaskCompletionEvent>();
  for (const day of DAYS) {
    for (const t of schedule.activities?.[day] ?? []) {
      if (t.id !== taskId) continue;
      for (const e of t.completionHistory ?? []) if (!byId.has(e.id)) byId.set(e.id, e);
    }
  }
  return [...byId.values()].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
}

/** The tasks in a routine, one per id. */
export function tasksOfRoutine(schedule: Pick<Schedule, "activities">, routineId: string): Task[] {
  return uniqueTasks(schedule, (t) => t.routineId === routineId);
}

/** Live routines' names by id, for labelling their tasks (archived ones left out). */
export function routineTitles(routines: readonly Routine[] | undefined): Map<string, string> {
  return new Map((routines ?? []).filter((r) => !r.archived).map((r) => [r.id, r.title]));
}

/** The amount logged toward a task on a date (0 when nothing is). */
export function loggedOn(history: readonly TaskCompletionEvent[], dateISO: string): number {
  return history.reduce((sum, e) => (e.completionType === "log" && dateOf(e) === dateISO ? sum + (e.value ?? 0) : sum), 0);
}

function trackingTypeOf(task: Task): RitualTrackingType {
  if (task.amount) return task.amount.kind ?? "quantity";
  if (task.subtasks && task.subtasks.length > 0) return "checklist";
  return "checkbox";
}

function minutesBetween(start: string, end: string): number | undefined {
  const a = parseTimeToMinutes(start);
  const b = parseTimeToMinutes(end);
  if (a === null || b === null) return undefined;
  const d = b - a;
  // An end at or before the start is the next morning's (11 PM – 7 AM).
  return d > 0 ? d : d < 0 ? d + 24 * 60 : undefined;
}

/** Whether an event closes its whole day as missed (not one block or item of it). */
const isDayMissed = (e: TaskCompletionEvent) => e.completionType === "missed" && !e.subtaskId && e.slotIndex === undefined;

/** A routine task as the Ritual the routine screens read. Its id is the task's. */
export function ritualOfTask(task: Task, routine: Routine | undefined, days: DayKey[]): Ritual {
  const everyDay = days.length === 0 || days.length === DAYS.length;
  const interval = task.recurrence?.type === "daily" && task.recurrence.interval >= 2 ? task.recurrence : undefined;
  return {
    id: task.id,
    title: task.title,
    time: task.allDay ? "09:00" : displayToInputTime(task.startTime) || "09:00",
    ...(task.allDay ? {} : (() => {
      const m = minutesBetween(task.startTime, task.endTime);
      return m ? { duration: m } : {};
    })()),
    ...(everyDay || interval ? {} : { repeatDays: days }),
    ...(interval ? { recurrence: { kind: "interval" as const, intervalDays: interval.interval, anchorDate: interval.anchorISO } } : {}),
    ...(task.allDay ? { anyTime: true } : {}),
    ...(routine?.color ? { color: routine.color } : {}),
    ...(routine?.icon ? { icon: routine.icon } : {}),
    ...(task.description ? { description: task.description } : {}),
    ...(typeof task.sortOrder === "number" ? { sortOrder: task.sortOrder } : typeof routine?.sortOrder === "number" ? { sortOrder: routine.sortOrder } : {}),
    trackingType: trackingTypeOf(task),
    ...(task.amount?.target !== undefined ? { target: task.amount.target } : {}),
    ...(task.amount?.unit ? { unit: task.amount.unit } : {}),
    ...(task.amount?.quickAmounts?.length ? { quickAmounts: task.amount.quickAmounts } : {}),
    ...(task.subtasks?.length
      ? { steps: task.subtasks.map((s) => ({ id: s.id, label: s.task, ...(s.time ? { time: s.time } : {}) })) }
      : {}),
  };
}

/**
 * A task's history as the completion rows the routine maths reads. The task
 * event is what says a day is done, so one written by a rule comes along as an
 * `auto` row; what a day that closed as missed had logged or ticked is flagged
 * `missed`. Working either out again from today's goal or items would rewrite
 * the past whenever those are edited.
 */
export function rowsOfHistory(taskId: string, history: readonly TaskCompletionEvent[]): RitualCompletion[] {
  const missedDates = new Set(history.filter(isDayMissed).map(dateOf));
  const rows: RitualCompletion[] = [];
  for (const e of history) {
    const date = dateOf(e);
    const base = { ritualId: taskId, date, id: e.id, timestamp: e.completedAt, ...(e.note ? { note: e.note } : {}) };
    const missed = missedDates.has(date) ? { missed: true as const } : {};
    if (e.auto) {
      if (e.completionType === "task") rows.push({ ...base, auto: true });
      continue;
    }
    if (e.completionType === "task") rows.push({ ...base, ...(e.followed !== undefined ? { followed: e.followed } : {}) });
    else if (e.completionType === "log" && typeof e.value === "number") rows.push({ ...base, value: e.value, ...missed });
    else if (e.completionType === "subtask" && e.subtaskId) rows.push({ ...base, stepId: e.subtaskId, ...missed });
  }
  return rows;
}

/**
 * Whether a routine task's day is done by its record, which can be ahead of the
 * live flags: the event may sit on another weekday's copy, and two devices can
 * reach a target or tick every item only between them. A split is done by its
 * blocks, so there its items say nothing.
 */
export function isRoutineTaskDoneOn(schedule: Pick<Schedule, "activities">, task: Task, dateISO: string): boolean {
  const onDate = taskHistory(schedule, task.id).filter((e) => dateOf(e) === dateISO);
  if (onDate.some((e) => e.completionType === "task")) return true;
  if (isMultiSlot(task) || (!task.amount && !task.subtasks?.length)) return false;
  return isRitualDayComplete(ritualOfTask(task, undefined, []), rowsOfHistory(task.id, onDate));
}

/** What the routine view is built from. */
type RoutineSource = Pick<Schedule, "activities" | "routines" | "plans">;

/**
 * The last day a task was expected, when the plan it answers to is paused or
 * completed; undefined while it is running.
 *
 * A plan doesn't record when it was paused, but the history does: while it ran,
 * every day ended up done or missed (consistency/autoMiss.ts), and during the
 * pause none does. So it is the last day with either, and "" when there is
 * none. Today counts only if it was done: a pause today takes back the rest.
 * A tick made during the pause is in the history too, so it moves this forward
 * to its day.
 */
export function expectedUntil(task: Task, history: readonly TaskCompletionEvent[], plansById: ReadonlyMap<string, Plan>, today: string): string | undefined {
  if (isTaskRunning(task, plansById)) return undefined;
  let last = "";
  for (const e of history) {
    const date = dateOf(e);
    const settles = e.completionType === "task" ? date <= today : e.completionType === "missed" && !e.subtaskId && date < today;
    if (settles && date > last) last = date;
  }
  return last;
}

const viewCache = new WeakMap<object, { routines: unknown; plans: unknown; today: string; view: ReturnType<typeof routineView> }>();

/**
 * `routineView`, computed once per `activities`/`routines`/`plans` (and day).
 * Schedule updates replace those objects rather than mutating them, so a new
 * one means new data. Every reader that used to take `schedule.rituals` and
 * `schedule.ritualCompletions` takes these instead.
 */
export function routinesOf(schedule: RoutineSource): ReturnType<typeof routineView> {
  const key = schedule.activities as unknown as object;
  const today = todayISO();
  const hit = key ? viewCache.get(key) : undefined;
  if (hit && hit.routines === schedule.routines && hit.plans === schedule.plans && hit.today === today) return hit.view;
  const view = routineView(schedule, today);
  if (key) viewCache.set(key, { routines: schedule.routines, plans: schedule.plans, today, view });
  return view;
}

/**
 * Every routine task, shaped for the routine screens: one Ritual per task and
 * the completion rows behind it. Archived routines are left out. One whose plan
 * is paused carries the day it stopped being expected (`expectedUntil`).
 */
export function routineView(schedule: RoutineSource, today: string = todayISO()): {
  rituals: Ritual[];
  ritualCompletions: RitualCompletion[];
} {
  const routines = new Map((schedule.routines ?? []).map((r) => [r.id, r]));
  const plansById = new Map((schedule.plans ?? []).map((p) => [p.id, p]));
  const rituals: Ritual[] = [];
  const ritualCompletions: RitualCompletion[] = [];
  for (const task of uniqueTasks(schedule, (t) => !!t.routineId)) {
    const routine = routines.get(task.routineId as string);
    if (!routine || routine.archived) continue;
    const history = taskHistory(schedule, task.id);
    const until = expectedUntil(task, history, plansById, today);
    rituals.push({
      ...ritualOfTask(task, routine, daysOfTask(schedule, task.id)),
      copies: copiesOfTask(schedule, task.id),
      ...(until === undefined ? {} : { expectedUntil: until }),
    });
    ritualCompletions.push(...rowsOfHistory(task.id, history));
  }
  return { rituals, ritualCompletions };
}

/** Whether a task has nothing left on or after `dateISO`. */
function endedBefore(task: Task, dateISO: string): boolean {
  if (task.activeUntil && task.activeUntil < dateISO) return true;
  return task.recurrence?.type === "once" && task.recurrence.dateISO < dateISO;
}

/**
 * The rituals to list for `dateISO`: those that ended before it, or whose plan
 * was paused before it, are left out.
 * One that hasn't started yet stays, though it isn't due. For lists only: past
 * days, stats and calendars read the whole view, so what was done still counts.
 */
export function currentRituals(rituals: readonly Ritual[], dateISO: string): Ritual[] {
  return rituals.filter((r) => {
    if (r.expectedUntil !== undefined && r.expectedUntil < dateISO) return false;
    const copies = Object.values(r.copies ?? {});
    return copies.length === 0 || copies.some((t) => !endedBefore(t, dateISO));
  });
}

// ── Writing ──────────────────────────────────────────────────────────────────

function noonOf(dateISO: string): string {
  return new Date(`${dateISO}T12:00:00`).toISOString();
}

/** When an event for `dateISO` happened: now for today, local noon otherwise. */
function stampFor(dateISO: string, now: Date): string {
  return localISODate(now) === dateISO ? now.toISOString() : noonOf(dateISO);
}

/** The copy holding `dateISO`'s occurrence: that weekday's, else the first. */
function copyFor(schedule: Schedule, taskId: string, dateISO: string): { day: DayKey; task: Task } | null {
  const own = dayKeyOfISO(dateISO);
  const here = (schedule.activities[own] ?? []).find((t) => t.id === taskId);
  if (here) return { day: own, task: here };
  for (const day of DAYS) {
    const t = (schedule.activities[day] ?? []).find((x) => x.id === taskId);
    if (t) return { day, task: t };
  }
  return null;
}

const autoDoneId = (taskId: string, dateISO: string) => `${taskId}~${dateISO}~done`;

/**
 * Bring one date's derived state in line with its events: the auto "done"
 * event exists exactly when nothing marked the day done by hand but the logs
 * reached the target or the items finish it (every one, or for a Steps task
 * what `stepsDayDone` asks); and for today, the live flags agree.
 */
export function settleDay(task: Task, dateISO: string, todayISO: string): Task {
  const history = task.completionHistory ?? [];
  const onDate = history.filter((e) => dateOf(e) === dateISO);
  const manual = onDate.some((e) => e.completionType === "task" && !e.auto);
  const subIds = (task.subtasks ?? []).map((s) => s.id);
  const ticked = new Set(onDate.filter((e) => e.completionType === "subtask" && e.subtaskId).map((e) => e.subtaskId as string));
  const logged = loggedOn(onDate, dateISO);
  const target = task.amount?.target;
  const amountDone = !!task.amount && (typeof target === "number" && target > 0 ? logged >= target : logged > 0);
  const itemsDone = subIds.length > 0 && subIds.every((id) => ticked.has(id));
  // A split task's blocks finish its day, and they aren't settled here.
  const stepsDone = isStepsTask(task) && (isMultiSlot(task)
    ? onDate.some((e) => e.completionType === "task" && e.auto)
    : stepsDayDone({ ...task, completedSubtaskIds: subIds.filter((id) => ticked.has(id)) }));
  const wantAuto = !manual && (amountDone || itemsDone || stepsDone);

  let next = history.filter((e) => !(dateOf(e) === dateISO && e.completionType === "task" && e.auto));
  if (wantAuto) next = [...next, { id: autoDoneId(task.id, dateISO), taskId: task.id, completedAt: noonOf(dateISO), completionType: "task", auto: true }];
  const out: Task = { ...task, completionHistory: next };
  if (dateISO !== todayISO) return out;

  const done = next.filter((e) => dateOf(e) === dateISO && e.completionType === "task");
  if (done.length > 0) {
    out.completed = true;
    out.completedAt = done[done.length - 1].completedAt;
  } else {
    delete out.completed;
    delete out.completedAt;
  }
  if (ticked.size > 0) out.completedSubtaskIds = subIds.filter((id) => ticked.has(id));
  else delete out.completedSubtaskIds;
  return out;
}

const isOn = (dateISO: string) => (e: TaskCompletionEvent) => dateOf(e) === dateISO;

/**
 * Rewrite one task's history for a date, on the copy that holds that date, then
 * settle the day. Events for the date sitting on another weekday's copy (the
 * weekday was taken out of the routine and put back) are brought over first:
 * the routine screens read every copy, so a change has to reach them.
 */
function onDay(taskId: string, dateISO: string, change: (history: TaskCompletionEvent[], task: Task) => TaskCompletionEvent[], now: Date): Updater {
  return (prev) => {
    const found = copyFor(prev, taskId, dateISO);
    if (!found) return prev;
    const on = isOn(dateISO);
    const own = found.task.completionHistory ?? [];
    const ownIds = new Set(own.map((e) => e.id));
    const strays = taskHistory(prev, taskId).filter((e) => on(e) && !ownIds.has(e.id));
    const before = [...own, ...strays];
    const history = change(before, found.task);
    if (history === before) return prev;
    const today = localISODate(now);
    const next: Task = { ...found.task, completionHistory: history };
    // Adding to a past day never undoes it: its goal may have been lower then.
    const stays = dateISO < today && onlyAdds(before.filter(on), history.filter(on));
    const settled = stays ? next : settleDay(next, dateISO, today);

    const activities = { ...prev.activities };
    for (const day of DAYS) {
      activities[day] = (activities[day] ?? []).map((t) => {
        if (t.id !== taskId) return t;
        if (day === found.day) return settled;
        return t.completionHistory?.some(on) ? { ...t, completionHistory: t.completionHistory.filter((e) => !on(e)) } : t;
      });
    }
    return { ...prev, activities };
  };
}

/** Whether a day already recorded done only gained logs or ticks. */
function onlyAdds(before: TaskCompletionEvent[], after: TaskCompletionEvent[]): boolean {
  if (!before.some((e) => e.completionType === "task" && e.auto)) return false;
  const had = new Set(before.map((e) => e.id));
  const kept = after.filter((e) => had.has(e.id)).length === before.length;
  return kept && after.every((e) => had.has(e.id) || (e.completionType === "log" ? (e.value ?? 0) > 0 : e.completionType === "subtask"));
}

/** A day that hasn't come: nothing can be done, logged or ticked on it yet. */
const isAhead = (dateISO: string, now: Date) => dateISO > localISODate(now);

/** Mark a day done by hand, recording how closely it was followed (1–100). Re-marking updates the rating. Every item is ticked with it. */
export function markRoutineDone(taskId: string, dateISO: string, followed = 100, now: Date = new Date()): Updater {
  if (isAhead(dateISO, now)) return (prev) => prev;
  const pct = Math.max(1, Math.min(100, Math.round(Number.isFinite(followed) ? followed : 100)));
  return onDay(taskId, dateISO, (history, task) => {
    const on = isOn(dateISO);
    const mark = history.find((e) => on(e) && e.completionType === "task" && !e.auto);
    if (mark) {
      return history.map((e) => {
        if (e !== mark) return e;
        const { followed: _old, ...rest } = e;
        return pct === 100 ? rest : { ...rest, followed: pct };
      });
    }
    const at = stampFor(dateISO, now);
    const id = uid();
    const ticked = new Set(history.filter((e) => on(e) && e.completionType === "subtask").map((e) => e.subtaskId));
    const items: TaskCompletionEvent[] = (task.subtasks ?? [])
      .filter((s) => !ticked.has(s.id))
      .map((s) => ({ id: `${id}~${s.id}`, taskId, completedAt: at, completionType: "subtask", subtaskId: s.id, auto: true }));
    return [...history, { id, taskId, completedAt: at, completionType: "task", ...(pct === 100 ? {} : { followed: pct }) }, ...items];
  }, now);
}

/** Take back a hand mark, and the items it ticked. Logged amounts and items ticked one by one stay: they happened. */
export function unmarkRoutineDone(taskId: string, dateISO: string, now: Date = new Date()): Updater {
  return onDay(taskId, dateISO, (history) => {
    const on = isOn(dateISO);
    return history.filter((e) => !(on(e) && ((e.completionType === "task" && !e.auto) || (e.completionType === "subtask" && e.auto))));
  }, now);
}

/** The plain checkbox: done → clear the whole day; not done → mark it done. */
export function toggleRoutineDay(taskId: string, dateISO: string, now: Date = new Date()): Updater {
  return (prev) => {
    const done = taskHistory(prev, taskId).some((e) => isOn(dateISO)(e) && e.completionType === "task");
    if (!done) return markRoutineDone(taskId, dateISO, 100, now)(prev);
    return onDay(taskId, dateISO, (history) => history.filter((e) => !(isOn(dateISO)(e) && e.completionType !== "missed")), now)(prev);
  };
}

export function logRoutineAmount(taskId: string, dateISO: string, value: number, now: Date = new Date()): Updater {
  if (!Number.isFinite(value) || value === 0 || isAhead(dateISO, now)) return (prev) => prev;
  return onDay(taskId, dateISO, (history) => [
    ...history,
    { id: uid(), taskId, completedAt: stampFor(dateISO, now), completionType: "log", value },
  ], now);
}

export function undoLastRoutineLog(taskId: string, dateISO: string, now: Date = new Date()): Updater {
  return onDay(taskId, dateISO, (history) => {
    const on = isOn(dateISO);
    let last = -1;
    history.forEach((e, i) => {
      if (on(e) && e.completionType === "log") last = i;
    });
    return last === -1 ? history : history.filter((_, i) => i !== last);
  }, now);
}

/** Remove one logged entry by its id, wherever it is. */
export function removeRoutineLog(eventId: string, now: Date = new Date()): Updater {
  return (prev) => {
    for (const day of DAYS) {
      for (const t of prev.activities[day] ?? []) {
        const e = (t.completionHistory ?? []).find((x) => x.id === eventId);
        if (!e) continue;
        return onDay(t.id, dateOf(e), (history) => history.filter((x) => x.id !== eventId), now)(prev);
      }
    }
    return prev;
  };
}

export function toggleRoutineStep(taskId: string, stepId: string, dateISO: string, now: Date = new Date()): Updater {
  return onDay(taskId, dateISO, (history) => {
    const on = isOn(dateISO);
    const has = history.some((e) => on(e) && e.completionType === "subtask" && e.subtaskId === stepId);
    if (has) return history.filter((e) => !(on(e) && e.completionType === "subtask" && e.subtaskId === stepId));
    if (isAhead(dateISO, now)) return history;
    return [...history, { id: uid(), taskId, completedAt: stampFor(dateISO, now), completionType: "subtask", subtaskId: stepId }];
  }, now);
}

// ── Creating, editing, deleting ──────────────────────────────────────────────

/** Fields the routine form owns besides the time and the items. An edited one is replaced, so a field turned off goes away. */
const FORM_FIELDS = ["title", "subtaskMode", "recurrence", "amount", "description", "sortOrder"] as const;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function wakingFrom(schedule: Schedule, fallback = { startTime: "06:00 AM", endTime: "10:00 PM" }) {
  const allDay = uniqueTasks(schedule, (t) => t.allDay === true)[0];
  return allDay ? { startTime: allDay.startTime, endTime: allDay.endTime } : fallback;
}

/**
 * Add a routine with its one task, from the routine form's fields. Returns the
 * new task id through `onId`. It starts today, so the days before it existed
 * don't count as misses.
 */
export function addRoutine(data: Omit<Ritual, "id">, onId?: (taskId: string) => void, now: Date = new Date()): Updater {
  return (prev) => {
    const id = uid();
    onId?.(id);
    const ritual: Ritual = { ...data, id };
    const task: Task = { ...taskForRitual(ritual, wakingFrom(prev)), activeFrom: localISODate(now) };
    const days = daysOf(ritual);
    const routine: Routine = {
      id: routineIdForRitual(id),
      title: data.title,
      ...(data.icon ? { icon: data.icon } : {}),
      ...(data.color ? { color: data.color } : {}),
      ...(typeof data.sortOrder === "number" ? { sortOrder: data.sortOrder } : {}),
    };
    const activities = { ...prev.activities };
    for (const day of days) activities[day] = [...(activities[day] ?? []), { ...task }];
    return { ...prev, activities, routines: [...(prev.routines ?? []), routine] };
  };
}

/**
 * Apply the routine form to an existing routine task: copies are added or
 * removed to match the new days, and every copy takes the fields that were
 * edited. History stays, and past days keep reading as they were recorded;
 * today is settled again by a new goal or new items.
 *
 * Only edited fields are written. The form shows less than a task can hold:
 * other blocks of the day, a monthly rule, a time per weekday, an item's
 * duration and marks. Writing back all of it would drop what it can't show.
 *
 * The routine's icon and colour follow. Its name does only when it was the
 * task's: one task, same title.
 */
export function updateRoutine(taskId: string, data: Omit<Ritual, "id">, now: Date = new Date()): Updater {
  return (prev) => {
    const existing = uniqueTasks(prev, (t) => t.id === taskId)[0];
    if (!existing) return prev;
    const days = daysOfTask(prev, taskId);
    const routine = (prev.routines ?? []).find((r) => r.id === existing.routineId);
    const shown = ritualOfTask(existing, routine, days);
    const waking = wakingFrom(prev);
    const before = taskForRitual(shown, waking);
    const after = taskForRitual(
      // The form has no field for quick amounts; they suit the unit they were set in.
      { ...data, id: taskId, quickAmounts: data.quickAmounts ?? (data.unit === shown.unit ? shown.quickAmounts : undefined) },
      waking,
    );
    const daysEdited = !same(daysOf(shown), daysOf(data));
    const want = new Set(daysEdited ? daysOf(data) : days);
    const edited = FORM_FIELDS.filter((k) => !same(before[k], after[k]));
    const timeEdited = !same([before.startTime, before.endTime, before.allDay], [after.startTime, after.endTime, after.allDay]);
    const itemsEdited = !same(before.subtasks, after.subtasks);

    const apply = (copy: Task): Task => {
      let next: Task = { ...copy };
      for (const k of edited) {
        delete next[k];
        if (after[k] !== undefined) Object.assign(next, { [k]: after[k] });
      }
      // Weekdays were picked: a rule the form can't show that spans them all
      // (monthly, a single date) would hide most of them.
      if (daysEdited && after.recurrence === undefined && next.recurrence?.type !== "weekly") delete next.recurrence;
      if (timeEdited && after.allDay) {
        const { slots: _blocks, ...rest } = next;
        next = { ...rest, startTime: after.startTime, endTime: after.endTime, allDay: true };
      } else if (timeEdited) {
        const { allDay: _day, ...rest } = next;
        // The form shows the first block; the others stay.
        next = retimeSlot<Task>(rest, 0, after.startTime, after.endTime);
      }
      if (itemsEdited) {
        const own = new Map((copy.subtasks ?? []).map((s) => [s.id, s]));
        delete next.subtasks;
        if (after.subtasks) {
          next.subtasks = after.subtasks.map((s) => {
            const { time: _time, ...details } = own.get(s.id) ?? s;
            return { ...details, ...s };
          });
        }
      }
      return next;
    };

    const activities = { ...prev.activities };
    for (const day of DAYS) {
      const list = activities[day] ?? [];
      const has = list.some((t) => t.id === taskId);
      if (has && !want.has(day)) {
        activities[day] = list.filter((t) => t.id !== taskId);
      } else if (has) {
        activities[day] = list.map((t) => (t.id === taskId ? apply(t) : t));
      } else if (want.has(day)) {
        activities[day] = [...list, apply(clearOccurrenceState(existing))];
      }
    }
    const change = (day: DayKey, fn: (copy: Task) => Task) => {
      activities[day] = (activities[day] ?? []).map((t) => (t.id === taskId ? fn(t) : t));
    };
    // Each weekday's copy holds its own days, so one put back gets them again.
    // A weekday the routine no longer has keeps its history on the first copy.
    if (!same(DAYS.filter((d) => want.has(d)), days)) {
      const first = DAYS.find((d) => want.has(d));
      const byDay = new Map<DayKey, TaskCompletionEvent[]>();
      for (const e of taskHistory(prev, taskId)) {
        const own = dayKeyOfISO(dateOf(e));
        const home = want.has(own) ? own : first;
        if (home) byDay.set(home, [...(byDay.get(home) ?? []), e]);
      }
      for (const day of want) {
        change(day, ({ completionHistory: _h, ...copy }) => ({ ...copy, ...(byDay.has(day) ? { completionHistory: byDay.get(day) } : {}) }));
      }
    }
    // Today follows the goal and items it has now. A split's blocks finish its
    // day, so there is nothing to work out again there.
    const today = localISODate(now);
    if (daysEdited || itemsEdited || edited.includes("amount") || edited.includes("subtaskMode")) {
      change(dayKeyOfISO(today), (t) => (!isMultiSlot(t) && t.completionHistory?.some(isOn(today)) ? settleDay(t, today, today) : t));
    }

    const sharedName = routine?.title === existing.title && tasksOfRoutine(prev, routine.id).length === 1;
    const routines = (prev.routines ?? []).map((r) =>
      r.id !== routine?.id
        ? r
        : (() => {
            const { icon: _i, color: _c, ...rest } = r;
            return { ...rest, ...(sharedName ? { title: data.title } : {}), ...(data.icon ? { icon: data.icon } : {}), ...(data.color ? { color: data.color } : {}) };
          })(),
    );
    return { ...prev, activities, routines };
  };
}

/** Delete a routine task everywhere; the routine goes with its last task. */
export function deleteRoutineTask(taskId: string): Updater {
  return (prev) => {
    const existing = uniqueTasks(prev, (t) => t.id === taskId)[0];
    if (!existing) return prev;
    const activities = Object.fromEntries(DAYS.map((d) => [d, (prev.activities[d] ?? []).filter((t) => t.id !== taskId)])) as Schedule["activities"];
    const routineId = existing.routineId;
    const stillUsed = routineId ? uniqueTasks({ activities }, (t) => t.routineId === routineId).length > 0 : true;
    return {
      ...prev,
      activities,
      routines: stillUsed ? prev.routines : (prev.routines ?? []).filter((r) => r.id !== routineId),
      milestones: unlinkEverywhere(unlinkEverywhere(prev.milestones, "task", taskId), "ritual", taskId),
    };
  };
}
