"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { IconCalendarEvent, IconClipboardList, IconCopyPlus, IconDots, IconListCheck, IconListDetails, IconTrash } from "@tabler/icons-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import SegmentedControl from "@/components/ui/SegmentedControl";
import type { TaskTypeValue } from "@/lib/useScheduleDB";
import type { Chip } from "@/lib/taskDraft";
import RowCard from "./RowCard";
import { SheetPage } from "./SheetPager";

export type SubPage = "plan" | "schedule" | "details" | "subtasks" | "more";

const TYPE_OPTIONS = [
  { value: "task", label: "Task" },
  { value: "session", label: "Session" },
  { value: "commitment", label: "Commitment" },
] as const satisfies readonly { value: TaskTypeValue; label: string }[];

const TYPE_LINE: Record<TaskTypeValue, string> = {
  task: "Something to get done. Check it off when it is.",
  session: "Time you'll spend on something, step by step.",
  commitment: "Time that's taken. Blocks the calendar, never tracked.",
};

const SCOPE_OPTIONS = [
  { value: "all", label: "All days" },
  { value: "occurrence", label: "This day only" },
] as const satisfies readonly { value: "all" | "occurrence"; label: string }[];

export interface MainPageRows {
  plan: Chip[];
  schedule: Chip[];
  scheduleSet: boolean;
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
  rows: MainPageRows;
  onOpen: (page: SubPage) => void;
  /** The page just popped back from: its row (or button) gets focus again. */
  returnFocusTo?: SubPage | "addTimes" | null;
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

/** The sheet's first page: type, name, and one row per part of the task. */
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
                className="min-h-[24px] w-full text-center text-[12px] font-medium text-neutral-600 underline-offset-2 hover:text-neutral-900 hover:underline dark:text-neutral-400 dark:hover:text-neutral-200"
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

        {!inOccurrence && (
          <div>
            <SegmentedControl ariaLabel="Task type" options={TYPE_OPTIONS} value={p.taskType} onChange={p.onTypeChange} />
            <p className="mt-2.5 text-[14px] leading-snug text-neutral-700 dark:text-neutral-300">{TYPE_LINE[p.taskType]}</p>
          </div>
        )}

        <div>
          <label htmlFor="task-title" className="mb-2 block text-[15px] font-semibold text-neutral-900 dark:text-white">
            Task name<span aria-hidden="true">*</span>
          </label>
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

        <hr className="border-neutral-200 dark:border-white/[0.08]" />

        {inOccurrence ? (
          p.occurrenceFields
        ) : (
          <div className="space-y-3">
            {/* A commitment has no plan: its row is the category alone. */}
            <RowCard
              ref={bind("plan")}
              icon={<IconClipboardList size={22} strokeWidth={1.9} />}
              title={isCommitment ? "Category" : "Plan & category"}
              subtitle={isCommitment ? "Organise this block" : "Link to a plan and organise"}
              chips={p.rows.plan}
              onClick={() => p.onOpen("plan")}
            />
            <RowCard
              ref={bind("schedule")}
              icon={<IconCalendarEvent size={22} strokeWidth={1.9} />}
              title={p.rows.scheduleSet ? "Schedule" : "Day allocation"}
              subtitle="When should this happen"
              chips={p.rows.scheduleSet ? p.rows.schedule : []}
              onClick={() => p.onOpen("schedule")}
            />
            {!isCommitment && p.rows.details && (
              <RowCard
                ref={bind("details")}
                icon={<IconListDetails size={22} strokeWidth={1.9} />}
                title="Details"
                subtitle="Fill in this category's fields"
                chips={p.rows.details}
                onClick={() => p.onOpen("details")}
              />
            )}
            {!isCommitment && (
              <RowCard
                ref={bind("subtasks")}
                icon={<IconListCheck size={22} strokeWidth={1.9} />}
                title={p.taskType === "session" ? "Steps" : "Subtasks"}
                subtitle={p.taskType === "session" ? "The steps of this session" : "Break it into smaller steps"}
                chips={p.rows.subtasks}
                onClick={() => p.onOpen("subtasks")}
              />
            )}
            <RowCard
              ref={bind("more")}
              icon={<IconDots size={22} strokeWidth={1.9} />}
              title="More"
              subtitle="Note, reminder and more"
              chips={p.rows.more}
              onClick={() => p.onOpen("more")}
            />
          </div>
        )}

        {p.hints}
      </SheetPage>
  );
}
