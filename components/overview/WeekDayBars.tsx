"use client";

import { barScale, dayParts, weekOutcomes, type WeekOutcome } from "@/lib/chartReading";
import type { WeekDayStatus } from "@/lib/overview";

/** What one day of the week says out loud. */
function dayReading(day: WeekDayStatus): string {
  return `${day.label}: ${day.done} of ${day.total} done${day.partial ? `, ${day.partial} partly done` : ""}${day.missed ? `, ${day.missed} missed` : ""}`;
}

/** One colour per outcome, wherever a week is split by them. */
export const OUTCOME_FILL: Record<WeekOutcome["key"], string> = {
  done: "bg-emerald-600 dark:bg-emerald-500",
  partial: "bg-amber-500 dark:bg-amber-400",
  missed: "bg-rose-600 dark:bg-rose-400",
  unmarked: "bg-neutral-400 dark:bg-neutral-500",
  left: "bg-neutral-200 dark:bg-white/[0.16]",
};

/** The cells' own padding above the plot, which the scale has to clear too. */
const PAD = 6;

/**
 * The week as seven columns, each as tall as its day was full and stacked by how
 * its tasks turned out, done at the foot. Every day prints its count and every
 * outcome is counted in the key, so colour is never the only reading.
 */
export default function WeekDayBars({ days, height = 96, onOpenDay }: {
  days: WeekDayStatus[];
  height?: number;
  /** Makes each column a button that opens its day. */
  onOpenDay?: (dateISO: string) => void;
}) {
  const scale = barScale(Math.max(0, ...days.map((day) => day.total)));
  const top = scale[2];
  return (
    <div>
      <div className="relative pl-6">
        {scale.map((value) => (
          <span key={value} aria-hidden="true" className="pointer-events-none absolute inset-x-0 flex -translate-y-1/2 items-center" style={{ top: PAD + height * (1 - value / top) }}>
            <span className="readout w-6 shrink-0 text-[12px] leading-4 text-neutral-500 dark:text-neutral-400">{value}</span>
            <span className={`flex-1 border-t ${value === 0 ? "border-neutral-300 dark:border-white/20" : "border-dashed border-neutral-200 dark:border-white/[0.12]"}`} />
          </span>
        ))}
        <div className="relative grid grid-cols-7 gap-1" {...(onOpenDay ? {} : { role: "img", "aria-label": days.map(dayReading).join(". ") })}>
          {days.map((day, i) => {
            const parts = dayParts(day);
            const open = day.isToday || day.isFuture;
            const stack: Array<[WeekOutcome["key"], number]> = [
              ["done", parts.done], ["partial", parts.partial], ["missed", parts.missed], [open ? "left" : "unmarked", parts.left],
            ];
            const caption = day.isToday ? "font-semibold text-neutral-950 dark:text-white" : "font-medium text-neutral-500 dark:text-neutral-400";
            const column = (
              <>
                <span className="flex w-full max-w-6 items-end" style={{ height }}>
                  {day.total > 0 && (
                    <span className="animate-bar-rise flex w-full flex-col-reverse gap-0.5" style={{ height: `${Math.min(100, (day.total / top) * 100)}%`, animationDelay: `${i * 30}ms` }}>
                      {stack.filter(([, count]) => count > 0).map(([key, count]) => (
                        <span key={key} className={`w-full rounded-[4px] ${OUTCOME_FILL[key]}`} style={{ flexGrow: count, flexBasis: 0 }} />
                      ))}
                    </span>
                  )}
                </span>
                <span className={`mt-2 text-[12px] leading-4 ${caption}`}>{day.label}</span>
                <span className={`readout text-[12px] leading-4 ${caption}`}>{day.total > 0 ? `${day.done}/${day.total}` : "–"}</span>
              </>
            );
            const cell = `flex min-w-0 flex-col items-center rounded-lg py-1.5 ${day.isToday ? "bg-neutral-950/[0.04] dark:bg-white/[0.06]" : ""}`;
            return onOpenDay ? (
              <button key={day.day} type="button" aria-label={dayReading(day)} aria-current={day.isToday ? "date" : undefined} onClick={() => onOpenDay(day.dateISO)} className={`${cell} active:bg-neutral-950/[0.08] dark:active:bg-white/[0.1]`}>
                {column}
              </button>
            ) : (
              <div key={day.day} className={cell}>{column}</div>
            );
          })}
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
        {weekOutcomes(days).map((outcome) => (
          <li key={outcome.key} className="flex items-center gap-1.5 text-[12px] font-medium leading-4 text-neutral-600 dark:text-neutral-400">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${OUTCOME_FILL[outcome.key]}`} />
            {outcome.count} {outcome.text}
          </li>
        ))}
      </ul>
    </div>
  );
}
