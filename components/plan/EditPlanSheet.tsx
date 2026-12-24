"use client";

import { IconChevronDown } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import type { Plan, Schedule } from "@/lib/useScheduleDB";
import { type AccentColor } from "@/lib/colorSystem";
import { SECTION_ICONS } from "@/components/SectionIcons";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import Input, { FORM_LABEL } from "@/components/ui/Input";
import { STICKY_SHEET_FOOTER } from "@/components/ui/FormChips";
import { followSaved } from "@/lib/formDraft";
import { planEndDateError } from "@/lib/planDates";
import { planGoalChangeNote, updatePlan } from "@/lib/planMutations";
import { typography } from "@/components/ui/Typography";
import {
  PLAN_TITLE_MAX,
  PlanDateFields,
  iconPickerClass,
} from "./planFormShared";
import { focusFirstInvalid } from "@/components/ui/focusInvalid";

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

interface EditPlanSheetProps {
  planId: string | null;
  plan: Plan | null;
  setSchedule: SetScheduleFn;
  onClose: () => void;
  /** Its goals are the ones this Plan can link to; none hides the picker. */
  schedule: Schedule;
}

function planToDraft(plan: Plan) {
  return {
    title: plan.title,
    description: plan.description ?? "",
    startDate: plan.startDate ?? "",
    endDate: plan.endDate ?? "",
    icon: plan.emoji,
    color: plan.color,
    goalId: plan.goalId ?? "",
  };
}

export default function EditPlanSheet({ planId, plan, setSchedule, onClose, schedule }: EditPlanSheetProps) {
  const [draft, setDraft] = useState({
    title: "",
    description: "",
    startDate: "",
    endDate: "",
    icon: "brain",
    color: "cyan" as AccentColor,
    goalId: "",
  });

  const { goals } = schedule;
  const [saveTried, setSaveTried] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const dateError = planEndDateError(draft.startDate, draft.endDate);
  const goalNote = planId ? planGoalChangeNote(schedule, planId, draft.goalId) : null;

  // Fill the form when it opens on a plan. If that plan is replaced while the
  // form is open, only the fields the user left alone follow it.
  const filled = useRef<{ planId: string; draft: ReturnType<typeof planToDraft> } | null>(null);
  useEffect(() => {
    if (!planId) filled.current = null;
    if (!planId || !plan) return;
    const before = filled.current;
    const saved = planToDraft(plan);
    filled.current = { planId, draft: saved };
    if (before?.planId === planId) {
      setDraft((typed) => followSaved(typed, before.draft, saved));
    } else {
      setSaveTried(false);
      setDraft(saved);
    }
  }, [planId, plan]);

  function handleSave() {
    if (!planId || !draft.title.trim()) return;
    if (dateError) {
      setSaveTried(true);
      focusFirstInvalid(formRef.current);
      return;
    }
    setSchedule((prev) => updatePlan(prev, planId, draft));
    onClose();
  }

  return (
    <BottomSheet open={!!planId} onClose={onClose} maxHeight="80vh" className="scroll-pb-24">
      <div ref={formRef} className="space-y-7 px-5 pt-5">
        <SheetHeader eyebrow="Edit" title="Plan details" onClose={onClose} />
        <div className="space-y-5">
          <div>
            <Input
              label="Title"
              value={draft.title}
              onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
              placeholder="Plan title"
              autoFocus
              maxLength={PLAN_TITLE_MAX}
            />
            <p className="mt-1 text-right text-[12px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
              {draft.title.length}/{PLAN_TITLE_MAX}
            </p>
          </div>
          <Input
            label="Description (optional)"
            value={draft.description}
            onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
            placeholder="What it's for, in a line"
          />
          <PlanDateFields
            startDate={draft.startDate}
            endDate={draft.endDate}
            onChange={(startDate, endDate) => setDraft((d) => ({ ...d, startDate, endDate }))}
            error={saveTried ? dateError : null}
          />

          {goals.length > 0 && (
            <div>
              <label htmlFor="edit-plan-goal" className={FORM_LABEL}>
                Goal <span className="normal-case font-normal text-neutral-500 dark:text-neutral-400">(optional)</span>
              </label>
              <div className="relative">
                <select
                  id="edit-plan-goal"
                  aria-describedby={goalNote ? "edit-plan-goal-note" : undefined}
                  value={draft.goalId}
                  onChange={(e) => setDraft((d) => ({ ...d, goalId: e.target.value }))}
                  className="h-11 w-full min-w-0 rounded-xl border border-neutral-200 appearance-none bg-neutral-50 px-3 pr-9 text-[16px] text-neutral-900 outline-none transition-colors focus:border-neutral-300 focus:bg-neutral-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:focus:border-white/20 dark:focus:bg-white/[0.07] dark:[color-scheme:dark]"
                >
                  <option value="">No goal</option>
                  {goals.map((g) => (
                    <option key={g.id} value={g.id}>{g.title}</option>
                  ))}
                </select>
                <IconChevronDown size={16} strokeWidth={2} aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
              </div>
              <p
                id="edit-plan-goal-note"
                aria-live="polite"
                className={goalNote ? "mt-1.5 text-[14px] font-medium leading-snug text-amber-700 dark:text-amber-400" : "sr-only"}
              >
                {goalNote}
              </p>
            </div>
          )}

          <div>
            <p className={`mb-2 ${typography.eyebrow}`}>Icon</p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
              {SECTION_ICONS.map(({ name, label, icon: Icon }) => {
                const sel = draft.icon === name;
                return (
                  <button
                    key={name}
                    type="button"
                    title={label}
                    onClick={() => setDraft((d) => ({ ...d, icon: name }))}
                    aria-pressed={sel}
                    className={`${iconPickerClass(sel)} min-h-16`}
                  >
                    <Icon size={22} strokeWidth={1.6} />
                    <span className="text-[12px] font-semibold leading-tight">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Plans are neutral — identity comes from the icon, colour from tasks. */}
        </div>
        <div className={STICKY_SHEET_FOOTER}>
          <Button fullWidth onClick={handleSave} disabled={!draft.title.trim()}>
            Save changes
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
