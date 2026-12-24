/**
 * One account's schedule never reaches another on the iPhone, whatever was
 * still running when the account changed. The website has the same tests in
 * tests/accountSwitch.test.mjs.
 *
 * @format
 */

import React, { useEffect } from 'react';
import { AppState } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { MODEL_VERSION } from '@planr/core/lib/modelVersion';
import { emptySchedule } from '@planr/core/lib/scheduleMigrate';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import * as engine from '../src/lib/cloudSync';
import { useScheduleDB, type ScheduleDB } from '../src/lib/useScheduleDB';
import { SettingsView } from '../src/components/SettingsView';
import { storage } from '../src/storage/mmkv';

type CloudDoc = { schedule: Schedule; lastUpdated: number; rev: number };
type Ref = { path: string };
type Hook = (path: string) => Promise<void>;
const nothing: Hook = async () => {};
const mockCloud = { docs: new Map<string, CloudDoc>(), onRead: nothing, onWrite: nothing, onDelete: nothing, onList: nothing };
const mockAuth: { user: { uid: string } | null; authLoading: boolean } = { user: null, authLoading: false };

jest.mock('../src/contexts/AuthProvider', () => ({ useAuth: () => mockAuth }));
jest.mock('../src/lib/firebase', () => ({ db: {}, auth: {} }));
jest.mock('../src/lib/errorLog', () => ({ logError: () => {} }));
jest.mock('firebase/firestore', () => {
  const path = (...parts: unknown[]) => ({ path: parts.slice(1).join('/') });
  const snap = (ref: Ref) => {
    const data = mockCloud.docs.get(ref.path);
    return { exists: () => !!data, data: () => data };
  };
  return {
    doc: path,
    collection: path,
    serverTimestamp: () => 0,
    setDoc: async () => {},
    deleteDoc: async (ref: Ref) => {
      await mockCloud.onDelete(ref.path);
      mockCloud.docs.delete(ref.path);
    },
    getDocs: async (list: Ref) => {
      await mockCloud.onList(list.path);
      const keys = [...mockCloud.docs.keys()].filter((key) => key.startsWith(`${list.path}/`));
      return { docs: keys.map((key) => ({ id: key.split('/').pop(), ref: { path: key } })) };
    },
    getDoc: async (ref: Ref) => {
      const read = snap(ref);
      await mockCloud.onRead(ref.path);
      return read;
    },
    runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<void>) => {
      const writes: [string, CloudDoc][] = [];
      await run({ get: async (ref: Ref) => snap(ref), set: (ref: Ref, data: CloudDoc) => writes.push([ref.path, data]) });
      if (writes.length) await mockCloud.onWrite(writes[0][0]);
      for (const [key, data] of writes) mockCloud.docs.set(key, data);
    },
  };
});

// Only what Settings shows around "Clear all data"; its question is answered by the test.
jest.mock('../src/components/settings/BackupRows', () => () => null);
jest.mock('../src/components/settings/RemindersRows', () => () => null);
jest.mock('../src/components/settings/TimeOffRows', () => () => null);
jest.mock('../src/components/settings/HealthRows', () => () => null);
jest.mock('../src/components/settings/OnDeviceAIRows', () => () => null);
jest.mock('../src/components/category/CategoryManager', () => () => null);
jest.mock('../src/components/ui/BottomSheet', () => ({
  __esModule: true,
  default: () => null,
  SheetHeaderSlotContext: jest.requireActual('react').createContext(null),
}));

const plan = (title: string) => ({ id: title, title, category: 'health', emoji: 'run', color: 'emerald', items: [] });
const version = (...names: string[]) => ({ ...emptySchedule(), plans: names.map(plan) } as unknown as Schedule);
const add = (title: string) => (schedule: Schedule) => ({ ...schedule, plans: [...schedule.plans, plan(title)] } as unknown as Schedule);
const titles = (schedule?: Schedule | null) => schedule?.plans.map((p) => p.title).sort() ?? null;
const SNAPSHOT = (uid: string) => `users/${uid}/data/snapshot`;
const RECORD = (uid: string) => `schedule-record:user:${uid}:data`;
const cloud = (uid: string) => titles(mockCloud.docs.get(SNAPSHOT(uid))?.schedule);
const saved = (key: string) => {
  const raw = storage.getString(key);
  return raw ? titles(JSON.parse(raw)) : null;
};
const settle = async () => { for (let i = 0; i < 100; i++) await Promise.resolve(); };
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);
/** Long enough for the usual sync and every retry. */
const later = () => wait(180_000);

/** The next read or write of `uid`'s snapshot waits until the test ends it. */
function hold(what: 'onRead' | 'onWrite', uid = 'ana') {
  const held = { lands: () => {}, fails: () => {} };
  const before = mockCloud[what];
  mockCloud[what] = (path) => {
    if (path !== SNAPSHOT(uid)) return before(path);
    mockCloud[what] = before;
    return new Promise<void>((resolve, reject) => {
      held.lands = resolve;
      held.fails = () => reject(new Error('no connection'));
    });
  };
  return held;
}
/** Everything kept for bo: the cloud copy, backups and conflicts, and the copy on this device. */
function nothingOfAnas() {
  const bos = [
    ...[...mockCloud.docs].filter(([key]) => key.startsWith('users/bo/')),
    ...storage.getAllKeys().filter((key) => key.includes('bo')).map((key) => [key, storage.getString(key)]),
  ];
  expect(JSON.stringify(bos)).not.toContain("ana's");
  expect(JSON.stringify(engine.getLastSchedule())).not.toContain("ana's");
}

let app: ScheduleDB;
let root: ReactTestRenderer.ReactTestRenderer | null;
let show: (state: string) => void;
let stopAbsorbing: (() => void) | null;
beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const listeners = new Set<(state: string) => void>();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, fn: (state: string) => void) => {
    listeners.add(fn);
    return { remove: () => listeners.delete(fn) };
  }) as never);
  show = (state) => [...listeners].forEach((fn) => fn(state));
  storage.clearAll();
  Object.assign(mockCloud, { docs: new Map(), onRead: nothing, onWrite: nothing, onDelete: nothing, onList: nothing });
  root = null;
  stopAbsorbing = null;
});
afterEach(async () => {
  stopAbsorbing?.();
  await ReactTestRenderer.act(async () => root?.unmount());
  engine.destroySync();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// ── The engine ──────────────────────────────────────────────────────────────

const SWITCHES: [string, () => void][] = [
  ['straight to bo', () => engine.initSync('bo')],
  ['signing out, then in as bo', () => { engine.destroySync(); engine.initSync('bo'); }],
];
const BOS_CLOUD: [string, string | null][] = [['is empty', null], ['holds a schedule', "bo's old"]];
const withOld = (old: string | null, ...names: string[]) => [...names, ...(old ? [old] : [])];

/** bo's screen has read bo's cloud, as it does on opening, and bo makes an edit that syncs. */
async function boWorks(old: string | null) {
  stopAbsorbing = engine.onCloudMerge(() => true);
  await engine.mergeCloudIfNewer('bo', 0);
  await later();
  nothingOfAnas();
  expect(cloud('bo')).toEqual(old ? [old] : null);
  engine.queueSync(version(...withOld(old, "bo's edit")));
  await later();
  nothingOfAnas();
  expect(cloud('bo')).toEqual(withOld(old, "bo's edit"));
  expect([...mockCloud.docs.keys()].filter((key) => key.startsWith('users/bo/backups/'))).toHaveLength(1);
}

describe.each(SWITCHES)('%s', (_how, change) => {
  describe.each(BOS_CLOUD)("when bo's cloud %s", (_state, old) => {
    async function start({ read = true } = {}) {
      if (old) mockCloud.docs.set(SNAPSHOT('bo'), { schedule: version(old), lastUpdated: 5, rev: 3 });
      engine.initSync('ana');
      if (read) await engine.mergeCloudIfNewer('ana', 0);
    }

    test.each(['fails', 'lands'] as const)("ana's push %s after the switch", async (end) => {
      await start();
      const push = hold('onWrite');
      engine.queueSync(version("ana's"));
      await wait(30_000);
      change();
      push[end]();
      await settle();
      const left = [engine.getSyncStatus(), engine.getLastSyncedAt()];
      await boWorks(old);
      expect(left).toEqual(['idle', 0]);
    });

    test.each(['fails', 'lands'] as const)("ana's first read %s after the switch, then the app is left", async (end) => {
      await start({ read: false });
      const read = hold('onRead');
      engine.queueSync(version("ana's"));
      await wait(30_000);
      change();
      read[end]();
      await settle();
      const status = engine.getSyncStatus();
      show('background');
      await settle();
      nothingOfAnas();
      show('active');
      await boWorks(old);
      expect(status).toBe('idle');
    });

    test.each(['fails', 'lands'] as const)("bo's edit while ana's push runs is synced once that push %s", async (end) => {
      await start();
      const push = hold('onWrite');
      engine.queueSync(version("ana's"));
      await wait(30_000);
      change();
      engine.queueSync(version("bo's edit"));
      await wait(30_000); // bo's sync is due while ana's still runs
      push[end]();
      await later();
      nothingOfAnas();
      expect(cloud('bo')).toEqual(withOld(old, "bo's edit"));
    });

    test("a flush of ana's waiting for her running sync ends with the switch", async () => {
      await start();
      const push = hold('onWrite');
      engine.queueSync(version("ana's"));
      await wait(30_000);
      const flushing = engine.flushNow(version("ana's newest"));
      change();
      push.lands();
      await later();
      await flushing;
      await boWorks(old);
    });
  });

  test("ana's late first read doesn't count as bo's", async () => {
    engine.initSync('ana');
    const read = hold('onRead');
    engine.queueSync(version("ana's"));
    await wait(30_000);
    change();
    read.lands();
    await settle();
    const reads: string[] = [];
    mockCloud.onRead = async (path) => { reads.push(path); };
    await engine.flushNow(version("bo's"));
    expect(reads).toEqual([SNAPSHOT('bo')]);
  });

  test("ana's late daily backup doesn't count as bo's", async () => {
    engine.initSync('ana');
    await engine.mergeCloudIfNewer('ana', 0);
    let finish = () => {};
    mockCloud.onWrite = async (path) => {
      if (path.startsWith('users/ana/backups/')) await new Promise<void>((resolve) => { finish = resolve; });
    };
    await engine.flushNow(version("ana's"));
    await settle();
    change();
    finish();
    await settle();
    await boWorks(null);
  });

  test("ana's sync ending doesn't let two of bo's run at once", async () => {
    engine.initSync('ana');
    await engine.mergeCloudIfNewer('ana', 0);
    const anas = hold('onWrite');
    engine.queueSync(version("ana's"));
    await wait(30_000);
    change();
    await engine.mergeCloudIfNewer('bo', 0);
    let running = 0;
    let most = 0;
    const ends: (() => void)[] = [];
    mockCloud.onWrite = async (path) => {
      if (path !== SNAPSHOT('bo')) return;
      most = Math.max(most, ++running);
      await new Promise<void>((resolve) => ends.push(() => { running--; resolve(); }));
    };
    const first = engine.flushNow(version("bo's first"));
    await settle();
    anas.lands();
    await wait(50);
    const second = engine.flushNow(version("bo's second"));
    for (let i = 0; i < 4; i++) {
      await wait(50);
      ends.shift()?.();
      await settle();
    }
    await Promise.all([first, second]);
    expect(most).toBe(1);
    expect(cloud('bo')).toEqual(["bo's second"]);
  });
});

// ── Clearing the cloud ──────────────────────────────────────────────────────

/** Every kind of cloud copy, for both accounts. */
function fillClouds() {
  for (const uid of ['ana', 'bo']) {
    const copy = { schedule: version(`${uid}'s`), lastUpdated: 5, rev: 3 };
    for (const path of ['data/snapshot', 'data/milestoneDigest', 'backups/2026-12-20', 'conflicts/2026-12-20T08:00:00.000Z']) {
      mockCloud.docs.set(`users/${uid}/${path}`, copy);
    }
  }
}
const kept = (uid: string) => [...mockCloud.docs.keys()].filter((key) => key.startsWith(`users/${uid}/`)).length;
/** The next call of `what` waits until the test ends it. */
function holdNext(what: 'onDelete' | 'onList') {
  const waiting = { lands: () => {} };
  mockCloud[what] = () => {
    mockCloud[what] = nothing;
    return new Promise<void>((resolve) => { waiting.lands = resolve; });
  };
  return waiting;
}

describe.each(SWITCHES)('clearing and flushing, %s', (_how, change) => {
  test.each([['deleting the snapshot', 'onDelete'], ['listing the backups', 'onList']] as const)(
    "ana's clearing, still %s at the switch, leaves everything of bo's",
    async (_step, what) => {
      fillClouds();
      engine.initSync('ana');
      await engine.mergeCloudIfNewer('ana', 0);
      const waiting = holdNext(what);
      const clearing = engine.deleteCloudData('ana');
      await settle();
      change();
      stopAbsorbing = engine.onCloudMerge(() => true);
      await engine.mergeCloudIfNewer('bo', 0);
      const revision = storage.getAllKeys().filter((key) => key.includes('baseRev') && key.includes('bo'));
      expect(revision).toHaveLength(1);
      engine.queueSync(version("bo's", "bo's edit"));
      waiting.lands();
      await clearing;
      expect([kept('ana'), kept('bo')]).toEqual([0, 4]); // ana's own clearing goes on
      expect(storage.contains(revision[0])).toBe(true);
      expect(engine.getLastSyncedAt()).toBe(5);
      show('background'); // sends what is waiting at once, if it still is
      await settle();
      expect(cloud('bo')).toEqual(["bo's", "bo's edit"]);
    },
  );

  test("ana's clearing that starts after the switch deletes nothing", async () => {
    fillClouds();
    engine.initSync('ana');
    change();
    await engine.deleteCloudData('ana');
    expect([kept('ana'), kept('bo')]).toEqual([4, 4]);
  });

  test("ana's clearing doesn't count as bo's first read", async () => {
    fillClouds();
    engine.initSync('ana');
    const waiting = holdNext('onDelete');
    const clearing = engine.deleteCloudData('ana');
    change();
    waiting.lands();
    await clearing;
    const reads: string[] = [];
    mockCloud.onRead = async (path) => { reads.push(path); };
    await engine.flushNow(version("bo's"), 'bo');
    expect(reads).toEqual([SNAPSHOT('bo')]);
  });

  test("a flush of ana's schedule after the switch pushes nothing", async () => {
    engine.initSync('ana');
    change();
    await engine.mergeCloudIfNewer('bo', 0);
    await engine.flushNow(version("ana's"), 'ana');
    await later();
    expect(mockCloud.docs.size).toBe(0);
    await engine.flushNow(version("bo's"), 'bo');
    expect(cloud('bo')).toEqual(["bo's"]);
  });
});

test("one account's clearing takes every cloud copy, and the next push starts afresh", async () => {
  fillClouds();
  engine.initSync('ana');
  stopAbsorbing = engine.onCloudMerge(() => true);
  await engine.mergeCloudIfNewer('ana', 0);
  await engine.deleteCloudData('ana');
  await later();
  expect([kept('ana'), kept('bo')]).toEqual([0, 4]);
  expect([engine.getSyncStatus(), engine.getLastSyncedAt()]).toEqual(['idle', 0]);
  await engine.flushNow(version('new'), 'ana');
  expect(cloud('ana')).toEqual(['new']);
  expect(mockCloud.docs.get(SNAPSHOT('ana'))?.rev).toBe(1);
});

test("a guest's clearing and flush reach no cloud", async () => {
  fillClouds();
  await engine.deleteCloudData(null);
  await engine.flushNow(version('guest plan'), null);
  expect([kept('ana'), kept('bo')]).toEqual([4, 4]);
});

test('ana signs out and in again while her push runs: its failure never puts the older schedule back', async () => {
  engine.initSync('ana');
  await engine.mergeCloudIfNewer('ana', 0);
  const push = hold('onWrite');
  engine.queueSync(version('older'));
  await wait(30_000);
  engine.destroySync();
  // Her phone has synced meanwhile, and signing in again takes that in.
  mockCloud.docs.set(SNAPSHOT('ana'), { schedule: version('older', 'from the phone'), lastUpdated: 5, rev: 4 });
  engine.initSync('ana');
  stopAbsorbing = engine.onCloudMerge(() => true);
  expect(await engine.mergeCloudIfNewer('ana', 0)).toBe('merged');
  push.fails();
  await later();
  expect(cloud('ana')).toEqual(['from the phone', 'older']);
  expect(mockCloud.docs.get(SNAPSHOT('ana'))?.rev).toBe(4); // nothing was pushed
});

// ── The data hook ───────────────────────────────────────────────────────────

/** What a flush would have pushed after each draw. */
let flushable: (string[] | null)[];
const App = () => {
  app = useScheduleDB();
  useEffect(() => { flushable.push(titles(engine.getLastSchedule())); });
  return null;
};
/** Sign-in and sync, as AuthProvider moves them, before the screen follows. */
function signIn(uid: string | null) {
  if (uid) engine.initSync(uid);
  else engine.destroySync();
  mockAuth.user = uid ? { uid } : null;
}
const inAct = (run: () => unknown) => ReactTestRenderer.act(async () => { await run(); await settle(); });
const redraw = () => inAct(() => root!.update(<App />));
async function open(uid: string | null) {
  flushable = [];
  signIn(uid);
  await inAct(() => { root = ReactTestRenderer.create(<App />); });
}

describe.each(BOS_CLOUD)("when bo's cloud %s", (_state, old) => {
  beforeEach(async () => {
    storage.set(RECORD('ana'), JSON.stringify(version("ana's")));
    if (old) mockCloud.docs.set(SNAPSHOT('bo'), { schedule: version(old), lastUpdated: 5, rev: 3 });
    await open('ana');
    await inAct(() => app.setSchedule(add("ana's edit")));
  });
  /** bo sees only bo's things, and an edit of bo's syncs. */
  async function boEdits() {
    await inAct(later);
    nothingOfAnas();
    expect(titles(app.schedule)).toEqual(old ? [old] : []);
    await inAct(() => app.setSchedule(add("bo's edit")));
    await inAct(later);
    nothingOfAnas();
    expect(cloud('bo')).toEqual(withOld(old, "bo's edit"));
    expect(saved(RECORD('bo'))).toEqual(withOld(old, "bo's edit"));
  }

  test.each([
    ['comes due', () => wait(500)],
    ['is hurried by leaving the app', () => show('background')],
  ])("ana's save that %s before the screen follows is never queued as bo's", async (_when, save) => {
    signIn('bo');
    await inAct(save);
    nothingOfAnas();
    expect(saved(RECORD('ana'))).toEqual(["ana's", "ana's edit"]); // still saved as ana's
    await redraw();
    await boEdits();
  });

  test("a flush right after the switch is never given ana's schedule", async () => {
    await inAct(() => wait(500));
    flushable = [];
    signIn('bo');
    await redraw();
    expect(flushable.flat()).not.toContain("ana's");
    await boEdits();
  });
});

test("a guest's save that comes due after signing in is not queued for the account", async () => {
  storage.set(RECORD('bo'), JSON.stringify(version("bo's")));
  await open(null);
  await inAct(() => app.setSchedule(add("ana's edit")));
  signIn('bo');
  await inAct(() => wait(500));
  nothingOfAnas();
  await redraw();
  await inAct(later);
  nothingOfAnas();
});

test("a guest's changes are saved on the device, and moved into a new account", async () => {
  await open(null);
  await inAct(() => app.setSchedule(add('guest plan')));
  await inAct(later);
  expect(saved('schedule-record:guest:data')).toEqual(['guest plan']);
  expect(mockCloud.docs.size).toBe(0);
  signIn('ana');
  await redraw();
  await inAct(later);
  expect(titles(app.schedule)).toEqual(['guest plan']);
  expect(cloud('ana')).toEqual(['guest plan']);
  expect(storage.contains('schedule-record:guest:data')).toBe(false);
});

// ── Clear all data ──────────────────────────────────────────────────────────

test.each([true, false])('"Clear all data" clears the account that asked (switching meanwhile: %s)', async (switches) => {
  fillClouds();
  signIn('ana');
  let clearDevice = () => {};
  const onClearData = () => new Promise<void>((resolve) => { clearDevice = resolve; });
  await inAct(() => {
    root = ReactTestRenderer.create(<SettingsView schedule={version("ana's")} setSchedule={() => {}} onClearData={onClearData} />);
  });
  const question = root!.root.findAll((node) => node.props.title === 'Delete everything?' && typeof node.props.onConfirm === 'function')[0];
  await inAct(() => question.props.onConfirm());
  if (switches) signIn('bo');
  await inAct(() => clearDevice());
  expect([kept('ana'), kept('bo')]).toEqual(switches ? [4, 4] : [0, 4]);
});

test('deleting an account whose sign-in ends first removes its record and leaves the guest alone', async () => {
  storage.set(RECORD('ana'), JSON.stringify(version("ana's")));
  storage.set('schedule-record:guest:data', JSON.stringify(version('guest plan')));
  await open('ana');
  const wipe = app.clearData; // for the account on screen now
  signIn(null);
  await redraw();
  await inAct(later); // the usual upkeep of the guest's record is done
  const guests = storage.getString('schedule-record:guest:data');
  await inAct(() => wipe());
  await inAct(later);
  expect(storage.contains(RECORD('ana'))).toBe(false);
  expect(titles(app.schedule)).toEqual(['guest plan']);
  expect(storage.getString('schedule-record:guest:data')).toBe(guests);
  expect(mockCloud.docs.size).toBe(0);
});

test("ana's clear that runs after the switch leaves bo alone", async () => {
  storage.set(RECORD('ana'), JSON.stringify(version("ana's")));
  storage.set(RECORD('bo'), JSON.stringify(version("bo's")));
  mockCloud.docs.set(SNAPSHOT('bo'), { schedule: version("bo's"), lastUpdated: 5, rev: 3 });
  await open('ana');
  const clear = app.clearData;
  signIn('bo');
  await redraw();
  await inAct(() => clear());
  expect(titles(app.schedule)).toEqual(["bo's"]);
  await inAct(later);
  expect(storage.contains(RECORD('ana'))).toBe(false);
  expect(cloud('bo')).toEqual(["bo's"]);
  expect(saved(RECORD('bo'))).toEqual(["bo's"]);
});

test("a save of ana's waiting at the switch doesn't bring her cleared record back", async () => {
  storage.set(RECORD('ana'), JSON.stringify(version("ana's")));
  await open('ana');
  const clear = app.clearData;
  await inAct(() => app.setSchedule(add("ana's edit")));
  signIn('bo');
  await redraw();
  await inAct(() => clear());
  await inAct(() => show('background'));
  await inAct(later);
  expect(storage.contains(RECORD('ana'))).toBe(false);
  nothingOfAnas();
});

test.each(['ana', null])('clearing with no switch empties the screen and the record, and marks what was removed (%s)', async (uid) => {
  const key = uid ? RECORD(uid) : 'schedule-record:guest:data';
  storage.set(key, JSON.stringify(version('mine')));
  if (uid) mockCloud.docs.set(SNAPSHOT(uid), { schedule: version('mine'), lastUpdated: 5, rev: 3 });
  await open(uid);
  await inAct(() => app.clearData());
  expect(titles(app.schedule)).toEqual([]);
  expect(saved(key)).toEqual([]);
  expect(JSON.stringify(JSON.parse(storage.getString(key)!).syncMeta.deleted)).toContain('mine');
  await inAct(later);
  expect(cloud('ana')).toEqual(uid ? [] : null);
});

test('deleting an account whose sign-out arrives late clears it as before', async () => {
  storage.set(RECORD('ana'), JSON.stringify(version("ana's")));
  storage.set('schedule-record:guest:data', JSON.stringify(version('guest plan')));
  await open('ana');
  const wipe = app.clearData;
  engine.destroySync();
  await inAct(() => wipe());
  expect(titles(app.schedule)).toEqual([]);
  expect(saved(RECORD('ana'))).toEqual([]);
  signIn(null);
  await redraw();
  await inAct(later);
  expect(titles(app.schedule)).toEqual(['guest plan']);
  expect(saved('schedule-record:guest:data')).toEqual(['guest plan']);
  expect(saved(RECORD('ana'))).toEqual([]);
});

// ── The device's storage ────────────────────────────────────────────────────

/** This device's markers say it holds exactly what the cloud does. */
function inStep(uid: string) {
  const { lastUpdated, rev } = mockCloud.docs.get(SNAPSHOT(uid))!;
  storage.set(`planr_lastUpdated:${uid}`, String(lastUpdated));
  storage.set(`planr_baseRev:${uid}`, String(rev));
}

test('a device record that is gone is read from the cloud again', async () => {
  storage.set('schedule-record:guest:data', JSON.stringify(version('guest plan')));
  mockCloud.docs.set(SNAPSHOT('ana'), { schedule: version('mine'), lastUpdated: 5, rev: 3 });
  inStep('ana');
  await open('ana');
  expect(titles(app.schedule)).toEqual(['mine']);
  expect(storage.contains('schedule-record:guest:data')).toBe(true);
  await inAct(() => app.setSchedule(add('new')));
  await inAct(later);
  expect(cloud('ana')).toEqual(['mine', 'new']);
});

test('a device record in step with the cloud stays as it is, and the next edit is a plain push', async () => {
  storage.set(RECORD('ana'), JSON.stringify(version('mine')));
  mockCloud.docs.set(SNAPSHOT('ana'), { schedule: version('mine'), lastUpdated: 5, rev: 3 });
  inStep('ana');
  await open('ana');
  expect([storage.getString('planr_lastUpdated:ana'), storage.getString('planr_baseRev:ana')]).toEqual(['5', '3']);
  await inAct(() => app.setSchedule(add('new')));
  await inAct(later);
  expect(cloud('ana')).toEqual(['mine', 'new']);
  expect([...mockCloud.docs.keys()].filter((key) => key.includes('/conflicts/'))).toEqual([]);
});

test("a cleared account whose cloud delete didn't finish stays cleared when it returns", async () => {
  await open('ana');
  await inAct(() => app.setSchedule(add('mine')));
  await inAct(later);
  await inAct(() => app.clearData());
  signIn('bo'); // before the cloud's turn
  await redraw();
  expect(cloud('ana')).toEqual(['mine']);
  signIn('ana');
  await redraw();
  expect(titles(app.schedule)).toEqual([]);
  await inAct(() => app.setSchedule(add('new')));
  await inAct(later);
  expect(cloud('ana')).toEqual(['new']);
});

// ── Copies kept before an update ────────────────────────────────────────────

/** The model before this one, whichever this is. */
const OLDER = MODEL_VERSION - 1;
const copyOf = (key: string, v: number) => `${key}:premigrate:v${v}`;
const GUEST = 'schedule-record:guest:data';
/** What the clear must not touch: other accounts', the guest's, and keys that only look alike. */
const OTHER_COPIES = [
  copyOf(RECORD('bo'), 3), copyOf(RECORD('ana2'), 3), copyOf(GUEST, 3), copyOf(`${RECORD('ana')}2`, 3),
  `x${copyOf(RECORD('ana'), 3)}`, `${copyOf(RECORD('ana'), 3)}:kept`,
];
const copies = () => storage.getAllKeys().filter((key) => key.includes(':premigrate:')).sort();

test.each([['with no switch', 'ana'], ['as a guest', null], ['after the sign-in ended', 'ana']])(
  "clearing takes the account's own copies kept before an update, and only those: %s",
  async (how, uid) => {
    const key = uid ? RECORD(uid) : GUEST;
    const others = OTHER_COPIES.filter((other) => other !== copyOf(key, 3)).sort();
    storage.set(key, JSON.stringify({ ...version('mine'), modelVersion: OLDER })); // opening the app keeps a copy of this one
    for (const v of [0, 1, 12]) storage.set(copyOf(key, v), 'mine');
    for (const other of others) storage.set(other, 'theirs');
    await open(uid);
    expect(copies()).toContain(copyOf(key, OLDER));
    const clear = app.clearData;
    if (how.startsWith('after')) {
      signIn(null);
      await redraw();
    }
    await inAct(() => clear());
    expect(copies()).toEqual(others);
    for (const other of others) expect(storage.getString(other)).toBe('theirs');
  },
);

test('the copy kept before an update stays through ordinary use', async () => {
  storage.set(RECORD('ana'), JSON.stringify({ ...version('mine'), modelVersion: OLDER }));
  await open('ana');
  await inAct(() => app.setSchedule(add('new')));
  await inAct(later);
  expect(copies()).toEqual([copyOf(RECORD('ana'), OLDER)]);
});
