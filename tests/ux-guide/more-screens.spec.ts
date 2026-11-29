import { test } from "@playwright/test";
import { Capture, closeSheet, demo, open, openMenu, sheet, tab } from "./helpers";

test("more-screens / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "more-screens", "busy");
  await page.mouse.move(195, 500);
  await page.mouse.wheel(0, 700); await page.waitForTimeout(500);
  await c.shot("Overview, further down", "Below the fold: check-ins due and your day at a glance.");
  await page.mouse.wheel(0, 900); await page.waitForTimeout(500);
  await c.shot("Overview, the week", "Further still: how the week is going and progress on goals.");
  await tab(page, "Today").click();
  await page.getByRole("button", { name: "Edit day" }).click();
  await page.waitForTimeout(500);
  await c.shot("Edit day", "Edit mode puts an edit button on every row and the wallpaper shortcut in the header.");
  await page.getByRole("button", { name: "Done editing" }).click();
  await page.getByRole("button", { name: "Previous week" }).click();
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: /^Wed/ }).click();
  await page.waitForTimeout(600);
  await c.shot("A past day", "Past days are read-only, with what got done in green.");

  await tab(page, "Plans").click();
  await page.getByRole("button", { name: "Goals" }).click();
  await page.waitForTimeout(600);
  await c.shot("Goals", "Goals sit above plans and link to the plans that serve them.");
  await page.getByRole("button", { name: "New goal" }).click().catch(() => {});
  await page.waitForTimeout(500);
  await c.shot("New goal", "A goal needs a title; plans can be linked now or later.");
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  await tab(page, "Today").click();
  await tab(page, "Plans").click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Browse templates" }).first().click();
  if (await page.getByRole("dialog").last().isVisible({ timeout: 3000 }).catch(() => false)) {
    await page.waitForTimeout(800);
    await c.shot("Templates", "Ready-made plans to start from, each with its tasks and milestones.");
  }
  await page.keyboard.press("Escape"); await page.waitForTimeout(400);

  await openMenu(page, "Routine");
  await page.waitForTimeout(500);
  await page.getByRole("radio", { name: "Month" }).click();
  await page.waitForTimeout(500);
  await c.shot("Routine month", "The month view shows how closely each day's routines were followed.");
  await page.getByRole("button", { name: "Add routine" }).click();
  await page.waitForTimeout(500);
  await c.shot("Add a routine", "Name, time, days and an optional daily amount, like 3,000 ml of water.");
  await closeSheet(page);

  await page.getByRole("button", { name: /^Back/ }).first().click();
  await page.waitForTimeout(400);
  await openMenu(page, "Notes");
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "New from template" }).click();
  await page.waitForTimeout(500);
  await c.shot("Note templates", "Start a note from a template, like a race plan or a weekly review.");
});
