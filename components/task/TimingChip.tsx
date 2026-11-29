"use client";

import { IconCheck, IconX } from "@tabler/icons-react";

/**
 * What the form understood from the end of the title ("6:00–7:00 AM · Mo We
 * Fr"), with ✕ to put the time and days back. Shown only while that text is
 * what set them; the text leaves the title only on save.
 */
export default function TimingChip({ label, onUndo }: { label: string; onUndo: () => void }) {
  return (
    <div
      aria-live="polite"
      className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-600/25 bg-emerald-50 py-1 pl-3 pr-1 text-[13px] font-semibold text-emerald-800 dark:border-emerald-400/25 dark:bg-emerald-500/10 dark:text-emerald-200"
    >
      <IconCheck size={14} strokeWidth={2.5} aria-hidden="true" />
      <span className="min-w-0 truncate tabular-nums">{label}</span>
      <button
        type="button"
        onClick={onUndo}
        aria-label="Undo time from title"
        className="-my-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-emerald-700 hover:bg-emerald-600/10 dark:text-emerald-300 dark:hover:bg-emerald-400/10"
      >
        <IconX size={15} strokeWidth={2.5} />
      </button>
    </div>
  );
}
