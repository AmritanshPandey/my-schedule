"use client";

import { useMemo } from "react";
import { IconClockHour4, IconMinus, IconTrendingDown, IconTrendingUp } from "@tabler/icons-react";
import type { Schedule } from "@/lib/useScheduleDB";
import { computeExecutionTrend, trendNarrative, weekComparison, type ExecutionWeek } from "@/lib/executionAnalytics";
import { computeSlotReliability, reliabilityNarrative } from "@/lib/slotReliability";
import { weekOutcomes, weekParts, weekReading, type WeekOutcome } from "@/lib/chartReading";
import type { WeekDayStatus } from "@/lib/overview";
import { OUTCOME_FILL } from "@/components/overview/WeekDayBars";
import { CARD } from "@/components/ui/surfaces";
import AnimatedNumber from "@/components/ui/AnimatedNumber";
import ChartHeader from "@/components/ui/ChartHeader";
import ColumnChart from "@/components/ui/ColumnChart";

const COMPARISON_LOOK = {
  up: { Icon: IconTrendingUp, cls: "text-emerald-700 dark:text-emerald-400" },
  down: { Icon: IconTrendingDown, cls: "text-rose-700 dark:text-rose-400" },
  level: { Icon: IconMinus, cls: "text-neutral-500 dark:text-neutral-400" },
};

/** A past week's outcomes, in the same words and colours as the week's own card. */
function pastOutcomes(week: ExecutionWeek): WeekOutcome[] {
  const parts = weekParts(week);
  const all: WeekOutcome[] = [
    { key: "done", count: parts.done, text: "done" },
    { key: "partial", count: parts.partial, text: "partly done" },
    { key: "missed", count: parts.missed, text: "missed" },
    { key: "unmarked", count: parts.left, text: "not marked" },
  ];
  return all.filter((part) => part.count > 0);
}

/** The picked week, split by outcome. Each part is named and counted, so its colour is never the only thing saying what it is. */
function WeekSplit({ week, outcomes }: { week: ExecutionWeek; outcomes: WeekOutcome[] }) {
  return (
    <div className="mt-4 border-t border-neutral-100 pt-4 dark:border-white/[0.06]">
      <p className="flex items-baseline justify-between gap-3 text-[13px] font-medium text-neutral-950 dark:text-white">
        <span>{week.isCurrentWeek ? "This week" : `Week of ${week.label}`}</span>
        <span className="readout">{week.pct}%</span>
      </p>
      <div aria-hidden="true" className="mt-2 flex h-2.5 gap-0.5 overflow-hidden rounded-full">
        {outcomes.length > 0
          ? outcomes.map((part) => <span key={part.key} className={`min-w-1 ${OUTCOME_FILL[part.key]}`} style={{ flexGrow: part.count, flexBasis: 0 }} />)
          : <span className="flex-1 bg-neutral-200 dark:bg-white/[0.16]" />}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        {outcomes.map((part) => (
          <li key={part.key} className="flex items-center gap-1.5 text-[12px] text-neutral-600 dark:text-neutral-400">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${OUTCOME_FILL[part.key]}`} />
            {part.count} {part.text}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Task completion trend": the share of scheduled tasks finished, one column a
 * week on a single 0–100% scale. This week is strong green, the weeks behind it
 * are pale, and a dashed line marks their average. Pointing at a
 * week (or stepping with the arrow keys) reads it out and splits it by outcome
 * in the bar below, which rests on this week.
 */
export default function CompletionTrendCard({ schedule, days }: {
  schedule: Schedule;
  /** This week as its own card counts it, so the two never disagree. */
  days: WeekDayStatus[];
}) {
  const thisWeek = useMemo(() => weekOutcomes(days), [days]);
  const trend = useMemo(() => computeExecutionTrend(schedule), [schedule]);
  const { weeks, history, current, deltaPct, averagePct, bestPct } = trend;
  const narrative = useMemo(() => trendNarrative(trend), [trend]);
  // Not how this week moved, but the standing pattern of when things get
  // finished. Null until there's enough on record to mean anything.
  const timing = useMemo(() => reliabilityNarrative(computeSlotReliability(schedule)), [schedule]);

  // Null until there are matching days last week to compare with.
  const comparison = weekComparison(deltaPct);
  const look = comparison && COMPARISON_LOOK[comparison.direction];

  return (
    <div data-testid="completion-trend-card" className={`${CARD} px-5 py-4`}>
      <ChartHeader label="Task completion trend" figure={<><AnimatedNumber value={current.pct} />%</>} note="of this week’s tasks done">
        {comparison && look && (
          <p className={`mt-1 flex items-center gap-1 text-[13px] font-semibold ${look.cls}`}>
            <look.Icon size={16} strokeWidth={2.2} className="shrink-0" aria-hidden />
            {comparison.text}
          </p>
        )}
      </ChartHeader>

      <div className="mt-3">
        <ColumnChart
          label="Task completion by week"
          scale={[0, 50, 100]}
          unit="%"
          average={history.length > 1 ? averagePct : undefined}
          columns={weeks.map((w) => ({
            key: w.monStr,
            value: w.pct,
            figure: `${w.pct}%`,
            note: w.isCurrentWeek ? "This week" : `Week of ${w.label}`,
            spoken: w.isCurrentWeek ? [`This week: ${w.pct}%`, ...thisWeek.map((o) => `${o.count} ${o.text}`)].join(", ") : weekReading(w),
          }))}
        >
          {(index) => (
            <>
              <div className="mt-2 flex items-center justify-between pl-11 text-[12px] text-neutral-500 dark:text-neutral-400">
                <span>{weeks.length > 1 ? weeks[0].label : ""}</span>
                {history.length > 1 && <span><span aria-hidden="true">┄ </span>Average {averagePct}% · Best {bestPct}%</span>}
                <span>This week</span>
              </div>
              <WeekSplit week={weeks[index] ?? current} outcomes={(weeks[index] ?? current).isCurrentWeek ? thisWeek : pastOutcomes(weeks[index])} />
            </>
          )}
        </ColumnChart>
      </div>

      {(narrative || timing) && (
        <div className="mt-4 space-y-2 text-[13px] leading-snug text-neutral-600 dark:text-neutral-400">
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
