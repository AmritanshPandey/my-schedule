/**
 * The "Repeat every" dropdown: its options and how a choice maps onto a
 * draft's `every`. Shared by the web and iOS Day allocation pages.
 */

import type { RepeatEvery } from "./types";

export interface EveryOption {
  value: string;
  label: string;
}

/** The unit as a dropdown value: "day", "week-2", "month". */
export const everyValue = (e: RepeatEvery): string =>
  e.unit === "month" ? "month" : e.unit === "day" ? (e.interval > 1 ? `day-${e.interval}` : "day") : `week-${e.interval}`;

/** Inverse of `everyValue`. */
export function everyFromValue(value: string): RepeatEvery {
  if (value === "month") return { unit: "month" };
  const [unit, n] = value.split("-");
  const interval = Math.max(1, Number(n) || 1);
  return unit === "day" ? { unit: "day", interval } : { unit: "week", interval };
}

/**
 * Day, Week, 2 / 3 / 4 weeks, Month. A loaded task whose interval isn't one
 * of those (every 2 days, every 6 weeks) gets its own option so it shows
 * truthfully instead of silently changing.
 */
export function everyOptions(current: RepeatEvery): EveryOption[] {
  const options: EveryOption[] = [
    { value: "day", label: "Day" },
    { value: "week-1", label: "Week" },
    { value: "week-2", label: "2 weeks" },
    { value: "week-3", label: "3 weeks" },
    { value: "week-4", label: "4 weeks" },
    { value: "month", label: "Month" },
  ];
  const value = everyValue(current);
  if (options.some((o) => o.value === value) || current.unit === "month") return options;
  if (current.unit === "day") options.splice(1, 0, { value, label: `${current.interval} days` });
  else options.splice(options.findIndex((o) => o.value === "month"), 0, { value, label: `${current.interval} weeks` });
  return options;
}

/** "Day 31 of the month", from the start date. */
export const monthDayLabel = (dateISO: string): string => `Day ${Number(dateISO.slice(8, 10))} of the month`;
