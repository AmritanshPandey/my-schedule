/** What a draft still lacks before the sheet's primary button can save it. */

import type { TaskDraft } from "./types";

export type Missing = "title" | "schedule" | "plan" | "slots" | "range" | "end";
export type Validation = { ok: true } | { ok: false; missing: Missing };

export function validateDraft(d: TaskDraft): Validation {
  const s = d.schedule;
  if (!d.title.trim()) return { ok: false, missing: "title" };
  // A task or session belongs to a plan; a commitment has none.
  if (d.taskType !== "commitment" && !d.planId) return { ok: false, missing: "plan" };

  if (s.mode === "custom") {
    if (s.groups.length === 0 || s.groups.some((g) => g.days.length === 0)) return { ok: false, missing: "schedule" };
  } else if ((s.mode === "repeat" && s.every.unit === "week" && s.days.length === 0) || (s.mode === "range" && s.every.unit === "week" && s.rangeWeekdaysOn && s.days.length === 0)) {
    return { ok: false, missing: "schedule" };
  }

  const windowStart = s.mode === "custom" ? s.startISO : s.dateISO;
  if ((s.mode === "range" || s.mode === "custom") && windowStart && s.untilISO && s.untilISO < windowStart) {
    return { ok: false, missing: "range" };
  }

  if (s.mode === "repeat" && s.end.kind === "on" && s.end.dateISO < s.dateISO) return { ok: false, missing: "end" };

  const needsSlots = s.mode === "custom" ? s.groups.some((g) => !g.allDay && g.slots.length === 0) : !s.allDay && s.slots.length === 0;
  if (needsSlots) return { ok: false, missing: "slots" };
  return { ok: true };
}
