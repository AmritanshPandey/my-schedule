/** The iPhone's first question: the answer makes one goal with its plan inside. */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import FirstPlanCard from '../src/components/onboarding/FirstPlanCard';
import { emptySchedule } from '@planr/core/lib/scheduleMigrate';
import type { Schedule } from '@planr/core/lib/scheduleTypes';

test('an answer in your own words becomes a goal', async () => {
  let schedule: Schedule = emptySchedule();
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(
      <FirstPlanCard onStart={(update) => { schedule = update(schedule); }} onRun5k={jest.fn()} onDismiss={jest.fn()} />,
    );
  });
  const field = (label: string) => tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function')[0];
  const press = (label: string) => {
    const button = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.children === label)[0];
    return act(async () => { button.props.onPress(); });
  };
  expect(JSON.stringify(tree.toJSON())).toContain('It becomes a goal, with something to do today.');

  await act(async () => { field('What you want to get done').props.onChangeText('Plan the wedding'); });
  await press('Continue');
  await act(async () => { field('One small step for today').props.onChangeText('List three venues'); });
  await press('Start');

  expect(schedule.goals.map((g) => g.title)).toEqual(['Plan the wedding']);
  expect(schedule.plans.map((p) => p.goalId)).toEqual([schedule.goals[0].id]);
});
