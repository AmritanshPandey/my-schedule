"use client";

import { useRef, useState } from "react";
import {
  categoryFromIcon,
  type SummaryConfig,
  type ProgressTracker,
  type Plan,
  type Schedule,
  type Goal,
} from "@/lib/useScheduleDB";
import { uid } from "@/lib/id";
import { planEndDateError, planStartOr } from "@/lib/planDates";
import { addTracker } from "@/lib/trackerMutations";
import { colorFromIcon, type AccentColor } from "@/lib/colorSystem";
import { SECTION_ICONS } from "@/components/SectionIcons";
import { IconChevronDown, IconPlus, IconSparkles, IconX } from "@tabler/icons-react";
import { useAIEnabled } from "@/lib/ai/useAIEnabled";
import BottomSheet from "@/components/ui/BottomSheet";
import SheetHeader from "@/components/ui/SheetHeader";
import Button from "@/components/ui/Button";
import Input, { FORM_LABEL } from "@/components/ui/Input";
import { STICKY_SHEET_FOOTER } from "@/components/ui/FormChips";
import { cycleAccentColor } from "@/components/ui/Badge";
import { stableFieldHash } from "@/lib/hash";
import { typography } from "@/components/ui/Typography";
import {
  PLAN_TITLE_MAX,
  PlanDateFields,
  iconPickerClass,
} from "./planFormShared";
import { focusFirstInvalid } from "@/components/ui/focusInvalid";
import IconButton from "@/components/ui/IconButton";

type SetScheduleFn = (updater: (prev: Schedule) => Schedule) => void;

function inferUnit(label: string): string {
  const key = label.toLowerCase();
  if (key.includes("calorie")) return "kcal";
  if (key.includes("protein") || key.includes("carb") || /\bfat\b/.test(key)) return "g";
  if (key.includes("duration") || key.includes("time")) return "min";
  if (key.includes("weight")) return "kg";
  return "";
}

function createSummaryFromMeta(metaFields: string[]): SummaryConfig[] {
  return metaFields.map((field) => ({
    label: field,
    metaKey: field,
    unit: inferUnit(field),
    colorClass: `accent-${cycleAccentColor(stableFieldHash(field))}`,
  }));
}

interface AddPlanSheetProps {
  open: boolean;
  onClose: () => void;
  setSchedule: SetScheduleFn;
  /** Switches to the AI plan creator instead — builds tasks, subtasks, and
   * dated milestones from a one-line goal. Omitted (or AI disabled) hides the
   * entry point entirely rather than showing a dead button. */
  onUseAI?: () => void;
  /** First-class Goals available to optionally link this Plan to. Omitted /
   * empty simply hides the picker — the relationship is always optional. */
  goals?: Goal[];
  /** The goal the plan is being added to, chosen to begin with. */
  initialGoalId?: string | null;
}

export default function AddPlanSheet({ open, onClose, setSchedule, onUseAI, goals = [], initialGoalId }: AddPlanSheetProps) {
  const aiEnabled = useAIEnabled();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [iconName, setIconName] = useState("brain");
  const [color, setColor] = useState<AccentColor>(() => colorFromIcon("brain"));
  const [metaFields, setMetaFields] = useState<string[]>([]);
  const [metaInput, setMetaInput] = useState("");
  const [goalId, setGoalId] = useState(initialGoalId ?? "");
  const [saveTried, setSaveTried] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const dateError = planEndDateError(startDate, endDate);

  function reset() {
    setTitle("");
    setDescription("");
    setStartDate("");
    setEndDate("");
    setIconName("brain");
    setColor(colorFromIcon("brain"));
    setMetaFields([]);
    setMetaInput("");
    setGoalId("");
    setSaveTried(false);
  }

  function handleClose() {
    reset();
    onClose();
  }

  function handleSubmit() {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;
    if (dateError) {
      setSaveTried(true);
      focusFirstInvalid(formRef.current);
      return;
    }
    setSchedule((prev) => {
      const plan: Plan = {
        id: uid(),
        title: trimmedTitle,
        description: description.trim() || undefined,
        startDate: planStartOr(startDate, prev.preferences?.startDate, endDate),
        endDate,
        category: categoryFromIcon(iconName),
        emoji: iconName,
        color,
        items: [],
        metaFields,
        summary: createSummaryFromMeta(metaFields),
        goalId: goalId || undefined,
      };
      const trackers: ProgressTracker[] = metaFields.map((field) => ({
        id: uid(),
        planId: plan.id,
        title: field,
        type: "number",
        unit: inferUnit(field),
      }));
      return trackers.reduce(addTracker, { ...prev, plans: [...prev.plans, plan] });
    });
    reset();
    onClose();
  }

  function addMetaField() {
    const val = metaInput.trim();
    if (val && !metaFields.includes(val)) {
      setMetaFields((prev) => [...prev, val]);
      setMetaInput("");
    }
  }

  return (
    <BottomSheet open={open} onClose={handleClose} className="scroll-pb-24">
      <div ref={formRef} className="space-y-7 px-5 pt-5">
        <SheetHeader eyebrow="New" title="Create plan" onClose={handleClose} />

        {aiEnabled && onUseAI && (
          <button
            type="button"
            onClick={onUseAI}
            className="flex w-full items-center gap-2.5 rounded-2xl border border-neutral-200/70 bg-neutral-100 px-4 py-3 text-left transition-colors hover:border-neutral-300 dark:border-white/[0.07] dark:bg-white/[0.05] dark:hover:border-white/[0.14]"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-neutral-900 dark:bg-white">
              <IconSparkles size={14} strokeWidth={2} className="text-white dark:text-neutral-900" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-bold text-neutral-900 dark:text-white">Build this with AI instead</p>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Describe your goal — get tasks, subtasks, and dated milestones</p>
            </div>
          </button>
        )}

        <div className="space-y-5">
          <div>
            <Input
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Plan title"
              autoFocus
              maxLength={PLAN_TITLE_MAX}
              onKeyDown={(e) => { if (e.key === "Enter" && title.trim()) handleSubmit(); }}
            />
            <p className="mt-1 text-right text-[11px] font-medium tabular-nums text-neutral-500 dark:text-neutral-400">
              {title.length}/{PLAN_TITLE_MAX}
            </p>
          </div>
          <Input
            label="Description (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What it's for, in a line"
          />
          <PlanDateFields
            startDate={startDate}
            endDate={endDate}
            onChange={(s, e) => { setStartDate(s); setEndDate(e); }}
            error={saveTried ? dateError : null}
          />
        </div>

        {goals.length > 0 && (
          <div>
            <p className={FORM_LABEL}>
              Goal <span className="normal-case font-normal text-neutral-500 dark:text-neutral-400">(optional)</span>
            </p>
            <div className="relative">
              <select
                value={goalId}
                onChange={(e) => setGoalId(e.target.value)}
                className="h-11 w-full min-w-0 rounded-xl border border-neutral-200 appearance-none bg-neutral-50 px-3 pr-9 text-[16px] text-neutral-900 outline-none transition-colors focus:border-neutral-300 focus:bg-neutral-100 dark:border-white/10 dark:bg-white/[0.04] dark:text-white dark:focus:border-white/20 dark:focus:bg-white/[0.07] dark:[color-scheme:dark]"
              >
                <option value="">No goal</option>
                {goals.map((g) => (
                  <option key={g.id} value={g.id}>{g.title}</option>
                ))}
              </select>
              <IconChevronDown size={16} strokeWidth={2} aria-hidden className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
            </div>
          </div>
        )}

        <div>
          <p className={`mb-2 ${typography.eyebrow}`}>Icon</p>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
            {SECTION_ICONS.map(({ name, label, icon: Icon }) => {
              const sel = iconName === name;
              return (
                <button
                  key={name}
                  type="button"
                  title={label}
                  onClick={() => setIconName(name)}
                  aria-pressed={sel}
                  className={`${iconPickerClass(sel)} min-h-16`}
                >
                  <Icon size={22} strokeWidth={1.6} />
                  <span className="text-[11px] font-semibold leading-tight">
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* No colour picker: plans are neutral and identified by their icon.
            `color` is still derived from the icon so the stored field stays
            meaningful for any task that inherits it. */}

        <div>
          <p className={`mb-2 ${typography.eyebrow}`}>
            Progress trackers <span className="normal-case font-normal text-neutral-500 dark:text-neutral-400">(optional)</span>
          </p>
          <div className="flex gap-2">
            <Input
              value={metaInput}
              onChange={(e) => setMetaInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addMetaField();
                }
              }}
              placeholder="Metric name…"
            />
            <IconButton label="Add tracker" size="lg" onClick={addMetaField}>
              <IconPlus size={20} strokeWidth={2.4} />
            </IconButton>
          </div>
          {metaFields.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {metaFields.map((field) => (
                <span
                  key={field}
                  className="inline-flex h-11 items-center gap-1 rounded-full border border-neutral-200 bg-neutral-50 pl-4 pr-1 text-[14px] font-medium text-neutral-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200"
                >
                  {field}
                  <button
                    type="button"
                    aria-label={`Remove ${field}`}
                    onClick={() => setMetaFields((prev) => prev.filter((f) => f !== field))}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-500 transition-colors hover:bg-neutral-200 hover:text-rose-500 dark:text-neutral-400 dark:hover:bg-white/10"
                  >
                    <IconX size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <div className={STICKY_SHEET_FOOTER}>
          <Button fullWidth onClick={handleSubmit} disabled={!title.trim()}>
            Create new plan
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
