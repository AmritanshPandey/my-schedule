import { expect, test } from "@playwright/test";
import { Capture, closeSheet, demo, open, openRow, sheet, tab } from "./helpers";

test("add-task / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "add-task", "busy");
  await tab(page, "Today").click();
  await page.getByRole("button", { name: "Add task" }).first().click();
  await c.shot("New task", "A name is enough. When it happens is one row; everything else waits under More options.");
  const title = page.getByRole("textbox", { name: "Task name" });
  await title.fill("Call the bank 6-7pm");
  await page.waitForTimeout(600);
  await c.shot("Typed time", "“6-7pm” becomes the time, shown as a chip you can undo; the title saves as “Call the bank”.");
  await title.fill("Easy run");
  await page.waitForTimeout(900);
  await c.shot("Matches an existing block", "Typing the name of a block you already have offers to add a day or time to it instead of a duplicate.");
  await title.fill("Call the bank 6-7pm");
  await sheet(page).getByRole("button", { name: "More options" }).click();
  await page.waitForTimeout(400);
  await c.shot("More options", "Goal, category, steps, note and reminder. Once one is set it stays in view, without opening this again.");
  await sheet(page).getByRole("button", { name: /^Goal/ }).click();
  // The page fades in, slowly in a headless browser: wait until it is fully there.
  const goal = sheet(page).getByRole("button", { name: /Marathon Training/ }).first();
  await expect
    .poll(() => goal.evaluate((el) => { let o = 1; for (let e: Element | null = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; }))
    .toBe(1);
  await c.shot("Pick a goal", "One tap says what the task is for. PlanR works out where to keep it.");
  await sheet(page).getByRole("button", { name: "Back", exact: true }).click();
  await page.waitForTimeout(400);
  await closeSheet(page);
  await openRow(page, "Weekly planning");
  await page.getByRole("button", { name: "Edit task" }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Edit a task", "Editing a dated task asks whether to change all days or this day only.");
});
