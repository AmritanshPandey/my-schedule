# PlanR's Cloudflare Worker (free)

One free Worker, one job — chosen because it's the only backend-capable piece
of this app (PlanR itself is a static export with no server).

This Worker used to also proxy Gemini AI calls behind a shared API key
(`POST /ai/chat`, with Firebase-ID-token auth and per-user/global daily
caps). That's gone: AI now runs on a local MLX model that the browser talks
to directly (`lib/aiClient.ts`, `lib/ai/providers/mlx.ts`) — see git history
if a server-side AI proxy is ever needed again for a real remote provider.

## Background Web Push reminders

A scheduled Worker that sends Web Push reminders while the app is **closed** —
with no billing relationship. Cloudflare's free plan includes Cron Triggers at
1-minute precision, and the Web Push protocol itself (Apple/Google/Mozilla push
gateways) is free. This replaces the need for Firebase Cloud Functions / Blaze.

- Runs every minute (`crons = ["* * * * *"]` in `wrangler.toml`).
- Reads Firestore over REST using a Google **service account** (JWT signed with
  Web Crypto → OAuth token). For each user with `users/{uid}/push/config.settings.enabled`
  and at least one device in `users/{uid}/pushSubscriptions`, it reads their synced
  schedule, works out which reminders came due in their **local** time, and sends a
  Web Push to every device (`@block65/webcrypto-web-push`). Nobody else's schedule
  is read.
- **The rules are the app's own.** `src/reminders.ts` loads and migrates the stored
  schedule with `packages/core`, in memory only, and asks core's reminder collector
  what to ring. Who gets reminded, when, and with what words is decided there; don't
  add rules here. Only the time zone, the just-elapsed window and the payload shape
  are the Worker's.
- Core reads local time from `Date`, and a Worker runs in UTC, so `src/zonedDate.ts`
  stands in a `Date` that reads the user's zone while core runs.
- Data written by a newer app than this Worker knows is skipped and logged (uid and
  reason only). So **deploy the Worker before releasing an app version that changes
  the data model**, or reminders stop for everyone who updates.
- A per-user/per-day marker (`users/{uid}/push/sent`) fires each reminder once.
- Dead subscriptions (404/410) are pruned. Notifications share the app's `tag`,
  so a foreground and a background copy collapse into one.
- Also serves `POST /push/test` (see `fetch` in `src/index.ts`) — sends one push
  at whatever subscription the caller supplies, no cron wait. Its only "auth" is
  that a subscription's endpoint+keys are a bearer credential the caller must
  already possess (there's no public way to obtain someone else's), so it
  doesn't need to verify a Firebase ID token.

The client half is already wired: `lib/push/webPush.ts` (subscribe with the
public VAPID key, plus `sendTestPush()` for the on-demand test), `lib/push/pushConfig.ts`
(writes config + subscription to Firestore), the `push` handler in `public/sw.js`,
and the "Send test" button in `components/settings/RemindersRows.tsx`.

## One-time setup (all free)

```bash
# 1) VAPID keypair (the push identity)
npx web-push generate-vapid-keys        # prints a Public Key and Private Key

# 2) Firebase service account for Firestore REST access:
#    Firebase console → Project settings → Service accounts → Generate new private key
#    From the downloaded JSON you need: project_id, client_email, private_key

# 3) Expose the PUBLIC vapid key to the web app and redeploy hosting:
#    add to .env.local (and the hosting build env):
#      NEXT_PUBLIC_VAPID_PUBLIC_KEY=<Public Key from step 1>

# 4) Configure + deploy the Worker
npm install                             # at the repo root: packages/core is bundled in and needs zod
cd worker
npm install
npx wrangler login                      # free Cloudflare account
npx wrangler secret put FIREBASE_PROJECT_ID     # e.g. planr-75429
npx wrangler secret put FIREBASE_CLIENT_EMAIL   # from the service-account JSON
npx wrangler secret put FIREBASE_PRIVATE_KEY    # the PEM private_key (paste as-is)
npx wrangler secret put VAPID_PUBLIC_KEY        # Public Key from step 1
npx wrangler secret put VAPID_PRIVATE_KEY       # Private Key from step 1
npx wrangler secret put VAPID_SUBJECT           # e.g. mailto:you@example.com
npx wrangler deploy

# 5) Expose this Worker's URL to the web app and redeploy hosting:
#    `npx wrangler deploy` prints it (https://planr-reminders.<your-subdomain>.workers.dev).
#    add to .env.local (and the hosting build env):
#      NEXT_PUBLIC_REMINDERS_WORKER_URL=<the workers.dev URL from step 5>
```

## Verify

1. Rebuild/redeploy the web app with `NEXT_PUBLIC_VAPID_PUBLIC_KEY` set, open the
   installed PWA (iOS 16.4+ / Android / desktop), enable **Reminders** in Settings,
   and grant permission.
2. Confirm `users/{uid}/push/config` and `users/{uid}/pushSubscriptions/*` exist in
   Firestore.
3. Tap **Settings → Reminders → Send test** to fire one push at this device on
   demand via `POST /push/test` — the fastest way to check the full chain
   (browser → Worker → push service → device) without waiting on the cron or
   scheduling a real task. Needs `NEXT_PUBLIC_REMINDERS_WORKER_URL` set to this
   Worker's deployed URL.
4. For the real end-to-end path: schedule a task a couple minutes out, fully
   close the app, and wait for the push.
5. Tail logs: `npx wrangler tail`.

## AI (MLX) setup — not part of this Worker

AI features need a local MLX server running on the same machine as the
browser:

```bash
mlx_lm.server --model mlx-community/Qwen3-4B-4bit --port 8080
```

Configure the server URL/model in the app under Settings → AI (defaults to
`http://localhost:8080` / `mlx-community/Qwen3-4B-4bit`, stored in
localStorage — see `lib/ai/config.ts`). No Worker deploy, no API key, no
account needed.

## Free-plan note

Two free-plan limits matter, and CPU is the one you meet first.

- **10 ms CPU per invocation.** Working out one user's reminders took about 3-4 ms
  for the demo schedule and about 10 ms for 300 tasks with the 90 days of history the
  cloud keeps, measured in local `workerd` on an Apple M5. The first run in a new
  isolate took 20-30 ms or more. So count on one or two users with small schedules,
  and expect some runs to go over. Watch `npx wrangler tail` for `exceededCpu`.
- **50 subrequests per invocation.** A run makes three (token, configs, devices),
  plus one per user with reminders on and a device, plus the sends and one marker
  write when something is due.

Past that, move to the Workers Paid plan ($5/mo) or shard the run.
