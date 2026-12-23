"use client";

import { useState } from "react";
import { IconPlus } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import { accentStyles } from "@/lib/colorSystem";
import { iconGlyph } from "@/components/SectionIcons";
import { childrenOf, groupOf, topLevelCategories } from "@/lib/taskCategories";
import type { TaskCategory } from "@/lib/useScheduleDB";
import type { TaskDraft } from "@/lib/taskDraft";
import { PageLabel, SheetPage } from "./SheetPager";

const TILE = "flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 py-3 text-center text-[13px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E]";
const TILE_OFF = "border-neutral-200/70 bg-neutral-50 text-neutral-800 hover:border-neutral-300 dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-neutral-100 dark:hover:border-white/20";
const PILL = "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-[14px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[#008236] dark:focus-visible:ring-[#2FD46E]";
const TILE_ON = "border-neutral-900 bg-white text-neutral-900 ring-1 ring-neutral-900 dark:border-white dark:bg-white/[0.08] dark:text-white dark:ring-white";

interface CategoryPageProps {
  draft: TaskDraft;
  categories: TaskCategory[];
  /** Opens the category editor; `select` picks the new category on this page. */
  onNewCategory: (select: (id: string) => void) => void;
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/** The category grid, plus "+ New". Works on a local copy until Save. */
export default function CategoryPage({ draft, categories, onNewCategory, onCommit, onBack, presentation }: CategoryPageProps) {
  const [categoryId, setCategoryId] = useState(draft.categoryId);
  // The stored id is the type when one is picked, else the group; the page shows both.
  const resolved = categoryId ? groupOf(categories, categoryId) : null;
  const groupId = resolved?.group.id ?? "";
  const typeId = resolved?.type?.id ?? "";
  const types = groupId ? childrenOf(categories, groupId) : [];

  return (
    <SheetPage
      title="Category"
      leading="back"
      onLeading={onBack}
      presentation={presentation}
      footer={
        <Button size="lg" fullWidth onClick={() => onCommit({ ...draft, categoryId })}>
          Save
        </Button>
      }
    >
      <div>
          <p id="task-category-label" className="sr-only">Category</p>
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
