"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { nearestPoint } from "@/lib/chartReading";

/**
 * Reading a chart by pointing at it. The nearest point is picked as a mouse
 * moves or a finger taps or drags; arrow keys step through, Escape lets go.
 * Spread `props` on the plot, whose own pixels `points` are measured in.
 */
export function useChartCursor(points: ReadonlyArray<{ x: number }>, { label, describe, rest = points.length - 1 }: {
  label: string;
  describe: (index: number) => string;
  /** The point read out when nothing is picked. */
  rest?: number;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const active = picked !== null && picked < points.length ? picked : null;
  const current = active ?? rest;

  const pick = (e: PointerEvent<HTMLElement>) => setPicked(nearestPoint(points, e.clientX - e.currentTarget.getBoundingClientRect().left));
  const onKeyDown = (e: KeyboardEvent) => {
    const next =
      e.key === "ArrowLeft" || e.key === "ArrowDown" ? current - 1
      : e.key === "ArrowRight" || e.key === "ArrowUp" ? current + 1
      : e.key === "Home" ? 0
      : e.key === "End" ? points.length - 1
      : null;
    if (next !== null) {
      e.preventDefault();
      setPicked(Math.min(points.length - 1, Math.max(0, next)));
    } else if (e.key === "Escape" && active !== null) {
      e.stopPropagation();
      setPicked(null);
    }
  };

  return {
    active,
    props: {
      role: "slider" as const,
      tabIndex: 0,
      "aria-label": label,
      "aria-valuemin": 1,
      "aria-valuemax": points.length,
      "aria-valuenow": current + 1,
      "aria-valuetext": describe(current),
      onPointerDown: pick,
      onPointerMove: pick,
      // A lifted finger leaves its reading up; a mouse that left takes it away.
      onPointerLeave: (e: PointerEvent) => { if (e.pointerType === "mouse") setPicked(null); },
      onBlur: () => setPicked(null),
      onKeyDown,
      style: { touchAction: "pan-y" as const },
    },
  };
}

/**
 * The reading over the crosshair: the figure first, then the day it's from. It
 * sits above `top`, the plot's upper edge, so it never covers a point.
 */
export function ChartTip({ x, top, width, value, note }: { x: number; top: number; width: number; value: string; note: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg bg-neutral-950 px-2.5 py-1.5 text-white dark:bg-white dark:text-neutral-950"
      // Slides from left- to right-aligned across the plot, so it never leaves the card.
      style={{ left: x, top: top - 8, transform: `translate(-${width > 0 ? Math.min(100, Math.max(0, (x / width) * 100)) : 50}%, -100%)` }}
    >
      <span className="readout text-[13px] font-semibold">{value}</span>
      <span className="ml-2 text-[12px] opacity-75">{note}</span>
    </div>
  );
}
