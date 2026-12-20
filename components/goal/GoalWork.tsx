import type { Schedule } from "@/lib/useScheduleDB";
import { plansForGoal } from "@/lib/goalMutations";
import { routinesForGoal } from "@/lib/planTasks";
import { todayISO } from "@/lib/dateUtils";
import { typography } from "@/components/ui/Typography";

/** The plans and routines working toward a goal. Read-only: each is linked from its own form. */
export default function GoalWork({ schedule, goalId }: { schedule: Schedule; goalId: string }) {
  const groups = [
    { label: "Plans", items: plansForGoal(schedule, goalId) },
    { label: "Routines", items: routinesForGoal(schedule, goalId, todayISO()) },
  ].filter((g) => g.items.length > 0);
  if (groups.length === 0) {
    return (
      <div>
        <p className={`mb-2 ${typography.eyebrow}`}>Plans</p>
        <p className="text-[13px] text-neutral-500 dark:text-neutral-400">
          No plans linked yet — link one from a Plan&apos;s Goal field.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.label}>
          <p className={`mb-2 ${typography.eyebrow}`}>{group.label}</p>
          <ul className="space-y-1.5">
            {group.items.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-2 text-[13px] font-medium text-neutral-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-300"
              >
                {item.title}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
