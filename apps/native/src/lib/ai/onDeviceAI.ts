import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import { stableFieldHash } from '@planr/core/lib/hash';
import { validateSummary } from '@planr/core/lib/intelligence/progressFacts';
import {
  checkSteps,
  checkTaskDraft,
  STEPS_INSTRUCTIONS,
  TASK_DRAFT_INSTRUCTIONS,
  buildStepsRequest,
  buildTaskDraftContext,
  type StepDraft,
  type TaskDraft,
} from '@planr/core/lib/ai/onDeviceChecks';
import type { AnalysisKind } from '@planr/core/lib/categoryAnalysis';
import { storage } from '../../storage/mmkv';
import {
  GOAL_INSTRUCTIONS,
  MILESTONE_INSTRUCTIONS,
  TASK_PLAN_INSTRUCTIONS,
  checkGoalDraft,
  checkMilestones,
  checkTaskPlans,
  type GoalDraft,
  type MilestoneDraft,
  type SchedulePrefs,
  type TaskPlanDraft,
} from '@planr/core/lib/ai/assistantBuild';

/**
 * Apple's on-device model (Foundation Models, iOS 26+) for the iPhone app,
 * through the Swift PlanRAI module (ios/PlanRNative/PlanRAI.swift).
 *
 * The model only words things and drafts; the app decides. Every answer here
 * goes through @planr/core's checks before it is returned, and a failure of
 * any kind — model off, not downloaded, declined, nonsense — comes back as
 * null so the caller keeps what it shows today.
 */

export type AIAvailability = 'available' | 'notEligible' | 'notEnabled' | 'notReady' | 'unsupportedOS';

interface PlanRAIModule {
  availability(): Promise<AIAvailability>;
  respond(instructions: string, prompt: string, maxTokens: number, temperature: number): Promise<string>;
  suggestSteps(instructions: string, prompt: string): Promise<unknown>;
  parseTask(instructions: string, text: string, context: string): Promise<unknown>;
  draftGoal(instructions: string, prompt: string): Promise<unknown>;
  draftMilestones(instructions: string, prompt: string): Promise<unknown>;
  draftTaskPlans(instructions: string, prompt: string): Promise<unknown>;
  cancel(): void;
}

const native: PlanRAIModule | undefined = Platform.OS === 'ios' ? NativeModules.PlanRAI : undefined;

/** Plain words for why it's off. Null when it's available. */
export const AVAILABILITY_MESSAGE: Record<AIAvailability, string | null> = {
  available: null,
  notEligible: "This device doesn't support Apple Intelligence.",
  notEnabled: 'Turn on Apple Intelligence in the Settings app to use it.',
  notReady: 'Apple Intelligence is still downloading. Try again later.',
  unsupportedOS: 'Needs iOS 26 or later.',
};

// ── The user's switch ────────────────────────────────────────────────────────

const ENABLED_KEY = 'planr:ai:on-device';
const listeners = new Set<() => void>();

/** On unless the user turned it off. */
export function isAIEnabled(): boolean {
  return storage.getBoolean(ENABLED_KEY) ?? true;
}

export function setAIEnabled(on: boolean): void {
  storage.set(ENABLED_KEY, on);
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

// ── Availability ─────────────────────────────────────────────────────────────

let cached: AIAvailability | null = null;

export async function readAvailability(): Promise<AIAvailability> {
  if (!native) return 'unsupportedOS';
  try {
    cached = await native.availability();
  } catch {
    cached = 'unsupportedOS';
  }
  return cached;
}

export interface OnDeviceAI {
  availability: AIAvailability | null;
  enabled: boolean;
  /** Available and switched on: features may offer it. */
  ready: boolean;
  /** Why it can't be used, in plain words, when it can't. */
  message: string | null;
}

/** Re-read on every return to the app: the model downloads in the background. */
export function useOnDeviceAI(): OnDeviceAI {
  const [availability, setAvailability] = useState<AIAvailability | null>(cached);
  const enabled = useSyncExternalStore(subscribe, isAIEnabled);
  useEffect(() => {
    let live = true;
    void readAvailability().then((a) => live && setAvailability(a));
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void readAvailability().then((a) => live && setAvailability(a));
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return {
    availability,
    enabled,
    ready: availability === 'available' && enabled,
    message: availability ? AVAILABILITY_MESSAGE[availability] : null,
  };
}

export function cancelAI(): void {
  native?.cancel();
}

// ── Features ─────────────────────────────────────────────────────────────────

/** A short note reworded from fact lines, or null if it says anything they don't. */
export async function writeNote(
  instructions: string,
  prompt: string,
  facts: { lines: string[]; nextSteps: string[] },
  maxTokens = 220,
): Promise<string | null> {
  if (!native || !isAIEnabled()) return null;
  try {
    const raw = await native.respond(instructions, prompt, maxTokens, 0.3);
    const check = validateSummary(raw, facts);
    return check.ok ? check.text : null;
  } catch {
    return null;
  }
}

/** Two to eight checked steps, or [] when the model has nothing usable. */
export async function suggestSteps(input: {
  title: string;
  categoryTitle?: string;
  kind: AnalysisKind;
  durationMinutes?: number;
  existing?: string[];
}): Promise<StepDraft[]> {
  if (!native || !isAIEnabled() || !input.title.trim()) return [];
  try {
    const raw = await native.suggestSteps(STEPS_INSTRUCTIONS, buildStepsRequest(input));
    return checkSteps(raw, { kind: input.kind, existing: input.existing });
  } catch {
    return [];
  }
}

/** A checked task draft from one sentence, or null. */
export async function draftTask(
  text: string,
  ctx: { todayISO: string; categories: { id: string; title: string }[] },
): Promise<TaskDraft | null> {
  if (!native || !isAIEnabled() || !text.trim()) return null;
  try {
    const raw = await native.parseTask(TASK_DRAFT_INSTRUCTIONS, text.trim(), buildTaskDraftContext(ctx.todayISO, ctx.categories));
    return checkTaskDraft(raw, { todayISO: ctx.todayISO, categoryIds: ctx.categories.map((c) => c.id) });
  } catch {
    return null;
  }
}

// ── A note that the model may reword ─────────────────────────────────────────

export interface ReworkedNote {
  text: string;
  /** True when the shown text was written by the on-device model. */
  onDevice: boolean;
  writing: boolean;
}

/**
 * Shows `template` at once; when the model is ready, asks it to reword the
 * same facts and swaps in the result only if it passes the facts check.
 * Rewrites are cached per set of facts, so a note is written once, not on
 * every render or visit.
 */
export function useReworkedNote(opts: {
  cacheKey: string;
  template: string;
  facts: { lines: string[]; nextSteps: string[]; hasSignal: boolean };
  instructions: string;
  prompt: string;
  maxTokens?: number;
}): ReworkedNote {
  const ai = useOnDeviceAI();
  const { facts, template, instructions, prompt, maxTokens } = opts;
  const key = useMemo(
    () => `planr:ai:note:${opts.cacheKey}:${stableFieldHash([...facts.lines, ...facts.nextSteps].join('\n'))}`,
    [opts.cacheKey, facts],
  );
  const [written, setWritten] = useState<string | null>(() => storage.getString(key) ?? null);
  const [writing, setWriting] = useState(false);
  const tried = useRef<string | null>(null);

  useEffect(() => {
    setWritten(storage.getString(key) ?? null);
  }, [key]);

  const run = useCallback(async () => {
    setWriting(true);
    const text = await writeNote(instructions, prompt, facts, maxTokens);
    setWriting(false);
    if (text) {
      storage.set(key, text);
      setWritten(text);
    }
  }, [instructions, prompt, facts, maxTokens, key]);

  useEffect(() => {
    if (!ai.ready || !facts.hasSignal || facts.lines.length === 0) return;
    if (storage.getString(key) || tried.current === key) return;
    tried.current = key;
    void run();
  }, [ai.ready, facts, key, run]);

  const onDevice = ai.ready && !!written;
  return { text: onDevice ? written! : template, onDevice, writing: ai.ready && writing };
}

// ── The Assistant's builder ──────────────────────────────────────────────────

/** Why a draft didn't come back: the model couldn't run, declined, or made nothing usable. */
export type DraftFailure = 'unavailable' | 'declined' | 'unusable';

export type Drafted<T> = { ok: true; value: T } | { ok: false; why: DraftFailure };

async function drafted<T>(call: () => Promise<unknown>, check: (raw: unknown) => T | null): Promise<Drafted<T>> {
  if (!native || !isAIEnabled()) return { ok: false, why: 'unavailable' };
  try {
    const value = check(await call());
    return value ? { ok: true, value } : { ok: false, why: 'unusable' };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    return { ok: false, why: code === 'guardrail' ? 'declined' : code === 'unavailable' ? 'unavailable' : 'unusable' };
  }
}

export function draftGoal(prompt: string, categoryIds: string[]): Promise<Drafted<GoalDraft>> {
  return drafted(() => native!.draftGoal(GOAL_INSTRUCTIONS, prompt), (raw) => checkGoalDraft(raw, { categoryIds }));
}

export function draftMilestones(prompt: string, weeks: number): Promise<Drafted<MilestoneDraft[]>> {
  return drafted(() => native!.draftMilestones(MILESTONE_INSTRUCTIONS, prompt), (raw) => {
    const ms = checkMilestones(raw, weeks);
    return ms.length ? ms : null;
  });
}

export function draftTaskPlans(prompt: string, prefs: SchedulePrefs): Promise<Drafted<TaskPlanDraft[]>> {
  return drafted(() => native!.draftTaskPlans(TASK_PLAN_INSTRUCTIONS, prompt), (raw) => {
    const ts = checkTaskPlans(raw, prefs);
    return ts.length ? ts : null;
  });
}
