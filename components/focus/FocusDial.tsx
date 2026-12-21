"use client";

import { useRef } from "react";
import type { FocusDialView } from "@/lib/focusView";

const VIEW = 300;
const STROKE = 16;
const PAD = 8;
const R = (VIEW - STROKE) / 2 - PAD;
const C = 2 * Math.PI * R;
const CENTER = VIEW / 2;
/** The gap between segments, in degrees. */
const GAP = 4;

/** A point on the ring, 0° at twelve o'clock, running clockwise. */
function polar(deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: CENTER + R * Math.cos(a), y: CENTER + R * Math.sin(a) };
}

function arcPath(from: number, to: number): string {
  const p0 = polar(from);
  const p1 = polar(to);
  return `M ${p0.x} ${p0.y} A ${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${p1.x} ${p1.y}`;
}

/**
 * The focus dial (web port of the native FocusDial): segments when it counts
 * something, a smooth arc when it is a clock. Done is green — progress — and
 * rest is ink. A button: pressing it pauses or resumes.
 */
export default function FocusDial({ dial, running, onToggle }: { dial: FocusDialView; running: boolean; onToggle: () => void }) {
  const fraction = Math.max(0, Math.min(1, dial.fraction));
  // A lap (a new minute) or a reset jumps instead of sweeping backwards round the dial.
  const last = useRef(fraction);
  const jump = fraction < last.current - 0.25 || !running;
  last.current = fraction;

  const rest = dial.tone === "rest";
  const accent = rest ? "stroke-neutral-950 dark:stroke-white" : "stroke-[#00A63E] dark:stroke-[#2FD46E]";
  const track = "stroke-black/[0.07] dark:stroke-white/10";
  const glide = jump ? "" : "transition-[stroke-dashoffset,transform] duration-1000 ease-linear motion-reduce:transition-none";
  const dim = running ? "" : "opacity-50";
  const segments = dial.segments;

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={dial.a11y}
      aria-description={running ? "Press to pause" : "Press to resume"}
      data-testid="focus-dial"
      className="relative mx-auto block aspect-square w-[min(76vw,300px)] rounded-full outline-none transition-transform focus-visible:ring-2 focus-visible:ring-[#008236] focus-visible:ring-offset-4 active:scale-[0.98] motion-reduce:transition-none dark:focus-visible:ring-[#2FD46E] dark:focus-visible:ring-offset-neutral-950 lg:w-[360px]"
    >
      <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="absolute inset-0 h-full w-full" aria-hidden="true">
        {segments != null ? (
          Array.from({ length: segments }, (_, i) => {
            const span = 360 / segments;
            const gap = segments > 1 ? GAP : 0;
            const from = i * span + gap / 2;
            const to = (i + 1) * span - gap / 2 - (segments === 1 ? 0.01 : 0);
            return (
              <path
                key={i}
                d={arcPath(from, to)}
                className={i < dial.filled ? `${accent} ${dim}` : track}
                strokeWidth={STROKE}
                strokeLinecap={segments > 1 ? "butt" : "round"}
                fill="none"
              />
            );
          })
        ) : (
          <>
            <circle cx={CENTER} cy={CENTER} r={R} className={track} strokeWidth={STROKE} fill="none" />
            <circle
              cx={CENTER}
              cy={CENTER}
              r={R}
              className={`${accent} ${dim} ${glide}`}
              strokeWidth={STROKE}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${C} ${C}`}
              strokeDashoffset={C * (1 - fraction)}
              transform={`rotate(-90 ${CENTER} ${CENTER})`}
            />
            {fraction > 0 && (
              // The arc's head: a ringed dot riding its end, so a clock reads as moving.
              <g className={glide} style={{ transform: `rotate(${fraction * 360}deg)`, transformOrigin: `${CENTER}px ${CENTER}px` }}>
                <circle cx={CENTER} cy={PAD + STROKE / 2} r={(STROKE + 6) / 2 - 2} className={`fill-white dark:fill-neutral-950 ${accent} ${dim}`} strokeWidth={4} />
              </g>
            )}
          </>
        )}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center px-12 text-center" aria-hidden="true">
        <span
          className={`text-[12px] font-bold uppercase tracking-[0.14em] ${
            running && !rest ? "text-[#008236] dark:text-[#2FD46E]" : "text-neutral-500 dark:text-neutral-400"
          }`}
        >
          {dial.label}
        </span>
        <span className="mt-1 flex items-baseline">
          <span className="text-[64px] font-extrabold leading-none tracking-[-2px] tabular-nums text-neutral-950 dark:text-white lg:text-[76px]">{dial.value}</span>
          {dial.of && <span className="ml-0.5 text-[26px] font-bold tabular-nums text-neutral-400 dark:text-neutral-500">{dial.of}</span>}
        </span>
        {dial.sub && <span className="mt-2 max-w-full truncate text-[15px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">{dial.sub}</span>}
      </span>
    </button>
  );
}
