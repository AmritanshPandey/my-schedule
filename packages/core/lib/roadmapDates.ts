import type { Milestone } from "./scheduleTypes";
import { localISODate, todayISO } from "./dateUtils";

export type DurationType = "days" | "weeks" | "months";

const DEFAULT_DURATION_DAYS = 7;

function parseISODate(value: string): Date {
  return new Date(`${value}T00:00:00`);
}

function addDaysToISO(value: string, days: number): string {
  const date = parseISODate(value);
  date.setDate(date.getDate() + days);
  return localISODate(date);
}

function normalizeDurationDays(value: unknown): number {
  const days = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : DEFAULT_DURATION_DAYS;
  return Math.max(1, days);
}

export function normalizeDurationToDays(value: number, type: DurationType): number {
  const safeValue = Number.isFinite(value) ? Math.max(1, Math.round(value)) : 1;
  if (type === "weeks") return safeValue * 7;
  if (type === "months") return safeValue * 30;
  return safeValue;
}

export function calculateMilestoneEndDate(startDate: string, durationDays: number): string {
  return addDaysToISO(startDate, Math.max(1, Math.round(durationDays)) - 1);
}

export function calculateNextMilestoneStart(previousEndDate: string): string {
  return addDaysToISO(previousEndDate, 1);
}

export function resolveMilestoneStatus(
  milestone: Pick<Milestone, "status" | "plannedEndDate" | "startDate" | "actualCompletedDate">,
  today = todayISO()
): Milestone["status"] {
  if (milestone.status === "completed" || milestone.actualCompletedDate) return "completed";
  if (today > milestone.plannedEndDate) return "delayed";
  if (today >= milestone.startDate) return "active";
  return "upcoming";
}

/**
 * Lays a NEW roadmap back-to-back from one start date. Only for plans being
 * built (templates, the assistant): on a saved plan it would close the gaps the
 * user left and move their dates. Use `shiftMilestones`, `cascadeMilestoneDates`
 * or `moveMilestone` there.
 */
export function recalculateRoadmapTimeline(
  milestones: Milestone[],
  roadmapStartDate?: string
): Milestone[] {
  const sorted = [...milestones].sort((a, b) => a.sortOrder - b.sortOrder);
  let cursor = roadmapStartDate || sorted[0]?.startDate || todayISO();

  return sorted.map((milestone, index) => {
    const laid = withDerivedDates({ ...milestone, startDate: cursor, sortOrder: index });
    cursor = calculateNextMilestoneStart(laid.plannedEndDate);
    return laid;
  });
}

/** Whole days from one date to another; negative when `to` is earlier. */
export function daysBetweenISO(from: string, to: string): number {
  return Math.round((parseISODate(to).getTime() - parseISODate(from).getTime()) / 86_400_000);
}

/** Moves every dated milestone by the same number of days, so lengths and gaps stay. */
export function shiftMilestones(milestones: Milestone[], days: number): Milestone[] {
  if (days === 0) return milestones;
  const updatedAt = new Date().toISOString();
  return milestones.map((milestone) =>
    isValidISODate(milestone.startDate)
      ? withDerivedDates({ ...milestone, startDate: addDaysToISO(milestone.startDate, days), updatedAt })
      : milestone
  );
}

/**
 * Swap a milestone with its neighbor one position earlier/later. The two trade
 * places inside the dates they already cover, with the same gap between them,
 * so no other milestone moves. If the new order is the one their dates are in
 * already, the dates stay too.
 *
 * A no-op move (already at that end, or an id that isn't found) changes no date.
 */
export function moveMilestone(
  milestones: Milestone[],
  milestoneId: string,
  direction: "up" | "down",
  roadmapStartDate?: string
): Milestone[] {
  const ordered = normalizeMilestoneTimeline(milestones, roadmapStartDate);
  const index = ordered.findIndex((m) => m.id === milestoneId);
  const firstIndex = direction === "up" ? index - 1 : index;
  if (index === -1 || firstIndex < 0 || firstIndex + 1 >= ordered.length) return ordered;

  const first = ordered[firstIndex];
  const second = ordered[firstIndex + 1];
  const updatedAt = new Date().toISOString();
  let secondStart = second.startDate;
  let firstStart = first.startDate;
  if (second.startDate >= first.startDate) {
    secondStart = first.startDate;
    firstStart = addDaysToISO(
      calculateMilestoneEndDate(secondStart, second.plannedDurationDays),
      daysBetweenISO(first.plannedEndDate, second.startDate)
    );
  }
  const result = [...ordered];
  result[firstIndex] = withDerivedDates({ ...second, startDate: secondStart, sortOrder: firstIndex, updatedAt });
  result[firstIndex + 1] = withDerivedDates({ ...first, startDate: firstStart, sortOrder: firstIndex + 1, updatedAt });
  return result;
}

export function isValidISODate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/** A milestone with its end date, status and legacy mirror fields worked out from its start and length. */
function withDerivedDates(milestone: Milestone): Milestone {
  const { startDate } = milestone;
  const plannedDurationDays = normalizeDurationDays(milestone.plannedDurationDays ?? milestone.estimatedDays);
  const plannedEndDate = calculateMilestoneEndDate(startDate, plannedDurationDays);
  const actualCompletedDate = milestone.actualCompletedDate ?? milestone.completedDate;
  const status = resolveMilestoneStatus({
    status: actualCompletedDate ? "completed" : milestone.status,
    startDate,
    plannedEndDate,
    actualCompletedDate,
  });
  return {
    ...milestone,
    plannedDurationDays,
    plannedEndDate,
    actualCompletedDate,
    status,
    updatedAt: milestone.updatedAt ?? new Date().toISOString(),
    // Legacy fields remain populated so older UI/sync snapshots continue to read safely.
    targetDate: plannedEndDate,
    estimatedDays: plannedDurationDays,
    completionStatus: status === "completed" ? "completed" : "pending",
    completedDate: actualCompletedDate,
  };
}

/**
 * Per-milestone normalization that PRESERVES each milestone's stored start date
 * (so user-edited dates survive load + structural ops), deriving a start only
 * when one is missing/invalid — sequentially after the previous milestone, or
 * the roadmap start for the first. Always recomputes the derived end date,
 * status, sortOrder, and legacy mirror fields. Unlike `recalculateRoadmapTimeline`
 * it never re-lays the timeline from a single anchor, so gaps the user created
 * are kept.
 */
export function normalizeMilestoneTimeline(
  milestones: Milestone[],
  roadmapStartDate?: string
): Milestone[] {
  const sorted = [...milestones].sort((a, b) => a.sortOrder - b.sortOrder);
  let prevEnd: string | null = null;

  return sorted.map((milestone, index) => {
    const startDate = isValidISODate(milestone.startDate)
      ? milestone.startDate
      : prevEnd
        ? calculateNextMilestoneStart(prevEnd)
        : roadmapStartDate || todayISO();
    const normalized = withDerivedDates({ ...milestone, startDate, sortOrder: index });
    prevEnd = normalized.plannedEndDate;
    return normalized;
  });
}

/**
 * Apply `updates` to one milestone and move every later one by as many days as
 * its end moved, so the gaps the user left between them stay. An edit that
 * doesn't move its end (a new title, a target) moves nothing. Milestones BEFORE
 * the edited one always keep their dates.
 */
export function cascadeMilestoneDates(
  milestones: Milestone[],
  editedId: string,
  updates: Partial<Milestone>
): Milestone[] {
  const ordered = normalizeMilestoneTimeline(milestones);
  const index = ordered.findIndex((m) => m.id === editedId);
  if (index === -1) return ordered;

  const before = ordered[index];
  const edited = withDerivedDates({
    ...before,
    ...updates,
    startDate: isValidISODate(updates.startDate) ? updates.startDate : before.startDate,
    sortOrder: index,
    updatedAt: new Date().toISOString(),
  });
  return [
    ...ordered.slice(0, index),
    edited,
    ...shiftMilestones(ordered.slice(index + 1), daysBetweenISO(before.plannedEndDate, edited.plannedEndDate)),
  ];
}

/**
 * When a plan really ends, given its roadmap.
 *
 * A plan's stored `endDate` is what the user typed when they created it;
 * milestones are what they have actually laid out since, and those routinely
 * run past it. Nothing reconciled the two in either direction, yet the plan
 * header and the roadmap heatmap had each grown their own inline version of
 * this — so a plan could show one end date and score its consistency against
 * another.
 *
 * Returns the later of the plan's own end and its LATEST milestone end, not the
 * last one by `sortOrder`. The plan's tasks run to its own end, so milestones
 * that finish earlier don't end it.
 *
 * `normalizeMilestoneTimeline` preserves user-set start dates and the gaps
 * between them, so the final milestone in order is not reliably the
 * latest-ending one — which is exactly what both inline versions assumed.
 *
 * `plan.endDate` is never written from this, so moving milestones doesn't move
 * any task. Task windows use the stored end (planTaskWindow.ts). When that moves
 * later, the tasks that stopped on the old one follow it; `activeUntil` can't say
 * whether the plan or the user chose a date, so any other end is the user's.
 */
export function planEffectiveEndDate(
  plan: { endDate?: string },
  milestones: Milestone[],
): string | undefined {
  let latest = plan.endDate || undefined;
  for (const milestone of milestones) {
    const end = milestone.plannedEndDate;
    if (typeof end !== "string" || !end) continue;
    if (latest === undefined || end > latest) latest = end;
  }
  return latest;
}
