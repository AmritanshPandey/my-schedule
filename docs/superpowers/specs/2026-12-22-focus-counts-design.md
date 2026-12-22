# Focus that counts, part 1: Start, saved time, a timer you can see

Status: draft 2026-12-22, waiting for approval.

## Intent

Focus is how a task gets done, and the time spent on it is worth keeping. Three parts, in order:

1. **This document.** Start is the obvious action, the time is saved, and iPhone shows the timer when you look away.
2. A calmer task page and dial: steps first, a large clock on steps without a timer, a ring that fills only with finished work.
3. Learning from it: better task lengths from saved time, a note during focus, the next task from the finish screen.

Today the finish screen's time is discarded when it closes, focus starts from an unlabelled ▶ on the task page only, and an iPhone locks mid-session with no timer to come back to.

## Goals

- One tap starts the current task from Today.
- Every finished session's time is saved, synced and shown on the task for that day.
- On iPhone the screen stays on during focus, and the Lock Screen and Dynamic Island show the running clock.
- Ticking a task off without focusing is as quick as it is now.

## Non-goals

- The dial, the step layout and the task page's order (part 2).
- Averages, suggested lengths, or focus time in Overview, streaks or plan health (part 3).
- Buttons on the Lock Screen timer. Tapping it opens focus.
- A web version of the Lock Screen timer. Web already keeps the screen on.
- Logging time by hand without a session.

## Anti-goals

- A wrong time saved quietly, such as four hours because the clock was left running.
- Focus time deciding whether a task counts as done.

## What people see

### Today
The current task's card gets an ink **Start** button with a ▶. Its step count moves into the line under the title ("1h 30m · 0/3"), so the title keeps its width. With a session under way the button reads **Resume**.

It shows only on today, on the task under way now, when it isn't done, missed or a Block. Tasks split into several times don't get it here: one tap can't say which block, so they start from the task page as now.

### Task page

| Situation | Main button | Beside it |
| --- | --- | --- |
| Today, not done, has a time or steps | **Start** (ink) | **Done** (grey, labelled), ⋯ |
| A session is under way | **Resume · 12:40** (ink) | **Done**, ⋯ |
| Any-time task with no steps ("Pay rent") | **Done** (green), as now | ▶, ⋯ |
| Another day, or already done | As now | As now |

Start is ink because green is for completing work. When the task has saved time that day, a line under its time says "Focused 52m".

### Finish screen
- The time reads "52m", with "Planned 1h" beside it when the task has a length.
- If the session ran past **twice the planned length and at least 30 minutes over it**, or past **4 hours** when there is no length, the screen asks once: "That's longer than planned. Save 4h 10m, or 1h?" Two buttons. Nothing is saved until one is tapped, or Done is, which saves the planned length. With no planned length the second choice is "Don't save".
- Under one minute, nothing is saved.
- "Finish now" with steps left still saves the time. "Discard session" saves none.
- Ticking the task done elsewhere while a session is running ends the session and saves its time by the same rules, without a screen: an over-long session saves the planned length, or nothing if it has none.

### iPhone, away from the app
- The screen stays on while focus is open and the clock is running. Paused or left, it locks as usual.
- Lock Screen: the task, the current step, and a clock. It counts down for a timed step and up otherwise. A rest shows "Rest" counting down, then "Rest's over". Paused says Paused with the time held.
- Dynamic Island: a small ring and the clock; expanded adds the step's name.
- Tapping either opens focus. It goes away on finish, discard or leaving the day.
- With Live Activities turned off in Settings, or before iOS 16.2, nothing changes: the existing rest and step alerts still work.

## Approaches

**Where to save the time**
1. **A list of sessions beside the set logs (chosen).** A row per session: task, date, start, length. A task can have several sessions in a day, and unfinished ones count too.
2. A field on the "done" record. Smaller, but a session that ends with steps left has no done record, so its time would be lost.
3. On the device only. Simplest, but the phone's time would never reach the desktop, where trends are read.

**The Lock Screen timer**
1. **Apple's Live Activity, started from a small module of our own (chosen).** The system draws the ticking clock, so nothing runs in the background. The app already has its own widget and bridge to follow.
2. A third-party package. Less to write, but one more native dependency for about 200 lines.
3. A repeating notification. It would buzz or go stale.

## How it's built

- `FocusLog { id, taskId, dateISO, startedAt, seconds }` in `schedule.focusLogs`. The id is `taskId~startedAt`, so saving twice overwrites. Validation, migration, change stamps, merging, backup, deleting a task and combining duplicates treat it the way they treat `setLogs`. The cloud copy keeps 90 days; the device keeps all.
- **Model version goes from 3 to 4.** An older app rebuilds the data field by field and would erase saved time, so it must go read-only until it's updated. This is the existing safety gate. The planned M4 change then becomes version 5.
- `FocusState` gains `startedAt`. A session from a build without it uses the finish time minus the elapsed time.
- One shared rule file, `packages/core/lib/focusLogs.ts`: `sessionToSave`, `focusedSecondsOn`, `formatFocused`. Web and iPhone only draw the answer.
- Saving happens in `FocusHost` on both platforms, in the same update that settles the steps. The over-long question saves on its answer.
- iPhone: `PlanRFocusActivity` (start, update, end, keep awake) in the app target, and the drawing in the existing `PlanRWidget` target. It passes everything through the activity itself and needs no App Group, so it should work with the free signing team that leaves the widget empty on a real phone.
- The activity updates only when the session changes: start, pause, step, rest, finish. An app that was closed mid-session ends any leftover activity on its next launch unless that session is still going.

## Risks

- **The iPhone project file.** Another session has uncommitted edits to `project.pbxproj` and `Info.plist` in the main folder. This work changes both, so merging needs those committed first.
- **A real iPhone is needed** for the Lock Screen timer, the Dynamic Island and the screen staying on. The Simulator shows the first two but doesn't prove signing.
- **Read-only older apps.** Any device on an older build stops saving once a newer one syncs, until it's updated. Release web and iPhone together.

## Checks

- Unit tests: under a minute, normal, over-long with and without a planned length, two sessions in a day, saving twice, across midnight, merging two devices, an old session with no `startedAt`, 90-day trimming, deleting the task, a version 3 file loading unchanged.
- Browser tests, phone and desktop: start from Today, finish, "Focused" on the task page, still there after a reload; the over-long question; ticking done during a session.
- Simulator: light, dark, large text, VoiceOver labels, Lock Screen and Dynamic Island through start, pause, rest and finish.
- Your iPhone: the timer appears, the screen stays on, tapping opens focus.

## Order of work

1. Shared rules, storage and tests.
2. Start, Resume and saved time on web and iPhone.
3. Screen stays on, then the Lock Screen timer.

Steps 1 and 2 are useful without step 3, so they can merge first.
