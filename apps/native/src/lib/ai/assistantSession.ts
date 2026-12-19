import { useCallback, useEffect, useRef, useState } from 'react';
import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import type { SchemaNode } from '@planr/core/lib/ai/assistantSchemas';
import { isAIEnabled, type DraftFailure } from './onDeviceAI';
import { fixtureFor } from './assistantFixtures';

/**
 * One remembered conversation with Apple's on-device model, for the
 * Assistant tab (native side: ios/PlanRNative/PlanRAssistant.swift).
 *
 * The session lives in Swift and keeps every turn, so later answers build on
 * earlier ones. It opens lazily with a brief of the schedule in its
 * instructions, and reopens from a short summary when the model's context
 * fills up. Replies stream in: `streaming` holds the text (or the typed draft
 * as JSON) as it's written. `askOnce` is for a message that needs neither the
 * schedule nor the conversation: its own short-lived session.
 *
 * On the simulator, where the model can't run, failed asks return sample
 * answers so the conversation can still be walked through.
 */

interface NativeAssistant {
  open(id: string, instructions: string): Promise<void>;
  ask(id: string, prompt: string, schema: string, temperature: number): Promise<string>;
  close(id: string): void;
  cancel(id: string): void;
  getConstants?: () => { isSimulator?: boolean };
  isSimulator?: boolean;
}

const native: NativeAssistant | undefined = Platform.OS === 'ios' ? NativeModules.PlanRAssistant : undefined;
const emitter = native ? new NativeEventEmitter(NativeModules.PlanRAssistant) : null;
const IS_SIMULATOR = !!(native?.getConstants?.().isSimulator ?? native?.isSimulator);

export type AskFailure = DraftFailure | 'timeout' | 'stopped';
export type Asked<T> = { ok: true; value: T; sample?: boolean } | { ok: false; why: AskFailure };

/** A turn that streams nothing new for this long is given up on, so the chat never hangs. */
const STALL_MS = 20_000;
/** The longest any one turn may take, even while it's still writing. */
const TURN_MS = 60_000;
/** The longest to spend sorting a message before asking what they meant. */
const ONCE_MS = 10_000;

export interface ConversationSetup {
  instructions: string;
  /** What the model should know about their schedule, as plain lines. */
  schedule: () => string;
  /** What's settled so far, for a fresh session after the context fills up or a restart. */
  summary: () => string;
}

function failure(code: string | undefined): DraftFailure {
  return code === 'guardrail' ? 'declined' : code === 'unavailable' ? 'unavailable' : 'unusable';
}

export function useConversation(setup: ConversationSetup) {
  const id = useRef(`c${Date.now().toString(36)}`);
  const opened = useRef(false);
  const setupRef = useRef(setup);
  setupRef.current = setup;
  const [streaming, setStreaming] = useState<string | null>(null);
  const lastActivity = useRef(0);
  // Set by Stop, so a turn ends as stopped rather than failed.
  const stopped = useRef(false);

  useEffect(() => {
    if (!emitter) return;
    const sub = emitter.addListener('PlanRAssistantStream', (event) => {
      const e = event as { id: string; text?: string; json?: string };
      if (e.id !== id.current) return;
      lastActivity.current = Date.now();
      setStreaming(e.text ?? e.json ?? null);
    });
    return () => sub.remove();
  }, []);

  useEffect(
    () => () => {
      native?.close(id.current);
    },
    [],
  );

  const open = useCallback(async (withSummary: boolean) => {
    if (!native) return;
    const s = setupRef.current;
    const summary = withSummary ? s.summary() : '';
    await native.open(id.current, [s.instructions, s.schedule(), summary].filter(Boolean).join('\n\n'));
    opened.current = true;
  }, []);

  /**
   * One turn. With a schema, resolves the parsed JSON; without, the text.
   * `resume` reopens from the summary first (after an app restart).
   */
  const ask = useCallback(
    async <T = unknown>(prompt: string, schema?: SchemaNode, opts: { temperature?: number; resume?: boolean } = {}): Promise<Asked<T>> => {
      if (!native || !isAIEnabled()) return { ok: false, why: 'unavailable' };
      const run = async (): Promise<string> => {
        if (!opened.current) await open(!!opts.resume);
        return native.ask(id.current, prompt, schema ? JSON.stringify(schema) : '', opts.temperature ?? 0.4);
      };
      setStreaming('');
      stopped.current = false;
      const started = Date.now();
      lastActivity.current = Date.now();
      let watch: ReturnType<typeof setInterval> | undefined;
      const stalled = new Promise<never>((_, reject) => {
        watch = setInterval(() => {
          if (Date.now() - lastActivity.current < STALL_MS && Date.now() - started < TURN_MS) return;
          native.cancel(id.current);
          reject(Object.assign(new Error('stalled'), { code: 'timeout' }));
        }, 1000);
      });
      try {
        let out: string;
        try {
          out = await Promise.race([run(), stalled]);
        } catch (e) {
          if ((e as { code?: string })?.code !== 'contextWindow') throw e;
          // Too long: start again from what's settled, and retry once.
          native.close(id.current);
          opened.current = false;
          await open(true);
          lastActivity.current = Date.now();
          out = await Promise.race([native.ask(id.current, prompt, schema ? JSON.stringify(schema) : '', opts.temperature ?? 0.4), stalled]);
        }
        return { ok: true, value: (schema ? JSON.parse(out) : out) as T };
      } catch (e) {
        const code = (e as { code?: string })?.code;
        if (stopped.current) return { ok: false, why: 'stopped' };
        if (code === 'timeout') return { ok: false, why: 'timeout' };
        if (code === 'cancelled') return { ok: false, why: 'unusable' };
        if (IS_SIMULATOR) {
          const sample = fixtureFor(schema, prompt);
          if (sample !== undefined) {
            await new Promise<void>((r) => setTimeout(r, 900));
            if (stopped.current) return { ok: false, why: 'stopped' };
            return { ok: true, value: sample as T, sample: true };
          }
        }
        return { ok: false, why: failure(code) };
      } finally {
        clearInterval(watch);
        setStreaming(null);
      }
    },
    [open],
  );

  /** One typed answer from a session of its own, thrown away after. Fails quickly rather than keep them waiting. */
  const askOnce = useCallback(async <T = unknown>(instructions: string, prompt: string, schema: SchemaNode): Promise<Asked<T>> => {
    if (!native || !isAIEnabled()) return { ok: false, why: 'unavailable' };
    const once = `o${Date.now().toString(36)}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error('late'), { code: 'timeout' })), ONCE_MS);
    });
    try {
      const run = async () => {
        await native.open(once, instructions);
        return native.ask(once, prompt, JSON.stringify(schema), 0);
      };
      return { ok: true, value: JSON.parse(await Promise.race([run(), late])) as T };
    } catch (e) {
      const code = (e as { code?: string })?.code;
      const sample = IS_SIMULATOR && code !== 'timeout' ? fixtureFor(schema, prompt) : undefined;
      if (sample !== undefined) return { ok: true, value: sample as T, sample: true };
      return { ok: false, why: code === 'timeout' ? 'timeout' : failure(code) };
    } finally {
      clearTimeout(timer);
      native.close(once);
    }
  }, []);

  /** Stop the turn being written; it resolves as `stopped`. */
  const cancel = useCallback(() => {
    stopped.current = true;
    native?.cancel(id.current);
  }, []);

  /** Forget the session (Start over); the next ask opens a fresh one. */
  const reset = useCallback(() => {
    native?.close(id.current);
    id.current = `c${Date.now().toString(36)}`;
    opened.current = false;
    setStreaming(null);
  }, []);

  return { ask, askOnce, cancel, reset, streaming };
}

/** Titles in a typed draft that's still being written, for a live preview. */
export function partialTitles(json: string | null): string[] {
  if (!json) return [];
  const out: string[] = [];
  const re = /"(?:goalTitle|planTitle|title|question)"\s*:\s*"((?:[^"\\]|\\.)*)"?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(json)) && out.length < 8) if (m[1].trim()) out.push(m[1].replace(/\\"/g, '"'));
  return out;
}

/** The `reply` field of a typed draft that's still being written, so it can show as it streams. */
export function partialReply(json: string | null): string | null {
  if (!json) return null;
  const m = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)/.exec(json);
  return m && m[1].trim() ? m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ') : null;
}
