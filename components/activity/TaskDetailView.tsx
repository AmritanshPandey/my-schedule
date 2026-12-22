"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { IconArrowBackUp, IconBan, IconCheck, IconChevronDown, IconClockHour4, IconDots, IconEdit, IconListCheck, IconNotes, IconPlayerPlay, IconPlayerPlayFilled, IconX } from "@tabler/icons-react";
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
import AddRowButton from "@/components/ui/AddRowButton";
import Button from "@/components/ui/Button";
import LogSetsSheet from "@/components/activity/LogSetsSheet";
import ProgressionCard from "@/components/activity/ProgressionCard";
import type { ProgressionSuggestion } from "@/lib/subtaskProgression";
import type { ProgressionStep, SetLog } from "@/lib/useScheduleDB";
import { currentTargets, hasStrengthTargets } from "@/lib/subtaskTargets";
import { lastSessionLabel, previousSetLog, setLogFor, setLogSummary } from "@/lib/setLogs";
import { focusLeads, formatFocused } from "@/lib/focusLogs";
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
  /** Open the edit sheet; `initialPage: "details"` lands on the category fields ("Add details"). */
  onEdit?: (opts?: { initialPage?: "details" }) => void;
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
  /** Time already saved on this occurrence, in seconds: "Focused 52m". */
  focusedSeconds?: number;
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
  focusedSeconds = 0,
  onFinishTask,
  onContinue,
  suggestions,
  onDecideProgression,
}: TaskDetailViewProps) {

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
    const base = task.subtasks !== undefined ? task.subtasks : linkedPlan?.items ?? [];
    return [...base].sort(compareDeadline);
  }, [task, linkedPlan]);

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
  const duration = task && !task.allDay ? formatDuration(task.startTime, task.endTime) : "";
  const barPct = done && items.length === 0 ? 100 : pct;

  // Before the early return: hooks run in the same order every render.
  const [moreOpen, setMoreOpen] = useState(false);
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
  const eyebrow = linkedPlan?.title ?? (tracked ? "Task" : "Block");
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
      {/* The page's one way to finish is the Done button below. */}
      {presentation === "page" && (
        <p className="truncate text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">
          {done ? "✓ Done · " : ""}
          {eyebrow}
        </p>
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
        {task.allDay ? (
          <span className="text-[16px] font-bold text-neutral-900 dark:text-white">All day</span>
        ) : (task.startTime || task.endTime) && !phases.isMultiPhase && (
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

      {focusedSeconds > 0 && (
        <p className="-mt-2 text-[14px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">Focused {formatFocused(focusedSeconds)}</p>
      )}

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

      {/* The category's own fields: a Details card of the ones filled in; empty ones stay hidden. */}
      {detailRows.length > 0 && (
        <section aria-labelledby="task-details-heading" className="rounded-2xl border border-neutral-200 bg-white px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.03]">
          <h3 id="task-details-heading" className="mb-2 text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-600 dark:text-neutral-400">Details</h3>
          <dl data-testid="task-details" className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            {detailRows.map(({ def, value }) => (
              <div key={def.key} className="contents">
                <dt className="text-[13px] font-medium text-neutral-600 dark:text-neutral-400">{def.label}</dt>
                <dd className="min-w-0 whitespace-pre-line text-[14px] font-semibold text-neutral-900 dark:text-white">
                  {formatFieldValue(def, value, (id) => trackers?.find((t) => t.id === id)?.title)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {detailRows.length === 0 && fieldTemplate && fieldTemplate.fields.length > 0 && onEdit && !readOnly && (
        <AddRowButton label="Add details" align="start" onClick={() => { onEdit({ initialPage: "details" }); onClose(); }} />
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

  /** Everything rarer than Done, behind one ⋯. */
  const moreActions: Array<{ label: string; destructive?: boolean; icon: ReactNode; run: () => void }> = [
    ...(tracked && !done && onSnooze ? [{ label: "Later today", icon: <IconClockHour4 size={16} strokeWidth={2.2} />, run: () => onSnooze(task.id) }] : []),
    ...(onSkip && canSkip
      ? [{ label: skipped ? "Restore this day" : "Skip this day", icon: skipped ? <IconArrowBackUp size={16} strokeWidth={2.2} /> : <IconBan size={16} strokeWidth={2.2} />, run: () => onSkip(task.id) }]
      : []),
    ...(tracked && !done && onMissed ? [{ label: "Mark as missed", destructive: true, icon: <IconX size={16} strokeWidth={2.2} />, run: () => onMissed(task.id, allIds) }] : []),
  ];

  const moreMenu = moreActions.length > 0 && (
    <div className="relative shrink-0">
      <IconButton label="More actions" variant="secondary" size="lg" aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}>
        <IconDots size={20} strokeWidth={2.2} />
      </IconButton>
      {moreOpen && (
        <>
          {/* Tapping anywhere else closes the menu. */}
          <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 cursor-default" onClick={() => setMoreOpen(false)} />
          <div role="menu" className="absolute bottom-full right-0 z-50 mb-2 min-w-[200px] overflow-hidden rounded-2xl border border-neutral-200 bg-white py-1 shadow-xl dark:border-white/[0.10] dark:bg-neutral-900">
            {moreActions.map((action) => (
              <button
                key={action.label}
                type="button"
                role="menuitem"
                onClick={() => { setMoreOpen(false); action.run(); onClose(); }}
                className={`flex h-11 w-full items-center gap-2.5 px-4 text-left text-[15px] font-semibold hover:bg-neutral-100 dark:hover:bg-white/[0.06] ${
                  action.destructive ? "text-rose-600 dark:text-rose-400" : "text-neutral-800 dark:text-neutral-100"
                }`}
              >
                {action.icon}
                {action.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );

  /**
   * One action row for BOTH presentations: Start with Done beside it (just Done
   * for a plain any-time task, Undo done once finished), and ⋯ for the rarer actions. Done is a toggle, so once the task is
   * finished it says so ("Undo done") instead of silently un-doing it.
   */
  const canFocus = tracked && !done && !!onStartFocus;
  // Working on it is the main action when there's a time or steps, or a session
  // is already under way. Ink, since green is for completing.
  const focusFirst = canFocus && (!!focusSession || focusLeads(task, items.length));
  const actions = readOnly ? (
    skipToggle ? (
      <div className="mt-1 flex">{skipToggle}</div>
    ) : (
      <p className="mt-1 rounded-full bg-neutral-100 py-3 text-center text-[13px] font-semibold text-neutral-500 dark:bg-white/[0.04] dark:text-neutral-400">
        Read-only — past day
      </p>
    )
  ) : (
    <div className="mt-1 flex items-center gap-2.5">
      {focusFirst && (
        <Button variant="primary" className="min-w-0 flex-1" onClick={onStartFocus} icon={<IconPlayerPlayFilled size={16} aria-hidden="true" />}>
          {focusSession ? <FocusResumeLabel state={focusSession} /> : "Start"}
        </Button>
      )}
      {tracked ? (
        <Button
          variant={done || focusFirst ? "secondary" : "cta"}
          className={focusFirst ? "" : "min-w-0 flex-1"}
          onClick={() => { completePrimary(); onClose(); }}
          icon={done ? <IconArrowBackUp size={18} strokeWidth={2.4} /> : <IconCheck size={18} strokeWidth={2.6} />}
        >
          {done ? "Undo done" : "Done"}
        </Button>
      ) : (
        <div className="flex-1" />
      )}
      {canFocus && !focusFirst && (
        <IconButton label="Start focus" variant="secondary" size="lg" onClick={onStartFocus}>
          <IconPlayerPlay size={20} strokeWidth={2.4} />
        </IconButton>
      )}
      {moreMenu}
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
