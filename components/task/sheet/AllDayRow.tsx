"use client";

import Toggle from "@/components/ui/Toggle";

interface AllDayRowProps {
  on: boolean;
  onChange: (on: boolean) => void;
}

/** "All day" switch: the task lasts the whole day, so no time slots. */
export default function AllDayRow({ on, onChange }: AllDayRowProps) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-neutral-900 dark:text-white">All day</p>
        <p className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">The task lasts the whole day.</p>
      </div>
      <Toggle on={on} onChange={onChange} label="All day" />
    </div>
  );
}
