"use client";

import { useRef, useState, type ComponentType, type ReactNode } from "react";
import { animate, m, useMotionValue, useTransform, type MotionValue } from "framer-motion";
import { haptic } from "@/lib/haptics";

/** Same distance as ListTaskCard's swipe-to-complete. */
export const SWIPE_THRESHOLD = 72;
const MAX_DRAG = 100;

export type SwipeTone = "done" | "missed" | "neutral";

export interface SwipeAction {
  label: string;
  icon: ComponentType<{ size?: number; strokeWidth?: number }>;
  tone: SwipeTone;
  onCommit: () => void;
}

const TONE: Record<SwipeTone, { bg: string; text: string }> = {
  done: { bg: "bg-emerald-500/15 dark:bg-emerald-500/20", text: "text-emerald-700 dark:text-emerald-300" },
  missed: { bg: "bg-rose-500/15 dark:bg-rose-500/20", text: "text-rose-700 dark:text-rose-300" },
  neutral: { bg: "bg-neutral-200/80 dark:bg-white/[0.10]", text: "text-neutral-700 dark:text-neutral-200" },
};

function Reveal({ action, side, x }: { action: SwipeAction; side: "left" | "right"; x: MotionValue<number> }) {
  // `side` is where the mark sits: a swipe right uncovers the left edge.
  const sign = side === "left" ? 1 : -1;
  const opacity = useTransform(x, [0, sign * 24, sign * SWIPE_THRESHOLD], [0, 0, 1]);
  const scale = useTransform(x, [0, sign * SWIPE_THRESHOLD], [0.5, 1]);
  const { bg, text } = TONE[action.tone];
  const Icon = action.icon;
  return (
    <m.div
      aria-hidden="true"
      style={{ opacity }}
      className={`pointer-events-none absolute inset-0 flex items-center rounded-2xl ${bg} ${side === "left" ? "justify-start pl-4" : "justify-end pr-4"}`}
    >
      <m.span style={{ scale }} className={`flex items-center gap-1.5 text-[14px] font-bold ${text}`}>
        <Icon size={16} strokeWidth={2.6} />
        {action.label}
      </m.span>
    </m.div>
  );
}

/**
 * A card you swipe to act on: right for one action (done), left for another
 * (missed). Past the threshold the action's mark fades in behind the card and
 * a haptic ticks; releasing there commits, anywhere short of it springs back
 * with nothing changed. Either side can be left out. Vertical scrolling is
 * untouched (`touch-action: pan-y`), and a drag never also counts as a tap.
 */
export default function SwipeActions({
  right,
  left,
  children,
  className = "",
}: {
  /** Swipe right (finger moves right) to commit. */
  right?: SwipeAction | null;
  /** Swipe left (finger moves left) to commit. */
  left?: SwipeAction | null;
  children: ReactNode;
  className?: string;
}) {
  const x = useMotionValue(0);
  const armed = useRef<"right" | "left" | null>(null);
  const dragged = useRef(false);
  const enabled = !!(right || left);
  // While the card moves it stays inside its own column: unclipped, it would
  // slide over whatever sits beside it (the timeline's status circle).
  // Clipped only then, so a resting card keeps its shadow.
  const [swiping, setSwiping] = useState(false);

  const zoneOf = (value: number) => (value >= SWIPE_THRESHOLD && right ? "right" : value <= -SWIPE_THRESHOLD && left ? "left" : null);

  return (
    <div
      className={`relative ${swiping ? "overflow-hidden rounded-2xl" : ""} ${className}`}
      onClickCapture={(e) => {
        if (!dragged.current) return;
        dragged.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {right && <Reveal action={right} side="left" x={x} />}
      {left && <Reveal action={left} side="right" x={x} />}
      <m.div
        // Same element whether or not it can swipe, so toggling never remounts the card.
        drag={enabled ? "x" : false}
        dragConstraints={{ left: left ? -MAX_DRAG : 0, right: right ? MAX_DRAG : 0 }}
        dragElastic={{ left: left ? 0.05 : 0, right: right ? 0.05 : 0 }}
        dragMomentum={false}
        dragDirectionLock
        onDragStart={() => { dragged.current = true; setSwiping(true); }}
        onDrag={() => {
          const zone = zoneOf(x.get());
          if (zone !== armed.current) {
            armed.current = zone;
            if (zone) haptic("light");
          }
        }}
        onDragEnd={() => {
          const zone = zoneOf(x.get());
          armed.current = null;
          animate(x, 0, { type: "spring", stiffness: 400, damping: 30, onComplete: () => setSwiping(false) });
          // A drag that ends off the card fires no click; don't let the flag
          // swallow the next real tap.
          window.setTimeout(() => { dragged.current = false; }, 0);
          const action = zone === "right" ? right : zone === "left" ? left : null;
          if (action) {
            haptic("medium");
            action.onCommit();
          }
        }}
        style={{ x, touchAction: "pan-y" }}
        className="relative"
      >
        {children}
      </m.div>
    </div>
  );
}
