/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { SubtaskFieldKey } from '@planr/core/lib/scheduleTypes';
import type { SubtaskDraft } from '@planr/core/lib/subtaskDraft';
import SubtaskDraftRow from '../src/components/task/SubtaskDraftRow';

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
const STRENGTH: SubtaskFieldKey[] = ['time', 'setsReps', 'weight', 'rest', 'progression'];

type Root = ReactTestRenderer.ReactTestRenderer;
let mounted: Root | null = null;
afterEach(() => {
  ReactTestRenderer.act(() => mounted?.unmount());
  mounted = null;
});

function Harness({ initial, fields, showDeadline = true }: { initial: SubtaskDraft; fields: SubtaskFieldKey[]; showDeadline?: boolean }) {
  const [draft, setDraft] = React.useState(initial);
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <SubtaskDraftRow open onToggle={() => {}} draft={draft} fields={fields} showDeadline={showDeadline} onChange={(_, d) => setDraft(d)} onDelete={() => {}} />
    </SafeAreaProvider>
  );
}

function render(initial: SubtaskDraft, fields: SubtaskFieldKey[], showDeadline?: boolean): Root {
  let root!: Root;
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<Harness initial={initial} fields={fields} showDeadline={showDeadline} />);
  });
  mounted = root;
  return root;
}
const labelled = (root: Root, label: string) => root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.type === 'string');
const press = (root: Root, label: string) =>
  ReactTestRenderer.act(() => {
    root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0].props.onPress();
  });
const pressText = (root: Root, text: string) =>
  ReactTestRenderer.act(() => {
    pressableWithText(root, text).props.onPress();
  });
const draft = (over: Partial<SubtaskDraft> = {}): SubtaskDraft => ({ id: 's1', title: 'Squat', ...over });

test('a Time-only category row shows name and time only', () => {
  const root = render(draft(), ['time']);
  expect(labelled(root, 'Subtask name').length).toBeGreaterThan(0);
  expect(labelled(root, 'Subtask time (minutes or hours)').length).toBeGreaterThan(0);
  for (const l of ['Sets', 'Reps', 'Weight', 'Rest', 'Subtask detail', 'Subtask info', 'Quantity', 'Cost']) expect(labelled(root, l)).toHaveLength(0);
  expect(JSON.stringify(root.toJSON())).not.toContain('Deadline');
  expect(JSON.stringify(root.toJSON())).not.toContain('Increase over time');
});

test('a strength row shows sets, reps, weight and rest, with progression collapsed', () => {
  const root = render(draft(), STRENGTH);
  for (const l of ['Sets', 'Reps', 'Weight', 'Rest']) expect(labelled(root, l).length).toBeGreaterThan(0);
  const out = JSON.stringify(root.toJSON());
  expect(out).toContain('Increase over time');
  expect(out).not.toContain('Increase by');
});

test('+ Add field adds a deadline to one row', () => {
  const dateInputs = (root: Root) => root.root.findAll((n) => n.props.accessibilityHint === 'Deadline' && typeof n.type === 'string');
  const root = render(draft(), ['time']);
  expect(dateInputs(root)).toHaveLength(0);
  press(root, 'Add field');
  expect(dateInputs(root)).toHaveLength(0); // the menu chip is not the field
  pressText(root, 'Deadline');
  expect(dateInputs(root).length).toBeGreaterThan(0);
  // The menu closed and Deadline is no longer offered.
  expect(labelled(root, 'Add a field')).toHaveLength(0);
  expect(labelled(root, 'Add field').length).toBeGreaterThan(0);
});

test('a filled deadline shows even when the category hides it', () => {
  const root = render(draft({ deadline: '2026-12-10', deadlineScope: 'day' }), ['time']);
  expect(JSON.stringify(root.toJSON())).toContain('Dec');
  expect(JSON.stringify(root.toJSON())).toContain('Wk');
});

test('a value cleared from an added field keeps the field until the row re-opens', () => {
  const root = render(draft({ info: 'warm up' }), []);
  expect(labelled(root, 'Subtask info').length).toBeGreaterThan(0);
  ReactTestRenderer.act(() => {
    labelled(root, 'Subtask info')[0].props.onChangeText('');
  });
  expect(labelled(root, 'Subtask info').length).toBeGreaterThan(0);
});
