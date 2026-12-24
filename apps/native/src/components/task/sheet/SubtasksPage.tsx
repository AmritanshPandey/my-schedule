import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, Pressable, View } from 'react-native';
import { IconClipboardText, IconClock, IconSparkles, IconSquare, IconSquareCheckFilled } from '@tabler/icons-react-native';
import { uid } from '@planr/core/lib/id';
import { formatMinutes } from '@planr/core/lib/timeUtils';
import type { SubtaskDraft } from '@planr/core/lib/subtaskDraft';
import { parseSubtaskLine, subtaskLineHint, subtaskSummary, subtaskWords, withSubtaskField } from '@planr/core/lib/subtaskLine';
import { defaultSubtaskMode, type SubtaskMode } from '@planr/core/lib/subtaskMode';
import { SUBTASK_MODE_HINT, SUBTASK_MODE_LABEL } from '@planr/core/lib/subtaskModeCopy';
import type { TaskFieldTemplate } from '@planr/core/lib/taskFields';
import type { SubtaskFieldKey, TaskCategory } from '@planr/core/lib/scheduleTypes';
import { analysisKindFor } from '@planr/core/lib/categoryAnalysis';
import type { StepDraft } from '@planr/core/lib/ai/onDeviceChecks';
import type { TaskTypeValue } from '@planr/core/lib/scheduleTypes';
import type { TaskDraft } from '@planr/core/lib/taskDraft/index';
import { haptic } from '../../../lib/haptics';
import { cancelAI, suggestSteps, useOnDeviceAI } from '../../../lib/ai/onDeviceAI';
import Button from '../../ui/Button';
import ActionBar from '../../ui/ActionBar';
import { SheetScrollContext } from '../../ui/BottomSheet';
import { Icon } from '../../ui/Icon';
import { FORM_CONTROL_BASE, Textarea } from '../../ui/Input';
import SegmentedControl from '../../ui/SegmentedControl';
import { Text, TextInput } from '../../ui/Text';
import SubtaskDraftRow from '../SubtaskDraftRow';
import { SheetPage } from './SheetPager';
import { pastedLines } from './pasteList';

/**
 * Subtask times against the task's allotted time. Only `timeMinutes` counts
 * (the free-text `duration` holds reps and notes); the buffer between steps
 * adds one gap per pair of consecutive subtasks.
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
  const bufferTotal = taskType !== 'commitment' && stepBuffer && stepCount > 1 ? stepBuffer * (stepCount - 1) : 0;
  const combined = any || bufferTotal > 0 ? total + bufferTotal : null;
  const error =
    taskType !== 'commitment' && combined != null && allottedMinutes != null && combined > allottedMinutes
      ? `Subtasks add up to ${formatMinutes(combined)}${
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
  /** The task's category's subtask fields (subtaskFieldsFor). */
  categoryFields: readonly SubtaskFieldKey[];
  /** The task's category: its name, and what kind of steps to suggest. */
  category?: TaskCategory;
  allottedMinutes: number | null;
  /** Change which fields the category's subtasks show; it acts at once, outside Save. */
  onSetCategorySubtaskFields?: (categoryId: string, fields: SubtaskFieldKey[] | undefined) => void;
  /** Copy a subtask into other existing tasks; it acts at once, outside Save. */
  onCopyToTask?: (subtask: SubtaskDraft) => void;
  /** `listChanged` is true when the subtasks were changed by hand. */
  onCommit: (draft: TaskDraft, listChanged: boolean) => void;
  onBack: () => void;
}

const sameList = (a: SubtaskDraft[], b: SubtaskDraft[]) => JSON.stringify(a) === JSON.stringify(b);

const STEP_FIELDS: readonly SubtaskFieldKey[] = ['time'];

/** The subtask / step list: type a line to add, tap one to edit, move up/down to reorder, paste a list, the checklist-or-steps mode. Works on a local copy until Save. */
export default function SubtasksPage({ draft, fieldTemplate, categoryFields, category, allottedMinutes, onSetCategorySubtaskFields, onCopyToTask, onCommit, onBack }: SubtasksPageProps) {
  const { taskType, stepBuffer } = draft;
  const [subtasks, setSubtasks] = useState<SubtaskDraft[]>(draft.subtasks);
  const [modeChoice, setModeChoice] = useState<SubtaskMode | null>(draft.subtaskMode);
  const mode = modeChoice ?? defaultSubtaskMode(draft.schedule.mode === 'once');
  const words = subtaskWords(fieldTemplate);
  const fields = taskType === 'task' ? categoryFields : STEP_FIELDS;
  const [openId, setOpenId] = useState<string | null>(null);
  const [lineText, setLineText] = useState('');
  const lineRef = useRef<ComponentRef<typeof TextInput>>(null);
  const scrollToEnd = useContext(SheetScrollContext);
  const justAdded = useRef(false);
  const lastAdded = useRef<{ held: string; at: number } | null>(null);
  const typed = lineText.trim() ? { id: '', ...parseSubtaskLine(lineText, fields) } : null;
  const typedSummary = typed ? subtaskSummary(typed) : '';
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const check = subtaskTimeCheck(subtasks, taskType, stepBuffer, allottedMinutes);
  const ai = useOnDeviceAI();
  const kind = category ? analysisKindFor(category) : 'general';
  // Suggested steps: null = none asked for, [] = asked and nothing usable came back.
  const [ideas, setIdeas] = useState<StepDraft[] | null>(null);
  const [picked, setPicked] = useState<boolean[]>([]);
  const [thinking, setThinking] = useState(false);
  useEffect(() => () => cancelAI(), []);

  async function suggest() {
    haptic('light');
    setThinking(true);
    setIdeas(null);
    const steps = await suggestSteps({
      title: draft.title,
      categoryTitle: category?.title,
      kind,
      durationMinutes: allottedMinutes ?? undefined,
      existing: subtasks.map((x) => x.title).filter((t) => t.trim()),
    });
    setThinking(false);
    setIdeas(steps);
    setPicked(steps.map(() => true));
  }

  function addIdeas() {
    if (!ideas) return;
    const chosen = ideas.filter((_, i) => picked[i]);
    const strength = kind === 'strength' && taskType === 'task';
    const rows: SubtaskDraft[] = chosen.map((st) => ({
      id: uid(),
      title: st.title,
      info: '',
      duration: '',
      ...(strength && (st.sets || st.reps || st.weight)
        ? { targets: { sets: st.sets, reps: st.reps, weight: st.weight, weightUnit: st.weight ? ('kg' as const) : undefined } }
        : {}),
      ...(st.minutes ? { timeMinutes: st.minutes } : {}),
    }));
    // An empty row left at the end is replaced, as with a pasted list.
    setSubtasks((list) => [...list.filter((x, i) => x.title.trim() || i < list.length - 1), ...rows]);
    haptic('medium');
    setIdeas(null);
  }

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

  const fromLine = (line: string): SubtaskDraft => ({ id: uid(), ...parseSubtaskLine(line, fields) });
  /** With one line per row pasted; an empty row left at the end is replaced, not kept beside them. */
  const withPasted = (list: SubtaskDraft[]) => {
    const lines = pastedLines(pasteText);
    return lines.length > 0 ? [...list.filter((s, i) => s.title.trim() || i < list.length - 1), ...lines.map(fromLine)] : list;
  };
  const withTyped = (list: SubtaskDraft[]) => (lineText.trim() ? [...list, fromLine(lineText)] : list);

  /**
   * What the field holds, less any line just added from it: iOS drops a clear
   * that arrives after the next letter, so the old line is still in front.
   */
  function unadded(held: string) {
    const last = lastAdded.current;
    if (!last || Date.now() - last.at > 500 || held.length <= last.held.length || !held.startsWith(last.held)) {
      lastAdded.current = null;
      return held;
    }
    last.at = Date.now();
    return held.slice(last.held.length);
  }

  /** `held` is what the field holds, which fast typing can put ahead of `lineText`. */
  function add(held: string) {
    const text = unadded(held);
    if (!text.trim()) return;
    haptic('light');
    const item = fromLine(text);
    const summary = subtaskSummary(item);
    AccessibilityInfo.announceForAccessibility(`Added ${item.title}${summary ? `, ${summary}` : ''}`);
    setSubtasks((list) => [...list, item]);
    justAdded.current = true;
    lastAdded.current = { held, at: Date.now() };
    setLineText('');
    lineRef.current?.focus();
  }

  const toggle = useCallback((id: string) => setOpenId((open) => (open === id ? null : id)), []);

  const forAll = useMemo(
    () =>
      category && onSetCategorySubtaskFields && taskType === 'task'
        ? {
            what: `${category.title} ${words.many}`,
            show: (key: SubtaskFieldKey) => {
              onSetCategorySubtaskFields(category.id, withSubtaskField(category, key));
              return () => onSetCategorySubtaskFields(category.id, category.subtaskFields);
            },
          }
        : undefined,
    [category, onSetCategorySubtaskFields, taskType, words.many],
  );

  function save() {
    // Whatever is still in the paste or add box counts: Save never drops it.
    const next = withTyped(pasteOpen ? withPasted(subtasks) : subtasks);
    onCommit({ ...draft, subtasks: next, subtaskMode: modeChoice }, !sameList(next, draft.subtasks));
  }

  function addPasted() {
    setSubtasks(withPasted(subtasks));
    setPasteText('');
    setPasteOpen(false);
  }

  const pasted = pastedLines(pasteText).length;

  return (
    <SheetPage
      title={words.heading}
      leading="back"
      onLeading={onBack}
      footer={
        <ActionBar primary={{ label: 'Save', testID: 'page-save', onPress: save }} />
      }
    >
      <View className="gap-3">
        <View className="flex-row items-center gap-1">
          <Text numberOfLines={1} className="min-w-0 flex-1 text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">{category?.title ?? ''}</Text>
          {ai.ready && draft.title.trim() ? (
            <Button
              variant="ghost"
              size="sm"
              testID="suggest-steps"
              disabled={thinking}
              onPress={() => void suggest()}
              icon={thinking ? <ActivityIndicator size="small" /> : <Icon icon={IconSparkles} size={15} strokeWidth={2} className="text-neutral-600 dark:text-neutral-300" />}
            >
              {thinking ? 'Thinking…' : `Suggest ${words.many}`}
            </Button>
          ) : null}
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

        {ideas ? (
          <View testID="step-ideas" className="gap-1 rounded-2xl border border-neutral-200 bg-neutral-50 p-3 dark:border-white/[0.08] dark:bg-white/[0.04]">
            {ideas.length === 0 ? (
              <Text className="py-1 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">No {words.many} to suggest for this one. Try a more specific title.</Text>
            ) : (
              ideas.map((st, i) => {
                const detail = [
                  st.sets && st.reps ? `${st.sets} × ${st.reps}` : st.sets ? `${st.sets} sets` : st.reps ? `${st.reps} reps` : null,
                  st.weight ? `${st.weight} kg` : null,
                  st.minutes ? formatMinutes(st.minutes) : null,
                ].filter(Boolean).join(' · ');
                return (
                  <Pressable
                    key={`${st.title}-${i}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: picked[i] }}
                    accessibilityLabel={detail ? `${st.title}, ${detail}` : st.title}
                    onPress={() => setPicked((p) => p.map((v, j) => (j === i ? !v : v)))}
                    className="min-h-[44px] flex-row items-center gap-3 rounded-xl px-1"
                  >
                    <Icon
                      icon={picked[i] ? IconSquareCheckFilled : IconSquare}
                      size={20}
                      strokeWidth={2}
                      className={picked[i] ? 'text-neutral-950 dark:text-white' : 'text-neutral-400 dark:text-neutral-500'}
                    />
                    <Text className="min-w-0 flex-1 text-[14px] font-semibold text-neutral-900 dark:text-white">{st.title}</Text>
                    {detail ? <Text className="text-[14px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">{detail}</Text> : null}
                  </Pressable>
                );
              })
            )}
            <View className="mt-1 flex-row gap-2">
              <Button variant="ghost" size="md" onPress={() => setIdeas(null)}>
                {ideas.length ? 'Dismiss' : 'OK'}
              </Button>
              {ideas.length ? (
                <View className="flex-1">
                  <Button size="md" fullWidth onPress={addIdeas} disabled={!picked.some(Boolean)}>
                    {(() => {
                      const n = picked.filter(Boolean).length;
                      return `Add ${n} ${n === 1 ? words.one : words.many}`;
                    })()}
                  </Button>
                </View>
              ) : null}
            </View>
            <Text className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400">Suggested on device. Check the figures before you train.</Text>
          </View>
        ) : null}

        {pasteOpen ? (
          <View className="gap-2">
            <Textarea value={pasteText} onChangeText={setPasteText} placeholder={'One per line\nBullets and numbers are dropped'} accessibilityLabel={`Paste ${words.many}, one per line`} autoFocus />
            <Button size="md" fullWidth variant="secondary" onPress={addPasted} disabled={pasted === 0}>
              {`Add ${pasted || ''} ${pasted === 1 ? words.one : words.many}`}
            </Button>
          </View>
        ) : null}

        {taskType === 'task' && check.stepCount > 0 ? (
          <View testID="subtask-mode">
            <SegmentedControl<SubtaskMode>
              ariaLabel={`What happens to ticked ${words.many}`}
              options={MODE_OPTIONS}
              value={mode}
              onChange={(next) => {
                haptic('light');
                setModeChoice(next);
              }}
            />
            <Text className="mt-1.5 text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">{SUBTASK_MODE_HINT[mode]}</Text>
          </View>
        ) : null}

        {subtasks.map((s, i) => (
          <SubtaskDraftRow
            key={s.id}
            draft={s}
            open={openId === s.id}
            onToggle={toggle}
            noun={words.one}
            forAll={forAll}
            showDeadline={taskType === 'task'}
            fields={fields}
            onChange={update}
            onDelete={remove}
            onDuplicate={duplicate}
            onMove={move}
            canMoveUp={i > 0}
            canMoveDown={i < subtasks.length - 1}
            onCopyToTask={onCopyToTask ? (id) => { const sub = subtasks.find((x) => x.id === id); if (sub) onCopyToTask(sub); } : undefined}
          />
        ))}

        <View
          testID="subtask-add"
          className="gap-1.5"
          // Each new item pushes this down; follow it, or it ends up under the keyboard.
          onLayout={() => {
            if (justAdded.current) scrollToEnd?.();
            justAdded.current = false;
          }}
        >
          <View className="flex-row items-center gap-2">
            <TextInput
              ref={lineRef}
              value={lineText}
              onChangeText={(held) => setLineText(unadded(held))}
              onSubmitEditing={(e) => add(e.nativeEvent.text)}
              submitBehavior="submit"
              returnKeyType="done"
              placeholder={subtaskLineHint(fields)}
              accessibilityLabel={`Add ${words.one}`}
              autoComplete="off"
              className={`h-12 flex-1 px-3.5 text-[16px] ${FORM_CONTROL_BASE}`}
            />
            <Button variant="secondary" size="md" onPress={() => add(lineText)} disabled={!lineText.trim()}>
              Add
            </Button>
          </View>
          {/* What the line was read as, before it's added. */}
          {typed && typedSummary ? (
            <Text testID="subtask-preview" accessibilityLiveRegion="polite" className="px-3.5 text-[14px] font-medium tabular-nums text-neutral-600 dark:text-neutral-400">
              <Text className="font-semibold text-neutral-900 dark:text-white">{typed.title}</Text>
              {` · ${typedSummary}`}
            </Text>
          ) : null}
        </View>

        {check.stepCount > 0 || check.combined != null ? (
          <View
            className={`flex-row items-center justify-between gap-3 rounded-xl border px-3 py-2 ${
              check.error ? 'border-rose-300/60 bg-rose-50/60 dark:border-rose-400/25 dark:bg-rose-500/[0.06]' : 'border-blue-200/60 bg-blue-50/50 dark:border-blue-400/20 dark:bg-blue-500/[0.06]'
            }`}
          >
            <View className="flex-1 flex-row items-center gap-1.5">
              <Icon icon={IconClock} size={13} strokeWidth={2.2} className={check.error ? 'text-rose-500 dark:text-rose-400' : 'text-blue-500 dark:text-blue-400'} />
              <Text className="flex-1 text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">
                Total time
                {check.bufferTotal > 0 ? ` (incl. ${formatMinutes(check.bufferTotal)} buffer)` : ''}
              </Text>
            </View>
            <Text className={`text-[14px] font-extrabold tabular-nums ${check.error ? 'text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'}`}>
              {check.combined != null ? formatMinutes(check.combined) : '—'}
              {allottedMinutes != null ? <Text className="text-neutral-600 dark:text-neutral-400"> / {formatMinutes(allottedMinutes)}</Text> : null}
            </Text>
          </View>
        ) : null}
        {check.error ? <Text className="text-[14px] font-semibold text-rose-600 dark:text-rose-400">{check.error}</Text> : null}
      </View>
    </SheetPage>
  );
}
