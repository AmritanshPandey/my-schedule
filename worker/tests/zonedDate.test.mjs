/**
 * The zoned clock must read and set local time exactly as a device in that
 * zone does, so it is compared with the engine's own Date under TZ=<zone>.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { onDevice } from "./helpers.mjs";

const { runInZone } = await import("../src/zonedDate.ts");

const ZONES = [
  "UTC", "Asia/Kolkata", "Asia/Kathmandu", "America/Los_Angeles", "America/New_York", "Europe/London",
  "Pacific/Kiritimati", "Pacific/Pago_Pago", "Australia/Lord_Howe", "America/Santiago", "Africa/Casablanca", "Africa/Cairo",
];

/** Everything core does with a Date, as plain values. */
function readings() {
  const out = [];
  const read = (d) => out.push([
    d.getTime(), d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes(),
    d.getSeconds(), d.getMilliseconds(), d.getTimezoneOffset(), d.toISOString(),
  ].join(" "));
  const start = Date.UTC(2026, 0, 1);
  // Every 7h13m of a year crosses each zone's clock changes from both sides.
  for (let ms = start; ms < start + 366 * 86_400_000; ms += 7 * 3_600_000 + 13 * 60_000) read(new Date(ms));
  for (let day = 0; day < 366; day++) {
    const iso = new Date(start + day * 86_400_000).toISOString().slice(0, 10);
    read(new Date(`${iso}T00:00:00`));
    read(new Date(iso));
    for (const minutes of [0, 30, 60, 90, 120, 150, 180, 540, 1439, 1500]) {
      const d = new Date(`${iso}T00:00:00`);
      d.setMinutes(minutes);
      read(d);
    }
    const d = new Date(`${iso}T02:30:00`);
    read(d);
    d.setDate(d.getDate() - 40);
    read(d);
    d.setHours(0, 0, 0, 0);
    read(d);
    d.setMonth(d.getMonth() + 1);
    read(d);
    read(new Date(2026, 0, day, 1, 30));
  }
  read(new Date());
  out.push(String(Date.now()), new Date("not a date").getFullYear(), new Date(0).toLocaleDateString("en-US"));
  return out;
}

for (const zone of ZONES) {
  test(`zoned clock reads like a device in ${zone}`, () => {
    const now = new Date("2026-09-21T18:45:12.345Z");
    const device = onDevice(zone, now, readings);
    assert.deepEqual(onDevice("UTC", new Date(0), () => runInZone(zone, now, readings)), device);
    // The machine's own zone must not leak in.
    assert.deepEqual(onDevice("Asia/Tokyo", new Date(0), () => runInZone(zone, now, readings)), device);
  });
}

test("the real Date is back afterwards, even when the work throws", () => {
  const real = globalThis.Date;
  assert.equal(runInZone("Asia/Kolkata", new Date(0), () => globalThis.Date === real), false);
  assert.throws(() => runInZone("Asia/Kolkata", new Date(0), () => { throw new Error("boom"); }), /boom/);
  assert.equal(globalThis.Date, real);
});

test("work that returns a promise is refused, with the real Date back", () => {
  const real = globalThis.Date;
  assert.throws(() => runInZone("UTC", new Date(0), async () => 1), /synchronous/);
  assert.equal(globalThis.Date, real);
});

test("an unknown zone falls back to UTC", () => {
  assert.equal(runInZone("Not/AZone", new Date("2026-09-21T18:45:00Z"), () => new Date().getHours()), 18);
});
