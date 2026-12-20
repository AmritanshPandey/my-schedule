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
import FinishLineFields from "./FinishLineFields";
import GoalWork from "./GoalWork";

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

export const GOAL_TITLE_MAX = 60;

interface GoalFormSheetProps {
  open: boolean;
  onClose: () => void;
  schedule: Schedule;
  setSchedule: SetScheduleFn;
  /** Present = edit this Goal. Absent/null = create a new one. */
  goal?: Goal | null;
}

/**
 * Single shared create/edit form — a Goal's fields (title, description,
 * dates, finish line) are simple enough that, unlike Plans, one form covers
 * both modes.
 */
export default function GoalFormSheet({ open, onClose, schedule, setSchedule, goal }: GoalFormSheetProps) {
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
    setSchedule((prev) =>
      saveGoal(prev, goal?.id ?? null, opened, { title, description, startDate, targetDate, finish }),
    );
    onClose();
  }

  return (
    <BottomSheet open={open} onClose={onClose} className="scroll-pb-24">
      <div ref={formRef} className="space-y-7 px-5 pt-5">
        <SheetHeader eyebrow={goal ? "Edit" : "New"} title={goal ? "Edit goal" : "Create goal"} onClose={onClose} />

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
            <p className="mt-1 text-right text-[11px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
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

        {goal && <GoalWork schedule={schedule} goalId={goal.id} />}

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
