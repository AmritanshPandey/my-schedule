"use client";

import { useState } from "react";
import { IconChevronDown, IconPlus } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import { FORM_CONTROL_CHROME } from "@/components/ui/Input";
import { accentStyles } from "@/lib/colorSystem";
import { iconGlyph } from "@/components/SectionIcons";
import { childrenOf, groupOf, topLevelCategories } from "@/lib/taskCategories";
import type { Plan, TaskCategory } from "@/lib/useScheduleDB";
import type { Routine } from "@planr/core/lib/scheduleTypes";
import type { TaskDraft } from "@/lib/taskDraft";
import { PageLabel, SheetPage } from "./SheetPager";
import { offeredPlans } from "@/lib/goalTarget";

const TILE = "flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-center text-[14px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E]";
const TILE_OFF = "border-neutral-200/70 bg-neutral-50 text-neutral-800 hover:border-neutral-300 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:border-white/20";
const PILL = "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[14px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E]";
const TILE_ON = "border-neutral-900 bg-white text-neutral-900 ring-1 ring-neutral-900 dark:border-white dark:bg-white/[0.08] dark:text-white dark:ring-white";

interface PlanCategoryPageProps {
  draft: TaskDraft;
  plans: Plan[];
  /** Live routines; a task sits in a plan or a routine, never both. */
  routines?: readonly Routine[];
  categories: TaskCategory[];
  /** Opens the category editor; `select` picks the new category on this page. */
  onNewCategory: (select: (id: string) => void) => void;
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/**
 * Plan and Routine dropdowns and the category grid, plus "+ New". Works on a
 * local copy until Save. A task sits in a plan or a routine, never both, so
 * picking one clears the other. A commitment has neither: it gets the
 * category grid alone.
 */
export default function PlanCategoryPage({ draft, plans, routines = [], categories, onNewCategory, onCommit, onBack, presentation }: PlanCategoryPageProps) {
  const categoryOnly = draft.taskType === "commitment";
  // A plan is optional: "No plan" is a real choice, and the one a deleted plan falls back to.
  const [planId, setPlanId] = useState(plans.some((p) => p.id === draft.planId) ? draft.planId : "");
  const liveRoutines = routines.filter((r) => !r.archived);
  const [routineId, setRoutineId] = useState(liveRoutines.some((r) => r.id === draft.routineId) ? draft.routineId! : "");
  const [categoryId, setCategoryId] = useState(draft.categoryId);
  // The stored id is the type when one is picked, else the group; the page shows both.
  const resolved = categoryId ? groupOf(categories, categoryId) : null;
  const groupId = resolved?.group.id ?? "";
  const typeId = resolved?.type?.id ?? "";
  const types = groupId ? childrenOf(categories, groupId) : [];
  const pickPlan = (id: string) => {
    setPlanId(id);
    if (id) setRoutineId("");
  };
  const pickRoutine = (id: string) => {
    setRoutineId(id);
    if (id) setPlanId("");
  };
  const save = () => {
    if (categoryOnly) return onCommit({ ...draft, categoryId });
    const { routineId: _old, ...rest } = draft;
    onCommit({ ...rest, planId, ...(routineId ? { routineId } : {}), categoryId });
  };

  return (
    <SheetPage
      title={categoryOnly ? "Category" : "Plan & category"}
      leading="back"
      onLeading={onBack}
      presentation={presentation}
      footer={
        <Button size="lg" fullWidth onClick={save}>
          Save
        </Button>
      }
    >
      {!categoryOnly && (
      <div>
        <PageLabel htmlFor="task-plan">Plan</PageLabel>
        <div className="relative">
          <select
            id="task-plan"
            value={planId}
            onChange={(e) => pickPlan(e.target.value)}
            className={`${FORM_CONTROL_CHROME} h-12 w-full appearance-none pl-4 pr-10 text-[16px] font-medium`}
          >
            <option value="">No plan</option>
            {offeredPlans(plans, draft.planId).map((p) => (
              <option key={p.id} value={p.id}>{p.title}</option>
            ))}
          </select>
          <IconChevronDown size={18} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-700 dark:text-neutral-300" />
        </div>
      </div>
      )}

      {!categoryOnly && liveRoutines.length > 0 && (
      <div>
        <PageLabel htmlFor="task-routine">Routine</PageLabel>
        <div className="relative">
          <select
            id="task-routine"
            value={routineId}
            onChange={(e) => pickRoutine(e.target.value)}
            className={`${FORM_CONTROL_CHROME} h-12 w-full appearance-none pl-4 pr-10 text-[16px] font-medium`}
          >
            <option value="">No routine</option>
            {liveRoutines.map((r) => (
              <option key={r.id} value={r.id}>{r.title}</option>
            ))}
          </select>
          <IconChevronDown size={18} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-700 dark:text-neutral-300" />
        </div>
      </div>
      )}

      <div>
          <PageLabel id="task-category-label">Category</PageLabel>
          <div role="group" aria-labelledby="task-category-label" className="grid grid-cols-3 gap-2.5">
            {topLevelCategories(categories).map((c) => {
              const Glyph = iconGlyph(c.icon);
              const active = c.id === groupId;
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
          {resolved && types.length > 0 && (
            <div className="mt-5">
              <PageLabel id="task-type-label">{`Type (${resolved.group.title})`}</PageLabel>
              <div role="group" aria-labelledby="task-type-label" className="flex flex-wrap gap-2">
                {types.map((t) => {
                  const Glyph = iconGlyph(t.icon);
                  const on = t.id === typeId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={on}
                      // Tapping the chosen type again falls back to the group itself.
                      onClick={() => setCategoryId(on ? groupId : t.id)}
                      className={`${PILL} ${on ? TILE_ON : TILE_OFF}`}
                    >
                      <Glyph size={18} strokeWidth={1.9} aria-hidden="true" className={accentStyles(t.color).icon} />
                      {t.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
      </div>
    </SheetPage>
  );
}
