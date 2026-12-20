"use client";

import { formatChartValue, weekLabel, type AnalysisWeek } from "@/lib/categoryAnalysis";

const PLOT = 96;

/** One slim bar per week, the current week last and in ink; earlier weeks are quiet. */
export default function WeeklyBars({ weeks, unit, label }: { weeks: readonly AnalysisWeek[]; unit: string; label: string }) {
  const max = Math.max(...weeks.map((w) => w.value), unit === "%" ? 100 : 0, 1);
  const summary = weeks.map((w) => `${weekLabel(w.weekStart)}: ${formatChartValue(w.value, unit)}`).join(", ");
  const labelEvery = weeks.length > 6 ? Math.ceil(weeks.length / 4) : 1;

  return (
    <div role="img" aria-label={`${label} per week. ${summary}`} className="flex">
      {weeks.map((w, i) => {
        const last = i === weeks.length - 1;
        return (
          <div key={w.weekStart} aria-hidden="true" className="flex min-w-0 flex-1 flex-col items-center">
            <div className="flex w-full flex-col items-center justify-end border-b border-neutral-200 dark:border-white/10" style={{ height: PLOT + 20 }}>
              {last && w.value > 0 && (
                <span className="mb-1 whitespace-nowrap text-[12px] font-semibold leading-4 tabular-nums text-neutral-950 dark:text-white">{formatChartValue(w.value, unit)}</span>
              )}
              {w.value > 0 && (
                <span
                  className={`w-1/2 max-w-6 rounded-t-md ${last ? "bg-neutral-950 dark:bg-white" : "bg-neutral-300 dark:bg-neutral-600"}`}
                  style={{ height: Math.max(3, (w.value / max) * PLOT) }}
                />
              )}
            </div>
            <span className="mt-1.5 h-4 whitespace-nowrap text-[12px] font-medium leading-4 text-neutral-500 dark:text-neutral-400">
              {last || (weeks.length - 1 - i) % labelEvery === 0 ? (last ? "This wk" : weekLabel(w.weekStart)) : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}
