"use client";

import { useState } from "react";
import { IconBeach, IconTrash } from "@tabler/icons-react";
import type { Schedule } from "@/lib/useScheduleDB";
import { addVacation, endVacationEarly, removeVacation, vacationOn } from "@/lib/vacation";
import { vacationDaysLabel, vacationRangeLabel } from "@/lib/vacationLabels";
import { addDaysToISO, localISODate } from "@/lib/dateUtils";
import DateInput from "@/components/ui/DateInput";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { haptic } from "@/lib/haptics";

/**
 * Settings → Time off. Book a break by date; while it runs nothing is
 * expected — no misses, no streak breaks, no reminders (lib/vacation.ts).
 * Past breaks aren't listed: they've done their job and stay on file.
 */
export default function TimeOffRows({
  schedule,
  setSchedule,
}: {
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
}) {
  const today = localISODate(new Date());
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addDaysToISO(today, 6));
  const vacations = schedule.preferences?.vacations ?? [];
  const current = vacationOn(vacations, today);
  const upcoming = vacations.filter((v) => v.endISO >= today);
  const valid = !!start && !!end && end >= start;

  return (
    <div>
      {upcoming.map((v) => {
        const running = current?.id === v.id;
        return (
          <div key={v.id} className="flex items-center gap-3 border-b border-neutral-100 px-4 py-3 dark:border-white/[0.05]">
            <IconBeach size={20} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-sky-700 dark:text-sky-300" />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-neutral-800 dark:text-white">{vacationRangeLabel(v)}</p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {running ? "On now" : "Booked"} · {vacationDaysLabel(v)}
              </p>
            </div>
            {running ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => { haptic("light"); setSchedule((prev) => endVacationEarly(prev, v.id, today)); }}
              >
                Back early
              </Button>
            ) : (
              <IconButton
                label={`Cancel break ${vacationRangeLabel(v)}`}
                size="md"
                onClick={() => { haptic("light"); setSchedule((prev) => removeVacation(prev, v.id)); }}
              >
                <IconTrash size={16} strokeWidth={2} />
              </IconButton>
            )}
          </div>
        );
      })}
      <div className="flex flex-col gap-2 px-4 py-3.5 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <DateInput value={start} onChange={setStart} min={today} ariaLabel="Time off from" size="sm" className="min-w-0 flex-1" />
          <span aria-hidden="true" className="text-neutral-400">–</span>
          <DateInput value={end} onChange={setEnd} min={start || today} ariaLabel="Time off until" size="sm" className="min-w-0 flex-1" />
        </div>
        <Button
          variant="primary"
          size="md"
          disabled={!valid}
          className="max-sm:w-full"
          onClick={() => { haptic("medium"); setSchedule((prev) => addVacation(prev, start, end)); }}
        >
          Book
        </Button>
      </div>
      <p className="px-4 pb-3.5 text-[11px] leading-snug text-neutral-500 dark:text-neutral-400">
        No misses, reminders or streak breaks while you&rsquo;re away.
      </p>
    </div>
  );
}
