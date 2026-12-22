/**
 * Pure schedule migration — the load/restore pipeline every stored or synced
 * snapshot passes through, shared by apps/web (lib/useScheduleDB.ts, on top of
 * IndexedDB) and apps/native (apps/native/src/lib/useScheduleDB.ts, on top of
 * MMKV). Split out of lib/useScheduleDB.ts verbatim so both platforms read a
 * cloud snapshot, a backup file or a corrupt local record identically — a
 * schedule that loads on one device can never come back different on another.
 *
 * No React, no storage, no auth: callers pass their own error logger to
 * `safeMigrate` (web's lib/errorLog.ts, native's equivalent).
 */

import { normalizeCustomFields, normalizeSubtaskFields, TASK_FIELD_TEMPLATES } from "./taskFields";
import type {
  CategoryKind,
  DayActivities,
  DomainEventType,
  Goal,
  GoalConnection,
  GoalConnectionType,
  GoalStatus,
  GoalTarget,
  MetricEntry,
  ProgressionStep,
  SetLog,
  Milestone,
  Note,
  Plan,
  PlanCategory,
  PlanCoachMessage,
  ProgressTracker,
  Ritual,
  Routine,
  RitualCompletion,
  Schedule,
  ScheduleEvent,
  SchedulePreferences,
  ScheduleSyncMeta,
  TaskCategory,
} from "./scheduleTypes";
import { TRACKER_CADENCES } from "./scheduleTypes";
import type { ScheduleEntry } from "./scheduleEntry";
import { categoryFromIcon, colorFromIcon, resolveAccentColor } from "./colorSystem";
import { calculateMilestoneEndDate, normalizeMilestoneTimeline } from "./roadmapDates";
import { localISODate, normalizeTrackingStart } from "./dateUtils";
import { DAYS, MAX_SCHEDULE_EVENTS } from "./scheduleConstants";
import { normalizeDayStartTime } from "./timeline/displayWindow";
import { MIN_SLEEP_HOURS, MAX_SLEEP_HOURS } from "./timeline/sleepWindow";
import { normalizeTasks, entryToTask, resetStaleCompletions } from "./scheduleNormalize";
import { applyAutoMissed } from "./consistency/autoMiss";
import { normalizeVacations } from "./vacation";
import { CategoryRegistry } from "./taskCategories";
import { validateSchedule, PlanGeneratorSchema, SessionSchema, SessionLogSchema, PlanAdjustmentSchema, FocusLogSchema } from "./scheduleSchema";
import { entityMap, normalizeSyncMeta } from "./stampSchedule";
import { retireTimesRituals } from "./ritualMigrations";
import { migrateTargetsToGoals } from "./goalTargetMigration";
import { MODEL_VERSION, modelVersionOf } from "./modelVersion";
import { migrateRitualsToRoutines } from "./routineMigration";
import { resolveWakingWindow } from "./timeline/sleepWindow";
import { inputToDisplayTime, minutesToInputTime } from "./timeUtils";

/** Where `safeMigrate` reports a rejected or corrupt payload. */
export type MigrateErrorLogger = (source: string, error: unknown) => void;

function applyPlanStartDates(activities: DayActivities, plans: Plan[]): DayActivities {
  const startDateByPlanId = new Map(
    plans.flatMap((plan) => (plan.startDate ? [[plan.id, plan.startDate] as const] : [])),
  );

  return Object.fromEntries(
    DAYS.map((day) => [
      day,
      activities[day].map((task) => {
        const planStartDate = startDateByPlanId.get(task.planId);
        if (!planStartDate || (task.activeFrom && task.activeFrom >= planStartDate)) return task;
        return { ...task, activeFrom: planStartDate };
      }),
    ]),
  ) as DayActivities;
}

export function emptyDayActivities(): DayActivities {
  return Object.fromEntries(DAYS.map((d) => [d, []])) as unknown as DayActivities;
}

/**
 * True if a schedule holds anything the user actually created — used to decide
 * whether orphaned guest data is worth migrating into a freshly signed-in
 * account. Empty/untouched guest records are ignored.
 */
export function hasMeaningfulData(s: Schedule): boolean {
  if ((s.goals?.length ?? 0) > 0) return true;
  if ((s.plans?.length ?? 0) > 0) return true;
  if ((s.notes?.length ?? 0) > 0) return true;
  if ((s.progressTrackers?.length ?? 0) > 0) return true;
  if ((s.rituals?.length ?? 0) > 0) return true;
  if ((s.milestones?.length ?? 0) > 0) return true;
  if (Object.values(s.activities ?? {}).some((arr) => (arr?.length ?? 0) > 0)) return true;
  return false;
}

function isPerDay(val: unknown): boolean {
  return !!val && typeof val === "object" && !Array.isArray(val) && "monday" in (val as object);
}

function legacyActivityPlan(): Plan {
  return {
    id: "legacy-activities",
    title: "General Plan",
    description: "Imported activities",
    category: "routine",
    emoji: "star",
    color: colorFromIcon("star"),
    items: [],
    metaFields: [],
    summary: [],
    goals: [],
  };
}

/** Some task has no planId field at all: written before plans existed. A task
 *  with an empty planId is not an orphan; it deliberately has no plan. */
function hasOrphanTasks(activities: unknown): boolean {
  if (!isPerDay(activities)) return false;
  return DAYS.some((day) => {
    const tasks = (activities as Record<string, unknown>)[day];
    return Array.isArray(tasks) && tasks.some((t) => !!t && typeof t === "object" && typeof (t as { planId?: unknown }).planId !== "string");
  });
}

function ensureActivityPlans(plans: Plan[], activities: unknown): Plan[] {
  if (plans.length > 0 || !hasOrphanTasks(activities)) return plans;
  return [legacyActivityPlan()];
}

function normalizePlan(value: unknown): Plan | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Plan;
  const rawMetric = (p as Plan & { metric?: unknown }).metric;
  const metric =
    rawMetric && typeof rawMetric === "object" && "name" in rawMetric
      ? { name: String((rawMetric as { name: unknown }).name ?? ""), unit: String((rawMetric as { unit?: unknown }).unit ?? "") }
      : undefined;
  const rawCoachMessages = (value as { coachMessages?: unknown }).coachMessages;
  const coachMessages: PlanCoachMessage[] = Array.isArray(rawCoachMessages)
    ? rawCoachMessages
        .filter((m): m is Record<string, unknown> =>
          !!m &&
          typeof m === "object" &&
          ((m as Record<string, unknown>).role === "user" || (m as Record<string, unknown>).role === "assistant") &&
          typeof (m as Record<string, unknown>).content === "string"
        )
        .map((m) => {
          const suggestedMilestones = Array.isArray(m.suggestedMilestones)
            ? m.suggestedMilestones
                .filter((s): s is Record<string, unknown> =>
                  !!s && typeof s === "object" && typeof (s as Record<string, unknown>).title === "string"
                )
                .map((s) => ({
                  title: String(s.title),
                  description: typeof s.description === "string" ? s.description : "",
                  targetDate: typeof s.targetDate === "string" ? s.targetDate : undefined,
                }))
            : undefined;
          return {
            role: m.role as "user" | "assistant",
            content: String(m.content),
            type: m.type === "confirmation" ? "confirmation" : undefined,
            suggestedMilestones,
          };
        })
    : [];

  return {
    id: p.id,
    title: p.title,
    description: typeof (p as Plan & { description?: unknown }).description === "string" ? (p as Plan & { description: string }).description : undefined,
    startDate: typeof (p as Plan & { startDate?: unknown }).startDate === "string" ? (p as Plan & { startDate: string }).startDate : undefined,
    endDate: typeof (p as Plan & { endDate?: unknown }).endDate === "string" ? (p as Plan & { endDate: string }).endDate : undefined,
    category: (p as Plan & { category?: PlanCategory }).category ?? categoryFromIcon(p.emoji),
    emoji: p.emoji,
    color: resolveAccentColor((p as Plan & { color?: string }).color, p.emoji),
    items: Array.isArray(p.items) ? p.items : [],
    metaFields: Array.isArray(p.metaFields) ? p.metaFields : [],
    summary: Array.isArray(p.summary) ? p.summary : [],
    goals: Array.isArray(p.goals) ? p.goals : [],
    metric,
    coachMessages,
    generator: PlanGeneratorSchema.safeParse((value as { generator?: unknown }).generator).success
      ? (value as Plan).generator
      : undefined,
    goalId: typeof (p as Plan & { goalId?: unknown }).goalId === "string" ? (p as Plan & { goalId: string }).goalId : undefined,
    ...(typeof p.convertedToRoutineId === "string" && p.convertedToRoutineId
      ? { convertedToRoutineId: p.convertedToRoutineId }
      : {}),
    // Anything unrecognised (including absent, the case for every Plan that
    // predates this field) normalizes to "active" — a stored plan must never
    // come back paused because of a typo in the payload.
    status: (() => {
      const raw = (p as Plan & { status?: unknown }).status;
      return raw === "paused" || raw === "completed" ? raw : "active";
    })(),
  };
}

/** Keep only well-formed stored Goals; anything malformed is dropped. */
function normalizeGoal(value: unknown): Goal | null {
  if (!value || typeof value !== "object") return null;
  const g = value as Record<string, unknown>;
  if (typeof g.id !== "string" || !g.id) return null;
  if (typeof g.title !== "string" || !g.title.trim()) return null;
  const now = new Date().toISOString();
  const status: GoalStatus =
    g.status === "completed" || g.status === "paused" || g.status === "archived" ? g.status : "active";
  const target = normalizeGoalTarget(g.target);
  return {
    id: g.id,
    title: g.title,
    description: typeof g.description === "string" ? g.description : undefined,
    status,
    startDate: typeof g.startDate === "string" ? g.startDate : undefined,
    targetDate: typeof g.targetDate === "string" ? g.targetDate : undefined,
    createdAt: typeof g.createdAt === "string" ? g.createdAt : now,
    updatedAt: typeof g.updatedAt === "string" ? g.updatedAt : now,
    schemaVersion: typeof g.schemaVersion === "number" ? g.schemaVersion : 1,
    ...(target ? { target } : {}),
  };
}

function normalizeGoalTarget(raw: unknown): GoalTarget | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const t = raw as Record<string, unknown>;
  if (t.kind === "done") return { kind: "done" };
  if (
    t.kind === "metric" &&
    typeof t.trackerId === "string" && t.trackerId &&
    typeof t.value === "number" && Number.isFinite(t.value) &&
    (t.direction === "increase_good" || t.direction === "decrease_good")
  ) {
    return { kind: "metric", trackerId: t.trackerId, value: t.value, direction: t.direction };
  }
  return undefined;
}

function normalizeGoals(raw: unknown): Goal[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeGoal).filter((g): g is Goal => g !== null);
}

const GOAL_CONNECTION_TYPES: readonly GoalConnectionType[] = [
  "supports",
  "depends_on",
  "conflicts_with",
  "shares_resource",
];

function normalizeGoalConnection(value: unknown): GoalConnection | null {
  if (!value || typeof value !== "object") return null;
  const c = value as Record<string, unknown>;
  if (typeof c.id !== "string" || !c.id) return null;
  if (typeof c.fromGoalId !== "string" || !c.fromGoalId) return null;
  if (typeof c.toGoalId !== "string" || !c.toGoalId) return null;
  // A goal related to itself is meaningless in every one of the four types,
  // and would make the impact walk self-referential.
  if (c.fromGoalId === c.toGoalId) return null;
  if (!GOAL_CONNECTION_TYPES.includes(c.type as GoalConnectionType)) return null;
  return {
    id: c.id,
    fromGoalId: c.fromGoalId,
    toGoalId: c.toGoalId,
    type: c.type as GoalConnectionType,
    note: typeof c.note === "string" && c.note.trim() ? c.note : undefined,
    createdAt: typeof c.createdAt === "string" ? c.createdAt : new Date().toISOString(),
  };
}

/**
 * Drops malformed rows, and any connection whose endpoints no longer both
 * exist — a dangling connection would render as a relationship to nothing.
 */
function normalizeGoalConnections(raw: unknown, goals: Goal[]): GoalConnection[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set(goals.map((g) => g.id));
  return raw
    .map(normalizeGoalConnection)
    .filter((c): c is GoalConnection => c !== null && ids.has(c.fromGoalId) && ids.has(c.toGoalId));
}

const KNOWN_EVENT_TYPES: readonly DomainEventType[] = [
  "GOAL_CREATED",
  "GOAL_UPDATED",
  "GOAL_COMPLETED",
  "GOAL_ARCHIVED",
  "GOAL_DELETED",
  "AI_PROPOSAL_CREATED",
  "AI_PROPOSAL_ACCEPTED",
  "AI_PROPOSAL_REJECTED",
  "AI_PROPOSAL_FAILED",
];

function normalizeScheduleEvent(value: unknown): ScheduleEvent | null {
  if (!value || typeof value !== "object") return null;
  const e = value as Record<string, unknown>;
  if (typeof e.id !== "string" || !e.id) return null;
  if (typeof e.entityId !== "string" || !e.entityId) return null;
  if (typeof e.timestamp !== "string") return null;
  if (typeof e.type !== "string" || !KNOWN_EVENT_TYPES.includes(e.type as DomainEventType)) return null;
  const data = e.data && typeof e.data === "object" && !Array.isArray(e.data) ? (e.data as Record<string, unknown>) : undefined;
  return { id: e.id, type: e.type as DomainEventType, entityId: e.entityId, timestamp: e.timestamp, data };
}

function normalizeScheduleEvents(raw: unknown): ScheduleEvent[] {
  if (!Array.isArray(raw)) return [];
  const events = raw.map(normalizeScheduleEvent).filter((e): e is ScheduleEvent => e !== null);
  return events.length > MAX_SCHEDULE_EVENTS ? events.slice(events.length - MAX_SCHEDULE_EVENTS) : events;
}

function defaultTrackerId(planId: string): string {
  return `${planId}-tracker-main`;
}

function normalizeTracker(value: unknown): ProgressTracker | null {
  if (!value || typeof value !== "object") return null;
  const t = value as ProgressTracker;
  if (!t.id || !t.title) return null;
  // "" means no plan: made for a goal, and kept with its entries when that goal is deleted.
  if (!t.planId && t.planId !== "") return null;
  const gd = (t as ProgressTracker & { goalDirection?: unknown }).goalDirection;
  return {
    id: t.id,
    planId: t.planId,
    ...(typeof t.goalId === "string" && t.goalId ? { goalId: t.goalId } : {}),
    title: t.title,
    type: "number",
    unit: t.unit,
    goalDirection: gd === "increase_good" || gd === "decrease_good" ? gd : undefined,
    goalValue: typeof t.goalValue === "number" && Number.isFinite(t.goalValue) ? t.goalValue : undefined,
    startingValue: typeof t.startingValue === "number" && Number.isFinite(t.startingValue) ? t.startingValue : undefined,
    dailyTarget: typeof t.dailyTarget === "number" && Number.isFinite(t.dailyTarget) ? t.dailyTarget : undefined,
    cadence: (TRACKER_CADENCES as readonly unknown[]).includes(t.cadence) ? t.cadence : undefined,
  };
}

function trackersFromPlans(plans: Plan[], storedTrackers: ProgressTracker[]): ProgressTracker[] {
  if (storedTrackers.length > 0) return storedTrackers;
  return plans.flatMap((plan) => {
    if (plan.metric) {
      return [{ id: defaultTrackerId(plan.id), planId: plan.id, title: plan.metric.name, type: "number" as const, unit: plan.metric.unit }];
    }
    return (plan.metaFields ?? []).map((field) => ({
      id: `${plan.id}-tracker-${field.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      planId: plan.id,
      title: field,
      type: "number" as const,
      unit: "",
    }));
  });
}

function normalizeMilestone(value: unknown): Milestone | null {
  if (!value || typeof value !== "object") return null;
  const m = value as Milestone & Record<string, unknown>;
  if (typeof m.id !== "string" || typeof m.planId !== "string" || typeof m.title !== "string") return null;
  const plannedDurationDays =
    typeof m.plannedDurationDays === "number"
      ? Math.max(1, Math.round(m.plannedDurationDays))
      : typeof m.estimatedDays === "number"
      ? Math.max(1, Math.round(m.estimatedDays))
      : 7;
  const startDate =
    typeof m.startDate === "string"
      ? m.startDate
      : typeof m.targetDate === "string"
      ? m.targetDate
      : localISODate(new Date());
  const plannedEndDate =
    typeof m.plannedEndDate === "string"
      ? m.plannedEndDate
      : typeof m.targetDate === "string"
      ? m.targetDate
      : calculateMilestoneEndDate(startDate, plannedDurationDays);
  const actualCompletedDate =
    typeof m.actualCompletedDate === "string"
      ? m.actualCompletedDate
      : typeof m.completedDate === "string"
      ? m.completedDate
      : undefined;
  const legacyCompleted = m.completionStatus === "completed";
  const rawStatus = m.status;
  const status =
    actualCompletedDate || legacyCompleted
      ? "completed"
      : rawStatus === "upcoming" || rawStatus === "active" || rawStatus === "delayed"
      ? rawStatus
      : "upcoming";
  const linkedTrackers = Array.isArray(m.linkedTrackers)
    ? m.linkedTrackers.filter((id): id is string => typeof id === "string")
    : typeof m.linkedTrackerId === "string"
    ? [m.linkedTrackerId]
    : [];
  const linkedActivities = Array.isArray(m.linkedActivities)
    ? m.linkedActivities.filter((id): id is string => typeof id === "string")
    : [];
  const linkedRituals = Array.isArray(m.linkedRituals)
    ? m.linkedRituals.filter((id): id is string => typeof id === "string")
    : [];
  const targetValue =
    typeof m.targetValue === "number" && Number.isFinite(m.targetValue) ? m.targetValue : undefined;
  // Per-tracker targets; only finite numbers survive. An empty map reads as unset.
  const rawTargets = m.trackerTargets && typeof m.trackerTargets === "object" && !Array.isArray(m.trackerTargets)
    ? Object.entries(m.trackerTargets as Record<string, unknown>).filter(
        (entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]),
      )
    : [];
  const trackerTargets = rawTargets.length ? Object.fromEntries(rawTargets) : undefined;
  const consistencyTarget =
    typeof m.consistencyTarget === "number" && Number.isFinite(m.consistencyTarget)
      ? Math.max(1, Math.min(100, Math.round(m.consistencyTarget)))
      : undefined;
  const now = new Date().toISOString();
  return {
    id: m.id,
    planId: m.planId,
    title: m.title,
    description: typeof m.description === "string" ? m.description : undefined,
    startDate,
    plannedDurationDays,
    plannedEndDate,
    actualCompletedDate,
    status,
    linkedActivities,
    linkedTrackers,
    linkedRituals,
    targetValue,
    ...(trackerTargets ? { trackerTargets } : {}),
    ...(consistencyTarget !== undefined ? { consistencyTarget } : {}),
    ...(m.autoComplete === false ? { autoComplete: false as const } : {}),
    createdAt: typeof m.createdAt === "string" ? m.createdAt : now,
    updatedAt: typeof m.updatedAt === "string" ? m.updatedAt : now,
    targetDate: plannedEndDate,
    estimatedDays: plannedDurationDays,
    linkedTrackerId: linkedTrackers[0],
    completionStatus: status === "completed" ? "completed" : "pending",
    completedDate: actualCompletedDate,
    notes: typeof m.notes === "string" ? m.notes : undefined,
    sortOrder: typeof m.sortOrder === "number" ? m.sortOrder : 0,
  };
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Logged sets. A row missing its identity or date is dropped rather than left
 * to fail the whole schedule's validation; rows are otherwise kept as stored
 * (passthrough), and malformed sets inside a row are filtered out.
 */
function normalizeSetLogs(value: unknown): SetLog[] {
  if (!Array.isArray(value)) return [];
  const out: SetLog[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const row = raw as SetLog;
    if (!isStr(row.id) || !isStr(row.taskId) || !isStr(row.subtaskId) || !isStr(row.dateISO) || !ISO_DAY.test(row.dateISO)) continue;
    if (!isStr(row.completedAt) || Number.isNaN(Date.parse(row.completedAt))) continue;
    const sets = Array.isArray(row.sets)
      ? row.sets.filter((set) => set && typeof set === "object" && typeof set.done === "boolean")
      : [];
    out.push({ ...row, sets });
  }
  return out;
}

/** Progression decisions — same policy: drop rows that can't be identified. */
function normalizeProgressionSteps(value: unknown): ProgressionStep[] {
  if (!Array.isArray(value)) return [];
  return value.filter((raw): raw is ProgressionStep => {
    if (!raw || typeof raw !== "object") return false;
    const s = raw as ProgressionStep;
    return isStr(s.id) && isStr(s.taskId) && isStr(s.subtaskId) && isStr(s.periodStartISO) && ISO_DAY.test(s.periodStartISO)
      && (s.decision === "accepted" || s.decision === "held")
      && !!s.to && typeof s.to === "object"
      && isStr(s.decidedAt) && !Number.isNaN(Date.parse(s.decidedAt));
  });
}

function normalizeMetricEntry(value: unknown, trackers: ProgressTracker[]): MetricEntry | null {
  if (!value || typeof value !== "object") return null;
  const e = value as MetricEntry;
  if (!e.id || typeof e.value !== "number" || !e.date) return null;
  // An entry on a goal-owned tracker has no plan (""), so it must name its tracker.
  if (!e.planId && !(e.planId === "" && e.trackerId)) return null;
  const fallbackTracker = trackers.find((tracker) => tracker.planId === e.planId);
  const trackerId = e.trackerId || fallbackTracker?.id;
  if (!trackerId) return null;
  return { id: e.id, planId: e.planId, trackerId, value: e.value, date: e.date };
}

export function normalizeMilestoneTimelines(plans: Plan[], milestones: Milestone[]): Milestone[] {
  return plans.flatMap((plan) => {
    const planMilestones = milestones.filter((milestone) => milestone.planId === plan.id);
    // Preserve stored (possibly user-edited) start dates across loads; only
    // derived fields are recomputed. Re-laying from plan.startDate would wipe
    // every manual date change on the next reload.
    return normalizeMilestoneTimeline(planMilestones, plan.startDate);
  });
}


function defaultPlans(): Plan[] {
  return [
    {
      id: "diet",
      title: "Diet",
      description: "Track meals, hydration, and daily nutrition.",
      category: "health",
      emoji: "sleep",
      color: "emerald",
      items: [],
      metaFields: ["Calories", "Protein"],
      summary: [
        { label: "Calories", metaKey: "Calories", unit: "kcal", colorClass: "bg-amber-500/10 text-amber-600 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-400/35" },
        { label: "Protein", metaKey: "Protein", unit: "g", colorClass: "bg-emerald-500/10 text-emerald-600 border-emerald-500/25 dark:bg-emerald-500/15 dark:text-emerald-400 dark:border-emerald-400/35" },
      ],
    },
    {
      id: "workout",
      title: "Workout",
      description: "Plan workouts and track training progress.",
      category: "fitness",
      emoji: "barbell",
      color: "cyan",
      items: [],
      metaFields: ["Duration", "Calories", "Sets"],
      summary: [
        { label: "Duration", metaKey: "Duration", unit: "min", colorClass: "bg-sky-500/10 text-sky-600 border-sky-500/25 dark:bg-sky-500/15 dark:text-sky-400 dark:border-sky-400/35" },
        { label: "Calories", metaKey: "Calories", unit: "kcal", colorClass: "bg-amber-500/10 text-amber-600 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-400 dark:border-amber-400/35" },
      ],
    },
  ];
}

/**
 * A stored `kind` always wins; only an *unset* one is inferred, and only from
 * the sleep icon (the same signal lib/colorSystem.ts already reads). Inferring
 * on every pass instead would silently overrule a user who deliberately marked
 * their sleep-icon category as active — and since this runs on every load, it
 * would do so forever.
 */
function resolveCategoryKind(stored: unknown, icon: string): CategoryKind {
  if (stored === "active" || stored === "rest" || stored === "sleep") return stored;
  return icon === "sleep" ? "sleep" : "active";
}

/** Keep only well-formed stored categories; anything malformed is dropped. */
function enforceCategoryGroups(cats: TaskCategory[]): TaskCategory[] {
  // One level only: a parentId must name an existing top-level category that
  // is not the category itself; a category that is a parent can't have one.
  const ids = new Set(cats.map((c) => c.id));
  const parentOf = new Map(cats.map((c) => [c.id, c.parentId]));
  return cats.map((c) => {
    if (c.parentId === undefined) return c;
    const ok = c.parentId !== c.id && ids.has(c.parentId) && !parentOf.get(c.parentId);
    if (ok) return c;
    const { parentId: _drop, ...rest } = c;
    return rest;
  });
}

function normalizeCategories(value: unknown): TaskCategory[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return enforceCategoryGroups(value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const c = item as Record<string, unknown>;
    if (typeof c.id !== "string" || !c.id || seen.has(c.id)) return [];
    if (typeof c.title !== "string" || !c.title.trim()) return [];
    seen.add(c.id);
    const icon = typeof c.icon === "string" && c.icon ? c.icon : "star";
    return [{
      id: c.id,
      title: c.title.trim(),
      icon,
      color: resolveAccentColor(typeof c.color === "string" ? c.color : undefined, icon),
      ...(typeof c.sortOrder === "number" ? { sortOrder: c.sortOrder } : {}),
      ...(typeof c.parentId === "string" && c.parentId ? { parentId: c.parentId } : {}),
      ...(() => {
        const subtaskFields = normalizeSubtaskFields(c.subtaskFields);
        return subtaskFields ? { subtaskFields } : {};
      })(),
      kind: resolveCategoryKind(c.kind, icon),
      ...(c.fieldKind === "none" || c.fieldKind === "custom" || (typeof c.fieldKind === "string" && c.fieldKind in TASK_FIELD_TEMPLATES)
        ? { fieldKind: c.fieldKind as TaskCategory["fieldKind"] }
        : {}),
      ...(() => {
        const fields = normalizeCustomFields(c.customFields);
        return fields.length > 0 ? { customFields: fields } : {};
      })(),
    }];
  }));
}

const ROUTINE_COLORS = new Set(["rose", "sky", "violet", "amber", "emerald", "fuchsia", "orange", "cyan", "indigo", "teal"]);

/** Keep every well-formed routine; drop anything without an id or title. */
export function normalizeRoutines(raw: unknown): Routine[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Routine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== "string" || !r.id || typeof r.title !== "string" || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({
      id: r.id,
      title: r.title,
      ...(typeof r.icon === "string" && r.icon ? { icon: r.icon } : {}),
      ...(typeof r.color === "string" && ROUTINE_COLORS.has(r.color) ? { color: r.color as Routine["color"] } : {}),
      ...(typeof r.description === "string" && r.description ? { description: r.description } : {}),
      ...(typeof r.goalId === "string" && r.goalId ? { goalId: r.goalId } : {}),
      ...(typeof r.sortOrder === "number" && Number.isFinite(r.sortOrder) ? { sortOrder: r.sortOrder } : {}),
      ...(r.archived === true ? { archived: true } : {}),
    });
  }
  return out;
}

/** Any stored schedule, whatever wrote it, in this build's shape. */
export function migrate(raw: unknown): Schedule {
  const schedule = normalizeStored(raw);
  // Model v3: targets and trackers move onto goals. Once a schedule is v3, a
  // target or goal the user removed must not come back from the old fields.
  return modelVersionOf(raw) < 3 ? migrateTargetsToGoals(schedule) : schedule;
}

/** Migrate legacy day-activity data into flat per-day tasks plus dynamic plans. */
function normalizeStored(raw: unknown): Schedule {
  const empty = emptySchedule();
  if (!raw || typeof raw !== "object") return empty;
  const r = raw as Record<string, unknown>;
  const preferences = normalizeSchedulePreferences(r.preferences);

  // Seeded with whatever is stored, then handed to every normalizeTasks call so
  // pre-category tasks can adopt their old icon/colour as a category. Once every
  // task has a categoryId nothing is adopted, which makes this idempotent.
  const categories = new CategoryRegistry(normalizeCategories(r.categories));

  // Already current shape or existing activities that still need per-day normalization.
  if (isPerDay(r.activities) && Array.isArray(r.plans)) {
    const normalizedPlans = (r.plans as unknown[])
      .map((plan) => normalizePlan(plan))
      .filter((plan): plan is Plan => plan !== null);
    const plans = ensureActivityPlans(normalizedPlans, r.activities);
    const fallbackPlanId = plans[0]?.id ?? legacyActivityPlan().id;
    const progressTrackers = trackersFromPlans(
      plans,
      Array.isArray(r.progressTrackers)
        ? (r.progressTrackers as unknown[]).map(normalizeTracker).filter((t): t is ProgressTracker => t !== null)
        : []
    );
    const metricEntries: MetricEntry[] = Array.isArray(r.metricEntries)
      ? (r.metricEntries as unknown[]).map((entry) => normalizeMetricEntry(entry, progressTrackers)).filter((e): e is MetricEntry => e !== null)
      : [];
    const milestones: Milestone[] = Array.isArray(r.milestones)
      ? (r.milestones as unknown[]).map(normalizeMilestone).filter((m): m is Milestone => m !== null)
      : [];
    const normalizedMilestones = normalizeMilestoneTimelines(plans, milestones);

    const rituals: Ritual[] = retireTimesRituals(
      Array.isArray(r.rituals)
        ? (r.rituals as Ritual[]).filter((ri) => ri && typeof ri.id === "string" && typeof ri.title === "string" && typeof ri.time === "string")
        : [],
    );

    const notes = normalizeNotes(r.notes);

    const cutoff = (() => {
      const d = new Date();
      d.setDate(d.getDate() - 90);
      return localISODate(d);
    })();
    const ritualCompletions: RitualCompletion[] = Array.isArray(r.ritualCompletions)
      ? (r.ritualCompletions as unknown[]).filter(
          (c): c is RitualCompletion =>
            c !== null && typeof c === "object" &&
            typeof (c as RitualCompletion).ritualId === "string" &&
            typeof (c as RitualCompletion).date === "string" &&
            (c as RitualCompletion).date >= cutoff
        )
      : [];

    // Normalize first: the registry only knows which categories to derive after
    // every task has been through it. Reading `categories.all()` inline in this
    // object literal would evaluate it before `activities` ran and return an
    // empty list, silently un-categorising the whole schedule.
    const migratedActivities = Object.fromEntries(
      DAYS.map((day) => [day, normalizeTasks((r.activities as Record<string, unknown>)[day], fallbackPlanId, undefined, undefined, categories)])
    ) as DayActivities;

    // Model v2: routines become bundles of tasks. Only data written before v2
    // is converted; once a schedule is v2 its routines live on as tasks, and
    // a routine deleted there must not come back from the old `rituals` list.
    let routines = normalizeRoutines(r.routines);
    let activities = applyPlanStartDates(migratedActivities, plans);
    let milestonesOut = normalizedMilestones;
    if (modelVersionOf(raw) < 2 && rituals.length > 0) {
      const waking = resolveWakingWindow(preferences?.dayStartTime, preferences?.sleepHours);
      const converted = migrateRitualsToRoutines(
        { rituals, ritualCompletions, routines, activities, milestones: milestonesOut },
        localISODate(new Date()),
        {
          startTime: inputToDisplayTime(minutesToInputTime(waking.startMinutes)),
          endTime: inputToDisplayTime(minutesToInputTime(waking.endMinutes)),
        },
      );
      routines = converted.routines;
      activities = converted.activities;
      milestonesOut = converted.milestones;
    }

    return {
      goals: normalizeGoals(r.goals),
      goalConnections: normalizeGoalConnections(r.goalConnections, normalizeGoals(r.goals)),
      plans,
      categories: categories.all(),
      activities,
      progressTrackers,
      metricEntries,
      milestones: milestonesOut,
      routines,
      rituals,
      ritualCompletions,
      notes,
      sessions: normalizeRows(r.sessions, SessionSchema),
      sessionLogs: normalizeRows(r.sessionLogs, SessionLogSchema),
      planAdjustments: normalizeRows(r.planAdjustments, PlanAdjustmentSchema),
      events: normalizeScheduleEvents(r.events),
      setLogs: normalizeSetLogs(r.setLogs),
      focusLogs: normalizeRows(r.focusLogs, FocusLogSchema),
      progressionSteps: normalizeProgressionSteps(r.progressionSteps),
      preferences,
      // Carried raw here and pruned once in safeMigrate, where the final live
      // entity set is known. Dropping it in these literals is exactly how a new
      // top-level Schedule field goes missing on every reload.
      syncMeta: r.syncMeta as ScheduleSyncMeta | undefined,
    };
  }

  // v3/v4 migration: fixed diet/workout plans plus nested day sections.
  if (isPerDay(r.activities) && (Array.isArray(r.diet) || Array.isArray(r.workout))) {
    const plans = defaultPlans();
    const progressTrackers = trackersFromPlans(plans, []);
    const metricEntries: MetricEntry[] = Array.isArray(r.metricEntries)
      ? (r.metricEntries as unknown[]).map((entry) => normalizeMetricEntry(entry, progressTrackers)).filter((e): e is MetricEntry => e !== null)
      : [];
    plans[0].items = Array.isArray(r.diet) ? (r.diet as ScheduleEntry[]) : [];
    plans[1].items = Array.isArray(r.workout) ? (r.workout as ScheduleEntry[]) : [];
    // See the note in the branch above: normalize before reading the registry.
    const migratedActivities = Object.fromEntries(
      DAYS.map((day) => [day, normalizeTasks((r.activities as Record<string, unknown>)[day], plans[0].id, undefined, undefined, categories)])
    ) as DayActivities;

    return {
      goals: normalizeGoals(r.goals),
      goalConnections: normalizeGoalConnections(r.goalConnections, normalizeGoals(r.goals)),
      plans,
      categories: categories.all(),
      activities: migratedActivities,
      progressTrackers,
      metricEntries,
      milestones: [],
      routines: [],
      rituals: [],
      ritualCompletions: [],
      notes: normalizeNotes(r.notes),
      sessions: normalizeRows(r.sessions, SessionSchema),
      sessionLogs: normalizeRows(r.sessionLogs, SessionLogSchema),
      planAdjustments: normalizeRows(r.planAdjustments, PlanAdjustmentSchema),
      events: normalizeScheduleEvents(r.events),
      setLogs: normalizeSetLogs(r.setLogs),
      focusLogs: normalizeRows(r.focusLogs, FocusLogSchema),
      progressionSteps: normalizeProgressionSteps(r.progressionSteps),
      preferences,
      // Carried raw here and pruned once in safeMigrate, where the final live
      // entity set is known. Dropping it in these literals is exactly how a new
      // top-level Schedule field goes missing on every reload.
      syncMeta: r.syncMeta as ScheduleSyncMeta | undefined,
    };
  }

  // Migrate from v2 (per-day work/personal) or v1 (flat arrays).
  const activities = emptyDayActivities();
  for (const day of DAYS) {
    const workItems: ScheduleEntry[] = isPerDay(r.work)
      ? ((r.work as Record<string, ScheduleEntry[]>)[day] ?? [])
      : day === "monday" && Array.isArray(r.work) ? r.work : [];
    const personalItems: ScheduleEntry[] = isPerDay(r.personal)
      ? ((r.personal as Record<string, ScheduleEntry[]>)[day] ?? [])
      : day === "monday" && Array.isArray(r.personal) ? r.personal : [];

    activities[day].push(...workItems.map((entry) => entryToTask(entry, "briefcase", "workout", "Work Schedule", categories)));
    activities[day].push(...personalItems.map((entry) => entryToTask(entry, "star", "diet", "Personal", categories)));
  }

  const plans = defaultPlans();
  const progressTrackers = trackersFromPlans(plans, []);
  const metricEntries: MetricEntry[] = Array.isArray(r.metricEntries)
    ? (r.metricEntries as unknown[]).map((entry) => normalizeMetricEntry(entry, progressTrackers)).filter((e): e is MetricEntry => e !== null)
    : [];
  plans[0].items = Array.isArray(r.diet) ? (r.diet as ScheduleEntry[]) : [];
  plans[1].items = Array.isArray(r.workout) ? (r.workout as ScheduleEntry[]) : [];

  return {
    goals: normalizeGoals(r.goals),
    goalConnections: normalizeGoalConnections(r.goalConnections, normalizeGoals(r.goals)),
    plans,
    categories: categories.all(),
    activities,
    progressTrackers,
    metricEntries,
    milestones: [],
    routines: [],
    rituals: [],
    ritualCompletions: [],
    notes: normalizeNotes(r.notes),
    sessions: normalizeRows(r.sessions, SessionSchema),
    sessionLogs: normalizeRows(r.sessionLogs, SessionLogSchema),
    planAdjustments: normalizeRows(r.planAdjustments, PlanAdjustmentSchema),
    events: normalizeScheduleEvents(r.events),
      setLogs: normalizeSetLogs(r.setLogs),
      focusLogs: normalizeRows(r.focusLogs, FocusLogSchema),
      progressionSteps: normalizeProgressionSteps(r.progressionSteps),
    preferences,
    syncMeta: r.syncMeta as ScheduleSyncMeta | undefined,
  };
}

const MAX_NOTE_TAGS = 8;
const MAX_NOTE_TAG_LEN = 24;

function normalizeNoteTags(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const t of raw) {
    if (typeof t !== "string") continue;
    const tag = t.trim().slice(0, MAX_NOTE_TAG_LEN);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= MAX_NOTE_TAGS) break;
  }
  return tags.length > 0 ? tags : undefined;
}

/** Keep only rows that pass their schema: a malformed row is dropped, never repaired into a wrong one. */
function normalizeRows<T>(raw: unknown, schema: { safeParse: (v: unknown) => { success: boolean } }): T[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).filter((row) => schema.safeParse(row).success) as T[];
}

function normalizeNotes(raw: unknown): Note[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((n): n is Record<string, unknown> =>
      n !== null && typeof n === "object" &&
      typeof (n as Record<string, unknown>).id === "string"
    )
    .map((n) => ({
      id: String(n.id),
      title: typeof n.title === "string" ? n.title : "",
      body: typeof n.body === "string" ? n.body : "",
      createdAt: typeof n.createdAt === "string" ? n.createdAt : new Date().toISOString(),
      updatedAt: typeof n.updatedAt === "string" ? n.updatedAt : new Date().toISOString(),
      pinned: typeof n.pinned === "boolean" ? n.pinned : undefined,
      tags: normalizeNoteTags(n.tags),
      linkedTaskIds: Array.isArray(n.linkedTaskIds)
        ? (n.linkedTaskIds as unknown[]).filter((x): x is string => typeof x === "string")
        : undefined,
      linkedPlanIds: Array.isArray(n.linkedPlanIds)
        ? (n.linkedPlanIds as unknown[]).filter((x): x is string => typeof x === "string")
        : undefined,
    }));
}

function normalizeSchedulePreferences(raw: unknown): SchedulePreferences {
  if (!raw || typeof raw !== "object") return {};
  const source = raw as { dayStartTime?: unknown; dayEndMinutes?: unknown; dayEndAuto?: unknown; startDate?: unknown; lastRolloverISO?: unknown; acknowledgedMisses?: unknown; acknowledgedAttention?: unknown; sleepHours?: unknown; lastTaskPlanId?: unknown; combineDeclined?: unknown; vacations?: unknown };
  const dayStartTime = normalizeDayStartTime(source.dayStartTime);
  // Accept a numeric dayEndMinutes in minutes (may be > 1440 to represent next-day hours)
  let dayEndMinutes: number | undefined = undefined;
  if (typeof source.dayEndMinutes === "number" && Number.isFinite(source.dayEndMinutes)) {
    const v = Math.floor(source.dayEndMinutes as number);
    // Allow reasonable bounds: 24:00 (1440) .. 28:00 (1680)
    if (v >= 24 * 60 && v <= 28 * 60) dayEndMinutes = v;
  }
  // Accept an explicit boolean to derive the end from tasks
  const dayEndAuto = source.dayEndAuto === true ? true : undefined;

  const startDate = normalizeTrackingStart(source.startDate);
  const lastRolloverISO =
    typeof source.lastRolloverISO === "string" && /^\d{4}-\d{2}-\d{2}$/.test(source.lastRolloverISO)
      ? source.lastRolloverISO
      : undefined;
  // Handled-miss keys ("taskId|YYYY-MM-DD"). Capped so the set can't grow without
  // bound; stale keys past the 7-day attention window are harmless (never read).
  const acknowledgedMisses = Array.isArray(source.acknowledgedMisses)
    ? (source.acknowledgedMisses.filter(
        (k): k is string => typeof k === "string" && /\|\d{4}-\d{2}-\d{2}$/.test(k),
      ).slice(-200))
    : undefined;
  // Same shape and cap as acknowledgedMisses: every key ends in the date that
  // scopes it, so anything without one can never match and is dropped.
  const acknowledgedAttention = Array.isArray(source.acknowledgedAttention)
    ? (source.acknowledgedAttention.filter(
        (k): k is string => typeof k === "string" && /\|\d{4}-\d{2}-\d{2}$/.test(k),
      ).slice(-200))
    : undefined;
  // Half-hour granularity, bounds-checked like dayEndMinutes above; invalid
  // input (non-numeric, NaN, out of range) is dropped rather than clamped, so
  // a bad value never silently enters persistence as something the user never
  // chose.
  let sleepHours: number | undefined = undefined;
  if (typeof source.sleepHours === "number" && Number.isFinite(source.sleepHours)) {
    const rounded = Math.round(source.sleepHours * 2) / 2;
    if (rounded >= MIN_SLEEP_HOURS && rounded <= MAX_SLEEP_HOURS) sleepHours = rounded;
  }
  const vacations = normalizeVacations(source.vacations);
  return {
    ...(dayStartTime ? { dayStartTime } : {}),
    ...(typeof dayEndMinutes === "number" ? { dayEndMinutes } : {}),
    ...(dayEndAuto ? { dayEndAuto } : {}),
    ...(startDate ? { startDate } : {}),
    ...(lastRolloverISO ? { lastRolloverISO } : {}),
    ...(acknowledgedMisses && acknowledgedMisses.length ? { acknowledgedMisses } : {}),
    ...(acknowledgedAttention && acknowledgedAttention.length ? { acknowledgedAttention } : {}),
    ...(typeof sleepHours === "number" ? { sleepHours } : {}),
    ...(typeof source.lastTaskPlanId === "string" && source.lastTaskPlanId ? { lastTaskPlanId: source.lastTaskPlanId } : {}),
    ...(Array.isArray(source.combineDeclined) && source.combineDeclined.some((k) => typeof k === "string")
      ? { combineDeclined: (source.combineDeclined.filter((k) => typeof k === "string") as string[]).slice(-200) }
      : {}),
    ...(vacations ? { vacations } : {}),
  };
}

export function emptySchedule(): Schedule {
  return {
    modelVersion: MODEL_VERSION,
    goals: [],
    goalConnections: [],
    plans: [],
    categories: [],
    activities: emptyDayActivities(),
    progressTrackers: [],
    metricEntries: [],
    milestones: [],
    routines: [],
    rituals: [],
    ritualCompletions: [],
    notes: [],
    sessions: [],
    sessionLogs: [],
    planAdjustments: [],
    events: [],
    preferences: {},
    setLogs: [],
    focusLogs: [],
    progressionSteps: [],
  };
}

/**
 * Migrate + reset, but never throw: a single corrupt record (e.g. malformed
 * completionHistory) must not reject the whole load and blank the app. On
 * failure it logs to the on-device error reporter and returns null so the caller
 * can fall back (and still let a healthy cloud snapshot load).
 */
export function safeMigrate(raw: unknown, logError: MigrateErrorLogger = () => {}): Schedule | null {
  try {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      logError("indexeddb:validation", "Schedule payload is not an object");
      return null;
    }
    const source = raw as Record<string, unknown>;
    const hasScheduleSignal = ["plans", "activities", "work", "personal", "diet", "workout"].some((key) => key in source);
    if (!hasScheduleSignal) {
      logError("indexeddb:validation", "Schedule payload has no recognized schedule structure");
      return null;
    }
    // Auto-miss past rolled-over occurrences (dated history events) before the
    // reset clears today-relative live flags — the two touch disjoint fields.
    const migrated = resetStaleCompletions(applyAutoMissed(migrate(raw), new Date()), localISODate(new Date()));
    // Prune the sync bookkeeping against what actually survived migration:
    // stamps for entities that are gone, and tombstones past the 90-day horizon
    // the cloud payload already trims to, can only grow the payload.
    const pruned: Schedule = {
      // Everything that comes out of this pipeline is in this build's shape.
      // First, so key order matches the schema and the merge (schedulesEqual
      // compares serialized strings).
      modelVersion: MODEL_VERSION,
      ...migrated,
      syncMeta: normalizeSyncMeta(migrated.syncMeta, new Set(entityMap(migrated).keys())),
    };
    const validation = validateSchedule(pruned);
    if (!validation.success) {
      const issue = validation.error.issues[0];
      logError("indexeddb:validation", `Schedule validation failed at ${issue?.path.join(".") || "root"}: ${issue?.message || "invalid data"}`);
      return null;
    }
    return validation.data;
  } catch (err) {
    logError("indexeddb:migrate", err);
    return null;
  }
}

/**
 * Cheap content-equality check for two schedules. Both sides are produced by the
 * same normalize/migrate pipeline, so key order is deterministic and a string
 * compare is a reliable "did anything change". Used to skip no-op cloud merges
 * that would otherwise rebuild the whole render tree. Falls back to "not equal"
 * if serialization throws (e.g., unexpected cyclic data) so we never wrongly
 * suppress a real update.
 */
export function schedulesEqual(a: Schedule, b: Schedule): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}