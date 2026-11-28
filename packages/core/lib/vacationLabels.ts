/**
 * The few words vacation mode shows, shared by web and native so both say the
 * same thing. Short on purpose: a date range and a day count carry it.
 */

import type { VacationRange } from "./scheduleTypes";
import { vacationLength } from "./vacation";

function short(iso: string, withWeekday = false): string {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString(undefined, withWeekday
    ? { weekday: "short", day: "numeric", month: "short" }
    : { day: "numeric", month: "short" });
}

/** "20 Dec – 27 Dec" or "20 Dec" for a single day. */
export function vacationRangeLabel(v: Pick<VacationRange, "startISO" | "endISO">): string {
  return v.startISO === v.endISO ? short(v.startISO) : `${short(v.startISO)} – ${short(v.endISO)}`;
}

/** "8 days" / "1 day". */
export function vacationDaysLabel(v: Pick<VacationRange, "startISO" | "endISO">): string {
  const n = vacationLength(v);
  return `${n} ${n === 1 ? "day" : "days"}`;
}

/** "Off until Sun 27 Dec" — the Today banner's headline. */
export function vacationUntilLabel(v: Pick<VacationRange, "endISO">): string {
  return `Off until ${short(v.endISO, true)}`;
}
