"use client";

import { useEffect, useRef, useState } from "react";
import {
  IconBarbell,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconFlag,
  IconHourglass,
  IconListCheck,
  IconPlayerPause,
  IconPlayerPlay,
  IconRepeat,
  IconStack2,
} from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SetTable from "@/components/activity/SetTable";
import ProgressionCard from "@/components/activity/ProgressionCard";
import type { ProgressionSuggestion } from "@/lib/subtaskProgression";
import type { ScheduleEntry } from "@/components/ScheduleItem";
import type { LoggedSet, SetLog, Task, TaskCategory } from "@/lib/useScheduleDB";
import type { TargetValues } from "@planr/core/lib/scheduleEntry";
import { currentStepId, focusRecap, restRemainingSeconds, type FocusAction, type FocusRecap, type FocusState } from "@/lib/focusSession";
import { focusView, type FocusFigure } from "@/lib/focusView";
import { adjustCurrentSet, completeCurrentSet, currentSetIndex, weightStep } from "@/lib/setLogs";
import { haptic } from "@/lib/haptics";
import { playFocusCue, primeFocusCue } from "@/lib/focusCue";
import { useNowTick, useWakeLock } from "@/lib/useFocusSession";
import FocusDial from "./FocusDial";
import FocusSetPanel from "./FocusSetPanel";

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

const FIGURE_ICON: Record<FocusFigure["key"], typeof IconClock> = {
  sets: IconStack2,
  volume: IconBarbell,
  time: IconClock,
  rounds: IconRepeat,
  rest: IconHourglass,
  steps: IconListCheck,
  total: IconClock,
  finish: IconFlag,
  elapsed: IconClock,
  planned: IconHourglass,
};

/**
 * The full-screen execution view (PRODUCT.md: "execution over planning"):
 * a dial for what you're doing now, three live figures, and one button that
 * moves you on. What each kind of step shows is decided in focusView
 * (packages/core), shared with the iPhone app; this only draws it. On a wide
 * screen it splits in two: the dial on the left, the steps and controls on
 * the right.
 *
 * A planned length counts DOWN and says "Time's up" at zero, with a tap and
 * a sound; it never moves on by itself (a plank you're still holding
 * shouldn't be skipped).
 */
export default function FocusMode({
  focus, dispatch, task, items, valuesFor, setLogs, category, context, suggestionFor, onDecide, onSetsChange, onHide, onFinish, onDiscard,
}: FocusModeProps) {
  const running = focus.runningSince != null;
  const resting = focus.restEndsAt != null;
  const now = useNowTick(running || resting);
  useWakeLock(true);
  // How long the current rest was when it started (plus any ±15s), for the dial.
  const [restTotal, setRestTotal] = useState(0);

  const v = focusView({ focus, task, items, valuesFor, setLogs, category, now, restTotalSeconds: restTotal });
  const stepId = currentStepId(focus);
  const item = stepId ? items.find((i) => i.id === stepId) ?? null : null;
  const suggestion = item && suggestionFor ? suggestionFor(item) : null;
  const total = items.length;
  const rounds = v.kind === "rounds";

  function startRest(seconds: number) {
    setRestTotal(seconds);
    dispatch({ type: "startRest", seconds, now: Date.now() });
  }
  function adjustRest(seconds: number) {
    setRestTotal((t) => Math.max(0, t + seconds));
    dispatch({ type: "adjustRest", seconds, now: Date.now() });
  }

  // A finished rest ends itself, with a tap and the cue; quietly when it ran out while focus was closed.
  const restLeft = restRemainingSeconds(focus, now);
  const lastRest = useRef(restLeft);
  useEffect(() => {
    if (resting && running && restLeft === 0) {
      if (lastRest.current > 0) {
        haptic("medium");
        playFocusCue();
      }
      dispatch({ type: "skipRest" });
    }
    lastRest.current = restLeft;
  }, [restLeft, resting, running, dispatch]);

  // A planned length running out: once per step, only while the clock runs.
  const lastLeft = useRef<{ step: string | null; left: number | null }>({ step: stepId, left: v.leftMs });
  useEffect(() => {
    const prev = lastLeft.current;
    if (prev.step === stepId && running && v.leftMs === 0 && prev.left != null && prev.left > 0) {
      haptic("heavy");
      playFocusCue();
    }
    lastLeft.current = { step: stepId, left: v.leftMs };
  }, [v.leftMs, stepId, running]);

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [allSets, setAllSets] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      // Escape closes the sheet on top first; with none open it leaves focus.
      if (allSets) setAllSets(false);
      else if (confirmLeave) setConfirmLeave(false);
      else onHide();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onHide, allSets, confirmLeave]);

  function changeSets(next: LoggedSet[]) {
    if (!item) return;
    dispatch({ type: "noteBaseline", stepId: item.id, sets: v.logged ? v.sets : null });
    onSetsChange(item.id, next);
  }

  /** `alsoDone` is the step whose Finish was pressed — it counts as done. */
  function finish(alsoDone?: string | null) {
    const done = alsoDone && !focus.doneStepIds.includes(alsoDone) ? [...focus.doneStepIds, alsoDone] : focus.doneStepIds;
    const settled = { ...focus, doneStepIds: total === 0 ? [] : done };
    onFinish({ doneStepIds: settled.doneStepIds, recap: focusRecap({ state: settled, now: Date.now(), taskId: task.id, items, setLogs }) });
  }

  function togglePause() {
    haptic("light");
    dispatch({ type: running ? "pause" : "resume", now: Date.now() });
  }

  /**
   * Complete set: save it, then rest. The last set of an exercise moves on to
   * the next one (resting on the way); the last set of the last one leaves
   * "Finish workout" for you to press.
   */
  function completeSet() {
    const next = completeCurrentSet(v.sets, v.previous);
    changeSets(next);
    const stepFinished = currentSetIndex(next) === -1;
    if (stepFinished && !v.finalStep) dispatch({ type: "completeStep", now: Date.now() });
    if (v.restSeconds > 0 && !(stepFinished && v.finalStep)) startRest(v.restSeconds);
  }

  function primary() {
    haptic("medium");
    switch (v.primary.action) {
      case "completeSet":
      case "completeRound":
        return completeSet();
      case "completeStep":
        return dispatch({ type: "completeStep", now: Date.now() });
      case "finish":
        return finish(v.stepDone ? null : stepId);
    }
  }

  const controls = (
    <>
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
      <IconButton label={running ? "Pause" : "Resume"} variant="secondary" size="lg" onClick={togglePause}>
        {running ? <IconPlayerPause size={20} strokeWidth={2.2} /> : <IconPlayerPlay size={20} strokeWidth={2.2} />}
      </IconButton>
      {/* flex-1, not full width: a full-width button pushed Skip off a phone screen. */}
      <div className="min-w-0 flex-1">
        <Button variant="cta" size="lg" fullWidth onClick={primary} icon={<IconCheck size={18} strokeWidth={2.6} />}>
          {v.primary.label}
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
    </>
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Focus: ${task.title}`}
      className="fixed inset-0 z-[60] flex flex-col bg-white dark:bg-neutral-950"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      onPointerDown={primeFocusCue}
    >
      {/* Header: leave on the left, where every sheet closes; the session's clock on the right. */}
      <div className="flex shrink-0 items-center gap-3 px-4 py-3 lg:px-8">
        <IconButton label="Leave focus" variant="secondary" size="lg" onClick={() => setConfirmLeave(true)}>
          <IconChevronLeft size={20} strokeWidth={2.2} />
        </IconButton>
        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-[16px] font-bold text-neutral-900 dark:text-white">{task.title}</p>
          <p className="text-[14px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">{v.subtitle}</p>
        </div>
        <p
          className="flex h-11 min-w-[44px] items-center justify-center gap-1 rounded-full bg-neutral-100 px-3 text-[14px] font-bold tabular-nums text-neutral-900 dark:bg-white/[0.06] dark:text-white"
          aria-label={`Session time ${v.totalClock}`}
        >
          <IconClock size={14} strokeWidth={2.4} className="text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
          {v.totalClock}
        </p>
      </div>

      {/* Where you are in the steps: a bar each, this one and the next named under it. */}
      {total > 0 && (
        <div className="shrink-0 px-5 lg:px-8">
          <div className="flex gap-1" aria-hidden="true">
            {v.strip.map((s, i) => (
              <span
                key={focus.stepIds[i]}
                className={`h-1.5 flex-1 rounded-full ${
                  s === "done" ? "bg-green-600 dark:bg-green-500" : s === "current" ? "bg-neutral-900 dark:bg-white" : "bg-neutral-200 dark:bg-white/10"
                }`}
              />
            ))}
          </div>
          <div className="mt-2 flex items-center gap-3 text-[14px] lg:hidden">
            <span className="min-w-0 flex-1 truncate font-bold text-neutral-950 dark:text-white">{v.currentTitle}</span>
            {v.nextTitle && (
              <span className="max-w-[55%] truncate font-semibold text-neutral-500 dark:text-neutral-400">
                Next <span className="text-neutral-800 dark:text-neutral-200">{v.nextTitle}</span>
              </span>
            )}
          </div>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto flex max-w-[520px] flex-col gap-5 px-5 pb-6 pt-5 lg:grid lg:max-w-[1080px] lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-12 lg:px-8 lg:pt-10">
          {/* Left: the dial and the step. */}
          <section className="flex flex-col gap-5 lg:sticky lg:top-10" aria-live="polite">
            <FocusDial dial={v.dial} running={running} onToggle={togglePause} />
            {v.resting && (
              <div className="flex items-center justify-center gap-2">
                <Button variant="secondary" size="md" onClick={() => adjustRest(-15)} aria-label="15 seconds less rest">
                  −15s
                </Button>
                <Button variant="primary" size="md" onClick={() => dispatch({ type: "skipRest" })}>
                  Skip rest
                </Button>
                <Button variant="secondary" size="md" onClick={() => adjustRest(15)} aria-label="15 seconds more rest">
                  +15s
                </Button>
              </div>
            )}
            <div className="text-center">
              {/* A task with no steps is already named in the header: the heading stays for screen readers only. */}
              <h2 className={`text-[24px] font-extrabold leading-tight lg:text-[32px] ${v.kind === "single" ? "sr-only" : ""} ${v.stepDone ? "text-neutral-400 line-through dark:text-neutral-500" : "text-neutral-950 dark:text-white"}`}>
                {v.currentTitle}
              </h2>
              {v.targetLine && <p className="mt-1 text-[16px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">{v.targetLine}</p>}
              {item?.info && <p className="mt-1 text-[14px] text-neutral-500 dark:text-neutral-400">{item.info}</p>}
              {context.length > 0 &&
                (contextOpen ? (
                  <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-left text-[14px]">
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
                    className="mt-1 flex min-h-[44px] w-full items-center justify-center text-[14px] font-semibold text-neutral-600 dark:text-neutral-300"
                  >
                    <span className="truncate">{context.map((c) => c.value).join(" · ")}</span>
                  </button>
                ))}
            </div>
          </section>

          {/* Right: the steps (wide screens), the figures, the set, the controls. */}
          <section className="flex flex-col gap-5">
            {total > 1 && (
              <ol className="hidden flex-col gap-1 lg:flex" aria-label="Steps">
                {items.map((it, i) => {
                  const s = v.strip[i];
                  return (
                    <li key={it.id}>
                      <button
                        type="button"
                        onClick={() => dispatch({ type: "goTo", index: i, now: Date.now() })}
                        aria-current={s === "current" ? "step" : undefined}
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 text-left text-[16px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E] ${
                          s === "current" ? "bg-neutral-100 font-bold text-neutral-950 dark:bg-white/[0.06] dark:text-white" : "font-semibold text-neutral-600 hover:bg-neutral-50 dark:text-neutral-300 dark:hover:bg-white/[0.04]"
                        }`}
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                            s === "done" ? "bg-green-600 text-white dark:bg-green-500 dark:text-neutral-950" : s === "current" ? "border-2 border-neutral-900 dark:border-white" : "border-2 border-neutral-300 dark:border-white/20"
                          }`}
                          aria-hidden="true"
                        >
                          {s === "done" && <IconCheck size={12} strokeWidth={3} />}
                        </span>
                        <span className={`min-w-0 flex-1 truncate ${s === "done" ? "line-through decoration-neutral-400" : ""}`}>{it.task}</span>
                        {s === "done" && <span className="sr-only">done</span>}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}

            <dl className="grid grid-cols-3 rounded-[22px] bg-neutral-100 py-3 text-center dark:bg-white/[0.05]" aria-live="polite">
              {v.figures.map((f, i) => {
                const FigureIcon = FIGURE_ICON[f.key];
                return (
                  <div key={f.key} className={`px-1 ${i > 0 ? "border-l border-neutral-200 dark:border-white/[0.08]" : ""}`}>
                    <dd className="flex items-center justify-center gap-1 text-[16px] font-bold tabular-nums text-neutral-950 dark:text-white">
                      <FigureIcon size={14} strokeWidth={2.2} className="text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
                      <span className="truncate">{f.value}</span>
                    </dd>
                    <dt className="mt-0.5 text-[12px] font-semibold text-neutral-500 dark:text-neutral-400">{f.label}</dt>
                  </div>
                );
              })}
            </dl>

            {suggestion && item?.progression && onDecide && (
              <ProgressionCard suggestion={suggestion} name={item.task} cadence={item.progression.cadence} onDecide={(d) => onDecide(suggestion, d)} />
            )}

            {(v.kind === "strength" || rounds) && item && (
              <FocusSetPanel
                sets={v.sets}
                currentSet={v.currentSet}
                setLabel={v.setLabel}
                rounds={rounds}
                showWeight={v.showWeight}
                weightUnit={v.weightUnit}
                weightStep={weightStep(v.weightUnit)}
                onAdjust={(field, delta) => changeSets(adjustCurrentSet(v.sets, field, delta))}
                onOpenAll={() => setAllSets(true)}
              />
            )}

            <div className="hidden items-center gap-2 lg:flex">{controls}</div>
          </section>
        </div>
      </div>

      <div
        className="shrink-0 border-t border-neutral-200 bg-white px-4 pt-3 dark:border-white/[0.08] dark:bg-neutral-950 lg:hidden"
        style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}
      >
        <div className="mx-auto flex max-w-[520px] items-center gap-2">{controls}</div>
      </div>

      {/* Every set of this exercise, to fix an earlier one or add a warm-up. */}
      {allSets && item && (
        <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/30 lg:items-center" onClick={() => setAllSets(false)}>
          <div
            role="dialog"
            aria-label={`${item.task}: all ${rounds ? "rounds" : "sets"}`}
            className="flex max-h-[80%] w-full flex-col rounded-t-[28px] bg-white pt-5 dark:bg-neutral-900 lg:max-w-[520px] lg:rounded-[28px] lg:pb-5"
            style={{ paddingBottom: "max(24px, env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-5 pb-3">
              <p className="min-w-0 flex-1 truncate text-[16px] font-bold text-neutral-900 dark:text-white">{item.task}</p>
              <Button variant="secondary" size="sm" onClick={() => setAllSets(false)}>
                Done
              </Button>
            </div>
            <div className="min-h-0 overflow-y-auto px-5 pb-2">
              <SetTable
                sets={v.sets}
                onChange={changeSets}
                previous={v.previous}
                weightUnit={v.weightUnit}
                rounds={rounds}
                showWeight={v.showWeight}
                onSetDone={() => {
                  if (v.restSeconds > 0) startRest(v.restSeconds);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {confirmLeave && (
        <div className="absolute inset-0 z-10 flex items-end justify-center bg-black/30 lg:items-center" onClick={() => setConfirmLeave(false)}>
          <div
            className="w-full rounded-t-[28px] bg-white px-5 pb-8 pt-5 dark:bg-neutral-900 lg:max-w-[440px] lg:rounded-[28px]"
            style={{ paddingBottom: "max(32px, env(safe-area-inset-bottom))" }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[20px] font-bold text-neutral-900 dark:text-white">Leave focus?</p>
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
              <p className="text-center text-[14px] text-neutral-500 dark:text-neutral-400">Discarding removes the sets logged in this session.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
