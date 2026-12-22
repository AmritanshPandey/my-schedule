"use client";

import { m } from "framer-motion";
import { TRANSITION_DATA } from "@/lib/motion";

interface ProgressBarProps {
  /** Fill amount, 0–100. */
  pct: number;
  /** Track height in px (default 6). */
  height?: number;
  /** Tailwind class(es) for the fill colour (default brand green). Ignored when `fillColor` is set. */
  fillClassName?: string;
  /** Explicit fill colour (hex/rgb) — for plan/category colours. Overrides `fillClassName`. */
  fillColor?: string;
  /** Corner rounding for both track and fill (default fully rounded). */
  rounded?: string;
  /** Show a thin sliver for small non-zero values so progress is always visible (default true). */
  minVisible?: boolean;
  /** Animate width changes (default true). */
  animate?: boolean;
  /** Also animate the initial fill from 0 on mount (metric-card entrances). */
  animateOnMount?: boolean;
  /** Extra wrapper classes (e.g. width, margins). */
  className?: string;
  /** Extend/override the track background. */
  trackClassName?: string;
  /**
   * Live progress (today's run, the plan in motion): the fill carries the
   * signal glow. Keep it to the one bar per screen that is happening now.
   */
  live?: boolean;
}

/**
 * The one progress bar used across the app. Unified track —
 * `neutral-200` in light, `white/10` in dark — with a colour fill on top.
 */
export default function ProgressBar({
  pct,
  height = 6,
  fillClassName = "bg-emerald-500",
  fillColor,
  rounded = "rounded-full",
  minVisible = true,
  animate = true,
  animateOnMount = false,
  className = "",
  trackClassName = "",
  live = false,
}: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(100, pct));
  const width = clamped <= 0 ? 0 : minVisible ? Math.max(clamped, 6) : clamped;

  return (
    <div
      // A live bar lets its glow spill past the track; the fill never exceeds it.
      className={`relative w-full ${live ? "" : "overflow-hidden"} bg-neutral-200 dark:bg-white/10 ${rounded} ${trackClassName} ${className}`}
      style={{ height }}
    >
      <m.div
        data-signal={live ? "" : undefined}
        className={`absolute inset-y-0 left-0 ${rounded} ${fillColor ? "" : fillClassName} ${live ? "shadow-signal" : ""}`}
        style={fillColor ? { backgroundColor: fillColor } : undefined}
        initial={animateOnMount ? { width: 0 } : false}
        animate={{ width: `${width}%` }}
        transition={animate ? TRANSITION_DATA : { duration: 0 }}
      />
    </div>
  );
}
