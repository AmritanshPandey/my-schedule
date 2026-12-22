/**
 * One block, one task: combine weekly tasks the user made as separate copies
 * of the same thing ("Gym" Monday 6am, "Gym" Wednesday 7am, "Gym" Monday 6pm).
 *
 * Looser than `taskSiblingKey` (lib/taskSiblings.ts) on purpose: times may
 * differ, because a task can hold a different time per day and several times
 * a day. Still strict where a wrong merge would lose something:
 *
 *  - only weekly tasks (no one-offs, no every-N-weeks, no dated sessions), so
 *    a course's per-week checklists are never folded together;
 *  - same title, plan, type, category and active dates;
 *  - on a day two of them share, their times must not overlap, their lists
 *    must agree (or one be empty), and neither may carry per-time state, whose
 *    indices the merge would shift.
 *
 * The surviving id is `canonicalTaskId` (the oldest) and `remapTaskIds`
 * re-points every holder — history, milestones, notes — so no progress is
 * lost. On a shared day each task's whole-task events become events for its
 * own time, so a day where only one of them was done stays partly done.
 *
 * Deterministic and idempotent: every device computes the same result, and a
 * schedule with nothing to combine comes back by reference.
 */
import type { DayKey, Schedule, Task, TaskCompletionEvent } from "./scheduleTypes";
import { DAYS } from "./scheduleConstants";
import { getSlots, withSlots } from "./taskMutations";
import { parseTimeToMinutes, toScheduleDayMinutes } from "./timeUtils";
import { canonicalTaskId, remapTaskIds } from "./taskSiblings";
import { normalizeTitle } from "./taskGuess";
import { unionHistory } from "./mergeSchedule";

export interface CombinedGroup {
  title: string;
  count: number;
  survivorId: string;
  /** The block's `combineGroupKey`, so each block is announced once. */
  key?: string;
}

function combinable(task: Task): boolean {
  // An all-day task holds the day; folding it into a timed one would lose that.
  if (task.allDay) return false;
  const r = task.recurrence;
  // Daily and monthly tasks sit in all 7 buckets under one id and are filtered by date; folding them is never right.
  return !r || (r.type === "weekly" && r.interval <= 1);
}

/** What makes tasks "the same block". Also the key a declined combine is remembered by. */
export function combineGroupKey(task: Task): string {
  return groupKey(task);
}

function groupKey(task: Task): string {
  return [normalizeTitle(task.title), task.planId, task.taskType ?? "task", task.categoryId ?? "", task.activeFrom ?? "", task.activeUntil ?? ""].join("|");
}

function span(slot: { startTime: string; endTime: string }): [number, number] | null {
  const s = parseTimeToMinutes(slot.startTime);
  const e = parseTimeToMinutes(slot.endTime);
  if (s === null || e === null) return null;
  const start = toScheduleDayMinutes(s);
  let end = toScheduleDayMinutes(e);
  if (end <= start) end += 24 * 60;
  return [start, end];
}

function hasPerTimeState(t: Task): boolean {
  return !!(t.completedSlotIndices?.length || t.missedSlotIndices?.length || t.completionHistory?.some((e) => e.slotIndex !== undefined));
}

const listOf = (t: Task) => JSON.stringify(t.subtasks ?? []);

/** Can these records of one day share a task? */
function dayCompatible(records: Task[]): boolean {
  if (records.length < 2) return true;
  if (records.some(hasPerTimeState)) return false;
  const spans = records.flatMap((r) => getSlots(r).map(span));
  if (spans.some((s) => s === null)) return false;
  const sorted = (spans as [number, number][]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < sorted.length; i++) if (sorted[i][0] < sorted[i - 1][1]) return false;
  const lists = new Set(records.filter((r) => r.subtasks?.length).map(listOf));
  if (lists.size > 1) return false;
  // A skipped date is the whole task's: differing skips can't share a record.
  const skips = new Set(records.map((r) => JSON.stringify(r.exceptions ?? {})));
  return skips.size <= 1;
}

/** Several records of one day, folded into one multi-time record. */
function mergeDay(records: Task[], survivorId: string): Task {
  const lead = records.find((r) => r.id === survivorId) ?? records[0];
  const owned = records.flatMap((r) => getSlots(r).map((slot) => ({ slot, owner: r })));
  owned.sort((a, b) => (span(a.slot)![0]) - (span(b.slot)![0]));
  const indexOf = new Map(records.map((r) => [r.id, owned.findIndex((o) => o.owner === r)]));

  let history: TaskCompletionEvent[] | undefined;
  const completedSlotIndices: number[] = [];
  const missedSlotIndices: number[] = [];
  for (const r of records) {
    const idx = indexOf.get(r.id)!;
    const events = (r.completionHistory ?? []).map((e): TaskCompletionEvent =>
      e.completionType === "task" ? { ...e, completionType: "slot", slotIndex: idx }
        : e.completionType === "missed" ? { ...e, slotIndex: idx }
          : e,
    );
    history = unionHistory(history, events);
    if (r.completed) completedSlotIndices.push(idx);
    if (r.missed) missedSlotIndices.push(idx);
  }

  const allDone = completedSlotIndices.length === owned.length;
  return withSlots<Task>({
    ...lead,
    slots: owned.map((o) => o.slot),
    subtasks: records.find((r) => r.subtasks?.length)?.subtasks ?? lead.subtasks,
    completed: allDone || undefined,
    completedAt: allDone ? records.map((r) => r.completedAt).filter(Boolean).sort().pop() : undefined,
    completedSlotIndices: completedSlotIndices.length ? completedSlotIndices.sort((a, b) => a - b) : undefined,
    missed: undefined,
    missedAt: undefined,
    missedSlotIndices: missedSlotIndices.length ? missedSlotIndices.sort((a, b) => a - b) : undefined,
    completedSubtaskIds: records.some((r) => r.completedSubtaskIds?.length)
      ? [...new Set(records.flatMap((r) => r.completedSubtaskIds ?? []))]
      : undefined,
    exceptions: records.some((r) => r.exceptions)
      ? Object.assign({}, ...[...records].reverse().map((r) => r.exceptions ?? {}))
      : undefined,
    completionHistory: history?.length ? history : undefined,
  });
}

export function combineDuplicateTasks(schedule: Schedule): { schedule: Schedule; combined: CombinedGroup[] } {
  // Every combinable task id, grouped by what makes it "the same block".
  const groups = new Map<string, Map<string, Task>>();
  for (const day of DAYS) {
    for (const task of schedule.activities[day] ?? []) {
      if (!combinable(task)) continue;
      const key = groupKey(task);
      let ids = groups.get(key);
      if (!ids) groups.set(key, (ids = new Map()));
      if (!ids.has(task.id)) ids.set(task.id, task);
    }
  }

  const remap = new Map<string, string>();
  const combined: CombinedGroup[] = [];
  const survivorOf = new Map<string, string>(); // member id → survivor id, for accepted groups
  const descriptionOf = new Map<string, string | undefined>();
  const titleOf = new Map<string, string>();

  const declined = new Set(schedule.preferences?.combineDeclined ?? []);
  for (const [key, members] of groups) {
    if (members.size < 2 || declined.has(key)) continue;
    const ids = [...members.keys()];
    const fits = DAYS.every((day) => dayCompatible((schedule.activities[day] ?? []).filter((t) => members.has(t.id))));
    if (!fits) continue;

    const survivorId = canonicalTaskId(ids);
    const ordered = [survivorId, ...ids.filter((id) => id !== survivorId).sort()];
    const notes = [...new Set(ordered.map((id) => members.get(id)!.description?.trim()).filter(Boolean))] as string[];
    descriptionOf.set(survivorId, notes.length ? notes.join("\n\n") : undefined);
    titleOf.set(survivorId, members.get(survivorId)!.title);
    for (const id of ids) {
      survivorOf.set(id, survivorId);
      if (id !== survivorId) remap.set(id, survivorId);
    }
    combined.push({ title: members.get(survivorId)!.title.trim(), count: ids.length, survivorId, key });
  }

  if (combined.length === 0) return { schedule, combined };

  const activities = { ...schedule.activities };
  for (const day of DAYS) {
    const tasks = schedule.activities[day] ?? [];
    if (!tasks.some((t) => survivorOf.has(t.id))) continue;
    const out: Task[] = [];
    const done = new Set<string>();
    for (const task of tasks) {
      const survivorId = survivorOf.get(task.id);
      if (!survivorId) {
        out.push(task);
        continue;
      }
      if (done.has(survivorId)) continue;
      done.add(survivorId);
      const records = tasks.filter((t) => survivorOf.get(t.id) === survivorId);
      const merged = records.length > 1 ? mergeDay(records, survivorId) : records[0];
      const description = descriptionOf.get(survivorId);
      out.push({ ...merged, id: survivorId, title: titleOf.get(survivorId)!, ...(description ? { description } : {}) });
    }
    activities[day as DayKey] = out;
  }

  return { schedule: remapTaskIds({ ...schedule, activities }, remap), combined };
}

/** The one-time note after combining: "Combined 3 Gym tasks into one". */
/**
 * The combined blocks not yet announced, marking them as announced. A block
 * combining again (a sync bringing its duplicates back) stays quiet; a block
 * combined for the first time, such as a renamed copy, gets its own note.
 */
export function groupsToAnnounce(groups: readonly CombinedGroup[], announced: Set<string>): CombinedGroup[] {
  const fresh: CombinedGroup[] = [];
  for (const g of groups) {
    const id = g.key ?? g.survivorId;
    if (announced.has(id)) continue;
    announced.add(id);
    fresh.push(g);
  }
  return fresh;
}

export function planCombineToast(groups: readonly CombinedGroup[]): string | null {
  if (groups.length === 0) return null;
  if (groups.length === 1) return `Combined ${groups[0].count} ${groups[0].title} tasks into one`;
  return `Combined duplicates in ${groups.length} blocks`;
}

/**
 * Undo one combine, and nothing else.
 *
 * `before` and `after` are the schedules either side of the combine;
 * `current` is the schedule now, which may hold changes that arrived since
 * (a cloud sync, an edit). Only what the combine touched goes back: the
 * combined tasks' records, the links it re-pointed, the set logs and
 * progression it moved. The blocks are remembered as declined
 * (`preferences.combineDeclined`, synced), so no device combines them again.
 */
export function undoCombine(current: Schedule, before: Schedule, after: Schedule): Schedule {
  const idsIn = (s: Schedule) => new Set(DAYS.flatMap((d) => (s.activities[d] ?? []).map((t) => t.id)));
  const afterIds = idsIn(after);
  const losers = DAYS.flatMap((d) => (before.activities[d] ?? []).filter((t) => !afterIds.has(t.id)));
  if (losers.length === 0) return current;
  const keys = new Set(losers.map(groupKey));
  const affected = new Set(DAYS.flatMap((d) => (before.activities[d] ?? []).filter((t) => keys.has(groupKey(t))).map((t) => t.id)));

  const activities = { ...current.activities };
  for (const day of DAYS) {
    const restored = (before.activities[day] ?? []).filter((t) => affected.has(t.id));
    const kept = (current.activities[day] ?? []).filter((t) => !affected.has(t.id));
    if (restored.length || kept.length !== (current.activities[day] ?? []).length) activities[day] = [...kept, ...restored];
  }

  // Entities the combine changed go back to how they were; anything else stays as it is now.
  const changedIn = <T extends { id: string }>(b: T[] | undefined, a: T[] | undefined) => {
    const was = new Map((b ?? []).map((x) => [x.id, x]));
    return new Map((a ?? []).filter((x) => JSON.stringify(was.get(x.id)) !== JSON.stringify(x)).map((x) => [x.id, was.get(x.id)]));
  };
  const restoreLinks = <T extends { id: string }>(cur: T[] | undefined, b: T[] | undefined, a: T[] | undefined) => {
    const changed = changedIn(b, a);
    return (cur ?? []).map((x) => (changed.has(x.id) && changed.get(x.id) ? changed.get(x.id)! : x));
  };
  // Set logs were re-keyed: drop the moved copies, put the originals back.
  const movedLogs = new Set((after.setLogs ?? []).filter((l) => !(before.setLogs ?? []).some((b) => b.id === l.id)).map((l) => l.id));
  const lostLogs = (before.setLogs ?? []).filter((l) => !(after.setLogs ?? []).some((a) => a.id === l.id));
  const setLogs = current.setLogs || lostLogs.length
    ? [...(current.setLogs ?? []).filter((l) => !movedLogs.has(l.id)), ...lostLogs]
    : current.setLogs;

  const prefs = current.preferences ?? {};
  return {
    ...current,
    activities,
    milestones: restoreLinks(current.milestones, before.milestones, after.milestones),
    notes: restoreLinks(current.notes, before.notes, after.notes),
    ...(current.focusLogs ? { focusLogs: restoreLinks(current.focusLogs, before.focusLogs, after.focusLogs) } : {}),
    progressionSteps: restoreLinks(current.progressionSteps, before.progressionSteps, after.progressionSteps),
    ...(setLogs ? { setLogs } : {}),
    preferences: { ...prefs, combineDeclined: [...new Set([...(prefs.combineDeclined ?? []), ...keys])] },
  };
}
