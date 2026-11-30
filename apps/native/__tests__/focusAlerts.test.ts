import { focusAlertTimes } from '../src/lib/focusAlerts';
import { startFocus } from '@planr/core/lib/focusSession';

const T = 1_800_000_000_000;
const S = 1000;
const start = () => startFocus({ taskId: 't', day: 'monday', dateISO: '2026-11-30', stepIds: ['a', 'b'], now: T });

describe('focusAlertTimes', () => {
  it('arms the step alert for when the target runs out', () => {
    expect(focusAlertTimes(start(), 120 * S)).toEqual({ rest: null, step: T + 120 * S });
  });

  it('counts time already banked on the step', () => {
    const s = { ...start(), stepBankedMs: 30 * S, runningSince: T + 60 * S };
    expect(focusAlertTimes(s, 120 * S).step).toBe(T + 60 * S + 90 * S);
  });

  it('arms nothing while paused, without a target, or once time is up', () => {
    expect(focusAlertTimes({ ...start(), runningSince: null }, 120 * S)).toEqual({ rest: null, step: null });
    expect(focusAlertTimes(start(), null).step).toBeNull();
    expect(focusAlertTimes({ ...start(), stepBankedMs: 120 * S }, 120 * S).step).toBeNull();
  });

  it('arms the rest alert while resting and running', () => {
    const s = { ...start(), restEndsAt: T + 90 * S };
    expect(focusAlertTimes(s, null).rest).toBe(T + 90 * S);
    expect(focusAlertTimes({ ...s, runningSince: null, restEndsAt: 30 * S }, null).rest).toBeNull();
  });
});
