/**
 * What focus mode shows for the step in front of you — the dial, the three
 * figures, the step strip and the main button — decided once, here, so the
 * web and iPhone screens only draw it.
 *
 * The dial follows the step's own fields, not its category's name:
 * - strength (sets & reps or weight): the current set's reps against the target;
 * - rounds (a fitness step with sets only): rounds done;
 * - timed (minutes or a duration): time left;
 * - checklist (none of those): steps done, with the step's amount;
 * - single (a task with no steps): one clock for the task.
 * Rest takes the dial over while it runs.
 */

import type { ScheduleEntry, TargetValues, WeightUnit } from "./scheduleEntry";
import type { LoggedSet, SetLog, Task, TaskCategory } from "./scheduleTypes";
import {
  allStepsDone,
  currentStepId,
  formatClock,
  formatVolume,
  restRemainingSeconds,
  stepCountdown,
  stepElapsedMs,
  stepTarget,
  totalElapsedMs,
  workoutTotals,
  type FocusState,
} from "./focusSession";
import { currentSetIndex, previousSetLog, setLogFor, startingSets } from "./setLogs";
import { formatStrengthTargets, hasStrengthTargets } from "./subtaskTargets";
import { isRoundsStep, showsStrengthFields } from "./taskFields";
import { formatMinutes, parseTimeToMinutes } from "./timeUtils";

export type FocusKind = "strength" | "rounds" | "timed" | "checklist" | "single";

/** Beyond this many segments the dial draws a smooth arc instead. */
export const MAX_DIAL_SEGMENTS = 24;

export interface FocusDialView {
  /** "focus" while working; "rest" while a rest counts down (drawn in ink, not green). */
  tone: "focus" | "rest";
  /** Equal segments to draw, or null for a smooth arc. */
  segments: number | null;
  /** Segments filled (segmented dials only). */
  filled: number;
  /** How much of the arc is filled, 0–1 (always set; segmented dials agree with it). */
  fraction: number;
  /** Small caps over the number: "Reps", "Left", "Rest", "Paused"… */
  label: string;
  /** The big number. */
  value: string;
  /** "/8" beside it, when the number counts toward something. */
  of: string | null;
  /** The line under it: "3 to go", "of 20:00", "200 g". */
  sub: string;
  /** What a screen reader says for the dial. */
  a11y: string;
}

export interface FocusFigure {
  key: "sets" | "volume" | "time" | "rounds" | "rest" | "steps" | "total" | "finish" | "elapsed" | "planned";
  label: string;
  value: string;
}

export type FocusPrimaryAction = "completeSet" | "completeRound" | "completeStep" | "finish";

export interface FocusView {
  kind: FocusKind;
  /** A strength workout: "Exercise n of N" and "Finish workout". */
  workout: boolean;
  running: boolean;
  resting: boolean;
  subtitle: string;
  /** The whole session's time, for the header pill. */
  totalClock: string;
  /** One entry per step, in order. Empty for a task with no steps. */
  strip: Array<"done" | "current" | "todo">;
  currentTitle: string;
  nextTitle: string | null;
  stepDone: boolean;
  /** The last step left to do: its main button finishes the session. */
  finalStep: boolean;
  /** Time left on a planned length (timed step or a task's own times), else null. */
  leftMs: number | null;
  targetLine: string;
  dial: FocusDialView;
  figures: FocusFigure[];
  primary: { action: FocusPrimaryAction; label: string };
  /** The step's sets, as saved today or as a fresh session would start them. */
  sets: LoggedSet[];
  /** The set being done now, -1 when all are done (strength and rounds only). */
  currentSet: number;
  /** "Set 2 of 4" / "Round 3 of 6", for the set dots. */
  setLabel: string;
  previous: SetLog | null;
  /** Whether today's row exists yet (a lift with no targets is still a lift once logged). */
  logged: boolean;
  showWeight: boolean;
  weightUnit: WeightUnit;
  /** Rest to start after a set or round, in seconds (0: none). */
  restSeconds: number;
}

export interface FocusViewInput {
  focus: FocusState;
  task: Pick<Task, "id" | "title" | "startTime" | "endTime" | "allDay" | "stepBufferMinutes">;
  items: ScheduleEntry[];
  valuesFor: (item: ScheduleEntry) => TargetValues;
  setLogs: readonly SetLog[] | undefined;
  category: Pick<TaskCategory, "title" | "icon" | "fieldKind"> | null | undefined;
  now: number;
  /** How long the running rest was when it started (plus any ±15s); unknown after a relaunch. */
  restTotalSeconds?: number;
}

/** "6:35 PM" — a wall-clock time, for the finish estimate. */
export function clockTime(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** The task's planned length from its times, across midnight if need be. Null when it has none. */
function taskMinutes(task: FocusViewInput["task"]): number | null {
  if (task.allDay) return null;
  const start = parseTimeToMinutes(task.startTime);
  const end = parseTimeToMinutes(task.endTime);
  if (start == null || end == null || start === end) return null;
  return end > start ? end - start : end + 1440 - start;
}

function minutesLeftPhrase(ms: number): string {
  if (ms < 60_000) {
    const s = Math.ceil(ms / 1000);
    return `${s} second${s === 1 ? "" : "s"} left`;
  }
  const m = Math.ceil(ms / 60_000);
  return `${m} minute${m === 1 ? "" : "s"} left`;
}

function segmented(filled: number, total: number): Pick<FocusDialView, "segments" | "filled" | "fraction"> {
  const f = Math.max(0, Math.min(filled, total));
  const fraction = total > 0 ? f / total : 0;
  return total > 0 && total <= MAX_DIAL_SEGMENTS ? { segments: total, filled: f, fraction } : { segments: null, filled: f, fraction };
}

function arc(fraction: number): Pick<FocusDialView, "segments" | "filled" | "fraction"> {
  return { segments: null, filled: 0, fraction: Math.max(0, Math.min(1, fraction)) };
}

export function focusView(input: FocusViewInput): FocusView {
  const { focus, task, items, valuesFor, setLogs, category, now } = input;
  const running = focus.runningSince != null;
  const resting = focus.restEndsAt != null;
  const total = items.length;

  const stepId = currentStepId(focus);
  const item = stepId ? items.find((i) => i.id === stepId) ?? null : null;
  const values: TargetValues = item ? valuesFor(item) : {};
  const previous = item ? previousSetLog(setLogs, task.id, item.id, focus.dateISO) : null;
  const todays = item ? setLogFor(setLogs, task.id, item.id, focus.dateISO) : null;
  const sets: LoggedSet[] = item ? todays?.sets ?? startingSets(values, previous) : [];
  const rounds = !!item && isRoundsStep(category, values);
  const strength = !!item && !rounds && (hasStrengthTargets(values) || !!todays);
  const workout = showsStrengthFields(category) && total > 0;
  const stepMs = stepElapsedMs(focus, now);
  const totalMs = totalElapsedMs(focus, now);
  const doneCount = focus.doneStepIds.filter((id) => focus.stepIds.includes(id)).length;

  const stepMin = item && !task.allDay ? stepTarget(item, values) : null;
  const kind: FocusKind = !item ? "single" : strength ? "strength" : rounds ? "rounds" : stepMin != null ? "timed" : "checklist";

  const everyDone = allStepsDone(focus);
  const stepDone = !!stepId && focus.doneStepIds.includes(stepId);
  const undone = focus.stepIds.filter((id) => !focus.doneStepIds.includes(id));
  const isFinal = total === 0 || everyDone || (undone.length === 1 && undone[0] === stepId);

  const order = [...focus.stepIds.slice(focus.stepIndex + 1), ...focus.stepIds.slice(0, focus.stepIndex)];
  const nextId = order.find((id) => !focus.doneStepIds.includes(id));
  const nextTitle = nextId ? items.find((i) => i.id === nextId)?.task ?? null : null;

  const currentSet = strength || rounds ? currentSetIndex(sets) : -1;
  const setsDone = sets.filter((s) => s.done).length;
  const setLabel = currentSet === -1 ? "" : `${rounds ? "Round" : "Set"} ${currentSet + 1} of ${sets.length}`;
  const restSeconds = item?.restSeconds ?? (task.stepBufferMinutes ? task.stepBufferMinutes * 60 : 0);

  // ── The dial ──
  let dial: FocusDialView;
  let leftMs: number | null = null;
  const plannedMs = kind === "single" ? (taskMinutes(task) ?? 0) * 60_000 : (stepMin ?? 0) * 60_000;
  if (resting) {
    const left = restRemainingSeconds(focus, now);
    const known = input.restTotalSeconds ?? 0;
    // The ticking clock lags the tap that started the rest: never show more than was set.
    const shown = known > 0 ? Math.min(left, known) : left;
    const whole = Math.max(known, shown, 1);
    const after = currentSet !== -1 ? `Next: ${setLabel.toLowerCase()}` : nextTitle ? `Next: ${nextTitle}` : "";
    dial = { tone: "rest", ...arc(shown / whole), label: "Rest", value: formatClock(shown * 1000), of: null, sub: after, a11y: `Rest, ${formatClock(shown * 1000)} left` };
  } else if (kind === "strength") {
    const target = values.reps ?? null;
    const reps = currentSet === -1 ? null : sets[currentSet].reps ?? 0;
    if (currentSet === -1 || target == null) {
      const sub = currentSet === -1 ? "All sets done" : setLabel;
      dial = {
        tone: "focus", ...segmented(setsDone, sets.length), label: "Sets", value: String(setsDone), of: `/${sets.length}`, sub,
        a11y: `${setsDone} of ${sets.length} sets done${currentSet === -1 ? "" : `, ${setLabel.toLowerCase()}`}`,
      };
    } else {
      const r = reps ?? 0;
      const sub = r < target ? `${target - r} to go` : r > target ? `${r - target} over` : setLabel;
      dial = {
        tone: "focus", ...segmented(r, target), label: "Reps", value: String(r), of: `/${target}`, sub,
        a11y: `${r} of ${target} reps, ${setLabel.toLowerCase()}${r < target ? `, ${target - r} to go` : r > target ? `, ${r - target} over` : ""}`,
      };
    }
  } else if (kind === "rounds") {
    const sub = currentSet === -1 ? "All rounds done" : setLabel;
    dial = { tone: "focus", ...segmented(setsDone, sets.length), label: "Rounds", value: String(setsDone), of: `/${sets.length}`, sub, a11y: `${setsDone} of ${sets.length} rounds done` };
  } else if (kind === "checklist") {
    const sub = item?.quantity?.trim() || `Step ${focus.stepIndex + 1} of ${total}`;
    dial = { tone: "focus", ...segmented(doneCount, total), label: "Steps", value: String(doneCount), of: `/${total}`, sub, a11y: `${doneCount} of ${total} steps done` };
  } else if (plannedMs > 0) {
    // Timed step, or a task with a planned length: count down.
    const cd = stepCountdown(focus, plannedMs, now);
    const label = cd.done ? "Time's up" : running ? "Left" : "Paused";
    dial = { tone: "focus", ...arc(stepMs / plannedMs), label, value: formatClock(cd.leftMs), of: null, sub: `of ${formatClock(plannedMs)}`, a11y: cd.done ? "Time's up" : minutesLeftPhrase(cd.leftMs) };
  } else {
    // No planned length: count up, lapping the dial once a minute.
    dial = { tone: "focus", ...arc((stepMs % 60_000) / 60_000), label: running ? "Elapsed" : "Paused", value: formatClock(stepMs), of: null, sub: "No set length", a11y: `${formatClock(stepMs)} elapsed` };
  }

  if (!resting && plannedMs > 0 && (kind === "timed" || kind === "single")) leftMs = stepCountdown(focus, plannedMs, now).leftMs;
  // A paused clock says so whatever the dial counts; the numbers stay as they were.
  if (!running && dial.tone === "focus" && dial.label !== "Time's up" && dial.label !== "Paused") {
    dial = { ...dial, label: "Paused", a11y: `Paused, ${dial.a11y}` };
  }

  // ── The figures ──
  let figures: FocusFigure[];
  if (kind === "strength") {
    const t = workoutTotals({ taskId: task.id, dateISO: focus.dateISO, items, setLogs, valuesFor, category });
    figures = [
      { key: "sets", label: "Sets", value: `${t.setsDone}/${t.setsTotal}` },
      { key: "volume", label: "Volume", value: formatVolume(t.volume, t.weightUnit) },
      { key: "time", label: total > 1 ? "Exercise" : "Time", value: formatClock(stepMs) },
    ];
  } else if (kind === "rounds") {
    figures = [
      { key: "rounds", label: "Rounds", value: `${setsDone}/${sets.length}` },
      { key: "time", label: "Time", value: formatClock(stepMs) },
      { key: "rest", label: "Rest", value: restSeconds > 0 ? formatClock(restSeconds * 1000) : "None" },
    ];
  } else if (kind === "single") {
    const planned = taskMinutes(task);
    figures = [
      { key: "elapsed", label: "Elapsed", value: formatClock(totalMs) },
      { key: "planned", label: "Planned", value: planned != null ? formatMinutes(planned) : "Open" },
      { key: "finish", label: "Finish", value: planned != null ? clockTime(now + Math.max(0, planned * 60_000 - stepMs)) : "—" },
    ];
  } else {
    // Steps: the finish is now plus what's left of every undone step that has a time.
    let leftMs = 0;
    let anyTimed = false;
    for (const id of undone) {
      const it = items.find((i) => i.id === id);
      const m = it && !task.allDay ? stepTarget(it, valuesFor(it)) : null;
      if (m == null) continue;
      anyTimed = true;
      leftMs += id === stepId ? Math.max(0, m * 60_000 - stepMs) : m * 60_000;
    }
    const end = parseTimeToMinutes(task.endTime);
    let finish = "—";
    if (anyTimed) finish = clockTime(now + leftMs);
    else if (end != null && !task.allDay) finish = clockTime(new Date(new Date(now).setHours(Math.floor(end / 60), end % 60, 0, 0)).getTime());
    figures = [
      { key: "steps", label: "Steps", value: `${doneCount}/${total}` },
      { key: "total", label: "Total", value: formatClock(totalMs) },
      { key: "finish", label: "Finish", value: finish },
    ];
  }

  // ── The main button ──
  const finishLabel = workout ? "Finish workout" : "Finish";
  let primary: FocusView["primary"];
  if ((kind === "strength" || kind === "rounds") && currentSet !== -1 && !stepDone) {
    primary = kind === "strength" ? { action: "completeSet", label: "Complete set" } : { action: "completeRound", label: "Complete round" };
  } else if (isFinal) {
    primary = { action: "finish", label: finishLabel };
  } else if (workout && kind === "strength") {
    primary = { action: "completeStep", label: "Next exercise" };
  } else {
    primary = { action: "completeStep", label: stepDone ? "Next" : "Done · next" };
  }

  const strip = focus.stepIds.map((id, i) => (focus.doneStepIds.includes(id) ? "done" : i === focus.stepIndex ? "current" : "todo") as "done" | "current" | "todo");
  const targetLine = item ? [stepMin != null ? formatMinutes(stepMin) : "", formatStrengthTargets(values, { rounds })].filter(Boolean).join(" · ") : "";

  return {
    kind,
    workout,
    running,
    resting,
    subtitle: workout ? `Exercise ${focus.stepIndex + 1} of ${total}` : total > 0 ? `Step ${focus.stepIndex + 1} of ${total}` : "Focus",
    totalClock: formatClock(totalMs),
    strip,
    currentTitle: item?.task ?? task.title,
    nextTitle,
    stepDone,
    finalStep: isFinal,
    leftMs,
    targetLine,
    dial,
    figures,
    primary,
    sets,
    currentSet,
    setLabel,
    previous,
    logged: !!todays,
    showWeight: !rounds && (values.weight != null || sets.some((s) => s.weight != null)),
    weightUnit: values.weightUnit ?? todays?.weightUnit ?? "kg",
    restSeconds,
  };
}
