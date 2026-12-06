/** Custom mode: translate between per-weekday times and shared-time groups. */

import { DAYS, type DayKey } from "../scheduleConstants";
import type { TaskSlot } from "../scheduleTypes";
import type { DayGroup, DraftSlot } from "./types";

type PerDay = Partial<Record<DayKey, { slots: DraftSlot[]; allDay: boolean }>>;

/** Weekdays with identical slots and all-day merge into one group, ordered Mon to Sun. */
export function groupsFromPerDay(perDay: PerDay): DayGroup[] {
  const byKey = new Map<string, DayGroup>();
  for (const day of DAYS) {
    const entry = perDay[day];
    if (!entry) continue;
    const key = JSON.stringify([entry.allDay, entry.slots.map((s) => [s.startTime, s.endTime])]);
    const existing = byKey.get(key);
    if (existing) existing.days.push(day);
    else byKey.set(key, { id: `group-${day}`, days: [day], allDay: entry.allDay, slots: entry.slots.map((s) => ({ ...s })) });
  }
  return [...byKey.values()];
}

/**
 * The reverse. An all-day group keeps its slots as given; the caller swaps in
 * the day window when saving, since only it knows the configured day bounds.
 */
export function perDayFromGroups(groups: DayGroup[]): {
  days: DayKey[];
  perDaySlots: Partial<Record<DayKey, TaskSlot[]>>;
  perDayAllDay: Partial<Record<DayKey, boolean>>;
} {
  const perDaySlots: Partial<Record<DayKey, TaskSlot[]>> = {};
  const perDayAllDay: Partial<Record<DayKey, boolean>> = {};
  for (const group of groups) {
    for (const day of group.days) {
      perDaySlots[day] = group.slots.map((s) => ({ ...s }));
      perDayAllDay[day] = group.allDay;
    }
  }
  return { days: DAYS.filter((d) => perDaySlots[d] !== undefined), perDaySlots, perDayAllDay };
}
