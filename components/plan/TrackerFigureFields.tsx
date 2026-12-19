"use client";

import Input from "@/components/ui/Input";

/** A tracker form's figures, as typed. */
export interface TrackerFigures {
  goalValue: string;
  startingValue: string;
  dailyTarget: string;
}

export const NO_FIGURES: TrackerFigures = { goalValue: "", startingValue: "", dailyTarget: "" };

/**
 * The three figures a tracker form asks for. `goalNote` takes the goal value's
 * place when the tracker can't have one (`doneGoalNote`).
 */
export default function TrackerFigureFields({
  value,
  onChange,
  errors,
  unit,
  goalNote,
}: {
  value: TrackerFigures;
  onChange: (value: TrackerFigures) => void;
  errors: Partial<Record<keyof TrackerFigures, string>>;
  unit: string;
  goalNote: string | null;
}) {
  const inUnit = unit.trim() ? ` (${unit.trim()})` : "";
  const field = (key: keyof TrackerFigures, label: string, placeholder: string) => (
    <Input
      label={`${label}${inUnit}`}
      inputMode="decimal"
      autoComplete="off"
      value={value[key]}
      onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      placeholder={placeholder}
      error={errors[key]}
    />
  );
  return (
    <>
      {goalNote ? (
        <p className="text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">{goalNote}</p>
      ) : (
        field("goalValue", "Goal value", "Optional")
      )}
      {field("startingValue", "Starting value", "Optional, defaults to your first log")}
      {/* A per-day amount, distinct from the goal value: this one resets every
          night. Setting it is what turns the tracker into a daily ring on the
          Tracking page instead of a running value. */}
      {field("dailyTarget", "Daily target", "Optional, resets each day")}
    </>
  );
}
