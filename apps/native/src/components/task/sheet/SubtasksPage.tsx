import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { IconClipboardText, IconClock } from '@tabler/icons-react-native';
import { uid } from '@planr/core/lib/id';
import { formatMinutes } from '@planr/core/lib/timeUtils';
import type { SubtaskDraft } from '@planr/core/lib/subtaskDraft';
import { defaultSubtaskMode, type SubtaskMode } from '@planr/core/lib/subtaskMode';
import { SUBTASK_MODE_HINT, SUBTASK_MODE_LABEL } from '@planr/core/lib/subtaskModeCopy';
import type { TaskFieldTemplate } from '@planr/core/lib/taskFields';
import type { SubtaskFieldKey } from '@planr/core/lib/scheduleTypes';
import type { TaskTypeValue } from '@planr/core/lib/scheduleTypes';
import type { TaskDraft } from '@planr/core/lib/taskDraft/index';
import { haptic } from '../../../lib/haptics';
import AddRowButton from '../../ui/AddRowButton';
import Button from '../../ui/Button';
import { Icon } from '../../ui/Icon';
import { Textarea } from '../../ui/Input';
import SegmentedControl from '../../ui/SegmentedControl';
import { Text } from '../../ui/Text';
import SubtaskDraftRow from '../SubtaskDraftRow';
import { SheetPage } from './SheetPager';
import { pastedLines } from './pasteList';

/**
 * Subtask / step times against the task's allotted time. Only `timeMinutes`
 * counts (the free-text `duration` holds reps and notes); a session's buffer
 * adds one gap per pair of consecutive steps.
 */
export function subtaskTimeCheck(subtasks: SubtaskDraft[], taskType: TaskTypeValue, stepBuffer: number | undefined, allottedMinutes: number | null) {
  let total = 0;
  let any = false;
  let stepCount = 0;
  for (const s of subtasks) {
    if (!s.title.trim()) continue;
    stepCount += 1;
    if (s.timeMinutes != null && s.timeMinutes > 0) {
      total += s.timeMinutes;
      any = true;
    }
  }
  const bufferTotal = taskType === 'session' && stepBuffer && stepCount > 1 ? stepBuffer * (stepCount - 1) : 0;
  const combined = any || bufferTotal > 0 ? total + bufferTotal : null;
  const error =
    taskType !== 'commitment' && combined != null && allottedMinutes != null && combined > allottedMinutes
      ? `${taskType === 'session' ? 'Steps' : 'Subtasks'} add up to ${formatMinutes(combined)}${
          bufferTotal > 0 ? ` (incl. ${formatMinutes(bufferTotal)} buffer)` : ''
        }, but this task only has ${formatMinutes(allottedMinutes)}. Trim durations or extend the time.`
      : null;
  return { stepCount, bufferTotal, combined, error };
}

const MODE_OPTIONS = [
  { value: 'checklist', label: SUBTASK_MODE_LABEL.checklist },
  { value: 'steps', label: SUBTASK_MODE_LABEL.steps },
] as const satisfies readonly { value: SubtaskMode; label: string }[];

interface SubtasksPageProps {
  draft: TaskDraft;
  fieldTemplate: TaskFieldTemplate | null;
  /** The task's category's subtask fields (subtaskFieldsFor); a session's steps keep Time only. */
  categoryFields: readonly SubtaskFieldKey[];
  allottedMinutes: number | null;
  /** Copy a subtask into other existing tasks; it acts at once, outside Save. */
  onCopyToTask?: (subtask: SubtaskDraft) => void;
  /** `listChanged` is true when the subtasks were changed by hand. */
  onCommit: (draft: TaskDraft, listChanged: boolean) => void;
  onBack: () => void;
}

const sameList = (a: SubtaskDraft[], b: SubtaskDraft[]) => JSON.stringify(a) === JSON.stringify(b);

const STEP_FIELDS: readonly SubtaskFieldKey[] = ['time'];

/** The subtask / step list, move up/down to reorder, paste a list, the checklist-or-steps mode. Works on a local copy until Save. */
export default function SubtasksPage({ draft, fieldTemplate, categoryFields, allottedMinutes, onCopyToTask, onCommit, onBack }: SubtasksPageProps) {
  const { taskType, stepBuffer } = draft;
  const [subtasks, setSubtasks] = useState<SubtaskDraft[]>(draft.subtasks);
  const [modeChoice, setModeChoice] = useState<SubtaskMode | null>(draft.subtaskMode);
  const mode = modeChoice ?? defaultSubtaskMode(draft.schedule.mode === 'once');
  const [focusNew, setFocusNew] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const check = subtaskTimeCheck(subtasks, taskType, stepBuffer, allottedMinutes);

  const update = useCallback((id: string, next: SubtaskDraft) => setSubtasks((list) => list.map((s) => (s.id === id ? next : s))), []);
  const remove = useCallback((id: string) => setSubtasks((list) => list.filter((s) => s.id !== id)), []);
  const duplicate = useCallback((id: string) => {
    setSubtasks((list) => {
      const i = list.findIndex((s) => s.id === id);
      if (i === -1) return list;
      return [...list.slice(0, i + 1), { ...list[i], id: uid() }, ...list.slice(i + 1)];
    });
  }, []);
  /** The web's drag-to-reorder, as move up/down. */
  const move = useCallback((id: string, direction: 'up' | 'down') => {
    setSubtasks((list) => {
      const i = list.findIndex((s) => s.id === id);
      const j = direction === 'up' ? i - 1 : i + 1;
      if (i === -1 || j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }, []);

  function add() {
    setSubtasks((list) => [...list, { id: uid(), title: '', info: '', duration: '' }]);
    setFocusNew(true);
  }

  function addPasted() {
    const lines = pastedLines(pasteText);
    if (lines.length === 0) return;
    // An empty row left at the end is replaced by the first pasted line, not kept beside it.
    setSubtasks((list) => [...list.filter((s, i) => s.title.trim() || i < list.length - 1), ...lines.map((title) => ({ id: uid(), title, info: '', duration: '' }))]);
    setPasteText('');
    setPasteOpen(false);
  }

  const noun = taskType === 'session' ? 'step' : 'subtask';
  const pasted = pastedLines(pasteText).length;

  return (
    <SheetPage
      title={taskType === 'session' ? 'Steps' : 'Subtasks'}
      leading="back"
      onLeading={onBack}
      footer={
        <Button testID="page-save" size="lg" fullWidth onPress={() => onCommit({ ...draft, subtasks, subtaskMode: modeChoice }, !sameList(subtasks, draft.subtasks))}>
          Save
        </Button>
      }
    >
      <View className="gap-3">
        <View className="flex-row justify-end">
          <Button
            variant="ghost"
            size="sm"
            accessibilityState={{ expanded: pasteOpen }}
            onPress={() => setPasteOpen((v) => !v)}
            icon={<Icon icon={IconClipboardText} size={15} strokeWidth={2} className="text-neutral-600 dark:text-neutral-300" />}
          >
            Paste a list
          </Button>
        </View>

        {pasteOpen ? (
          <View className="gap-2">
            <Textarea value={pasteText} onChangeText={setPasteText} placeholder={'One per line\nBullets and numbers are dropped'} accessibilityLabel={`Paste ${noun}s, one per line`} autoFocus />
            <Button size="md" fullWidth variant="secondary" onPress={addPasted} disabled={pasted === 0}>
              {`Add ${pasted || ''} ${noun}${pasted === 1 ? '' : 's'}`}
            </Button>
          </View>
        ) : null}

        {taskType === 'task' && check.stepCount > 0 ? (
          <View testID="subtask-mode">
            <SegmentedControl<SubtaskMode>
              ariaLabel="What happens to ticked subtasks"
              options={MODE_OPTIONS}
              value={mode}
              onChange={(next) => {
                haptic('light');
                setModeChoice(next);
              }}
            />
            <Text className="mt-1.5 text-[12px] leading-snug text-neutral-600 dark:text-neutral-400">{SUBTASK_MODE_HINT[mode]}</Text>
          </View>
        ) : null}

        {subtasks.map((s, i) => (
          <SubtaskDraftRow
            key={s.id}
            draft={s}
            autoFocus={focusNew && i === subtasks.length - 1}
            showDeadline={taskType === 'task'}
            fields={taskType === 'task' ? categoryFields : STEP_FIELDS}
            onChange={update}
            onDelete={remove}
            onDuplicate={duplicate}
            onMove={move}
            canMoveUp={i > 0}
            canMoveDown={i < subtasks.length - 1}
            onCopyToTask={onCopyToTask ? (id) => { const sub = subtasks.find((x) => x.id === id); if (sub) onCopyToTask(sub); } : undefined}
          />
        ))}

        <AddRowButton label={taskType === 'session' ? 'Add step' : fieldTemplate ? `Add ${fieldTemplate.itemLabel}` : 'Add subtask'} onClick={add} />

        {check.stepCount > 0 || check.combined != null ? (
          <View
            className={`flex-row items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
              check.error ? 'border-rose-300/60 bg-rose-50/60 dark:border-rose-400/25 dark:bg-rose-500/[0.06]' : 'border-blue-200/60 bg-blue-50/50 dark:border-blue-400/20 dark:bg-blue-500/[0.06]'
            }`}
          >
            <View className="flex-1 flex-row items-center gap-1.5">
              <Icon icon={IconClock} size={13} strokeWidth={2.2} className={check.error ? 'text-rose-500 dark:text-rose-400' : 'text-blue-500 dark:text-blue-400'} />
              <Text className="flex-1 text-[12px] font-semibold text-neutral-600 dark:text-neutral-400">
                Total {noun} time
                {check.bufferTotal > 0 ? ` (incl. ${formatMinutes(check.bufferTotal)} buffer)` : ''}
              </Text>
            </View>
            <Text className={`text-[13px] font-extrabold tabular-nums ${check.error ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'}`}>
              {check.combined != null ? formatMinutes(check.combined) : '—'}
              {allottedMinutes != null ? <Text className="text-neutral-600 dark:text-neutral-400"> / {formatMinutes(allottedMinutes)}</Text> : null}
            </Text>
          </View>
        ) : null}
        {check.error ? <Text className="text-[12px] font-semibold text-rose-600 dark:text-rose-400">{check.error}</Text> : null}
      </View>
    </SheetPage>
  );
}
