import React, { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconChevronDown, IconEdit, IconSparkles } from '@tabler/icons-react-native';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { localISODate } from '@planr/core/lib/dateUtils';
import { listedPlans } from '@planr/core/lib/goalTarget';
import { standaloneRoutines } from '@planr/core/lib/planTasks';
import { analysisKindFor } from '@planr/core/lib/categoryAnalysis';
import { analyzeExecution } from '@planr/core/lib/intelligence/patterns';
import { applySuggestion, dismissInsight } from '@planr/core/lib/intelligence/suggestions';
import { isAppliable } from '@planr/core/lib/intelligence/types';
import { PROGRESS_SUMMARY_PROMPT, buildProgressFacts, buildSummaryUserMessage, templateSummary, validateSummary } from '@planr/core/lib/intelligence/progressFacts';
import type { StepDraft } from '@planr/core/lib/ai/onDeviceChecks';
import { applyAssistantBuild, applySteps, checkGoalDraft, checkMilestones, type GoalDraft, type MilestoneDraft, type SchedulePrefs } from '@planr/core/lib/ai/assistantBuild';
import { buildUp, checkMeasure, checkMilestoneTargets, checkPhaseSessions, describePhase, levelStated, measureFits, paceMilestones, placePhases, shortestWeeks, tallyStart, withStatedNumbers, type MeasureDraft, type PhaseDraft } from '@planr/core/lib/ai/assistantPhases';
import { ADJUST_INSTRUCTIONS, ROUTE_INSTRUCTIONS, applyAdjustments, applyCatchUp, catchUpMoves, checkChanges, checkIntent, describePlanTasks, planTasks, proposeAdjustments, routePrompt, todayFacts, TODAY_PROMPT, type CatchUpMove, type IntentKind, type TaskAdjustment } from '@planr/core/lib/ai/assistantIntents';
import { examplePhases } from '@planr/core/lib/ai/planExamples';
import { planGuideFor, renameCopiedSessions, shortestForGuide, worthCounting } from '@planr/core/lib/ai/planGuides';
import { ASSISTANT_INSTRUCTIONS, INTAKE_SCHEMA, changesSchema, checkIntake, scheduleQuestions, goalPrompt, goalSchema, intakePrompt, intentSchema, milestonesPrompt, milestonesSchema, phasesPrompt, phasesSchema, profileLine, revisionPrompt, type IntakeQuestion } from '@planr/core/lib/ai/assistantSchemas';
import { CRISIS_REPLY, concernAdvice, deadlineISO, deadlineWeeks, draftConcern, goalConcern, readGoalFacts, revisedWeeks, type Concern } from '@planr/core/lib/ai/assistantSafety';
import { actionProblem, applyAction, describeAction, doneLine, readRequest, reviseAction, sayDays, tasksOn, type AssistantAction, type Option, type Reading } from '@planr/core/lib/ai/assistantActions';
import { displayTime } from '@planr/core/lib/ai/assistantBuild';
import { bestPartOfDay, buildAssistantSnapshot, scheduleBrief, summarizeConvo } from '@planr/core/lib/ai/assistantContext';
import { uid } from '@planr/core/lib/id';
import { suggestSteps, useOnDeviceAI, type DraftFailure } from '../../lib/ai/onDeviceAI';
import { partialReply, partialTitles, useConversation, type AskFailure } from '../../lib/ai/assistantSession';
import { STAGE_HINT, cantDo, clarifier, cleanInput, exampleGoals, firstAnswer, isTooThin, routineMeant, routinesBeside, type CantDo } from '@planr/core/lib/ai/assistantTriage';
import type { ThinkingTopic } from '@planr/core/lib/ai/thinkingWords';
import { allowedNumbers, checkReply, greeting, line, type LineKey } from '@planr/core/lib/ai/assistantVoice';
import { noticesOnToday } from '@planr/core/lib/todaySuggestion';
import { noticePrompt, pickNotice, type Notice, type NoticeAction } from '@planr/core/lib/ai/assistantNotice';
import { asksForWeekPlan, draftWeek, weekIsFine } from '@planr/core/lib/weekDraft';
import { storage } from '../../storage/mmkv';
import { haptic } from '../../lib/haptics';
import { footerBottomPadding, footerLift, useKeyboardHeight } from '../../lib/keyboard';
import { CARD } from '../ui/surfaces';
import { Icon } from '../ui/Icon';
import { Text } from '../ui/Text';
import BottomSheet from '../ui/BottomSheet';
import IconButton from '../ui/IconButton';
import ChatInput from './ChatInput';
import AssistantAvatar, { AVATAR_GUTTER } from './AssistantAvatar';
import ThinkingLine, { PlanProgressCard, isPlanTopic } from './ThinkingLine';
import { RiseIn, TypedText } from './TypedText';
import { ActionCard, AdjustCard, CatchUpCard, PART_LABEL, PlanDraftCard, StepsCard, TodayCard } from './AssistantCards';

/**
 * The Assistant tab: a conversation with Apple's on-device model that knows
 * the person's schedule. It can
 *  - build a goal and plan: a few questions about them first, then the goal,
 *    milestones with targets, sessions that build up phase by phase, and
 *    steps; every step is a card that can be confirmed, redrafted, changed in
 *    words, or edited by hand;
 *  - say what's on today, move missed sessions into free time, change an
 *    existing plan, or say how things are going.
 * One model session remembers the whole conversation and starts out knowing
 * the person's free time, plans and track record. Every draft is checked in
 * @planr/core/lib/ai; the app places days and times; nothing changes until
 * the person confirms, and every change can be undone from the toast.
 */

type Stage =
  | 'start'
  | 'intake'
  | 'plan'
  | 'steps'
  | 'catchUp'
  | 'adjustPick'
  | 'adjustAsk'
  | 'adjustReview'
  | 'act';
type CardKind = 'plan' | 'steps' | 'today' | 'catchUp' | 'adjust' | 'action' | 'day';

interface Msg {
  id: string;
  from: 'you' | 'planr';
  text: string;
  card?: CardKind;
  /** Written on the simulator from sample answers. */
  sample?: boolean;
  /** Goals to suggest as chips, when what they typed wasn't clear. */
  examples?: string[];
  /** A failed turn that can be tried again. */
  retry?: boolean;
  /** Where to do what the Assistant can't. */
  action?: NoticeAction;
  /** A task to open and edit by hand. */
  edit?: { taskId: string; dateISO: string };
  /** Choices to tap, when more than one thing fits. */
  options?: Option[];
  /** Offered when it wasn't clear: add what they typed as a task. */
  asTask?: AssistantAction;
  /** The day a list of tasks is for. */
  dayISO?: string;
  /** Something the Assistant noticed on its own, with what it offers to do. */
  notice?: { id: string; insightId?: string; action?: NoticeAction };
}

interface Convo {
  stage: Stage;
  messages: Msg[];
  request?: string;
  intake?: IntakeQuestion[];
  intakeIndex?: number;
  profile: string[];
  goal?: GoalDraft;
  measure?: MeasureDraft;
  prefs: SchedulePrefs;
  milestones?: MilestoneDraft[];
  phases?: PhaseDraft[];
  stepsByTitle?: Record<string, StepDraft[]>;
  picked?: Record<string, boolean[]>;
  todayTaskIds?: string[];
  moves?: CatchUpMove[];
  movesPicked?: boolean[];
  adjustPlanId?: string;
  /** The one change on the card, waiting for a tap. */
  act?: AssistantAction;
  adjustments?: TaskAdjustment[];
  startISO: string;
  createdPlanId?: string;
  /** Unclear messages in a row, so the nudge gets shorter instead of repeating. */
  unclearCount?: number;
  /** A plan draft set aside while they asked something else. */
  parked?: Partial<Convo>;
}

const STORE_KEY = 'planr:assistant:v2';
/** Which observations were shown today, so the Assistant doesn't repeat itself. */
const NOTICE_KEY = 'planr:assistant:notices';

interface NoticeLog {
  date: string;
  seen: string[];
  /** The day the model last reworded one, so that's at most one call a day. */
  worded?: string;
}

function noticeLog(today: string): NoticeLog {
  try {
    const raw = storage.getString(NOTICE_KEY);
    const log = raw ? (JSON.parse(raw) as NoticeLog) : null;
    return log && log.date === today ? log : { date: today, seen: [], worded: log?.worded };
  } catch {
    return { date: today, seen: [] };
  }
}
const OPENER = 'What can I help with? Add or move something, tell me what you got done, or describe a goal.';

function fresh(): Convo {
  return {
    stage: 'start',
    messages: [{ id: 'hello', from: 'planr', text: OPENER }],
    profile: [],
    prefs: { daysPerWeek: 3, partOfDay: 'morning' },
    startISO: localISODate(new Date()),
  };
}

function load(): Convo {
  try {
    storage.delete('planr:assistant:v1');
    const raw = storage.getString(STORE_KEY);
    if (!raw) return fresh();
    const saved = { ...fresh(), ...(JSON.parse(raw) as Convo) };
    // A draft from the older step-by-step flow can't be carried on: start clean.
    return ['goal', 'prefs', 'milestones', 'phases', 'review'].includes(saved.stage) || (saved.parked?.stage && !['intake', 'plan'].includes(saved.parked.stage)) ? fresh() : saved;
  } catch {
    return fresh();
  }
}

const FAILURE: Record<AskFailure, string> = {
  stopped: 'Stopped. Tap Try that again to pick it back up.',
  timeout: 'That took too long. Try again, or say it a little differently.',
  unavailable: "The on-device model isn't available right now. You can still do this by hand from the Plans tab.",
  declined: "The on-device model wouldn't draft that. Try putting it another way.",
  unusable: "I couldn't make a good draft from that. Try again, or say it a little differently.",
};

const STAGE_NAME: Partial<Record<Stage, string>> = {
  intake: 'questions about them',
  plan: 'the plan draft: goal, milestones and weekly sessions',
  steps: 'steps for each session',
};

const START_CHIPS: { label: string; kind: IntentKind }[] = [
  { label: 'Plan something new', kind: 'newPlan' },
  { label: "What's on today?", kind: 'today' },
  { label: 'I fell behind', kind: 'catchUp' },
  { label: 'Change a plan', kind: 'adjustPlan' },
  { label: 'How am I doing?', kind: 'progress' },
];

function goalShown(g: GoalDraft, m?: MeasureDraft): string {
  return `Goal: ${g.goalTitle}. Plan: ${g.planTitle}. ${g.summary}. ${g.weeks} weeks.${m ? ` Measure: ${m.label} ${m.start} to ${m.goal} ${m.unit}.` : ''}`;
}

function readPrefs(text: string, prev: SchedulePrefs): SchedulePrefs {
  const n = text.match(/\b([1-7])\b/);
  const part = /even|night|after work/i.test(text) ? 'evening' : /lunch|mid|noon|afternoon/i.test(text) ? 'midday' : /morn|early|before work/i.test(text) ? 'morning' : null;
  return { daysPerWeek: n ? Number(n[1]) : prev.daysPerWeek, partOfDay: part ?? prev.partOfDay };
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Chip({ label, onPress, primary = false, destructive = false }: { label: string; onPress: () => void; primary?: boolean; destructive?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        haptic('light');
        onPress();
      }}
      className={`min-h-[44px] items-center justify-center rounded-full px-4 ${
        destructive ? 'bg-[#E11D48] active:bg-[#BE123C]' : primary ? 'bg-neutral-950 active:opacity-80 dark:bg-white' : 'border border-neutral-300 active:bg-neutral-100 dark:border-white/[0.14] dark:active:bg-white/[0.06]'
      }`}
    >
      <Text className={`text-[15px] font-semibold ${destructive ? 'text-white' : primary ? 'text-white dark:text-neutral-950' : 'text-neutral-800 dark:text-neutral-100'}`}>{label}</Text>
    </Pressable>
  );
}

/**
 * One Assistant message: the sparkle beside the first in a run, text that
 * types itself in when it's new, and its card rising in once the text is out.
 */
function AssistantMessage({
  msg,
  first,
  animate,
  onDone,
  onGrow,
  bodyClass,
  children,
}: {
  msg: Msg;
  first: boolean;
  animate: boolean;
  onDone: () => void;
  onGrow?: () => void;
  bodyClass: string;
  children?: React.ReactNode;
}) {
  const typeMs = Math.min(1200, msg.text.split(' ').length * 38);
  return (
    <View className="gap-2">
      <View className="flex-row">
        <View style={{ width: AVATAR_GUTTER, paddingTop: 1 }}>{first ? <AssistantAvatar /> : null}</View>
        <View className="flex-1 pr-4">
          <TypedText text={msg.text} animate={animate} className={bodyClass} onDone={onDone} onGrow={onGrow} />
        </View>
      </View>
      {children ? (
        <RiseIn animate={animate} delay={typeMs}>
          {children}
        </RiseIn>
      ) : null}
      {msg.sample ? (
        <Text style={{ paddingLeft: AVATAR_GUTTER }} className="text-[13px] font-semibold text-amber-700 dark:text-amber-400">
          Sample answer: the model doesn't run on the simulator.
        </Text>
      ) : null}
    </View>
  );
}

// ── The view ─────────────────────────────────────────────────────────────────

export default function AssistantView({
  open,
  onClose,
  schedule,
  setSchedule,
  onOpenPlan,
  onEditTask,
  onEditNew,
  onPlanWeek,
  onNavigate,
  onToast,
  toast,
}: {
  /** The Assistant's window is up. It stays mounted while closed, so nothing is lost. */
  open: boolean;
  onClose: () => void;
  schedule: Schedule;
  setSchedule: (updater: (prev: Schedule) => Schedule) => void;
  onOpenPlan: (planId: string) => void;
  /** Open a task in the normal form. */
  onEditTask: (taskId: string, dateISO: string, move?: Extract<AssistantAction, { kind: 'move' }>) => void;
  /** Open the normal form for a new task, filled in. */
  onEditNew: (action: Extract<AssistantAction, { kind: 'add' }>) => void;
  /** Open the drafted week. */
  onPlanWeek: () => void;
  onNavigate: (tab: number) => void;
  onToast: (t: { message: string; actionLabel?: string; onAction?: () => void }) => void;
  /** The app's toast (with Undo), drawn inside the window while it's open. */
  toast?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight();
  // One line until measured; it grows as the message wraps.
  const [composerHeight, setComposerHeight] = useState(60);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const onScrollToEnd = useCallback(() => scrollRef.current?.scrollToEnd({ animated: true }), []);
  // A remembered chat opens at its end, and stays there while the sheet settles.
  const touched = useRef(false);
  useEffect(() => {
    if (open) touched.current = false;
  }, [open]);
  const onOpenScroll = () => {
    if (!touched.current) scrollRef.current?.scrollToEnd({ animated: false });
  };
  const ai = useOnDeviceAI();
  const [c, setC] = useState<Convo>(load);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<ThinkingTopic | null>(null);
  // Assistant messages written this session: these type themselves in.
  const animIds = useRef(new Set<string>());
  const resumed = useRef(c.messages.length > 1);
  const cRef = useRef(c);
  cRef.current = c;
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;

  const convo = useConversation({
    instructions: ASSISTANT_INSTRUCTIONS,
    schedule: () => scheduleBrief(buildAssistantSnapshot(scheduleRef.current)),
    summary: () => {
      const s = cRef.current;
      return summarizeConvo({
        request: s.request,
        profile: s.profile,
        goal: s.goal,
        prefs: s.prefs,
        milestones: s.milestones,
        stage: STAGE_NAME[s.stage] ?? 'a new request',
      });
    },
  });

  useEffect(() => {
    storage.set(STORE_KEY, JSON.stringify(c));
  }, [c]);

  // Follow the conversation: new messages, the thinking line and streamed text.
  const streamLen = convo.streaming?.length ?? 0;
  useEffect(() => {
    const t = setTimeout(() => onScrollToEnd?.(), 60);
    return () => clearTimeout(t);
  }, [c.messages.length, busy, Math.floor(streamLen / 40), onScrollToEnd]);

  const categories = useMemo(() => schedule.categories.map((x) => ({ id: x.id, title: x.title })), [schedule.categories]);
  const suggestedPart = useMemo(() => bestPartOfDay(schedule), [schedule]);
  const todayISO = localISODate(new Date());

  const say = (patch: Partial<Convo>, ...msgs: Omit<Msg, 'id'>[]) => {
    const added = msgs.map((m) => ({ ...m, id: uid() }));
    for (const m of added) if (m.from === 'planr') animIds.current.add(m.id);
    setC((prev) => {
      const next = { ...prev, ...patch, messages: [...prev.messages, ...added] };
      cRef.current = next;
      return next;
    });
  };

  /** Show a failure; the ones worth retrying get a Try again chip. */
  const fail = (patch: Partial<Convo>, why: AskFailure) =>
    say(patch, { from: 'planr', text: FAILURE[why], retry: why === 'timeout' || why === 'unusable' || why === 'stopped' });

  // What to repeat when they tap Try again after a failed turn (not persisted).
  const retryRef = useRef<(() => void) | null>(null);
  // Text the model already judged unclear: don't ask it again.
  const unclearTexts = useRef(new Set<string>());

  // A plan converted to a routine is neither offered nor named to the model.
  const plans = listedPlans(schedule.plans);
  const routines = useMemo(() => standaloneRoutines(schedule, todayISO), [schedule, todayISO]);
  const examples = useMemo(
    () => exampleGoals(schedule.categories.map((x) => x.title), plans.map((p) => p.title)),
    [schedule.categories, plans],
  );

  /** Not understood: ask what they want to work toward, with goals to tap. No model call. */
  function clarify(kind: 'noise' | 'smalltalk' | 'vague' | 'unknown', text?: string) {
    const times = cRef.current.unclearCount ?? 0;
    // It may just be something to do: offer it as a task.
    const task = text && text.split(' ').length > 1 ? readRequest(`add a task ${text}`, scheduleRef.current) : null;
    say({ stage: 'start', unclearCount: times + 1 }, { from: 'planr', text: clarifier(kind, times), examples, asTask: task?.kind === 'action' ? task.action : undefined });
  }

  const BUILD_STAGES: Stage[] = ['intake', 'plan'];
  const CARD_OF: Partial<Record<Stage, CardKind>> = { plan: 'plan', steps: 'steps' };

  /** Set the plan draft aside to answer something else; "Back to your plan draft" restores it. */
  function park() {
    const s = cRef.current;
    if (!BUILD_STAGES.includes(s.stage)) return;
    const { messages: _m, parked: _p, unclearCount: _u, ...draft } = s;
    say({ parked: draft });
  }

  function unpark() {
    const d = cRef.current.parked;
    if (!d?.stage) return;
    const q = d.stage === 'intake' ? d.intake?.[d.intakeIndex ?? 0] : undefined;
    say({ ...d, parked: undefined }, { from: 'planr', text: q ? `Back to it. ${q.question}` : pick('backToDraft'), card: CARD_OF[d.stage] });
  }

  /** Someone in distress: point them to people who can help. Never goes to the model; a draft is kept for later. */
  function crisis() {
    park();
    say({ stage: 'start', unclearCount: 0 }, { from: 'planr', text: CRISIS_REPLY });
  }

  /** Something the Assistant can't do: say so, with a button to where it can be done. */
  function cant({ what, planId, routineId }: { what: CantDo; planId?: string; routineId?: string }) {
    const plan = planId ? plans.find((p) => p.id === planId) : undefined;
    const routine = routineId ? routines.find((r) => r.id === routineId) : undefined;
    const action: NoticeAction | undefined =
      what === 'stopPlan' && plan ? { kind: 'checkIn', label: 'Open plan', planId: plan.id } : what === 'routine' ? { kind: 'routine', label: 'Open Routine' } : what === 'otherDay' || what === 'addTask' || what === 'done' ? { kind: 'today', label: 'Open Today' } : undefined;
    say({ stage: 'start', unclearCount: 0 }, { from: 'planr', text: cantDo(what, plan?.title ?? routine?.title), action, examples: what === 'question' ? examples : undefined });
  }

  /** Why a change isn't safe, when there is a draft to keep. */
  const keptDraft = (concern: Concern) => `${concern.why} I kept the plan as it was.`;

  /** The names on the card being worked on, or in the plan being changed: a word from these means the card. */
  const onTheCard = (s: Convo): (string | undefined)[] => [
    s.goal?.goalTitle,
    s.goal?.planTitle,
    ...(s.milestones ?? []).map((m) => m.title),
    ...(s.phases ?? []).flatMap((p) => p.sessions.map((x) => x.title)),
    ...(s.adjustPlanId ? [plans.find((p) => p.id === s.adjustPlanId)?.title, ...planTasks(schedule, s.adjustPlanId, todayISO).map((x) => x.title)] : []),
  ];

  /** A goal that isn't safe as asked: say why and offer safer ones to tap. */
  const warn = (patch: Partial<Convo>, concern: Concern) => say(patch, { from: 'planr', text: concern.text, examples: concern.safer });

  /** One turn with the model, with the thinking line showing. */
  async function ask<T>(topic: ThinkingTopic, prompt: string, schema?: Parameters<typeof convo.ask>[1], temperature?: number) {
    setBusy(topic);
    const r = await convo.ask<T>(prompt, schema, { temperature, resume: resumed.current });
    resumed.current = false;
    // Something they sent may be under way by now; leave its line alone.
    setBusy((b) => (b === topic ? null : b));
    return r;
  }

  /** One of the app's own lines, in a wording that changes as the conversation goes on. */
  const pick = (key: LineKey) => line(key, cRef.current.messages.length);

  /**
   * The model's own words next to a card, if they pass the checks: short,
   * plain, and only numbers from the draft, what they said, or their schedule.
   */
  function voice(draft: unknown, fallback: string): string {
    const s = cRef.current;
    const said = checkReply((draft as { reply?: unknown } | null)?.reply, allowedNumbers(draft, s.request, s.profile, buildAssistantSnapshot(scheduleRef.current)));
    return said ?? fallback;
  }

  // ── Noticing things ──

  const noticing = useRef<Promise<unknown>>(Promise.resolve());
  /** Goes up whenever an observation being written no longer matters. */
  const noticeTurn = useRef(0);

  /** One observation from their schedule, said with no model call (or one short, checked rewording a day). */
  async function notice(replaceOpener: boolean) {
    const turn = ++noticeTurn.current;
    const log = noticeLog(todayISO);
    // Not what Today already suggests, or has had answered.
    const n = pickNotice(scheduleRef.current, new Date(), [...log.seen, ...noticesOnToday(scheduleRef.current)]);
    if (!n) return false;
    storage.set(NOTICE_KEY, JSON.stringify({ ...log, seen: [...log.seen, n.id] }));
    let text = n.text;
    if (ai.ready && log.worded !== todayISO) {
      storage.set(NOTICE_KEY, JSON.stringify({ ...log, seen: [...log.seen, n.id], worded: todayISO }));
      const r = await ask<string>('notice', noticePrompt(n), undefined, 0.4);
      if (turn !== noticeTurn.current) {
        // They had something to say first. Keep it for next time.
        storage.set(NOTICE_KEY, JSON.stringify({ ...log, worded: todayISO }));
        return false;
      }
      const checked = r.ok && !r.sample ? validateSummary(r.value, { lines: [n.fact, n.text], nextSteps: n.action ? [n.action.label] : [] }) : null;
      if (checked?.ok) text = checked.text;
    }
    const msg: Omit<Msg, 'id'> = { from: 'planr', text: `${greeting()} ${text}`, notice: { id: n.id, insightId: n.insight?.id, action: n.action } };
    if (replaceOpener) {
      setC((prev) => {
        const id = uid();
        animIds.current.add(id);
        const next = { ...prev, messages: [{ ...msg, id }] };
        cRef.current = next;
        return next;
      });
    } else say({}, msg);
    return true;
  }

  // The first time the window opens each day, with nothing in progress: say what's worth knowing.
  useEffect(() => {
    if (!open) return;
    const s = cRef.current;
    if (busy || s.stage !== 'start' || s.parked || noticeLog(todayISO).seen.length) return;
    noticing.current = notice(s.messages.length === 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The keyboard covers the end of the conversation: follow it up.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => onScrollToEnd());
    return () => sub.remove();
  }, [onScrollToEnd]);

  function actOnNotice(n: NonNullable<Msg['notice']>) {
    const a = n.action;
    if (!a) return;
    switch (a.kind) {
      case 'apply': {
        // Read it fresh: the schedule may have changed since it was said.
        const insight = analyzeExecution(scheduleRef.current).all.find((i) => i.id === n.insightId);
        if (!insight?.suggestion || !isAppliable(insight.suggestion)) return say({}, { from: 'planr', text: "That's already changed since I mentioned it." });
        undoable(a.label, (prev) => applySuggestion(prev, insight, todayISO));
        return say({ stage: 'start' }, { from: 'planr', text: `Done. ${insight.suggestion.changes[0] ?? ''}`.trim() });
      }
      case 'catchUp':
        return showCatchUp();
      case 'checkIn':
        return a.planId ? onOpenPlan(a.planId) : onNavigate(8);
      case 'today':
        return onNavigate(0);
      case 'routine':
        return onNavigate(2);
    }
  }

  function notNow(n: NonNullable<Msg['notice']>) {
    if (n.insightId) setSchedule((prev) => dismissInsight(prev, { id: n.insightId! }, todayISO));
    say({ stage: 'start' }, { from: 'planr', text: 'Sure. What do you want to work on?', examples });
  }

  // ── One change at a time ──

  /** Answer a request the rules could read: a card, a question, or a day read out. */
  function answer(r: Reading) {
    park();
    retryRef.current = null;
    switch (r.kind) {
      case 'action':
        return say({ stage: 'act', act: r.action, unclearCount: 0 }, { from: 'planr', text: pick('actReady'), card: 'action' });
      case 'ask':
        return say({ stage: 'start', act: undefined, unclearCount: 0 }, { from: 'planr', text: r.text, options: r.options });
      case 'days':
        return say({ stage: 'start', act: undefined, unclearCount: 0 }, { from: 'planr', text: sayDays(scheduleRef.current, r.dates), ...(r.dates.length === 1 ? { card: 'day' as const, dayISO: r.dates[0] } : {}) });
      case 'say':
        return say({ stage: 'start', act: undefined, unclearCount: 0 }, { from: 'planr', text: r.text, edit: r.edit });
    }
  }

  function choose(o: Option) {
    if (o.openPlanId) return onOpenPlan(o.openPlanId);
    if (o.next) return answer(o.next);
    if (o.action) return answer({ kind: 'action', action: o.action });
    if (o.text) return handle(o.text);
  }

  function doAction(a: AssistantAction) {
    const problem = actionProblem(a, scheduleRef.current);
    if (problem) return say({ stage: 'start', act: undefined }, { from: 'planr', text: problem });
    const text = doneLine(a);
    undoable(text.split('. ')[0].replace(/\.$/, ''), applyAction(a));
    say({ stage: 'start', act: undefined }, { from: 'planr', text });
  }

  function undoable(message: string, change: (prev: Schedule) => Schedule) {
    let before: Schedule | null = null;
    setSchedule((prev) => {
      before = prev;
      return change(prev);
    });
    haptic('medium');
    onToast({
      message,
      actionLabel: 'Undo',
      onAction: () => {
        if (before) {
          const restore = before;
          setSchedule(() => restore);
          say({ createdPlanId: undefined }, { from: 'planr', text: 'Undone. Everything is back as it was.' });
        }
      },
    });
  }

  /** "Plan my week": the drafted week opens, or they hear it's fine as it is. A plan being built stays on its card. */
  function planWeek() {
    const draft = draftWeek(scheduleRef.current);
    const card = CARD_OF[cRef.current.stage];
    if (!draft.changes.length) return say({ unclearCount: 0 }, { from: 'planr', text: weekIsFine(draft), card });
    say({ unclearCount: 0 }, { from: 'planr', text: `I've drafted ${draft.isNextWeek ? 'next week' : 'the rest of this week'}. Nothing changes until you use it.`, card });
    onPlanWeek();
  }

  // ── Routing ──

  async function route(text: string) {
    // Plain rules first: most messages never need the model to say what they are.
    const t = firstAnswer(text, { plans, routines });
    if (t.kind === 'crisis') return crisis();
    // Never safe, whatever the deadline: no need to ask the model what it is.
    if (t.kind === 'unsafe') return warn({ stage: 'start' }, t.concern);
    if (asksForWeekPlan(text)) return planWeek();
    // One change, or a question about a day: no model needed.
    const change = t.kind === 'smalltalk' ? null : readRequest(text, scheduleRef.current);
    if (change) return answer(change);
    if (t.kind === 'cant') return cant(t);
    if (t.kind === 'noise' || t.kind === 'smalltalk' || t.kind === 'vague') return clarify(t.kind);
    if (t.kind === 'intent') {
      say({ unclearCount: 0 });
      return begin(t.intent, text, t.planId);
    }
    if (t.kind === 'goal') {
      say({ unclearCount: 0 });
      return void askIntake(text);
    }
    // Without the model, the rules are all there is.
    if (!ai.ready) return clarify('unknown', text);
    const key = text.toLowerCase();
    if (unclearTexts.current.has(key)) return clarify('unknown', text);
    const planIds = plans.map((p) => p.id);
    // Only words aimed at a routine can be about one, whatever the model says.
    const meant = routineMeant(text, { plans, routines });
    setBusy('route');
    const r = await convo.askOnce<unknown>(ROUTE_INSTRUCTIONS, routePrompt(text, plans, meant ? routines : []), intentSchema(planIds, !!meant));
    setBusy(null);
    // Unreadable, failed or slow: ask what they want rather than guess a plan.
    const intent = r.ok ? checkIntent(r.value, planIds, !!meant) : { kind: 'unclear' as const };
    if (intent.kind === 'unclear' || (intent.kind === 'newPlan' && isTooThin(text))) {
      unclearTexts.current.add(key);
      return clarify('unknown', text);
    }
    if (intent.kind === 'routine') return cant({ what: 'routine', routineId: meant?.routineId });
    say({ unclearCount: 0 });
    begin(intent.kind, text, intent.kind === 'adjustPlan' ? intent.planId : undefined);
  }

  function begin(kind: IntentKind, text?: string, planId?: string) {
    switch (kind) {
      case 'newPlan':
        if (text) void askIntake(text);
        else say({ stage: 'start' }, { from: 'planr', text: 'What do you want to work toward? Say it in your own words, with a deadline if you have one, or pick one:', examples });
        return;
      case 'unclear':
        return clarify('unknown');
      case 'routine':
        return cant({ what: 'routine' });
      case 'today':
        return void showToday();
      case 'catchUp':
        return showCatchUp();
      case 'progress':
        return void showProgress();
      case 'adjustPlan': {
        const active = plans.filter((p) => planTasks(schedule, p.id, todayISO).length);
        if (planId && active.some((p) => p.id === planId)) return pickPlan(planId, text);
        if (!active.length) return say({ stage: 'start' }, { from: 'planr', text: "You don't have a plan with weekly sessions to change yet." });
        return say({ stage: 'adjustPick', request: text }, { from: 'planr', text: 'Which plan should change?' });
      }
    }
  }

  // ── New plan ──

  async function askIntake(request: string) {
    const by = deadlineISO(request, todayISO);
    if (by && by <= todayISO) return say({ stage: 'start' }, { from: 'planr', text: "That date has already passed. When do you want to get there? Say the goal again with a new date." });
    const concern = goalConcern(request, deadlineWeeks(request, todayISO));
    if (concern) return warn({ stage: 'start' }, concern);
    // What the message already says is never asked again; the app asks days and time itself.
    const facts = readGoalFacts(request, todayISO);
    const prefs: SchedulePrefs = { daysPerWeek: facts.daysPerWeek ?? 3, partOfDay: facts.partOfDay ?? suggestedPart ?? 'morning' };
    const own = scheduleQuestions(facts, suggestedPart);
    const room = 3 - own.length;
    const r = await ask<unknown>('intake', intakePrompt(request, facts, room), INTAKE_SCHEMA, 0.3);
    if (!r.ok && r.why !== 'unusable') return fail({ stage: 'start' }, r.why);
    const questions = [...(r.ok ? checkIntake(r.value, facts, room) : []), ...own];
    const base: Partial<Convo> = { parked: undefined, request, prefs, profile: [], goal: undefined, measure: undefined, milestones: undefined, phases: undefined, stepsByTitle: undefined, picked: undefined, createdPlanId: undefined, startISO: todayISO };
    if (!questions.length) {
      say(base);
      return void draftPlan(request, []);
    }
    const lead = 'A couple of questions so the plan fits you.';
    say({ ...base, stage: 'intake', intake: questions, intakeIndex: 0 }, { from: 'planr', text: `${r.ok ? voice(r.value, lead) : lead} ${questions[0].question}`, sample: r.ok && r.sample });
  }

  function answerIntake(answer: string | null) {
    const s = cRef.current;
    const q = s.intake?.[s.intakeIndex ?? 0];
    if (!q) return;
    if (answer !== null) {
      const t = firstAnswer(answer, { plans, routines });
      if (t.kind === 'crisis') {
        say({}, { from: 'you', text: answer });
        return crisis();
      }
      if (t.kind === 'unsafe') {
        say({}, { from: 'you', text: answer });
        park();
        return warn({ stage: 'start' }, t.concern);
      }
      if (t.kind === 'intent') {
        say({}, { from: 'you', text: answer });
        park();
        return begin(t.intent, answer, t.planId);
      }
      const noNumber = q.kind === 'number' && !/\d/.test(answer) && !/\b(none|no|never|zero|nothing)\b/i.test(answer);
      // "8" or "5k" look like noise on their own but are fine answers here.
      if (!q.key && (noNumber || (t.kind === 'noise' && !/\d/.test(answer)))) {
        const again = noNumber ? `A number, please${q.unit ? ` (in ${q.unit})` : ''}, or tap Skip.` : `I didn't catch that. ${q.question}`;
        return say({}, { from: 'you', text: answer }, { from: 'planr', text: again });
      }
    }
    // The app's own questions set the days and time; the rest tell the model about them.
    const prefs = answer && q.key ? readPrefs(answer, s.prefs) : s.prefs;
    const profile = answer && !q.key ? [...s.profile, profileLine(q, answer)] : s.profile;
    const next = (s.intakeIndex ?? 0) + 1;
    const nq = s.intake?.[next];
    say({ profile, prefs, intakeIndex: next }, { from: 'you', text: answer ?? 'Skip' }, ...(nq ? [{ from: 'planr' as const, text: nq.question }] : []));
    if (!nq) void draftPlan(s.request ?? '', profile);
  }

  /** The goal, its length and measure. Says what went wrong itself and returns null when there's nothing to show. */
  async function goalDraft(request: string, profile: string[], change?: string): Promise<{ goal: GoalDraft; measure?: MeasureDraft; text: string; sample?: boolean } | null> {
    const s = cRef.current;
    const shown = change && s.goal ? s.goal : undefined;
    const prompt = shown ? revisionPrompt(goalShown(shown, s.measure), change!) : goalPrompt(request, profile, todayISO, categories, planGuideFor(request, profile));
    const r = await ask<Record<string, unknown>>('goal', prompt, goalSchema(categories.map((x) => x.id)), 0.3);
    if (!r.ok) return fail({ stage: shown ? 'plan' : 'start' }, r.why), null;
    const goal = checkGoalDraft(r.value, { categoryIds: categories.map((x) => x.id) });
    if (!goal) return fail({ stage: shown ? 'plan' : 'start' }, 'unusable'), null;
    // Their own deadline beats the model's arithmetic; a change about something else keeps the length shown.
    const weeks = shown ? revisedWeeks(change!, shown.weeks, todayISO) : deadlineWeeks(request, todayISO);
    const drafted = goal.weeks;
    if (weeks) goal.weeks = Math.min(52, Math.max(2, weeks));
    const facts = readGoalFacts(request, todayISO);
    const checked = checkMeasure(r.value.measure);
    // A change brings its own numbers; the first request's would undo it.
    const figures = checked && measureFits(checked, facts.target) ? withStatedNumbers(tallyStart(checked, levelStated(facts.level, profile)), shown ? change! : request, profile) : undefined;
    // Dropped only after the safety check below has read it.
    const measure = figures && checked && (shown || worthCounting(planGuideFor(request, profile), checked, request)) ? figures : undefined;
    // The model's own guess can be far too short for the amount; a length they gave, or asked to change, stands.
    if (!shown && !weeks && !profile.some((p) => deadlineWeeks(p, todayISO))) goal.weeks = Math.max(goal.weeks, shortestWeeks(request, measure), shortestForGuide(planGuideFor(request, profile)));
    const concern = draftConcern({ request, change: shown ? change : undefined, title: goal.goalTitle, weeks: goal.weeks, figures });
    if (concern) {
      if (shown) return say({ stage: 'plan' }, { from: 'planr', text: keptDraft(concern), card: 'plan' }), null;
      // Never longer than they asked for. Only a length the model picked becomes the shortest safe one.
      if (weeks || !concern.minWeeks || concern.minWeeks > 52) return warn({ stage: 'start' }, concern), null;
      goal.weeks = concern.minWeeks;
    }
    // Its reply talks about the length it drafted, so it can't introduce a corrected one.
    const plain = shown ? pick('goalChanged') : pick('goalIntro');
    return { goal, measure, text: goal.weeks === drafted ? voice(r.value, plain) : plain, sample: r.sample };
  }

  async function milestonesDraft(goal: GoalDraft, measure: MeasureDraft | undefined, change?: string): Promise<MilestoneDraft[] | null> {
    const s = cRef.current;
    const prompt = change && s.milestones ? revisionPrompt(s.milestones.map((m) => `${m.title} (week ${m.week})`).join('; '), change) : milestonesPrompt(goal.weeks, measure, planGuideFor(s.request ?? '', s.profile));
    const r = await ask<{ milestones?: unknown[] }>('milestones', prompt, milestonesSchema(goal.weeks, !!measure));
    if (!r.ok) return fail({}, r.why), null;
    const raw = Array.isArray(r.value.milestones) ? r.value.milestones : [];
    let milestones = checkMilestones(raw, goal.weeks);
    if (!milestones.length) return fail({}, 'unusable'), null;
    if (measure) {
      const byTitle = new Map(raw.map((x) => [String((x as { title?: string }).title ?? '').trim().toLowerCase().replace(/[.。]+$/, ''), (x as { target?: number }).target]));
      const targets = milestones.map((m) => byTitle.get(m.title.toLowerCase()));
      if (change) {
        // Weeks they asked for themselves stay.
        const checked = checkMilestoneTargets(milestones, targets, measure, goal.weeks);
        milestones = milestones.map((m, i) => ({ ...m, target: checked[i] }));
      } else milestones = paceMilestones(milestones, targets, measure, goal.weeks);
    }
    return milestones;
  }

  async function phasesDraft(milestones: MilestoneDraft[], prefs: SchedulePrefs, change?: string): Promise<PhaseDraft[] | null> {
    const s = cRef.current;
    const prompt = change && s.phases ? revisionPrompt(s.phases.map((p, i) => `Phase ${i + 1}: ${describePhase(p)}`).join('\n'), change) : phasesPrompt(milestones, prefs.daysPerWeek, prefs.partOfDay, planGuideFor(s.request ?? '', s.profile));
    const r = await ask<{ phases?: unknown }>('phases', prompt, phasesSchema(milestones.length));
    const guide = planGuideFor(s.request ?? '', s.profile);
    // Nothing usable came back: the closest stored example has a week for every phase.
    const stored = () => (!change && guide?.example ? checkPhaseSessions(examplePhases(guide.example, milestones.length, prefs.daysPerWeek), milestones.length, prefs) : []);
    if (!r.ok && r.why !== 'unusable') return fail({}, r.why), null;
    let checked = r.ok ? checkPhaseSessions(r.value.phases, milestones.length, prefs) : [];
    if (!checked.length) checked = stored();
    if (!checked.length) return fail({}, 'unusable'), null;
    // Names and lengths they asked for themselves stay.
    const sized = change ? checked : buildUp(renameCopiedSessions(checked, milestones, guide), prefs.daysPerWeek, guide?.taper);
    return placePhases(scheduleRef.current, sized, milestones, prefs, todayISO);
  }

  /** Goal, milestones and weekly sessions, one after another, then one card to check. */
  async function draftPlan(request: string, profile: string[]) {
    retryRef.current = () => void draftPlan(request, profile);
    const g = await goalDraft(request, profile);
    if (!g) return;
    const milestones = await milestonesDraft(g.goal, g.measure);
    if (!milestones) return;
    const phases = await phasesDraft(milestones, cRef.current.prefs);
    if (!phases) return;
    say({ stage: 'plan', request, profile, goal: g.goal, measure: g.measure, milestones, phases, startISO: todayISO }, { from: 'planr', text: g.text, card: 'plan', sample: g.sample });
  }

  /**
   * A change typed at the plan card redrafts only what it's about: the days or
   * time, the weekly sessions, the milestones, or the goal (and what follows it).
   */
  async function reviseDraft(change: string) {
    const s = cRef.current;
    if (!s.goal || !s.milestones || !s.phases) return;
    retryRef.current = () => void reviseDraft(change);
    const t = change.toLowerCase();
    const show = (patch: Partial<Convo>, text: string) => say({ stage: 'plan', ...patch }, { from: 'planr', text, card: 'plan' });
    const prefs = readPrefs(change, s.prefs);
    const prefsChanged = prefs.daysPerWeek !== s.prefs.daysPerWeek || prefs.partOfDay !== s.prefs.partOfDay;
    if (prefsChanged && /\b(days?|mornings?|evenings?|nights?|midday|lunch|afternoons?|after work|before work|early|times? a week)\b/.test(t)) {
      say({ prefs });
      const phases = await phasesDraft(s.milestones, prefs);
      if (phases) show({ phases }, `${prefs.daysPerWeek} days a week, ${PART_LABEL[prefs.partOfDay].toLowerCase()}:`);
      return;
    }
    if (/\b(milestones?|checkpoints?)\b/.test(t)) {
      const milestones = await milestonesDraft(s.goal, s.measure, change);
      if (!milestones) return;
      const phases = await phasesDraft(milestones, s.prefs);
      if (phases) show({ milestones, phases }, pick('milestonesChanged'));
      return;
    }
    if (/\b(goal|target|aim|weeks?|months?|deadline|longer|shorter|sooner|later|title|name|call it|measure)\b/.test(t) || revisedWeeks(change, s.goal.weeks, todayISO) !== s.goal.weeks) {
      const g = await goalDraft(s.request ?? '', s.profile, change);
      if (!g) return;
      // Only a new length needs new milestones; otherwise they keep their place.
      say({ goal: g.goal, measure: g.measure });
      const milestones = g.goal.weeks === s.goal.weeks ? s.milestones : await milestonesDraft(g.goal, g.measure);
      if (!milestones) return;
      const phases = milestones === s.milestones ? s.phases : await phasesDraft(milestones, s.prefs);
      if (phases) show({ goal: g.goal, measure: g.measure, milestones, phases }, g.text);
      return;
    }
    const phases = await phasesDraft(s.milestones, s.prefs, change);
    if (phases) show({ phases }, pick('phasesChanged'));
  }

  /** The card is as they want it. It may have been edited by hand, so the goal is checked again first. */
  function create() {
    const s = cRef.current;
    if (!s.goal || !s.milestones || !s.phases) return;
    const concern = draftConcern({ request: s.request ?? '', change: '', title: s.goal.goalTitle, weeks: s.goal.weeks, figures: s.measure });
    if (concern) return say({ stage: 'plan' }, { from: 'planr', text: concernAdvice(concern), card: 'plan' });
    const phases = s.phases.map((p) => ({ sessions: p.sessions.map((x) => ({ ...x, steps: [] })) }));
    const build = { goal: s.goal, prefs: s.prefs, milestones: s.milestones, tasks: [], phases, measure: s.measure, startISO: s.startISO };
    let planId: string | undefined;
    undoable(`Created ${s.goal.planTitle}`, (prev) => {
      const next = applyAssistantBuild(build)(prev);
      planId = next.plans[next.plans.length - 1]?.id;
      return next;
    });
    const first = phases[0]?.sessions[0];
    say({ stage: 'start', createdPlanId: planId }, { from: 'planr', text: `Created “${s.goal.planTitle}”${first ? `. First up: ${first.title}` : ''}. Anything else?` });
  }

  /** After the plan exists: steps for its sessions, to tick and add. */
  async function draftSteps() {
    const s = cRef.current;
    if (!s.phases || !s.createdPlanId) return;
    const category = s.goal?.categoryId ? schedule.categories.find((x) => x.id === s.goal!.categoryId) : undefined;
    const kind = category ? analysisKindFor(category) : s.goal?.icon === 'barbell' ? 'strength' : s.goal?.icon === 'run' ? 'cardio' : 'general';
    const longest = new Map<string, number>();
    for (const p of s.phases) for (const x of p.sessions) longest.set(x.title, Math.max(longest.get(x.title) ?? 0, x.minutes));
    setBusy('steps');
    const stepsByTitle: Record<string, StepDraft[]> = {};
    for (const [title, minutes] of longest) stepsByTitle[title] = await suggestSteps({ title, categoryTitle: category?.title, kind, durationMinutes: minutes });
    setBusy(null);
    if (!Object.values(stepsByTitle).some((x) => x.length)) return say({}, { from: 'planr', text: "I couldn't draft steps for these. You can add them to any session from the plan." });
    const picked = Object.fromEntries(Object.entries(stepsByTitle).map(([t, st]) => [t, st.map(() => true)]));
    say({ stage: 'steps', stepsByTitle, picked }, { from: 'planr', text: 'Steps for each session. Untick any you don’t want:', card: 'steps' });
  }

  function addSteps() {
    const s = cRef.current;
    if (!s.createdPlanId || !s.stepsByTitle) return;
    const chosen = Object.fromEntries(Object.entries(s.stepsByTitle).map(([t, st]) => [t, st.filter((_, j) => s.picked?.[t]?.[j] ?? true)]));
    const n = Object.values(chosen).reduce((a, b) => a + b.length, 0);
    if (n) undoable(`Added ${n} steps`, applySteps(s.createdPlanId, chosen));
    say({ stage: 'start', stepsByTitle: undefined, picked: undefined }, { from: 'planr', text: n ? `Added ${n} steps to your sessions. Anything else?` : 'No steps added. Anything else?' });
  }

  // ── Beyond new plans ──

  async function showToday() {
    const facts = todayFacts(scheduleRef.current);
    const r = await ask<string>('today', `${TODAY_PROMPT}\nFacts:\n${facts.lines.map((l) => `- ${l}`).join('\n')}`, undefined, 0.3);
    // A canned simulator answer would misstate the real numbers: use the facts.
    const checked = r.ok && !r.sample ? validateSummary(r.value, facts) : null;
    const text = checked?.ok ? checked.text : `${facts.lines.join('. ')}.`;
    say({ stage: 'start', todayTaskIds: facts.tasks.map((t) => t.id) }, { from: 'planr', text, card: facts.tasks.length ? 'today' : undefined });
  }

  function showCatchUp() {
    const moves = catchUpMoves(scheduleRef.current);
    if (!moves.length) return say({ stage: 'start' }, { from: 'planr', text: 'Nothing missed in the last week that I can move. You’re caught up.' });
    const one = moves.length === 1;
    say(
      { stage: 'catchUp', moves, movesPicked: moves.map(() => true) },
      { from: 'planr', text: `You missed ${moves.length} ${one ? 'session' : 'sessions'} in the last week. Here’s free time to make ${one ? 'it' : 'them'} up:`, card: 'catchUp' },
    );
  }

  async function showProgress() {
    const report = analyzeExecution(scheduleRef.current);
    if (report.sampleSize === 0) return say({ stage: 'start' }, { from: 'planr', text: 'There isn’t enough history yet. Check back after a week of ticking things off.' });
    const facts = buildProgressFacts(report, scheduleRef.current);
    const r = await ask<string>('progress', `${PROGRESS_SUMMARY_PROMPT}\n\n${buildSummaryUserMessage(facts)}`, undefined, 0.3);
    const checked = r.ok && !r.sample ? validateSummary(r.value, facts) : null;
    say({ stage: 'start' }, { from: 'planr', text: checked?.ok ? checked.text : templateSummary(facts, report) });
  }

  function pickPlan(planId: string, change?: string) {
    const plan = schedule.plans.find((p) => p.id === planId);
    if (!plan) return;
    if (change && /\b(lighter|heavier|less|more|fewer|shorter|longer|move|evenings?|mornings?|midday|min|minutes|days?)\b/i.test(change)) {
      say({ adjustPlanId: planId, stage: 'adjustAsk' });
      return void draftAdjust(planId, change);
    }
    say({ stage: 'adjustAsk', adjustPlanId: planId }, { from: 'planr', text: `What should change in ${plan.title}? For example: lighter, fewer days, evenings instead.` });
  }

  async function draftAdjust(planId: string, change: string) {
    const tasks = planTasks(scheduleRef.current, planId, todayISO);
    const prompt = `${ADJUST_INSTRUCTIONS}\nThe plan's sessions:\n${describePlanTasks(tasks)}\nThey want: ${change}`;
    const r = await ask<{ changes?: unknown }>('adjust', prompt, changesSchema(tasks.map((t) => t.taskId)), 0.2);
    if (!r.ok) return fail({}, r.why);
    const changes = checkChanges(r.value.changes, tasks);
    if (!changes.length) return say({}, { from: 'planr', text: pick('nothingToChange') });
    const adjustments = proposeAdjustments(scheduleRef.current, tasks, changes, todayISO);
    say({ stage: 'adjustReview', adjustments }, { from: 'planr', text: voice(r.value, 'Here’s the change, with times that fit your week:'), card: 'adjust', sample: r.sample });
  }

  function startOver() {
    convo.reset();
    setBusy(null);
    setInput('');
    resumed.current = false;
    const next = fresh();
    cRef.current = next;
    setC(next);
    noticing.current = notice(true);
  }

  // ── What the user types ──

  function send(textIn?: string) {
    const text = cleanInput(textIn ?? input);
    if (!text || (busy && busy !== 'notice')) return;
    setInput('');
    const s = cRef.current;
    if (s.stage === 'intake') return answerIntake(text);
    say({}, { from: 'you', text });
    if (busy !== 'notice') return handle(text);
    // Only an observation was being written. Drop it: what they said comes first.
    noticeTurn.current++;
    convo.cancel();
    setBusy(null);
    void Promise.race([noticing.current, new Promise<void>((done) => setTimeout(() => done(), 1000))]).then(() => handle(text));
  }

  /** What they typed, after it's shown. Kept apart so Try again can repeat it. */
  function handle(text: string) {
    retryRef.current = () => handle(text);
    const s = cRef.current;
    if (s.stage !== 'start') {
      // On a card: chit-chat gets a hint (no model call); another request is answered, with the draft kept.
      const t = firstAnswer(text, { plans, routines: routinesBeside(routines, onTheCard(s)) });
      if (t.kind === 'crisis') return crisis();
      if (s.stage === 'act') {
        // "Make it 4 PM" changes the card; anything else is a new request.
        const revised = s.act ? reviseAction(s.act, text, scheduleRef.current) : null;
        if (revised) return answer({ kind: 'action', action: revised });
        say({ stage: 'start', act: undefined });
        return void route(text);
      }
      if (t.kind === 'unsafe') return say({}, { from: 'planr', text: keptDraft(t.concern), card: CARD_OF[s.stage] });
      if (asksForWeekPlan(text)) return planWeek();
      // Mid-draft, most sentences are about the draft. These can't be.
      const aside = /^(remind me|mark )/i.test(text) || (t.kind === 'cant' && (t.what === 'otherDay' || t.what === 'done'));
      const other = aside ? readRequest(text, scheduleRef.current) : null;
      if (other) return answer(other);
      if (t.kind === 'cant' && t.what === 'routine') return say({}, { from: 'planr', text: cantDo('routine', routines.find((r) => r.id === t.routineId)?.title), card: CARD_OF[s.stage] });
      if (t.kind === 'cant' && (t.what === 'otherDay' || t.what === 'question' || t.what === 'done')) return say({}, { from: 'planr', text: cantDo(t.what).replace(/ Tell me something.*$/, ''), card: CARD_OF[s.stage] });
      if (t.kind === 'noise' || t.kind === 'smalltalk' || t.kind === 'vague') return say({}, { from: 'planr', text: STAGE_HINT[s.stage] ?? clarifier(t.kind, 1) });
      const adjusting = s.stage === 'adjustAsk' || s.stage === 'adjustReview';
      if (t.kind === 'intent' && !(adjusting && t.intent === 'adjustPlan' && (!t.planId || t.planId === s.adjustPlanId))) {
        park();
        return begin(t.intent, text, t.planId);
      }
    }
    switch (s.stage) {
      case 'start':
        return void route(text);
      case 'plan':
        return void reviseDraft(text);
      case 'adjustAsk':
      case 'adjustReview':
        return s.adjustPlanId ? void draftAdjust(s.adjustPlanId, text) : undefined;
      default:
        return say({}, { from: 'planr', text: 'Use the buttons above to carry on, or start over.' });
    }
  }

  function reply(label: string, action: () => void) {
    say({}, { from: 'you', text: label });
    retryRef.current = action;
    action();
  }

  // ── Cards ──

  const latest = (kind: CardKind) => {
    for (let i = c.messages.length - 1; i >= 0; i--) if (c.messages[i].card === kind) return i;
    return -1;
  };
  const stageOf: Partial<Record<CardKind, Stage>> = { plan: 'plan', steps: 'steps', catchUp: 'catchUp' };

  function card(kind: CardKind, index: number) {
    const current = index === latest(kind);
    const editable = !busy && current && stageOf[kind] === c.stage;
    // An earlier version of a card that was redrafted: show only the latest.
    if (!current && kind !== 'today') return null;
    switch (kind) {
      case 'plan':
        return c.goal && c.milestones && c.phases ? (
          <PlanDraftCard
            goal={c.goal}
            measure={c.measure}
            milestones={c.milestones}
            phases={c.phases}
            prefs={c.prefs}
            startISO={c.startISO}
            schedule={schedule}
            categoryTitle={c.goal.categoryId ? schedule.categories.find((x) => x.id === c.goal!.categoryId)?.title : undefined}
            editable={editable}
            onChange={(patch) => setC((p) => ({ ...p, ...patch }))}
          />
        ) : null;
      case 'steps':
        return c.stepsByTitle ? (
          <StepsCard
            stepsByTitle={c.stepsByTitle}
            picked={c.picked ?? {}}
            editable={editable}
            onToggle={(title, j) => setC((p) => ({ ...p, picked: { ...p.picked, [title]: (p.picked?.[title] ?? []).map((v, y) => (y === j ? !v : v)) } }))}
          />
        ) : null;
      case 'today': {
        if (!current) return null;
        const ids = new Set(c.todayTaskIds ?? []);
        return <TodayCard tasks={todayFacts(schedule).tasks.filter((t) => ids.has(t.id))} />;
      }
      case 'action': {
        // Applied or dropped: the reply under it says which.
        if (!c.act) return null;
        return <ActionCard card={describeAction(c.act, schedule)} />;
      }
      case 'day': {
        const iso = c.messages[index]?.dayISO;
        return iso ? <TodayCard tasks={tasksOn(schedule, iso)} /> : null;
      }
      case 'catchUp':
        return c.moves ? (
          <CatchUpCard
            moves={c.moves}
            picked={c.movesPicked ?? []}
            todayISO={todayISO}
            editable={editable}
            onToggle={(i) => setC((p) => ({ ...p, movesPicked: (p.movesPicked ?? []).map((v, y) => (y === i ? !v : v)) }))}
          />
        ) : null;
      case 'adjust':
        return c.adjustments ? <AdjustCard adjustments={c.adjustments} /> : null;
    }
  }

  // ── Replies for the step we're on ──

  function replies() {
    if (busy) return null;
    const last = c.messages[c.messages.length - 1];
    const retry =
      last?.retry && retryRef.current ? (
        <Chip
          primary
          label="Try that again"
          onPress={() => {
            haptic('light');
            const again = retryRef.current;
            say({}, { from: 'you', text: 'Try again' });
            again?.();
          }}
        />
      ) : null;
    return (
      <>
        {retry}
        {stageReplies()}
      </>
    );
  }

  /** The form edits every day of a repeating task, so only a one-off's move can go there. */
  const isOneOff = (id: string) => Object.values(schedule.activities).some((ts) => ts.some((t) => t.id === id && t.recurrence?.type === 'once'));

  /** Hand a card over to the form. The card goes, so it can't be applied twice. */
  function openForm(a: AssistantAction) {
    say({ stage: 'start', act: undefined }, { from: 'planr', text: `It's in the form now. ${a.title} ${a.kind === 'add' ? 'is added' : 'moves'} when you save there.` });
    if (a.kind === 'add') onEditNew(a);
    else if (a.kind === 'move') onEditTask(a.taskId, a.fromISO, a);
  }

  function stageReplies() {
    const s = c;
    const last = s.messages[s.messages.length - 1];
    // Goals to tap: after an unclear message, and on the empty start screen.
    const shown = last?.examples ?? (s.messages.length === 1 && !last?.notice ? examples : undefined);
    const noticed = last?.notice;
    // Nothing to sell after a message like that: leave the helplines on their own.
    if (last?.text === CRISIS_REPLY) return null;
    switch (s.stage) {
      case 'act': {
        const a = s.act;
        if (!a) return null;
        const info = describeAction(a, schedule);
        const free = info.clash?.freeStart;
        return (
          <>
            <Chip primary={!info.destructive} destructive={info.destructive} label={info.confirm} onPress={() => reply(info.confirm, () => doAction(a))} />
            {free !== undefined && (a.kind === 'add' || a.kind === 'move') ? (
              <Chip label={`Use ${displayTime(free).replace(/^0/, '')}`} onPress={() => reply(`Use ${displayTime(free).replace(/^0/, '')}`, () => answer({ kind: 'action', action: { ...a, start: free } }))} />
            ) : null}
            {(a.kind === 'add' && !a.done) || (a.kind === 'move' && isOneOff(a.taskId)) ? <Chip label="Edit" onPress={() => reply('Edit', () => openForm(a))} /> : null}
            <Chip label="Not now" onPress={() => reply('Not now', () => say({ stage: 'start', act: undefined }, { from: 'planr', text: "OK, I haven't changed anything." }))} />
          </>
        );
      }
      case 'start':
        if (last?.options)
          return (
            <>
              {last.options.map((o) => (
                <Chip key={o.label} label={o.label} onPress={() => (o.openPlanId ? onOpenPlan(o.openPlanId) : reply(o.label, () => choose(o)))} />
              ))}
              <Chip label="Never mind" onPress={() => reply('Never mind', () => say({}, { from: 'planr', text: "OK, I haven't changed anything." }))} />
            </>
          );
        return (
          <>
            {last?.edit ? <Chip primary label="Open it" onPress={() => onEditTask(last.edit!.taskId, last.edit!.dateISO)} /> : null}
            {last?.asTask ? <Chip primary label="Add it as a task" onPress={() => reply('Add it as a task', () => answer({ kind: 'action', action: last.asTask! }))} /> : null}
            {s.parked ? <Chip primary label="Back to your plan draft" onPress={() => reply('Back to my plan draft', unpark)} /> : null}
            {noticed?.action ? <Chip primary label={noticed.action.label} onPress={() => reply(noticed.action!.label, () => actOnNotice(noticed))} /> : null}
            {last?.action ? <Chip primary label={last.action.label} onPress={() => (last.action!.kind === 'checkIn' ? onOpenPlan(last.action!.planId) : onNavigate(last.action!.kind === 'routine' ? 2 : 0))} /> : null}
            {noticed ? <Chip label="Not now" onPress={() => reply('Not now', () => notNow(noticed))} /> : null}
            {shown?.map((g) => (
              <Chip
                key={g}
                label={g}
                onPress={() =>
                  reply(g, () => {
                    say({ unclearCount: 0 });
                    void askIntake(g);
                  })
                }
              />
            ))}
            {s.createdPlanId && last?.text.startsWith('Created') ? <Chip primary label="Open plan" onPress={() => onOpenPlan(s.createdPlanId!)} /> : null}
            {s.createdPlanId && last?.text.startsWith('Created') && ai.ready ? <Chip label="Suggest steps" onPress={() => reply('Suggest steps', () => void draftSteps())} /> : null}
            {last?.card === 'today' ? <Chip primary label="Open Today" onPress={() => onNavigate(0)} /> : null}
            {START_CHIPS.filter((x) => !(shown && x.kind === 'newPlan')).map((x) => (
              <Chip key={x.label} label={x.label} onPress={() => reply(x.label, () => begin(x.kind))} />
            ))}
          </>
        );
      case 'intake': {
        const q = s.intake?.[s.intakeIndex ?? 0];
        return (
          <>
            {q?.kind === 'choice' && q.choices?.map((ch) => <Chip key={ch} label={ch} onPress={() => answerIntake(ch)} />)}
            <Chip label="Skip" onPress={() => answerIntake(null)} />
          </>
        );
      }
      case 'plan':
        return (
          <>
            <Chip primary label="Create plan" onPress={() => reply('Create plan', create)} />
            <Chip label="Try again" onPress={() => reply('Try again', () => void draftPlan(s.request ?? '', s.profile))} />
          </>
        );
      case 'steps':
        return (
          <>
            <Chip primary label="Add these steps" onPress={() => reply('Add these steps', addSteps)} />
            <Chip label="Not now" onPress={() => reply('Not now', () => say({ stage: 'start', stepsByTitle: undefined, picked: undefined }, { from: 'planr', text: "OK, no steps for now. Anything else?" }))} />
          </>
        );
      case 'catchUp': {
        const n = (s.movesPicked ?? []).filter(Boolean).length;
        const word = n === 1 ? 'session' : 'sessions';
        return (
          <>
            {n > 0 ? (
              <Chip
                primary
                label={`Move ${n} ${word}`}
                onPress={() =>
                  reply(`Move ${n} ${word}`, () => {
                    const moves = (s.moves ?? []).filter((_, i) => s.movesPicked?.[i]);
                    undoable(`Moved ${n} ${word}`, applyCatchUp(moves));
                    say({ stage: 'start' }, { from: 'planr', text: pick('catchUpDone') });
                  })
                }
              />
            ) : null}
            <Chip label="Not now" onPress={() => reply('Not now', () => say({ stage: 'start' }, { from: 'planr', text: pick('catchUpSkip') }))} />
          </>
        );
      }
      case 'adjustPick':
        return (
          <>
            {plans
              .filter((p) => planTasks(schedule, p.id, todayISO).length)
              .slice(0, 6)
              .map((p) => (
                <Chip key={p.id} label={p.title} onPress={() => reply(p.title, () => pickPlan(p.id, s.request))} />
              ))}
          </>
        );
      case 'adjustReview':
        return (
          <>
            <Chip
              primary
              label="Apply"
              onPress={() =>
                reply('Apply', () => {
                  const plan = schedule.plans.find((p) => p.id === s.adjustPlanId);
                  undoable(`Updated ${plan?.title ?? 'plan'}`, applyAdjustments(s.adjustments ?? []));
                  say({ stage: 'start' }, { from: 'planr', text: pick('adjustDone') });
                })
              }
            />
            <Chip label="Cancel" onPress={() => reply('Cancel', () => say({ stage: 'start' }, { from: 'planr', text: pick('adjustCancel') }))} />
          </>
        );
      default:
        return null;
    }
  }

  const q = c.stage === 'intake' ? c.intake?.[c.intakeIndex ?? 0] : undefined;
  const typing = ['start', 'intake', 'plan', 'adjustAsk', 'adjustReview', 'act'].includes(c.stage);
  const placeholder =
    c.stage === 'start'
      ? 'Add a task or describe a goal…'
      : c.stage === 'intake'
        ? q?.kind === 'number'
          ? `Answer${q.unit ? ` in ${q.unit}` : ''}…`
          : 'Your answer…'
        : c.stage === 'plan'
          ? "e.g. make it lighter, or 4 days"

          : c.stage === 'act'
            ? c.act?.kind === 'add' || c.act?.kind === 'move'
              ? 'e.g. make it 4 PM'
              : 'Or say something else…'
          : c.stage === 'adjustAsk'
            ? 'What should change?'
            : 'Or say what to change…';
  const preview = busy ? partialTitles(convo.streaming) : [];
  const isJson = !!convo.streaming?.trimStart().startsWith('{');
  const streamingText = busy && convo.streaming ? (isJson ? partialReply(convo.streaming) : convo.streaming) : null;
  const BODY = 'text-[16px] font-medium leading-relaxed text-neutral-800 dark:text-neutral-200';

  const composer = typing ? (
    <View onLayout={(e) => setComposerHeight(e.nativeEvent.layout.height)}>
      <ChatInput value={input} onChange={setInput} onSend={(text) => send(text)} placeholder={placeholder} disabled={!!busy && busy !== 'notice'} />
    </View>
  ) : null;
  // The composer floats over the end of the conversation; the last message clears it.
  const endPad = (composer ? 12 + composerHeight : 0) + footerBottomPadding(insets.bottom) + 24;

  return (
    <BottomSheet open={open} onClose={onClose} fullHeight scroll={false} footer={composer}>
      {/* The native sheet doesn't stretch a body that isn't its scroll view: size it to the sheet.
          Nor does it shrink one for the keyboard, which lifts only the composer: end the body
          with it, so the conversation and the toast stay clear of both. */}
      <View testID="assistant-body" style={{ height: screenHeight - insets.top - 10 - footerLift(keyboardHeight, insets.bottom) }}>
        <View className="flex-row items-center justify-between px-4 pb-2 pt-6">
          <IconButton label="Close Assistant" size="lg" onPress={onClose}>
            <Icon icon={IconChevronDown} size={20} strokeWidth={2.2} className="text-neutral-800 dark:text-neutral-100" />
          </IconButton>
          {/* In the header, not by the composer: that floats over the messages, and some steps have none. */}
          <View className="flex-1 items-center px-2">
            <View className="flex-row items-center gap-1.5" accessibilityRole="header">
              <Icon icon={IconSparkles} size={16} strokeWidth={2.2} className="text-green-600 dark:text-green-400" />
              <Text className="text-[17px] font-bold text-neutral-950 dark:text-white">Assistant</Text>
            </View>
            <Text className="text-center text-[13px] font-medium text-neutral-600 dark:text-neutral-400">Can make mistakes. Check its answers.</Text>
          </View>
          {c.messages.length > 1 && !busy ? (
            <IconButton label="New chat" size="lg" onPress={startOver}>
              <Icon icon={IconEdit} size={19} strokeWidth={2} className="text-neutral-800 dark:text-neutral-100" />
            </IconButton>
          ) : (
            <View className="h-11 w-11" />
          )}
        </View>

        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          className="flex-1"
          contentContainerStyle={{ paddingTop: 8, paddingBottom: endPad }}
          onLayout={onOpenScroll}
          onContentSizeChange={onOpenScroll}
          onTouchStart={() => {
            touched.current = true;
          }}
        >
          <View className="gap-3 px-4" testID="assistant-view">
            {!ai.ready && ai.availability !== null ? (
              <View className={`${CARD} p-4`}>
                <Text className="text-[16px] font-bold text-neutral-950 dark:text-white">On-device AI is off</Text>
                <Text className="mt-1 text-[14px] font-medium leading-snug text-neutral-600 dark:text-neutral-400">
                  {ai.enabled ? ai.message : 'Turn it on in Settings → Intelligence.'} You can still add, move and finish things here. Only building a plan needs it.
                </Text>
              </View>
            ) : null}

            {c.messages.map((m, i) =>
              m.from === 'you' ? (
                <View key={m.id} className="max-w-[85%] self-end rounded-[22px] bg-neutral-200/80 px-4 py-2.5 dark:bg-white/[0.10]">
                  <Text className="text-[16px] font-medium text-neutral-950 dark:text-white">{m.text}</Text>
                </View>
              ) : (
                <AssistantMessage
                  key={m.id}
                  msg={m}
                  first={i === 0 || c.messages[i - 1].from === 'you'}
                  animate={animIds.current.has(m.id)}
                  onDone={() => animIds.current.delete(m.id)}
                  onGrow={onScrollToEnd}
                  bodyClass={BODY}
                >
                  {m.card ? card(m.card, i) : null}
                </AssistantMessage>
              ),
            )}

            {busy ? (
              isPlanTopic(busy) ? (
                <PlanProgressCard title={c.request ?? 'Building your plan'} topic={busy} streamingText={streamingText} onStop={convo.cancel} />
              ) : (
                <ThinkingLine topic={busy} preview={streamingText ? [] : preview} streamingText={streamingText} />
              )
            ) : null}

            <View className="mt-1 flex-row flex-wrap gap-2">{replies()}</View>
          </View>
        </ScrollView>
        {toast}
      </View>
    </BottomSheet>
  );
}
