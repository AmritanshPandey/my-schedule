"use client";

import { useEffect, useState } from "react";
import { IconArrowUp, IconCheck, IconTrash } from "@tabler/icons-react";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import { getSlots } from "@/lib/taskMutations";
import { parseTimeToMinutes, minutesToInputTime, formatDisplayTime } from "@/lib/timeUtils";
import TimeInput from "@/components/ui/TimeInput";
import { localISODate } from "@/lib/dateUtils";
import { haptic } from "@/lib/haptics";
import { formatDaysAgo, formatMissedDay, type MissedTask } from "@/lib/needsAttention";
import { stepsLeftLabel } from "@/lib/subtaskModeCopy";
import DateInput from "@/components/ui/DateInput";

interface MissedTaskSheetProps {
  /** The missed occurrence being handled, or null when the sheet is closed. */
  missed: MissedTask | null;
  onClose: () => void;
  /** Add a fresh one-off of the task on `dateISO` starting at `startMinutes`. */
  onReschedule: (missed: MissedTask, dateISO: string, startMinutes: number) => void;
  /** Clear it from Needs Attention without rescheduling. */
  onDismiss: (missed: MissedTask) => void;
  /** It was done that day, just not ticked: record it as done on its date. */
  onMarkDone: (missed: MissedTask) => void;
}

const LABEL = "text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400";

function friendlyDate(iso: string, todayISO: string): string {
  if (iso === todayISO) return "Today";
  return new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/**
 * Recovery sheet for one missed task: reschedule it (today or a custom date, at
 * its original time or a custom one), mark it done on the day it was missed
 * (it was done, just never ticked), or dismiss it. Dismiss and reschedule keep
 * the "missed" history event; dismiss only hides the row.
 */
export default function MissedTaskSheet({ missed, onClose, onReschedule, onDismiss, onMarkDone }: MissedTaskSheetProps) {
  const todayISO = localISODate(new Date());
  const originalStart = missed ? parseTimeToMinutes(getSlots(missed.task)[0]?.startTime ?? "") : null;

  const [dateISO, setDateISO] = useState(todayISO);
  const [timeStr, setTimeStr] = useState<string>("");

  // Reset the controls each time the sheet opens for a different miss.
  useEffect(() => {
    if (!missed) return;
    setDateISO(localISODate(new Date()));
    setTimeStr(minutesToInputTime(parseTimeToMinutes(getSlots(missed.task)[0]?.startTime ?? "") ?? 9 * 60));
  }, [missed]);

  const startMinutes = parseTimeToMinutes(timeStr) ?? originalStart ?? 9 * 60;
  const keepsOriginalTime = originalStart != null && startMinutes === originalStart;

  function handleReschedule() {
    if (!missed) return;
    haptic("light");
    onReschedule(missed, dateISO, startMinutes);
    onClose();
  }

  function handleMarkDone() {
    if (!missed) return;
    haptic("medium");
    onMarkDone(missed);
    onClose();
  }

  function handleDismiss() {
    if (!missed) return;
    haptic("light");
    onDismiss(missed);
    onClose();
  }

  return (
    <BottomSheet open={!!missed} onClose={onClose}>
      {missed && (
        <div className="px-5 pb-6 pt-4">
          <SheetHeader eyebrow={missed.stepsLeft ? `Continue · ${stepsLeftLabel(missed.stepsLeft)}` : `Missed ${formatDaysAgo(missed.daysAgo)}`} title={missed.task.title} onClose={onClose} />

          <div className="mt-5 space-y-4">
            <div>
              <p className={`mb-2 ${LABEL}`}>Do it on</p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDateISO(todayISO)}
                  className={`h-11 shrink-0 rounded-xl px-4 text-[14px] font-bold transition-colors ${
                    dateISO === todayISO
                      ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-950"
                      : "border border-neutral-200 bg-white text-neutral-600 dark:border-white/[0.10] dark:bg-white/[0.04] dark:text-neutral-300"
                  }`}
                >
                  Today
                </button>
                <div className="relative min-w-0 flex-1">
                  <DateInput
                    value={dateISO}
                    onChange={(v) => setDateISO(v || todayISO)}
                    min={todayISO}
                    ariaLabel="Custom date"
                  />
                </div>
              </div>
            </div>

            <div>
              <TimeInput label="At" value={timeStr} onChange={setTimeStr} ariaLabel="Start time" />
              {originalStart != null && (
                <p className="mt-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  {keepsOriginalTime ? "Keeping the original time" : `Original: ${formatDisplayTime(minutesToInputTime(originalStart))}`}
                </p>
              )}
            </div>
          </div>

          <div className="mt-6 space-y-2.5">
            <Button fullWidth onClick={handleReschedule}>
              <IconArrowUp size={16} strokeWidth={2.4} />
              {missed.stepsLeft ? "Continue" : "Add to"} {friendlyDate(dateISO, todayISO)}
            </Button>
            {/* Carrying on before the day is over: nothing to correct or dismiss yet. */}
            {missed.daysAgo > 0 && (
              <>
                <Button variant="secondary" fullWidth onClick={handleMarkDone}>
                  <IconCheck size={16} strokeWidth={2.4} />
                  Mark done for {formatMissedDay(missed.dateISO, missed.daysAgo)}
                </Button>
                <Button variant="destructiveSecondary" fullWidth onClick={handleDismiss}>
                  <IconTrash size={15} strokeWidth={2} />
                  Dismiss
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
