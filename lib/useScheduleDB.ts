"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { categoryFromIcon } from "@/lib/colorSystem";
import { mergeCloudIfNewer, queueSync, noteLatestSchedule, type CloudSnapshot } from "@/lib/cloudSync";
import { isAppOutdated, noteModelVersion, onAppOutdatedChange, premigrationBackupKey } from "@/lib/modelVersion";
import { onPageLeave } from "@/lib/onPageLeave";
import { dropUnsaved, keepUnsaved, readUnsaved } from "@/lib/unsavedChange";
import { clearLocalBaseRev, getLocalLastUpdated, writeLocalLastUpdated } from "@/lib/localMeta";
import { logError } from "@/lib/errorLog";
import { useAuth } from "@/contexts/AuthProvider";
import { bootLog } from "@/lib/iosSafeMode";

export { DAYS, DAY_LABELS, DAY_FULL_LABELS } from "@/lib/scheduleConstants";

// Pure normalization lives in scheduleNormalize.ts (no React/auth deps, so it's
// unit-testable). Re-exported here so existing import sites are unchanged.
export { normalizeTasks, resetStaleCompletions } from "@/lib/scheduleNormalize";
import { applyAutoMissed } from "@/lib/consistency/autoMiss";
import { isEditableTarget } from "@/lib/keyboardEvents";
import { pushHistory, popHistory, HISTORY_LIMIT } from "@/lib/scheduleHistory";
import { validateSchedule } from "@/lib/scheduleSchema";
import { mergeSchedules, resolveLocalWrite } from "@/lib/mergeSchedule";
import { onLocalWrite, publishLocalWrite } from "@/lib/tabSync";
import { stampSchedule } from "@/lib/stampSchedule";
import { restoreMissing, restoredCount, type RestoreHandler } from "@/lib/restoreMerge";

// ─── Shared domain types (packages/core/lib/scheduleTypes.ts) ─────────────
// Moved out so apps/native can use the same types via @planr/core. Re-exported
// here (explicit named export, not `export *`, to avoid it colliding with the
// identically-named local `import type` below) so every existing
// `@/lib/useScheduleDB` import site is unchanged.
export type {
  PlanCategory,
  PlanMetricGoal,
  GoalStatus,
  Goal,
  DomainEventType,
  ScheduleEvent,
  TaskCompletionEvent,
  TaskException,
  TaskRecurrence,
  TaskSlot,
  TaskTypeValue,
  Task,
  SummaryConfig,
  PlanCoachMessage,
  Plan,
  ProgressTracker,
  TrackerCadence,
  MetricEntry,
  LoggedSet,
  SetLog,
  ProgressionStep,
  Milestone,
  RitualColor,
  RitualTrackingType,
  RitualStep,
  RitualRecurrenceKind,
  RitualRecurrence,
  Ritual,
  Activity,
  ProgressEntry,
  DayActivities,
  RitualCompletion,
  Session,
  SessionTask,
  SessionLog,
  PlanAdjustment,
  RunPlanInputs,
  RunEffort,
  Note,
  SchedulePreferences,
  CategoryKind,
  TaskCategory,
  GoalConnectionType,
  GoalConnection,
  Schedule,
  GoalDirection,
  ScheduleSyncMeta,
  DayKey,
  TaskDetails,
  TaskFieldKind,
  CustomTaskField,
  CustomTaskFieldType,
} from "@planr/core/lib/scheduleTypes";
export { RITUAL_COLORS, RITUAL_TRACKING_TYPES, TRACKER_CADENCES } from "@planr/core/lib/scheduleTypes";
import type { Schedule } from "@planr/core/lib/scheduleTypes";

// The pure migrate pipeline (normalize/migrate/safeMigrate and friends) lives in
// packages/core/lib/scheduleMigrate.ts so apps/native loads every snapshot
// through the exact same code. This hook keeps only the IndexedDB + React half.
import {
  emptySchedule as emptyEmpty,
  hasMeaningfulData,
  safeMigrate as safeMigrateWith,
  schedulesEqual,
} from "@planr/core/lib/scheduleMigrate";
import { storedForMerge } from "@planr/core/lib/mergeStored";

/** safeMigrate, reporting to the on-device error log. */
function safeMigrate(raw: unknown): Schedule | null {
  return safeMigrateWith(raw, logError);
}

const DB_NAME = "daily-planner";
const DB_VERSION = 10;
const STORE = "schedule";
const LEGACY_RECORD_KEY = "data";
const GUEST_RECORD_KEY = "guest:data";

function recordKeyForUid(uid: string): string {
  return `user:${uid}:data`;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Per-tab memory of the record revision this tab last read or wrote.
 *
 * Module scope is exactly the semantics wanted: two tabs of one browser share
 * the IndexedDB record but each gets its own copy of this map, so a mismatch
 * against the stored revision means *the other tab wrote*.
 */
const _seenLocalRev = new Map<string, number>();

/** Companion record holding a monotonic revision for `key`. */
function localRevKey(key: string): string {
  return `${key}:localRev`;
}

function readDB(db: IDBDatabase, key: string): Promise<Schedule | null> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const store = tx.objectStore(STORE);
    const req = store.get(key);
    // Seed the revision this tab is now up to date with, in the same
    // transaction, so the first write after boot doesn't look like a conflict.
    const revReq = store.get(localRevKey(key));
    // Not before both have arrived: saveUnsaved puts an older revision in its place.
    tx.oncomplete = () => {
      _seenLocalRev.set(key, typeof revReq.result === "number" ? revReq.result : 0);
      resolve(req.result ?? null);
    };
    req.onerror = () => reject(req.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Persist the schedule, merging first if another tab wrote since this one last
 * touched the record.
 *
 * This is the local analogue of the cloud compare-and-swap, and it is where
 * two-tab correctness actually lives: a plain `put()` here was erasing the
 * other tab's work on disk, with no network involved. The read, the merge and
 * the write all happen inside ONE IndexedDB transaction, which the engine
 * serializes, so no lock is needed.
 *
 * A whole-schedule replacement (clear data, clear progress, restore backup)
 * survives this merge because those paths stamp tombstones through
 * `stampSchedule` first, and a tombstone newer than the other side's edit wins.
 */
function writeDB(db: IDBDatabase, key: string, data: Schedule, uid?: string | null): Promise<void> {
  const validation = validateSchedule(data);
  if (!validation.success) {
    const issue = validation.error.issues[0];
    return Promise.reject(new Error(`Schedule validation failed at ${issue?.path.join(".") || "root"}: ${issue?.message || "invalid data"}`));
  }
  const mine = validation.data;

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    let nextRev: number | null = null;

    const commit = (payload: Schedule, storedRev: number) => {
      nextRev = storedRev + 1;
      store.put(payload, key);
      store.put(nextRev, localRevKey(key));
    };

    const revReq = store.get(localRevKey(key));
    revReq.onsuccess = () => {
      const storedRev = typeof revReq.result === "number" ? revReq.result : 0;
      const expected = _seenLocalRev.get(key);
      // `undefined` means this tab has never read the record; treat that as a
      // conflict too, since writing blind is the very thing being fixed.
      if (expected !== undefined && storedRev === expected) {
        commit(mine, storedRev);
        return;
      }
      const currentReq = store.get(key);
      currentReq.onsuccess = () => {
        // Cleared since this tab read it (removeAccountRecord): a late save must not bring it back.
        // The clear raised the revision. A store the browser emptied has none, and is written again.
        if (uid && expected !== undefined && storedRev > expected && currentReq.result === undefined) return;
        commit(
          resolveLocalWrite({
            mine,
            // The other tab may still run an older build.
            stored: storedForMerge(currentReq.result, logError),
            storedRev,
            expectedRev: expected,
            otherLastUpdated: getLocalLastUpdated(uid),
            now: Date.now(),
          }),
          storedRev,
        );
      };
    };

    tx.oncomplete = () => {
      if (nextRev === null) return resolve();
      _seenLocalRev.set(key, nextRev);
      // Announce after the transaction commits, so a tab that re-reads on the
      // message is guaranteed to see this write.
      publishLocalWrite({ recordKey: key, rev: nextRev });
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Keep the untouched record once before this build migrates it
 * (lib/modelVersion.ts). Written beside the record in the same store, raw and
 * unvalidated, and only if no copy for that starting version exists yet.
 */
function backupBeforeMigration(db: IDBDatabase, key: string, raw: unknown): Promise<void> {
  const backupKey = premigrationBackupKey(key, raw);
  if (!backupKey) return Promise.resolve();
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const existing = store.getKey(backupKey);
    existing.onsuccess = () => {
      if (existing.result === undefined) store.put(raw, backupKey);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => {
      logError("indexeddb:premigrate-backup", tx.error);
      resolve();
    };
  });
}

/**
 * Save a change the last page left behind (lib/unsavedChange.ts), and return
 * the record as it then stands. It goes in as that page would have saved it, on
 * top of the revision it had read, so anything written since is merged with it.
 */
async function saveUnsaved(db: IDBDatabase, key: string, uid: string | null, stored: Schedule | null): Promise<Schedule | null> {
  const unsaved = readUnsaved(key);
  if (!unsaved) return stored;
  // Written by a newer build than this one: leave both for that build.
  noteModelVersion(stored);
  noteModelVersion(unsaved.schedule);
  if (isAppOutdated()) return stored;
  const schedule = safeMigrate(unsaved.schedule);
  if (!schedule) return stored;
  try {
    if (stored) await backupBeforeMigration(db, key, stored);
    if (unsaved.rev === undefined) _seenLocalRev.delete(key);
    else _seenLocalRev.set(key, unsaved.rev);
    await writeDB(db, key, schedule, uid);
    writeLocalLastUpdated(unsaved.at, uid);
    dropUnsaved(key);
    return await readDB(db, key);
  } catch (error) {
    logWriteError(error);
    return stored;
  }
}

function deleteDBKey(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Delete a cleared account's record. Its revision goes up, so a tab that still
 *  shows the account sees that its own copy is out of date (writeDB). */
function removeAccountRecord(db: IDBDatabase, key: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    store.delete(key);
    const revReq = store.get(localRevKey(key));
    revReq.onsuccess = () => {
      store.put((typeof revReq.result === "number" ? revReq.result : 0) + 1, localRevKey(key));
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Delete the copies kept of this record before updates (backupBeforeMigration),
 *  whatever version they were made from. The whole key must match: nobody else's go. */
function removePremigrationBackups(db: IDBDatabase, key: string): Promise<void> {
  const prefix = `${key}:premigrate:v`;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const keysReq = store.getAllKeys();
    keysReq.onsuccess = () => {
      for (const k of keysReq.result) {
        if (typeof k === "string" && k.startsWith(prefix) && /^\d+$/.test(k.slice(prefix.length))) store.delete(k);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Defined in lib/colorSystem.ts so pure modules can reach it without pulling in
// this hook (and, through it, contexts/AuthProvider). Re-exported here because
// a dozen call sites import it from this module.
export { categoryFromIcon };



/**
 * Log an IndexedDB write failure, calling out a full-storage quota error with an
 * actionable message — on iOS the quota is small and a silent failure means
 * recent edits aren't persisted and are lost on the next reload.
 */
function logWriteError(err: unknown): void {
  const quota =
    err instanceof DOMException && (err.name === "QuotaExceededError" || err.code === 22);
  logError(
    "indexeddb:write",
    quota
      ? "Device storage is full — recent changes couldn't be saved on this device. Free up space (or use Settings → Clear data) to keep saving."
      : err
  );
}


export function useScheduleDB() {
  const { user, authLoading } = useAuth();
  const storageKey = authLoading ? null : user ? recordKeyForUid(user.uid) : GUEST_RECORD_KEY;
  const storageUid = user?.uid ?? null;
  const [schedule, setScheduleState] = useState<Schedule>(emptyEmpty());
  const [ready, setReady] = useState(false);
  const [isFirstLaunch, setIsFirstLaunch] = useState(false);
  /** This app is too old for the data it found (lib/modelVersion.ts): read-only. */
  const [outdated, setOutdated] = useState(isAppOutdated());
  /**
   * The boot cloud pull has been absorbed (or there is no account to pull).
   * Housekeeping that rewrites many records (lib/useCombineDuplicates.ts)
   * waits for this, so it never acts on stale local data and overwrites
   * newer work from another device.
   */
  const [synced, setSynced] = useState(false);
  const dbRef = useRef<IDBDatabase | null>(null);
  // The latest schedule, ahead of the render that will show it. Every change —
  // edits, merges, housekeeping — starts from this and is applied through
  // `replaceSchedule`, so two that land before the same render build on each
  // other instead of the second starting from a copy without the first.
  const scheduleRef = useRef(schedule);
  const historyRef = useRef<Schedule[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  // The storage key the in-memory `schedule` was hydrated for. The write effect
  // only persists when this matches the current `storageKey`, so data for one
  // identity can never be written under another's key (or while auth is still
  // resolving). This replaces the order-dependent isFirstRender guard.
  const loadedKeyRef = useRef<string | null>(null);
  // The storage key whose load has ended, well or not. Until then a cloud copy
  // would be merged into the last account's schedule, or lost when the load
  // replaces it. Not loadedKeyRef: a load that failed must still let the cloud in.
  const loadEndedKeyRef = useRef<string | null>(null);
  // The schedule storage already holds: just hydrated from disk/cloud, or last
  // written. The write effect doesn't re-persist it with a new timestamp. It
  // names that exact schedule: an edit landing before the same render makes a
  // different one, which must be saved.
  const alreadySavedRef = useRef<Schedule | null>(null);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** The only way `schedule` changes: the ref at once, the render when React gets to it. */
  const replaceSchedule = useCallback((next: Schedule, options?: { alreadySaved?: boolean }) => {
    scheduleRef.current = next;
    if (options?.alreadySaved) alreadySavedRef.current = next;
    setScheduleState(next);
  }, []);

  const persist = useCallback((db: IDBDatabase, key: string, snap: Schedule, uid: string | null) => {
    const now = Date.now();
    alreadySavedRef.current = snap;
    writeDB(db, key, snap, uid)
      .then(() => {
        writeLocalLastUpdated(now, uid); // update local timestamp for cloud comparison
        queueSync(snap, uid);            // queue cloud backup (no-op for guests, or if the account has changed)
        if (alreadySavedRef.current === snap) dropUnsaved(key);
      })
      .catch((error) => {
        if (alreadySavedRef.current === snap) alreadySavedRef.current = null;
        logWriteError(error);
      });
  }, []);

  useEffect(() => {
    return () => {
      if (writeTimer.current) clearTimeout(writeTimer.current);
      dbRef.current?.close();
      dbRef.current = null;
    };
  }, []);

  // ── Load from IndexedDB whenever the resolved auth identity changes ───────
  useEffect(() => {
    loadEndedKeyRef.current = null;
    if (!storageKey) {
      setReady(false);
      return;
    }

    let cancelled = false;
    const activeStorageKey = storageKey;
    const activeUid = storageUid;
    if (writeTimer.current) clearTimeout(writeTimer.current);
    setReady(false);
    setSynced(false);
    setIsFirstLaunch(false);
    // Do NOT reset loadedKeyRef here: while the new identity loads it must keep
    // pointing at the *previous* key so the write effect refuses to persist the
    // outgoing identity's in-memory data under the incoming key.

    const getDB = async () => {
      if (dbRef.current) return dbRef.current;
      const db = await openDB();
      dbRef.current = db;
      return db;
    };

    getDB()
      .then(async (db) => {
        const stored = await saveUnsaved(db, activeStorageKey, activeUid, await readDB(db, activeStorageKey));
        const legacyGuestStored =
          !stored && activeStorageKey === GUEST_RECORD_KEY
            ? await readDB(db, LEGACY_RECORD_KEY)
            : null;
        if (cancelled) return;

        const hasLocalData = !!stored || !!legacyGuestStored;
        // Mark which identity the in-memory schedule now belongs to.
        loadedKeyRef.current = activeStorageKey;
        loadEndedKeyRef.current = activeStorageKey;

        // A record a newer build wrote (another tab, or a rollback): show it, never write it.
        noteModelVersion(stored);
        // An older record is about to be migrated: keep it exactly as it was first.
        if (stored) void backupBeforeMigration(db, activeStorageKey, stored);

        let localSchedule: Schedule | null = null;
        if (stored) {
          // If the local record is corrupt, fall back to empty but keep going —
          // the cloud-merge block below can still restore a healthy snapshot.
          localSchedule = safeMigrate(stored);
          replaceSchedule(localSchedule ?? emptyEmpty(), { alreadySaved: true });
        } else if (legacyGuestStored) {
          const migrated = safeMigrate(legacyGuestStored);
          if (migrated) {
            const now = Date.now();
            replaceSchedule(migrated, { alreadySaved: true });
            writeDB(db, activeStorageKey, migrated, activeUid).catch(logWriteError);
            writeLocalLastUpdated(now, activeUid); // keep sync clock in step with the migrated record
            deleteDBKey(db, LEGACY_RECORD_KEY).catch(() => {}); // adopted → drop the legacy copy
          } else {
            replaceSchedule(emptyEmpty(), { alreadySaved: true });
            if (!activeUid) setIsFirstLaunch(true);
          }
        } else {
          replaceSchedule(emptyEmpty(), { alreadySaved: true });
          if (!activeUid) setIsFirstLaunch(true);
        }
        setReady(true);
        bootLog("LOCAL_DB_READY");
        if (!activeUid) setSynced(true);

        if (activeUid) {
          if (!stored) {
            // Nothing here, so the markers are wrong if they say this device holds the cloud's copy.
            writeLocalLastUpdated(0, activeUid);
            clearLocalBaseRev(activeUid);
          }
          const cloudResult = await mergeCloudIfNewer(activeUid, getLocalLastUpdated(activeUid));
          if (cancelled) return;
          setSynced(true);
          const merged = cloudResult === "merged";
          // Deliberately no push here. Boot used to flush the local snapshot
          // whenever its clock looked ahead, and queue it even after a FAILED
          // pull. On a second device holding older data that is precisely how
          // the first device's work got overwritten before the user touched
          // anything. Unsynced work from a previous session is not lost: the
          // normal debounced write path still pushes it on the first edit, and
          // that push is now a compare-and-swap that merges rather than
          // replaces when the two devices have diverged (lib/cloudSync.ts).
          if (!merged && !hasLocalData) {
            // Fresh account: no newer cloud snapshot and no local user record.
            // Adopt any meaningful guest data so trial work isn't orphaned.
            const guestData =
              (await readDB(db, GUEST_RECORD_KEY)) ?? (await readDB(db, LEGACY_RECORD_KEY));
            if (cancelled) return;
            if (guestData && hasMeaningfulData(guestData)) {
              const now = Date.now();
              const migrated = safeMigrate(guestData);
              if (!migrated) {
                setIsFirstLaunch(true);
                return;
              }
              loadedKeyRef.current = activeStorageKey;
              replaceSchedule(migrated, { alreadySaved: true }); // persisted + synced manually below
              setIsFirstLaunch(false);
              await writeDB(db, activeStorageKey, migrated, activeUid).catch(() => {});
              writeLocalLastUpdated(now, activeUid);
              queueSync(migrated, activeUid); // back the adopted data up to this user's cloud
              await deleteDBKey(db, GUEST_RECORD_KEY).catch(() => {}); // moved into the account
              await deleteDBKey(db, LEGACY_RECORD_KEY).catch(() => {});
            } else {
              setIsFirstLaunch(true);
            }
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        logError("indexeddb:load", err);
        // Don't crash — fall back to an empty in-memory schedule so the app
        // still renders even if IndexedDB is unavailable (private mode, quota).
        replaceSchedule(emptyEmpty());
        loadEndedKeyRef.current = activeStorageKey;
        setReady(true);
        bootLog("LOCAL_DB_READY");
      });
    return () => {
      cancelled = true;
    };
  }, [storageKey, storageUid, replaceSchedule]);

  // ── Cloud-merge listener ─────────────────────────────────────────────────
  // cloudSync dispatches this whenever it has read a remote snapshot. The
  // remote is MERGED with local state rather than replacing it: this hook
  // holds the authoritative local schedule, so it is the only place that can
  // combine the two without plumbing app state into the sync engine.
  useEffect(() => {
    if (!storageKey) return;
    const activeStorageKey = storageKey;

    function handleCloudMerge(e: Event) {
      const detail = (e as CustomEvent<CloudSnapshot>).detail;
      const { uid, schedule: cloudSchedule, lastUpdated, pushed } = detail;
      if (uid !== storageUid) return;
      // Too early. The pull at the end of the load, or the next one, brings it.
      if (loadEndedKeyRef.current !== activeStorageKey) return;

      const migrated = safeMigrate(cloudSchedule);
      if (!migrated) return; // corrupt cloud snapshot — keep current local state
      // Tell the engine this state now contains the snapshot, so it may record
      // the remote rev. Left unset above, it won't — see CloudSnapshot.absorbed.
      detail.absorbed = true;

      loadedKeyRef.current = activeStorageKey;
      const localLastUpdated = getLocalLastUpdated(storageUid);
      const prev = scheduleRef.current;
      const merged = mergeSchedules(
        { schedule: prev, lastUpdated: localLastUpdated },
        { schedule: migrated, lastUpdated },
      );
      setIsFirstLaunch(false);
      writeLocalLastUpdated(lastUpdated, storageUid);
      // Content-identical to what we already render (common right after login
      // when this device wrote the snapshot last) → keep the existing tree.
      // Swapping in a structurally new-but-equal one forces every memo and
      // component to re-render for nothing: a visible flash while syncing.
      if (!schedulesEqual(prev, merged)) {
        // `pushed`: the engine merged and wrote this to the cloud already.
        // Persist it locally, but suppress the write effect's echo push —
        // otherwise every merge costs a second, entirely redundant revision.
        replaceSchedule(merged, { alreadySaved: pushed });
        if (pushed && dbRef.current) {
          writeDB(dbRef.current, activeStorageKey, merged, storageUid).catch(logWriteError);
        }
        // Otherwise the debounced write effect persists this and queues the
        // push: the merge may contain local entities the cloud has never seen,
        // so that push is wanted, not an echo to be suppressed.
        return;
      }
      // Local already covered everything in the merge, so no state change and
      // therefore no write effect — but if the cloud copy is behind, nobody
      // else will publish the difference.
      if (storageUid && !pushed && !schedulesEqual(migrated, merged)) queueSync(merged, storageUid);
    }
    window.addEventListener("cloud-sync-merge", handleCloudMerge);
    return () => window.removeEventListener("cloud-sync-merge", handleCloudMerge);
  }, [storageKey, storageUid, replaceSchedule]);

  // ── Other-tab listener ────────────────────────────────────────────────────
  // Two tabs of one browser share the IndexedDB record but not a line of state.
  // `writeDB`'s compare-and-merge already stops them corrupting each other on
  // disk; this is what stops the idle tab *showing* data that is already stale,
  // and it is why the shared planr_baseRev/planr_lastUpdated keys become
  // truthful again — both tabs converge, so "this browser" really is one
  // replica, which is what the cloud compare-and-swap always assumed.
  useEffect(() => {
    if (!storageKey || !ready) return;
    let cancelled = false;
    const activeStorageKey = storageKey;

    async function absorbLocalRecord() {
      const db = dbRef.current;
      if (!db || loadedKeyRef.current !== activeStorageKey) return;
      // readDB re-seeds this tab's revision marker, so the next local write
      // won't see a phantom conflict.
      const stored = await readDB(db, activeStorageKey).catch(() => null);
      // The account can change during the read, and what it read is the last one's.
      if (!stored || cancelled || loadedKeyRef.current !== activeStorageKey) return;
      // Another tab runs a newer build: stop here, this one goes read-only.
      if (noteModelVersion(stored)) return;
      const migrated = safeMigrate(stored);
      if (!migrated) return; // corrupt record — keep what we have

      const otherLastUpdated = getLocalLastUpdated(storageUid);
      const prev = scheduleRef.current;
      const merged = mergeSchedules(
        { schedule: prev, lastUpdated: otherLastUpdated },
        { schedule: migrated, lastUpdated: otherLastUpdated },
      );
      if (schedulesEqual(prev, merged)) return;
      // Suppress the echo write ONLY when the record on disk already contains
      // everything in the merge. If this tab had an edit still inside its own
      // 500ms debounce, the merge is a superset of the record and skipping
      // here would strand that edit in memory for good — so let the write
      // effect run, and let writeDB's compare-and-merge fold it in.
      replaceSchedule(merged, { alreadySaved: schedulesEqual(migrated, merged) });
    }

    const unsubscribe = onLocalWrite((msg) => {
      if (msg.recordKey !== activeStorageKey) return;
      void absorbLocalRecord();
    });
    // Catch-up for anything a throttled background tab never received.
    const onVisible = () => {
      if (document.visibilityState === "visible") void absorbLocalRecord();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [storageKey, storageUid, ready, replaceSchedule]);

  useEffect(() => onAppOutdatedChange(setOutdated), []);

  // ── Debounced IndexedDB write + cloud sync trigger ────────────────────────
  useEffect(() => {
    if (!ready || !dbRef.current || !storageKey) return;
    // Read-only: persisting would write this build's older shape over newer data.
    if (outdated || isAppOutdated()) return;
    // Isolation guard: never persist data that belongs to a different identity
    // than the one currently selected (covers auth switches and the resolving
    // window). loadedKeyRef is only advanced once hydration for a key completes.
    if (loadedKeyRef.current !== storageKey) return;
    // Skip the echo-write that follows hydration, or a save made on leaving.
    if (alreadySavedRef.current === schedule) return;
    if (writeTimer.current) clearTimeout(writeTimer.current);
    const db = dbRef.current;
    // Keep the sync singleton's latest-snapshot fresh on every edit so a
    // logout/app-close flush never loses the last debounce window of changes.
    if (storageUid) noteLatestSchedule(schedule, storageUid);
    writeTimer.current = setTimeout(() => {
      // Not the schedule this timer was set for: a merge may have landed since,
      // and the record's revision is already marked as seen, so writeDB would
      // put the older copy back without noticing.
      persist(db, storageKey, scheduleRef.current, storageUid);
    }, 500);
    return () => {
      if (writeTimer.current) clearTimeout(writeTimer.current);
    };
  }, [schedule, ready, storageKey, storageUid, outdated, persist]);

  // Leaving inside those 500 ms, or before the last change was drawn.
  useEffect(() => {
    if (!ready || !storageKey || outdated) return;
    return onPageLeave(() => {
      const db = dbRef.current;
      const snap = scheduleRef.current;
      if (!db || loadedKeyRef.current !== storageKey || alreadySavedRef.current === snap) return;
      if (writeTimer.current) clearTimeout(writeTimer.current);
      if (storageUid) noteLatestSchedule(snap, storageUid);
      // The save below may not outlive the page; the next start picks this up.
      keepUnsaved(storageKey, { schedule: snap, at: Date.now(), rev: _seenLocalRev.get(storageKey) });
      persist(db, storageKey, snap, storageUid);
    });
  }, [ready, storageKey, storageUid, outdated, persist]);

  // Stable identity (replaceSchedule is stable) so downstream effects and
  // useCallback hooks that depend on it don't re-run/recreate every render.
  //
  // Resolves the updater synchronously against scheduleRef (rather than
  // passing the updater through to React's functional setState form) so it
  // can push the pre-mutation value onto the undo stack exactly once. Doing
  // that push *inside* a functional setScheduleState(updater) instead would
  // risk double-recording if React ever replays the updater (StrictMode's
  // dev double-invoke, concurrent-mode interruption).
  const setSchedule = useCallback((
    updater: (prev: Schedule) => Schedule,
    options?: { stamp?: boolean },
  ) => {
    // Edits that could never be saved would vanish on reload; refuse them and
    // let the update banner explain why.
    if (isAppOutdated()) return;
    const prev = scheduleRef.current;
    const raw = updater(prev);
    // Record which entities changed, so a merge with another device resolves
    // per item instead of per document. `stamp: false` is for deterministic
    // housekeeping (the day-rollover reset) that both devices compute
    // identically — stamping it would let an idle device fabricate a newer
    // revision and beat a device that did real work.
    const next = options?.stamp === false ? raw : stampSchedule(prev, raw);
    if (next !== prev) {
      historyRef.current = pushHistory(historyRef.current, prev, HISTORY_LIMIT);
      setCanUndo(true);
    }
    replaceSchedule(next);
  }, [replaceSchedule]);

  /** Cmd/Ctrl+Z: pop the last snapshot off the undo stack and restore it.
   *  No-op when the stack is empty. */
  const undo = useCallback(() => {
    if (isAppOutdated()) return;
    const [restored, rest] = popHistory(historyRef.current);
    if (restored === undefined) return;
    historyRef.current = rest;
    // Stamp the step backwards too. Undoing a delete re-creates an entity that
    // already has a tombstone, and without a fresh stamp the next cloud merge
    // would dutifully delete it again.
    const next = stampSchedule(scheduleRef.current, restored);
    setCanUndo(rest.length > 0);
    replaceSchedule(next);
  }, [replaceSchedule]);

  // Global Cmd+Z (Mac) / Ctrl+Z (Windows/Linux) — one listener covers
  // whichever shell (iOS or desktop) is mounted, since useScheduleDB is
  // called exactly once per shell and only one shell renders at a time.
  // Falls through to the browser's/tiptap's own text-undo while focus is in
  // an editable element (isEditableTarget), and deliberately ignores
  // Cmd+Shift+Z (redo) since no redo exists yet — better to leave that chord
  // untouched than fire a single undo on it.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey) return;
      if (e.key.toLowerCase() !== "z") return;
      if (isEditableTarget(e.target)) return;
      if (historyRef.current.length === 0) return;
      e.preventDefault();
      undo();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo]);

  // Auto-miss also runs on load (safeMigrate); this catches the case where the
  // app stays open across the day-start boundary. `applyAutoMissed` returns the
  // same reference until a new day has actually rolled over, so this minute
  // tick is a cheap no-op (React bails, nothing persists) on every other tick.
  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => {
      replaceSchedule(applyAutoMissed(scheduleRef.current, new Date()));
    }, 60_000);
    return () => clearInterval(id);
  }, [ready, replaceSchedule]);

  /**
   * Restore data from a backup file or cloud snapshot. The raw object goes
   * through the same migrate pipeline as any stored snapshot, so old exports
   * load cleanly. "merge" adds back what the backup has and the app doesn't,
   * leaving everything current untouched; "replace" makes the app match the
   * backup exactly. Returns { ok: false } (state untouched) when the payload
   * is corrupt. Persistence + cloud sync then follow the normal debounced
   * write path, exactly like any other edit.
   */
  const restoreData = useCallback<RestoreHandler>((raw, mode) => {
    if (isAppOutdated() || noteModelVersion(raw)) return { ok: false };
    const migrated = safeMigrate(raw);
    if (!migrated) return { ok: false };
    const current = scheduleRef.current;
    // A replacement still has to say what it REMOVED. Without tombstones a
    // merge reads "restore" as "add these back" and every entity the backup
    // doesn't contain returns from the other device. A merge removes nothing,
    // and the stamp marks what it brought back as re-created everywhere.
    const target = mode === "merge" ? restoreMissing(current, migrated) : migrated;
    const next = stampSchedule(current, target);
    replaceSchedule(next);
    setIsFirstLaunch(false);
    return { ok: true, added: mode === "merge" ? restoredCount(current, target) : 0 };
  }, [replaceSchedule]);

  async function clearData(): Promise<void> {
    if (isAppOutdated()) return;
    // The account can have changed since this was asked for: deleting an account
    // ends its sign-in first. What is in memory is then someone else's to keep.
    const isInMemory = (loadEndedKeyRef.current ?? loadedKeyRef.current) === storageKey;
    // Same reasoning as restoreData: the wipe has to be expressed as deletions,
    // or the other device simply refills everything on the next merge.
    const empty = isInMemory ? stampSchedule(scheduleRef.current, emptyEmpty()) : null;
    if (empty) replaceSchedule(empty);
    if (!storageKey) return;
    const db = dbRef.current;
    const backupsGone = db && removePremigrationBackups(db, storageKey).catch((err) => logError("indexeddb:clear", err));
    // Surface a failed wipe (don't pretend it succeeded). Cloud deletion is
    // paired by the caller (SettingsView → deleteCloudData).
    if (empty && loadedKeyRef.current === storageKey) {
      if (db) await writeDB(db, storageKey, empty, storageUid).catch((err) => logError("indexeddb:clear", err));
      await backupsGone;
      return;
    }
    // Without the account's own schedule at hand an empty one can't say what it
    // removed, and would be merged with the record. So the record itself goes.
    dropUnsaved(storageKey);
    if (db) await removeAccountRecord(db, storageKey).catch((err) => logError("indexeddb:clear", err));
    if (empty) _seenLocalRev.delete(storageKey); // still on screen, so its next save counts
    await backupsGone;
  }

  return { schedule, setSchedule, ready, synced, clearData, restoreData, isFirstLaunch, undo, canUndo, outdated };
}
