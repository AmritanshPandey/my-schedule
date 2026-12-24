/**
 * Cloud Sync Engine — module-level singleton.
 *
 * Design rules:
 * - No realtime listeners. Sync is manual and debounced.
 * - queueSync() is a no-op for guest users.
 * - All Firestore writes are batched into one document.
 * - Visibility/online events trigger smart syncs.
 * - Everything cleans up on destroySync().
 *
 * Concurrency: the snapshot document carries a monotonic `rev`, and every push
 * is a compare-and-swap inside a transaction against the rev this device has
 * actually incorporated (see getLocalBaseRev). A device can therefore never
 * overwrite a revision it has not absorbed — which is what used to let a second
 * device silently replace the first device's work. When the CAS fails, the two
 * schedules are merged per entity (lib/mergeSchedule.ts) and the merge is
 * written in the same transaction, so divergence resolves without either side
 * losing anything. The pre-merge local copy is archived to
 * users/{uid}/conflicts/{ISO} as a checkable safety net.
 */

import {
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  getDocs,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { Schedule } from "@/lib/useScheduleDB";
import { logError } from "@/lib/errorLog";
import {
  clearLocalBaseRev,
  getLocalBaseRev,
  getLocalLastUpdated,
  writeLocalBaseRev,
} from "@/lib/localMeta";
import { localISODate } from "@/lib/dateUtils";
import { trimSetLogsForSync } from "@/lib/setLogs";
import { trimFocusLogsForSync } from "@/lib/focusLogs";
import { schedulePayloadBytes, validateSchedule } from "@/lib/scheduleSchema";
import { baseRevAfterHandoff, pushIsSafe, type SnapshotDoc } from "@/lib/syncRevision";
import { PLACEHOLDER_STAMP } from "@/lib/mergeSchedule";
import { mergeCloudCopy } from "@planr/core/lib/mergeStored";
import { NS } from "@/lib/stampSchedule";
import { isAppOutdated, noteModelVersion } from "@/lib/modelVersion";

// ── Types ─────────────────────────────────────────────────────────────────────

export type SyncStatus = "idle" | "syncing" | "offline" | "error" | "merged" | "outdated";

export interface CloudSnapshot {
  uid: string;
  schedule: Schedule;
  lastUpdated: number;
  /**
   * True when this schedule is already what the cloud holds, because this
   * device just wrote it as the result of a merge. The app absorbs it without
   * echoing it straight back up.
   */
  pushed?: boolean;
  /**
   * Set by the app's merge listener when it accepted this snapshot into local
   * state. The engine only records the remote rev as incorporated when this is
   * true: claiming a rev the app ignored or rejected let the next push replace
   * the cloud document with local data that never contained it.
   */
  absorbed?: boolean;
}

/**
 * "merged" means a remote snapshot was handed to the app to combine with local
 * state — not that the remote was newer. There is no "local-newer" outcome any
 * more: a remote whose wall clock is behind can still hold entities this device
 * has never seen, and skipping it there is how a device stayed permanently
 * unaware of the other one's work.
 */
/** "outdated": the cloud holds a newer data model than this app (lib/modelVersion.ts). */
export type CloudMergeResult = "merged" | "unabsorbed" | "equal" | "missing" | "error" | "outdated";

// ── Module state ──────────────────────────────────────────────────────────────

const DEBOUNCE_MS = 30_000; // 30 s between auto-syncs

const RETRY_DELAYS = [5_000, 15_000, 45_000]; // exponential-ish backoff after a failed sync

let _uid: string | null = null;
// Goes up each time the account changes or signs out. Whatever waits on the
// network keeps the number it started with, and stops if that has moved on. The
// uid can't tell: someone can sign out and back in while their own sync runs.
let _session = 0;
let _timer: ReturnType<typeof setTimeout> | null = null;
let _retryTimer: ReturnType<typeof setTimeout> | null = null;
let _retryCount = 0;
let _syncing = false;
let _pending: Schedule | null = null;
let _lastSchedule: Schedule | null = null; // latest snapshot seen by queueSync
let _lastSyncedAt = 0;
let _lastPullAt = 0; // throttle resume/reconnect pulls (rapid visibility toggles)
let _status: SyncStatus = "idle";
// Have we successfully READ the remote document at least once this session?
// Pushing before a read is how a device with stale local data used to clobber
// the cloud after a failed pull. This is a session flag; the durable half of the
// guard is the persisted base rev, which survives reloads.
let _remoteReadOk = false;

const PULL_THROTTLE_MS = 10_000; // at most one resume-pull per 10 s
const LARGE_PAYLOAD_WARNING_BYTES = 750_000;

const _listeners = new Set<(s: SyncStatus) => void>();

function firestoreRef(uid: string) {
  if (!db) throw new Error("[CloudSync] Firestore not initialized");
  return doc(db, "users", uid, "data", "snapshot");
}

// ── Snapshot history ──────────────────────────────────────────────────────────
// One versioned backup doc per day (users/{uid}/backups/{YYYY-MM-DD}), written
// alongside the first successful push of the day and pruned to the most recent
// BACKUP_KEEP. Exists so a bad sync/merge/restore is never unrecoverable — the
// live snapshot doc is last-write-wins, these are its safety net.

const BACKUP_KEEP = 10;
let _lastBackupDate: string | null = null;

function backupDocRef(uid: string, id: string) {
  if (!db) throw new Error("[CloudSync] Firestore not initialized");
  return doc(db, "users", uid, "backups", id);
}

function backupsCollection(uid: string) {
  if (!db) throw new Error("[CloudSync] Firestore not initialized");
  return collection(db, "users", uid, "backups");
}

async function writeDailyBackup(uid: string, payload: Schedule, lastUpdated: number): Promise<void> {
  const today = localISODate(new Date());
  if (_lastBackupDate === today) return;
  const session = _session;
  // The first push of the day, from any device or session, owns the day's
  // backup. `_lastBackupDate` is per-session memory, so without this check
  // every new session (or other device) overwrote it, and after a bad sync
  // that replaced the morning's good copy with the bad state.
  const ref = backupDocRef(uid, today);
  await runTransaction(db!, async (tx) => {
    if ((await tx.get(ref)).exists()) return;
    tx.set(ref, { schedule: payload, lastUpdated, savedAt: serverTimestamp() });
  });
  if (session === _session) _lastBackupDate = today;
  // Prune: doc ids are ISO dates, so lexicographic order is chronological.
  const snaps = await getDocs(backupsCollection(uid));
  const ids = snaps.docs.map((d) => d.id).sort();
  const excess = ids.slice(0, Math.max(0, ids.length - BACKUP_KEEP));
  await Promise.all(excess.map((id) => deleteDoc(backupDocRef(uid, id))));
}

// ── Conflict archive ──────────────────────────────────────────────────────────
// Whenever a push loses the compare-and-swap and is resolved by merging, the
// pre-merge LOCAL copy is parked here — written inside the same transaction as
// the merge, so the record can't go missing if the tab dies mid-write.
// Deliberately a SEPARATE collection from `backups`: that one prunes by
// lexicographic id sort assuming YYYY-MM-DD ids, and a full-ISO id mixed in
// would break its ordering.

const CONFLICT_KEEP = 10;

function conflictsCollection(uid: string) {
  if (!db) throw new Error("[CloudSync] Firestore not initialized");
  return collection(db, "users", uid, "conflicts");
}

/** Keep the archive bounded. Full ISO ids sort chronologically. */
async function pruneConflicts(uid: string): Promise<void> {
  const snaps = await getDocs(conflictsCollection(uid));
  const ids = snaps.docs.map((d) => d.id).sort();
  const excess = ids.slice(0, Math.max(0, ids.length - CONFLICT_KEEP));
  await Promise.all(excess.map((old) => deleteDoc(doc(conflictsCollection(uid), old))));
}

export interface CloudBackupMeta {
  id: string; // ISO date, doubles as the display label source
  lastUpdated: number;
}

/** List available daily snapshots, newest first. Empty for guests/offline. */
export async function listCloudBackups(): Promise<CloudBackupMeta[]> {
  if (!_uid || !db) return [];
  const snaps = await getDocs(backupsCollection(_uid));
  return snaps.docs
    .map((d) => ({ id: d.id, lastUpdated: (d.data().lastUpdated as number) ?? 0 }))
    .sort((a, b) => b.id.localeCompare(a.id));
}

/** Fetch one daily snapshot's raw schedule (un-migrated), or null if gone. */
export async function fetchCloudBackup(id: string): Promise<unknown | null> {
  if (!_uid || !db) return null;
  const snap = await getDoc(backupDocRef(_uid, id));
  if (!snap.exists()) return null;
  return (snap.data() as { schedule?: unknown }).schedule ?? null;
}

function setStatus(s: SyncStatus) {
  _status = s;
  _listeners.forEach((fn) => fn(s));
}

// ── Visibility + online handlers (set up once, torn down on destroySync) ──────

let _visibilityFn: (() => void) | null = null;
let _onlineFn: (() => void) | null = null;

function attachListeners() {
  _visibilityFn = () => {
    if (document.visibilityState === "hidden" && _pending) {
      // Use Web Locks API when available to extend tab lifetime during the flush.
      // If the lock can't be acquired (rejects/throws), still flush directly so
      // the final edit isn't silently dropped on tab close.
      const snap = _pending;
      const session = _session; // the lock can take a while, or be stolen
      const flush = () => performSync(snap, session);
      if ("locks" in navigator) {
        try {
          navigator.locks
            .request("planr-sync-flush", { steal: true }, flush)
            .catch(flush);
        } catch {
          flush();
        }
      } else {
        flush();
      }
    } else if (document.visibilityState === "visible") {
      if (_pending) {
        scheduleSync(_pending, 3_000); // re-queue local edits shortly after coming back
      } else {
        // Caught up locally → pull any newer snapshot another device wrote while
        // this one was backgrounded, so the two surfaces stay in step without a
        // full reload.
        void maybePull();
      }
    }
  };
  _onlineFn = () => {
    if (_pending) scheduleSync(_pending, 5_000); // retry soon after reconnect
    else void maybePull(); // reconnected with nothing pending → check for remote changes
  };

  document.addEventListener("visibilitychange", _visibilityFn);
  window.addEventListener("online", _onlineFn);
}

function detachListeners() {
  if (_visibilityFn) document.removeEventListener("visibilitychange", _visibilityFn);
  if (_onlineFn) window.removeEventListener("online", _onlineFn);
  _visibilityFn = null;
  _onlineFn = null;
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Call once when an authenticated user is resolved. */
export function initSync(uid: string) {
  if (_uid !== uid) {
    _session++;
    if (_timer) clearTimeout(_timer);
    if (_retryTimer) clearTimeout(_retryTimer);
    _timer = null;
    _retryTimer = null;
    _retryCount = 0;
    _pending = null;
    _lastSchedule = null;
    _lastSyncedAt = 0;
    _lastPullAt = 0;
    _lastBackupDate = null;
    _remoteReadOk = false;
    _syncing = false; // the last account's sync, if any, stops by itself
    setStatus("idle");
  }
  _uid = uid;
  detachListeners();
  attachListeners();
}

/** Call on sign-out or component teardown. */
export function destroySync() {
  _session++;
  if (_timer) clearTimeout(_timer);
  if (_retryTimer) clearTimeout(_retryTimer);
  _timer = null;
  _retryTimer = null;
  _retryCount = 0;
  _uid = null;
  _pending = null;
  _lastSchedule = null;
  _lastSyncedAt = 0;
  _lastPullAt = 0;
  _lastBackupDate = null;
  _remoteReadOk = false;
  _syncing = false;
  detachListeners();
  setStatus("idle");
}

export function getSyncStatus(): SyncStatus {
  return _status;
}

export function getLastSyncedAt(): number {
  return _lastSyncedAt;
}

/** Subscribe to status changes. Returns an unsubscribe function. */
export function onSyncStatusChange(fn: (s: SyncStatus) => void): () => void {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

/** Returns the most recent schedule seen by queueSync (for flush-on-logout). */
export function getLastSchedule(): Schedule | null {
  return _lastSchedule;
}

/**
 * Synchronously record the latest schedule without scheduling a sync.
 * Called on every local edit so flushNow() (logout/app-close) always has the
 * freshest data, instead of whatever the 30s debounce last happened to capture.
 */
export function noteLatestSchedule(schedule: Schedule, uid: string | null = _uid): void {
  if (uid !== _uid) return;
  _lastSchedule = schedule;
}

/** Delete the cloud data of `uid`: snapshot, daily backups, conflict archive and digest. Used by "Clear data".
 *  `uid` is who asked, taken before the first wait: the account can change while this device is cleared. */
export async function deleteCloudData(uid: string | null): Promise<void> {
  if (!uid || uid !== _uid) return;
  const session = _session;
  try {
    await deleteDoc(firestoreRef(uid));
    // Every cloud copy of the data, not just the live one: the conflict
    // archive holds whole pre-merge schedules and the digest summarises them.
    const [backups, conflicts] = await Promise.all([
      getDocs(backupsCollection(uid)),
      getDocs(conflictsCollection(uid)),
    ]);
    await Promise.all([
      ...backups.docs.map((d) => deleteDoc(d.ref)),
      ...conflicts.docs.map((d) => deleteDoc(d.ref)),
      deleteDoc(doc(db!, "users", uid, "data", "milestoneDigest")),
    ]);
    if (session !== _session) return; // the rest is the new account's
    _lastSyncedAt = 0;
    _lastBackupDate = null;
    _pending = null;
    // The document is gone, so the revision counter restarts from zero; a
    // leftover base rev would make the next push look like a conflict.
    clearLocalBaseRev(uid);
    _remoteReadOk = true; // we just read/wrote the remote: it is definitively empty
    setStatus("idle");
  } catch (err) {
    console.warn("[CloudSync] deleteCloudData failed:", err);
  }
}

/**
 * Queue a debounced cloud sync. No-op for guest users.
 * Safe to call on every IndexedDB write. `uid` is whose schedule it is (null for
 * a guest): one that belongs to an account no longer signed in is left alone.
 */
export function queueSync(schedule: Schedule, uid: string | null = _uid): void {
  if (uid !== _uid) return;
  _lastSchedule = schedule; // always track latest so flushNow / Sync Now always has data
  if (!_uid) return;
  _pending = schedule;
  // A fresh edit deserves a fresh backoff budget: without this, three failures
  // exhaust RETRY_DELAYS for the rest of the session and nothing auto-retries
  // again however much the user goes on to change.
  _retryCount = 0;
  scheduleSync(schedule, DEBOUNCE_MS);
}

/**
 * Immediately push current data to cloud (e.g., on logout or app close).
 * No-op for guest users. Waits for any in-progress sync to finish first.
 * `uid` is whose schedule it is, as for queueSync.
 */
export async function flushNow(schedule: Schedule, uid: string | null = _uid): Promise<void> {
  if (!_uid || uid !== _uid) return;
  const session = _session;
  if (_timer) {
    clearTimeout(_timer);
    _timer = null;
  }
  // If a sync is already in flight, wait for it to finish (poll with short delay)
  // before pushing the latest snapshot so the logout flush isn't silently skipped.
  if (_syncing) {
    await new Promise<void>((resolve) => {
      const check = () => (_syncing ? setTimeout(check, 50) : resolve());
      check();
    });
  }
  await performSync(schedule, session);
}

/**
 * Fetch the cloud snapshot and hand it to the app to merge with local state.
 *
 * Dispatches a "cloud-sync-merge" CustomEvent rather than resolving anything
 * itself: useScheduleDB owns the authoritative local schedule, so it is the
 * only place the two can be combined without plumbing app state in here.
 *
 * Base-rev bookkeeping: the rev is recorded whenever this device ends up
 * holding the remote content — after a dispatch (the merge is a superset of
 * both sides), when the snapshot is provably identical, or when there is
 * nothing remote at all. It is never recorded on a failed read, which is what
 * stops a device pushing over a revision it could not even fetch.
 */
export async function mergeCloudIfNewer(
  uid: string,
  localLastUpdated: number,
): Promise<CloudMergeResult> {
  const session = _session;
  // An answer for an account no longer signed in says nothing about the new one.
  const isCurrent = () => session === _session && uid === _uid;
  try {
    const snap = await getDoc(firestoreRef(uid));
    if (isCurrent()) _remoteReadOk = true;
    if (!snap.exists()) {
      writeLocalBaseRev(0, uid);
      return "missing";
    }

    const data = snap.data() as SnapshotDoc;
    const remoteRev = data.rev ?? 0;
    if (!data.schedule || !data.lastUpdated) {
      writeLocalBaseRev(remoteRev, uid);
      return "missing";
    }
    // Written by a newer app: don't absorb it (this build would drop what it
    // doesn't understand) and don't record its rev, so nothing is pushed over it.
    if (noteModelVersion(data.schedule)) {
      if (isCurrent()) setStatus("outdated");
      return "outdated";
    }
    // Identical document stamp: this device wrote it, so there is nothing to
    // absorb and no reason to churn React with a structurally new tree.
    if (data.lastUpdated === localLastUpdated) {
      writeLocalBaseRev(remoteRev, uid);
      return "equal";
    }

    const detail: CloudSnapshot = { uid, schedule: data.schedule, lastUpdated: data.lastUpdated };
    window.dispatchEvent(new CustomEvent<CloudSnapshot>("cloud-sync-merge", { detail }));
    // Nobody took it (account still switching over, or the snapshot failed
    // migration): this device does NOT hold that rev, so leave the base rev
    // alone and let the next push merge inside the transaction instead.
    if (!detail.absorbed) return "unabsorbed";

    writeLocalBaseRev(remoteRev, uid);
    if (isCurrent() && data.lastUpdated > _lastSyncedAt) _lastSyncedAt = data.lastUpdated;
    return "merged";
  } catch (err) {
    console.warn("[CloudSync] mergeCloudIfNewer failed:", err);
    return "error";
  }
}

// ── Internal ──────────────────────────────────────────────────────────────────

/**
 * Pull a newer cloud snapshot on resume/reconnect. Only runs when this device is
 * "caught up" (no _pending local edits) so a passive resume never clobbers
 * unsynced local work — those edits are pushed instead and the pull happens on a
 * later resume. Throttled and skipped while a push is in flight. The merge
 * listener's equality guard suppresses any redundant re-render when the
 * snapshot turns out to hold nothing new.
 */
async function maybePull(): Promise<void> {
  if (!_uid || _pending || _syncing) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const now = Date.now();
  if (now - _lastPullAt < PULL_THROTTLE_MS) return;
  _lastPullAt = now;
  try {
    await mergeCloudIfNewer(_uid, getLocalLastUpdated(_uid));
  } catch {
    // non-fatal — mergeCloudIfNewer already swallows + logs its own errors
  }
}

function scheduleSync(schedule: Schedule, delayMs: number) {
  if (_timer) clearTimeout(_timer);
  _timer = setTimeout(() => {
    _timer = null;
    performSync(schedule);
  }, delayMs);
}

// Trim payload before writing to Firestore (1 MB document limit).
// - completionHistory: drop events older than 90 days
function trimForSync(schedule: Schedule): Schedule {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const cutoffIso = cutoff.toISOString();

  return {
    ...schedule,
    activities: Object.fromEntries(
      Object.entries(schedule.activities).map(([day, tasks]) => [
        day,
        tasks.map((task) => ({
          ...task,
          completionHistory: task.completionHistory?.filter(
            (e) => e.completedAt >= cutoffIso
          ),
        })),
      ])
    ) as Schedule["activities"],
    ...(schedule.setLogs ? { setLogs: trimSetLogsForSync(schedule.setLogs, localISODate(cutoff)) } : {}),
    ...(schedule.focusLogs ? { focusLogs: trimFocusLogsForSync(schedule.focusLogs, localISODate(cutoff)) } : {}),
  };
}

// Firestore caps a document at 1 MB. Stay comfortably under it; if a payload is
// still too big after trimForSync (e.g. a giant note), drop the
// largest offenders from the CLOUD copy only — they remain intact locally in
// IndexedDB — so the rest of the data still backs up instead of failing wholesale.
const MAX_DOC_BYTES = 900_000;

function encodedBytes(value: unknown): number {
  return schedulePayloadBytes(value);
}

/** Exported for diagnostics/tests without exposing the sync singleton. */
export function serializedScheduleSize(schedule: Schedule): number {
  return schedulePayloadBytes(schedule);
}

function capPayloadSize(schedule: Schedule): {
  payload: Schedule;
  oversizedFields: number;
  /** True when even the fully-blanked payload is still over the limit. */
  overflow: boolean;
} {
  if (encodedBytes(schedule) <= MAX_DOC_BYTES) {
    return { payload: schedule, oversizedFields: 0, overflow: false };
  }

  let oversizedFields = 0;
  let payload: Schedule = schedule;

  // 1. Blank the largest note bodies until we fit (keep the note + title).
  if (Array.isArray(payload.notes) && payload.notes.length > 0) {
    const order = payload.notes
      .map((n, i) => ({ i, size: n.body?.length ?? 0 }))
      .sort((a, b) => b.size - a.size);
    const notes = [...payload.notes];
    const blanked: string[] = [];
    for (const { i } of order) {
      if (encodedBytes(payload) <= MAX_DOC_BYTES) break;
      if (notes[i]?.body) {
        notes[i] = { ...notes[i], body: "" };
        blanked.push(notes[i].id);
        oversizedFields++;
        payload = { ...payload, notes };
      }
    }
    if (blanked.length > 0) payload = demoteBlankedNotes(payload, blanked);
  }

  // Blanking every note may still not be enough (a huge completion history, a
  // very large plan). Say so rather than handing an oversized document to
  // Firestore: that write fails, the failure looks transient, and the retry
  // loop strands the queue — which in turn blocks every pull for the session.
  return { payload, oversizedFields, overflow: encodedBytes(payload) > MAX_DOC_BYTES };
}

/**
 * A body blanked to fit the document limit is a transport artefact, not an
 * edit — but it rides along with the note's real change stamp, so on the next
 * device it would win the merge and erase a body that is still perfectly
 * intact here. Marking those notes with PLACEHOLDER_STAMP makes the merge
 * always prefer a real copy — including an unstamped one, which an ordinary
 * old stamp would not. A device that has never seen the note still receives it
 * (title and all), exactly as before; one that already has the body keeps it.
 */
function demoteBlankedNotes(payload: Schedule, blankedIds: string[]): Schedule {
  const updated = { ...(payload.syncMeta?.updated ?? {}) };
  for (const id of blankedIds) updated[`${NS.note}|${id}`] = PLACEHOLDER_STAMP;
  return { ...payload, syncMeta: { ...payload.syncMeta, updated } };
}

// -- Compare-and-swap push ---------------------------------------------------

interface PushOutcome {
  /** Written revision, or null when nothing was written. */
  rev: number | null;
  /** Set when the CAS lost and the write was a merge of both devices' data. */
  merged: Schedule | null;
  /** Set when the payload could not be validated — never worth retrying. */
  invalid: string | null;
  /** The cloud holds a newer data model; nothing was written. */
  outdated?: boolean;
}

const NO_PUSH: PushOutcome = { rev: null, merged: null, invalid: null };

/**
 * Push, resolving divergence rather than refusing it.
 *
 * Read the document inside the transaction. If this device holds the current
 * revision, its schedule is written as-is. If it does not, the two schedules
 * are merged per entity and the MERGE is written, so neither device's work is
 * dropped and the loser doesn't have to push again to catch up. Both the read
 * and the write live in one transaction, so a third writer landing in between
 * makes Firestore replay the callback instead of silently interleaving.
 *
 * Note the pipeline order: merge on the FULL local schedule, then trim for
 * transport. Merging a trimmed payload would let a 90-day-trimmed history or a
 * blanked note body win against the remote's complete copy.
 */
async function pushWithCas(
  uid: string,
  local: Schedule,
  now: number,
  baseRev: number | null,
): Promise<PushOutcome> {
  if (!db) throw new Error("[CloudSync] Firestore not initialized");
  const ref = firestoreRef(uid);
  const localLastUpdated = getLocalLastUpdated(uid);
  let outcome: PushOutcome = NO_PUSH;
  let oversizedFields = 0;

  await runTransaction(db, async (tx) => {
    // Firestore re-runs this callback on contention, so every path must assign
    // the outcome rather than inherit the previous attempt's value.
    outcome = NO_PUSH;
    oversizedFields = 0;
    const snap = await tx.get(ref);
    const data = snap.exists() ? (snap.data() as SnapshotDoc) : null;
    // Checked inside the transaction so a newer app's write that lands between
    // the pull and this push is still caught.
    if (data?.schedule && noteModelVersion(data.schedule)) {
      outcome = { ...NO_PUSH, outdated: true };
      return;
    }

    let merged: Schedule | null = null;
    let source: Schedule = local;
    if (!pushIsSafe(data, baseRev, localLastUpdated) && data?.schedule) {
      // Converted first, as a pull does: an older build may have written it.
      const result = mergeCloudCopy(
        { schedule: local, lastUpdated: localLastUpdated },
        { schedule: data.schedule, lastUpdated: data.lastUpdated ?? 0 },
      );
      if ("rejected" in result) {
        outcome = { ...NO_PUSH, invalid: result.rejected };
        return; // nothing is written: the cloud copy stays as it is
      }
      merged = result.merged;
      source = merged;
    }

    const capped = capPayloadSize(trimForSync(source));
    oversizedFields = capped.oversizedFields;
    if (capped.overflow) {
      outcome = {
        rev: null,
        merged: null,
        invalid: `payload is ${Math.round(encodedBytes(capped.payload) / 1000)} KB after trimming, over Firestore's document limit`,
      };
      return;
    }
    const validation = validateSchedule(capped.payload);
    if (!validation.success) {
      const issue = validation.error.issues[0];
      outcome = {
        rev: null,
        merged: null,
        invalid: `${issue?.path.join(".") || "root"}: ${issue?.message || "invalid data"}`,
      };
      return; // read-only transaction: nothing is written
    }

    const nextRev = (data?.rev ?? 0) + 1;
    tx.set(ref, {
      schedule: validation.data,
      lastUpdated: now,
      rev: nextRev,
      syncedAt: serverTimestamp(),
    });
    if (merged) {
      // Park the pre-merge local copy in the same transaction. The merge is
      // designed to be lossless, but it operates on the user's only copy — this
      // is what makes "nothing was lost" checkable rather than merely asserted.
      const localCopy = capPayloadSize(trimForSync(local)).payload;
      tx.set(doc(conflictsCollection(uid), new Date(now).toISOString()), {
        schedule: localCopy,
        lastUpdated: localLastUpdated,
        baseRev,
        remoteRev: data?.rev ?? 0,
        savedAt: serverTimestamp(),
      });
    }
    outcome = { rev: nextRev, merged, invalid: null };
  });

  if (oversizedFields > 0) {
    logError(
      "cloudsync:oversize",
      `Cloud backup skipped ${oversizedFields} oversized field(s) to fit Firestore's 1MB limit. They remain saved on this device.`
    );
  }
  return outcome;
}

/** `session` is the one `schedule` belongs to. Once the account has changed, this
 *  touches nothing: the pending work, retries, status and times are the new one's. */
async function performSync(schedule: Schedule, session = _session): Promise<void> {
  if (!_uid || session !== _session) return;
  // Too old to write this account's data safely: never push (lib/modelVersion.ts).
  if (isAppOutdated()) {
    _pending = null;
    setStatus("outdated");
    return;
  }
  if (!navigator.onLine) {
    setStatus("offline");
    _pending = schedule;
    return;
  }
  if (_syncing) {
    _pending = schedule; // will be re-queued after current sync
    return;
  }

  _syncing = true;
  setStatus("syncing");
  const uid = _uid;
  const pendingSnapshot = _pending; // capture so we can detect new edits during await

  const now = Date.now();
  try {
    // Never push before reading the remote at least once this session. A failed
    // boot pull used to fall straight through to a full-document overwrite.
    if (!_remoteReadOk) {
      const bootstrap = await mergeCloudIfNewer(uid, getLocalLastUpdated(uid));
      if (session !== _session) return;
      if (bootstrap === "outdated") {
        _pending = null;
        return;
      }
      if (bootstrap === "error") {
        _pending = schedule;
        setStatus("error");
        scheduleRetry(schedule);
        return;
      }
      if (bootstrap === "merged") {
        // The app is combining the remote with local state right now, and
        // `schedule` is the pre-merge copy — pushing it would drop whatever we
        // just pulled. The merged result re-enters through the normal write
        // path and is pushed then — so drop the stale copy, or a flush before
        // that write lands would push it over the rev we just claimed.
        if (_pending === pendingSnapshot) _pending = null;
        setStatus("idle");
        return;
      }
    }

    const outcome = await pushWithCas(uid, schedule, now, getLocalBaseRev(uid));
    if (session !== _session) return;

    if (outcome.outdated) {
      _pending = null;
      setStatus("outdated");
      return;
    }

    if (outcome.invalid !== null) {
      logError("cloudsync:validation", `Cloud sync skipped — ${outcome.invalid}`);
      // Drop it from the queue: retrying is pointless, and a stuck _pending
      // blocks every subsequent pull for the rest of the session.
      if (_pending === pendingSnapshot) _pending = null;
      setStatus("error");
      return;
    }
    if (outcome.rev === null) {
      // Only reachable if the transaction never ran its body — treat as a
      // transient failure rather than silently reporting success.
      setStatus("error");
      scheduleRetry(schedule);
      return;
    }

    // A plain push leaves the cloud equal to `schedule`. A merged push only
    // matches local state once the app absorbs the merge (dispatched below).
    let absorbed = true;
    if (outcome.merged) {
      // The cloud now holds both devices' work; this one is still showing only
      // its own half. `pushed` tells the app to absorb the merge without
      // echoing it straight back up.
      const detail: CloudSnapshot = { uid, schedule: outcome.merged, lastUpdated: now, pushed: true };
      window.dispatchEvent(new CustomEvent<CloudSnapshot>("cloud-sync-merge", { detail }));
      absorbed = detail.absorbed === true;
    }
    const baseRev = baseRevAfterHandoff(outcome.rev, absorbed, getLocalBaseRev(uid));
    if (baseRev !== null) writeLocalBaseRev(baseRev, uid);
    _lastSyncedAt = now;
    _retryCount = 0;
    if (_retryTimer) { clearTimeout(_retryTimer); _retryTimer = null; }
    // Only clear _pending if no new edit arrived while we were awaiting the push
    if (_pending === pendingSnapshot) _pending = null;

    if (outcome.merged) {
      setStatus("merged");
    } else {
      setStatus("idle");
    }

    // Fire-and-forget: the daily safety-net snapshot must never block or fail
    // the main sync. First successful push of the day wins; pruning rides along.
    void writeDailyBackup(uid, outcome.merged ?? schedule, now).catch((err) => {
      console.warn("[CloudSync] daily backup failed:", err);
    });
    if (outcome.merged) {
      void pruneConflicts(uid).catch(() => {
        // Housekeeping only — a full archive never blocks a sync.
      });
    }
  } catch (err) {
    if (session !== _session) return;
    logError("cloudsync", err);
    setStatus("error");
    // Keep _pending and auto-retry with backoff (transient network/Firestore
    // hiccups shouldn't strand the user on "Sync failed" until a manual retry).
    scheduleRetry(schedule);
  } finally {
    // After a switch it is clear already, or a sync of the new account's has set it.
    if (session === _session) _syncing = false;
  }
}

function scheduleRetry(schedule: Schedule) {
  if (_retryTimer) clearTimeout(_retryTimer);
  if (_retryCount >= RETRY_DELAYS.length) return;
  const delay = RETRY_DELAYS[_retryCount];
  _retryCount++;
  _retryTimer = setTimeout(() => {
    _retryTimer = null;
    if (_syncing) {
      // Never put this older schedule behind a sync that is running. That one
      // retries itself if it fails, so it gets this unused attempt back.
      _retryCount = Math.max(0, _retryCount - 1);
      return;
    }
    void performSync(_pending ?? schedule);
  }, delay);
}
