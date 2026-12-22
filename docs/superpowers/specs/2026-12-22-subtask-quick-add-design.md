# One-line subtask adding, by category

**Status:** approach and design approved in conversation, 2026-12-22.

## Why

Adding or editing a subtask should feel natural for the task's category: an
exercise in Gym, an ingredient in Cooking, an item in Shopping. Today every
subtask is an open form, typed figures are saved as part of the name, and the
page says "subtask" whatever the category. The aim (our reading) is to list a
whole workout or recipe quickly without learning about fields first.

## Approaches

- **Type one line (chosen).** Fastest for several items. The app must read the
  text correctly, so the result is shown while typing.
- **Fill in boxes.** Nothing to misread, but slow for every item.

## What the person sees

```
Exercises                        Gym

Squat          3 × 10 · 60 kg · 90s rest
Bench press    3 × 8 · 40 kg

[ Squat 3x10 60kg               ] Add
```

- **Add.** A box at the end of the list. Return or Add appends the item, clears
  the box and keeps focus. While typing, a line under the box shows what was
  read, only when something was. The hint is an example for the category.
- **Save** also adds text still sitting in the box, so nothing typed is lost.
- **Edit.** Each subtask is one line: name, then its figures. Tapping it opens
  the category's boxes. One is open at a time. Duplicate, copy, delete and (on
  iPhone) move sit inside the open one; web keeps its drag grip on every line.
- **Paste a list.** Each line is read the same way.
- **Show for all.** After a field is added to one subtask by hand, the app
  offers "Show for all Gym exercises". It applies to the category at once and
  can be undone in place.
- **Wording.** The page heading, buttons and labels use the category's words.
  Without a category: "subtask".

## Reading rules

1. Only figures the category shows are read. In Study, "Bench 60kg" is a name.
2. Figures are read from the end of the line backwards, stopping at the first
   word that isn't one. "5 minute abs" stays a name.
3. Text that isn't understood stays in the name. A line that would leave no
   name is kept whole as the name.
4. Metres are not minutes: a bare "m" ("400m") is never time. Use min, or m
   after hours ("1h 30m").
5. Seconds are rest when written "90s rest" / "rest 90s", or bare when the line
   also has reps. "Plank 45s" stays a name: time is stored in whole minutes.
6. Quantity is a trailing number ("Milk 2", "Milk x2"), a trailing amount with
   a unit ("Flour 2 cups"), or a leading amount with a unit ("2 cups flour").
   A leading bare number ("7 Up") stays in the name.
7. Cost needs a currency sign: $ € £ ₹ ¥ or Rs, before or after the number.

## Not changing

- The task's own fields (Subject, Recipe…), the category sheet, focus mode, and
  how subtasks are stored. Nothing needs migrating.
- Changing a task's category never removes subtask values (true today).
- No invented subtask fields.
- AI-suggested steps are added as they are now.

It fails if a typed line silently loses text, or if adding a plain name takes
longer than today.

## Constraints

Web and iPhone behave the same. Reading and summary logic lives once, in
`packages/core`. WCAG 2.1 AA in both themes, 44px targets, reduced motion.

## My calls

- The task form's own row still says "Subtasks"; the page it opens uses the
  category's word.
- "Show for all" appears only for tasks that have a category, and changes that
  category alone, not its group.
- A category whose set has no list word of its own shows "Checklist" / "item".
