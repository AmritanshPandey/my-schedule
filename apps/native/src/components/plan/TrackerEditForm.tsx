import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconArrowDown, IconArrowUp, IconCheck } from '@tabler/icons-react-native';
import type { Goal, GoalDirection, ProgressTracker } from '@planr/core/lib/scheduleTypes';
import { doneGoalNote } from '@planr/core/lib/goalTarget';
import { openTrackerForm, readTrackerFigures, saveTrackerForm } from '@planr/core/lib/trackerForm';
import type { UpdateTrackerInput } from '@planr/core/lib/trackerMutations';
import Button, { BUTTON_TEXT } from '../ui/Button';
import Input from '../ui/Input';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { typography } from '../ui/Typography';
import { CadencePicker } from '../tracking/CadencePicker';
import TrackerFigureFields from './TrackerFigureFields';

export function GoalDirectionPicker({ value, onChange }: { value: GoalDirection; onChange: (v: GoalDirection) => void }) {
  const opts: { value: GoalDirection; Glyph: typeof IconArrowUp; label: string }[] = [
    { value: 'increase_good', Glyph: IconArrowUp, label: 'Increasing is good' },
    { value: 'decrease_good', Glyph: IconArrowDown, label: 'Decreasing is good' },
  ];
  return (
    <View>
      <Text className={`mb-1.5 ${typography.eyebrow}`}>Goal direction</Text>
      <View className="flex-row gap-1.5">
        {opts.map((opt) => {
          const sel = value === opt.value;
          return (
            <Pressable
              key={opt.value}
              accessibilityRole="button"
              accessibilityState={{ selected: sel }}
              onPress={() => onChange(opt.value)}
              className={`min-h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 ${
                sel ? 'border-neutral-950 bg-neutral-950 dark:border-white dark:bg-white' : 'border-neutral-200 bg-neutral-50 dark:border-white/10 dark:bg-white/[0.04]'
              }`}
            >
              <Icon icon={opt.Glyph} size={16} strokeWidth={1.5} className={`shrink-0 ${sel ? 'text-white dark:text-neutral-900' : 'text-neutral-500 dark:text-neutral-400'}`} />
              <Text className={`shrink text-[13px] font-semibold ${sel ? 'text-white dark:text-neutral-900' : 'text-neutral-500 dark:text-neutral-400'}`}>{opt.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {/* Ties the abstract choice to what it actually changes below — the
          trend badge and entry-list arrows silently flip color on this. */}
      <Text className="mt-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
        Going {value === 'increase_good' ? 'up' : 'down'} will show <Text className="font-semibold text-green-700 dark:text-green-400">green</Text>
      </Text>
    </View>
  );
}

/** Native port of components/plan/TrackerEditForm.tsx — edits a tracker in place. */
export default function TrackerEditForm({
  tracker,
  goals,
  onSave,
  onCancel,
}: {
  tracker: ProgressTracker;
  goals: readonly Goal[];
  onSave: (data: UpdateTrackerInput) => void;
  onCancel: () => void;
}) {
  const [opened] = useState(() => openTrackerForm({ goals }, tracker));
  const [form, setForm] = useState(opened);
  const [saveTried, setSaveTried] = useState(false);
  const goalNote = doneGoalNote({ goals }, tracker.goalId);

  function handleSave() {
    if (!form.title.trim()) return;
    const data = saveTrackerForm(opened, form, goalNote);
    if (data) onSave(data);
    else setSaveTried(true);
  }

  return (
    <View className="gap-3">
      <Input
        label="Tracker"
        accessibilityLabel="Tracker"
        value={form.title}
        onChangeText={(title) => setForm((f) => ({ ...f, title }))}
        placeholder="e.g. Weight"
        autoFocus
      />
      <Input
        label="Unit (optional)"
        accessibilityLabel="Unit, optional"
        value={form.unit}
        onChangeText={(unit) => setForm((f) => ({ ...f, unit }))}
        placeholder="e.g. kg"
      />
      <TrackerFigureFields
        value={form.figures}
        onChange={(figures) => setForm((f) => ({ ...f, figures }))}
        errors={saveTried ? readTrackerFigures(form.figures, goalNote).errors : {}}
        unit={form.unit}
        goalNote={goalNote}
      />
      <GoalDirectionPicker value={form.goalDirection} onChange={(goalDirection) => setForm((f) => ({ ...f, goalDirection }))} />
      <CadencePicker value={form.cadence} onChange={(cadence) => setForm((f) => ({ ...f, cadence }))} />
      <View className="flex-row gap-2 pt-1">
        <Button
          size="md"
          onPress={handleSave}
          disabled={!form.title.trim()}
          icon={<Icon icon={IconCheck} size={16} className={BUTTON_TEXT.primary} />}
          className="flex-1"
        >
          Save
        </Button>
        <Button variant="secondary" size="md" onPress={onCancel}>
          Cancel
        </Button>
      </View>
    </View>
  );
}
