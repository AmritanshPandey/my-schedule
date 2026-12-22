# Assistant eval

A fixed set of things people type to the Assistant, each run through Apple's
on-device model and graded automatically. Use it before and after any change
to the Assistant's prompts, schemas or checks, so you can tell whether
the change helped instead of guessing.

```bash
npm run eval:assistant                    # every case, 3 runs each (2 runs take about 10 min)
npm run eval:assistant -- --runs 1        # quicker, noisier
npm run eval:assistant -- --kind adjust   # one kind
npm run eval:assistant -- --case half     # cases whose id contains "half"
npm run eval:assistant -- --kind plan --no-guides  # plans without the per-goal guides, to compare
npm run eval:assistant -- --kind plan --split held # plan requests the examples weren't tuned to
npm run eval:assistant -- --kind plan --split held --no-examples # the same, without the example plans
npm run eval:assistant -- --verbose       # print each failed check as it happens
npm run eval:assistant -- --resume        # carry on a run that was cut short
```

Needs macOS 26 with Apple Intelligence turned on. Keep the Mac plugged in with
the lid open, with no builds or test suites running: on a busy Mac the model slows
down, times out, and can start refusing everything (ModelManagerError 1013). A run
stops making progress while the Mac sleeps. The report goes to
`results/latest.md`, and every run is saved as JSON in `results/`. Both
folders are ignored by git; `BASELINE.md` keeps the reference numbers.

## How it works

- `runner/main.swift` is a small Mac program that talks to the model. It is
  compiled with the app's own `PlanRAssistant.swift` and `PlanRAI.swift` (their
  React parts are behind `#if canImport(React)`), so the JSON
  schemas and the typed drafts are the same code the iPhone runs. It's rebuilt automatically
  when any of those files change.
- `run.mjs` makes the calls in the same order as `AssistantView.tsx`, using
  the prompts, schemas and checks from `@planr/core`, including the app's
  recovery when the context fills up (reopen from `summarizeConvo`, retry
  once).
- `fixture.mjs` is the person: one realistic week frozen at Tuesday
  15 Dec 2026, 1pm, with three active plans and a track record per category.
- `cases.mjs` is what they type and what should happen.

## Reading the results

Each case runs several times, because the model doesn't give the same answer
twice. A case counts as passing only if it passes on every run.

- **Hard checks** decide pass or fail: the person would see something wrong,
  or the app would fall back to its own canned text.
- **Soft checks** measure what the app's checks quietly hide: something they
  had to repair or drop, or the model's own sentence being
  rejected.

The Mac's model build can be a little ahead of or behind the phone's after an
OS update, so treat differences of a few percent as noise.

## Single tasks

```bash
npm run eval:assistant -- --kind task --split dev --no-model --runs 1 --verbose
npm run eval:assistant -- --kind task --split held --no-model --runs 1
```

`task-cases.mjs` holds single tasks in two sets. Work on the reader with `dev`.
Score `held` before and after, without tuning to its failures; once you've read
them, move those cases to `dev` and write new ones. `--no-model` answers with
the app's own rules alone, which takes about a second. A sentence the rules
would pass to the model then counts as "not a task".

## Plans

`packages/core/lib/ai/planExamples.ts` holds 86 example plans across the app's
five categories. The first one whose `match` fits the request goes into the
prompts, fitted to the person's length, numbers and days. With no match, the
general guides in `planGuides.ts` apply. The model copies what it's shown almost
word for word, so a wrong match is worse than none: when you add an example, add
requests that should and shouldn't get it to `tests/planExamples.test.mjs`.

Plan cases come in three splits: `tuned` (the guides were written against
these), `dev` (read while writing the examples) and `held` (read once, on
22 December 2026: write new ones before the next comparison).

## Adding cases

When the Assistant gets something wrong on a real phone, add that input to
`cases.mjs` with what should have happened. The set only stays honest if it
grows from real misses. Keep the wording the way people actually type:
lowercase, typos, half-sentences.
