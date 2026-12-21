/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { ScheduleEntry } from '@planr/core/lib/scheduleEntry';
import type { LoggedSet, SetLog, Task, TaskCategory } from '@planr/core/lib/scheduleTypes';
import { startFocus, type FocusAction, type FocusState } from '@planr/core/lib/focusSession';
import { setLogId } from '@planr/core/lib/setLogs';
import FocusMode from '../src/components/focus/FocusMode';

const DATE = '2026-12-21';
const T0 = new Date(`${DATE}T18:00:00`).getTime();

const strength: TaskCategory = { id: 'c1', title: 'Workout', icon: 'barbell', color: 'orange', fieldKind: 'fitness' } as TaskCategory;
const task: Task = { id: 't1', title: 'Lower body power', planId: '', startTime: '6:00 PM', endTime: '7:00 PM' } as Task;
const squat: ScheduleEntry = { id: 's1', task: 'Back Squat', targets: { sets: 2, reps: 8, weight: 62.5, weightUnit: 'kg' }, restSeconds: 90 } as ScheduleEntry;
const split: ScheduleEntry = { id: 's2', task: 'Split Squat', targets: { sets: 3, reps: 10 } } as ScheduleEntry;
const log = (subtaskId: string, sets: LoggedSet[]): SetLog => ({
  id: setLogId('t1', subtaskId, DATE), taskId: 't1', subtaskId, dateISO: DATE, weightUnit: 'kg', sets, completedAt: `${DATE}T10:00:00.000Z`,
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(T0);
});
afterEach(() => jest.useRealTimers());

function render(opts: { focus?: FocusState; items?: ScheduleEntry[]; setLogs?: SetLog[]; category?: TaskCategory | null } = {}) {
  const items = opts.items ?? [squat, split];
  const focus = opts.focus ?? startFocus({ taskId: 't1', day: 'Monday', dateISO: DATE, stepIds: items.map((i) => i.id), now: T0 });
  const actions: FocusAction[] = [];
  const saved: Array<{ subtaskId: string; sets: LoggedSet[] }> = [];
  const finished: string[][] = [];
  let root!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <FocusMode
          focus={focus}
          dispatch={(a) => actions.push(a)}
          task={task}
          items={items}
          valuesFor={(i) => ({ ...(i.targets ?? {}), ...(i.timeMinutes ? { minutes: i.timeMinutes } : {}) })}
          setLogs={opts.setLogs ?? []}
          category={opts.category === undefined ? strength : opts.category}
          context={[]}
          onSetsChange={(subtaskId, sets) => saved.push({ subtaskId, sets })}
          onHide={() => {}}
          onFinish={(r) => finished.push(r.doneStepIds)}
          onDiscard={() => {}}
        />
      </SafeAreaProvider>,
    );
  });
  return { root, actions, saved, finished };
}

const byLabel = (root: ReactTestRenderer.ReactTestRenderer, label: string) => {
  const hits = root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');
  if (hits.length === 0) throw new Error(`Nothing pressable labelled "${label}"`);
  return hits[0];
};
const pressableWithText = (root: ReactTestRenderer.ReactTestRenderer, text: string) => {
  const texts = root.root.findAll((n) => (n.type as unknown) === 'Text' && ([] as unknown[]).concat(n.props.children).join('') === text);
  let node: ReactTestRenderer.ReactTestInstance | null = texts[texts.length - 1] ?? null;
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  if (!node) throw new Error(`No pressable showing "${text}"`);
  return node;
};
const press = (node: ReactTestRenderer.ReactTestInstance) => ReactTestRenderer.act(() => node.props.onPress());
const json = (root: ReactTestRenderer.ReactTestRenderer) => JSON.stringify(root.toJSON());

test('the dial says the current set out loud and pauses on a tap', () => {
  const { root, actions } = render();
  const dial = byLabel(root, '8 of 8 reps, set 1 of 2');
  expect(dial.props.accessibilityHint).toBe('Double-tap to pause');
  press(dial);
  expect(actions).toEqual([{ type: 'pause', now: T0 }]);
  expect(json(root)).toContain('Exercise 1 of 2');
  expect(json(root)).toContain('Complete set');
});

test('Complete set saves the set and starts the rest', () => {
  const { root, actions, saved } = render();
  press(pressableWithText(root, 'Complete set'));
  expect(saved).toEqual([{ subtaskId: 's1', sets: [{ done: true, reps: 8, weight: 62.5 }, { done: false, reps: 8, weight: 62.5 }] }]);
  expect(actions.map((a) => a.type)).toEqual(['noteBaseline', 'startRest']);
  expect(actions[1]).toMatchObject({ seconds: 90 });
});

test('the last set of an exercise moves on to the next, resting on the way', () => {
  const { root, actions } = render({ setLogs: [log('s1', [{ done: true, reps: 8, weight: 62.5 }, { done: false, reps: 8, weight: 62.5 }])] });
  press(pressableWithText(root, 'Complete set'));
  expect(actions.map((a) => a.type)).toEqual(['noteBaseline', 'completeStep', 'startRest']);
});

test('the last set of the last exercise leaves Finish workout to press', () => {
  const focus = startFocus({ taskId: 't1', day: 'Monday', dateISO: DATE, stepIds: ['s1', 's2'], alreadyDone: ['s1'], now: T0 });
  const done = [1, 2, 3].map(() => ({ done: true, reps: 10 }));
  const { root, finished } = render({ focus, setLogs: [log('s2', done)] });
  expect(json(root)).not.toContain('Complete set');
  press(pressableWithText(root, 'Finish workout'));
  expect(finished).toEqual([['s1', 's2']]);
});

test('the adjusters change the current set and save it', () => {
  const { root, saved } = render();
  press(byLabel(root, 'More reps'));
  press(byLabel(root, 'Less weight'));
  expect(saved[0].sets[0]).toEqual({ done: false, reps: 9, weight: 62.5 });
  expect(saved[1].sets[0]).toEqual({ done: false, reps: 8, weight: 60 });
});

test('All sets opens the whole table', () => {
  const { root } = render();
  expect(json(root)).not.toContain('"children":["Previous"]');
  press(byLabel(root, 'All sets: 0 of 2 done'));
  expect(json(root)).toContain('"children":["Previous"]');
});

test('a timed step shows its countdown and Done · next', () => {
  const items = [{ id: 'a', task: 'Read chapter 4', timeMinutes: 20 } as ScheduleEntry, { id: 'b', task: 'Write notes', timeMinutes: 15 } as ScheduleEntry];
  const { root } = render({ items, category: null });
  expect(byLabel(root, '20 minutes left')).toBeTruthy();
  expect(json(root)).toContain('Done · next');
  expect(json(root)).toContain('Step 1 of 2');
  expect(json(root)).not.toContain('All sets');
});
