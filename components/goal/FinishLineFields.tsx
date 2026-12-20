"use client";

import type { Schedule } from "@/lib/useScheduleDB";
import {
  DIRECTION_OPTIONS,
  FINISH_KINDS,
  chooseFinishKind,
  editFinishDraft,
  finishTrackerOptions,
  pickFinishTracker,
  type FinishDraft,
  type FinishErrors,
} from "@/lib/goalForm";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import SegmentedControl from "@/components/ui/SegmentedControl";
import { ChipRow, ChoiceChip } from "@/components/ui/FormChips";
import { typography } from "@/components/ui/Typography";

/** The goal form's finish line. Nothing here is saved until the form is (lib/goalForm.ts). */
export default function FinishLineFields({
  schedule,
  goalId,
  draft,
  onChange,
  errors,
}: {
  schedule: Schedule;
  /** Null for a goal that isn't saved yet. */
  goalId: string | null;
  draft: FinishDraft;
  onChange: (draft: FinishDraft) => void;
  errors: FinishErrors;
}) {
  const trackers = finishTrackerOptions(schedule, goalId);
  const unit = draft.trackerId
    ? schedule.progressTrackers.find((t) => t.id === draft.trackerId)?.unit ?? ""
    : draft.unit.trim();
  const inUnit = unit ? ` (${unit})` : "";

  return (
    <section aria-label="Finish line" className="space-y-5">
      <div>
        <p className={`mb-2 ${typography.eyebrow}`}>Finish line</p>
        <SegmentedControl
          ariaLabel="Finish line"
          options={FINISH_KINDS}
          value={draft.kind}
          onChange={(kind) => onChange(chooseFinishKind(schedule, goalId, draft, kind))}
        />
        {draft.kind === "" && (
          <p className="mt-2 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
            No finish line yet. Pick how you&apos;ll know this goal is done.
          </p>
        )}
        {draft.kind === "done" && (
          <p className="mt-2 text-[13px] leading-snug text-neutral-500 dark:text-neutral-400">
            No number to reach. You mark the goal complete yourself.
          </p>
        )}
      </div>

      {draft.kind === "metric" && (
        <>
          {trackers.length > 0 && (
            <ChipRow label="Measured by" ariaLabel="Measured by">
              {trackers.map((t) => (
                <ChoiceChip
                  key={t.id}
                  active={draft.trackerId === t.id}
                  label={t.label}
                  detail={t.detail && ` · ${t.detail}`}
                  onClick={() => onChange(pickFinishTracker(schedule, draft, t.id))}
                />
              ))}
              <ChoiceChip
                active={draft.trackerId === ""}
                label="New tracker"
                onClick={() => draft.trackerId !== "" && onChange(pickFinishTracker(schedule, draft, ""))}
              />
            </ChipRow>
          )}
          {draft.trackerId === "" && (
            <>
              <Input
                label="Tracker"
                value={draft.title}
                onChange={(e) => onChange(editFinishDraft(draft, { title: e.target.value }))}
                placeholder="e.g. Weight"
                error={errors.title}
              />
              <div className="grid grid-cols-2 items-start gap-3">
                <Input
                  label="Unit (optional)"
                  value={draft.unit}
                  onChange={(e) => onChange(editFinishDraft(draft, { unit: e.target.value }))}
                  placeholder="e.g. kg"
                />
                <Input
                  label="Start (optional)"
                  inputMode="decimal"
                  autoComplete="off"
                  value={draft.starting}
                  onChange={(e) => onChange(editFinishDraft(draft, { starting: e.target.value }))}
                  placeholder="e.g. 82"
                  error={errors.starting}
                />
              </div>
            </>
          )}
          <Input
            label={`Number to reach${inUnit}`}
            inputMode="decimal"
            autoComplete="off"
            value={draft.figure}
            onChange={(e) => onChange(editFinishDraft(draft, { figure: e.target.value }))}
            placeholder="e.g. 75"
            error={errors.figure}
          />
          <div>
            <p className={`mb-2 ${typography.eyebrow}`}>Direction</p>
            <SegmentedControl
              ariaLabel="Direction"
              options={DIRECTION_OPTIONS}
              value={draft.direction}
              onChange={(direction) => onChange(editFinishDraft(draft, { direction }))}
            />
          </div>
        </>
      )}

      {draft.kind !== "" && (
        <Button variant="ghost" size="md" onClick={() => onChange({ ...draft, kind: "" })}>
          Clear finish line
        </Button>
      )}
    </section>
  );
}
