import { useEffect } from 'react';
import type { Schedule } from '@planr/core/lib/scheduleTypes';
import { combineDuplicateTasks, groupsToAnnounce, planCombineToast, undoCombine } from '@planr/core/lib/combineDuplicates';

// One note per block per session: a block combining again (a sync bringing
// its duplicates back) stays quiet; a new block, such as a renamed copy, is
// announced. An undone block is remembered (synced) and never combined again.
const announced = new Set<string>();

/**
 * Native twin of lib/useCombineDuplicates.ts: duplicate weekly tasks of the
 * same block are combined on load and after every change, including a sync
 * merge. The first combine says so, with Undo, which puts back the exact
 * schedule from before the combine.
 */
export function useCombineDuplicates(
  schedule: Schedule,
  setSchedule: (updater: (prev: Schedule) => Schedule) => void,
  ready: boolean,
  notify: (message: string, undo: () => void) => void,
): void {
  useEffect(() => {
    if (!ready) return;
    const { combined } = combineDuplicateTasks(schedule);
    if (combined.length === 0) return;
    let before: Schedule | null = null;
    let after: Schedule | null = null;
    setSchedule((prev) => {
      before = prev;
      after = combineDuplicateTasks(prev).schedule;
      return after;
    });
    const message = planCombineToast(groupsToAnnounce(combined, announced));
    if (message) {
      notify(message, () => {
        // Only the combine is reversed; anything synced in since stays.
        if (before && after) setSchedule((current) => undoCombine(current, before!, after!));
      });
    }
  }, [schedule, setSchedule, ready, notify]);
}
