"use client";

import { useMemo, useState } from "react";
import { IconAlertTriangle, IconCheck } from "@tabler/icons-react";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Input from "@/components/ui/Input";
import TimeInput from "@/components/ui/TimeInput";
import { haptic } from "@/lib/haptics";
import type { AIActionResult } from "@/lib/ai";
import type { Plan, Schedule } from "@/lib/useScheduleDB";
import { describeAction, canConfirm, actionNoun, unreadFigureError, withFigure, type ReviewField } from "@/lib/ai/checklist";
import { describeBreaches, type CreationCounts } from "@/lib/ai/limits";
import type { TaskCandidate } from "@/lib/ai/targets";
import { PLAN_END_HINT, planEndDateError } from "@/lib/planDates";
import { listedPlans } from "@/lib/goalTarget";
import { DAYS, DAY_LABELS, type DayKey } from "@/lib/scheduleConstants";
import DateInput from "@/components/ui/DateInput";
import { FieldError } from "@/components/ui/FormChips";
import Button from "@/components/ui/Button";

/**
 * The last thing between an AI response and the schedule.
 *
 * Every write used to apply the moment it was parsed, so a confidently wrong
 * answer became a silent edit. This shows what is about to happen — where it
 * lands, what it will create, what is missing — and does not let it through
 * until the target resolves and the required fields are filled.
 *
 * The target is a picker rather than a label on purpose: it is the control that
 * catches the model naming the wrong plan, which is the failure the rest of this
 * work exists to prevent.
 */
export default function AIReviewSheet({
  open,
  action,
  schedule,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  action: AIActionResult | null;
  schedule: Schedule;
  onCancel: () => void;
  /** Receives the action with any target correction applied. */
  onConfirm: (action: AIActionResult) => void;
}) {
  const [targetOverride, setTargetOverride] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  // Answers to the missing-field editors below, keyed by ReviewField.key.
  // Only ever set for a field that started out null (see the render block),
  // so folding these in is always a pure fill-in, never an overwrite of
  // something the model actually said.
  const [fieldOverrides, setFieldOverrides] = useState<Record<string, string | string[]>>({});

  // Re-describe with the overrides folded in, so answering a question clears
  // its blocker immediately rather than only at confirm time.
  const effective = useMemo<AIActionResult | null>(() => {
    if (!action) return null;
    let next = action;
    if (targetOverride) {
      switch (next.type) {
        case "add_task":
        case "add_tracker":
        case "suggest_milestones":
          next = { ...next, payload: { ...next.payload, planTitle: targetOverride } } as AIActionResult;
          break;
        case "add_subtasks":
          next = { ...next, payload: { ...next.payload, taskTitle: targetOverride } };
          break;
      }
    }
    if (Object.keys(fieldOverrides).length === 0) return next;
    const str = (key: string) => fieldOverrides[key] as string | undefined;
    const arr = (key: string) => fieldOverrides[key] as string[] | undefined;
    switch (next.type) {
      case "add_task": {
        const stillUnspecified = (next.payload._unspecified ?? []).filter((k) => !(k in fieldOverrides));
        next = {
          ...next,
          payload: {
            ...next.payload,
            day: (str("day") as DayKey) ?? next.payload.day,
            startTime: str("startTime") ?? next.payload.startTime,
            endTime: str("endTime") ?? next.payload.endTime,
            _unspecified: stillUnspecified.length > 0 ? (stillUnspecified as ("day" | "startTime" | "endTime")[]) : undefined,
          },
        };
        break;
      }
      case "create_ritual": {
        const stillUnspecified = (next.payload._unspecified ?? []).filter((k) => !(k in fieldOverrides));
        next = {
          ...next,
          payload: {
            ...next.payload,
            time: str("time") ?? next.payload.time,
            repeatDays: (arr("repeatDays") as DayKey[]) ?? next.payload.repeatDays,
            _unspecified: stillUnspecified.length > 0 ? (stillUnspecified as ("time" | "repeatDays")[]) : undefined,
          },
        };
        break;
      }
      case "create_plan": {
        next = {
          ...next,
          payload: {
            ...next.payload,
            title: str("title") ?? next.payload.title,
            startDate: str("startDate") ?? next.payload.startDate,
            endDate: str("endDate") ?? next.payload.endDate,
          },
        };
        break;
      }
      default:
        break;
    }
    for (const key of ["goalValue", "target"] as const) {
      const typed = str(key);
      if (typed !== undefined) next = withFigure(next, key, typed);
    }
    return next;
  }, [action, targetOverride, fieldOverrides]);

  const review = useMemo(
    () => (effective ? describeAction(effective, schedule) : null),
    [effective, schedule],
  );

  if (!action || !effective || !review) return null;

  const ready = canConfirm(review, acknowledged);
  const capNote = describeBreaches(review.limits.softBreaches);

  // Said on its own field below, so the list at the end leaves it out.
  const endDateError =
    effective.type === "create_plan" ? planEndDateError(effective.payload.startDate, effective.payload.endDate) : null;
  const saidOnField = new Set([endDateError, ...review.fields.map((f) => (f.unread ? unreadFigureError(f.unread) : null))]);
  const blockers = review.blockers.filter((b) => !saidOnField.has(b));

  // Candidates to choose between when the target didn't resolve on its own.
  const candidates: Array<{ key: string; label: string }> =
    review.target.kind === "plan" && review.target.match.status !== "resolved"
      ? planCandidates(review.target.match, listedPlans(schedule.plans))
      : review.target.kind === "task" && review.target.match.status !== "resolved"
      ? taskCandidateOptions(review.target.match)
      : [];

  function close() {
    setTargetOverride(null);
    setAcknowledged(false);
    setFieldOverrides({});
    onCancel();
  }

  return (
    <BottomSheet open={open} onClose={close} maxHeight="86vh">
      <div className="flex flex-col gap-4 px-5 pb-6 pt-2">
        <SheetHeader eyebrow={`Review ${actionNoun(effective)}`} title={review.summary} onClose={close} />

        {/* What it will create — the size of the change, before it happens. */}
        <div className="flex flex-wrap gap-1.5">
          {countChips(review.limits.counts).map((chip) => (
            <span
              key={chip}
              className="rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-[11px] font-semibold text-neutral-600 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-neutral-300"
            >
              {chip}
            </span>
          ))}
        </div>

        {/* Where it lands. A picker, not a label — this is the control that
            catches a wrong plan before it is written. */}
        {review.target.kind !== "none" && (
          <div className="flex flex-col gap-2 rounded-2xl border border-neutral-200 px-4 py-3 dark:border-white/[0.08]">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
              {review.target.kind === "plan" ? "Plan" : "Task"}
            </span>
            {review.target.match.status === "resolved" ? (
              <p className="text-[14px] font-bold text-neutral-900 dark:text-white">
                {review.target.kind === "plan"
                  ? (review.target.match.value as Plan).title
                  : (review.target.match.value as TaskCandidate).title}
              </p>
            ) : (
              <>
                <p className="text-[12px] font-medium text-amber-700 dark:text-amber-400">
                  {review.target.problem}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {candidates.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => { haptic("light"); setTargetOverride(c.label); }}
                      className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-50 dark:border-white/[0.1] dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-white/[0.04]"
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Required first, then optional — each optional one is fine to leave.
            A required field the model genuinely left blank gets an inline
            editor instead of just a red "missing" label — this is the ask
            this sheet exists to add: fill it in here rather than the action
            silently keeping whatever lib/ai.ts's parser backfilled. */}
        <div className="flex flex-col gap-1.5">
          {review.fields.map((f) => {
            // A figure written in a way that could mean two numbers: show it and let them put it right.
            if (f.kind === "number" && (f.unread || f.key in fieldOverrides)) {
              return (
                <div
                  key={f.key}
                  className={`rounded-xl border px-3 py-2.5 ${
                    f.unread
                      ? "border-rose-200 bg-rose-50/50 dark:border-rose-500/20 dark:bg-rose-500/[0.06]"
                      : "border-neutral-100 dark:border-white/[0.05]"
                  }`}
                >
                  <Input
                    label={f.label}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Optional"
                    value={(fieldOverrides[f.key] as string | undefined) ?? f.unread ?? ""}
                    onChange={(e) => { const typed = e.target.value; setFieldOverrides((o) => ({ ...o, [f.key]: typed })); }}
                    error={f.unread ? unreadFigureError(f.unread) : null}
                  />
                </div>
              );
            }
            // Stays an editor once answered, so a wrong answer can be put right.
            if (f.required && f.kind && (f.value === null || f.key in fieldOverrides)) {
              const isEndDate = effective.type === "create_plan" && f.key === "endDate";
              const error = isEndDate ? endDateError : null;
              return (
                <div
                  key={f.key}
                  className={`flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 ${
                    f.value === null
                      ? "border-rose-200 bg-rose-50/50 dark:border-rose-500/20 dark:bg-rose-500/[0.06]"
                      : "border-neutral-100 dark:border-white/[0.05]"
                  }`}
                >
                  <span className={`text-[11px] font-semibold ${f.value === null ? "text-rose-600 dark:text-rose-400" : "text-neutral-500 dark:text-neutral-400"}`}>
                    {f.label}{f.value === null ? " — needs an answer" : ""}
                  </span>
                  <FieldEditor
                    field={f}
                    value={fieldOverrides[f.key]}
                    onChange={(v) => setFieldOverrides((o) => ({ ...o, [f.key]: v }))}
                    invalid={!!error}
                    describedBy={isEndDate ? `${error ? "ai-review-end-error " : ""}ai-review-end-hint` : undefined}
                  />
                  {error && <FieldError id="ai-review-end-error">{error}</FieldError>}
                  {isEndDate && (
                    <p id="ai-review-end-hint" className="text-[13px] leading-snug text-neutral-600 dark:text-neutral-300">{PLAN_END_HINT}</p>
                  )}
                </div>
              );
            }
            return (
              <div
                key={f.key}
                className="flex items-center gap-2 rounded-xl border border-neutral-100 px-3 py-2 dark:border-white/[0.05]"
              >
                <span className="w-24 shrink-0 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                  {f.label}
                </span>
                {f.value !== null ? (
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
                    {f.value}
                  </span>
                ) : (
                  <span
                    className={`min-w-0 flex-1 text-[12px] font-semibold ${
                      f.required ? "text-rose-600 dark:text-rose-400" : "text-neutral-500 dark:text-neutral-400"
                    }`}
                  >
                    {f.required ? "Required — missing" : "Not set · optional"}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* A large change is allowed, but not silently. */}
        {capNote && (
          <button
            type="button"
            onClick={() => { haptic("light"); setAcknowledged((a) => !a); }}
            className={`flex items-start gap-2 rounded-2xl border px-4 py-3 text-left transition-colors ${
              acknowledged
                ? "border-emerald-500/40 bg-emerald-500/[0.08]"
                : "border-amber-400/40 bg-amber-400/[0.08]"
            }`}
          >
            <span className="mt-0.5 shrink-0">
              {acknowledged ? (
                <IconCheck size={15} strokeWidth={2.6} className="text-emerald-600 dark:text-emerald-400" />
              ) : (
                <IconAlertTriangle size={15} strokeWidth={2.4} className="text-amber-600 dark:text-amber-400" />
              )}
            </span>
            <span className="text-[12px] font-semibold text-neutral-700 dark:text-neutral-200">
              {capNote} {acknowledged ? "Confirmed." : "Tap to confirm."}
            </span>
          </button>
        )}

        {blockers.length > 0 && (
          <ul role="alert" className="flex flex-col gap-1">
            {blockers.map((b) => (
              <li key={b} className="text-[12px] font-medium text-rose-600 dark:text-rose-400">
                {b}
              </li>
            ))}
          </ul>
        )}

        <div className="flex gap-2">
          <Button variant="secondary" size="md" onClick={close} className="flex-1">
            Cancel
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!ready}
            onClick={() => { haptic("medium"); onConfirm(effective); close(); }}
            className="flex-[2]"
          >
            {ready ? "Add to my plan" : "Fix the above first"}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}

function countChips(counts: CreationCounts): string[] {
  const order: Array<[keyof CreationCounts, string]> = [
    ["plans", "plan"], ["tasks", "task"], ["milestones", "milestone"],
    ["subtasks", "step"], ["trackers", "tracker"], ["rituals", "routine"],
  ];
  const out: string[] = [];
  for (const [key, noun] of order) {
    const n = counts[key] ?? 0;
    if (n > 0) out.push(`${n} ${noun}${n === 1 ? "" : "s"}`);
  }
  return out.length > 0 ? out : ["No new items"];
}

function planCandidates(
  match: { status: string; candidates?: Plan[] },
  allPlans: Plan[],
): Array<{ key: string; label: string }> {
  // Ambiguous offers the tied names; anything else offers every plan, since the
  // user has to pick from scratch.
  const list = match.status === "ambiguous" && match.candidates ? match.candidates : allPlans;
  return list.map((p) => ({ key: p.id, label: p.title }));
}

function taskCandidateOptions(
  match: { status: string; candidates?: TaskCandidate[] },
): Array<{ key: string; label: string }> {
  return (match.candidates ?? []).map((t) => ({ key: t.id, label: t.title }));
}

function pillClass(active: boolean): string {
  return `rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
    active
      ? "border-neutral-900 bg-neutral-900 text-white dark:border-white dark:bg-white dark:text-neutral-900"
      : "border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300 dark:border-white/10 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:border-white/20"
  }`;
}

/**
 * The inline editor for one missing required field, chosen by `field.kind`
 * (set alongside the field's declaration in lib/ai/checklist.ts). Radio-like
 * single-select for an enumerable choice (day/enum), checkbox-like
 * multi-select for days, and the app's own existing time/text controls for
 * everything else — no new form primitives, all reused.
 */
function FieldEditor({
  field,
  value,
  onChange,
  invalid,
  describedBy,
}: {
  field: ReviewField;
  value: string | string[] | undefined;
  onChange: (value: string | string[]) => void;
  /** Dates only: whether the value stops the save, and the ids of what says so. */
  invalid?: boolean;
  describedBy?: string;
}) {
  switch (field.kind) {
    case "text":
      return (
        <Input
          value={(value as string) ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.label}
        />
      );
    case "date":
      return (
        <DateInput
          value={(value as string) ?? ""}
          onChange={(v) => onChange(v)}
          ariaLabel={field.label}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
      );
    case "time":
      return <TimeInput value={(value as string) ?? ""} onChange={onChange} ariaLabel={field.label} />;
    case "day":
      return (
        <div className="flex flex-wrap gap-1.5">
          {DAYS.map((d) => (
            <button key={d} type="button" onClick={() => onChange(d)} className={pillClass(value === d)}>
              {DAY_LABELS[d]}
            </button>
          ))}
        </div>
      );
    case "days": {
      const selected = (value as string[] | undefined) ?? [];
      const allSelected = selected.length === DAYS.length;
      return (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onChange(allSelected ? [] : [...DAYS])}
            className={pillClass(allSelected)}
          >
            All days
          </button>
          {DAYS.map((d) => {
            const active = selected.includes(d);
            return (
              <button
                key={d}
                type="button"
                onClick={() => onChange(active ? selected.filter((x) => x !== d) : [...selected, d])}
                className={pillClass(active)}
              >
                {DAY_LABELS[d]}
              </button>
            );
          })}
        </div>
      );
    }
    case "enum":
      return (
        <div className="flex flex-wrap gap-1.5">
          {(field.enumOptions ?? []).map((opt) => (
            <button key={opt} type="button" onClick={() => onChange(opt)} className={pillClass(value === opt)}>
              {opt}
            </button>
          ))}
        </div>
      );
    default:
      return null;
  }
}
