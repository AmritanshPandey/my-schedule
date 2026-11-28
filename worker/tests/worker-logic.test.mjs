import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// worker/src uses TS+ESM's ".js"-specifier-resolves-to-sibling-".ts"-file
// convention (e.g. `import { x } from "./firestore.js"` really means
// firestore.ts) — Node's own resolver doesn't know that convention, so
// redirect any relative ".js" specifier to its ".ts" sibling before falling
// back to normal resolution.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith(".js") && (specifier.startsWith("./") || specifier.startsWith("../"))) {
      try {
        return nextResolve(specifier.slice(0, -3) + ".ts", context);
      } catch {
        // fall through
      }
    }
    return nextResolve(specifier, context);
  },
});

const { base64url, base64urlDecode } = await import("../src/base64url.ts");
const { isVapidFailure, vapidConfigProblem } = await import("../src/vapid.ts");

// ── base64url ───────────────────────────────────────────────────────────────
// Every input length mod 4 (0, 2, 3 — base64 never produces 1) since the
// decode padding math branches on that.

test("base64url encode/decode round-trips for every padding case", () => {
  for (const input of ["", "a", "ab", "abc", "abcd", "hello world", "🎉 unicode bytes"]) {
    const bytes = new TextEncoder().encode(input);
    const encoded = base64url(bytes);
    assert.doesNotMatch(encoded, /[+/=]/, "no non-url-safe characters");
    const decoded = base64urlDecode(encoded);
    assert.equal(new TextDecoder().decode(decoded), input);
  }
});

// checkAndIncrement (worker/src/usage.ts) and validateClaims
// (worker/src/auth.ts) were tested here — both files are gone along with the
// Gemini AI proxy they backed (POST /ai/chat, a shared API key with
// per-user/global daily caps). AI now runs on a local MLX model the browser
// talks to directly; there's no shared key or auth boundary left to guard.

// ── Failure attribution ──────────────────────────────────────────────────────
//
// Every VAPID problem surfaces as a throw from `buildPushPayload`, exactly like
// genuinely corrupt subscription keys. The cron handler's response to a bad
// subscription is to DELETE it from Firestore, so collapsing the two meant one
// missing Worker secret silently destroyed every user's working subscription,
// once a minute, for a problem no user could fix. These pin the split.

test("VAPID failures are recognised as ours, not the subscription's", () => {
  // The exact strings @block65/webcrypto-web-push produces.
  for (const message of [
    "Vapid private key is empty",
    "Vapid subject is empty",
    "vapid public key is empty",
  ]) {
    assert.equal(isVapidFailure(message), true, message);
  }
});

test("a genuinely broken subscription is not mistaken for a config problem", () => {
  for (const message of [
    "Invalid keyData",
    "Invalid EC key in JSON Web Key",
    "The provided value is not of type 'ArrayBuffer'",
  ]) {
    assert.equal(isVapidFailure(message), false, message);
  }
});

test("a missing secret is named specifically, so the log says which one", () => {
  const full = { subject: "mailto:a@b.c", publicKey: "pub", privateKey: "priv" };
  assert.equal(vapidConfigProblem(full), null);
  assert.match(vapidConfigProblem({ ...full, subject: "" }), /VAPID_SUBJECT/);
  assert.match(vapidConfigProblem({ ...full, publicKey: "" }), /VAPID_PUBLIC_KEY/);
  assert.match(vapidConfigProblem({ ...full, privateKey: "" }), /VAPID_PRIVATE_KEY/);
});

test("an undefined secret counts as missing, not as configured", () => {
  // Unset Worker secrets arrive as undefined, not "".
  const problem = vapidConfigProblem({ subject: undefined, publicKey: undefined, privateKey: undefined });
  assert.ok(problem, "an entirely unconfigured Worker must report a problem");
});

// ── Reminder lead time and "ending soon" (mirrors packages/core/lib/reminders.ts) ──

const { computeDueReminders } = await import("../src/reminders.ts");

const SETTINGS = { enabled: true, tasks: true, rituals: false, streakNudge: false, nudgeTime: "19:00" };
// Monday 21 Sep 2026; "UTC" keeps local time equal to the clock below.
const leadSchedule = (over = {}) => ({ activities: { monday: [{ id: "t1", title: "Run", startTime: "7:00 AM", endTime: "8:00 AM", ...over }] } });
const due = (settings, clock, over) => computeDueReminders(leadSchedule(over), { ...SETTINGS, ...settings }, "UTC", new Date(`2026-09-21T${clock}:00Z`));

test("worker: no lead time still fires at the start", () => {
  assert.equal(due({}, "07:00")[0]?.body, "Starts now · 7:00 AM");
  assert.equal(due({}, "06:50").length, 0);
});

test("worker: the default lead time fires earlier, a task's own wins", () => {
  assert.equal(due({ leadMinutes: 10 }, "06:50")[0]?.body, "In 10 min · 7:00 AM");
  assert.equal(due({ leadMinutes: 10 }, "07:00").length, 0);
  assert.equal(due({ leadMinutes: 10 }, "06:30", { reminderLeadMinutes: 30 })[0]?.tag, "planr-task-t1-2026-09-21-0");
});

test("worker: 'ending soon' fires 5 minutes before the end, only when on", () => {
  assert.equal(due({ endingSoon: true }, "07:55")[0]?.tag, "planr-task-end-t1-2026-09-21-0");
  assert.equal(due({}, "07:55").length, 0);
});

// ── Vacation mode (mirrors packages/core/lib/vacation.ts) ──────────────────

test("worker: nothing fires on a vacation day, in the user's local date", () => {
  const sched = { ...leadSchedule(), preferences: { vacations: [{ id: "v", startISO: "2026-09-20", endISO: "2026-09-22" }] } };
  assert.deepEqual(computeDueReminders(sched, SETTINGS, "UTC", new Date("2026-09-21T07:00:00Z")), []);
  const after = { ...leadSchedule(), preferences: { vacations: [{ id: "v", startISO: "2026-09-14", endISO: "2026-09-20" }] } };
  assert.equal(computeDueReminders(after, SETTINGS, "UTC", new Date("2026-09-21T07:00:00Z")).length, 1);
});
