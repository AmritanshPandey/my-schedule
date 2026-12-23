import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { REMINDER_LEAD_OPTIONS, leadLabel } from '@planr/core/lib/reminders';
import type { Task } from '@planr/core/lib/scheduleTypes';
import type { TaskDraft } from '@planr/core/lib/taskDraft/index';
import { haptic } from '../../../lib/haptics';
import ActionBar from '../../ui/ActionBar';
import { ChoiceChip } from '../../ui/FormChips';
import { Textarea } from '../../ui/Input';
import { Text } from '../../ui/Text';
import Toggle from '../../ui/Toggle';
import ChipWrap from './ChipWrap';
import { PageLabel, SheetPage } from './SheetPager';

const BUFFER_OPTIONS = [0, 1, 2, 5, 10];

interface MorePageProps {
  draft: TaskDraft;
  defaultLead: number;
  /** "Occurs with": only for a saved task, when the host can merge. It acts at once, outside Save. */
  merge?: {
    partner: Task | null;
    candidates: Task[];
    onMerge?: (partnerId: string) => void;
    onUnmerge?: () => void;
  };
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
}

/** Note, reminder, streak, the buffer between steps, and "Occurs with". Works on a local copy until Save. */
export default function MorePage({ draft, defaultLead, merge, onCommit, onBack }: MorePageProps) {
  const [note, setNote] = useState(draft.note);
  const [reminderLead, setReminderLead] = useState(draft.reminderLead);
  const [streak, setStreak] = useState(draft.streak);
  const [stepBuffer, setStepBuffer] = useState(draft.stepBuffer);

  return (
    <SheetPage
      title={draft.taskType === 'commitment' ? 'Note and reminder' : 'Note, reminder and streak'}
      leading="back"
      onLeading={onBack}
      footer={
        <ActionBar primary={{ label: 'Save', testID: 'page-save', onPress: () => onCommit({ ...draft, note, reminderLead, streak, stepBuffer }) }} />
      }
    >
      <View>
        <PageLabel>Note</PageLabel>
        <Textarea value={note} onChangeText={setNote} placeholder="Short note or context…" autoComplete="off" accessibilityLabel="Task note" />
      </View>

      <View>
        <PageLabel>Reminder</PageLabel>
        <ChipWrap label="Reminder">
          {/* A chip equal to the default would only repeat it, unless this task already chose it. */}
          {[undefined, ...REMINDER_LEAD_OPTIONS.filter((m) => m !== defaultLead || reminderLead === m)].map((m) => (
            <ChoiceChip
              key={m ?? 'default'}
              active={reminderLead === m}
              label={m === undefined ? `Default (${leadLabel(defaultLead).toLowerCase()})` : m === 0 ? 'At start' : `${m}m before`}
              onPress={() => {
                haptic('light');
                setReminderLead(m);
              }}
            />
          ))}
        </ChipWrap>
      </View>

      {draft.taskType !== 'commitment' ? (
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text className="text-[16px] font-semibold text-neutral-900 dark:text-white">Streak</Text>
            <Text className="text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">Count consecutive days you finish it.</Text>
          </View>
          <Toggle on={streak} onChange={setStreak} label="Streak" />
        </View>
      ) : null}

      {draft.taskType !== 'commitment' && draft.subtasks.filter((s) => s.title.trim()).length > 1 ? (
        <View>
          <PageLabel>Buffer between steps</PageLabel>
          <ChipWrap label="Buffer between steps">
            {BUFFER_OPTIONS.map((mins) => (
              <ChoiceChip
                key={mins}
                active={(stepBuffer ?? 0) === mins}
                label={mins === 0 ? 'None' : `${mins}m`}
                onPress={() => {
                  haptic('light');
                  setStepBuffer(mins === 0 ? undefined : mins);
                }}
              />
            ))}
          </ChipWrap>
        </View>
      ) : null}

      {merge ? (
        <View>
          <PageLabel>Occurs with</PageLabel>
          {merge.partner ? (
            <View className="flex-row items-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 dark:border-white/10">
              <Text numberOfLines={1} className="min-w-0 flex-1 text-[15px] font-semibold text-neutral-800 dark:text-neutral-200">
                {merge.partner.title}
              </Text>
              {merge.onUnmerge ? (
                <Pressable accessibilityRole="button" onPress={merge.onUnmerge} className="h-11 shrink-0 items-center justify-center px-2">
                  <Text className="text-[14px] font-bold text-rose-600 dark:text-rose-400">Unmerge</Text>
                </Pressable>
              ) : null}
            </View>
          ) : merge.onMerge && merge.candidates.length > 0 ? (
            <View className="flex-row flex-wrap gap-1.5">
              {merge.candidates.map((c) => (
                <ChoiceChip key={c.id} active={false} label={`+ ${c.title}`} onPress={() => merge.onMerge?.(c.id)} />
              ))}
            </View>
          ) : (
            <Text className="text-[14px] text-neutral-600 dark:text-neutral-400">No overlapping tasks scheduled</Text>
          )}
        </View>
      ) : null}
    </SheetPage>
  );
}
