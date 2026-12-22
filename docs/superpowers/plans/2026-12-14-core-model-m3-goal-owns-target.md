# Core Model M3: The Goal Owns the Finish Line Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A goal carries its own finish line (a tracker figure or "done") and owns its trackers, ongoing plans become routines, and every plan has an end date.

**Architecture:** One idempotent migration (`packages/core/lib/goalTargetMigration.ts`, run by `migrate()` when the stored `modelVersion` is below 3) moves targets and trackers onto goals and converts ongoing plans. Every reader of a tracker's target goes through one helper, `trackerTarget()`, so the old `goalValue` field can be deleted in M4 without touching readers again. No plan record is ever deleted here.

**Tech Stack:** TypeScript, Next.js static export (web), React Native (iOS), node:test (core).

**Spec:** `docs/superpowers/specs/2026-12-13-core-model-design.md` ("Phase 3"), plus the M2 branch's "Phase 2 as built" section, which moves the ongoing-plan conversion into this step.

## Preconditions

- M2 (`feat/routines-as-tasks`) is merged to `main`, and `MODEL_VERSION` is 2.
- `schedule.routines: Routine[]` with `Routine { id, title, icon?, color?, description?, goalId?, sortOrder?, archived? }`, and `Task.routineId?` exist.
- M2 did **not** convert ongoing plans. Check: `grep -n "endDate" packages/core/lib/routineMigration.ts` finds nothing. If it now does, drop Task 3 and say so in the first commit.

## Global Constraints

- `MODEL_VERSION` becomes **3** in Task 2, in the same commit as the migration. Older builds go read-only through the M0 gate.
- The migration is idempotent and deterministic: ids derive from source ids (`rt_<planId>` for a converted plan's routine, `goal_<planId>` for a goal created from a plan), so two devices converting the same data merge cleanly.
- Nothing is deleted in M3. `Plan.goals`, `ProgressTracker.goalValue`, `goalDirection` and `dailyTarget` stay readable until M4.
- `""` means "none" for string id fields that older readers expect to be strings (`Task.planId`, `ProgressTracker.planId`), the convention M1 set.
- Copy: "Finish line", "Reach a number", "Just get it done", "End date" (required on plans), "Ongoing work belongs in a routine." Goal status labels unchanged in M3.
- Web and native change together in each UI task. WCAG 2.1 AA, ≥ 44px targets, Reduce Motion honoured.
- Never commit `AGENTS.md`, `.impeccable/critique/`, `.claude/launch.json`. Stage explicit files. End commits with the attribution trailer.
- Tests: `npm test`; one file: `node --experimental-strip-types --test tests/<name>.test.mjs`, with the resolver header from `tests/milestoneHealth.test.mjs` (lines 1–37). Type checks: `npx tsc --noEmit -p .` at the root and in `apps/native`.

## Review Focus

1. **The seeded Diet and Workout plans** (no end date, trackers with `goalValue`, milestones, no goal): after migration, each has a goal holding its finish line, its tasks sit in a routine under that goal, its milestones still count those tasks, and no completion is lost. Test: `seeded Diet plan converts without loss` (Task 3).
2. **A goal with two plans that both have a tracker target:** exactly one becomes the finish line (the earlier plan's first tracker); the other target still shows on its tracker. Test in Task 2.
3. **Migration run twice, or on two devices then merged:** identical goals, routines and links, no duplicates. Tests in Tasks 2 and 3.
4. **A plan already linked to a goal that has a target set by hand** (data from a newer M3 device synced before this device migrated): the existing target is kept. Test in Task 2.
5. **Editing an old undated plan after M3:** the sheet asks for an end date before saving and never silently invents one. Checked by hand in Task 5.

---

### Task 0: Branch and baseline

- [ ] **Step 1:** `git checkout main && git pull && git checkout -b feat/goal-owns-target`
- [ ] **Step 2:** Check Preconditions with grep. Run `npm test` and both type checks. Expected: all pass. Note the test count.

### Task 1: Types and the `trackerTarget` helper

**Files:**
- Modify: `packages/core/lib/scheduleTypes.ts`, `packages/core/lib/scheduleSchema.ts`, `packages/core/lib/scheduleMigrate.ts` (normalise new fields only), `packages/core/lib/mergeSchedule.ts`
- Create: `packages/core/lib/goalTarget.ts`
- Test: `tests/goalTarget.test.mjs`

**Interfaces (produces):**
- `type GoalTarget = { kind: "metric"; trackerId: string; value: number; direction: GoalDirection } | { kind: "done" }`
- `Goal.target?: GoalTarget`
- `ProgressTracker.goalId?: string`
- `Plan.convertedToRoutineId?: string` (set on an ongoing plan whose tasks moved to a routine; such a plan is hidden from plan lists but kept so old references resolve)
- In `goalTarget.ts`:
  - `trackerTarget(schedule: Pick<Schedule, "goals">, tracker: ProgressTracker): { value: number; direction: GoalDirection } | null`: the owning goal's metric target when `goal.target.trackerId === tracker.id`, else the tracker's legacy `goalValue` + `goalDirection`, else `null`
  - `goalFinishTracker(schedule: Schedule, goalId: string): ProgressTracker | null`
  - `trackersForGoal(schedule: Schedule, goalId: string): ProgressTracker[]` (by `goalId`)
  - `isListedPlan(plan: Plan): boolean`: `!plan.convertedToRoutineId`

- [ ] **Step 1: Write failing tests:** `trackerTarget prefers the goal's target`; `falls back to goalValue`; `null with neither`; `a done target gives null for every tracker`; `isListedPlan hides converted plans`; `migrate keeps Goal.target, tracker goalId and convertedToRoutineId`; `mergeSchedules keeps a goal target set on either side` (newer `updatedAt` wins).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement types, schema, normalisation, merge and helpers.
- [ ] **Step 4:** Run, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): goal finish line types and trackerTarget helper`.

### Task 2: Migration of targets and trackers onto goals (model v3)

**Files:**
- Create: `packages/core/lib/goalTargetMigration.ts`
- Modify: `packages/core/lib/scheduleMigrate.ts` (call it when stored version < 3), `packages/core/lib/modelVersion.ts` (`MODEL_VERSION = 3`)
- Test: `tests/goalTargetMigration.test.mjs`

**Interfaces:**
- Consumes: Task 1 types
- Produces: `migrateTargetsToGoals(schedule: Schedule): Schedule`

Rules, in order:
1. A plan with no `goalId` whose trackers include one with `goalValue` gets a goal: `id: goal_<planId>`, `title`, `startDate` and `targetDate` (= plan `endDate`) from the plan, `status: "active"`, plus a `GOAL_CREATED` event. The plan's `goalId` is set.
2. Every tracker whose plan has a `goalId` gets that `goalId`. Its `planId` stays.
3. A goal with no `target` gets one: among its plans sorted by `startDate` (undated last, then `sortOrder`), the first tracker with `goalValue` becomes `{ kind: "metric", trackerId, value: goalValue, direction: goalDirection ?? "above" }`. No such tracker: leave `target` unset.
4. A goal that already has a `target` keeps it.

- [ ] **Step 1: Write failing tests:** one test per rule; `two plans with targets: the earlier plan's tracker wins, the other keeps its goalValue`; `runs twice → same result`; `stored v2 data loads as v3 through migrate()`; `goal ids are goal_<planId>`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; wire into `migrate()`; bump `MODEL_VERSION` to 3.
- [ ] **Step 4:** Run, then `npm test`. Expected: PASS. Fix any older test that asserts `MODEL_VERSION === 2` by reading the constant instead.
- [ ] **Step 5:** Commit: `feat(core): goals own their finish line and trackers (model v3)`.

### Task 3: Ongoing plans become routines

**Files:**
- Modify: `packages/core/lib/goalTargetMigration.ts`, `packages/core/lib/scheduleMigrate.ts` (the legacy seed near the "Diet" plan, line ~483: seed new data in the new shape)
- Test: `tests/goalTargetMigration.test.mjs` (extend)

**Interfaces:**
- Produces: `convertOngoingPlans(schedule: Schedule): Schedule`, run inside `migrateTargetsToGoals` after rule 1 (so the plan's goal exists) and before rule 3

Rules for each plan with no `endDate` and no `convertedToRoutineId`:
- Create `Routine { id: "rt_<planId>", title: plan.title, icon: plan.emoji, description: plan.description, goalId: plan.goalId, sortOrder: next }`.
- Every task with `planId === plan.id` gets `routineId: "rt_<planId>"` and `planId: ""`.
- Every milestone of the plan gets those task ids added to `linkedActivities` (de-duplicated), so consistency targets count the same work.
- **Plan with milestones:** it gets `endDate` = the latest milestone `plannedEndDate` and stays a listed, dated plan holding its milestones. No `convertedToRoutineId`.
- **Plan without milestones:** it gets `convertedToRoutineId: "rt_<planId>"`, which hides it from plan lists. The record stays so old references resolve.
- Trackers keep `planId` and gain `goalId` from rule 2.

- [ ] **Step 1: Write failing tests:**
  - `seeded Diet plan converts without loss`: use the real seed shape from `scheduleMigrate.ts`; count `task` events per task before and after (equal), tasks carry `routineId`, the goal has the plan's tracker as finish line.
  - `plan with milestones stays dated and listed, with endDate = latest milestone end, and milestones link the moved tasks`.
  - `plan without milestones is hidden and its routine sits under the goal`.
  - `idempotent`; `a dated plan is untouched`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, then `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(core): ongoing plans become routines under their goal`.

### Task 4: Readers go through `trackerTarget` and hide converted plans

**Files:**
- Modify (core): `milestoneHealth.ts`, `milestoneIntelligence.ts`, `milestoneTargets.ts`, `paceModel.ts`, `trackerStats.ts`, `ai/assistantBuild.ts`, `goalProgress.ts` (plans via `isListedPlan`)
- Modify (UI, web + native): `ProgressChart.tsx`, `tracking/TrackingView.tsx`, `plan/PlanDetailView.tsx`, `plan/MilestoneSheet.tsx`, `ios/IOSScheduleApp.tsx`, `components/ScheduleApp.tsx`, every plan list (find with `grep -rn "schedule.plans\b\|\.plans\.map\|plans\.filter" apps/native/src components`)
- Test: extend `tests/milestoneHealth.test.mjs`, `tests/paceModel.test.mjs`, `tests/trackerStats.test.mjs`

- [ ] **Step 1: Write failing tests:** for each of milestoneHealth, paceModel and trackerStats, a fixture where the tracker has no `goalValue` but its goal has a metric target: the result uses the goal's value and direction.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Replace every read of `tracker.goalValue` / `goalDirection` with `trackerTarget(schedule, tracker)`. Verify: `grep -rn "goalValue\|goalDirection" packages/core/lib apps/native/src components | grep -v "goalTarget.ts\|goalTargetMigration.ts\|scheduleSchema.ts\|scheduleTypes.ts\|scheduleMigrate.ts\|demoData.ts"` returns only writes in the tracker form. Filter plan lists with `isListedPlan`.
- [ ] **Step 4:** Run `npm test` and both type checks. Expected: PASS.
- [ ] **Step 5:** Commit: `refactor: tracker targets read from the goal`.

### Task 5: Goal sheet finish line, and plans need an end date

**Files:**
- Modify (web + native): `goal/GoalFormSheet.tsx`, `goal/GoalListSheet.tsx`, `plan/AddPlanSheet.tsx`, `plan/EditPlanSheet.tsx`, `packages/core/lib/goalMutations.ts`
- Test: `tests/goal.test.mjs` (extend)

**Interfaces:**
- Produces: `setGoalTarget(schedule: Schedule, goalId: string, target: GoalTarget | null): Schedule` (sets `updatedAt`, appends `GOAL_UPDATED`; a metric target also sets the tracker's `goalId`); `createGoalTracker(schedule: Schedule, goalId: string, input: { title: string; unit?: string; startingValue?: number }): { schedule: Schedule; trackerId: string }` (tracker with `goalId`, `planId: ""`)

- [ ] **Step 1: Write failing tests:** `setGoalTarget metric links the tracker`; `setGoalTarget null clears it`; `createGoalTracker returns a goal-owned tracker`.
- [ ] **Step 2–4:** Run (FAIL), implement, run (PASS).
- [ ] **Step 5:** Goal sheet: a "Finish line" section with "Reach a number" (pick one of the goal's trackers or create one, then figure and direction) or "Just get it done". Below it, the goal's plans and routines, read-only. Goal list shows the finish line under each title.
- [ ] **Step 6:** Plan sheets: "End date" required; the "Ongoing" placeholder goes; under the field, "Ongoing work belongs in a routine." Saving an old undated plan asks for the date first.
- [ ] **Step 7:** Check both surfaces: set a finish line, create a tracker from the goal sheet, try to save a plan without an end date.
- [ ] **Step 8:** Commit: `feat: set a goal's finish line; plans need an end date`.

### Task 6: Verification

- [ ] **Step 1:** `npm test`, both type checks, eslint on changed files. Expected: pass, more tests than Task 0.
- [ ] **Step 2:** iOS Simulator on a copy of `lib/demoData.ts` data: goal page shows the finish line, the Routine tab shows routines made from ongoing plans with their history, milestones on kept plans still count.
- [ ] **Step 3:** Web preview: the same; then an M2 build pointed at migrated data goes read-only with the update banner.
- [ ] **Step 4:** Back up the user's real data locally, migrate a copy, compare per-task completion counts and tracker entry counts before and after (equal).
- [ ] **Step 5:** Add a short "Phase 3 as built" section to `docs/superpowers/specs/2026-12-13-core-model-design.md` recording the decisions above (ids, finish-line choice, plans with milestones stay dated, `convertedToRoutineId`). Commit.
