"use client";

import { haptic } from "@/lib/haptics";

interface AllDayRowProps {
  on: boolean;
  onChange: (on: boolean) => void;
  /** "This day only" on an all-day task: shown on, not changeable. */
  readOnly?: boolean;
}

/** "All day" switch: the task lasts the whole day, so no time slots. The whole
 *  row is the switch (a ≥44px target); the track inside is purely visual. */
export default function AllDayRow({ on, onChange, readOnly }: AllDayRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="All day"
      aria-readonly={readOnly || undefined}
      onClick={() => { if (readOnly) return; haptic("light"); onChange(!on); }}
      className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
    >
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold text-neutral-900 dark:text-white">All day</span>
        <span className="mt-0.5 block text-[13px] text-neutral-600 dark:text-neutral-400">{readOnly ? "This day stays all day." : "The task lasts the whole day."}</span>
      </span>
      <span
        aria-hidden="true"
        className={`relative h-[26px] w-[44px] shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-[#00A63E]" : "bg-neutral-200 dark:bg-white/[0.12]"}`}
      >
        <span className={`absolute top-[3px] h-5 w-5 rounded-full bg-white transition-[left] duration-200 ${on ? "left-[21px]" : "left-[3px]"}`} />
      </span>
    </button>
  );
}
