import { test } from "@playwright/test";
import { Capture, closeSheet, demo, open, openRow, sheet, tab } from "./helpers";

test("task-types / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "task-types", "busy");
  await tab(page, "Today").click();
  await c.shot("Commitments on the day", "Meal prep and Sleep are commitments: greyed, no check circle. They hold the time but are never ticked or missed.");

  await page.getByRole("button", { name: "Add task" }).first().click();
  await page.getByRole("textbox", { name: "Task title" }).fill("Leg day");
  await page.getByRole("button", { name: /^More/ }).click();
  const form = sheet(page);
  await form.getByRole("radio", { name: "Task" }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await c.shot("Task, the default", "A task is checked off when it's done. Type sits under More, so most tasks never need it.");
  await form.getByRole("radio", { name: "Session" }).click();
  await page.waitForTimeout(400);
  await c.shot("Session", "A session is a practice or workout block, logged by how it went rather than a plain tick.");
  await form.getByRole("radio", { name: "Commitment" }).click();
  await page.waitForTimeout(400);
  await c.shot("Commitment", "Pick commitment for time that's spoken for. It blocks the slot and never asks to be checked off.");
  await form.getByRole("radio", { name: "One-off" }).click();
  await form.getByRole("radio", { name: "One-off" }).scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await c.shot("One-off", "Weekly repeats on the chosen days; multi-week runs between two dates; one-off happens once.");
  await form.getByRole("radio", { name: "Task" }).click();
  await form.getByRole("radio", { name: "Weekly" }).click();
  await form.getByRole("button", { name: "Add exercise" }).scrollIntoViewIfNeeded();
  await form.getByRole("button", { name: "Add exercise" }).click();
  await page.waitForTimeout(500);
  await c.shot("Exercises", "Fitness categories can carry a list of exercises with sets and reps, shown as steps during the task.");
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
