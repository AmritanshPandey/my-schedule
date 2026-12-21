"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { chartPath, trackerChart } from "@/lib/trackerDisplay";
import type { TrackerStat } from "@/lib/trackerStats";

const HEIGHT = 168;

/** One tracker's line in ink, the plan (or target) dashed behind it. Geometry: lib/trackerDisplay. */
export default function TrackerChart({ stat, path }: { stat: TrackerStat; path: ReadonlyArray<{ date: string; value: number }> | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const chart = trackerChart(stat, path, width || 320, HEIGHT);
  const drawn = chart !== null;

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
  const last = chart.line[chart.line.length - 1];
  return (
    <div role="img" aria-label={chart.summary}>
      <div ref={box} style={{ height: HEIGHT }} className="overflow-hidden">
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true" fill="none">
            {chart.reference.length > 1 && (
              <path d={chartPath(chart.reference)} className="stroke-[#8F8F8F] dark:stroke-[#8A8A8A]" strokeWidth={1.25} strokeDasharray="3 5" />
            )}
            {chart.line.length > 1 && (
              <path d={chartPath(chart.line)} className="stroke-neutral-950 dark:stroke-white" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" />
            )}
            {last && <circle cx={last.x} cy={last.y} r={4.5} className="fill-neutral-950 dark:fill-white" />}
          </svg>
        )}
      </div>
      <div aria-hidden="true" className={`mt-1 flex items-center text-[12px] font-medium text-neutral-500 dark:text-neutral-400 ${chart.end ? "justify-between" : "justify-center"}`}>
        <span>{chart.start}</span>
        {chart.referenceLabel && chart.end && <span>┄ {chart.referenceLabel}</span>}
        {chart.end && <span>{chart.end}</span>}
      </div>
    </div>
  );
}
