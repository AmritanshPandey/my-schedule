"use client";

import { useMemo, useState } from "react";
import { IconListCheck, IconTrash } from "@tabler/icons-react";
import type { Schedule, TaskCategory } from "@/lib/useScheduleDB";
import { canDeleteCategory, categoryUsageCounts, childrenOf, removeCategoryLiftingChildren } from "@/lib/taskCategories";
import { accentStyles } from "@/lib/colorSystem";
import { iconGlyph } from "@/components/SectionIcons";
import { haptic } from "@/lib/haptics";
import CategorySheet, { type CategoryDraft } from "@/components/category/CategorySheet";
import AddRowButton from "@/components/ui/AddRowButton";

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

interface CategoryManagerProps {
  schedule: Schedule;
  setSchedule: SetScheduleFn;
}

function uid(): string {
  return `cat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Settings → Categories. Create, rename, recolour and delete the categories
 * every task's identity resolves through.
 *
 * Deleting an in-use category is blocked rather than cascading: silently
 * stripping colour from twelve tasks is the kind of change a user can't undo
 * and wouldn't have asked for. The row states the count instead.
 */
export default function CategoryManager({ schedule, setSchedule }: CategoryManagerProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<TaskCategory | null>(null);

  const usageById = useMemo(() => categoryUsageCounts(schedule.activities), [schedule.activities]);

  // Each group's types follow it, indented; a type whose group is gone reads as top level.
  const categories = useMemo(() => {
    const byOrder = (a: TaskCategory, b: TaskCategory) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.title.localeCompare(b.title);
    const all = schedule.categories;
    const ids = new Set(all.map((c) => c.id));
    const tops = all.filter((c) => !c.parentId || !ids.has(c.parentId)).sort(byOrder);
    return tops.flatMap((top) => [
      { category: top, nested: false },
      ...childrenOf(all, top.id).sort(byOrder).map((category) => ({ category, nested: true })),
    ]);
  }, [schedule.categories]);

  function handleSave(draft: CategoryDraft) {
    setSchedule((prev) => {
      if (editing) {
        return {
          ...prev,
          categories: prev.categories.map((c) => (c.id === editing.id ? { ...c, ...draft } : c)),
        };
      }
      return { ...prev, categories: [...prev.categories, { id: uid(), ...draft }] };
    });
    setSheetOpen(false);
    setEditing(null);
  }

  function handleDelete(category: TaskCategory) {
    if (!canDeleteCategory(category.id, usageById)) return;
    haptic("light");
    setSchedule((prev) => ({ ...prev, categories: removeCategoryLiftingChildren(prev.categories, category.id) }));
  }

  return (
    <>
      {categories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-200 px-4 py-6 text-center dark:border-white/[0.10]">
          <p className="text-[13px] font-bold text-neutral-900 dark:text-white">No categories yet</p>
          <p className="mt-1 text-[12px] text-neutral-500 dark:text-neutral-400">
            Add one to give your tasks a colour.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-neutral-100 dark:divide-white/[0.06]">
          {categories.map(({ category, nested }) => {
            const Icon = iconGlyph(category.icon);
            const accent = accentStyles(category.color);
            const inUse = usageById.get(category.id) ?? 0;
            return (
              <div key={category.id} className={`flex items-center gap-3 py-2.5 ${nested ? "ml-6 border-l border-neutral-100 pl-3 dark:border-white/[0.06]" : ""}`}>
                <button
                  type="button"
                  onClick={() => { haptic("light"); setEditing(category); setSheetOpen(true); }}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${accent.tint} ${accent.icon}`}>
                    <Icon size={17} strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-bold text-neutral-900 dark:text-white">
                      {category.title}
                    </span>
                    {inUse > 0 && (
                      <span className="mt-0.5 inline-flex items-center gap-1 text-[12px] tabular-nums text-neutral-500 dark:text-neutral-400">
                        <IconListCheck size={13} strokeWidth={2} aria-hidden="true" />
                        {inUse}
                        <span className="sr-only"> task{inUse === 1 ? "" : "s"}</span>
                      </span>
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(category)}
                  disabled={inUse > 0}
                  aria-label={
                    inUse > 0
                      ? `Can't delete ${category.title} — used by ${inUse} task${inUse === 1 ? "" : "s"}`
                      : `Delete ${category.title}`
                  }
                  title={inUse > 0 ? "Move those tasks to another category first" : undefined}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-neutral-500 transition-colors hover:bg-rose-500/10 hover:text-rose-500 disabled:pointer-events-none disabled:opacity-30 dark:text-neutral-400 dark:hover:text-rose-400"
                >
                  <IconTrash size={16} strokeWidth={2} />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <AddRowButton label="New category" onClick={() => { haptic("light"); setEditing(null); setSheetOpen(true); }} className="mt-3" />

      <CategorySheet
        open={sheetOpen}
        category={editing}
        categories={schedule.categories}
        onClose={() => { setSheetOpen(false); setEditing(null); }}
        onSave={handleSave}
      />
    </>
  );
}
