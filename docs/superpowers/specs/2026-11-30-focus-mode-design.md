# Focus Mode: fix what breaks, make doing a workout feel finished

## Context

The user asked to work on Focus Mode, workout tasks and other custom tasks. I tried all three on `main` (5fb463a): the web app at 375px with a seeded lift ("Push day": bench 4×6 @70kg with progression, overhead press, dips, a 2-minute plank), a cardio session ("Intervals": warm-up, 6 × 400m, cool-down) and a Study task, plus the iOS simulator on a steps task. The user approved fixing what I found and "making focus mode better", with sets saved the moment they're ticked (approach A below).

What I found:
- **Web bug.** On a phone the focus footer overflows: "Done · next" is `w-full` (335px), so "Skip to next step" sits at x=473 on a 375px screen. Native is fine.
- **Sets can be lost.** Ticked sets live only in the focus draft until Finish. Tapping "Done" on task detail completes the task and the sets never reach `setLogs`.
- **A running session is invisible.** After leaving, task detail still says "Start focus" and Today shows nothing.
- **Timed steps count up.** A 2-minute plank shows elapsed time with "1:58 left" in small text, and nothing happens at zero.
- Rest can't be adjusted; the web has no rest-over cue; leaving offers keep or finish, never discard; Finish just closes.
- Cardio repeats ("6 × 400m", 6 sets) show a dumbbell and a weight/reps table.
- Last session's figures appear only inside Focus. Category details (Study topic and resources, a recipe) never appear in Focus. Steps whose length is a `duration` string ("15m") show no target.

**Intended outcome:** Focus is safe to leave and come back to, it tells you when a timed thing is over, and finishing gives a clear "here's what you did".

## Approaches (for saving sets)

- **A. Save each set change straight to `setLogs` (chosen).** Same path as the Log sets sheet. Nothing can be lost by leaving, by "Done" on the detail page, or by the app being killed. Finish only settles steps. Cost: discarding a session must undo what it saved, so the session remembers each touched exercise's log from before it started.
- **B. Keep drafts; flush them wherever a task can end.** Fewer changed lines, but every completion path must remember to flush, which is how sets get lost today.

## Design

### Core (`packages/core/lib`, pure, tested in `tests/*.test.mjs`)
- `focusSession.ts`
  - `FocusState` gains `setBaseline?: Record<stepId, LoggedSet[] | null>`: that exercise's saved sets for the day before this session first changed them (null = no row). Set once per exercise, on its first change. `draftSets` stops being the source of truth; old saved sessions that still have drafts are honoured once (saved on load).
  - Rest adjust: `adjustRest` action (±seconds, never below 0; works paused or running).
  - `stepCountdown(state, targetMs, now)`: remaining ms and whether time is up.
  - `focusRecap(...)`: total time, steps done of total, and per exercise that logged sets: sets, reps, top weight, and the same figures from the previous session (`previousSetLog`), so the recap can say "+2.5 kg".
  - `discardEdits(state)`: the logs to restore (baseline rows to put back, rows to remove).
- `setLogs.ts`: nothing new beyond what the above needs.
- Rounds vs sets: an exercise is a **round** (tick only, no weight/reps) when its category is fitness and not strength (`showsStrengthFields` false) and it has no weight or reps target. A helper decides this so both apps agree.

### Focus screen (web `components/focus/`, iOS `apps/native/src/components/focus/`)
- **Footer:** Previous, Pause, main button (`flex-1`, not full width), Skip. Fits at 320px.
- **Timed step:** when the step has a minutes target, the big number counts **down**; the small line shows elapsed. At zero: haptic, a short sound (web, WebAudio) and on iOS a local notification if backgrounded (same mechanism as the rest alert). The number then shows "Time's up" and the main button stays "Done · next". **It never moves on by itself** (my call: a plank you're still holding shouldn't be skipped).
- **Rest:** "−15s" and "+15s" either side of "Skip rest". Rest over plays the same cue as a timed step.
- **Rounds:** cardio repeats show "Round 1…n" rows with a tick each, a run icon instead of the dumbbell, no weight column.
- **Context:** under the step title, the task's category details that help while doing (Study: Topic, Resources; Cooking: Recipe; others: up to two non-empty text fields), collapsed to one line, tap to expand. Steps with a `duration` string show it as the target.
- **Leaving:** the sheet offers "Leave, keep the session", "Finish now", and "Discard session" (destructive styling, restores the baseline sets and forgets the session).
- **Finish recap:** after Finish, the screen shows the recap (time, steps, per-lift lines with change against last time) and one "Close" button. Completion is applied when Finish is pressed, not on Close, so dismissing the recap can't lose anything.

### Around the app
- **Resume bar:** while a session exists and the focus screen is hidden, a slim bar above the tab bar: task title, live clock, "Resume". Web phone layout, web desktop (bottom of the main column) and iOS.
- **Task detail:** "Start focus" becomes "Resume · 12:40" when that task has a session today. Each exercise row shows last session's figure in small text ("Last 67.5 kg × 6").
- **"Done" on task detail while that task is in focus** ends the session too (sets are already saved under A).

## Goals / non-goals / anti-goals
- Goals: no lost sets; visible running session; countdowns that tell you when time's up; a recap; parity web and iOS.
- Non-goals: recording per-day values for Study/Finance/etc. fields (proposed as a separate piece of work); Live Activities / Dynamic Island; background alerts on the web (a PWA can't do this reliably).
- Anti-goals (PRODUCT.md): no confetti, streak fireworks or badges in the recap; green only on what's done; the running clock stays ink.

## Constraints
- WCAG AA in both themes, 44px targets, `prefers-reduced-motion` respected (no pulsing at zero when reduced).
- Focus state stays device-local; only set logs and completions enter the Schedule.
- Test-first for core logic; Jest for native where there's logic in the app layer.

## Left to the builder
- Exact sound (short, quiet, respects silent mode where the platform does).
- Where the resume bar sits relative to the desktop layout's existing footer.
