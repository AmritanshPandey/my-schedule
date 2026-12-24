"use client";

import { IconCheck } from "@tabler/icons-react";
import type { GoalOption } from "@/lib/taskPlace";
import { haptic } from "@/lib/haptics";
import { PageLabel, SheetPage } from "./SheetPager";

interface GoalPageProps {
  options: GoalOption[];
  value: string;
  /** Picks one and goes back: one choice, one tap. */
  onPick: (value: string) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/** What a task is for. A goal's plans are offered only when it has several; what's in no goal comes last. */
export default function GoalPage({ options, value, onPick, onBack, presentation }: GoalPageProps) {
  const loose = options.filter(isLoose);
  return (
    <SheetPage title="Goal" leading="back" onLeading={onBack} presentation={presentation}>
      <div className="space-y-6 pb-4">
        <OptionList options={options.filter((o) => !isLoose(o))} value={value} onPick={onPick} />
        {loose.length > 0 && (
          <section aria-labelledby="not-in-a-goal">
            <PageLabel id="not-in-a-goal">Not in a goal</PageLabel>
            <OptionList options={loose} value={value} onPick={onPick} />
          </section>
        )}
      </div>
    </SheetPage>
  );
}

/** A plan or routine that belongs to no goal: a task can still join it. */
const isLoose = (o: GoalOption) => !o.group && /^(plan|routine):/.test(o.value);

function OptionList({ options, value, onPick }: Pick<GoalPageProps, "options" | "value" | "onPick">) {
  return (
    <ul className="divide-y divide-neutral-200 dark:divide-white/[0.08]">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <li key={o.value}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => { haptic("light"); onPick(o.value); }}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-xl py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E]"
            >
              <span className="min-w-0 flex-1">
                <span className={`block break-words text-[16px] text-neutral-900 dark:text-white ${on ? "font-bold" : "font-medium"}`}>{o.label}</span>
                {o.group && <span className="mt-0.5 block truncate text-[14px] text-neutral-600 dark:text-neutral-400">In {o.group}</span>}
              </span>
              {on && <IconCheck size={20} strokeWidth={2.25} aria-hidden="true" className="shrink-0 text-neutral-900 dark:text-white" />}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
