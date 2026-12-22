import { z } from "zod";
import type { Schedule } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";

const isoDate = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected an ISO date")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Expected a real calendar date");
const isoDateTime = z.string().datetime({ offset: true });
const nonEmptyId = z.string().min(1);
const accentColor = z.enum([
  "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan",
  "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose",
]);
const dayKey = z.enum(DAYS as [string, ...string[]]);

const metaField = z.object({ label: z.string(), value: z.string() }).passthrough();
const positiveFigure = z.number().finite().positive();
const subtaskTargets = z.object({
  sets: positiveFigure.optional(),
  reps: positiveFigure.optional(),
  weight: z.number().finite().nonnegative().optional(),
  weightUnit: z.enum(["kg", "lb"]).optional(),
}).passthrough();
const subtaskProgression = z.object({
  percent: z.number().finite().positive().max(100),
  cadence: z.enum(["daily", "weekly", "monthly", "yearly"]),
  figure: z.enum(["all", "weight", "reps", "sets", "minutes"]),
  threshold: z.number().finite().min(1).max(100),
  startISO: isoDate,
}).passthrough();
const scheduleEntry = z.object({
  id: nonEmptyId,
  task: z.string(),
  time: z.string().optional(),
  info: z.string().optional(),
  note: z.string().optional(),
  meta: z.array(metaField).optional(),
  date: isoDate.optional(),
  duration: z.string().optional(),
  timeMinutes: z.number().finite().nonnegative().optional(),
  notes: z.string().optional(),
  deadline: isoDate.optional(),
  deadlineScope: z.enum(["day", "week", "month"]).optional(),
  targets: subtaskTargets.optional(),
  restSeconds: z.number().finite().nonnegative().optional(),
  progression: subtaskProgression.optional(),
  targetsSetAt: isoDateTime.optional(),
  quantity: z.string().optional(),
  cost: z.number().finite().nonnegative().optional(),
  mark: z.object({ done: z.boolean(), at: isoDateTime }).passthrough().optional(),
}).passthrough();

const taskSlot = z.object({ startTime: z.string(), endTime: z.string() }).passthrough();
const taskException = z.object({
  skipped: z.boolean().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  title: z.string().optional(),
  description: z.string().optional(),
  // Additive per-date note; see TaskException.note in lib/useScheduleDB.ts for
  // why it is not the same field as `description`.
  note: z.string().optional(),
}).passthrough();
const recurrence = z.discriminatedUnion("type", [
  z.object({ type: z.literal("weekly"), interval: z.number().int().positive(), anchorISO: isoDate }).passthrough(),
  z.object({ type: z.literal("daily"), interval: z.number().int().positive(), anchorISO: isoDate }).passthrough(),
  z.object({ type: z.literal("monthly"), dayOfMonth: z.number().int().min(1).max(31), anchorISO: isoDate }).passthrough(),
  z.object({ type: z.literal("once"), dateISO: isoDate }).passthrough(),
]);
const completionEvent = z.object({
  id: nonEmptyId,
  taskId: nonEmptyId,
  completedAt: isoDateTime,
  completionType: z.enum(["task", "subtask", "missed", "slot", "log"]),
  subtaskId: z.string().optional(),
  slotIndex: z.number().int().nonnegative().optional(),
  amountLogged: z.boolean().optional(),
  credit: z.object({ done: z.number().int().nonnegative(), total: z.number().int().nonnegative() }).passthrough().optional(),
  auto: z.boolean().optional(),
  value: z.number().finite().optional(),
  // Range-clamped where it is read, like RitualCompletion.followed.
  followed: z.number().finite().optional(),
  note: z.string().optional(),
}).passthrough();

const taskAmount = z.object({
  kind: z.enum(["quantity", "duration", "count"]).optional(),
  target: z.number().finite().nonnegative().optional(),
  unit: z.string().optional(),
  quickAmounts: z.array(z.number().finite()).optional(),
}).passthrough();

export const TaskSchema = z.object({
  id: nonEmptyId,
  title: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  planId: z.string(),
  description: z.string().optional(),
  categoryId: z.string().optional(),
  slots: z.array(taskSlot).min(1).optional(),
  completed: z.boolean().optional(),
  completedAt: isoDateTime.optional(),
  completedSubtaskIds: z.array(z.string()).optional(),
  completedSlotIndices: z.array(z.number().int().nonnegative()).optional(),
  missed: z.boolean().optional(),
  missedAt: isoDateTime.optional(),
  completionHistory: z.array(completionEvent).optional(),
  streakEnabled: z.boolean().optional(),
  sortOrder: z.number().finite().optional(),
  subtasks: z.array(scheduleEntry).optional(),
  subtaskMode: z.enum(["checklist", "steps"]).optional(),
  continuesTaskId: z.string().optional(),
  stepBufferMinutes: z.number().finite().positive().max(60).optional(),
  taskType: z.enum(["task", "session", "commitment"]).optional(),
  exceptions: z.record(z.string(), taskException).optional(),
  recurrence: recurrence.optional(),
  activeFrom: isoDate.optional(),
  activeUntil: isoDate.optional(),
  mergeGroupId: z.string().optional(),
  details: z.record(z.string(), z.union([z.string(), z.number().finite()])).optional(),
  routineId: z.string().optional(),
  amount: taskAmount.optional(),
}).passthrough();

const planMetricGoal = z.object({
  id: nonEmptyId,
  metric: z.string(),
  target: z.number().finite(),
  direction: z.enum(["below", "above"]),
  unit: z.string(),
  startDate: isoDate,
  deadline: isoDate.optional(),
}).passthrough();

export const PlanSchema = z.object({
  id: nonEmptyId,
  title: z.string(),
  description: z.string().optional(),
  startDate: isoDate.optional(),
  endDate: isoDate.optional(),
  category: z.enum(["fitness", "learning", "work", "health", "routine"]),
  emoji: z.string(),
  color: accentColor,
  items: z.array(scheduleEntry),
  metaFields: z.array(z.string()).optional(),
  summary: z.array(z.object({ label: z.string(), metaKey: z.string(), unit: z.string(), colorClass: z.string().optional() }).passthrough()).optional(),
  goals: z.array(planMetricGoal).optional(),
  metric: z.object({ name: z.string(), unit: z.string() }).optional(),
  coachMessages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string(),
    type: z.literal("confirmation").optional(),
    suggestedMilestones: z.array(z.object({ title: z.string(), description: z.string(), targetDate: isoDate.optional() }).passthrough()).optional(),
  }).passthrough()).optional(),
  // Optional link to a first-class Goal (Schedule.goals). Absent on every
  // existing Plan — never required.
  goalId: z.string().optional(),
  convertedToRoutineId: z.string().optional(),
  // Explicit lifecycle state, not derived health. Absent = "active", so no
  // stored Plan needs migrating.
  status: z.enum(["active", "paused", "completed"]).optional(),
  // Lazy: the generator schema is declared further down with the session schemas.
  generator: z.lazy(() => PlanGeneratorSchema).optional(),
}).passthrough();

export const GoalStatusSchema = z.enum(["active", "completed", "paused", "archived"]);

export const GoalTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("metric"),
    trackerId: nonEmptyId,
    value: z.number().finite(),
    direction: z.enum(["increase_good", "decrease_good"]),
  }),
  z.object({ kind: z.literal("done") }),
]);

export const GoalSchema = z.object({
  id: nonEmptyId,
  title: z.string(),
  description: z.string().optional(),
  status: GoalStatusSchema,
  target: GoalTargetSchema.optional(),
  startDate: isoDate.optional(),
  targetDate: isoDate.optional(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  schemaVersion: z.number().finite().nonnegative(),
}).passthrough();

export const GoalConnectionSchema = z.object({
  id: nonEmptyId,
  fromGoalId: nonEmptyId,
  toGoalId: nonEmptyId,
  type: z.enum(["supports", "depends_on", "conflicts_with", "shares_resource"]),
  note: z.string().optional(),
  createdAt: isoDateTime,
}).passthrough();

export const ScheduleEventSchema = z.object({
  id: nonEmptyId,
  type: z.enum([
    "GOAL_CREATED", "GOAL_UPDATED", "GOAL_COMPLETED", "GOAL_ARCHIVED", "GOAL_DELETED",
    "AI_PROPOSAL_CREATED", "AI_PROPOSAL_ACCEPTED", "AI_PROPOSAL_REJECTED", "AI_PROPOSAL_FAILED",
  ]),
  entityId: nonEmptyId,
  timestamp: isoDateTime,
  data: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

export const ProgressTrackerSchema = z.object({
  id: nonEmptyId,
  // "" = no plan: the tracker belongs to a goal, or did until that was deleted.
  planId: z.string(),
  goalId: z.string().optional(),
  title: z.string(),
  type: z.literal("number"),
  unit: z.string().optional(),
  goalDirection: z.enum(["increase_good", "decrease_good"]).optional(),
  goalValue: z.number().finite().optional(),
  startingValue: z.number().finite().optional(),
  dailyTarget: z.number().finite().optional(),
  cadence: z.enum(["daily", "weekly", "monthly", "yearly"]).optional(),
}).passthrough();

export const MetricEntrySchema = z.object({
  id: nonEmptyId,
  // "" = logged on a tracker that has no plan.
  planId: z.string(),
  trackerId: nonEmptyId,
  value: z.number().finite(),
  date: isoDate,
}).passthrough();

export const MilestoneSchema = z.object({
  id: nonEmptyId,
  planId: nonEmptyId,
  title: z.string(),
  description: z.string().optional(),
  startDate: isoDate,
  plannedDurationDays: z.number().int().positive(),
  plannedEndDate: isoDate,
  actualCompletedDate: isoDate.optional(),
  status: z.enum(["upcoming", "active", "completed", "delayed"]),
  linkedActivities: z.array(nonEmptyId),
  linkedTrackers: z.array(nonEmptyId),
  linkedRituals: z.array(nonEmptyId).optional(),
  targetValue: z.number().finite().optional(),
  trackerTargets: z.record(z.string(), z.number().finite()).optional(),
  consistencyTarget: z.number().min(1).max(100).optional(),
  autoComplete: z.literal(false).optional(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  targetDate: isoDate.optional(),
  estimatedDays: z.number().int().positive().optional(),
  linkedTrackerId: nonEmptyId.optional(),
  completionStatus: z.enum(["pending", "completed"]).optional(),
  completedDate: isoDate.optional(),
  notes: z.string().optional(),
  sortOrder: z.number().finite(),
}).passthrough();

const ritualTrackingType = z.enum(["checkbox", "quantity", "duration", "count", "checklist"]);
const ritualStep = z.object({ id: nonEmptyId, label: z.string(), time: z.string().optional() }).passthrough();
const ritualRecurrence = z.object({
  kind: z.enum(["daily", "weekdays", "weekends", "custom", "interval"]),
  days: z.array(dayKey).optional(),
  intervalDays: z.number().finite().int().min(2).optional(),
  anchorDate: isoDate.optional(),
}).passthrough();

export const RitualSchema = z.object({
  id: nonEmptyId,
  title: z.string(),
  time: z.string(),
  duration: z.number().finite().nonnegative().optional(),
  repeatDays: z.array(dayKey).optional(),
  color: z.enum(["rose", "sky", "violet", "amber", "emerald", "fuchsia", "orange", "cyan", "indigo", "teal"]).optional(),
  notes: z.string().optional(),
  sortOrder: z.number().finite().optional(),
  trackingType: ritualTrackingType.optional(),
  target: z.number().finite().optional(),
  unit: z.string().optional(),
  quickAmounts: z.array(z.number().finite()).optional(),
  steps: z.array(ritualStep).optional(),
  recurrence: ritualRecurrence.optional(),
  anyTime: z.boolean().optional(),
  icon: z.string().optional(),
  description: z.string().optional(),
}).passthrough();

export const RoutineSchema = z.object({
  id: nonEmptyId,
  title: z.string(),
  icon: z.string().optional(),
  color: z.enum(["rose", "sky", "violet", "amber", "emerald", "fuchsia", "orange", "cyan", "indigo", "teal"]).optional(),
  description: z.string().optional(),
  goalId: z.string().optional(),
  sortOrder: z.number().finite().optional(),
  archived: z.boolean().optional(),
}).passthrough();

export const RitualCompletionSchema = z.object({
  ritualId: nonEmptyId,
  date: isoDate,
  id: nonEmptyId.optional(),
  timestamp: isoDateTime.optional(),
  value: z.number().finite().optional(),
  stepId: nonEmptyId.optional(),
  note: z.string().optional(),
  // Range-clamped where it is read (ritualDayProgress), not rejected here: one
  // out-of-range number must never fail a whole schedule's validation.
  followed: z.number().finite().optional(),
}).passthrough();

const loggedSet = z.object({
  weight: z.number().finite().nonnegative().optional(),
  reps: z.number().finite().nonnegative().optional(),
  minutes: z.number().finite().nonnegative().optional(),
  warmup: z.boolean().optional(),
  done: z.boolean(),
}).passthrough();

export const FocusLogSchema = z.object({
  id: nonEmptyId,
  taskId: nonEmptyId,
  dateISO: isoDate,
  startedAt: isoDateTime,
  seconds: z.number().finite().nonnegative(),
}).passthrough();

export const SetLogSchema = z.object({
  id: nonEmptyId,
  taskId: nonEmptyId,
  subtaskId: nonEmptyId,
  dateISO: isoDate,
  weightUnit: z.enum(["kg", "lb"]).optional(),
  sets: z.array(loggedSet),
  completedAt: isoDateTime,
}).passthrough();

export const ProgressionStepSchema = z.object({
  id: nonEmptyId,
  taskId: nonEmptyId,
  subtaskId: nonEmptyId,
  periodStartISO: isoDate,
  decision: z.enum(["accepted", "held"]),
  to: subtaskTargets.extend({ minutes: positiveFigure.optional() }),
  decidedAt: isoDateTime,
}).passthrough();

export const NoteSchema = z.object({
  id: nonEmptyId,
  title: z.string(),
  body: z.string(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
  pinned: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  linkedTaskIds: z.array(nonEmptyId).optional(),
  linkedPlanIds: z.array(nonEmptyId).optional(),
}).passthrough();

const hhmm = z.string().regex(/^\d{2}:\d{2}$/);

const RunPlanInputsSchema = z.object({
  currentDistanceKm: z.number().finite().positive(),
  easyPaceSecPerKm: z.number().finite().positive(),
  targetDistanceKm: z.number().finite().positive(),
  targetPaceSecPerKm: z.number().finite().positive().optional(),
  weeks: z.number().int().positive(),
  runDays: z.array(dayKey).min(1),
  startTime: hhmm.optional(),
  startISO: isoDate,
}).passthrough();

export const PlanGeneratorSchema = z.object({
  templateId: nonEmptyId,
  inputs: RunPlanInputsSchema,
  inputsVersion: z.number().int().nonnegative(),
}).passthrough();

const SessionTaskSchema = z.discriminatedUnion("kind", [
  z.object({ id: nonEmptyId, kind: z.literal("simple"), title: z.string(), notes: z.string().optional() }).passthrough(),
  z.object({
    id: nonEmptyId,
    kind: z.literal("distance"),
    title: z.string(),
    notes: z.string().optional(),
    plan: z.object({
      distanceM: z.number().finite().positive(),
      paceSecPerKm: z.number().finite().positive().optional(),
      repeats: z.number().int().positive().optional(),
      restSec: z.number().finite().nonnegative().optional(),
    }).passthrough(),
  }).passthrough(),
]);

export const SessionSchema = z.object({
  id: nonEmptyId,
  planId: nonEmptyId,
  routineKey: z.string().optional(),
  title: z.string(),
  dateISO: isoDate,
  startTime: hhmm.optional(),
  estimatedMinutes: z.number().finite().nonnegative().optional(),
  tasks: z.array(SessionTaskSchema),
  status: z.enum(["planned", "done", "skipped"]),
  generated: z.object({ weekIndex: z.number().int().positive(), slot: z.number().int().nonnegative(), inputsVersion: z.number().int().nonnegative() }).passthrough().optional(),
  editedAt: isoDateTime.optional(),
  createdAt: isoDateTime,
  updatedAt: isoDateTime,
}).passthrough();

export const SessionLogSchema = z.object({
  id: nonEmptyId,
  sessionId: nonEmptyId,
  source: z.enum(["mark", "manual", "health"]),
  actual: z.object({
    distanceM: z.number().finite().positive(),
    durationSec: z.number().finite().positive(),
    effort: z.enum(["easy", "ok", "hard"]).optional(),
  }).passthrough().optional(),
  healthWorkoutId: z.string().optional(),
  note: z.string().optional(),
  loggedAt: isoDateTime,
}).passthrough();

export const PlanAdjustmentSchema = z.object({
  id: nonEmptyId,
  planId: nonEmptyId,
  weekIndex: z.number().int().positive(),
  kind: z.enum(["pace", "repeat-week", "ease"]),
  detail: z.record(z.string(), z.number().finite()),
  reason: z.string(),
  decision: z.enum(["pending", "accepted", "held"]),
  decidedAt: isoDateTime.optional(),
  createdAt: isoDateTime,
}).passthrough();

const preferences = z.object({
  dayStartTime: z.string().optional(),
  dayEndMinutes: z.number().int().finite().optional(),
  dayEndAuto: z.boolean().optional(),
  startDate: isoDate.optional(),
  lastRolloverISO: isoDate.optional(),
  acknowledgedMisses: z.array(z.string()).optional(),
  acknowledgedAttention: z.array(z.string()).optional(),
  sleepHours: z.number().finite().optional(),
  lastTaskPlanId: z.string().optional(),
  combineDeclined: z.array(z.string()).optional(),
  vacations: z.array(z.object({ id: nonEmptyId, startISO: isoDate, endISO: isoDate }).passthrough()).optional(),
}).passthrough();

export const ScheduleSchema = z.object({
  // Optional: every schedule written before lib/modelVersion.ts has none.
  modelVersion: z.number().int().nonnegative().optional(),
  goals: z.array(GoalSchema),
  // Optional at the schema boundary: every schedule written before goal
  // connections existed has no such key, and must still validate.
  goalConnections: z.array(GoalConnectionSchema).optional(),
  plans: z.array(PlanSchema),
  categories: z.array(z.object({ id: nonEmptyId, title: z.string(), icon: z.string(), color: accentColor, sortOrder: z.number().finite().optional(), parentId: z.string().optional(), subtaskFields: z.array(z.string()).optional(), kind: z.enum(["active", "rest", "sleep"]).optional(), fieldKind: z.enum(["fitness", "study", "work", "cooking", "chores", "finance", "shopping", "travel", "wellness", "creative", "none", "custom"]).optional(), customFields: z.array(z.object({ key: z.string(), label: z.string(), type: z.enum(["text", "longtext", "number", "minutes", "date", "select", "money", "percent"]), options: z.array(z.string()).optional(), role: z.literal("duration").optional() }).passthrough()).optional() }).passthrough()),
  activities: z.object(Object.fromEntries(DAYS.map((day) => [day, z.array(TaskSchema)])) as Record<string, z.ZodType>).passthrough(),
  progressTrackers: z.array(ProgressTrackerSchema),
  metricEntries: z.array(MetricEntrySchema),
  milestones: z.array(MilestoneSchema),
  // Optional: every schedule written before model v2 has none.
  routines: z.array(RoutineSchema).optional(),
  rituals: z.array(RitualSchema),
  ritualCompletions: z.array(RitualCompletionSchema),
  // Optional for the same reason as goalConnections: older schedules lack them.
  setLogs: z.array(SetLogSchema).optional(),
  focusLogs: z.array(FocusLogSchema).optional(),
  progressionSteps: z.array(ProgressionStepSchema).optional(),
  notes: z.array(NoteSchema),
  events: z.array(ScheduleEventSchema),
  // Optional: every schedule written before sessions existed has none.
  sessions: z.array(SessionSchema).optional(),
  sessionLogs: z.array(SessionLogSchema).optional(),
  planAdjustments: z.array(PlanAdjustmentSchema).optional(),
  preferences,
  // Per-entity change/deletion bookkeeping for the cloud merge (see
  // lib/stampSchedule.ts). Values are epoch seconds. Declared rather than left
  // to passthrough so a malformed map is rejected here instead of confusing
  // the merge.
  syncMeta: z.object({
    updated: z.record(z.string(), z.number().finite()).optional(),
    deleted: z.record(z.string(), z.number().finite()).optional(),
  }).passthrough().optional(),
}).passthrough();

export function validateSchedule(value: unknown): { success: true; data: Schedule } | { success: false; error: z.ZodError } {
  const result = ScheduleSchema.safeParse(value);
  return result.success
    ? { success: true, data: result.data as unknown as Schedule }
    : { success: false, error: result.error };
}

export function schedulePayloadBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}
