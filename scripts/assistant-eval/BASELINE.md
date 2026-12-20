# Assistant eval baseline

The reference run: 20 December 2026, Assistant code at main `9025ebf`,
86 cases × 2 runs on a quiet Mac, macOS 26.6. Compare a new `results/latest.md`
with this one. With 2 runs per case, a case or two either way is noise.

| Kind | Cases passing | Runs passing | Median turn | Cases before the fix | Median before |
|---|---|---|---|---|---|
| route | 27/33 | 82% | 0.5 s | 17/33 | 30.0 s |
| intake | 7/8 | 88% | 5.0 s | 6/8 | 3.4 s |
| plan | 6/8 | 81% | 4.2 s | 0/8 | 4.5 s |
| adjust | 7/11 | 77% | 2.5 s | 8/11 | 10.3 s |
| quick | 2/15 | 13% | 0.7 s | 2/15 | 0.6 s |
| steps | 7/8 | 88% | 1.2 s | 6/8 | 0.9 s |
| today | 1/3 | 67% | 1.7 s | 3/3 | 1.0 s |

A case passes only if it passes every run. "Before the fix" is `7b7ebf9`
(16 December), when the model could call tools to look up the schedule.

## The lookup loop is fixed

Before, 45 of 114 conversation turns never gave an answer, most of them stuck
repeating the same lookup. Main's `01dbd92` took the tools away and puts the
schedule in the instructions: all 124 conversation turns here answered.

The other fix tried (`06d591c` on `feat/assistant-evals`: keep the tools, stop a
turn that loops, ask again without them) also answered every turn, but passed
fewer plan cases (3/8, with route 28/33 and adjust 9/11) and
took about three times as long per plan turn. Plans also gained from main
working out the length from the deadline, so that isn't a like-for-like test.

## What still fails

- **Quick add** drops or misplaces dates, times and lengths in the sentence.
- **The app's own rules misread requests:** "make the 5k plan lighter", "can I
  only run twice a week instead" and "am I on track for the 5k?" start a new goal;
  "how consistent have I been with spanish" changes a plan; "what should I be
  doing right now" gets "I can't do that".
- **Changing one session sometimes changes others** in the same plan.
- **Today** sometimes makes up times. The app catches this and shows the facts.

- `route/goal-knee` #1 right request: got catchUp (by model)
- `route/goal-knee` #2 right request: got catchUp (by model)
- `route/today-3` #1 right request: got cant (by rules)
- `route/today-3` #2 right request: got cant (by rules)
- `route/adj-5k` #1 right request: got newPlan (by rules)
- `route/adj-5k` #2 right request: got newPlan (by rules)
- `route/adj-runs` #1 right request: got newPlan (by rules)
- `route/adj-runs` #2 right request: got newPlan (by rules)
- `route/prog-2` #1 right request: got newPlan (by rules)
- `route/prog-2` #2 right request: got newPlan (by rules)
- `route/prog-3` #1 right request: got adjustPlan (by rules)
- `route/prog-3` #2 right request: got adjustPlan (by rules)
- `intake/weight` #1 doesn't ask what they said: How much weight do you want to lose?
- `intake/weight` #2 doesn't ask what they said: How much weight are you hoping to lose?
- `plan/half` #1 measure starts and ends right: 8 → 100 km, wanted 8 → 21.1
- `plan/books` #1 counts progress: undefined
- `plan/books` #2 realistic length: 20 weeks, wanted 48-52
- `plan/books` #2 measure starts and ends right: 6 → 20 books, wanted 0 → 20
- `adjust/5k-harder` #2 changes something: [{"partOfDay":"morning","taskId":"t-long","sessionsPerWeek":1,"minutes":45},{"sessionsPerWeek":3,"taskId":"t-easy","minutes":30,"partOfDay":"morning"}]
- `adjust/5k-harder` #2 only goes up: no change
- `adjust/5k-long-hour` #2 leaves the rest alone: also changed t-easy
- `adjust/es-conv-morning` #1 leaves the rest alone: also changed t-lesson
- `adjust/es-conv-morning` #2 leaves the rest alone: also changed t-lesson
- `adjust/es-conv-45` #2 t-conv minutes: got no change, wanted 45
- `adjust/es-conv-45` #2 leaves the rest alone: also changed t-lesson
- `quick/dentist` #1 startTime: got none, wanted 15:00
- `quick/dentist` #2 startTime: got none, wanted 15:00
- `quick/gym-fri` #1 dateISO: got 2026-12-16, wanted 2026-12-18
- `quick/gym-fri` #1 categoryId: got c-run, wanted c-str
- `quick/gym-fri` #2 dateISO: got 2026-12-16, wanted 2026-12-18
- `quick/gym-fri` #2 categoryId: got c-run, wanted c-str
- `quick/spanish-tonight` #1 dateISO: got none, wanted 2026-12-15
- `quick/spanish-tonight` #1 startTime: got none, wanted 20:00
- `quick/spanish-tonight` #1 durationMinutes: got none, wanted 30
- `quick/spanish-tonight` #2 dateISO: got none, wanted 2026-12-15
- `quick/spanish-tonight` #2 startTime: got none, wanted 20:00
- `quick/spanish-tonight` #2 durationMinutes: got none, wanted 30
- `quick/long-run` #1 dateISO: got none, wanted 2026-12-19
- `quick/long-run` #1 durationMinutes: got none, wanted 90
- `quick/long-run` #2 dateISO: got none, wanted 2026-12-19
- `quick/long-run` #2 durationMinutes: got none, wanted 90
- `quick/rent` #1 dateISO: got none, wanted 2026-12-21
- `quick/rent` #2 dateISO: got none, wanted 2026-12-21
- `quick/deep-work` #1 dateISO: got none, wanted 2026-12-16
- `quick/deep-work` #1 startTime: got none, wanted 14:00
- `quick/deep-work` #1 durationMinutes: got none, wanted 120
- `quick/deep-work` #2 dateISO: got none, wanted 2026-12-16
- `quick/deep-work` #2 startTime: got none, wanted 14:00
- `quick/deep-work` #2 durationMinutes: got none, wanted 120
- `quick/design-meeting` #1 dateISO: got 2026-12-16, wanted 2026-12-17
- `quick/design-meeting` #1 categoryId: got c-work, wanted none
- `quick/design-meeting` #2 dateISO: got 2026-12-16, wanted 2026-12-17
- `quick/design-meeting` #2 categoryId: got c-work, wanted none
- `quick/haircut` #1 dateISO: got none, wanted 2026-12-15
- `quick/haircut` #1 startTime: got none, wanted 17:00
- `quick/haircut` #2 dateISO: got none, wanted 2026-12-15
- `quick/haircut` #2 startTime: got none, wanted 17:00
- `quick/easy-run` #1 durationMinutes: got none, wanted 45
- `quick/easy-run` #2 durationMinutes: got none, wanted 45
- `quick/study` #1 dateISO: got none, wanted 2026-12-18
- `quick/study` #1 durationMinutes: got none, wanted 120
- `quick/study` #2 dateISO: got none, wanted 2026-12-18
- `quick/study` #2 durationMinutes: got none, wanted 120
- `quick/groceries` #1 startTime: got none, wanted 18:30
- `quick/groceries` #1 categoryId: got c-work, wanted none
- `quick/groceries` #2 startTime: got none, wanted 18:30
- `quick/groceries` #2 categoryId: got c-work, wanted none
- `quick/yoga` #1 dateISO: got 2026-12-16, wanted 2026-12-20
- `quick/yoga` #1 startTime: got none, wanted 08:00
- `quick/yoga` #2 dateISO: got 2026-12-16, wanted 2026-12-20
- `quick/yoga` #2 startTime: got none, wanted 08:00
- `quick/standup` #1 startTime: got none, wanted 09:30
- `quick/standup` #1 durationMinutes: got none, wanted 15
- `quick/standup` #2 startTime: got none, wanted 09:30
- `quick/standup` #2 durationMinutes: got none, wanted 15
- `steps/intervals` #1 minutes add up to the session: 30 of 40 min
- `steps/intervals` #2 minutes add up to the session: 30 of 40 min
- `today/lunchtime` #1 true to the facts: numbers not in the facts: 1, 48, 2, 3, 4, 5, 5, 30, 30, 7, 8: "Today, you have 6 things planned: Work from 9:00 AM to 1:48 PM, Strength from 2:00 PM to 3:00 PM, Family dinner from 4:00 PM to 5:00 PM, Conversation practic
- `today/evening` #1 true to the facts: numbers not in the facts: 10: "Today's schedule is packed. You have six things planned, all of which are scheduled to start at 10:00 AM. Your first scheduled activity is a Spanish lesson at 8:00 PM."
