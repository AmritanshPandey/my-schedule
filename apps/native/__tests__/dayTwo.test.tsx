/**
 * The iPhone's day-two cards: one choice after days away, and a reminder
 * offered once, only when it could be delivered.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import ComebackCard from '../src/components/overview/ComebackCard';
import ReminderOffer from '../src/components/overview/ReminderOffer';
import * as reminders from '../src/lib/reminders';
import { storage } from '../src/storage/mmkv';
import { REMINDER_OFFER_KEY } from '@planr/core/lib/reminders';

const press = (tree: TestRenderer.ReactTestRenderer, label: string) => {
  const button = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.children === label)[0];
  return act(async () => { button.props.onPress(); });
};

async function offer(support: reminders.NotificationSupport) {
  jest.spyOn(reminders, 'notificationSupport').mockResolvedValue(support);
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<ReminderOffer />); });
  return tree;
}

beforeEach(() => {
  storage.delete(REMINDER_OFFER_KEY);
  reminders.setReminderSettings({ enabled: false });
});
afterEach(() => jest.restoreAllMocks());

test('coming back offers a start from today or a review', async () => {
  const onStart = jest.fn();
  const onReview = jest.fn();
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<ComebackCard comeback={{ missedCount: 3 }} onStart={onStart} onReview={onReview} />); });
  expect(JSON.stringify(tree.toJSON())).toContain('3 tasks slipped while you were away');
  await press(tree, 'Start from today');
  await press(tree, 'Review them');
  expect(onStart).toHaveBeenCalledTimes(1);
  expect(onReview).toHaveBeenCalledTimes(1);
});

test('turning reminders on asks for permission, then the offer is gone for good', async () => {
  jest.spyOn(reminders, 'requestNotificationPermission').mockResolvedValue('granted');
  const tree = await offer('default');
  await press(tree, 'Turn on reminders');
  expect(reminders.getReminderSettings().enabled).toBe(true);
  expect(tree.toJSON()).toBeNull();
  reminders.setReminderSettings({ enabled: false });
  expect((await offer('default')).toJSON()).toBeNull();
});

test('not now is remembered, and a phone that blocks notifications is not asked', async () => {
  expect((await offer('denied')).toJSON()).toBeNull();
  const tree = await offer('default');
  await press(tree, 'Not now');
  expect(reminders.getReminderSettings().enabled).toBe(false);
  expect((await offer('default')).toJSON()).toBeNull();
});
