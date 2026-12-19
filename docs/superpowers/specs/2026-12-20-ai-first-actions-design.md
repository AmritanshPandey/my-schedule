# AI first, part 1: say it, and it's done

Status: draft 2026-12-20, waiting for approval.

## Intent

PlanR should run the week, with the person approving changes, instead of being a planner with a chat button. Three parts, in order:

1. **This document.** Tell the Assistant anything, and it can do every basic action, on any day.
2. Today opens with one suggestion (Accept, Edit, Dismiss).
3. The Assistant drafts next week. Built as one feature with the Weekly Review in the Phase 2 Goal Layer design.

Suggestions aren't much use while the Assistant can't act on them, so acting comes first.

Today it can build a plan, change one, move missed sessions, and read out today. Asked to add one task, delete something, tick something off, or read out Friday, it says it can't.

## Goals

- One sentence is enough for: add, move, complete, skip, log an amount, pause or resume a plan, delete, and "what's on <day>?".
- Every change shows a filled-in card first. One tap applies it, and Undo reverses it exactly.
- It never acts on the wrong thing. Two matches means it asks which one.
- Typing or speaking: the keyboard's own microphone covers speech.

## Non-goals

- The web app. Its assistant uses a different model and review step, so it follows once this works on the phone.
- A cloud model. Everything stays on the device.
- Several requests in one sentence. The first version says it does one at a time and asks which to do first.
- Logging trackers (weight, distance). The goal and tracker change on `feat/goal-owns-target` is moving them, so this comes after that merges.
- Creating or deleting goals.

## Anti-goals

- Any change without a tap on a card.
- Ticking something off on Today getting slower, or waiting for the model.
- A guessed day, time or task that isn't visible on the card.

## What they say, and what they see

| They say | The card | Built on |
| --- | --- | --- |
| "dentist tuesday at 3" | New task: Dentist, Tue 22 Dec, 3:00–4:00 PM, once. **Add** | `draftTask`, `createTask` |
| "gym mon wed fri at 7am" | New task: Gym, Mon Wed Fri, 7:00–8:00 AM, every week. **Add** | same |
| "move deep work to saturday" | Deep work: Fri 9:00 AM → Sat 9:00 AM, this week only. **Move** | `setTaskException` |
| "ran my easy run this morning" | Easy run, today. **Mark done** | `taskActions` |
| "drank 500 ml of water" | Hydrate: 0.5 → 1 L of 2 L. **Log** | `logRoutineAmount` |
| "skip gym today" | Gym, today only. **Skip** | `setTaskException` |
| "pause marathon training" | Marathon Training and its 8 tasks. **Pause** | `togglePlanPaused` |
| "delete the dentist task" | Dentist, Tue 22 Dec. **Delete** (red) | `applyTaskDelete` |
| "what's on friday?" | Friday's list. Nothing to confirm | `selectTodayTasks` |

Rules:
- Each card has the action, **Edit** (opens the normal task sheet, filled in) and **Not now**.
- Missing a day: today if the time is still ahead, otherwise tomorrow, and the card shows it. Missing a time: an "Any time" task. Missing a length: 60 minutes.
- If the time overlaps something, the card names it and offers the next free time. It doesn't block.
- A repeating task: move and skip change one day. Delete asks "just this one or every week?".
- Deleting a plan stays on the plan's page, because it removes far more than one sentence suggests. The Assistant offers **Pause** and **Open plan** instead.
- After applying, the reply is one short line ("Added. Tuesday at 3:00 PM.") with Undo.
- Two or more matches: it lists up to 4 to tap. None: it says so and offers to add it as a new task.

## How it decides

1. **Safety and plain rules first**, as now (`assistantTriage.ts`). Clear verbs (add, move, skip, pause, delete, done) are recognised without the model.
2. **Dates and times are read by code.** The model is unreliable with them. A new `whenText.ts` reads "tomorrow", "tuesday", "3pm", "for 30 min", "every weekday". `parseTaskLine` is reused for time ranges.
3. **The target is matched by code** against the person's own tasks, routines and plans, preferring the day they named.
4. **The model only fills gaps:** a message the rules can't sort, or a title that won't separate cleanly from the rest. Its answer passes the same checks.

So common requests are instant, and still work when Apple Intelligence is off. Today the Assistant needs it for everything; here it would open without it and only plan building would be unavailable.

A request that could be a goal or a task ("learn guitar") still goes to plan building. A day or a clock time with no deadline makes it a task.

## Where it lives

- The green button stays. The message field's hint becomes "Add a task, move one, or describe a goal…".
- The Today page's + button keeps opening the normal form. It's faster for people who know what they want to tap.

## Approaches

- **A. Rules first, the model for the rest (chosen).** Instant, private, testable, works without Apple Intelligence. Costs: rules need upkeep and know only English; other languages depend on the model.
- **B. The model reads everything into an action.** Less code and more flexible wording. In the hard test the small model mixed up days ("what's on Friday?" became today) and created plans from errands, so it would be wrong too often to trust with someone's schedule.
- **C. A cloud model with actions as tools.** Best understanding. Costs money per use, needs a connection, and sends the schedule off the phone, against "local-first and instant".

## Parts

| Part | What it does |
| --- | --- |
| `packages/core/lib/ai/whenText.ts` (new) | Text to date, days, time, length and repeat, plus the words left over |
| `packages/core/lib/ai/assistantActions.ts` (new) | Text to a checked action or a question; describes it for the card; applies it as one schedule update |
| `assistantTriage.ts` | The current "I can't do that" replies become actions, apart from deleting plans and goals |
| `AssistantCards.tsx`, `AssistantView.tsx` | One action card, a "which one?" list, and opening without the model |
| `PRODUCT.md` | AI is no longer "a strategy tool, not a coach in the phone app": it acts on the phone, with approval |

No change to saved data. No native code is expected.

## How we know it works

- A list of 120 real-sounding requests, 40 of them written after the rules and not used to tune them. Target: at least 90% right overall, 85% on the unseen 40, and **no case where the card names the wrong task or day without showing it**.
- Every action is tested for applying once, undoing exactly, and leaving other days alone.
- The same routing test as 16 December stays at 52 of 55 or better.
- Each card checked on the simulator in light and dark, and with Apple Intelligence off.
- The test set on `feat/assistant-evals` becomes the home for these cases if it has merged by then.

## Risks

- `feat/goal-owns-target` is large and changes shared logic. This work stays in new files where it can and merges after it, or rebases.
- Finishing a task by sentence is slower than a tap. That's fine: it's there for when the Assistant is already open.
