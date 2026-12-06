# Task Sheet Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the "new task" sheet on web and iOS as rows with sub-pages, matching the mockups. Add category groups, all-day tasks, daily/monthly repeats, "End after N", and a Details row with a task-page card for category fields.

**Architecture:** A pure `taskDraft` module in `packages/core/lib/taskDraft/` owns the form state shape, load and save, row chips, validation and smart fill. Both `TaskSheet`s become thin pagers over it. Data-model additions (`parentId`, `allDay`, new recurrence types) land in core first, with tests, then in the UI.

**Tech Stack:**
- Core: TypeScript, tested with `node --test` (`tests/*.test.mjs`, which use a `registerHooks` resolver; copy the header from `tests/taskGuess.test.mjs`).
- Web: Next.js / React with Tailwind.
- iOS: React Native 0.87, tested with Jest and `react-test-renderer` (`apps/native/__tests__`).

**Spec:** `docs/superpowers/specs/2026-11-30-task-sheet-redesign-design.md`

## Global Constraints
- **Typecheck:** both `npx tsc --noEmit -p tsconfig.json` at the root and the same in `apps/native` must pass after every task that touches TypeScript.
- **Tests:** `npm test` (root) and `npx jest` (`apps/native`) stay green.
- **Accessibility:**
  - every tap target is ≥44px;
  - WCAG 2.1 AA contrast in light and dark;
  - with `prefers-reduced-motion` / `useReducedMotion`, sub-pages swap with no slide.
- **Visual language:** follow DESIGN.md. The chips, row cards, segmented controls and dashed "+ Add new time slot" button follow the mockups. Sharp and calm; no gamified flourishes.
- **iOS title field:** the native title `TextInput` stays **uncontrolled** (see `apps/native/__tests__/taskSheetTitle.test.tsx`), and that test must still pass.
- **Commits:**
  - author with `git -c user.name="Amritansh Pandey" -c user.email="amritansh.pandey6@gmail.com" commit`;
  - stage explicit files only;
  - never stage `AGENTS.md`, `.impeccable/critique/` or `.claude/launch.json`;
  - end every message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Never push, merge or deploy.
- **Copy:**
  - "New task" / "Edit task";
  - type lines:
    - Task: "Something to get done. Check it off when it is."
    - Session: "Time you'll spend on something, step by step."
    - Commitment: "Time that's taken. Blocks the calendar, never tracked."
  - row titles: "Plan & category", "Day allocation" (then "Schedule" once it's set), "Details", "Subtasks" ("Steps" for a session), "More";
  - buttons: "Create task" / "Save changes".
- **Out of scope:** per-occurrence detail values.

## Review Focus
1. **Editing an existing per-day task (different times Mon vs Sat).** It must open in Custom with one group per distinct slot set, and save back unchanged. Pinned in Task 1 (`round-trips per-day slots as groups`).
2. **The title's typed time vs a guessed time.** Typed text wins. Clearing the text restores what came before. Pinned in Task 3 (`typed time beats guess and undo restores`).
3. **Monthly on the 31st in a 30-day month or February.** It lands on the month's last day. Pinned in Task 9 (`monthly 31st falls back to last day`).
4. **"After N" combined with a weekly interval of 2.** The end date is the N-th real occurrence, not N weeks. Pinned in Task 2 (`after N respects interval`).
5. **Deleting a category group that has types under it.** The children become top-level, and tasks keep their category. Pinned in Task 7 (`deleting a group lifts its children`).

---

## Phase 1 — Core draft module

### Task 1: Draft type, load and save, custom groups

**Files:**
- Create: `packages/core/lib/taskDraft/types.ts`, `packages/core/lib/taskDraft/io.ts`, `packages/core/lib/taskDraft/groups.ts`, `packages/core/lib/taskDraft/index.ts`
- Create: `lib/taskDraft.ts` (re-exports `@planr/core/lib/taskDraft`, following the pattern of `lib/taskGuess.ts`)
- Modify:
  - `components/task/TaskSheet.tsx` and `apps/native/src/components/task/TaskSheet.tsx`: delete their local `TaskSaveData` and import it from core;
  - `components/ScheduleApp.tsx` and the native host (`apps/native/src/components/ios/IOSScheduleApp.tsx`): imports only.
- Test: `tests/taskDraft.test.mjs`

**Interfaces (produced):**
```ts
export type ScheduleMode = "once" | "repeat" | "range" | "custom";
export type RepeatEvery = { unit: "day"; interval: number } | { unit: "week"; interval: number } | { unit: "month" };
export type RepeatEnd = { kind: "never" } | { kind: "on"; dateISO: string } | { kind: "after"; count: number };
export interface DraftSlot { startTime: string; endTime: string }        // display format "06:30 AM"
export interface DayGroup { id: string; days: DayKey[]; allDay: boolean; slots: DraftSlot[] }
export interface DraftSchedule {
  mode: ScheduleMode;
  dateISO: string;              // once: the date; repeat/range: the start/anchor
  untilISO?: string;            // range end
  days: DayKey[];               // repeat (week unit) / range weekdays
  rangeWeekdaysOn: boolean;     // range: "Repeat within range"
  every: RepeatEvery;
  end: RepeatEnd;
  allDay: boolean;
  slots: DraftSlot[];
  groups: DayGroup[];           // custom only
  touched: boolean;             // row shows "Schedule" chips once true
}
export interface TaskDraft {
  taskType: TaskTypeValue; title: string; planId: string; categoryId: string;
  schedule: DraftSchedule; details: Record<string, string>; subtasks: SubtaskDraft[];
  subtaskMode: SubtaskMode | null; note: string; reminderLead?: number; streak: boolean; stepBuffer?: number;
  guessed: Set<"plan" | "category" | "time" | "days" | "list">;
}
export interface TaskSaveData { /* moved verbatim from components/task/TaskSheet.tsx, plus: */ perDayAllDay?: Partial<Record<DayKey, boolean>>; }
export function emptyDraft(opts: { activeDay: DayKey; todayISO: string; planId?: string }): TaskDraft;
export function draftFromTask(task: Task, weekdayCopies: Partial<Record<DayKey, Task>>, todayISO: string): TaskDraft;
export function draftToSave(draft: TaskDraft, ctx: { taskId?: string; plans: Plan[]; dayStartTime?: string; dayEndTime?: string }): TaskSaveData;
export function groupsFromPerDay(perDay: Partial<Record<DayKey, { slots: DraftSlot[]; allDay: boolean }>>): DayGroup[];
export function perDayFromGroups(groups: DayGroup[]): { days: DayKey[]; perDaySlots: Partial<Record<DayKey, TaskSlot[]>>; perDayAllDay: Partial<Record<DayKey, boolean>> };
```
- **Mapping in `draftToSave`:**
  - once → `recurrence {type:"once"}` and the date's weekday;
  - repeat/week, interval 1 → no recurrence, `repeatDays = days`;
  - interval >1 → `weekly` with an anchor;
  - range → `activeFrom`/`activeUntil`, plus days (all 7 when `rangeWeekdaysOn` is false);
  - custom → `perDaySlots`.
- **The reverse in `draftFromTask`:** a task whose weekday copies have differing slots loads as `custom`. Day and month units are added in Task 9; for now `every.unit` is always "week".

- [ ] **Step 1: Write failing tests** in `tests/taskDraft.test.mjs`:
  - `emptyDraft defaults to once on today with no slots`;
  - `once saves recurrence once on the date's weekday`;
  - `weekly interval 2 saves anchor`;
  - `range with weekdays off saves all 7 days and the window`;
  - `round-trips per-day slots as groups`: Mon/Wed/Fri at 6:30–7:15 and Sat at 8–9 load as 2 groups, and `draftToSave` returns the same `perDaySlots`;
  - `groupsFromPerDay merges days with equal slots` (order Mon→Sun).
- [ ] **Step 2:** `npm test -- --test-name-pattern=taskDraft`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement the files above. Move the conversion logic out of the web `handleSave` (TaskSheet.tsx ~834–918) and the edit-load effect (~400–470) rather than rewriting it.
- [ ] **Step 4:** Run the tests and both typechecks. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): task draft model with load/save and day groups`.

### Task 2: End repeat "After N", chips, summary, validation

**Files:** Create `packages/core/lib/taskDraft/summary.ts`, `packages/core/lib/taskDraft/validate.ts`. Modify `io.ts`. Test: `tests/taskDraft.test.mjs`.

**Interfaces:**
```ts
export function endAfterToUntil(start: string, every: RepeatEvery, days: DayKey[], count: number): string; // ISO of the N-th occurrence
export type Chip = { label: string; tone?: "category"; color?: AccentColor; icon?: string; guessed?: boolean };
export function planChips(d: TaskDraft, plans: Plan[], categories: TaskCategory[]): Chip[];
export function scheduleChips(d: TaskDraft): Chip[];     // e.g. ["12/04/26 – 23/05/26","1 month","6:30 AM – 7:15 AM","45 min"]
export function scheduleSummary(d: TaskDraft): { title: string; line: string }; // {"12 May – 12 Jun, 2026","Every Tue, Thu · 2 time slots"}
export function detailChips(d: TaskDraft, template: TaskFieldTemplate | null): Chip[]; // ≤3 + "+N"
export function subtaskChips(d: TaskDraft): Chip[];      // ["8 subtasks","Checklist"]
export function moreChips(d: TaskDraft): Chip[];
export function validateDraft(d: TaskDraft): { ok: true } | { ok: false; missing: "title" | "schedule" | "slots" | "range" };
```
- `draftToSave` turns `end.kind === "after"` into `activeUntil = endAfterToUntil(...)`.
- `end.kind === "on"` becomes `activeUntil = dateISO`.
- All-day schedules need no slots.

- [ ] **Step 1: Failing tests:**
  - `after N respects interval`: weekly, interval 2, Tue/Thu, from Tue 2026-12-01, count 3 → `2026-12-15`.
  - `after N daily`: day ×1, count 5 from 2026-12-01 → `2026-12-05`.
  - `scheduleChips range` reads `["12/05/26 – 12/06/26","1 month","6:30 AM – 7:15 AM","45 min"]` for a 12 May–12 Jun range with one slot. (Date chip format: `dd/MM/yy`. Span: whole months when the end is the same day-of-month, otherwise "N weeks" or "N days".)
  - `scheduleSummary range` → `{title:"12 May – 12 Jun, 2026", line:"Every Tue, Thu · 2 time slots"}`.
  - `custom summary counts groups` → title `"2 schedule groups"`.
  - `validate needs title`.
  - `validate needs a slot unless all day`.
  - `validate rejects range end before start`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Reuse `formatTimeRange`/`parseTimeToMinutes` from `timeUtils.ts`.
- [ ] **Step 4:** Run → PASS. Typecheck.
- [ ] **Step 5:** Commit: `feat(core): draft chips, summary, validation and end-after-N`.

### Task 3: Smart fill on the draft

**Files:** Create `packages/core/lib/taskDraft/smartFill.ts`. Test: `tests/taskDraft.test.mjs`.

**Interfaces:**
```ts
export interface FillSnapshot { schedule: DraftSchedule; planId: string; categoryId: string; subtasks: SubtaskDraft[]; guessed: TaskDraft["guessed"] }
export function applyTiming(d: TaskDraft, parsed: ParsedTiming | null, before: FillSnapshot | null): { draft: TaskDraft; before: FillSnapshot | null };
export function applyGuess(d: TaskDraft, guess: TaskGuess, touched: ReadonlySet<string>): { draft: TaskDraft; before: FillSnapshot };
export function undoFill(d: TaskDraft, before: FillSnapshot): TaskDraft;
```
- **Rules,** the same as today's web sheet (TaskSheet.tsx ~944–1110):
  - never overwrite a field in `touched`;
  - typed timing beats a guess's slots;
  - a guess with `uniform === false` becomes a `custom` schedule using `groupsFromPerDay`;
  - guessed fields are added to `draft.guessed`.

- [ ] **Step 1: Failing tests:**
  - `typed time beats guess and undo restores`: a guess sets 7–8 AM; the title "Run 6:30am" sets 6:30; clearing the timing restores 7–8 AM.
  - `guess fills plan and category and marks them guessed`.
  - `touched plan is not overwritten`.
  - `non-uniform guess becomes custom groups`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `feat(core): smart fill (title timing + guesses) on the draft`.

## Phase 2 — New sheet

### Task 4: Web sheet — shell, main page, Plan & category, Day allocation

**Files:**
- Create `components/task/sheet/`:
  - `SheetPager.tsx`: a page stack with a slide, or no slide under reduced motion; sizes as a bottom sheet on phone and a centred dialog at md+;
  - `RowCard.tsx`: icon, title, subtitle or chips, chevron; a ≥44px button;
  - `ChipList.tsx`;
  - `MainPage.tsx`;
  - `PlanCategoryPage.tsx`;
  - `DayAllocationPage.tsx`;
  - `TimeSlotEditor.tsx`: duration chips 15m/30m/45m/1h/Custom; "Free today" from `findAvailableSlots`/`suggestSlots`; "Start at"; Cancel/Save;
  - `DayGroupCard.tsx`;
  - `EndRepeat.tsx`.
- Modify `components/task/TaskSheet.tsx`: replace the body with draft state plus the pager. Keep the props interface unchanged so `ScheduleApp.tsx` doesn't change, except for passing `perDayAllDay` later. Remove the dead markup and helpers.

**Interfaces:** consumes everything from Tasks 1–3. Sub-pages take `(draft, onCommit(draft), onBack)` and work on a local copy until Save.

- **Behaviour:**
  - the segmented control switches `taskType`;
  - "Commitment" hides category, Details and Subtasks and renames the row "Plan";
  - the button is disabled when `validateDraft` fails, and tapping the disabled area focuses the missing part (today's `focusMissing`);
  - edit mode keeps delete, duplicate, "this occurrence / all" and the existing-block offer, moved into the footer and More.
- Day allocation: Repeat shows Week units only until Task 10 adds Day and Month. All day is hidden until Task 8.

- [ ] **Step 1:** Implement the components.
- [ ] **Step 2:** Root typecheck, and `npm test` (core is unaffected).
- [ ] **Step 3: Browser check:**
  - `preview_start` with the web dev config, at 375×812 and desktop;
  - create a Once task, a Repeat Tue/Thu task with 2 slots and End After 4, a Range task, and a Custom task with 2 groups;
  - reopen each in edit: values round-trip and the row chips match;
  - type "Run 6:30am": the Schedule chip shows 6:30 with the guessed mark;
  - light and dark;
  - screenshot each mockup state.
- [ ] **Step 4:** Commit: `feat(web): row-based task sheet with plan & category and day allocation pages`.

### Task 5: Web — Details, Subtasks and More pages, task-page Details card

**Files:**
- Create `components/task/sheet/DetailsPage.tsx`, which reuses and restyles `TaskDetailsFields`:
  - select and tracker fields as pills;
  - minutes as duration chips;
  - number, money and percent with a unit suffix;
  - strength sets and weight first, via `showsStrengthFields`.
- Create `SubtasksPage.tsx`, which wraps the existing `SubtaskDraftRow` list, dnd and paste-list code moved from TaskSheet.
- Create `MorePage.tsx`: note, reminder, streak, and step buffer for sessions.
- Modify `components/activity/TaskDetailView.tsx`:
  - a "Details" card, a 2-column label/value grid from `filledFields` and `formatFieldValue`;
  - "Add details" when the category has a template but nothing is filled. It calls the existing edit callback with `initialPage: "details"`; add `initialPage?: "details"` to `TaskSheetProps`.

- [ ] **Step 1:** Implement.
- [ ] **Step 2:** Typecheck and `npm test`.
- [ ] **Step 3: Browser check:**
  - a category with custom fields (one of each type) fills in, and the row chips show the first 3 plus "+N";
  - the task page shows the card and hides empty fields;
  - "Add details" opens the Details page;
  - Strength shows sets and weight first;
  - phone and desktop, light and dark.
- [ ] **Step 4:** Commit: `feat(web): details, subtasks and more pages; task page details card`.

### Task 6: iOS — the same sheet

**Files:**
- Create `apps/native/src/components/task/sheet/`, mirroring Tasks 4–5:
  - `SheetPager.tsx` uses `Animated` translateX, which becomes an instant swap under `AccessibilityInfo.isReduceMotionEnabled`;
  - `RowCard.tsx`, `MainPage.tsx`, `PlanCategoryPage.tsx`, `DayAllocationPage.tsx`, `TimeSlotEditor.tsx`, `DayGroupCard.tsx`, `EndRepeat.tsx`, `DetailsPage.tsx`, `SubtasksPage.tsx`, `MorePage.tsx`.
- Modify `apps/native/src/components/task/TaskSheet.tsx` (props unchanged, plus `initialPage`) and `apps/native/src/components/activity/TaskDetailView.tsx` (Details card).
- Test: create `apps/native/__tests__/taskSheetPages.test.tsx`; keep `taskSheetTitle.test.tsx` passing.

- [ ] **Step 1: Failing Jest tests:**
  - `create button disabled until title`;
  - `opening Day allocation and saving Once shows Schedule chips`;
  - `back discards sub-page changes`;
  - `commitment hides category and subtasks rows`;
  - `details row appears only for a category with fields`.
  - Find elements by `accessibilityLabel` or `testID`.
- [ ] **Step 2:** `cd apps/native && npx jest taskSheet`. Expected: FAIL.
- [ ] **Step 3:** Implement. The title `TextInput` stays uncontrolled.
- [ ] **Step 4:** `npx jest` and the native typecheck. Expected: PASS.
- [ ] **Step 5: Simulator:**
  - build from the worktree after cloning `ios/Pods`, `ios/build/generated` and `.xcode.env.local` from the main checkout (`cp -Rc`);
  - `attach` to iPhone 18 Pro, `launch` `com.amritansh.planr`;
  - run the same flows as Task 4, Step 3, and take screenshots.
- [ ] **Step 6:** Commit: `feat(native): row-based task sheet and task page details card`.

## Phase 3 — Category groups

### Task 7: Core — `parentId`

**Files:**
- Modify `packages/core/lib/scheduleTypes.ts` (`TaskCategory.parentId?: string`) and `packages/core/lib/taskCategories.ts`.
- Modify the category normalizer: find it with `grep -rn "fieldKind" packages/core/lib/scheduleNormalize.ts packages/core/lib/scheduleMigrate.ts`. It drops a `parentId` that points to a missing category, to itself, or to a child (one level only).
- Test: `tests/taskCategoryGroups.test.mjs`.

**Interfaces:**
```ts
export function topLevelCategories(all: readonly TaskCategory[]): TaskCategory[];
export function childrenOf(all: readonly TaskCategory[], parentId: string): TaskCategory[];
export function groupOf(all: readonly TaskCategory[], categoryId: string): { group: TaskCategory; type: TaskCategory | null } | null;
export function canBeParent(all: readonly TaskCategory[], id: string, childId: string): boolean;
export function removeCategoryLiftingChildren(all: TaskCategory[], id: string): TaskCategory[];
```

- [ ] **Step 1: Failing tests:**
  - `topLevel excludes children`;
  - `groupOf returns group and type`;
  - `parent of a child is rejected`;
  - `normalizer drops dangling parentId`;
  - `deleting a group lifts its children`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement, and use `removeCategoryLiftingChildren` wherever categories are deleted today (`grep -rn "canDeleteCategory" components apps/native/src`).
- [ ] **Step 4:** Run → PASS. Typecheck.
- [ ] **Step 5:** Commit: `feat(core): category groups (one level)`.

### Task 7b: UI — Type pills and "Group under"

**Files:**
- Modify both `PlanCategoryPage.tsx` files:
  - the grid shows `topLevelCategories`;
  - selecting a group with children shows "Type (<group title>)" pills;
  - the stored `categoryId` is the type, or the group when there are no children or no type is picked;
  - `planChips` shows the type chip in its colour.
- Modify both `components/category/CategorySheet.tsx` and `apps/native/src/components/category/CategorySheet.tsx`: a "Group under" picker (None + `canBeParent` candidates).
- Modify both `CategoryManager.tsx`: show children indented under their group.

- [ ] **Step 1:** Add a Jest test, `type pills appear for a group with children`, to `taskSheetPages.test.tsx`. Run it → FAIL.
- [ ] **Step 2:** Implement web and native.
- [ ] **Step 3:** Run Jest, `npm test` and both typechecks → PASS.
- [ ] **Step 4:** Browser and simulator: group Cardio and Yoga under Health in Settings; the sheet shows Type (Health); the task's chip is coloured Cardio.
- [ ] **Step 5:** Commit: `feat: category groups in settings and Type pills in the task sheet`.

## Phase 4 — All day

### Task 8: Core — `allDay`

**Files:**
- Modify:
  - `scheduleTypes.ts`: `Task.allDay?: true`;
  - `scheduleNormalize.ts`: keep it only when `true`;
  - `taskMutations.ts`: `updateTaskPerDay(..., perDayAllDay?)` writes the flag per copy;
  - `capacityModel.ts`, `overview.ts`, `dayBreakdown.ts`: exclude all-day tasks from planned minutes;
  - `availableSlots.ts`: they don't block;
  - `reminders.ts` (`collectRemindersFor`): fire at day start, with lead ignored;
  - `combineDuplicates.ts`: never combine all-day with timed;
  - `taskDraft/io.ts`: allDay is saved with `startTime`/`endTime` set to the day start/end from `ctx`.
- Test: `tests/allDay.test.mjs`.

- [ ] **Step 1: Failing tests:**
  - `all-day task adds no planned minutes`;
  - `all-day task leaves the day free in findAvailableSlots`;
  - `all-day reminder fires at day start`;
  - `updateTaskPerDay sets allDay per weekday`;
  - `draft all day saves day bounds and flag`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. Audit every other reader with `grep -rln "parseTimeToMinutes(.*startTime" packages/core/lib`, and add an `allDay` skip wherever a duration is summed.
- [ ] **Step 4:** Run all tests and typechecks → PASS.
- [ ] **Step 5:** Commit: `feat(core): all-day tasks`.

### Task 8b: UI — All-day toggle and timeline strip

**Files:**
- Modify the Day allocation pages and `DayGroupCard` on both platforms: an "All day" toggle (subtitle "The task lasts the whole day."), which hides Time slots when on.
- Modify the web timeline host in `components/ScheduleApp.tsx`, beside the `RitualStrip` usage: a new `components/timeline/AllDayStrip.tsx` holds chip buttons that open the task; all-day tasks are excluded from the hour grid; the same goes for `components/desktop/WeekGrid.tsx`.
- Modify native `apps/native/src/components/ios/IOSScheduleApp.tsx`: a new `ios/IOSAllDayStrip.tsx`.
- Modify Focus (web `components/focus/`, native `apps/native/src/components/focus/`): no countdown for all-day; the timer counts up.
- Pass `perDayAllDay` through the hosts' save handlers to `updateTaskPerDay`.

- [ ] **Step 1:** Jest test, `all day toggle hides time slots and enables Create`. Run → FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Jest, `npm test` and typechecks → PASS.
- [ ] **Step 4:** Browser and simulator: create an all-day task; it shows in the strip and not in the hours; Focus counts up; light and dark.
- [ ] **Step 5:** Commit: `feat: all-day tasks in the sheet, timeline strip and focus`.

## Phase 5 — Day and month repeats

### Task 9: Core — `daily` and `monthly` recurrence

**Files:**
- Modify:
  - `scheduleTypes.ts`: `TaskRecurrence` gains `{ type: "daily"; interval: number; anchorISO: string }` and `{ type: "monthly"; dayOfMonth: number; anchorISO: string }`;
  - `taskOccurrence.ts`, `isTaskScheduledOn`:
    - daily: `daysBetween(anchor, date) >= 0 && % interval === 0`;
    - monthly: `date >= anchor`, and the day equals `min(dayOfMonth, lastDayOfMonth)`;
  - the normalizer: validate the new shapes and drop invalid ones;
  - `taskDraft/io.ts`: the day and month units save with `repeatDays` = all 7 days; `draftFromTask` reads them back;
  - `endAfterToUntil`: handles both.
- Audit with `grep -rn "recurrence" packages/core/lib components apps/native/src | grep -v test`. Each reader that switches on `type` handles the new ones: `combineDuplicates` must not merge a daily/monthly task across buckets; check `taskSiblings` and `builderChecks` too.
- Test: `tests/recurrenceDayMonth.test.mjs`.

- [ ] **Step 1: Failing tests:**
  - `every 2 days from anchor`;
  - `monthly 31st falls back to last day` (2027-02-28 yes, 2027-03-01 no, 2026-12-31 yes);
  - `monthly not before anchor`;
  - `draft round-trips month unit`;
  - `after N monthly` (count 3 from 2026-12-15 → 2027-02-15);
  - `combineDuplicates leaves a daily task alone`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run all tests and typechecks → PASS.
- [ ] **Step 5:** Commit: `feat(core): daily and monthly repeats`.

### Task 10: UI — the "Repeat every" dropdown

**Files:** Modify both `DayAllocationPage.tsx`:
- the dropdown offers Day, Week, 2 weeks, 3 weeks, 4 weeks, Month;
- the weekday circles show only for week units;
- Month shows "Day {n} of the month" from the start date, with a date row to change it.

- [ ] **Step 1:** Jest test, `month repeat shows day of month and hides weekdays`. Run → FAIL.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Jest, `npm test` and typechecks → PASS.
- [ ] **Step 4:** Browser and simulator: a monthly task on the 31st appears on 31 Dec and 28 Feb; every 2 days lands correctly on the week view.
- [ ] **Step 5:** Commit: `feat: day and month repeat in the task sheet`.

## Phase 6 — Focus and final checks

### Task 11: Focus details chips (conditional)

- [ ] **Step 1:** `git branch --merged main | grep focus-mode`.
  - **Merged:** rebase only if the user approves. Otherwise add `focusContextFields`, exactly as on `feat/focus-mode` (`taskFields.ts`: `filledFields(...).filter(def.role !== "duration" && def.type !== "tracker").slice(0,3)`), with the test `focusContextFields skips duration and tracker, max 3` in `tests/taskFields.test.mjs`. Then render up to 3 chips under the Focus title on both platforms.
  - **Not merged:** add only the core function and its test, and write a hand-over note in the shared notes folder about the Focus UI.
- [ ] **Step 2:** Tests and typechecks → PASS.
- [ ] **Step 3:** Commit: `feat(core): focusContextFields for Focus details`.

### Task 12: Whole-branch verification
- [ ] Run both typechecks, `npm test` and `npx jest`, all green, and paste the summaries.
- [ ] Browser, at 375 and desktop, light and dark: every mockup state (1–8), plus edit round-trips, Details, the all-day strip, category groups and monthly. Check contrast with the dev tools' contrast check on chips and disabled buttons.
- [ ] Simulator: the same flows on iPhone 18 Pro, plus reduced motion (Settings → Accessibility) swapping pages with no slide.
- [ ] Leave the branch unpushed and report.

---

## Addendum: subtask fields per category (user request, 2026-12-05; see the spec addendum)

### Task 7c: Core — subtask building blocks per category

**Files:**
- Modify `packages/core/lib/scheduleTypes.ts`: `TaskCategory.subtaskFields?: SubtaskFieldKey[]`.
- Modify `packages/core/lib/taskFields.ts`.
- Modify the category normalizer in `scheduleMigrate.ts` and the whitelist in `scheduleSchema.ts`, next to `parentId`.
- Test: `tests/subtaskFields.test.mjs`.

**Interfaces:**
```ts
export type SubtaskFieldKey = "time" | "setsReps" | "weight" | "rest" | "progression" | "quantity" | "cost" | "detail" | "info" | "deadline";
export const SUBTASK_FIELDS: ReadonlyArray<{ key: SubtaskFieldKey; label: string }>; // labels: Time, Sets & reps, Weight, Rest, Increase over time, Quantity, Cost, Detail, Info, Deadline
export function defaultSubtaskFields(category: Pick<TaskCategory,"title"|"icon"|"fieldKind"|"customFields"> | null | undefined): SubtaskFieldKey[];
export function subtaskFieldsFor(category: … | null | undefined): SubtaskFieldKey[];      // stored list when present, else defaults
export function filledSubtaskFields(entry: ScheduleEntry): SubtaskFieldKey[];             // which blocks hold a value
export function visibleSubtaskFields(categoryFields: readonly SubtaskFieldKey[], entry: ScheduleEntry, added?: readonly SubtaskFieldKey[]): SubtaskFieldKey[]; // union, in SUBTASK_FIELDS order
export function normalizeSubtaskFields(raw: unknown): SubtaskFieldKey[] | undefined;     // dedupe, drop unknown keys, drop "progression" without "setsReps"
```
- **Which entry fields each block fills:**
  - time → `timeMinutes`;
  - setsReps → `targets.sets` / `targets.reps`;
  - weight → `targets.weight`;
  - rest → `restSeconds`;
  - progression → `progression`;
  - quantity → `quantity`;
  - cost → `cost`;
  - detail → `duration` (the free-text detail);
  - info → `info`;
  - deadline → `deadline`.
- Check `SubtaskTargets` in `subtaskTargets.ts` for the real field names.

- [ ] **Step 1: Failing tests:**
  - `strength defaults include sets, weight, rest, progression`;
  - `cardio defaults to time only`;
  - `cooking defaults to quantity`;
  - `shopping defaults to quantity and cost`;
  - `stored list wins over defaults`;
  - `filled fields always visible` (an entry with a deadline under a Time-only category → time and deadline visible);
  - `added fields visible`;
  - `normalize drops progression without setsReps and unknown keys`;
  - `migrate keeps subtaskFields`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement. `TaskFieldTemplate.itemFields` stays for back-compat. `defaultSubtaskFields` derives quantity and cost from it.
- [ ] **Step 4:** Run tests and both typechecks → PASS.
- [ ] **Step 5:** Commit: `feat(core): subtask fields per category`.

### Task 7d: UI — subtask row shows the category's fields, "+ Add field", Settings toggles

**Files:**
- Modify both `SubtaskDraftRow.tsx`, web (`components/task/`) and native (`apps/native/src/components/task/`):
  - replace the `itemFields`/`showStrength` props with `fields: SubtaskFieldKey[]` (the category's list, from `subtaskFieldsFor`);
  - render the name plus `visibleSubtaskFields(fields, entry, added)`;
  - the "Increase over time" block shows only when `progression` is visible, and stays collapsed until turned on;
  - a compact "+ Add field" opens a small menu of the blocks not shown, and adding one puts it into that row's local `added`;
  - removing a value from an added field doesn't hide it until the page re-opens.
- Modify both `sheet/SubtasksPage.tsx` to pass `fields` (`taskType === "task"`; sessions keep Time for steps).
- Modify both `CategorySheet.tsx`: a "Subtask fields" section of toggles (`SUBTASK_FIELDS`).
  - It starts from `subtaskFieldsFor(category)` and stores the list only once the user changes a toggle.
  - "Increase over time" is disabled with the hint "Needs Sets & reps" until Sets & reps is on.
- Anything else reading `showStrength`/`itemFields` for subtask rows (grep both apps) moves to the new API. The Focus rest timer and progression stay keyed on the entry's own data, not the category list.
- Test: Jest, in `apps/native/__tests__/taskSheetPages.test.tsx` or a new `subtaskRow.test.tsx`.

- [ ] **Step 1: Failing Jest tests:**
  - `a Time-only category row shows name and time only` (no Sets, Detail, Info or Deadline);
  - `a strength row shows sets, reps, weight and rest`;
  - `+ Add field adds a deadline to one row`;
  - `a filled deadline shows even when the category hides it`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement web and native.
- [ ] **Step 4:** Jest, `npm test` and both typechecks → PASS.
- [ ] **Step 5:** Browser and simulator:
  - a Workout task row shows strength fields;
  - a Study task row shows only name and time;
  - "+ Add field" → Deadline works;
  - Settings toggles change what new rows show.
- [ ] **Step 6:** Commit: `feat: subtask rows show their category's fields`.
