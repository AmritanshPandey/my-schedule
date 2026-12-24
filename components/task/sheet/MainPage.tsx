"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { IconBell, IconChevronDown, IconCopyPlus, IconListCheck, IconListDetails, IconTag, IconTargetArrow, IconTrash } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Toggle from "@/components/ui/Toggle";
import SegmentedControl from "@/components/ui/SegmentedControl";
import type { TaskTypeValue } from "@/lib/useScheduleDB";
import type { Chip, SheetOption } from "@/lib/taskDraft";
import RowCard from "./RowCard";
import { SheetPage } from "./SheetPager";

export type SubPage = "goal" | "category" | "schedule" | "details" | "subtasks" | "more";

const SCOPE_OPTIONS = [
  { value: "all", label: "All days" },
  { value: "occurrence", label: "This day only" },
] as const satisfies readonly { value: "all" | "occurrence"; label: string }[];

export interface MainPageRows {
  goal: Chip[];
  category: Chip[];
  /** null when the category has no fields (no Details row). */
  details: Chip[] | null;
  subtasks: Chip[];
  more: Chip[];
}

interface MainPageProps {
  mode: "create" | "edit";
  presentation?: "sheet" | "page";
  taskType: TaskTypeValue;
  onTypeChange: (type: TaskTypeValue) => void;
  title: string;
  titleRef: RefObject<HTMLInputElement | null>;
  onTitleChange: (title: string) => void;
  onTitleEnter: () => void;
  /** Under the title: the typed-timing chip, the existing-block offer, the guess note. */
  titleExtras?: ReactNode;
  /** Edit of a dated occurrence: "All days" / "This day only". */
  scope?: {
    value: "all" | "occurrence";
    onChange: (scope: "all" | "occurrence") => void;
    note?: ReactNode;
  };
  /** In "This day only", what a single date can change, in place of the rows. */
  occurrenceFields?: ReactNode;
  /** The day, the time and how it repeats. */
  when: ReactNode;
  rows: MainPageRows;
  /** The options that hold something: they show without opening More options. */
  shown: ReadonlySet<SheetOption>;
  /** What the category calls its steps ("Exercises"). */
  stepsTitle: string;
  onOpen: (page: SubPage) => void;
  /** The page just popped back from: its row (or button) gets focus again. */
  returnFocusTo?: SubPage | "addTimes" | null;
  optionsOpen: boolean;
  onOptionsOpen: (open: boolean) => void;
  hints?: ReactNode;
  saveLabel: string;
  canSave: boolean;
  saveHint: string | null;
  onSave: () => void;
  onFocusMissing: () => void;
  onAddTimes?: () => void;
  onDelete?: () => void;
  onClose: () => void;
}

/** The sheet's first page: a name and when it happens. Everything else waits behind More options, unless it is already set. */
export default function MainPage(p: MainPageProps) {
  const isCommitment = p.taskType === "commitment";
  const inOccurrence = p.scope?.value === "occurrence";
  const rowRefs = useRef<Partial<Record<SubPage | "addTimes", HTMLButtonElement | null>>>({});
  const bind = (key: SubPage | "addTimes") => (el: HTMLButtonElement | null) => {
    rowRefs.current[key] = el;
  };

  // Back from a sub-page: focus returns to the row that opened it (WCAG 2.4.3).
  useEffect(() => {
    if (p.returnFocusTo) rowRefs.current[p.returnFocusTo]?.focus({ preventScroll: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const open = p.optionsOpen;
  const options = (
    [
      !isCommitment && { key: "goal", icon: <IconTargetArrow size={22} strokeWidth={1.9} />, title: "Goal", subtitle: "What this is for", chips: p.rows.goal },
      { key: "category", icon: <IconTag size={22} strokeWidth={1.9} />, title: "Category", subtitle: "Color, icon and extra fields", chips: p.rows.category },
      !isCommitment && p.rows.details && { key: "details", icon: <IconListDetails size={22} strokeWidth={1.9} />, title: "Details", subtitle: "Fill in this category's fields", chips: p.rows.details },
      !isCommitment && { key: "steps", page: "subtasks", icon: <IconListCheck size={22} strokeWidth={1.9} />, title: p.stepsTitle, subtitle: "Break it into smaller steps", chips: p.rows.subtasks },
      { key: "more", icon: <IconBell size={22} strokeWidth={1.9} />, title: isCommitment ? "Note and reminder" : "Note, reminder and streak", subtitle: isCommitment ? "Context, and a nudge before it starts" : "Context, a nudge, and days in a row", chips: p.rows.more },
    ] as (false | null | { key: Exclude<SheetOption, "hold">; page?: SubPage; icon: ReactNode; title: string; subtitle: string; chips: Chip[] })[]
  ).filter((o) => !!o);
  const holdShown = open || p.shown.has("hold");
  const canExpand = !p.shown.has("hold") || options.some((o) => !p.shown.has(o.key));
  const rows = options
    .filter((o) => open || p.shown.has(o.key))
    .map((o) => {
      const page = (o.page ?? o.key) as SubPage;
      return <RowCard key={o.key} ref={bind(page)} icon={o.icon} title={o.title} subtitle={o.subtitle} chips={o.chips} onClick={() => p.onOpen(page)} />;
    });

  return (
      <SheetPage
        title={p.mode === "create" ? "New task" : "Edit task"}
        leading="close"
        onLeading={p.onClose}
        presentation={p.presentation}
        footer={
          <>
            {p.saveHint && (
              <button
                type="button"
                onClick={p.onFocusMissing}
                aria-live="polite"
                className="min-h-[24px] w-full text-center text-[14px] font-medium text-neutral-600 underline-offset-2 hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-200"
              >
                {p.saveHint}
              </button>
            )}
            <div className="flex items-center gap-2">
              {/* aria-disabled, not disabled: a tap on the unready button takes you to what's missing. */}
              <Button
                size="lg"
                className={`min-w-0 flex-1 ${p.canSave ? "" : "!cursor-not-allowed opacity-40"}`}
                aria-disabled={!p.canSave}
                onClick={p.canSave ? p.onSave : p.onFocusMissing}
              >
                <span className="truncate">{p.saveLabel}</span>
              </Button>
              {p.onAddTimes && (
                <Button ref={bind("addTimes")} variant="secondary" size="lg" onClick={p.onAddTimes} aria-label="Add days or times" className="w-12 shrink-0 !px-0">
                  <IconCopyPlus size={20} strokeWidth={2} />
                </Button>
              )}
              {p.onDelete && (
                <Button variant="destructiveSecondary" size="lg" onClick={p.onDelete} aria-label="Delete task" className="w-12 shrink-0 !px-0">
                  <IconTrash size={20} strokeWidth={2} />
                </Button>
              )}
            </div>
          </>
        }
      >
        {p.scope && (
          <div>
            <SegmentedControl ariaLabel="Apply changes to" options={SCOPE_OPTIONS} value={p.scope.value} onChange={p.scope.onChange} />
            {p.scope.note}
          </div>
        )}

        <div>
          <label htmlFor="task-title" className="sr-only">Task name</label>
          <Input
            id="task-title"
            ref={p.titleRef}
            value={p.title}
            onChange={(e) => p.onTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              p.onTitleEnter();
            }}
            placeholder="What are you working on?"
            autoComplete="off"
            enterKeyHint="done"
            spellCheck
            aria-required="true"
            aria-invalid={p.title.length > 0 && p.title.trim().length === 0}
            className="!h-12"
          />
          {p.titleExtras}
        </div>

        {inOccurrence ? (
          p.occurrenceFields
        ) : (
          <>
            {p.when}
            {(rows.length > 0 || holdShown) && (
              <div className="space-y-2.5">
                {rows}
                {holdShown && (
                  <div className="flex min-h-[56px] items-center justify-between gap-3 px-1">
                    <div className="min-w-0">
                      <p className="text-[16px] font-semibold text-neutral-900 dark:text-white">Just hold this time</p>
                      <p className="text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">Keeps it free, like a commute. Never checked off or counted.</p>
                    </div>
                    <Toggle on={isCommitment} onChange={(on) => p.onTypeChange(on ? "commitment" : "task")} label="Just hold this time" />
                  </div>
                )}
              </div>
            )}
            {canExpand && (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => p.onOptionsOpen(!open)}
                className="-mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-1 text-[14px] font-semibold text-neutral-700 outline-none hover:text-neutral-950 focus-visible:ring-2 focus-visible:ring-[#008236] dark:text-neutral-300 dark:hover:text-white dark:focus-visible:ring-[#2FD46E]"
              >
                {open ? "Fewer options" : "More options"}
                <IconChevronDown size={18} strokeWidth={2} aria-hidden="true" className={`transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
              </button>
            )}
          </>
        )}

        {p.hints}
      </SheetPage>
  );
}
