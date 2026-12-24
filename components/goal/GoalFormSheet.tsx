"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Goal, Schedule } from "@/lib/useScheduleDB";
import { checkFinishDraft, finishFigures, openGoalForm, saveGoal } from "@/lib/goalForm";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import Input, { FORM_LABEL } from "@/components/ui/Input";
import { STICKY_SHEET_FOOTER } from "@/components/ui/FormChips";
import BuilderHints from "@/components/intelligence/BuilderHints";
import { reviewGoalDraft } from "@/lib/intelligence/builderChecks";
import DateInput from "@/components/ui/DateInput";
import { focusFirstInvalid } from "@/components/ui/focusInvalid";
import { uid } from "@/lib/id";
import { setPlanGoal } from "@/lib/planMutations";
import FinishLineFields from "./FinishLineFields";

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

export const GOAL_TITLE_MAX = 60;

interface GoalFormSheetProps {
  open: boolean;
  onClose: () => void;
  schedule: Schedule;
  setSchedule: SetScheduleFn;
  /** Present = edit this Goal. Absent/null = create a new one. */
  goal?: Goal | null;
  /** A new goal's id, once it is saved. */
  onCreated?: (goalId: string) => void;
  /** The plan a new goal is being made for. It joins the goal on save. */
  forPlanId?: string | null;
  /** Offered on a new goal: make a plan that serves none. */
  onPlanOnly?: () => void;
}

/**
 * Single shared create/edit form — a Goal's fields (title, description,
 * dates, finish line) are simple enough that, unlike Plans, one form covers
 * both modes.
 */
export default function GoalFormSheet({ open, onClose, schedule, setSchedule, goal, onCreated, forPlanId, onPlanOnly }: GoalFormSheetProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [targetDate, setTargetDate] = useState("");
  // What the sheet opened with: the save writes only what differs from it.
  const [opened, setOpened] = useState(() => openGoalForm(schedule, goal ?? null));
  const [finish, setFinish] = useState(opened.finish);
  const [saveTried, setSaveTried] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const form = openGoalForm(schedule, goal ?? null);
    setOpened(form);
    setTitle(form.title);
    setDescription(form.description);
    setStartDate(form.startDate);
    setTargetDate(form.targetDate);
    setFinish(form.finish);
    setSaveTried(false);
    // Filled in once per opening: a sync while it is open must not undo typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, goal]);

  const hasFinishLine = finish.kind !== "";
  // Advisory only — a vague, undated or unsafe goal still saves.
  const hints = useMemo(
    () => reviewGoalDraft({ title, description, startDate, targetDate, hasFinishLine, figures: finishFigures(schedule, finish) }),
    [title, description, startDate, targetDate, hasFinishLine, schedule, finish],
  );

  function handleSubmit() {
    if (!title.trim()) return;
    if (Object.keys(checkFinishDraft(finish).errors).length > 0) {
      setSaveTried(true);
      focusFirstInvalid(formRef.current);
      return;
    }
    const newId = goal ? undefined : uid();
    setSchedule((prev) => {
      const saved = saveGoal(prev, goal?.id ?? null, opened, { title, description, startDate, targetDate, finish }, newId);
      return newId && forPlanId ? setPlanGoal(saved, forPlanId, newId) : saved;
    });
    onClose();
    if (newId) onCreated?.(newId);
  }

  return (
    <BottomSheet open={open} onClose={onClose} className="scroll-pb-24">
      <div ref={formRef} className="space-y-7 px-5 pt-5">
        <SheetHeader eyebrow={goal ? "Edit" : "New"} title={goal ? "Edit goal" : "Create goal"} onClose={onClose} />

        {!goal && (
          <div className="-mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="max-w-[46ch] text-[14px] leading-snug text-neutral-600 dark:text-neutral-400">
              {forPlanId ? "Say what this plan is for. It joins the goal when you save." : "Say what you want. You add the plans and routines for it next."}
            </p>
            {onPlanOnly && !forPlanId && (
              <Button variant="ghost" size="md" onClick={onPlanOnly} className="-ml-3.5">
                Add a plan without a goal
              </Button>
            )}
          </div>
        )}

        <div className="space-y-5">
          <div>
            <Input
              label="Goal"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Get a senior UX design job"
              autoFocus
              maxLength={GOAL_TITLE_MAX}
              onKeyDown={(e) => { if (e.key === "Enter" && title.trim()) handleSubmit(); }}
            />
            <p className="mt-1 text-right text-[12px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
              {title.length}/{GOAL_TITLE_MAX}
            </p>
          </div>
          <Input
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Why it matters, in a line"
          />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-start`} className={FORM_LABEL}>Start date</label>
              <DateInput id={`${id}-start`} ariaLabel="Start date" value={startDate} onChange={(v) => setStartDate(v)} />
            </div>
            <div>
              <label htmlFor={`${id}-target`} className={FORM_LABEL}>Target date</label>
              <DateInput id={`${id}-target`} ariaLabel="Target date" value={targetDate} onChange={(v) => setTargetDate(v)} />
            </div>
          </div>
        </div>

        <FinishLineFields
          schedule={schedule}
          goalId={goal?.id ?? null}
          draft={finish}
          onChange={setFinish}
          errors={saveTried ? checkFinishDraft(finish).errors : {}}
        />

        <BuilderHints hints={hints} />

        <div className={STICKY_SHEET_FOOTER}>
          <Button fullWidth onClick={handleSubmit} disabled={!title.trim()}>
            {goal ? "Save changes" : "Create goal"}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
