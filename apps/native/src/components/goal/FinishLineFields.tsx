import { View } from 'react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import {
  DIRECTION_OPTIONS,
  FINISH_KINDS,
  chooseFinishKind,
  editFinishDraft,
  finishTrackerOptions,
  pickFinishTracker,
  type FinishDraft,
  type FinishErrors,
} from '@planr/core/lib/goalForm';
import Button from '../ui/Button';
import Input from '../ui/Input';
import SegmentedControl from '../ui/SegmentedControl';
import { ChipRow, ChoiceChip } from '../ui/FormChips';
import { typography } from '../ui/Typography';
import { Text } from '../ui/Text';

/**
 * Native port of components/goal/FinishLineFields.tsx — the goal form's finish
 * line. Nothing here is saved until the form is (goalForm.ts in core).
 */
export default function FinishLineFields({
  schedule,
  goalId,
  draft,
  onChange,
  errors,
}: {
  schedule: Schedule;
  /** Null for a goal that isn't saved yet. */
  goalId: string | null;
  draft: FinishDraft;
  onChange: (draft: FinishDraft) => void;
  errors: FinishErrors;
}) {
  const trackers = finishTrackerOptions(schedule, goalId);
  const unit = draft.trackerId ? schedule.progressTrackers.find((t) => t.id === draft.trackerId)?.unit ?? '' : draft.unit.trim();
  const figureLabel = `Number to reach${unit ? ` (${unit})` : ''}`;

  return (
    <View className="gap-5">
      <View>
        <Text className={`mb-2 ${typography.eyebrow}`}>Finish line</Text>
        <SegmentedControl
          ariaLabel="Finish line"
          options={FINISH_KINDS}
          value={draft.kind}
          onChange={(kind) => onChange(chooseFinishKind(schedule, goalId, draft, kind))}
        />
        {draft.kind === '' && (
          <Text className="mt-2 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
            No finish line yet. Pick how you'll know this goal is done.
          </Text>
        )}
        {draft.kind === 'done' && (
          <Text className="mt-2 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
            No number to reach. You mark the goal complete yourself.
          </Text>
        )}
      </View>

      {draft.kind === 'metric' && (
        <>
          {trackers.length > 0 && (
            <ChipRow label="Measured by">
              {trackers.map((t) => (
                <ChoiceChip
                  key={t.id}
                  active={draft.trackerId === t.id}
                  label={t.label}
                  detail={t.detail && ` · ${t.detail}`}
                  onPress={() => onChange(pickFinishTracker(schedule, draft, t.id))}
                />
              ))}
              <ChoiceChip
                active={draft.trackerId === ''}
                label="New tracker"
                onPress={() => draft.trackerId !== '' && onChange(pickFinishTracker(schedule, draft, ''))}
              />
            </ChipRow>
          )}
          {draft.trackerId === '' && (
            <>
              <Input
                label="Tracker"
                accessibilityLabel="Tracker"
                value={draft.title}
                onChangeText={(title) => onChange(editFinishDraft(draft, { title }))}
                placeholder="e.g. Weight"
                error={errors.title}
              />
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Input
                    label="Unit (optional)"
                    accessibilityLabel="Unit, optional"
                    value={draft.unit}
                    onChangeText={(v) => onChange(editFinishDraft(draft, { unit: v }))}
                    placeholder="e.g. kg"
                  />
                </View>
                <View className="flex-1">
                  <Input
                    label="Start (optional)"
                    accessibilityLabel="Start, optional"
                    keyboardType="decimal-pad"
                    value={draft.starting}
                    onChangeText={(starting) => onChange(editFinishDraft(draft, { starting }))}
                    placeholder="e.g. 82"
                    error={errors.starting}
                  />
                </View>
              </View>
            </>
          )}
          <Input
            label={figureLabel}
            accessibilityLabel={figureLabel}
            keyboardType="decimal-pad"
            value={draft.figure}
            onChangeText={(figure) => onChange(editFinishDraft(draft, { figure }))}
            placeholder="e.g. 75"
            error={errors.figure}
          />
          <View>
            <Text className={`mb-2 ${typography.eyebrow}`}>Direction</Text>
            <SegmentedControl
              ariaLabel="Direction"
              options={DIRECTION_OPTIONS}
              value={draft.direction}
              onChange={(direction) => onChange(editFinishDraft(draft, { direction }))}
            />
          </View>
        </>
      )}

      {draft.kind !== '' && (
        <View className="self-start">
          <Button variant="ghost" size="md" onPress={() => onChange({ ...draft, kind: '' })}>
            Clear finish line
          </Button>
        </View>
      )}
    </View>
  );
}
