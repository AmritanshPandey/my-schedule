# One-Line Subtask Adding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add and edit subtasks as single typed lines, read by the task's category, on web and iPhone.

**Architecture:** A pure core module turns a line into a `SubtaskDraft` and a draft into a one-line summary. Both `SubtasksPage`s use it for the add box and pasted lists. Both `SubtaskDraftRow`s gain a collapsed state. One new callback writes "show for all" to the category.

**Tech Stack:** TypeScript core (`node --test`), Next/React + dnd-kit web (Playwright), React Native 0.87 + NativeWind (jest).

**Spec:** `docs/superpowers/specs/2026-12-22-subtask-quick-add-design.md`

## Global Constraints

- Work only in this worktree on `feat/subtask-quick-add`. Never commit `AGENTS.md`, `.impeccable/critique/` or `.claude/launch.json`. Stage explicit files. Don't push or merge.
- Commit with `-c user.name="Amritansh Pandey" -c user.email="$(git log -1 --author='Amritansh' --format=%ae)"` and end messages with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.
- Never run prettier on whole files. `className` doesn't apply to `Animated.View`; use `style`.
- Read PRODUCT.md and DESIGN.md before UI tasks. 44px targets, AA contrast in both themes, honor `prefers-reduced-motion`.
- No personal names in placeholders. No stored-data changes.

## Review Focus

1. Text typed but not added when Save is pressed: it is added, not lost (Tasks 2, 3).
2. "Swim 400m" or "7 Up": stays a name (Task 1).
3. Return pressed while an input method is composing (Japanese, Hindi): doesn't add (Task 2).
4. An old subtask with values the category doesn't show: still visible in its line and when opened (Tasks 1, 2).
5. Pasting "2 cups flour": keeps its amount, not mistaken for list numbering (Task 1).

---

### Task 1: Read and summarize a subtask line (core)

**Files:**
- Create: `packages/core/lib/subtaskLine.ts`, `lib/subtaskLine.ts` (`export * from "@planr/core/lib/subtaskLine";`)
- Test: `tests/subtaskLine.test.mjs` (import the way `tests/subtaskTargets.test.mjs` does)

**Interfaces:**
- Consumes: `SubtaskDraft`, `subtaskDraftToEntry` (`subtaskDraft.ts`); `subtaskDetailLabel` (`subtaskTargets.ts`); `parseDurationMinutes` (`timeUtils.ts`); `TaskFieldTemplate`, `subtaskFieldsFor` (`taskFields.ts`).
- Produces:
  - `parseSubtaskLine(line: string, fields: readonly SubtaskFieldKey[]): Omit<SubtaskDraft, "id">`; always sets `title`, `info: ""`, `duration: ""`; other keys only when read
  - `subtaskSummary(draft: SubtaskDraft): string`; "" when there are no figures
  - `subtaskLineHint(fields: readonly SubtaskFieldKey[]): string`
  - `subtaskWords(template: TaskFieldTemplate | null): { heading: string; one: string; many: string }`
  - `withSubtaskField(category: TaskCategory, key: SubtaskFieldKey): SubtaskFieldKey[]`

- [ ] **Step 1: Write the failing tests**

```js
const GYM = ["time", "setsReps", "weight", "rest", "progression"];
const read = (line, fields) => {
  const { info, duration, ...rest } = parseSubtaskLine(line, fields);
  assert.equal(info, ""); assert.equal(duration, "");
  return rest;
};

test("gym lines", () => {
  assert.deepEqual(read("Squat 3x10 60kg", GYM), { title: "Squat", targets: { sets: 3, reps: 10, weight: 60, weightUnit: "kg" } });
  assert.deepEqual(read("Squat 3 × 10 @ 62,5 kg, 90s", GYM), { title: "Squat", targets: { sets: 3, reps: 10, weight: 62.5, weightUnit: "kg" }, restSeconds: 90 });
  assert.deepEqual(read("Row 3 sets of 8 135lb rest 2min", GYM), { title: "Row", targets: { sets: 3, reps: 8, weight: 135, weightUnit: "lb" }, restSeconds: 120 });
  assert.deepEqual(read("Plank 3 sets 1min", GYM), { title: "Plank", targets: { sets: 3 }, timeMinutes: 1 });
});
test("time", () => {
  assert.deepEqual(read("Read chapter 4 20min", ["time"]), { title: "Read chapter 4", timeMinutes: 20 });
  assert.deepEqual(read("Revise 1h 30m", ["time"]), { title: "Revise", timeMinutes: 90 });
});
test("quantity and cost", () => {
  const SHOP = ["quantity", "cost"];
  assert.deepEqual(read("Milk 2 $4", SHOP), { title: "Milk", quantity: "2", cost: 4 });
  assert.deepEqual(read("Rice 2 kg ₹120", SHOP), { title: "Rice", quantity: "2 kg", cost: 120 });
  assert.deepEqual(read("Eggs x12", ["quantity"]), { title: "Eggs", quantity: "12" });
  assert.deepEqual(read("2 cups flour", ["quantity"]), { title: "flour", quantity: "2 cups" });
});
test("text that isn't a figure stays in the name", () => {
  for (const [line, fields] of [
    ["Swim 400m", ["time"]], ["5 minute abs", ["time"]], ["Bench 60kg", ["time"]],
    ["7 Up", ["quantity", "cost"]], ["Plank 45s", GYM], ["Plank 3x45s", GYM],
    ["Squat 3x10-12", GYM], ["3x10", GYM], ["20min", ["time"]], ["Call the bank", GYM],
  ]) assert.deepEqual(read(line, fields), { title: line });
});
test("summary shows every value, whatever the category shows", () => {
  assert.equal(subtaskSummary({ id: "a", title: "Squat", targets: { sets: 3, reps: 10, weight: 60 }, restSeconds: 90 }), "3 × 10 · 60 kg · 90s rest");
  assert.equal(subtaskSummary({ id: "a", title: "Milk", quantity: "2", cost: 4 }), "2 · 4");
  assert.equal(subtaskSummary({ id: "a", title: "Essay", deadline: "2026-12-24" }), "Due Dec 24");
  assert.equal(subtaskSummary({ id: "a", title: "Squat" }), "");
});
test("every hint is read by its own category", () => {
  for (const f of [GYM, ["quantity", "cost"], ["quantity"], ["time"]])
    assert.ok(Object.keys(read(subtaskLineHint(f), f)).length > 1);
  assert.equal(subtaskLineHint([]), "Name");
});
test("words", () => {
  assert.deepEqual(subtaskWords(TASK_FIELD_TEMPLATES.fitness), { heading: "Exercises", one: "exercise", many: "exercises" });
  assert.deepEqual(subtaskWords(TASK_FIELD_TEMPLATES.travel), { heading: "Packing list", one: "item", many: "items" });
  assert.deepEqual(subtaskWords(null), { heading: "Subtasks", one: "subtask", many: "subtasks" });
});
test("withSubtaskField starts from the defaults and keeps menu order", () => {
  const cat = { id: "c", title: "Reading", icon: "book", color: "blue" };
  assert.deepEqual(withSubtaskField(cat, "detail"), ["time", "detail"]);
  assert.deepEqual(withSubtaskField({ ...cat, subtaskFields: ["detail"] }, "time"), ["time", "detail"]);
  assert.deepEqual(withSubtaskField(cat, "progression"), ["time", "setsReps", "progression"]);
});
```

- [ ] **Step 2: Run and see it fail**

Run: `node --experimental-strip-types --test tests/subtaskLine.test.mjs`
Expected: FAIL, module not found

- [ ] **Step 3: Implement the five functions**

`parseSubtaskLine`: repeatedly match one end-anchored figure for a shown field, preceded by a space, and cut it off with any separator left behind (`, · @ – -`). Stop at no match or at a figure already read. Then, if quantity is shown and unread, try a leading amount with a unit. Match cost, then weight, rest, sets × reps ("3x10", "3 sets of 10", then "10 reps" and "3 sets"), time, then quantity.

A bare "90s" is rest only if reps were read too; otherwise return the whole line as the name. Quantity units: g, kg, mg, ml, l, oz, lb, cup(s), tbsp, tsp, pack(s), can(s), bottle(s), bag(s), box(es), dozen, pinch, clove(s), slice(s), piece(s), pcs.

Hints: sets & reps "Squat 3x10 60kg" (without weight shown, "Squat 3x10"); quantity and cost "Milk 2 $4"; quantity "Flour 2 cups"; cost "Milk $4"; time "Warm up 10min"; else "Name".

- [ ] **Step 4: Run again**

Run: `node --experimental-strip-types --test tests/subtaskLine.test.mjs tests/subtaskFields.test.mjs tests/subtaskTargets.test.mjs tests/pasteList.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit** `feat(subtasks): read a typed line by category`

---

### Task 2: One-line adding and editing on web

**Files:**
- Modify: `components/task/sheet/SubtasksPage.tsx`, `components/task/SubtaskDraftRow.tsx`, `components/task/TaskSheet.tsx`
- Test: create `tests/e2e/subtask-quick-add.spec.ts`; modify `tests/e2e/schedule-smoke.spec.ts` (~320), `tests/ux-guide/task-types.spec.ts` (~31)

**Interfaces:**
- Consumes: Task 1.
- Produces: `SubtasksPage` prop `categoryTitle?: string`; `SubtaskDraftRow` props `open: boolean`, `onToggle: (id: string) => void`, `noun?: string` (default `"subtask"`). Task 3 uses the same names.

- [ ] **Step 1: Write the failing e2e tests** (seed a Gym and a Shopping category as the other e2e specs seed schedules; open a new task's Subtasks page)

  - `typed lines become items`: heading "Exercises"; fill the box labelled "Add exercise" with "Squat 3x10 60kg"; the preview shows "Squat" and "3 × 10 · 60 kg"; Return; the line button `Edit Squat, 3 × 10 · 60 kg` is visible, the box is empty and focused.
  - `save keeps text not yet added`: type "Bench 3x8", press Save without Return, reopen; `Edit Bench, 3 × 8` is visible.
  - `one item open at a time`: opening the second hides the first's "Exercise name" box; its line shows the edited value.
  - `return while composing doesn't add`: dispatch a `keydown` with `key: "Enter", isComposing: true`; list unchanged.
  - `pasted lines are read`: in Shopping, paste "- Milk 2 $4\nBread"; lines read "Milk, 2 · 4" and "Bread".
  - `hidden values still show`: in Study, a stored subtask with 60 kg shows it on its line and has a Weight box when opened.

- [ ] **Step 2: Run and see them fail**

Run: `PLAYWRIGHT_BASE_URL=http://localhost:3000 npx playwright test tests/e2e/subtask-quick-add.spec.ts` (dev server running; `127.0.0.1` gives a blank page)

- [ ] **Step 3: Build the row's closed state**

Closed: drag grip, then one full-width button (min 44px) with the name, summary in tabular figures and a chevron, `aria-expanded`, label `Edit {name}, {summary}`. A nameless item reads "Untitled". Open: today's form plus a "Done" button; duplicate, copy and delete show only here. Labels and delete copy use `noun`. The time box keeps its own text, so mount the form only while open.

- [ ] **Step 4: Build the add box**

Replace `AddRowButton`. Input labelled `Add {one}` with `subtaskLineHint` as placeholder, and a 44px "Add" button, disabled when empty. Preview below (`aria-live="polite"`), only when figures were read. Ignore Return while composing. Save commits leftover text as its own item. `addPasted` maps lines through `parseSubtaskLine`. Hold `openId: string | null` in the page; nothing opens on add. Parsing uses the same `fields` the rows get (`STEP_FIELDS` when the type isn't "task"). Heading and copy come from `subtaskWords`; category name beside the heading.

- [ ] **Step 5: Update the two existing specs** to add through the box, then open the line before filling detail, info and deadline.

- [ ] **Step 6: Run** the new spec, `schedule-smoke`, `honest-progress` and `npx tsc --noEmit`. Expected: PASS. Check light and dark, 390px and desktop, in the browser.

- [ ] **Step 7: Commit** `feat(web): add and edit subtasks as one line`

---

### Task 3: One-line adding and editing on iPhone

**Files:**
- Modify: `apps/native/src/components/task/sheet/SubtasksPage.tsx`, `apps/native/src/components/task/SubtaskDraftRow.tsx`, `apps/native/src/components/task/TaskSheet.tsx`
- Test: modify `apps/native/__tests__/subtaskRow.test.tsx` (pass `open`); create `apps/native/__tests__/subtaskQuickAdd.test.tsx`

**Interfaces:**
- Consumes: Task 1; the prop names from Task 2 (`category` is already passed here, so use `category?.title`).

- [ ] **Step 1: Write the failing tests** against `SubtasksPage`: `typed line becomes an item` (submit "Squat 3x10 60kg", find `Edit Squat, 3 × 10 · 60 kg`, box empty); `save adds leftover text` (`onCommit` receives an item titled "Bench" with 3 × 8 and `listChanged` true); `one item open at a time`; `move, duplicate and delete show only when open`; `pasted lines are read`.
- [ ] **Step 2: Run and see them fail:** `cd apps/native && npx jest subtaskQuickAdd subtaskRow`
- [ ] **Step 3: Implement** as in Task 2, with `onSubmitEditing`, `submitBehavior="submit"` (keeps the keyboard up) and `returnKeyType="done"`. No grip; move buttons sit inside the open item. Suggested steps keep their own path.
- [ ] **Step 4: Run** all native jest and `npx tsc --noEmit` in `apps/native`. Expected: PASS.
- [ ] **Step 5: Check in the simulator:** add three exercises without the keyboard closing, edit one, save, reopen; the box stays above the keyboard; light and dark.
- [ ] **Step 6: Commit** `feat(native): add and edit subtasks as one line`

---

### Task 4: "Show for all" on both

**Files:**
- Modify: both `SubtaskDraftRow.tsx`, both `SubtasksPage.tsx`, both `TaskSheet.tsx`, `components/ScheduleApp.tsx`, `components/ios/IOSScheduleApp.tsx`, `apps/native/src/components/ios/IOSScheduleApp.tsx`
- Test: `tests/e2e/subtask-quick-add.spec.ts`, `apps/native/__tests__/subtaskQuickAdd.test.tsx`

**Interfaces:**
- Consumes: `withSubtaskField`.
- Produces: `TaskSheet` prop `onSetCategorySubtaskFields?: (categoryId: string, fields: SubtaskFieldKey[] | undefined) => void`, beside each `handleCreateCategory`; `undefined` removes the key so defaults apply again. `SubtaskDraftRow` prop `onFieldAdded?: (key: SubtaskFieldKey) => void`.

- [ ] **Step 1: Write the failing tests:** `show for all` (add Detail to one Gym item, press "Show for all Gym exercises", open another item: it has a Detail box); `undo restores the category exactly` (a category with no stored `subtaskFields` has none after Undo); `no offer without a category`; `leaving without Save keeps the category change`.
- [ ] **Step 2: Run and see them fail**
- [ ] **Step 3: Implement.** The offer appears in the open item under the added field. After a tap it becomes "Shown for all Gym exercises" with "Undo", which restores the earlier value, `undefined` included. Not offered when the type isn't "task".
- [ ] **Step 4: Run everything:** `npm test`, native jest, both `tsc`, the full e2e suite. Speed tests can fail under parallel load; rerun those alone.
- [ ] **Step 5: Commit** `feat(subtasks): show a field for the whole category`
