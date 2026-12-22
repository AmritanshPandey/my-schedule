/**
 * The schedule as it was when the page went away with a change still unsaved.
 *
 * IndexedDB can't be relied on at that moment: a closing page is gone before
 * the save's read comes back, and the write that follows never happens.
 * localStorage writes at once, so the change waits there and the next start
 * saves it (lib/useScheduleDB.ts). Kept only until a save gets through.
 */
import type { Schedule } from "@/lib/useScheduleDB";
import { logError } from "@/lib/errorLog";

export interface UnsavedChange {
  schedule: Schedule;
  /** When the page went away. */
  at: number;
  /** The record revision the change was made on top of, if the tab had read one. */
  rev?: number;
}

const storageName = (recordKey: string) => `planr_unsaved:${recordKey}`;

export function keepUnsaved(recordKey: string, change: UnsavedChange): void {
  try {
    localStorage.setItem(storageName(recordKey), JSON.stringify(change));
  } catch (error) {
    // Full or unavailable. The normal save has still been started.
    logError("unsaved-change:keep", error);
  }
}

export function readUnsaved(recordKey: string): UnsavedChange | null {
  try {
    const change = JSON.parse(localStorage.getItem(storageName(recordKey)) ?? "null");
    return change?.schedule ? change : null;
  } catch {
    return null;
  }
}

export function dropUnsaved(recordKey: string): void {
  try {
    localStorage.removeItem(storageName(recordKey));
  } catch {
    // localStorage unavailable: nothing was kept there either.
  }
}
