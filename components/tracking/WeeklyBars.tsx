"use client";

import { formatChartValue, weekLabel, type AnalysisWeek } from "@/lib/categoryAnalysis";
import { barScale } from "@/lib/chartReading";
import ColumnChart from "@/components/ui/ColumnChart";

/** One bar per week, this week strong and the earlier ones pale. */
export default function WeeklyBars({ weeks, unit, label }: { weeks: readonly AnalysisWeek[]; unit: string; label: string }) {
  const labelEvery = weeks.length > 6 ? Math.ceil(weeks.length / 4) : 1;
  const last = weeks.length - 1;
  // An empty plot would need a made-up scale.
  if (weeks.every((w) => w.value === 0)) {
    return <p className="py-4 text-[14px] text-neutral-600 dark:text-neutral-400">Nothing in the last {weeks.length} weeks yet.</p>;
  }
  return (
    <ColumnChart
      label={`${label} per week`}
      scale={barScale(Math.max(...weeks.map((w) => w.value), unit === "%" ? 100 : 0))}
      unit={unit === "%" ? "%" : ""}
      columns={weeks.map((w, i) => {
        const figure = formatChartValue(w.value, unit);
        const note = i === last ? "This week" : `Week of ${weekLabel(w.weekStart)}`;
        return {
          key: w.weekStart,
          value: w.value,
          figure,
          note,
          spoken: `${note}: ${figure}`,
          tick: (last - i) % labelEvery === 0 ? (i === last ? "This wk" : weekLabel(w.weekStart)) : "",
        };
      })}
    />
  );
}
