/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Plan } from '@planr/core/lib/scheduleTypes';
import { TaskSheet, type TaskSheetProps } from '../src/components/task/TaskSheet';

// The title field must not be controlled. A controlled `value` is written back
// into the native field on every render, and on iOS that write-back can land
// after keys the field has already taken but not yet reported, replacing them:
// a fast "Meet at 7-8pm" on a fresh form came out as "M". It is handed its
// text only when the form itself sets the title.

jest.useFakeTimers();

const plan = { id: 'p1', title: 'Fitness', emoji: '🏃', color: 'emerald', items: [] } as unknown as Plan;

function props(over: Partial<TaskSheetProps> = {}): TaskSheetProps {
  return {
    mode: 'create',
    plans: [plan],
    categories: [],
    onCreateCategory: () => 'c1',
    activeDay: 'monday',
    isOpen: true,
    onClose: () => {},
    onSave: () => {},
    ...over,
  };
}

const metrics = { frame: { x: 0, y: 0, width: 440, height: 956 }, insets: { top: 62, left: 0, right: 0, bottom: 34 } };
const inApp = (element: React.ReactElement) => <SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>;

// Sheets take turns (lib/modalTurn, module-level): each test's sheet is
// unmounted and its dismissal window let pass before the next one opens.
let mounted: ReactTestRenderer.ReactTestRenderer | null = null;
afterEach(() => {
  ReactTestRenderer.act(() => mounted?.unmount());
  mounted = null;
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(5000);
  });
});

function render(element: React.ReactElement) {
  let root!: ReactTestRenderer.ReactTestRenderer;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(inApp(element));
  });
  mounted = root;
  ReactTestRenderer.act(() => {
    jest.runOnlyPendingTimers();
  });
  return root;
}

const titleInput = (root: ReactTestRenderer.ReactTestRenderer) =>
  root.root.find((node) => node.props.accessibilityLabel === 'Task name' && typeof node.props.onChangeText === 'function');

test('the title field is uncontrolled while typing', () => {
  const root = render(<TaskSheet {...props()} />);
  const before = titleInput(root);
  expect(before.props.value).toBeUndefined();
  expect(before.props.defaultValue).toBe('');

  ReactTestRenderer.act(() => before.props.onChangeText('M'));
  ReactTestRenderer.act(() => titleInput(root).props.onChangeText('Meet at 7-8pm'));

  const after = titleInput(root);
  expect(after.props.value).toBeUndefined();
  // Typing never feeds text back down to the native field.
  expect(after.props.defaultValue).toBe('');
});

test('the typed title is what gets saved', () => {
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, initialStartTime: '19:00', initialEndTime: '20:00' })} />);
  // No time words in it: the form turns "at 7-8pm" into the task's time and
  // keeps "Meet" as the title, which is a different behaviour from this one.
  ReactTestRenderer.act(() => titleInput(root).props.onChangeText('Meet Sam for coffee'));
  ReactTestRenderer.act(() => titleInput(root).props.onSubmitEditing());
  expect(onSave.mock.calls[0][0].taskDraft.title).toBe('Meet Sam for coffee');
});

test('opening the form for a task hands the field that task’s title', () => {
  const task = { id: 't1', planId: 'p1', title: 'Long run', startTime: '7:00 AM', endTime: '8:00 AM' } as unknown as TaskSheetProps['task'];
  const root = render(<TaskSheet {...props({ mode: 'edit', task, isOpen: false })} />);
  ReactTestRenderer.act(() => root.update(inApp(<TaskSheet {...props({ mode: 'edit', task, isOpen: true })} />)));
  ReactTestRenderer.act(() => {
    jest.runOnlyPendingTimers();
  });
  expect(titleInput(root).props.defaultValue).toBe('Long run');
});

test('removing a typed time never brings back another title’s guessed time', () => {
  const gym = { id: 'gym', title: 'Gym', planId: 'p1', startTime: '06:00 AM', endTime: '07:00 AM', subtasks: [] };
  const activities = { monday: [gym], wednesday: [gym] } as unknown as TaskSheetProps['activities'];
  const onSave = jest.fn();
  const root = render(<TaskSheet {...props({ onSave, activities })} />);
  const type = (text: string) => {
    ReactTestRenderer.act(() => titleInput(root).props.onChangeText(text));
    ReactTestRenderer.act(() => {
      jest.advanceTimersByTime(500);
    });
  };
  type('Gym'); // guesses Gym's 6–7 AM
  type('Gym 6-7pm'); // a typed time takes over
  type('Run 6-7pm'); // a different title: the Gym guess is dropped
  type('Run'); // the typed time goes: back to the blank time, not Gym's
  ReactTestRenderer.act(() => titleInput(root).props.onSubmitEditing());
  const saved = onSave.mock.calls[0]?.[0]?.taskDraft;
  expect(saved?.startTime).not.toBe('06:00 AM');
});

test('"Fill in from title" needs no model, and ✕ puts the form back', () => {
  const root = render(<TaskSheet {...props()} />);
  const press = (match: (n: ReactTestRenderer.ReactTestInstance) => boolean) =>
    ReactTestRenderer.act(() => root.root.find((n) => typeof n.props.onPress === 'function' && match(n)).props.onPress());
  const shown = () => JSON.stringify(root.toJSON());

  ReactTestRenderer.act(() => titleInput(root).props.onChangeText('gym'));
  expect(shown()).not.toContain('Fill in from title');
  ReactTestRenderer.act(() => titleInput(root).props.onChangeText('gym tomorrow 7am for an hour'));
  press((n) => n.props.testID === 'ai-fill');
  expect(shown()).toContain('Tomorrow · 7:00 AM · 60 min');
  expect(titleInput(root).props.defaultValue).toBe('Gym');

  press((n) => n.props.accessibilityLabel === 'Undo fill from title');
  expect(titleInput(root).props.defaultValue).toBe('gym tomorrow 7am for an hour');
  expect(shown()).toContain('Fill in from title');
});
