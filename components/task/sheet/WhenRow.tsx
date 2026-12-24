"use client";

import { useEffect, useId, useState } from "react";
import { IconChevronDown, IconClock, IconRepeat } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import DateInput from "@/components/ui/DateInput";
import { ChoiceChip, choiceChipClass } from "@/components/ui/FormChips";
import { haptic } from "@/lib/haptics";
import { DAY_FULL_LABELS, dayKeyOfISO } from "@/lib/scheduleConstants";
import {
  applyRepeat,
  dayChoice,
  dayLabel,
  pickDay,
  repeatEndNote,
  repeatOptions,
  repeatValue,
  showsDayChoice,
  timeLabel,
  whenHeading,
  type DraftSchedule,
  type RepeatValue,
} from "@/lib/taskDraft";
import type { DayAllocationEnv } from "./DayAllocationPage";
import { PageLabel } from "./SheetPager";
import TimeSlotEditor from "./TimeSlotEditor";
import { nextDateOn } from "./slots";

interface WhenRowProps {
  schedule: DraftSchedule;
  env: DayAllocationEnv;
  /** What the title was read as. When it changes, the time panel closes: it would show the old time. */
  typed?: string;
  onChange: (next: DraftSchedule) => void;
  /** The full schedule page: several times a day, an end, a date range, different times per day. */
  onOpenSchedule: () => void;
}

const tomorrowOf = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};

/** When a task happens: the day, the time and how it repeats, each one tap. */
export default function WhenRow({ schedule: s, env, typed, onChange, onOpenSchedule }: WhenRowProps) {
  const labelId = useId();
  const panelId = useId();
  const [timeOpen, setTimeOpen] = useState(false);
  useEffect(() => setTimeOpen(false), [typed, s.mode]);

  const choice = dayChoice(s, env.todayISO);
  // More than one time, or times that differ by day, need the full page.
  const manyTimes = s.mode === "custom" || s.slots.length > 1;
  const timed = !s.allDay && s.slots.length > 0;
  const slotDate = s.mode === "repeat" && s.every.unit === "week" ? nextDateOn(s.days, s.dateISO > env.todayISO ? s.dateISO : env.todayISO) : s.dateISO;
  const end = repeatEndNote(s);
  const options = repeatOptions(s);
  const repeat = repeatValue(s);

  const setDay = (iso: string) => { haptic("light"); onChange(pickDay(s, iso)); };
  function setRepeat(value: RepeatValue) {
    if (value === "custom") return onOpenSchedule();
    haptic("light");
    onChange(applyRepeat(s, value, env.todayISO));
  }

  return (
    <div role="group" aria-labelledby={labelId}>
      <PageLabel id={labelId}>{showsDayChoice(s, env.todayISO) ? whenHeading(s) : "When"}</PageLabel>
      {showsDayChoice(s, env.todayISO) && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          <ChoiceChip active={choice === "today"} label="Today" onClick={() => setDay(env.todayISO)} />
          <ChoiceChip active={choice === "tomorrow"} label="Tomorrow" onClick={() => setDay(tomorrowOf(env.todayISO))} />
          <DateInput
            value={s.dateISO}
            onChange={(v) => v && setDay(v)}
            ariaLabel="Pick a day"
            chip={{ active: choice === "other", label: choice === "other" ? dayLabel(s.dateISO, env.todayISO) : "Pick a day" }}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => (manyTimes ? onOpenSchedule() : setTimeOpen((v) => !v))}
          aria-expanded={manyTimes ? undefined : timeOpen}
          aria-controls={timeOpen ? panelId : undefined}
          aria-label={`Time, ${timeLabel(s)}`}
          className={`gap-1.5 ${choiceChipClass(false)}`}
        >
          <IconClock size={16} strokeWidth={2} aria-hidden="true" />
          {timeLabel(s)}
          <IconChevronDown size={16} strokeWidth={2} aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${timeOpen ? "rotate-180" : ""}`} />
        </button>
        {/* The system's own menu, unseen, over a chip as wide as what it says, its border included. */}
        <div className={`relative max-w-full gap-1.5 focus-within:ring-2 focus-within:ring-[#008236] dark:focus-within:ring-[#2FD46E] ${choiceChipClass(false)}`}>
          <IconRepeat size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          <span aria-hidden="true" className="min-w-0 truncate">{options.find((o) => o.value === repeat)?.label}</span>
          <IconChevronDown size={16} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          <select aria-label="Repeats" value={repeat} onChange={(e) => setRepeat(e.target.value as RepeatValue)} className="absolute -inset-px h-[calc(100%+2px)] w-[calc(100%+2px)] cursor-pointer appearance-none text-[16px] opacity-0">
            {options.map((o) => (
              <option key={o.value} value={o.value} className="bg-white text-neutral-900 dark:bg-neutral-900 dark:text-white">{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      {timeOpen && !manyTimes && (
        <div id={panelId} className="mt-4 space-y-4">
          <TimeSlotEditor
            live
            initial={timed ? s.slots[0] : undefined}
            defaultMinutes={env.defaultMinutes}
            freeLabel={slotDate === env.todayISO ? "Free today" : `Free ${DAY_FULL_LABELS[dayKeyOfISO(slotDate)]}`}
            freeSlots={env.freeSlotsOn(slotDate)}
            onSave={(slot) => onChange({ ...s, slots: [slot], allDay: false, touched: true })}
          />
          {timed && (
            <Button
              variant="secondary"
              fullWidth
              onClick={() => { haptic("light"); setTimeOpen(false); onChange({ ...s, slots: [], allDay: true, touched: true }); }}
            >
              Set to any time
            </Button>
          )}
        </div>
      )}

      {end && <p className="mt-2 text-[14px] text-neutral-600 dark:text-neutral-400">{end}</p>}
    </div>
  );
}
