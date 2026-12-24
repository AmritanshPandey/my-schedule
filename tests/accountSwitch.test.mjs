/**
 * One account's schedule never reaches another, whatever was still running when
 * the account changed. The real sync engine and the real data hook run on a
 * stand-in cloud and an in-memory IndexedDB; the test moves the clock.
 * apps/native/__tests__/accountSwitch.test.tsx holds the iPhone app to the same.
 */
import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const STAND_INS = {
  "@/contexts/AuthProvider": "export const useAuth = () => globalThis.__auth;",
  "@/lib/firebase": "export const db = {};",
  "@/lib/errorLog": "export const logError = () => {};",
  "firebase/firestore": `
    const path = (...parts) => ({ path: parts.slice(1).join("/") });
    export const doc = path, collection = path, serverTimestamp = () => 0;
    export const setDoc = async () => {};
    export const deleteDoc = async (ref) => { await globalThis.__cloud.onDelete(ref.path); globalThis.__cloud.docs.delete(ref.path); };
    export const getDocs = async (list) => {
      await globalThis.__cloud.onList(list.path);
      const keys = [...globalThis.__cloud.docs.keys()].filter((key) => key.startsWith(list.path + "/"));
      return { docs: keys.map((key) => ({ id: key.split("/").pop(), ref: { path: key } })) };
    };
    const snap = (ref) => { const data = structuredClone(globalThis.__cloud.docs.get(ref.path)); return { exists: () => !!data, data: () => data }; };
    export const getDoc = async (ref) => { const read = snap(ref); await globalThis.__cloud.onRead(ref.path); return read; };
    export const runTransaction = async (db, run) => {
      const writes = [];
      await run({ get: async (ref) => snap(ref), set: (ref, data) => writes.push([ref.path, structuredClone(data)]) });
      if (writes.length) await globalThis.__cloud.onWrite(writes[0][0]);
      for (const [key, data] of writes) globalThis.__cloud.docs.set(key, data);
    };`,
};
const ROOT = new URL("../", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STAND_INS[specifier]) {
      return { url: `data:text/javascript,${encodeURIComponent(STAND_INS[specifier])}`, shortCircuit: true };
    }
    const target = specifier.startsWith("@/") ? ROOT + specifier.slice(2) : specifier;
    try {
      return nextResolve(target, context);
    } catch (error) {
      if (!/^(\.|file:|@planr\/)/.test(target)) throw error;
      return nextResolve(`${target}.ts`, context);
    }
  },
});

// ── A browser ───────────────────────────────────────────────────────────────

/** Records by key, as IndexedDB holds them, a gate its transactions wait at, and what fails. */
let records;
let gate = null;
let noDevice = false;
let unreadable = null;
let lastWrite = null;
/** The browser gives up on the next reading transaction, after its reads. */
let abortsRead = false;
function transaction(store, mode) {
  const tx = {};
  const queue = [];
  const request = (run, fails = () => false) => {
    const req = {};
    queue.push(() => {
      if (fails()) return req.onerror?.();
      req.result = run();
      req.onsuccess?.();
    });
    return req;
  };
  const step = () => {
    const next = queue.shift();
    if (!next) {
      finished();
      if (mode === "readonly" && abortsRead) {
        abortsRead = false;
        return tx.onabort?.();
      }
      return tx.oncomplete?.();
    }
    next();
    setImmediate(step);
  };
  // Writing transactions run one after another, in the order they were opened.
  let finished = () => {};
  const before = mode === "readwrite" ? lastWrite : null;
  if (mode === "readwrite") lastWrite = new Promise((resolve) => { finished = resolve; });
  setImmediate(async () => { await gate; await before; step(); });
  tx.objectStore = () => ({
    get: (key) => request(() => structuredClone(records.get(key)), () => key === unreadable),
    getAllKeys: () => request(() => [...records.keys()]),
    getKey: (key) => request(() => (records.has(key) ? key : undefined)),
    put: (value, key) => request(() => void records.set(key, structuredClone(value))),
    delete: (key) => request(() => void records.delete(key)),
  });
  return tx;
}
class Storage {
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
  setItem(key, value) { this[key] = String(value); }
  removeItem(key) { delete this[key]; }
}
const stub = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
stub("indexedDB", {
  open() {
    const req = { result: { transaction, close() {}, objectStoreNames: { contains: () => true } } };
    setImmediate(() => (noDevice ? req.onerror() : req.onsuccess()));
    return req;
  },
});
stub("localStorage", new Storage());
stub("navigator", { onLine: true });
stub("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
stub("window", new EventTarget());
stub("BroadcastChannel", undefined);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.IS_REACT_NATIVE_TEST_ENVIRONMENT = true; // the web has no other DOM-free renderer

const { act, createElement } = await import("react");
const { create } = (await import("react-test-renderer")).default;
const engine = await import("../lib/cloudSync.ts");
const { useScheduleDB } = await import("../lib/useScheduleDB.ts");
const { MODEL_VERSION } = await import("../packages/core/lib/modelVersion.ts");
const { emptySchedule } = await import("../packages/core/lib/scheduleMigrate.ts");

// ── Helpers ─────────────────────────────────────────────────────────────────

const plan = (title) => ({ id: title, title, category: "health", emoji: "run", color: "emerald", items: [] });
const version = (...titles) => ({ ...emptySchedule(), plans: titles.map(plan) });
const add = (title) => (schedule) => ({ ...schedule, plans: [...schedule.plans, plan(title)] });
const titles = (schedule) => schedule?.plans.map((p) => p.title) ?? null;
const SNAPSHOT = (uid) => `users/${uid}/data/snapshot`;
const RECORD = (uid) => `user:${uid}:data`;
const cloud = (uid) => titles(globalThis.__cloud.docs.get(SNAPSHOT(uid))?.schedule);
/** The same plans, whatever order a merge leaves them in. */
const same = (actual, expected) => assert.deepEqual(actual && [...actual].sort(), expected && [...expected].sort());
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((resolve) => setImmediate(resolve)); };
const wait = async (ms) => { mock.timers.tick(ms); await settle(); };
/** Long enough for the usual sync and every retry. */
const later = async () => { for (let i = 0; i < 6; i++) await wait(30_000); };
const show = (state) => { document.visibilityState = state; document.dispatchEvent(new Event("visibilitychange")); };

/** The next read or write of `uid`'s snapshot waits until the test ends it. */
function hold(what, uid = "ana") {
  const held = {};
  const before = globalThis.__cloud[what];
  globalThis.__cloud[what] = (path) => {
    if (path !== SNAPSHOT(uid)) return before(path);
    globalThis.__cloud[what] = before;
    return new Promise((resolve, reject) => {
      held.lands = resolve;
      held.fails = () => reject(new Error("no connection"));
    });
  };
  return held;
}
/** Everything kept for bo: the cloud copy, backups and conflicts, and the copy on this device. */
function nothingOfAnas() {
  const bos = [
    ...[...globalThis.__cloud.docs].filter(([key]) => key.startsWith("users/bo/")),
    ...[...records].filter(([key]) => key.startsWith(RECORD("bo"))),
    ...Object.entries(localStorage).filter(([key]) => key.includes("bo")),
  ];
  assert.doesNotMatch(JSON.stringify(bos), /ana's/);
  assert.doesNotMatch(JSON.stringify(engine.getLastSchedule()), /ana's/);
}
const absorb = (event) => { event.detail.absorbed = true; };

let app;
let root;
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  mock.method(console, "warn", () => {});
  globalThis.localStorage = new Storage();
  globalThis.__cloud = { docs: new Map(), onRead: async () => {}, onWrite: async () => {}, onDelete: async () => {}, onList: async () => {} };
  records = new Map();
  gate = null;
  noDevice = false;
  unreadable = null;
  lastWrite = null;
  abortsRead = false;
  root = null;
  document.visibilityState = "visible";
  delete navigator.locks;
});
afterEach(async () => {
  window.removeEventListener("cloud-sync-merge", absorb);
  if (root) await act(async () => root.unmount());
  engine.destroySync();
  await settle();
  mock.timers.reset();
  mock.restoreAll();
});

// ── The engine ──────────────────────────────────────────────────────────────

const SWITCHES = {
  "straight to bo": () => engine.initSync("bo"),
  "signing out, then in as bo": () => { engine.destroySync(); engine.initSync("bo"); },
};
const BOS_CLOUD = { "is empty": null, "holds a schedule": "bo's old" };

/** bo's screen has read bo's cloud, as it does on opening, and bo makes an edit that syncs. */
async function boWorks(old) {
  window.addEventListener("cloud-sync-merge", absorb);
  await engine.mergeCloudIfNewer("bo", 0);
  await later();
  nothingOfAnas();
  same(cloud("bo"), old ? [old] : null);
  engine.queueSync(version(...(old ? [old] : []), "bo's edit"));
  await later();
  nothingOfAnas();
  same(cloud("bo"), [...(old ? [old] : []), "bo's edit"]);
  assert.ok([...globalThis.__cloud.docs.keys()].some((key) => key.startsWith("users/bo/backups/")), "bo's daily backup");
}

for (const [how, change] of Object.entries(SWITCHES)) {
  for (const [state, old] of Object.entries(BOS_CLOUD)) {
    const start = async ({ read = true } = {}) => {
      if (old) globalThis.__cloud.docs.set(SNAPSHOT("bo"), { schedule: version(old), lastUpdated: 5, rev: 3 });
      engine.initSync("ana");
      if (read) await engine.mergeCloudIfNewer("ana", 0);
    };
    const when = `${how}, when bo's cloud ${state}`;

    for (const end of ["fails", "lands"]) {
      test(`ana's push ${end} after the switch: ${when}`, async () => {
        await start();
        const push = hold("onWrite");
        engine.queueSync(version("ana's"));
        await wait(30_000);
        change();
        push[end]();
        await settle();
        const left = [engine.getSyncStatus(), engine.getLastSyncedAt()];
        await boWorks(old);
        assert.deepEqual(left, ["idle", 0], "bo's status and sync time");
      });

      test(`ana's first read ${end} after the switch, then the app is hidden: ${when}`, async () => {
        await start({ read: false });
        const read = hold("onRead");
        engine.queueSync(version("ana's"));
        await wait(30_000);
        change();
        read[end]();
        await settle();
        const status = engine.getSyncStatus();
        show("hidden");
        await settle();
        nothingOfAnas();
        show("visible");
        await boWorks(old);
        assert.equal(status, "idle");
      });

      test(`bo's edit while ana's push runs is synced once that push ${end}: ${when}`, async () => {
        await start();
        const push = hold("onWrite");
        engine.queueSync(version("ana's"));
        await wait(30_000);
        change();
        engine.queueSync(version("bo's edit"));
        await wait(30_000); // bo's sync is due while ana's still runs
        push[end]();
        await settle();
        await later();
        nothingOfAnas();
        same(cloud("bo"), old ? [old, "bo's edit"] : ["bo's edit"]);
      });
    }

    test(`a flush of ana's waiting for her running sync ends with the switch: ${when}`, async () => {
      await start();
      const push = hold("onWrite");
      engine.queueSync(version("ana's"));
      await wait(30_000);
      const flushing = engine.flushNow(version("ana's newest"));
      change();
      push.lands();
      await later();
      await flushing;
      await boWorks(old);
    });

    test(`a hidden tab given its lock after the switch pushes nothing of ana's: ${when}`, async () => {
      await start();
      const locks = [];
      navigator.locks = { request: (name, options, run) => new Promise((resolve, reject) => locks.push({ run: () => resolve(run()), reject })) };
      engine.queueSync(version("ana's"));
      show("hidden");
      show("hidden");
      change();
      locks[0].reject(new Error("stolen"));
      locks[1].run();
      await settle();
      nothingOfAnas();
      delete navigator.locks;
      document.visibilityState = "visible";
      await boWorks(old);
    });
  }

  test(`ana's late first read doesn't count as bo's: ${how}`, async () => {
    engine.initSync("ana");
    const read = hold("onRead");
    engine.queueSync(version("ana's"));
    await wait(30_000);
    change();
    read.lands();
    await settle();
    const reads = [];
    globalThis.__cloud.onRead = async (path) => { reads.push(path); };
    await engine.flushNow(version("bo's"));
    assert.deepEqual(reads, [SNAPSHOT("bo")]);
  });

  test(`ana's late daily backup doesn't count as bo's: ${how}`, async () => {
    engine.initSync("ana");
    await engine.mergeCloudIfNewer("ana", 0);
    let finish;
    globalThis.__cloud.onWrite = (path) => (path.startsWith("users/ana/backups/") ? new Promise((resolve) => { finish = resolve; }) : undefined);
    await engine.flushNow(version("ana's"));
    await settle();
    change();
    finish();
    await settle();
    await boWorks(null);
  });

  test(`ana's sync ending doesn't let two of bo's run at once: ${how}`, async () => {
    engine.initSync("ana");
    await engine.mergeCloudIfNewer("ana", 0);
    const anas = hold("onWrite");
    engine.queueSync(version("ana's"));
    await wait(30_000);
    change();
    await engine.mergeCloudIfNewer("bo", 0);
    let running = 0;
    let most = 0;
    const ends = [];
    globalThis.__cloud.onWrite = (path) => {
      if (path !== SNAPSHOT("bo")) return;
      most = Math.max(most, ++running);
      return new Promise((resolve) => ends.push(() => { running--; resolve(); }));
    };
    const first = engine.flushNow(version("bo's first"));
    await settle();
    anas.lands();
    await settle();
    await wait(50);
    const second = engine.flushNow(version("bo's second"));
    for (let i = 0; i < 4; i++) { await wait(50); ends.shift()?.(); await settle(); }
    await Promise.all([first, second]);
    assert.equal(most, 1);
    same(cloud("bo"), ["bo's second"]);
  });
}

// ── Clearing the cloud ──────────────────────────────────────────────────────

/** Every kind of cloud copy, for both accounts. */
function fillClouds() {
  for (const uid of ["ana", "bo"]) {
    const copy = { schedule: version(`${uid}'s`), lastUpdated: 5, rev: 3 };
    for (const path of ["data/snapshot", "data/milestoneDigest", "backups/2026-12-20", "conflicts/2026-12-20T08:00:00.000Z"]) {
      globalThis.__cloud.docs.set(`users/${uid}/${path}`, copy);
    }
  }
}
const kept = (uid) => [...globalThis.__cloud.docs.keys()].filter((key) => key.startsWith(`users/${uid}/`)).length;
/** The next call of `what` waits until the test ends it. */
function holdNext(what) {
  const waiting = {};
  globalThis.__cloud[what] = () => {
    globalThis.__cloud[what] = async () => {};
    return new Promise((resolve) => { waiting.lands = resolve; });
  };
  return waiting;
}

for (const [how, change] of Object.entries(SWITCHES)) {
  for (const [step, what] of [["deleting the snapshot", "onDelete"], ["listing the backups", "onList"]]) {
    test(`ana's clearing, still ${step} at the switch, leaves everything of bo's: ${how}`, async () => {
      fillClouds();
      engine.initSync("ana");
      await engine.mergeCloudIfNewer("ana", 0);
      const waiting = holdNext(what);
      const clearing = engine.deleteCloudData("ana");
      await settle();
      change();
      window.addEventListener("cloud-sync-merge", absorb);
      await engine.mergeCloudIfNewer("bo", 0);
      const before = engine.getSyncedSchedule?.();
      engine.queueSync(version("bo's", "bo's edit"));
      waiting.lands();
      await clearing;
      assert.equal(kept("bo"), 4);
      assert.equal(kept("ana"), 0, "ana's own clearing goes on");
      assert.equal(localStorage.getItem("planr_baseRev:bo"), "3");
      assert.deepEqual(engine.getSyncedSchedule?.(), before);
      assert.equal(engine.getLastSyncedAt(), 5);
      show("hidden"); // sends what is waiting at once, if it still is
      await settle();
      same(cloud("bo"), ["bo's", "bo's edit"]);
    });
  }

  test(`ana's clearing that starts after the switch deletes nothing: ${how}`, async () => {
    fillClouds();
    engine.initSync("ana");
    change();
    await engine.deleteCloudData("ana");
    assert.deepEqual([kept("ana"), kept("bo")], [4, 4]);
  });

  test(`ana's clearing doesn't count as bo's first read: ${how}`, async () => {
    fillClouds();
    engine.initSync("ana");
    const waiting = holdNext("onDelete");
    const clearing = engine.deleteCloudData("ana");
    change();
    waiting.lands();
    await clearing;
    const reads = [];
    globalThis.__cloud.onRead = async (path) => { reads.push(path); };
    await engine.flushNow(version("bo's"), "bo");
    assert.deepEqual(reads, [SNAPSHOT("bo")]);
  });

  test(`a flush of ana's schedule after the switch pushes nothing: ${how}`, async () => {
    engine.initSync("ana");
    change();
    await engine.mergeCloudIfNewer("bo", 0);
    await engine.flushNow(version("ana's"), "ana");
    await later();
    assert.equal(globalThis.__cloud.docs.size, 0);
    await engine.flushNow(version("bo's"), "bo");
    same(cloud("bo"), ["bo's"]);
  });
}

test("one account's clearing takes every cloud copy, and the next push starts afresh", async () => {
  fillClouds();
  engine.initSync("ana");
  window.addEventListener("cloud-sync-merge", absorb);
  await engine.mergeCloudIfNewer("ana", 0);
  await engine.deleteCloudData("ana");
  await later();
  assert.deepEqual([kept("ana"), kept("bo")], [0, 4]);
  assert.deepEqual([engine.getSyncStatus(), engine.getLastSyncedAt(), localStorage.getItem("planr_baseRev:ana")], ["idle", 0, null]);
  await engine.flushNow(version("new"), "ana");
  same(cloud("ana"), ["new"]);
  assert.equal(globalThis.__cloud.docs.get(SNAPSHOT("ana")).rev, 1);
});

test("a guest's clearing and flush reach no cloud", async () => {
  fillClouds();
  await engine.deleteCloudData(null);
  await engine.flushNow(version("guest plan"), null);
  assert.deepEqual([kept("ana"), kept("bo")], [4, 4]);
});

test("ana signs out and in again while her push runs: its failure never puts the older schedule back", async () => {
  engine.initSync("ana");
  await engine.mergeCloudIfNewer("ana", 0);
  const push = hold("onWrite");
  engine.queueSync(version("older"));
  await wait(30_000);
  engine.destroySync();
  // Her phone has synced meanwhile, and signing in again takes that in.
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), { schedule: version("older", "from the phone"), lastUpdated: 5, rev: 4 });
  engine.initSync("ana");
  window.addEventListener("cloud-sync-merge", absorb);
  assert.equal(await engine.mergeCloudIfNewer("ana", 0), "merged");
  push.fails();
  await later();
  same(cloud("ana"), ["older", "from the phone"]);
  assert.equal(globalThis.__cloud.docs.get(SNAPSHOT("ana")).rev, 4, "nothing was pushed");
});

// ── The data hook ───────────────────────────────────────────────────────────

const auth = (uid) => ({ user: uid ? { uid } : null, authLoading: false });
/** Sign-in and sync, as AuthProvider moves them, before the screen follows. */
function signIn(uid) {
  if (uid) engine.initSync(uid);
  else engine.destroySync();
  globalThis.__auth = auth(uid);
}
const App = () => { app = useScheduleDB(); return null; };
/** Runs, lets the screen draw, then waits for what its effects started. */
const inAct = async (run) => { await act(async () => { await run(); }); await act(settle); };
const redraw = () => inAct(() => root.update(createElement(App)));
async function open(uid) {
  signIn(uid);
  await inAct(() => { root = create(createElement(App)); });
}
function holdDevice() {
  let release;
  gate = new Promise((resolve) => { release = resolve; });
  return () => { gate = null; release(); };
}

for (const [state, old] of Object.entries(BOS_CLOUD)) {
  const prepare = () => {
    records.set(RECORD("ana"), version("ana's"));
    if (!old) return;
    globalThis.__cloud.docs.set(SNAPSHOT("bo"), { schedule: version(old), lastUpdated: 5, rev: 3 });
  };
  /** bo sees only bo's things, and an edit of bo's syncs. */
  async function boEdits() {
    await inAct(later);
    nothingOfAnas();
    same(titles(app.schedule), old ? [old] : []);
    await inAct(() => app.setSchedule(add("bo's edit")));
    await inAct(() => wait(500));
    await inAct(later);
    nothingOfAnas();
    same(cloud("bo"), old ? [old, "bo's edit"] : ["bo's edit"]);
    same(titles(records.get(RECORD("bo"))), old ? [old, "bo's edit"] : ["bo's edit"]);
  }

  test(`ana's edit still being saved at the switch is never queued as bo's, when bo's cloud ${state}`, async () => {
    prepare();
    await open("ana");
    await inAct(() => app.setSchedule(add("ana's edit")));
    const release = holdDevice();
    await inAct(() => wait(500));
    signIn("bo");
    release();
    await inAct(settle);
    assert.deepEqual(titles(records.get(RECORD("ana"))), ["ana's", "ana's edit"], "still saved as ana's");
    await redraw();
    await boEdits();
  });

  test(`ana's save that comes due before the screen follows is never queued as bo's, when bo's cloud ${state}`, async () => {
    prepare();
    await open("ana");
    await inAct(() => app.setSchedule(add("ana's edit")));
    signIn("bo");
    await inAct(() => wait(500));
    await redraw();
    await boEdits();
  });

  test(`guest data being moved into ana's account at the switch is never queued as bo's, when bo's cloud ${state}`, async () => {
    prepare();
    records.delete(RECORD("ana"));
    records.set("guest:data", version("ana's guest plan"));
    const read = hold("onRead");
    await open("ana");
    const release = holdDevice();
    read.lands();
    await settle();
    gate = null;
    signIn("bo");
    release();
    await inAct(settle);
    await redraw();
    await boEdits();
  });

  test(`a pull for bo that answers before bo's record is loaded isn't mixed with ana's, when bo's cloud ${state}`, async () => {
    prepare();
    records.set(RECORD("bo"), version(...(old ? [old] : [])));
    await open("ana");
    const release = holdDevice();
    signIn("bo");
    await act(async () => { root.update(createElement(App)); });
    const reads = [];
    globalThis.__cloud.onRead = async (path) => { reads.push(path); };
    show("visible"); // back from the sign-in window: the engine pulls
    await inAct(settle);
    assert.deepEqual(reads, [SNAPSHOT("bo")]);
    release();
    await inAct(settle);
    await boEdits();
  });
}

test("a guest's save that ends after signing in is not queued for the account", async () => {
  records.set("guest:data", version("ana's as a guest"));
  records.set(RECORD("bo"), version("bo's"));
  await open(null);
  await inAct(() => app.setSchedule(add("ana's edit")));
  const release = holdDevice();
  await inAct(() => wait(500));
  signIn("bo");
  release();
  await inAct(settle);
  await redraw();
  await inAct(later);
  nothingOfAnas();
});

test("a guest's changes are saved on the device, and moved into a new account", async () => {
  await open(null);
  await inAct(() => app.setSchedule(add("guest plan")));
  await inAct(() => wait(500));
  await inAct(later);
  assert.deepEqual(titles(records.get("guest:data")), ["guest plan"]);
  assert.equal(globalThis.__cloud.docs.size, 0);
  signIn("ana");
  await redraw();
  await inAct(later);
  same(titles(app.schedule), ["guest plan"]);
  same(cloud("ana"), ["guest plan"]);
  assert.equal(records.has("guest:data"), false);
});

// ── A pull that answers before the device record is loaded ──────────────────

const snapshot = (rev, ...names) => ({ schedule: version(...names), lastUpdated: 5, rev });
/** This device has the cloud's revision `rev`. */
const held = (uid, rev) => {
  localStorage.setItem(`planr_lastUpdated:${uid}`, "3");
  localStorage.setItem(`planr_baseRev:${uid}`, String(rev));
};
/** Coming back on screen, late enough for the engine to pull again. */
async function comeBack() {
  const now = Date.now() + 11_000;
  mock.method(Date, "now", () => now);
  await inAct(() => show("visible"));
}
const edit = async (title) => {
  await inAct(() => app.setSchedule(add(title)));
  await inAct(() => wait(500));
  await inAct(later);
};

for (const [device, record] of Object.entries({ "holds an empty record": version(), "holds nothing": null })) {
  test(`an early pull of bo's empty cloud copy never takes in ana's schedule, when the device ${device} for bo`, async () => {
    records.set(RECORD("ana"), version("ana's"));
    if (record) records.set(RECORD("bo"), record);
    globalThis.__cloud.docs.set(SNAPSHOT("bo"), snapshot(3));
    // ana's has been merged once, so merging an empty copy into it changes nothing.
    globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(2, "ana's", "ana's from the phone"));
    await open("ana");
    await inAct(later);
    const release = holdDevice();
    signIn("bo");
    await act(async () => { root.update(createElement(App)); });
    show("visible");
    await inAct(settle);
    nothingOfAnas();
    release();
    await inAct(settle);
    await inAct(later);
    nothingOfAnas();
    same(titles(app.schedule), []);
    same(cloud("bo"), []);
    await edit("bo's edit");
    nothingOfAnas();
    same(cloud("bo"), ["bo's edit"]);
    same(titles(records.get(RECORD("bo"))), ["bo's edit"]);
  });
}

for (const early of [true, false]) {
  const when = early ? "and an early pull" : "and no early pull";

  test(`one account, ${when}: another device's work stays on screen and in the cloud`, async () => {
    records.set(RECORD("ana"), version("mine"));
    held("ana", 3);
    globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(4, "mine", "from the phone"));
    const release = holdDevice();
    await open("ana");
    if (early) await inAct(() => show("visible"));
    release();
    await inAct(settle);
    same(titles(app.schedule), ["mine", "from the phone"]);
    assert.equal(app.synced, true);
    assert.equal(localStorage.getItem("planr_baseRev:ana"), "4");
    await edit("edit");
    same(cloud("ana"), ["mine", "from the phone", "edit"]);
    same(titles(records.get(RECORD("ana"))), ["mine", "from the phone", "edit"]);
    assert.equal([...globalThis.__cloud.docs.keys()].some((key) => key.includes("/conflicts/")), false);
  });

  test(`first sign-in with guest work, ${when}: it is moved into an account with nothing in the cloud`, async () => {
    records.set("guest:data", version("guest plan"));
    const release = holdDevice();
    await open("ana");
    if (early) await inAct(() => show("visible"));
    release();
    await inAct(settle);
    await inAct(later);
    same(titles(app.schedule), ["guest plan"]);
    same(cloud("ana"), ["guest plan"]);
    assert.equal(records.has("guest:data"), false);
  });

  test(`first sign-in with guest work, ${when}: it never replaces what the account's cloud holds`, async () => {
    records.set("guest:data", version("guest plan"));
    globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(4, "from the phone"));
    const release = holdDevice();
    await open("ana");
    if (early) await inAct(() => show("visible"));
    release();
    await inAct(settle);
    await edit("edit");
    same(cloud("ana"), ["from the phone", "edit"]);
    assert.equal(records.has("guest:data"), true);
  });

  test(`a sync due while the record loads, ${when}: the merge it pushes is taken in after the load`, async () => {
    records.set(RECORD("ana"), version("mine"));
    held("ana", 3);
    globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(4, "mine", "from the phone"));
    const release = holdDevice();
    await open("ana");
    if (early) await inAct(() => show("visible"));
    // Without an early pull this is the engine's first read as well. Neither is absorbed.
    await inAct(() => engine.flushNow(version("mine", "saved late")));
    same(cloud("ana"), ["mine", "from the phone", "saved late"]);
    assert.equal(localStorage.getItem("planr_baseRev:ana"), "3");
    release();
    await inAct(settle);
    same(titles(app.schedule), ["mine", "from the phone", "saved late"]);
    await edit("edit");
    same(cloud("ana"), ["mine", "from the phone", "saved late", "edit"]);
  });
}

test("ana to bo and back before bo's record loads: an early pull doesn't pass for the load that ended before", async () => {
  records.set(RECORD("ana"), version("mine"));
  await open("ana");
  const release = holdDevice();
  signIn("bo");
  await redraw();
  signIn("ana");
  await redraw();
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(4, "mine", "from the phone"));
  await inAct(() => show("visible"));
  release();
  await inAct(settle);
  same(titles(app.schedule), ["mine", "from the phone"]);
  await edit("edit");
  same(cloud("ana"), ["mine", "from the phone", "edit"]);
});

test("without IndexedDB, the cloud's schedule still arrives, by the first pull after the load gave up", async () => {
  noDevice = true;
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(4, "from the phone"));
  await open("ana");
  assert.equal(app.ready, true);
  await inAct(() => show("visible"));
  same(titles(app.schedule), ["from the phone"]);
  same(cloud("ana"), ["from the phone"]);
});

test("an early pull before IndexedDB fails isn't counted as held, and the next one brings it", async () => {
  records.set(RECORD("ana"), version("mine"));
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(4, "from the phone"));
  unreadable = RECORD("ana");
  signIn("ana");
  const release = holdDevice();
  await inAct(() => { root = create(createElement(App)); });
  await act(async () => { show("visible"); await settle(); });
  const claimed = localStorage.getItem("planr_baseRev:ana");
  release();
  await inAct(settle);
  assert.equal(app.ready, true);
  assert.equal(claimed, null);
  await comeBack();
  same(titles(app.schedule), ["from the phone"]);
});

test("bo's record can't be read after ana's: bo's cloud arrives, with nothing of ana's", async () => {
  records.set(RECORD("ana"), version("ana's"));
  globalThis.__cloud.docs.set(SNAPSHOT("bo"), snapshot(3, "bo's old"));
  await open("ana");
  unreadable = RECORD("bo");
  signIn("bo");
  await redraw();
  await inAct(() => show("visible"));
  same(titles(app.schedule), ["bo's old"]);
  await inAct(later);
  nothingOfAnas();
  same(cloud("bo"), ["bo's old"]);
});

// ── Another tab's record ────────────────────────────────────────────────────

for (const readable of [true, false]) {
  test(`a slow read of ana's record is never mixed into bo's, when bo's record ${readable ? "loads" : "can't be read"}`, async () => {
    records.set(RECORD("ana"), version("ana's"));
    records.set(RECORD("bo"), version("bo's"));
    await open("ana");
    const release = holdDevice();
    show("visible"); // re-reads ana's record, for what another tab wrote
    await settle();
    gate = null; // that read waits, later ones don't
    if (!readable) unreadable = RECORD("bo");
    signIn("bo");
    await redraw();
    same(titles(app.schedule), readable ? ["bo's"] : []);
    release();
    await inAct(settle);
    same(titles(app.schedule), readable ? ["bo's"] : []);
    unreadable = null;
    await inAct(() => wait(500));
    await inAct(later);
    nothingOfAnas();
  });
}

for (const uid of ["ana", null]) {
  test(`what another tab wrote is still taken in, ${uid ? "signed in" : "as a guest"}`, async () => {
    const key = uid ? RECORD(uid) : "guest:data";
    records.set(key, version("mine"));
    await open(uid);
    records.set(key, version("mine", "from the other tab"));
    records.set(`${key}:localRev`, 1);
    await inAct(() => show("visible"));
    same(titles(app.schedule), ["mine", "from the other tab"]);
  });
}

// ── Clear all data ──────────────────────────────────────────────────────────

test("switching account while Settings clears the device copy leaves all of bo's", async () => {
  fillClouds();
  records.set(RECORD("ana"), version("ana's"));
  records.set(RECORD("bo"), version("bo's"));
  await open("ana");
  const release = holdDevice();
  let clearing;
  await act(async () => {
    // As SettingsView does it, for the account on screen at the tap.
    const uid = globalThis.__auth.user.uid;
    clearing = (async () => { await app.clearData(); await engine.deleteCloudData(uid); })();
    await settle();
  });
  signIn("bo");
  release();
  await inAct(() => clearing);
  assert.equal(kept("bo"), 4);
  await redraw();
  await inAct(later);
  same(titles(app.schedule), ["bo's"]);
  same(cloud("bo"), ["bo's"]);
  same(titles(records.get(RECORD("bo"))), ["bo's"]);
  same(titles(records.get(RECORD("ana"))), []);
});

test("Settings takes the account before the first wait of the clearing", async () => {
  // This runner can't load a component; the iPhone's test renders its Settings.
  const source = await (await import("node:fs/promises")).readFile(new URL("../components/SettingsView.tsx", import.meta.url), "utf8");
  const clear = source.slice(source.indexOf("const handleClear"), source.indexOf("}, [user, onClearData, onClose"));
  assert.match(clear, /const uid = user\?\.uid \?\? null;[\s\S]*await onClearData\(\);\s*await deleteCloudData\(uid\)/);
});

/** `clearData` as an earlier draw handed it over, for the account on screen then. */
const askToClear = () => app.clearData;
const UNSAVED = "planr_unsaved:user:ana:data";

test("deleting an account whose sign-in ends first removes its record and leaves the guest alone", async () => {
  records.set(RECORD("ana"), version("ana's"));
  records.set("guest:data", version("guest plan"));
  await open("ana");
  const wipe = askToClear();
  signIn(null);
  await redraw();
  same(titles(app.schedule), ["guest plan"]);
  const guests = records.get("guest:data");
  localStorage.setItem(UNSAVED, JSON.stringify({ schedule: version("ana's"), at: 1 }));
  await inAct(() => wipe());
  await inAct(() => wait(500));
  await inAct(later);
  assert.equal(records.has(RECORD("ana")), false);
  assert.equal(localStorage.getItem(UNSAVED), null);
  same(titles(app.schedule), ["guest plan"]);
  assert.deepEqual(records.get("guest:data"), guests);
  assert.equal(globalThis.__cloud.docs.size, 0);
});

for (const readable of [true, false]) {
  test(`ana's clear that runs after the switch leaves bo alone, when bo's record ${readable ? "loads" : "can't be read"}`, async () => {
    records.set(RECORD("ana"), version("ana's"));
    records.set(RECORD("bo"), version("bo's"));
    if (!readable) unreadable = RECORD("bo");
    globalThis.__cloud.docs.set(SNAPSHOT("bo"), snapshot(3, "bo's"));
    await open("ana");
    const clear = askToClear();
    signIn("bo");
    await redraw();
    if (!readable) {
      // Only on screen: this record was never loaded.
      await inAct(() => app.setSchedule(add("bo's")));
    }
    await inAct(() => clear());
    same(titles(app.schedule), ["bo's"]);
    assert.equal(records.has(RECORD("ana")), false);
    unreadable = null;
    await inAct(() => wait(500));
    await inAct(later);
    same(cloud("bo"), ["bo's"]);
    same(titles(records.get(RECORD("bo"))), ["bo's"]);
    signIn("ana");
    await redraw();
    same(titles(app.schedule), []);
  });
}

for (const when of ["waiting for its timer", "already writing"]) {
  test(`a save of ana's ${when} at the switch doesn't bring her cleared record back`, async () => {
    records.set(RECORD("ana"), version("ana's"));
    records.set(RECORD("bo"), version("bo's"));
    await open("ana");
    const clear = askToClear();
    await inAct(() => app.setSchedule(add("ana's edit")));
    let release = () => {};
    if (when === "already writing") {
      release = holdDevice();
      await inAct(() => wait(500));
      gate = null; // only that save waits
    }
    signIn("bo");
    await redraw();
    let clearing;
    await act(async () => { clearing = clear(); await settle(); });
    release();
    await inAct(() => clearing);
    await inAct(() => wait(500));
    await inAct(later);
    assert.equal(records.has(RECORD("ana")), false);
    same(titles(app.schedule), ["bo's"]);
    nothingOfAnas();
  });
}

test("another tab still showing ana doesn't write her cleared record back", async () => {
  records.set(RECORD("ana"), version("ana's"));
  await open("ana");
  const clear = askToClear();
  const other = await import("../lib/useScheduleDB.ts?another-tab"); // its own memory, the same storage
  let theirs;
  const OtherTab = () => { theirs = other.useScheduleDB(); return null; };
  let tab;
  await inAct(() => { tab = create(createElement(OtherTab)); });
  await inAct(() => theirs.setSchedule(add("ana's edit")));
  signIn(null); // the other tab hasn't noticed yet
  await redraw();
  await inAct(() => clear());
  await inAct(() => wait(500));
  await inAct(later);
  assert.equal(records.has(RECORD("ana")), false);
  await act(async () => tab.unmount());
  // Signing in again starts a record of its own.
  signIn("ana");
  await redraw();
  await edit("new");
  same(titles(records.get(RECORD("ana"))), ["new"]);
});

for (const switched of [true, false]) {
  test(`ana's record that couldn't be loaded is still removed, ${switched ? "after the switch" : "with no switch"}`, async () => {
    records.set(RECORD("ana"), version("ana's"));
    records.set("guest:data", version("guest plan"));
    unreadable = RECORD("ana");
    await open("ana");
    const clear = askToClear();
    unreadable = null;
    if (switched) {
      signIn(null);
      await redraw();
    }
    await inAct(() => clear());
    await inAct(() => wait(500));
    assert.equal(records.has(RECORD("ana")), false);
    same(titles(app.schedule), switched ? ["guest plan"] : []);
    if (switched) return;
    // The cloud's copy makes the account usable again, and what follows is saved.
    globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(3, "from the phone"));
    await comeBack();
    await edit("new");
    same(titles(records.get(RECORD("ana"))), ["from the phone", "new"]);
  });
}

test("a clear of ana's while her record and then bo's still load removes hers", async () => {
  records.set(RECORD("ana"), version("ana's"));
  records.set(RECORD("bo"), version("bo's"));
  const release = holdDevice();
  await open("ana");
  const clear = askToClear();
  signIn("bo");
  await redraw();
  let clearing;
  await act(async () => { clearing = clear(); await settle(); });
  release();
  await inAct(() => clearing);
  await inAct(() => wait(500));
  assert.equal(records.has(RECORD("ana")), false);
  same(titles(app.schedule), ["bo's"]);
});

test("ana's clear while bo's record loads changes nothing of bo's", async () => {
  records.set(RECORD("ana"), version("ana's"));
  records.set(RECORD("bo"), version("bo's"));
  globalThis.__cloud.docs.set(SNAPSHOT("bo"), snapshot(3, "bo's"));
  await open("ana");
  const clear = askToClear();
  const release = holdDevice();
  signIn("bo");
  await redraw();
  let clearing;
  await act(async () => { clearing = clear(); await settle(); });
  await inAct(() => wait(500)); // a save of the empty schedule would come due here
  assert.deepEqual(records.get(RECORD("bo")), version("bo's"));
  release();
  await inAct(() => clearing);
  same(titles(app.schedule), ["bo's"]);
  await inAct(() => wait(500));
  await inAct(later);
  same(titles(records.get(RECORD("bo"))), ["bo's"]);
  same(cloud("bo"), ["bo's"]);
  same(titles(records.get(RECORD("ana"))), []);
});

for (const uid of ["ana", null]) {
  test(`clearing with no switch, ${uid ? "signed in" : "as a guest"}, empties the screen and the record, and marks what was removed`, async () => {
    const key = uid ? RECORD(uid) : "guest:data";
    records.set(key, version("mine"));
    if (uid) globalThis.__cloud.docs.set(SNAPSHOT(uid), snapshot(3, "mine"));
    await open(uid);
    await inAct(() => app.clearData());
    same(titles(app.schedule), []);
    same(titles(records.get(key)), []);
    assert.match(JSON.stringify(records.get(key).syncMeta.deleted), /mine/);
    await inAct(() => wait(500));
    await inAct(later);
    same(cloud("ana"), uid ? [] : null);
  });
}

test("deleting an account whose sign-out arrives late clears it as before", async () => {
  records.set(RECORD("ana"), version("ana's"));
  records.set("guest:data", version("guest plan"));
  await open("ana");
  const wipe = askToClear();
  engine.destroySync();
  await inAct(() => wipe());
  same(titles(app.schedule), []);
  same(titles(records.get(RECORD("ana"))), []);
  signIn(null);
  await redraw();
  await inAct(() => wait(500));
  same(titles(app.schedule), ["guest plan"]);
  same(titles(records.get("guest:data")), ["guest plan"]);
  same(titles(records.get(RECORD("ana"))), []);
});

test("deleting an account while the guest's record still loads clears it as before", async () => {
  records.set(RECORD("ana"), version("ana's"));
  records.set("guest:data", version("guest plan"));
  await open("ana");
  const wipe = askToClear();
  const release = holdDevice();
  signIn(null);
  await redraw();
  let wiping;
  await act(async () => { wiping = wipe(); await settle(); });
  release();
  await inAct(() => wiping);
  await inAct(() => wait(500));
  same(titles(app.schedule), ["guest plan"]);
  same(titles(records.get("guest:data")), ["guest plan"]);
  same(titles(records.get(RECORD("ana"))), []);
});

test("without IndexedDB, clearing still empties the screen", async () => {
  noDevice = true;
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(4, "mine"));
  await open("ana");
  await inAct(() => app.setSchedule(add("edit")));
  await inAct(() => app.clearData());
  same(titles(app.schedule), []);
});

// ── The device's storage ────────────────────────────────────────────────────

let pages = 0;
/** Leave the page and open it again: a new page's memory, the same storage. */
async function reopen(uid) {
  await inAct(() => window.dispatchEvent(new Event("pagehide")));
  await act(async () => root.unmount());
  engine.destroySync();
  const page = await import(`../lib/useScheduleDB.ts?page=${++pages}`);
  const Page = () => { app = page.useScheduleDB(); return null; };
  signIn(uid);
  await inAct(() => { root = create(createElement(Page)); });
}

for (const emptied of [true, false]) {
  test(`edits made offline are there after a reload, ${emptied ? "though the browser emptied its storage meanwhile" : "as usual"}`, async () => {
    records.set(RECORD("ana"), version("mine"));
    await open("ana");
    await edit("synced");
    if (emptied) records.clear();
    navigator.onLine = false;
    try {
      await edit("offline");
      await edit("offline too");
      same(titles(records.get(RECORD("ana"))), ["mine", "synced", "offline", "offline too"]);
      await reopen("ana");
      same(titles(app.schedule), ["mine", "synced", "offline", "offline too"]);
    } finally {
      navigator.onLine = true;
    }
  });
}

/** This device's markers say it holds exactly what the cloud does. */
const inStep = (uid) => {
  const { lastUpdated, rev } = globalThis.__cloud.docs.get(SNAPSHOT(uid));
  localStorage.setItem(`planr_lastUpdated:${uid}`, String(lastUpdated));
  localStorage.setItem(`planr_baseRev:${uid}`, String(rev));
};

for (const early of [true, false]) {
  test(`a device record that is gone is read from the cloud again${early ? ", also after an early pull" : ""}`, async () => {
    globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(3, "mine"));
    inStep("ana");
    const release = holdDevice();
    await open("ana");
    if (early) await inAct(() => show("visible"));
    release();
    await inAct(settle);
    same(titles(app.schedule), ["mine"]);
    await edit("new");
    same(cloud("ana"), ["mine", "new"]);
  });
}

test("a device record in step with the cloud stays as it is, and the next edit is a plain push", async () => {
  records.set(RECORD("ana"), version("mine"));
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(3, "mine"));
  inStep("ana");
  await open("ana");
  assert.equal(localStorage.getItem("planr_lastUpdated:ana"), "5");
  assert.equal(localStorage.getItem("planr_baseRev:ana"), "3");
  await edit("new");
  same(cloud("ana"), ["mine", "new"]);
  assert.equal([...globalThis.__cloud.docs.keys()].some((key) => key.includes("/conflicts/")), false);
});

test("a change kept at page close is saved though the device record is gone", async () => {
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(3, "mine"));
  inStep("ana");
  localStorage.setItem(UNSAVED, JSON.stringify({ schedule: version("mine", "last"), at: 6, rev: 4 }));
  await open("ana");
  same(titles(app.schedule), ["mine", "last"]);
  same(titles(records.get(RECORD("ana"))), ["mine", "last"]);
  assert.equal(localStorage.getItem(UNSAVED), null);
  await edit("new");
  same(cloud("ana"), ["mine", "last", "new"]);
});

test("guest work isn't moved into an account whose device record is gone but whose cloud isn't", async () => {
  records.set("guest:data", version("guest plan"));
  globalThis.__cloud.docs.set(SNAPSHOT("ana"), snapshot(3, "mine"));
  inStep("ana");
  await open("ana");
  same(titles(app.schedule), ["mine"]);
  assert.equal(records.has("guest:data"), true);
});

test("a cleared account whose cloud delete didn't finish stays cleared when it returns", async () => {
  await open("ana");
  await edit("mine");
  await inAct(() => app.clearData());
  signIn("bo"); // before the cloud's turn
  await redraw();
  same(cloud("ana"), ["mine"]);
  signIn("ana");
  await redraw();
  same(titles(app.schedule), []);
  await edit("new");
  same(cloud("ana"), ["new"]);
});

// ── Copies kept before an update ────────────────────────────────────────────

/** The model before this one, whichever this is. */
const OLDER = MODEL_VERSION - 1;
const copyOf = (key, v) => `${key}:premigrate:v${v}`;
/** What the clear must not touch: other accounts', the guest's, and keys that only look alike. */
const OTHER_COPIES = [
  copyOf(RECORD("bo"), 3), copyOf(RECORD("ana2"), 3), copyOf("guest:data", 3), copyOf(`${RECORD("ana")}2`, 3),
  `x${copyOf(RECORD("ana"), 3)}`, `${copyOf(RECORD("ana"), 3)}:kept`,
];
const copies = () => [...records.keys()].filter((key) => key.includes(":premigrate:")).sort();

for (const [how, uid] of [["with no switch", "ana"], ["as a guest", null], ["after the sign-in ended", "ana"], ["when the record couldn't be loaded", "ana"]]) {
  test(`clearing takes the account's own copies kept before an update, and only those: ${how}`, async () => {
    const key = uid ? RECORD(uid) : "guest:data";
    const others = OTHER_COPIES.filter((other) => other !== copyOf(key, 3)).sort();
    records.set(key, { ...version("mine"), modelVersion: OLDER }); // opening the app keeps a copy of this one
    for (const v of [0, 1, 12]) records.set(copyOf(key, v), version("mine"));
    for (const other of others) records.set(other, version("theirs"));
    if (how.startsWith("when")) unreadable = key;
    await open(uid);
    if (!unreadable) assert.ok(copies().includes(copyOf(key, OLDER)), "kept on opening");
    unreadable = null;
    const clear = askToClear();
    if (how.startsWith("after")) {
      signIn(null);
      await redraw();
    }
    await inAct(() => clear());
    assert.deepEqual(copies(), others);
    for (const other of others) assert.deepEqual(records.get(other), version("theirs"));
  });
}

test("the copy kept before an update stays through ordinary use", async () => {
  records.set(RECORD("ana"), { ...version("mine"), modelVersion: OLDER });
  await open("ana");
  await edit("new");
  await reopen("ana");
  assert.deepEqual(copies(), [copyOf(RECORD("ana"), OLDER)]);
  same(titles(records.get(copyOf(RECORD("ana"), OLDER))), ["mine"]);
});

// ── A change kept at page close ─────────────────────────────────────────────

for (const [when, rev] of [["another tab has saved since", 3], ["nobody has saved since", 5]]) {
  test(`a change kept at page close, when ${when}`, async () => {
    const theirs = rev === 3 ? ["mine", "from the other tab"] : ["mine"];
    records.set(RECORD("ana"), version(...theirs));
    records.set(`${RECORD("ana")}:localRev`, 5);
    localStorage.setItem(UNSAVED, JSON.stringify({ schedule: version("mine", "last"), at: Date.now(), rev }));
    await open("ana");
    same(titles(app.schedule), [...theirs, "last"]);
    same(titles(records.get(RECORD("ana"))), [...theirs, "last"]);
    assert.equal(localStorage.getItem(UNSAVED), null);
    await edit("new");
    same(titles(records.get(RECORD("ana"))), [...theirs, "last", "new"]);
  });
}

test("a change kept at page close doesn't bring back a record cleared since", async () => {
  records.set(`${RECORD("ana")}:localRev`, 6);
  localStorage.setItem(UNSAVED, JSON.stringify({ schedule: version("ana's"), at: Date.now(), rev: 5 }));
  await open("ana");
  same(titles(app.schedule), []);
  assert.equal(records.has(RECORD("ana")), false);
});

test("an edit and leaving the page at once: the next page has it", async () => {
  records.set(RECORD("ana"), version("mine"));
  await open("ana");
  await inAct(() => app.setSchedule(add("last")));
  await reopen("ana");
  same(titles(app.schedule), ["mine", "last"]);
});

test("a read of the device the browser gives up on still ends the load, and the app opens", async () => {
  records.set(RECORD("ana"), version("mine"));
  abortsRead = true;
  await open("ana");
  assert.equal(app.ready, true);
});
