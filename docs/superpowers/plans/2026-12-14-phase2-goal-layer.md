# Phase 2 Goal Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every active goal shows how far along it is and whether this week's work keeps it on pace, through a goal page, a count target on milestones, a guided Weekly Review, three coach rules, clear streak rules, CSV export and a beta measurement script.

**Architecture:** All rules are pure functions in `packages/core/lib` (new files: `consistency/wcu.ts`, `consistency/routineStreak.ts`, `goalPage.ts`, `goalTemplates.ts`, `weeklyReview.ts`, `intelligence/coachGate.ts`, `csvExport.ts`, `betaMetrics.ts`), tested with node:test. Web (`components/`) and native (`apps/native/src/components/`) screens are thin ports of each other over those functions. One `MODEL_VERSION` bump (Task 1) carries every Phase 2 field.

**Tech Stack:** TypeScript, Next.js static export + Tailwind (web), React Native + NativeWind (iOS), node:test (core), Jest (native).

**Spec:** `docs/superpowers/specs/2026-12-14-phase2-goal-layer-design.md` (built on `docs/superpowers/specs/2026-12-13-core-model-design.md`).

## Preconditions (read before Task 1)

Phase 2 is written against the shape core model steps M1 to M4 produce. Do not start until M4 is merged to `main`. Task 0 checks that these names exist. If any is named differently, update this plan's Interfaces blocks to the real names before going on, and say so in the first commit message.

- `schedule.routines: Routine[]`, `Routine { id, title, icon, color, goalId?, sortOrder, archived? }`
- `Task.routineId?`, `Task.planId: string` where `""` means no plan (M1, merged), `Task.amount? { target, unit, quickAmounts? }`
- `TaskCompletionEvent.completionType` includes `"log"`, with `amount?`
- `Goal.target? = { kind: "metric", trackerId, value, direction } | { kind: "done" }`, `ProgressTracker.goalId?`
- `packages/core/lib/health.ts` (M4 plan): `type Health = "not_started" | "on_pace" | "behind" | "off_track" | "done"`, `goalHealth(schedule, goal, todayISO): HealthReading`, `milestoneHealthOf`, `planHealth`
- `isTaskExpected()` honouring paused goals (pause cascade)
- Routine streak functions re-pointed to routine tasks (`lib/consistency/calculateRitualStreak.ts` or its successor)

## Global Constraints

- Design principles (CLAUDE.md, PRODUCT.md): execution over planning theater; progress feels earned, not gamified (no XP, badges, confetti); energetic but calm; local-first and instant.
- WCAG 2.1 AA in light and dark; tap targets ≥ 44px; honour `prefers-reduced-motion` / Reduce Motion.
- Copy: never "you missed" or guilt wording anywhere in the review. Exact strings: "Which goal does this serve?", "No goal", "Freeze used", "Done late", "Quick Review", "Why you're seeing this", "Try two shorter sessions", "Move this to a day that works better", "Push the date, cut a milestone, or add a session", "Replan". Goal status labels: Active, Achieved, Paused, Dropped (stored `active | completed | paused | archived`).
- Pace words: Not started, On pace, Behind, Off track, Done (from M4), plus No date. No "Ahead" (open decision).
- No personal names in placeholder or template copy.
- Logic lives in `packages/core`, pure and React-free, with node:test tests. Web and native ship together in each UI task.
- Every new schedule field is optional and normalised by `migrate()`; merges keep both devices' data.
- Never commit `AGENTS.md`, `.impeccable/critique/`, `.claude/launch.json`. Stage explicit files only. Follow the repo's commit convention, ending with the attribution trailer.
- Thresholds in one place per module as exported `const`s: `WCU_MIN_ELIGIBLE = 3`, `WCU_MIN_RATE = 0.7`, `WCU_MIN_DAYS = 2`, `FREEZE_WINDOW_DAYS = 28`, `SPLIT_MOVES = 3`, `SPLIT_WINDOW_DAYS = 14`, `MOVE_DAY_MISSES = 3`, `MOVE_DAY_WEEKS = 4`, `BEHIND_REVIEWS = 2`, `MAX_REVIEW_SUGGESTIONS = 2`, `MAX_WEEKLY_OUTSIDE = 1`, `SILENCE_DAYS = 28`.
- Test command: `npm test` (runs `node --experimental-strip-types --test tests/*.test.mjs`). One file: `node --experimental-strip-types --test tests/<name>.test.mjs`. New test files copy the resolver header from `tests/milestoneHealth.test.mjs` (lines 1–37) and import with `await import("@/lib/<file>.ts")`.
- Type checks: `npx tsc --noEmit -p .` at the root and in `apps/native`.

## Review Focus

1. **No goals at all, or every routine unlinked:** Overview, goal page list, review and coach show calm empty states and never throw. Tests: `thisWeekForGoals returns [] with no goals` (Task 6), `buildLookBack with no goals` (Task 8).
2. **A completion after midnight but before the day start** (day start 04:00, logged 01:30 Tuesday): counts for Monday in WCU and streaks, and a Sunday-night 01:30 log counts in the week that is ending. Tests in Tasks 2 and 3.
3. **Review finished on the phone while the web tab is open:** after merge there is one WeeklyReview per `weekStart`; the completed one wins over a started one. Test: `mergeSchedules keeps the completed review` (Task 1).
4. **A goal paused mid-week:** its occurrences leave the WCU denominator, its streaks don't break, and the Behind rule stays silent. Tests in Tasks 2, 3 and 10.
5. **Drop attempted on a past miss** (UI bug or stale screen): `applyCarryOver` refuses it and leaves history unchanged. Test in Task 8.

---

### Task 0: Preconditions and branch

**Files:** none changed.

- [ ] **Step 1:** `git checkout main && git pull && git checkout -b feat/phase2-goal-layer`
- [ ] **Step 2:** Check each name in Preconditions: `grep -rn "routines\b\|routineId\|paceHealth\|isTaskExpected\|kind: \"done\"" packages/core/lib/scheduleTypes.ts packages/core/lib/health.ts packages/core/lib/planLifecycle.ts`. Expected: every name found. If not, stop and update the Interfaces blocks below.
- [ ] **Step 3:** `npm test` and both type checks. Expected: all pass. Record the test count as the baseline.

### Task 1: Phase 2 schema, migration and version bump

**Files:**
- Modify: `packages/core/lib/scheduleTypes.ts`, `packages/core/lib/scheduleSchema.ts`, `packages/core/lib/scheduleMigrate.ts`, `packages/core/lib/mergeSchedule.ts`, `packages/core/lib/modelVersion.ts`
- Test: `tests/phase2Schema.test.mjs`

**Interfaces (produces):**
- `Milestone.countTarget?: { itemId: string; count: number }` (`itemId` = a task id or a routine id)
- `Task.amount.min?: number`
- `Task.recoveredFrom?: { taskId: string; dateISO: string }` (set by the reschedule path in `lib/missedRecovery.ts`)
- `TaskCompletionEvent.late?: true`
- `interface WeeklyReview { id: string; weekStart: string; mode: "full" | "quick"; startedAt: string; completedAt?: string; focusGoalId?: string; kept: number; moved: number; dropped: number }`, stored at `Schedule.weeklyReviews?: WeeklyReview[]`
- `Preferences.silencedRules?: { ruleId: string; itemId: string; until: string }[]`, `Preferences.reviewReminder?: { weekday: number; time: string }` (default `{ weekday: 0, time: "19:00" }`), `Preferences.shareUsage?: boolean`, `Preferences.coachShown?: { ruleId: string; itemId: string; at: string; where: "review" | "inline" }[]`
- `DomainEventType` adds `"MILESTONE_COMPLETED" | "ROUTINE_LINKED" | "REVIEW_STARTED" | "REVIEW_COMPLETED" | "SUGGESTION_SHOWN" | "SUGGESTION_ACCEPTED" | "SUGGESTION_EDITED" | "SUGGESTION_DISMISSED" | "TASK_MOVED"`. No freeze event: freezes are derived from history (Task 3), so nothing writes one
- `MODEL_VERSION` incremented by 1

- [ ] **Step 1: Write failing tests** in `tests/phase2Schema.test.mjs`:
  - `migrate keeps Phase 2 fields`: a schedule with every field above round-trips `migrate()` unchanged.
  - `migrate is idempotent`: `migrate(migrate(x))` deep-equals `migrate(x)`.
  - `migrate stamps the new MODEL_VERSION`.
  - `mergeSchedules keeps the completed review`: local has `{weekStart:"2026-12-07", startedAt, no completedAt}`, cloud has the same week with `completedAt` → merged has exactly 1 review for that week, with `completedAt`.
  - `mergeSchedules unions reviews of different weeks`.
- [ ] **Step 2:** Run `node --experimental-strip-types --test tests/phase2Schema.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Add the types, schema entries, normalisation in `migrate()` (field by field, as the file already does), a `weeklyReviews` merge keyed by `weekStart` (completed beats started; else newer `startedAt`), and bump `MODEL_VERSION`.
- [ ] **Step 4:** Run the file, then `npm test`. Expected: PASS, no older test broken.
- [ ] **Step 5:** Commit: `feat(core): Phase 2 schema fields and model version bump`.

### Task 2: Weekly Consistent Users

**Files:**
- Create: `packages/core/lib/consistency/wcu.ts`
- Test: `tests/wcu.test.mjs`

**Interfaces:**
- Consumes: `isTaskExpected` (M4), `isOnVacation` (`lib/vacation.ts`), `getConfiguredDayStartMinutes` (`lib/timeline/displayWindow.ts`), `weekStartOf` (`lib/categoryAnalysis.ts`)
- Produces:
  - `interface WeekConsistency { weekStart: string; eligible: number; done: number; activeDays: number; consistent: boolean }`
  - `weekConsistency(schedule: Schedule, weekStartISO: string): WeekConsistency`
  - `wcuHistory(schedule: Schedule, weeks: number, now?: Date): WeekConsistency[]` (oldest first, completed weeks only)
  - `isDoneForDay(task: Task, dateISO: string): boolean`: true for a task event, a `late` event, or a `log` total ≥ `amount.min ?? amount.target`

- [ ] **Step 1: Write failing tests:**
  - `3 eligible, 3 done on 2 days → consistent`; `3 eligible, 2 done → not consistent` (66% < 70%); `4 done all on one day → not consistent`; `2 eligible all done → not consistent`.
  - `amount at min counts as done`: target 2000, min 1000, logged 1200 → done.
  - `done late counts`: a `task` event with `late: true` → done.
  - `vacation day not eligible`; `paused goal's task not eligible`.
  - `day start 04:00: completion at 01:30 Monday counts for Sunday's week`.
- [ ] **Step 2:** Run it. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with the thresholds from Global Constraints.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): weekly consistent users measure`.

### Task 3: Streaks, freezes, done late and recovery

**Files:**
- Create: `packages/core/lib/consistency/routineStreak.ts`
- Modify: the M2 routine streak function (re-export from the new file), `packages/core/lib/missedRecovery.ts`
- Test: `tests/routineStreak.test.mjs`, `tests/missedRecovery.test.mjs` (extend)

**Interfaces:**
- Consumes: `isDoneForDay` (Task 2), `Task.recoveredFrom`, `TaskCompletionEvent.late` (Task 1)
- Produces:
  - `interface RoutineStreak { current: number; best: number; freezesUsed: string[]; recoveries: number }`
  - `routineStreak(schedule: Schedule, routineId: string, todayISO: string): RoutineStreak`
  - `markMissedDone` writes `late: true` on its event; the reschedule path sets `recoveredFrom` on the clone

Rules: a routine's day is done when all its tasks due that day are done (`isDoneForDay`, but a `late` event does not count for the streak). Freeze windows are fixed 28-day blocks counted from the routine's first due date; the first miss in each block is frozen and listed in `freezesUsed`. A completion of a task with `recoveredFrom` adds 1 to `recoveries`. Vacation days and paused-goal days are skipped (neither break nor extend).

- [ ] **Step 1: Write failing tests:**
  - `miss resets current, best kept`: the window's freeze already used, then done ×5, miss, done → `{current: 1, best: 5}`.
  - `first miss in a window is frozen`: done ×3, miss, done ×2 → `current: 5` (the frozen day neither counts nor breaks), `freezesUsed: [missDate]`.
  - `second miss in the same window breaks`: two misses 5 days apart → `current` counts from after the second.
  - `new window, new freeze`: misses on day 3 and day 31 → both frozen.
  - `done late does not extend the streak`: a `late` day breaks like a miss unless frozen.
  - `recovery counts`: a clone with `recoveredFrom` completed → `recoveries: 1`, the original miss still a miss.
  - `paused goal days skipped`; `after-midnight log before day start counts for the previous day`.
  - In `missedRecovery.test.mjs`: `markMissedDone sets late`; `reschedule sets recoveredFrom`.
- [ ] **Step 2:** Run both. Expected: FAIL.
- [ ] **Step 3:** Implement; point the existing streak UI's data source at `routineStreak`.
- [ ] **Step 4:** Run both, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Native and web: show "Freeze used" on the frozen day in the routine calendar (`ritualCalendar` successor) and "Done late" on late days. Check in the iOS Simulator and the web preview.
- [ ] **Step 6:** Commit: `feat: streak freezes, done late and recovery count`.

### Task 4: Count target on milestones

**Files:**
- Modify: `packages/core/lib/milestoneCriteria.ts`, `apps/native/src/components/plan/MilestoneSheet.tsx`, the web milestone sheet (`grep -rln "trackerTargets" components/`)
- Test: `tests/milestoneCriteria.test.mjs` (extend)

**Interfaces:**
- Consumes: `Milestone.countTarget`, `isDoneForDay`
- Produces: `MilestoneCriterion` adds `{ kind: "count"; itemId: string; count: number; done: number; met: boolean }`; `countCompletions(schedule: Schedule, itemId: string, fromISO: string, toISO: string): number` (a routine id counts days the routine was done; Min counts fully; late counts)

- [ ] **Step 1: Write failing tests:** `count target met on the 20th completion` (19 → not ready, 20 → in `milestonesReadyToComplete`); `count only inside the milestone's dates`; `routine id counts routine days`; `count plus tracker target needs both`; `autoComplete false still blocks auto-completion`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement. Milestone completion appends a `MILESTONE_COMPLETED` event.
- [ ] **Step 4:** Run, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Milestone sheet (native + web): a "Count" target row: pick a task or routine, enter N (integer ≥ 1). Check both surfaces.
- [ ] **Step 6:** Commit: `feat: count targets on milestones`.

### Task 5: Pace by milestone dates, with a reason

**Files:**
- Modify: `packages/core/lib/health.ts`
- Test: `tests/health.test.mjs` (extend)

**Interfaces:**
- Consumes: `goalHealth()` and `HealthReading` (M4), `paceGap` from `lib/paceModel.ts`
- Produces:
  - `expectedShareAt(milestones: Milestone[], startISO: string, targetISO: string, todayISO: string): number` (0–1): each milestone is an equal step reached on its own target date; milestones without a date are spread evenly between their dated neighbours (or the goal's start and target date)
  - `type GoalPaceState = Health | "no_date"`
  - `goalPace(schedule: Schedule, goalId: string, todayISO: string): { state: GoalPaceState; reason: string }`

- [ ] **Step 1: Write failing tests:**
  - G-2a: 12-week goal, 6 milestones dated every 2 weeks, today = week 6, 1 done → `state: "behind"`, `reason: "about 2 milestones behind"`.
  - G-2b: 2 milestones dated weeks 6 and 12, today = week 2, 0 done → `state: "on_pace"`.
  - `no target date → no_date`, reason `""`.
  - `metric finish line uses the pace gap`: reason matches `/^needs .+ a week, averaging .+$/`.
- [ ] **Step 2:** Run. Expected: FAIL (G-2b fails if M4 still spreads linearly).
- [ ] **Step 3:** Make `goalHealth` use `expectedShareAt` for milestone progress; write `goalPace` (maps `not_started` and `done` through, adds `no_date`) with reason templates "about N milestone(s) behind" (N rounded, singular for 1) and "needs X U a week, averaging Y" (one decimal).
- [ ] **Step 4:** Run, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): pace follows milestone dates and says why`.

### Task 6: Goal page, linking by default and goal templates

**Files:**
- Create: `packages/core/lib/goalPage.ts`, `packages/core/lib/goalTemplates.ts`, `apps/native/src/components/goal/GoalDetailView.tsx`, `components/goal/GoalDetailView.tsx`, `apps/native/src/components/goal/GoalPickerField.tsx`, `components/goal/GoalPickerField.tsx`
- Modify: `GoalFormSheet.tsx` (native + web: relabel Description as "Why", templates entry), the routine sheet and plan sheet (native + web: goal picker), navigation into the goal page from `GoalListSheet.tsx`
- Test: `tests/goalPage.test.mjs`, `tests/goalTemplates.test.mjs`

**Interfaces:**
- Consumes: `goalPace` (Task 5), `routineStreak` (Task 3), `weekConsistency` (Task 2)
- Produces:
  - `interface GoalPageModel { goal: Goal; finishLine: { label: string; share: number } | null; pace: { state: GoalPaceState; reason: string }; plans: { plan: Plan; milestones: Milestone[] }[]; routines: { routine: Routine; weekDone: number; weekDue: number }[]; unlinkedCount: number }`
  - `buildGoalPage(schedule: Schedule, goalId: string, now?: Date): GoalPageModel | null`
  - `GOAL_TEMPLATES: GoalTemplate[]` (6 entries: Run a 10K, Learn Python basics, Read 12 books, Lose 5 kg, Save an emergency fund, Sleep 7 hours a night), `applyGoalTemplate(schedule: Schedule, key: string, startISO: string): Schedule` creating the goal, its finish line, one plan and its milestones (dated evenly across the template's `weeks`)

- [ ] **Step 1: Write failing tests:** `buildGoalPage returns null for an unknown id`; `routines list this week's done/due`; `finishLine null for a goal with no target`; `applyGoalTemplate creates goal, plan and dated milestones`; `every template has a finish line and ≥ 2 milestones`; `template copy has no personal names`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement the core functions. Linking writes a `ROUTINE_LINKED` event.
- [ ] **Step 4:** Run, then `npm test`. Expected: PASS.
- [ ] **Step 5:** UI (native + web): goal page per `GoalPageModel`, with "Replan" beside Behind and Off track (opens the goal sheet on its date and the plan's milestones); the routine and plan sheets ask "Which goal does this serve?" with "No goal"; unlinked items show an "Unlinked" tag in the Routine tab. Goal form offers templates first.
- [ ] **Step 6:** Simulator and web preview: create a goal from a template in under 60 seconds; link a routine; open the goal page. Screenshot both.
- [ ] **Step 7:** Commit: `feat: goal page, goal templates and linking by default`. The goal's "why" is the existing `Goal.description`; no new field.

### Task 7: "This week for your goals" and the focus goal

**Files:**
- Create: `apps/native/src/components/overview/GoalWeekCard.tsx`, `components/overview/GoalWeekCard.tsx`
- Modify: `packages/core/lib/overview.ts`, Overview screens (replace `GoalPaceCard` with `GoalWeekCard` on both), Today screens (focus goal banner)
- Test: `tests/overview.test.mjs` (extend)

**Interfaces:**
- Consumes: `goalPace`, `WeeklyReview.focusGoalId`
- Produces: `interface GoalWeekRow { goalId: string; title: string; pace: GoalPaceState; items: { id: string; title: string; dateISO: string; done: boolean }[]; isFocus: boolean }`; `thisWeekForGoals(schedule: Schedule, now?: Date): GoalWeekRow[]` (active goals only; focus goal first, then Behind/Off track, then the rest by title); `focusGoalFor(schedule: Schedule, now?: Date): string | null` (the latest completed review whose `weekStart` is the previous week's)

- [ ] **Step 1: Write failing tests:** `thisWeekForGoals returns [] with no goals`; `paused goals left out`; `focus goal first`; `items are this week's due tasks and routine tasks under the goal`; `focusGoalFor null when last review is older`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run, `npm test`. Expected: PASS.
- [ ] **Step 5:** UI on both surfaces; check in Simulator and web preview with the demo data.
- [ ] **Step 6:** Commit: `feat: this week for your goals and the focus goal`.

### Task 8: Weekly Review core

**Files:**
- Create: `packages/core/lib/weeklyReview.ts`
- Test: `tests/weeklyReview.test.mjs`

**Interfaces:**
- Consumes: `weekConsistency`, `goalPace`, `WeeklyReview`, `weekStartOf`
- Produces:
  - `reviewWeekFor(now: Date): string | null`: Fri, Sat, Sun → this week's Monday; Mon → last week's Monday; Tue–Thu → null
  - `reviewOffer(schedule: Schedule, now: Date): { weekStart: string; mode: "full" | "quick" } | null`: inside the window and not completed → full; outside the window with last week's review never completed → quick (once, until next window)
  - `buildLookBack(schedule: Schedule, weekStart: string): { goalId: string; title: string; consistency: number; milestonesDone: string[]; paceBefore: GoalPaceState; paceNow: GoalPaceState }[]`
  - `type CarryOverAction = { kind: "keep" | "move" | "drop"; taskId: string; dateISO: string; toISO?: string }`
  - `carryOverItems(schedule: Schedule, weekStart: string, now: Date): { taskId: string; dateISO: string; title: string }[]`: unfinished one-off tasks and moved future occurrences; never past misses
  - `applyCarryOver(schedule: Schedule, action: CarryOverAction, now: Date): Schedule`: move writes a dated exception and a `TASK_MOVED` event; drop removes the one-off or skips the future occurrence; refuses (returns the schedule unchanged) when `dateISO` is before today's day start
  - `startReview(schedule, weekStart, mode, now): Schedule` (+ `REVIEW_STARTED`), `completeReview(schedule, weekStart, { focusGoalId?, kept, moved, dropped }, now): Schedule` (+ `REVIEW_COMPLETED`)
  - `summaryLine(look: ReturnType<typeof buildLookBack>): string`, e.g. "3 of 4 routines on track. Python milestone 3 done."

- [ ] **Step 1: Write failing tests:** window per weekday (Fri, Sat, Sun, Mon, Tue); `quick offered after a missed window`; `buildLookBack with no goals returns []`; `carryOverItems excludes past misses`; `drop on a past date is refused`; `move updates next week`; `drop of a future occurrence leaves past misses untouched` (R-2); `completeReview stores focusGoalId`; `summaryLine` exact strings for 0, 1 and several goals.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** Run, `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): weekly review rules`.

### Task 9: Weekly Review screens and reminder

**Files:**
- Create: `apps/native/src/components/review/WeeklyReviewFlow.tsx`, `components/review/WeeklyReviewFlow.tsx`
- Modify: `apps/native/src/components/overview/WeeklyReviewCard.tsx` and its web counterpart (the card becomes the entry point: its window moves to `reviewWeekFor`, its AI note stays as the look-back's optional extra), `apps/native/src/lib/reminders.ts` and web reminders (weekly review reminder from `Preferences.reviewReminder`), Settings (review day and time; usage-sharing toggle for `shareUsage`)

**Interfaces:**
- Consumes: everything in Task 8; coach suggestions from Task 10 for step 3 (render an empty step until Task 10 lands)

- [ ] **Step 1:** Build the five steps per the spec; every step has Skip; Quick Review shows steps 1 and 4 only; desktop web lays the look-back out in two columns at ≥ 1024px.
- [ ] **Step 2:** Time it in the Simulator with demo data (2 goals, 4 routines): full review in under 3 minutes. Note the time in the commit body.
- [ ] **Step 3:** Check: no "missed" wording (`grep -rni "you missed" apps/native/src/components/review components/review` → nothing); Reduce Motion; VoiceOver labels on Keep/Move/Drop.
- [ ] **Step 4:** Commit: `feat: weekly review flow, reminder and settings`.

### Task 10: Coach rules and their guardrails

**Files:**
- Modify: `packages/core/lib/intelligence/types.ts`, `packages/core/lib/intelligence/patterns.ts`, `packages/core/lib/ai/assistantNotice.ts`
- Create: `packages/core/lib/intelligence/coachGate.ts`
- Test: `tests/coachRules.test.mjs`

**Interfaces:**
- Consumes: `TASK_MOVED` events, completion history, `WeeklyReview` records, `goalPace`
- Produces:
  - `InsightKind` adds `"split" | "move_day" | "goal_behind"`; each insight carries `why: string` (the "Why you're seeing this" text) and `subjectId`
  - `selectSuggestions(insights: Insight[], schedule: Schedule, where: "review" | "inline", now: Date): Insight[]`: drops silenced items; caps at `MAX_REVIEW_SUGGESTIONS` in review and `MAX_WEEKLY_OUTSIDE` per Monday–Sunday week outside it (counting `coachShown` entries from the Assistant notice too)
  - `recordSuggestion(schedule: Schedule, insight: Insight, outcome: "shown" | "accepted" | "edited" | "dismissed", where, now): Schedule`: appends the matching event; `dismissed` adds a `silencedRules` entry until now + `SILENCE_DAYS`; `shown` appends to `coachShown`

Triggers: split = ≥ `SPLIT_MOVES` `TASK_MOVED` events for one task or routine in `SPLIT_WINDOW_DAYS`; move_day = the same weekday missed in ≥ `MOVE_DAY_MISSES` of the last `MOVE_DAY_WEEKS` weeks; goal_behind = the last `BEHIND_REVIEWS` completed reviews both recorded the goal Behind or Off track (store `paceNow` per goal on `completeReview`, or recompute for each review's week end). Split's change: duration halved, sessions per week + 1, capped at 7.

- [ ] **Step 1: Write failing tests:** each trigger fires at its threshold and not one below; `split never exceeds daily`; `paused goal: goal_behind silent`; `dismissed item silent for 28 days, back on day 29`; `review cap 2`; `inline cap counts the Assistant notice`; `every insight has why`.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement; route `assistantNotice` through `selectSuggestions(…, "inline", …)`. **Step 4:** Run, `npm test`. Expected: PASS.
- [ ] **Step 5:** Wire review step 3 (Task 9) to `selectSuggestions(…, "review", …)` with Accept, Edit, Dismiss and a "Why you're seeing this" disclosure on both surfaces.
- [ ] **Step 6:** Commit: `feat: coach rules with one voice and weekly caps`.

### Task 11: CSV export

**Files:**
- Create: `packages/core/lib/csvExport.ts`
- Modify: Settings backup section (native + web)
- Test: `tests/csvExport.test.mjs`

**Interfaces:**
- Produces: `buildCsvExport(schedule: Schedule): { "goals.csv": string; "milestones.csv": string; "routines.csv": string; "completions.csv": string }`; header rows fixed as `id,title,why,status,target_date,finish_line` / `id,plan_id,goal_id,title,target_date,completed_date` / `id,title,goal_id,archived` / `task_id,routine_id,date,type,amount,late`

- [ ] **Step 1: Failing tests:** exact headers; `commas, quotes and newlines are escaped (RFC 4180)`; `empty schedule gives header-only files`.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS).
- [ ] **Step 5:** Settings: "Export as CSV" shares the four files (native share sheet; web downloads a zip or four files, whichever the existing backup export already uses).
- [ ] **Step 6:** Commit: `feat: CSV export`.

### Task 12: Beta metrics script

**Files:**
- Create: `packages/core/lib/betaMetrics.ts`, `scripts/beta-metrics.mjs`
- Test: `tests/betaMetrics.test.mjs`

**Interfaces:**
- Consumes: `wcuHistory`, `WeeklyReview`, events
- Produces: `computeBetaMetrics(schedules: Schedule[], now: Date): { goalLinkedShare: number; finishLineShare: number; reviewCompletion: number; reviewHabit: number; medianReviewMinutes: number | null; wcuChange: number | null }` (definitions exactly as the spec's Objective table; only schedules with `preferences.shareUsage === true`)
- `scripts/beta-metrics.mjs <dir>` reads every `*.json` schedule in `<dir>` and prints the metrics as a table. How the files are gathered from Firestore is not part of this task.

- [ ] **Step 1: Failing tests:** each metric on a 3-user fixture with hand-computed answers; `users without shareUsage are ignored`; `median review minutes uses completed full reviews only`.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS).
- [ ] **Step 5:** Commit: `feat: beta metrics script`.

### Task 13: MCP spike (3 days, nothing ships)

**Files:**
- Create: `scripts/mcp-spike/` (prototype), `docs/superpowers/specs/2026-12-14-mcp-spike-result.md`

- [ ] **Step 1:** Prototype a local MCP server with tools `list_goals`, `get_this_week`, `get_pace` (read) and `log_completion` (write), each calling the core functions above on a schedule loaded from a JSON backup. Reuse `lib/ai/assistantContext.ts` for the week summary.
- [ ] **Step 2:** Try it from Claude Code against the demo schedule.
- [ ] **Step 3:** Write the result doc: go or no-go for Phase 3, the auth model it would need to read real synced data, and the risks. Stop at 3 days whatever the state.
- [ ] **Step 4:** Commit the result doc and the prototype under `scripts/mcp-spike/` with a README that says it is a spike. Nothing in `apps/`, `app/`, `components/` or `packages/` imports it.

### Task 14: Whole-branch verification

- [ ] **Step 1:** `npm test`; both type checks; eslint on changed files. Expected: all pass, test count above the Task 0 baseline.
- [ ] **Step 2:** Simulator with demo data: create a goal from a template, link a routine, hit a count target, see pace and reason, run a full review and a Quick Review, see the focus goal next week (move the device clock), see "Freeze used" and "Done late".
- [ ] **Step 3:** Web preview: the same path at desktop width; check the two-column look-back.
- [ ] **Step 4:** Old build check: point a pre-Task-1 build at migrated data. Expected: read-only with the "Update PlanR to keep going" banner.
- [ ] **Step 5:** Back up and restore real data locally; compare goal, routine and completion counts before and after.
