/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { emptySchedule } from '@planr/core/lib/scheduleMigrate';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { useScheduleDB, type ScheduleDB } from '../src/lib/useScheduleDB';
import { storage } from '../src/storage/mmkv';

type Snapshot = { uid: string; schedule: Schedule; lastUpdated: number; pushed?: boolean };
const mockCloud: { send?: (snapshot: Snapshot) => boolean } = {};

jest.mock('../src/contexts/AuthProvider', () => ({ useAuth: () => ({ user: { uid: 'u1' }, authLoading: false }) }));
jest.mock('../src/lib/cloudSync', () => ({
  mergeCloudIfNewer: jest.fn(),
  noteLatestSchedule: jest.fn(),
  onCloudMerge: (fn: (snapshot: Snapshot) => boolean) => {
    mockCloud.send = fn;
    return () => {};
  },
  queueSync: jest.fn(),
}));

const KEY = 'schedule-record:user:u1:data';
const plan = (id: string, title: string) => ({ id, title, category: 'health', emoji: 'run', color: 'emerald', items: [] });
const rename = (id: string, title: string) => (schedule: Schedule): Schedule => ({
  ...schedule,
  plans: schedule.plans.map((p) => (p.id === id ? { ...p, title } : p)),
});
const titles = (schedule: Schedule) => schedule.plans.map((p) => p.title);

let app!: ScheduleDB;
let root!: ReactTestRenderer.ReactTestRenderer;

async function open() {
  jest.useFakeTimers({ now: new Date('2026-11-24T09:00:00') });
  storage.set(KEY, JSON.stringify({ ...emptySchedule(), plans: [plan('race', 'Sample race'), plan('book', 'Sample book')] }));
  const App = () => {
    app = useScheduleDB();
    return null;
  };
  // Async: opening also asks the (stand-in) cloud for a newer copy.
  await ReactTestRenderer.act(async () => {
    root = ReactTestRenderer.create(<App />);
  });
}
afterEach(() => ReactTestRenderer.act(() => root.unmount()));

/** The sync engine hands back a merge it already pushed, renamed later than anything here. */
function cloudPushedRename() {
  const later = Math.floor(Date.now() / 1000) + 60;
  const merged = rename('race', 'Renamed elsewhere')(app.schedule);
  const pushed = { ...merged, syncMeta: { updated: { ...merged.syncMeta?.updated, 'p|race': later } } };
  mockCloud.send!({ uid: 'u1', schedule: pushed, lastUpdated: Date.now() + 60_000, pushed: true });
}

const stored = () => titles(JSON.parse(storage.getString(KEY)!));

test('an edit made as a merge this device pushed comes back is saved too', async () => {
  await open();
  // Renders wait for `act` to end, so both changes reach the same one.
  ReactTestRenderer.act(() => {
    cloudPushedRename();
    app.setSchedule(rename('book', 'My book'));
  });
  ReactTestRenderer.act(() => {
    jest.advanceTimersByTime(500);
  });

  expect(titles(app.schedule)).toEqual(['Renamed elsewhere', 'My book']);
  expect(stored()).toEqual(['Renamed elsewhere', 'My book']);
});

test("a save already waiting doesn't put back what a pushed merge just saved", async () => {
  await open();
  ReactTestRenderer.act(() => app.setSchedule(rename('race', 'My race')));
  ReactTestRenderer.act(() => {
    cloudPushedRename();
    jest.advanceTimersByTime(500);
  });

  expect(titles(app.schedule)[0]).toBe('Renamed elsewhere');
  expect(stored()[0]).toBe('Renamed elsewhere');
});
