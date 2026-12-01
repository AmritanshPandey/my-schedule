"use client";

import { useState } from "react";
import { IconChevronDown, IconPlus } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import { FORM_CONTROL_CHROME } from "@/components/ui/Input";
import { accentStyles } from "@/lib/colorSystem";
import { iconGlyph } from "@/components/SectionIcons";
import type { Plan, TaskCategory } from "@/lib/useScheduleDB";
import type { TaskDraft } from "@/lib/taskDraft";
import { PageLabel, SheetPage } from "./SheetPager";

const TILE = "flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-center text-[13px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E]";
const TILE_OFF = "border-neutral-200/70 bg-neutral-50 text-neutral-800 hover:border-neutral-300 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:border-white/20";
const TILE_ON = "border-neutral-900 bg-white text-neutral-900 ring-1 ring-neutral-900 dark:border-white dark:bg-white/[0.08] dark:text-white dark:ring-white";

interface PlanCategoryPageProps {
  draft: TaskDraft;
  plans: Plan[];
  categories: TaskCategory[];
  /** Opens the category editor; `select` picks the new category on this page. */
  onNewCategory: (select: (id: string) => void) => void;
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/**
 * Plan dropdown (with "No plan") and the category grid, plus "+ New". A
 * commitment carries no identity, so it gets the plan alone. Works on a
 * local copy until Save.
 */
export default function PlanCategoryPage({ draft, plans, categories, onNewCategory, onCommit, onBack, presentation }: PlanCategoryPageProps) {
  const [planId, setPlanId] = useState(draft.planId);
  const [categoryId, setCategoryId] = useState(draft.categoryId);
  const isCommitment = draft.taskType === "commitment";

  return (
    <SheetPage
      title={isCommitment ? "Plan" : "Plan & category"}
      leading="back"
      onLeading={onBack}
      presentation={presentation}
      footer={
        <Button size="lg" fullWidth onClick={() => onCommit({ ...draft, planId, categoryId })}>
          Save
        </Button>
      }
    >
      <div>
        <PageLabel htmlFor="task-plan">Plan</PageLabel>
        <div className="relative">
          <select
            id="task-plan"
            value={plans.some((p) => p.id === planId) ? planId : ""}
            onChange={(e) => setPlanId(e.target.value)}
            className={`${FORM_CONTROL_CHROME} h-12 w-full appearance-none pl-4 pr-10 text-[16px] font-medium`}
          >
            <option value="">No plan</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
          <IconChevronDown size={18} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-700 dark:text-neutral-300" />
        </div>
      </div>

      {!isCommitment && (
        <div>
          <PageLabel id="task-category-label">Category</PageLabel>
          <div role="group" aria-labelledby="task-category-label" className="grid grid-cols-3 gap-2.5">
            {categories.map((c) => {
              const Glyph = iconGlyph(c.icon);
              const active = c.id === categoryId;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  // Tapping the chosen one again clears it: a category is optional.
                  onClick={() => setCategoryId(active ? "" : c.id)}
                  className={`${TILE} ${active ? TILE_ON : TILE_OFF}`}
                >
                  <Glyph size={22} strokeWidth={1.9} aria-hidden="true" className={accentStyles(c.color).icon} />
                  <span className="line-clamp-2 break-words">{c.title}</span>
                </button>
              );
            })}
            <button type="button" onClick={() => onNewCategory(setCategoryId)} className={`${TILE} border-dashed border-neutral-300 text-neutral-800 hover:bg-black/[0.03] dark:border-white/20 dark:text-neutral-100 dark:hover:bg-white/[0.04]`}>
              <IconPlus size={22} strokeWidth={2} aria-hidden="true" />
              New
            </button>
          </div>
          {/* The Type pills under a grouped category arrive with category groups. */}
        </div>
      )}
    </SheetPage>
  );
}
