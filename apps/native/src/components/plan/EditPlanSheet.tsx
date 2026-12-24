import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import type { Plan, Schedule } from '@planr/core/lib/scheduleTypes';
import type { AccentColor } from '@planr/core/lib/colorSystem';
import { followSaved } from '@planr/core/lib/formDraft';
import { planEndDateError } from '@planr/core/lib/planDates';
import { planGoalChangeNote, updatePlan } from '@planr/core/lib/planMutations';
import { SECTION_ICONS } from '../SectionIcons';
import BottomSheet from '../ui/BottomSheet';
import SheetHeader from '../ui/SheetHeader';
import ActionBar from '../ui/ActionBar';
import Input from '../ui/Input';
import { FieldError } from '../ui/FormChips';
import { typography } from '../ui/Typography';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import { PLAN_TITLE_MAX, PlanDateFields, iconPickerClass } from './planFormShared';
import { GoalChips } from './AddPlanSheet';

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

function planToDraft(plan: Plan) {
  return {
    title: plan.title,
    description: plan.description ?? '',
    startDate: plan.startDate ?? '',
    endDate: plan.endDate ?? '',
    icon: plan.emoji,
    color: plan.color,
    goalId: plan.goalId ?? '',
  };
}

/**
 * Native port of components/plan/EditPlanSheet.tsx — edit a plan's details.
 * Saving re-constrains the plan's tasks to the new window and recomputes the
 * roadmap timeline, exactly like the web.
 */
export default function EditPlanSheet({
  planId,
  plan,
  setSchedule,
  onClose,
  schedule,
}: {
  planId: string | null;
  plan: Plan | null;
  setSchedule: SetScheduleFn;
  onClose: () => void;
  schedule: Schedule;
}) {
  const [draft, setDraft] = useState({
    title: '',
    description: '',
    startDate: '',
    endDate: '',
    icon: 'brain',
    color: 'cyan' as AccentColor,
    goalId: '',
  });

  const { goals } = schedule;
  const [saveTried, setSaveTried] = useState(false);
  const dateError = planEndDateError(draft.startDate, draft.endDate);
  const shownDateError = saveTried ? dateError : null;
  const goalNote = planId ? planGoalChangeNote(schedule, planId, draft.goalId) : null;

  useEffect(() => {
    if (goalNote) AccessibilityInfo.announceForAccessibility(goalNote);
  }, [goalNote]);

  // Fill the form when it opens on a plan. If that plan is replaced while the
  // form is open, only the fields the user left alone follow it.
  const filled = useRef<{ planId: string; draft: ReturnType<typeof planToDraft> } | null>(null);
  useEffect(() => {
    if (!planId) filled.current = null;
    if (!planId || !plan) return;
    const before = filled.current;
    const saved = planToDraft(plan);
    filled.current = { planId, draft: saved };
    if (before?.planId === planId) {
      setDraft((typed) => followSaved(typed, before.draft, saved));
    } else {
      setSaveTried(false);
      setDraft(saved);
    }
  }, [planId, plan]);

  function handleSave() {
    if (!planId || !draft.title.trim()) return;
    if (dateError) {
      setSaveTried(true);
      return;
    }
    setSchedule((prev) => updatePlan(prev, planId, draft));
    onClose();
  }

  return (
    <BottomSheet
      open={!!planId}
      onClose={onClose}
      fullHeight
      footer={
        <ActionBar
          primary={{ label: 'Save changes', onPress: handleSave, disabled: !draft.title.trim() }}
          note={shownDateError ? <FieldError quiet>{shownDateError}</FieldError> : null}
        />
      }
    >
      <View className="gap-7 p-5 pb-8">
        <SheetHeader eyebrow="Edit" title="Plan details" onClose={onClose} />
        <View className="gap-5">
          <View>
            <Input
              label="Title"
              value={draft.title}
              onChangeText={(v) => setDraft((d) => ({ ...d, title: v }))}
              placeholder="Plan title"
              maxLength={PLAN_TITLE_MAX}
              accessibilityLabel="Plan title"
            />
            <Text className="mt-1 text-right text-[12px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
              {draft.title.length}/{PLAN_TITLE_MAX}
            </Text>
          </View>
          <Input label="Description (optional)" value={draft.description} onChangeText={(v) => setDraft((d) => ({ ...d, description: v }))} placeholder="What it's for, in a line" accessibilityLabel="Plan description" />
          <PlanDateFields
            startDate={draft.startDate}
            endDate={draft.endDate}
            onChange={(startDate, endDate) => setDraft((d) => ({ ...d, startDate, endDate }))}
            error={shownDateError}
          />

          {goals.length > 0 && (
            <View>
              <Text className={`mb-2 ${typography.eyebrow}`}>
                Goal <Text className="font-normal normal-case text-neutral-500 dark:text-neutral-400">(optional)</Text>
              </Text>
              <GoalChips goals={goals} value={draft.goalId} onChange={(id) => setDraft((d) => ({ ...d, goalId: id }))} />
              {goalNote ? <Text className="mt-2 text-[14px] font-medium leading-snug text-amber-700 dark:text-amber-400">{goalNote}</Text> : null}
            </View>
          )}

          <View>
            <Text className={`mb-2 ${typography.eyebrow}`}>Icon</Text>
            <View className="flex-row flex-wrap gap-2">
              {SECTION_ICONS.map(({ name, label, icon: glyph }) => {
                const cls = iconPickerClass(draft.icon === name);
                return (
                  <Pressable
                    key={name}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    accessibilityState={{ selected: draft.icon === name }}
                    onPress={() => setDraft((d) => ({ ...d, icon: name }))}
                    className={`${cls.box} min-h-[64px] w-[23%]`}
                  >
                    <Icon icon={glyph} size={22} strokeWidth={1.6} className={cls.icon} />
                    <Text numberOfLines={1} className={`text-[12px] font-semibold leading-tight ${cls.icon}`}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </View>
    </BottomSheet>
  );
}
