"use client";

import { IconChevronDown, IconPlus, IconTrendingUp, IconClock, IconCopy, IconCornerDownRight, IconGripVertical, IconTrash } from "@tabler/icons-react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { memo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import { FORM_CONTROL_BASE } from "@/components/ui/Input";
import type { DeadlineScope } from "@/lib/subtaskDeadline";
import { parseDurationMinutes, formatMinutes } from "@/lib/timeUtils";
import { haptic } from "@/lib/haptics";
import ConfirmSheet from "@/components/ui/ConfirmSheet";
import { buildDeleteConfirmationCopy } from "@/lib/deleteConfirm";
import DateInput from "@/components/ui/DateInput";
import type { SubtaskDraft } from "@/lib/subtaskDraft";
import { subtaskSummary } from "@/lib/subtaskLine";
import type { SubtaskTargets } from "@planr/core/lib/scheduleEntry";
import { DEFAULT_PROGRESSION_THRESHOLD } from "@/lib/subtaskProgression";
import type { SubtaskProgression } from "@planr/core/lib/scheduleEntry";
import { ChoiceChip } from "@/components/ui/FormChips";
import { todayISO } from "@/lib/dateUtils";
import { SUBTASK_FIELDS, filledSubtaskFields, visibleSubtaskFields } from "@/lib/taskFields";
import type { SubtaskFieldKey } from "@planr/core/lib/scheduleTypes";

export type { SubtaskDraft };


interface SubtaskDraftRowProps {
  draft: SubtaskDraft;
  onChange: (id: string, updated: SubtaskDraft) => void;
  onDelete: (id: string) => void;
  /** Duplicate this subtask within the current task (inserts a copy below). */
  onDuplicate?: (id: string) => void;
  /** Copy this subtask into other tasks (opens a target picker). */
  onCopyToTask?: (id: string) => void;
  /** Its boxes are showing. Closed, a subtask is one line: its name and figures. */
  open: boolean;
  onToggle: (id: string) => void;
  /** What the category calls one: "exercise", "ingredient". */
  noun?: string;
  /** Offers a field added here to every task in the category; `show` returns its undo. */
  forAll?: { what: string; show: (key: SubtaskFieldKey) => () => void };
  /** May a deadline be added from "+ Add field"? (A session's steps have none.) */
  showDeadline?: boolean;
  /**
   * The blocks this task's category brings (lib/taskFields.ts subtaskFieldsFor). The row
   * also shows any block this subtask already holds a value for, and any added by hand.
   */
  fields: readonly SubtaskFieldKey[];
}

const SCOPE_LABEL: Record<DeadlineScope, string> = { day: "Day", week: "Wk", month: "Mo" };

const ROW_INPUT =
  `${FORM_CONTROL_BASE} bg-white px-3 text-[16px] focus:bg-white dark:bg-white/[0.04] dark:focus:bg-white/[0.07]`;

function SubtaskDraftRow(props: SubtaskDraftRowProps) {
  const { draft, open, onToggle, noun = "subtask" } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: draft.id });
  const lineRef = useRef<HTMLButtonElement>(null);
  const name = draft.title.trim() || "Untitled";
  const summary = subtaskSummary(draft);

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.7 : 1,
      }}
      className="scroll-mb-28 rounded-2xl border border-neutral-200 bg-neutral-50/60 px-2.5 py-1 transition-colors hover:border-neutral-300 dark:border-white/[0.08] dark:bg-white/[0.02] dark:hover:border-white/[0.14]"
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Reorder ${noun}`}
          className="flex h-11 w-7 shrink-0 cursor-grab items-center justify-center rounded-lg text-neutral-500 transition-colors hover:text-neutral-900 active:cursor-grabbing dark:text-neutral-400 dark:hover:text-white"
        >
          <IconGripVertical size={14} />
        </button>
        <button
          ref={lineRef}
          type="button"
          aria-expanded={open}
          aria-label={summary ? `Edit ${name}, ${summary}` : `Edit ${name}`}
          onClick={() => { haptic("light"); onToggle(draft.id); }}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-1.5 py-1.5 text-left"
        >
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3">
            <span className={`min-w-0 break-words text-[16px] font-semibold ${draft.title.trim() ? "text-neutral-900 dark:text-white" : "text-neutral-500 dark:text-neutral-400"}`}>{name}</span>
            {summary && <span className="min-w-0 break-words text-[14px] font-medium tabular-nums text-neutral-600 dark:text-neutral-400">{summary}</span>}
          </span>
          <IconChevronDown
            size={16}
            strokeWidth={2}
            aria-hidden="true"
            className={`shrink-0 text-neutral-500 transition-transform motion-reduce:transition-none dark:text-neutral-400 ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>
      {open && <SubtaskForm {...props} noun={noun} onDone={() => { onToggle(draft.id); lineRef.current?.focus(); }} />}
    </div>
  );
}

/** The open subtask's boxes and actions. Mounted only while open, so its own text starts from the draft. */
function SubtaskForm({
  draft,
  onChange,
  onDelete,
  onDuplicate,
  onCopyToTask,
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

  // The dedicated time field is edited as free text (so "1h 30m" can be typed)
  // but stored as canonical minutes. Local text state holds the in-progress
  // string; `timeMinutes` on the draft is the parsed value used for summing.
  const [timeText, setTimeText] = useState(() =>
    draft.timeMinutes != null ? formatMinutes(draft.timeMinutes) : ""
  );
  const timeInvalid = timeText.trim() !== "" && parseDurationMinutes(timeText) == null;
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
    (f) => !has(f.key) && (f.key !== "deadline" || showDeadline) && (f.key !== "progression" || has("setsReps")),
  );
  // The field last added by hand, offered to the whole category; `undo` is set once it's shown there.
  const [offer, setOffer] = useState<{ key: SubtaskFieldKey; undo?: () => void } | null>(null);
  function toggleForAll() {
    if (!offer || !forAll) return;
    haptic("light");
    offer.undo?.();
    setOffer({ key: offer.key, undo: offer.undo ? undefined : forAll.show(offer.key) });
  }
  function addField(key: SubtaskFieldKey) {
    haptic("light");
    setAdded((a) => [...a, key]);
    setOffer({ key });
    setMenuOpen(false);
  }

  function setTarget(key: keyof SubtaskTargets, value: SubtaskTargets[keyof SubtaskTargets]) {
    onChange(draft.id, { ...draft, targets: { ...draft.targets, [key]: value } });
  }
  const numberValue = (n: number | undefined) => (n == null || Number.isNaN(n) ? "" : String(n));
  const readNumber = (raw: string) => {
    const n = Number(raw.replace(",", "."));
    return raw.trim() === "" || !Number.isFinite(n) ? undefined : n;
  };
  const weightUnit = draft.targets?.weightUnit ?? "kg";

  // The time counts toward the task's allotted-time budget.
  const timeField = (
    <div className="relative h-10 w-[112px] shrink-0">
      <IconClock
        size={13}
        strokeWidth={2.2}
        className={`pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 ${
          timeInvalid ? "text-rose-500 dark:text-rose-400" : "text-blue-500 dark:text-blue-400"
        }`}
      />
      <input
        value={timeText}
        onChange={(e) => handleTimeChange(e.target.value)}
        placeholder="15min"
        aria-label={`${Noun} time (minutes or hours)`}
        aria-invalid={timeInvalid}
        autoComplete="off"
        inputMode="text"
        className={`h-10 w-full text-center font-bold ${ROW_INPUT} !pl-6 ${
          timeInvalid
            ? "text-rose-600 ring-1 ring-rose-400 dark:text-rose-400"
            : "text-blue-600 dark:text-blue-400"
        }`}
      />
    </div>
  );
  const timeError = timeInvalid && (
    <p className="text-[12px] font-semibold text-rose-500 dark:text-rose-400">
      Use a time like 15min, 1h, or 1h30m.
    </p>
  );
  const hasFigures = has("setsReps") || has("weight") || has("rest");
  const figureFields = hasFigures && (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {has("setsReps") && (
        <>
          <StrengthField label="Sets" value={numberValue(draft.targets?.sets)} placeholder="3" inputMode="numeric"
            onChange={(raw) => setTarget("sets", readNumber(raw))} />
          <StrengthField label="Reps" value={numberValue(draft.targets?.reps)} placeholder="10" inputMode="numeric"
            onChange={(raw) => setTarget("reps", readNumber(raw))} />
        </>
      )}
      {has("weight") && (
        <StrengthField
          label="Weight"
          value={numberValue(draft.targets?.weight)}
          placeholder="0"
          inputMode="decimal"
          onChange={(raw) => setTarget("weight", readNumber(raw))}
          suffix={
            <button
              type="button"
              onClick={() => setTarget("weightUnit", weightUnit === "kg" ? "lb" : "kg")}
              aria-label={`Weight unit: ${weightUnit}. Switch to ${weightUnit === "kg" ? "lb" : "kg"}`}
              className="flex h-11 min-w-11 items-center justify-center rounded-r-xl px-2 text-[14px] font-semibold text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
            >
              {weightUnit}
            </button>
          }
        />
      )}
      {has("rest") && (
        <StrengthField
          label="Rest"
          value={numberValue(draft.restSeconds)}
          placeholder="90"
          inputMode="numeric"
          onChange={(raw) => onChange(draft.id, { ...draft, restSeconds: readNumber(raw) })}
          suffix={<span className="pr-3 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">s</span>}
        />
      )}
    </div>
  );
  const hasTextFields = has("detail") || has("info") || has("deadline");

  return (
    <div className="space-y-2 px-1.5 pb-2 pt-1">
      <div className="flex flex-wrap gap-2">
        <input
          value={draft.title ?? ""}
          onChange={(e) => onChange(draft.id, { ...draft, title: e.target.value })}
          placeholder="Name"
          aria-label={`${Noun} name`}
          autoComplete="off"
          spellCheck
          className={`h-10 min-w-[150px] flex-[1_1_180px] font-semibold ${ROW_INPUT}`}
        />
        {has("quantity") && (
          <input
            value={draft.quantity ?? ""}
            onChange={(e) => onChange(draft.id, { ...draft, quantity: e.target.value })}
            placeholder="Qty"
            aria-label="Quantity"
            autoComplete="off"
            className={`h-10 w-[88px] shrink-0 text-center ${ROW_INPUT}`}
          />
        )}
        {has("cost") && (
          <input
            value={numberValue(draft.cost)}
            onChange={(e) => onChange(draft.id, { ...draft, cost: readNumber(e.target.value) })}
            placeholder="Cost"
            aria-label="Cost"
            inputMode="decimal"
            autoComplete="off"
            className={`h-10 w-[88px] shrink-0 text-center ${ROW_INPUT}`}
          />
        )}
        {has("time") && timeField}
      </div>

      {has("time") && timeError}

      {figureFields}

      {hasTextFields && (
        <div className="flex flex-wrap items-center gap-2">
          {/* Free-text detail — a short note, quantity, or spec; whatever
              this step needs (e.g. "3 pages", "2 sets", "medium heat"). */}
          {has("detail") && (
            <input
              value={draft.duration ?? ""}
              onChange={(e) => onChange(draft.id, { ...draft, duration: e.target.value })}
              placeholder="Detail"
              aria-label={`${Noun} detail`}
              autoComplete="off"
              spellCheck
              className={`h-10 min-w-[120px] flex-[1_1_150px] font-semibold text-neutral-600 dark:text-neutral-300 ${ROW_INPUT}`}
            />
          )}
          {has("info") && (
            <input
              value={draft.info ?? ""}
              onChange={(e) => onChange(draft.id, { ...draft, info: e.target.value })}
              placeholder="Info"
              aria-label={`${Noun} info`}
              autoComplete="off"
              spellCheck
              className={`h-10 min-w-[120px] flex-[1_1_150px] text-neutral-600 dark:text-neutral-300 ${ROW_INPUT}`}
            />
          )}
          {has("deadline") && (
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <DateInput
                value={draft.deadline ?? ""}
                onChange={(v) =>
                  onChange(draft.id, {
                    ...draft,
                    deadline: v || undefined,
                    deadlineScope: v ? draft.deadlineScope ?? "day" : undefined,
                  })}
                ariaLabel={`${Noun} deadline date`}
                size="sm"
                className="w-[150px] shrink-0"
              />
              {draft.deadline && (
                <div className="flex shrink-0 gap-1">
                  {(["day", "week", "month"] as const).map((scope) => (
                    <button
                      key={scope}
                      type="button"
                      onClick={() => onChange(draft.id, { ...draft, deadlineScope: scope })}
                      aria-pressed={(draft.deadlineScope ?? "day") === scope}
                      className={`h-11 rounded-xl px-3 text-[14px] font-semibold transition-colors lg:h-9 lg:text-[12px] ${
                        (draft.deadlineScope ?? "day") === scope
                          ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                          : "border border-neutral-200 text-neutral-700 hover:text-neutral-900 dark:border-white/10 dark:text-neutral-200 dark:hover:text-white"
                      }`}
                    >
                      {SCOPE_LABEL[scope]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {has("progression") && (
        <ProgressionFields
          value={draft.progression}
          onChange={(progression) => onChange(draft.id, { ...draft, progression })}
        />
      )}

      {hiddenFields.length > 0 &&
        (menuOpen ? (
          <div role="group" aria-label="Add a field" className="flex flex-wrap items-center gap-1.5">
            {hiddenFields.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => addField(f.key)}
                className="inline-flex h-11 items-center rounded-full border border-neutral-200 px-3 text-[14px] font-semibold text-neutral-700 hover:text-neutral-900 dark:border-white/10 dark:text-neutral-200 dark:hover:text-white lg:h-9 lg:text-[14px]"
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="inline-flex h-11 items-center rounded-full px-3 text-[14px] font-semibold text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white lg:h-9 lg:text-[14px]"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-expanded={false}
            className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/[0.06] dark:hover:text-white lg:h-9 lg:text-[14px]"
          >
            <IconPlus size={16} strokeWidth={2} aria-hidden="true" />
            Add field
          </button>
        ))}

      {offer && forAll && (
        <div className="flex flex-wrap items-center gap-x-1">
          <span role="status" className={offer.undo ? "pl-3 text-[14px] font-medium text-neutral-600 dark:text-neutral-400" : ""}>
            {offer.undo ? `Shown for all ${forAll.what}` : ""}
          </span>
          <Button variant="ghost" size="sm" onClick={toggleForAll}>{offer.undo ? "Undo" : `Show for all ${forAll.what}`}</Button>
        </div>
      )}

      <div className="flex items-center gap-1 pt-1">
        {onDuplicate && (
          <IconButton
            label={`Duplicate ${noun}`}
            variant="ghost"
            size="sm"
            onClick={() => { haptic("light"); onDuplicate(draft.id); }}
          >
            <IconCopy size={15} />
          </IconButton>
        )}
        {onCopyToTask && (
          <IconButton
            label={`Copy ${noun} to another task`}
            variant="ghost"
            size="sm"
            onClick={() => { haptic("light"); onCopyToTask(draft.id); }}
          >
            <IconCornerDownRight size={15} />
          </IconButton>
        )}
        <IconButton
          label={`Delete ${noun}`}
          variant="destructive"
          size="sm"
          onClick={() => { haptic("light"); setDeleteOpen(true); }}
        >
          <IconTrash size={15} />
        </IconButton>
        <Button variant="secondary" size="sm" className="ml-auto" onClick={onDone}>Done</Button>
      </div>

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
    </div>
  );
}

const CADENCES = [
  { value: "daily", label: "Day" },
  { value: "weekly", label: "Week" },
  { value: "monthly", label: "Month" },
  { value: "yearly", label: "Year" },
] as const;
const FIGURES = [
  { value: "all", label: "All" },
  { value: "weight", label: "Weight" },
  { value: "reps", label: "Reps" },
  { value: "sets", label: "Sets" },
  { value: "minutes", label: "Minutes" },
] as const;

/**
 * "Increase over time": a percentage, how often, which figure, and how
 * consistent the user must be first (default 80%). Off until asked for.
 */
function ProgressionFields({ value, onChange }: { value: SubtaskProgression | undefined; onChange: (next: SubtaskProgression | undefined) => void }) {
  if (!value) {
    return (
      <button
        type="button"
        onClick={() => onChange({ percent: 5, cadence: "weekly", figure: "all", threshold: DEFAULT_PROGRESSION_THRESHOLD, startISO: todayISO() })}
        className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[14px] font-semibold text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-white/[0.06] dark:hover:text-white lg:h-9 lg:text-[14px]"
      >
        <IconTrendingUp size={16} strokeWidth={2} aria-hidden="true" />
        Increase over time
      </button>
    );
  }
  const set = (patch: Partial<SubtaskProgression>) => onChange({ ...value, ...patch });
  return (
    <div className="space-y-3 rounded-xl bg-white/70 p-3 dark:bg-white/[0.03]">
      <div className="flex items-center justify-between">
        <span className="text-[14px] font-bold text-neutral-900 dark:text-white">Increase over time</span>
        <button type="button" onClick={() => onChange(undefined)} className="h-11 px-2 text-[14px] font-semibold text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white lg:h-9 lg:text-[14px]">
          Turn off
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <StrengthField
          label="Increase by"
          value={String(value.percent)}
          placeholder="5"
          inputMode="decimal"
          onChange={(raw) => { const n = Number(raw.replace(",", ".")); if (Number.isFinite(n) && n > 0 && n <= 100) set({ percent: n }); }}
          suffix={<span className="pr-3 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">%</span>}
        />
        <StrengthField
          label="When done at least"
          value={String(value.threshold)}
          placeholder="80"
          inputMode="numeric"
          onChange={(raw) => { const n = Number(raw); if (Number.isFinite(n) && n >= 1 && n <= 100) set({ threshold: Math.round(n) }); }}
          suffix={<span className="pr-3 text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">%</span>}
        />
      </div>
      <div>
        <span className="mb-1 block text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">Every</span>
        <div className="flex flex-wrap gap-2">
          {CADENCES.map((c) => (
            <ChoiceChip key={c.value} active={value.cadence === c.value} label={c.label} onClick={() => set({ cadence: c.value })} />
          ))}
        </div>
      </div>
      <div>
        <span className="mb-1 block text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">Raise</span>
        <div className="flex flex-wrap gap-2">
          {FIGURES.map((f) => (
            <ChoiceChip key={f.value} active={value.figure === f.value} label={f.label} onClick={() => set({ figure: f.value })} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** A labelled number field: the label above it, the number pad on phones. */
function StrengthField({
  label,
  value,
  placeholder,
  inputMode,
  onChange,
  suffix,
}: {
  label: string;
  value: string;
  placeholder: string;
  inputMode: "numeric" | "decimal";
  onChange: (raw: string) => void;
  suffix?: React.ReactNode;
}) {
  // Local text so a half-typed "22." keeps its point; the draft gets the number.
  const [text, setText] = useState(value);
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">{label}</span>
      <span className={`flex h-11 items-center ${ROW_INPUT} !px-0 focus-within:border-emerald-600/60 dark:focus-within:border-emerald-400/50`}>
        <input
          type="text"
          inputMode={inputMode}
          pattern={inputMode === "numeric" ? "[0-9]*" : undefined}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            onChange(e.target.value);
          }}
          placeholder={placeholder}
          aria-label={label}
          autoComplete="off"
          className="h-full w-full min-w-0 bg-transparent px-3 text-[16px] font-semibold tabular-nums text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-white"
        />
        {suffix}
      </span>
    </label>
  );
}

export default memo(SubtaskDraftRow);
