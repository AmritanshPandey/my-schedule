# Core Model M4: One Health Measure, Pause Cascade, Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Goals, plans and milestones report health in the same three words (on pace, behind, off track) from one function, pausing a goal pauses everything under it, and the fields M2 and M3 replaced are deleted.

**Architecture:** A new `packages/core/lib/health.ts` holds `paceHealth()` and the per-level wrappers. It reuses `calculateMilestoneState` (milestones) and `paceModel` (tracker results) rather than inventing a new score. `isTaskExpected()` in `planLifecycle.ts` replaces direct `isPlanRunning` checks at every counting site. Cleanup is a v4 migration that deletes only fields whose data already has a new home.

**Tech Stack:** TypeScript, Next.js static export (web), React Native (iOS), node:test (core).

**Spec:** `docs/superpowers/specs/2026-12-13-core-model-design.md` ("Phase 4"), with the "Phase 3 as built" notes M3 adds.

## Preconditions

- M3 (`feat/goal-owns-target`) is merged; `MODEL_VERSION` is 3; `trackerTarget()` and `Goal.target` exist.
- At least one release containing M2 has reached every device and the web deploy (M2 kept `rituals` and `ritualCompletions` "for one release"). Ask the user to confirm before Task 5.

## Global Constraints

- One vocabulary: `type Health = "not_started" | "on_pace" | "behind" | "off_track" | "done"`. UI labels: "Not started", "On pace", "Behind", "Off track", "Done". No other health words remain in the UI ("At risk", "Delayed", "Ahead", "Getting started", "Unproven" go).
- Mapping from milestone state (`calculateMilestoneState`): `ahead`, `on_track` → `on_pace`; `at_risk` → `behind`; `delayed` → `off_track`; `completed` → `done`; `not_started`, `getting_started` → `not_started`.
- Doing thresholds (from `derivePlanStatus`): consistency over the last 14 days ≥ 70% → `on_pace`, ≥ 35% → `behind`, else `off_track`; under 7 days of history with no completions → `not_started` (`PROVING_DAYS = 7`).
- Result from a metric finish line with a trustworthy fit (`MIN_TRUSTWORTHY_FIT` in `paceModel.ts`): projected date ≤ target date → `on_pace`; ≤ target date + 14 days → `behind`; later → `off_track`. Export `RESULT_BEHIND_GRACE_DAYS = 14`.
- Combining: result (or the current milestone) decides when present; doing decides otherwise. Exception: result `on_pace` with doing `off_track` gives `behind`, reason "Results are on pace, but the work has stopped."
- Pause: only `paused` goals cascade. `completed` and `archived` goals change nothing here.
- `MODEL_VERSION` becomes **4** in Task 5 only.
- Web and native change together. WCAG 2.1 AA in both themes, ≥ 44px targets, Reduce Motion honoured. Health colour is never the only signal: the word is always shown.
- Never commit `AGENTS.md`, `.impeccable/critique/`, `.claude/launch.json`. Stage explicit files. Attribution trailer on commits.
- Tests: `npm test`; one file: `node --experimental-strip-types --test tests/<name>.test.mjs` with the resolver header from `tests/milestoneHealth.test.mjs`. Type checks at the root and in `apps/native`.

## Review Focus

1. **A goal paused mid-week, then resumed:** no misses are written for the paused days (auto-miss runs on next load), streaks neither break nor grow across them, and nothing is retroactively un-missed for days before the pause. Tests in Task 3.
2. **A goal with no plans, no routines and no finish line:** health is `not_started` with an empty reason, never `off_track`. Test in Task 1.
3. **A noisy tracker with too few points or a poor fit:** result is ignored and doing decides, rather than quoting a meaningless projection. Test in Task 1.
4. **Data saved by an M3 device after this device migrated to v4:** the M3 device is read-only, so it never writes deleted fields back. Checked by hand in Task 6.
5. **A secondary tracker with its own `goalValue`** (not the goal's finish line): its target survives cleanup. Test in Task 5.

---

### Task 0: Branch and baseline

- [ ] **Step 1:** `git checkout main && git pull && git checkout -b feat/one-health`
- [ ] **Step 2:** Check Preconditions. Run `npm test` and both type checks. Expected: pass. Note the test count.

### Task 1: `health.ts`

**Files:**
- Create: `packages/core/lib/health.ts`
- Test: `tests/health.test.mjs`

**Interfaces (produces):**
- `type Health = "not_started" | "on_pace" | "behind" | "off_track" | "done"`
- `interface HealthReading { health: Health; reason: string; expectedShare: number | null; actualShare: number | null }`
- `healthFromMilestone(state: MilestoneState): Health` (the mapping above)
- `doingHealth(consistencyPct: number | null, daysRunning: number | null): Health`
- `resultHealth(schedule: Schedule, goal: Goal, todayISO: string): Health | null` (null without a metric finish line or a trustworthy fit)
- `paceHealth(input: { result: Health | null; milestone: Health | null; doing: Health; reasons: { result?: string; milestone?: string; doing: string } }): HealthReading` (the combining rule)
- `milestoneHealthOf(schedule: Schedule, milestone: Milestone, todayISO: string): HealthReading`
- `planHealth(schedule: Schedule, plan: Plan, todayISO: string): HealthReading` (current milestone + the plan's tasks)
- `goalHealth(schedule: Schedule, goal: Goal, todayISO: string): HealthReading` (result + current milestone of its listed plans + doing across its plans' and routines' tasks)

- [ ] **Step 1: Write failing tests:** the full mapping table (7 cases); doing thresholds at 70, 69, 35, 34, and `not_started` under 7 days; result on time, at +14 days (`behind`), at +15 (`off_track`), poor fit → `null`; combining rule incl. the "work has stopped" exception and its reason; `goal with nothing under it → not_started, reason ""`; `completed milestone → done`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement with the constants from Global Constraints.
- [ ] **Step 4:** Run, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): one health measure`.

### Task 2: Every surface reads `health.ts`

**Files:**
- Modify (core): `planInsights.ts` (`derivePlanStatus` becomes a thin wrapper over `planHealth` or is removed with its callers moved), `goalProgress.ts` (worst-wins rollup replaced by `goalHealth`; `GoalHealth` type replaced by `Health | "no_plans"` only if a surface still needs the setup-gap state, otherwise `Health`), `overview.ts`, `goalConnections.ts`, `milestoneHealth.ts` (export the mapping use, keep the engine)
- Modify (UI, web + native): `ui/HealthBadge.tsx` (five states, the labels above), `plan/PlanCard.tsx`, `overview/GoalPaceCard.tsx`, `goal/GoalListSheet.tsx`, `components/ScheduleApp.tsx`, `plan/PlanDetailView.tsx` milestone rows
- Test: update `tests/planStatus.test.mjs`, `tests/goalProgress.test.mjs`, `tests/overview.test.mjs` to the new vocabulary

- [ ] **Step 1:** Change the tests' expected values to `Health` words first. Run. Expected: FAIL.
- [ ] **Step 2:** Move each caller; delete code that only served the old vocabularies.
- [ ] **Step 3:** Verify: `grep -rn "\"at_risk\"\|\"delayed\"\|\"ahead\"\|\"unproven\"\|'at_risk'\|'delayed'" packages/core/lib apps/native/src components` finds only `milestoneHealth.ts` internals and `health.ts`'s mapping. `grep -rni "at risk\|delayed\|getting started" apps/native/src components` finds no UI copy.
- [ ] **Step 4:** `npm test` and both type checks. Expected: PASS.
- [ ] **Step 5:** Check Overview, plan card, plan page and goal list on both surfaces in light and dark.
- [ ] **Step 6:** Commit: `refactor: goals, plans and milestones share one health measure`.

### Task 3: Pausing a goal pauses everything under it

**Files:**
- Modify: `packages/core/lib/planLifecycle.ts`, `packages/core/lib/goalMutations.ts`, and every core counting site that calls `isPlanRunning` on a task's plan (`slotReliability.ts`, `healthMatch.ts`, `subtaskProgression.ts`, `capacityModel.ts`, `todayTasks.ts`, `needsAttention.ts`, `sessions.ts`, `overview.ts`, `intelligence/taskStats.ts`, `consistency/autoMiss.ts`, `dayShape.ts`, the routine streak functions, reminders in `apps/native/src/lib/reminders.ts` and the web/worker reminder paths)
- Modify (UI, web + native): goal sheet and goal list (Pause / Resume)
- Test: `tests/pauseCascade.test.mjs`

**Interfaces:**
- Produces: `isGoalRunning(goal: Pick<Goal, "status"> | undefined): boolean` (`status !== "paused"`); `isTaskExpected(schedule: Pick<Schedule, "plans" | "goals" | "routines">, task: Task): boolean`: the task's plan is running (`isPlanRunning`) and the goal reached through `plan.goalId` or `routine.goalId` is running; `pauseGoal(schedule, goalId): Schedule` and `resumeGoal(schedule, goalId): Schedule` (write `status` and `updatedAt`, append `GOAL_UPDATED`; touch nothing else)

- [ ] **Step 1: Write failing tests:** `task under a paused goal's plan not expected`; `routine task under a paused goal not expected`; `loose task always expected unless its own plan is paused`; `auto-miss writes no miss for a paused goal's task`; `resume → misses resume from the next day, none backfilled`; `streak skips paused days`; `pauseGoal changes only the goal`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; replace each task-level `isPlanRunning(plan)` check with `isTaskExpected(schedule, task)`. Verify: `grep -rn "isPlanRunning" packages/core/lib` leaves only plan-level uses (plan lists, plan health) and `planLifecycle.ts`.
- [ ] **Step 4:** `npm test`, type checks. Expected: PASS.
- [ ] **Step 5:** Pause and Resume on the goal sheet and goal list (both surfaces). A paused goal shows "Paused" in place of its health. Check that pausing a goal empties its tasks from Today and silences its reminders.
- [ ] **Step 6:** Commit: `feat: pausing a goal pauses everything under it`.

### Task 4: Hide goal connections in the UI

**Files:**
- Modify (web + native): `goal/GoalConnectionsSection.tsx` callers (stop rendering the section), any goal-connection entry points (`grep -rn "GoalConnections" apps/native/src components`)

- [ ] **Step 1:** Remove the section from every screen. Keep `schedule.goalConnections`, its migration and merge untouched.
- [ ] **Step 2:** Type checks; check the goal sheet on both surfaces.
- [ ] **Step 3:** Commit: `feat: hide goal connections (data kept)`.

### Task 5: Cleanup migration (model v4)

**Files:**
- Create: `packages/core/lib/cleanupMigration.ts`
- Modify: `scheduleTypes.ts`, `scheduleSchema.ts`, `scheduleMigrate.ts`, `modelVersion.ts` (`MODEL_VERSION = 4`), `restoreMerge.ts`, `backup.ts` (old backups still restore: their old fields run through the M2 and M3 migrations first)
- Test: `tests/cleanupMigration.test.mjs`

**Interfaces:**
- Produces: `cleanupRetiredFields(schedule: Schedule): Schedule`

Delete only what has a home:
- `rituals`, `ritualCompletions`: deleted (moved onto tasks in M2).
- `Plan.goals` (`PlanMetricGoal`): deleted.
- `ProgressTracker.goalValue` / `goalDirection`: deleted on the tracker that is its goal's metric finish line (the goal holds the value). Kept on any other tracker, so its own target survives; `trackerTarget()` keeps reading it.
- `ProgressTracker.dailyTarget`: moved to `amount.target` on the task that logs to that tracker when exactly one task does and its `amount.target` is unset, then deleted. Otherwise kept.
- Plans with `convertedToRoutineId` that nothing references (no task, milestone, session, set log or metric entry with that `planId`): deleted. Referenced ones stay hidden.

- [ ] **Step 1: Write failing tests:** one per rule, incl. `secondary tracker keeps goalValue`, `dailyTarget with two logging tasks is kept`, `referenced converted plan kept`; `idempotent`; `v3 → v4 through migrate()`; `a v1 backup restores to v4 with completions intact`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; remove the deleted fields from types and schema (keep them readable in the migration input type only); bump `MODEL_VERSION` to 4.
- [ ] **Step 4:** `npm test`, type checks. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): retire replaced fields (model v4)`.

### Task 6: Verification

- [ ] **Step 1:** `npm test`, both type checks, eslint on changed files. Expected: pass.
- [ ] **Step 2:** Simulator on demo data: health words match on Overview, the plan card, the plan page and the goal list for the same goal; pause a goal and check Today, reminders and the next day's misses; resume it.
- [ ] **Step 3:** Web preview: the same; then an M3 build on migrated data goes read-only.
- [ ] **Step 4:** Back up the user's real data, migrate a copy, compare completion, entry and milestone counts (equal) and spot-check three goals' health against what the user expects.
- [ ] **Step 5:** Add "Phase 4 as built" to the core model spec: the thresholds, the combining rule, and which legacy fields were kept and why. Commit.
