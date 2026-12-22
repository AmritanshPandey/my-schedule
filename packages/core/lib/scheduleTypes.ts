/**
 * Shared PlanR domain types — extracted from `lib/useScheduleDB.ts` so both
 * `apps/web` and `apps/native` (via `packages/core`) work off one definition
 * instead of two that can drift. The root `lib/useScheduleDB.ts` re-exports
 * everything here for existing `@/lib/useScheduleDB` import sites.
 *
 * Pure types/interfaces only — no IndexedDB, no React, no DOM.
 */

import type { ScheduleEntry, TargetValues } from "./scheduleEntry";
import type { AccentColor } from "./colorSystem";
import type { GoalDirection } from "./trendUtils";
import type { PlanLifecycle } from "./planLifecycle";
import type { DayKey } from "./scheduleConstants";
import type { ScheduleSyncMeta } from "./stampSchedule";

export type { GoalDirection };
export type { ScheduleSyncMeta } from "./stampSchedule";
export type { DayKey } from "./scheduleConstants";

export type PlanCategory = "fitness" | "learning" | "work" | "health" | "routine";

/**
 * A per-Plan metric target (e.g. "burn 500 kcal/day by March 1"), stored on
 * `Plan.goals`. Predates — and is unrelated to — the first-class `Goal`
 * outcome entity below; named distinctly so the two don't collide.
 */
export interface PlanMetricGoal {
  id: string;
  metric: string;
  target: number;
  direction: "below" | "above";
  unit: string;
  startDate: string;
  deadline?: string;
}

/** Explicit user/system state for a Goal. Deliberately small for now — derived
 * states (at-risk, overdue, blocked) belong to a future intelligence layer. */
export type GoalStatus = "active" | "completed" | "paused" | "archived";

/** A goal's finish line: reach a figure on a tracker, or just get it done. */
export type GoalTarget =
  | { kind: "metric"; trackerId: string; value: number; direction: GoalDirection }
  | { kind: "done" };

/**
 * A first-class outcome the user is ultimately trying to achieve — the "why"
 * above a Plan's "what". Purely descriptive for now: no health/risk/score,
 * no derived progress. Plans optionally reference a Goal via `Plan.goalId`;
 * a Goal never stores its own Plan ids (see lib/goalMutations.ts).
 */
export interface Goal {
  id: string;
  title: string;
  description?: string;
  status: GoalStatus;
  /**
   * The goal's finish line: a tracker figure to reach, or "done". Absent =
   * not set yet. Owns the target that used to live on `ProgressTracker.goalValue`;
   * read it through `trackerTarget()` (lib/goalTarget.ts).
   */
  target?: GoalTarget;
  startDate?: string;
  targetDate?: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion: number;
}

/**
 * Domain event types recorded across the app (see lib/scheduleEvents.ts for
 * the shared append helper). Originally Goal-only (lib/goalMutations.ts);
 * broadened to cover AI Proposal lifecycle events (lib/proposalMutations.ts)
 * without a redesign — this is exactly the generic reuse the event log's
 * shape was designed for.
 */
export type DomainEventType =
  | "GOAL_CREATED"
  | "GOAL_UPDATED"
  | "GOAL_COMPLETED"
  | "GOAL_ARCHIVED"
  | "GOAL_DELETED"
  | "AI_PROPOSAL_CREATED"
  | "AI_PROPOSAL_ACCEPTED"
  | "AI_PROPOSAL_REJECTED"
  | "AI_PROPOSAL_FAILED";

/**
 * A minimal append-only domain event log, persisted on `Schedule.events`.
 * The shape is intentionally generic so future domain events (Plan,
 * Milestone, ...) can reuse it without a redesign. Capped (see
 * MAX_SCHEDULE_EVENTS) so it can't grow unbounded.
 */
export interface ScheduleEvent {
  id: string;
  type: DomainEventType;
  entityId: string;
  timestamp: string; // ISO 8601
  data?: Record<string, unknown>;
}

export interface TaskCompletionEvent {
  id: string;
  taskId: string;
  completedAt: string; // ISO 8601 timestamp (for "missed", the timestamp it was marked)
  completionType: "task" | "subtask" | "missed" | "slot" | "log";
  subtaskId?: string;  // present for subtask-level events (completed or missed)
  slotIndex?: number;  // present for slot-level events — index into getSlots(task)
  /** This completion's amount has been logged to its Finance tracker
   *  (lib/taskFields.ts) — so an entry deleted by hand isn't logged again. */
  amountLogged?: boolean;
  /** "log" events only: the amount logged (ml, pages, minutes) toward `Task.amount.target`. */
  value?: number;
  /**
   * "task" events only: how closely it was followed that day, 1–100, set when
   * marking it done ("Protein: 75%"). Absent reads as 100. Never decides
   * whether the day counts as done: the task event itself does that.
   */
  followed?: number;
  note?: string;
  /**
   * On a "missed" event: what had been ticked when the day closed, so a partly
   * done checklist keeps its real share even if the list changes later
   * (lib/taskProgress.ts). An optional field rather than a new event type —
   * older versions reject an unknown type but pass an unknown field through.
   */
  credit?: { done: number; total: number };
  /** On a "task" event: written by ticking a step, not by marking the task
   *  done — so unticking that day's last step takes it back. */
  auto?: boolean;
}

/**
 * Per-date override for a single occurrence of a recurring (weekday-template)
 * task — keyed by ISO date in `Task.exceptions`. Lets a user skip or edit just
 * one date without touching every weekday copy. Never overrides identity or
 * history (id / planId / completionHistory).
 */
export interface TaskException {
  skipped?: boolean;      // this date's occurrence is removed from the schedule
  startTime?: string;     // per-date time override (reschedule within the day)
  endTime?: string;
  title?: string;         // edit just this occurrence
  description?: string;
  /**
   * A note about *this date's* occurrence, shown alongside the task's own
   * description rather than replacing it — "felt tired, cut it short" under a
   * standing "Run 5k".
   *
   * Deliberately separate from `description` above, which is an OVERRIDE: set
   * that and the task's permanent description disappears for the day, which is
   * the wrong shape for a diary entry. For the same reason this is not part of
   * `OccurrenceFields` and `resolveOccurrence` never folds it into the task —
   * readers ask for it by date (see `occurrenceNote` in lib/taskOccurrence.ts).
   */
  note?: string;
}

/**
 * Recurrence rule layered on the weekday template. Absent = a plain weekly task
 * (every matching weekday). `weekly` with interval > 1 repeats every N weeks;
 * `once` is a single dated occurrence (lives in that date's weekday bucket).
 */
export type TaskRecurrence =
  | { type: "weekly"; interval: number; anchorISO: string }
  /** Every `interval` days, counting the anchor date as day one. Lives in all 7 weekday buckets. */
  | { type: "daily"; interval: number; anchorISO: string }
  /** Day `dayOfMonth` of each month (a short month falls back to its last day), never before the anchor. Lives in all 7 weekday buckets. */
  | { type: "monthly"; dayOfMonth: number; anchorISO: string }
  | { type: "once"; dateISO: string };

/**
 * A single time block ("phase") of a task within one day. A task with multiple
 * slots occupies several blocks on the same day but is still one task with one
 * shared completion. Times are in display format (e.g. "09:00 AM").
 */
export interface TaskSlot {
  startTime: string;
  endTime: string;
}

/**
 * A task's kind. "task" (default) is executed and tracked; "commitment" is
 * held time that blocks the calendar but is never tracked (shown as "Block"
 * in the task sheet). The old "session" kind is read as a task with steps
 * (scheduleNormalize.ts). Exported so UI state that mirrors it can't drift.
 */
export type TaskTypeValue = "task" | "commitment";

/**
 * A counted task: water in ml, reading in pages, meditation in minutes. Each
 * "log" completion event adds its `value`; the day is done once the logs reach
 * `target` (any log counts when there's no target).
 */
export interface TaskAmount {
  /** What is counted: an amount (ml, kcal), minutes, or a tally. Absent = "quantity". */
  kind?: "quantity" | "duration" | "count";
  target?: number;
  unit?: string;
  /** Quick-log presets (Water: [250, 500, 750]); absent = guessed from the unit, see lib/quickAmounts.ts. */
  quickAmounts?: number[];
}

/**
 * A named bundle of repeating tasks with no end date ("Morning routine":
 * water, stretch, journal). Stands alone or serves a goal; never inside a
 * plan. The routine holds no schedule or completion of its own: its tasks do,
 * each via `Task.routineId`.
 */
export interface Routine {
  id: string;
  title: string;
  icon?: string;
  color?: RitualColor;
  description?: string;
  goalId?: string;
  sortOrder?: number;
  archived?: boolean;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  startTime: string;
  endTime: string;
  /**
   * Ordered extra time blocks within the day. Absent = a single block described
   * by startTime/endTime. When present it is the full ordered set of phases and
   * startTime/endTime always mirror slots[0] (earliest) for back-compat with
   * readers that only understand a single block.
   */
  slots?: TaskSlot[];
  /**
   * The task's category — what *kind* of activity this is. Identity (icon and
   * colour) comes from the category, never from the task itself, so every
   * "Workout" block is the same hue without the user re-picking it each time.
   *
   * Optional because commitments carry no identity (they render neutral), and
   * because a task whose category was deleted still has to load. Resolve it
   * through `taskIdentity` (lib/taskIdentity.ts) rather than reading it raw.
   */
  categoryId?: string;
  planId: string;
  // ─── Completion state ───────────────────────────────────────
  completed?: boolean;
  completedAt?: string;               // ISO timestamp of last full completion
  completedSubtaskIds?: string[];
  completedSlotIndices?: number[];    // indices into getSlots(task) completed today (multi-slot tasks)
  missed?: boolean;                   // today's occurrence was marked "missed" — for a
                                       // multi-slot task this means EVERY slot is missed;
                                       // see missedSlotIndices for one phase at a time.
  missedAt?: string;                  // ISO timestamp it was marked missed
  missedSlotIndices?: number[];       // indices into getSlots(task) marked missed today
                                       // (multi-slot tasks) — the per-phase analogue of
                                       // completedSlotIndices, so one occurrence of a
                                       // repeated-same-day task can be missed independently
                                       // of its other occurrences.
  completionHistory?: TaskCompletionEvent[]; // append-only event log
  streakEnabled?: boolean;            // opt-in to streak tracking
  sortOrder?: number;                 // drag-reorder position within a day
  subtasks?: ScheduleEntry[];         // per-task subtask list (overrides plan.items)
  /** Whether subtasks start fresh each time or stay done. Absent = one-off
   *  tasks are Steps, repeating ones a Checklist. Read it through
   *  `subtaskModeOf` (lib/subtaskMode.ts), never directly. */
  subtaskMode?: "checklist" | "steps";
  /** The task this one-off carries on from ("Continue on…"). Its steps are the
   *  same steps, so finishing one finishes it on both. */
  continuesTaskId?: string;
  /**
   * Standard rest inserted between steps, in minutes. Counts toward the step
   * total (and the "fits the allotted time" check) but never moves the task's
   * start/end. Only meaningful for a task with two or more steps.
   */
  stepBufferMinutes?: number;
  /**
   * "task" (default) is executed and tracked. "commitment" is
   * held time — commute, fixed office hours — that blocks the calendar but is
   * never checked off and never counts toward any statistic. See
   * `isTrackedTask` in lib/taskCompletion.ts.
   */
  taskType?: TaskTypeValue;            // undefined treated as "task"
  exceptions?: Record<string, TaskException>; // per-date overrides, keyed by ISO date
  recurrence?: TaskRecurrence;         // absent = weekly (every matching weekday)
  /**
   * Optional active window (ISO "YYYY-MM-DD"). The task only appears on dates
   * within [activeFrom, activeUntil]; either bound may be omitted for an open
   * start/end. Layers on top of the weekday template and recurrence rule, so a
   * habit can run only Mar 1–Apr 30 without editing each weekday copy.
   */
  activeFrom?: string;
  activeUntil?: string;
  /**
   * Groups this task with exactly one other task that occupies the same time
   * slot (e.g. "Cardio" + "Workout" both at the gym at 6pm) so the calendar
   * renders them as one combined block instead of splitting into lanes.
   * Purely a rendering hint — each task keeps its own category, completion
   * state, and stats. Shared by exactly the tasks in the pair; see
   * lib/taskMerge.ts.
   */
  mergeGroupId?: string;
  /** Minutes before this task starts to remind; absent = the Settings default
   *  (lib/reminders.ts). 0 = at the start. */
  reminderLeadMinutes?: number;
  /**
   * Takes the whole day rather than a block of it. `startTime`/`endTime` still
   * hold the day bounds (for older readers), but they are not a duration: an
   * all-day task adds no planned minutes and never blocks free time. Only ever
   * `true`; absent means timed.
   */
  allDay?: true;
  /**
   * The category-specific fields (subject, servings, amount…), keyed by the
   * field's key in its category's template (lib/taskFields.ts). Only filled
   * fields are stored.
   */
  details?: TaskDetails;
  /** The routine this task belongs to (`schedule.routines`). Absent = not part of a routine. */
  routineId?: string;
  /** Set on a counted task; see TaskAmount. */
  amount?: TaskAmount;
}

/** Category-specific task field values — text or numbers, keyed by field. */
export type TaskDetails = Record<string, string | number>;

/** Which field template a category's tasks use (lib/taskFields.ts). */
export type TaskFieldKind =
  | "fitness" | "study" | "work" | "cooking" | "chores"
  | "finance" | "shopping" | "travel" | "wellness" | "creative";

export interface SummaryConfig {
  label: string;
  metaKey: string;
  unit: string;
  colorClass?: string;
}

export interface PlanCoachMessage {
  role: "user" | "assistant";
  content: string;
  type?: "confirmation";
  suggestedMilestones?: Array<{ title: string; description: string; targetDate?: string }>;
}

export interface Plan {
  id: string;
  title: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  category: PlanCategory;
  emoji: string;
  color: AccentColor;
  items: ScheduleEntry[];
  metaFields?: string[];
  summary?: SummaryConfig[];
  goals?: PlanMetricGoal[];
  metric?: { name: string; unit: string };
  coachMessages?: PlanCoachMessage[];
  /**
   * Set on an ongoing plan whose tasks moved into this routine. Such a plan is
   * hidden from plan lists (`isListedPlan`) but kept so old references resolve.
   */
  convertedToRoutineId?: string;
  /**
   * Optional link to a first-class Goal (the outcome this plan serves).
   * Undefined = no Goal, which is the default for every existing Plan and
   * remains fully valid — never made mandatory. A Goal's plans are derived
   * by filtering on this field (see lib/goalMutations.ts); it is never
   * stored as a reverse list on Goal.
   */
  goalId?: string;
  /**
   * Explicit user-set lifecycle state, distinct from the *derived* health in
   * lib/planInsights.ts's `derivePlanStatus` — that one answers "how is this
   * going", this one answers "is this running at all". They are never
   * interchangeable: a plan can be `active` and `at_risk` at once.
   *
   * Absent means `active`, so every existing Plan keeps working untouched.
   * A `paused` plan is deliberately held: its tasks stop being expected, so
   * they raise no misses and count toward no consistency figure (see
   * `isPlanRunning`). That is the whole point — pausing must be a way out of
   * a failing streak, not a silent way to keep failing.
   */
  status?: PlanLifecycle;
  /** Set on a plan built by a generating template (the 5K): what to rebuild its future sessions from. */
  generator?: PlanGenerator;
}

/** What the "Run a 5K" template asks for. Distances in km, paces in seconds per km. */
export interface RunPlanInputs {
  currentDistanceKm: number;
  easyPaceSecPerKm: number;
  targetDistanceKm: number;
  /** Absent = "just finish". */
  targetPaceSecPerKm?: number;
  weeks: number;
  runDays: DayKey[];
  /** "HH:MM" 24-hour; absent = any time that day. */
  startTime?: string;
  /** ISO "YYYY-MM-DD", day one of week one. */
  startISO: string;
}

export interface PlanGenerator {
  templateId: string;
  inputs: RunPlanInputs;
  /** Bumped whenever the inputs change, so rebuilt sessions can be told apart. */
  inputsVersion: number;
}

/**
 * A dated, individually planned occurrence of a routine within a plan: the
 * Session in Goal → Plan → Routine → Session → Task → Execution. Its tasks are
 * what was PLANNED; what actually happened lives in SessionLog and never
 * overwrites them.
 */
export interface Session {
  id: string;
  planId: string;
  /** "easy" | "intervals" | "tempo" | "long" | "race" for running; free string per domain. */
  routineKey?: string;
  title: string;
  dateISO: string;
  /** "HH:MM" 24-hour; absent = any time that day. */
  startTime?: string;
  estimatedMinutes?: number;
  tasks: SessionTask[];
  /** "missed" is derived: planned and the date has passed (sessions.ts). */
  status: "planned" | "done" | "skipped";
  generated?: { weekIndex: number; slot: number; inputsVersion: number };
  /** Set when the user edits or moves it by hand; a rebuild never touches it again. */
  editedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** Base task plus a typed payload: a new kind joins the union without touching the base. */
export type SessionTask =
  | { id: string; kind: "simple"; title: string; notes?: string }
  | {
      id: string;
      kind: "distance";
      title: string;
      notes?: string;
      plan: { distanceM: number; paceSecPerKm?: number; repeats?: number; restSec?: number };
    };

export type RunEffort = "easy" | "ok" | "hard";

/** What actually happened in a session. Never written into the Session itself. */
export interface SessionLog {
  id: string;
  sessionId: string;
  source: "mark" | "manual" | "health";
  actual?: { distanceM: number; durationSec: number; effort?: RunEffort };
  /** HealthKit workout UUID, so the same run is never logged twice. */
  healthWorkoutId?: string;
  note?: string;
  loggedAt: string;
}

/** A proposed change to a generated plan. Nothing changes until it is accepted. */
export interface PlanAdjustment {
  id: string;
  planId: string;
  /** The plan week it applies from (1-based). */
  weekIndex: number;
  kind: "pace" | "repeat-week" | "ease";
  detail: Record<string, number>;
  /** Plain-language why, shown to the user. */
  reason: string;
  decision: "pending" | "accepted" | "held";
  decidedAt?: string;
  createdAt: string;
}

export interface ProgressTracker {
  id: string;
  /** "" = no plan: the tracker belongs to a goal, or did until that was deleted. */
  planId: string;
  /** The goal that owns this tracker. Absent = not owned by a goal. */
  goalId?: string;
  title: string;
  type: "number";
  unit?: string;
  goalDirection?: GoalDirection;
  goalValue?: number;
  /**
   * The value this tracker started from — needed to compute a % of the way
   * to `goalValue` (see lib/milestoneHealth.ts). Optional: a tracker with no
   * explicit starting value falls back to its earliest MetricEntry, so
   * existing trackers need no migration.
   */
  startingValue?: number;
  /**
   * A per-day amount to hit, for metrics you accumulate through the day
   * (water, protein, minutes read). Its presence is what makes a tracker
   * *cumulative daily* rather than *point-in-time*: the page fills a ring from
   * that day's summed entries and resets at midnight.
   *
   * Deliberately separate from `goalValue`, which is an *overall* target the
   * tracker moves toward once (weight to 70kg, a test score to 700). The two
   * answer different questions and a tracker can carry either, both, or
   * neither — so this could not be folded into the existing field.
   */
  dailyTarget?: number;
  /**
   * How often this metric wants an entry — the check-in rhythm the Tracking
   * page, Today and Overview prompt against (see lib/trackerCadence.ts).
   * Optional: an unset cadence reads as "daily" for a tracker with a
   * `dailyTarget` (it already resets every day) and "weekly" otherwise, so
   * every existing tracker gets a sensible rhythm with no migration.
   */
  cadence?: TrackerCadence;
}

/** How often a tracker asks for an entry. */
export const TRACKER_CADENCES = ["daily", "weekly", "monthly", "yearly"] as const;
export type TrackerCadence = typeof TRACKER_CADENCES[number];

export interface MetricEntry {
  id: string;
  planId: string;
  trackerId: string;
  value: number;
  date: string; // ISO "YYYY-MM-DD"
}

/**
 * The user's answer to one suggested progression step for one subtask in one
 * period. Append-only; the id is `taskId~subtaskId~periodStartISO`, so
 * accepting and holding the same period are the same record (last write wins)
 * and two devices deciding the same period merge instead of duplicating.
 */
export interface ProgressionStep {
  id: string;
  taskId: string;
  subtaskId: string;
  /** Start of the period whose consistency earned the suggestion. */
  periodStartISO: string;
  decision: "accepted" | "held";
  /** Absolute values after the step (only the figures that changed). */
  to: TargetValues;
  /** ISO datetime of the decision. */
  decidedAt: string;
}

/** One logged set. Only the figures the subtask tracks are filled in. */
export interface LoggedSet {
  weight?: number;
  reps?: number;
  /** Minutes, for timed work (a cardio interval). */
  minutes?: number;
  /** A warm-up set — shown, but not counted as a working set. */
  warmup?: boolean;
  done: boolean;
}

/**
 * The sets one subtask got on one day. One row per session rather than per
 * set keeps the synced document small (each row also carries a sync stamp),
 * and the id `taskId~subtaskId~dateISO` makes logging the same session twice
 * an overwrite rather than a duplicate.
 */
export interface SetLog {
  id: string;
  taskId: string;
  subtaskId: string;
  dateISO: string;
  weightUnit?: "kg" | "lb";
  sets: LoggedSet[];
  /** ISO datetime the session was saved. */
  completedAt: string;
}

/**
 * The time one focus session put into a task (lib/focusLogs.ts). A row per
 * session, so a task focused on twice in a day has two, and a session that
 * ended with steps left still counts. The id `taskId~startedAt` makes saving
 * the same session twice an overwrite. Never decides whether a task is done.
 */
export interface FocusLog {
  id: string;
  taskId: string;
  /** The day of the occurrence that was worked. */
  dateISO: string;
  /** ISO datetime the session started. */
  startedAt: string;
  /** Time on the clock, pauses left out. */
  seconds: number;
}

export interface Milestone {
  id: string;
  planId: string;
  title: string;
  description?: string;
  startDate: string;              // ISO "YYYY-MM-DD"
  plannedDurationDays: number;
  plannedEndDate: string;         // ISO "YYYY-MM-DD"
  actualCompletedDate?: string;   // ISO "YYYY-MM-DD"
  status: "upcoming" | "active" | "completed" | "delayed";
  linkedActivities: string[];
  linkedTrackers: string[];
  /**
   * Routine (Ritual) ids whose follow-through counts toward this milestone —
   * each due day is an expected occurrence, the same way a linked task's is
   * (see lib/milestoneHealth.ts). Optional so milestones written before
   * routines could be linked still load; normalization fills in `[]`.
   */
  linkedRituals?: string[];
  /**
   * The figure the primary linked tracker (`linkedTrackers[0]`) should reach
   * by `plannedEndDate` — this milestone's checkpoint on the tracker's planned
   * path (lib/milestoneTargets.ts). Unset = implied by spreading the tracker's
   * `goalValue` across its milestones by date.
   */
  targetValue?: number;
  /** Deprecated: hand links no longer decide what counts (lib/milestoneAutoLinks.ts). Read by nothing. */
  autoLinkOff?: { tasks?: boolean; tracker?: boolean };
  /**
   * What success means for this milestone (lib/milestoneCriteria.ts): the
   * figure each of the plan's trackers should reach, keyed by tracker id. A
   * tracker counts toward the milestone exactly when it has a target here.
   * Absent = the legacy single `targetValue` on `linkedTrackers[0]`.
   */
  trackerTargets?: Record<string, number>;
  /**
   * The share (0-100) of the plan's tasks due inside the milestone's dates
   * (plus any linked routines' due days) that has to get done. Unset = no
   * consistency goal.
   */
  consistencyTarget?: number;
  /**
   * False once someone undid an automatic completion: from then on this
   * milestone is completed by hand only, so meeting its targets again
   * doesn't immediately re-complete it.
   */
  autoComplete?: false;
  createdAt: string;
  updatedAt: string;
  // Legacy fields retained for backward-compatible reads/writes.
  targetDate?: string;            // deprecated: mirrors plannedEndDate
  estimatedDays?: number;         // deprecated: mirrors plannedDurationDays
  linkedTrackerId?: string;       // deprecated: first linkedTrackers item
  completionStatus?: "pending" | "completed";
  completedDate?: string;         // deprecated: mirrors actualCompletedDate
  notes?: string;
  sortOrder: number;
}

export const RITUAL_COLORS = ["rose", "sky", "violet", "amber", "emerald", "fuchsia", "orange", "cyan", "indigo", "teal"] as const;
export type RitualColor = typeof RITUAL_COLORS[number];

/**
 * How a Routine's completion is measured. Absent/undefined ≡ "checkbox" —
 * every ritual created before this field existed keeps behaving exactly as
 * a plain done/not-done habit, with zero migration.
 *
 * "times" is a sibling of "checklist" for a routine that happens several
 * times a day (e.g. water at 8am/1pm/6pm) rather than once — same storage,
 * same per-item completion, same day-complete-only-when-every-item-is-done
 * rule; see `RitualStep`'s own comment for what `label` holds under each type.
 */
export const RITUAL_TRACKING_TYPES = ["checkbox", "quantity", "duration", "count", "checklist"] as const;
export type RitualTrackingType = typeof RITUAL_TRACKING_TYPES[number];

/**
 * One named item in a Ritual's `steps` list — see that field's own comment
 * for how its meaning (individually completable vs. descriptive-only)
 * depends on the ritual's trackingType.
 *
 * For trackingType "times", `label` is not free text — it's a raw 24-hour
 * "HH:MM" string (the same representation `Ritual.time` uses everywhere
 * else), one per daily occurrence, kept sorted ascending. Every renderer
 * formats it through `formatDisplayTime` before showing it, exactly like
 * `ritual.time` itself.
 */
export interface RitualStep {
  id: string;
  label: string;
  /**
   * Optional "HH:MM" for a descriptive item — "Lunch: dal, rice, salad" at
   * 13:00 on a diet routine. Reference detail only: it never schedules
   * anything or changes when the routine counts as done. Unused by "times",
   * whose `label` already is the time.
   */
  time?: string;
}

/**
 * Richer recurrence than a plain weekday set. `repeatDays` on `Ritual` stays
 * the canonical, derived weekday projection that every existing reader
 * (streak calc, timeline grouping, reminders) already understands — this is
 * layered on top for `interval` scheduling (every N days) and to remember
 * which preset ("Weekdays", "Weekends"...) produced the current `repeatDays`,
 * so re-opening the edit form doesn't collapse back to "Custom".
 */
export type RitualRecurrenceKind = "daily" | "weekdays" | "weekends" | "custom" | "interval";
export interface RitualRecurrence {
  kind: RitualRecurrenceKind;
  days?: DayKey[];        // custom only
  intervalDays?: number;  // interval only, >= 2
  anchorDate?: string;    // ISO "YYYY-MM-DD" — day 0 of the interval cycle
}

export interface Ritual {
  id: string;
  title: string;
  time: string;           // "HH:MM" 24-hour — stays required even for anyTime
                           // routines (see `anyTime`), so existing normalization
                           // (which validates `typeof time === "string"`) never
                           // has to change to accept a routine with no time.
  duration?: number;      // minutes (display only)
  repeatDays?: DayKey[];  // undefined / empty = every day
  color?: RitualColor;
  notes?: string;
  sortOrder?: number;     // drag-reorder position

  // ── Generic tracking (all optional; undefined ⇒ today's plain checkbox habit) ──
  trackingType?: RitualTrackingType;
  target?: number;         // per-scheduled-day goal — quantity/duration/count only
  unit?: string;           // "ml" | "kcal" | "g" | "min" | "pages" | "reps" | custom
  quickAmounts?: number[]; // explicit quick-log presets (e.g. Water's [250,500,750]);
                           // falls back to a unit-based guess when unset — see lib/quickAmounts.ts
  // "checklist": each step is its own checkbox (RitualCompletion.stepId),
  // and the day counts done once every step is. "times": same as checklist,
  // but each step's label is a raw "HH:MM" occurrence time rather than a
  // free-text label — a routine that happens several times a day (e.g. water
  // at 8am/1pm/6pm) instead of once. "checkbox": steps are a purely
  // descriptive sub-item list (e.g. "Hair" -> coconut oil, shampoo,
  // conditioner) — never individually completed; one tap on the routine's
  // own checkbox covers all of them. Unused by "quantity"/"duration"/"count".
  steps?: RitualStep[];

  recurrence?: RitualRecurrence;
  anyTime?: boolean;       // true ⇒ `time` is ignored by grouping/timeline/reminders
  icon?: string;           // key into components/SectionIcons.tsx's registry (iconGlyph/getIconPickerStyle)
  description?: string;
  /**
   * The task behind this ritual, per weekday it has a copy in. Set only on the
   * rituals `routineView` builds (lib/routines.ts), never stored: it is what
   * `ritualScheduledOnDate` and reminders read the task's own dates, repeat rule
   * and lead time from.
   */
  copies?: Partial<Record<DayKey, Task>>;
  /**
   * The last day this was expected, when the plan its task answers to is paused
   * or completed ("" when it never was). View only, like `copies`.
   */
  expectedUntil?: string;
}

export type Activity = Task;
export type ProgressEntry = MetricEntry;

export type DayActivities = Record<DayKey, Task[]>;


/**
 * One completion/log row for a Ritual. For a plain checkbox routine this is
 * unchanged from before — exactly `{ritualId, date}`, one row per day,
 * toggled in place (see `toggleRitualCompletion` in lib/ritualCompletions.ts).
 *
 * For quantity/duration/count/checklist routines, multiple rows can exist
 * for the same (ritualId, date) — each one an individually-timestamped log
 * event (`appendRitualLog`/`toggleRitualStep`), never toggled/deduped.
 *
 * A row with neither `value` nor `stepId` is a "day marked done" sentinel —
 * this is what every legacy row already looks like, so `isRitualDayComplete`
 * (lib/consistency/ritualDayStatus.ts) treats it as complete regardless of
 * the ritual's trackingType. This is the backward-compat guarantee: no
 * existing completion is ever reinterpreted as incomplete.
 */
export interface RitualCompletion {
  ritualId: string;
  date: string;        // ISO "YYYY-MM-DD"
  id?: string;         // uid(); absent on every legacy row
  timestamp?: string;  // ISO datetime of this specific log event
  value?: number;      // amount logged — quantity/duration/count
  stepId?: string;     // which checklist step this row completes
  note?: string;
  /**
   * How closely the routine was followed that day, 1–100 — set by the user
   * when marking the day done ("Protein intake: 75%"). Only meaningful on the
   * day-done sentinel row; absent means 100, so every completion written
   * before this field existed reads as fully followed. It never decides
   * whether the day counts as done — marking it done does that. See
   * `ritualDayProgress` in lib/consistency/ritualDayStatus.ts.
   */
  followed?: number;
  /**
   * The day was done by the task's own rule (its goal reached, its items or
   * steps ticked), not by a mark made by hand. Only in the rows built from
   * tasks (`rowsOfHistory`, lib/routines.ts), never stored.
   */
  auto?: true;
  /** The day closed as missed with only this much of it done. View only, like `auto`. */
  missed?: true;
}

export interface Note {
  id: string;
  title: string;
  body: string;          // markdown source (paragraphs + "- [ ]" checklists)
  createdAt: string;     // ISO
  updatedAt: string;     // ISO
  pinned?: boolean;
  tags?: string[];       // free-text labels for grouping/filtering
  linkedTaskIds?: string[]; // ids of tasks this note references
  linkedPlanIds?: string[]; // ids of plans this note was used to generate (AI "turn into plan")
}

export interface SchedulePreferences {
  dayStartTime?: string;
  /**
   * @deprecated The "End of day" setting was removed; nothing reads this. Kept
   * so values saved by older builds still validate and round-trip through sync.
   */
  dayEndMinutes?: number;
  /** @deprecated See `dayEndMinutes`. */
  dayEndAuto?: boolean;
  /**
   * ISO date ("YYYY-MM-DD") from which analytics are measured. Streaks,
   * trends, and consistency ignore everything before it, so the empty weeks
   * that predate a user adopting the app don't drag their numbers down.
   * Unset = measure over all history (the original behaviour).
   */
  startDate?: string;
  /**
   * Watermark for the auto-miss rollover: the last schedule day whose tasks have
   * been reconciled into missed marks. Advances forward only, so past days are
   * never re-scanned and adopting the feature doesn't retroactively miss history.
   */
  lastRolloverISO?: string;
  /**
   * Missed occurrences the user has handled (dismissed or rescheduled), as
   * `${taskId}|${dateISO}` keys. "Needs attention" hides these; the underlying
   * `"missed"` history event is kept so analytics stay accurate.
   */
  acknowledgedMisses?: string[];
  /**
   * Rows of "Needs attention" the user has dismissed that are NOT missed
   * occurrences — at-risk routines and milestones. Each key ends in the date
   * that made the row appear (see lib/attentionDismissal.ts), so a genuinely
   * new instance of the same problem comes back rather than being silenced
   * forever. Nothing underlying is deleted; this only hides card rows.
   */
  acknowledgedAttention?: string[];
  /**
   * Hours of sleep the user needs, used to size the "waking window" the
   * Overview's "Where the day goes" active-hours bar measures free/overbooked
   * time against (see lib/timeline/sleepWindow.ts). Half-hour granularity,
   * clamped to [MIN_SLEEP_HOURS, MAX_SLEEP_HOURS]. Unset = DEFAULT_SLEEP_HOURS.
   */
  sleepHours?: number;
  /** The plan the user last added a task to — the new-task form's fallback guess (lib/taskGuess.ts). */
  lastTaskPlanId?: string;
  /** Blocks whose automatic combine was undone, by `combineGroupKey` — never combined again (lib/combineDuplicates.ts). */
  combineDeclined?: string[];
  /**
   * Vacation mode: dated breaks (inclusive, sorted, non-overlapping) on which
   * nothing is expected — no misses, no streak breaks, no reminders. See
   * lib/vacation.ts.
   */
  vacations?: VacationRange[];
}

/** One stretch of time off. Both ends inclusive, "YYYY-MM-DD". */
export interface VacationRange {
  id: string;
  startISO: string;
  endISO: string;
}

/**
 * A kind of activity — "Workout", "Deep work", "Study".
 *
 * Owns the icon and colour that every task in it renders with, so a hue on the
 * timeline encodes what you are doing rather than which task object you happen
 * to be looking at. Categories are user-managed (Settings → Categories) and are
 * back-filled from each task's old per-task icon on first load after upgrade.
 */
/**
 * What a category's time *is*, for the day's accounting.
 *
 * Not every hour on the timeline is work. Sleep is recovery the day is built
 * around, and rest ("Chill", a walk, reading) is recovery you schedule on
 * purpose — counting either as committed effort is what made the Overview
 * report a 25-hour day. Absent means "active": the safe default, since a
 * category nobody has classified is far more likely to be work than rest.
 */
export type CategoryKind = "active" | "rest" | "sleep";

/** A building block a category can put on its subtask rows. */
export type SubtaskFieldKey = "time" | "setsReps" | "weight" | "rest" | "progression" | "quantity" | "cost" | "detail" | "info" | "deadline";

export interface TaskCategory {
  id: string;
  title: string;
  /** A `SECTION_ICONS` name (components/SectionIcons.tsx). */
  icon: string;
  color: AccentColor;
  sortOrder?: number;
  /** Group this category is filed under. One level only; unset = top level. */
  parentId?: string;
  /** Which fields its subtask rows show (lib/taskFields.ts). Unset = the defaults for its kind. */
  subtaskFields?: SubtaskFieldKey[];
  /** See CategoryKind. Unset = "active". */
  kind?: CategoryKind;
  /**
   * The field template its tasks use (lib/taskFields.ts). Unset = suggested
   * from the title or icon; "none" = no category-specific fields; "custom" =
   * the person's own `customFields`.
   */
  fieldKind?: TaskFieldKind | "none" | "custom";
  /**
   * The person's own task fields, used when `fieldKind` is "custom". Kept when
   * they switch to a built-in set, so switching back restores them.
   */
  customFields?: CustomTaskField[];
}

/** The value types a custom task field can hold. */
export type CustomTaskFieldType = "text" | "longtext" | "number" | "minutes" | "date" | "select" | "money" | "percent";

/** One field a person added to a category (lib/taskFields.ts). */
export interface CustomTaskField {
  /** Stable id: a task's value is stored under it, so renaming keeps the data. */
  key: string;
  label: string;
  type: CustomTaskFieldType;
  /** The choices, for a "select" field. */
  options?: string[];
  /** Part of the task's planned length: the form sums these into the end time. */
  role?: "duration";
}

/**
 * How one Goal relates to another (§6.4). Two are directional and two are
 * mutual, which changes how they read and how they are resolved:
 *
 *  - `supports` — progress on `from` makes `to` more likely. Directional.
 *  - `depends_on` — `from` needs progress on `to` first. Directional, and the
 *    one with real downstream consequences: a blocked goal is blocked whether
 *    or not it is itself behind.
 *  - `conflicts_with` — both compete for the same time, energy or money.
 *    Mutual; stored from whichever side the user created it.
 *  - `shares_resource` — both draw on one limited thing. Mutual.
 */
export type GoalConnectionType = "supports" | "depends_on" | "conflicts_with" | "shares_resource";

export interface GoalConnection {
  id: string;
  /** The goal the relationship is stated from. */
  fromGoalId: string;
  toGoalId: string;
  type: GoalConnectionType;
  /** Optional free text — e.g. which resource is shared. */
  note?: string;
  createdAt: string;
}

export interface Schedule {
  /**
   * Which data model wrote this (lib/modelVersion.ts). Absent = written before
   * versions existed, read as 0. An app meeting a NEWER version goes read-only.
   */
  modelVersion?: number;
  goals: Goal[];
  /**
   * Typed relationships between goals. Kept as its own flat list rather than
   * as arrays on each Goal so a connection has exactly one representation and
   * deleting either endpoint can be resolved in one pass.
   */
  goalConnections: GoalConnection[];
  plans: Plan[];
  categories: TaskCategory[];
  activities: DayActivities;
  progressTrackers: ProgressTracker[];
  metricEntries: MetricEntry[];
  milestones: Milestone[];
  /** Named bundles of repeating tasks; see Routine. */
  routines: Routine[];
  /**
   * The pre-model-v2 routine store. Migration turns each ritual into a
   * Routine plus a Task (keeping the ritual's id) and leaves these untouched,
   * read by nothing, for one release so a backup can still be restored.
   * Deleted in Phase 4.
   */
  rituals: Ritual[];
  ritualCompletions: RitualCompletion[];
  notes: Note[];
  events: ScheduleEvent[];
  /** Optional at the boundary: schedules written before sessions existed have none. */
  sessions?: Session[];
  sessionLogs?: SessionLog[];
  planAdjustments?: PlanAdjustment[];
  preferences: SchedulePreferences;
  /** One row per subtask per day's session of logged sets (focus mode / Log sets). */
  setLogs?: SetLog[];
  /** Time spent in focus, one row per session. Absent = none saved yet. */
  focusLogs?: FocusLog[];
  /** The user's accept/hold answers to suggested progression steps. */
  progressionSteps?: ProgressionStep[];
  /**
   * Which entities changed or were deleted, and when — the bookkeeping the
   * cloud merge needs to combine two devices' edits without losing either.
   * Written only by `stampSchedule` at the `setSchedule` boundary and read
   * only by `mergeSchedules`; no feature code should ever touch it.
   */
  syncMeta?: ScheduleSyncMeta;
}
