/**
 * Undo for a change PlanR applied on request: Today's suggestion, a drafted
 * week. Pure and React-free.
 */

import { DAYS } from "./scheduleConstants";
import type { Plan, Schedule } from "./scheduleTypes";

/**
 * Take back one change: everything that went from `before` to `after` goes
 * back, and anything edited since, elsewhere, stays.
 */
export function revertChange(current: Schedule, before: Schedule, after: Schedule): Schedule {
  const activities = { ...current.activities };
  for (const day of DAYS) {
    const [was, then] = [before.activities[day] ?? [], after.activities[day] ?? []];
    if (was === then) continue;
    const now = new Map((current.activities[day] ?? []).map((t) => [t.id, t]));
    const wasIds = new Set(was.map((t) => t.id));
    const thenById = new Map(then.map((t) => [t.id, t]));
    activities[day] = [
      ...was.flatMap((t) => {
        if (thenById.get(t.id) !== t) return [t]; // what the change touched or took away
        const kept = now.get(t.id);
        return kept ? [kept] : []; // deleted since
      }),
      ...[...now.values()].filter((t) => !wasIds.has(t.id) && !thenById.has(t.id)),
    ];
  }
  const plansBefore = new Map(before.plans.map((p) => [p.id, p]));
  const withStatus = ({ status: _s, ...plan }: Plan, status: Plan["status"]): Plan => (status ? { ...plan, status } : plan);
  const touched = new Set(after.plans.filter((p) => plansBefore.get(p.id) !== p).map((p) => p.id));
  const undo = (list: "acknowledgedAttention" | "acknowledgedMisses") => {
    const had = before.preferences?.[list];
    const added = new Set((after.preferences?.[list] ?? []).filter((k) => !had?.includes(k)));
    const left = (current.preferences?.[list] ?? []).filter((k) => !added.has(k));
    return left.length || had ? left : undefined;
  };
  const preferences = { ...current.preferences };
  for (const list of ["acknowledgedAttention", "acknowledgedMisses"] as const) {
    const left = undo(list);
    if (left) preferences[list] = left;
    else delete preferences[list];
  }
  return {
    ...current,
    activities,
    plans: touched.size ? current.plans.map((p) => (touched.has(p.id) ? withStatus(p, plansBefore.get(p.id)?.status) : p)) : current.plans,
    ...(current.preferences && (before.preferences || Object.keys(preferences).length) ? { preferences } : { preferences: before.preferences }),
  };
}
