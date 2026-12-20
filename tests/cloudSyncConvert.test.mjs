/**
 * A push that has to merge reads the cloud copy inside its transaction, and
 * that copy may have been written by an older build. These run the real web and
 * native sync engines against a small in-memory Firestore.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// ── Stand-ins for Firebase and the device ───────────────────────────────────

const docs = new Map(); // path → document
const errors = []; // logError calls
let attempts = 1; // how often a transaction callback runs, as under contention
globalThis.__cloud = {
  doc: (base, ...parts) => ({ path: [base?.path, ...parts].filter(Boolean).join("/") }),
  collection: (_db, ...parts) => ({ path: parts.join("/") }),
  serverTimestamp: () => "now",
  getDoc: async (ref) => snap(ref),
  setDoc: async (ref, data) => void docs.set(ref.path, data),
  deleteDoc: async (ref) => void docs.delete(ref.path),
  getDocs: async () => ({ docs: [] }),
  runTransaction: async (_db, run) => {
    let writes;
    for (let i = 0; i < attempts; i++) {
      writes = [];
      await run({ get: async (ref) => snap(ref), set: (ref, data) => writes.push([ref.path, data]) });
    }
    for (const [path, data] of writes) docs.set(path, data);
  },
  logError: (source, error) => void errors.push([source, String(error)]),
};
function snap(ref) {
  const data = docs.get(ref.path);
  return { exists: () => data !== undefined, data: () => structuredClone(data) };
}

const stub = (names, extra = "") =>
  `data:text/javascript,${encodeURIComponent(`export const { ${names} } = globalThis.__cloud;${extra}`)}`;
const FIRESTORE = stub("doc, getDoc, setDoc, deleteDoc, collection, getDocs, runTransaction, serverTimestamp");
const FIREBASE = `data:text/javascript,${encodeURIComponent("export const db = {};")}`;
const ERROR_LOG = stub("logError");
const LOCAL_META = `data:text/javascript,${encodeURIComponent(`
  export const getLocalBaseRev = () => null;
  export const getLocalLastUpdated = () => 1;
  export const writeLocalBaseRev = () => {};
  export const clearLocalBaseRev = () => {};`)}`;
const STUBS = {
  "firebase/firestore": FIRESTORE,
  "@/lib/firebase": FIREBASE,
  "./firebase": FIREBASE,
  "@/lib/errorLog": ERROR_LOG,
  "./errorLog": ERROR_LOG,
  "@/lib/localMeta": LOCAL_META,
  "../storage/localMeta": LOCAL_META,
  "react-native": `data:text/javascript,${encodeURIComponent(
    "export const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };",
  )}`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return { url: STUBS[specifier], shortCircuit: true };
    const target = specifier.startsWith("@/")
      ? new URL(`../${specifier.slice(2)}`, import.meta.url).href
      : specifier.startsWith("@planr/core/")
        ? new URL(`../packages/core/${specifier.slice("@planr/core/".length)}`, import.meta.url).href
        : specifier;
    try {
      return nextResolve(target, context);
    } catch (error) {
      if (target === specifier && !specifier.startsWith(".")) throw error;
      return nextResolve(`${target}.ts`, context);
    }
  },
});

globalThis.window = new EventTarget();
globalThis.document = new EventTarget();
if (!globalThis.navigator?.onLine) {
  Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
}

const { safeMigrate, emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { localISODate } = await import("@/packages/core/lib/dateUtils.ts");
const { MODEL_VERSION } = await import("@/packages/core/lib/modelVersion.ts");
const { storedForMerge } = await import("@/packages/core/lib/mergeStored.ts");
const engines = {
  web: await import("@/lib/cloudSync.ts"),
  native: await import("@/apps/native/src/lib/cloudSync.ts"),
};

// ── Fixtures ────────────────────────────────────────────────────────────────

const SNAPSHOT = "users/u1/data/snapshot";
const now = Date.now();
const sec = (ms) => Math.floor(ms / 1000);
const DAY = 86_400_000;
const clone = (v) => JSON.parse(JSON.stringify(v));

const withPlan = (over = {}, stamp = sec(now - 2 * DAY)) => clone({
  ...emptySchedule(),
  modelVersion: 2,
  plans: [{ id: "p1", title: "Cut", category: "health", emoji: "barbell", color: "emerald", items: [], ...over }],
  progressTrackers: [{ id: "t1", planId: "p1", title: "Weight", type: "number", goalValue: 70 }],
  syncMeta: { updated: { "p|p1": stamp } },
});
const withRitual = (completions) => clone({
  ...emptySchedule(),
  modelVersion: 1,
  rituals: [{ id: "r1", title: "Read", time: "08:00 AM", icon: "star", color: "sky" }],
  ritualCompletions: completions,
});
const historyOf = (s) => Object.values(s.activities).flat().filter((t) => t.id === "r1").flatMap((t) => t.completionHistory ?? []);

/** Push `local` from a device that has not incorporated the cloud's revision. */
async function push(engine, local, cloud, { runs = 1 } = {}) {
  docs.clear();
  errors.length = 0;
  attempts = runs;
  docs.set(SNAPSHOT, { schedule: cloud, lastUpdated: now, rev: 7 });
  engine.initSync("u1");
  await engine.flushNow(local);
  await new Promise((r) => setTimeout(r, 0)); // the daily backup is fire-and-forget
  const status = engine.getSyncStatus();
  engine.destroySync();
  return { status, doc: docs.get(SNAPSHOT), paths: [...docs.keys()] };
}

// ── Both engines ────────────────────────────────────────────────────────────

for (const [name, engine] of Object.entries(engines)) {
  test(`${name}: a newer plan edit from a v2 build keeps both the edit and the goal link`, async () => {
    const local = safeMigrate(withPlan());
    const { status, doc } = await push(engine, local, withPlan({ title: "Edited in v2" }, sec(now)), { runs: 2 });
    assert.equal(status, "merged");
    assert.equal(doc.rev, 8);
    assert.equal(doc.schedule.modelVersion, MODEL_VERSION);
    assert.equal(doc.schedule.plans[0].title, "Edited in v2");
    assert.equal(doc.schedule.plans[0].goalId, "goal_p1");
    assert.equal(doc.schedule.progressTrackers[0].goalId, "goal_p1");
    assert.deepEqual(doc.schedule.goals.map((g) => g.id), ["goal_p1"]);
  });

  test(`${name}: a newer routine completion from a v1 build survives as a task event`, async () => {
    const date = localISODate(new Date(now - DAY));
    const local = safeMigrate(withRitual([]));
    assert.equal(historyOf(local).length, 0);
    const { status, doc } = await push(engine, local, withRitual([{ id: "c1", ritualId: "r1", date }]));
    assert.equal(status, "merged");
    const done = historyOf(doc.schedule).filter((e) => e.id === "c1");
    assert.equal(done.length, 1);
    assert.equal(done[0].completionType, "task");
    assert.equal(localISODate(new Date(done[0].completedAt)), date);
  });

  for (const [what, cloud] of [
    ["fails validation", withPlan({ startDate: "not a date" })],
    ["has no schedule structure", { hello: "world" }],
  ]) {
    test(`${name}: a cloud copy that ${what} is left exactly as it was`, async () => {
      const before = clone(cloud);
      const { status, doc, paths } = await push(engine, safeMigrate(withPlan()), cloud, { runs: 2 });
      assert.equal(status, "error");
      assert.deepEqual(doc, { schedule: before, lastUpdated: now, rev: 7 });
      assert.deepEqual(paths, [SNAPSHOT], "no conflict or backup written either");
      const logged = errors.filter(([source]) => source === "cloudsync:validation");
      assert.equal(logged.length, 1, "logged once, not once per transaction attempt");
      assert.match(logged[0][1], /cloud copy could not be read/);
    });
  }
}

// Last: meeting newer data turns the whole process read-only.
test("a cloud copy from a newer build is still refused, untouched", async () => {
  const { __resetModelGateForTests } = await import("@/packages/core/lib/modelVersion.ts");
  for (const engine of Object.values(engines)) {
    const cloud = { ...withPlan(), modelVersion: MODEL_VERSION + 1 };
    const { status, doc } = await push(engine, safeMigrate(withPlan()), cloud);
    assert.equal(status, "outdated");
    assert.deepEqual(doc.schedule, cloud);
    __resetModelGateForTests();
  }
});

// ── The same merge between two tabs ─────────────────────────────────────────

test("a record another tab wrote with an older build is converted before merging", () => {
  const stored = storedForMerge(withPlan());
  assert.equal(stored.modelVersion, MODEL_VERSION);
  assert.equal(stored.plans[0].goalId, "goal_p1");
  assert.equal(storedForMerge(null), null);
  assert.equal(storedForMerge(withPlan({ startDate: "not a date" })), null);
});

test("a record in this build's shape, or a newer one, is merged as it is", () => {
  for (const modelVersion of [MODEL_VERSION, MODEL_VERSION + 1]) {
    const raw = { ...withPlan(), modelVersion };
    assert.equal(storedForMerge(raw), raw);
  }
});
