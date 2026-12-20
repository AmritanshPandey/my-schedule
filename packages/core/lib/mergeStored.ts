/**
 * Merging with a copy read straight from storage — pure, no React or Firebase.
 *
 * `mergeSchedules` expects both sides in this build's shape. A cloud document
 * or another tab's record may come from an older build, and the merge keeps the
 * newer model version, so an unconverted record that wins would be labelled as
 * converted and never be converted again. Callers refuse data from a NEWER
 * build first (`noteModelVersion`).
 */
import { mergeSchedules, type MergeSide } from "./mergeSchedule";
import { needsModelMigration } from "./modelVersion";
import { safeMigrate, type MigrateErrorLogger } from "./scheduleMigrate";
import type { Schedule } from "./scheduleTypes";

export type CloudMerge = { merged: Schedule } | { rejected: string };

/**
 * Convert the cloud copy, the way a pull does, and merge it into `local`. A
 * copy that can't be converted is `rejected`: it must be neither merged nor
 * overwritten. The reason is returned, not logged, because a transaction may
 * run this more than once.
 */
export function mergeCloudCopy(local: MergeSide, cloud: { schedule: unknown; lastUpdated: number }): CloudMerge {
  let reason = "";
  const schedule = safeMigrate(cloud.schedule, (_source, error) => {
    reason = error instanceof Error ? error.message : String(error);
  });
  if (!schedule) return { rejected: `the cloud copy could not be read, so it was left unchanged (${reason})` };
  return { merged: mergeSchedules(local, { schedule, lastUpdated: cloud.lastUpdated }) };
}

/**
 * Another tab's record, ready to merge: converted if an older build wrote it,
 * otherwise as it is. Null when there is none, or it can't be read.
 */
export function storedForMerge(raw: unknown, logError?: MigrateErrorLogger): Schedule | null {
  if (!raw) return null;
  return needsModelMigration(raw) ? safeMigrate(raw, logError) : (raw as Schedule);
}
