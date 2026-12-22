import { totalElapsedMs, formatClock, type FocusState } from '@planr/core/lib/focusSession';

/** What the Lock Screen timer draws. iOS runs the clock itself, so these are moments, not readings. */
export interface FocusActivityContent {
  /** One session, one activity: a different id replaces what's showing. */
  sessionId: string;
  title: string;
  /** The step in hand; empty for a task without steps. */
  step: string;
  /** up: counting from `startMs`; down and rest: counting to `endMs`; paused: `held` stands still. */
  mode: 'up' | 'down' | 'rest' | 'paused';
  startMs: number;
  endMs: number;
  held: string;
}

/**
 * The timer for a running session: a rest first, then a timed step counting
 * down, otherwise the session's own clock counting up (the same one Resume
 * shows). A step that has run past its time goes back to the session clock.
 */
export function focusActivityContent(
  state: FocusState,
  now: number,
  { title, step, stepTargetMs }: { title: string; step: string; stepTargetMs: number | null },
): FocusActivityContent {
  const total = totalElapsedMs(state, now);
  const base = { sessionId: `${state.taskId}~${state.startedAt ?? state.dateISO}`, title, step, startMs: now - total, endMs: 0, held: '' };
  if (state.runningSince == null) {
    const left = stepTargetMs != null ? stepTargetMs - state.stepBankedMs : 0;
    // While paused, restEndsAt holds the rest's remaining ms.
    const held = state.restEndsAt != null && state.restEndsAt > 0 ? state.restEndsAt : left > 0 ? left : total;
    return { ...base, mode: 'paused', startMs: 0, held: formatClock(held) };
  }
  if (state.restEndsAt != null && state.restEndsAt > now) return { ...base, mode: 'rest', startMs: now, endMs: state.restEndsAt };
  if (stepTargetMs != null) {
    const startMs = state.runningSince - state.stepBankedMs;
    const endMs = startMs + stepTargetMs;
    if (endMs > now) return { ...base, mode: 'down', startMs, endMs };
  }
  // From the banked time, not `now`, so an unchanged session gives the same content.
  return { ...base, mode: 'up', startMs: state.runningSince - state.totalBankedMs };
}
