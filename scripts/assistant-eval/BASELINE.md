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
| quick | 13/15 (was 2/15) | 87% | rules | 2/15 |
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

## Example plans (22 December 2026)

18 plan requests, committed before the examples were written, with and without
them on the same code:

| Requests | Without examples | With examples |
|---|---|---|
| `held`, 2 runs each | 10/36 | 30/36 |
| `held`, after merging `bc66d6e`, 1 run each | not run | 15/18 |
| `dev`, already read, 1 run each | not run | 18/18 |
| `tuned`, 2 runs each | not run (33/38 before the examples) | 35/38 |
| Intake, 2 runs each | not run | 22/22 |

The same person wrote the requests and the examples, so expect less on real
goals. Of 150 goals Apple's model wrote itself, after the matching rules were
last tuned, 104 matched an example and about 8 of those matched a poor one.

Of the 9 `held` misses, 3 were the bank exam example saying "basics" and 3 were
the nail-biting case's word check, which doesn't know "swap action". The rest
were vague checkpoints from the model ("Excel basics"). The exam wording was
fixed, drawing and thesis examples added, and the matching rules tightened after
these scores.

After those edits, and a minimum length when the person gives none, the `tuned`
set passed 19/19 in 1 run. `held` was not rerun in full on the final code.

## Plans for each kind of goal (22 December 2026)

The plan cases grew from 11 to 19 (guitar, chess, a novel, YouTube, cooking,
sleep, 5k, drawing), with three new hard checks: checkpoints you can tell you
reached, sessions that aren't named after a checkpoint, and sessions that fit
the goal. So the `plan` row above can't be compared with these. 19 cases x 2 runs:

| | Runs passing | Cases passing |
|---|---|---|
| Before (main `7bf3d9d`) | 6/38 | 1/19 |
| With the guides (`planGuides.ts`) | 28/38 | 10/19 |
| Plus their own numbers and renamed sessions | 33/38 | 14/19 |

The app now renames a session that copies a checkpoint, so that hard check
always passes when there's a name to use; "model named no session after a
checkpoint" (76%) is the model on its own.

Weekly time used to dip between phases in about half of the model's plans. The
app now evens it out (`buildUp`), with an easier last phase allowed before a
race or an exam. That is a new hard check, "weekly time builds up"; "model's own
build-up" (50%) is the model on its own. Replayed on 117 saved plans, dips went
from 32 to 0. A fresh run (19 cases x 1) passed 16/19, and all 18 plans that
got as far as sessions built up.

The model sometimes gave a 60,000-word novel 2 weeks. The app now sets a minimum
from the amount (`shortestWeeks`: 4,000 words, one video or one book a week)
when they gave no deadline. Fresh runs: novel 5/5, youtube 2/2. The model's own
length was long enough in all 7, so the minimum was also checked with the model
told to draft 2 weeks: 4/4 became 15-week plans that pass.

Milestones for things counted up (words, books, videos) came too early: 15 of 20
books by week 20 of 52. The app now spaces them evenly (`paceMilestones`), with a
hard check, "milestones aren't too early". On 43 saved plans, early ones went
from 10 to 0; 8 fresh plans (novel, books, youtube) all passed.

Still weak: some checkpoints are vague ("Improve Verbal skills"). The guides were
tuned on these 19 cases, so the scores above flatter them on other goals.

## One sentence to one change

The Assistant now reads a sentence with its own rules first
(`assistantActions.ts`). `say` types the Quick add sentences to it: 12 of 15
come back as the right task, at the right time, with no model call. The other
three ("read 20 pages", "45 minute easy run", "study for the exam in 3 days, 2
hours") start a new goal. `say` checks the category softly, because the rules often leave it out.

`quick` is "Fill in from title" in the new-task form. It was rerun on its own
after the form started using the same reader (`readTaskTitle`), and asks the
model only when the title says no day, time or length. Both misses lack only
the category. The rest of the table is from before that change.

## Single tasks, 22 December 2026

The task reader before (`7bf3d9d`) and after `feat/assistant-tasks`, on the same
cases. By rules alone, one run each, because the rules always answer the same:

| Set | Before | After |
|---|---|---|
| dev | 13/39 | 39/39 |
| held | 11/32 | 32/32 |

`held` was scored before and after without tuning to it, but the same author
wrote both sets, so expect real sentences to do worse. With the model, 2 runs
each: `say` 12/15 → 15/15, `quick` 13/15 → 15/15, `route` 27/33 both times.
"go to the gym 3 times a week" goes to the model, which reads it as a change to
a plan both times. This replaces the `say` and `quick` misses listed below.

Later the same day, sentences written before seeing any result:

| Set | First score | After fixing its misses |
|---|---|---|
| 28 new (now in dev) | 21/28 | 28/28 |
| 24 more (in held) | 22/24 | 24/24 |

The first score is the one to expect of new sentences. The 26 sentences first
tried by hand on 22 December, 9 of them wrong then, all come out right.

## What still fails

- **Fill in from title** leaves the category empty when no block of yours has a similar name.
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
- `say/read-pages` #1 offers the task: got newPlan (by rules)
- `say/read-pages` #2 offers the task: got newPlan (by rules)
- `say/easy-run` #1 offers the task: got newPlan (by rules)
- `say/easy-run` #2 offers the task: got newPlan (by rules)
- `say/study` #1 offers the task: got newPlan (by rules)
- `say/study` #2 offers the task: got newPlan (by rules)
- `steps/legs` #2 sets and reps on every exercise: [{"title":"Warm-up","sets":1,"reps":10},{"title":"Squats","sets":4,"reps":10,"weight":10},{"title":"Bench press","sets":3,"reps":10,"weight":10},{"title":"Pull ups","sets":2,"reps":10},{"title":"Planks"},{"title":"Cool down"}]
- `today/lunchtime` #2 true to the facts: numbers not in the facts: 1: "Today, you have six things planned, none of which have been done. You have work from 9:00 AM to 1:00 PM, and then you have a family dinner, a conversation practice session, and a Spanish lesson."
- `quick/gym-fri` #1, #2 categoryId: got none, wanted c-str
- `quick/deep-work` #1, #2 categoryId: got none, wanted c-work
