/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import GoalFormSheet from '../src/components/goal/GoalFormSheet';
import { GoalDirectionPicker } from '../src/components/plan/TrackerEditForm';
import { PlanDateFields } from '../src/components/plan/planFormShared';
import HealthBadge from '../src/components/ui/HealthBadge';

// The iOS sheet is the system's own, which Jest doesn't have.
jest.mock('../src/components/ui/BottomSheet', () => {
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ children, footer, fullHeight, open }: { children: React.ReactNode; footer: React.ReactNode; fullHeight?: boolean; open: boolean }) =>
      open ? (
        <View testID="sheet" accessibilityHint={fullHeight ? 'full height' : 'auto'}>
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
const field = (label: string) => root.root.find((n) => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function' && typeof n.type !== 'string');
const type = (label: string, text: string) => ReactTestRenderer.act(() => field(label).props.onChangeText(text));
const radio = (label: string) => root.root.findAll((n) => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function' && textOf(n) === label)[0];

const schedule = { goals: [], plans: [], progressTrackers: [], metricEntries: [], milestones: [], activities: {} } as unknown as Schedule;

test('the goal form is full height, and return on the title only closes the keyboard', () => {
  const setSchedule = jest.fn();
  const onClose = jest.fn();
  render(<GoalFormSheet open onClose={onClose} schedule={schedule} setSchedule={setSchedule} />);
  expect(root.root.findAllByProps({ testID: 'sheet' })[0].props.accessibilityHint).toBe('full height');

  type('Goal title', 'Get lighter');
  ReactTestRenderer.act(() => field('Goal title').props.onSubmitEditing?.());
  expect(setSchedule).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

test("a new tracker's direction follows the figures until one is picked", () => {
  render(<GoalFormSheet open onClose={() => {}} schedule={schedule} setSchedule={() => {}} />);
  type('Goal title', 'Get lighter');
  expect(textOf(root.root)).toContain('Add something you can check');
  ReactTestRenderer.act(() => radio('Reach a number').props.onPress());
  expect(textOf(root.root)).not.toContain('Add something you can check');

  type('Start, optional', '82');
  type('Number to reach', '72,5');
  expect(radio('Decreasing is good').props.accessibilityState.checked).toBe(true);
  ReactTestRenderer.act(() => radio('Increasing is good').props.onPress());
  type('Number to reach', '70');
  expect(radio('Increasing is good').props.accessibilityState.checked).toBe(true);
});

test('an unsafe target, length and unit together get a warning in the form', () => {
  const goal = { id: 'g', title: 'Get lighter', status: 'active', startDate: '2026-12-20', targetDate: '2027-01-31', target: { kind: 'metric', trackerId: 'w', value: 70, direction: 'decrease_good' } };
  const tracker = { id: 'w', goalId: 'g', title: 'Weight', type: 'number', unit: 'kg', startingValue: 90, goalValue: 70, goalDirection: 'decrease_good' };
  const withGoal = { ...schedule, goals: [goal], progressTrackers: [tracker] } as unknown as Schedule;
  jest.setSystemTime(new Date('2026-12-20T09:00:00'));
  render(<GoalFormSheet open onClose={() => {}} schedule={withGoal} setSchedule={() => {}} goal={withGoal.goals[0]} />);
  expect(textOf(root.root)).toContain("Losing 20 kg in 6 weeks isn't safe");
  type('Number to reach (kg)', '86');
  expect(textOf(root.root)).not.toContain("isn't safe");
});

test('the end date error sits in the end date column, on a marked field', () => {
  const error = 'Pick an end date.';
  render(<PlanDateFields startDate="2026-12-20" endDate="" onChange={() => {}} error={error} />);
  const columns = root.root.findAll((n) => n.props.className === 'flex-1' && typeof n.type !== 'string' && textOf(n).includes(' date'));
  expect(columns.filter((n) => textOf(n).includes(error)).every((n) => textOf(n).startsWith('End date'))).toBe(true);
  expect(textOf(root.root).split(error)).toHaveLength(2);
  const button = (label: string) => root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
  expect(button('End date').props.className).toContain('border-rose-600');
  expect(button('End date').props.accessibilityHint).toContain(error);
  expect(button('Start date').props.className).not.toContain('border-rose-600');
});

test('the health badge is named by its text alone', () => {
  render(<HealthBadge health="off_track" />);
  expect(textOf(root.root)).toBe('Off track');
  expect(root.root.findAll((n) => n.props.accessibilityLabel === 'Off track')).toHaveLength(0);
});

test('a goal whose plans are all on hold has a badge that says Paused', () => {
  render(<HealthBadge health="paused" />);
  expect(textOf(root.root)).toBe('Paused');
});

test('the goal direction buttons are 44pt and say which is chosen', () => {
  render(<GoalDirectionPicker value="decrease_good" onChange={() => {}} />);
  const buttons = root.root.findAll((n) => n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function' && !!n.props.className);
  expect(buttons.map((n) => [textOf(n), n.props.accessibilityState.selected])).toEqual([
    ['Increasing is good', false],
    ['Decreasing is good', true],
  ]);
  expect(buttons.every((n) => n.props.className.includes('min-h-11'))).toBe(true);
});
