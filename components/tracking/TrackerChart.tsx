"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { chartPath, figurePlaces, formatFigure, trackerChart } from "@/lib/trackerDisplay";
import type { TrackerStat } from "@/lib/trackerStats";
import { formatDateShort } from "@/lib/dateUtils";
import { ChartTip, useChartCursor } from "@/components/ui/useChartCursor";

const HEIGHT = 168;

/**
 * One tracker's line in ink, the plan (or target) dashed behind it. Point at it,
 * or use the arrow keys, to read any entry. Geometry: lib/trackerDisplay.
 */
export default function TrackerChart({ stat, path }: { stat: TrackerStat; path: ReadonlyArray<{ date: string; value: number }> | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const chart = trackerChart(stat, path, width || 320, HEIGHT);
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
  const logged = chart.line.length > 0;
  const shown = chart.line[cursor.active ?? chart.line.length - 1];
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
          <svg width={width} height={HEIGHT} aria-hidden="true" fill="none">
            {chart.reference.length > 1 && (
              <path d={chartPath(chart.reference)} className="stroke-[#8F8F8F] dark:stroke-[#8A8A8A]" strokeWidth={1.25} strokeDasharray="3 5" />
            )}
            {chart.line.length > 1 && (
              <path d={chartPath(chart.line)} className="stroke-neutral-950 dark:stroke-white" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
            )}
            {cursor.active !== null && <line x1={shown.x} x2={shown.x} y1={0} y2={HEIGHT} className="stroke-neutral-400 dark:stroke-neutral-500" />}
            {shown && <circle cx={shown.x} cy={shown.y} r={5} strokeWidth={2} className="fill-neutral-950 stroke-ground dark:fill-white" />}
          </svg>
        )}
        {cursor.active !== null && <ChartTip x={shown.x} top={6} width={width} value={figure(cursor.active)} note={formatDateShort(stat.points[cursor.active].date)} />}
      </div>
      <div aria-hidden="true" className={`mt-1 flex items-center text-[12px] font-medium text-neutral-500 dark:text-neutral-400 ${chart.end ? "justify-between" : "justify-center"}`}>
        <span>{chart.start}</span>
        {chart.referenceLabel && chart.end && <span>┄ {chart.referenceLabel}</span>}
        {chart.end && <span>{chart.end}</span>}
      </div>
    </div>
  );
}
