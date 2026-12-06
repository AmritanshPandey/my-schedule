/** Pure edits of a draft's schedule, shared by the web and iOS Day allocation pages. */

import { DAYS, dayKeyOfISO, type DayKey } from "../scheduleConstants";
import { uid } from "../taskMutations";
import type { DraftSchedule, ScheduleMode } from "./types";

/** A deep copy, so a page can edit freely and the draft only changes on Save. */
export const cloneSchedule = (s: DraftSchedule): DraftSchedule => ({
  ...s,
  days: [...s.days],
  every: { ...s.every },
  end: { ...s.end },
  slots: s.slots.map((x) => ({ ...x })),
  groups: s.groups.map((g) => ({ ...g, days: [...g.days], slots: g.slots.map((x) => ({ ...x })) })),
});

/** Weekdays of a schedule, whatever its mode. */
export const daysOf = (s: DraftSchedule): DayKey[] =>
  s.mode === "custom" ? DAYS.filter((d) => s.groups.some((g) => g.days.includes(d))) : s.days;

/** Switching modes keeps what carries over: the days, the times, and the window's start. */
export function switchMode(s: DraftSchedule, mode: ScheduleMode): DraftSchedule {
  if (mode === s.mode) return s;
  const next = cloneSchedule(s);
  next.mode = mode;
  if (s.mode === "custom") {
    next.days = daysOf(s).length > 0 ? daysOf(s) : [dayKeyOfISO(s.dateISO)];
    next.slots = s.groups[0]?.slots.map((x) => ({ ...x })) ?? [];
    next.allDay = s.groups[0]?.allDay ?? false;
    next.groups = [];
    // Custom's window starts at startISO; the other modes keep it in dateISO.
    if (s.startISO) next.dateISO = s.startISO;
  }
  if (mode === "once") next.days = [dayKeyOfISO(next.dateISO)];
  if (mode === "custom") {
    // Per-weekday groups don't combine with a day or month rule.
    if (next.every.unit !== "week") next.every = { unit: "week", interval: 1 };
    next.groups = [{ id: uid(), days: next.days.length > 0 ? [...next.days] : [dayKeyOfISO(next.dateISO)], allDay: next.allDay, slots: next.slots.map((x) => ({ ...x })) }];
    next.startISO = s.mode === "range" ? s.dateISO : s.startISO;
  }
  return next;
}
