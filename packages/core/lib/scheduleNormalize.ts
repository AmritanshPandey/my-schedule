/**
 * Pure schedule normalization — no React, no IndexedDB, no auth.
 *
 * Split out of `useScheduleDB.ts` (a client hook module that pulls in React and
 * AuthProvider) so this logic can be unit-tested directly. `useScheduleDB`
 * re-exports everything here, so existing import sites are unchanged.
 *
 * Type-only imports from `./useScheduleDB` are erased at compile time, so there
 * is no runtime cycle — the same pattern `roadmapDates.ts` already uses.
 */

import type { Schedule, Task } from "./scheduleTypes";
import type { ScheduleEntry } from "./scheduleEntry";
import { CategoryRegistry } from "./taskCategories";
import { DAYS } from "./scheduleConstants";
import { localISODate } from "./dateUtils";

/**
 * Every optional `Task` field that `normalizeTasks` must carry through, paired
 * with the guard that decides whether it survives. This list is the single
 * source of truth for the allowlist below — adding a field here (and to `Task`)
 * is all that's needed to persist it.
 *
 * Historically the allowlist was inlined and easy to forget: `slots` was added
 * to `Task` but not here, so every multi-slot task silently lost all but its
 * first phase on the next reload. `tests/core-logic.test.mjs` now asserts this
 * list covers every optional key on `Task`.
 */
const OPTIONAL_TASK_FIELDS = [
  "description",
  "categoryId",
  "slots",
  "taskType",
  "completed",
  "completedAt",
  "completedSubtaskIds",
  "completedSlotIndices",
  "missed",
  "missedAt",
  "missedSlotIndices",
  "completionHistory",
  "streakEnabled",
  "sortOrder",
  "subtasks",
  "subtaskMode",
  "continuesTaskId",
  "exceptions",
  "recurrence",
  "activeFrom",
  "activeUntil",
  "stepBufferMinutes",
  "mergeGroupId",
  "reminderLeadMinutes",
  "details",
  "allDay",
  "routineId",
  "amount",
] as const;

/** Exposed for the round-trip test that guards against silent field loss. */
export const NORMALIZED_OPTIONAL_TASK_FIELDS: readonly string[] = OPTIONAL_TASK_FIELDS;

function isPlainObject(value: unknown): boolean {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A plain object, and for the day/month rules a well-formed one: a malformed rule is dropped, so the task falls back to plain weekly. */
function isValidRecurrence(value: unknown): boolean {
  if (!isPlainObject(value)) return false;
  const r = value as Record<string, unknown>;
  const anchored = typeof r.anchorISO === "string" && ISO_DATE.test(r.anchorISO);
  if (r.type === "daily") return anchored && Number.isInteger(r.interval) && (r.interval as number) >= 1;
  if (r.type === "monthly") {
    return anchored && Number.isInteger(r.dayOfMonth) && (r.dayOfMonth as number) >= 1 && (r.dayOfMonth as number) <= 31;
  }
  return true;
}

/** Per-field survival rules. Anything not listed simply must be `!== undefined`. */
function keepField(key: (typeof OPTIONAL_TASK_FIELDS)[number], value: unknown): boolean {
  switch (key) {
    case "slots":
      return Array.isArray(value) && value.length > 0;
    case "completedSlotIndices":
    case "missedSlotIndices":
    case "subtasks":
      return Array.isArray(value);
    case "recurrence":
      return isValidRecurrence(value);
    case "routineId":
      return typeof value === "string" && value.length > 0;
    case "exceptions":
    case "details":
    case "amount":
      return isPlainObject(value);
    case "allDay":
      return value === true;
    case "subtaskMode":
      return value === "checklist" || value === "steps";
    case "stepBufferMinutes":
      return typeof value === "number" && value > 0 && value <= 60;
    case "reminderLeadMinutes":
      // 0 is a real choice ("at start", overriding a non-zero default).
      return typeof value === "number" && value >= 0 && value <= 120;
    default:
      return value !== undefined;
  }
}

export function splitLegacyTimeRange(value: string): { startTime: string; endTime: string } {
  const raw = value.trim();
  const parts = raw.split(/\s*(?:-|–|—|to)\s*/i).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { startTime: parts[0], endTime: parts[1] };
  }
  return { startTime: raw, endTime: raw };
}

export function entryToTask(
  entry: ScheduleEntry,
  icon: string,
  planId: string,
  description?: string,
  categories?: CategoryRegistry,
): Task {
  const { startTime, endTime } = splitLegacyTimeRange(entry.time ?? "");
  return {
    id: entry.id,
    title: entry.task,
    description,
    startTime,
    endTime,
    // Legacy shapes describe identity with an icon; adopt it into a category so
    // the old look survives the upgrade.
    categoryId: categories?.adopt(icon),
    planId,
  };
}

export function normalizeTasks(
  value: unknown,
  fallbackPlanId: string,
  fallbackIcon = "briefcase",
  fallbackDescription?: string,
  categories: CategoryRegistry = new CategoryRegistry(),
): Task[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];

    // `icon` used to be part of this check, back when it was a required Task
    // field. Post-categories a task has no icon, so requiring one here would
    // send every current task down the legacy ScheduleEntry branch.
    if ("startTime" in item && "endTime" in item && "title" in item) {
      const task = item as Task & Record<string, unknown>;
      // taskType is a whitelist, not a passthrough: anything unrecognised falls
      // through to undefined ("task"). A new type MUST be added here or it is
      // silently downgraded on the next reload — the same silent-loss class
      // that once ate `slots`. ("routine"/"normal" are legacy spellings.)
      //
      // "session" is retired: a session was a task whose steps start fresh
      // every time and never borrow the plan's template items. It becomes
      // exactly that, so nothing the user made changes behaviour.
      const rawType: string | undefined = task.taskType;
      const wasSession = rawType === "session" || rawType === "routine";
      const taskType: Task["taskType"] =
        wasSession ? "task" :
        rawType === "task" || rawType === "normal" ? "task" :
        rawType === "commitment" ? "commitment" :
        undefined;

      // Required identity/time fields first, then every optional field that
      // passes its guard — driven by OPTIONAL_TASK_FIELDS so a newly added
      // `Task` field can't be silently dropped.
      const normalized: Task = {
        id: task.id,
        title: task.title,
        startTime: task.startTime,
        endTime: task.endTime,
        // An empty planId is a real value: a block, or a task deliberately kept
        // out of any plan. The fallback only rescues genuinely orphaned tasks
        // (no planId field at all, from before plans existed). `"" ||
        // fallbackPlanId` used to adopt every such task into the first plan on
        // the next reload.
        planId: typeof task.planId === "string" ? task.planId : fallbackPlanId,
      };

      for (const key of OPTIONAL_TASK_FIELDS) {
        // taskType is coerced above (legacy "routine"/"normal" values), so it
        // uses the derived value rather than the raw one.
        const raw = key === "taskType" ? taskType : task[key];
        if (keepField(key, raw)) {
          (normalized as unknown as Record<string, unknown>)[key] = raw;
        }
      }

      if (wasSession) {
        normalized.subtasks = normalized.subtasks ?? [];
        normalized.subtaskMode = "checklist";
      }

      // Back-fill: a task written before categories existed carries `icon` and
      // `color` instead of a `categoryId`. Adopt that identity into a category
      // so the upgrade is invisible. Commitments are skipped — they render
      // neutral and have never had an identity of their own.
      if (!normalized.categoryId && taskType !== "commitment") {
        const legacyIcon = typeof task.icon === "string" ? task.icon : "";
        const legacyColor = typeof task.color === "string" ? task.color : undefined;
        if (legacyIcon) normalized.categoryId = categories.adopt(legacyIcon, legacyColor);
      }

      return [normalized];
    }

    if ("items" in item && Array.isArray((item as { items: unknown[] }).items)) {
      const section = item as { title?: string; iconName?: string; items: ScheduleEntry[] };
      return section.items.map((entry) => entryToTask(entry, section.iconName ?? fallbackIcon, fallbackPlanId, section.title, categories));
    }

    if ("time" in item && "task" in item) {
      return [entryToTask(item as ScheduleEntry, fallbackIcon, fallbackPlanId, fallbackDescription, categories)];
    }

    return [];
  });
}

/**
 * Recurring weekday tasks store their completion on the template itself
 * (`completed` / `completedSubtaskIds`). That state belongs to a single day's
 * occurrence — without resetting it, yesterday's (or last week's) completion
 * bleeds into the new day. This clears the live completion flags for any task
 * whose most recent activity isn't today, while leaving `completionHistory`
 * (the dated, permanent record used by analytics/heatmaps) fully intact.
 */
export function resetStaleCompletions(schedule: Schedule, todayISO: string): Schedule {
  let changed = false;
  const activities = { ...schedule.activities };
  for (const day of DAYS) {
    const tasks = activities[day];
    if (!tasks?.length) continue;
    let dayChanged = false;
    const next = tasks.map((t) => {
      const hasLiveState = !!t.completed || !!t.missed || (t.completedSubtaskIds?.length ?? 0) > 0 || (t.completedSlotIndices?.length ?? 0) > 0 || (t.missedSlotIndices?.length ?? 0) > 0;
      if (!hasLiveState) return t;
      const activeToday =
        (t.completedAt && localISODate(new Date(t.completedAt)) === todayISO) ||
        (t.missedAt && localISODate(new Date(t.missedAt)) === todayISO) ||
        (t.completionHistory ?? []).some((e) => localISODate(new Date(e.completedAt)) === todayISO);
      if (activeToday) return t;
      dayChanged = true;
      return { ...t, completed: false, completedAt: undefined, completedSubtaskIds: [], completedSlotIndices: [], missed: false, missedAt: undefined, missedSlotIndices: [] };
    });
    if (dayChanged) {
      activities[day] = next;
      changed = true;
    }
  }
  return changed ? { ...schedule, activities } : schedule;
}
