"use client";

import { useEffect, useRef } from "react";
import { allStepsDone, doneSubtaskIds, isStepsTask } from "@planr/core/lib/subtaskMode";
import FocusMode, { type FocusFinish } from "@/components/focus/FocusMode";
import FocusRecapView from "@/components/focus/FocusRecapView";
import type { ScheduleEntry } from "@/components/ScheduleItem";
import type { DayKey, LoggedSet, Plan, Schedule, Task } from "@/lib/useScheduleDB";
import type { useFocusSession } from "@/lib/useFocusSession";
import { discardEdits, type FocusState } from "@/lib/focusSession";
import { focusLogFor, focusTime, saveFocusQuietly, upsertFocusLog } from "@/lib/focusLogs";
import { setLogId, upsertSetLog } from "@/lib/setLogs";
import { currentTargets } from "@/lib/subtaskTargets";
import { decideProgression, pendingProgression } from "@/lib/subtaskProgression";
import { focusContextFields, formatFieldValue, taskFieldTemplate } from "@planr/core/lib/taskFields";
import { todayISO } from "@/lib/dateUtils";
import { isTrackedTask, resolveTaskState } from "@/lib/taskCompletion";

interface FocusHostProps {
  focus: ReturnType<typeof useFocusSession>;
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  plansById: Map<string, Plan>;
  onToggleSubtask: (taskId: string, subtaskId: string, day: DayKey, dateISO: string) => void;
  onToggleComplete: (taskId: string, allSubtaskIds: string[], day: DayKey, dateISO: string) => void;
}

/** The subtasks a focus session steps through — the same list task detail shows. */
export function focusItems(task: { subtasks?: ScheduleEntry[]; taskType?: string; planId?: string }, plansById: Map<string, Plan>): ScheduleEntry[] {
  if (task.subtasks !== undefined) return task.subtasks;
  return (task.planId ? plansById.get(task.planId)?.items : undefined) ?? [];
}

/** Write one subtask's sets for the day (an empty list removes the row). */
export function saveSets(prev: Schedule, task: Task, items: ScheduleEntry[], subtaskId: string, dateISO: string, sets: LoggedSet[]): Schedule {
  const entry = items.find((i) => i.id === subtaskId);
  return upsertSetLog(prev, {
    id: setLogId(task.id, subtaskId, dateISO),
    taskId: task.id,
    subtaskId,
    dateISO,
    weightUnit: (entry ? currentTargets(entry, task.id, prev.progressionSteps).weightUnit : undefined) ?? "kg",
    sets,
    completedAt: new Date().toISOString(),
  });
}

/** The running session's task title, or null when the task is gone, untracked or already done today. */
export function runningFocusTitle(schedule: Schedule, state: { taskId: string; day: string } | null, plansById: Map<string, Plan>): string | null {
  if (!state) return null;
  const task = schedule.activities[state.day as DayKey]?.find((t) => t.id === state.taskId);
  if (!task || !isTrackedTask(task)) return null;
  return resolveTaskState(task, focusItems(task, plansById).length) === "completed" ? null : task.title;
}

/**
 * Mounts focus mode for whichever task the session belongs to, and settles
 * the outcome through the shell's own completion handlers — the same guarded
 * paths task detail uses, so history and auto-complete rules stay in one place.
 * Sets are saved as they change, so leaving, or ticking the task done
 * elsewhere, can't lose them.
 */
export default function FocusHost({ focus, schedule, setSchedule, plansById, onToggleSubtask, onToggleComplete }: FocusHostProps) {
  const { state, pendingDrafts, clearPendingDrafts } = focus;

  // A session saved by an older build kept its sets unsaved; save them once.
  useEffect(() => {
    if (!pendingDrafts) return;
    const day = state?.day as DayKey | undefined;
    const task = day ? schedule.activities[day]?.find((t) => t.id === pendingDrafts.taskId) : undefined;
    if (task) {
      const items = focusItems(task, plansById);
      setSchedule((prev) => pendingDrafts.drafts.reduce((acc, d) => saveSets(acc, task, items, d.subtaskId, pendingDrafts.dateISO, d.sets), prev));
    }
    clearPendingDrafts();
  }, [pendingDrafts, clearPendingDrafts, state?.day, schedule.activities, plansById, setSchedule]);

  // The task was marked done elsewhere (task page, Today row) while the session
  // sat in the background: its sets are already saved, so keep its time and let it go.
  const hiddenAndDone = !!state && !focus.open && !focus.recap && runningFocusTitle(schedule, state, plansById) == null;
  useEffect(() => {
    if (!hiddenAndDone || !state) return;
    const now = Date.now();
    setSchedule((prev) => saveFocusQuietly(prev, state, now));
    focus.end();
  }, [hiddenAndDone, focus, state, setSchedule]);

  // Starting another task takes over from the session that was running: keep its time.
  const lastState = useRef<FocusState | null>(null);
  useEffect(() => {
    const last = lastState.current;
    lastState.current = state;
    if (!last || !state || (last.taskId === state.taskId && last.startedAt === state.startedAt)) return;
    const now = Date.now();
    setSchedule((prev) => saveFocusQuietly(prev, last, now));
  }, [state, setSchedule]);

  if (focus.recap) {
    const { title, recap, time, log } = focus.recap;
    return (
      <FocusRecapView
        title={title}
        recap={recap}
        time={time}
        onSaveTime={(seconds) => setSchedule((prev) => upsertFocusLog(prev, { ...log, seconds }))}
        onClose={focus.closeRecap}
      />
    );
  }
  if (!focus.open || !state) return null;
  const day = state.day as DayKey;
  const task = schedule.activities[day]?.find((t) => t.id === state.taskId);
  if (!task || !isTrackedTask(task)) return null;
  const items = focusItems(task, plansById);
  const category = task.categoryId ? schedule.categories?.find((c) => c.id === task.categoryId) ?? null : null;
  const context = focusContextFields(taskFieldTemplate(task, schedule.categories), task.details).map(({ def, value }) => ({
    label: def.label,
    value: formatFieldValue(def, value),
  }));

  /** Steps are ticked one by one — completing the block never ticks them, and a
   *  block already done today can still have more steps finished in it. */
  function finishSteps(newlyDone: string[], taskDone: boolean) {
    if (!task || !state) return;
    for (const id of newlyDone) onToggleSubtask(task.id, id, day, state.dateISO);
    if (newlyDone.length === 0 && !taskDone && allStepsDone(task)) onToggleComplete(task.id, items.map((i) => i.id), day, state.dateISO);
  }

  function handleFinish({ doneStepIds, recap }: FocusFinish) {
    if (!task || !state) return;
    const alreadyDone = doneSubtaskIds(task);
    const taskDone = resolveTaskState(task, items.length) === "completed";
    if (isStepsTask(task)) {
      finishSteps(doneStepIds.filter((id) => !alreadyDone.includes(id)), taskDone);
    } else if (!taskDone) {
      const allIds = items.map((i) => i.id);
      if (items.length === 0 || allIds.every((id) => doneStepIds.includes(id))) {
        // Everything done: complete the task in one step (it ticks every subtask).
        onToggleComplete(task.id, allIds, day, state.dateISO);
      } else {
        for (const id of doneStepIds) if (!alreadyDone.includes(id)) onToggleSubtask(task.id, id, day, state.dateISO);
      }
    }
    const now = Date.now();
    const time = focusTime(state, task, now);
    const log = focusLogFor(state, time.seconds, now);
    // An over-long session waits for its answer on the finish screen.
    if (!time.ask && time.save > 0) setSchedule((prev) => upsertFocusLog(prev, { ...log, seconds: time.save }));
    focus.finish({ title: task.title, recap, time, log });
  }

  function handleDiscard() {
    if (!task || !state) return;
    const edits = discardEdits(state);
    if (edits.length > 0) {
      setSchedule((prev) => edits.reduce((acc, e) => saveSets(acc, task, items, e.subtaskId, state.dateISO, e.sets ?? []), prev));
    }
    focus.end();
  }

  return (
    <FocusMode
      focus={state}
      dispatch={focus.dispatch}
      task={task}
      items={items}
      valuesFor={(item) => currentTargets(item, task.id, schedule.progressionSteps)}
      setLogs={schedule.setLogs}
      category={category}
      context={context}
      suggestionFor={(item) => (state.dateISO === todayISO() ? pendingProgression(schedule, task, item, state.dateISO) : null)}
      onDecide={(suggestion, decision) => setSchedule((prev) => decideProgression(prev, suggestion, decision))}
      onSetsChange={(subtaskId, sets) => setSchedule((prev) => saveSets(prev, task, items, subtaskId, state.dateISO, sets))}
      onHide={focus.hide}
      onFinish={handleFinish}
      onDiscard={handleDiscard}
    />
  );
}
