"use client";

import { useEffect, useRef } from "react";
import { IconChevronRight, IconMinus, IconPlus } from "@tabler/icons-react";
import type { LoggedSet } from "@/lib/useScheduleDB";
import { haptic } from "@/lib/haptics";

const fmt = (n: number | undefined) => (n == null ? "–" : String(n));

/**
 * One figure with − and + either side (web port of the native Stepper).
 * Holding a button keeps stepping, slowly at first.
 */
function Stepper({ label, value, unit, step, onStep }: { label: string; value: number | undefined; unit?: string; step: number; onStep: (delta: number) => void }) {
  const latest = useRef(onStep);
  latest.current = onStep;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A hold already stepped: the click that ends it mustn't step again.
  const held = useRef(false);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  function startHold(delta: number) {
    stop();
    held.current = false;
    const tick = (wait: number) => {
      timer.current = setTimeout(() => {
        held.current = true;
        latest.current(delta);
        tick(Math.max(70, wait * 0.8));
      }, wait);
    };
    tick(500);
  }
  const shown = `${fmt(value)}${unit && value != null ? ` ${unit}` : ""}`;
  const showUnit = !!unit && value != null;
  const button = (delta: number, name: string, icon: React.ReactNode) => (
    <button
      type="button"
      aria-label={`${name} ${label.toLowerCase()}`}
      onPointerDown={() => startHold(delta)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onClick={() => {
        if (held.current) {
          held.current = false;
          return;
        }
        haptic("light");
        onStep(delta);
      }}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-neutral-900 outline-none transition-colors hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-[#008236] active:bg-neutral-200 dark:bg-white/[0.08] dark:text-white dark:hover:bg-white/[0.12] dark:focus-visible:ring-[#2FD46E] dark:active:bg-white/[0.16]"
    >
      {icon}
    </button>
  );
  return (
    <div className="flex min-w-0 flex-1 items-center justify-between rounded-[22px] bg-neutral-100 p-2 dark:bg-white/[0.05]">
      {button(-step, "Less", <IconMinus size={18} strokeWidth={2.4} />)}
      <div className="min-w-0 flex-1 text-center" aria-live="polite">
        <p className="whitespace-nowrap text-[22px] font-extrabold tabular-nums text-neutral-950 dark:text-white" aria-label={shown}>
          {fmt(value)}
          {showUnit && <span className="ml-0.5 text-[14px] font-bold text-neutral-500 dark:text-neutral-400">{unit}</span>}
        </p>
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">{label}</p>
      </div>
      {button(step, "More", <IconPlus size={18} strokeWidth={2.4} />)}
    </div>
  );
}

/**
 * The current set: its reps and weight to nudge, a dot per set, and the way
 * into the whole table (to fix an earlier set or add a warm-up).
 */
export default function FocusSetPanel({
  sets,
  currentSet,
  setLabel,
  rounds,
  showWeight,
  weightUnit,
  weightStep,
  onAdjust,
  onOpenAll,
}: {
  sets: LoggedSet[];
  currentSet: number;
  setLabel: string;
  rounds: boolean;
  showWeight: boolean;
  weightUnit: string;
  weightStep: number;
  onAdjust: (field: "reps" | "weight", delta: number) => void;
  onOpenAll: () => void;
}) {
  const current = currentSet === -1 ? undefined : sets[currentSet];
  const doneCount = sets.filter((s) => s.done).length;
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={onOpenAll}
        aria-label={`${rounds ? "All rounds" : "All sets"}: ${doneCount} of ${sets.length} done`}
        className="flex min-h-[44px] items-center gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E]"
      >
        <span className="text-[15px] font-bold tabular-nums text-neutral-900 dark:text-white">{setLabel || (rounds ? "All rounds done" : "All sets done")}</span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" aria-hidden="true">
          {sets.map((s, i) => (
            <span
              key={i}
              className={`h-2.5 w-2.5 rounded-full ${
                s.done ? "bg-green-600 dark:bg-green-500" : i === currentSet ? "border-2 border-neutral-900 dark:border-white" : "bg-neutral-200 dark:bg-white/15"
              }`}
            />
          ))}
        </span>
        <span className="flex items-center text-[14px] font-semibold text-neutral-600 dark:text-neutral-300">
          {rounds ? "All rounds" : "All sets"}
          <IconChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
        </span>
      </button>
      {!rounds && current && (
        <div className="flex gap-2.5">
          <Stepper label="Reps" value={current.reps} step={1} onStep={(d) => onAdjust("reps", d)} />
          {showWeight && <Stepper label="Weight" value={current.weight} unit={weightUnit} step={weightStep} onStep={(d) => onAdjust("weight", d)} />}
        </div>
      )}
    </div>
  );
}
