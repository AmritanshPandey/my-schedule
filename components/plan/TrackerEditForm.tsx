"use client";

import { useRef, useState } from "react";
import { IconArrowDown, IconArrowUp, IconCheck } from "@tabler/icons-react";
import type { Goal, GoalDirection, ProgressTracker } from "@/lib/useScheduleDB";
import { doneGoalNote } from "@/lib/goalTarget";
import { openTrackerForm, readTrackerFigures, saveTrackerForm } from "@/lib/trackerForm";
import type { UpdateTrackerInput } from "@/lib/trackerMutations";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { focusFirstInvalid } from "@/components/ui/focusInvalid";
import { typography } from "@/components/ui/Typography";
import { CadencePicker } from "@/components/tracking/CadencePicker";
import TrackerFigureFields from "./TrackerFigureFields";

export function GoalDirectionPicker({
  value,
  onChange,
}: {
  value: GoalDirection;
  onChange: (v: GoalDirection) => void;
}) {
  const opts: { value: GoalDirection; Icon: typeof IconArrowUp; label: string }[] = [
    { value: "increase_good", Icon: IconArrowUp, label: "Increasing is good" },
    { value: "decrease_good", Icon: IconArrowDown, label: "Decreasing is good" },
  ];
  return (
    <div>
      <p className={`mb-1.5 ${typography.eyebrow}`}>
        Goal direction
      </p>
      <div role="group" aria-label="Goal direction" className="grid grid-cols-2 gap-1.5">
        {opts.map((opt) => {
          const sel = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={sel}
              onClick={() => onChange(opt.value)}
              className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-[13px] font-semibold transition-all ${sel
                ? "border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-900"
                : "border-neutral-200 bg-neutral-50 text-neutral-500 hover:border-neutral-300 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-400 dark:hover:border-white/20"
                }`}
            >
              <opt.Icon size={16} strokeWidth={1.5} className="shrink-0" />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
      {/* Ties the abstract choice to what it actually changes below — the
          trend badge and entry-list arrows silently flip color on this without
          otherwise explaining themselves anywhere in the UI. */}
      <p className="mt-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
        Going {value === "increase_good" ? "up" : "down"} will show{" "}
        <span className="font-semibold text-green-700 dark:text-green-400">green</span>
      </p>
    </div>
  );
}

/** Edits a tracker in place, on its plan's page or on Tracking. */
export default function TrackerEditForm({
  tracker,
  goals,
  onSave,
  onCancel,
}: {
  tracker: ProgressTracker;
  goals: readonly Goal[];
  onSave: (data: UpdateTrackerInput) => void;
  onCancel: () => void;
}) {
  const [opened] = useState(() => openTrackerForm({ goals }, tracker));
  const [form, setForm] = useState(opened);
  const [saveTried, setSaveTried] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const goalNote = doneGoalNote({ goals }, tracker.goalId);

  function handleSave() {
    if (!form.title.trim()) return;
    const data = saveTrackerForm(opened, form, goalNote);
    if (!data) {
      setSaveTried(true);
      focusFirstInvalid(formRef.current);
      return;
    }
    onSave(data);
  }

  return (
    <div ref={formRef} className="space-y-3">
      <Input
        label="Tracker"
        value={form.title}
        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
        placeholder="e.g. Weight"
        autoFocus
      />
      <Input
        label="Unit (optional)"
        value={form.unit}
        onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
        placeholder="e.g. kg"
      />
      <TrackerFigureFields
        value={form.figures}
        onChange={(figures) => setForm((f) => ({ ...f, figures }))}
        errors={saveTried ? readTrackerFigures(form.figures, goalNote).errors : {}}
        unit={form.unit}
        goalNote={goalNote}
      />
      <GoalDirectionPicker value={form.goalDirection} onChange={(goalDirection) => setForm((f) => ({ ...f, goalDirection }))} />
      <CadencePicker value={form.cadence} onChange={(cadence) => setForm((f) => ({ ...f, cadence }))} />
      <div className="flex gap-2 pt-1">
        <Button size="md" onClick={handleSave} disabled={!form.title.trim()} icon={<IconCheck size={16} />} className="flex-1">
          Save
        </Button>
        <Button variant="secondary" size="md" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
