"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { chartPath, figurePlaces, formatFigure, trackerChart } from "@/lib/trackerDisplay";
import type { TrackerStat } from "@/lib/trackerStats";
import { formatDateShort } from "@/lib/dateUtils";
import { ChartTip, useChartCursor } from "@/components/ui/useChartCursor";

const HEIGHT = 208;
/** Room for the scale at the side and the reading above. */
const PAD = { left: 44, right: 10, top: 44, bottom: 6 };

/**
 * One tracker's line in green over its scale, the plan (or target) dashed
 * behind it. Point at it,
 * or use the arrow keys, to read any entry. Geometry: lib/trackerDisplay.
 */
export default function TrackerChart({ stat, path }: { stat: TrackerStat; path: ReadonlyArray<{ date: string; value: number }> | null }) {
  const wash = useId();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const chart = trackerChart(stat, path, width || 320, HEIGHT, PAD);
  const drawn = chart !== null;
  const unit = stat.tracker.unit?.trim() ? ` ${stat.tracker.unit.trim()}` : "";
  const figure = (i: number) => `${formatFigure(stat.points[i].value, figurePlaces(stat))}${unit}`;
  const cursor = useChartCursor(chart?.line ?? [], {
    label: chart?.summary ?? "",
    describe: (i) => (stat.points[i] ? `${figure(i)} on ${formatDateShort(stat.points[i].date)}` : ""),
  });

  // Drawn at the box's real width, so strokes and the dot keep their size.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    setWidth(el.clientWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, [drawn]);

  if (!chart) return null;
  const { line, baseY } = chart;
  const logged = line.length > 0;
  const index = cursor.active ?? line.length - 1;
  const shown = line[index];
  return (
    // Room for the reading, which sits above the plot, clear of the verdict.
    <div className="mt-3">
      <div
        ref={box}
        {...(logged ? cursor.props : { role: "img", "aria-label": chart.summary })}
        className={`relative rounded-lg ${logged ? "cursor-crosshair" : ""}`}
        style={{ ...(logged ? cursor.props.style : {}), height: HEIGHT }}
      >
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true" fill="none" className="text-emerald-600 dark:text-emerald-500">
            <defs>
              <linearGradient id={wash} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity={0.18} />
                <stop offset="1" stopColor="currentColor" stopOpacity={0} />
              </linearGradient>
            </defs>
            {chart.ticks.map((tick) => (
              <g key={tick.value}>
                <line x1={PAD.left} x2={width - PAD.right} y1={tick.y} y2={tick.y} strokeDasharray="3 4" className="stroke-neutral-300 dark:stroke-white/[0.12]" />
                <text x={PAD.left - 8} y={tick.y} textAnchor="end" dominantBaseline="central" fontSize={12} className="readout fill-neutral-500 dark:fill-neutral-400">{formatFigure(tick.value)}</text>
              </g>
            ))}
            {line.length > 1 && <path d={`${chartPath(line)} L ${line[line.length - 1].x} ${baseY} L ${line[0].x} ${baseY} Z`} fill={`url(#${wash})`} />}
            {chart.reference.length > 1 && (
              <path d={chartPath(chart.reference)} className="stroke-neutral-500 dark:stroke-neutral-400" strokeWidth={1.5} strokeDasharray="6 4" />
            )}
            {line.length > 1 && (
              <path d={chartPath(line)} stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
            )}
            {shown && <line x1={shown.x} x2={shown.x} y1={PAD.top - 8} y2={baseY} strokeDasharray="3 3" className="stroke-neutral-500 dark:stroke-neutral-400" />}
            {shown && <circle cx={shown.x} cy={shown.y} r={5} strokeWidth={2} fill="currentColor" className="stroke-ground" />}
          </svg>
        )}
        {width > 0 && shown && <ChartTip x={shown.x} top={PAD.top} width={width} value={figure(index)} note={formatDateShort(stat.points[index].date)} />}
      </div>
      <div aria-hidden="true" style={{ paddingLeft: PAD.left, paddingRight: PAD.right }} className={`mt-1 flex items-center text-[12px] font-medium text-neutral-500 dark:text-neutral-400 ${chart.end ? "justify-between" : "justify-center"}`}>
        <span>{chart.start}</span>
        {chart.referenceLabel && chart.end && <span>┄ {chart.referenceLabel}</span>}
        {chart.end && <span>{chart.end}</span>}
      </div>
    </div>
  );
}
