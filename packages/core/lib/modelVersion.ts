/**
 * The data-model version gate — pure, no React or Firebase.
 *
 * The schedule's shape is about to change (Goal → Plan → Task, Routine as a
 * bundle of tasks; see docs/superpowers/specs/2026-12-13-core-model-design.md).
 * `migrate()` rebuilds every entity field by field, so an app that predates a
 * shape change silently drops whatever it doesn't know. If that app then
 * saved, it would erase the new shape from the cloud for every device.
 *
 * So every schedule carries `modelVersion`, and an app that meets data from a
 * NEWER model than it understands stops writing: it keeps showing what it can,
 * tells the user to update, and never pushes, merges or persists that data.
 * This only protects against apps that already ship this file, which is why
 * it lands before any shape change does.
 *
 * Bump MODEL_VERSION in the same commit as a migration that changes the shape.
 */

/** The model this build reads and writes. */
export const MODEL_VERSION = 4;

/** The stored version; 0 for anything written before versions existed. */
export function modelVersionOf(raw: unknown): number {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return 0;
  const v = (raw as { modelVersion?: unknown }).modelVersion;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0;
}

/** Written by a newer app than this one: reading it is fine, writing is not. */
export function isNewerModel(raw: unknown, current: number = MODEL_VERSION): boolean {
  return modelVersionOf(raw) > current;
}

/** Written by an older app: this build will migrate it on load. */
export function needsModelMigration(raw: unknown, current: number = MODEL_VERSION): boolean {
  return modelVersionOf(raw) < current;
}

// ── The "this app is out of date" flag ───────────────────────────────────────
//
// One per running app. Module state rather than React state because the sync
// engine (no React) has to consult it inside a Firestore transaction, and the
// UI has to hear about it. Once set it stays set until the app restarts: an
// update is the only way out, and a half-writable app is worse than a
// read-only one.

let _outdated = false;
let _seenVersion = 0;
const _listeners = new Set<(outdated: boolean) => void>();

/** Record that data from a newer model was seen. Returns true if it was. */
export function noteModelVersion(raw: unknown): boolean {
  if (!isNewerModel(raw)) return false;
  _seenVersion = Math.max(_seenVersion, modelVersionOf(raw));
  if (!_outdated) {
    _outdated = true;
    _listeners.forEach((fn) => fn(true));
  }
  return true;
}

/** True once this app has met data it is too old to write safely. */
export function isAppOutdated(): boolean {
  return _outdated;
}

/** The newest model version seen, for diagnostics. */
export function newestSeenModelVersion(): number {
  return _seenVersion;
}

export function onAppOutdatedChange(fn: (outdated: boolean) => void): () => void {
  _listeners.add(fn);
  return () => {
    _listeners.delete(fn);
  };
}

/** Tests only. */
export function __resetModelGateForTests(): void {
  _outdated = false;
  _seenVersion = 0;
  _listeners.clear();
}

// ── Backup before migrating ──────────────────────────────────────────────────

/**
 * Where to keep an untouched copy of a stored record before this build
 * migrates it to a newer model, or null when no migration will happen.
 * One copy per (record, starting version): callers write it only if the key
 * is still empty, so the copy is always the data as the OLD app left it.
 */
export function premigrationBackupKey(recordKey: string, raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (!needsModelMigration(raw)) return null;
  return `${recordKey}:premigrate:v${modelVersionOf(raw)}`;
}
