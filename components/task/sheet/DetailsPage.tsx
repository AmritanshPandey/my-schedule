"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import DateInput from "@/components/ui/DateInput";
import { ChipRow, ChoiceChip } from "@/components/ui/FormChips";
import { FORM_INPUT_CLASS, Textarea } from "@/components/ui/Input";
import type { ProgressTracker } from "@/lib/useScheduleDB";
import type { TaskFieldDef, TaskFieldTemplate } from "@/lib/taskFields";
import type { TaskDraft } from "@/lib/taskDraft";
import { PageLabel, SheetPage } from "./SheetPager";

const SUFFIX: Partial<Record<TaskFieldDef["type"], string>> = { minutes: "min", percent: "%" };
const DURATION_CHIPS = [15, 30, 45, 60, 90, 120];

interface DetailsPageProps {
  draft: TaskDraft;
  /** The chosen category's fields (built-in or custom). */
  template: TaskFieldTemplate;
  /** The plan's trackers, for a Finance task's "Log amount to". */
  trackers: readonly ProgressTracker[];
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/** A number box that reads as a figure: the unit sits inside its right edge. */
function NumberField({ id, def, value, onChange }: { id: string; def: TaskFieldDef; value: string; onChange: (v: string) => void }) {
  const suffix = SUFFIX[def.type];
  return (
    <div className="relative">
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={def.placeholder}
        className={`${FORM_INPUT_CLASS} !h-12 ${suffix ? "pr-14" : ""}`}
      />
      {suffix && (
        <span aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[14px] font-semibold text-neutral-600 dark:text-neutral-400">
          {suffix}
        </span>
      )}
    </div>
  );
}

/**
 * The category's fields as a form, one control per field type. Works on a
 * local copy until Save; every field is optional.
 */
export default function DetailsPage({ draft, template, trackers, onCommit, onBack, presentation }: DetailsPageProps) {
  const [values, setValues] = useState<Record<string, string>>(draft.details);
  const set = (key: string, value: string) => setValues((prev) => ({ ...prev, [key]: value }));

  return (
    <SheetPage
      title="Details"
      leading="back"
      onLeading={onBack}
      presentation={presentation}
      footer={
        <Button size="lg" fullWidth onClick={() => onCommit({ ...draft, details: values })}>
          Save
        </Button>
      }
    >
      <div className="space-y-6" data-testid="task-details-fields">
        {template.fields.map((def) => {
          const value = values[def.key] ?? "";
          const id = `detail-${def.key}`;
          const labelId = `${id}-label`;
          switch (def.type) {
            case "longtext":
              return (
                <div key={def.key}>
                  <PageLabel htmlFor={id} id={labelId}>{def.label}</PageLabel>
                  <Textarea id={id} value={value} onChange={(e) => set(def.key, e.target.value)} placeholder={def.placeholder} rows={2} />
                </div>
              );
            case "date":
              return (
                <div key={def.key}>
                  <PageLabel id={labelId}>{def.label}</PageLabel>
                  <DateInput value={value} onChange={(v) => set(def.key, v)} ariaLabel={def.label} />
                </div>
              );
            case "select":
              return (
                <div key={def.key}>
                  <PageLabel id={labelId}>{def.label}</PageLabel>
                  <ChipRow ariaLabel={def.label}>
                    {def.options!.map((option) => (
                      <ChoiceChip key={option} active={value === option} label={option} onClick={() => set(def.key, value === option ? "" : option)} />
                    ))}
                  </ChipRow>
                </div>
              );
            case "tracker":
              if (trackers.length === 0) return null;
              return (
                <div key={def.key}>
                  <PageLabel id={labelId}>{def.label}</PageLabel>
                  <ChipRow ariaLabel={def.label}>
                    <ChoiceChip active={!value} label="Don't log" onClick={() => set(def.key, "")} />
                    {trackers.map((t) => (
                      <ChoiceChip key={t.id} active={value === t.id} label={t.title} onClick={() => set(def.key, t.id)} />
                    ))}
                  </ChipRow>
                </div>
              );
            case "minutes": {
              const typed = Number(value);
              return (
                <div key={def.key} className="space-y-2.5">
                  <PageLabel htmlFor={id} id={labelId}>{def.label}</PageLabel>
                  <ChipRow ariaLabel={`${def.label} quick picks`}>
                    {DURATION_CHIPS.map((mins) => (
                      <ChoiceChip
                        key={mins}
                        active={value !== "" && typed === mins}
                        label={mins < 60 ? `${mins}m` : mins % 60 === 0 ? `${mins / 60}h` : `${Math.floor(mins / 60)}h ${mins % 60}m`}
                        onClick={() => set(def.key, value !== "" && typed === mins ? "" : String(mins))}
                      />
                    ))}
                  </ChipRow>
                  <NumberField id={id} def={def} value={value} onChange={(v) => set(def.key, v)} />
                </div>
              );
            }
            case "number":
            case "money":
            case "percent":
              return (
                <div key={def.key}>
                  <PageLabel htmlFor={id} id={labelId}>{def.label}</PageLabel>
                  <NumberField id={id} def={def} value={value} onChange={(v) => set(def.key, v)} />
                </div>
              );
            default:
              return (
                <div key={def.key}>
                  <PageLabel htmlFor={id} id={labelId}>{def.label}</PageLabel>
                  <input id={id} value={value} onChange={(e) => set(def.key, e.target.value)} placeholder={def.placeholder} autoComplete="off" className={`${FORM_INPUT_CLASS} !h-12`} />
                </div>
              );
          }
        })}
      </div>
    </SheetPage>
  );
}
