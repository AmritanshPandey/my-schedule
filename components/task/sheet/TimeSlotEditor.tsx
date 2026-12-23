"use client";

import { useId, useState } from "react";
import { IconClock } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import TimeInput from "@/components/ui/TimeInput";
import { ChipRow, ChoiceChip } from "@/components/ui/FormChips";
import { FORM_INPUT_CLASS } from "@/components/ui/Input";
import { displayToInputTime, formatDisplayTime, minutesToInputTime, parseTimeToMinutes } from "@/lib/timeUtils";
import type { DraftSlot } from "@/lib/taskDraft";
import { lengthLabel, slotFrom, slotMinutes, slotRange } from "./slots";

const DURATIONS = [15, 30, 45, 60] as const;

/** Free windows on the day a slot is for, sized to a length (findAvailableSlots + suggestSlots). */
export type FreeSlotsFor = (minutes: number) => { startMinutes: number; endMinutes: number }[];

interface TimeSlotEditorProps {
  /** Editing an existing slot; absent for a new one. */
  initial?: DraftSlot;
  /** A length set by the category's fields (detailsDurationMinutes). */
  defaultMinutes?: number;
  /** "Free today" / "Free Tuesday". */
  freeLabel: string;
  freeSlots?: FreeSlotsFor;
  onCancel?: () => void;
  onSave: (slot: DraftSlot) => void;
  /** Applies every change at once, with no title, preview or buttons: the When row shows the time itself. */
  live?: boolean;
}

/** The inline "New time slot" panel: a length, a start, a preview, Cancel / Save. */
export default function TimeSlotEditor({ initial, defaultMinutes, freeLabel, freeSlots, onCancel, onSave, live }: TimeSlotEditorProps) {
  const customId = useId();
  const initialMinutes = (initial && slotMinutes(initial)) || defaultMinutes || 30;
  const [minutes, setMinutes] = useState(initialMinutes);
  const [custom, setCustom] = useState(!DURATIONS.includes(initialMinutes as (typeof DURATIONS)[number]));
  const [start, setStart] = useState(initial ? displayToInputTime(initial.startTime) : "");

  const slotOf = (startValue: string, length: number) => {
    const at = parseTimeToMinutes(startValue);
    return at !== null && length > 0 ? slotFrom(at, length) : null;
  };
  const preview = slotOf(start, minutes);
  function change(nextStart: string, nextMinutes: number) {
    setStart(nextStart);
    setMinutes(nextMinutes);
    const slot = live ? slotOf(nextStart, nextMinutes) : null;
    if (slot) onSave(slot);
  }
  const free = freeSlots?.(minutes) ?? [];

  return (
    <section aria-label={initial ? "Edit time slot" : "New time slot"} className={live ? "space-y-4" : "space-y-4 border-t border-dashed border-neutral-300 pt-4 dark:border-white/15"}>
      {!live && <p className="text-[15px] font-semibold text-neutral-900 dark:text-white">{initial ? "Edit time slot" : "New time slot"}</p>}

      <ChipRow label="Duration">
        {DURATIONS.map((m) => (
          <ChoiceChip
            key={m}
            active={!custom && minutes === m}
            label={m === 60 ? "1h" : `${m}m`}
            onClick={() => { setCustom(false); change(start, m); }}
          />
        ))}
        <ChoiceChip active={custom} label="Custom" onClick={() => setCustom(true)} />
      </ChipRow>
      {custom && (
        <div className="flex items-center gap-2">
          <label htmlFor={customId} className="text-[13px] font-semibold text-neutral-600 dark:text-neutral-400">Minutes</label>
          <input
            id={customId}
            type="number"
            inputMode="numeric"
            min={5}
            max={1440}
            step={5}
            value={minutes || ""}
            onChange={(e) => change(start, Math.max(0, Math.min(1440, Math.round(Number(e.target.value) || 0))))}
            className={`${FORM_INPUT_CLASS} !w-28`}
          />
        </div>
      )}

      {free.length > 0 && (
        <ChipRow label={freeLabel}>
          {free.map((g) => {
            const value = minutesToInputTime(g.startMinutes);
            const label = `${formatDisplayTime(value)} – ${formatDisplayTime(minutesToInputTime(g.endMinutes % 1440))}`;
            return <ChoiceChip key={g.startMinutes} active={start === value} label={label} onClick={() => change(value, minutes)} />;
          })}
        </ChipRow>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-[15px] font-semibold text-neutral-900 dark:text-white">Start at</p>
        <div className="w-48 shrink-0"><TimeInput value={start} onChange={(v) => change(v, minutes)} ariaLabel="Start at" /></div>
      </div>

      {preview && !live && (
        <p aria-live="polite" className="flex h-11 items-center gap-2.5 rounded-full border border-neutral-200 px-4 text-[14px] font-semibold tabular-nums text-neutral-800 dark:border-white/10 dark:text-neutral-100">
          <IconClock size={18} strokeWidth={2} aria-hidden="true" />
          {slotRange(preview)}
          <span className="font-medium text-neutral-600 dark:text-neutral-400">({lengthLabel(minutes)})</span>
        </p>
      )}

      {!live && (
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" onClick={onCancel}>Cancel</Button>
          <Button onClick={() => preview && onSave(preview)} disabled={!preview}>Save</Button>
        </div>
      )}
    </section>
  );
}
