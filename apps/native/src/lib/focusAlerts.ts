import type { FocusState } from '@planr/core/lib/focusSession';

/**
 * When the OS should alert for the running focus session: the end of a rest
 * and the moment a timed step runs out. Only while the clock runs; a paused
 * session holds remaining times, not moments, so nothing is armed. Pure, so
 * the hook can stay thin and this can be tested without native modules.
 */
export function focusAlertTimes(state: FocusState | null, stepTargetMs: number | null): { rest: number | null; step: number | null } {
  if (!state || state.runningSince == null) return { rest: null, step: null };
  const rest = state.restEndsAt;
  const left = stepTargetMs != null ? stepTargetMs - state.stepBankedMs : null;
  const step = left != null && left > 0 ? state.runningSince + left : null;
  return { rest, step };
}
