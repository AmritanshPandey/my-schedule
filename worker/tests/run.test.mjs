/** The cron run end to end, against a fake Firestore and push service. */
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, webcrypto } from "node:crypto";
import { rawSchedule, task } from "./helpers.mjs";

const { default: workerModule } = await import("../src/index.ts");

const b64 = (bytes) => Buffer.from(bytes).toString("base64url");
async function ecKeys() {
  const pair = await webcrypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { publicKey: b64(await webcrypto.subtle.exportKey("raw", pair.publicKey)), privateKey: (await webcrypto.subtle.exportKey("jwk", pair.privateKey)).d };
}
const vapid = await ecKeys();
const device = await ecKeys();
const env = {
  FIREBASE_PROJECT_ID: "test", FIREBASE_CLIENT_EMAIL: "test@example.test",
  FIREBASE_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }),
  VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, VAPID_SUBJECT: "mailto:test@example.test",
};

function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  return { mapValue: { fields: fieldsOf(v) } };
}
const fieldsOf = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, encode(v)]));

/**
 * Run the cron once over `users` at `now`; what was pushed, read, written,
 * deleted and logged. `devices` maps a device id to how its push service
 * answers: a status, or "network" for no answer. One device "s1" that takes
 * the push by default. A push to "s1" is listed as the uid, to another device
 * as "uid/device".
 */
async function runCron(users, now, docs = new Map()) {
  for (const [uid, u] of Object.entries(users)) {
    docs.set(`users/${uid}/push/config`, { settings: u.settings ?? { enabled: true, tasks: true, rituals: true, streakNudge: false }, timeZone: u.timeZone ?? "UTC" });
    if (u.schedule !== undefined) docs.set(`users/${uid}/data/snapshot`, { schedule: u.schedule });
    for (const id of Object.keys(u.devices ?? (u.noDevice ? {} : { s1: 201 }))) docs.set(`users/${uid}/pushSubscriptions/${id}`, { subscription: { endpoint: `https://push.test/${uid}${id === "s1" ? "" : `/${id}`}`, keys: { p256dh: device.publicKey, auth: b64(new Uint8Array(16)) } } });
  }
  const seen = { pushed: [], read: [], written: [], deleted: [], log: [] };
  const root = "projects/test/databases/(default)/documents/";
  const doc = (path) => ({ name: root + path, fields: fieldsOf(docs.get(path)) });
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  const under = (segment) => [...docs.keys()].filter((p) => p.split("/").at(-2) === segment).map((p) => ({ document: doc(p) }));
  const realFetch = globalThis.fetch;
  const fetchMock = async (url, init = {}) => {
    const u = new URL(url);
    if (u.host === "oauth2.googleapis.com") return json({ access_token: "t", expires_in: 3600 });
    if (u.host === "push.test") {
      const [uid, id = "s1"] = u.pathname.slice(1).split("/");
      seen.pushed.push(u.pathname.slice(1));
      const answer = users[uid].devices?.[id] ?? 201;
      if (answer === "network") throw new TypeError("fetch failed");
      return new Response(null, { status: answer });
    }
    assert.equal(u.host, "firestore.googleapis.com", "no other host is contacted");
    const path = decodeURIComponent(u.pathname).split("/documents")[1].replace(/^\//, "");
    if (path === ":runQuery") return json(under(JSON.parse(init.body).structuredQuery.from[0].collectionId));
    if (init.method === "PATCH") {
      seen.written.push(path);
      docs.set(path, { date: JSON.parse(init.body).fields.date.stringValue, keys: JSON.parse(init.body).fields.keys.arrayValue.values.map((v) => v.stringValue) });
      return json({});
    }
    if (init.method === "DELETE") {
      seen.deleted.push(path);
      docs.delete(path);
      return json({});
    }
    assert.ok(!init.method || init.method === "GET", `unexpected ${init.method}`);
    seen.read.push(path);
    if (users[path.split("/")[1]]?.unreachable) return json({}, 500);
    if (path.endsWith("/pushSubscriptions")) return json({ documents: [...docs.keys()].filter((p) => p.startsWith(`${path}/`)).map(doc) });
    return docs.has(path) ? json(doc(path)) : json({}, 404);
  };
  globalThis.fetch = fetchMock;
  const logs = ["log", "warn", "error"].map((level) => mock.method(console, level, (...args) => seen.log.push(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "))));
  mock.timers.enable({ apis: ["Date"], now: new Date(now).getTime() });
  try {
    let done;
    await workerModule.scheduled({}, env, { waitUntil: (p) => { done = p; } });
    await done;
  } finally {
    mock.timers.reset();
    logs.forEach((m) => m.mock.restore());
    globalThis.fetch = realFetch;
  }
  return { ...seen, docs };
}

const NOW = "2026-09-21T07:00:30Z";
const good = () => rawSchedule({ routines: [{ id: "rt", title: "Morning" }], activities: { monday: [task("Secret-title", "7:00 AM", { routineId: "rt" })] } });

test("one user's bad data doesn't stop the others, and nothing personal is logged", async () => {
  const out = await runCron({
    a_garbage: { schedule: "garbage" },
    b_broken: { schedule: rawSchedule({ activities: { monday: [task("Secret-title", "7:00 AM", { completionHistory: [{ completedAt: "nonsense" }] })] } }) },
    c_newer: { schedule: { ...good(), modelVersion: 99 } },
    d_unreachable: { schedule: good(), unreachable: true },
    e_settings: { schedule: good(), settings: { enabled: true, nudgeTime: 5 }, timeZone: 7 },
    f_empty: {},
    z_good: { schedule: good() },
  }, NOW);
  // A time zone and nudge time that can't be read cost nobody a reminder: the
  // zone falls back to UTC, where it is 7:00 AM.
  assert.deepEqual(out.pushed, ["e_settings", "z_good"]);
  assert.deepEqual(out.docs.get("users/e_settings/push/sent"), { date: "2026-09-21", keys: ["planr-ritual-Secret-title-2026-09-21"] });
  assert.ok(out.log.some((l) => l.includes("c_newer") && l.includes("model 99")));
  assert.doesNotMatch(out.log.join("\n"), /Secret-title/);
  assert.deepEqual(out.written.filter((p) => !p.endsWith("/push/sent")), [], "only the sent marker is ever written");
});

test("the schedule isn't read when reminders are off or no device is registered", async () => {
  const out = await runCron({
    off: { schedule: good(), settings: { enabled: false } },
    no_device: { schedule: good(), noDevice: true },
    on: { schedule: good() },
  }, NOW);
  assert.deepEqual(out.read.filter((p) => p.endsWith("/data/snapshot")), ["users/on/data/snapshot"]);
  assert.deepEqual(out.pushed, ["on"]);
});

test("a reminder is sent once, and the marker follows the user's own date", async () => {
  // An id with a date in it must not be taken for the day.
  const schedule = rawSchedule({ activities: { monday: [task("run-2020-01-01", "7:00 AM"), task("walk", "7:01 AM")] } });
  const users = { u: { schedule, timeZone: "Asia/Kolkata" } };
  const first = await runCron(users, "2026-09-21T01:30:10Z");
  assert.deepEqual(first.pushed, ["u"]);
  assert.equal(first.docs.get("users/u/push/sent").date, "2026-09-21");
  const second = await runCron(users, "2026-09-21T01:31:10Z", first.docs);
  assert.deepEqual(second.pushed, ["u"], "only the second task is new");
  assert.deepEqual(second.docs.get("users/u/push/sent").keys, ["planr-task-run-2020-01-01-2026-09-21-0", "planr-task-walk-2026-09-21-0"]);
});

test("a push that fails doesn't stop the next user, and keeps the device", async () => {
  for (const answer of ["network", 500]) {
    const out = await runCron({ a: { schedule: good(), devices: { s1: answer } }, b: { schedule: good() } }, NOW);
    assert.deepEqual(out.pushed, ["a", "b"], String(answer));
    assert.deepEqual(out.deleted, [], String(answer));
    assert.deepEqual(out.written, ["users/a/push/sent", "users/b/push/sent"], String(answer));
    assert.ok(out.log.some((l) => l.includes('"notificationsSent":1')), String(answer));
  }
});

test("a device the push service has dropped is removed, and only that one", async () => {
  const out = await runCron({ a: { schedule: good(), devices: { s1: 201, s2: 410, s3: 201 } }, b: { schedule: good() } }, NOW);
  assert.deepEqual(out.pushed.toSorted(), ["a", "a/s2", "a/s3", "b"]);
  assert.deepEqual(out.deleted, ["users/a/pushSubscriptions/s2"]);
  assert.ok(out.docs.has("users/a/pushSubscriptions/s1") && out.docs.has("users/a/pushSubscriptions/s3"));
  assert.ok(out.log.some((l) => l.includes('"notificationsSent":3')));
});

test("one failing device doesn't keep the reminder from the user's other one", async () => {
  const out = await runCron({ a: { schedule: good(), devices: { s1: "network", s2: 201 } }, b: { schedule: good() } }, NOW);
  assert.deepEqual(out.pushed.toSorted(), ["a", "a/s2", "b"]);
  assert.deepEqual(out.deleted, []);
  assert.ok(out.log.some((l) => l.includes('"notificationsSent":2')));
});
