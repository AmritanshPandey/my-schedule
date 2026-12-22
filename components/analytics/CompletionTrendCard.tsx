"use client";

import { useMemo } from "react";
import { IconTrendingUp, IconTrendingDown, IconMinus, IconChartBar, IconX } from "@tabler/icons-react";
import type { Schedule } from "@/lib/useScheduleDB";
import { computeExecutionTrend, trendNarrative, weekComparison } from "@/lib/executionAnalytics";
import { computeSlotReliability, reliabilityNarrative } from "@/lib/slotReliability";
import { IconClockHour4 } from "@tabler/icons-react";
import { CARD } from "@/components/ui/surfaces";
import AnimatedNumber from "@/components/ui/AnimatedNumber";

/** The week is still running, so a low share isn't a grade: green once it's
 *  earned, neutral until then, never red for work that isn't due yet. */
function valueColor(pct: number): string {
  return pct >= 80 ? "text-emerald-600 dark:text-emerald-400" : "text-neutral-900 dark:text-white";
}

const PLOT_H = 76;

const COMPARISON_LOOK = {
  up: { Icon: IconTrendingUp, cls: "text-emerald-700 dark:text-emerald-400" },
  down: { Icon: IconTrendingDown, cls: "text-rose-700 dark:text-rose-400" },
  level: { Icon: IconMinus, cls: "text-neutral-500 dark:text-neutral-400" },
};

/**
 * "Task completion trend" — the premium combo read.
 *
 * Bars are how *many* scheduled tasks got done each week; the line is the
 * completion *rate* that puts those counts in proportion. Two questions, one
 * chart: raw output and follow-through. Green is legitimate here — this is the
 * app's one progress signal — so the line and the live week wear it while past
 * weeks recede to neutral.
 *
 * Hand-rolled: CSS-flex bars (exact, animate without framer so it renders on the
 * iOS Dashboard tab), an SVG polyline for the rate with a non-scaling stroke,
 * and HTML dots that stay perfectly round under the stretched viewBox.
 */
export default function CompletionTrendCard({ schedule }: { schedule: Schedule }) {
  const trend = useMemo(() => computeExecutionTrend(schedule), [schedule]);
  const { weeks, history, current, deltaPct, averagePct, bestPct, currentMissed, currentPartial } = trend;
  const narrative = useMemo(() => trendNarrative(trend), [trend]);
  // A different class of fact from the trend above it: not how this week
  // moved, but the standing pattern of WHEN this person finishes things.
  // Null until there are enough resolved occurrences to mean anything.
  const timing = useMemo(
    () => reliabilityNarrative(computeSlotReliability(schedule)),
    [schedule],
  );

  const n = weeks.length;
  // Bars encode outcome *volume* (done + partly + missed), so a week where most tasks
  // slipped reads as a tall mostly-rose bar rather than a misleading full-green
  // one. Normalised to the busiest week so heights stay comparable.
  const maxActioned = Math.max(1, ...weeks.map((w) => w.completed + w.partial + w.missed));

  // x is the column centre as a 0–100 fraction; y is inverted pct. The line SVG
  // uses a 0 0 100 100 viewBox with a non-scaling stroke, so these map straight
  // across the plot without distorting the stroke width.
  const linePoints = useMemo(
    () =>
      weeks
        .map((w, i) => `${((i + 0.5) / n) * 100},${(1 - w.pct / 100) * 100}`)
        .join(" "),
    [weeks, n],
  );

  // Null until there are matching days last week to compare with.
  const comparison = weekComparison(deltaPct);
  const comparisonLook = comparison && COMPARISON_LOOK[comparison.direction];

  return (
    <div data-testid="completion-trend-card" className={`${CARD} px-5 py-4`}>
      <div className="mb-4 flex items-center gap-2">
        <IconChartBar size={14} strokeWidth={2} className="shrink-0 text-neutral-500 dark:text-neutral-400" />
        <p className="truncate text-[13px] font-bold text-neutral-800 dark:text-neutral-200">Task completion trend</p>
      </div>

      {/* Headline: big number + plain sentence */}
      <div>
        <div className="flex items-baseline gap-1">
          <span className={`text-[40px] font-bold leading-none tabular-nums ${valueColor(current.pct)}`}>
            <AnimatedNumber value={current.pct} />
          </span>
          <span className={`text-[20px] font-extrabold ${valueColor(current.pct)}`}>%</span>
        </div>
        <p className="mt-1.5 text-[13px] font-semibold text-neutral-600 dark:text-neutral-300">
          of this week&apos;s tasks done
        </p>
        <p className="text-[12px] text-neutral-500 dark:text-neutral-400">
          {current.completed} of {current.scheduled} tasks
        </p>
        {comparison && comparisonLook && (
          <p className={`mt-1 flex items-center gap-1 text-[12px] font-bold tabular-nums ${comparisonLook.cls}`}>
            <comparisonLook.Icon size={15} strokeWidth={2.5} className="shrink-0" aria-hidden />
            {comparison.text}
          </p>
        )}
        {currentPartial > 0 && (
          <p className="mt-1 flex items-center gap-1 text-[12px] font-bold tabular-nums text-amber-800 dark:text-amber-300">
            <IconMinus size={13} strokeWidth={2.5} aria-hidden />
            {currentPartial} partly done
          </p>
        )}
        {currentMissed > 0 && (
          <p className="mt-1 flex items-center gap-1 text-[12px] font-bold tabular-nums text-rose-600 dark:text-rose-400">
            <IconX size={13} strokeWidth={2.5} />
            {currentMissed} missed this week
          </p>
        )}
      </div>

      {narrative && (
        <p className="mt-3 text-[12px] font-medium text-neutral-500 dark:text-neutral-400">{narrative}</p>
      )}

      {/* When, not how much. Given its own row with a marker so it reads as a
          standing pattern rather than a second sentence about this week — the
          two answer different questions and would blur if stacked plainly. */}
      {timing && (
        <p
          data-testid="trend-timing-narrative"
          className="mt-2 flex items-start gap-1.5 text-[12px] font-medium text-neutral-500 dark:text-neutral-400"
        >
          <IconClockHour4 size={13} strokeWidth={2} className="mt-[3px] shrink-0 text-neutral-400 dark:text-neutral-500" />
          <span className="min-w-0">{timing}</span>
        </p>
      )}

      {/* Legend — bars split done vs missed, line = rate */}
      <div className="mt-5 flex items-center justify-end gap-3 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
        <span className="flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2 rounded-[2px] bg-emerald-500" />
          Done
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2 rounded-[2px] bg-amber-400" />
          Partly
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2 rounded-[2px] bg-rose-500" />
          Missed
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden className="h-0.5 w-3.5 rounded-full bg-emerald-600 dark:bg-emerald-400" />
          Rate
        </span>
      </div>

      {/* Combo chart — stacked done/missed bars + completion-rate line */}
      <div className="relative mt-2" style={{ height: PLOT_H }}>
        {/* Bars — each a done (emerald) + missed (rose) stack, grown from the
            baseline. Past weeks recede; the live week stays full strength. */}
        <div className="absolute inset-0 flex items-end gap-1">
          {weeks.map((week, i) => {
            const doneH = Math.round((week.completed / maxActioned) * PLOT_H);
            const missH = Math.round((week.missed / maxActioned) * PLOT_H);
            const partH = Math.round((week.partial / maxActioned) * PLOT_H);
            const empty = doneH === 0 && partH === 0 && missH === 0;
            return (
              <div
                key={week.monStr}
                className={`animate-bar-rise flex flex-1 flex-col justify-end ${week.isCurrentWeek ? "" : "opacity-60"}`}
                style={{ animationDelay: `${i * 30}ms` }}
                title={`Week of ${week.label}: ${week.completed} done · ${week.partial} partly · ${week.missed} missed · ${week.pct}%`}
              >
                {missH > 0 && <div className="rounded-t bg-rose-500" style={{ height: missH }} />}
                {partH > 0 && <div className={`bg-amber-400 ${missH > 0 ? "" : "rounded-t"}`} style={{ height: partH }} />}
                {doneH > 0 && <div className={`bg-emerald-500 ${missH > 0 || partH > 0 ? "" : "rounded-t"}`} style={{ height: doneH }} />}
                {empty && <div className="h-[3px] rounded-t bg-neutral-200 dark:bg-white/[0.10]" />}
              </div>
            );
          })}
        </div>

        {/* Completion-rate line */}
        <svg
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <polyline
            points={linePoints}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className="stroke-emerald-600 dark:stroke-emerald-400"
          />
        </svg>

        {/* Line dots — HTML so they stay round under the stretched viewBox */}
        {weeks.map((week, i) => (
          <span
            key={week.monStr}
            aria-hidden
            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white dark:ring-neutral-900 ${
              week.isCurrentWeek ? "h-2 w-2 bg-emerald-600 dark:bg-emerald-400" : "h-1.5 w-1.5 bg-emerald-600 dark:bg-emerald-400"
            }`}
            style={{ left: `${((i + 0.5) / n) * 100}%`, top: `${(1 - week.pct / 100) * 100}%` }}
          />
        ))}
      </div>

      <div className="mt-2 flex items-center justify-between text-[10px] text-neutral-500 dark:text-neutral-400">
        <span>{n > 1 ? `${n} weeks` : " "}</span>
        {history.length > 0 && <span>Avg {averagePct}% · Best {bestPct}%</span>}
        <span className="font-semibold text-neutral-500 dark:text-neutral-400">This week</span>
      </div>
    </div>
  );
}
