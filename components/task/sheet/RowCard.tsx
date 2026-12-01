"use client";

import { forwardRef, type ReactNode } from "react";
import { IconChevronRight } from "@tabler/icons-react";
import type { Chip } from "@/lib/taskDraft";
import ChipList from "./ChipList";

interface RowCardProps {
  icon: ReactNode;
  title: string;
  /** Shown while nothing is set. */
  subtitle: string;
  chips?: Chip[];
  /** Marks every chip as a suggestion (a time read from the title). */
  guessed?: boolean;
  onClick: () => void;
}

/** One of the main page's rows: what it is, what's set, and a way in. */
const RowCard = forwardRef<HTMLButtonElement, RowCardProps>(function RowCard(
  { icon, title, subtitle, chips = [], guessed, onClick },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className="flex min-h-[64px] w-full items-center gap-3.5 rounded-2xl border border-neutral-200/70 bg-neutral-50 px-4 py-3.5 text-left outline-none transition-colors hover:border-neutral-300 hover:bg-neutral-100/70 focus-visible:ring-2 focus-visible:ring-[#008236] dark:border-white/[0.07] dark:bg-white/[0.04] dark:hover:border-white/15 dark:hover:bg-white/[0.06] dark:focus-visible:ring-[#2FD46E]"
    >
      <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center text-neutral-800 dark:text-neutral-200">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold text-neutral-900 dark:text-white">{title}</span>
        {chips.length > 0 ? (
          <ChipList chips={chips} guessed={guessed} />
        ) : (
          <span className="mt-0.5 block text-[13px] text-neutral-600 dark:text-neutral-400">{subtitle}</span>
        )}
      </span>
      <IconChevronRight size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-neutral-700 dark:text-neutral-300" />
    </button>
  );
});

export default RowCard;
