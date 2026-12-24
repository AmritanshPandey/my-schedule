"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { m } from "framer-motion";
import { DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { IconClipboardText, IconClock, IconSparkles } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { FORM_CONTROL_BASE, Textarea } from "@/components/ui/Input";
import { haptic } from "@/lib/haptics";
import { formatMinutes } from "@/lib/timeUtils";
import { uid } from "@/lib/taskMutations";
import type { SubtaskDraft } from "@/lib/subtaskDraft";
import { parseSubtaskLine, subtaskLineHint, subtaskSummary, subtaskWords, withSubtaskField } from "@/lib/subtaskLine";
import { defaultSubtaskMode, type SubtaskMode } from "@/lib/subtaskMode";
import { SUBTASK_MODE_HINT, SUBTASK_MODE_LABEL } from "@/lib/subtaskModeCopy";
import type { TaskFieldTemplate } from "@/lib/taskFields";
import type { SubtaskFieldKey, TaskCategory } from "@planr/core/lib/scheduleTypes";
import type { TaskTypeValue } from "@/lib/useScheduleDB";
import type { TaskDraft } from "@/lib/taskDraft";
import { parseGeneratedSubtasks } from "@/lib/aiActions";
import AIActionSheet, { type ResultItem } from "@/components/ai/AIActionSheet";
import SubtaskDraftRow from "../SubtaskDraftRow";
import { SheetPage } from "./SheetPager";
import { pastedLines } from "./pasteList";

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
  const bufferTotal = taskType !== "commitment" && stepBuffer && stepCount > 1 ? stepBuffer * (stepCount - 1) : 0;
  const combined = any || bufferTotal > 0 ? total + bufferTotal : null;
  const error =
    taskType !== "commitment" && combined != null && allottedMinutes != null && combined > allottedMinutes
      ? `Subtasks add up to ${formatMinutes(combined)}${
          bufferTotal > 0 ? ` (incl. ${formatMinutes(bufferTotal)} buffer)` : ""
        }, but this task only has ${formatMinutes(allottedMinutes)}. Trim durations or extend the time.`
      : null;
  return { stepCount, bufferTotal, combined, error };
}

interface SubtasksPageProps {
  draft: TaskDraft;
  fieldTemplate: TaskFieldTemplate | null;
  /** The task's category's subtask fields (subtaskFieldsFor). */
  categoryFields: readonly SubtaskFieldKey[];
  /** The task's category; its name is shown so it's clear why these fields. */
  category?: TaskCategory;
  allottedMinutes: number | null;
  /** The title as the AI reads it; the Expand button shows only when set. */
  expand?: { contextLabel: string; stream: (goal: string, picks: string[]) => AsyncGenerator<string> };
  /** Change which fields the category's subtasks show; it acts at once, outside Save. */
  onSetCategorySubtaskFields?: (categoryId: string, fields: SubtaskFieldKey[] | undefined) => void;
  /** Copy a subtask into other existing tasks; it acts at once, outside Save. */
  onCopyToTask?: (subtask: SubtaskDraft) => void;
  /** `list` is true when the subtasks were changed by hand. */
  onCommit: (draft: TaskDraft, listChanged: boolean) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

const STEP_FIELDS: readonly SubtaskFieldKey[] = ["time"];

const sameList = (a: SubtaskDraft[], b: SubtaskDraft[]) => JSON.stringify(a) === JSON.stringify(b);

/** The subtask / step list: type a line to add, tap one to edit, drag to reorder, paste a list, the checklist-or-steps mode. Works on a local copy until Save. */
export default function SubtasksPage({ draft, fieldTemplate, categoryFields, category, allottedMinutes, expand, onSetCategorySubtaskFields, onCopyToTask, onCommit, onBack, presentation }: SubtasksPageProps) {
  const { taskType, stepBuffer } = draft;
  const [subtasks, setSubtasks] = useState<SubtaskDraft[]>(draft.subtasks);
  const [modeChoice, setModeChoice] = useState<SubtaskMode | null>(draft.subtaskMode);
  const mode = modeChoice ?? defaultSubtaskMode(draft.schedule.mode === "once");
  const words = subtaskWords(fieldTemplate);
  const fields = taskType === "task" ? categoryFields : STEP_FIELDS;
  const [openId, setOpenId] = useState<string | null>(null);
  const [lineText, setLineText] = useState("");
  const lineRef = useRef<HTMLInputElement>(null);
  const typed = lineText.trim() ? { id: "", ...parseSubtaskLine(lineText, fields) } : null;
  const typedSummary = typed ? subtaskSummary(typed) : "";
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [expandOpen, setExpandOpen] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const ids = useMemo(() => subtasks.map((s) => s.id), [subtasks]);
  const check = subtaskTimeCheck(subtasks, taskType, stepBuffer, allottedMinutes);
  const onChange = setSubtasks;

  const update = useCallback((id: string, next: SubtaskDraft) => setSubtasks((list) => list.map((s) => (s.id === id ? next : s))), []);
  const remove = useCallback((id: string) => setSubtasks((list) => list.filter((s) => s.id !== id)), []);
  const duplicate = useCallback((id: string) => {
    setSubtasks((list) => {
      const i = list.findIndex((s) => s.id === id);
      if (i === -1) return list;
      return [...list.slice(0, i + 1), { ...list[i], id: uid() }, ...list.slice(i + 1)];
    });
  }, []);

  const fromLine = (line: string): SubtaskDraft => ({ id: uid(), ...parseSubtaskLine(line, fields) });
  /** With one line per row pasted; an empty row left at the end is replaced, not kept beside them. */
  const withPasted = (list: SubtaskDraft[]) => {
    const lines = pastedLines(pasteText);
    return lines.length > 0 ? [...list.filter((s, i) => s.title.trim() || i < list.length - 1), ...lines.map(fromLine)] : list;
  };
  const withTyped = (list: SubtaskDraft[]) => (lineText.trim() ? [...list, fromLine(lineText)] : list);

  function add() {
    if (!lineText.trim()) return;
    haptic("light");
    setSubtasks(withTyped(subtasks));
    setLineText("");
    lineRef.current?.focus();
  }

  // The box sits under the list, so each new line pushes it down: keep it in view.
  const count = subtasks.length;
  useEffect(() => {
    if (document.activeElement === lineRef.current) lineRef.current?.scrollIntoView({ block: "nearest" });
  }, [count]);

  const toggle = useCallback((id: string) => setOpenId((open) => (open === id ? null : id)), []);

  const forAll = useMemo(
    () =>
      category && onSetCategorySubtaskFields && taskType === "task"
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

  function addPasted() {
    setSubtasks(withPasted(subtasks));
    setPasteText("");
    setPasteOpen(false);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = subtasks.findIndex((s) => s.id === active.id);
    const to = subtasks.findIndex((s) => s.id === over.id);
    if (from !== -1 && to !== -1) onChange(arrayMove(subtasks, from, to));
  }

  return (
    <SheetPage
      title={words.heading}
      leading="back"
      onLeading={onBack}
      presentation={presentation}
      footer={
        <Button size="lg" fullWidth onClick={() => {
          // Whatever is still in the paste or add box counts: Save never drops it.
          const next = withTyped(pasteOpen ? withPasted(subtasks) : subtasks);
          onCommit({ ...draft, subtasks: next, subtaskMode: modeChoice }, !sameList(next, draft.subtasks));
        }}>
          Save
        </Button>
      }
    >
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-1">
          {category && <span className="min-w-0 truncate text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">{category.title}</span>}
          <span className="flex-1" />
          {expand && (
            <Button variant="ghost" size="sm" onClick={() => setExpandOpen(true)} icon={<IconSparkles size={15} strokeWidth={2} />}>
              Expand
            </Button>
          )}
          <Button variant="ghost" size="sm" aria-expanded={pasteOpen} onClick={() => setPasteOpen((v) => !v)} icon={<IconClipboardText size={15} strokeWidth={2} />}>
            Paste a list
          </Button>
        </div>

        {pasteOpen && (
          <div className="space-y-2">
            <Textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={"One per line\nBullets and numbers are dropped"}
              aria-label={`Paste ${words.many}, one per line`}
              autoFocus
              rows={4}
            />
            <Button size="md" fullWidth variant="secondary" onClick={addPasted} disabled={pastedLines(pasteText).length === 0}>
              Add {pastedLines(pasteText).length || ""} {pastedLines(pasteText).length === 1 ? words.one : words.many}
            </Button>
          </div>
        )}

        {taskType === "task" && check.stepCount > 0 && (
          <div data-testid="subtask-mode">
            <SegmentedControl<SubtaskMode>
              ariaLabel={`What happens to ticked ${words.many}`}
              options={[
                { value: "checklist", label: SUBTASK_MODE_LABEL.checklist },
                { value: "steps", label: SUBTASK_MODE_LABEL.steps },
              ]}
              value={mode}
              onChange={(next) => { haptic("light"); setModeChoice(next); }}
            />
            <p className="mt-1.5 text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">{SUBTASK_MODE_HINT[mode]}</p>
          </div>
        )}

        <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {subtasks.map((s) => (
              <m.div key={s.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.18, ease: "easeInOut" }} style={{ overflow: "hidden" }}>
                <SubtaskDraftRow
                  draft={s}
                  open={openId === s.id}
                  onToggle={toggle}
                  noun={words.one}
                  forAll={forAll}
                  showDeadline={taskType === "task"}
                  fields={fields}
                  onChange={update}
                  onDelete={remove}
                  onDuplicate={duplicate}
                  onCopyToTask={onCopyToTask ? (id) => { const sub = subtasks.find((x) => x.id === id); if (sub) onCopyToTask(sub); } : undefined}
                />
              </m.div>
            ))}
          </SortableContext>
        </DndContext>

        <div>
          <div className="flex items-center gap-2">
            <input
              ref={lineRef}
              value={lineText}
              onChange={(e) => setLineText(e.target.value)}
              onKeyDown={(e) => {
                // Return also confirms a word in an input method; only a plain one adds.
                // Safari has ended the composition by then, but marks the key 229.
                if (e.key !== "Enter" || e.nativeEvent.isComposing || e.keyCode === 229) return;
                e.preventDefault();
                add();
              }}
              placeholder={subtaskLineHint(fields)}
              aria-label={`Add ${words.one}`}
              aria-describedby="subtask-preview"
              autoComplete="off"
              enterKeyHint="done"
              spellCheck
              className={`h-11 flex-1 scroll-mb-28 px-3.5 ${FORM_CONTROL_BASE}`}
            />
            <Button variant="secondary" size="md" onClick={add} disabled={!lineText.trim()}>Add</Button>
          </div>
          {/* What the line was read as, before it's added. */}
          <p id="subtask-preview" data-testid="subtask-preview" aria-live="polite" className={typedSummary ? "mt-1.5 break-words px-3.5 text-[14px] font-medium tabular-nums text-neutral-600 dark:text-neutral-400" : ""}>
            {typed && typedSummary ? <><span className="font-semibold text-neutral-900 dark:text-white">{typed.title}</span>{` · ${typedSummary}`}</> : null}
          </p>
        </div>

        {(check.stepCount > 0 || check.combined != null) && (
          <div className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${check.error ? "border-rose-300/60 bg-rose-50/60 dark:border-rose-400/25 dark:bg-rose-500/[0.06]" : "border-blue-200/60 bg-blue-50/50 dark:border-blue-400/20 dark:bg-blue-500/[0.06]"}`}>
            <span className="flex items-center gap-1.5 text-[12px] font-semibold text-neutral-600 dark:text-neutral-400">
              <IconClock size={13} strokeWidth={2.2} className={check.error ? "text-rose-500 dark:text-rose-400" : "text-blue-500 dark:text-blue-400"} />
              Total time
              {check.bufferTotal > 0 && ` (incl. ${formatMinutes(check.bufferTotal)} buffer)`}
            </span>
            <span className={`text-[14px] font-extrabold tabular-nums ${check.error ? "text-rose-600 dark:text-rose-400" : "text-blue-600 dark:text-blue-400"}`}>
              {check.combined != null ? formatMinutes(check.combined) : "—"}
              {allottedMinutes != null && <span className="text-neutral-600 dark:text-neutral-400"> / {formatMinutes(allottedMinutes)}</span>}
            </span>
          </div>
        )}
        {check.error && <p className="text-[12px] font-semibold text-rose-600 dark:text-rose-400">{check.error}</p>}
      </section>

      {expand && (
        <AIActionSheet
          open={expandOpen}
          onClose={() => setExpandOpen(false)}
          title="Expand task"
          contextLabel={expand.contextLabel}
          inputPlaceholder="Any specific focus? e.g. beginner-friendly, step-by-step breakdown…"
          quickPicks={["Step-by-step", "Be specific", "Include timing", "Keep it simple", "Practical steps"]}
          ctaLabel="Build steps"
          resultSingular="step"
          resultPlural="steps"
          onGenerate={expand.stream}
          onParseResults={(raw: string): ResultItem[] => parseGeneratedSubtasks(raw).map((x, i) => ({ id: String(i), label: x }))}
          onAdd={(items: ResultItem[]) => setSubtasks((list) => [...list, ...items.map((r) => ({ id: uid(), title: r.label, info: "", duration: "" }))])}
        />
      )}
    </SheetPage>
  );
}
