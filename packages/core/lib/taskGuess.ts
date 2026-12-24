/**
 * What a new task's form can fill in from the user's own blocks.
 *
 * A task is one id with a copy in each weekday bucket it runs on, so a
 * "block" here is all the copies of one id. A new task whose title matches a
 * weekly block borrows that block's plan, category, days, time and list; a
 * similar title borrows only plan and category; otherwise nothing: a task
 * doesn't need a plan, so a new one starts with none.
 *
 * Pure and React-free, so it is unit-testable directly.
 */
import type { DayKey, Schedule, Task, TaskSlot } from "./scheduleTypes";
import type { ScheduleEntry } from "./scheduleEntry";
import { DAYS } from "./scheduleConstants";
import { getSlots } from "./taskMutations";
import { isListedPlan } from "./goalTarget";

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
  source: "match" | "similar" | "default";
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

/** A plan worth guessing: not one that was converted to a routine. */
function offeredPlanId(schedule: Schedule, planId: string): string | undefined {
  const plan = schedule.plans?.find((p) => p.id === planId);
  return plan && !isListedPlan(plan) ? undefined : planId || undefined;
}

export function guessTaskDefaults(schedule: Schedule, title: string, todayISO: string): TaskGuess {
  const match = findMatchingBlock(schedule.activities, title, todayISO);
  if (match) {
    const { task } = match;
    return {
      planId: offeredPlanId(schedule, task.planId),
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
    if (similar) return { planId: offeredPlanId(schedule, similar.task.planId), categoryId: similar.task.categoryId, source: "similar" };
  }

  // No block to borrow from: no plan. Filing it into whichever plan came first
  // (or the last one used) put loose tasks like "Pay rent" into a fitness plan.
  return { source: "default" };
}

/**
 * Guesses follow the title after a pause, so a quick save can carry one made
 * for an earlier name. True when `name` would not have been given the guess
 * made for `guessedFor`.
 */
export function guessIsStale(schedule: Schedule, guessedFor: string, name: string, todayISO: string): boolean {
  if (name === guessedFor) return false;
  const guess = (title: string) => JSON.stringify(guessTaskDefaults(schedule, title, todayISO));
  return guess(name) !== guess(guessedFor);
}
