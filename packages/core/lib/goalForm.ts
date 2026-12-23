/**
 * The goal form's finish line, shared by web and native: what it opens with,
 * what stops it saving, and the save itself. Nothing is written until
 * `saveGoal`, so a cancelled form leaves no tracker behind.
 */
import type { GoalFigures } from "./ai/assistantSafety";
import { todayISO } from "./dateUtils";
import { FIGURE_ERROR, parseFigure } from "./figure";
import { createGoal, createGoalTracker, setGoalTarget, updateGoal, type CreateGoalInput, type UpdateGoalInput } from "./goalMutations";
import { goalFinishTracker, trackerDirection, trackersForGoal, trackerTarget } from "./goalTarget";
import { formatTrackerFigure } from "./milestoneTargets";
import type { Goal, GoalDirection, Schedule } from "./scheduleTypes";
import { buildTrackerStat } from "./trackerStats";

export const FINISH_KINDS: { value: "metric" | "done"; label: string }[] = [
  { value: "metric", label: "Reach a number" },
  { value: "done", label: "Just get it done" },
];

export const DIRECTION_OPTIONS: { value: GoalDirection; label: string }[] = [
  { value: "increase_good", label: "Increasing is good" },
  { value: "decrease_good", label: "Decreasing is good" },
];

/** The finish line as typed. */
export interface FinishDraft {
  /** "" = none set. */
  kind: "" | "metric" | "done";
  /** "" = a new tracker, made from `title`, `unit` and `starting`. */
  trackerId: string;
  title: string;
  unit: string;
  starting: string;
  figure: string;
  direction: GoalDirection;
  /** Whether the person chose `direction` here. Never saved. */
  directionPicked: boolean;
}

const EMPTY: FinishDraft = {
  kind: "", trackerId: "", title: "", unit: "", starting: "", figure: "", direction: "increase_good", directionPicked: false,
};

/** The way from a start to the number to reach. Up, unless both can be read and the target is lower. */
function directionToward(starting: string, figure: string): GoalDirection {
  const from = parseFigure(starting);
  const to = parseFigure(figure);
  return typeof from === "number" && typeof to === "number" && to < from ? "decrease_good" : "increase_good";
}

/**
 * The draft with what was just typed or picked. A new tracker's direction
 * follows its start and number until the person picks one; one that already
 * exists keeps its own.
 */
export function editFinishDraft(
  draft: FinishDraft,
  patch: Partial<Pick<FinishDraft, "title" | "unit" | "starting" | "figure" | "direction">>,
): FinishDraft {
  const next = { ...draft, ...patch, directionPicked: draft.directionPicked || patch.direction !== undefined };
  if (next.trackerId || next.directionPicked) return next;
  return { ...next, direction: directionToward(next.starting, next.figure) };
}

/** The draft measuring `trackerId` ("" = a new tracker), with the figure and direction it already has. */
export function pickFinishTracker(schedule: Schedule, draft: FinishDraft, trackerId: string): FinishDraft {
  const tracker = schedule.progressTrackers.find((t) => t.id === trackerId);
  if (!tracker) return { ...draft, trackerId: "", figure: "", direction: "increase_good", directionPicked: false };
  // A "done" goal hides the figure its tracker still holds. It is the obvious one to offer.
  const figure = trackerTarget(schedule, tracker)?.value ?? tracker.goalValue;
  return {
    ...draft,
    trackerId,
    figure: figure === undefined ? "" : String(figure),
    direction: trackerDirection(schedule, tracker) ?? "increase_good",
    directionPicked: false,
  };
}

/** What the form opens with. A finish line whose tracker is gone counts as not set. */
export function openFinishDraft(schedule: Schedule, goal: Goal | null): FinishDraft {
  if (goal?.target?.kind === "done") return { ...EMPTY, kind: "done" };
  const tracker = goal && goalFinishTracker(schedule, goal.id);
  return tracker ? pickFinishTracker(schedule, { ...EMPTY, kind: "metric" }, tracker.id) : EMPTY;
}

/** The whole form: the goal's fields, "" where it has none, and its finish line. */
export interface GoalForm extends Required<CreateGoalInput> {
  finish: FinishDraft;
}

/** What the form opens with, for a goal or a new one. `saveGoal` needs it back to tell what was changed. */
export function openGoalForm(schedule: Schedule, goal: Goal | null): GoalForm {
  return {
    title: goal?.title ?? "",
    description: goal?.description ?? "",
    startDate: goal?.startDate ?? "",
    targetDate: goal?.targetDate ?? "",
    finish: openFinishDraft(schedule, goal),
  };
}

/** Switch the kind. A number starts from the goal's first tracker, or a new one when it has none. */
export function chooseFinishKind(
  schedule: Schedule,
  goalId: string | null,
  draft: FinishDraft,
  kind: FinishDraft["kind"],
): FinishDraft {
  if (kind !== "metric" || draft.trackerId || draft.title || draft.figure) return { ...draft, kind };
  const first = goalId ? trackersForGoal(schedule, goalId)[0] : undefined;
  return first ? pickFinishTracker(schedule, { ...draft, kind }, first.id) : { ...draft, kind };
}

/** The trackers to choose from. Two with one name also say which plan they're on. */
export function finishTrackerOptions(schedule: Schedule, goalId: string | null): { id: string; label: string; detail?: string }[] {
  const trackers = goalId ? trackersForGoal(schedule, goalId) : [];
  return trackers.map((t) => {
    const shared = trackers.some((other) => other !== t && other.title === t.title);
    const plan = shared ? schedule.plans.find((p) => p.id === t.planId)?.title : undefined;
    return { id: t.id, label: t.title, ...(plan ? { detail: plan } : {}) };
  });
}

export interface FinishErrors {
  title?: string;
  starting?: string;
  figure?: string;
}

/** The figures the draft holds, and what is wrong with it, by field. No errors = it can be saved. */
export function checkFinishDraft(draft: FinishDraft): { errors: FinishErrors; value?: number; starting?: number } {
  if (draft.kind !== "metric") return { errors: {} };
  const errors: FinishErrors = {};
  const value = parseFigure(draft.figure);
  if (value === undefined) errors.figure = "Enter the number to reach.";
  else if (value === null) errors.figure = FIGURE_ERROR;
  let starting: number | null | undefined;
  if (!draft.trackerId) {
    if (!draft.title.trim()) errors.title = "Name what you'll track.";
    starting = parseFigure(draft.starting);
    if (starting === null) errors.starting = FIGURE_ERROR;
  }
  return { errors, value: value ?? undefined, starting: starting ?? undefined };
}

/**
 * Where the finish line starts and ends, for the safety check, or undefined
 * while that isn't known. A tracker that has been logged starts from its last
 * reading, and `sinceISO` says that what's left has to fit from today.
 */
export function finishFigures(schedule: Schedule, draft: FinishDraft): (GoalFigures & { sinceISO?: string }) | undefined {
  const goal = draft.kind === "metric" ? parseFigure(draft.figure) : undefined;
  if (typeof goal !== "number") return undefined;
  if (!draft.trackerId) {
    const start = parseFigure(draft.starting);
    return typeof start === "number" ? { label: draft.title.trim(), unit: draft.unit.trim(), start, goal, direction: draft.direction } : undefined;
  }
  const tracker = schedule.progressTrackers.find((t) => t.id === draft.trackerId);
  if (!tracker) return undefined;
  const today = todayISO();
  const stat = buildTrackerStat(tracker, schedule.goals, schedule.metricEntries, today, schedule.preferences?.startDate);
  const now = stat.isDaily ? null : stat.latestValue;
  const start = now ?? tracker.startingValue;
  if (start === undefined) return undefined;
  // The form opens as "increasing is good" when nobody has said; that isn't an answer.
  const direction = draft.directionPicked || trackerDirection(schedule, tracker) ? draft.direction : undefined;
  return { label: tracker.title, unit: tracker.unit ?? "", start, goal, direction, ...(now === null ? {} : { sinceISO: today }) };
}

/** The goal's fields that differ from what the form opened with, and from what the goal holds now. */
function changedFields(goal: Goal, opened: GoalForm, form: GoalForm): UpdateGoalInput {
  const patch: UpdateGoalInput = {};
  for (const key of ["title", "description", "startDate", "targetDate"] as const) {
    const typed = form[key].trim();
    if (typed !== opened[key].trim() && typed !== (goal[key] ?? "")) patch[key] = typed;
  }
  return patch;
}

/**
 * Saves the goal form in one edit: the goal, a new tracker if it needs one, and
 * its finish line. `goalId` null makes a new goal, with `newId` when the caller
 * needs to know it. Returns `schedule` itself
 * while the form has something to fix, or when nothing was changed in it.
 *
 * `opened` is what the form opened with. Only what differs from it is written:
 * the rest may have synced in meanwhile, and nobody edited it here. It also
 * keeps a direction nobody chose from being saved as a choice.
 */
export function saveGoal(schedule: Schedule, goalId: string | null, opened: GoalForm, form: GoalForm, newId?: string): Schedule {
  const { finish: draft, ...fields } = form;
  const { errors, value, starting } = checkFinishDraft(draft);
  if (!fields.title.trim() || Object.keys(errors).length > 0) return schedule;
  const goal = goalId ? schedule.goals.find((g) => g.id === goalId) : null;
  if (goal === undefined) return schedule;

  let saved: Schedule;
  if (goal) {
    const patch = changedFields(goal, opened, form);
    saved = Object.keys(patch).length > 0 ? updateGoal(schedule, goal.id, patch) : schedule;
  } else {
    saved = createGoal(schedule, fields, newId);
  }
  const id = goal?.id ?? saved.goals[saved.goals.length - 1].id;

  const before = opened.finish;
  // Picking the direction it already had is no edit, so `directionPicked` doesn't count.
  if ((Object.keys(before) as (keyof FinishDraft)[]).every((key) => key === "directionPicked" || before[key] === draft[key])) return saved;

  if (draft.kind === "") return setGoalTarget(saved, id, null);
  if (draft.kind === "done") return setGoalTarget(saved, id, { kind: "done" });
  if (value === undefined) return saved;
  const made = draft.trackerId
    ? { schedule: saved, trackerId: draft.trackerId }
    : createGoalTracker(saved, id, { title: draft.title, unit: draft.unit, startingValue: starting });
  // Still the same measure: the part of it left alone keeps what it is now.
  const now = goal?.target;
  const same = now?.kind === "metric" && now.trackerId === draft.trackerId && before.trackerId === draft.trackerId ? now : null;
  return setGoalTarget(made.schedule, id, {
    kind: "metric",
    trackerId: made.trackerId,
    value: same && draft.figure === before.figure ? same.value : value,
    direction: same && draft.direction === before.direction ? same.direction : draft.direction,
  });
}

/**
 * A goal's finish line in one line, with where its tracker stands, or null when
 * none is set (which is how one whose tracker is gone reads). A daily tracker
 * adds up and starts over each day, so it has no standing value to show.
 */
export function finishLineText(schedule: Schedule, goal: Goal): string | null {
  if (goal.target?.kind === "done") return "Just get it done";
  if (goal.target?.kind !== "metric") return null;
  const { trackerId, value } = goal.target;
  const tracker = schedule.progressTrackers.find((t) => t.id === trackerId);
  if (!tracker) return null;
  const entries = schedule.metricEntries;
  const figure = (n: number) =>
    `${formatTrackerFigure(n, tracker, schedule.goals, entries)}${tracker.unit ? ` ${tracker.unit}` : ""}`;
  const stat = buildTrackerStat(tracker, schedule.goals, entries, todayISO(), schedule.preferences?.startDate);
  const now = stat.isDaily || stat.latestValue === null ? "" : ` now ${figure(stat.latestValue)}`;
  return `Reach ${figure(value)} · ${tracker.title}${now}`;
}
