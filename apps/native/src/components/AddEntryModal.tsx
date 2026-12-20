import { useEffect, useState } from 'react';
import { Dimensions, Pressable, View } from 'react-native';
import { IconCheck } from '@tabler/icons-react-native';
import { FIGURE_ERROR, parseFigure } from '@planr/core/lib/figure';
import { todayISO } from '@planr/core/lib/dateUtils';
import BottomSheet from './ui/BottomSheet';
import SheetHeader from './ui/SheetHeader';
import Button, { BUTTON_TEXT } from './ui/Button';
import Input from './ui/Input';
import DateInput from './ui/DateInput';
import { Icon } from './ui/Icon';
import { Text } from './ui/Text';

interface AddEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (value: number, date: string) => void;
  metric?: { name: string; unit: string };
  /** Preset amounts (e.g. [100, 250, 500] for an "ml" tracker). Tapping a
   *  chip increments the value field rather than saving immediately, so a
   *  misfire doesn't write a bad row. Omit/empty = no chip row. */
  quickAmounts?: number[];
  /** What this tracker reads today (valueForDate), shown under the label when > 0. */
  todayTotal?: number;
}

/**
 * Native port of components/AddEntryModal.tsx — log one metric value for any
 * date: a number field, increment chips, a date field, and "Save entry".
 */
export default function AddEntryModal({ isOpen, onClose, onSave, metric, quickAmounts, todayTotal }: AddEntryModalProps) {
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

  const metricLabel = metric ? `${metric.name}${metric.unit ? ` (${metric.unit})` : ''}` : 'Value';
  const canSave = !!value.trim();

  return (
    <BottomSheet open={isOpen} onClose={handleClose} maxHeight={Dimensions.get('window').height * 0.8}>
      <View className="gap-5 px-5 pb-8 pt-1">
        <SheetHeader eyebrow="Log" title="New entry" onClose={handleClose} />

        {!!todayTotal && todayTotal > 0 && (
          <Text className="text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
            Today: {todayTotal}
            {metric?.unit ? ` ${metric.unit}` : ''}
          </Text>
        )}

        <Input
          label={metricLabel}
          error={saveTried && parseFigure(value) === null ? FIGURE_ERROR : null}
          keyboardType="decimal-pad"
          value={value}
          onChangeText={setValue}
          onSubmitEditing={handleSave}
          returnKeyType="done"
          placeholder="0"
          autoFocus
        />

        {!!quickAmounts?.length && (
          <View className="-mt-1 flex-row flex-wrap gap-2">
            {quickAmounts.map((amount) => (
              <Pressable
                key={amount}
                accessibilityRole="button"
                onPress={() => addQuickAmount(amount)}
                className="min-h-11 justify-center rounded-full border border-neutral-200 bg-white px-4 active:bg-neutral-50 dark:border-white/[0.08] dark:bg-neutral-900 dark:active:bg-white/[0.05]"
              >
                <Text className="text-[14px] font-semibold text-neutral-600 dark:text-neutral-300">
                  +{amount}
                  {metric?.unit ? ` ${metric.unit}` : ''}
                </Text>
              </Pressable>
            ))}
          </View>
        )}

        <DateInput label="Date" value={date} onChange={setDate} />

        <View className="flex-row gap-2 pt-1">
          <Button fullWidth onPress={handleSave} disabled={!canSave}>
            <Icon icon={IconCheck} size={16} strokeWidth={2.5} className={BUTTON_TEXT.primary} />
            <Text className={`text-[16px] font-semibold ${BUTTON_TEXT.primary}`}>Save entry</Text>
          </Button>
        </View>
      </View>
    </BottomSheet>
  );
}
