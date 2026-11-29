import { test } from "@playwright/test";
import { Capture, demo, open, openMenu, openRow, tab } from "./helpers";

test("dark-mode / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up", theme: "dark" });
  const c = new Capture(page, "dark-mode", "busy", "dark");
  await c.shot("Overview", "Dark mode keeps the same hierarchy on near-black.");
  await tab(page, "Today").click();
  await c.shot("Today", "Green done rows and category dots still read clearly.");
  await openRow(page, "Weekly planning");
  await c.shot("Task detail", "Done keeps its green; the rest is ink on dark.");
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Add task" }).first().click();
  await page.getByRole("textbox", { name: "Task title" }).fill("Call mum 6-7pm");
  await page.waitForTimeout(500);
  await c.shot("Task form", "The form in dark.");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  await tab(page, "Plans").click().catch(() => {});
  await page.getByRole("button", { name: /Marathon Training/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Plan detail", "Plan detail in dark.");
  await page.getByRole("button", { name: /^Back from/ }).first().click();
  await page.waitForTimeout(400);
  await openMenu(page, "Settings");
  await page.waitForTimeout(500);
  await c.shot("Settings", "Settings in dark.");
});
