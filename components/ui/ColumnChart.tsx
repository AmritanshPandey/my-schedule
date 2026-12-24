"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { formatFigure } from "@/lib/trackerDisplay";
import { ChartTip, useChartCursor } from "@/components/ui/useChartCursor";

const PLOT = 112;
/** Room above the bars for the reading. */
const TOP = 40;
const GUTTER = 44;

export interface Column {
  key: string;
  value: number;
  /** The reading's figure and the day or week it's from. */
  figure: string;
  note: string;
  /** Said aloud when this column is picked. */
  spoken: string;
  /** Under the column; leave empty to skip it. */
  tick?: string;
}

/**
 * Columns over time in the progress green: one is strong, the rest are pale. The
 * latest is strong at rest; pointing at another, or the arrow keys, picks it.
 */
export default function ColumnChart({ columns, scale, unit = "", average, label, children }: {
  /** Oldest first; the last is the current one. */
  columns: readonly Column[];
  scale: readonly number[];
  /** Set right after the scale's figures: "%". */
  unit?: string;
  average?: number;
  label: string;
  /** What sits under the chart, told which column is being read. */
  children?: (index: number) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    setWidth(el.clientWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const top = scale[scale.length - 1];
  const centres = columns.map((_, i) => ({ x: GUTTER + ((i + 0.5) / columns.length) * Math.max(0, width - GUTTER) }));
  const cursor = useChartCursor(centres, { label, describe: (i) => columns[i]?.spoken ?? "" });
  const shown = cursor.active ?? columns.length - 1;
  const column = columns[shown];
  const heightOf = (value: number) => Math.max(2, Math.min(1, value / top) * PLOT);

  return (
    <>
      <div ref={box} {...cursor.props} className="relative cursor-crosshair rounded-lg" style={{ ...cursor.props.style, height: TOP + PLOT }}>
        {scale.map((value) => (
          <span key={value} aria-hidden="true" className="pointer-events-none absolute inset-x-0 flex -translate-y-1/2 items-center" style={{ top: TOP + PLOT * (1 - value / top) }}>
            <span className="readout shrink-0 pr-2 text-right text-[12px] leading-4 text-neutral-500 dark:text-neutral-400" style={{ width: GUTTER }}>{formatFigure(value)}{unit}</span>
            <span className={`flex-1 border-t ${value === 0 ? "border-neutral-300 dark:border-white/20" : "border-dashed border-neutral-200 dark:border-white/[0.12]"}`} />
          </span>
        ))}
        <div aria-hidden="true" className="absolute inset-y-0 right-0 flex items-end" style={{ left: GUTTER }}>
          {columns.map((c, i) => (
            <div key={c.key} className="flex h-full flex-1 items-end justify-center">
              {c.value > 0 && (
                <span
                  className={`animate-bar-rise w-3/5 max-w-6 rounded-t-[4px] transition-colors duration-150 motion-reduce:transition-none ${
                    i === shown ? "bg-emerald-600 dark:bg-emerald-500" : "bg-emerald-600/25 dark:bg-emerald-500/30"
                  }`}
                  style={{ height: heightOf(c.value), animationDelay: `${i * 30}ms` }}
                />
              )}
            </div>
          ))}
        </div>
        {average !== undefined && (
          <span aria-hidden="true" className="pointer-events-none absolute right-0 border-t-[1.5px] border-dashed border-neutral-500 dark:border-neutral-400" style={{ left: GUTTER, bottom: (average / top) * PLOT }} />
        )}
        {width > 0 && column && (
          <>
            <span aria-hidden="true" className="pointer-events-none absolute border-l border-dashed border-neutral-500 dark:border-neutral-400" style={{ left: centres[shown].x, top: TOP - 8, height: Math.max(0, 8 + PLOT - (column.value > 0 ? heightOf(column.value) : 0)) }} />
            <ChartTip x={centres[shown].x} top={TOP} width={width} value={column.figure} note={column.note} />
          </>
        )}
      </div>
      {columns.some((c) => c.tick) && (
        <div aria-hidden="true" className="mt-1.5 flex h-4 text-[12px] font-medium leading-4 text-neutral-500 dark:text-neutral-400" style={{ paddingLeft: GUTTER }}>
          {columns.map((c) => <span key={c.key} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">{c.tick}</span>)}
        </div>
      )}
      {children?.(shown)}
    </>
  );
}
