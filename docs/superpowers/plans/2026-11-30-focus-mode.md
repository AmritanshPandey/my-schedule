# Focus Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Focus Mode that can't lose sets, shows a running session, counts timed steps down, adjusts rest, shows rounds for cardio and category context, can be discarded, and ends with a recap, on the web PWA and the iOS app.

**Architecture:** All rules live in `packages/core/lib/focusSession.ts` (plus one helper each in `setLogs.ts` and `taskFields.ts`), tested with node:test. The web (`components/focus/`) and native (`apps/native/src/components/focus/`) screens are thin ports of each other. Set changes are written to `schedule.setLogs` immediately through a new `onSetsChange` prop of FocusMode; FocusState only remembers each exercise's pre-session log (`setBaseline`) so Discard can undo.

**Tech Stack:** TypeScript, Next.js 16 static export + Tailwind (web), React Native 0.87 + NativeWind + react-native-notify-kit (iOS), node:test (core), Jest (native).

**Spec:** `docs/superpowers/specs/2026-11-30-focus-mode-design.md`

## Global Constraints

- WCAG 2.1 AA in light and dark; tap targets ≥ 44px; honour `prefers-reduced-motion` / Reduce Motion.
- Green only on what is done; the running clock is ink. No confetti, badges or celebration in the recap.
- Focus state stays device-local (`planr-focus-session`); only set logs and completions enter the Schedule.
- A finished timer never advances the step by itself.
- Copy: "Resume", "Discard session", "Time's up", "Round", "Last", "+15s", "−15s" (U+2212).
- Never commit `AGENTS.md`, `.impeccable/critique/`, `.claude/launch.json`. Commit as Amritansh Pandey with `-c user.name -c user.email`; stage explicit files.

## Review Focus

1. **Session saved by an older build** (has `draftSets`, no `setBaseline`): its drafts must not vanish. On load, any draft with a ticked set is upserted to setLogs once and `draftSets` cleared. Test: `migrateDrafts` in Task 1.
2. **Discard after typing into an exercise that already had today's log from the Log sets sheet:** Discard must restore that earlier log, not delete it. Test: `discardRestores restores the pre-session row` in Task 1.
3. **Rest adjusted while paused:** `restEndsAt` holds remaining ms while paused; −15s must not go below 0 and +15s must add to the remaining ms. Tests in Task 1.
4. **Timed step reaches zero while the app is backgrounded (iOS):** a "Time's up" notification fires; pausing or moving step cancels it. Native hook arms it like the rest alert (Task 5).
5. **Task marked Done on its detail page while its session is running:** the session ends and the resume bar disappears; sets already saved stay. Covered by shell wiring in Tasks 4 and 6 and checked by hand in Task 7.

---

### Task 1: Core focus rules

**Files:**
- Modify: `packages/core/lib/focusSession.ts`, `packages/core/lib/setLogs.ts`, `packages/core/lib/taskFields.ts`
- Test: `tests/focusSession.test.mjs`, `tests/setLogs.test.mjs`, `tests/taskFields.test.mjs`

**Interfaces (produces):**
- `FocusState.setBaseline?: Record<string, LoggedSet[] | null>`
- `FocusAction` adds `{ type: "noteBaseline"; stepId: string; sets: LoggedSet[] | null }` (no-op if the step already has a baseline) and `{ type: "adjustRest"; seconds: number; now: number }`.
- `stepTarget(item: ScheduleEntry, values: TargetValues): number | null` — minutes: `values.minutes`, else `parseDurationMinutes(item.duration)`.
- `stepCountdown(s: FocusState, targetMs: number, now: number): { leftMs: number; done: boolean }`
- `discardEdits(s: FocusState, taskId: string): Array<{ subtaskId: string; sets: LoggedSet[] | null }>` — one entry per baseline.
- `migrateDrafts(s: FocusState): { state: FocusState; drafts: Array<{ subtaskId: string; sets: LoggedSet[] }> }` — drafts with a ticked set, state with `draftSets: {}`.
- `focusRecap(input: { state: FocusState; now: number; taskId: string; items: ScheduleEntry[]; setLogs: readonly SetLog[] | undefined }): FocusRecap` where `FocusRecap = { totalMs: number; stepsDone: number; stepsTotal: number; lifts: Array<{ subtaskId: string; name: string; sets: number; reps: number; topWeight: number | null; weightUnit: WeightUnit; prevTopWeight: number | null; prevReps: number | null }> }`. Lifts = items with a today log that has ≥1 done working set; "prev" from `previousSetLog`.
- `isRoundsStep(category: TaskCategory | null | undefined, values: TargetValues): boolean` (in `taskFields.ts`) — `categoryFieldKind(category) === "fitness" && !showsStrengthFields(category) && values.weight == null && values.reps == null && values.sets != null`.
- `focusContextFields(template: TaskFieldTemplate | null, details: TaskDetails | undefined): Array<{ def: TaskFieldDef; value: string | number }>` (in `taskFields.ts`) — `filledFields` minus `role: "duration"` and minus `type: "tracker"`, first 3.
- `lastSessionLabel(log: SetLog | null): string | null` (in `setLogs.ts`) — best done working set by weight, then reps: `"Last 67.5 kg × 6"`, `"Last × 10"`, `"Last 2m"`; null when nothing done.
- `upsertSetLog` unchanged; a log is built with `setLogId`.

- [ ] **Step 1: Write the failing tests**

In `tests/focusSession.test.mjs`:
- `noteBaseline records once`: dispatch twice with different sets → baseline is the first.
- `adjustRest while running`: restEndsAt = now+60_000; `+15` → now+75_000; `−90` → equals `now` (clamped, rest shows 0).
- `adjustRest while paused`: restEndsAt 30_000 (remaining) ; `−15` → 15_000; `−60` → 0; no rest → unchanged.
- `stepCountdown`: target 120_000, 30s elapsed → `{ leftMs: 90_000, done: false }`; 130s → `{ leftMs: 0, done: true }`.
- `stepTarget`: `{ minutes: 2 }` → 2; `{}` with `duration: "15m"` → 15; neither → null.
- `discardRestores restores the pre-session row`: baseline `{ a: [{done:true,reps:5}], b: null }` → `[{subtaskId:"a", sets:[…]}, {subtaskId:"b", sets:null}]`.
- `migrateDrafts`: drafts `{ a: [{done:true}], b: [{done:false}] }` → drafts only `a`, `state.draftSets` is `{}`.
- `focusRecap`: two items, one with today log (3 done sets 70×6, 70×6, 70×5; one warmup ignored) and a previous log top 67.5 reps 6 → lift `{ sets: 3, reps: 17, topWeight: 70, prevTopWeight: 67.5 }`; `stepsDone` from `doneStepIds`.

In `tests/setLogs.test.mjs`: `lastSessionLabel` for weight+reps, reps only, minutes only, null, and the heaviest set wins.

In `tests/taskFields.test.mjs`: `isRoundsStep` true for Cardio category with `{ sets: 6 }`, false for Strength, false when reps set; `focusContextFields` for a Study task drops `studyMinutes` and keeps Subject/Topic/Resources.

- [ ] **Step 2: Run `npm test` — the new tests fail (missing exports).**
- [ ] **Step 3: Implement the interfaces above.** `adjustRest` with no rest returns `s` unchanged. Keep `draftSets` on the type (optional reads) for old sessions.
- [ ] **Step 4: Run `npm test` — all pass.**
- [ ] **Step 5: Commit** `feat(core): focus baseline, rest adjust, countdown, recap, rounds`.

### Task 2: Web SetTable rounds + focus cue

**Files:** Modify `components/activity/SetTable.tsx`; Create `lib/focusCue.ts`.

- `SetTable` prop `rounds?: boolean`: header "Round", no Previous/weight/reps columns, tick only; rows labelled "Round n".
- `lib/focusCue.ts`: `playFocusCue(): void` — WebAudio two short sine blips (880 Hz, 120 ms, gain 0.15), then `navigator.vibrate?.(200)`; silently no-ops on error. Created lazily on first call; an `AudioContext` resumed on the first user gesture in FocusMode (`primeFocusCue()` called from any button press).
- [ ] Implement; `npx tsc --noEmit -p tsconfig.json` passes; commit `feat(web): set table rounds, focus cue`.

### Task 3: Web FocusMode + FocusHost

**Files:** Modify `components/focus/FocusMode.tsx`, `components/focus/FocusHost.tsx`, `lib/useFocusSession.ts`.

**Consumes:** Task 1 and 2 interfaces.

- FocusMode props: drop `logs` from `FocusFinish` (keep `doneStepIds`); add `onSetsChange(subtaskId: string, sets: LoggedSet[], before: LoggedSet[] | null)`, `onDiscard()`, `category: TaskCategory | null`, `context: Array<{ label: string; value: string }>`.
- Sets: `sets = todays?.sets ?? startingSets(values, previous)`. On change: `dispatch({type:"noteBaseline", stepId, sets: todays?.sets ?? null})` then `onSetsChange`.
- Strength table shows when `hasStrengthTargets(values) || !!todays`; rounds when `isRoundsStep(category, values)` (rows = `values.sets`).
- Clock card: if `stepTarget` → big number `formatClock(leftMs)`, label "Left" / "Paused" / "Time's up", small line "`m:ss` elapsed". Fire `haptic("medium")` + `playFocusCue()` once on the transition to done (ref like `lastRest`). Rest-over also calls `playFocusCue()`. Without a target, unchanged.
- Rest row: `−15s`, `Skip rest`, `+15s` (secondary, size md).
- Context: under the step title, one line `value · value` of `context`, truncated; a "More" button toggles full list. Hidden when empty.
- Footer: wrap the CTA in `<div className="min-w-0 flex-1">`; at <360px buttons keep 44px.
- Leave sheet: third button "Discard session" (`variant="secondary"`, red text class used for destructive elsewhere), copy "Sets logged in this session are removed."
- Finish: call `onFinish` (completion applied immediately), then show the recap view in place of the body: "Done" heading, `formatClock(totalMs)` and "`n` of `m` steps", lift rows "Bench press · 3 × 70 kg · +2.5 kg" (change = topWeight − prevTopWeight, shown only when both exist and differ; neutral colour, `+`/`−`), and one "Close" button that calls `onClose`. FocusHost keeps the session state until Close (recap needs it) — `focus.end()` runs on Close.
- `useFocusSession`: on restore, run `migrateDrafts` and expose the drafts via `pendingDrafts` for FocusHost to upsert once; add `discard()` = `end()`.
- FocusHost: `onSetsChange` → `setSchedule(prev => upsertSetLog(prev, {id: setLogId(...), taskId, subtaskId, dateISO, weightUnit, sets, completedAt: now}))`; `onDiscard` → apply `discardEdits` (null → remove row via `upsertSetLog` with `sets: []`), then `focus.end()`; context from `focusContextFields(taskFieldTemplate(task, schedule.categories), task.details)` formatted with `formatFieldValue`.
- [ ] Implement; tsc passes; check in the browser at 375px; commit `feat(web): focus countdown, rest adjust, rounds, context, discard, recap`.

### Task 4: Web resume bar, task detail, shells

**Files:** Create `components/focus/FocusResumeBar.tsx`; Modify `components/activity/TaskDetailView.tsx`, `components/ScheduleApp.tsx`, `components/ios/IOSScheduleApp.tsx`.

- `FocusResumeBar({ title, state, onResume })`: fixed above the bottom nav (phone) / bottom of the main column (desktop, `lg:` positioning), ink surface, "title · m:ss" (live via `useNowTick`) + "Resume" button; `role="status"`; hidden when `focus.open` or no state. Shown only if the task still exists and isn't completed for `state.dateISO`.
- TaskDetailView: prop `focusElapsedMs?: number | null`; button reads `Resume · ${formatClock(ms)}` when set. `logProps`: when no today's log, `logSummary = lastSessionLabel(previousSetLog(...))`.
- Shells: pass `focusElapsedMs` when `focus.state?.taskId === task.id && dateISO matches`; wrap the detail's `onToggleComplete` to call `focus.end()` for that task; mount FocusResumeBar.
- [ ] Implement; tsc; browser check phone + desktop, light + dark; commit `feat(web): resume bar, resume label, last-session figures`.

### Task 5: Native SetTable rounds, hook alerts

**Files:** Modify `apps/native/src/components/activity/SetTable.tsx`, `apps/native/src/lib/useFocusSession.ts`, `apps/native/src/lib/reminders.ts`; Test `apps/native/__tests__/focusAlerts.test.ts`.

- SetTable `rounds` prop as Task 2.
- reminders.ts: `armFocusAlert(kind: "rest" | "step", atMs, body)` / `cancelFocusAlert(kind)` with ids `planr-focus-rest` (existing REST_ALERT_ID kept) and `planr-focus-step`, titles "Rest over" / "Time's up".
- useFocusSession: pure `focusAlertTimes(state, stepTargetMs: number | null): { rest: number | null; step: number | null }` exported for test (step = `runningSince + (targetMs − stepBankedMs)` when running and not yet done; null when paused). Hook takes `stepTargetFor(state) => number | null` alongside `restTitle`, arms/cancels both. Add `migrateDrafts` on read and `discard`.
- Jest test: `focusAlertTimes` for running/paused/past-target/resting.
- [ ] Test first (`npx jest focusAlerts` fails), implement, pass, commit `feat(native): focus step alert, rounds`.

### Task 6: Native FocusMode, FocusHost, resume bar, task detail

**Files:** Modify `apps/native/src/components/focus/FocusMode.tsx`, `FocusHost.tsx`, `apps/native/src/components/activity/TaskDetailView.tsx`, `apps/native/src/components/ios/IOSScheduleApp.tsx`; Create `apps/native/src/components/focus/FocusResumeBar.tsx`.

- Port Task 3 and 4 behaviour exactly (same props, copy, recap). No WebAudio: cue = `haptic("success")` in foreground; the notification covers background.
- Resume bar sits above `IOSBottomNav` (same glass surface tokens as the nav), hidden when `focusShowing`.
- [ ] Implement; `cd apps/native && npx tsc --noEmit -p tsconfig.json && npx jest`; commit `feat(native): focus countdown, rest adjust, rounds, context, discard, recap, resume bar`.

### Task 7: Verify

- [ ] Root: `npx tsc --noEmit -p tsconfig.json`, `npm test`. Native: tsc, `npx jest`.
- [ ] Browser (375px and desktop, light and dark): footer fits; tick a set, leave, tap Done on detail → set in history, bar gone; plank counts down and shows "Time's up"; ±15s; Intervals shows rounds; Study shows context; Discard restores; recap shows +2.5 kg.
- [ ] Simulator (Release build from the worktree; see side-session note on worktree builds): same walk-through; background during a 1-minute step → "Time's up" notification.
- [ ] Final commit of any fixes; nothing pushed.
