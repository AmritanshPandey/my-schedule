"use client";

import { useId } from "react";
import DateInput from "@/components/ui/DateInput";
import { ChipRow, ChoiceChip, FieldError } from "@/components/ui/FormChips";
import { FORM_LABEL } from "@/components/ui/Input";
import type { AccentColor } from "@/lib/colorSystem";
import { daysBetween, todayISO } from "@/lib/dateUtils";
import { PLAN_END_HINT } from "@/lib/planDates";
import { typography } from "@/components/ui/Typography";

export const PLAN_TITLE_MAX = 40;

export const PLAN_DURATION_PRESETS: { label: string; days: number }[] = [
  { label: "15 days", days: 15 },
  { label: "30 days", days: 30 },
  { label: "60 days", days: 60 },
  { label: "90 days", days: 90 },
];

export const PLAN_COLOR_SWATCHES: { color: AccentColor; bg: string }[] = [
  { color: "red",     bg: "bg-red-500" },
  { color: "orange",  bg: "bg-orange-500" },
  { color: "amber",   bg: "bg-amber-500" },
  { color: "yellow",  bg: "bg-yellow-500" },
  { color: "lime",    bg: "bg-lime-500" },
  { color: "green",   bg: "bg-green-500" },
  { color: "emerald", bg: "bg-emerald-500" },
  { color: "teal",    bg: "bg-teal-500" },
  { color: "cyan",    bg: "bg-cyan-500" },
  { color: "sky",     bg: "bg-sky-500" },
  { color: "blue",    bg: "bg-blue-500" },
  { color: "indigo",  bg: "bg-indigo-500" },
  { color: "violet",  bg: "bg-violet-500" },
  { color: "purple",  bg: "bg-purple-500" },
  { color: "fuchsia", bg: "bg-fuchsia-500" },
  { color: "pink",    bg: "bg-pink-500" },
  { color: "rose",    bg: "bg-rose-500" },
];

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dy = String(d.getDate()).padStart(2, "0");
  return `${y}-${mo}-${dy}`;
}

export function iconPickerClass(selected: boolean): string {
  return `flex flex-col items-center justify-center gap-1 rounded-2xl py-3 transition-all duration-150 ${
    selected
      ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
      : "bg-neutral-100 text-neutral-500 hover:bg-neutral-200 dark:bg-white/[0.06] dark:text-neutral-400 dark:hover:bg-white/[0.1]"
  }`;
}

export function PlanColorPicker({
  value,
  onChange,
}: {
  value: AccentColor;
  onChange: (color: AccentColor) => void;
}) {
  return (
    <div>
      <p className={`mb-2 ${typography.eyebrow}`}>Color</p>
      <div className="flex flex-wrap gap-1">
        {PLAN_COLOR_SWATCHES.map(({ color, bg }) => {
          const sel = value === color;
          return (
            // A 44px target around the 32px swatch.
            <button
              key={color}
              type="button"
              aria-label={color}
              aria-pressed={sel}
              onClick={() => onChange(color)}
              className="group flex h-11 w-11 items-center justify-center rounded-full"
            >
              <span
                className={`h-8 w-8 rounded-full ${bg} transition-transform duration-150 ${
                  sel
                    ? "ring-2 ring-offset-2 ring-neutral-900 ring-offset-white dark:ring-white dark:ring-offset-neutral-900"
                    : "group-hover:scale-110"
                }`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A plan's dates: start, the required end, and quick durations. `error` is why
 * the end date stops a save (`planEndDateError`), shown once one was tried.
 */
export function PlanDateFields({
  startDate,
  endDate,
  onChange,
  error,
  presets = PLAN_DURATION_PRESETS,
}: {
  startDate: string;
  endDate: string;
  onChange: (startDate: string, endDate: string) => void;
  error: string | null;
  presets?: { label: string; days: number }[];
}) {
  const id = useId();
  const today = todayISO();
  const duration = daysBetween(startDate, endDate);
  return (
    <div className="space-y-5">
      <div>
        <div className="grid grid-cols-2 items-start gap-3">
          <div>
            <label htmlFor={`${id}-start`} className={FORM_LABEL}>Start date</label>
            <DateInput id={`${id}-start`} ariaLabel="Start date" value={startDate} onChange={(v) => onChange(v, endDate)} />
          </div>
          <div>
            <label htmlFor={`${id}-end`} className={FORM_LABEL}>
              End date{duration && duration > 0 ? <span className="ml-1 font-normal normal-case">({duration} days)</span> : null}
            </label>
            <DateInput
              id={`${id}-end`}
              ariaLabel="End date"
              value={endDate}
              onChange={(v) => onChange(startDate, v)}
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
            />
            {error && <FieldError id={`${id}-error`}>{error}</FieldError>}
          </div>
        </div>
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
          {PLAN_END_HINT}
        </p>
      </div>

      <ChipRow label="Quick duration">
        {presets.map(({ label, days }) => (
          <ChoiceChip
            key={label}
            active={startDate === today && endDate === addDaysISO(days)}
            label={label}
            onClick={() => onChange(today, addDaysISO(days))}
          />
        ))}
      </ChipRow>
    </div>
  );
}
