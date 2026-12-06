import { useState } from 'react';
import { View } from 'react-native';
import type { ProgressTracker } from '@planr/core/lib/scheduleTypes';
import type { TaskFieldDef, TaskFieldTemplate } from '@planr/core/lib/taskFields';
import type { TaskDraft } from '@planr/core/lib/taskDraft/index';
import Button from '../../ui/Button';
import DateInput from '../../ui/DateInput';
import { ChoiceChip } from '../../ui/FormChips';
import { FORM_INPUT_CLASS, Textarea } from '../../ui/Input';
import { Text, TextInput } from '../../ui/Text';
import ChipWrap from './ChipWrap';
import { PageLabel, SheetPage } from './SheetPager';

const SUFFIX: Partial<Record<TaskFieldDef['type'], string>> = { minutes: 'min', percent: '%' };
const DURATION_CHIPS = [15, 30, 45, 60, 90, 120];

interface DetailsPageProps {
  draft: TaskDraft;
  /** The chosen category's fields (built-in or custom). */
  template: TaskFieldTemplate;
  /** The plan's trackers, for a Finance task's "Log amount to". */
  trackers: readonly ProgressTracker[];
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
}

/** A number box that reads as a figure: the unit sits inside its right edge. */
function NumberField({ def, value, onChange }: { def: TaskFieldDef; value: string; onChange: (v: string) => void }) {
  const suffix = SUFFIX[def.type];
  return (
    <View className="justify-center">
      <TextInput
        accessibilityLabel={def.label}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={(v) => onChange(v.replace(',', '.'))}
        placeholder={def.placeholder}
        className={`${FORM_INPUT_CLASS} h-12 ${suffix ? 'pr-14' : ''}`}
      />
      {suffix ? (
        <View pointerEvents="none" className="absolute right-4">
          <Text className="text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">{suffix}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The category's fields as a form, one control per field type. Works on a
 * local copy until Save; every field is optional.
 */
export default function DetailsPage({ draft, template, trackers, onCommit, onBack }: DetailsPageProps) {
  const [values, setValues] = useState<Record<string, string>>(draft.details);
  const set = (key: string, value: string) => setValues((prev) => ({ ...prev, [key]: value }));

  return (
    <SheetPage
      title="Details"
      leading="back"
      onLeading={onBack}
      footer={
        <Button testID="page-save" size="lg" fullWidth onPress={() => onCommit({ ...draft, details: values })}>
          Save
        </Button>
      }
    >
      <View testID="task-details-fields" className="gap-6">
        {template.fields.map((def) => {
          const value = values[def.key] ?? '';
          switch (def.type) {
            case 'longtext':
              return (
                <View key={def.key}>
                  <PageLabel>{def.label}</PageLabel>
                  <Textarea accessibilityLabel={def.label} value={value} onChangeText={(v) => set(def.key, v)} placeholder={def.placeholder} />
                </View>
              );
            case 'date':
              return (
                <View key={def.key}>
                  <PageLabel>{def.label}</PageLabel>
                  <DateInput ariaLabel={def.label} value={value} onChange={(v) => set(def.key, v)} placeholder={def.placeholder ?? 'Optional'} clearable />
                </View>
              );
            case 'select':
              return (
                <View key={def.key}>
                  <PageLabel>{def.label}</PageLabel>
                  <ChipWrap label={def.label}>
                    {def.options!.map((option) => (
                      <ChoiceChip key={option} active={value === option} label={option} onPress={() => set(def.key, value === option ? '' : option)} />
                    ))}
                  </ChipWrap>
                </View>
              );
            case 'tracker':
              if (trackers.length === 0) return null;
              return (
                <View key={def.key}>
                  <PageLabel>{def.label}</PageLabel>
                  <ChipWrap label={def.label}>
                    <ChoiceChip active={!value} label="Don't log" onPress={() => set(def.key, '')} />
                    {trackers.map((t) => (
                      <ChoiceChip key={t.id} active={value === t.id} label={t.title} onPress={() => set(def.key, t.id)} />
                    ))}
                  </ChipWrap>
                </View>
              );
            case 'minutes': {
              const typed = Number(value);
              return (
                <View key={def.key} className="gap-2.5">
                  <PageLabel className="mb-0">{def.label}</PageLabel>
                  <ChipWrap label={`${def.label} quick picks`}>
                    {DURATION_CHIPS.map((mins) => (
                      <ChoiceChip
                        key={mins}
                        active={value !== '' && typed === mins}
                        label={mins < 60 ? `${mins}m` : mins % 60 === 0 ? `${mins / 60}h` : `${Math.floor(mins / 60)}h ${mins % 60}m`}
                        onPress={() => set(def.key, value !== '' && typed === mins ? '' : String(mins))}
                      />
                    ))}
                  </ChipWrap>
                  <NumberField def={def} value={value} onChange={(v) => set(def.key, v)} />
                </View>
              );
            }
            case 'number':
            case 'money':
            case 'percent':
              return (
                <View key={def.key}>
                  <PageLabel>{def.label}</PageLabel>
                  <NumberField def={def} value={value} onChange={(v) => set(def.key, v)} />
                </View>
              );
            default:
              return (
                <View key={def.key}>
                  <PageLabel>{def.label}</PageLabel>
                  <TextInput
                    accessibilityLabel={def.label}
                    value={value}
                    onChangeText={(v) => set(def.key, v)}
                    placeholder={def.placeholder}
                    autoComplete="off"
                    className={`${FORM_INPUT_CLASS} h-12`}
                  />
                </View>
              );
          }
        })}
      </View>
    </SheetPage>
  );
}
