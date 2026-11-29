# Faster adding: a task form built around "when"

## Intent

Adding a task should take seconds. The user mostly adds **planned repeating blocks**: things like "Gym Mon/Wed/Fri 6–7am" that belong to a plan. Today that takes two or more screens of scrolling, and the defaults often point the wrong way.

What we found on the current form (phone, demo data, `components/task/TaskSheet.tsx` and `apps/native/src/components/task/TaskSheet.tsx`):

- **About 2.4 phone screens long.** Type, Plan and Category all come before the time. Time, days and the list sit halfway down or lower.
- **Save needs a title, a plan and a start time.** After typing a title, Save stays off until you scroll to the time.
- **Wrong defaults.** The plan defaults to `plans[0]`, and the category follows that plan's icon. "Call mum" landed in Marathon Training under Cardio.
- **Typed times do nothing.** `parseTaskLine` (`packages/core/lib/taskParser.ts`) already reads "9-10am", but has no callers.

This is release 3, "Faster adding", of `2026-11-25-honest-progress-design.md`, re-scoped to the user's answer: they add repeating blocks, not quick one-off to-dos.

## Goals

- A new repeating block can be saved from the first screen: title, days, time, plan.
- The form fills in what it can: the time and days typed in the title, and the plan, category, time and days from the user's matching block.
- A guess is always visible and one tap to change. Nothing is guessed silently.
- Adding a day to an existing block doesn't create a duplicate.
- **One task, all its times.** A task that runs at different times on different days, or several times in one day, is one task everywhere. Duplicating adds days and times to it, deleting asks how much to remove, and existing duplicates can be combined (see "One task, all its times").
- The web (phone and desktop) and iOS work the same way.

## Non-goals

- A separate quick-add box or command bar (approach B).
- Tasks with no time, or tasks with no plan. The plan stays required, and weekly stays the default repeat.
- Natural-language dates ("next Tuesday", "tomorrow") or relative times.
- Changing the task data model. This is a form change plus pure helpers in core.
- Templates and "Like Easy run" (approach C, possible later).

## Anti-goals

- **A guess that is hard to see or undo.** That breaks "Execution over planning theater" twice over: wrong data, then work to fix it.
- **Losing any option the form has today.** Everything moves; nothing is removed.
- **Editing gets slower.** An existing task opens with its stored values and guesses nothing.
- **Cute or chatty copy.** Chips and offers are short, plain sentences.

## Approaches considered

- **A. Rebuild the form around "when"** (chosen, plus typed times). Title first, then days and time, then plan and category, everything rare under More. It fixes every problem found and keeps one form everywhere.
- **B. One-line add box** in front of the form. Fast for people who learn the pattern, but it's a second way in, and the full form stays long.
- **C. Start from an existing block** ("Like Easy run", or a plan's usual blocks). Great for variations, no help for a new block. Can come later on top of A.

## The design

### Layout (create and edit, all surfaces)

```
New task
[ Gym 6-7am MWF                         ]
  ✓ 6:00–7:00 AM · Mo We Fr          ✕      ← understood chip (create only)
  Add Friday to your Gym instead?  [Add]    ← existing-block offer (create only)
When   [Mo] Tu [We] Th [Fr] Sa Su
       6:00 – 7:00 AM ▾  (+ add time slot)
Plan   Strength block ▾  Category  Strength ▾
Exercises   + Add exercise                   ← only if the category has a list
▸ More   type · note · reminder · dates
                                [ Add task ]
```

Order, top to bottom:

1. **Title.**
2. **When**:
   - the repeat days (the existing weekday picker, defaulting to today as now);
   - the time slot (the existing slot editor);
   - the existing "Free today" and "Your usual time" suggestions and start-at/duration chips, kept under the slot.
   - "Same every day / Custom per day" and the per-day editor stay here when more than one day is picked.
3. **Plan and Category** side by side on wider screens, stacked on a phone.
4. **The list**, visible when the category has a named list (`listLabel` is not "Checklist": Exercises, Ingredients, Items, Packing list), or when the task already has subtasks.
5. **More** (collapsed by default, remembered per session) contains:
   - Type (Task, Session or Commitment);
   - the category's own fields (`TaskDetailsFields`);
   - Note;
   - Reminder;
   - Repeat mode (Weekly, Multi-week or One-off) and active dates;
   - "Occurs with";
   - the generic checklist, when the category has no named list;
   - Checklist or Steps (from honest progress).

More opens on its own when anything inside it has a value, so editing never hides data. Its summary line names what's set, for example "More · One-off · note".

Commitment, Session and occurrence ("This day only") behave as now. Plan hides for Commitment. A Session shows "Session steps" in place of the list.

Opening the form from a plan page or the desktop grid still pre-fills that plan or that time, and those pre-fills beat every guess below.

### Typed times and days (create only)

Only the **end of the title** is read: one trailing run of time and day words. "Daily standup", "Weekend reading" and "Read chapters 6-7 tonight" are left alone. "Standup daily 9-9:15" and "Gym 6-7 MWF" are read. Single letters ("M", "F") never count. Compact runs ("MWF", "TTh") and day names ("Fri", "Mon Wed") do.

As the title is typed, a pure core helper (extending `parseTaskLine`) finds:

- **Time ranges:** "6-7am", "6–7", "9:30-10:15", "18:00-19:00", "6pm-7:30pm". Existing `TIME_RANGE_RE` behaviour, with a bare range taking am or pm from its end.
- **A start and a length:** "6am 45m", "6am for 1h", "7pm 90min".
- **Days:** "MWF", "TTh", "Mon Wed Fri", "mon/wed", "weekdays", "weekends", "daily", "every day".

When something is found:

- the form's time and days are set;
- the matched text is removed from the title **on save**, not while typing, so the cursor never jumps;
- a chip shows what was understood ("✓ 6:00–7:00 AM · Mo We Fr");
- ✕ on the chip puts the time and days back to what they were before and stops parsing for this title.

A time or day the user sets by hand afterwards wins. The chip then disappears, and **the text stays in the title**: nothing is removed without a chip showing why. ✕ stops parsing until the title is cleared. Ambiguous input ("Run 5k") is not a time and is left alone.

**A range with no am/pm** ("6-7", "9-5"):
- Both ends are read so the block falls inside the user's day (their wake and sleep preferences, else 6am–11pm) and ends after it starts.
- "9-5" reads as 9am–5pm. "6-7" reads as 6–7am if the day starts by 6, else 6–7pm.
- A range that can't be placed is not a time.

The chip always shows the reading, so a wrong one is one tap to undo.

**Opened with a time already** (the desktop grid): a time typed in the title wins, because it's the later and more explicit act. ✕ restores the grid's time.

### Guessed plan, category, time and days (create only)

Runs when the title settles (on blur, or after about 400 ms without typing). It never overrides a field the user has set, or one pre-filled by where the form was opened.

1. **A matching block exists.** Same title (trimmed, case-folded, typed time and day words removed) as a **weekly** tracked task (interval 1, not one-off) that is inside its active dates. Ties go to the block on the most days, then the most recently created. Copy its plan, category, time and days. Copy the list only if the form's list is empty.
2. **Otherwise, a similar block.** Same first word, for example "Gym legs" and "Gym". Copy its plan and category only.
3. **Otherwise:**
   - the plan the user last added a task to (stored in preferences);
   - else the current `plans[0]` default;
   - the category from the existing seed rule (the plan icon), else none.

Guessed fields get a subtle "suggested" mark until touched, so a guess is visible as a guess.

### Existing-block offer (create only)

When the title matches an existing block (rule 1), show one line, depending on what's picked:

- **The picked days or times include ones it doesn't have:**
  > Add Friday 6–7 AM to your Gym?   [Add]

  **Add** changes **only days and times** on the existing task: the new days get the form's time, and a new time on a day it already runs becomes an extra time slot that day. Different times on different days become custom per day (`updateTaskPerDay`). The form then closes with the usual saved feedback. The line names exactly what Add does.
- **Everything picked is already on the block:**
  > Gym already runs Mo We Fr 6–7 AM.   [Open it]

  **Open it** switches the form to editing that task.

The line disappears once the user changes the plan, category, list, note or type, because they're then clearly making a different task. Ignoring it and pressing Add task creates a new task, as today.

## One task, all its times

The model already supports this: a task is one `id`, with a copy in each weekday bucket it runs on. Each day's copy can have its own times (custom per day), and any day can have several time slots. Separate tasks come from the actions that mint a new id. These change:

- **Duplicate** (the task form's copy button) becomes **Add days or times**:
  - It opens the same day and time picker and adds what's picked to this task: new days, or an extra time slot on a day it already runs.
  - A separate copy ("Copy of …", a new task) stays available as a secondary choice in the same sheet, for genuinely different work.
- **Desktop copy-drag** on the week grid (`duplicateTaskSlot`) adds a time slot or day to the same task instead of minting a copy.
- **Copy this day to…** (`duplicateDay`) adds the target days to the same tasks. A task already on a target day at another time gets that time as an extra slot.
- **Same title again** in the new-task form: covered by the existing-block offer above.

**Deleting** a block opened from a specific day and time asks how much to remove:

```
Delete Gym
  Just 6–7 PM on Friday 28 Nov       (this date only)
  Every Friday                       (removes this day)
  Only the 6–7 PM time               (when that day has several times)
  The whole task                     (every day, every time)
```
- "Just … on …" uses the existing date exception (skip that date).
- "Every Friday" removes that weekday's copy.
- "Only the … time" removes one slot (`removeTaskSlot`).
- "The whole task" is today's delete-all.

Opened from a list with no particular day (a plan page, say), Delete goes straight to "The whole task" with today's confirmation.

**Existing duplicates are combined automatically** (the user's decision). They run once on load and after every sync merge, next to the existing sibling collapse in `lib/taskSiblings.ts`.

Two or more tasks are combined when they share all of:
- title (trimmed and case-folded);
- plan;
- type;
- category.

They also have to be **weekly** (interval 1, no one-off or dated recurrence), and the combined task must still be valid.

| What differs | What happens |
|---|---|
| Days | The combined task runs on all of them, custom per day where times differ. |
| Times on the same day | Become extra time slots that day. |
| Overlapping slots on one day | Are left as separate tasks; combining would double-book. |
| Lists that differ on a day both run | Are left as separate tasks; one list would be lost. |
| Note, reminder, active dates | Taken from the surviving task; others' notes are appended to its note if different. |

**Kept on purpose:**
- Dated and one-off tasks are never combined. That protects a course's per-week checklists, the reason `taskSiblingKey` is strict.
- The surviving id is the oldest (`canonicalTaskId`), and every completion, milestone, note and link moves to it through `remapTaskIds`, so no history or progress is lost.
- The same input always gives the same result on every device, so syncing can't bring the old copies back.

**A way back:** the first time combining changes anything on a device, a toast says what happened ("Combined 3 Gym tasks into one") and offers **Undo** for that session, restoring the snapshot taken just before. After that it runs silently.

### Save

The rules don't change: title, plan (unless Commitment) and a valid time. The hint beside Save keeps saying what's missing, and tapping the hint scrolls to that field.

## Constraints

- **One design, two codebases.** The web form (`components/task/`) and the iOS form (`apps/native/src/components/task/`) are separate implementations. Logic goes in `packages/core/lib`, with tests in `tests/`.
- **Pick the time with the system.** iOS keeps native time pickers (`SystemPickerSheet`); the web keeps its own inputs.
- **Accessibility:** WCAG 2.1 AA in both themes, 44px tap targets, reduced motion honoured. The chip and the offer are announced politely to screen readers (`aria-live`).
- **Nothing silent:** no network calls, no AI. The parsing and guessing are local and pure.
- **Recent work stays intact:**
  - strength exercises open with sets and weight, cardio doesn't;
  - the list shows before a plan is picked;
  - Checklist or Steps keeps working;
  - Save keeps its full width;
  - the footer hint stays.

## Left to the builder

- Component structure, and whether More is a disclosure or a nested section.
- Exact debounce timing, the "suggested" mark's styling, and the motion of the chip and offer.
- Where "last plan added to" is stored, as long as it's a preference that syncs or a harmless local value.
- Test layout: helpers in core with unit tests; forms checked in the browser at phone and desktop sizes and in the iOS simulator.
