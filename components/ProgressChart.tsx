"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import type { MetricEntry } from "@/lib/useScheduleDB";
import { categoryHex, type AccentColor } from "@/lib/colorSystem";
import { formatDateShort } from "@/lib/dateUtils";
import { progressChart } from "@/lib/chartReading";
import { chartPath, formatFigure } from "@/lib/trackerDisplay";
import { ChartTip, useChartCursor } from "@/components/ui/useChartCursor";

const HEIGHT = 184;
const BOX = { height: HEIGHT, left: 44, right: 10, top: 26, bottom: 28 };

/**
 * A plan tracker's log as a line in the plan's colour, with the goal dashed
 * across it. Words and figures stay in ink. Point at it, or use the arrow keys,
 * to read any entry. Geometry: lib/chartReading.
 */
export default function ProgressChart({ entries, color, metric, goalValue }: {
  /** Sorted by date, oldest first. */
  entries: MetricEntry[];
  color: AccentColor;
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
  const stroke = categoryHex(color);
  const last = points[points.length - 1];
  const shown = cursor.active === null ? last : points[cursor.active];
  const right = width - BOX.right;
  // The goal's name sits at whichever end the line isn't.
  const goalAtStart = goalY !== null && Math.abs(last.y - goalY) < 24;
  const text = "fill-neutral-500 dark:fill-neutral-400";

  return (
    <div ref={box} {...cursor.props} className="relative cursor-crosshair rounded-lg" style={{ ...cursor.props.style, height: HEIGHT }}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} aria-hidden="true" fill="none">
          <defs>
            <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={stroke} stopOpacity={0.18} />
              <stop offset="1" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          {ticks.map((tick) => (
            <g key={tick.value}>
              <line x1={BOX.left} x2={right} y1={tick.y} y2={tick.y} className="stroke-neutral-200 dark:stroke-white/[0.07]" />
              <text x={BOX.left - 8} y={tick.y} textAnchor="end" dominantBaseline="central" fontSize={12} className={`readout ${text}`}>{formatFigure(tick.value)}</text>
            </g>
          ))}
          {points.length > 1 && (
            <>
              <path d={`${chartPath(points)} L ${last.x} ${baseY} L ${points[0].x} ${baseY} Z`} fill={`url(#${wash})`} />
              <path d={chartPath(points)} stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
          {goalY !== null && (
            <>
              <line x1={BOX.left} x2={right} y1={goalY} y2={goalY} className="stroke-neutral-500 dark:stroke-neutral-400" strokeWidth={1.5} strokeDasharray="6 4" />
              {cursor.active === null && (
                <text x={goalAtStart ? BOX.left : right} y={goalY - 8} textAnchor={goalAtStart ? "start" : "end"} fontSize={12} className="fill-neutral-700 font-medium dark:fill-neutral-300">
                  Target {formatFigure(goalValue!)}
                </text>
              )}
            </>
          )}
          {cursor.active !== null && <line x1={shown.x} x2={shown.x} y1={BOX.top} y2={baseY} className="stroke-neutral-400 dark:stroke-neutral-500" />}
          <circle cx={shown.x} cy={shown.y} r={5} fill={stroke} strokeWidth={2} className="stroke-white dark:stroke-neutral-900" />
          <text x={points.length > 1 ? BOX.left : last.x} y={HEIGHT - 6} textAnchor={points.length > 1 ? "start" : "middle"} fontSize={12} className={text}>{formatDateShort(entries[0].date)}</text>
          {points.length > 1 && <text x={right} y={HEIGHT - 6} textAnchor="end" fontSize={12} className={text}>{formatDateShort(entries[entries.length - 1].date)}</text>}
        </svg>
      )}
      {cursor.active !== null && <ChartTip x={shown.x} top={BOX.top} width={width} value={figure(cursor.active)} note={formatDateShort(entries[cursor.active].date)} />}
    </div>
  );
}
