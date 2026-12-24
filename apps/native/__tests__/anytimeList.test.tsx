import ReactTestRenderer from 'react-test-renderer';
import { Text as RNText } from 'react-native';
import type { AllDayItem } from '@planr/core/lib/allDayItems';
import type { Task } from '@planr/core/lib/scheduleTypes';
import IOSAnytimeList from '../src/components/ios/IOSAnytimeList';

const item = (id: string, state: AllDayItem['state'] = 'incomplete', over: Partial<AllDayItem> = {}): AllDayItem => ({
  task: { id, title: id, startTime: '05:00 AM', endTime: '09:00 PM', planId: '', allDay: true } as Task,
  category: null,
  state,
  checkableIds: [`${id}-step`],
  ...over,
});

let root: ReactTestRenderer.ReactTestRenderer;
const render = (items: AllDayItem[], isToday = true) => {
  const calls = { onToggle: jest.fn(), onOpen: jest.fn(), onLog: jest.fn() };
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<IOSAnytimeList items={items} routines={[]} isToday={isToday} {...calls} />);
  });
  return calls;
};
const find = (label: string) => root.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');
const press = (label: string) => ReactTestRenderer.act(() => find(label)[0].props.onPress());
const text = () => root.root.findAllByType(RNText).map((n) => [n.props.children].flat(5).filter((c) => typeof c === 'string').join('')).join('|');
afterEach(() => ReactTestRenderer.act(() => root.unmount()));

test('the circle ticks, the name opens, and Log logs', () => {
  const calls = render([item('Call the bank'), item('Water', 'incomplete', { amount: { logged: 0.5, target: 2, unit: 'L' } })]);
  press('Mark done: Call the bank');
  expect(calls.onToggle).toHaveBeenCalledWith('Call the bank', ['Call the bank-step']);
  expect(calls.onOpen).not.toHaveBeenCalled();
  press('Call the bank');
  expect(calls.onOpen.mock.calls[0][0].id).toBe('Call the bank');
  press('Log Water, 0.5 of 2 L so far');
  expect(calls.onLog.mock.calls[0][0].id).toBe('Water');
});

test('finished ones fold into one line that opens', () => {
  render([item('Call the bank'), item('Pay rent', 'completed')]);
  expect(text()).toContain('1/2');
  expect(find('Mark not done: Pay rent')).toHaveLength(0);
  const fold = root.root.findAll((n) => n.props.accessibilityState?.expanded === false && typeof n.props.onPress === 'function')[0];
  ReactTestRenderer.act(() => fold.props.onPress());
  expect(find('Mark not done: Pay rent').length).toBeGreaterThan(0);
});

test('another day shows every row and ticks nothing', () => {
  render([item('Call the bank'), item('Pay rent', 'completed'), item('Read', 'missed')], false);
  expect(find('Pay rent, done').length).toBeGreaterThan(0);
  expect(find('Read, missed').length).toBeGreaterThan(0);
  const circle = root.root.findAll((n) => n.props.accessibilityLabel === 'Mark done: Call the bank' && n.props.disabled !== undefined)[0];
  expect(circle.props.disabled).toBe(true);
});
