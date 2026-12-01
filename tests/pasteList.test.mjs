import test from "node:test";
import assert from "node:assert/strict";
const { pastedLines } = await import("../components/task/sheet/pasteList.ts");

test("pasted lines: one per non-empty line, bullets and numbers dropped", () => {
  assert.deepEqual(pastedLines("- Warm up\n* Squats\n• Stretch\n\n1. Row\n2) Plank\n[ ] Cool down\n[x] Done thing\r\nPlain"), [
    "Warm up",
    "Squats",
    "Stretch",
    "Row",
    "Plank",
    "Cool down",
    "Done thing",
    "Plain",
  ]);
  assert.deepEqual(pastedLines("  \n\n"), []);
  // A number inside the text is kept.
  assert.deepEqual(pastedLines("3x10 pushups\n10 minute walk"), ["3x10 pushups", "10 minute walk"]);
});
