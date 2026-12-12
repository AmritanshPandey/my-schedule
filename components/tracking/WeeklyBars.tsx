"use client";

import { formatChartValue, weekLabel, type AnalysisWeek } from "@/lib/categoryAnalysis";

/**
 * One bar per week, the current week last and drawn solid; earlier weeks are
 * the same colour, lighter. Hand-drawn SVG like ProgressChart — no chart lib.
 */
export default function WeeklyBars({
  weeks,
  color,
  unit,
  label,
}: {
  weeks: readonly AnalysisWeek[];
  color: string;
  unit: string;
  label: string;
}) {
  const width = 320;
  const height = 120;
  const top = 18;
  const bottom = 20;
  const gap = weeks.length > 8 ? 4 : 8;
  const barW = (width - gap * (weeks.length - 1)) / weeks.length;
  const max = Math.max(...weeks.map((w) => w.value), unit === "%" ? 100 : 0, 1);
  const plot = height - top - bottom;
  const summary = weeks.map((w) => `${weekLabel(w.weekStart)}: ${formatChartValue(w.value, unit)}`).join(", ");
  const labelEvery = weeks.length > 6 ? Math.ceil(weeks.length / 4) : 1;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={`${label} per week. ${summary}`}>
      <line x1={0} x2={width} y1={top + plot} y2={top + plot} className="stroke-neutral-200 dark:stroke-white/10" strokeWidth={1} />
      {weeks.map((w, i) => {
        const h = w.value > 0 ? Math.max(3, (w.value / max) * plot) : 0;
        const x = i * (barW + gap);
        const last = i === weeks.length - 1;
        const showLabel = last || (weeks.length - 1 - i) % labelEvery === 0;
        return (
          <g key={w.weekStart}>
            {h === 0 ? (
              <rect x={x} y={top + plot - 2} width={barW} height={2} rx={1} className="fill-neutral-200 dark:fill-white/10" />
            ) : (
              <rect x={x} y={top + plot - h} width={barW} height={h} rx={Math.min(6, barW / 2)} fill={color} opacity={last ? 1 : 0.45} />
            )}
            {last && w.value > 0 && (
              <text x={x + barW / 2} y={top + plot - h - 5} textAnchor="middle" className="fill-neutral-900 text-[10px] font-bold dark:fill-white">
                {formatChartValue(w.value, unit)}
              </text>
            )}
            {showLabel && (
              <text x={x + barW / 2} y={height - 5} textAnchor="middle" className="fill-neutral-500 text-[10px] font-semibold dark:fill-neutral-400">
                {last ? "This wk" : weekLabel(w.weekStart)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
