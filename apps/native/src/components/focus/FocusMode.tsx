import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconCheck, IconChevronLeft, IconChevronRight, IconPlayerPauseFilled, IconPlayerPlayFilled, IconX } from '@tabler/icons-react-native';
import type { ScheduleEntry, TargetValues } from '@planr/core/lib/scheduleEntry';
import type { LoggedSet, SetLog, Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import {
  allStepsDone,
  currentStepId,
  focusRecap,
  formatClock,
  formatVolume,
  workoutTotals,
  restRemainingSeconds,
  stepCountdown,
  stepElapsedMs,
  stepTarget,
  totalElapsedMs,
  type FocusAction,
  type FocusRecap,
  type FocusState,
} from '@planr/core/lib/focusSession';
import { previousSetLog, setLogFor, startingSets } from '@planr/core/lib/setLogs';
import { isRoundsStep, showsStrengthFields } from '@planr/core/lib/taskFields';
import { formatStrengthTargets, hasStrengthTargets } from '@planr/core/lib/subtaskTargets';
import { formatMinutes } from '@planr/core/lib/timeUtils';
import { haptic } from '../../lib/haptics';
import { useNowTick } from '../../lib/useFocusSession';
import Button, { BUTTON_TEXT } from '../ui/Button';
import { Glass } from '../ui/Glass';
import { DockButton, DockCapsule, GlassDock } from '../ui/GlassDock';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import SetTable from '../activity/SetTable';
import FocusRing from './FocusRing';
import ProgressionCard from '../activity/ProgressionCard';
import type { ProgressionSuggestion } from '@planr/core/lib/subtaskProgression';

export interface FocusFinish {
  doneStepIds: string[];
  recap: FocusRecap;
}

interface FocusModeProps {
  focus: FocusState;
  dispatch: (action: FocusAction) => void;
  task: Task;
  items: ScheduleEntry[];
  valuesFor: (item: ScheduleEntry) => TargetValues;
  setLogs: readonly SetLog[] | undefined;
  category: TaskCategory | null;
  /** The task's category details worth seeing while doing it (Topic, Recipe…). */
  context: Array<{ label: string; value: string }>;
  /** A progression step ready for this subtask today, if any. */
  suggestionFor?: (item: ScheduleEntry) => ProgressionSuggestion | null;
  onDecide?: (suggestion: ProgressionSuggestion, decision: 'accepted' | 'held') => void;
  /** Save a subtask's sets for the day — every change, straight away. */
  onSetsChange: (subtaskId: string, sets: LoggedSet[]) => void;
  onHide: () => void;
  /** Settle the steps (sets are already saved) and show the recap. */
  onFinish: (result: FocusFinish) => void;
  /** Undo this session's sets and forget it. */
  onDiscard: () => void;
}

/**
 * Native port of components/focus/FocusMode.tsx — one subtask, its clock and
 * its set table, full screen over the app. Drawn as an overlay rather than a
 * sheet: it is a place you stay for an hour, and an iOS sheet can be swiped
 * away by accident.
 */
export default function FocusMode({
  focus, dispatch, task, items, valuesFor, setLogs, category, context, suggestionFor, onDecide, onSetsChange, onHide, onFinish, onDiscard,
}: FocusModeProps) {
  const insets = useSafeAreaInsets();
  // The controls float over the content, iOS-toolbar style: the scroll needs room to clear them.
  const [dockHeight, setDockHeight] = useState(96);
  const running = focus.runningSince != null;
  const resting = focus.restEndsAt != null;
  const now = useNowTick(running || resting);

  const stepId = currentStepId(focus);
  const item = stepId ? items.find((i) => i.id === stepId) ?? null : null;
  const values = item ? valuesFor(item) : {};
  const previous = item ? previousSetLog(setLogs, task.id, item.id, focus.dateISO) : null;
  // Sets are saved as they change, so today's row IS the session's sets.
  const todays = item ? setLogFor(setLogs, task.id, item.id, focus.dateISO) : null;
  const sets: LoggedSet[] = item ? todays?.sets ?? startingSets(values, previous) : [];
  const rounds = !!item && isRoundsStep(category, values);
  const strength = !!item && !rounds && (hasStrengthTargets(values) || !!todays);
  const weightUnit = values.weightUnit ?? 'kg';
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
  const undone = focus.stepIds.filter((id) => !focus.doneStepIds.includes(id));
  const isFinalStep = total === 0 || (undone.length === 1 && undone[0] === stepId) || everyDone;

  // A strength workout is laid out like a gym logger: live volume and sets
  // up top, no big step clock, rest as a bar over the controls.
  const workout = showsStrengthFields(category) && total > 0;
  const totals = workout ? workoutTotals({ taskId: task.id, dateISO: focus.dateISO, items, setLogs, valuesFor, category }) : null;
  // How long the current rest was when it started (plus any ±15s), for the bar.
  const [restTotal, setRestTotal] = useState(0);
  // The ticking clock lags the tap that started the rest by up to a second: never show more than was set.
  const restShown = restTotal > 0 ? Math.min(restLeft, restTotal) : restLeft;
  function startRest(seconds: number) {
    setRestTotal(seconds);
    dispatch({ type: 'startRest', seconds, now: Date.now() });
  }
  function adjustRest(seconds: number) {
    setRestTotal((t) => Math.max(0, t + seconds));
    dispatch({ type: 'adjustRest', seconds, now: Date.now() });
  }

  const lastRest = useRef(restLeft);
  useEffect(() => {
    if (resting && running && restLeft === 0 && lastRest.current > 0) {
      haptic('medium');
      dispatch({ type: 'skipRest' });
    }
    lastRest.current = restLeft;
  }, [restLeft, resting, running, dispatch]);

  // A timed step running out, in the foreground (the notification covers the background).
  const lastLeft = useRef<{ step: string | null; left: number | null }>({ step: stepId, left: countdown?.leftMs ?? null });
  useEffect(() => {
    const left = countdown?.leftMs ?? null;
    const prev = lastLeft.current;
    if (prev.step === stepId && running && left === 0 && prev.left != null && prev.left > 0) haptic('heavy');
    lastLeft.current = { step: stepId, left };
  }, [countdown?.leftMs, stepId, running]);

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);

  function changeSets(next: LoggedSet[]) {
    if (!item) return;
    dispatch({ type: 'noteBaseline', stepId: item.id, sets: todays?.sets ?? null });
    onSetsChange(item.id, next);
  }

  const upNext = useMemo(() => {
    const order = [...focus.stepIds.slice(focus.stepIndex + 1), ...focus.stepIds.slice(0, focus.stepIndex)];
    const id = order.find((sid) => !focus.doneStepIds.includes(sid));
    return id ? items.find((i) => i.id === id)?.task ?? null : null;
  }, [focus.stepIds, focus.stepIndex, focus.doneStepIds, items]);

  /** `alsoDone` is the step whose Finish was pressed — it counts as done. */
  function finish(alsoDone?: string | null) {
    const done = alsoDone && !focus.doneStepIds.includes(alsoDone) ? [...focus.doneStepIds, alsoDone] : focus.doneStepIds;
    const settled = { ...focus, doneStepIds: total === 0 ? [] : done };
    onFinish({ doneStepIds: settled.doneStepIds, recap: focusRecap({ state: settled, now: Date.now(), taskId: task.id, items, setLogs }) });
  }

  function togglePause() {
    haptic('light');
    dispatch({ type: running ? 'pause' : 'resume', now: Date.now() });
  }

  function primary() {
    haptic('medium');
    if (everyDone) return finish();
    if (isFinalStep) return finish(stepId);
    dispatch({ type: 'completeStep', now: Date.now() });
  }

  const targetLine = item ? [targetMin != null ? formatMinutes(targetMin) : '', formatStrengthTargets(values, { rounds })].filter(Boolean).join(' · ') : '';

  return (
    <View className="absolute inset-0 z-50 bg-white dark:bg-neutral-950" style={{ paddingTop: insets.top }} accessibilityViewIsModal>
      <View className="flex-row items-center gap-3 px-4 py-3">
        <Pressable accessibilityRole="button" accessibilityLabel="Leave focus" onPress={() => setConfirmLeave(true)} hitSlop={4} className="active:scale-[0.94]">
          <Glass interactive className="h-11 w-11 items-center justify-center rounded-full">
            <Icon icon={IconX} size={20} strokeWidth={2} className="text-neutral-900 dark:text-white" />
          </Glass>
        </Pressable>
        <View className="min-w-0 flex-1 items-center">
          <Text numberOfLines={1} className="text-[15px] font-bold text-neutral-900 dark:text-white">
            {task.title}
          </Text>
          <Text className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400" style={{ fontVariant: ['tabular-nums'] }}>
            {workout
              ? `Exercise ${focus.stepIndex + 1} of ${total}`
              : `${total > 0 ? `Step ${focus.stepIndex + 1} of ${total} · ${focus.doneStepIds.length} done` : 'Focus'} · ${formatClock(totalElapsedMs(focus, now))}`}
          </Text>
        </View>
        {workout ? (
          <Button variant="cta" size="sm" onPress={() => { haptic('medium'); finish(); }}>
            Finish
          </Button>
        ) : (
          <View className="h-11 w-11" />
        )}
      </View>

      {workout && totals ? (
        <View className="mx-5 mb-3 flex-row rounded-2xl bg-neutral-100/70 py-3 dark:bg-white/[0.04]" accessibilityLiveRegion="polite">
          {[
            { label: 'Duration', value: formatClock(totalElapsedMs(focus, now)) },
            { label: 'Volume', value: formatVolume(totals.volume, totals.weightUnit) },
            { label: 'Sets', value: `${totals.setsDone}/${totals.setsTotal}` },
          ].map((stat, i) => (
            <View key={stat.label} className={`flex-1 items-center ${i > 0 ? 'border-l border-neutral-200 dark:border-white/[0.08]' : ''}`}>
              <Text className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">{stat.label}</Text>
              <Text className="mt-0.5 text-[17px] font-bold text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
                {stat.value}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      {total > 0 && (
        <View className="flex-row gap-1 px-5">
          {focus.stepIds.map((id, i) => (
            <View
              key={id}
              className={`h-1 flex-1 rounded-full ${
                focus.doneStepIds.includes(id) ? 'bg-green-600 dark:bg-green-500' : i === focus.stepIndex ? 'bg-neutral-900 dark:bg-white' : 'bg-neutral-200 dark:bg-white/10'
              }`}
            />
          ))}
        </View>
      )}

      <ScrollView className="min-h-0 flex-1" keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: 20, gap: 20, paddingBottom: dockHeight + 16 }}>
        <View className={workout ? '' : 'items-center'}>
          <Text className={`text-[26px] font-extrabold leading-tight ${workout ? '' : 'text-center'} ${stepDone ? 'text-neutral-400 line-through dark:text-neutral-500' : 'text-neutral-950 dark:text-white'}`}>
            {item?.task ?? task.title}
          </Text>
          {targetLine ? (
            <Text className="mt-1 text-[15px] font-semibold text-neutral-500 dark:text-neutral-400" style={{ fontVariant: ['tabular-nums'] }}>
              {targetLine}
            </Text>
          ) : null}
          {item?.info ? <Text className="mt-1 text-[14px] text-neutral-500 dark:text-neutral-400">{item.info}</Text> : null}
          {context.length > 0 ? (
            contextOpen ? (
              <View className="mt-3 gap-1.5">
                {context.map(({ label: l, value }) => (
                  <View key={l} className="flex-row gap-4">
                    <Text className="w-28 text-[14px] text-neutral-500 dark:text-neutral-400">{l}</Text>
                    <Text className="min-w-0 flex-1 text-[14px] font-semibold text-neutral-800 dark:text-neutral-200">{value}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Pressable
                onPress={() => setContextOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Show details: ${context.map((c) => `${c.label} ${c.value}`).join(', ')}`}
                className="mt-2 min-h-[44px] justify-center"
              >
                <Text numberOfLines={1} className="text-[14px] font-semibold text-neutral-600 dark:text-neutral-300">
                  {context.map((c) => c.value).join(' · ')}
                </Text>
              </Pressable>
            )
          ) : null}
        </View>

        {suggestion && item?.progression && onDecide ? (
          <ProgressionCard suggestion={suggestion} name={item.task} cadence={item.progression.cadence} onDecide={(d) => onDecide(suggestion, d)} />
        ) : null}

        {!workout && (
          <View>
            {resting ? (
              <FocusRing
                tone="rest"
                running={running}
                progress={restLeft / Math.max(restTotal, restLeft, 1)}
                label="Rest"
                time={formatClock(restLeft * 1000)}
                sub="Breathe, then go again"
              />
            ) : (
              <FocusRing
                tone="focus"
                running={running}
                // A planned length fills the ring once; an open-ended clock laps it each minute.
                progress={countdown && targetMin ? 1 - countdown.leftMs / (targetMin * 60_000) : (stepMs % 60_000) / 60_000}
                label={countdown ? (countdown.done ? "Time's up" : running ? 'Left' : 'Paused') : running ? 'Elapsed' : 'Paused'}
                time={formatClock(countdown ? countdown.leftMs : stepMs)}
                sub={countdown ? `${formatClock(stepMs)} of ${formatClock((targetMin ?? 0) * 60_000)}` : running ? 'Tap to pause' : 'Tap to resume'}
                onToggle={togglePause}
                toggleLabel={running ? 'Pause' : 'Resume'}
              />
            )}
            {resting ? (
              <View className="mt-2 flex-row justify-center gap-2">
                <Button variant="secondary" size="md" accessibilityLabel="15 seconds less rest" onPress={() => adjustRest(-15)}>
                  −15s
                </Button>
                <Button variant="secondary" size="md" onPress={() => dispatch({ type: 'skipRest' })}>
                  Skip rest
                </Button>
                <Button variant="secondary" size="md" accessibilityLabel="15 seconds more rest" onPress={() => adjustRest(15)}>
                  +15s
                </Button>
              </View>
            ) : null}
          </View>
        )}

        {(strength || rounds) && item ? (
          <SetTable
            sets={sets}
            onChange={changeSets}
            rounds={rounds}
            previous={previous}
            weightUnit={weightUnit}
            showWeight={values.weight != null || sets.some((s) => s.weight != null)}
            onSetDone={() => {
              if (restSeconds > 0) startRest(restSeconds);
            }}
          />
        ) : null}

        {upNext && !everyDone ? (
          <Text className={`text-[14px] font-semibold text-neutral-500 dark:text-neutral-400 ${workout ? '' : 'text-center'}`}>
            Up next: <Text className="text-neutral-800 dark:text-neutral-200">{upNext}</Text>
          </Text>
        ) : null}
      </ScrollView>

      <GlassDock
        onHeight={setDockHeight}
        above={
          workout && resting ? (
            <View className="mx-4 mb-3 rounded-[22px] bg-neutral-100 px-4 pb-3 pt-3 dark:bg-neutral-900" accessibilityLiveRegion="polite">
              <View className="flex-row items-center gap-3">
                <View className="min-w-0 flex-1">
                  <Text className="text-[11px] font-bold uppercase tracking-[0.08em] text-neutral-500 dark:text-neutral-400">Rest</Text>
                  <Text className="text-[24px] font-extrabold leading-tight text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
                    {formatClock(restShown * 1000)}
                  </Text>
                </View>
                <Button variant="secondary" size="sm" accessibilityLabel="15 seconds less rest" onPress={() => adjustRest(-15)}>
                  −15
                </Button>
                <Button variant="secondary" size="sm" accessibilityLabel="15 seconds more rest" onPress={() => adjustRest(15)}>
                  +15
                </Button>
                <Button variant="primary" size="sm" onPress={() => dispatch({ type: 'skipRest' })}>
                  Skip
                </Button>
              </View>
              <View className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-white/10">
                <View
                  className="h-full rounded-full bg-green-600 dark:bg-green-500"
                  // After a relaunch the rest's start length is gone: count from what's left.
                  style={{ width: `${Math.max(0, Math.min(100, (restShown / Math.max(restTotal, restShown, 1)) * 100))}%` }}
                />
              </View>
            </View>
          ) : null
        }
      >
          <DockCapsule>
              {total > 1 && (
                <DockButton label="Previous step" disabled={focus.stepIndex === 0} onPress={() => dispatch({ type: 'goTo', index: focus.stepIndex - 1, now: Date.now() })}>
                  <Icon icon={IconChevronLeft} size={22} strokeWidth={2} className="text-neutral-900 dark:text-white" />
                </DockButton>
              )}
              <DockButton label={running ? 'Pause' : 'Resume'} onPress={togglePause}>
                <Icon icon={running ? IconPlayerPauseFilled : IconPlayerPlayFilled} size={20} className="text-neutral-900 dark:text-white" />
              </DockButton>
              {total > 1 && (
                <DockButton label="Skip to next step" disabled={focus.stepIndex >= total - 1} onPress={() => dispatch({ type: 'goTo', index: focus.stepIndex + 1, now: Date.now() })}>
                  <Icon icon={IconChevronRight} size={22} strokeWidth={2} className="text-neutral-900 dark:text-white" />
                </DockButton>
              )}
          </DockCapsule>
          <View className="flex-1">
            <Button variant="cta" size="xl" fullWidth onPress={primary} icon={<Icon icon={IconCheck} size={18} strokeWidth={2.6} className={BUTTON_TEXT.cta} />}>
              {workout
                ? everyDone || isFinalStep ? 'Finish workout' : 'Next exercise'
                : everyDone || isFinalStep ? 'Finish' : stepDone ? 'Next' : 'Done · next'}
            </Button>
          </View>
      </GlassDock>

      {/* Confirm drawn inside the overlay: presenting a system sheet over it
          would fight the modal queue, and this is two buttons. */}
      {confirmLeave && (
        <Pressable className="absolute inset-0 justify-end bg-black/30" onPress={() => setConfirmLeave(false)} accessibilityLabel="Stay in focus">
          <Pressable className="rounded-t-[28px] bg-white px-5 pt-5 dark:bg-neutral-900" style={{ paddingBottom: Math.max(32, insets.bottom + 12) }} onPress={() => {}}>
            <Text className="text-[18px] font-bold text-neutral-900 dark:text-white">Leave focus?</Text>
            <Text className="mt-1 text-[14px] text-neutral-500 dark:text-neutral-400">The clock keeps running, and your sets are saved. Pick it up again from the bar at the bottom.</Text>
            <View className="mt-5 gap-2">
              <Button variant="primary" fullWidth onPress={() => { setConfirmLeave(false); onHide(); }}>
                Leave, keep the session
              </Button>
              <Button variant="secondary" fullWidth onPress={() => { setConfirmLeave(false); finish(); }}>
                Finish now
              </Button>
              <Button variant="destructiveSecondary" fullWidth onPress={() => { setConfirmLeave(false); onDiscard(); }}>
                Discard session
              </Button>
              <Text className="text-center text-[13px] text-neutral-500 dark:text-neutral-400">Discarding removes the sets logged in this session.</Text>
            </View>
          </Pressable>
        </Pressable>
      )}
    </View>
  );
}

