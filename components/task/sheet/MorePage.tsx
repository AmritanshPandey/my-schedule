"use client";

import { useState } from "react";
import Button from "@/components/ui/Button";
import Toggle from "@/components/ui/Toggle";
import { Textarea } from "@/components/ui/Input";
import { ChipRow, ChoiceChip } from "@/components/ui/FormChips";
import { haptic } from "@/lib/haptics";
import { REMINDER_LEAD_OPTIONS, leadLabel } from "@planr/core/lib/reminders";
import type { Task } from "@/lib/useScheduleDB";
import type { TaskDraft } from "@/lib/taskDraft";
import { PageLabel, SheetPage } from "./SheetPager";

const BUFFER_OPTIONS = [0, 1, 2, 5, 10];

interface MorePageProps {
  draft: TaskDraft;
  defaultLead: number;
  /** "Occurs with": only for a saved task, when the host can merge. It acts at once, outside Save. */
  merge?: {
    partner: Task | null;
    candidates: Task[];
    onMerge?: (partnerId: string) => void;
    onUnmerge?: () => void;
  };
  onCommit: (draft: TaskDraft) => void;
  onBack: () => void;
  presentation?: "sheet" | "page";
}

/** Note, reminder, streak, the buffer between steps, and "Occurs with". Works on a local copy until Save. */
export default function MorePage({ draft, defaultLead, merge, onCommit, onBack, presentation }: MorePageProps) {
  const [note, setNote] = useState(draft.note);
  const [reminderLead, setReminderLead] = useState(draft.reminderLead);
  const [streak, setStreak] = useState(draft.streak);
  const [stepBuffer, setStepBuffer] = useState(draft.stepBuffer);
  const save = () => onCommit({ ...draft, note, reminderLead, streak, stepBuffer });

  return (
    <SheetPage
      title={draft.taskType === "commitment" ? "Note and reminder" : "Note, reminder and streak"}
      leading="back"
      onLeading={onBack}
      presentation={presentation}
      footer={
        <Button size="lg" fullWidth onClick={save}>
          Save
        </Button>
      }
    >
      <div>
        <PageLabel htmlFor="more-note">Note</PageLabel>
        <Textarea
          id="more-note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Short note or context…"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              save();
            }
          }}
          autoComplete="off"
          spellCheck
          aria-label="Task note"
        />
      </div>

      <div>
        <PageLabel id="more-reminder-label">Reminder</PageLabel>
        <ChipRow ariaLabel="Reminder">
          {/* A chip equal to the default would only repeat it, unless this task already chose it. */}
          {[undefined, ...REMINDER_LEAD_OPTIONS.filter((m) => m !== defaultLead || reminderLead === m)].map((m) => (
            <ChoiceChip
              key={m ?? "default"}
              active={reminderLead === m}
              label={m === undefined ? `Default (${leadLabel(defaultLead).toLowerCase()})` : m === 0 ? "At start" : `${m}m before`}
              onClick={() => { haptic("light"); setReminderLead(m); }}
            />
          ))}
        </ChipRow>
      </div>

      {draft.taskType !== "commitment" && (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-neutral-900 dark:text-white">Streak</p>
            <p className="text-[13px] leading-snug text-neutral-600 dark:text-neutral-400">Count consecutive days you finish it.</p>
          </div>
          <Toggle on={streak} onChange={setStreak} label="Streak" />
        </div>
      )}

      {draft.taskType !== "commitment" && draft.subtasks.filter((s) => s.title.trim()).length > 1 && (
        <div>
          <PageLabel id="more-buffer-label">Buffer between steps</PageLabel>
          <ChipRow ariaLabel="Buffer between steps">
            {BUFFER_OPTIONS.map((mins) => (
              <ChoiceChip key={mins} active={(stepBuffer ?? 0) === mins} label={mins === 0 ? "None" : `${mins}m`} onClick={() => { haptic("light"); setStepBuffer(mins === 0 ? undefined : mins); }} />
            ))}
          </ChipRow>
        </div>
      )}

      {merge && (
        <div>
          <PageLabel>Occurs with</PageLabel>
          {merge.partner ? (
            <div className="flex items-center gap-2 rounded-xl border border-neutral-200 px-3 py-2 dark:border-white/10">
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-neutral-800 dark:text-neutral-200">{merge.partner.title}</span>
              {merge.onUnmerge && (
                <button type="button" onClick={merge.onUnmerge} className="h-11 shrink-0 px-2 text-[12.5px] font-bold text-rose-600 dark:text-rose-400">
                  Unmerge
                </button>
              )}
            </div>
          ) : merge.onMerge && merge.candidates.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {merge.candidates.map((c) => (
                <ChoiceChip key={c.id} active={false} label={`+ ${c.title}`} onClick={() => merge.onMerge?.(c.id)} />
              ))}
            </div>
          ) : (
            <p className="text-[13px] text-neutral-600 dark:text-neutral-400">No overlapping tasks scheduled</p>
          )}
        </div>
      )}
    </SheetPage>
  );
}
