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

const { safeMigrate, emptySchedule } = await import("../lib/scheduleMigrate.ts");
const { guessTaskDefaults } = await import("../lib/taskGuess.ts");

const TODAY = "2026-12-14";

function looseTask(extra = {}) {
  return { id: "rent", title: "Pay rent", startTime: "9:00 AM", endTime: "9:30 AM", planId: "", ...extra };
}

test("a loose task keeps no plan through load and reload", () => {
  const raw = emptySchedule();
  raw.plans = [{ id: "gym", title: "Gym", category: "fitness", emoji: "barbell", color: "cyan", items: [] }];
  raw.activities.monday = [looseTask()];
  const loaded = safeMigrate(raw);
  assert.equal(loaded.activities.monday[0].planId, "");
  const again = safeMigrate(JSON.parse(JSON.stringify(loaded)));
  assert.equal(again.activities.monday[0].planId, "");
});

test("a schedule of only loose tasks gets no invented plan", () => {
  const raw = emptySchedule();
  raw.activities.monday = [looseTask()];
  const loaded = safeMigrate(raw);
  assert.equal(loaded.plans.length, 0);
  assert.equal(safeMigrate(JSON.parse(JSON.stringify(loaded))).plans.length, 0);
});

test("a task from before plans existed is still rescued into a plan", () => {
  const raw = emptySchedule();
  const { planId: _drop, ...orphan } = looseTask();
  raw.activities.monday = [orphan];
  const loaded = safeMigrate(raw);
  assert.equal(loaded.plans.length, 1);
  assert.equal(loaded.activities.monday[0].planId, loaded.plans[0].id);
});

test("a new task with no matching block starts with no plan", () => {
  const raw = emptySchedule();
  raw.plans = [{ id: "gym", title: "Gym", category: "fitness", emoji: "barbell", color: "cyan", items: [] }];
  raw.preferences = { lastTaskPlanId: "gym" };
  const g = guessTaskDefaults(safeMigrate(raw), "Pay rent", TODAY);
  assert.equal(g.source, "default");
  assert.equal(g.planId, undefined);
});
