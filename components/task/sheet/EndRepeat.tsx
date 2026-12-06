"use client";

import { IconMinus, IconPlus } from "@tabler/icons-react";
import DateInput from "@/components/ui/DateInput";
import IconButton from "@/components/ui/IconButton";
import { choiceChipClass } from "@/components/ui/FormChips";
import type { RepeatEnd } from "@/lib/taskDraft";
import { PageLabel } from "./SheetPager";

const KINDS = [
  { kind: "never", label: "Never" },
  { kind: "on", label: "On date" },
  { kind: "after", label: "After" },
] as const;

/** "End repeat": Never / On date (a date row) / After (a count stepper). */
export default function EndRepeat({ value, startISO, onChange }: { value: RepeatEnd; startISO: string; onChange: (end: RepeatEnd) => void }) {
  function pick(kind: RepeatEnd["kind"]) {
    if (kind === value.kind) return;
    if (kind === "never") onChange({ kind: "never" });
    else if (kind === "on") onChange({ kind: "on", dateISO: startISO });
    else onChange({ kind: "after", count: 4 });
  }

  return (
    <div>
      <PageLabel id="end-repeat-label">End repeat</PageLabel>
      <div role="radiogroup" aria-labelledby="end-repeat-label" className="grid grid-cols-3 gap-2">
        {KINDS.map(({ kind, label }) => (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={value.kind === kind}
            onClick={() => pick(kind)}
            className={`${choiceChipClass(value.kind === kind)} w-full`}
          >
            {label}
          </button>
        ))}
      </div>
      {value.kind === "on" && (
        <div className="mt-3">
          <DateInput value={value.dateISO} min={startISO} onChange={(v) => v && onChange({ kind: "on", dateISO: v })} ariaLabel="End repeat on" />
        </div>
      )}
      {value.kind === "after" && (
        <div className="mt-3 flex items-center gap-3">
          <IconButton label="Fewer times" size="lg" onClick={() => onChange({ kind: "after", count: Math.max(1, value.count - 1) })} disabled={value.count <= 1}>
            <IconMinus size={18} strokeWidth={2.5} />
          </IconButton>
          <span aria-live="polite" className="min-w-[88px] text-center text-[15px] font-semibold tabular-nums text-neutral-900 dark:text-white">
            {value.count} {value.count === 1 ? "time" : "times"}
          </span>
          <IconButton label="More times" size="lg" onClick={() => onChange({ kind: "after", count: Math.min(365, value.count + 1) })}>
            <IconPlus size={18} strokeWidth={2.5} />
          </IconButton>
        </div>
      )}
    </div>
  );
}
