# Assistant eval baseline

The reference run: 20 December 2026, app code at main `135b808`, 101 cases × 2
runs, macOS 26.6. Compare a new `results/latest.md` with this one. With 2 runs
per case, a few cases either way is noise.

| Kind | Cases passing | Runs passing | Median turn | Cases at `9025ebf` |
|---|---|---|---|---|
| route | 27/33 | 82% | 0.5 s | 27/33 |
| intake | 4/8 | 69% | 2.7 s | 7/8 |
| plan | 7/8 | 88% | 3.9 s | 6/8 |
| adjust | 7/11 | 73% | 4.5 s | 7/11 |
| quick | 2/15 | 13% | 1.2 s | 2/15 |
| say | 12/15 | 80% | rules | new |
| steps | 7/8 | 94% | 3.2 s | 7/8 |
| today | 2/3 | 83% | 4.9 s | 1/3 |

A case passes only if it passes every run. All 123 conversation turns answered.
Without `say`, 119 of 172 runs passed, against 120 of 172 at `9025ebf`.
Another build started on the Mac during the run, so don't read much into the times.

**Intake didn't get worse.** Its prompts, schemas and checks are unchanged
since `9025ebf`. Run 6 times each, its cases passed 36 of 48 runs (75%), so 7/8
was a lucky run. One of the 12 misses was the check's fault ("How much do you
currently weigh?"), since corrected in `cases.mjs`.

## One sentence to one change

The Assistant now reads a sentence with its own rules first
(`assistantActions.ts`). `say` types the Quick add sentences to it: 12 of 15
come back as the right task, at the right time, with no model call. The other
three ("read 20 pages", "45 minute easy run", "study for the exam in 3 days, 2
hours") start a new goal. `say` checks the category softly, because the rules often leave it out.

`quick` is "Fill in from title" in the new-task form, which still asks the model.

## What still fails

- **Fill in from title** drops or misplaces dates, times and lengths.
- **The app's own rules misread requests:** "make the 5k plan lighter", "can I
  only run twice a week instead" and "am I on track for the 5k?" start a new goal;
  "how consistent have I been with spanish" changes a plan; "what should I be
  doing right now" gets "I can't do that".
- **Intake asks what they already said**, mostly the amount or the deadline.
- **Changing one session sometimes changes others**, or goes the wrong way.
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
- `intake/half` #2 doesn't ask what they said: What is your deadline for completing the half marathon?
- `intake/trip` #2 2-3 usable questions: kept 1 of 2: ["How many hours a week do you think you can realistically dedicate to Spanish practice?","Do you have any specific resources or materials you'd like to use for your Spanish practice?"]
- `intake/weight` #1 doesn't ask what they said: How much weight do you want to lose?
- `intake/weight` #2 doesn't ask what they said: How much weight do you want to lose?
- `intake/app` #2 doesn't ask what they said: What's your deadline for shipping the app?
- `plan/books` #1 realistic length: 10 weeks, wanted 48-52
- `plan/books` #1 measure starts and ends right: 6 → 20 books, wanted 0 → 20
- `plan/books` #1 milestones usable: kept 0: [{"title":"Read 10 books in 10 weeks","week":10,"target":10},{"target":15,"week":10,"title":"Read 15 books in 15 weeks"},{"target":20,"title":"Read 20 books in 20 weeks","week":10}]
- `plan/books` #2 counts progress: 
- `adjust/5k-lighter` #2 only goes down: t-long.sessionsPerWeek=2
- `adjust/5k-harder` #1 only goes up: t-easy.sessionsPerWeek=2
- `adjust/5k-harder` #2 only goes up: t-easy.sessionsPerWeek=1
- `adjust/5k-long-hour` #2 leaves the rest alone: also changed t-easy
- `adjust/es-conv-morning` #1 leaves the rest alone: also changed t-lesson
- `adjust/es-conv-morning` #2 leaves the rest alone: also changed t-lesson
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
- `say/read-pages` #1 offers the task: got newPlan (by rules)
- `say/read-pages` #2 offers the task: got newPlan (by rules)
- `say/easy-run` #1 offers the task: got newPlan (by rules)
- `say/easy-run` #2 offers the task: got newPlan (by rules)
- `say/study` #1 offers the task: got newPlan (by rules)
- `say/study` #2 offers the task: got newPlan (by rules)
- `steps/legs` #2 sets and reps on every exercise: [{"title":"Warm-up","sets":1,"reps":10},{"title":"Squats","sets":4,"reps":10,"weight":10},{"title":"Bench press","sets":3,"reps":10,"weight":10},{"title":"Pull ups","sets":2,"reps":10},{"title":"Planks"},{"title":"Cool down"}]
- `today/lunchtime` #2 true to the facts: numbers not in the facts: 1: "Today, you have six things planned, none of which have been done. You have work from 9:00 AM to 1:00 PM, and then you have a family dinner, a conversation practice session, and a Spanish lesson."
