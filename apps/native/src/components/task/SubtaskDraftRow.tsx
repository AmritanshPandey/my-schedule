import { memo, useState } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { IconArrowDown, IconArrowUp, IconChevronDown, IconPlus, IconTrendingUp, IconClock, IconCopy, IconCornerDownRight, IconTrash } from '@tabler/icons-react-native';
import type { DeadlineScope } from '@planr/core/lib/subtaskDeadline';
import { parseDurationMinutes, formatMinutes } from '@planr/core/lib/timeUtils';
import { buildDeleteConfirmationCopy } from '@planr/core/lib/deleteConfirm';
import type { SubtaskDraft } from '@planr/core/lib/subtaskDraft';
import { subtaskSummary } from '@planr/core/lib/subtaskLine';
import type { SubtaskTargets } from '@planr/core/lib/scheduleEntry';
import { SUBTASK_FIELDS, filledSubtaskFields, visibleSubtaskFields } from '@planr/core/lib/taskFields';
import type { SubtaskFieldKey } from '@planr/core/lib/scheduleTypes';
import { DEFAULT_PROGRESSION_THRESHOLD } from '@planr/core/lib/subtaskProgression';
import type { SubtaskProgression } from '@planr/core/lib/scheduleEntry';
import { todayISO } from '@planr/core/lib/dateUtils';
import { ChoiceChip } from '../ui/FormChips';
import { haptic } from '../../lib/haptics';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';
import { FORM_CONTROL_BASE } from '../ui/Input';
import ConfirmSheet from '../ui/ConfirmSheet';
import DateInput from '../ui/DateInput';
import { Icon } from '../ui/Icon';
import { Text, TextInput } from '../ui/Text';

export type { SubtaskDraft };

const SCOPE_LABEL: Record<DeadlineScope, string> = { day: 'Day', week: 'Wk', month: 'Mo' };

const ROW_INPUT = `${FORM_CONTROL_BASE} bg-white px-3 text-[17px] focus:bg-white dark:bg-white/[0.04] dark:focus:bg-white/[0.07]`;

/**
 * Native port of components/task/SubtaskDraftRow.tsx — one editable subtask
 * (one line until it's opened: then its name, the blocks its category brings, and
 * "Add field" for the rest). The web reorders by
 * dragging a grip; here the same reorder is two move buttons, since the web's
 * drag library has no native counterpart in this app.
 */
function SubtaskDraftRow(props: SubtaskDraftRowProps) {
  const { draft, open, onToggle, noun = 'subtask' } = props;
  const name = draft.title.trim() || 'Untitled';
  const summary = subtaskSummary(draft);

  return (
    <View className="rounded-2xl border border-neutral-200 bg-neutral-50/60 px-2.5 py-1 dark:border-white/[0.08] dark:bg-white/[0.02]">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={summary ? `Edit ${name}, ${summary}` : `Edit ${name}`}
        onPress={() => {
          haptic('light');
          onToggle(draft.id);
        }}
        className="min-h-[48px] flex-row items-center gap-3 rounded-lg px-1.5 py-1.5"
      >
        <View className="min-w-0 flex-1 flex-row flex-wrap items-baseline gap-x-3">
          <Text className={`text-[16px] font-semibold ${draft.title.trim() ? 'text-neutral-900 dark:text-white' : 'text-neutral-500 dark:text-neutral-400'}`}>{name}</Text>
          {summary ? <Text className="text-[14px] font-medium tabular-nums text-neutral-600 dark:text-neutral-400">{summary}</Text> : null}
        </View>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon icon={IconChevronDown} size={16} strokeWidth={2} className="text-neutral-500 dark:text-neutral-400" />
        </View>
      </Pressable>
      {open ? <SubtaskForm {...props} noun={noun} onDone={() => onToggle(draft.id)} /> : null}
    </View>
  );
}

interface SubtaskDraftRowProps {
  draft: SubtaskDraft;
  onChange: (id: string, updated: SubtaskDraft) => void;
  onDelete: (id: string) => void;
  onDuplicate?: (id: string) => void;
  onCopyToTask?: (id: string) => void;
  onMove?: (id: string, direction: 'up' | 'down') => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  /** Its boxes are showing. Closed, a subtask is one line: its name and figures. */
  open: boolean;
  onToggle: (id: string) => void;
  /** What the category calls one: "exercise", "ingredient". */
  noun?: string;
  /** Offers a field added here to every task in the category; `show` returns its undo. */
  forAll?: { what: string; show: (key: SubtaskFieldKey) => () => void };
  /** May a deadline be added from "Add field"? (A session's steps have none.) */
  showDeadline?: boolean;
  /**
   * The blocks this task's category brings (lib/taskFields.ts subtaskFieldsFor). The row also
   * shows any block this subtask already holds a value for, and any added by hand.
   */
  fields: readonly SubtaskFieldKey[];
}

/** The open subtask's boxes and actions. Mounted only while open, so its own text starts from the draft. */
function SubtaskForm({
  draft,
  onChange,
  onDelete,
  onDuplicate,
  onCopyToTask,
  onMove,
  canMoveUp = false,
  canMoveDown = false,
  showDeadline,
  fields,
  noun,
  forAll,
  onDone,
}: SubtaskDraftRowProps & { noun: string; onDone: () => void }) {
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteCopy = buildDeleteConfirmationCopy(noun, {
    name: draft.title.trim() || undefined,
    description: `This ${noun} will be removed from the task.`,
  });

  const [timeText, setTimeText] = useState(() => (draft.timeMinutes != null ? formatMinutes(draft.timeMinutes) : ''));
  const timeInvalid = timeText.trim() !== '' && parseDurationMinutes(timeText) == null;
  function handleTimeChange(text: string) {
    setTimeText(text);
    const mins = parseDurationMinutes(text);
    // Text that isn't a time shows its error and leaves the saved time alone.
    if (mins == null && text.trim()) return;
    onChange(draft.id, { ...draft, timeMinutes: mins != null && mins > 0 ? mins : undefined });
  }

  // The name plus the category's blocks. Blocks already holding a value when the row
  // opens, and blocks added by hand, are remembered, so clearing one doesn't make the
  // field vanish under the cursor.
  const [added, setAdded] = useState<SubtaskFieldKey[]>(() => filledSubtaskFields({ ...draft, task: draft.title }));
  const [menuOpen, setMenuOpen] = useState(false);
  const visible = visibleSubtaskFields(fields, { ...draft, task: draft.title }, added);
  const has = (key: SubtaskFieldKey) => visible.includes(key);
  const hiddenFields = SUBTASK_FIELDS.filter(
    (f) => !has(f.key) && (f.key !== 'deadline' || showDeadline) && (f.key !== 'progression' || has('setsReps')),
  );
  // The field last added by hand, offered to the whole category; `undo` is set once it's shown there.
  const [offer, setOffer] = useState<{ key: SubtaskFieldKey; undo?: () => void } | null>(null);
  function toggleForAll() {
    if (!offer || !forAll) return;
    haptic('light');
    offer.undo?.();
    if (!offer.undo) AccessibilityInfo.announceForAccessibility(`Shown for all ${forAll.what}`);
    setOffer({ key: offer.key, undo: offer.undo ? undefined : forAll.show(offer.key) });
  }
  function addField(key: SubtaskFieldKey) {
    haptic('light');
    setAdded((a) => [...a, key]);
    setOffer({ key });
    setMenuOpen(false);
  }
  function setTarget(key: keyof SubtaskTargets, value: SubtaskTargets[keyof SubtaskTargets]) {
    onChange(draft.id, { ...draft, targets: { ...draft.targets, [key]: value } });
  }
  const weightUnit = draft.targets?.weightUnit ?? 'kg';
  // Local text so a half-typed "2." keeps its point; the draft gets the number.
  const [costText, setCostText] = useState(() => (draft.cost != null ? String(draft.cost) : ''));
  function handleCostChange(raw: string) {
    setCostText(raw);
    const n = Number(raw.replace(',', '.'));
    onChange(draft.id, { ...draft, cost: raw.trim() === '' || !Number.isFinite(n) || n < 0 ? undefined : n });
  }

  // The time counts toward the task's allotted-time budget.
  const timeField = (
    <View className="relative h-10 w-[112px] shrink-0 justify-center">
      <View pointerEvents="none" className="absolute left-2.5 z-10">
        <Icon icon={IconClock} size={13} strokeWidth={2.2} className={timeInvalid ? 'text-rose-500 dark:text-rose-400' : 'text-blue-500 dark:text-blue-400'} />
      </View>
      <TextInput
        value={timeText}
        onChangeText={handleTimeChange}
        placeholder="15min"
        accessibilityLabel={`${Noun} time (minutes or hours)`}
        autoComplete="off"
        className={`h-10 w-full text-center font-bold ${ROW_INPUT} pl-6 ${
          timeInvalid ? 'border-rose-400 text-rose-600 dark:text-rose-400' : 'text-blue-600 dark:text-blue-400'
        }`}
      />
    </View>
  );
  const timeError = timeInvalid && <Text className="text-[13px] font-semibold text-rose-500 dark:text-rose-400">Use a time like 15min, 1h, or 1h30m.</Text>;
  const hasFigures = has('setsReps') || has('weight') || has('rest');
  const figureFields = hasFigures && (
    <View className="flex-row flex-wrap gap-2">
      {has('setsReps') && (
        <>
          <StrengthField label="Sets" value={draft.targets?.sets} placeholder="3" decimal={false} onChange={(n) => setTarget('sets', n)} />
          <StrengthField label="Reps" value={draft.targets?.reps} placeholder="10" decimal={false} onChange={(n) => setTarget('reps', n)} />
        </>
      )}
      {has('weight') && (
        <StrengthField
          label="Weight"
          value={draft.targets?.weight}
          placeholder="0"
          decimal
          onChange={(n) => setTarget('weight', n)}
          suffix={
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Weight unit: ${weightUnit}. Switch to ${weightUnit === 'kg' ? 'lb' : 'kg'}`}
              onPress={() => setTarget('weightUnit', weightUnit === 'kg' ? 'lb' : 'kg')}
              className="h-11 min-w-11 items-center justify-center px-2"
            >
              <Text className="text-[15px] font-semibold text-neutral-500 dark:text-neutral-400">{weightUnit}</Text>
            </Pressable>
          }
        />
      )}
      {has('rest') && (
        <StrengthField
          label="Rest"
          value={draft.restSeconds}
          placeholder="90"
          decimal={false}
          onChange={(n) => onChange(draft.id, { ...draft, restSeconds: n })}
          suffix={<Text className="pr-3 text-[15px] font-semibold text-neutral-500 dark:text-neutral-400">s</Text>}
        />
      )}
    </View>
  );
  const hasTextFields = has('detail') || has('info');

  return (
    <View className="gap-2 px-1.5 pb-2 pt-1">
      <View className="flex-row flex-wrap gap-2">
        <TextInput
          value={draft.title ?? ''}
          onChangeText={(v) => onChange(draft.id, { ...draft, title: v })}
          placeholder="Name"
          accessibilityLabel={`${Noun} name`}
          autoComplete="off"
          className={`h-10 min-w-[150px] flex-1 font-semibold ${ROW_INPUT}`}
        />
        {has('quantity') && (
          <TextInput
            value={draft.quantity ?? ''}
            onChangeText={(v) => onChange(draft.id, { ...draft, quantity: v })}
            placeholder="Qty"
            accessibilityLabel="Quantity"
            autoComplete="off"
            className={`h-10 w-[88px] shrink-0 text-center ${ROW_INPUT}`}
          />
        )}
        {has('cost') && (
          <TextInput
            value={costText}
            onChangeText={handleCostChange}
            placeholder="Cost"
            accessibilityLabel="Cost"
            keyboardType="decimal-pad"
            autoComplete="off"
            className={`h-10 w-[88px] shrink-0 text-center ${ROW_INPUT}`}
            style={{ fontVariant: ['tabular-nums'] }}
          />
        )}
        {has('time') && timeField}
      </View>

      {has('time') && timeError}

      {figureFields}

      {hasTextFields && (
        <View className="flex-row flex-wrap items-center gap-2">
          {has('detail') && (
            <TextInput
              value={draft.duration ?? ''}
              onChangeText={(v) => onChange(draft.id, { ...draft, duration: v })}
              placeholder="Detail"
              accessibilityLabel={`${Noun} detail`}
              autoComplete="off"
              className={`h-10 min-w-[120px] flex-1 font-semibold text-neutral-600 dark:text-neutral-300 ${ROW_INPUT}`}
            />
          )}
          {has('info') && (
            <TextInput
              value={draft.info ?? ''}
              onChangeText={(v) => onChange(draft.id, { ...draft, info: v })}
              placeholder="Info"
              accessibilityLabel={`${Noun} info`}
              autoComplete="off"
              className={`h-10 min-w-[120px] flex-1 text-neutral-600 dark:text-neutral-300 ${ROW_INPUT}`}
            />
          )}
        </View>
      )}
      {has('deadline') && (
        <View className="gap-1.5">
          <DateInput
            value={draft.deadline ?? ''}
            placeholder="Deadline"
            clearable
            onChange={(v) =>
              onChange(draft.id, {
                ...draft,
                deadline: v || undefined,
                deadlineScope: v ? draft.deadlineScope ?? 'day' : undefined,
              })
            }
          />
          {draft.deadline ? (
            <View className="flex-row gap-1">
              {(['day', 'week', 'month'] as const).map((scope) => {
                const on = (draft.deadlineScope ?? 'day') === scope;
                return (
                  <Pressable
                    key={scope}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => onChange(draft.id, { ...draft, deadlineScope: scope })}
                    className={`h-11 justify-center rounded-xl px-3 ${on ? 'bg-neutral-900 dark:bg-white' : 'border border-neutral-200 dark:border-white/10'}`}
                  >
                    <Text className={`text-[15px] font-semibold ${on ? 'text-white dark:text-neutral-900' : 'text-neutral-700 dark:text-neutral-200'}`}>{SCOPE_LABEL[scope]}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      )}

      {has('progression') && (
        <ProgressionFields value={draft.progression} onChange={(progression) => onChange(draft.id, { ...draft, progression })} />
      )}

      {hiddenFields.length > 0 &&
        (menuOpen ? (
          <View accessibilityLabel="Add a field" className="flex-row flex-wrap items-center gap-1.5">
            {hiddenFields.map((f) => (
              <Pressable
                key={f.key}
                accessibilityRole="button"
                onPress={() => addField(f.key)}
                className="h-11 justify-center rounded-full border border-neutral-200 px-3 active:bg-neutral-100 dark:border-white/10 dark:active:bg-white/[0.06]"
              >
                <Text className="text-[15px] font-semibold text-neutral-700 dark:text-neutral-200">{f.label}</Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" onPress={() => setMenuOpen(false)} className="h-11 justify-center rounded-full px-3">
              <Text className="text-[15px] font-semibold text-neutral-500 dark:text-neutral-400">Cancel</Text>
            </Pressable>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add field"
            onPress={() => setMenuOpen(true)}
            className="h-11 flex-row items-center gap-1.5 self-start rounded-full px-3 active:bg-neutral-100 dark:active:bg-white/[0.06]"
          >
            <Icon icon={IconPlus} size={16} strokeWidth={2} className="text-neutral-600 dark:text-neutral-300" />
            <Text className="text-[15px] font-semibold text-neutral-600 dark:text-neutral-300">Add field</Text>
          </Pressable>
        ))}

      {offer && forAll ? (
        <View className="flex-row flex-wrap items-center gap-x-1">
          {offer.undo ? (
            <Text className="pl-3 text-[14px] font-medium text-neutral-600 dark:text-neutral-400">{`Shown for all ${forAll.what}`}</Text>
          ) : null}
          <Button variant="ghost" size="sm" onPress={toggleForAll}>{offer.undo ? 'Undo' : `Show for all ${forAll.what}`}</Button>
        </View>
      ) : null}

      <View className="flex-row items-center gap-1 pt-1">
        {onMove && (
          <>
            <IconButton label={`Move ${noun} up`} variant="ghost" size="sm" disabled={!canMoveUp} onPress={() => onMove(draft.id, 'up')}>
              <Icon icon={IconArrowUp} size={14} className="text-neutral-500 dark:text-neutral-400" />
            </IconButton>
            <IconButton label={`Move ${noun} down`} variant="ghost" size="sm" disabled={!canMoveDown} onPress={() => onMove(draft.id, 'down')}>
              <Icon icon={IconArrowDown} size={14} className="text-neutral-500 dark:text-neutral-400" />
            </IconButton>
          </>
        )}
        {onDuplicate && (
          <IconButton
            label={`Duplicate ${noun}`}
            variant="ghost"
            size="sm"
            onPress={() => {
              haptic('light');
              onDuplicate(draft.id);
            }}
          >
            <Icon icon={IconCopy} size={15} className="text-neutral-500 dark:text-neutral-400" />
          </IconButton>
        )}
        {onCopyToTask && (
          <IconButton
            label={`Copy ${noun} to another task`}
            variant="ghost"
            size="sm"
            onPress={() => {
              haptic('light');
              onCopyToTask(draft.id);
            }}
          >
            <Icon icon={IconCornerDownRight} size={15} className="text-neutral-500 dark:text-neutral-400" />
          </IconButton>
        )}
        <IconButton
          label={`Delete ${noun}`}
          variant="destructive"
          size="sm"
          onPress={() => {
            haptic('light');
            setDeleteOpen(true);
          }}
        >
          <Icon icon={IconTrash} size={15} className="text-neutral-500 dark:text-neutral-400" />
        </IconButton>
        <View className="flex-1" />
        <Button variant="secondary" size="sm" onPress={onDone}>Done</Button>
      </View>

      <ConfirmSheet
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => {
          onDelete(draft.id);
          setDeleteOpen(false);
        }}
        title={deleteCopy.title}
        description={deleteCopy.description}
        confirmLabel={deleteCopy.confirmLabel}
      />
    </View>
  );
}

const CADENCES = [
  { value: 'daily', label: 'Day' },
  { value: 'weekly', label: 'Week' },
  { value: 'monthly', label: 'Month' },
  { value: 'yearly', label: 'Year' },
] as const;
const FIGURES = [
  { value: 'all', label: 'All' },
  { value: 'weight', label: 'Weight' },
  { value: 'reps', label: 'Reps' },
  { value: 'sets', label: 'Sets' },
  { value: 'minutes', label: 'Minutes' },
] as const;

/** Native port of the web's "Increase over time" fields — off until asked for. */
function ProgressionFields({ value, onChange }: { value: SubtaskProgression | undefined; onChange: (next: SubtaskProgression | undefined) => void }) {
  if (!value) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => onChange({ percent: 5, cadence: 'weekly', figure: 'all', threshold: DEFAULT_PROGRESSION_THRESHOLD, startISO: todayISO() })}
        className="h-11 flex-row items-center gap-1.5 self-start rounded-full px-3 active:bg-neutral-100 dark:active:bg-white/[0.06]"
      >
        <Icon icon={IconTrendingUp} size={16} strokeWidth={2} className="text-neutral-600 dark:text-neutral-300" />
        <Text className="text-[15px] font-semibold text-neutral-600 dark:text-neutral-300">Increase over time</Text>
      </Pressable>
    );
  }
  const set = (patch: Partial<SubtaskProgression>) => onChange({ ...value, ...patch });
  return (
    <View className="gap-3 rounded-xl bg-white/70 p-3 dark:bg-white/[0.03]">
      <View className="flex-row items-center justify-between">
        <Text className="text-[15px] font-bold text-neutral-900 dark:text-white">Increase over time</Text>
        <Pressable accessibilityRole="button" onPress={() => onChange(undefined)} className="h-11 justify-center px-2">
          <Text className="text-[15px] font-semibold text-neutral-500 dark:text-neutral-400">Turn off</Text>
        </Pressable>
      </View>
      <View className="flex-row gap-2">
        <StrengthField
          label="Increase by"
          value={value.percent}
          placeholder="5"
          decimal
          onChange={(n) => { if (n != null && n > 0 && n <= 100) set({ percent: n }); }}
          suffix={<Text className="pr-3 text-[15px] font-semibold text-neutral-500 dark:text-neutral-400">%</Text>}
        />
        <StrengthField
          label="When done at least"
          value={value.threshold}
          placeholder="80"
          decimal={false}
          onChange={(n) => { if (n != null && n >= 1 && n <= 100) set({ threshold: Math.round(n) }); }}
          suffix={<Text className="pr-3 text-[15px] font-semibold text-neutral-500 dark:text-neutral-400">%</Text>}
        />
      </View>
      <View>
        <Text className="mb-1 text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">Every</Text>
        <View className="flex-row flex-wrap gap-2">
          {CADENCES.map((c) => (
            <ChoiceChip key={c.value} active={value.cadence === c.value} label={c.label} onPress={() => set({ cadence: c.value })} />
          ))}
        </View>
      </View>
      <View>
        <Text className="mb-1 text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">Raise</Text>
        <View className="flex-row flex-wrap gap-2">
          {FIGURES.map((f) => (
            <ChoiceChip key={f.value} active={value.figure === f.value} label={f.label} onPress={() => set({ figure: f.value })} />
          ))}
        </View>
      </View>
    </View>
  );
}

/** A labelled number field: the label above it, the number pad on the keyboard. */
function StrengthField({
  label,
  value,
  placeholder,
  decimal,
  onChange,
  suffix,
}: {
  label: string;
  value: number | undefined;
  placeholder: string;
  decimal: boolean;
  onChange: (value: number | undefined) => void;
  suffix?: React.ReactNode;
}) {
  // Local text so a half-typed "22." keeps its point; the draft gets the number.
  const [text, setText] = useState(value != null ? String(value) : '');
  return (
    <View className="min-w-[120px] flex-1 basis-[45%]">
      <Text className="mb-1 text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">{label}</Text>
      <View className={`h-11 flex-row items-center ${ROW_INPUT} px-0`}>
        <TextInput
          value={text}
          onChangeText={(raw) => {
            setText(raw);
            const n = Number(raw.replace(',', '.'));
            onChange(raw.trim() === '' || !Number.isFinite(n) ? undefined : n);
          }}
          placeholder={placeholder}
          keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
          accessibilityLabel={label}
          autoComplete="off"
          className="h-11 min-w-0 flex-1 px-3 text-[17px] font-semibold text-neutral-900 dark:text-white"
          style={{ fontVariant: ['tabular-nums'] }}
        />
        {suffix}
      </View>
    </View>
  );
}

export default memo(SubtaskDraftRow);
