"use client";

import { Textarea, FORM_LABEL } from "@/components/ui/Input";
import { ChipRow, ChoiceChip } from "@/components/ui/FormChips";
import { haptic } from "@/lib/haptics";
import { REMINDER_LEAD_OPTIONS, leadLabel } from "@planr/core/lib/reminders";
import type { Task } from "@/lib/useScheduleDB";

interface MorePanelProps {
  note: string;
  onNoteChange: (note: string) => void;
  onNoteSubmit: () => void;
  reminderLead?: number;
  defaultLead: number;
  onReminderChange: (lead: number | undefined) => void;
  /** "Occurs with": only for a saved task, when the host can merge. */
  merge?: {
    partner: Task | null;
    candidates: Task[];
    onMerge?: (partnerId: string) => void;
    onUnmerge?: () => void;
  };
}

/** Note, reminder and "Occurs with", as the sheet has had them, on their own page until Task 5 redesigns More. */
export default function MorePanel({ note, onNoteChange, onNoteSubmit, reminderLead, defaultLead, onReminderChange, merge }: MorePanelProps) {
  return (
    <div className="space-y-7">
      <Textarea
        label="Note (optional)"
        value={note}
        onChange={(e) => onNoteChange(e.target.value)}
        placeholder="Short note or context…"
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onNoteSubmit();
          }
        }}
        autoComplete="off"
        spellCheck
        aria-label="Task note"
      />

      <ChipRow label="Reminder">
        {/* A chip equal to the default would only repeat it, unless this task already chose it. */}
        {[undefined, ...REMINDER_LEAD_OPTIONS.filter((m) => m !== defaultLead || reminderLead === m)].map((m) => (
          <ChoiceChip
            key={m ?? "default"}
            active={reminderLead === m}
            label={m === undefined ? `Default (${leadLabel(defaultLead).toLowerCase()})` : m === 0 ? "At start" : `${m}m before`}
            onClick={() => { haptic("light"); onReminderChange(m); }}
          />
        ))}
      </ChipRow>

      {merge && (
        <div>
          <p className={FORM_LABEL}>Occurs with</p>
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
    </div>
  );
}
