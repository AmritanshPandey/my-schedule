import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/** The 8-point ladder (DESIGN.md, "Hierarchy"). The iPhone app has its own copy of this check. */
const LADDER = [12, 14, 16, 20, 24, 32, 40, 48, 56, 64, 72];
/** Blocks packed inside the calendar grid may also use 10px, and nothing else. */
const PACKED = /(TaskBlockCard|TimelineDraftCard|RitualOverlayLayer|MilestoneTimeline)\.tsx$/;

test("every text size on the website is on the 8-point ladder", () => {
  const off = ["components", "app"].flatMap((dir) =>
    readdirSync(dir, { recursive: true })
      .filter((f) => f.endsWith(".tsx"))
      .flatMap((f) =>
        [...readFileSync(`${dir}/${f}`, "utf8").matchAll(/text-\[([\d.]+)px\]/g)]
          .map((m) => Number(m[1]))
          .filter((px) => !LADDER.includes(px) && !(px === 10 && PACKED.test(f)))
          .map((px) => `${dir}/${f}: ${px}px`),
      ),
  );
  assert.deepEqual(off, []);
});
