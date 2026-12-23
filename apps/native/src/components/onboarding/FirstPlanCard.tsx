import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { IconCheck } from '@tabler/icons-react-native';
import {
  FIRST_PLAN_STARTERS,
  firstPlanEndISO,
  STARTER_DEFAULT_TASKS,
  TIMES_OF_DAY,
  startFirstPlan,
  starterFor,
  starterTaskWhen,
  starterTasks,
  type FirstPlanStarter,
  type TimeOfDay,
} from '@planr/core/lib/firstPlan';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { formatDateShort } from '@planr/core/lib/dateUtils';
import { haptic } from '../../lib/haptics';
import Button from '../ui/Button';
import { ChoiceChip } from '../ui/FormChips';
import { Icon } from '../ui/Icon';
import Input from '../ui/Input';
import { Text } from '../ui/Text';
import Toggle from '../ui/Toggle';

/**
 * Native twin of components/onboarding/FirstPlanCard.tsx: the first thing a
 * new user sees. One question becomes a plan with work in it and one step for
 * today (@planr/core/lib/firstPlan). Keep the two in step.
 */
export default function FirstPlanCard({
  onStart,
  onRun5k,
  onDismiss,
}: {
  onStart: (updater: (prev: Schedule) => Schedule) => void;
  /** "Run a 5K" asks its own questions and dates every run. */
  onRun5k: () => void;
  onDismiss: () => void;
}) {
  const [title, setTitle] = useState('');
  const [asked, setAsked] = useState(true);
  const [starter, setStarter] = useState<FirstPlanStarter | null>(null);
  const [firstStep, setFirstStep] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set(STARTER_DEFAULT_TASKS));
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('morning');
  const [everyDay, setEveryDay] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function choose(name: string, match: FirstPlanStarter | null) {
    haptic('light');
    setTitle(name);
    setStarter(match);
    setFirstStep(match?.firstStep ?? '');
    setPicked(new Set(STARTER_DEFAULT_TASKS));
    if (match) setTimeOfDay(match.timeOfDay);
    setEveryDay(false);
    setError(null);
    setAsked(false);
  }

  // Return carries its own text: `title` can be a keystroke behind it.
  function submitTitle(text: string) {
    const name = text.trim();
    if (!name) {
      setError('Type what you want to get done, or pick one below.');
      return;
    }
    choose(name, starterFor(name));
  }

  function submitPlan() {
    if (!firstStep.trim()) {
      setError('Write one small thing you can do today.');
      return;
    }
    haptic('medium');
    onStart(
      startFirstPlan({
        title,
        firstStep,
        starterId: starter?.id ?? null,
        taskIndexes: [...picked],
        timeOfDay,
        everyDay: !starter && everyDay,
      }),
    );
  }

  const heading = 'text-[23px] font-extrabold leading-[28px] tracking-[-0.02em] text-neutral-950 dark:text-white';
  const label = 'mb-2 text-[15px] font-semibold text-neutral-700 dark:text-neutral-300';

  return (
    <View testID="first-plan" className="rounded-2xl border border-emerald-600/15 bg-emerald-50/70 p-5 dark:border-emerald-400/15 dark:bg-emerald-400/[0.06]">
      {asked ? (
        <>
          <Text accessibilityRole="header" className={heading}>What do you want to get done?</Text>
          <Text className="mb-4 mt-1.5 text-[15px] font-medium text-neutral-600 dark:text-neutral-400">
            Name one thing. It becomes a plan, with something to do today.
          </Text>
          {/* Keyed apart: sharing one native field carries the goal's text into the step. */}
          <Input
            key="goal"
            accessibilityLabel="What you want to get done"
            placeholder="Get fit, learn Spanish"
            value={title}
            maxLength={80}
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={(e) => submitTitle(e.nativeEvent.text)}
            error={error}
            onChangeText={(text) => {
              setTitle(text);
              setError(null);
            }}
          />
          <Button onPress={() => submitTitle(title)} className="mt-2.5">Continue</Button>

          <Text className="mb-2 mt-5 text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">Or start with one of these</Text>
          <View className="flex-row flex-wrap gap-2">
            {FIRST_PLAN_STARTERS.map((s) => (
              <ChoiceChip key={s.id} active={false} label={s.label} onPress={() => choose(s.label, s)} />
            ))}
            <ChoiceChip
              active={false}
              label="Run a 5K"
              onPress={() => {
                haptic('light');
                onRun5k();
              }}
            />
          </View>
          <Button
            variant="ghost"
            size="md"
            onPress={() => {
              haptic('light');
              onDismiss();
            }}
            className="-ml-4 mt-3 min-h-[44px] self-start"
          >
            I'll do this later
          </Button>
        </>
      ) : (
        <>
          <Text accessibilityRole="header" className={`mb-4 ${heading}`}>{title}</Text>
          <Text className={label}>One small step for today</Text>
          <Input
            key="step"
            autoFocus={!starter}
            accessibilityLabel="One small step for today"
            placeholder="Something quick to start with"
            value={firstStep}
            maxLength={120}
            returnKeyType="done"
            error={error}
            onChangeText={(text) => {
              setFirstStep(text);
              setError(null);
            }}
          />

          {starter ? (
            <>
              <Text className={`mt-5 ${label}`}>Then, from tomorrow</Text>
              <View className="mb-3 flex-row flex-wrap gap-2">
                {TIMES_OF_DAY.map((t) => (
                  <ChoiceChip
                    key={t.id}
                    active={timeOfDay === t.id}
                    label={t.label}
                    onPress={() => {
                      haptic('light');
                      setTimeOfDay(t.id);
                    }}
                  />
                ))}
              </View>
              <View className="rounded-xl bg-white/90 px-4 dark:bg-white/[0.05]">
                {starterTasks(starter, timeOfDay).map((task, i) => {
                  const on = picked.has(i);
                  return (
                    <Pressable
                      key={task.title}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`${task.title}, ${starterTaskWhen(task)}`}
                      onPress={() => {
                        haptic('light');
                        setPicked((prev) => {
                          const next = new Set(prev);
                          if (!next.delete(i)) next.add(i);
                          return next;
                        });
                      }}
                      className={`min-h-[56px] flex-row items-center gap-3 py-2.5 active:opacity-70 ${i > 0 ? 'border-t border-neutral-200/80 dark:border-white/[0.07]' : ''}`}
                    >
                      <View
                        className={`h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                          on ? 'bg-[#00A63E] dark:bg-[#2FD46E]' : 'border-2 border-neutral-400 dark:border-neutral-500'
                        }`}
                      >
                        {on ? <Icon icon={IconCheck} size={16} strokeWidth={3} className="text-white dark:text-neutral-950" /> : null}
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text className="text-[16px] font-semibold text-neutral-950 dark:text-white">{task.title}</Text>
                        <Text className="text-[14px] tabular-nums text-neutral-600 dark:text-neutral-400">{starterTaskWhen(task)}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : (
            <View className="mt-3 min-h-[44px] flex-row items-center justify-between gap-3">
              <Text className="text-[16px] font-semibold text-neutral-800 dark:text-neutral-200">Do this every day</Text>
              <Toggle on={everyDay} onChange={setEveryDay} label="Do this every day" />
            </View>
          )}

          <Text className="mt-4 text-[14px] text-neutral-600 dark:text-neutral-400">
            {`Runs until ${formatDateShort(firstPlanEndISO(starter))}. You can change any of this later.`}
          </Text>
          <View className="mt-4 flex-row items-center gap-2">
            <Button onPress={submitPlan} className="flex-1">Start plan</Button>
            <Button
              variant="ghost"
              onPress={() => {
                haptic('light');
                setError(null);
                setAsked(true);
              }}
            >
              Back
            </Button>
          </View>
        </>
      )}
    </View>
  );
}
