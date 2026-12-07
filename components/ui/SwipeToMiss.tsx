"use client";

import { useRef, type ReactNode } from "react";
import { animate, m, useMotionValue, useTransform } from "framer-motion";
import { IconX } from "@tabler/icons-react";
import { haptic } from "@/lib/haptics";

/** Same distance as ListTaskCard's swipe-to-complete, mirrored. */
export const SWIPE_MISS_THRESHOLD = 72;

/**
 * Swipe a card left to mark it missed: the mirror of ListTaskCard's
 * swipe-right-to-complete. Past the threshold a "Missed" mark fades in behind
 * the card and a haptic ticks; releasing there commits, anywhere short of it
 * springs back with nothing changed. Vertical scrolling is untouched
 * (`touch-action: pan-y`), and the card's own taps still work.
 */
export default function SwipeToMiss({
  enabled,
  onMiss,
  children,
  className = "",
}: {
  enabled: boolean;
  onMiss: () => void;
  children: ReactNode;
  className?: string;
}) {
  const dragX = useMotionValue(0);
  const revealOpacity = useTransform(dragX, [0, -24, -SWIPE_MISS_THRESHOLD], [0, 0, 1]);
  const revealScale = useTransform(dragX, [0, -SWIPE_MISS_THRESHOLD], [0.5, 1]);
  const armed = useRef(false);
  // A drag ends with a click on whatever is under the finger; it must not
  // also open the card.
  const dragged = useRef(false);

  return (
    <div
      className={`relative ${className}`}
      onClickCapture={(e) => {
        if (!dragged.current) return;
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {enabled && <m.div
        aria-hidden="true"
        style={{ opacity: revealOpacity }}
        className="pointer-events-none absolute inset-0 flex items-center justify-end rounded-2xl bg-rose-500/15 pr-4 dark:bg-rose-500/20"
      >
        <m.span style={{ scale: revealScale }} className="flex items-center gap-1.5 text-[13px] font-bold text-rose-700 dark:text-rose-300">
          <IconX size={16} strokeWidth={2.6} />
          Missed
        </m.span>
      </m.div>}
      <m.div
        // Same element whether or not it can swipe, so toggling never remounts the card.
        drag={enabled ? "x" : false}
        dragConstraints={{ left: -100, right: 0 }}
        dragElastic={{ left: 0.05, right: 0 }}
        dragMomentum={false}
        dragDirectionLock
        onDragStart={() => { dragged.current = true; }}
        onDrag={() => {
          const past = dragX.get() <= -SWIPE_MISS_THRESHOLD;
          if (past !== armed.current) {
            armed.current = past;
            if (past) haptic("light");
          }
        }}
        onDragEnd={() => {
          const commit = dragX.get() <= -SWIPE_MISS_THRESHOLD;
          armed.current = false;
          animate(dragX, 0, { type: "spring", stiffness: 400, damping: 30 });
          // A drag that ends off the card fires no click; don't let the flag
          // swallow the next real tap.
          window.setTimeout(() => { dragged.current = false; }, 0);
          if (commit) {
            haptic("medium");
            onMiss();
          }
        }}
        style={{ x: dragX, touchAction: "pan-y" }}
        className="relative"
      >
        {children}
      </m.div>
    </div>
  );
}
