import { test } from "@playwright/test";
import { Capture, closeSheet, demo, open, openRow, sheet, tab } from "./helpers";

test("task-types / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "task-types", "busy");
  await tab(page, "Today").click();
  await c.shot("Commitments on the day", "Meal prep and Sleep are commitments: greyed, no check circle. They hold the time but are never ticked or missed.");

  await page.getByRole("button", { name: "Add task" }).first().click();
  await page.getByRole("textbox", { name: "Task name" }).fill("Leg day");
  const form = sheet(page);
  await form.getByRole("radio", { name: "Task" }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await c.shot("Task, the default", "A task is checked off when it's done. Type is the switch at the top of the sheet, with a one-line explanation.");
  await form.getByRole("radio", { name: "Session" }).click();
  await page.waitForTimeout(400);
  await c.shot("Session", "A session is a practice or workout block, logged by how it went rather than a plain tick.");
  await form.getByRole("radio", { name: "Commitment" }).click();
  await page.waitForTimeout(400);
  await c.shot("Commitment", "Pick commitment for time that's spoken for. It blocks the slot and never asks to be checked off.");
  await form.getByRole("button", { name: /^Day allocation/ }).click();
  await form.getByRole("radio", { name: "Once" }).click();
  await page.waitForTimeout(400);
  await c.shot("Once", "Day allocation: Repeat runs on chosen days, Range between two dates, Custom gives each day its own times, Once happens one day.");
  await form.getByRole("radio", { name: "Repeat" }).click();
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForTimeout(400);
  await form.getByRole("radio", { name: "Task" }).click();
  await form.getByRole("button", { name: /^Subtasks/ }).click();
  const addExercise = form.getByRole("button", { name: "Add exercise" });
  await addExercise.scrollIntoViewIfNeeded();
  await addExercise.click();
  await page.waitForTimeout(500);
  await c.shot("Exercises", "Fitness categories can carry a list of exercises with sets and reps, shown as steps during the task.");
  await form.getByRole("button", { name: "Back", exact: true }).click();
  await closeSheet(page);
  await closeSheet(page);

  await page.getByRole("button", { name: "Next week" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /^Mon/ }).click();
  await page.waitForTimeout(600);
  await c.shot("A weekday", "Monday mixes all three: an easy run, a deep-work block in two slots, the commute and sleep.");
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
  await page.getByRole("button", { name: /Mark subtask done/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Tick a step", "The progress bar and count update straight away.");
  await page.getByRole("button", { name: /Mark subtask done/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("All steps done", "With every step ticked the task is ready to mark done.");
  await page.getByRole("button", { name: "Edit task" }).first().click();
  await page.waitForTimeout(500);
  await page.mouse.move(195, 600);
  await page.mouse.wheel(0, 1400);
  await page.waitForTimeout(500);
  await c.shot("Edit steps", "Steps are added, reordered and given estimates in the task form.");
});
