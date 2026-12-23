import { test } from "@playwright/test";
import { Capture, closeSheet, demo, open, openRow, sheet, tab } from "./helpers";

test("task-types / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "task-types", "busy");
  await tab(page, "Today").click();
  await c.shot("Blocks on the day", "Meal prep and Sleep are blocks: greyed, no check circle. They hold the time but are never ticked or missed.");

  await page.getByRole("button", { name: "Add task" }).first().click();
  await page.getByRole("textbox", { name: "Task name" }).fill("Leg day");
  const form = sheet(page);
  await page.waitForTimeout(300);
  await c.shot("Task, the default", "A task is checked off when it's done. It needs a name and, if you like, a time.");
  await form.getByRole("button", { name: "More options" }).click();
  const block = form.getByRole("switch", { name: "Just hold this time" });
  await block.scrollIntoViewIfNeeded();
  await block.click();
  await page.waitForTimeout(400);
  await c.shot("Just hold this time", "Turn this on for time that's spoken for, like a commute. It keeps the slot free and is never checked off.");
  await block.click();
  await form.getByRole("combobox", { name: "Repeats" }).selectOption("custom");
  await form.getByRole("radio", { name: "Once" }).click();
  await page.waitForTimeout(400);
  await c.shot("Once", "Custom… opens the full schedule: Repeat runs on chosen days, Range between two dates, Custom gives each day its own times, Once happens one day.");
  await form.getByRole("radio", { name: "Repeat" }).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForTimeout(400);
  // The Strength category is what makes each line read as an exercise.
  await form.getByRole("button", { name: /^Category/ }).click();
  await form.getByRole("button", { name: "Strength", exact: true }).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForTimeout(400);
  await form.getByRole("button", { name: /^(Steps|Exercises)/ }).click();
  const addExercise = form.getByRole("textbox", { name: "Add exercise" });
  await addExercise.scrollIntoViewIfNeeded();
  await addExercise.fill("Squat 3x10 60kg");
  await addExercise.press("Enter");
  await addExercise.fill("Bench press 3x8 40kg");
  await page.waitForTimeout(500);
  await c.shot("Exercises", "In a strength task, type each exercise as one line. Sets, reps, weight and rest are read from it. Tap a line to edit it.");
  await form.getByRole("button", { name: "Back", exact: true }).click();
  await closeSheet(page);
  await closeSheet(page);

  await page.getByRole("button", { name: "Next week" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /^Mon/ }).click();
  await page.waitForTimeout(600);
  await c.shot("A weekday", "Monday mixes both: an easy run and deep work in two slots, around the commute and sleep.");
  await openRow(page, "Deep work block");
  await c.shot("Two time slots", "One task can run in several slots a day, each ticked on its own.");
});

test("subtasks / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "subtasks", "busy");
  await tab(page, "Today").click();
  await c.shot("Steps on the row", "A task with steps shows its count on the row: 1 of 3 done.");
  await openRow(page, "Weekly planning");
  await c.shot("Steps in the task", "Each step has its own check and estimate. Done steps are struck through.");
  await page.getByRole("button", { name: /Mark step done/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Tick a step", "The progress bar and count update straight away.");
  await page.getByRole("button", { name: /Mark step done/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("All steps done", "With every step ticked the task is ready to mark done.");
  await page.getByRole("button", { name: "Edit task" }).first().click();
  await page.waitForTimeout(500);
  await page.mouse.move(195, 600);
  await page.mouse.wheel(0, 1400);
  await page.waitForTimeout(500);
  await c.shot("Edit steps", "Steps are added, reordered and given estimates in the task form.");
});
