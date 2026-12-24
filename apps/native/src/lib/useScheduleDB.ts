/**
 * The native data model hook — a port of lib/useScheduleDB.ts on MMKV instead
 * of IndexedDB. Same responsibilities, same order of operations, same guards:
 *
 * - One local record per identity (`guest:data`, `user:{uid}:data`), so data
 *   for one account can never be written under another's key.
 * - Boot: hydrate from the local record, then (signed in) pull the cloud
 *   snapshot; a fresh account adopts meaningful guest data instead of
 *   orphaning trial work.
 * - Remote snapshots are MERGED into local state (mergeSchedules), never
 *   swapped in — the previous native store replaced local data wholesale,
 *   which silently dropped any edit not yet pushed.
 * - Every load, restore and cloud snapshot runs through the shared migrate
 *   pipeline (packages/core/lib/scheduleMigrate.ts), validated by the same
 *   zod schema as the web.
 * - setSchedule stamps per-entity change times and keeps a bounded undo stack;
 *   deterministic housekeeping (day rollover, auto-miss) is unstamped.
 *
 * What's different, and why:
 * - No other-tab listener or per-tab revision: one process owns the MMKV
 *   record, so the IndexedDB compare-and-merge write has nothing to guard.
 * - No Cmd+Z key binding (no hardware keyboard contract on a phone); undo is
 *   reached the same way the iOS shell reaches it — toast "Undo" actions.
 * - A pending debounced write is flushed when the app is backgrounded: iOS
 *   suspends JS timers there, which would otherwise hold the last edit back
 *   from both local storage and the sync engine until the next foreground.
 * - One-time adoption of the pre-port native records: the old single
 *   `schedule` key (treated like the web's legacy `data` record) and the
 *   native-only `notes` key, whose notes were never part of the synced
 *   schedule. They are folded into the schedule so they finally sync.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { Note, Schedule } from '@planr/core/lib/scheduleTypes';
import { applyAutoMissed } from '@planr/core/lib/consistency/autoMiss';
import { pushHistory, popHistory, HISTORY_LIMIT } from '@planr/core/lib/scheduleHistory';
import { validateSchedule } from '@planr/core/lib/scheduleSchema';
import { mergeSchedules } from '@planr/core/lib/mergeSchedule';
import { stampSchedule } from '@planr/core/lib/stampSchedule';
import { restoreMissing, restoredCount, type RestoreHandler } from '@planr/core/lib/restoreMerge';
import {
  emptySchedule as emptyEmpty,
  hasMeaningfulData,
  safeMigrate as safeMigrateWith,
  schedulesEqual,
} from '@planr/core/lib/scheduleMigrate';
import { isAppOutdated, noteModelVersion, onAppOutdatedChange, premigrationBackupKey } from '@planr/core/lib/modelVersion';
import { mergeCloudIfNewer, noteLatestSchedule, onCloudMerge, queueSync } from './cloudSync';
import { logError } from './errorLog';
import { useAuth } from '../contexts/AuthProvider';
import { storage } from '../storage/mmkv';
import { clearLocalBaseRev, getLocalLastUpdated, writeLocalLastUpdated } from '../storage/localMeta';

/** safeMigrate, reporting to the on-device error log. */
function safeMigrate(raw: unknown): Schedule | null {
  return safeMigrateWith(raw, logError);
}

const RECORD_PREFIX = 'schedule-record:';
/** The pre-port native store's single, account-agnostic record. */
const LEGACY_RECORD_KEY = 'schedule';
/** The pre-port native notes store — kept outside the schedule, never synced. */
const LEGACY_NOTES_KEY = 'notes';
const GUEST_RECORD_KEY = 'guest:data';

function recordKeyForUid(uid: string): string {
  return `user:${uid}:data`;
}

function readRecord(key: string): unknown | null {
  // The legacy record predates the prefix; every current record carries it.
  const storageKey = key === LEGACY_RECORD_KEY ? key : `${RECORD_PREFIX}${key}`;
  try {
    const raw = storage.getString(storageKey);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    logError('mmkv:read', err);
    return null;
  }
}

/** Validate, then persist. Throws (like web's writeDB rejects) on invalid data. */
function writeRecord(key: string, data: Schedule): void {
  const validation = validateSchedule(data);
  if (!validation.success) {
    const issue = validation.error.issues[0];
    throw new Error(`Schedule validation failed at ${issue?.path.join('.') || 'root'}: ${issue?.message || 'invalid data'}`);
  }
  storage.set(`${RECORD_PREFIX}${key}`, JSON.stringify(validation.data));
}

/** Keep the untouched record once before this build migrates it (lib/modelVersion.ts). */
function backupBeforeMigration(key: string, raw: unknown): void {
  const backupKey = premigrationBackupKey(`${RECORD_PREFIX}${key}`, raw);
  if (!backupKey || storage.contains(backupKey)) return;
  try {
    storage.set(backupKey, JSON.stringify(raw));
  } catch (err) {
    logError('mmkv:premigrate-backup', err);
  }
}

/** Delete the copies kept of this record before updates, whatever version they were
 *  made from. The whole key must match: nobody else's go. */
function removePremigrationBackups(key: string): void {
  const prefix = `${RECORD_PREFIX}${key}:premigrate:v`;
  for (const k of storage.getAllKeys()) {
    if (k.startsWith(prefix) && /^\d+$/.test(k.slice(prefix.length))) storage.delete(k);
  }
}

function deleteRecord(key: string): void {
  storage.delete(key === LEGACY_RECORD_KEY ? key : `${RECORD_PREFIX}${key}`);
}

function readLegacyNotes(): Note[] {
  try {
    const raw = storage.getString(LEGACY_NOTES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Note[]) : [];
  } catch {
    return [];
  }
}

function logWriteError(err: unknown): void {
  logError('mmkv:write', err);
}

export function useScheduleDB() {
  const { user, authLoading } = useAuth();
  const storageKey = authLoading ? null : user ? recordKeyForUid(user.uid) : GUEST_RECORD_KEY;
  const storageUid = user?.uid ?? null;
  const [schedule, setScheduleState] = useState<Schedule>(emptyEmpty());
  const [ready, setReady] = useState(false);
  const [isFirstLaunch, setIsFirstLaunch] = useState(false);
  /** The boot cloud pull has been absorbed (see lib/useScheduleDB.ts `synced`). */
  const [synced, setSynced] = useState(false);
  /** This app is too old for the data it found (lib/modelVersion.ts): read-only. */
  const [outdated, setOutdated] = useState(isAppOutdated());
  // The latest schedule, ahead of the render that will show it. Every change
  // starts from this and goes through `replaceSchedule` (see lib/useScheduleDB.ts).
  const scheduleRef = useRef(schedule);
  const historyRef = useRef<Schedule[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  // The storage key the in-memory `schedule` was hydrated for. The write
  // effect only persists when this matches the current `storageKey`.
  const loadedKeyRef = useRef<string | null>(null);
  // The schedule just hydrated or already saved, so the write effect doesn't
  // save it again. It names that exact schedule: an edit landing before the
  // same render makes a different one, which must be saved.
  const alreadySavedRef = useRef<Schedule | null>(null);
  const writeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The write the debounce is holding, so a backgrounding app can flush it.
  const pendingWriteRef = useRef<(() => void) | null>(null);

  /** The only way `schedule` changes: the ref at once, the render when React gets to it. */
  const replaceSchedule = useCallback((next: Schedule, options?: { alreadySaved?: boolean }) => {
    scheduleRef.current = next;
    if (options?.alreadySaved) alreadySavedRef.current = next;
    setScheduleState(next);
  }, []);

  useEffect(() => {
    return () => {
      if (writeTimer.current) clearTimeout(writeTimer.current);
    };
  }, []);

  // ── Load from MMKV whenever the resolved auth identity changes ────────────
  useEffect(() => {
    if (!storageKey) {
      setReady(false);
    setSynced(false);
      return;
    }

    let cancelled = false;
    const activeStorageKey = storageKey;
    const activeUid = storageUid;
    if (writeTimer.current) clearTimeout(writeTimer.current);
    pendingWriteRef.current = null;
    setReady(false);
    setSynced(false);
    setIsFirstLaunch(false);

    const stored = readRecord(activeStorageKey);
    const legacyGuestStored =
      !stored && activeStorageKey === GUEST_RECORD_KEY ? readRecord(LEGACY_RECORD_KEY) : null;

    const hasLocalData = !!stored || !!legacyGuestStored;
    loadedKeyRef.current = activeStorageKey;

    // A record a newer build wrote (the app was downgraded): show it, never write it.
    noteModelVersion(stored);
    // An older record is about to be migrated: keep it exactly as it was first.
    backupBeforeMigration(activeStorageKey, stored);

    let localSchedule: Schedule | null = null;
    if (stored) {
      // A corrupt record falls back to empty but keeps going — the cloud merge
      // below can still restore a healthy snapshot.
      localSchedule = safeMigrate(stored);
      replaceSchedule(localSchedule ?? emptyEmpty(), { alreadySaved: true });
    } else if (legacyGuestStored) {
      const migrated = safeMigrate(legacyGuestStored);
      if (migrated) {
        const now = Date.now();
        replaceSchedule(migrated, { alreadySaved: true });
        try {
          writeRecord(activeStorageKey, migrated);
          writeLocalLastUpdated(now, activeUid);
          deleteRecord(LEGACY_RECORD_KEY); // adopted → drop the legacy copy
        } catch (err) {
          logWriteError(err);
        }
      } else {
        replaceSchedule(emptyEmpty(), { alreadySaved: true });
        if (!activeUid) setIsFirstLaunch(true);
      }
    } else {
      replaceSchedule(emptyEmpty(), { alreadySaved: true });
      if (!activeUid) setIsFirstLaunch(true);
    }
    setReady(true);
    if (!activeUid) setSynced(true);

    if (activeUid) {
      if (!stored) {
        // Nothing here, so the markers are wrong if they say this device holds the cloud's copy.
        writeLocalLastUpdated(0, activeUid);
        clearLocalBaseRev(activeUid);
      }
      void (async () => {
        const cloudResult = await mergeCloudIfNewer(activeUid, getLocalLastUpdated(activeUid));
        if (cancelled) return;
        setSynced(true);
        const merged = cloudResult === 'merged';
        // Deliberately no push here (see lib/useScheduleDB.ts): the debounced
        // write path pushes unsynced work on the first edit, as a
        // compare-and-swap that merges rather than replaces.
        if (!merged && !hasLocalData) {
          const guestData = readRecord(GUEST_RECORD_KEY) ?? readRecord(LEGACY_RECORD_KEY);
          if (cancelled) return;
          const guestSchedule = guestData ? safeMigrate(guestData) : null;
          if (guestSchedule && hasMeaningfulData(guestSchedule)) {
            const now = Date.now();
            loadedKeyRef.current = activeStorageKey;
            replaceSchedule(guestSchedule, { alreadySaved: true }); // persisted + synced manually below
            setIsFirstLaunch(false);
            try {
              writeRecord(activeStorageKey, guestSchedule);
            } catch {
              // non-fatal — the in-memory copy still syncs below
            }
            writeLocalLastUpdated(now, activeUid);
            queueSync(guestSchedule, activeUid); // back the adopted data up to this user's cloud
            deleteRecord(GUEST_RECORD_KEY); // moved into the account
            deleteRecord(LEGACY_RECORD_KEY);
          } else {
            setIsFirstLaunch(true);
          }
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [storageKey, storageUid, replaceSchedule]);

  // ── Cloud-merge listener ─────────────────────────────────────────────────
  useEffect(() => {
    if (!storageKey) return;
    const activeStorageKey = storageKey;

    return onCloudMerge(({ uid, schedule: cloudSchedule, lastUpdated, pushed }) => {
      if (uid !== storageUid) return false;

      const migrated = safeMigrate(cloudSchedule);
      if (!migrated) return false; // corrupt cloud snapshot — keep current local state

      loadedKeyRef.current = activeStorageKey;
      const localLastUpdated = getLocalLastUpdated(storageUid);
      const prev = scheduleRef.current;
      const merged = mergeSchedules(
        { schedule: prev, lastUpdated: localLastUpdated },
        { schedule: migrated, lastUpdated },
      );
      const changed = !schedulesEqual(prev, merged);
      setIsFirstLaunch(false);
      writeLocalLastUpdated(lastUpdated, storageUid);
      if (changed) {
        // `pushed`: already in the cloud — persist locally without an echo push.
        // Otherwise the debounced write effect persists this and queues the
        // push: the merge may hold local entities the cloud has never seen.
        replaceSchedule(merged, { alreadySaved: pushed });
        if (pushed) {
          try {
            writeRecord(activeStorageKey, merged);
          } catch (err) {
            logWriteError(err);
          }
        }
        return true;
      }
      if (storageUid && !pushed && !schedulesEqual(migrated, merged)) queueSync(merged, storageUid);
      return true;
    });
  }, [storageKey, storageUid, replaceSchedule]);

  useEffect(() => onAppOutdatedChange(setOutdated), []);

  // ── Debounced MMKV write + cloud sync trigger ────────────────────────────
  useEffect(() => {
    if (!ready || !storageKey) return;
    // Read-only: persisting would write this build's older shape over newer data.
    if (outdated || isAppOutdated()) return;
    if (loadedKeyRef.current !== storageKey) return;
    const alreadySaved = alreadySavedRef.current === schedule;
    alreadySavedRef.current = null;
    if (alreadySaved) return;
    if (writeTimer.current) clearTimeout(writeTimer.current);
    const key = storageKey;
    // The ref, not `schedule`: right after a switch that is still the last account's.
    if (storageUid) noteLatestSchedule(scheduleRef.current, storageUid);
    const write = () => {
      pendingWriteRef.current = null;
      const now = Date.now();
      // Not the schedule this timer was set for: a merge may have saved a newer
      // one since, and writing the older copy would put it back.
      const snap = scheduleRef.current;
      try {
        writeRecord(key, snap);
        writeLocalLastUpdated(now, storageUid);
        queueSync(snap, storageUid); // no-op for guests, or if the account has changed
      } catch (err) {
        logWriteError(err);
      }
    };
    pendingWriteRef.current = write;
    writeTimer.current = setTimeout(write, 500);
    return () => {
      if (writeTimer.current) clearTimeout(writeTimer.current);
    };
  }, [schedule, ready, storageKey, storageUid, outdated]);

  // Flush the held write before iOS suspends timers in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next !== 'active' && pendingWriteRef.current) {
        if (writeTimer.current) clearTimeout(writeTimer.current);
        pendingWriteRef.current();
      }
    });
    return () => sub.remove();
  }, []);

  // ── One-time adoption of the pre-port native notes store ─────────────────
  useEffect(() => {
    if (!ready || !storageKey) return;
    const legacyNotes = readLegacyNotes();
    if (legacyNotes.length === 0) return;
    const prev = scheduleRef.current;
    const known = new Set((prev.notes ?? []).map((n) => n.id));
    const adopted = legacyNotes.filter((n) => n && typeof n.id === 'string' && !known.has(n.id));
    if (adopted.length > 0) {
      const next = stampSchedule(prev, { ...prev, notes: [...adopted, ...(prev.notes ?? [])] });
      replaceSchedule(next);
    }
    storage.delete(LEGACY_NOTES_KEY);
  }, [ready, storageKey, replaceSchedule]);

  const setSchedule = useCallback((updater: (prev: Schedule) => Schedule, options?: { stamp?: boolean }) => {
    // Edits that could never be saved would vanish on restart; refuse them
    // and let the update banner explain why.
    if (isAppOutdated()) return;
    const prev = scheduleRef.current;
    const raw = updater(prev);
    const next = options?.stamp === false ? raw : stampSchedule(prev, raw);
    if (next !== prev) {
      historyRef.current = pushHistory(historyRef.current, prev, HISTORY_LIMIT);
      setCanUndo(true);
    }
    replaceSchedule(next);
  }, [replaceSchedule]);

  /** Pop the last snapshot off the undo stack and restore it. */
  const undo = useCallback(() => {
    if (isAppOutdated()) return;
    const [restored, rest] = popHistory(historyRef.current);
    if (restored === undefined) return;
    historyRef.current = rest;
    // Stamp the step backwards too, so an undone delete isn't re-deleted by
    // the next cloud merge (see lib/useScheduleDB.ts).
    const next = stampSchedule(scheduleRef.current, restored);
    setCanUndo(rest.length > 0);
    replaceSchedule(next);
  }, [replaceSchedule]);

  // Auto-miss across the day-start boundary while the app stays open.
  useEffect(() => {
    if (!ready) return;
    const id = setInterval(() => {
      // From the ref: an edit landing before the render builds on the rollover.
      replaceSchedule(applyAutoMissed(scheduleRef.current, new Date()));
    }, 60_000);
    return () => clearInterval(id);
  }, [ready, replaceSchedule]);

  /**
   * Restore a backup. "merge" adds back what's missing and keeps everything
   * current; "replace" matches the backup exactly (tombstoning the rest).
   * { ok: false } when corrupt.
   */
  const restoreData = useCallback<RestoreHandler>((raw, mode) => {
    if (isAppOutdated() || noteModelVersion(raw)) return { ok: false };
    const migrated = safeMigrate(raw);
    if (!migrated) return { ok: false };
    const current = scheduleRef.current;
    const target = mode === 'merge' ? restoreMissing(current, migrated) : migrated;
    const next = stampSchedule(current, target);
    replaceSchedule(next);
    setIsFirstLaunch(false);
    return { ok: true, added: mode === 'merge' ? restoredCount(current, target) : 0 };
  }, [replaceSchedule]);

  async function clearData(): Promise<void> {
    if (isAppOutdated()) return;
    if (storageKey) removePremigrationBackups(storageKey);
    // The account has changed since this was asked for (see lib/useScheduleDB.ts):
    // what is on screen is someone else's, so only the record goes.
    if (storageKey && loadedKeyRef.current !== storageKey) {
      deleteRecord(storageKey);
      return;
    }
    const empty = stampSchedule(scheduleRef.current, emptyEmpty());
    replaceSchedule(empty);
    if (storageKey) {
      try {
        writeRecord(storageKey, empty);
      } catch (err) {
        logError('mmkv:clear', err);
      }
    }
  }

  return { schedule, setSchedule, ready, synced, clearData, restoreData, isFirstLaunch, undo, canUndo, outdated };
}

export type ScheduleDB = ReturnType<typeof useScheduleDB>;
