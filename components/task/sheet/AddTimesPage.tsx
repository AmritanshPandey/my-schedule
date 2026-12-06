"use client";

import { useState } from "react";
import { IconCopy, IconPlus } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import WeekdayPicker from "@/components/ui/WeekdayPicker";
import TimeSlotPicker, { type EditableSlot } from "@/components/TimeSlotPicker";
import { typography } from "@/components/ui/Typography";
import type { DayKey } from "@/lib/useScheduleDB";
import { SheetPage } from "./SheetPager";

interface AddTimesPageProps {
  taskName: string;
  initialSlots: EditableSlot[];
  /** Picked days and times join this task. */
  onAddTimes?: (days: DayKey[], slots: EditableSlot[]) => void;
  /** A separate copy, on the picked days (or the task's own). */
  onMakeCopy?: (days: DayKey[]) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/** Edit mode's "Add days or times", with "Make a separate copy". */
export default function AddTimesPage({ taskName, initialSlots, onAddTimes, onMakeCopy, onBack, presentation }: AddTimesPageProps) {
  const [days, setDays] = useState<DayKey[]>([]);
  const [slots, setSlots] = useState<EditableSlot[]>(initialSlots.length ? initialSlots : [{ startTime: "", endTime: "" }]);

  return (
    <SheetPage title="Add days or times" leading="back" onLeading={onBack} presentation={presentation}>
      <p className="text-[13px] leading-snug text-neutral-600 dark:text-neutral-400">
        They join {taskName || "this task"}: one task, with each day and time you add.
      </p>
      <div>
        <p className={`mb-2.5 ${typography.eyebrow}`}>Days</p>
        <WeekdayPicker selected={days} onChange={setDays} allowEmpty />
      </div>
      <TimeSlotPicker slots={slots} onSlotsChange={setSlots} />
      <div className="space-y-2">
        {onAddTimes && (
          <Button fullWidth onClick={() => onAddTimes(days, slots)} disabled={days.length === 0 || !slots.some((x) => x.startTime && x.endTime)}>
            <IconPlus size={16} strokeWidth={2.5} />
            Add days or times
          </Button>
        )}
        {onMakeCopy && (
          <Button fullWidth variant="ghost" onClick={() => onMakeCopy(days)}>
            <IconCopy size={15} />
            Make a separate copy
          </Button>
        )}
      </div>
    </SheetPage>
  );
}
