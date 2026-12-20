# AI first, part 1: implementation plan

> **For agentic workers:** built in one session with superpowers:executing-plans, test first, one commit per task.

**Goal:** One sentence to the Assistant adds, moves, finishes, skips, logs, pauses or deletes, after a tap on a card.

**Architecture:** `whenText` reads days and times out of a sentence. `assistantActions` turns the rest into a checked `AssistantAction`, a question, or nothing, and applies it as one schedule update. `AssistantView` asks it before its existing sorting, and shows one card.

**Tech stack:** TypeScript in `packages/core` (no React), React Native, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-20-ai-first-actions-design.md`

## Global constraints

- Nothing changes without a tap on a card. Every change has Undo.
- No model call for anything the rules can read. No cloud model. No change to saved data.
- Missing day: today if the time is still ahead, otherwise tomorrow. Missing time: any time (`allDay: true`). Missing length: 60 minutes.
- At most 4 choices when it isn't sure. A partial name match is always a question, never a card.
- Distress and unsafe goals are checked first, as now.
- Tap targets at least 44pt; both themes.

## Decisions the spec left open

- A bare hour from 1 to 6 is afternoon, 7 to 11 is morning, 12 is noon. "Tonight", "evening" and "dinner" make it evening; "morning" makes it morning.
- Two or more weekdays mean every week. One weekday means once, unless "every" or a plural.
- Moving one day of a repeating task skips that day and adds a one-off copy, the way catching up already does. Moving to another time on the same day writes that day's override.
- A task split across the day can't be moved by sentence: it says so and points to Edit.
- A sentence about something done that isn't on the schedule offers to add it as done.
- While a plan is being drafted, only "I did X", "what's on X" and "remind me" leave the draft; everything else is still about the draft.
- **Edit** shows for add and move, where there is something to edit.

## Review focus

1. "Run a 10K by March" and "learn guitar" still build a plan.
2. "Don't skip gym", "I haven't done gym", "did I do gym?" change nothing.
3. A card left open while the task is deleted elsewhere, or overnight: it says so instead of applying.
4. A one-off and a weekly task with the same name: asks which.
5. Moving or skipping one day leaves every other week, and history, alone.

## Tasks

- [ ] **1. `packages/core/lib/ai/whenText.ts`** (`tests/whenText.test.mjs`)
  `readWhen(text, now, toward: "future" | "past" = "future"): When`
  `When = { rest: string; dates: string[]; dateISO?: string; days?: DayKey[]; every?: boolean; interval?: number; unit?: "day" | "week" | "month"; dayOfMonth?: number; start?: number; end?: number; minutes?: number; part?: "morning" | "afternoon" | "evening"; shift?: number; deadline?: boolean }`
- [ ] **2. `packages/core/lib/ai/assistantActions.ts`, reading** (`tests/assistantActions.test.mjs`)
  `readRequest(text, schedule, now): Reading | null`, `reviseAction(action, text, schedule, now): AssistantAction | null`, `describeAction(action, schedule, now): ActionCardText`
- [ ] **3. Same file, applying**
  `actionProblem(action, schedule, now): string | null`, `applyAction(action, now): (prev) => Schedule`, `doneLine(action, schedule, now): string`
- [ ] **4. `AssistantCards.tsx` `ActionCard`, `AssistantView.tsx`, `IOSScheduleApp.tsx`, `TaskSheet.tsx` (`initialDraft`)**, `PRODUCT.md`, `cantDo` wording
- [ ] **5. `tests/assistantRequests.test.mjs`**: 120 requests, 40 written after the rules and not used to tune them. At least 90% overall and 85% on the unseen 40, with no wrong task. Then the 16 December routing set through the real model: at least 52 of 55.
- [ ] **6. Simulator**: every card, light and dark, with the model off.
