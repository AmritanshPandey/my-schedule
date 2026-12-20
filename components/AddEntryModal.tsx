"use client";

import { useEffect, useRef, useState } from "react";
import { IconCheck } from "@tabler/icons-react";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import Input, { FORM_LABEL } from "@/components/ui/Input";
import DateInput from "@/components/ui/DateInput";
import { focusFirstInvalid } from "@/components/ui/focusInvalid";
import { FIGURE_ERROR, parseFigure } from "@/lib/figure";
import { todayISO } from "@/lib/dateUtils";

interface AddEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (value: number, date: string) => void;
  metric?: { name: string; unit: string };
  /** Preset amounts (e.g. [100, 250, 500] for an "ml" tracker). Tapping a
   *  chip increments the value field rather than saving immediately, so a
   *  misfire doesn't write a bad row. Omit/empty = no chip row, unchanged
   *  behavior — see lib/quickAmounts.ts's quickAmountsForUnit. */
  quickAmounts?: number[];
  /** What this tracker reads today, shown as a small line under the label
   *  when > 0: the sum for a daily metric, the last reading otherwise. See
   *  lib/metricEntries.ts's valueForDate. */
  todayTotal?: number;
}

export default function AddEntryModal({ isOpen, onClose, onSave, metric, quickAmounts, todayTotal }: AddEntryModalProps) {
  const [value, setValue] = useState("");
  const [date, setDate] = useState(todayISO);
  const [saveTried, setSaveTried] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

  // Each opening starts on today. This sheet stays mounted for the life of the
  // app, so the initial state alone is the day the app launched: left open for
  // days, entries silently landed in an earlier week or month and the check-in
  // they were meant to clear stayed due.
  useEffect(() => {
    if (!isOpen) return;
    setDate(todayISO());
    setSaveTried(false);
  }, [isOpen]);

  function handleSave() {
    const num = parseFigure(value);
    if (num === undefined || !date) return;
    if (num === null) {
      setSaveTried(true);
      focusFirstInvalid(formRef.current);
      return;
    }
    onSave(num, date);
    setValue("");
    setDate(todayISO());
    onClose();
  }

  function handleClose() {
    setValue("");
    setDate(todayISO());
    onClose();
  }

  function addQuickAmount(amount: number) {
    // Functional updater — two chip taps in quick succession must each build
    // on the other's result, not both read the same stale `value` closure.
    setValue((current) => String((parseFigure(current) ?? 0) + amount));
  }

  const metricLabel = metric
    ? `${metric.name}${metric.unit ? ` (${metric.unit})` : ""}`
    : "Value";

  return (
    <BottomSheet open={isOpen} onClose={handleClose} maxHeight="80vh">
      <div ref={formRef} className="space-y-4 px-5 pb-8 pt-4">
        <SheetHeader eyebrow="Log" title="New entry" onClose={handleClose} />

        {!!todayTotal && todayTotal > 0 && (
          <p className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
            Today: {todayTotal}{metric?.unit ? ` ${metric.unit}` : ""}
          </p>
        )}

        <Input
          label={metricLabel}
          error={saveTried && parseFigure(value) === null ? FIGURE_ERROR : null}
          autoComplete="off"
          inputMode="decimal"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }}
          placeholder="0"
          autoFocus
        />

        {!!quickAmounts?.length && (
          <div className="flex flex-wrap gap-1.5">
            {quickAmounts.map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => addQuickAmount(amount)}
                className="rounded-lg border border-neutral-200 px-2.5 py-1.5 text-[12px] font-semibold text-neutral-600 hover:bg-neutral-50 dark:border-white/[0.08] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
              >
                +{amount}{metric?.unit ? ` ${metric.unit}` : ""}
              </button>
            ))}
          </div>
        )}

        <div>
          <p className={FORM_LABEL}>Date</p>
          <DateInput value={date} onChange={setDate} ariaLabel="Date" />
        </div>

        <div className="flex gap-2 pt-1">
          <Button
            fullWidth
            onClick={handleSave}
            disabled={!value.trim()}
          >
            <IconCheck size={16} strokeWidth={2.5} />
            Save entry
          </Button>
         
        </div>
      </div>
    </BottomSheet>
  );
}
