import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';
import { useColorScheme } from 'nativewind';
import { IconArrowUp, IconRefresh, IconSquare, IconSquareCheckFilled } from '@tabler/icons-react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { addDaysToISO, formatDateShort, localISODate } from '@planr/core/lib/dateUtils';
import { analysisKindFor } from '@planr/core/lib/categoryAnalysis';
import type { StepDraft } from '@planr/core/lib/ai/onDeviceChecks';
import {
  applyAssistantBuild,
  buildGoalPrompt,
  buildMilestonePrompt,
  buildRevisionPrompt,
  buildTaskPlanPrompt,
  describeMilestones,
  describeTasks,
  describeTime,
  placeTasks,
  type GoalDraft,
  type MilestoneDraft,
  type PartOfDay,
  type SchedulePrefs,
  type TaskPlanDraft,
} from '@planr/core/lib/ai/assistantBuild';
import { uid } from '@planr/core/lib/id';
import {
  cancelAI,
  draftGoal,
  draftMilestones,
  draftTaskPlans,
  suggestSteps,
  useOnDeviceAI,
  type DraftFailure,
} from '../../lib/ai/onDeviceAI';
import { storage } from '../../storage/mmkv';
import { haptic } from '../../lib/haptics';
import { CARD } from '../ui/surfaces';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import Button from '../ui/Button';

/**
 * The Assistant tab: build a goal, its plan, milestones, weekly tasks and
 * their steps in a conversation with Apple's on-device model, one step at a
 * time. Each step is drafted by the model, checked (assistantBuild.ts), shown
 * as a card, and confirmed — "Looks good", "Try again", or a change typed in
 * your own words — before the next. The app, not the model, picks the days
 * and finds free times. Nothing is created until "Create plan".
 *
 * The conversation is kept on the phone, so leaving the tab doesn't lose it.
 */

type Stage = 'goal' | 'goalReview' | 'prefs' | 'milestones' | 'tasks' | 'steps' | 'review' | 'done';
type CardKind = 'goal' | 'prefs' | 'milestones' | 'tasks' | 'steps' | 'review';

interface Msg {
  id: string;
  from: 'you' | 'planr';
  text: string;
  card?: CardKind;
}

interface Convo {
  stage: Stage;
  messages: Msg[];
  request?: string;
  goal?: GoalDraft;
  prefs: SchedulePrefs;
  milestones?: MilestoneDraft[];
  tasks?: TaskPlanDraft[];
  /** Per task, per suggested step: keep it? */
  picked?: boolean[][];
  startISO: string;
  createdPlanId?: string;
}

const STORE_KEY = 'planr:assistant:v1';
const EXAMPLES = ['Run a half marathon by April', 'Read 12 books this year', 'Get conversational in Spanish'];

const OPENER: Msg = {
  id: 'hello',
  from: 'planr',
  text: "What do you want to work toward? Say it in your own words. I'll draft a goal, a plan and the weekly sessions with you, one step at a time.",
};

function fresh(): Convo {
  return { stage: 'goal', messages: [OPENER], prefs: { daysPerWeek: 3, partOfDay: 'morning' }, startISO: localISODate(new Date()) };
}

function load(): Convo {
  try {
    const raw = storage.getString(STORE_KEY);
    return raw ? (JSON.parse(raw) as Convo) : fresh();
  } catch {
    return fresh();
  }
}

const FAILURE: Record<DraftFailure, string> = {
  unavailable: "The on-device model isn't available right now. You can still build a plan by hand from the Plans tab.",
  declined: "The on-device model wouldn't draft that. Try putting it another way.",
  unusable: "I couldn't make a good draft from that. Try again, or say it a little differently.",
};

const PART_LABEL: Record<PartOfDay, string> = { morning: 'Mornings', midday: 'Midday', evening: 'Evenings' };

/** "4 days, evenings" typed instead of tapped. */
function readPrefs(text: string, prev: SchedulePrefs): SchedulePrefs {
  const n = text.match(/\b([1-7])\b/);
  const part: PartOfDay | null = /even|night|after work/i.test(text) ? 'evening' : /lunch|mid|noon|afternoon/i.test(text) ? 'midday' : /morn|early|before work/i.test(text) ? 'morning' : null;
  return { daysPerWeek: n ? Number(n[1]) : prev.daysPerWeek, partOfDay: part ?? prev.partOfDay };
}

function goalShown(g: GoalDraft): string {
  return `Goal: ${g.goalTitle}. Plan: ${g.planTitle}. ${g.summary}. ${g.weeks} weeks.`;
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Chip({ label, onPress, primary = false, disabled = false }: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => {
        haptic('light');
        onPress();
      }}
      className={`min-h-[44px] items-center justify-center rounded-full px-4 ${
        primary ? 'bg-neutral-950 active:opacity-80 dark:bg-white' : 'border border-neutral-300 active:bg-neutral-100 dark:border-white/[0.14] dark:active:bg-white/[0.06]'
      } ${disabled ? 'opacity-40' : ''}`}
    >
      <Text className={`text-[14px] font-semibold ${primary ? 'text-white dark:text-neutral-950' : 'text-neutral-800 dark:text-neutral-100'}`}>{label}</Text>
    </Pressable>
  );
}

function Toggle({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={() => {
        haptic('light');
        onPress();
      }}
      className={`min-h-[44px] min-w-[44px] items-center justify-center rounded-xl px-3 ${
        selected ? 'bg-neutral-950 dark:bg-white' : 'bg-neutral-100 dark:bg-white/[0.06]'
      }`}
    >
      <Text className={`text-[14px] font-semibold ${selected ? 'text-white dark:text-neutral-950' : 'text-neutral-700 dark:text-neutral-200'}`}>{label}</Text>
    </Pressable>
  );
}

function Row({ title, detail, last }: { title: string; detail?: string; last?: boolean }) {
  return (
    <View className={`py-2.5 ${last ? '' : 'border-b border-neutral-200/70 dark:border-white/[0.06]'}`}>
      <Text className="text-[14.5px] font-semibold text-neutral-950 dark:text-white">{title}</Text>
      {detail ? <Text className="mt-0.5 text-[12.5px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">{detail}</Text> : null}
    </View>
  );
}

function stepDetail(s: StepDraft): string {
  return [s.sets && s.reps ? `${s.sets} × ${s.reps}` : null, s.weight ? `${s.weight} kg` : null, s.minutes ? `${s.minutes} min` : null].filter(Boolean).join(' · ');
}

// ── The view ─────────────────────────────────────────────────────────────────

export default function AssistantView({
  schedule,
  setSchedule,
  onOpenPlan,
}: {
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  onOpenPlan: (planId: string) => void;
}) {
  const ai = useOnDeviceAI();
  const { colorScheme } = useColorScheme();
  const [c, setC] = useState<Convo>(load);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const live = useRef(true);

  useEffect(() => {
    storage.set(STORE_KEY, JSON.stringify(c));
  }, [c]);
  useEffect(
    () => () => {
      live.current = false;
      cancelAI();
    },
    [],
  );

  const categories = useMemo(() => schedule.categories.map((x) => ({ id: x.id, title: x.title })), [schedule.categories]);
  const planCategory = c.goal?.categoryId ? schedule.categories.find((x) => x.id === c.goal!.categoryId) : undefined;

  const say = useCallback((patch: Partial<Convo>, ...msgs: Omit<Msg, 'id'>[]) => {
    setC((prev) => ({ ...prev, ...patch, messages: [...prev.messages, ...msgs.map((m) => ({ ...m, id: uid() }))] }));
  }, []);

  /** Runs one model draft with the thinking line showing; false if the screen went away. */
  async function think<T>(run: () => Promise<T>): Promise<T | null> {
    setThinking(true);
    const out = await run();
    if (!live.current) return null;
    setThinking(false);
    return out;
  }

  // ── Steps of the conversation ──

  async function askGoal(request: string, change?: string) {
    const base = buildGoalPrompt(request, { todayISO: localISODate(new Date()), categories });
    const prompt = change && c.goal ? buildRevisionPrompt(base, goalShown(c.goal), change) : base;
    const r = await think(() => draftGoal(prompt, categories.map((x) => x.id)));
    if (!r) return;
    if (!r.ok) return say({}, { from: 'planr', text: FAILURE[r.why] });
    say({ stage: 'goalReview', goal: r.value, request }, { from: 'planr', text: change ? 'Changed it:' : "Here's how I'd frame it:", card: 'goal' });
  }

  async function askMilestones(change?: string) {
    if (!c.goal) return;
    const base = buildMilestonePrompt(c.goal);
    const prompt = change && c.milestones ? buildRevisionPrompt(base, describeMilestones(c.milestones), change) : base;
    const r = await think(() => draftMilestones(prompt, c.goal!.weeks));
    if (!r) return;
    if (!r.ok) return say({}, { from: 'planr', text: FAILURE[r.why] });
    say({ stage: 'milestones', milestones: r.value }, { from: 'planr', text: change ? 'Updated the milestones:' : 'Checkpoints along the way:', card: 'milestones' });
  }

  async function askTasks(change?: string) {
    if (!c.goal || !c.milestones) return;
    const base = buildTaskPlanPrompt(c.goal, c.milestones, c.prefs);
    const prompt = change && c.tasks ? buildRevisionPrompt(base, describeTasks(c.tasks), change) : base;
    const r = await think(() => draftTaskPlans(prompt, c.prefs));
    if (!r) return;
    if (!r.ok) return say({}, { from: 'planr', text: FAILURE[r.why] });
    const placed = placeTasks(schedule, r.value, c.prefs, c.startISO);
    say(
      { stage: 'tasks', tasks: placed },
      { from: 'planr', text: change ? 'Updated the week:' : `Your week. I fitted these into free time in your ${c.prefs.partOfDay === 'midday' ? 'middays' : `${c.prefs.partOfDay}s`}:`, card: 'tasks' },
    );
  }

  async function askSteps() {
    if (!c.tasks) return;
    const kind = planCategory ? analysisKindFor(planCategory) : c.goal?.icon === 'barbell' ? 'strength' : c.goal?.icon === 'run' ? 'cardio' : 'general';
    setThinking(true);
    const tasks: TaskPlanDraft[] = [];
    for (const t of c.tasks) {
      const steps = await suggestSteps({ title: t.title, categoryTitle: planCategory?.title, kind, durationMinutes: t.minutes });
      if (!live.current) return;
      tasks.push({ ...t, steps });
    }
    setThinking(false);
    const any = tasks.some((t) => t.steps?.length);
    if (!any) {
      return say({ stage: 'review', tasks }, { from: 'planr', text: "I couldn't draft steps for these, so they'll start as plain sessions. You can add steps any time." }, { from: 'planr', text: 'Ready to create:', card: 'review' });
    }
    say({ stage: 'steps', tasks, picked: tasks.map((t) => (t.steps ?? []).map(() => true)) }, { from: 'planr', text: 'Steps for each session. Untick any you don’t want:', card: 'steps' });
  }

  function create() {
    if (!c.goal || !c.milestones || !c.tasks) return;
    const tasks = c.tasks.map((t, i) => ({ ...t, steps: (t.steps ?? []).filter((_, j) => c.picked?.[i]?.[j] ?? true) }));
    const build = { goal: c.goal, prefs: c.prefs, milestones: c.milestones, tasks, startISO: c.startISO };
    let planId: string | undefined;
    setSchedule((prev) => {
      const next = applyAssistantBuild(build)(prev);
      planId = next.plans[next.plans.length - 1]?.id;
      return next;
    });
    haptic('medium');
    const first = tasks.find((t) => t.days?.length);
    say(
      { stage: 'done', createdPlanId: planId },
      { from: 'planr', text: `Created “${c.goal.planTitle}”${first ? `. First up: ${first.title}, ${describeTime(first)}` : ''}.` },
    );
  }

  function startOver() {
    cancelAI();
    setThinking(false);
    setInput('');
    setC(fresh());
  }

  // ── What the user sends ──

  function send(textIn?: string) {
    const text = (textIn ?? input).trim();
    if (!text || thinking) return;
    setInput('');
    say({}, { from: 'you', text });
    switch (c.stage) {
      case 'goal':
        void askGoal(text);
        break;
      case 'goalReview':
        void askGoal(c.request ?? text, text);
        break;
      case 'prefs': {
        const prefs = readPrefs(text, c.prefs);
        say({ prefs }, { from: 'planr', text: `${prefs.daysPerWeek} days a week, ${PART_LABEL[prefs.partOfDay].toLowerCase()}. Tap Continue when that's right.`, card: 'prefs' });
        break;
      }
      case 'milestones':
        void askMilestones(text);
        break;
      case 'tasks':
        void askTasks(text);
        break;
      default:
        say({}, { from: 'planr', text: c.stage === 'done' ? 'Start over to build another plan.' : 'Use the buttons above to carry on, or start over.' });
    }
  }

  function reply(label: string, action: () => void) {
    say({}, { from: 'you', text: label });
    action();
  }

  // ── Cards ──

  const latestCardIndex = (kind: CardKind) => {
    for (let i = c.messages.length - 1; i >= 0; i--) if (c.messages[i].card === kind) return i;
    return -1;
  };

  function card(kind: CardKind, index: number) {
    const current = index === latestCardIndex(kind);
    if (kind === 'goal' && c.goal) {
      const g = c.goal;
      const until = formatDateShort(addDaysToISO(c.startISO, g.weeks * 7));
      const cat = g.categoryId ? schedule.categories.find((x) => x.id === g.categoryId)?.title : null;
      return (
        <View className={`${CARD} px-4 py-2`}>
          <Row title={g.goalTitle} detail={`Goal · by ${until}`} />
          <Row title={g.planTitle} detail={[`Plan · ${g.weeks} weeks`, cat].filter(Boolean).join(' · ')} />
          {g.summary ? <Text className="py-2.5 text-[13.5px] font-medium leading-snug text-neutral-600 dark:text-neutral-300">{g.summary}</Text> : null}
        </View>
      );
    }
    if (kind === 'prefs') {
      return (
        <View className={`${CARD} gap-3 p-4`}>
          <Text className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">Days a week</Text>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
            {[2, 3, 4, 5, 6].map((n) => (
              <Toggle key={n} label={String(n)} selected={c.prefs.daysPerWeek === n} onPress={() => current && setC((p) => ({ ...p, prefs: { ...p.prefs, daysPerWeek: n } }))} />
            ))}
          </View>
          <Text className="text-[13px] font-semibold text-neutral-500 dark:text-neutral-400">When</Text>
          <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2">
            {(['morning', 'midday', 'evening'] as PartOfDay[]).map((p) => (
              <Toggle key={p} label={PART_LABEL[p]} selected={c.prefs.partOfDay === p} onPress={() => current && setC((x) => ({ ...x, prefs: { ...x.prefs, partOfDay: p } }))} />
            ))}
          </View>
        </View>
      );
    }
    if (kind === 'milestones' && c.milestones) {
      return (
        <View className={`${CARD} px-4 py-1`}>
          {c.milestones.map((m, i) => (
            <Row key={m.title} title={m.title} detail={`Week ${m.week} · ${formatDateShort(addDaysToISO(c.startISO, m.week * 7 - 1))}`} last={i === c.milestones!.length - 1} />
          ))}
        </View>
      );
    }
    if (kind === 'tasks' && c.tasks) {
      return (
        <View className={`${CARD} px-4 py-1`}>
          {c.tasks.map((t, i) => (
            <Row key={t.title} title={t.title} detail={`${describeTime(t)} · ${t.minutes} min`} last={i === c.tasks!.length - 1} />
          ))}
        </View>
      );
    }
    if (kind === 'steps' && c.tasks) {
      return (
        <View className={`${CARD} gap-3 p-4`}>
          {c.tasks.map((t, i) =>
            t.steps?.length ? (
              <View key={t.title}>
                <Text className="mb-1 text-[14.5px] font-bold text-neutral-950 dark:text-white">{t.title}</Text>
                {t.steps.map((s, j) => {
                  const on = c.picked?.[i]?.[j] ?? true;
                  const detail = stepDetail(s);
                  return (
                    <Pressable
                      key={`${s.title}-${j}`}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on, disabled: !current }}
                      accessibilityLabel={detail ? `${s.title}, ${detail}` : s.title}
                      disabled={!current}
                      onPress={() =>
                        setC((p) => ({ ...p, picked: (p.picked ?? []).map((row, x) => (x === i ? row.map((v, y) => (y === j ? !v : v)) : row)) }))
                      }
                      className="min-h-[44px] flex-row items-center gap-3"
                    >
                      <Icon icon={on ? IconSquareCheckFilled : IconSquare} size={20} strokeWidth={2} className={on ? 'text-neutral-950 dark:text-white' : 'text-neutral-400 dark:text-neutral-500'} />
                      <Text className="min-w-0 flex-1 text-[14px] font-medium text-neutral-900 dark:text-neutral-100">{s.title}</Text>
                      {detail ? <Text className="text-[12.5px] font-semibold tabular-nums text-neutral-500 dark:text-neutral-400">{detail}</Text> : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null,
          )}
        </View>
      );
    }
    if (kind === 'review' && c.goal && c.milestones && c.tasks) {
      const steps = c.tasks.reduce((n, t, i) => n + (t.steps ?? []).filter((_, j) => c.picked?.[i]?.[j] ?? true).length, 0);
      return (
        <View className={`${CARD} px-4 py-1`}>
          <Row title={c.goal.goalTitle} detail="Goal" />
          <Row title={c.goal.planTitle} detail={`Plan · ${c.goal.weeks} weeks from ${formatDateShort(c.startISO)}`} />
          <Row title={`${c.milestones.length} milestones`} detail={c.milestones.map((m) => m.title).join(' · ')} />
          <Row title={`${c.tasks.length} weekly ${c.tasks.length === 1 ? 'session' : 'sessions'}`} detail={c.tasks.map((t) => `${t.title} (${describeTime(t)})`).join('\n')} last={steps === 0} />
          {steps > 0 ? <Row title={`${steps} steps`} detail="Added to their sessions" last /> : null}
        </View>
      );
    }
    return null;
  }

  // ── Replies for the step we're on ──

  function replies() {
    if (thinking) return null;
    switch (c.stage) {
      case 'goal':
        return c.messages.length === 1 ? EXAMPLES.map((e) => <Chip key={e} label={e} onPress={() => send(e)} />) : null;
      case 'goalReview':
        return (
          <>
            <Chip primary label="Looks good" onPress={() => reply('Looks good', () => say({ stage: 'prefs' }, { from: 'planr', text: 'How many days a week can you give it, and when suits you?', card: 'prefs' }))} />
            <Chip label="Try again" onPress={() => reply('Try again', () => void askGoal(c.request ?? '', 'Try a different framing.'))} />
          </>
        );
      case 'prefs':
        return <Chip primary label="Continue" onPress={() => reply(`${c.prefs.daysPerWeek} days, ${PART_LABEL[c.prefs.partOfDay].toLowerCase()}`, () => void askMilestones())} />;
      case 'milestones':
        return (
          <>
            <Chip primary label="Looks good" onPress={() => reply('Looks good', () => void askTasks())} />
            <Chip label="Try again" onPress={() => reply('Try again', () => void askMilestones('Suggest different milestones.'))} />
          </>
        );
      case 'tasks':
        return (
          <>
            <Chip primary label="Looks good" onPress={() => reply('Looks good', () => void askSteps())} />
            <Chip label="Try again" onPress={() => reply('Try again', () => void askTasks('Suggest different sessions.'))} />
          </>
        );
      case 'steps':
        return (
          <>
            <Chip primary label="Add these steps" onPress={() => reply('Add these steps', () => say({ stage: 'review' }, { from: 'planr', text: 'Ready to create:', card: 'review' }))} />
            <Chip
              label="Skip steps"
              onPress={() => reply('Skip steps', () => say({ stage: 'review', picked: (c.picked ?? []).map((row) => row.map(() => false)) }, { from: 'planr', text: 'Ready to create:', card: 'review' }))}
            />
          </>
        );
      case 'review':
        return (
          <>
            <Chip primary label="Create plan" onPress={() => reply('Create plan', create)} />
            <Chip label="Start over" onPress={startOver} />
          </>
        );
      case 'done':
        return (
          <>
            {c.createdPlanId ? <Chip primary label="Open plan" onPress={() => onOpenPlan(c.createdPlanId!)} /> : null}
            <Chip label="Build another" onPress={startOver} />
          </>
        );
    }
  }

  const typing = c.stage === 'goal' || c.stage === 'goalReview' || c.stage === 'prefs' || c.stage === 'milestones' || c.stage === 'tasks';
  const placeholder =
    c.stage === 'goal' ? 'What do you want to achieve?' : c.stage === 'prefs' ? 'e.g. 4 days, evenings' : 'Or say what to change…';

  return (
    <View className="gap-3 px-4" testID="assistant-view">
      {!ai.ready && ai.availability !== null ? (
        <View className={`${CARD} p-4`}>
          <Text className="text-[15px] font-bold text-neutral-950 dark:text-white">On-device AI is off</Text>
          <Text className="mt-1 text-[13px] font-medium leading-snug text-neutral-600 dark:text-neutral-400">
            {ai.enabled ? ai.message : 'Turn it on in Settings → Intelligence.'} You can still build plans by hand from the Plans tab.
          </Text>
        </View>
      ) : null}

      {c.messages.map((m, i) =>
        m.from === 'you' ? (
          <View key={m.id} className="max-w-[85%] self-end rounded-[20px] rounded-br-md bg-neutral-950 px-4 py-2.5 dark:bg-white">
            <Text className="text-[15px] font-medium text-white dark:text-neutral-950">{m.text}</Text>
          </View>
        ) : (
          <View key={m.id} className="gap-2">
            <Text className="pr-6 text-[15px] font-medium leading-relaxed text-neutral-800 dark:text-neutral-200">{m.text}</Text>
            {m.card ? card(m.card, i) : null}
          </View>
        ),
      )}

      {thinking ? (
        <View accessibilityLiveRegion="polite" className="flex-row items-center gap-2 py-1">
          <ActivityIndicator size="small" />
          <Text className="text-[14px] font-medium text-neutral-500 dark:text-neutral-400">Thinking on device…</Text>
        </View>
      ) : null}

      <View className="mt-1 flex-row flex-wrap gap-2">{replies()}</View>

      {typing && ai.ready ? (
        <View className="mt-1 flex-row items-end gap-2 rounded-[24px] border border-neutral-200 bg-white py-1.5 pl-4 pr-1.5 dark:border-white/[0.10] dark:bg-neutral-900">
          <TextInput
            testID="assistant-input"
            value={input}
            onChangeText={setInput}
            placeholder={placeholder}
            placeholderTextColor={colorScheme === 'dark' ? '#737373' : '#a3a3a3'}
            multiline
            editable={!thinking}
            accessibilityLabel={placeholder}
            onSubmitEditing={() => send()}
            blurOnSubmit
            returnKeyType="send"
            className="max-h-[120px] min-h-[36px] flex-1 py-2 text-[15px] text-neutral-950 dark:text-white"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send"
            disabled={!input.trim() || thinking}
            onPress={() => send()}
            className={`h-11 w-11 items-center justify-center rounded-full ${input.trim() && !thinking ? 'bg-neutral-950 dark:bg-white' : 'bg-neutral-200 dark:bg-white/[0.08]'}`}
          >
            <Icon icon={IconArrowUp} size={20} strokeWidth={2.4} className={input.trim() && !thinking ? 'text-white dark:text-neutral-950' : 'text-neutral-400'} />
          </Pressable>
        </View>
      ) : null}

      {c.messages.length > 1 && c.stage !== 'review' && c.stage !== 'done' ? (
        <View className="-ml-3 mt-1 self-start">
          <Button variant="ghost" size="sm" onPress={startOver} icon={<Icon icon={IconRefresh} size={14} strokeWidth={2} className="text-neutral-500 dark:text-neutral-400" />}>
            Start over
          </Button>
        </View>
      ) : null}
    </View>
  );
}
