/**
 * The web data hook keeps every change when several land at once.
 *
 * A change from another tab, from sync or from the minute tick reaches React's
 * queue first and the screen a moment later. These tests make an edit in that
 * moment: inside `act`, React holds its renders until the callback ends, so the
 * order is fixed rather than a matter of luck. The real hook runs on an
 * in-memory IndexedDB; only sign-in and the sync engine are stand-ins.
 */
import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const STAND_INS = {
  "@/contexts/AuthProvider": "export const useAuth = () => globalThis.__auth;",
  "@/lib/cloudSync": `
    export const mergeCloudIfNewer = async () => "equal";
    export const queueSync = (schedule) => { globalThis.__queued.push(schedule); };
    export const noteLatestSchedule = () => {};`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STAND_INS[specifier]) {
      return { url: `data:text/javascript,${encodeURIComponent(STAND_INS[specifier])}`, shortCircuit: true };
    }
    const target = specifier.startsWith("@/") ? new URL(`../${specifier.slice(2)}`, import.meta.url).href : specifier;
    try {
      return nextResolve(target, context);
    } catch (error) {
      if (!/^(file:|\.|@planr\/)/.test(target)) throw error;
      return nextResolve(`${target}.ts`, context);
    }
  },
});

// ── A browser, as far as the hook can tell ──────────────────────────────────

/** Records by key, as IndexedDB would hold them. */
let records;

/** One transaction: requests answer in order, then it completes. */
function transaction() {
  const tx = {};
  const queue = [];
  const request = (run) => {
    const req = {};
    queue.push(() => { req.result = run(); req.onsuccess?.(); });
    return req;
  };
  const step = () => {
    const next = queue.shift();
    if (!next) return tx.oncomplete?.();
    next();
    setImmediate(step);
  };
  setImmediate(step);
  tx.objectStore = () => ({
    get: (key) => request(() => structuredClone(records.get(key))),
    getKey: (key) => request(() => (records.has(key) ? key : undefined)),
    put: (value, key) => request(() => void records.set(key, structuredClone(value))),
    delete: (key) => request(() => void records.delete(key)),
  });
  return tx;
}

globalThis.indexedDB = {
  open() {
    const req = { result: { transaction, close() {}, objectStoreNames: { contains: () => true } } };
    setImmediate(() => req.onsuccess());
    return req;
  },
};

let channel;
globalThis.BroadcastChannel = class {
  constructor() { channel = this; }
  postMessage() {}
  close() {}
};
globalThis.window = Object.assign(new EventTarget(), { BroadcastChannel: globalThis.BroadcastChannel });
globalThis.document = Object.assign(new EventTarget(), { visibilityState: "visible" });
const meta = new Map();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: { getItem: (k) => meta.get(k) ?? null, setItem: (k, v) => void meta.set(k, String(v)), removeItem: (k) => void meta.delete(k) },
});
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.IS_REACT_NATIVE_TEST_ENVIRONMENT = true; // the web has no other DOM-free renderer

const { act, createElement } = await import("react");
const { create } = (await import("react-test-renderer")).default;
const { useScheduleDB } = await import("@/lib/useScheduleDB");

// ── Helpers ─────────────────────────────────────────────────────────────────

const NOW = new Date("2026-11-24T09:00:00");
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const seed = () => ({
  goals: [], categories: [], progressTrackers: [], metricEntries: [], milestones: [], rituals: [], ritualCompletions: [], notes: [], events: [],
  plans: [
    { id: "race", title: "Sample race", category: "health", emoji: "run", color: "emerald", items: [] },
    { id: "book", title: "Sample book", category: "learning", emoji: "book", color: "violet", items: [] },
  ],
  activities: Object.fromEntries(DAYS.map((d) => [d, []])),
  preferences: { dayStartTime: "05:00", lastRolloverISO: "2026-11-24" },
});

const ACCOUNT = { user: { uid: "u1" }, authLoading: false };
const GUEST = { user: null, authLoading: false };

let app;
let root;

beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: NOW }));
afterEach(async () => {
  await act(async () => root.unmount());
  mock.timers.reset();
});

/** Let storage answer whatever has been asked of it. */
const storageSettles = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

async function open(auth, key) {
  records = new Map([[key, seed()]]);
  meta.clear();
  globalThis.__auth = auth;
  globalThis.__queued = [];
  const App = () => { app = useScheduleDB(); return null; };
  await act(async () => { root = create(createElement(App)); });
  await act(storageSettles);
  assert.equal(app.ready, true);
}

/** Past the 500 ms the hook waits before it saves. */
const saved = () => act(async () => { mock.timers.tick(500); await storageSettles(); });

const rename = (id, title) => (schedule) => ({
  ...schedule, plans: schedule.plans.map((p) => (p.id === id ? { ...p, title } : p)),
});
const titles = (schedule) => schedule.plans.map((p) => p.title);

/** A copy renamed later than anything here, stamped as a save is. */
const renamedElsewhere = (schedule) => ({
  ...rename("race", "Renamed elsewhere")(schedule),
  syncMeta: { ...schedule.syncMeta, updated: { ...schedule.syncMeta?.updated, "p|race": Math.floor(Date.now() / 1000) + 60 } },
});

/** Another tab saves a new name, and this one hears of it. */
async function otherTabRenames() {
  records.set("guest:data", renamedElsewhere(records.get("guest:data")));
  const rev = (records.get("guest:data:localRev") ?? 0) + 1;
  records.set("guest:data:localRev", rev);
  channel.onmessage({ data: { recordKey: "guest:data", rev } });
  await storageSettles();
}

const cloudSends = (extra) =>
  window.dispatchEvent(new CustomEvent("cloud-sync-merge", {
    detail: { uid: "u1", schedule: renamedElsewhere(app.schedule), lastUpdated: Date.now() + 60_000, ...extra },
  }));

// ── Tests ───────────────────────────────────────────────────────────────────

const BOTH = ["Renamed elsewhere", "My book"];

test("an edit made as another tab's change arrives keeps both", async () => {
  await open(GUEST, "guest:data");
  await act(async () => {
    await otherTabRenames();
    app.setSchedule(rename("book", "My book"));
  });
  assert.deepEqual(titles(app.schedule), BOTH);
  await saved();
  assert.deepEqual(titles(records.get("guest:data")), BOTH);
});

test("a save already waiting doesn't put back what another tab just replaced", async () => {
  await open(GUEST, "guest:data");
  await act(async () => app.setSchedule(rename("race", "My race")));
  await act(async () => {
    await otherTabRenames();
    mock.timers.tick(500);
    await storageSettles();
  });
  assert.equal(titles(app.schedule)[0], "Renamed elsewhere");
  // Checked as soon as it's saved: closing the tab here must not lose the change.
  assert.equal(titles(records.get("guest:data"))[0], "Renamed elsewhere");
});

for (const pushed of [false, true]) {
  test(`an edit made as ${pushed ? "a merge this device pushed" : "another device's change"} arrives keeps both`, async () => {
    await open(ACCOUNT, "user:u1:data");
    await act(async () => {
      cloudSends({ pushed });
      app.setSchedule(rename("book", "My book"));
    });
    assert.deepEqual(titles(app.schedule), BOTH);
    await saved();
    assert.deepEqual(titles(records.get("user:u1:data")), BOTH);
    assert.deepEqual(titles(globalThis.__queued.at(-1)), BOTH);
  });
}

test("an edit still waiting to be saved survives a merge this device pushed", async () => {
  await open(ACCOUNT, "user:u1:data");
  await act(async () => {
    app.setSchedule(rename("book", "My book"));
    cloudSends({ pushed: true });
  });
  assert.deepEqual(titles(app.schedule), BOTH);
  await saved();
  assert.deepEqual(titles(records.get("user:u1:data")), BOTH);
});

test("an edit made as the day rolls over keeps the rollover", async () => {
  await open(GUEST, "guest:data");
  mock.timers.setTime(new Date("2026-11-25T09:00:00").getTime());
  await act(async () => {
    mock.timers.tick(60_000);
    app.setSchedule(rename("book", "My book"));
  });
  assert.equal(app.schedule.preferences.lastRolloverISO, "2026-11-25");
  assert.equal(titles(app.schedule)[1], "My book");
});
