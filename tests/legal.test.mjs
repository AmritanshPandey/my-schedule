import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { ACCOUNT_COLLECTIONS, CONSENT_VERSION, LEGAL_LINKS, consentKey, eraseAccount, newConsent, readConsent } from "../packages/core/lib/legal.ts";

const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

test("consent: only a readable record for the current wording counts", () => {
  const c = newConsent(new Date("2026-12-22T10:00:00Z"));
  assert.deepEqual(readConsent(JSON.stringify(c)), { version: CONSENT_VERSION, agreedAt: "2026-12-22T10:00:00.000Z" });
  for (const raw of [null, undefined, "", "{", "null", "1", "{}", JSON.stringify({ version: CONSENT_VERSION }), JSON.stringify({ ...c, version: CONSENT_VERSION - 1 })]) {
    assert.equal(readConsent(raw), null, String(raw));
  }
  assert.notEqual(consentKey("a"), consentKey("b"));
});

function recorder(failOn) {
  const calls = [];
  const step = (name) => async (arg) => {
    const id = arg ? `${name}:${arg}` : name;
    calls.push(id);
    if (id === failOn) throw new Error(id);
  };
  return { calls, ops: { markDeleted: step("mark"), unmarkDeleted: step("unmark"), emptyCollection: step("empty"), deleteSignIn: step("signin") } };
}

test("deleting an account empties every collection before the sign-in goes", async () => {
  const { calls, ops } = recorder();
  await eraseAccount(ops);
  assert.deepEqual(calls, ["mark", ...ACCOUNT_COLLECTIONS.map((c) => `empty:${c}`), "signin"]);
});

test("a failed data delete keeps the sign-in and lets the account sync again", async () => {
  const { calls, ops } = recorder("empty:backups");
  await assert.rejects(eraseAccount(ops), /empty:backups/);
  assert.ok(!calls.includes("signin"));
  assert.equal(calls.at(-1), "unmark");
});

test("a failed sign-in delete lifts the mark; a failed mark doesn't stop the delete", async () => {
  const a = recorder("signin");
  await assert.rejects(eraseAccount(a.ops));
  assert.equal(a.calls.at(-1), "unmark");
  const b = recorder("mark");
  await eraseAccount(b.ops);
  assert.equal(b.calls.at(-1), "signin");
});

test("every collection the apps write under an account is one deletion empties", () => {
  const found = new Set();
  for (const f of ["lib/cloudSync.ts", "lib/push/pushConfig.ts", "apps/native/src/lib/cloudSync.ts", "worker/src/index.ts"]) {
    for (const m of read(f).matchAll(/["'`]users["']?[,/]\s*(?:_?uid|\$\{uid\})[,/]\s*["']?(\w+)/g)) found.add(m[1]);
  }
  assert.ok(found.size >= 4, [...found].join());
  for (const c of found) assert.ok(ACCOUNT_COLLECTIONS.includes(c), c);
});

test("the legal pages exist, link to each other and have no gaps left to fill", () => {
  const pages = LEGAL_LINKS.map((l) => l.url.split("/").pop());
  for (const p of pages) {
    assert.ok(existsSync(new URL(`public/${p}`, root)), p);
    const html = read(`public/${p}`);
    assert.doesNotMatch(html, /TODO|TBD|\[(?:your|insert|email|name)[^\]]*\]|CONTACT:/i, p);
    assert.match(html, /mailto:[^"\s]+@[^"\s]+/, p);
    for (const other of pages) assert.ok(html.includes(`href="/${other}"`), `${p} -> ${other}`);
  }
});

test("every key the web app keeps in browser storage is covered by the storage page", () => {
  const html = read("public/cookies.html");
  for (const word of ["IndexedDB", "Local storage", "Session storage", "Cache storage", "Hugging Face", "jsDelivr", "Google"]) assert.ok(html.includes(word), word);
  // No page or component may set a cookie without the storage page changing first.
  const walk = (d) => readdirSync(new URL(d, root), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}${e.name}/`) : /\.tsx?$/.test(e.name) ? [`${d}${e.name}`] : []));
  for (const f of ["app/", "components/", "contexts/", "lib/", "packages/core/lib/"].flatMap(walk)) assert.doesNotMatch(read(f), /document\.cookie/, f);
});
