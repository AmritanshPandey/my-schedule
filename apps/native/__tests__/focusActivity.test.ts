import { focusReducer, startFocus } from '@planr/core/lib/focusSession';
import { focusActivityContent } from '../src/lib/focusActivity';

const T = 1_700_000_000_000;
const MIN = 60_000;
const session = startFocus({ taskId: 't1', day: 'monday', dateISO: '2026-12-21', stepIds: ['a', 'b'], now: T });
const about = { title: 'Write the report', step: 'Outline', stepTargetMs: null };

test('an untimed step shows the session clock, and stays the same while nothing changes', () => {
  const at5 = focusActivityContent(session, T + 5 * MIN, about);
  expect(at5).toMatchObject({ mode: 'up', startMs: T, title: 'Write the report', step: 'Outline' });
  expect(focusActivityContent(session, T + 9 * MIN, about)).toEqual(at5);
});

test('a timed step counts down, then gives way to the session clock', () => {
  const timed = { ...about, stepTargetMs: 10 * MIN };
  expect(focusActivityContent(session, T + MIN, timed)).toMatchObject({ mode: 'down', startMs: T, endMs: T + 10 * MIN });
  expect(focusActivityContent(session, T + 11 * MIN, timed)).toMatchObject({ mode: 'up', startMs: T });
});

test('time paused is not counted', () => {
  const paused = focusReducer(session, { type: 'pause', now: T + 5 * MIN });
  expect(focusActivityContent(paused, T + 30 * MIN, about)).toMatchObject({ mode: 'paused', held: '5:00' });
  expect(focusActivityContent(paused, T + 30 * MIN, { ...about, stepTargetMs: 8 * MIN })).toMatchObject({ mode: 'paused', held: '3:00' });
  const resumed = focusReducer(paused, { type: 'resume', now: T + 30 * MIN });
  expect(focusActivityContent(resumed, T + 31 * MIN, about)).toMatchObject({ mode: 'up', startMs: T + 25 * MIN });
});

test('a rest takes over until it ends, and holds when paused', () => {
  const resting = focusReducer(session, { type: 'startRest', seconds: 90, now: T + MIN });
  expect(focusActivityContent(resting, T + MIN, about)).toMatchObject({ mode: 'rest', endMs: T + MIN + 90_000 });
  expect(focusActivityContent(resting, T + 5 * MIN, about)).toMatchObject({ mode: 'up' });
  const paused = focusReducer(resting, { type: 'pause', now: T + MIN + 30_000 });
  expect(focusActivityContent(paused, T + 9 * MIN, about)).toMatchObject({ mode: 'paused', held: '1:00' });
});
