/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { emptySchedule } from '@planr/core/lib/scheduleMigrate';
import IOSScheduleApp from '../src/components/ios/IOSScheduleApp';
import { AuthProvider } from '../src/contexts/AuthProvider';
import { storage } from '../src/storage/mmkv';

jest.useFakeTimers();

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } };
const RECORD = 'schedule-record:guest:data';

test('a plan is paused and resumed from its page on the phone', async () => {
  storage.set(RECORD, JSON.stringify({ ...emptySchedule(), plans: [{ id: 'cut', title: 'Summer cut', emoji: '', items: [] }] }));
  let root!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(
      <SafeAreaProvider initialMetrics={metrics}>
        <AuthProvider>
          <IOSScheduleApp />
        </AuthProvider>
      </SafeAreaProvider>,
    );
  });
  await ReactTestRenderer.act(async () => {
    jest.advanceTimersByTime(5000);
  });
  const buttons = (label: string | RegExp) =>
    root.root.findAll((n) => {
      const name = n.props.accessibilityLabel ?? n.props.label;
      return typeof n.props.onPress === 'function' && typeof name === 'string' && (typeof label === 'string' ? name === label : label.test(name));
    });
  const press = async (label: string | RegExp) => {
    await ReactTestRenderer.act(async () => buttons(label)[0].props.onPress());
    // Saves are debounced.
    await ReactTestRenderer.act(async () => {
      jest.advanceTimersByTime(2000);
    });
  };
  const saved = () => JSON.parse(storage.getString(RECORD)!).plans[0].status;

  await press('Goals');
  // The plan's card is read by its own words, so it has no label to press by.
  const card = root.root.findAll((n) => typeof n.props.onPress === 'function' && n.findAll((c) => c.props.children === 'Summer cut').length > 0);
  await ReactTestRenderer.act(async () => card[card.length - 1].props.onPress());
  expect(buttons('Resume plan')).toHaveLength(0);
  await press('Pause plan');
  expect(saved()).toBe('paused');
  expect(buttons('Pause plan')).toHaveLength(0);
  expect(root.root.findAll((n) => n.props.children === 'Paused').length).toBeGreaterThan(0);
  await press('Resume plan');
  expect(saved()).toBe('active');
  expect(buttons('Pause plan').length).toBeGreaterThan(0);
  await ReactTestRenderer.act(async () => root.unmount());
});
