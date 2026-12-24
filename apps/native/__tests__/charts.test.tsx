/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import type { WeekDayStatus } from '@planr/core/lib/overview';
import type { MetricEntry } from '@planr/core/lib/scheduleTypes';
import type { TrackerStat } from '@planr/core/lib/trackerStats';
import ProgressChart from '../src/components/ProgressChart';
import WeekDayBars from '../src/components/overview/WeekDayBars';
import TrackerChart from '../src/components/tracking/TrackerChart';

// A chart has more points than labels, so tapping one has to say what it is.

let mounted: ReactTestRenderer.ReactTestRenderer | null = null;
afterEach(() => {
  ReactTestRenderer.act(() => mounted?.unmount());
  mounted = null;
});
const render = (node: React.ReactElement) => {
  ReactTestRenderer.act(() => { mounted = ReactTestRenderer.create(node); });
  return mounted!.root;
};
// By what it does, not its type: NativeWind wraps Pressable. The outermost match is ours.
const pressables = (root: ReactTestRenderer.ReactTestInstance) =>
  root.findAll((n) => typeof n.props.onPress === 'function' && !!n.props.accessibilityLabel, { deep: false });
const chartOf = (root: ReactTestRenderer.ReactTestInstance) => pressables(root)[0];
const layout = (root: ReactTestRenderer.ReactTestInstance) =>
  ReactTestRenderer.act(() => chartOf(root).props.onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 184 } } }));
const tap = (root: ReactTestRenderer.ReactTestInstance, locationX: number) =>
  ReactTestRenderer.act(() => chartOf(root).props.onPress({ nativeEvent: { locationX } }));
const text = () => JSON.stringify(mounted!.toJSON());

test('tapping the plan chart reads the nearest entry, and tapping it again lets go', () => {
  const entries = [
    { id: 'a', date: '2026-11-01', value: 20 },
    { id: 'b', date: '2026-11-08', value: 24.5 },
    { id: 'c', date: '2026-11-15', value: 30 },
  ] as unknown as MetricEntry[];
  const root = render(<ProgressChart entries={entries} color="orange" metric={{ name: 'Long run', unit: 'km' }} goalValue={35} />);
  layout(root);
  expect(chartOf(root).props.accessibilityLabel).toBe('Long run chart, target 35 km');
  expect(text()).toContain('Target 35');
  expect(text()).not.toContain('"24.5 km"');

  tap(root, 180);
  expect(chartOf(root).props.accessibilityValue.text).toBe('24.5 km on Nov 8');
  expect(text()).toContain('"24.5 km"');

  tap(root, 180);
  expect(chartOf(root).props.accessibilityValue.text).toBe('30 km on Nov 15');
});

test('the week says each day in words, not only in colour', () => {
  const day = (over: Partial<WeekDayStatus>) => ({ day: 'monday', label: 'Mon', dateISO: '2026-11-23', isToday: false, isFuture: false, total: 5, done: 5, partial: 0, missed: 0, credit: 5, pct: 100, ...over }) as WeekDayStatus;
  const opened: string[] = [];
  const root = render(<WeekDayBars days={[day({}), day({ day: 'tuesday', label: 'Tue', dateISO: '2026-11-24', done: 0, credit: 0, pct: 0, missed: 5 })]} onOpenDay={(d) => opened.push(d)} />);
  const [mon, tue] = pressables(root);
  expect(mon.props.accessibilityLabel).toBe('Mon: 5 of 5 done');
  expect(tue.props.accessibilityLabel).toBe('Tue: 0 of 5 done, 5 missed');
  ReactTestRenderer.act(() => tue.props.onPress());
  expect(opened).toEqual(['2026-11-24']);
});

test("a day that hasn't come shows what's planned, not a zero", () => {
  const thu = { day: 'thursday', label: 'Thu', dateISO: '2026-11-26', isToday: false, isFuture: true, total: 4, done: 0, partial: 0, missed: 0, credit: 0, pct: 0 } as WeekDayStatus;
  const root = render(<WeekDayBars days={[thu]} onOpenDay={() => {}} />);
  expect(pressables(root)[0].props.accessibilityLabel).toBe('Thu: 4 planned');
  expect(text()).not.toContain('0/4');
});

test('tapping a tracker reads the nearest entry in its own unit', () => {
  const points = [
    { date: '2026-11-01', value: 10 },
    { date: '2026-11-11', value: 12.5 },
    { date: '2026-11-21', value: 14 },
  ];
  const stat = { tracker: { id: 't', name: 'Pull-ups', unit: 'reps' }, points, latestValue: 14, entryCount: 3, isDaily: false, todayTotal: 0 } as unknown as TrackerStat;
  const root = render(<TrackerChart stat={stat} path={null} />);
  layout(root);
  tap(root, 160);
  expect(chartOf(root).props.accessibilityValue.text).toBe('12.5 reps on Nov 11');
  expect(text()).toContain('"12.5 reps"');
});
