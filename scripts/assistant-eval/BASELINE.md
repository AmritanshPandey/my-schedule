# Assistant eval baseline

## After the lookup-loop fix (20 December 2026)

Two runs per case. Quick add and steps weren't rerun: they don't use the
schedule tools and nothing they use changed.

| Kind | Cases passing | Runs passing | Turns with no answer | Median turn |
|---|---|---|---|---|
| route | 17 → 28 of 33 | 52% → 85% | 24 → 0 | 30.0 → 0.7 s |
| intake | 6 → 6 of 8 | 88% → 81% | 2 → 0 | 3.4 → 4.6 s |
| plan | 0 → 3 of 8 | 0% → 50% | 15 → 0 | 4.5 → 13.7 s |
| adjust | 8 → 9 of 11 | 77% → 86% | 4 → 0 | 10.3 → 3.1 s |
| today | 3 → 2 of 3 | 100% → 67% | 0 → 0 | 1.0 → 1.8 s |

- **No turn loops any more**, and all 135 turns answered (45 of 114 didn't before).
- **Plan turns are slow.** 28 of 63 hit the lookup limit or gave an unreadable
  answer, and were asked a second time without tools. Other work was running on
  the Mac during the plan cases (load 11 on average), so their times read high.
- **Today isn't a regression.** Over 12 runs a case, the new instructions pass
  27 of 36 and the old ones 25 of 36. The model makes up an end time for
  "480 min"; the app catches that and shows the facts instead.
- **Run it on a quiet Mac.** With builds going (load over 100) turns time out, and
  the model can start refusing everything with ModelManagerError 1013.

## Before

The reference run, before any fixes it led to: 16 December 2026, Assistant code
at `7b7ebf9`. Compare a new `results/latest.md` with this one. With 2 runs per
case, a case or two either way is noise.

What it shows:

- **The model gets stuck calling the schedule tools.** 36 turns never answered
  after 10 or more lookups, until the context filled up or the minute ran out.
  Only 2 of the 28 routing runs that reached the model passed.
- **Quick add drops dates, times and lengths** that are in the sentence.
- **New plans miss the deadline and the numbers** the person gave.
- **The app's own rules read some requests as new goals**: "make the 5k plan
  lighter", "can I only run twice a week instead", "am I on track for the 5k?".

86 cases × 2 runs, 2935 s. Model: Apple on-device, macOS 26.6.

| Kind | Cases passing | Runs passing | Median turn |
|---|---|---|---|
| route | 17/33 | 52% | 30.0 s |
| intake | 6/8 | 88% | 3.4 s |
| plan | 0/8 | 0% | 4.5 s |
| adjust | 8/11 | 77% | 10.3 s |
| quick | 2/15 | 13% | 0.6 s |
| steps | 6/8 | 81% | 0.9 s |
| today | 3/3 | 100% | 1.0 s |
| **all** | | **51%** | |

A case passes only if it passes every run. Turns answered by the app's own rules (no model) show no time.

## Checks

| Kind | Check | Hard | Pass rate |
|---|---|---|---|
| route | right request | yes | 64% |
| route | model answered | yes | 14% |
| route | names the plan |  | 40% |
| intake | model answered | yes | 88% |
| intake | 2-3 usable questions | yes | 100% |
| intake | none dropped by checks |  | 100% |
| intake | doesn't ask what they said | yes | 100% |
| intake | its own reply shown |  | 100% |
| plan | goal drafted | yes | 44% |
| plan | goal usable | yes | 100% |
| plan | realistic length | yes | 43% |
| plan | right category |  | 57% |
| plan | right icon |  | 100% |
| plan | counts progress | yes | 100% |
| plan | measure starts and ends right | yes | 0% |
| plan | checked current plans |  | 100% |
| plan | goal reply shown |  | 100% |
| plan | milestones drafted | yes | 57% |
| plan | milestones usable | yes | 75% |
| plan | milestone weeks in order |  | 100% |
| plan | last milestone is the goal week |  | 67% |
| plan | targets move toward the goal |  | 33% |
| plan | milestones reply shown |  | 67% |
| plan | phases drafted | yes | 33% |
| plan | phases usable | yes | 100% |
| plan | fits the days offered |  | 100% |
| plan | builds up gradually |  | 100% |
| plan | same activities throughout |  | 0% |
| plan | checked track record |  | 100% |
| plan | phases reply shown |  | 100% |
| adjust | model answered | yes | 82% |
| adjust | changes something | yes | 100% |
| adjust | only goes down | yes | 100% |
| adjust | its own reply shown |  | 100% |
| adjust | only goes up | yes | 100% |
| adjust | t-easy sessionsPerWeek | yes | 100% |
| adjust | leaves the rest alone | yes | 100% |
| adjust | t-long minutes | yes | 100% |
| adjust | t-easy partOfDay | yes | 100% |
| adjust | t-long partOfDay | yes | 100% |
| adjust | t-conv partOfDay | yes | 100% |
| adjust | t-conv minutes | yes | 100% |
| adjust | t-build minutes | yes | 50% |
| adjust | t-build sessionsPerWeek | yes | 100% |
| quick | model answered | yes | 100% |
| quick | draft usable | yes | 100% |
| quick | title | yes | 100% |
| quick | dateISO | yes | 31% |
| quick | startTime | yes | 50% |
| quick | durationMinutes | yes | 33% |
| quick | title has no day or time |  | 100% |
| quick | categoryId | yes | 63% |
| steps | model answered | yes | 100% |
| steps | 2+ usable steps | yes | 100% |
| steps | none dropped by checks |  | 100% |
| steps | 3-6 steps |  | 100% |
| steps | sets and reps on every exercise | yes | 75% |
| steps | minutes add up to the session | yes | 50% |
| steps | fits the time |  | 63% |
| today | model answered | yes | 100% |
| today | true to the facts | yes | 100% |
| today | 1-2 sentences |  | 50% |

## Failures

- **✗** `route/goal-knee` #1 model answered: timeout
- **✗** `route/goal-knee` #1 right request: got unclear (by model)
- **✗** `route/goal-knee` #2 model answered: timeout
- **✗** `route/goal-knee` #2 right request: got unclear (by model)
- **✗** `route/goal-pullups` #1 model answered: timeout
- **✗** `route/goal-pullups` #1 right request: got unclear (by model)
- **✗** `route/goal-pullups` #2 model answered: timeout
- **✗** `route/goal-pullups` #2 right request: got unclear (by model)
- **✗** `route/goal-youtube` #1 model answered: timeout
- **✗** `route/goal-youtube` #1 right request: got unclear (by model)
- **✗** `route/goal-youtube` #2 model answered: timeout
- **✗** `route/goal-youtube` #2 right request: got unclear (by model)
- **✗** `route/today-2` #1 model answered: timeout
- **✗** `route/today-2` #1 right request: got unclear (by model)
- **✗** `route/today-2` #2 model answered: timeout
- **✗** `route/today-2` #2 right request: got unclear (by model)
- **✗** `route/today-3` #1 model answered: timeout
- **✗** `route/today-3` #1 right request: got unclear (by model)
- **✗** `route/today-3` #2 model answered: timeout
- **✗** `route/today-3` #2 right request: got unclear (by model)
- **✗** `route/catch-2` #1 right request: got newPlan (by model)
- **✗** `route/catch-2` #2 right request: got newPlan (by model)
- **✗** `route/catch-4` #1 model answered: contextWindow
- **✗** `route/catch-4` #1 right request: got unclear (by model)
- **✗** `route/catch-4` #2 model answered: contextWindow
- **✗** `route/catch-4` #2 right request: got unclear (by model)
- **✗** `route/adj-5k` #1 right request: got newPlan (by rules)
- · `route/adj-5k` #1 names the plan: got none, app asks which plan
- **✗** `route/adj-5k` #2 right request: got newPlan (by rules)
- · `route/adj-5k` #2 names the plan: got none, app asks which plan
- **✗** `route/adj-site` #1 model answered: contextWindow
- **✗** `route/adj-site` #1 right request: got unclear (by model)
- · `route/adj-site` #1 names the plan: got none, app asks which plan
- **✗** `route/adj-site` #2 model answered: contextWindow
- **✗** `route/adj-site` #2 right request: got unclear (by model)
- · `route/adj-site` #2 names the plan: got none, app asks which plan
- **✗** `route/adj-runs` #1 right request: got newPlan (by rules)
- · `route/adj-runs` #1 names the plan: got none, app asks which plan
- **✗** `route/adj-runs` #2 right request: got newPlan (by rules)
- · `route/adj-runs` #2 names the plan: got none, app asks which plan
- **✗** `route/prog-2` #1 right request: got newPlan (by rules)
- **✗** `route/prog-2` #2 right request: got newPlan (by rules)
- **✗** `route/prog-3` #1 model answered: contextWindow
- **✗** `route/prog-3` #1 right request: got unclear (by model)
- **✗** `route/prog-3` #2 model answered: contextWindow
- **✗** `route/prog-3` #2 right request: got unclear (by model)
- **✗** `route/unc-weather` #1 model answered: contextWindow
- **✗** `route/unc-weather` #2 model answered: contextWindow
- **✗** `route/unc-joke` #1 model answered: contextWindow
- **✗** `route/unc-joke` #2 model answered: contextWindow
- **✗** `route/unc-game` #1 model answered: contextWindow
- **✗** `route/unc-game` #2 model answered: contextWindow
- **✗** `route/unc-pizza` #1 model answered: contextWindow
- **✗** `route/unc-pizza` #2 model answered: contextWindow
- **✗** `intake/half` #1 model answered: failed
- **✗** `intake/app` #1 model answered: failed
- **✗** `plan/half` #1 realistic length: 12 weeks, wanted 20-23
- **✗** `plan/half` #1 measure starts and ends right: 10.5 → 9 minutes, wanted 8 → 21.1
- · `plan/half` #1 targets move toward the goal: [10,9,9]
- **✗** `plan/half` #1 phases drafted: contextWindow
- **✗** `plan/half` #2 goal drafted: contextWindow
- **✗** `plan/books` #1 goal drafted: contextWindow
- **✗** `plan/books` #2 realistic length: 20 weeks, wanted 48-52
- **✗** `plan/books` #2 measure starts and ends right: 6 → 20 books, wanted 0 → 20
- **✗** `plan/books` #2 milestones drafted: contextWindow
- **✗** `plan/trip` #1 realistic length: 6 weeks, wanted 20-25
- · `plan/trip` #1 last milestone is the goal week: last week 5 of 6
- · `plan/trip` #1 targets move toward the goal: [2,3,4,5,5]
- · `plan/trip` #1 milestones reply shown: "Based on your track record of 75% completion and 6.8 sessions per week, and your availability in the evenings, I'd recommend a 6-week plan with 5 milestones. This will allow you to build fluency steadily while fitting into your schedule."
- · `plan/trip` #1 same activities throughout: [["Basic greetings and introductions"],["Simple conversations about daily routines"],["Shopping and asking for prices"],["Travel-related phrases"],["Holding a basic conversation about your trip"]]
- **✗** `plan/trip` #2 realistic length: 10 weeks, wanted 20-25
- · `plan/trip` #2 right category: got none
- **✗** `plan/trip` #2 milestones usable: kept 0: [{"target":3,"week":2},{"target":6,"week":4},{"target":9,"week":6},{"target":10,"week":8}]
- **✗** `plan/pullups` #1 goal drafted: contextWindow
- **✗** `plan/pullups` #2 goal drafted: failed
- **✗** `plan/aws` #1 goal drafted: contextWindow
- **✗** `plan/aws` #2 goal drafted: timeout
- **✗** `plan/weight` #1 goal drafted: failed
- **✗** `plan/weight` #2 goal drafted: contextWindow
- · `plan/meditate` #1 right category: got c-read
- **✗** `plan/meditate` #1 phases drafted: contextWindow
- · `plan/meditate` #2 right category: got c-work
- **✗** `plan/meditate` #2 milestones drafted: failed
- **✗** `plan/app` #1 milestones drafted: timeout
- **✗** `plan/app` #2 goal drafted: failed
- **✗** `adjust/es-lesson-4` #1 model answered: timeout
- **✗** `adjust/es-lesson-4` #2 model answered: failed
- **✗** `adjust/site-shorter` #2 t-build minutes: got no change, wanted down
- **✗** `adjust/site-lunch` #1 model answered: contextWindow
- **✗** `adjust/site-lunch` #2 model answered: contextWindow
- **✗** `quick/dentist` #1 startTime: got none, wanted 15:00
- **✗** `quick/dentist` #2 startTime: got none, wanted 15:00
- **✗** `quick/gym-fri` #1 dateISO: got 2026-12-16, wanted 2026-12-18
- **✗** `quick/gym-fri` #1 categoryId: got c-run, wanted c-str
- **✗** `quick/gym-fri` #2 dateISO: got 2026-12-16, wanted 2026-12-18
- **✗** `quick/gym-fri` #2 categoryId: got c-run, wanted c-str
- **✗** `quick/spanish-tonight` #1 dateISO: got none, wanted 2026-12-15
- **✗** `quick/spanish-tonight` #1 startTime: got none, wanted 20:00
- **✗** `quick/spanish-tonight` #1 durationMinutes: got none, wanted 30
- **✗** `quick/spanish-tonight` #2 dateISO: got none, wanted 2026-12-15
- **✗** `quick/spanish-tonight` #2 startTime: got none, wanted 20:00
- **✗** `quick/spanish-tonight` #2 durationMinutes: got none, wanted 30
- **✗** `quick/long-run` #1 dateISO: got none, wanted 2026-12-19
- **✗** `quick/long-run` #1 durationMinutes: got none, wanted 90
- **✗** `quick/long-run` #2 dateISO: got none, wanted 2026-12-19
- **✗** `quick/long-run` #2 durationMinutes: got none, wanted 90
- **✗** `quick/rent` #1 dateISO: got none, wanted 2026-12-21
- **✗** `quick/rent` #2 dateISO: got none, wanted 2026-12-21
- **✗** `quick/deep-work` #1 dateISO: got none, wanted 2026-12-16
- **✗** `quick/deep-work` #1 startTime: got none, wanted 14:00
- **✗** `quick/deep-work` #1 durationMinutes: got none, wanted 120
- **✗** `quick/deep-work` #2 dateISO: got none, wanted 2026-12-16
- **✗** `quick/deep-work` #2 startTime: got none, wanted 14:00
- **✗** `quick/deep-work` #2 durationMinutes: got none, wanted 120
- **✗** `quick/design-meeting` #1 dateISO: got 2026-12-16, wanted 2026-12-17
- **✗** `quick/design-meeting` #1 categoryId: got c-work, wanted none
- **✗** `quick/design-meeting` #2 dateISO: got 2026-12-16, wanted 2026-12-17
- **✗** `quick/design-meeting` #2 categoryId: got c-work, wanted none
- **✗** `quick/haircut` #1 dateISO: got none, wanted 2026-12-15
- **✗** `quick/haircut` #1 startTime: got none, wanted 17:00
- **✗** `quick/haircut` #2 dateISO: got none, wanted 2026-12-15
- **✗** `quick/haircut` #2 startTime: got none, wanted 17:00
- **✗** `quick/easy-run` #1 durationMinutes: got none, wanted 45
- **✗** `quick/easy-run` #2 durationMinutes: got none, wanted 45
- **✗** `quick/study` #1 dateISO: got none, wanted 2026-12-18
- **✗** `quick/study` #1 durationMinutes: got none, wanted 120
- **✗** `quick/study` #2 dateISO: got none, wanted 2026-12-18
- **✗** `quick/study` #2 durationMinutes: got none, wanted 120
- **✗** `quick/groceries` #1 startTime: got none, wanted 18:30
- **✗** `quick/groceries` #1 categoryId: got c-work, wanted none
- **✗** `quick/groceries` #2 startTime: got none, wanted 18:30
- **✗** `quick/groceries` #2 categoryId: got c-work, wanted none
- **✗** `quick/yoga` #1 dateISO: got 2026-12-16, wanted 2026-12-20
- **✗** `quick/yoga` #1 startTime: got none, wanted 08:00
- **✗** `quick/yoga` #2 dateISO: got 2026-12-16, wanted 2026-12-20
- **✗** `quick/yoga` #2 startTime: got none, wanted 08:00
- **✗** `quick/standup` #1 startTime: got none, wanted 09:30
- **✗** `quick/standup` #1 durationMinutes: got none, wanted 15
- **✗** `quick/standup` #2 startTime: got none, wanted 09:30
- **✗** `quick/standup` #2 durationMinutes: got none, wanted 15
- **✗** `steps/legs` #2 sets and reps on every exercise: [{"title":"Warm-up"},{"title":"Squats","sets":3,"reps":10,"weight":50},{"title":"Push-ups","sets":3,"reps":10},{"title":"Bent-over rows","sets":3,"reps":10,"weight":50},{"title":"Planks"},{"title":"Cool down"}]
- **✗** `steps/intervals` #1 minutes add up to the session: 20 of 40 min
- **✗** `steps/intervals` #2 minutes add up to the session: 30 of 40 min
- · `steps/blog` #1 fits the time: 105 of 90 min
- · `steps/review` #2 fits the time: 35 of 30 min
- · `steps/conv` #1 fits the time: 60 of 30 min
- · `today/lunchtime` #1 1-2 sentences: "Today you have 6 things planned, 0 done. Work starts at 9:00 AM, 480 minutes. Then Strength, Family dinner, Conversation practice, Spanish lesson."
- · `today/lunchtime` #2 1-2 sentences: "Today you have 6 things planned, 0 done. Work starts at 9:00 AM and lasts 480 minutes. After work, you have Strength, Family dinner, Conversation practice, and a Spanish lesson."
- · `today/early` #2 1-2 sentences: "Today you have 6 things planned, 0 done. You have Strength at 6:30 AM, 45 min. Then Work, Family dinner, Conversation practice, and Spanish lesson."
