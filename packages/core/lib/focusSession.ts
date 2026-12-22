/**
 * Focus mode's state: one task worked through one subtask at a time.
 *
 * Everything is a timestamp, nothing ticks. The clock on screen is derived as
 * `now − runningSince` plus what was already banked, so a backgrounded tab, a
 * suspended iOS app or a killed process all come back to the right number.
 * The record is device-local (it never enters the Schedule — a ticking clock
 * must not stamp entities, feed undo or trigger sync) and is written only on
 * transitions: start, pause, resume, a step change, a set, a rest.
 */

import type { ScheduleEntry, TargetValues, WeightUnit } from "./scheduleEntry";
import type { LoggedSet, SetLog, TaskCategory } from "./scheduleTypes";
import { previousSetLog, setLogFor, startingSets } from "./setLogs";
import { hasStrengthTargets } from "./subtaskTargets";
import { isRoundsStep } from "./taskFields";
import { parseDurationMinutes } from "./timeUtils";

export interface FocusState {
  taskId: string;
  /** The weekday bucket and date of the occurrence being worked. */
  day: string;
  dateISO: string;
  /** Subtask ids in order; empty for a task without subtasks (one timer). */
  stepIds: string[];
  stepIndex: number;
  /** Epoch ms the session began, for the saved time. Absent on sessions from older builds. */
  startedAt?: number;
  /** Epoch ms the clock last started running; null while paused. */
  runningSince: number | null;
  /** Ms banked on the current step before `runningSince`. */
  stepBankedMs: number;
  /** Ms banked on the whole session before `runningSince`. */
  totalBankedMs: number;
  /**
   * Epoch ms the current rest ends; null when not resting. While paused it
   * holds the rest's REMAINING ms instead, so the countdown freezes too.
   */
  restEndsAt: number | null;
  /**
   * Sets typed or ticked, per subtask, from builds that saved sets only on
   * Finish. Sets now go straight to the Schedule's set logs; an old session's
   * drafts are handed over once by `migrateDrafts`.
   */
  draftSets: Record<string, LoggedSet[]>;
  /**
   * Each exercise's saved sets for the day before this session first changed
   * them (null: there was no row), so "Discard session" can put them back.
   */
  setBaseline?: Record<string, LoggedSet[] | null>;
  /** Subtasks marked done in this session. */
  doneStepIds: string[];
}

export type FocusAction =
  | { type: "pause"; now: number }
  | { type: "resume"; now: number }
  | { type: "goTo"; index: number; now: number }
  | { type: "completeStep"; now: number }
  | { type: "setSets"; stepId: string; sets: LoggedSet[] }
  | { type: "startRest"; seconds: number; now: number }
  | { type: "skipRest" }
  | { type: "adjustRest"; seconds: number; now: number }
  | { type: "noteBaseline"; stepId: string; sets: LoggedSet[] | null };

export function startFocus(input: { taskId: string; day: string; dateISO: string; stepIds: string[]; alreadyDone?: string[]; now: number }): FocusState {
  const done = new Set(input.alreadyDone ?? []);
  // Open on the first step not already ticked today.
  const first = input.stepIds.findIndex((id) => !done.has(id));
  return {
    taskId: input.taskId,
    day: input.day,
    dateISO: input.dateISO,
    stepIds: input.stepIds,
    stepIndex: first === -1 ? 0 : first,
    startedAt: input.now,
    runningSince: input.now,
    stepBankedMs: 0,
    totalBankedMs: 0,
    restEndsAt: null,
    draftSets: {},
    doneStepIds: [...done].filter((id) => input.stepIds.includes(id)),
  };
}

/** Ms on the current step at `now`. */
export function stepElapsedMs(s: FocusState, now: number): number {
  return s.stepBankedMs + (s.runningSince != null ? Math.max(0, now - s.runningSince) : 0);
}

/** Ms on the whole session at `now`. */
export function totalElapsedMs(s: FocusState, now: number): number {
  return s.totalBankedMs + (s.runningSince != null ? Math.max(0, now - s.runningSince) : 0);
}

/** Seconds of rest left at `now`; 0 when not resting or the rest is over. */
export function restRemainingSeconds(s: FocusState, now: number): number {
  if (s.restEndsAt == null) return 0;
  const ms = s.runningSince == null ? s.restEndsAt : s.restEndsAt - now;
  return Math.max(0, Math.ceil(ms / 1000));
}

export function currentStepId(s: FocusState): string | null {
  return s.stepIds[s.stepIndex] ?? null;
}

export function isLastStep(s: FocusState): boolean {
  return s.stepIds.length === 0 || s.stepIndex >= s.stepIds.length - 1;
}

/** Bank the running time into both counters and keep running from `now`. */
function bank(s: FocusState, now: number): FocusState {
  if (s.runningSince == null) return s;
  const ran = Math.max(0, now - s.runningSince);
  return { ...s, stepBankedMs: s.stepBankedMs + ran, totalBankedMs: s.totalBankedMs + ran, runningSince: now };
}

export function focusReducer(s: FocusState, action: FocusAction): FocusState {
  switch (action.type) {
    case "pause": {
      if (s.runningSince == null) return s;
      // A pause also stops the rest countdown: its end moves out by the pause.
      return { ...bank(s, action.now), runningSince: null, restEndsAt: s.restEndsAt != null ? s.restEndsAt - action.now : null };
    }
    case "resume": {
      if (s.runningSince != null) return s;
      // While paused, restEndsAt held the remaining ms; turn it back into a time.
      return { ...s, runningSince: action.now, restEndsAt: s.restEndsAt != null ? action.now + s.restEndsAt : null };
    }
    case "goTo": {
      if (s.stepIds.length === 0) return s;
      const index = Math.max(0, Math.min(s.stepIds.length - 1, action.index));
      if (index === s.stepIndex) return s;
      const banked = bank(s, action.now);
      return { ...banked, stepIndex: index, stepBankedMs: 0, restEndsAt: null };
    }
    case "completeStep": {
      const id = currentStepId(s);
      const doneStepIds = id && !s.doneStepIds.includes(id) ? [...s.doneStepIds, id] : s.doneStepIds;
      const next = { ...s, doneStepIds };
      if (s.stepIds.length === 0) return next;
      // Move to the next step not yet done, wrapping to any earlier skipped one.
      const order = [...s.stepIds.slice(s.stepIndex + 1), ...s.stepIds.slice(0, s.stepIndex)];
      const target = order.find((sid) => !doneStepIds.includes(sid));
      if (!target) return next;
      return focusReducer(next, { type: "goTo", index: s.stepIds.indexOf(target), now: action.now });
    }
    case "setSets":
      return { ...s, draftSets: { ...s.draftSets, [action.stepId]: action.sets } };
    case "startRest":
      if (action.seconds <= 0) return s;
      return s.runningSince == null
        ? { ...s, restEndsAt: action.seconds * 1000 } // paused: hold the remaining ms
        : { ...s, restEndsAt: action.now + action.seconds * 1000 };
    case "skipRest":
      return { ...s, restEndsAt: null };
    case "adjustRest": {
      if (s.restEndsAt == null) return s;
      const delta = action.seconds * 1000;
      // Paused: restEndsAt is the remaining ms. Running: it's a time, floored at now.
      return s.runningSince == null
        ? { ...s, restEndsAt: Math.max(0, s.restEndsAt + delta) }
        : { ...s, restEndsAt: Math.max(action.now, s.restEndsAt + delta) };
    }
    case "noteBaseline":
      if (s.setBaseline && action.stepId in s.setBaseline) return s;
      return { ...s, setBaseline: { ...s.setBaseline, [action.stepId]: action.sets } };
  }
}

/** Every step is done (or the task has none and the timer was run). */
export function allStepsDone(s: FocusState): boolean {
  return s.stepIds.length > 0 && s.stepIds.every((id) => s.doneStepIds.includes(id));
}

/** A saved session only resumes on the day it was started. */
export function isFocusResumable(s: FocusState | null | undefined, todayISO: string): s is FocusState {
  return !!s && s.dateISO === todayISO && typeof s.taskId === "string";
}

/** "1:05", "12:40", "1:02:03" — the display clock. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** The storage key both apps use for the in-progress session. */
export const FOCUS_STORAGE_KEY = "planr-focus-session";

/** A step's planned minutes: its own minutes target, else its duration text ("15m"). */
export function stepTarget(item: ScheduleEntry, values: TargetValues): number | null {
  if (values.minutes != null && values.minutes > 0) return values.minutes;
  const parsed = parseDurationMinutes(item.duration);
  return parsed != null && parsed > 0 ? parsed : null;
}

/** Time left on the current step against `targetMs`, and whether it has run out. */
export function stepCountdown(s: FocusState, targetMs: number, now: number): { leftMs: number; done: boolean } {
  const leftMs = Math.max(0, targetMs - stepElapsedMs(s, now));
  return { leftMs, done: leftMs === 0 };
}

/** What "Discard session" writes back: each touched exercise's pre-session sets (null: remove the row). */
export function discardEdits(s: FocusState): Array<{ subtaskId: string; sets: LoggedSet[] | null }> {
  return Object.entries(s.setBaseline ?? {}).map(([subtaskId, sets]) => ({ subtaskId, sets }));
}

/** An older build's unsaved drafts with at least one ticked set, and the state without them. */
export function migrateDrafts(s: FocusState): { state: FocusState; drafts: Array<{ subtaskId: string; sets: LoggedSet[] }> } {
  const entries = Object.entries(s.draftSets ?? {});
  if (entries.length === 0) return { state: s, drafts: [] };
  const drafts = entries.filter(([, sets]) => sets.some((x) => x.done)).map(([subtaskId, sets]) => ({ subtaskId, sets }));
  return { state: { ...s, draftSets: {} }, drafts };
}

export interface FocusRecapLift {
  subtaskId: string;
  name: string;
  sets: number;
  reps: number;
  topWeight: number | null;
  weightUnit: WeightUnit;
  /** The same figures from the last session before today; null when there was none. */
  prevTopWeight: number | null;
  prevReps: number | null;
  /** Weight × reps over today's working sets. */
  volume: number;
  /** Today's top weight beats every earlier session's (and there was one). */
  record: boolean;
}

export interface FocusRecap {
  totalMs: number;
  stepsDone: number;
  stepsTotal: number;
  lifts: FocusRecapLift[];
  /** Weight × reps over every lift's working sets. */
  volume: number;
  /** The unit volume is in: the first lift's (a workout logs in one unit). */
  weightUnit: WeightUnit;
}

function working(log: SetLog | null): LoggedSet[] {
  return log?.sets.filter((x) => x.done && !x.warmup) ?? [];
}

function topWeight(sets: LoggedSet[]): number | null {
  return sets.reduce<number | null>((max, x) => (x.weight != null && (max == null || x.weight > max) ? x.weight : max), null);
}

/** Weight × reps over the done working sets (warm-ups don't count). */
export function setVolume(sets: readonly LoggedSet[]): number {
  return sets.reduce((sum, x) => (x.done && !x.warmup && x.weight != null && x.reps != null ? sum + x.weight * x.reps : sum), 0);
}

/** The heaviest working set this exercise has ever logged before `beforeISO`. */
export function bestWeightBefore(setLogs: readonly SetLog[] | undefined, taskId: string, subtaskId: string, beforeISO: string): number | null {
  let best: number | null = null;
  for (const log of setLogs ?? []) {
    if (log.taskId !== taskId || log.subtaskId !== subtaskId || log.dateISO >= beforeISO) continue;
    const top = topWeight(working(log));
    if (top != null && (best == null || top > best)) best = top;
  }
  return best;
}

export interface WorkoutTotals {
  /** Weight × reps over every done working set so far today. */
  volume: number;
  setsDone: number;
  /** Every set the strength exercises have today: logged rows, else the planned ones. */
  setsTotal: number;
  weightUnit: WeightUnit;
}

/**
 * The live figures a workout's header shows: volume and sets, across all of
 * the task's strength exercises (cardio rounds and timed steps don't count).
 */
export function workoutTotals(input: {
  taskId: string;
  dateISO: string;
  items: ScheduleEntry[];
  setLogs: readonly SetLog[] | undefined;
  valuesFor: (item: ScheduleEntry) => TargetValues;
  category: Pick<TaskCategory, "title" | "icon" | "fieldKind"> | null | undefined;
}): WorkoutTotals {
  const { taskId, dateISO, items, setLogs, valuesFor, category } = input;
  let volume = 0;
  let setsDone = 0;
  let setsTotal = 0;
  let weightUnit: WeightUnit | null = null;
  for (const item of items) {
    const values = valuesFor(item);
    const today = setLogFor(setLogs, taskId, item.id, dateISO);
    if (isRoundsStep(category, values) || !(hasStrengthTargets(values) || today)) continue;
    const sets = today?.sets ?? startingSets(values, previousSetLog(setLogs, taskId, item.id, dateISO));
    volume += setVolume(sets);
    setsDone += sets.filter((x) => x.done).length;
    setsTotal += sets.length;
    weightUnit ??= today?.weightUnit ?? values.weightUnit ?? null;
  }
  return { volume, setsDone, setsTotal, weightUnit: weightUnit ?? "kg" };
}

/** "4,250 kg" / "12.5k lb": volume at a glance. */
export function formatVolume(volume: number, unit: WeightUnit): string {
  const rounded = Math.round(volume);
  if (rounded >= 100_000) return `${Math.round(rounded / 1000)}k ${unit}`;
  return `${rounded.toLocaleString("en-US")} ${unit}`;
}

/** What the finish screen shows: time, steps, and each exercise logged today against last time. */
export function focusRecap(input: { state: FocusState; now: number; taskId: string; items: ScheduleEntry[]; setLogs: readonly SetLog[] | undefined }): FocusRecap {
  const { state, now, taskId, items, setLogs } = input;
  const lifts: FocusRecapLift[] = [];
  for (const item of items) {
    const today = setLogFor(setLogs, taskId, item.id, state.dateISO);
    const done = working(today);
    if (!today || done.length === 0) continue;
    const prev = working(previousSetLog(setLogs, taskId, item.id, state.dateISO));
    const top = topWeight(done);
    const best = bestWeightBefore(setLogs, taskId, item.id, state.dateISO);
    lifts.push({
      subtaskId: item.id,
      name: item.task,
      sets: done.length,
      reps: done.reduce((n, x) => n + (x.reps ?? 0), 0),
      topWeight: top,
      weightUnit: today.weightUnit ?? "kg",
      prevTopWeight: prev.length ? topWeight(prev) : null,
      prevReps: prev.length ? prev.reduce((n, x) => n + (x.reps ?? 0), 0) : null,
      volume: setVolume(done),
      record: top != null && best != null && top > best,
    });
  }
  return {
    totalMs: totalElapsedMs(state, now),
    stepsDone: state.doneStepIds.length,
    stepsTotal: state.stepIds.length,
    lifts,
    volume: lifts.reduce((sum, lift) => sum + lift.volume, 0),
    weightUnit: lifts[0]?.weightUnit ?? "kg",
  };
}
