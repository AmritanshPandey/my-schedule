/**
 * What a new task's form can fill in from the user's own blocks.
 *
 * A task is one id with a copy in each weekday bucket it runs on, so a
 * "block" here is all the copies of one id. A new task whose title matches a
 * weekly block borrows that block's plan, category, days, time and list; a
 * similar title borrows only plan and category; otherwise the plan the user
 * last added to, else the first plan.
 *
 * Pure and React-free, so it is unit-testable directly.
 */
import type { DayKey, Schedule, Task, TaskSlot } from "./scheduleTypes";
import type { ScheduleEntry } from "./scheduleEntry";
import { DAYS } from "./scheduleConstants";
import { getSlots } from "./taskMutations";

export interface MatchedBlock {
  task: Task;
  days: DayKey[];
  perDaySlots: Partial<Record<DayKey, TaskSlot[]>>;
}

export interface TaskGuess {
  planId?: string;
  categoryId?: string;
  days?: DayKey[];
  slots?: TaskSlot[];
  /** A matched block's own times per day; `uniform` when every day has the same. */
  perDaySlots?: Partial<Record<DayKey, TaskSlot[]>>;
  uniform?: boolean;
  subtasks?: ScheduleEntry[];
  source: "match" | "similar" | "last-plan" | "default";
}

export function normalizeTitle(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

/** A weekly tracked block running today or later: the only kind a new task can join. */
function isOpenWeeklyBlock(task: Task, todayISO: string): boolean {
  if (task.taskType === "commitment") return false;
  const r = task.recurrence;
  // Only plain weekly blocks: a once, every-N-weeks, daily or monthly rule is not a block a new task joins.
  if (r && !(r.type === "weekly" && r.interval <= 1)) return false;
  if (task.activeUntil && task.activeUntil < todayISO) return false;
  if (task.activeFrom && task.activeFrom > todayISO) return false;
  return true;
}

function blocks(activities: Schedule["activities"], todayISO: string): MatchedBlock[] {
  const byId = new Map<string, MatchedBlock>();
  for (const day of DAYS) {
    for (const task of activities?.[day] ?? []) {
      if (!isOpenWeeklyBlock(task, todayISO)) continue;
      let block = byId.get(task.id);
      if (!block) {
        block = { task, days: [], perDaySlots: {} };
        byId.set(task.id, block);
      }
      block.days.push(day);
      block.perDaySlots[day] = getSlots(task);
    }
  }
  return [...byId.values()];
}

/** More days first, then the newer id (`uid()` sorts by creation time). */
function best(candidates: MatchedBlock[]): MatchedBlock | null {
  return candidates.sort((a, b) => b.days.length - a.days.length || (a.task.id < b.task.id ? 1 : -1))[0] ?? null;
}

export function findMatchingBlock(activities: Schedule["activities"], title: string, todayISO: string): MatchedBlock | null {
  const want = normalizeTitle(title);
  if (!want) return null;
  return best(blocks(activities, todayISO).filter((b) => normalizeTitle(b.task.title) === want));
}

export function guessTaskDefaults(schedule: Schedule, title: string, todayISO: string): TaskGuess {
  const match = findMatchingBlock(schedule.activities, title, todayISO);
  if (match) {
    const { task } = match;
    return {
      planId: task.planId || undefined,
      categoryId: task.categoryId,
      days: match.days,
      slots: match.perDaySlots[match.days[0]],
      perDaySlots: match.perDaySlots,
      uniform: new Set(match.days.map((d) => JSON.stringify(match.perDaySlots[d]))).size <= 1,
      subtasks: task.subtasks,
      source: "match",
    };
  }

  const first = normalizeTitle(title).split(" ")[0];
  if (first) {
    const similar = best(blocks(schedule.activities, todayISO).filter((b) => normalizeTitle(b.task.title).split(" ")[0] === first));
    if (similar) return { planId: similar.task.planId || undefined, categoryId: similar.task.categoryId, source: "similar" };
  }

  const plans = schedule.plans ?? [];
  const last = schedule.preferences?.lastTaskPlanId;
  if (last && plans.some((p) => p.id === last)) return { planId: last, source: "last-plan" };

  const plan = plans[0];
  const categoryId = plan ? (schedule.categories ?? []).find((c) => c.icon === plan.emoji)?.id : undefined;
  return { planId: plan?.id, ...(categoryId ? { categoryId } : {}), source: "default" };
}
