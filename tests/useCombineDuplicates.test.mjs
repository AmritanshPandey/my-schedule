import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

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

const { planCombineToast } = await import("@/packages/core/lib/combineDuplicates.ts");
const { deleteTimeOptions } = await import("@/packages/core/lib/taskMutations.ts");

test("the combine toast names one block, or counts several", () => {
  assert.equal(planCombineToast([{ title: "Gym", count: 3, survivorId: "a" }]), "Combined 3 Gym tasks into one");
  assert.equal(planCombineToast([{ title: "Gym", count: 2, survivorId: "a" }, { title: "Read", count: 2, survivorId: "b" }]), "Combined duplicates in 2 blocks");
  assert.equal(planCombineToast([]), null);
});

test("a day with several times offers to delete just one of them", () => {
  const two = { id: "g", title: "Gym", planId: "p", startTime: "06:00 AM", endTime: "07:00 AM", slots: [{ startTime: "06:00 AM", endTime: "07:00 AM" }, { startTime: "06:00 PM", endTime: "07:00 PM" }] };
  assert.deepEqual(deleteTimeOptions(two), [
    { slotIndex: 0, label: "Only the 6:00–7:00 AM time" },
    { slotIndex: 1, label: "Only the 6:00–7:00 PM time" },
  ]);
  assert.deepEqual(deleteTimeOptions({ ...two, slots: undefined }), []);
});

const { groupsToAnnounce } = await import("@/packages/core/lib/combineDuplicates.ts");

test("each block is announced the first time it's combined, not only the first block", () => {
  const seen = new Set();
  const gym = { title: "Gym", count: 2, survivorId: "a", key: "gym|p" };
  const read = { title: "Read", count: 2, survivorId: "b", key: "read|p" };
  assert.deepEqual(groupsToAnnounce([gym], seen), [gym]);
  // The same block combining again after a sync stays quiet…
  assert.deepEqual(groupsToAnnounce([gym], seen), []);
  // …but a renamed copy that joins a different block later is announced.
  assert.deepEqual(groupsToAnnounce([gym, read], seen), [read]);
});
