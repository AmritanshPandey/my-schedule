import Input from '../ui/Input';
import { Text } from '../ui/Text';

/** A tracker form's figures, as typed. */
export interface TrackerFigures {
  goalValue: string;
  startingValue: string;
  dailyTarget: string;
}

export const NO_FIGURES: TrackerFigures = { goalValue: '', startingValue: '', dailyTarget: '' };

/**
 * Native port of components/plan/TrackerFigureFields.tsx — the three figures a
 * tracker form asks for. `goalNote` takes the goal value's place when the
 * tracker can't have one (`doneGoalNote`).
 */
export default function TrackerFigureFields({
  value,
  onChange,
  errors,
  unit,
  goalNote,
}: {
  value: TrackerFigures;
  onChange: (value: TrackerFigures) => void;
  errors: Partial<Record<keyof TrackerFigures, string>>;
  unit: string;
  goalNote: string | null;
}) {
  const inUnit = unit.trim() ? ` (${unit.trim()})` : '';
  const field = (key: keyof TrackerFigures, label: string, placeholder: string) => (
    <Input
      label={`${label}${inUnit}`}
      accessibilityLabel={`${label}${inUnit}`}
      keyboardType="decimal-pad"
      value={value[key]}
      onChangeText={(v) => onChange({ ...value, [key]: v })}
      placeholder={placeholder}
      error={errors[key]}
    />
  );
  return (
    <>
      {goalNote ? (
        <Text className="text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">{goalNote}</Text>
      ) : (
        field('goalValue', 'Goal value', 'Optional')
      )}
      {field('startingValue', 'Starting value', 'Optional, defaults to your first log')}
      {/* A per-day amount, distinct from the goal value: this one resets every
          night. Setting it is what turns the tracker into a daily ring on the
          Tracking page instead of a running value. */}
      {field('dailyTarget', 'Daily target', 'Optional, resets each day')}
    </>
  );
}
