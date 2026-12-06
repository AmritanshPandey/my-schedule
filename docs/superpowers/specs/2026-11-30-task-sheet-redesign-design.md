# New-task sheet redesign (web + iOS) — design

Status: approved 2026-11-30. Mockups: the 8 phone-sheet screens shared in the planning session (New task, filled, Plan & category, Day allocation Once / New slot / Repeat / Range / Custom).

## Context / why
You have new mockups for "add new task": a calm, row-based sheet with three summary rows that each open a sub-page.
- Today's form (from `feat/faster-adding`) is one long scroll of chips. It's built twice: in `components/task/TaskSheet.tsx`, about 2.1k lines, and in `apps/native/.../TaskSheet.tsx`, about 1.6k lines.
- The goal is the mockups on both surfaces, without losing what the current form does well, plus a home for category fields (built-in and custom).

## Decisions you made
- **Type (Health):** categories get **parent groups**. A category may have a `parentId`. The Category grid shows top-level categories. If the chosen one has children, a "Type (<group>)" row of icon pills appears. A task's `categoryId` is the type when one is picked, otherwise the group. Icon and colour come from whichever is stored.
- **Smart fill stays.** Title time parsing (`taskTiming.ts`) and plan, category and time guessing (`taskGuess.ts`) still fill the draft. Guessed values show as the row chips, with a small "guessed" mark and an undo, the same behaviour as today.
- **Category fields go in a 4th "Details" row.** The row appears once the chosen category has a field template (built-in or custom). It opens a sub-page and sums up what's filled as chips.
- **All of these get built:** End repeat "After N", All day, Repeat every Day/Month, and a "More" row (note, reminder, streak, step buffer, checklist/steps mode).
- **Approach: a shared draft core, built in phases on one branch.**

## Approaches considered
1. **Shared draft core, phased (chosen).** The form logic becomes a pure, tested module in `packages/core`, and both sheets are thin UIs on top of it, so web and iOS can't drift. It's slower to start.
2. **Restyle in place.** Fastest to see, but the logic stays duplicated, and every new data feature would be built twice.
3. **Core module, all at once.** Same as 1, but nothing is usable until the end.

## Design

### Sheet structure (both apps)
- **Main page:**
  - close button and title ("New task" / "Edit task");
  - segmented Task / Session / Commitment, with a one-line description under it;
  - "Task name*" (smart fill runs here);
  - the rows:
    - **Plan & category:** "Link to a plan and organise", or chips: plan name and a coloured category or type chip.
    - **Day allocation:** "When should this happen". Once set, its title becomes **Schedule**, with chips for date or range, span ("1 month"), times and length ("45 min"), "All day", "Every Tue, Thu", or "3 groups".
    - **Details:** only when the category has fields. Up to 3 chips with filled values, then "+N".
    - **Subtasks:** "Steps" for a session. Chips show the count and the mode.
    - **More:** chips show the reminder, note and streak when set.
  - A primary "Create task" button, disabled until the task is valid. In edit mode it reads "Save changes", and delete, duplicate and "this occurrence / all" live in the footer or in More, as today.
- **Commitment:** has no category, Details or Subtasks. Plan & category becomes a "Plan" row. This follows the existing rule that commitments carry no identity.
- **Sub-pages:** they push inside the same sheet, with a back button and a Save that returns. Back throws the sub-page's changes away; Save commits them to the draft. With reduced motion, pages swap with no slide.
  - **Web desktop:** the same thing as a centred dialog.
  - **iOS:** an internal page state, not a new navigator screen.
- **Plan & category:**
  - Plan dropdown, including "No plan".
  - Category grid, 3 columns of icon tiles, plus "+ New" (the existing category editor).
  - The Type pill grid, when the group has children.
- **Day allocation:** segmented Once / Repeat / Range / Custom.
  - **Once:**
    - a date row;
    - an All day toggle;
    - Time slots: removable chips and a dashed "+ Add new time slot";
    - a summary card.
  - **New time slot (inline):**
    - Duration chips: 15m / 30m / 45m / 1h / Custom;
    - "Free today" (or "Free <day>"): chips from `findAvailableSlots`/`suggestSlots`;
    - a "Start at" picker, a preview chip, and Cancel / Save.
    - A duration set by category fields (`detailsDurationMinutes`) pre-selects the length.
  - **Repeat:**
    - "Repeat every" dropdown: Day, Week, 2 / 3 / 4 weeks, Month;
    - weekday circles (Week options only);
    - for Month: "Day <n> of the month", taken from the start date;
    - All day and Time slots;
    - End repeat: Never / On date (date row) / After (count stepper);
    - a summary card.
  - **Range:**
    - start → end dates;
    - a "Repeat within range" toggle with weekdays (off = every day);
    - All day, Time slots, and a summary card.
  - **Custom:**
    - day-group cards, each with weekdays, All day and Time slots;
    - a ⋮ menu: duplicate, delete;
    - "+ Add group", and a summary ("3 schedule groups").
    - A weekday can belong to only one group; weekdays already in another group are disabled.
- **Details** (category fields; this is the custom-field input), by field type:
  - text → input;
  - longtext → textarea;
  - number, money and percent → numeric input with a unit suffix;
  - minutes → duration chips plus custom;
  - date → date row;
  - select → pills, the same style as Type;
  - tracker → pills.
  - Strength categories keep "sets and weight first", as today.
- **Subtasks:** today's `SubtaskDraftRow` list, drag reorder, paste-a-list, and the checklist/steps mode, moved onto a sub-page.
- **More:** note, reminder, streak toggle, and step buffer (sessions only).

### Custom-field output
- **Task page** (`components/activity/TaskDetailView.tsx` and the native equivalent):
  - a "Details" card: a two-column grid of label and value, from `filledFields` and `formatFieldValue`;
  - empty fields are hidden;
  - when nothing is filled, an "Add details" link opens the sheet on the Details page.
  - The values are per-task. Per-occurrence values are out of scope.
- **Focus:**
  - up to 3 chips under the title, from `focusContextFields`, leaving out duration and tracker fields.
  - `focusContextFields` comes from `feat/focus-mode`, which isn't merged. This branch adds the identical function in `taskFields.ts`, so whichever branch merges second resolves trivially. The Focus UI change only lands if focus-mode has merged by then; otherwise the change is noted for whoever merges.

### Data-model changes (`packages/core/lib/scheduleTypes.ts`)
- **Category groups:** add `TaskCategory.parentId?: string`, one level deep only.
  - `CategoryRegistry` gets `childrenOf` and `topLevel`.
  - Settings → Categories gets a "Group under" picker.
  - Deleting a group moves its children up to the top level.
  - **My call:** no automatic regrouping of your existing categories. Grouping is opt-in in Settings, so nothing shifts under you. Say if you'd rather have default groups seeded (Health: Cardio/Workout/Yoga/Cycling/Hiking/Wellness; Learning: Study/Reading/Language; …).
- **All day:** add `Task.allDay?: true`.
  - `startTime`/`endTime` are still filled with the configured day start and end, so older readers don't break.
  - The flag is checked by:
    - the timeline, where all-day tasks show in a strip above the hours;
    - capacity and the overview minutes, where they're excluded;
    - `availableSlots`, where they don't block;
    - reminders, which fire at day start;
    - Focus, which shows no countdown.
  - It's set per weekday copy, so it can differ between Custom groups.
- **Recurrence:** extend `TaskRecurrence` with:
  - `{ type: "daily"; interval; anchorISO }`;
  - `{ type: "monthly"; dayOfMonth; anchorISO }`. A short month falls back to its last day.
  - These tasks are stored in all 7 weekday buckets, and `isTaskScheduledOn` filters the dates.
  - `combineDuplicates`, `taskSiblings` and anything else that assumes one bucket per weekday need checking.
- **End repeat After N:** no new field. At save, N is turned into `activeUntil` (the date of the N-th occurrence).
  - `repeatEnd: { kind: "after", count }` is kept on the task only for UI round-trip.
  - **My call:** editing shows "On date" if the count can't be recovered.
- **Custom groups:** no new storage. Groups are the existing per-weekday slots (`updateTaskPerDay`), grouped by matching slots and all-day. `groupsFromPerDay` and `perDayFromGroups` do the translation.

### Shared core: `packages/core/lib/taskDraft/` (pure, re-exported via `lib/`)
- `TaskDraft` type: type, title, plan, category, schedule (mode plus its fields), groups, details, subtasks, more, and the `guessed` flags.
- `draftFromTask(task, weekdayCopies)` and `draftToSave(draft) → TaskSaveData`. These replace the logic in each sheet's `handleSave` and edit-load code.
- `scheduleChips(draft)`, `planChips`, `detailChips` and `moreChips` build the row summaries.
- `scheduleSummary(draft)` builds the summary card ("12 May – 12 Jun, 2026 · Every Tue, Thu · 2 time slots").
- `validateDraft(draft)` decides whether the button is enabled, and why not (for `focusMissing`).
- `applyTiming(draft, parsed)` and `applyGuess(draft, guess)` wrap `taskTiming` and `taskGuess`, with undo snapshots.
- `endAfterToUntil(rule, count)`, `groupsFromPerDay`, `perDayFromGroups`, and `slotFromDuration(start, minutes)`.


## Addendum (2026-12-05): subtask fields per category

**Why:** the subtask row shows every field at once: time, Detail, Info, Deadline, sets, reps, weight, rest and "Increase over time". The user called it "a bad UX for creating subtask". Each category should bring its own subtask fields.

**What the user decided:**
- **Building blocks.** A category picks its subtask fields from a fixed menu:
  - Time;
  - Sets & reps;
  - Weight;
  - Rest;
  - Increase over time;
  - Quantity;
  - Cost;
  - Detail;
  - Info;
  - Deadline.

  Fully custom subtask fields were rejected. Building blocks keep Focus's rest countdown and automatic progression working.
- **Unused fields are hidden.** A row shows the name plus the category's fields only.
  - A small "+ Add field" reveals any other block for that one subtask.
  - A field that already holds a value always shows, so no data is hidden.

**Defaults** (used when a category has no explicit list):
- Strength categories (`showsStrengthFields`): Time, Sets & reps, Weight, Rest, Increase over time.
- Cooking: Quantity.
- Shopping: Quantity, Cost.
- Everything else, including cardio and custom categories: Time.

**Rules:**
- "Increase over time" needs "Sets & reps", since progression raises those targets.
- Weight and Rest can stand alone (Rest alone is a timed hold).

**Settings → Categories** gets a "Subtask fields" section of toggles. It shows the current defaults until the person changes one, and from then on the list is stored on the category.

**Out of scope:** per-plan overrides; new building blocks.
