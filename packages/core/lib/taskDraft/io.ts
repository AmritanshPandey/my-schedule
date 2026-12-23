/**
 * Task <-> TaskDraft. The load half replaces each sheet's edit-open effect, the
 * save half replaces each sheet's `handleSave`.
 */

import { DAYS, dayKeyOfISO, type DayKey } from "../scheduleConstants";
import type { Plan, Task, TaskRecurrence, TaskSlot } from "../scheduleTypes";
import { constrainTaskToPlanWindow, NEVER_EXPECTED } from "../planTaskWindow";
import { detailsToFormValues, formValuesToDetails, taskFieldTemplate } from "../taskFields";
import { entryToSubtaskDraft, subtaskDraftToEntry } from "../subtaskDraft";
import { defaultSubtaskMode, subtaskModeOf } from "../subtaskMode";
import { getSlots } from "../taskMutations";
import { inputToDisplayTime, minutesToInputTime } from "../timeUtils";
import { resolveWakingWindow } from "../timeline/sleepWindow";
import { daysBetween } from "../taskOccurrence";
import { addDays, endAfterToUntil } from "./summary";
import { groupsFromPerDay, perDayFromGroups } from "./groups";
import type { DraftSchedule, SaveContext, TaskDraft, TaskSaveData } from "./types";

/** `anyTime`: the task sheet's start, a task that needs no time. */
export function emptyDraft(opts: { activeDay: DayKey; todayISO: string; planId?: string; anyTime?: boolean }): TaskDraft {
  return {
    taskType: "task",
    title: "",
    planId: opts.planId ?? "",
    categoryId: "",
    schedule: {
      mode: "once",
      dateISO: opts.todayISO,
      days: [opts.activeDay],
      rangeWeekdaysOn: false,
      every: { unit: "week", interval: 1 },
      end: { kind: "never" },
      allDay: opts.anyTime === true,
      slots: [],
      groups: [],
      touched: false,
    },
    details: {},
    subtasks: [],
    subtaskMode: null,
    note: "",
    streak: false,
    guessed: new Set(),
  };
}

const sameSlots = (a: TaskSlot[], b: TaskSlot[]) => JSON.stringify(a) === JSON.stringify(b);

/**
 * `weekdayCopies` holds the task's copy in each weekday bucket it lives in
 * (they share one id). Copies with differing slots load as Custom groups.
 */
export function draftFromTask(task: Task, weekdayCopies: Partial<Record<DayKey, Task>>, todayISO: string, plans: Plan[] = []): TaskDraft {
  const r = task.recurrence;
  const found = DAYS.filter((d) => weekdayCopies[d]);
  const copyDays = found.length > 0 ? found : [dayKeyOfISO(todayISO)];
  const baseAllDay = task.allDay === true;
  // An all-day copy keeps day bounds in its slots for older readers; the draft holds none.
  const draftSlotsOf = (t: Task): TaskSlot[] => (t.allDay ? [] : getSlots(t).map((s) => ({ ...s })));
  const baseSlots = draftSlotsOf(task);
  const differs = copyDays.some((d) => {
    const copy = weekdayCopies[d] ?? task;
    return (copy.allDay === true) !== baseAllDay || !sameSlots(draftSlotsOf(copy), baseSlots);
  });

  // A window that only comes from the plan (the hosts clamp every plan task to it) is not the
  // task's own, so it must not turn a plain repeat into a range.
  const plan = plans.find((p) => p.id === task.planId);
  const planOnlyWindow = !!plan && !!task.activeFrom && task.activeFrom === plan.startDate && (!task.activeUntil || task.activeUntil === plan.endDate);
  const activeFrom = planOnlyWindow ? undefined : task.activeFrom;
  const activeUntil = planOnlyWindow ? undefined : task.activeUntil === NEVER_EXPECTED ? "" : task.activeUntil;

  const schedule: DraftSchedule = {
    mode: "repeat",
    dateISO: todayISO,
    days: copyDays,
    rangeWeekdaysOn: false,
    every: { unit: "week", interval: 1 },
    end: { kind: "never" },
    allDay: baseAllDay,
    slots: baseSlots,
    groups: [],
    touched: true,
  };

  if (r?.type === "once") {
    schedule.mode = "once";
    schedule.dateISO = r.dateISO;
    schedule.days = [dayKeyOfISO(r.dateISO)];
  } else if (differs) {
    schedule.mode = "custom";
    schedule.groups = groupsFromPerDay(
      Object.fromEntries(copyDays.map((d) => {
        const copy = weekdayCopies[d] ?? task;
        return [d, { slots: draftSlotsOf(copy), allDay: copy.allDay === true }];
      })),
    );
    schedule.startISO = activeFrom;
    schedule.untilISO = activeUntil;
  } else if (activeFrom && activeUntil === undefined && activeFrom > todayISO) {
    // A repeat that starts later (saved from Repeat's "Starts"). A start already
    // passed stays a range, so saving never drops the window it set.
    schedule.dateISO = activeFrom;
  } else if (activeFrom) {
    schedule.mode = "range";
    schedule.dateISO = activeFrom;
    schedule.untilISO = activeUntil;
    schedule.rangeWeekdaysOn = copyDays.length < DAYS.length;
  } else {
    if (r?.type === "weekly") schedule.dateISO = r.anchorISO;
    if (activeUntil !== undefined) schedule.end = { kind: "on", dateISO: activeUntil };
  }

  if (r?.type === "weekly" && r.interval > 1) {
    schedule.every = { unit: "week", interval: r.interval };
    schedule.anchorISO = r.anchorISO;
  } else if (r?.type === "daily") {
    schedule.every = { unit: "day", interval: r.interval };
    schedule.anchorISO = r.anchorISO;
  } else if (r?.type === "monthly") {
    schedule.every = { unit: "month" };
    schedule.anchorISO = r.anchorISO;
    schedule.monthDay = r.dayOfMonth;
  }
  // The start the rule counts from: a monthly rule's day of the month comes from it on save.
  if ((r?.type === "daily" || r?.type === "monthly") && (schedule.mode === "repeat" || schedule.mode === "custom")) {
    schedule.dateISO = r.anchorISO;
  }
  schedule.loadedDateISO = schedule.dateISO;
  schedule.hadActiveFrom = !!activeFrom;

  const linkedPlan = plans.find((p) => p.id === task.planId);
  return {
    taskType: task.taskType ?? "task",
    title: task.title,
    planId: task.planId,
    categoryId: task.categoryId ?? "",
    schedule,
    details: detailsToFormValues(task.details),
    subtasks: (task.subtasks ?? linkedPlan?.items ?? []).map(entryToSubtaskDraft),
    subtaskMode: task.subtasks?.length ? subtaskModeOf(task) : null,
    note: task.description ?? "",
    reminderLead: task.reminderLeadMinutes,
    streak: !!task.streakEnabled,
    stepBuffer: task.stepBufferMinutes,
    ...(task.routineId ? { routineId: task.routineId } : {}),
    ...(task.amount ? { amount: task.amount } : {}),
    guessed: new Set(),
  };
}

export function draftToSave(draft: TaskDraft, ctx: SaveContext): TaskSaveData {
  const s = draft.schedule;
  const selectedPlan = ctx.plans.find((p) => p.id === draft.planId) ?? null;
  const isCommitment = draft.taskType === "commitment";

  const validSubtasks = draft.subtasks
    .filter((d) => d.title.trim().length > 0)
    .map((d) => subtaskDraftToEntry(d));

  // The waking day, the same window reminders and free-slot search use.
  const waking = resolveWakingWindow(ctx.dayStartTime, ctx.sleepHours);
  const dayWindow: TaskSlot = {
    startTime: inputToDisplayTime(minutesToInputTime(waking.startMinutes)),
    endTime: inputToDisplayTime(minutesToInputTime(waking.endMinutes)),
  };
  const slotsFor = (allDay: boolean, slots: TaskSlot[]): TaskSlot[] => (allDay ? [dayWindow] : slots);

  let recurrence: TaskRecurrence | undefined;
  let repeatDays: DayKey[] = s.days;
  let activeFrom: string | undefined;
  let activeUntil: string | undefined;
  let baseSlots = slotsFor(s.allDay, s.slots);
  let perDaySlots: Partial<Record<DayKey, TaskSlot[]>> | undefined;
  let perDayAllDay: Partial<Record<DayKey, boolean>> | undefined;
  let taskAllDay = s.mode !== "custom" && s.allDay;

  const startEdited = s.loadedDateISO !== undefined && s.dateISO !== s.loadedDateISO;
  const dayOrMonth = s.every.unit === "day" || s.every.unit === "month";
  const repeatRule = (): TaskRecurrence | undefined => {
    const anchorISO = s.anchorISO ?? s.dateISO;
    if (s.every.unit === "day") return { type: "daily", interval: Math.max(1, s.every.interval), anchorISO };
    // The day of the month is the start date's; a month shorter than it falls back to its last day.
    if (s.every.unit === "month") {
      // A loaded rule keeps its own day and anchor until the user edits the start.
      if (s.monthDay !== undefined && !startEdited) return { type: "monthly", dayOfMonth: s.monthDay, anchorISO };
      return { type: "monthly", dayOfMonth: Number(s.dateISO.slice(8, 10)), anchorISO: s.dateISO };
    }
    return s.every.interval > 1 ? { type: "weekly", interval: s.every.interval, anchorISO } : undefined;
  };
  // The first date a repeat actually lands on, for counting "after N" from.
  const firstOccurrence = (): string => {
    if (s.every.unit !== "day" || !s.anchorISO) return s.dateISO;
    const behind = daysBetween(s.anchorISO, s.dateISO);
    const step = Math.max(1, s.every.interval);
    return behind <= 0 ? s.anchorISO : addDays(s.anchorISO, Math.ceil(behind / step) * step);
  };

  switch (s.mode) {
    case "once":
      recurrence = { type: "once", dateISO: s.dateISO };
      repeatDays = [dayKeyOfISO(s.dateISO)];
      break;
    case "repeat":
      recurrence = repeatRule();
      // Daily and monthly tasks live in every weekday bucket; the rule filters the dates.
      if (dayOrMonth) repeatDays = [...DAYS];
      // A start in the future holds the task back until then. Today or earlier
      // is never written: on an edit it would hide the task's past. An edit only
      // writes it when the task already had one or the user moved "Starts".
      if (ctx.todayISO && s.dateISO > ctx.todayISO && (s.loadedDateISO === undefined || s.hadActiveFrom || startEdited)) activeFrom = s.dateISO;
      if (s.end.kind === "on") activeUntil = s.end.dateISO;
      else if (s.end.kind === "after") activeUntil = endAfterToUntil(firstOccurrence(), s.every, s.days, s.end.count);
      break;
    case "range":
      recurrence = repeatRule();
      activeFrom = s.dateISO;
      activeUntil = s.untilISO;
      repeatDays = s.rangeWeekdaysOn && !dayOrMonth ? s.days : [...DAYS];
      break;
    case "custom": {
      const perDay = perDayFromGroups(s.groups);
      repeatDays = perDay.days;
      perDaySlots = {};
      perDayAllDay = {};
      for (const d of perDay.days) {
        const allDay = perDay.perDayAllDay[d] === true;
        perDaySlots[d] = slotsFor(allDay, perDay.perDaySlots[d] ?? []);
        if (allDay) perDayAllDay[d] = true;
      }
      const first = perDay.days[0];
      baseSlots = first ? perDaySlots[first] ?? [] : [];
      taskAllDay = first ? perDayAllDay[first] === true : false;
      recurrence = repeatRule();
      activeFrom = s.startISO;
      activeUntil = s.untilISO;
      if (Object.keys(perDayAllDay).length === 0) perDayAllDay = undefined;
      break;
    }
  }

  if (activeUntil === "") activeUntil = NEVER_EXPECTED;
  // A routine's stats count every day it was due, so a task new to one has to
  // say when it starts, or the weeks before it was made read as missed.
  if (!ctx.taskId && draft.routineId && ctx.todayISO && s.mode !== "once" && !activeFrom) {
    activeFrom = s.mode === "repeat" && s.dateISO < ctx.todayISO ? s.dateISO : ctx.todayISO;
  }

  const primary = baseSlots[0] ?? { startTime: "", endTime: "" };
  const taskWindow = selectedPlan
    ? constrainTaskToPlanWindow({ activeFrom, activeUntil }, selectedPlan)
    : { activeFrom, activeUntil };
  const isEdit = !!ctx.taskId;
  const subtaskMode = draft.subtaskMode ?? defaultSubtaskMode(s.mode === "once");

  const taskDraft: Omit<Task, "id"> = {
    details: formValuesToDetails(draft.categoryId ? taskFieldTemplate({ categoryId: draft.categoryId }, ctx.categories) : null, draft.details),
    title: draft.title.trim(),
    description: draft.note.trim() || undefined,
    startTime: primary.startTime,
    endTime: primary.endTime,
    slots: baseSlots.length > 1 ? baseSlots : undefined,
    categoryId: draft.categoryId || undefined,
    planId: isCommitment ? "" : selectedPlan?.id ?? draft.planId,
    taskType: draft.taskType,
    // An edit persists an empty list explicitly, so it overrides any plan-template fallback.
    subtasks: isEdit ? validSubtasks : validSubtasks.length > 0 ? validSubtasks : undefined,
    subtaskMode: draft.taskType === "task" && validSubtasks.length > 0 ? subtaskMode : undefined,
    recurrence,
    activeFrom: taskWindow.activeFrom,
    activeUntil: taskWindow.activeUntil,
    stepBufferMinutes: draft.taskType === "task" && validSubtasks.length > 1 && draft.stepBuffer ? draft.stepBuffer : undefined,
    reminderLeadMinutes: draft.reminderLead,
    // Always present, so editing an all-day task into a timed one clears the flag.
    allDay: taskAllDay ? true : undefined,
    streakEnabled: draft.streak ? true : undefined,
    // Always present, so moving a task out of its routine clears it on edit.
    routineId: draft.routineId || undefined,
    ...(draft.amount ? { amount: draft.amount } : {}),
  };

  return {
    taskDraft,
    taskId: ctx.taskId,
    repeatDays,
    planItems:
      !isEdit && draft.taskType === "task" && selectedPlan && validSubtasks.length > 0
        ? { planId: selectedPlan.id, items: validSubtasks }
        : null,
    scope: "all",
    recurrence,
    perDaySlots,
    perDayAllDay,
  };
}
