"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { IconCheck, IconChevronLeft, IconChevronRight, IconPlayerPause, IconPlayerPlay, IconX } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SetTable from "@/components/activity/SetTable";
import ProgressionCard from "@/components/activity/ProgressionCard";
import type { ProgressionSuggestion } from "@/lib/subtaskProgression";
import type { ScheduleEntry } from "@/components/ScheduleItem";
import type { LoggedSet, SetLog, Task, TaskCategory } from "@/lib/useScheduleDB";
import type { TargetValues } from "@planr/core/lib/scheduleEntry";
import {
  allStepsDone,
  currentStepId,
  focusRecap,
  formatClock,
  restRemainingSeconds,
  stepCountdown,
  stepElapsedMs,
  stepTarget,
  totalElapsedMs,
  type FocusAction,
  type FocusRecap,
  type FocusState,
} from "@/lib/focusSession";
import { previousSetLog, setLogFor, startingSets } from "@/lib/setLogs";
import { formatStrengthTargets, hasStrengthTargets } from "@/lib/subtaskTargets";
import { isRoundsStep } from "@planr/core/lib/taskFields";
import { formatMinutes } from "@/lib/timeUtils";
import { haptic } from "@/lib/haptics";
import { playFocusCue, primeFocusCue } from "@/lib/focusCue";
import { useNowTick, useWakeLock } from "@/lib/useFocusSession";

export interface FocusFinish {
  doneStepIds: string[];
  recap: FocusRecap;
}

interface FocusModeProps {
  focus: FocusState;
  dispatch: (action: FocusAction) => void;
  task: Task;
  /** The task's subtasks in step order (empty: one timer for the task). */
  items: ScheduleEntry[];
  /** The figures that apply today for a subtask. */
  valuesFor: (item: ScheduleEntry) => TargetValues;
  setLogs: readonly SetLog[] | undefined;
  category: TaskCategory | null;
  /** The task's category details worth seeing while doing it (Topic, Recipe…). */
  context: Array<{ label: string; value: string }>;
  /** A progression step ready for this subtask today, if any. */
  suggestionFor?: (item: ScheduleEntry) => ProgressionSuggestion | null;
  onDecide?: (suggestion: ProgressionSuggestion, decision: "accepted" | "held") => void;
  /** Save a subtask's sets for the day — every change, straight away. */
  onSetsChange: (subtaskId: string, sets: LoggedSet[]) => void;
  /** Leave the view; the session keeps running. */
  onHide: () => void;
  /** Settle the steps (sets are already saved) and show the recap. */
  onFinish: (result: FocusFinish) => void;
  /** Undo this session's sets and forget it. */
  onDiscard: () => void;
}

/**
 * The full-screen execution view (PRODUCT.md: "execution over planning"):
 * one subtask, its clock and — for a lift — its set table. The clock is the
 * single display number on the screen; it is ink, not green, because a
 * running timer is not progress. Green appears only on what is done.
 *
 * A step with a planned length counts DOWN and says "Time's up" at zero, with
 * a tap and a sound; it never moves on by itself (a plank you're still
 * holding shouldn't be skipped).
 */
export default function FocusMode({
  focus, dispatch, task, items, valuesFor, setLogs, category, context, suggestionFor, onDecide, onSetsChange, onHide, onFinish, onDiscard,
}: FocusModeProps) {
  const running = focus.runningSince != null;
  const resting = focus.restEndsAt != null;
  const now = useNowTick(running || resting);
  useWakeLock(true);

  const stepId = currentStepId(focus);
  const item = stepId ? items.find((i) => i.id === stepId) ?? null : null;
  const values = item ? valuesFor(item) : {};
  const previous = item ? previousSetLog(setLogs, task.id, item.id, focus.dateISO) : null;
  // Sets are saved as they change, so today's row IS the session's sets; an
  // untouched exercise starts from its targets and last time.
  const todays = item ? setLogFor(setLogs, task.id, item.id, focus.dateISO) : null;
  const sets: LoggedSet[] = item ? todays?.sets ?? startingSets(values, previous) : [];
  const rounds = !!item && isRoundsStep(category, values);
  const strength = !!item && !rounds && (hasStrengthTargets(values) || !!todays);
  const weightUnit = values.weightUnit ?? "kg";
  const restSeconds = item?.restSeconds ?? (task.stepBufferMinutes ? task.stepBufferMinutes * 60 : 0);

  const suggestion = item && suggestionFor ? suggestionFor(item) : null;
  const restLeft = restRemainingSeconds(focus, now);
  const stepMs = stepElapsedMs(focus, now);
  // An all-day task has no planned length, so its clock counts up.
  const targetMin = item && !task.allDay ? stepTarget(item, values) : null;
  const countdown = targetMin != null ? stepCountdown(focus, targetMin * 60_000, now) : null;
  const everyDone = allStepsDone(focus);
  const stepDone = !!stepId && focus.doneStepIds.includes(stepId);
  const total = items.length;

  // A finished rest ends itself, with a tap and the cue.
  const lastRest = useRef(restLeft);
  useEffect(() => {
    if (resting && running && restLeft === 0 && lastRest.current > 0) {
      haptic("medium");
      playFocusCue();
      dispatch({ type: "skipRest" });
    }
    lastRest.current = restLeft;
  }, [restLeft, resting, running, dispatch]);

  // A timed step running out: once per step, only while the clock runs.
  const lastLeft = useRef<{ step: string | null; left: number | null }>({ step: stepId, left: countdown?.leftMs ?? null });
  useEffect(() => {
    const left = countdown?.leftMs ?? null;
    const prev = lastLeft.current;
    if (prev.step === stepId && running && left === 0 && prev.left != null && prev.left > 0) {
      haptic("heavy");
      playFocusCue();
    }
    lastLeft.current = { step: stepId, left };
  }, [countdown?.leftMs, stepId, running]);

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onHide();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onHide]);

  function changeSets(next: LoggedSet[]) {
    if (!item) return;
    dispatch({ type: "noteBaseline", stepId: item.id, sets: todays?.sets ?? null });
    onSetsChange(item.id, next);
  }

  /** `alsoDone` is the step whose Finish was pressed — it counts as done. */
  function finish(alsoDone?: string | null) {
    const done = alsoDone && !focus.doneStepIds.includes(alsoDone) ? [...focus.doneStepIds, alsoDone] : focus.doneStepIds;
    const settled = { ...focus, doneStepIds: total === 0 ? [] : done };
    onFinish({ doneStepIds: settled.doneStepIds, recap: focusRecap({ state: settled, now: Date.now(), taskId: task.id, items, setLogs }) });
  }

  // The last undone step's primary action finishes the session outright.
  const undone = focus.stepIds.filter((id) => !focus.doneStepIds.includes(id));
  const isFinalStep = total === 0 || (undone.length === 1 && undone[0] === stepId) || everyDone;

  function completeStep() {
    haptic("medium");
    if (total === 0 || isFinalStep) return finish(stepId);
    dispatch({ type: "completeStep", now: Date.now() });
  }

  const upNext = useMemo(() => {
    const order = [...focus.stepIds.slice(focus.stepIndex + 1), ...focus.stepIds.slice(0, focus.stepIndex)];
    const id = order.find((sid) => !focus.doneStepIds.includes(sid));
    return id ? items.find((i) => i.id === id)?.task ?? null : null;
  }, [focus.stepIds, focus.stepIndex, focus.doneStepIds, items]);

  const targetLine = item ? [targetMin != null ? formatMinutes(targetMin) : "", formatStrengthTargets(values, { rounds })].filter(Boolean).join(" · ") : "";
  const clockLabel = "text-[12px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400";
  const clockNumber = "text-[56px] font-extrabold leading-none tabular-nums text-neutral-950 dark:text-white";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Focus: ${task.title}`}
      className="fixed inset-0 z-[60] flex flex-col bg-white dark:bg-neutral-950"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      onPointerDown={primeFocusCue}
    >
      {/* Header: leave on the left, where every sheet closes; where you are in the middle. */}
      <div className="flex shrink-0 items-center gap-3 px-4 py-3">
        <IconButton label="Leave focus" variant="secondary" size="md" onClick={() => setConfirmLeave(true)}>
          <IconX size={18} strokeWidth={2.2} />
        </IconButton>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-[15px] font-bold text-neutral-900 dark:text-white">{task.title}</p>
          <p className="text-[13px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">
            {total > 0 ? `Step ${focus.stepIndex + 1} of ${total} · ${focus.doneStepIds.length} done` : "Focus"}
            {" · "}
            {formatClock(totalElapsedMs(focus, now))}
          </p>
        </div>
        <div className="h-11 w-11" aria-hidden="true" />
      </div>

      {total > 0 && (
        <div className="flex shrink-0 gap-1 px-5" aria-hidden="true">
          {focus.stepIds.map((id, i) => (
            <span
              key={id}
              className={`h-1 flex-1 rounded-full ${
                focus.doneStepIds.includes(id) ? "bg-green-600 dark:bg-green-500" : i === focus.stepIndex ? "bg-neutral-900 dark:bg-white" : "bg-neutral-200 dark:bg-white/10"
              }`}
            />
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-6">
        <div className="mx-auto flex max-w-[520px] flex-col gap-5">
          <div>
            <h2 className={`text-[26px] font-extrabold leading-tight ${stepDone ? "text-neutral-400 line-through dark:text-neutral-500" : "text-neutral-950 dark:text-white"}`}>
              {item?.task ?? task.title}
            </h2>
            {targetLine && <p className="mt-1 text-[15px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">{targetLine}</p>}
            {item?.info && <p className="mt-1 text-[14px] text-neutral-500 dark:text-neutral-400">{item.info}</p>}
            {context.length > 0 && (
              contextOpen ? (
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[14px]">
                  {context.map(({ label, value }) => (
                    <div key={label} className="contents">
                      <dt className="text-neutral-500 dark:text-neutral-400">{label}</dt>
                      <dd className="whitespace-pre-line font-semibold text-neutral-800 dark:text-neutral-200">{value}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <button
                  type="button"
                  onClick={() => setContextOpen(true)}
                  aria-label={`Show details: ${context.map((c) => `${c.label} ${c.value}`).join(", ")}`}
                  className="mt-2 flex min-h-[44px] w-full items-center text-left text-[14px] font-semibold text-neutral-600 dark:text-neutral-300"
                >
                  <span className="truncate">{context.map((c) => c.value).join(" · ")}</span>
                </button>
              )
            )}
          </div>

          {suggestion && item?.progression && onDecide && (
            <ProgressionCard suggestion={suggestion} name={item.task} cadence={item.progression.cadence} onDecide={(d) => onDecide(suggestion, d)} />
          )}

          {/* The one display number: rest when resting, else this step's countdown or clock. */}
          <div className="rounded-2xl bg-neutral-100/70 px-5 py-5 text-center dark:bg-white/[0.04]" aria-live="polite">
            {resting ? (
              <>
                <p className={clockLabel}>Rest</p>
                <p className={clockNumber}>{formatClock(restLeft * 1000)}</p>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <Button variant="secondary" size="md" onClick={() => dispatch({ type: "adjustRest", seconds: -15, now: Date.now() })} aria-label="15 seconds less rest">
                    −15s
                  </Button>
                  <Button variant="secondary" size="md" onClick={() => dispatch({ type: "skipRest" })}>
                    Skip rest
                  </Button>
                  <Button variant="secondary" size="md" onClick={() => dispatch({ type: "adjustRest", seconds: 15, now: Date.now() })} aria-label="15 seconds more rest">
                    +15s
                  </Button>
                </div>
              </>
            ) : countdown ? (
              <>
                <p className={clockLabel}>{countdown.done ? "Time's up" : running ? "Left" : "Paused"}</p>
                <p className={clockNumber}>{formatClock(countdown.leftMs)}</p>
                <p className="mt-2 text-[14px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">
                  {formatClock(stepMs)} elapsed
                </p>
              </>
            ) : (
              <>
                <p className={clockLabel}>{running ? "Elapsed" : "Paused"}</p>
                <p className={clockNumber}>{formatClock(stepMs)}</p>
              </>
            )}
          </div>

          {(strength || rounds) && item && (
            <SetTable
              sets={sets}
              onChange={changeSets}
              previous={previous}
              weightUnit={weightUnit}
              rounds={rounds}
              showWeight={values.weight != null || sets.some((s) => s.weight != null)}
              onSetDone={() => {
                if (restSeconds > 0) dispatch({ type: "startRest", seconds: restSeconds, now: Date.now() });
              }}
            />
          )}

          {upNext && !everyDone && (
            <p className="text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">
              Up next: <span className="text-neutral-800 dark:text-neutral-200">{upNext}</span>
            </p>
          )}
        </div>
      </div>

      <div
        className="shrink-0 border-t border-neutral-200 bg-white px-4 pt-3 dark:border-white/[0.08] dark:bg-neutral-950"
        style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-[520px] items-center gap-2">
          {total > 1 && (
            <IconButton
              label="Previous step"
              variant="secondary"
              size="lg"
              disabled={focus.stepIndex === 0}
              onClick={() => dispatch({ type: "goTo", index: focus.stepIndex - 1, now: Date.now() })}
            >
              <IconChevronLeft size={20} strokeWidth={2.2} />
            </IconButton>
          )}
          <IconButton
            label={running ? "Pause" : "Resume"}
            variant="secondary"
            size="lg"
            onClick={() => dispatch({ type: running ? "pause" : "resume", now: Date.now() })}
          >
            {running ? <IconPlayerPause size={20} strokeWidth={2.2} /> : <IconPlayerPlay size={20} strokeWidth={2.2} />}
          </IconButton>
          {/* flex-1, not full width: a full-width button pushed Skip off a phone screen. */}
          <div className="min-w-0 flex-1">
            <Button
              variant="cta"
              fullWidth
              onClick={everyDone ? () => finish() : completeStep}
              icon={<IconCheck size={18} strokeWidth={2.6} />}
            >
              {everyDone || isFinalStep ? "Finish" : stepDone ? "Next" : "Done · next"}
            </Button>
          </div>
          {total > 1 && (
            <IconButton
              label="Skip to next step"
              variant="secondary"
              size="lg"
              disabled={focus.stepIndex >= total - 1}
              onClick={() => dispatch({ type: "goTo", index: focus.stepIndex + 1, now: Date.now() })}
            >
              <IconChevronRight size={20} strokeWidth={2.2} />
            </IconButton>
          )}
        </div>
      </div>

      {confirmLeave && (
        <div className="absolute inset-0 z-10 flex items-end bg-black/30" onClick={() => setConfirmLeave(false)}>
          <div
            className="w-full rounded-t-[28px] bg-white px-5 pb-8 pt-5 dark:bg-neutral-900"
            style={{ paddingBottom: "max(32px, env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[18px] font-bold text-neutral-900 dark:text-white">Leave focus?</p>
            <p className="mt-1 text-[14px] text-neutral-500 dark:text-neutral-400">
              The clock keeps running, and your sets are saved. Pick it up again from the bar at the bottom.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <Button variant="primary" fullWidth onClick={() => { setConfirmLeave(false); onHide(); }}>
                Leave, keep the session
              </Button>
              <Button variant="secondary" fullWidth onClick={() => { setConfirmLeave(false); finish(); }}>
                Finish now
              </Button>
              <Button variant="destructiveSecondary" fullWidth onClick={() => { setConfirmLeave(false); onDiscard(); }}>
                Discard session
              </Button>
              <p className="text-center text-[13px] text-neutral-500 dark:text-neutral-400">Discarding removes the sets logged in this session.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
