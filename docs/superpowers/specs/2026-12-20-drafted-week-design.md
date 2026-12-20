# AI first, part 3: next week, drafted for you

Status: approved and built 2026-12-20. Two changes while building: "Better times" is headed "Better fit", since it also covers shorter sessions, and the model doesn't reword the intro line, which is only live totals.

## Intent

Parts 1 and 2 change one thing at a time. Part 3 looks at the whole week. Next week already exists, because tasks repeat, but nobody checks whether it's realistic: it repeats what didn't work, forgets what was left over, and often asks for more than gets done. PlanR should do that check, propose the fixes, and let the person approve them in under a minute.

## What you see

On Saturday, Sunday and Monday, Overview's week section gains one row, **"Next week is drafted"** ("This week is drafted" on Monday), with the number of changes and a **Look it over** button. "Plan my week" in the Assistant opens the same screen on any day.

```
 ✕            Next week
 Mon 21 – Sun 27 Dec

 14h 30m planned. You usually finish 11h.
 With these changes: 11h 45m.

 LEFT OVER
 ☑ Book dentist         Tue 5:00 PM
   Not done on Thursday

 A LIGHTER WEEK
 ☑ Skip Vocabulary, Wed and Fri
   Done 3 of the last 10
 ☐ Skip Evening walk, Thu
   Done 5 of the last 9

 BETTER TIMES
 ☑ Gym to 2:30 PM, every time it repeats
   Done 6 of the last 28 at 7:00 AM

 DAY BY DAY
 Mon 2h · Tue 1h 45m · Wed 1h 30m (was 2h) …

 [ Use this week ]
```

- Everything is ticked except extra cuts beyond what's needed. Untick what you don't want.
- Tap a left-over task to change its day or time. The totals and days update as you tick.
- **Use this week** applies the ticked changes at once, with one Undo for all of it.
- Closing without choosing changes nothing. The row stays until Monday ends. **Not this week** on the row hides it.

## What it can propose

At most 6 changes, in this order. Anything else stays as it is.

| Group | When | The change | Lasts |
| --- | --- | --- | --- |
| **Left over** | A one-off task wasn't done in the last 7 days. Repeating tasks don't count, since they come round again | Moved to free time next week, on the lightest day that fits | That task only |
| **A lighter week** | The week asks for at least 15% more than you usually finish | Skip the sessions you finish least often, until the week is within 10% of your usual | Next week only |
| **Better times** | A task keeps slipping, and a better time is free on all its days. At most 2 | The same new time or shorter session Insights suggests | Every time it repeats |
| **Pause** | A plan has had nothing done for two weeks | Pause the plan | Until you resume it |

What's never cut:

- Anything finished at least 70% of the time.
- A task's only session that week.
- Any session from a plan with a milestone due within 14 days.
- Run-plan sessions, which have their own weekly adjustment.
- Blocks, because they hold time and aren't work.

If that leaves too little to cut, the screen says plainly that the week is still over, rather than cutting something that matters.

## Rules

- **Nothing changes until "Use this week".** The draft is worked out when opened and never saved, so it's always current.
- **No history, no guesses.** With under 3 weeks of history there's no "usually finish" line and no lighter week. Left-over tasks still work from day one.
- **Nothing to change, nothing to show.** No row on Overview. "Plan my week" answers "Next week looks fine as it is: 10h planned, about what you usually finish."
- **Which week:** Friday to Sunday it's next week. Monday to Thursday it's the rest of this one: only days still ahead can change, and what's already done counts toward the total.
- **Time off** stays empty. Nothing is placed there and it doesn't count toward the total.
- **Said once.** Changes you untick stay quiet for the week, in Today, Insights and the Assistant too.
- **Plain words.** Never "you missed" or "you failed".

## Non-goals

- The rest of the Weekly Review: look back by goal, focus goal, saved reviews, the reminder. Those stay in the Phase 2 plan.
- Adding sessions because a goal is behind. That needs goal health (M4), and comes with Phase 2's coach rules.
- Inventing tasks, or rebuilding the week from scratch. A week someone doesn't recognise is one they won't follow.
- The web app, for now, as with parts 1 and 2.

## When to build it

The earlier plan was one feature with the Weekly Review. That waits on goal health (M4), which waits on a release. Nothing in this design needs either.

- **A. Build the drafted week now (chosen).** It's useful alone, and it becomes the Weekly Review's "Carry over", "Adjust" and "Plan next week" steps later. Phase 2's plan then shrinks: its Task 8 uses these functions instead of writing its own.
- **B. Wait and build both together.** One launch and no rework on the entry point. But the biggest gain sits behind a release, M4 and several Phase 2 tasks.

## Who drafts it

- **A. Rules draft it, the model only rewords the intro line (chosen).** Every time is really free, every number is real, it opens instantly, and it works with Apple Intelligence off.
- **B. The on-device model drafts it.** More flexible. But in our tests it's unreliable with dates and times, a week's schedule is a lot for it to hold, and a wrong week costs more trust than a wrong sentence.
- **C. A cloud model drafts it.** Better at this, but it sends the whole schedule off the phone, which breaks local-first.

## Parts

| Part | What it does |
| --- | --- |
| `packages/core/lib/weekDraft.ts` (new) | Builds the draft, works out totals for any set of ticks, applies it, records the answer. Built on `capacityModel`, `analyzeExecution`, `findAvailableSlots` and `applyAction` |
| `WeekDraftSheet.tsx` (new, iPhone) | The screen: groups, ticks, totals, days |
| Overview's week section | The row that opens it. Shown on every iPhone, unlike the written review, which needs Apple Intelligence |
| Assistant | Recognises "plan my week" and "plan next week", and opens the screen |
| `todaySuggestion.ts` | Its Undo, which keeps later edits, moves somewhere both can use |

The answer is kept in the same synced list as other dismissals. No change to the shape of saved data.

## How we know it works

- Tests for each group: when it appears, what's never cut, the caps, and the order.
- Over many generated weeks: the applied draft never creates an overlap that wasn't there, never touches the past, and the totals shown match the schedule after applying.
- Undo gives back exactly what was there and keeps edits made since.
- With a year of history, the draft opens in under 100 ms.
- On the simulator: light, dark, large text, VoiceOver labels, an empty week, a week that's over by a lot, and time off.
- Timed: from opening to "Use this week" in under a minute.

## Risks

- **Skipping can feel like giving up.** The wording is "a lighter week", it's one week only, and nothing is removed from the plan.
- **"Usually finish" can be too low after a bad month.** It uses the middle of the last 8 weeks, so one bad week doesn't move it. Every cut can be unticked.
- **Two weekend messages.** The written review and this sit in one section, so the weekend has one place to look.
