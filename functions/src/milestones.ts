/**
 * Server-side milestone health — the same calculateMilestoneState the client
 * already runs (packages/core/lib/milestoneHealth.ts), just running here so a
 * result exists without any device having the app open. Both entry points in
 * index.ts (the callable and the scheduled digest) share this walk so there
 * is exactly one place that turns a stored schedule into a list of milestone states.
 */

import { calculateMilestoneState, type MilestoneState } from "@planr/core/lib/milestoneHealth";
import { isNewerModel, modelVersionOf } from "@planr/core/lib/modelVersion";
import { routinesOf } from "@planr/core/lib/routines";
import { safeMigrate } from "@planr/core/lib/scheduleMigrate";
import type { Plan } from "@planr/core/lib/scheduleTypes";

export interface MilestoneStateResult {
  milestoneId: string;
  planId: string;
  planTitle: string;
  milestoneTitle: string;
  state: MilestoneState;
}

/** Every milestone in the stored schedule with its live state, skipping any whose
 *  plan has gone missing (a deleted plan whose milestones haven't been
 *  cleaned up yet — same defensive check the client's own views make).
 *
 *  `stored` is the schedule as the cloud holds it, whichever app version wrote
 *  it. It goes through the app's own load and migration in memory and is never
 *  written back. Data from a newer app, or that can't be read, gives nothing:
 *  `onSkip` gets the reason, which never quotes the data. */
export function computeAllMilestoneStates(
  stored: unknown,
  now = new Date(),
  onSkip: (reason: string) => void = () => {},
): MilestoneStateResult[] {
  if (isNewerModel(stored)) {
    onSkip(`schedule is model ${modelVersionOf(stored)}, newer than these functions read; redeploy them`);
    return [];
  }
  const schedule = safeMigrate(stored);
  if (!schedule) {
    onSkip("schedule could not be read");
    return [];
  }
  const { rituals, ritualCompletions } = routinesOf(schedule);
  const plansById = new Map<string, Plan>(schedule.plans.map((p) => [p.id, p]));
  const results: MilestoneStateResult[] = [];

  for (const milestone of schedule.milestones ?? []) {
    const plan = plansById.get(milestone.planId);
    if (!plan) continue;
    const state = calculateMilestoneState({
      milestone,
      plan,
      activities: schedule.activities,
      goals: schedule.goals ?? [],
      trackers: schedule.progressTrackers,
      metricEntries: schedule.metricEntries,
      now,
      trackingStart: schedule.preferences?.startDate,
      milestones: schedule.milestones,
      rituals,
      ritualCompletions,
    });
    results.push({
      milestoneId: milestone.id,
      planId: plan.id,
      planTitle: plan.title,
      milestoneTitle: milestone.title,
      state,
    });
  }

  return results;
}
