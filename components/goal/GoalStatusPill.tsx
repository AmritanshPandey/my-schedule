import type { Goal } from "@/lib/useScheduleDB";

const LABEL: Record<Goal["status"], string> = { active: "Active", completed: "Completed", paused: "Paused", archived: "Archived" };

/** Where a goal stands when it isn't being judged: finished, paused or put away. */
export default function GoalStatusPill({ status }: { status: Goal["status"] }) {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full bg-neutral-100 px-2 py-0.5 text-[12px] font-semibold text-neutral-600 dark:bg-white/[0.06] dark:text-neutral-400">
      {LABEL[status]}
    </span>
  );
}
