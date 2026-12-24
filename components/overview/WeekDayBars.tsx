"use client";

import { IconCheck } from "@tabler/icons-react";
import { weekDayReading, type WeekDayStatus } from "@/lib/overview";

/**
 * The week as seven columns, each filled to how much of that day got done. One
 * colour: height is the reading, and a tick marks a day that got everything. A
 * day with nothing done keeps a rose foot, so it doesn't look like a day off.
 *
 * `roomy` is the phone's This week card: wider columns, and a day with nothing
 * to read yet is a flat mark over its planned count, so it can't pass for a miss.
 */
export default function WeekDayBars({ days, height = 88, roomy = false, onOpenDay }: {
  days: WeekDayStatus[];
  height?: number;
  roomy?: boolean;
  /** Makes each column a button that opens its day. */
  onOpenDay?: (dateISO: string) => void;
}) {
  return (
    <div className="grid grid-cols-7 gap-1" {...(onOpenDay ? {} : { role: "img", "aria-label": days.map(weekDayReading).join(". ") })}>
      {days.map((day, i) => {
        const recorded = !day.isFuture && day.total > 0;
        const allMissed = recorded && day.credit === 0 && day.missed > 0;
        const full = recorded && day.pct >= 100;
        const flat = roomy && !recorded;
        const track = roomy
          ? `max-w-8 rounded-[10px] ${day.isToday ? "bg-neutral-200 dark:bg-white/[0.12]" : "bg-neutral-100 dark:bg-white/[0.08]"}`
          : `max-w-6 rounded-md ${recorded ? "bg-neutral-100 dark:bg-white/[0.08]" : "bg-neutral-100/70 dark:bg-white/[0.03]"}`;
        const column = (
          <>
            <span
              className={`relative flex w-full items-end overflow-hidden ${track}`}
              style={flat ? { height: 6, marginTop: height - 6 } : { height }}
            >
              {recorded && day.pct > 0 && (
                <span className="animate-bar-rise w-full rounded-t-[4px] bg-emerald-600 dark:bg-emerald-500" style={{ height: `${Math.max(day.pct, 5)}%`, animationDelay: `${i * 30}ms` }} />
              )}
              {allMissed && <span className={`${roomy ? "h-1.5" : "h-1"} w-full bg-rose-500`} />}
              {full && <IconCheck size={14} strokeWidth={3} aria-hidden="true" className="absolute inset-x-0 top-1.5 mx-auto text-white dark:text-neutral-950" />}
            </span>
            <span className={`mt-2 text-[12px] leading-4 ${day.isToday ? "font-semibold text-neutral-950 dark:text-white" : "font-medium text-neutral-500 dark:text-neutral-400"}`}>
              {day.label}
            </span>
            <span className={`readout text-[12px] leading-4 ${day.isToday ? "font-semibold text-neutral-950 dark:text-white" : "text-neutral-500 dark:text-neutral-400"}`}>
              {day.total === 0 ? "–" : flat && day.done === 0 ? day.total : `${day.done}/${day.total}`}
            </span>
          </>
        );
        const cell = roomy
          ? `flex min-w-0 flex-col items-center rounded-2xl px-1 pb-2 pt-1.5 ${day.isToday ? "bg-neutral-100 dark:bg-white/[0.07]" : ""}`
          : `flex min-w-0 flex-col items-center rounded-lg py-1.5 ${day.isToday ? "bg-neutral-100/70 dark:bg-white/[0.05]" : ""}`;
        return onOpenDay ? (
          <button key={day.day} type="button" aria-label={weekDayReading(day)} aria-current={day.isToday ? "date" : undefined} onClick={() => onOpenDay(day.dateISO)} className={`${cell} active:bg-neutral-100 dark:active:bg-white/[0.08]`}>
            {column}
          </button>
        ) : (
          <div key={day.day} className={cell}>{column}</div>
        );
      })}
    </div>
  );
}
