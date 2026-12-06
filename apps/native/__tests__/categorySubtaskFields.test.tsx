/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { TaskCategory } from '@planr/core/lib/scheduleTypes';
import CategorySheet, { type CategoryDraft } from '../src/components/category/CategorySheet';

// Press the control showing `text`: find the host Text with exactly that text
// and walk up to its nearest pressable parent. Searching children by text
// instead breaks when styled wrappers nest the same text at several levels.
const pressableWithText = (root: ReactTestRenderer.ReactTestRenderer, text: string) => {
  const texts = root.root.findAll(
    (n) => (n.type as unknown) === 'Text' && ([] as unknown[]).concat(n.props.children).join('') === text,
  );
  let node: ReactTestRenderer.ReactTestInstance | null = texts[texts.length - 1] ?? null;
  while (node && typeof node.props.onPress !== 'function') node = node.parent;
  if (!node) throw new Error(`No pressable showing "${text}"`);
  return node;
};

jest.useFakeTimers();

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const gym: TaskCategory = { id: 'c1', title: 'Gym', icon: 'barbell', color: 'orange' };

type Root = ReactTestRenderer.ReactTestRenderer;
let mounted: Root | null = null;
afterEach(() => {
  ReactTestRenderer.act(() => mounted?.unmount());
  mounted = null;
});

function render(category: TaskCategory, onSave: (d: CategoryDraft) => void): Root {
  let root!: Root;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}>
        <CategorySheet open category={category} onClose={() => {}} onSave={onSave} />
      </SafeAreaProvider>,
    );
  });
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(1000);
  });
  mounted = root;
  return root;
}
const sw = (root: Root, label: string) => root.root.findAll((n) => n.props.accessibilityLabel === label && n.props.accessibilityRole === 'switch')[0];
const checked = (root: Root, label: string) => sw(root, label).props.accessibilityState.checked;
const press = (root: Root, label: string) => ReactTestRenderer.act(() => sw(root, label).props.onPress());
const save = (root: Root) =>
  ReactTestRenderer.act(() => {
    pressableWithText(root, 'Save category').props.onPress();
  });

test('toggles start from the defaults and nothing is stored until one changes', () => {
  const onSave = jest.fn();
  const root = render(gym, onSave);
  expect(checked(root, 'Sets & reps')).toBe(true);
  expect(checked(root, 'Deadline')).toBe(false);
  save(root);
  expect(onSave.mock.calls[0][0].subtaskFields).toBeUndefined();
});

test('changing a toggle stores the list; sets & reps off turns progression off', () => {
  const onSave = jest.fn();
  const root = render(gym, onSave);
  press(root, 'Sets & reps');
  expect(checked(root, 'Increase over time')).toBe(false);
  expect(sw(root, 'Increase over time').props.accessibilityState.disabled).toBe(true);
  press(root, 'Deadline');
  save(root);
  expect(onSave.mock.calls[0][0].subtaskFields).toEqual(['time', 'weight', 'rest', 'deadline']);
});
