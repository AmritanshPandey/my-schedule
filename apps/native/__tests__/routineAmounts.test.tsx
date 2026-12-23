/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Ritual } from '@planr/core/lib/scheduleTypes';
import RitualSheet from '../src/components/activity/RitualSheet';
import RoutineDetailView from '../src/components/activity/RoutineDetailView';

// The iOS sheet is the system's own, which Jest doesn't have.
jest.mock('../src/components/ui/BottomSheet', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ children, footer, open }: { children: React.ReactNode; footer: React.ReactNode; open: boolean }) =>
      open ? (
        <View>
          {children}
          {footer}
        </View>
      ) : null,
    SheetHeaderSlotContext: jest.requireActual('react').createContext(null),
  };
});

jest.useFakeTimers();

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
let root: ReactTestRenderer.ReactTestRenderer;
function render(element: React.ReactElement) {
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>);
  });
}
afterEach(() => ReactTestRenderer.act(() => root.unmount()));

type Node = ReactTestRenderer.ReactTestInstance;
const textOf = (node: Node): string => node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('');
const type = (label: string, text: string) =>
  ReactTestRenderer.act(() =>
    root.root
      .findAll((n) => (n.props.accessibilityLabel === label || n.props.placeholder === label) && typeof n.props.onChangeText === 'function')[0]
      .props.onChangeText(text),
  );
const press = (label: string) =>
  ReactTestRenderer.act(() =>
    root.root.findAll((n) => typeof n.props.onPress === 'function' && (n.props.accessibilityLabel === label || textOf(n) === label))[0].props.onPress(),
  );

const ritual = { id: 'r1', title: 'Water', time: '08:00', anyTime: true, trackingType: 'quantity', target: 2, unit: 'l' } as unknown as Ritual;
const none = () => {};

test("a routine's goal takes a comma for decimals, and asks again for what it can't read", () => {
  const onSave = jest.fn();
  render(<RitualSheet open initial={ritual} onClose={none} onSave={onSave} />);
  for (const bad of ['10,000', 'abc', '0']) {
    type('Target', bad);
    press('Save routine');
    expect(onSave).not.toHaveBeenCalled();
    expect(textOf(root.root)).toContain(bad === '0' ? 'Enter an amount above 0.' : 'Enter a plain number');
  }
  type('Target', '7,5');
  expect(textOf(root.root)).not.toContain('Enter a');
  press('Save routine');
  expect(onSave.mock.calls[0][0].target).toBe(7.5);
});

test('a goal left blank, or hidden by another kind of tracking, never blocks the save', () => {
  const onSave = jest.fn();
  render(<RitualSheet open initial={ritual} onClose={none} onSave={onSave} />);
  type('Target', '');
  press('Save routine');
  expect(onSave.mock.calls[0][0].target).toBeUndefined();
  type('Target', 'abc');
  press('Just mark done');
  press('Save routine');
  expect(onSave).toHaveBeenCalledTimes(2);
});

test("an amount logged by hand takes a comma, and asks again for what it can't read", () => {
  const onLogAmount = jest.fn();
  render(
    <RoutineDetailView
      ritual={ritual} ritualCompletions={[]} onLogAmount={onLogAmount}
      onBack={none} onMarkDone={none} onUnmarkDone={none} onUndoLastLog={none} onRemoveLog={none} onToggleStep={none} onEdit={none} onDelete={none}
    />,
  );
  type('Other amount', '10,000');
  press('Log other amount');
  expect(onLogAmount).not.toHaveBeenCalled();
  expect(textOf(root.root)).toContain('Enter a plain number');
  type('Other amount', '7,5');
  expect(textOf(root.root)).not.toContain('Enter a plain number');
  press('Log other amount');
  expect(onLogAmount).toHaveBeenCalledWith(7.5);
});
