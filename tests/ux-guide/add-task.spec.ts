import { test } from "@playwright/test";
import { Capture, closeSheet, demo, open, openRow, sheet, tab } from "./helpers";

test("add-task / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "add-task", "busy");
  await tab(page, "Today").click();
  await page.getByRole("button", { name: "Add task" }).first().click();
  await c.shot("New task", "Title first, then days and time; plan and category below; everything else under More.");
  const title = page.getByRole("textbox", { name: "Task title" });
  await title.fill("Call mum 6-7pm");
  await page.waitForTimeout(600);
  await c.shot("Typed time", "“6-7pm” becomes the time, shown as a chip you can undo; the title saves as “Call mum”.");
  await title.fill("Easy run");
  await page.waitForTimeout(900);
  await c.shot("Matches an existing block", "Typing the name of a block you already have offers to add a day or time to it instead of a duplicate.");
  await title.fill("Call mum 6-7pm");
  await page.getByRole("button", { name: /^More/ }).click().catch(() => {});
  await page.waitForTimeout(400);
  await c.shot("More options", "Type, details, note, reminder, active dates and pairing live here, out of the way.", { fullPage: false });
  await closeSheet(page);
  await openRow(page, "Weekly planning");
  await page.getByRole("button", { name: "Edit task" }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Edit a task", "Editing asks whether to change just this day or every week.");
});
