"use client";

import { memo } from "react";
import { useNowMinutes } from "@/lib/timeline/useNowMinutes";
import { getNowOnTimeline } from "@/lib/timeline/displayWindow";

interface CurrentTimeLayerProps {
  activeDay: string;
  todayKey: string;
  timelineStartMinutes: number;
  timelineEndMinutes: number;
  timelineTopPadding: number;
  hourHeight: number;
}

/**
 * Renders the red "now" indicator line on the timeline.
 * Owns its own 30-second interval so the parent never re-renders for time ticks.
 */
function CurrentTimeLayerInner({
  activeDay,
  todayKey,
  timelineStartMinutes,
  timelineEndMinutes,
  timelineTopPadding,
  hourHeight,
}: CurrentTimeLayerProps) {
  const nowMinutes = getNowOnTimeline(
    useNowMinutes(),
    timelineStartMinutes,
    timelineEndMinutes,
  );

  // null = the clock is outside the visible window (e.g. 1 AM on a day that
  // starts at 3 AM), so there is no honest place to draw the line.
  if (activeDay !== todayKey || nowMinutes === null) return null;

  const top = timelineTopPadding + ((nowMinutes - timelineStartMinutes) / 60) * hourHeight;

  return (
    <div
      className="pointer-events-none absolute left-0 right-0 z-30 flex items-center"
      style={{ top }}
    >
      <div className="relative shrink-0 flex h-3 w-3 items-center justify-center -ml-[5px]">
        <span className="absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-60 motion-safe:animate-ping" />
        <span className="relative h-2 w-2 rounded-full bg-green-600 dark:bg-green-400" />
      </div>
      <div data-signal="" className="h-[1.5px] flex-1 bg-green-600 shadow-signal dark:bg-green-400" />
    </div>
  );
}

export const CurrentTimeLayer = memo(CurrentTimeLayerInner);
