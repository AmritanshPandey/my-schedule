/** The iPhone's Needs attention card: missed tasks go to today in one tap. */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { CatchUp } from '@planr/core/lib/catchUp';
import type { MissedTask, NeedsAttention } from '@planr/core/lib/needsAttention';
import { AttentionCard } from '../src/components/overview/MobileOverviewCards';

const row = (id: string): MissedTask => ({ task: { id, title: id, startTime: '08:00 AM', endTime: '08:30 AM', planId: '' }, plan: null, dateISO: '2026-11-24', daysAgo: 1 });
const missedTasks = [row('Pay rent'), row('Easy run')];
const data: NeedsAttention = { atRiskRituals: [], unreliableSlotTasks: [], atRiskMilestones: [], overdueMilestones: [], missedTasks, total: missedTasks.length };
const nothing = () => {};

async function card(catchUp: CatchUp | null, onCatchUp = nothing) {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(
      <AttentionCard data={data} catchUp={catchUp} onCatchUp={onCatchUp} onNavigate={nothing} onHandleMissed={nothing} onAdaptMilestone={nothing} onReviewUnreliableSlot={nothing} onClearAll={nothing} onDismissOne={nothing} />,
    );
  });
  return tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.children === 'Move 2 missed to today');
}

test('the button says how many will move, and moves them', async () => {
  const onCatchUp = jest.fn();
  const [button] = await card({ count: 2, alreadyThere: 0 }, onCatchUp);
  await act(async () => { button.props.onPress(); });
  expect(onCatchUp).toHaveBeenCalledTimes(1);
});

test('no button when there is nothing to move', async () => {
  expect(await card(null)).toHaveLength(0);
});
