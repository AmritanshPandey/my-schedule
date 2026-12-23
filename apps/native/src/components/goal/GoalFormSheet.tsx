import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import type { Goal, Schedule } from '@planr/core/lib/scheduleTypes';
import { checkFinishDraft, finishFigures, openGoalForm, saveGoal } from '@planr/core/lib/goalForm';
import { uid } from '@planr/core/lib/id';
import { setPlanGoal } from '@planr/core/lib/planMutations';
import { reviewGoalDraft } from '@planr/core/lib/intelligence/builderChecks';
import BottomSheet from '../ui/BottomSheet';
import SheetHeader from '../ui/SheetHeader';
import ActionBar from '../ui/ActionBar';
import Button from '../ui/Button';
import Input from '../ui/Input';
import DateInput from '../ui/DateInput';
import { FieldError } from '../ui/FormChips';
import { Text } from '../ui/Text';
import BuilderHints from '../intelligence/BuilderHints';
import FinishLineFields from './FinishLineFields';

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

export const GOAL_TITLE_MAX = 60;

/** Native port of components/goal/GoalFormSheet.tsx — create or edit a Goal. */
export default function GoalFormSheet({
  open,
  onClose,
  schedule,
  setSchedule,
  goal,
  onCreated,
  forPlanId,
  onPlanOnly,
}: {
  open: boolean;
  onClose: () => void;
  schedule: Schedule;
  setSchedule: SetScheduleFn;
  goal?: Goal | null;
  /** A new goal's id, once it is saved. */
  onCreated?: (goalId: string) => void;
  /** The plan a new goal is being made for. It joins the goal on save. */
  forPlanId?: string | null;
  /** Offered on a new goal: make a plan that serves none. */
  onPlanOnly?: () => void;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');
  // What the sheet opened with: the save writes only what differs from it.
  const [opened, setOpened] = useState(() => openGoalForm(schedule, goal ?? null));
  const [finish, setFinish] = useState(opened.finish);
  const [saveTried, setSaveTried] = useState(false);
  const errors = saveTried ? checkFinishDraft(finish).errors : {};
  const firstError = errors.title ?? errors.starting ?? errors.figure;

  const hasFinishLine = finish.kind !== '';
  // Vague or unmeasurable wording, impossible dates, an unsafe pace — same checks as the PWA.
  const hints = useMemo(
    () => reviewGoalDraft({ title, description, startDate, targetDate, hasFinishLine, figures: finishFigures(schedule, finish) }),
    [title, description, startDate, targetDate, hasFinishLine, schedule, finish],
  );

  useEffect(() => {
    if (!open) return;
    const form = openGoalForm(schedule, goal ?? null);
    setOpened(form);
    setTitle(form.title);
    setDescription(form.description);
    setStartDate(form.startDate);
    setTargetDate(form.targetDate);
    setFinish(form.finish);
    setSaveTried(false);
    // Filled in once per opening: a sync while it is open must not undo typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal]);

  function handleSubmit() {
    if (!title.trim()) return;
    if (Object.keys(checkFinishDraft(finish).errors).length > 0) {
      setSaveTried(true);
      return;
    }
    const newId = goal ? undefined : uid();
    setSchedule((prev) => {
      const saved = saveGoal(prev, goal?.id ?? null, opened, { title, description, startDate, targetDate, finish }, newId);
      return newId && forPlanId ? setPlanGoal(saved, forPlanId, newId) : saved;
    });
    onClose();
    if (newId) onCreated?.(newId);
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      fullHeight
      footer={
        <ActionBar
          primary={{ label: goal ? 'Save changes' : 'Create goal', onPress: handleSubmit, disabled: !title.trim() }}
          note={firstError ? <FieldError quiet>{firstError}</FieldError> : null}
        />
      }
    >
      <View className="gap-7 p-5 pb-8">
        <SheetHeader eyebrow={goal ? 'Edit' : 'New'} title={goal ? 'Edit goal' : 'Create goal'} onClose={onClose} />
        {!goal && (
          <View className="-mt-3 items-start gap-1">
            <Text className="text-[15px] leading-snug text-neutral-600 dark:text-neutral-400">
              {forPlanId ? 'Say what this plan is for. It joins the goal when you save.' : 'Say what you want. You add the plans and routines for it next.'}
            </Text>
            {onPlanOnly && !forPlanId && (
              <Button variant="ghost" size="md" onPress={onPlanOnly} className="-ml-4">
                Add a plan without a goal
              </Button>
            )}
          </View>
        )}
        <View className="gap-5">
          <View>
            <Input
              label="Goal"
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Get a senior UX design job"
              autoFocus
              maxLength={GOAL_TITLE_MAX}
              returnKeyType="done"
              accessibilityLabel="Goal title"
            />
            <Text className="mt-1 text-right text-[13px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
              {title.length}/{GOAL_TITLE_MAX}
            </Text>
          </View>
          <Input label="Description (optional)" value={description} onChangeText={setDescription} placeholder="Why it matters, in a line" accessibilityLabel="Goal description" />
          <View className="flex-row gap-3">
            <View className="flex-1">
              <DateInput label="Start date" value={startDate} onChange={setStartDate} clearable />
            </View>
            <View className="flex-1">
              <DateInput label="Target date" value={targetDate} onChange={setTargetDate} clearable />
            </View>
          </View>
        </View>
        <FinishLineFields schedule={schedule} goalId={goal?.id ?? null} draft={finish} onChange={setFinish} errors={errors} />
        <BuilderHints hints={hints} />
      </View>
    </BottomSheet>
  );
}
