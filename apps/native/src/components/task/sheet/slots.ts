/** Time-slot text and arithmetic for the sheet's pages. Slots are in display format ("06:30 AM"). */

import { DAYS, dayKeyOfISO, type DayKey } from '@planr/core/lib/scheduleConstants';
import { formatDisplayTime, inputToDisplayTime, minutesToInputTime, parseTimeToMinutes } from '@planr/core/lib/timeUtils';
import type { DraftSlot } from '@planr/core/lib/taskDraft/index';

/** Length in minutes, across midnight when the end is earlier. */
export function slotMinutes(slot: DraftSlot): number | null {
  const a = parseTimeToMinutes(slot.startTime);
  let b = parseTimeToMinutes(slot.endTime);
  if (a === null || b === null) return null;
  if (b <= a) b += 1440;
  return b - a;
}

/** "45m", "1h", "1h 15m". */
export function lengthLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "6:30 AM – 7:15 AM". */
export function slotRange(slot: DraftSlot): string {
  return `${formatDisplayTime(slot.startTime)} – ${formatDisplayTime(slot.endTime)}`;
}

/** A display-format slot starting at `startMinutes`, `minutes` long. */
export function slotFrom(startMinutes: number, minutes: number): DraftSlot {
  return {
    startTime: inputToDisplayTime(minutesToInputTime(((startMinutes % 1440) + 1440) % 1440)),
    endTime: inputToDisplayTime(minutesToInputTime((((startMinutes + minutes) % 1440) + 1440) % 1440)),
  };
}

const addDaysISO = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

/** The first date on or after `fromISO` that falls on one of `days`. */
export function nextDateOn(days: DayKey[], fromISO: string): string {
  if (days.length === 0) return fromISO;
  for (let i = 0; i < 7; i++) {
    const iso = addDaysISO(fromISO, i);
    if (days.includes(dayKeyOfISO(iso))) return iso;
  }
  return fromISO;
}

/** Days in week order. */
export const inWeekOrder = (days: DayKey[]) => DAYS.filter((d) => days.includes(d));
