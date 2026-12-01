"use client";

import { useCallback, useMemo, useState } from "react";
import { m } from "framer-motion";
import { DndContext, type DragEndEvent, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { IconClock, IconSparkles } from "@tabler/icons-react";
import AddRowButton from "@/components/ui/AddRowButton";
import Button from "@/components/ui/Button";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { ChipRow, ChoiceChip } from "@/components/ui/FormChips";
import { haptic } from "@/lib/haptics";
import { formatMinutes } from "@/lib/timeUtils";
import { uid } from "@/lib/taskMutations";
import type { SubtaskDraft } from "@/lib/subtaskDraft";
import type { SubtaskMode } from "@/lib/subtaskMode";
import { SUBTASK_MODE_HINT, SUBTASK_MODE_LABEL } from "@/lib/subtaskModeCopy";
import type { TaskFieldTemplate } from "@/lib/taskFields";
import type { TaskTypeValue } from "@/lib/useScheduleDB";
import SubtaskDraftRow from "../SubtaskDraftRow";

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
  const bufferTotal = taskType === "session" && stepBuffer && stepCount > 1 ? stepBuffer * (stepCount - 1) : 0;
  const combined = any || bufferTotal > 0 ? total + bufferTotal : null;
  const error =
    taskType !== "commitment" && combined != null && allottedMinutes != null && combined > allottedMinutes
      ? `${taskType === "session" ? "Steps" : "Subtasks"} add up to ${formatMinutes(combined)}${
          bufferTotal > 0 ? ` (incl. ${formatMinutes(bufferTotal)} buffer)` : ""
        }, but this task only has ${formatMinutes(allottedMinutes)}. Trim durations or extend the time.`
      : null;
  return { stepCount, bufferTotal, combined, error };
}

interface SubtasksPanelProps {
  subtasks: SubtaskDraft[];
  onChange: (next: SubtaskDraft[]) => void;
  /** A hand edit: guesses stop touching the list. */
  onTouched: () => void;
  taskType: TaskTypeValue;
  fieldTemplate: TaskFieldTemplate | null;
  showStrength: boolean;
  mode: SubtaskMode;
  onModeChange: (mode: SubtaskMode) => void;
  stepBuffer?: number;
  onStepBufferChange: (minutes: number | undefined) => void;
  allottedMinutes: number | null;
  /** Shown when AI can expand the title into steps. */
  onExpand?: () => void;
  onCopyToTask?: (id: string) => void;
}

/** The subtask / step list as the sheet has always had it, on its own page until Task 5 redesigns it. */
export default function SubtasksPanel(props: SubtasksPanelProps) {
  const { subtasks, onChange, onTouched, taskType, fieldTemplate, showStrength, mode, onModeChange, stepBuffer, onStepBufferChange, allottedMinutes, onExpand, onCopyToTask } = props;
  const [focusNew, setFocusNew] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const ids = useMemo(() => subtasks.map((s) => s.id), [subtasks]);
  const check = subtaskTimeCheck(subtasks, taskType, stepBuffer, allottedMinutes);

  const update = useCallback((id: string, next: SubtaskDraft) => onChange(subtasks.map((s) => (s.id === id ? next : s))), [subtasks, onChange]);
  const remove = useCallback((id: string) => onChange(subtasks.filter((s) => s.id !== id)), [subtasks, onChange]);
  const duplicate = useCallback(
    (id: string) => {
      const i = subtasks.findIndex((s) => s.id === id);
      if (i === -1) return;
      onChange([...subtasks.slice(0, i + 1), { ...subtasks[i], id: uid() }, ...subtasks.slice(i + 1)]);
    },
    [subtasks, onChange],
  );

  function add() {
    onTouched();
    onChange([...subtasks, { id: uid(), title: "", info: "", duration: "" }]);
    setFocusNew(true);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = subtasks.findIndex((s) => s.id === active.id);
    const to = subtasks.findIndex((s) => s.id === over.id);
    if (from !== -1 && to !== -1) onChange(arrayMove(subtasks, from, to));
  }

  return (
    <section className="space-y-3">
      {onExpand && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" onClick={onExpand} icon={<IconSparkles size={15} strokeWidth={2} />}>
            Expand
          </Button>
        </div>
      )}

      {taskType === "task" && check.stepCount > 0 && (
        <div data-testid="subtask-mode">
          <SegmentedControl<SubtaskMode>
            ariaLabel="What happens to ticked subtasks"
            options={[
              { value: "checklist", label: SUBTASK_MODE_LABEL.checklist },
              { value: "steps", label: SUBTASK_MODE_LABEL.steps },
            ]}
            value={mode}
            onChange={(next) => { haptic("light"); onModeChange(next); }}
          />
          <p className="mt-1.5 text-[12px] leading-snug text-neutral-600 dark:text-neutral-400">{SUBTASK_MODE_HINT[mode]}</p>
        </div>
      )}

      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {subtasks.map((s, i) => (
            <m.div key={s.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={{ duration: 0.18, ease: "easeInOut" }} style={{ overflow: "hidden" }}>
              <SubtaskDraftRow
                draft={s}
                autoFocus={focusNew && i === subtasks.length - 1}
                showDeadline={taskType === "task"}
                itemFields={taskType === "task" ? fieldTemplate?.itemFields : undefined}
                showStrength={showStrength}
                onChange={update}
                onDelete={remove}
                onDuplicate={duplicate}
                onCopyToTask={onCopyToTask}
              />
            </m.div>
          ))}
        </SortableContext>
      </DndContext>

      <AddRowButton label={taskType === "session" ? "Add step" : fieldTemplate ? `Add ${fieldTemplate.itemLabel}` : "Add subtask"} onClick={add} />

      {taskType === "session" && check.stepCount > 0 && (
        <ChipRow label="Buffer between steps">
          {[0, 1, 2, 5, 10].map((mins) => (
            <ChoiceChip key={mins} active={(stepBuffer ?? 0) === mins} label={mins === 0 ? "None" : `${mins}m`} onClick={() => { haptic("light"); onStepBufferChange(mins === 0 ? undefined : mins); }} />
          ))}
        </ChipRow>
      )}

      {(check.stepCount > 0 || check.combined != null) && (
        <div className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 ${check.error ? "border-rose-300/60 bg-rose-50/60 dark:border-rose-400/25 dark:bg-rose-500/[0.06]" : "border-blue-200/60 bg-blue-50/50 dark:border-blue-400/20 dark:bg-blue-500/[0.06]"}`}>
          <span className="flex items-center gap-1.5 text-[12px] font-semibold text-neutral-600 dark:text-neutral-400">
            <IconClock size={13} strokeWidth={2.2} className={check.error ? "text-rose-500 dark:text-rose-400" : "text-blue-500 dark:text-blue-400"} />
            Total {taskType === "session" ? "step" : "subtask"} time
            {check.bufferTotal > 0 && ` (incl. ${formatMinutes(check.bufferTotal)} buffer)`}
          </span>
          <span className={`text-[13px] font-extrabold tabular-nums ${check.error ? "text-rose-600 dark:text-rose-400" : "text-blue-600 dark:text-blue-400"}`}>
            {check.combined != null ? formatMinutes(check.combined) : "—"}
            {allottedMinutes != null && <span className="text-neutral-600 dark:text-neutral-400"> / {formatMinutes(allottedMinutes)}</span>}
          </span>
        </div>
      )}
      {check.error && <p className="text-[12px] font-semibold text-rose-600 dark:text-rose-400">{check.error}</p>}
    </section>
  );
}
