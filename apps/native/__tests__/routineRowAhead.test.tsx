/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { addDaysToISO, todayISO } from '@planr/core/lib/dateUtils';
import type { Ritual, RitualCompletion } from '@planr/core/lib/scheduleTypes';
import RoutineRow from '../src/components/activity/RoutineRow';

const ritual: Ritual = { id: 'g', title: 'Gym', time: '07:00' };
let root: ReactTestRenderer.ReactTestRenderer;
afterEach(() => ReactTestRenderer.act(() => root.unmount()));

/** The row's ring on a date, and the handlers it calls. */
function ring(selectedDateISO: string, ritualCompletions: RitualCompletion[] = []) {
  const onMarkDone = jest.fn();
  const onUnmarkDone = jest.fn();
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(
      <RoutineRow {...{ ritual, ritualCompletions, selectedDateISO, onMarkDone, onUnmarkDone }} onOpenDetail={jest.fn()} onDelete={jest.fn()} />,
    );
  });
  const node = root.root.findAll((n) => n.props.accessibilityRole === 'checkbox' && typeof n.props.onPress === 'function')[0];
  return { node, onMarkDone, onUnmarkDone };
}

test("a day that hasn't come can't be marked done", () => {
  expect(ring(addDaysToISO(todayISO(), 1)).node.props.disabled).toBe(true);
});

test('today can be marked done', () => {
  const { node, onMarkDone } = ring(todayISO());
  expect(node.props.disabled).toBe(false);
  ReactTestRenderer.act(() => node.props.onPress());
  expect(onMarkDone).toHaveBeenCalledWith('g', todayISO(), 100);
});

test('a mark already on a day ahead can be taken back', () => {
  const date = addDaysToISO(todayISO(), 1);
  const { node, onUnmarkDone } = ring(date, [{ ritualId: 'g', date }]);
  expect(node.props.disabled).toBe(false);
  ReactTestRenderer.act(() => node.props.onPress());
  expect(onUnmarkDone).toHaveBeenCalledWith('g', date);
});
