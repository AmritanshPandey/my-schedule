# Core model design: Goal → Plan → Milestone / Task, Routine, Tracker, Block

Status: approved 2026-12-13. Phase 0 (safety net) implemented on `feat/model-safety-net`.

## Context
The app's model doesn't hold together. The goal/plan logic didn't make sense to users, and the code confirms why:
- A goal is only a label: its targets live on plans (`Plan.goals`), trackers (`goalValue`) and milestones.
- "Plan" means two things: ongoing areas (the seeded "Diet" and "Workout") and time-boxed pushes.
- Every task must belong to a plan.
- Tasks and routines overlap. Gym Mon/Wed/Fri could be either, and both count water.
- Pausing a goal doesn't pause its plans.
- Plans and goals use different health formulas.

Agreed target model:

```
Life
├── 🎯 Goal      WHY. Title, target date (none = ongoing), optional finish line:
│   │            a tracker figure ("75 kg") or just done / not done
│   ├── 📈 Tracker   MEASURE. The result number you log; owned by the goal
│   ├── 🗺 Plan      HOW. Time-boxed (start + end); several per goal, one after another
│   │   ├── 🏁 Milestone  optional checkpoint: date + tracker figure or "done"
│   │   └── ✅ Task       the work of this push (once or repeating)
│   └── 🔁 Routine   ongoing bundle of repeating tasks serving the goal ("Protein routine")
├── 🔁 Routine   loose bundle ("Morning routine": water, stretch, journal)
├── ✅ Task      loose task ("Pay rent")
└── ⬛ Block     held time (commute, office hours). Never ticked, never counted
```

- **Task** is the only thing you tick. It can happen once or repeat, it can be at a set time or "any time", and it can have steps (gym sets) or an amount (water 2 L).
- **Routine** is a named bundle of repeating tasks with no end date. It stands alone or under a goal, never inside a plan.
- **Plan** is a time-boxed bundle of tasks toward a goal.
- **Targets** live only on goals and milestones.
- **Health** uses one measure everywhere: on pace, behind or off track.
- **Pausing a goal** pauses everything under it.

Today page (your earlier answers, carried into the new model):
- Any-time tasks sit in a strip at the top, grouped by routine.
- Timed tasks, routine ones included, sit in the timeline.
- One "x/y done" count covers everything.
- The Routine tab stays as the place to manage routines.

Scale: about 100 files across native (`apps/native`), web (`components/`, `app/`) and shared logic (`packages/core`). Existing saved data in Firestore and on each device must migrate without loss. So the work ships in **5 phases**, each merged and verified on its own. Each phase is its own branch.

## Phase 0: Safety net (before any shape change)
- Add `modelVersion` to `Schedule`.
  - `migrate()` (packages/core/lib/scheduleMigrate.ts:570) stamps it.
  - A client that loads data whose `modelVersion` is newer than it understands goes **read-only** and shows an "Update the app" banner. It never saves, so an old web tab or an old phone build can't overwrite migrated data. Hook it into the save path that feeds `mergeSchedule` and `stampSchedule`.
- Write a backup automatically before each migration, using the existing `lib/backup.ts`.
- Write the design doc to `docs/superpowers/specs/2026-12-13-core-model-design.md`.

## Phase 1: Tasks without a plan, and Block
- `Task.planId` becomes optional.
  - `normalizeTasks` and `ensureActivityPlans` (scheduleMigrate.ts / scheduleNormalize.ts:182) stop adopting `fallbackPlanId` for new tasks.
  - Existing tasks keep their plan.
- Fix every reader that assumes a plan. Find them with `grep planId`; they include plansById lookups in dayBreakdown, capacityModel, overview and planProgress. Loose tasks go in a neutral "No plan" bucket.
- Task sheet: the plan picker gets a "None" option, which is also the default for new tasks.
- Rename **"Just blocks time" / "Time block" to "Block"** in the UI (native and web). The stored value stays `taskType: "commitment"` so older readers still understand it.

## Phase 2: Routines become bundles of tasks (largest)
New data:
- `Routine { id, title, icon, color, goalId?, sortOrder, archived? }` in `schedule.routines`.
- `Task.routineId?`.
- `Task.amount? { target, unit, quickAmounts? }` for counted tasks.
- Amount logs: an optional `amount` field on `TaskCompletionEvent` with a **new** `completionType: "log"`. Older clients can't misread these, because Phase 0's version gate already keeps them read-only.

Migration (idempotent, in `migrate()`). Each `Ritual` becomes **one Routine holding one Task** with the same title, icon and colour. Then:
- `anyTime` becomes `allDay: true`. Otherwise `time` becomes the task's start time, and `duration` its length.
- `repeatDays` and `recurrence` (interval) become `TaskRecurrence` (weekly or daily-interval), placed in the weekday buckets the same way repeating tasks are now.
- The tracking type maps like this:
  - quantity, duration and count become `amount`.
  - checklist becomes subtasks in checklist mode.
  - "times" becomes `slots`.
  - checkbox steps become a checklist with no ticking. They're descriptive only, so they go into `description`.
- `ritualCompletions` become `completionHistory` events: done days become `task` events, step ticks become `subtask` events, and amount logs become `log` events. The 1–100 "followed" rating is kept as an optional event field.
- `Milestone.linkedRituals` ids are rewritten into `linkedActivities` (the new task ids).
- **Ongoing plans** become routines when they have no `endDate` (e.g. the seeded Diet and Workout). Their tasks get the new `routineId`. Their `goalId` carries over. They then leave `schedule.plans`.
- The old `rituals` and `ritualCompletions` are kept untouched for one release, so a backup or restore can still read them. They're deleted in Phase 4.

Logic, moved onto tasks:
- Routine streaks, calendar and insights (`lib/consistency/calculateRitualStreak.ts`, `ritualCalendar.ts`, `routineInsights.ts`, `ritualDayStatus.ts`) are re-pointed to a routine's tasks. A routine's day is done when all of its tasks due that day are done.
- The ritual handlers in `IOSScheduleApp.tsx` (~1074–1165) go through task handlers. Amount logging becomes a task action, reusing the quick-amount UI from `lib/quickAmounts.ts`.
- Reminders (`apps/native/src/lib/reminders.ts`) and the widget data read tasks only.

UI:
- **Today**:
  - The All day strip (`IOSAllDayStrip.tsx`) becomes "Any time", grouped by routine name. Amount tasks show their progress ("0.5/2 L"), and tapping one opens quick log.
  - Timed routine tasks render in the timeline through `IOSTimelineRow`, with a small routine label.
  - The day count already covers them, because they're tasks.
- **Routine tab** (`RitualView.tsx`, `RoutineDetailView.tsx`, `RitualSheet.tsx`):
  - It lists routines. Each one opens to show its tasks, streak and history.
  - You can add a task to a routine, and the add sheet gets a "Routine" picker.
- **Overview**: `TodayRoutineCard` reads routine tasks.
- **Web**: same changes in `components/activity/*` and the web Today.

## Phase 3: Goal owns the finish line and the tracker
- `Goal.target? = { kind: "metric", trackerId, value, direction } | { kind: "done" }`.
- `ProgressTracker.goalId?`; `planId` becomes optional.
- Migration:
  - Each plan's `goals` (`PlanMetricGoal`) and tracker `goalValue` move onto the plan's goal.
  - A plan that has a measurable target but no goal gets a goal created from it, with the same title and dates, and is linked to it.
  - Trackers move to the goal.
- A plan must have an end date, which the plan sheet now requires. Migrated plans without one became routines in Phase 2.
- Goal sheet: set the finish line (pick or create a tracker plus a figure, or "done") and see the plans and routines under the goal.

## Phase 4: One health measure, pause cascade, cleanup
- One function, `paceHealth()` in a new `packages/core/lib/health.ts`. It answers "where should you be by today?": on pace, behind or off track.
  - It combines doing (task and routine consistency) with result (tracker pace against the target). Milestones are optional checkpoints on that same measure.
  - It replaces `derivePlanStatus` (planInsights.ts:203) and the worst-wins logic in `goalProgress.ts`. Milestone health in `milestoneHealth.ts` reports through the same three words.
- **Pausing a goal pauses everything under it.** `isPlanRunning` (planLifecycle.ts:32) and a new `isTaskExpected` check the goal's status too, so paused tasks raise no misses.
- Cleanup:
  - Delete `Plan.goals`, tracker `goalValue`, `dailyTarget` (now a task amount), and the old `rituals` and `ritualCompletions`.
  - Hide goal connections in the UI but keep the data.
  - Sessions, session logs and set logs stay as internal detail under tasks, with no separate concept in the UI.

## Verification (every phase)
1. **Unit tests** (root `npm test`, which runs node --test on tests/*.test.mjs). Each migration step gets fixture tests:
   - real-shaped old data goes in, and the expected new data comes out
   - running it twice gives the same result
   - no completion is lost: count the done days before and after for each routine and task
2. **Types and lint**:
   - `npx tsc --noEmit -p .` in apps/native and at the root, for web.
   - eslint on the changed files.
3. **Simulator**: run the iOS Simulator on a copy of real-shaped demo data (`lib/demoData.ts`) and check:
   - Today shows the any-time strip and timeline with the right counts.
   - Ticking and logging an amount work.
   - The Routine tab, the goal page and the plan page are correct.
   - Pausing a goal stops misses.
4. **Web**: run the dev server via preview, then check Today, routines and goals. Then check the sync case: an old build pointed at migrated data must go read-only.
5. Before each phase merges, back up and restore the user's real data locally, and compare counts.

## Notes
- **Biggest risk**: Phase 2's completion migration. This is why Phase 0 (version gate plus backup) comes first, and why old ritual data is kept for one release.
- **Commit attribution** follows the repo convention. No pushes without your say-so.

## Approaches considered
- **Bundle model (chosen):** Task is the only tickable unit; Routine and Plan are both containers (ongoing vs time-boxed). One completion model, one way progress counts.
- **Split by time:** tasks have a set time, routines don't. Less migration, but "gym Mon/Wed/Fri" still sits on the line and the user must decide every time.
- **Keep both as-is, fix only Today:** cheapest, but leaves targets in three places and two health formulas.

## Phase 0 as built
- `packages/core/lib/modelVersion.ts`: `MODEL_VERSION` (1), version readers, the process-wide "app outdated" flag, and `premigrationBackupKey`.
- `safeMigrate` and `emptySchedule` stamp `modelVersion`; the schema accepts it; `mergeSchedules` keeps the higher one.
- Native and web sync (`cloudSync.ts`) refuse to absorb or push when the cloud holds a newer model (checked again inside the push transaction); status `outdated`.
- Native and web `useScheduleDB` go read-only: no local writes, edits/undo/restore/clear refused, and an "Update PlanR to keep going" banner.
- An untouched copy of an older local record is kept once per starting version (`<record>:premigrate:v<n>`) before migration.
- Limit: only builds that include Phase 0 are protected, so Phase 0 must be on every device and the web deploy before Phase 2 bumps `MODEL_VERSION`.

## Phase 2 as built (decisions made while building)

Findings that changed the Phase 2 plan:

- **Ongoing plans move to Phase 3, not Phase 2.** The seeded Diet and Workout plans carry trackers, metric targets and milestones. None of those has an owner until Phase 3 gives goals the target and the tracker. Converting the plans now would leave that data with no home, so the plan-to-routine conversion runs in Phase 3, alongside the tracker move.
- **History length doesn't change.** `migrate()` already keeps only 90 days of routine completions, which matches the 90 days of task history the cloud copy keeps. Moving routine history onto tasks loses nothing.
- **"times" routines are already gone.** `retireTimesRituals` turned them into checkbox routines earlier, so there is no slot mapping to build.

Data:

- `Routine { id, title, icon?, color?, description?, goalId?, sortOrder?, archived? }` in `schedule.routines`. The id is `rt_<ritualId>` for migrated routines, so it never collides with a task id in sync keys.
- `Task.routineId?`.
- `Task.amount? { target?, unit?, quickAmounts? }` for counted tasks: water in ml, reading in pages, meditation in minutes.
- `TaskCompletionEvent` gains `completionType: "log"`, and three optional fields: `value` (the amount logged), `followed` (1–100, on a `task` event), and `note`.

How "done" is decided: a `task` event on a date means done that day, with no exceptions. Logging an amount, or ticking checklist items, adds an `auto: true` task event once the target is reached or every item is ticked. Undoing below the target removes that auto event. So every existing task reader (Today count, Overview, analytics, streaks) sees routine tasks correctly without new code paths. An explicit "Mark done" writes a non-auto task event, as a routine's "day done" mark does today.

Migration (runs in `migrate()` when the stored `modelVersion` is below 2; `MODEL_VERSION` becomes 2):

- Each ritual becomes one routine (title, icon, color, description, sortOrder) and one task that keeps **the ritual's own id**. Milestone `linkedRituals`, reminder ids and dismissed attention keys therefore still point at the right thing; `linkedRituals` ids move into `linkedActivities`.
- `anyTime` becomes `allDay: true`. Otherwise `time` becomes `startTime`, and `endTime` is `time + duration` (30 minutes if unset).
- `repeatDays` becomes the weekday buckets the task is copied into (empty means all seven days). Interval recurrence becomes `recurrence: { type: "daily", interval: N, anchorISO }`, with a copy in all seven buckets.
- quantity, duration and count become `amount` (target, unit and quickAmounts carried over). Checklist steps become `subtasks` in checklist mode, keeping their ids. Checkbox routines' descriptive steps also become checklist subtasks: one tap on the task ticks them all, which is what it did before.
- Completion rows become events on the copy whose weekday matches the row's date:
  - a sentinel row becomes a `task` event, carrying `followed`, plus `subtask` events for every item;
  - a value row becomes a `log` event with `value`;
  - a step row becomes a `subtask` event.
  
  A day whose logs reach the target, or whose items are all ticked, also gets an `auto` task event. Event ids derive from the row (its id, or ritual + date + index), so the migration is idempotent and merges cleanly.
- Today's copy gets its live `completed`, `completedSubtaskIds` and `completedAt` set from today's events.
- `rituals` and `ritualCompletions` are left in the stored data untouched, and are read by nothing after migration. Phase 4 deletes them.
