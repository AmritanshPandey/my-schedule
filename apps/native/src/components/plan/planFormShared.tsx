import { Pressable, View } from 'react-native';
import type { AccentColor } from '@planr/core/lib/colorSystem';
import { daysBetween, todayISO } from '@planr/core/lib/dateUtils';
import { PLAN_END_HINT } from '@planr/core/lib/planDates';
import { typography } from '../ui/Typography';
import { Text } from '../ui/Text';
import DateInput from '../ui/DateInput';
import { ChipRow, ChoiceChip, FieldError } from '../ui/FormChips';

/** Native port of components/plan/planFormShared.tsx. */
export const PLAN_TITLE_MAX = 40;

export const PLAN_DURATION_PRESETS: { label: string; days: number }[] = [
  { label: '15 days', days: 15 },
  { label: '30 days', days: 30 },
  { label: '60 days', days: 60 },
  { label: '90 days', days: 90 },
];

export const PLAN_COLOR_SWATCHES: { color: AccentColor; bg: string }[] = [
  { color: 'red', bg: 'bg-red-500' },
  { color: 'orange', bg: 'bg-orange-500' },
  { color: 'amber', bg: 'bg-amber-500' },
  { color: 'yellow', bg: 'bg-yellow-500' },
  { color: 'lime', bg: 'bg-lime-500' },
  { color: 'green', bg: 'bg-green-500' },
  { color: 'emerald', bg: 'bg-emerald-500' },
  { color: 'teal', bg: 'bg-teal-500' },
  { color: 'cyan', bg: 'bg-cyan-500' },
  { color: 'sky', bg: 'bg-sky-500' },
  { color: 'blue', bg: 'bg-blue-500' },
  { color: 'indigo', bg: 'bg-indigo-500' },
  { color: 'violet', bg: 'bg-violet-500' },
  { color: 'purple', bg: 'bg-purple-500' },
  { color: 'fuchsia', bg: 'bg-fuchsia-500' },
  { color: 'pink', bg: 'bg-pink-500' },
  { color: 'rose', bg: 'bg-rose-500' },
];

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${dy}`;
}

/** Icon-picker tile: container classes and the glyph color class. */
export function iconPickerClass(selected: boolean): { box: string; icon: string } {
  return selected
    ? { box: 'items-center justify-center gap-1 rounded-2xl py-3 bg-neutral-900 dark:bg-white', icon: 'text-white dark:text-neutral-900' }
    : {
        box: 'items-center justify-center gap-1 rounded-2xl py-3 bg-neutral-100 active:bg-neutral-200 dark:bg-white/[0.06] dark:active:bg-white/[0.1]',
        icon: 'text-neutral-500 dark:text-neutral-400',
      };
}

const SWATCHES_PER_ROW = 7;
const SWATCH_ROWS = Array.from({ length: Math.ceil(PLAN_COLOR_SWATCHES.length / SWATCHES_PER_ROW) }, (_, i) =>
  PLAN_COLOR_SWATCHES.slice(i * SWATCHES_PER_ROW, (i + 1) * SWATCHES_PER_ROW),
);

export function PlanColorPicker({ value, onChange }: { value: AccentColor; onChange: (color: AccentColor) => void }) {
  // Fixed rows of seven 44pt swatches spread edge to edge; a short last row keeps the same columns.
  return (
    <View>
      <Text className={`mb-2 ${typography.eyebrow}`}>Color</Text>
      <View className="gap-1">
        {SWATCH_ROWS.map((row, r) => (
          <View key={r} className="flex-row justify-between">
            {Array.from({ length: SWATCHES_PER_ROW }, (_, c) => {
              const entry = row[c];
              if (!entry) return <View key={c} className="h-11 w-11" />;
              const { color, bg } = entry;
              const sel = value === color;
              return (
                <Pressable
                  key={color}
                  accessibilityRole="button"
                  accessibilityLabel={color}
                  accessibilityState={{ selected: sel }}
                  onPress={() => onChange(color)}
                  className={`h-11 w-11 items-center justify-center rounded-full border-2 ${sel ? 'border-neutral-900 dark:border-white' : 'border-transparent'}`}
                >
                  <View className={`h-8 w-8 rounded-full ${bg}`} />
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * A plan's dates: start, the required end, and quick durations. `error` is why
 * the end date stops a save (`planEndDateError`), shown once one was tried.
 */
export function PlanDateFields({
  startDate,
  endDate,
  onChange,
  error,
  startPlaceholder,
}: {
  startDate: string;
  endDate: string;
  onChange: (startDate: string, endDate: string) => void;
  error: string | null;
  startPlaceholder?: string;
}) {
  const today = todayISO();
  const duration = daysBetween(startDate, endDate);
  return (
    <View className="gap-5">
      <View>
        <View className="flex-row gap-3">
          <View className="flex-1">
            <DateInput compact label="Start date" value={startDate} onChange={(v) => onChange(v, endDate)} placeholder={startPlaceholder} />
          </View>
          <View className="flex-1">
            <DateInput
              compact
              label={duration ? `End date (${duration} days)` : 'End date'}
              value={endDate}
              onChange={(v) => onChange(startDate, v)}
              error={error}
            />
            {error ? <FieldError>{error}</FieldError> : null}
          </View>
        </View>
        <Text className="mt-1.5 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">{PLAN_END_HINT}</Text>
      </View>
      <ChipRow label="Quick duration">
        {PLAN_DURATION_PRESETS.map(({ label, days }) => (
          <ChoiceChip
            key={label}
            active={startDate === today && endDate === addDaysISO(days)}
            label={label}
            onPress={() => onChange(today, addDaysISO(days))}
          />
        ))}
      </ChipRow>
    </View>
  );
}
