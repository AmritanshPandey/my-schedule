"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { MetricEntry } from "@/lib/useScheduleDB";
import { formatDateShort } from "@/lib/dateUtils";
import { progressChart } from "@/lib/chartReading";
import { chartPath, formatFigure } from "@/lib/trackerDisplay";
import { ChartTip, useChartCursor } from "@/components/ui/useChartCursor";

const HEIGHT = 208;
/** `top` holds the reading, and the target's name under it. */
const BOX = { height: HEIGHT, left: 44, right: 10, top: 56, bottom: 28 };
const TIP = 40;

/**
 * A plan tracker's log as a green line, with the goal dashed across it. Words
 * and figures stay in ink. Point at it, or use the arrow keys,
 * to read any entry. Geometry: lib/chartReading.
 */
export default function ProgressChart({ entries, metric, goalValue }: {
  /** Sorted by date, oldest first. */
  entries: MetricEntry[];
  metric: { name: string; unit: string };
  goalValue?: number;
}) {
  const wash = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const drawn = entries.length > 0;
  const chart = progressChart(entries, goalValue, { ...BOX, width: width || 320 });
  const unit = metric.unit ? ` ${metric.unit}` : "";
  const figure = (i: number) => `${formatFigure(entries[i].value)}${unit}`;
  const cursor = useChartCursor(chart?.points ?? [], {
    label: `${metric.name} chart${goalValue === undefined ? "" : `, target ${formatFigure(goalValue)}${unit}`}`,
    describe: (i) => (entries[i] ? `${figure(i)} on ${formatDateShort(entries[i].date)}` : ""),
  });

  // Drawn at the card's real width, so text and strokes keep their size.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    setWidth(el.clientWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [drawn]);

  if (!chart) return null;
  const { points, ticks, goalY, baseY } = chart;
  const last = points[points.length - 1];
  const index = cursor.active ?? points.length - 1;
  const shown = points[index];
  const right = width - BOX.right;
  const text = "fill-neutral-500 dark:fill-neutral-400";

  return (
    <div ref={box} {...cursor.props} className="relative cursor-crosshair rounded-lg" style={{ ...cursor.props.style, height: HEIGHT }}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true" fill="none" className="text-emerald-600 dark:text-emerald-500">
          <defs>
            <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity={0.18} />
              <stop offset="1" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>
          {ticks.map((tick) => (
            <g key={tick.value}>
              <line x1={BOX.left} x2={right} y1={tick.y} y2={tick.y} strokeDasharray="3 4" className="stroke-neutral-200 dark:stroke-white/[0.12]" />
              <text x={BOX.left - 8} y={tick.y} textAnchor="end" dominantBaseline="central" fontSize={12} className={`readout ${text}`}>{formatFigure(tick.value)}</text>
            </g>
          ))}
          {points.length > 1 && (
            <>
              <path d={`${chartPath(points)} L ${last.x} ${baseY} L ${points[0].x} ${baseY} Z`} fill={`url(#${wash})`} />
              <path d={chartPath(points)} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
          {goalY !== null && (
            <>
              <line x1={BOX.left} x2={right} y1={goalY} y2={goalY} className="stroke-neutral-500 dark:stroke-neutral-400" strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={BOX.left} y={goalY - 6} fontSize={12} className="fill-neutral-700 font-medium dark:fill-neutral-300">Target {formatFigure(goalValue!)}</text>
            </>
          )}
          <line x1={shown.x} x2={shown.x} y1={TIP - 8} y2={baseY} strokeDasharray="3 3" className="stroke-neutral-500 dark:stroke-neutral-400" />
          <circle cx={shown.x} cy={shown.y} r={5} fill="currentColor" strokeWidth={2} className="stroke-white dark:stroke-neutral-900" />
          <text x={points.length > 1 ? BOX.left : last.x} y={HEIGHT - 6} textAnchor={points.length > 1 ? "start" : "middle"} fontSize={12} className={text}>{formatDateShort(entries[0].date)}</text>
          {points.length > 1 && <text x={right} y={HEIGHT - 6} textAnchor="end" fontSize={12} className={text}>{formatDateShort(entries[entries.length - 1].date)}</text>}
        </svg>
      )}
      {width > 0 && <ChartTip x={shown.x} top={TIP} width={width} value={figure(index)} note={formatDateShort(entries[index].date)} />}
    </div>
  );
}
