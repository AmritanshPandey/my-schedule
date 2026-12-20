# AI first, part 2: Today opens with one suggestion

Status: draft 2026-12-20, waiting for approval.

## Intent

The Today page shows what's planned, but not when the plan needs changing. PlanR already works that out: a session missed yesterday that fits today, a task parked at a time that rarely works, a plan gone quiet. The findings are spread over Overview (Needs attention, Insights) and the Assistant's opening line. Part 2 puts the one that matters most at the top of Today, as a change to accept with one tap.

## What you see

```
Today                                 ✎  +
2/6 done

┌────────────────────────────────────────┐
│ Easy run slipped yesterday           ✕ │
│ Do it today, 5:00–5:45 PM              │
│ You're free then                       │
│                                        │
│ [ Do it today ]   Edit                 │
└────────────────────────────────────────┘

Any time   Drink water 0.5/2 L
9:00   Deep work
```

- **The main button** names the change ("Do it today", "Move to 8:00 AM", "Shorten to 30 min", "Pause plan"). One tap applies it, and the usual message with Undo appears.
- **Edit** opens the screen where you can change it yourself, and the card stays until something is saved.
- **✕** means not now.
- The card has three lines at most: what happened, the change, and the reason in real numbers.

## What it can suggest

The first one that applies, in this order:

| When | The card says | Main button | Edit opens | After ✕ |
| --- | --- | --- | --- | --- |
| A task still ahead today sits at a time you rarely finish, and a better time later today is free | "Deep work is at 8:00 PM. You finish 30% of what you plan in the evening, 78% in the afternoon." | Move to 2:00 PM (today only) | The task form, as from Overview (changes there apply every time it repeats) | That task is left alone today |
| Something was missed in the last 3 days, and it fits today | "Easy run slipped yesterday. You're free at 5:00 PM." | Do it today | The missed-task screen, which also has "Mark done" if you did it | That miss isn't suggested again; it stays in Needs attention |
| A task keeps slipping, and a new time or a shorter session would help | "Gym keeps slipping. Done 2 of the last 9." | Move to 7:00 AM / Shorten to 30 min (every time it repeats) | The task form | Hidden for the rest of the week, as in Insights now |
| A plan has had nothing done for two weeks | "Learn Spanish has gone quiet." | Pause plan | The plan's page | Same |

If a task fits both the first and third rows, the third wins, because it fixes the cause.

Not shown here, because there is no change to accept: wins, check-ins that are due, what's next, streaks at risk and milestone warnings. They stay where they are.

## Rules

- **One a day.** After you accept or dismiss one, nothing else appears until tomorrow. Undo brings the card back.
- **No suggestion, no card.** There is never an "all good" message.
- **It never moves the list under your thumb.** The card is worked out before Today is drawn. During the day it can leave, but a new one only appears the next time you open Today.
- **It's always current.** If the task gets done, moved or deleted, the card goes away. Accepting checks again first.
- **It never overfills the day.** A missed task isn't offered if the same task is already planned today, or if today already holds more than you finish on a typical day. With under 3 weeks of history there's no typical day yet, so only the free time counts.
- **Only on today's date**, and not while editing the day or on time off.
- **Said once.** The Assistant's opening line skips whatever Today is showing or has had dismissed.

## Non-goals

- The web app, for now, as with part 1. The rules live in shared code, so it can follow.
- Notifications.
- Removing Needs attention or Insights from Overview. Once this has been used for a while, it may be worth trimming them.
- Planning the week. That's part 3.

## Approaches

- **A. Rules choose, fixed wording (chosen).** Instant, private, works with Apple Intelligence off, and every number is real. The wording is plainer than a model's.
- **B. The on-device model chooses or writes it.** Warmer wording. But it takes seconds, so the card would either appear late and push the list down or hold up the page, and it can get numbers wrong.
- **C. Show the Assistant's opening line as a card.** Least work, since it already picks one thing. But it often picks a win or "next up", which leaves nothing to accept.

## Parts

| Part | What it does |
| --- | --- |
| `packages/core/lib/todaySuggestion.ts` (new) | Picks the one suggestion, writes the card, applies it, dismisses it. Built on `selectNeedsAttention`, `catchUpMoves`, `analyzeExecution` and `applyAction` |
| `TodaySuggestionCard.tsx` (new, iPhone) | The card: a normal card with a hairline border, 44pt buttons, works with VoiceOver and reduced motion |
| `IOSScheduleApp.tsx` | Places it under the Today heading, and opens the right screen for Edit |
| `assistantNotice.ts` | Skips what Today already said |

Decisions are kept in the same synced list as other dismissals, so answering on one device counts on the others. No change to the shape of saved data, and no native code.

## How we know it works

- Tests for each row: when it appears, when it doesn't, accept, Undo back to exactly what was there, ✕, and only one a day.
- Tests that it never offers a time that's taken or past, never touches a paused plan, and never suggests on time off.
- On a year of demo data, picking the suggestion takes under 50 ms, so Today opens as fast as before.
- Each kind of card checked on the simulator in light and dark, with large text, and with Apple Intelligence off.

## Risks

- **A wrong or nagging suggestion costs trust.** One a day, real numbers, and ✕ that sticks are the guard. If most get dismissed, the order or the rules need changing.
- **New users see nothing for a while.** Rows 1, 3 and 4 need weeks of history. Row 2 works from the first missed task.
