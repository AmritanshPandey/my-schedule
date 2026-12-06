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

const { topLevelCategories, childrenOf, groupOf, canBeParent, removeCategoryLiftingChildren } = await import("@/packages/core/lib/taskCategories.ts");
const { migrate } = await import("@/packages/core/lib/scheduleMigrate.ts");

const cat = (id, parentId) => ({ id, title: id, icon: "star", color: "orange", ...(parentId ? { parentId } : {}) });
const cats = () => [cat("health"), cat("cardio", "health"), cat("yoga", "health"), cat("work")];

test("topLevel excludes children", () => {
  assert.deepEqual(topLevelCategories(cats()).map((c) => c.id), ["health", "work"]);
  assert.deepEqual(childrenOf(cats(), "health").map((c) => c.id), ["cardio", "yoga"]);
});

test("groupOf returns group and type", () => {
  const r = groupOf(cats(), "cardio");
  assert.equal(r.group.id, "health");
  assert.equal(r.type.id, "cardio");
  const top = groupOf(cats(), "work");
  assert.equal(top.group.id, "work");
  assert.equal(top.type, null);
  assert.equal(groupOf(cats(), "nope"), null);
});

test("parent of a child is rejected", () => {
  const all = cats();
  assert.equal(canBeParent(all, "work", "cardio"), true); // a child may be regrouped
  assert.equal(canBeParent(all, "cardio", "work"), false); // cardio is a child, cannot be a parent
  assert.equal(canBeParent(all, "health", "work"), true);
  assert.equal(canBeParent(all, "work", "health"), false); // health has children
  assert.equal(canBeParent(all, "work", "work"), false);
  assert.equal(canBeParent(all, "missing", "work"), false);
});

test("normalizer drops dangling parentId", () => {
  const s = migrate({ categories: [cat("a"), cat("b", "a"), cat("c", "ghost"), cat("d", "d"), cat("e", "b")], activities: {} });
  const by = Object.fromEntries(s.categories.map((c) => [c.id, c.parentId]));
  assert.equal(by.b, "a");
  assert.equal(by.c, undefined);
  assert.equal(by.d, undefined);
  assert.equal(by.e, undefined); // b is a child; one level only
});

test("deleting a group lifts its children", () => {
  const next = removeCategoryLiftingChildren(cats(), "health");
  assert.deepEqual(next.map((c) => c.id), ["cardio", "yoga", "work"]);
  assert.ok(next.every((c) => !("parentId" in c) || c.parentId === undefined));
  assert.equal(removeCategoryLiftingChildren(cats(), "cardio").length, 3);
});
