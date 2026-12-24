"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { IconClockHour4, IconMinus, IconTrendingDown, IconTrendingUp } from "@tabler/icons-react";
import type { Schedule } from "@/lib/useScheduleDB";
import { computeExecutionTrend, trendNarrative, weekComparison } from "@/lib/executionAnalytics";
import { computeSlotReliability, reliabilityNarrative } from "@/lib/slotReliability";
import { weekParts, weekReading } from "@/lib/chartReading";
import { CARD } from "@/components/ui/surfaces";
import AnimatedNumber from "@/components/ui/AnimatedNumber";
import { useChartCursor } from "@/components/ui/useChartCursor";

const PLOT_H = 96;

const COMPARISON_LOOK = {
  up: { Icon: IconTrendingUp, cls: "text-emerald-700 dark:text-emerald-400" },
  down: { Icon: IconTrendingDown, cls: "text-rose-700 dark:text-rose-400" },
  level: { Icon: IconMinus, cls: "text-neutral-500 dark:text-neutral-400" },
};

/**
 * "Task completion trend": the share of scheduled tasks finished, one column a
 * week on a single 0–100% scale. Only this week wears the progress green; the
 * weeks behind it recede, and a dashed line marks their average. Pointing at a
 * week (or stepping with the arrow keys) reads it out and splits it by outcome
 * in the bar below, which rests on this week.
 */
export default function CompletionTrendCard({ schedule }: { schedule: Schedule }) {
  const trend = useMemo(() => computeExecutionTrend(schedule), [schedule]);
  const { weeks, history, current, deltaPct, averagePct, bestPct } = trend;
  const narrative = useMemo(() => trendNarrative(trend), [trend]);
  // Not how this week moved, but the standing pattern of when things get
  // finished. Null until there's enough on record to mean anything.
  const timing = useMemo(() => reliabilityNarrative(computeSlotReliability(schedule)), [schedule]);

  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = plot.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    setWidth(el.clientWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const centres = weeks.map((_, i) => ({ x: ((i + 0.5) / weeks.length) * width }));
  const cursor = useChartCursor(centres, { label: "Task completion by week", describe: (i) => weekReading(weeks[i]) });
  const week = cursor.active === null ? current : weeks[cursor.active];
  const parts = weekParts(week);
  const outcomes = [
    { key: "done", count: parts.done, text: "done", cls: "bg-emerald-600 dark:bg-emerald-500" },
    { key: "partial", count: parts.partial, text: "partly done", cls: "bg-amber-600 dark:bg-amber-400" },
    { key: "missed", count: parts.missed, text: "missed", cls: "bg-rose-600 dark:bg-rose-400" },
    { key: "left", count: parts.left, text: week.isCurrentWeek ? "to go" : "not marked", cls: "bg-neutral-200 dark:bg-white/[0.12]" },
  ].filter((part) => part.count > 0);

  // Null until there are matching days last week to compare with.
  const comparison = weekComparison(deltaPct);
  const look = comparison && COMPARISON_LOOK[comparison.direction];

  return (
    <div data-testid="completion-trend-card" className={`${CARD} px-5 py-4`}>
      <p className="truncate text-[16px] font-semibold text-neutral-950 dark:text-white">Task completion trend</p>

      <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
        <p className="readout font-semibold leading-none text-neutral-950 dark:text-white">
          <span className="text-[40px]"><AnimatedNumber value={current.pct} /></span>
          <span className="text-[20px]">%</span>
        </p>
        <p className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400">of this week&apos;s tasks done</p>
      </div>
      {comparison && look && (
        <p className={`mt-2 flex items-center gap-1 text-[14px] font-semibold ${look.cls}`}>
          <look.Icon size={16} strokeWidth={2.2} className="shrink-0" aria-hidden />
          {comparison.text}
        </p>
      )}

      <div
        ref={plot}
        {...cursor.props}
        className="relative mt-6 flex cursor-crosshair items-end border-b border-neutral-200 dark:border-white/10"
        style={{ ...cursor.props.style, height: PLOT_H }}
      >
        {weeks.map((w, i) => (
          <div key={w.monStr} className="flex h-full flex-1 items-end justify-center">
            <span
              className={`animate-bar-rise w-3/5 max-w-6 rounded-t-[4px] transition-colors duration-150 motion-reduce:transition-none ${
                i === cursor.active ? "bg-neutral-950 dark:bg-white"
                : w.isCurrentWeek ? "bg-emerald-600 dark:bg-emerald-500"
                : "bg-neutral-300 dark:bg-neutral-600"
              }`}
              style={{ height: `max(2px, ${w.pct}%)`, animationDelay: `${i * 30}ms` }}
            />
          </div>
        ))}
        {history.length > 1 && (
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-dashed border-neutral-500 dark:border-neutral-400" style={{ bottom: `${averagePct}%` }} />
        )}
      </div>
      <div className="mt-2 flex items-center justify-between text-[12px] text-neutral-500 dark:text-neutral-400">
        <span>{weeks.length > 1 ? weeks[0].label : ""}</span>
        {history.length > 1 && <span><span aria-hidden="true">┄ </span>Average {averagePct}% · Best {bestPct}%</span>}
        <span>This week</span>
      </div>

      {/* The picked week, split by outcome. Each part is named and counted, so
          its colour is never the only thing saying what it is. */}
      <div className="mt-4 border-t border-neutral-100 pt-4 dark:border-white/[0.06]">
        <p className="flex items-baseline justify-between gap-3 text-[14px] font-medium text-neutral-950 dark:text-white">
          <span>{week.isCurrentWeek ? "This week" : `Week of ${week.label}`}</span>
          <span className="readout">{week.pct}%</span>
        </p>
        <div aria-hidden="true" className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full">
          {outcomes.length > 0
            ? outcomes.map((part) => <span key={part.key} className={`min-w-1 ${part.cls}`} style={{ flexGrow: part.count, flexBasis: 0 }} />)
            : <span className="flex-1 bg-neutral-200 dark:bg-white/[0.12]" />}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
          {outcomes.map((part) => (
            <li key={part.key} className="flex items-center gap-1.5 text-[12px] text-neutral-600 dark:text-neutral-400">
              <span aria-hidden="true" className={`h-2 w-2 rounded-[3px] ${part.cls}`} />
              {part.count} {part.text}
            </li>
          ))}
        </ul>
      </div>

      {(narrative || timing) && (
        <div className="mt-4 space-y-2 text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">
          {narrative && <p>{narrative}</p>}
          {timing && (
            <p data-testid="trend-timing-narrative" className="flex items-start gap-1.5">
              <IconClockHour4 size={14} strokeWidth={2} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span className="min-w-0">{timing}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
