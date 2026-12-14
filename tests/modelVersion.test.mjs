import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Resolves a bare URL by trying it as-is, then with a .ts extension, then
// .tsx — some imports we transitively pull in (e.g. useScheduleDB's
// `@/contexts/AuthProvider`) are .tsx files, and only ever reached via
// `import type`, but Node's module resolution still has to find *a* URL for
// them before the type-only statement is erased.
function resolveWithTsFallback(url, context, nextResolve) {
  try {
    return nextResolve(url, context);
  } catch {
    try {
      return nextResolve(`${url}.ts`, context);
    } catch {
      return nextResolve(`${url}.tsx`, context);
    }
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      return resolveWithTsFallback(url, context, nextResolve);
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        const url = new URL(specifier, context.parentURL).href;
        try {
          return nextResolve(`${url}.ts`, context);
        } catch {
          return nextResolve(`${url}.tsx`, context);
        }
      }
      throw error;
    }
  },
});

const {
  MODEL_VERSION,
  modelVersionOf,
  isNewerModel,
  needsModelMigration,
  noteModelVersion,
  isAppOutdated,
  onAppOutdatedChange,
  premigrationBackupKey,
  __resetModelGateForTests,
} = await import("../lib/modelVersion.ts");
const { safeMigrate, emptySchedule, migrate } = await import("../lib/scheduleMigrate.ts");
const { mergeSchedules } = await import("../lib/mergeSchedule.ts");
const { validateSchedule } = await import("../lib/scheduleSchema.ts");

/** A schedule as an app from before model versions would have stored it. */
function legacyRaw() {
  const s = emptySchedule();
  delete s.modelVersion;
  return JSON.parse(JSON.stringify(s));
}

test("a schedule written before versions existed reads as version 0", () => {
  assert.equal(modelVersionOf(legacyRaw()), 0);
  assert.equal(modelVersionOf(null), 0);
  assert.equal(modelVersionOf({ modelVersion: "2" }), 0);
  assert.equal(modelVersionOf({ modelVersion: -1 }), 0);
  assert.equal(modelVersionOf({ modelVersion: 1.5 }), 0);
});

test("only a higher version counts as newer", () => {
  assert.equal(isNewerModel({ modelVersion: MODEL_VERSION }), false);
  assert.equal(isNewerModel({ modelVersion: MODEL_VERSION + 1 }), true);
  assert.equal(needsModelMigration(legacyRaw()), MODEL_VERSION > 0);
  assert.equal(needsModelMigration({ modelVersion: MODEL_VERSION }), false);
});

test("loading stamps the current version, and it survives validation", () => {
  const loaded = safeMigrate(legacyRaw());
  assert.ok(loaded);
  assert.equal(loaded.modelVersion, MODEL_VERSION);
  assert.equal(Object.keys(loaded)[0], "modelVersion");
  assert.equal(emptySchedule().modelVersion, MODEL_VERSION);
  const v = validateSchedule(loaded);
  assert.equal(v.success, true);
  assert.equal(v.data.modelVersion, MODEL_VERSION);
});

test("loading twice gives the same result", () => {
  const once = safeMigrate(legacyRaw());
  const twice = safeMigrate(JSON.parse(JSON.stringify(once)));
  assert.equal(JSON.stringify(twice), JSON.stringify(once));
});

test("a merge never steps the version back", () => {
  const older = { ...emptySchedule(), modelVersion: 1 };
  const newer = { ...emptySchedule(), modelVersion: 3 };
  assert.equal(mergeSchedules({ schedule: older, lastUpdated: 1 }, { schedule: newer, lastUpdated: 2 }).modelVersion, 3);
  assert.equal(mergeSchedules({ schedule: newer, lastUpdated: 2 }, { schedule: older, lastUpdated: 1 }).modelVersion, 3);
  const unversioned = legacyRaw();
  assert.equal(mergeSchedules({ schedule: unversioned, lastUpdated: 1 }, { schedule: unversioned, lastUpdated: 1 }).modelVersion, undefined);
});

test("meeting newer data turns the app read-only, once, and tells listeners", () => {
  __resetModelGateForTests();
  const heard = [];
  onAppOutdatedChange((v) => heard.push(v));
  assert.equal(noteModelVersion({ modelVersion: MODEL_VERSION }), false);
  assert.equal(noteModelVersion(legacyRaw()), false);
  assert.equal(isAppOutdated(), false);
  assert.equal(noteModelVersion({ modelVersion: MODEL_VERSION + 1 }), true);
  assert.equal(noteModelVersion({ modelVersion: MODEL_VERSION + 2 }), true);
  assert.equal(isAppOutdated(), true);
  assert.deepEqual(heard, [true]);
  __resetModelGateForTests();
});

test("an older record gets one backup key per starting version", () => {
  if (MODEL_VERSION > 0) {
    assert.equal(premigrationBackupKey("user:u1:data", legacyRaw()), "user:u1:data:premigrate:v0");
  }
  assert.equal(premigrationBackupKey("user:u1:data", { modelVersion: MODEL_VERSION }), null);
  assert.equal(premigrationBackupKey("user:u1:data", { modelVersion: MODEL_VERSION + 1 }), null);
  assert.equal(premigrationBackupKey("user:u1:data", null), null);
  assert.equal(premigrationBackupKey("user:u1:data", []), null);
});

test("migrate on its own still accepts current data", () => {
  const m = migrate({ ...emptySchedule(), modelVersion: MODEL_VERSION });
  assert.ok(m);
});
