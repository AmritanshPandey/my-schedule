/**
 * When the sync engine (lib/cloudSync.ts) tries again after a failure, run for
 * real against a stand-in cloud document and a clock the test moves.
 * apps/native/__tests__/cloudSyncRetry.test.ts holds the iPhone's engine to the same.
 */
import test, { afterEach, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const STAND_INS = {
  "@/lib/firebase": "export const db = {};",
  "@/lib/errorLog": "export const logError = () => {};",
  "firebase/firestore": `
    const path = (...parts) => ({ path: parts.slice(1).join("/") });
    export const doc = path, collection = path, serverTimestamp = () => 0;
    export const setDoc = async () => {}, deleteDoc = async () => {}, getDocs = async () => ({ docs: [] });
    const snap = (ref) => { const data = globalThis.__cloud.docs.get(ref.path); return { exists: () => !!data, data: () => data }; };
    export const getDoc = async (ref) => snap(ref);
    export const runTransaction = async (db, run) => {
      const writes = [];
      await run({ get: async (ref) => snap(ref), set: (ref, data) => writes.push([ref.path, structuredClone(data)]) });
      if (writes.some(([key]) => key.endsWith("data/snapshot"))) await globalThis.__cloud.onPush();
      for (const [key, data] of writes) globalThis.__cloud.docs.set(key, data);
    };`,
};
STAND_INS["./firebase"] = STAND_INS["@/lib/firebase"];
STAND_INS["./errorLog"] = STAND_INS["@/lib/errorLog"];
const ROOT = new URL("../", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STAND_INS[specifier] && context.parentURL?.endsWith("/lib/cloudSync.ts")) {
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

class Storage {
  getItem(key) { return Object.hasOwn(this, key) ? this[key] : null; }
  setItem(key, value) { this[key] = String(value); }
  removeItem(key) { delete this[key]; }
}
const stub = (name, value) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
stub("localStorage", new Storage());
stub("navigator", { onLine: true });
stub("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
stub("window", new EventTarget());

const engine = await import("../lib/cloudSync.ts");
const { emptySchedule } = await import("../packages/core/lib/scheduleMigrate.ts");

const version = (title) => ({ ...emptySchedule(), plans: [{ id: "plan", title, category: "health", emoji: "run", color: "emerald", items: [] }] });
const cloud = (uid = "ana") => globalThis.__cloud.docs.get(`users/${uid}/data/snapshot`)?.schedule.plans[0].title ?? null;
let pushes;
const fails = async () => { pushes++; throw new Error("no connection"); };
const works = async () => { pushes++; };
/** A push that waits until the test ends it. */
function held() {
  const push = {};
  globalThis.__cloud.onPush = () => { pushes++; return new Promise((resolve, reject) => { push.lands = resolve; push.fails = () => reject(new Error("no connection")); }); };
  return push;
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve)); };
const wait = async (ms) => { mock.timers.tick(ms); await settle(); };

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  mock.method(console, "warn", () => {});
  globalThis.localStorage = new Storage();
  globalThis.__cloud = { docs: new Map(), onPush: works };
  document.visibilityState = "visible";
  engine.initSync("ana");
  await engine.mergeCloudIfNewer("ana", 0);
  pushes = 0;
});
afterEach(() => {
  engine.destroySync();
  mock.timers.reset();
  mock.restoreAll();
});

/** `title` fails to sync, and so do the retries before number `due`, which is next. */
async function failUntilRetry(due, title) {
  globalThis.__cloud.onPush = fails;
  await engine.flushNow(version(title));
  for (const delay of [5_000, 15_000].slice(0, due - 1)) await wait(delay);
  assert.equal(pushes, due);
}

test("a retry that comes due during a newer sync never puts the older schedule back", async () => {
  await failUntilRetry(1, "one");
  // Another device's work comes in, and is being synced when the retry comes due.
  globalThis.__cloud.docs.set("users/ana/data/snapshot", { schedule: version("two"), lastUpdated: 5, rev: 1 });
  const absorb = (event) => { event.detail.absorbed = true; };
  window.addEventListener("cloud-sync-merge", absorb);
  assert.equal(await engine.mergeCloudIfNewer("ana", 0), "merged");
  window.removeEventListener("cloud-sync-merge", absorb);
  const push = held();
  const syncing = engine.flushNow(version("two"));
  await settle();
  await wait(5_000);
  push.lands();
  await syncing;
  globalThis.__cloud.onPush = works;
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  await wait(60_000);
  assert.equal(cloud(), "two");
});

for (const [due, delay] of [[1, 5_000], [2, 15_000], [3, 45_000]]) {
  test(`a sync that fails after retry ${due} came due during it is retried, with its own schedule`, async () => {
    await failUntilRetry(due, "older");
    const push = held();
    const syncing = engine.flushNow(version("newest"));
    await settle();
    await wait(delay);
    push.fails();
    await syncing;
    globalThis.__cloud.onPush = works;
    await wait(delay - 1);
    assert.equal(cloud(), null, "not before the usual delay");
    await wait(1);
    assert.equal(cloud(), "newest");
  });
}

test("a retry that comes due after an edit reset the count still leaves a delay before the next", async () => {
  await failUntilRetry(1, "older");
  const push = held();
  engine.queueSync(version("newest"));
  const syncing = engine.flushNow(version("newest"));
  await settle();
  await wait(5_000);
  push.fails();
  await syncing;
  globalThis.__cloud.onPush = works;
  await wait(4_999);
  assert.equal(cloud(), null);
  await wait(1);
  assert.equal(cloud(), "newest");
});

test("without a connection the retries stop after three", async () => {
  await failUntilRetry(1, "one");
  for (let i = 0; i < 20; i++) await wait(60_000);
  assert.equal(pushes, 4, "the sync and its three retries");
});

test("a retry due for one account does nothing after a switch to another", async () => {
  await failUntilRetry(3, "ana's");
  engine.initSync("bo");
  await engine.mergeCloudIfNewer("bo", 0);
  await wait(60_000);
  assert.equal(pushes, 3);
  // And bo has all three retries.
  await engine.flushNow(version("bo's"));
  for (let i = 0; i < 5; i++) await wait(60_000);
  assert.equal(pushes, 7);
  assert.equal(cloud("bo"), null);
});
