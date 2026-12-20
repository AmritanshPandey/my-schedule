/** The dates a plan is saved with. Every form that makes or edits one checks them here. */
import { isValidISODate } from "./roadmapDates";

export const PLAN_END_HINT = "Ongoing work belongs in a routine.";

/** Whether this is a date on the calendar: "2026-02-30" and "ongoing" aren't. */
export function isCalendarDate(value: unknown): value is string {
  if (!isValidISODate(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Why a plan can't be saved with these dates, or null when it can. A start is optional. */
export function planEndDateError(startDate: string | undefined, endDate: string | undefined): string | null {
  if (!isCalendarDate(endDate)) return "Add an end date to save this plan.";
  if (isCalendarDate(startDate) && endDate < startDate) return "The end date can't be before the start date.";
  return null;
}

/** The start chosen, else the default one, unless that falls after the plan's end. */
export function planStartOr(startDate: string, fallback: string | undefined, endDate: string): string | undefined {
  if (startDate) return startDate;
  return fallback && fallback <= endDate ? fallback : undefined;
}
