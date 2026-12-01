"use client";

import { IconSparkles } from "@tabler/icons-react";
import { accentStyles } from "@/lib/colorSystem";
import { iconGlyph } from "@/components/SectionIcons";
import type { Chip } from "@/lib/taskDraft";

/**
 * A row card's summary: small display-only tags (DESIGN.md "Chips": display
 * tags may stay smaller than choice chips). A category chip carries its own
 * colour and icon; a guessed value carries a sparkle so it reads as a
 * suggestion, not something the user set.
 */
export default function ChipList({ chips, guessed = false }: { chips: Chip[]; guessed?: boolean }) {
  if (chips.length === 0) return null;
  return (
    <ul className="mt-1.5 flex flex-wrap gap-1.5">
      {chips.map((chip, i) => {
        const accent = chip.tone === "category" && chip.color ? accentStyles(chip.color) : null;
        const Glyph = chip.tone === "category" && chip.icon ? iconGlyph(chip.icon) : null;
        const isGuessed = guessed || chip.guessed;
        return (
          <li
            key={`${chip.label}-${i}`}
            className={`inline-flex h-7 max-w-full items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold tabular-nums ${
              accent
                ? `${accent.border} ${accent.text} ${accent.tint}`
                : "border-neutral-300 text-neutral-700 dark:border-white/15 dark:text-neutral-200"
            }`}
          >
            {Glyph && <Glyph size={13} strokeWidth={2} aria-hidden="true" className="shrink-0" />}
            <span className="truncate">{chip.label}</span>
            {isGuessed && (
              <>
                <IconSparkles size={12} strokeWidth={2} aria-hidden="true" className="shrink-0 text-emerald-700 dark:text-emerald-300" />
                <span className="sr-only">(suggested)</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
