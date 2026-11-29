# Faster Adding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make adding a repeating block fast: a task form built around days and time, with typed times, guessed defaults and an existing-block offer, so every block is one task however many days and times it has.

**Architecture:** All rules live in pure helpers in `packages/core/lib`, tested in `tests/*.test.mjs`. The web (`lib/` re-exports them) and iOS (`@planr/core/lib/...`) call the same helpers.
- Each platform has its own task form (`components/task/TaskSheet.tsx`, `apps/native/src/components/task/TaskSheet.tsx`), restructured to the same layout.
- Combining existing duplicates runs as a small effect hook beside `useFinanceLogging` in each app shell. It uses the existing undo stack for its Undo.

**Tech Stack:** TypeScript, Next.js static export (web), React Native 0.87 with NativeWind (iOS), node:test (`npm test`), Jest (`apps/native`).

**Spec:** `docs/superpowers/specs/2026-11-28-faster-adding-design.md`

## Global Constraints

- **Required to save:** title, plan (unless Commitment) and a valid time. Weekly stays the default repeat.
- **Editing an existing task** opens its stored values and guesses nothing. The chip and the offer are create-only.
- **No silent title edits.** Typed text is removed from the title only on save, only while its chip is showing.
- **Dated and one-off tasks are never combined**, so a course's per-week checklists survive.
- **Accessibility:**
  - WCAG 2.1 AA in light and dark;
  - tap targets of at least 44px;
  - `prefers-reduced-motion` and Reduce Motion honoured;
  - the chip and the offer announced with `aria-live="polite"` (web) or `accessibilityLiveRegion="polite"` (iOS).
- **Copy:** sentence case, plain and short. Exact strings:
  - `Add {Day list} {time} to your {Title}?`
  - `{Title} already runs {day chips} {time}.`
  - `Open it`
  - `Add days or times`
  - `Make a separate copy`
  - `Only the {time} time`
  - `Combined {n} {Title} tasks into one`
- **Local and private:** no network and no AI in parsing, guessing or combining.
- **Recent behaviour stays working:**
  - strength exercises open with sets and weight, cardio doesn't;
  - the list shows before a plan is picked;
  - Checklist or Steps (`subtaskMode`) works;
  - the footer Save keeps its width and hint.
- **Commits:** as Amritansh Pandey via `-c user.name`/`-c user.email`, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Stage explicit files only. Never stage `AGENTS.md`, `.impeccable/critique/` or `.claude/launch.json`.

## Review Focus

1. **A title that ends in a number but isn't a time** ("Week 1-2", "Sets 3-5", "Chapter 12") gets no chip, and the title is saved unchanged. Owner: Task 1.
2. **A combine that would put two tasks' times over each other on the same day** never happens: both stay separate, and the next load is a no-op (idempotent). Owner: Task 4.
3. **The existing-block offer on a block that's already custom per day** adds Friday's time without changing Monday's or Wednesday's. Owner: Task 3.
4. **Undo right after an automatic combine** restores every original task, with its id and completion history. Owner: Task 5.
5. **A typed time past midnight** ("22-1", "11pm-1am") reads as a block that ends after it starts (schedule-day minutes over 1440), not as invalid. Owner: Task 1.

---

### Task 1: Typed times and days in the title

**Files:**
- Create: `packages/core/lib/taskTiming.ts`, `lib/taskTiming.ts` (one-line re-export, like the other `lib/` shims)
- Test: `tests/taskTiming.test.mjs`

**Interfaces:**
- Produces:
  ```ts
  export interface ParsedTiming {
    /** Title with the matched trailing text removed. Use this only when saving. */
    title: string;
    /** Display times ("6:00 AM"), as Task.startTime/endTime use. */
    startTime?: string;
    endTime?: string;
    days?: DayKey[];
    /** The exact substring matched, for showing and for restoring. */
    matched: string;
  }
  export interface TimingContext { dayStartTime?: string; sleepHours?: number }
  export function parseTaskTiming(title: string, ctx?: TimingContext): ParsedTiming | null
  export function formatTimingChip(p: ParsedTiming): string // "6:00–7:00 AM · Mo We Fr"
  ```

- [ ] **Step 1: Write the failing tests.** In `tests/taskTiming.test.mjs`, import `parseTaskTiming` and `formatTimingChip` from `@/packages/core/lib/taskTiming.ts`, using the resolve hook that `tests/taskFields.test.mjs` already uses.
  - **Ranges** (`ctx = { dayStartTime: "6:00 AM" }`):
    - `"Gym 6-7am"` → title `"Gym"`, 6:00 AM to 7:00 AM
    - `"Gym 6-7"` → 6:00 AM to 7:00 AM
    - `"Read 9-5"` → 9:00 AM to 5:00 PM
    - `"Swim 18:00-19:00"` → 6:00 PM to 7:00 PM
    - `"Run 6pm-7:30pm"` → 6:00 PM to 7:30 PM
    - `"Late 22-1"` → 10:00 PM to 1:00 AM
    - with `dayStartTime: "8:00 AM"`, `"Gym 6-7"` → 6:00 PM to 7:00 PM
  - **Start and length:**
    - `"Gym 6am 45m"` → 6:00 AM to 6:45 AM
    - `"Yoga 7pm for 1h"` → 7:00 PM to 8:00 PM
    - `"Walk 7pm 90min"` → 7:00 PM to 8:30 PM
  - **Days:**
    - `"Gym MWF"` → `["monday","wednesday","friday"]`
    - `"Gym TTh"` → `["tuesday","thursday"]`
    - `"Gym Mon Wed"` → `["monday","wednesday"]`
    - `"Gym mon/wed"` → `["monday","wednesday"]`
    - `"Standup weekdays"` → Monday to Friday
    - `"Reading weekends"` → `["saturday","sunday"]`
    - `"Journal daily"` → all seven days
    - `"Stretch every day"` → all seven days
  - **Combined:** `"Gym 6-7 MWF"` and `"Gym MWF 6-7"` both give title `"Gym"`, the time and the three days.
  - **Not a time or day (returns `null`):**
    - `"Daily standup"`, `"Weekend reading"`, `"Read chapters 6-7 tonight"`
    - `"Run 5k"`, `"Week 1-2"`, `"Sets 3-5"`, `"Chapter 12"`
    - `"Gym M"`, `"Gym F"`, `""`

    **Review Focus 1:** the test named `titles ending in numbers that aren't times stay untouched` asserts `null` for `"Week 1-2"`, `"Sets 3-5"` and `"Chapter 12"`.
  - **Review Focus 5:** `"Late 22-1"` and `"Party 11pm-1am"` give an end after the start; the end displays as `"1:00 AM"`.
  - **Chip:** `formatTimingChip(parseTaskTiming("Gym 6-7 MWF", ctx))` is `"6:00–7:00 AM · Mo We Fr"`. With days only: `"Mo We Fr"`. With a time only: `"6:00–7:00 AM"`.

- [ ] **Step 2: Run the tests and see them fail.** Run `node --experimental-strip-types --test tests/taskTiming.test.mjs`. Expected: FAIL, because the module isn't found.

- [ ] **Step 3: Implement `parseTaskTiming` and `formatTimingChip`.**
  - Read only one trailing run of tokens at the end of the title (time range, start + length, day words, in any order), separated by spaces. Never read words in the middle.
  - Day tokens: a compact string made only of `M Tu W Th F Sa Su` letters with at least two days ("MWF", "TTh"); day names and three-letter forms, separated by space, comma or `/`; `weekdays`, `weekends`, `daily`, `every day`.
  - A bare range with no am/pm:
    1. Take the waking window `resolveWakingWindow(ctx.dayStartTime, ctx.sleepHours)` from `timeline/sleepWindow.ts`.
    2. Try am/am, am/pm, pm/pm and pm/am-next-day in that order.
    3. Pick the first reading whose start is inside the window and whose end is after its start, using schedule-day minutes via `toScheduleDayMinutes`.
    4. If none fits, return `null`.
  - An hour above 23 or a minute above 59 is not a time.
  - Reuse `inputToDisplayTime` for the output.
  - Keep `parseTaskLine` unchanged.

- [ ] **Step 4: Run the tests and see them pass.** Run `node --experimental-strip-types --test tests/taskTiming.test.mjs`. Expected: all pass.

- [ ] **Step 5: Commit.**
  ```bash
  git add packages/core/lib/taskTiming.ts lib/taskTiming.ts tests/taskTiming.test.mjs
  git commit -m "feat(core): read times and days typed at the end of a task title"
  ```

### Task 2: Matching block and guessed defaults

**Files:**
- Create: `packages/core/lib/taskGuess.ts`, `lib/taskGuess.ts` (re-export)
- Modify: `packages/core/lib/scheduleTypes.ts` (`SchedulePreferences.lastTaskPlanId?: string`), and `packages/core/lib/scheduleMigrate.ts` `normalizeSchedulePreferences` (keep it when it's a non-empty string)
- Test: `tests/taskGuess.test.mjs`

**Interfaces:**
- Consumes: `ParsedTiming` (Task 1), only so the caller can strip timing words before matching.
- Produces:
  ```ts
  export interface MatchedBlock { task: Task; days: DayKey[]; perDaySlots: Partial<Record<DayKey, TaskSlot[]>> }
  export function normalizeTitle(title: string): string  // trim, collapse spaces, case-fold
  export function findMatchingBlock(activities: Schedule["activities"], title: string, todayISO: string): MatchedBlock | null
  export interface TaskGuess { planId?: string; categoryId?: string; days?: DayKey[]; slots?: TaskSlot[]; subtasks?: ScheduleEntry[]; source: "match" | "similar" | "last-plan" | "default" }
  export function guessTaskDefaults(schedule: Schedule, title: string, todayISO: string): TaskGuess
  ```

- [ ] **Step 1: Write the failing tests** in `tests/taskGuess.test.mjs`, using small schedules built inline.
  - **Matching block:**
    - `findMatchingBlock` matches `"  gym "` to a weekly task titled "Gym" on Monday and Wednesday, returns both days, and returns `perDaySlots` per day.
    - It ignores one-off tasks (`recurrence.type === "once"`), tasks repeating every 2 weeks, tasks past `activeUntil` or before `activeFrom` relative to `todayISO`, and Commitments.
    - **Tie-break:** two weekly "Gym" tasks; the one on more days wins, then the one with the larger (newer) id.
  - **Guessed defaults:**
    - A title equal to an existing block gives that block's plan, category, days, the first day's slots and its subtasks, with `source: "match"`.
    - **Similar block:** with "Gym" existing, `"Gym legs"` gives only `planId` and `categoryId`, with `source: "similar"`.
    - No match and `preferences.lastTaskPlanId` set to an existing plan gives that plan, with `source: "last-plan"`.
    - Otherwise it gives `plans[0]` with `source: "default"`, and the category whose `icon` equals that plan's `emoji` if there is one.
    - A `lastTaskPlanId` naming a deleted plan is ignored.
  - **Preference normalising:** `migrate()` keeps `lastTaskPlanId: "p1"` and drops `lastTaskPlanId: 5`.

- [ ] **Step 2: Run the tests and see them fail.** Run `node --experimental-strip-types --test tests/taskGuess.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement** `normalizeTitle`, `findMatchingBlock` and `guessTaskDefaults` in `packages/core/lib/taskGuess.ts`.
  - Group by task id across `DAYS`, since one id has a copy per weekday. "Active" uses the task's `activeFrom` and `activeUntil` against `todayISO`.
  - Add the preference field and its normalising.

- [ ] **Step 4: Run the tests and see them pass.** Run `npm test`. Expected: all pass, with no regressions in `tests/scheduleNormalize*` or the schema tests.

- [ ] **Step 5: Commit.**
  ```bash
  git add packages/core/lib/taskGuess.ts lib/taskGuess.ts packages/core/lib/scheduleTypes.ts packages/core/lib/scheduleMigrate.ts tests/taskGuess.test.mjs
  git commit -m "feat(core): guess a new task's plan, category and times from your blocks"
  ```

### Task 3: Add days and times to an existing task

**Files:**
- Modify: `packages/core/lib/taskMutations.ts`
- Test: `tests/taskMutations.addTimes.test.mjs`

**Interfaces:**
- Produces:
  ```ts
  /** Add days and/or time slots to one task, keeping its id, history and per-day times. */
  export function addTimesToTask(taskId: string, additions: Partial<Record<DayKey, TaskSlot[]>>): (prev: Schedule) => Schedule
  /** What addTimesToTask would add, for the offer's wording; empty when nothing is new. */
  export function newTimesForTask(schedule: Schedule, taskId: string, additions: Partial<Record<DayKey, TaskSlot[]>>): Partial<Record<DayKey, TaskSlot[]>>
  ```
  Later tasks also use `duplicateTaskSlot` and `duplicateDay` with unchanged signatures but new behaviour.

- [ ] **Step 1: Write the failing tests.**
  - **A new day:** `addTimesToTask("gym", { friday: [{startTime:"6:00 AM", endTime:"7:00 AM"}] })` on Gym (Monday and Wednesday, 6–7 AM) adds a Friday copy with the same id, the same subtasks and empty completion state. Monday and Wednesday are unchanged.
  - **An extra time:** adding `{ monday: [{ "6:00 PM", "7:00 PM" }] }` makes Monday's copy `slots` hold both times, sorted. Other days are unchanged.
  - **Review Focus 3:** for a block that's already custom per day (Monday 6–7 AM, Wednesday 7–8 AM), adding Friday 5–6 PM leaves Monday's and Wednesday's slots as they were.
  - **Nothing new:** adding a time the day already has is a no-op, and returns the same schedule object.
  - **`newTimesForTask`** returns only what isn't already there.
  - **Copy-drag:** `duplicateTaskSlot(...)` onto a weekday the task already runs on adds a slot to the same id. Onto a new weekday, it adds that day under the same id. In both cases the task count by unique id is unchanged.
  - **Copy a day:** `duplicateDay("monday", ["tuesday"])` gives Tuesday the same ids as Monday. A task already on Tuesday at another time gains Monday's time as an extra slot.
  - **Exception:** a one-off task (`recurrence.type === "once"`) dragged with copy still becomes a separate task, because a one-off belongs to its date.

- [ ] **Step 2: Run the tests and see them fail.** Run `node --experimental-strip-types --test tests/taskMutations.addTimes.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Implement.**
  - Add `addTimesToTask` and `newTimesForTask`.
  - New-day copies are made from any existing copy, through the existing `freshCopy`-style reset, but **keeping the id**.
  - Rewrite `duplicateTaskSlot` and `duplicateDay` on top of `addTimesToTask`, except for one-off tasks.
  - Update the doc comments: "independent copies" no longer applies.

- [ ] **Step 4: Run the tests and see them pass.** Run `npm test`. Expected: all pass. Update any existing `duplicateDay` or `duplicateTaskSlot` test that asserted new ids, to the spec's same-id rule. Name each updated test in the commit message.

- [ ] **Step 5: Commit.**
  ```bash
  git add packages/core/lib/taskMutations.ts tests/
  git commit -m "feat(core): duplicating adds days and times to the same task"
  ```

### Task 4: Combine existing duplicates

**Files:**
- Move: `lib/taskSiblings.ts` → `packages/core/lib/taskSiblings.ts`. Fix its imports to the core files, and leave `lib/taskSiblings.ts` as a re-export.
- Create: `packages/core/lib/combineDuplicates.ts`, `lib/combineDuplicates.ts` (re-export)
- Test: `tests/combineDuplicates.test.mjs` (`tests/taskSiblings.test.mjs` must still pass unchanged)

**Interfaces:**
- Consumes: `canonicalTaskId` and `remapTaskIds` (from the moved `taskSiblings.ts`), and `normalizeTitle` (Task 2).
- Produces:
  ```ts
  export interface CombinedGroup { title: string; count: number; survivorId: string }
  export function combineDuplicateTasks(schedule: Schedule): { schedule: Schedule; combined: CombinedGroup[] }
  ```

- [ ] **Step 1: Write the failing tests.**
  - **Different days:** three weekly "Gym" tasks (same plan, type and category) on Monday 6–7, Wednesday 7–8 and Friday 6–7 become one id. The days are kept with their own times. `combined` is `[{ title: "Gym", count: 3, survivorId: <smallest id> }]`.
  - **Same day:** two such tasks on Monday at 6–7 AM and 6–7 PM become one Monday copy with both slots.
  - **Review Focus 2:** two on Monday at 6–7 and 6:30–7:30 (overlapping) stay separate. A second call returns the same object with `combined: []`.
  - **Different lists:** on a shared day, the tasks stay separate. If one list is empty, they combine and the non-empty list is kept.
  - **Never combined:** a different plan, category or type; one-off tasks; tasks repeating every 2 weeks; dated curriculum sessions (the fixture shape used in `tests/taskSiblings.test.mjs`).
  - **Nothing lost:**
    - `completionHistory` events of the loser now carry `survivorId`, and none are lost;
    - a milestone's `linkedActivities` naming the loser now names the survivor;
    - notes that differ are joined with `"\n\n"` onto the survivor's.
  - **Idempotent and cheap:** a schedule with no duplicates comes back as the same object with `combined: []`, and running it twice gives the same result.

- [ ] **Step 2: Run the tests and see them fail.** Run `node --experimental-strip-types --test tests/combineDuplicates.test.mjs`. Expected: FAIL.

- [ ] **Step 3: Move `taskSiblings.ts` and implement `combineDuplicateTasks`.**
  1. Group weekly tasks by `normalizeTitle`, plan, type and category.
  2. Reject a group if any shared day would overlap (`getSlots`, schedule-day minutes) or carry conflicting non-empty lists.
  3. For each accepted group, build the remap to `canonicalTaskId`, merge per-day records (slots sorted), then apply `remapTaskIds`.
  4. Return the input object when nothing combines.

- [ ] **Step 4: Run the tests and see them pass.** Run `npm test`. Expected: all pass, including `tests/taskSiblings.test.mjs`. Then run `cd apps/native && npx tsc --noEmit -p tsconfig.json`. Expected: no errors.

- [ ] **Step 5: Commit.**
  ```bash
  git add packages/core/lib/taskSiblings.ts lib/taskSiblings.ts packages/core/lib/combineDuplicates.ts lib/combineDuplicates.ts tests/combineDuplicates.test.mjs
  git commit -m "feat(core): combine a block's duplicate tasks into one"
  ```

### Task 5: Web wiring (combine on load, copy and delete)

**Files:**
- Create: `lib/useCombineDuplicates.ts`
- Modify: `components/ScheduleApp.tsx` and `components/ios/IOSScheduleApp.tsx`: call the hook next to `useFinanceLogging(schedule, setSchedule, ready)`, and add a slot option to the delete sheet (`performTaskDelete`, around line 3110 and the actions near line 5125). Mirror this in the PWA shell's delete sheet.
- Test: `tests/useCombineDuplicates.test.mjs`, which tests the pure `planCombineToast`.

**Interfaces:**
- Consumes: `combineDuplicateTasks` (Task 4), and `removeTaskSlot` (existing).
- Produces:
  ```ts
  export function planCombineToast(groups: CombinedGroup[]): string | null // "Combined 3 Gym tasks into one" | "Combined duplicates in 2 blocks"
  export function useCombineDuplicates(schedule: Schedule, setSchedule: (u: (p: Schedule) => Schedule) => void, ready: boolean, notify: (message: string, undo: () => void) => void, undo: () => void): void
  ```

- [ ] **Step 1: Write the failing test.**
  - `planCombineToast([{title:"Gym",count:3,...}])` is `"Combined 3 Gym tasks into one"`.
  - With two groups it's `"Combined duplicates in 2 blocks"`.
  - An empty list gives `null`.
- [ ] **Step 2: Run the test and see it fail.** Run `node --experimental-strip-types --test tests/useCombineDuplicates.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The hook runs once `ready` is true, and again after each schedule change.
  - When `combineDuplicateTasks` returns groups, it applies them through `setSchedule`, which pushes onto the undo stack. It calls `notify` with Undo at most once per page session (a module-level flag).
  - After an Undo it doesn't combine again until the next app launch.
  - **Review Focus 4**, by hand in the browser: Undo restores every original id and completion history.
  - **Delete sheet:** when the deleted record's day has two or more slots and the request carries a `slotIndex`, add an `Only the {time} time` button above "Delete {Day}s only", calling `removeTaskSlot(task.id, day, slotIndex)` with the usual Undo toast. `requestDeleteTask` already accepts a `slotIndex`; pass it from the timeline row's delete.
- [ ] **Step 4: Run the tests and see them pass.** Run `npm test && npx tsc --noEmit -p tsconfig.json`. Expected: all pass.
- [ ] **Step 5: Commit.**
  ```bash
  git add lib/useCombineDuplicates.ts components/ScheduleApp.tsx components/ios/IOSScheduleApp.tsx tests/useCombineDuplicates.test.mjs
  git commit -m "feat(web): combine duplicate blocks on load with Undo; delete just one time"
  ```

### Task 6: Web task form built around "when"

**Files:**
- Modify: `components/task/TaskSheet.tsx`
- Create: `components/task/TimingChip.tsx` and `components/task/ExistingBlockOffer.tsx`, small presentational components
- Modify: `components/ScheduleApp.tsx` and `components/ios/IOSScheduleApp.tsx`:
  - `onDuplicate` becomes `onAddTimes(taskId, additions)` plus `onMakeCopy(data)` (today's copy);
  - pass `onOpenTask(task)` for "Open it";
  - set `preferences.lastTaskPlanId` on create.

**Interfaces:**
- Consumes: `parseTaskTiming` and `formatTimingChip` (Task 1), `guessTaskDefaults` and `findMatchingBlock` (Task 2), `addTimesToTask` and `newTimesForTask` (Task 3).
- Produces these `TaskSheet` props, replacing `onDuplicate`:
  ```ts
  onAddTimes?: (taskId: string, additions: Partial<Record<DayKey, TaskSlot[]>>) => void
  onMakeCopy?: (data: TaskSaveData) => void
  onOpenTask?: (task: Task) => void
  ```

- [ ] **Step 1: Reorder the form** to the spec's layout:
  1. Title;
  2. When: weekday picker, slot editor, and the existing suggestions and chips;
  3. Plan and Category, side by side at `sm:` and up;
  4. the list, when the category's `listLabel !== "Checklist"`, a Session, or the task already has subtasks;
  5. More.

  More holds: Type, `TaskDetailsFields`, Note, Reminder, Repeat mode and active dates, Occurs with, the generic checklist and Checklist or Steps.
  - It's a disclosure, open by default when any field inside has a value.
  - Its summary line names what's set ("More · One-off · note").
  - Remember open or closed in `sessionStorage`, inside try/catch.
  - The footer's save hint becomes a button. Tapping it scrolls to, and focuses, the missing field (title, plan, start time or days), opening More first if the field is inside it.
- [ ] **Step 2: Typed timing** (create only).
  - On every title change, run `parseTaskTiming(title, { dayStartTime, sleepHours })`.
  - When it returns a result and the user hasn't touched time or days since the last parse, set the slots and days and show `TimingChip`, with the chip text and an ✕ button labelled "Undo time from title".
  - ✕ restores the snapshot taken before the parse and turns parsing off until the title is empty.
  - Touching time or days by hand hides the chip and keeps the title text.
  - On save, use `parsed.title` only while the chip is showing.
  - A grid-opened form's time is the snapshot that ✕ restores.
- [ ] **Step 3: Guesses** (create only).
  - About 400 ms after the last title change, or on blur, apply `guessTaskDefaults`, field by field, only to fields the user hasn't touched and the opener didn't pre-fill (`initialPlanId`, `initialStartTime`).
  - Mark guessed fields with a quiet "Suggested" label next to the field label, removed on first touch.
- [ ] **Step 4: Existing-block offer** (create only).
  - From `findMatchingBlock` on the stripped title: when `newTimesForTask` is non-empty, render `Add {Day list} {time} to your {Title}?` with an **Add** button that calls `onAddTimes` and closes the sheet with the toast "Added to {Title}".
  - When it's empty, render `{Title} already runs {days} {time}.` with **Open it**, which calls `onOpenTask(match.task)`.
  - Hide the offer once the plan, category, list, note or type is changed.
- [ ] **Step 5: The copy button** (edit mode) opens a small sheet titled `Add days or times`, with the weekday picker and slot editor. Its primary button calls `onAddTimes`. `Make a separate copy` keeps today's duplicate behaviour.
- [ ] **Step 6: Verify.** Run `npx tsc --noEmit -p tsconfig.json && npm test`. Expected: all pass. Then in the browser at 375×812 and 1280×900 (dev server `task-fields`, port 3013), check:
  - **Typed timing:** "Gym 6-7 MWF" sets 6–7 AM on Mo We Fr, with a chip. ✕ restores. Save stores the title "Gym".
  - **Offer:** typing an existing block's title shows the offer, and Add adds the day with no new task.
  - **Open it:** "Open it" switches the form to editing that task.
  - **Save:** a new block saves from the first screen without scrolling.
  - **Edit mode:** More opens on its own for a task with a note, and nothing is guessed.
  - **Recent behaviour:** strength or cardio sets, the list without a plan, and Save's width all still work.
- [ ] **Step 7: Commit.**
  ```bash
  git add components/task/TaskSheet.tsx components/task/TimingChip.tsx components/task/ExistingBlockOffer.tsx components/ScheduleApp.tsx components/ios/IOSScheduleApp.tsx
  git commit -m "feat(web): task form built around when, typed times, existing-block offer"
  ```

### Task 7: iOS wiring and task form

**Files:**
- Create: `apps/native/src/lib/useCombineDuplicates.ts`, as a one-line re-export of the web hook if it imports cleanly from `@planr/core`. Otherwise, a copy importing `planCombineToast` from core: move `planCombineToast` to `packages/core/lib/combineDuplicates.ts` in that case.
- Create: `apps/native/src/components/task/TimingChip.tsx` and `apps/native/src/components/task/ExistingBlockOffer.tsx`
- Modify:
  - `apps/native/src/components/task/TaskSheet.tsx`, mirroring Task 6 Steps 1–5 with native controls (`SystemPickerSheet` for times, `accessibilityLiveRegion="polite"` on the chip and offer);
  - `apps/native/src/components/ios/IOSScheduleApp.tsx`: the hook next to `useFinanceLogging(schedule, setSchedule, ready)`, `onAddTimes`, `onMakeCopy` and `onOpenTask`, the delete sheet's slot option (around `performTaskDelete`, line ~995), and `lastTaskPlanId` on create.
- Test: `apps/native/__tests__/timingChip.test.tsx`, which renders the chip and asserts its text and that ✕ calls `onUndo`.

**Interfaces:**
- Consumes: Tasks 1–4 through `@planr/core/lib/...`, and Task 5's `planCombineToast`.

- [ ] **Step 1: Write the failing Jest test.** Render `TimingChip` with `label="6:00–7:00 AM · Mo We Fr"`. Expect that text, and that pressing the button labelled "Undo time from title" calls `onUndo` once.
- [ ] **Step 2: Run it and see it fail.** Run `cd apps/native && npx jest __tests__/timingChip.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement** the components, the form restructure, the hook and the shell wiring, as in Tasks 5 and 6.
- [ ] **Step 4: Run the tests and see them pass.** Run `cd apps/native && npx tsc --noEmit -p tsconfig.json && npx jest && npx eslint --quiet src/components/task src/components/ios/IOSScheduleApp.tsx src/lib/useCombineDuplicates.ts`. Expected: all pass.
- [ ] **Step 5: Try it in the simulator.**
  1. Bundle and install over the Release build on iPhone 18 Pro Max (`com.amritansh.planr`), as in earlier sessions: `react-native bundle`, then `hermesc`, then `codesign`, then `simctl install`.
  2. Check the same flows as Task 6 Step 6, and the delete sheet's `Only the {time} time` option.
- [ ] **Step 6: Commit.**
  ```bash
  git add apps/native/src apps/native/__tests__/timingChip.test.tsx
  git commit -m "feat(native): task form built around when, typed times, existing-block offer, combine and slot delete"
  ```

### Task 8: Whole-branch check

**Files:** none new.

- [ ] **Step 1: Run everything.**
  - Web: `npx tsc --noEmit -p tsconfig.json && npm test`
  - iOS: `cd apps/native && npx tsc --noEmit -p tsconfig.json && npx jest`
  - Worker: `npm --prefix worker test` (in the main folder if this worktree lacks `worker/node_modules`)

  Expected: all pass.
- [ ] **Step 2: Combine on real-shaped data.**
  1. Seed the dev server with a schedule holding three separate "Gym" weekly tasks at different times.
  2. Reload. Expect one Gym task and the toast.
  3. Press Undo. Expect three again, each with its history.
- [ ] **Step 3: Report** what passed, what wasn't checked, and the branch name. Don't push, merge or deploy without the user's go-ahead.
