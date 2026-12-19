/** The tracker form, shared by web and native: what it opens with and what it saves. */
import { readFigures } from "./figure";
import { trackerDirection, trackerTarget, type GoalsSource } from "./goalTarget";
import type { GoalDirection, ProgressTracker, TrackerCadence } from "./scheduleTypes";
import { trackerCadence } from "./trackerCadence";
import type { UpdateTrackerInput } from "./trackerMutations";

/** A tracker form's figures, as typed. */
export interface TrackerFigures {
  goalValue: string;
  startingValue: string;
  dailyTarget: string;
}

export interface TrackerForm {
  title: string;
  unit: string;
  figures: TrackerFigures;
  goalDirection: GoalDirection;
  cadence: TrackerCadence;
}

export function openTrackerForm(schedule: GoalsSource, tracker: ProgressTracker): TrackerForm {
  return {
    title: tracker.title,
    unit: tracker.unit ?? "",
    figures: {
      goalValue: String(trackerTarget(schedule, tracker)?.value ?? ""),
      startingValue: String(tracker.startingValue ?? ""),
      dailyTarget: String(tracker.dailyTarget ?? ""),
    },
    goalDirection: trackerDirection(schedule, tracker) ?? "increase_good",
    cadence: trackerCadence(tracker),
  };
}

/**
 * The form's figures and what can't be read in them. Where it shows a note
 * instead of a goal value (`doneGoalNote`), `values` has no `goalValue` key at
 * all, so saving leaves the stored one alone.
 */
export function readTrackerFigures(figures: TrackerFigures, goalNote: string | null) {
  const read = readFigures({ ...figures, ...(goalNote ? { goalValue: "" } : {}) });
  if (goalNote) delete read.values.goalValue;
  return read;
}

/** What `updateTracker` should write, or null while the form has something to fix. */
export function saveTrackerForm(form: TrackerForm, goalNote: string | null): UpdateTrackerInput | null {
  const title = form.title.trim();
  const { values, errors } = readTrackerFigures(form.figures, goalNote);
  if (!title || Object.keys(errors).length > 0) return null;
  return { title, unit: form.unit.trim(), goalDirection: form.goalDirection, cadence: form.cadence, ...values };
}
