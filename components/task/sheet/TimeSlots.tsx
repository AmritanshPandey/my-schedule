"use client";

import { useState } from "react";
import { IconClock, IconPlus, IconX } from "@tabler/icons-react";
import type { DraftSlot } from "@/lib/taskDraft";
import { parseTimeToMinutes } from "@/lib/timeUtils";
import TimeSlotEditor, { type FreeSlotsFor } from "./TimeSlotEditor";
import { lengthLabel, slotMinutes, slotRange } from "./slots";
import { PageLabel } from "./SheetPager";

export interface SlotEnv {
  freeLabel: string;
  freeSlots?: FreeSlotsFor;
  defaultMinutes?: number;
}

const byStart = (a: DraftSlot, b: DraftSlot) => (parseTimeToMinutes(a.startTime) ?? 0) - (parseTimeToMinutes(b.startTime) ?? 0);

/** "Time slots": each slot as a removable row (tap to edit), then the dashed "+ Add new time slot". */
export default function TimeSlots({ slots, onChange, env }: { slots: DraftSlot[]; onChange: (slots: DraftSlot[]) => void; env: SlotEnv }) {
  const [editing, setEditing] = useState<number | "new" | null>(null);

  function save(slot: DraftSlot) {
    const next = editing === "new" || editing === null ? [...slots, slot] : slots.map((s, i) => (i === editing ? slot : s));
    onChange([...next].sort(byStart));
    setEditing(null);
  }

  return (
    <div>
      <PageLabel>Time slots</PageLabel>
      <ul className="space-y-2.5">
        {slots.map((slot, i) => {
          const minutes = slotMinutes(slot);
          return (
            <li key={`${slot.startTime}-${slot.endTime}-${i}`} className="flex h-11 items-center rounded-full border border-neutral-200 bg-white dark:border-white/10 dark:bg-white/[0.04]">
              <button
                type="button"
                onClick={() => setEditing(i)}
                disabled={editing !== null}
                aria-label={`Edit time slot ${slotRange(slot)}`}
                className="flex h-full min-w-0 flex-1 items-center gap-2.5 rounded-full px-4 text-left text-[14px] font-semibold tabular-nums text-neutral-800 outline-none focus-visible:ring-2 focus-visible:ring-[#008236] dark:text-neutral-100 dark:focus-visible:ring-[#2FD46E]"
              >
                <IconClock size={18} strokeWidth={2} aria-hidden="true" className="shrink-0" />
                <span className="truncate">{slotRange(slot)}</span>
                {minutes !== null && <span className="shrink-0 font-medium text-neutral-600 dark:text-neutral-400">({lengthLabel(minutes)})</span>}
              </button>
              {/* Hidden while the editor is open: it holds a slot's index. */}
              {editing === null && <button
                type="button"
                onClick={() => onChange(slots.filter((_, j) => j !== i))}
                aria-label={`Remove time slot ${slotRange(slot)}`}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-neutral-700 hover:bg-black/[0.05] dark:text-neutral-300 dark:hover:bg-white/[0.08]"
              >
                <IconX size={18} strokeWidth={2} />
              </button>}
            </li>
          );
        })}
      </ul>

      {editing !== null ? (
        <div className="mt-3">
          <TimeSlotEditor
            key={String(editing)}
            initial={editing === "new" ? undefined : slots[editing]}
            defaultMinutes={env.defaultMinutes}
            freeLabel={env.freeLabel}
            freeSlots={env.freeSlots}
            onCancel={() => setEditing(null)}
            onSave={save}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing("new")}
          className={`flex h-12 w-full items-center justify-center gap-2 rounded-full border border-dashed border-neutral-300 text-[14px] font-semibold text-neutral-800 outline-none transition-colors hover:border-neutral-400 hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-[#008236] dark:border-white/20 dark:text-neutral-100 dark:hover:border-white/30 dark:hover:bg-white/[0.04] dark:focus-visible:ring-[#2FD46E] ${slots.length > 0 ? "mt-2.5" : ""}`}
        >
          <IconPlus size={18} strokeWidth={2.25} aria-hidden="true" />
          Add new time slot
        </button>
      )}
    </div>
  );
}
