"use client";

import { useEffect, useRef, useState } from "react";
import { IconCalendar, IconCopy, IconDotsVertical, IconTrash } from "@tabler/icons-react";
import IconButton from "@/components/ui/IconButton";
import WeekdayPicker from "@/components/ui/WeekdayPicker";
import { DAY_FULL_LABELS, type DayKey } from "@/lib/scheduleConstants";
import type { DayGroup } from "@/lib/taskDraft";
import AllDayRow from "./AllDayRow";
import TimeSlots, { type SlotEnv } from "./TimeSlots";
import { inWeekOrder, slotRange } from "./slots";

function groupTitle(g: DayGroup): string {
  const days = inWeekOrder(g.days).map((d) => DAY_FULL_LABELS[d].slice(0, 3)).join(", ") || "No days yet";
  const times = g.allDay ? "Any time" : g.slots.length === 1 ? slotRange(g.slots[0]) : g.slots.length === 0 ? "No time yet" : `${g.slots.length} time slots`;
  return `${days} · ${times}`;
}

interface DayGroupCardProps {
  group: DayGroup;
  /** Weekdays already in another group. */
  takenDays: DayKey[];
  slotEnv: SlotEnv;
  onChange: (group: DayGroup) => void;
  onDuplicate: () => void;
  onDelete?: () => void;
}

/** One Custom group: its weekdays and its own time slots, with a ⋮ menu (duplicate, delete). */
export default function DayGroupCard({ group, takenDays, slotEnv, onChange, onDuplicate, onDelete }: DayGroupCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setMenuOpen(false); }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc, true); };
  }, [menuOpen]);

  return (
    <section aria-label={groupTitle(group)} className="space-y-4 rounded-2xl border border-neutral-200/70 bg-neutral-50 p-4 dark:border-white/[0.07] dark:bg-white/[0.04]">
      <div className="flex items-center gap-2.5">
        <IconCalendar size={20} strokeWidth={2} aria-hidden="true" className="shrink-0 text-neutral-800 dark:text-neutral-200" />
        <p className="min-w-0 flex-1 truncate text-[16px] font-semibold tabular-nums text-neutral-900 dark:text-white">{groupTitle(group)}</p>
        <div ref={menuRef} className="relative">
          <IconButton label="Group options" variant="ghost" size="lg" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
            <IconDotsVertical size={20} strokeWidth={2} />
          </IconButton>
          {menuOpen && (
            <div role="menu" className="absolute right-0 top-12 z-10 w-44 overflow-hidden rounded-2xl border border-neutral-200 bg-white py-1 shadow-lg shadow-black/10 dark:border-white/10 dark:bg-neutral-800 dark:shadow-black/40">
              <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onDuplicate(); }} className="flex h-11 w-full items-center gap-2.5 px-4 text-left text-[14px] font-semibold text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-white/[0.06]">
                <IconCopy size={17} strokeWidth={2} aria-hidden="true" /> Duplicate
              </button>
              {onDelete && (
                <button type="button" role="menuitem" onClick={() => { setMenuOpen(false); onDelete(); }} className="flex h-11 w-full items-center gap-2.5 px-4 text-left text-[14px] font-semibold text-rose-700 hover:bg-rose-500/10 dark:text-rose-300">
                  <IconTrash size={17} strokeWidth={2} aria-hidden="true" /> Delete
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <WeekdayPicker selected={group.days} onChange={(days) => onChange({ ...group, days })} allowEmpty disabledDays={takenDays} />

      <hr className="border-neutral-200 dark:border-white/[0.08]" />

      <AllDayRow on={group.allDay} onChange={(allDay) => onChange({ ...group, allDay })} />
      {!group.allDay && <TimeSlots slots={group.slots} onChange={(slots) => onChange({ ...group, slots })} env={slotEnv} />}
    </section>
  );
}
