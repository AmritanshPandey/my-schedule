/**
 * Model v2: every routine ("ritual") becomes a Routine holding one Task.
 *
 * Before v2 a routine was its own kind of thing with its own completion store
 * (`ritualCompletions`). From v2 the only thing you tick is a Task; a Routine
 * is just the named bundle its tasks belong to (`Task.routineId`). See
 * docs/superpowers/specs/2026-12-13-core-model-design.md, "Phase 2 as built".
 *
 * The task keeps the ritual's own id, so milestone links, reminders and
 * dismissed-attention keys that named the ritual still name the right thing.
 * Every event id is derived from the row it came from, so converting the same
 * data twice (two devices, or a cloud copy merged into a local one) produces
 * identical tasks that merge cleanly.
 *
 * Pure: no clock beyond the `todayISO` the caller passes.
 */
import { DAYS, dayKeyOfISO, type DayKey } from "./scheduleConstants";
import type {
  DayActivities,
  Milestone,
  Ritual,
  RitualCompletion,
  Routine,
  Task,
  TaskCompletionEvent,
  TaskRecurrence,
} from "./scheduleTypes";
import type { ScheduleEntry } from "./scheduleEntry";
import { inputToDisplayTime, minutesToInputTime, parseTimeToMinutes } from "./timeUtils";

const AMOUNT_TYPES = new Set(["quantity", "duration", "count"]);
const DEFAULT_MINUTES = 30;

/** The routine id a migrated ritual gets — prefixed so it never equals a task id in sync keys. */
export function routineIdForRitual(ritualId: string): string {
  return `rt_${ritualId}`;
}

/** Local noon on `dateISO`, so `localISODate` reads the event back on exactly that day. */
function noonOf(dateISO: string): string {
  return new Date(`${dateISO}T12:00:00`).toISOString();
}

function sameLocalDay(iso: string, dateISO: string): boolean {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return local === dateISO;
}

/** When the row happened: its own timestamp when that still reads as its date, else local noon. */
function whenOf(row: RitualCompletion): string {
  return row.timestamp && sameLocalDay(row.timestamp, row.date) ? new Date(row.timestamp).toISOString() : noonOf(row.date);
}

function isSentinel(row: RitualCompletion): boolean {
  return row.value === undefined && row.stepId === undefined;
}

/** The weekdays a ritual's task is copied into. */
export function daysOf(ritual: Pick<Ritual, "repeatDays" | "recurrence">): DayKey[] {
  const r = ritual.recurrence;
  if (r?.kind === "interval" && r.intervalDays && r.intervalDays >= 2 && r.anchorDate) return [...DAYS];
  const days = ritual.repeatDays?.filter((d) => (DAYS as readonly string[]).includes(d)) ?? [];
  return days.length > 0 ? DAYS.filter((d) => days.includes(d)) : [...DAYS];
}

function recurrenceOf(ritual: Ritual): TaskRecurrence | undefined {
  const r = ritual.recurrence;
  if (r?.kind === "interval" && r.intervalDays && r.intervalDays >= 2 && r.anchorDate) {
    return { type: "daily", interval: r.intervalDays, anchorISO: r.anchorDate };
  }
  return undefined;
}

function timesOf(ritual: Ritual, wakingWindow: { startTime: string; endTime: string }) {
  if (ritual.anyTime) return { startTime: wakingWindow.startTime, endTime: wakingWindow.endTime, allDay: true as const };
  const start = typeof ritual.time === "string" ? parseTimeToMinutes(ritual.time) : null;
  if (start === null) return { startTime: wakingWindow.startTime, endTime: wakingWindow.endTime, allDay: true as const };
  const minutes = typeof ritual.duration === "number" && ritual.duration > 0 ? ritual.duration : DEFAULT_MINUTES;
  return {
    startTime: inputToDisplayTime(minutesToInputTime(start)),
    endTime: inputToDisplayTime(minutesToInputTime(start + minutes)),
  };
}

function subtasksOf(ritual: Ritual): ScheduleEntry[] | undefined {
  if (AMOUNT_TYPES.has(ritual.trackingType ?? "")) return undefined;
  const steps = ritual.steps ?? [];
  if (steps.length === 0) return undefined;
  return steps.map((s) => ({ id: s.id, task: s.label, ...(s.time ? { time: s.time } : {}) }));
}

/** The completion events one ritual's rows become, oldest first. */
export function eventsForRitual(ritual: Ritual, rows: RitualCompletion[], subtasks: ScheduleEntry[] | undefined): TaskCompletionEvent[] {
  const taskId = ritual.id;
  const subIds = new Set((subtasks ?? []).map((s) => s.id));
  const isAmount = AMOUNT_TYPES.has(ritual.trackingType ?? "");
  const target = isAmount && typeof ritual.target === "number" && ritual.target > 0 ? ritual.target : undefined;

  const byDate = new Map<string, RitualCompletion[]>();
  for (const row of rows) {
    const list = byDate.get(row.date);
    if (list) list.push(row);
    else byDate.set(row.date, [row]);
  }

  const out: TaskCompletionEvent[] = [];
  for (const date of [...byDate.keys()].sort()) {
    const dayRows = byDate.get(date)!;
    const idOf = (row: RitualCompletion, i: number, suffix = "") => `${row.id ?? `${taskId}~${date}~${i}`}${suffix}`;
    let marked = false;
    let logged = 0;
    let anyLog = false;
    const ticked = new Set<string>();

    dayRows.forEach((row, i) => {
      if (isSentinel(row)) {
        marked = true;
        const at = whenOf(row);
        out.push({
          id: idOf(row, i),
          taskId,
          completedAt: at,
          completionType: "task",
          ...(row.followed !== undefined ? { followed: row.followed } : {}),
          ...(row.note ? { note: row.note } : {}),
        });
        // A whole-day mark ticks every item, as one tap on the routine did.
        for (const sid of subIds) {
          if (ticked.has(sid)) continue;
          ticked.add(sid);
          out.push({ id: idOf(row, i, `~${sid}`), taskId, completedAt: at, completionType: "subtask", subtaskId: sid });
        }
        return;
      }
      if (row.stepId !== undefined) {
        if (!subIds.has(row.stepId) || ticked.has(row.stepId)) return;
        ticked.add(row.stepId);
        out.push({ id: idOf(row, i), taskId, completedAt: whenOf(row), completionType: "subtask", subtaskId: row.stepId });
        return;
      }
      if (typeof row.value === "number" && Number.isFinite(row.value)) {
        anyLog = true;
        logged += row.value;
        out.push({
          id: idOf(row, i),
          taskId,
          completedAt: whenOf(row),
          completionType: "log",
          value: row.value,
          ...(row.note ? { note: row.note } : {}),
        });
      }
    });

    if (marked) continue;
    // Reaching the target, or ticking every item, made the day done; say so
    // with an auto task event, the same record ticking the last subtask writes.
    const amountDone = isAmount && (target !== undefined ? logged >= target : anyLog && logged > 0);
    const itemsDone = subIds.size > 0 && ticked.size >= subIds.size;
    const plainDone = !isAmount && subIds.size === 0 && dayRows.length > 0;
    if (amountDone || itemsDone || plainDone) {
      out.push({ id: `${taskId}~${date}~done`, taskId, completedAt: noonOf(date), completionType: "task", auto: true });
    }
  }
  return out;
}

/** The task one ritual becomes, before it is copied into its weekday buckets. */
export function taskForRitual(
  ritual: Ritual,
  wakingWindow: { startTime: string; endTime: string },
): Task {
  const subtasks = subtasksOf(ritual);
  const recurrence = recurrenceOf(ritual);
  const isAmount = AMOUNT_TYPES.has(ritual.trackingType ?? "");
  const description = [ritual.description, ritual.notes].filter((s): s is string => !!s && s.trim().length > 0).join("\n\n");
  return {
    id: ritual.id,
    title: ritual.title,
    planId: "",
    routineId: routineIdForRitual(ritual.id),
    ...timesOf(ritual, wakingWindow),
    ...(description ? { description } : {}),
    ...(subtasks ? { subtasks, subtaskMode: "checklist" as const } : {}),
    ...(recurrence ? { recurrence } : {}),
    ...(isAmount
      ? {
          amount: {
            ...(ritual.trackingType && ritual.trackingType !== "quantity" ? { kind: ritual.trackingType as "duration" | "count" } : {}),
            ...(typeof ritual.target === "number" && ritual.target > 0 ? { target: ritual.target } : {}),
            ...(ritual.unit ? { unit: ritual.unit } : {}),
            ...(ritual.quickAmounts?.length ? { quickAmounts: ritual.quickAmounts } : {}),
          },
        }
      : {}),
    ...(typeof ritual.sortOrder === "number" ? { sortOrder: ritual.sortOrder } : {}),
  };
}

export function routineForRitual(ritual: Ritual): Routine {
  return {
    id: routineIdForRitual(ritual.id),
    title: ritual.title,
    ...(ritual.icon ? { icon: ritual.icon } : {}),
    ...(ritual.color ? { color: ritual.color } : {}),
    ...(typeof ritual.sortOrder === "number" ? { sortOrder: ritual.sortOrder } : {}),
  };
}

/** The copy of a task for one weekday, carrying only that weekday's history and, for today, today's live state. */
function copyFor(task: Task, day: DayKey, events: TaskCompletionEvent[], todayISO: string): Task {
  const own = events.filter((e) => dayKeyOfISO(localDateOf(e.completedAt)) === day);
  const copy: Task = { ...task, ...(own.length ? { completionHistory: own } : {}) };
  if (dayKeyOfISO(todayISO) !== day) return copy;
  const today = own.filter((e) => localDateOf(e.completedAt) === todayISO);
  const done = today.filter((e) => e.completionType === "task");
  const subs = [...new Set(today.filter((e) => e.completionType === "subtask" && e.subtaskId).map((e) => e.subtaskId as string))];
  return {
    ...copy,
    ...(done.length ? { completed: true, completedAt: done[done.length - 1].completedAt } : {}),
    ...(subs.length ? { completedSubtaskIds: subs } : {}),
  };
}

function localDateOf(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export interface RoutineMigrationInput {
  rituals: Ritual[];
  ritualCompletions: RitualCompletion[];
  routines: Routine[];
  activities: DayActivities;
  milestones: Milestone[];
}

/**
 * Convert every ritual not converted yet. A ritual counts as converted when
 * its routine or its task already exists, so this is safe to run on data that
 * was partly converted elsewhere.
 */
export function migrateRitualsToRoutines(
  input: RoutineMigrationInput,
  todayISO: string,
  wakingWindow: { startTime: string; endTime: string },
): Pick<RoutineMigrationInput, "routines" | "activities" | "milestones"> {
  const haveRoutine = new Set(input.routines.map((r) => r.id));
  const haveTask = new Set(DAYS.flatMap((d) => (input.activities[d] ?? []).map((t) => t.id)));
  const todo = input.rituals.filter((r) => !haveRoutine.has(routineIdForRitual(r.id)) && !haveTask.has(r.id));
  if (todo.length === 0) return { routines: input.routines, activities: input.activities, milestones: input.milestones };

  const rowsByRitual = new Map<string, RitualCompletion[]>();
  for (const row of input.ritualCompletions) {
    const list = rowsByRitual.get(row.ritualId);
    if (list) list.push(row);
    else rowsByRitual.set(row.ritualId, [row]);
  }

  const activities = Object.fromEntries(DAYS.map((d) => [d, [...(input.activities[d] ?? [])]])) as DayActivities;
  const routines = [...input.routines];
  for (const ritual of todo) {
    const task = taskForRitual(ritual, wakingWindow);
    const events = eventsForRitual(ritual, rowsByRitual.get(ritual.id) ?? [], task.subtasks);
    const days = daysOf(ritual);
    // A row on a weekday the routine no longer runs on still belongs somewhere:
    // the first copy keeps it, so a streak that unions every copy still sees it.
    const placed = new Set(days);
    const stray = events.filter((e) => !placed.has(dayKeyOfISO(localDateOf(e.completedAt))));
    days.forEach((day, i) => {
      const copy = copyFor(task, day, events, todayISO);
      if (i === 0 && stray.length) copy.completionHistory = [...(copy.completionHistory ?? []), ...stray];
      activities[day].push(copy);
    });
    routines.push(routineForRitual(ritual));
  }

  const converted = new Set(todo.map((r) => r.id));
  const milestones = input.milestones.map((m) => {
    const moving = (m.linkedRituals ?? []).filter((id) => converted.has(id));
    if (moving.length === 0) return m;
    return {
      ...m,
      linkedActivities: [...new Set([...m.linkedActivities, ...moving])],
      linkedRituals: (m.linkedRituals ?? []).filter((id) => !converted.has(id)),
    };
  });

  return { routines, activities, milestones };
}

/**
 * A whole schedule's rituals converted, for callers holding an old-shape
 * schedule in memory (tests, fixtures, the demo). Real data goes through
 * `migrate()`, which calls `migrateRitualsToRoutines` itself.
 */
export function withRoutinesConverted<S extends RoutineMigrationInput>(schedule: S, todayISO?: string): S {
  const now = new Date();
  const today = todayISO ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const out = migrateRitualsToRoutines(
    { ...schedule, routines: schedule.routines ?? [] },
    today,
    { startTime: "06:00 AM", endTime: "10:00 PM" },
  );
  return { ...schedule, ...out };
}
