import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  IconBarbell,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconFlag,
  IconHourglass,
  IconListCheck,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconRepeat,
  IconStack2,
} from '@tabler/icons-react-native';
import type { ScheduleEntry, TargetValues } from '@planr/core/lib/scheduleEntry';
import type { LoggedSet, SetLog, Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import { currentStepId, focusRecap, restRemainingSeconds, type FocusAction, type FocusRecap, type FocusState } from '@planr/core/lib/focusSession';
import { focusView, type FocusFigure } from '@planr/core/lib/focusView';
import { adjustCurrentSet, completeCurrentSet, currentSetIndex, weightStep } from '@planr/core/lib/setLogs';
import type { ProgressionSuggestion } from '@planr/core/lib/subtaskProgression';
import { haptic } from '../../lib/haptics';
import { useNowTick } from '../../lib/useFocusSession';
import Button, { BUTTON_TEXT } from '../ui/Button';
import { Glass } from '../ui/Glass';
import { DockButton, DockCapsule, GlassDock } from '../ui/GlassDock';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import SetTable from '../activity/SetTable';
import ProgressionCard from '../activity/ProgressionCard';
import FocusDial from './FocusDial';
import FocusSetPanel from './FocusSetPanel';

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

const FIGURE_ICON: Record<FocusFigure['key'], typeof IconClock> = {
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
 * Native port of components/focus/FocusMode.tsx — one step at a time, full
 * screen over the app: a dial for what you're doing now, three live figures,
 * and one button that moves you on. What each kind of step shows is decided
 * in focusView (packages/core); this only draws it. Drawn as an overlay
 * rather than a sheet: it is a place you stay for an hour, and an iOS sheet
 * can be swiped away by accident.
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
  // How long the current rest was when it started (plus any ±15s), for the dial.
  const [restTotal, setRestTotal] = useState(0);

  const v = focusView({ focus, task, items, valuesFor, setLogs, category, now, restTotalSeconds: restTotal });
  const stepId = currentStepId(focus);
  const item = stepId ? items.find((i) => i.id === stepId) ?? null : null;
  const suggestion = item && suggestionFor ? suggestionFor(item) : null;
  const total = items.length;

  function startRest(seconds: number) {
    setRestTotal(seconds);
    dispatch({ type: 'startRest', seconds, now: Date.now() });
  }
  function adjustRest(seconds: number) {
    setRestTotal((t) => Math.max(0, t + seconds));
    dispatch({ type: 'adjustRest', seconds, now: Date.now() });
  }

  // A finished rest ends itself, with a tap; quietly when it ran out while focus was closed.
  const restLeft = restRemainingSeconds(focus, now);
  const lastRest = useRef(restLeft);
  useEffect(() => {
    if (resting && running && restLeft === 0) {
      if (lastRest.current > 0) {
        haptic('medium');
      }
      dispatch({ type: 'skipRest' });
    }
    lastRest.current = restLeft;
  }, [restLeft, resting, running, dispatch]);

  // A planned length running out, in the foreground (the notification covers the background).
  const lastLeft = useRef<{ step: string | null; left: number | null }>({ step: stepId, left: v.leftMs });
  useEffect(() => {
    const prev = lastLeft.current;
    if (prev.step === stepId && running && v.leftMs === 0 && prev.left != null && prev.left > 0) haptic('heavy');
    lastLeft.current = { step: stepId, left: v.leftMs };
  }, [v.leftMs, stepId, running]);

  const [confirmLeave, setConfirmLeave] = useState(false);
  const [allSets, setAllSets] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);

  function changeSets(next: LoggedSet[]) {
    if (!item) return;
    dispatch({ type: 'noteBaseline', stepId: item.id, sets: v.logged ? v.sets : null });
    onSetsChange(item.id, next);
  }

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

  /**
   * Complete set: save it, then rest. The last set of an exercise moves on to
   * the next one (resting on the way); the last set of the last one leaves
   * "Finish workout" for you to press.
   */
  function completeSet() {
    const next = completeCurrentSet(v.sets, v.previous);
    changeSets(next);
    const stepFinished = currentSetIndex(next) === -1;
    if (stepFinished && !v.finalStep) dispatch({ type: 'completeStep', now: Date.now() });
    if (v.restSeconds > 0 && !(stepFinished && v.finalStep)) startRest(v.restSeconds);
  }

  function primary() {
    haptic('medium');
    switch (v.primary.action) {
      case 'completeSet':
      case 'completeRound':
        return completeSet();
      case 'completeStep':
        return dispatch({ type: 'completeStep', now: Date.now() });
      case 'finish':
        return finish(v.stepDone ? null : stepId);
    }
  }

  const rounds = v.kind === 'rounds';
  const doneOrCurrent = 'text-neutral-950 dark:text-white';

  return (
    <View className="absolute inset-0 z-50 bg-white dark:bg-neutral-950" style={{ paddingTop: insets.top }} accessibilityViewIsModal>
      {/* Header: leave on the left, where every sheet closes; the session's clock on the right. */}
      <View className="flex-row items-center gap-3 px-4 py-2">
        <Pressable accessibilityRole="button" accessibilityLabel="Leave focus" onPress={() => setConfirmLeave(true)} hitSlop={4} className="active:scale-[0.94]">
          <Glass interactive className="h-11 w-11 items-center justify-center rounded-full">
            <Icon icon={IconChevronLeft} size={22} strokeWidth={2.2} className="text-neutral-900 dark:text-white" />
          </Glass>
        </Pressable>
        <View className="min-w-0 flex-1 items-center">
          <Text numberOfLines={1} className="text-[17px] font-bold text-neutral-900 dark:text-white">
            {task.title}
          </Text>
          <Text className="text-[14px] font-semibold text-neutral-500 dark:text-neutral-400" style={{ fontVariant: ['tabular-nums'] }}>
            {v.subtitle}
          </Text>
        </View>
        <View accessible accessibilityLabel={`Session time ${v.totalClock}`}>
        <Glass className="h-11 min-w-[44px] flex-row items-center justify-center gap-1 rounded-full px-3">
          <Icon icon={IconClock} size={14} strokeWidth={2.4} className="text-neutral-500 dark:text-neutral-400" />
          <Text className="text-[15px] font-bold text-neutral-900 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
            {v.totalClock}
          </Text>
        </Glass>
        </View>
      </View>

      {/* Where you are in the steps: a bar each, this one and the next named under it. */}
      {total > 0 ? (
        <View className="px-5 pt-1">
          <View className="flex-row gap-1">
            {v.strip.map((s, i) => (
              <View
                key={focus.stepIds[i]}
                className={`h-1.5 flex-1 rounded-full ${
                  s === 'done' ? 'bg-green-600 dark:bg-green-500' : s === 'current' ? 'bg-neutral-900 dark:bg-white' : 'bg-neutral-200 dark:bg-white/10'
                }`}
              />
            ))}
          </View>
          <View className="mt-2 flex-row items-center gap-3">
            <Text numberOfLines={1} className={`min-w-0 flex-1 text-[14px] font-bold ${doneOrCurrent}`}>
              {v.currentTitle}
            </Text>
            {v.nextTitle ? (
              <Text numberOfLines={1} className="max-w-[55%] text-[14px] font-semibold text-neutral-500 dark:text-neutral-400">
                Next <Text className="text-neutral-800 dark:text-neutral-200">{v.nextTitle}</Text>
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      <ScrollView className="min-h-0 flex-1" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, gap: 18, paddingBottom: dockHeight + 16 }}>
        <FocusDial dial={v.dial} running={running} onToggle={togglePause} />

        {v.resting ? (
          <View className="flex-row justify-center gap-2">
            <Button variant="secondary" size="md" accessibilityLabel="15 seconds less rest" onPress={() => adjustRest(-15)}>
              −15s
            </Button>
            <Button variant="primary" size="md" onPress={() => dispatch({ type: 'skipRest' })}>
              Skip rest
            </Button>
            <Button variant="secondary" size="md" accessibilityLabel="15 seconds more rest" onPress={() => adjustRest(15)}>
              +15s
            </Button>
          </View>
        ) : null}

        <View className="items-center">
          {/* A task with no steps is already named in the header. */}
          {v.kind !== 'single' ? (
            <Text className={`text-center text-[24px] font-extrabold leading-tight ${v.stepDone ? 'text-neutral-400 line-through dark:text-neutral-500' : doneOrCurrent}`}>
              {v.currentTitle}
            </Text>
          ) : null}
          {v.targetLine ? (
            <Text className="mt-1 text-center text-[16px] font-semibold text-neutral-500 dark:text-neutral-400" style={{ fontVariant: ['tabular-nums'] }}>
              {v.targetLine}
            </Text>
          ) : null}
          {item?.info ? <Text className="mt-1 text-center text-[15px] text-neutral-500 dark:text-neutral-400">{item.info}</Text> : null}
          {context.length > 0 ? (
            contextOpen ? (
              <View className="mt-3 w-full gap-1.5">
                {context.map(({ label: l, value }) => (
                  <View key={l} className="flex-row gap-4">
                    <Text className="w-28 text-[15px] text-neutral-500 dark:text-neutral-400">{l}</Text>
                    <Text className="min-w-0 flex-1 text-[15px] font-semibold text-neutral-800 dark:text-neutral-200">{value}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Pressable
                onPress={() => setContextOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Show details: ${context.map((c) => `${c.label} ${c.value}`).join(', ')}`}
                className="mt-1 min-h-[44px] justify-center"
              >
                <Text numberOfLines={1} className="text-center text-[15px] font-semibold text-neutral-600 dark:text-neutral-300">
                  {context.map((c) => c.value).join(' · ')}
                </Text>
              </Pressable>
            )
          ) : null}
        </View>

        <View className="flex-row rounded-[22px] bg-neutral-100 py-3 dark:bg-white/[0.05]" accessibilityLiveRegion="polite">
          {v.figures.map((f, i) => (
            <View
              key={f.key}
              accessible
              accessibilityLabel={`${f.label} ${f.value}`}
              className={`flex-1 items-center px-1 ${i > 0 ? 'border-l border-neutral-200 dark:border-white/[0.08]' : ''}`}
            >
              <View className="flex-row items-center gap-1">
                <Icon icon={FIGURE_ICON[f.key]} size={14} strokeWidth={2.2} className="text-neutral-500 dark:text-neutral-400" />
                <Text numberOfLines={1} adjustsFontSizeToFit className="text-[18px] font-bold text-neutral-950 dark:text-white" style={{ fontVariant: ['tabular-nums'] }}>
                  {f.value}
                </Text>
              </View>
              <Text className="mt-0.5 text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">{f.label}</Text>
            </View>
          ))}
        </View>

        {suggestion && item?.progression && onDecide ? (
          <ProgressionCard suggestion={suggestion} name={item.task} cadence={item.progression.cadence} onDecide={(d) => onDecide(suggestion, d)} />
        ) : null}

        {(v.kind === 'strength' || rounds) && item ? (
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
        ) : null}
      </ScrollView>

      <GlassDock onHeight={setDockHeight}>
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
            {v.primary.label}
          </Button>
        </View>
      </GlassDock>

      {/* Every set of this exercise, to fix an earlier one or add a warm-up. */}
      {allSets && item ? (
        // The backdrop sits behind the sheet, not around it, so VoiceOver can reach the sheet's controls.
        <View className="absolute inset-0 justify-end" accessibilityViewIsModal>
          <Pressable className="absolute inset-0 bg-black/30" onPress={() => setAllSets(false)} accessibilityRole="button" accessibilityLabel="Close sets" />
          <View className="max-h-[80%] rounded-t-[28px] bg-white pt-5 dark:bg-neutral-900" style={{ paddingBottom: Math.max(24, insets.bottom + 8) }}>
            <View className="flex-row items-center px-5 pb-3">
              <Text numberOfLines={1} className="min-w-0 flex-1 text-[18px] font-bold text-neutral-900 dark:text-white">
                {item.task}
              </Text>
              <Button variant="secondary" size="sm" onPress={() => setAllSets(false)}>
                Done
              </Button>
            </View>
            <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 8 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
              <SetTable
                sets={v.sets}
                onChange={changeSets}
                rounds={rounds}
                previous={v.previous}
                weightUnit={v.weightUnit}
                showWeight={v.showWeight}
                onSetDone={() => {
                  if (v.restSeconds > 0) startRest(v.restSeconds);
                }}
              />
            </ScrollView>
          </View>
        </View>
      ) : null}

      {/* Confirm drawn inside the overlay: presenting a system sheet over it
          would fight the modal queue, and this is three buttons. */}
      {confirmLeave && (
        <View className="absolute inset-0 justify-end" accessibilityViewIsModal>
          <Pressable className="absolute inset-0 bg-black/30" onPress={() => setConfirmLeave(false)} accessibilityRole="button" accessibilityLabel="Stay in focus" />
          <View className="rounded-t-[28px] bg-white px-5 pt-5 dark:bg-neutral-900" style={{ paddingBottom: Math.max(32, insets.bottom + 12) }}>
            <Text className="text-[18px] font-bold text-neutral-900 dark:text-white">Leave focus?</Text>
            <Text className="mt-1 text-[15px] text-neutral-500 dark:text-neutral-400">The clock keeps running, and your sets are saved. Pick it up again from the bar at the bottom.</Text>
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
              <Text className="text-center text-[14px] text-neutral-500 dark:text-neutral-400">Discarding removes the sets logged in this session.</Text>
            </View>
          </View>
        </View>
      )}
    </View>
  );
}
