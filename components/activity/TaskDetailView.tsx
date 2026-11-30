"use client";

import { useEffect, useMemo, useState } from "react";
import { IconArrowBackUp, IconBan, IconCheck, IconChevronDown, IconClockHour4, IconEdit, IconListCheck, IconNotes, IconPlayerPlay, IconX } from "@tabler/icons-react";
import type { ScheduleEntry } from "@/components/ScheduleItem";
import TaskChecklistItem from "@/components/activity/TaskChecklistItem";
import TaskStatusCheckbox from "@/components/task/TaskStatusCheckbox";
import DetailHeader from "@/components/ui/DetailHeader";
import IconButton from "@/components/ui/IconButton";
import Pill from "@/components/ui/Pill";
import ProgressBar from "@/components/ui/ProgressBar";
import { todayISO } from "@/lib/dateUtils";
import { compareDeadline } from "@/lib/subtaskDeadline";
import { doneSubtaskIds, isOneOffTask, isStepsTask } from "@/lib/subtaskMode";
import { subtaskCountLabel } from "@/lib/subtaskModeCopy";
import { calculateTaskProgress, isTrackedTask, phaseProgress, resolveSlotState, resolveTaskState } from "@/lib/taskCompletion";
import { getSlots } from "@/lib/taskMutations";
import { formatDisplayTime, formatDuration } from "@/lib/timeUtils";
import type { Plan, ProgressTracker, Task, TaskCategory } from "@/lib/useScheduleDB";
import { filledFields, formatFieldValue, isRoundsStep, taskFieldTemplate } from "@/lib/taskFields";
import Button from "@/components/ui/Button";
import LogSetsSheet from "@/components/activity/LogSetsSheet";
import ProgressionCard from "@/components/activity/ProgressionCard";
import type { ProgressionSuggestion } from "@/lib/subtaskProgression";
import type { ProgressionStep, SetLog } from "@/lib/useScheduleDB";
import { currentTargets, hasStrengthTargets } from "@/lib/subtaskTargets";
import { lastSessionLabel, previousSetLog, setLogFor, setLogSummary } from "@/lib/setLogs";
import { formatClock, totalElapsedMs, type FocusState } from "@/lib/focusSession";
import { useNowTick } from "@/lib/useFocusSession";

export interface TaskDetailViewProps {
  task: Task | null;
  linkedPlan: Plan | null;
  readOnly?: boolean;
  onClose: () => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onToggleComplete: (taskId: string, allSubtaskIds: string[]) => void;
  /** Per-phase toggle for a task split across several blocks in one day. */
  onToggleSlot?: (taskId: string, slotIndex: number) => void;
  onMissed?: (taskId: string, allSubtaskIds: string[]) => void;
  onSnooze?: (taskId: string) => void;
  onSkip?: (taskId: string) => void;
  skipped?: boolean;
  canSkip?: boolean;
  /** This date's note — additive, shown alongside the task's own description. */
  dayNote?: string;
  /** Persist (or clear, with "") the note for this date. */
  onSaveDayNote?: (taskId: string, note: string) => void;
  /** Human label for the date this occurrence belongs to, e.g. "Sun 30 Aug". */
  dayLabel?: string;
  onEdit?: () => void;
  presentation?: "sheet" | "page";
  /** ISO date of the occurrence shown — where logged sets are filed. Defaults to today. */
  dateISO?: string;
  /** Categories and trackers, for the task's category-specific fields (lib/taskFields.ts). */
  categories?: readonly TaskCategory[];
  trackers?: readonly ProgressTracker[];
  /** Every logged session, for Previous and today's summary. */
  setLogs?: readonly SetLog[];
  /** Accepted progression steps — raise a subtask's targets on read. */
  progressionSteps?: readonly ProgressionStep[];
  /** Save a session of sets. Absent = no "Log sets" on the rows. */
  onSaveSetLog?: (log: SetLog) => void;
  /** Open focus mode for this occurrence. Absent = no "Start focus". */
  onStartFocus?: () => void;
  /** This occurrence's focus session, when one is running: the button says "Resume · 12:40". */
  focusSession?: FocusState | null;
  /** End a repeating task whose steps are all done. Absent = not offered. */
  onFinishTask?: (taskId: string) => void;
  /** Carry a one-off's remaining steps to another day. Absent = not offered. */
  onContinue?: () => void;
  /** Progression steps ready to suggest today, with the user's answer. */
  suggestions?: readonly ProgressionSuggestion[];
  onDecideProgression?: (suggestion: ProgressionSuggestion, decision: "accepted" | "held") => void;
}

export default function TaskDetailView({
  task,
  linkedPlan,
  readOnly = false,
  onClose,
  onToggleSubtask,
  onToggleComplete,
  onToggleSlot,
  onMissed,
  onSnooze,
  onSkip,
  skipped = false,
  canSkip = false,
  dayNote,
  onSaveDayNote,
  dayLabel,
  onEdit,
  presentation = "sheet",
  dateISO,
  categories,
  trackers,
  setLogs,
  progressionSteps,
  onSaveSetLog,
  onStartFocus,
  focusSession,
  onFinishTask,
  onContinue,
  suggestions,
  onDecideProgression,
}: TaskDetailViewProps) {
  const isSession = task?.taskType === "session";

  // `null` means "not editing"; "" is a legitimate draft (clearing the note).
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const taskId = task?.id;
  // Opening a different task, or a different date's occurrence, must not carry
  // the previous one's half-typed note across.
  useEffect(() => { setNoteDraft(null); }, [taskId, dayLabel]);

  function commitNote() {
    if (noteDraft === null || !taskId || !onSaveDayNote) return;
    const next = noteDraft.trim();
    setNoteDraft(null);
    if (next !== (dayNote ?? "")) onSaveDayNote(taskId, next);
  }

  const items: ScheduleEntry[] = useMemo(() => {
    if (!task) return [];
    // Held time has nothing to check off, and must not inherit the plan's
    // template items (which would give it a phantom progress bar).
    if (!isTrackedTask(task)) return [];
    if (isSession) return task.subtasks ?? [];
    const base = task.subtasks !== undefined ? task.subtasks : linkedPlan?.items ?? [];
    return [...base].sort(compareDeadline);
  }, [task, isSession, linkedPlan]);

  const today = todayISO();
  const occurrenceISO = dateISO ?? today;
  // Which subtask's "Log sets" sheet is open (null = none).
  const [loggingId, setLoggingId] = useState<string | null>(null);
  useEffect(() => { setLoggingId(null); }, [taskId, occurrenceISO]);
  const steps = !!task && isStepsTask(task);
  const oneOff = !!task && isOneOffTask(task);
  const doneIds = useMemo(() => new Set(task ? doneSubtaskIds(task) : []), [task]);
  // Finished steps fold away, so the list is what's left to do. A checklist
  // keeps its order — you tick down it.
  const openItems = steps ? items.filter((item) => !doneIds.has(item.id)) : items;
  const finishedItems = steps ? items.filter((item) => doneIds.has(item.id)) : [];
  const allIds = useMemo(() => items.map((item) => item.id), [items]);
  const { completedCount, totalCount, pct } = useMemo(
    () => calculateTaskProgress(task ?? ({} as Task), items.length),
    [task, items.length],
  );
  const state = task ? resolveTaskState(task, items.length) : "incomplete";
  const phases = task ? phaseProgress(task) : { total: 1, done: 0, isMultiPhase: false, nextIndex: 0, allDone: false };
  const slots = task ? getSlots(task) : [];

  /**
   * What "Done" means here. For a split task it advances ONE block — the next
   * unfinished one — rather than closing out blocks that have not happened.
   * Three separate Done affordances in this view each called the whole-task
   * toggle, so any of them finished every block at once.
   */
  const completePrimary = () => {
    if (!task) return;
    if (phases.isMultiPhase && onToggleSlot) onToggleSlot(task.id, phases.nextIndex);
    else onToggleComplete(task.id, allIds);
  };
  const done = state === "completed";
  const duration = task ? formatDuration(task.startTime, task.endTime) : "";
  const barPct = done && items.length === 0 ? 100 : pct;

  if (!task) return null;

  const category = task.categoryId ? categories?.find((c) => c.id === task.categoryId) ?? null : null;

  /** "Log sets" on rows with strength targets, plus today's logged recap. */
  function logProps(item: ScheduleEntry): { onLogSets?: () => void; logSummary?: string } {
    if (!task) return {};
    const log = setLogFor(setLogs, task.id, item.id, occurrenceISO);
    const summary = log ? setLogSummary(log) : null;
    // Today's sets once there are some; until then, last session's best as the bar to beat.
    const logSummary = summary && summary.sets > 0
      ? `${summary.sets} ${summary.sets === 1 ? "set" : "sets"} logged${summary.topWeight != null ? ` · top ${summary.topWeight} ${log?.weightUnit ?? "kg"}` : ""}`
      : lastSessionLabel(previousSetLog(setLogs, task.id, item.id, occurrenceISO)) ?? undefined;
    // Cardio rounds are ticked in focus, not logged as sets.
    const rounds = isRoundsStep(category, currentTargets(item, task.id, progressionSteps));
    const canLog = !!onSaveSetLog && !readOnly && !rounds && (hasStrengthTargets(item.targets) || !!log);
    return { onLogSets: canLog ? () => setLoggingId(item.id) : undefined, logSummary };
  }

  // Held time offers no completion actions — only rescheduling and editing.
  const tracked = isTrackedTask(task);
  const eyebrow = linkedPlan?.title ?? (isSession ? "Session" : tracked ? "Task" : "Commitment");
  const skipToggle = onSkip && canSkip ? (
    <Button
      variant="secondary"
      size="md"
      onClick={() => { onSkip(task.id); onClose(); }}
      icon={skipped ? <IconArrowBackUp size={16} strokeWidth={2.2} /> : <IconBan size={16} strokeWidth={2.2} />}
      className="flex-1"
    >
      {skipped ? "Restore this day" : "Skip this day"}
    </Button>
  ) : null;

  const summary = (
    <>
      {presentation === "page" && (
        <div className="flex items-start gap-3">
          {tracked && (
            <TaskStatusCheckbox
              state={state}
              readOnly={readOnly}
              label={done ? "Mark task not done" : "Mark task done"}
              onClick={() => { completePrimary(); onClose(); }}
            />
          )}
          <div className="min-w-0 pt-0.5">
            <p className="truncate text-[16px] font-semibold text-neutral-500 dark:text-neutral-400">{eyebrow}</p>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <div className="flex items-center gap-3">
          <ProgressBar pct={barPct} height={10} fillClassName="bg-green-600" className="min-w-0 flex-1" />
          <span className="w-10 shrink-0 text-right text-[14px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">{barPct}%</span>
        </div>
      )}

      <div className="flex items-center gap-3">
        {/* A split task showed only `startTime – endTime`, which mirrors the
            EARLIEST block — so the later blocks were invisible here, and the
            Done buttons below completed all of them at once. Phases now get
            their own row and their own checkbox (rendered under this header). */}
        {(task.startTime || task.endTime) && !phases.isMultiPhase && (
          <span className="text-[16px] font-bold text-neutral-900 dark:text-white">
            {formatDisplayTime(task.startTime)}{task.endTime ? ` – ${formatDisplayTime(task.endTime)}` : ""}
          </span>
        )}
        {phases.isMultiPhase && (
          <span className="text-[16px] font-bold text-neutral-900 dark:text-white">
            {phases.done}/{phases.total} blocks done
          </span>
        )}
        {duration && (
          <Pill variant="neutral" size="md" className="text-neutral-600 dark:text-neutral-400">
            {duration}
          </Pill>
        )}
        {items.length > 0 && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-[14px] font-bold tabular-nums text-neutral-500 dark:text-neutral-400">
            <IconListCheck size={16} strokeWidth={2} />
            {subtaskCountLabel(steps ? "steps" : "checklist", completedCount, totalCount)}
          </span>
        )}
      </div>

      {/* Each block gets its own row and its own checkbox. Finishing the
          morning block must not tick an afternoon one that has not happened. */}
      {phases.isMultiPhase && (
        <div className="mt-3 space-y-1.5">
          {slots.map((slot, i) => {
            const slotDone = resolveSlotState(task, i) === "completed";
            return (
              <button
                key={`${slot.startTime}-${i}`}
                type="button"
                disabled={readOnly || !onToggleSlot}
                onClick={() => onToggleSlot?.(task.id, i)}
                aria-label={`${slotDone ? "Mark not done" : "Mark done"}: block ${i + 1} of ${phases.total}, ${formatDisplayTime(slot.startTime)} to ${formatDisplayTime(slot.endTime)}`}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors disabled:opacity-60 ${
                  slotDone ? "bg-neutral-50 dark:bg-white/[0.02]" : "bg-neutral-100/70 dark:bg-white/[0.03]"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                    slotDone ? "border-transparent bg-green-500" : "border-neutral-300 dark:border-neutral-600"
                  }`}
                >
                  {slotDone && <IconCheck size={12} strokeWidth={3} className="text-white" />}
                </span>
                <span className={`text-[14px] font-semibold ${slotDone ? "text-neutral-400 line-through dark:text-neutral-500" : "text-neutral-800 dark:text-neutral-100"}`}>
                  {formatDisplayTime(slot.startTime)} – {formatDisplayTime(slot.endTime)}
                </span>
                <span className="ml-auto text-[12px] font-medium text-neutral-500 dark:text-neutral-400">
                  Block {i + 1}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );

  /**
   * A note about THIS date, sitting under the task's own description rather
   * than replacing it. The edit sheet's "This day only" scope already writes a
   * per-date `description`, but that is an override — set it and the standing
   * description vanishes for the day, which is the wrong shape for "felt tired,
   * cut it short" under a permanent "Run 5k".
   *
   * Follows the view's read-only rule: a past day shows its note but doesn't
   * offer to change it, exactly like every other action here.
   */
  const dayNoteBlock =
    !onSaveDayNote || (readOnly && !dayNote) ? null : (
      <div className="rounded-xl bg-neutral-50 px-3.5 py-3 dark:bg-white/[0.04]">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-neutral-500 dark:text-neutral-400">
          <IconNotes size={12} strokeWidth={2.2} className="shrink-0" />
          {dayLabel ? `Note for ${dayLabel}` : "Note for this day"}
        </div>

        {noteDraft !== null ? (
          <textarea
            autoFocus
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onBlur={commitNote}
            onKeyDown={(e) => {
              if (e.key === "Escape") { e.preventDefault(); setNoteDraft(null); }
              // Cmd/Ctrl+Enter commits without hunting for somewhere to click.
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.blur(); }
            }}
            rows={3}
            placeholder="What happened today?"
            aria-label={dayLabel ? `Note for ${dayLabel}` : "Note for this day"}
            /* 16px on mobile keeps iOS from zooming the whole page on focus. */
            className="mt-2 w-full resize-none rounded-lg border border-neutral-200 bg-white px-2.5 py-2 text-[16px] leading-relaxed text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-emerald-500/70 dark:border-white/[0.10] dark:bg-neutral-900 dark:text-white lg:text-[14px]"
          />
        ) : dayNote ? (
          <button
            type="button"
            disabled={readOnly}
            onClick={() => setNoteDraft(dayNote)}
            className="mt-1.5 block w-full whitespace-pre-wrap text-left text-[14px] leading-relaxed text-neutral-700 disabled:cursor-default dark:text-neutral-200"
          >
            {dayNote}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setNoteDraft("")}
            className="mt-1.5 text-left text-[14px] text-neutral-500 transition-colors hover:text-neutral-600 dark:text-neutral-400 dark:hover:text-neutral-300"
          >
            Add a note for this day
          </button>
        )}
      </div>
    );

  const fieldTemplate = taskFieldTemplate(task, categories);
  const detailRows = fieldTemplate ? filledFields(fieldTemplate, task.details) : [];

  const row = (item: ScheduleEntry) => (
    <TaskChecklistItem
      key={item.id}
      item={item}
      isDone={doneIds.has(item.id)}
      // Each subtask carries its OWN state, not the parent's: a partial
      // parent must never render its unchecked subtasks as a "partial"
      // (green minus) — they're simply not done. A missed day still
      // shows unchecked subtasks as missed.
      state={state === "missed" && !steps ? "missed" : "incomplete"}
      today={today}
      readOnly={readOnly}
      onToggle={() => onToggleSubtask(task.id, item.id)}
      values={currentTargets(item, task.id, progressionSteps)}
      rounds={isRoundsStep(category, currentTargets(item, task.id, progressionSteps))}
      {...logProps(item)}
    />
  );

  const checklist = (
    <>
      {task.description && (
        <p className="text-[14px] leading-relaxed text-neutral-500 dark:text-neutral-400">{task.description}</p>
      )}

      {dayNoteBlock}

      {/* The category's own fields — only the ones filled in. */}
      {detailRows.length > 0 && (
        <dl data-testid="task-details" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-2xl border border-neutral-200 bg-white px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
          {detailRows.map(({ def, value }) => (
            <div key={def.key} className="contents">
              <dt className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">{def.label}</dt>
              <dd className="min-w-0 whitespace-pre-line text-[14px] font-semibold text-neutral-900 dark:text-white">
                {formatFieldValue(def, value, (id) => trackers?.find((t) => t.id === id)?.title)}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {/* No empty state when there are no subtasks. The panel that used to sit
          here read "No subtasks — mark the whole task done below", which only
          restated the button directly beneath it. */}
      {!readOnly && onDecideProgression && suggestions?.map((suggestion) => {
        const entry = items.find((item) => item.id === suggestion.subtaskId);
        return entry?.progression ? (
          <ProgressionCard
            key={suggestion.subtaskId}
            suggestion={suggestion}
            name={entry.task}
            cadence={entry.progression.cadence}
            onDecide={(decision) => onDecideProgression(suggestion, decision)}
          />
        ) : null;
      })}

      {items.length > 0 && fieldTemplate && fieldTemplate.listLabel !== "Checklist" && (
        <p className="-mb-1 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">{fieldTemplate.listLabel}</p>
      )}
      {items.length > 0 && (
        <div className="flex flex-col gap-2">
          {openItems.map((item) => row(item))}
          {finishedItems.length > 0 && (
            <details data-testid="finished-steps" className="group" open={openItems.length === 0}>
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 text-[14px] font-bold text-neutral-600 dark:text-neutral-400 [&::-webkit-details-marker]:hidden">
                <IconChevronDown size={16} strokeWidth={2.2} aria-hidden className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                Done ({finishedItems.length})
              </summary>
              <div className="flex flex-col gap-2">{finishedItems.map((item) => row(item))}</div>
            </details>
          )}
        </div>
      )}

      {steps && !oneOff && openItems.length === 0 && onFinishTask && !readOnly && !task.activeUntil && (
        <div data-testid="finish-task" className="rounded-2xl border border-neutral-200 bg-neutral-50 px-4 py-3.5 dark:border-white/[0.08] dark:bg-white/[0.03]">
          <p className="text-[14px] font-bold text-neutral-900 dark:text-white">Every step is done</p>
          <p className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">Finish this task to stop it repeating, or add more steps.</p>
          <Button variant="secondary" size="md" className="mt-2.5" onClick={() => onFinishTask(task.id)}>
            Finish this task
          </Button>
        </div>
      )}
      {steps && oneOff && openItems.length > 0 && onContinue && (readOnly || completedCount > 0) && (
        <Button variant="secondary" size="md" fullWidth onClick={onContinue}>
          Continue on another day
        </Button>
      )}
    </>
  );


  const loggingItem = loggingId ? items.find((item) => item.id === loggingId) ?? null : null;
  const logSheet = loggingItem && onSaveSetLog ? (
    <LogSetsSheet
      key={loggingItem.id}
      open
      onClose={() => setLoggingId(null)}
      taskId={task.id}
      entry={loggingItem}
      values={currentTargets(loggingItem, task.id, progressionSteps)}
      dateISO={occurrenceISO}
      setLogs={setLogs}
      onSave={(log, allDone) => {
        onSaveSetLog(log);
        // Logging every working set is doing the subtask: tick it, once.
        if (allDone && !doneIds.has(loggingItem.id)) onToggleSubtask(task.id, loggingItem.id);
      }}
    />
  ) : null;

  const snoozeButton = tracked && !done && onSnooze ? (
    <Button variant="secondary" size="md" onClick={() => { onSnooze(task.id); onClose(); }} icon={<IconClockHour4 size={16} strokeWidth={2.2} />} className="flex-1">
      Later today
    </Button>
  ) : null;

  /**
   * One action block for BOTH presentations.
   *
   * These used to be two near-identical blocks, which is exactly how "Later
   * today" ended up rendering in the sheet only: the page variant was handed
   * `onSnooze` and silently dropped it. Sharing one block means a new action
   * cannot reach one surface and miss the other.
   *
   * Ordered by outcome rather than by prominence: the single positive action,
   * then the two ways to defer, then the negative one — quiet and last, since
   * it is the one you least often want and can least easily undo.
   */
  const actions = readOnly ? (
    skipToggle ? (
      <div className="mt-1 flex">{skipToggle}</div>
    ) : (
      <p className="mt-1 rounded-full bg-neutral-100 py-3 text-center text-[13px] font-semibold text-neutral-500 dark:bg-white/[0.04] dark:text-neutral-400">
        Read-only — past day
      </p>
    )
  ) : (
    <div className="mt-1 space-y-2">
      {/* `onToggleComplete` is a TOGGLE, so an unconditional "Done" reversed a
          task that was already finished and then closed on top of it — the
          user watched their work come undone on the way back to Overview.
          Note the Missed button below already carries a `!done` guard for
          exactly this reason; the primary never got one.

          Once complete this reports state instead of offering an action: it
          reads "Completed", is tinted rather than solid (it is no longer a
          call to action), and only dismisses. Undoing stays on the header
          checkbox, which is already labelled "Mark task not done". */}
      {/* Doing the work comes before declaring it done: focus is the ink
          primary, Done stays the one green call to action. */}
      {tracked && !done && onStartFocus && (
        <Button variant="primary" fullWidth onClick={onStartFocus} icon={<IconPlayerPlay size={18} strokeWidth={2.4} />}>
          {focusSession ? <FocusResumeLabel state={focusSession} /> : "Start focus"}
        </Button>
      )}
      {tracked && !done && (
        <Button variant="cta" fullWidth onClick={() => { completePrimary(); onClose(); }} icon={<IconCheck size={18} strokeWidth={2.6} />}>
          Done
        </Button>
      )}

      {/* One row for everything secondary. Undone, that is the two deferrals
          ("not now"), paired so neither reads as an outcome. Done, "Later
          today" no longer applies and "Completed" is a quiet status rather
          than a call to action, so it takes the row beside "Skip this day"
          instead of a full-width row of its own. Each is flex-1, so one alone
          still fills the width. */}
      {((tracked && done) || snoozeButton || skipToggle) && (
        <div className="flex items-center gap-2.5">
          {tracked && done && (
            <Button variant="secondary" size="md" onClick={onClose} icon={<IconCheck size={16} strokeWidth={2.6} />} className="flex-1">
              Completed
            </Button>
          )}
          {snoozeButton}
          {skipToggle}
        </div>
      )}

      {/* `!done` guard retained: Missed on a completed task silently
          un-completes it and strips today's history events. */}
      {tracked && !done && onMissed && (
        <Button variant="ghost" size="md" fullWidth onClick={() => { onMissed(task.id, allIds); onClose(); }} icon={<IconX size={16} strokeWidth={2.2} />}>
          Mark as missed
        </Button>
      )}
    </div>
  );

  const content = (
    <div className="relative flex flex-col gap-4 px-5 pb-8 pt-5">
      {presentation === "sheet" && (
        // Edit sits with Close, not among the action buttons below. It is a
        // utility — it changes the task, not today's outcome — and as an
        // unlabelled icon it read as a third peer of Done and Missed.
        <div className="absolute right-4 top-4 z-10 flex items-center gap-1">
          {onEdit && (
            <IconButton
              label="Edit task"
              variant="secondary"
              size="md"
              onClick={() => { onEdit(); onClose(); }}
            >
              <IconEdit size={18} strokeWidth={2.2} />
            </IconButton>
          )}
          <IconButton
            label="Close"
            variant="secondary"
            size="md"
            onClick={onClose}
          >
            <IconX size={18} strokeWidth={2.2} />
          </IconButton>
        </div>
      )}

      {presentation === "sheet" && (
        <div className="flex items-start gap-2.5 pr-9">
          {tracked && (
            <div className="mt-0.5">
              <TaskStatusCheckbox
                state={state}
                readOnly={readOnly}
                label={done ? "Mark task not done" : "Mark task done"}
                onClick={() => { completePrimary(); onClose(); }}
              />
            </div>
          )}
          <div className="min-w-0">
            <h2 className="truncate text-[20px] font-bold leading-tight text-neutral-900 dark:text-white">{task.title}</h2>
            <p className="text-[13px] font-semibold text-neutral-600 dark:text-neutral-400">{eyebrow}</p>
          </div>
        </div>
      )}

      {summary}
      {checklist}
      {actions}
      {logSheet}
    </div>
  );

  if (presentation === "page") {
    return (
      <div className="flex h-full flex-col bg-white dark:bg-neutral-950">
        <DetailHeader
          title={task.title}
          onBack={onClose}
          // Same placement as the sheet: Edit belongs with the chrome, not with
          // the outcome buttons.
          actions={onEdit ? [{ icon: IconEdit, label: "Edit task", onClick: () => { onEdit(); onClose(); } }] : undefined}
        />
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="flex flex-col gap-4 px-5 pb-4 pt-5">
            {summary}
            {checklist}
          </div>
        </div>
        <div className="shrink-0 border-t border-neutral-200 bg-white px-5 pt-3 dark:border-white/[0.08] dark:bg-neutral-950" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
          {actions}
        </div>
        {logSheet}
      </div>
    );
  }

  return content;
}

/** "Resume · 12:40", ticking while the session runs. */
function FocusResumeLabel({ state }: { state: FocusState }) {
  const now = useNowTick(state.runningSince != null);
  return <span className="tabular-nums">Resume · {formatClock(totalElapsedMs(state, now))}</span>;
}
