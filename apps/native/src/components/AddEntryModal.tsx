import { useEffect, useRef, useState } from 'react';
import { Dimensions, View } from 'react-native';
import { FIGURE_ERROR, parseFigure } from '@planr/core/lib/figure';
import { todayISO } from '@planr/core/lib/dateUtils';
import { formatFigure, lastValueLabel } from '@planr/core/lib/trackerDisplay';
import BottomSheet from './ui/BottomSheet';
import SheetHeader from './ui/SheetHeader';
import Button from './ui/Button';
import { useDelayedFocus } from './ui/Input';
import { FieldError } from './ui/FormChips';
import DateInput from './ui/DateInput';
import { Text, TextInput, type TextInputRef } from './ui/Text';

interface AddEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (value: number, date: string) => void;
  metric?: { name: string; unit: string };
  /** Preset amounts (e.g. [100, 250, 500] for an "ml" tracker). Tapping a
   *  chip increments the value field rather than saving immediately, so a
   *  misfire doesn't write a bad row. Omit/empty = no chip row. */
  quickAmounts?: number[];
  /** What today already adds up to, for something counted through the day. */
  todayTotal?: number;
  /** The entry before this one, for reference. */
  last?: { value: number; date: string };
}

/** The number itself. Mounted with the sheet's content, so focus waits for the sheet to be up. */
function FigureField({ label, value, onChange, onSubmit, error }: { label: string; value: string; onChange: (v: string) => void; onSubmit: () => void; error: string | null }) {
  const ref = useRef<TextInputRef>(null);
  useDelayedFocus(ref, true);
  return (
    <TextInput
      ref={ref}
      accessibilityLabel={label}
      accessibilityHint={error ?? undefined}
      keyboardType="decimal-pad"
      value={value}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      returnKeyType="done"
      placeholder="0"
      maxFontSizeMultiplier={1.3}
      className="w-full py-0 text-center text-[56px] font-bold tabular-nums text-neutral-950 dark:text-white"
      style={{ height: 72 }}
    />
  );
}

/**
 * Native port of components/AddEntryModal.tsx: one large number, what it was
 * last time, the day it belongs to, and "Save entry".
 */
export default function AddEntryModal({ isOpen, onClose, onSave, metric, quickAmounts, todayTotal, last }: AddEntryModalProps) {
  const [value, setValue] = useState('');
  const [date, setDate] = useState(todayISO);
  const [saveTried, setSaveTried] = useState(false);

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
      return;
    }
    onSave(num, date);
    setValue('');
    setDate(todayISO());
    onClose();
  }

  function handleClose() {
    setValue('');
    setDate(todayISO());
    onClose();
  }

  function addQuickAmount(amount: number) {
    // Functional updater — two chip taps in quick succession must each build
    // on the other's result, not both read the same stale `value` closure.
    setValue((current) => String((parseFigure(current) ?? 0) + amount));
  }

  const unit = metric?.unit.trim() ?? '';
  const error = saveTried && parseFigure(value) === null ? FIGURE_ERROR : null;
  const reference = lastValueLabel(last, todayTotal, unit, todayISO());

  return (
    <BottomSheet fit open={isOpen} onClose={handleClose} maxHeight={Dimensions.get('window').height * 0.8}>
      <View className="gap-5 px-5 pb-8 pt-1">
        <SheetHeader eyebrow="Log" title={metric?.name ?? 'New entry'} onClose={handleClose} />

        <View className="items-center">
          <FigureField label={`${metric?.name ?? 'Value'}${unit ? `, ${unit}` : ''}`} value={value} onChange={setValue} onSubmit={handleSave} error={error} />
          {unit ? <Text className="text-[17px] font-medium text-neutral-500 dark:text-neutral-400">{unit}</Text> : null}
          {error ? <FieldError>{error}</FieldError> : null}
          {reference && <Text className="mt-2 text-[15px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{reference}</Text>}
        </View>

        {!!quickAmounts?.length && (
          <View className="flex-row flex-wrap justify-center gap-2">
            {quickAmounts.map((amount) => (
              <Button
                key={amount}
                variant="secondary"
                size="md"
                accessibilityLabel={`Add ${formatFigure(amount)}${unit ? ` ${unit}` : ''}`}
                onPress={() => addQuickAmount(amount)}
                textClassName="tabular-nums"
              >
                {`+${formatFigure(amount)}`}
              </Button>
            ))}
          </View>
        )}

        <DateInput pill ariaLabel="Date" value={date} onChange={setDate} />

        <Button fullWidth onPress={handleSave} disabled={!value.trim()}>
          Save entry
        </Button>
      </View>
    </BottomSheet>
  );
}
