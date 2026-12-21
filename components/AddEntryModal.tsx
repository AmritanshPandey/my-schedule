"use client";

import { useEffect, useRef, useState } from "react";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import DateInput from "@/components/ui/DateInput";
import { focusFirstInvalid } from "@/components/ui/focusInvalid";
import { FIGURE_ERROR, parseFigure } from "@/lib/figure";
import { todayISO } from "@/lib/dateUtils";
import { formatFigure, lastValueLabel } from "@/lib/trackerDisplay";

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
  /** What today already adds up to, for something counted through the day. */
  todayTotal?: number;
  /** The entry before this one, for reference. */
  last?: { value: number; date: string };
}

export default function AddEntryModal({ isOpen, onClose, onSave, metric, quickAmounts, todayTotal, last }: AddEntryModalProps) {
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

  const unit = metric?.unit.trim() ?? "";
  const reference = lastValueLabel(last, todayTotal, unit, todayISO());

  return (
    <BottomSheet open={isOpen} onClose={handleClose} maxHeight="80vh">
      <div ref={formRef} className="space-y-5 px-5 pb-8 pt-4">
        <SheetHeader eyebrow="Log" title={metric?.name ?? "New entry"} onClose={handleClose} />

        <div className="text-center">
          <Input
            aria-label={`${metric?.name ?? "Value"}${unit ? `, ${unit}` : ""}`}
            error={saveTried && parseFigure(value) === null ? FIGURE_ERROR : null}
            autoComplete="off"
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleSave(); }}
            placeholder="0"
            autoFocus
            className="h-[72px]! border-transparent! bg-transparent! px-0! text-center text-[56px]! font-bold! tabular-nums"
          />
          {unit && <p className="text-[16px] font-medium text-neutral-500 dark:text-neutral-400">{unit}</p>}
          {reference && <p className="mt-2 text-[14px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{reference}</p>}
        </div>

        {!!quickAmounts?.length && (
          <div className="flex flex-wrap justify-center gap-2">
            {quickAmounts.map((amount) => (
              <Button
                key={amount}
                variant="secondary"
                size="lg"
                aria-label={`Add ${formatFigure(amount)}${unit ? ` ${unit}` : ""}`}
                onClick={() => addQuickAmount(amount)}
                className="tabular-nums"
              >
                +{formatFigure(amount)}
              </Button>
            ))}
          </div>
        )}

        <div className="flex justify-center">
          <DateInput pill value={date} onChange={setDate} ariaLabel="Date" />
        </div>

        <Button fullWidth onClick={handleSave} disabled={!value.trim()}>
          Save entry
        </Button>
      </div>
    </BottomSheet>
  );
}
