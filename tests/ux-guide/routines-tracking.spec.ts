import { test } from "@playwright/test";
import { Capture, closeSheet, demo, open, openMenu, sheet } from "./helpers";

test("routines / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "routines", "busy");
  await page.getByRole("button", { name: "Menu" }).first().click();
  await page.waitForTimeout(400);
  await c.shot("Menu", "Routine, Tracking, Notes, Wallpaper and Settings live behind the menu; the tabs stay for daily use.");
  await page.getByRole("menu", { name: "More" }).getByRole("menuitem", { name: "Routine" }).click();
  await page.waitForTimeout(600);
  await c.shot("Routines", "The month at a glance, then today's routines with their runs.");
  await page.getByRole("button", { name: /^Mark (?!.*not done$).+ done$/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Checked off", "One tap logs it for today and extends the run.");
  await page.getByRole("button", { name: "Open Hydrate" }).first().click();
  await page.waitForTimeout(600);
  await c.shot("Routine detail", "Log an amount with quick buttons, see current and best streak, and the month.");
});

test("tracking / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "tracking", "busy");
  await page.getByTestId("overview-check-ins").scrollIntoViewIfNeeded();
  await c.shot("Check-ins due", "Overview lists trackers waiting on a number this week.");
  await openMenu(page, "Tracking");
  await page.waitForTimeout(600);
  await c.shot("Tracking", "Every tracker on one line, what's due first.");
  await page.getByTestId("tracker-list").getByRole("button", { name: /^Long run distance/ }).click();
  await page.waitForTimeout(400);
  await c.shot("A tracker", "Its latest figure, its line against the plan, and everything logged.");
  await page.getByRole("button", { name: "Log a value for Long run distance" }).click();
  await page.waitForTimeout(500);
  await page.getByPlaceholder("0").first().fill("24");
  await c.shot("Log an entry", "Enter the value and date; it lands on the chart and milestone straight away.");
  await sheet(page).getByRole("button", { name: "Save entry" }).click().catch(() => {});
  await page.waitForTimeout(600);
  await c.shot("Logged", "The new value shows on the tracker.");
});
