/**
 * When the iPhone's sync engine tries again after a failure. The website's
 * engine has the same tests in tests/cloudSyncRetry.test.mjs.
 *
 * @format
 */

import { AppState } from 'react-native';
import { emptySchedule } from '@planr/core/lib/scheduleMigrate';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import * as engine from '../src/lib/cloudSync';
import { storage } from '../src/storage/mmkv';

type CloudDoc = { schedule: Schedule; lastUpdated: number; rev: number };
type Ref = { path: string };
const mockCloud = { docs: new Map<string, CloudDoc>(), onPush: async () => {} };

jest.mock('../src/lib/firebase', () => ({ db: {}, auth: {} }));
jest.mock('../src/lib/errorLog', () => ({ logError: () => {} }));
jest.mock('firebase/firestore', () => {
  const path = (...parts: unknown[]) => ({ path: parts.slice(1).join('/') });
  const snap = (ref: Ref) => ({ exists: () => mockCloud.docs.has(ref.path), data: () => mockCloud.docs.get(ref.path) });
  return {
    doc: path,
    collection: path,
    serverTimestamp: () => 0,
    setDoc: async () => {},
    deleteDoc: async () => {},
    getDocs: async () => ({ docs: [] }),
    getDoc: async (ref: Ref) => snap(ref),
    runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<void>) => {
      const writes: [string, CloudDoc][] = [];
      await run({ get: async (ref: Ref) => snap(ref), set: (ref: Ref, data: CloudDoc) => writes.push([ref.path, data]) });
      if (writes.some(([key]) => key.endsWith('data/snapshot'))) await mockCloud.onPush();
      for (const [key, data] of writes) mockCloud.docs.set(key, data);
    },
  };
});

const version = (title: string): Schedule => ({
  ...emptySchedule(),
  plans: [{ id: 'plan', title, category: 'health', emoji: 'run', color: 'emerald', items: [] }],
} as unknown as Schedule);
const cloud = (uid = 'ana') => mockCloud.docs.get(`users/${uid}/data/snapshot`)?.schedule.plans[0].title ?? null;
let pushes: number;
let appState: (state: string) => void;
const fails = async () => { pushes++; throw new Error('no connection'); };
const works = async () => { pushes++; };
/** A push that waits until the test ends it. */
function held() {
  const push = { lands: () => {}, fails: () => {} };
  mockCloud.onPush = () => {
    pushes++;
    return new Promise<void>((resolve, reject) => {
      push.lands = resolve;
      push.fails = () => reject(new Error('no connection'));
    });
  };
  return push;
}
const settle = async () => { for (let i = 0; i < 100; i++) await Promise.resolve(); };
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, fn: (state: string) => void) => {
    appState = fn;
    return { remove: () => {} };
  }) as never);
  storage.clearAll();
  Object.assign(mockCloud, { docs: new Map(), onPush: works });
  engine.initSync('ana');
  await engine.mergeCloudIfNewer('ana', 0);
  pushes = 0;
});
afterEach(() => {
  engine.destroySync();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** `title` fails to sync, and so do the retries before number `due`, which is next. */
async function failUntilRetry(due: number, title: string) {
  mockCloud.onPush = fails;
  await engine.flushNow(version(title));
  for (const delay of [5_000, 15_000].slice(0, due - 1)) await wait(delay);
  expect(pushes).toBe(due);
}

test('a retry that comes due during a newer sync never puts the older schedule back', async () => {
  await failUntilRetry(1, 'one');
  // Another device's work comes in, and is being synced when the retry comes due.
  mockCloud.docs.set('users/ana/data/snapshot', { schedule: version('two'), lastUpdated: 5, rev: 1 });
  const stop = engine.onCloudMerge(() => true);
  expect(await engine.mergeCloudIfNewer('ana', 0)).toBe('merged');
  stop();
  const push = held();
  const syncing = engine.flushNow(version('two'));
  await settle();
  await wait(5_000);
  push.lands();
  await syncing;
  mockCloud.onPush = works;
  appState('background');
  await settle();
  await wait(60_000);
  expect(cloud()).toBe('two');
});

test.each([[1, 5_000], [2, 15_000], [3, 45_000]])(
  'a sync that fails after retry %i came due during it is retried, with its own schedule',
  async (due, delay) => {
    await failUntilRetry(due, 'older');
    const push = held();
    const syncing = engine.flushNow(version('newest'));
    await settle();
    await wait(delay);
    push.fails();
    await syncing;
    mockCloud.onPush = works;
    await wait(delay - 1);
    expect(cloud()).toBeNull();
    await wait(1);
    expect(cloud()).toBe('newest');
  },
);

test('a retry that comes due after an edit reset the count still leaves a delay before the next', async () => {
  await failUntilRetry(1, 'older');
  const push = held();
  engine.queueSync(version('newest'));
  const syncing = engine.flushNow(version('newest'));
  await settle();
  await wait(5_000);
  push.fails();
  await syncing;
  mockCloud.onPush = works;
  await wait(4_999);
  expect(cloud()).toBeNull();
  await wait(1);
  expect(cloud()).toBe('newest');
});

test('without a connection the retries stop after three', async () => {
  await failUntilRetry(1, 'one');
  for (let i = 0; i < 20; i++) await wait(60_000);
  expect(pushes).toBe(4);
});

test('a retry due for one account does nothing after a switch to another', async () => {
  await failUntilRetry(3, "ana's");
  engine.initSync('bo');
  await engine.mergeCloudIfNewer('bo', 0);
  await wait(60_000);
  expect(pushes).toBe(3);
  // And bo has all three retries.
  await engine.flushNow(version("bo's"));
  for (let i = 0; i < 5; i++) await wait(60_000);
  expect(pushes).toBe(7);
  expect(cloud('bo')).toBeNull();
});
