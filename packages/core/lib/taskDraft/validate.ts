/** What a draft still lacks before the sheet's primary button can save it. */

import type { TaskDraft } from "./types";

export type Missing = "title" | "schedule" | "slots" | "time" | "range" | "end";
export type Validation = { ok: true } | { ok: false; missing: Missing };

/** `loaded` is the draft as an edit opened it. */
export function validateDraft(d: TaskDraft, loaded?: TaskDraft): Validation {
  const s = d.schedule;
  if (!d.title.trim()) return { ok: false, missing: "title" };
  // No plan is fine: a task can stand on its own, and a block never has one.

  if (s.mode === "custom") {
    if (s.groups.length === 0 || s.groups.some((g) => g.days.length === 0)) return { ok: false, missing: "schedule" };
  } else if ((s.mode === "repeat" && s.every.unit === "week" && s.days.length === 0) || (s.mode === "range" && s.every.unit === "week" && s.rangeWeekdaysOn && s.days.length === 0)) {
    return { ok: false, missing: "schedule" };
  }

  const windowStart = s.mode === "custom" ? s.startISO : s.dateISO;
  if ((s.mode === "range" || s.mode === "custom") && windowStart && s.untilISO && s.untilISO < windowStart) {
    return { ok: false, missing: "range" };
  }

  if (s.mode === "repeat" && s.end.kind === "on" && s.end.dateISO && s.end.dateISO < s.dateISO) return { ok: false, missing: "end" };

  const needsSlots = s.mode === "custom" ? s.groups.some((g) => !g.allDay && g.slots.length === 0) : !s.allDay && s.slots.length === 0;
  if (needsSlots) return { ok: false, missing: "slots" };
  // Held time with no time holds nothing. A block already saved as all day may stay so.
  if (holdsAllDay(d) && !(loaded && holdsAllDay(loaded))) return { ok: false, missing: "time" };
  return { ok: true };
}

const holdsAllDay = ({ taskType, schedule: s }: TaskDraft) =>
  taskType === "commitment" && (s.mode === "custom" ? s.groups.some((g) => g.allDay) : s.allDay);
