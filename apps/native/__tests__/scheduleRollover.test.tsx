/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { emptySchedule } from '@planr/core/lib/scheduleMigrate';
import { useScheduleDB, type ScheduleDB } from '../src/lib/useScheduleDB';
import { storage } from '../src/storage/mmkv';

jest.mock('../src/contexts/AuthProvider', () => ({ useAuth: () => ({ user: null, authLoading: false }) }));
jest.mock('../src/lib/cloudSync', () => ({
  mergeCloudIfNewer: jest.fn(),
  noteLatestSchedule: jest.fn(),
  onCloudMerge: () => () => {},
  queueSync: jest.fn(),
}));

test('an edit made as the day rolls over keeps the rollover', () => {
  jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00') });
  const seed = { ...emptySchedule(), preferences: { dayStartTime: '05:00', lastRolloverISO: '2026-11-24' } };
  storage.set('schedule-record:guest:data', JSON.stringify(seed));
  let app!: ScheduleDB;
  let root!: ReactTestRenderer.ReactTestRenderer;
  const App = () => {
    app = useScheduleDB();
    return null;
  };
  ReactTestRenderer.act(() => {
    root = ReactTestRenderer.create(<App />);
  });

  jest.setSystemTime(new Date('2026-11-25T09:00:00'));
  // Renders wait for `act` to end, so the edit always lands before the tick's is shown.
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(60_000);
    app.setSchedule((prev) => ({ ...prev, preferences: { ...prev.preferences, dayStartTime: '06:00' } }));
  });

  expect(app.schedule.preferences).toMatchObject({ dayStartTime: '06:00', lastRolloverISO: '2026-11-25' });
  ReactTestRenderer.act(() => root.unmount());
});
