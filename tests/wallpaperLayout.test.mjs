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



const { layoutWallpaper, dayPartLabel } = await import("@/packages/core/lib/wallpaperLayout.ts");

// iPhone 15/16 Pro export size and an iPhone Pro Max one.
const W = 1179, H = 2556;
const at = (h, m = 0) => ({ minutes: h * 60 + m });

test("times fall into the Routine screen's parts of the day", () => {
  assert.equal(dayPartLabel(6 * 60), "Morning");
  assert.equal(dayPartLabel(11 * 60 + 59), "Morning");
  assert.equal(dayPartLabel(12 * 60), "Afternoon");
  assert.equal(dayPartLabel(17 * 60), "Evening");
  assert.equal(dayPartLabel(23 * 60), "Evening");
});

test("the card stays between the clock and widgets and the flashlight/camera row", () => {
  const many = Array.from({ length: 20 }, (_, i) => at(6 + (i % 17)));
  for (const [w, h] of [[W, H], [1320, 2868], [1080, 2340]]) {
    const l = layoutWallpaper(w, h, many, { header: true });
    assert.ok(l.cardTop >= h * 0.33, "below the clock and widgets");
    assert.ok(l.cardTop + l.cardH <= h * 0.87, "above the bottom controls");
  }
});

test("items are grouped by part of the day, each group labelled once", () => {
  const l = layoutWallpaper(W, H, [at(6), at(6, 30), at(12), at(20), at(23)], { header: true });
  const kinds = l.rows.map((r) => (r.kind === "group" ? r.label : r.kind));
  assert.deepEqual(kinds, ["Morning", "item", "item", "Afternoon", "item", "Evening", "item", "item"]);
});

test("rows never overlap and run top to bottom inside the card", () => {
  const l = layoutWallpaper(W, H, [at(6), at(9), at(13), at(18), at(21)], { header: true });
  let y = l.rows[0].top;
  assert.ok(y >= l.cardTop + l.pad, "first row is inside the card's padding");
  for (const r of l.rows) {
    assert.ok(r.top >= y - 0.001, "no overlap");
    y = r.top + r.height;
  }
  assert.ok(y <= l.cardTop + l.cardH - l.pad + 0.001, "last row ends inside the card");
});

test("a long day keeps its type size and ends with +N more instead of shrinking", () => {
  const short = layoutWallpaper(W, H, [at(6)], { header: true });
  const items = Array.from({ length: 24 }, (_, i) => at(5 + Math.floor(i * 0.75)));
  const l = layoutWallpaper(W, H, items, { header: true });
  assert.equal(l.itemFontPx, short.itemFontPx, "same type size as a short day");
  const shown = l.rows.filter((r) => r.kind === "item").length;
  const more = l.rows.at(-1);
  assert.equal(more.kind, "more");
  assert.equal(more.count, items.length - shown);
  assert.ok(shown >= 6, "still shows a useful number of items");
  assert.deepEqual(l.rows.filter((r) => r.kind === "item").map((r) => r.item), items.slice(0, shown), "the earliest items, in order");
});

test("a day that fits shows everything and no +N more", () => {
  const items = [at(6), at(6, 30), at(8, 15), at(9), at(12), at(21, 30), at(23)];
  const l = layoutWallpaper(W, H, items, { header: true });
  assert.equal(l.rows.filter((r) => r.kind === "item").length, items.length);
  assert.ok(!l.rows.some((r) => r.kind === "more"));
});

test("an empty day has one empty row, and no header leaves no header space", () => {
  const l = layoutWallpaper(W, H, [], { header: false });
  assert.equal(l.header, null);
  assert.deepEqual(l.rows.map((r) => r.kind), ["empty"]);
  assert.ok(Math.abs(l.rows[0].top - (l.cardTop + l.pad)) < 0.001);
});
