import { test } from "@playwright/test";
import { Capture, demo, onVacation, open, openMenu, tab } from "./helpers";

test("time-off / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "time-off", "busy");
  await openMenu(page, "Settings");
  await page.getByText("Time off", { exact: true }).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await c.shot("Time off", "Pick the dates you're away; it defaults to the next week.");
  await page.getByRole("button", { name: "Book" }).click();
  await page.waitForTimeout(500);
  await c.shot("Booked", "The break shows as on now, with Back early.");
});

test("time-off / on-vacation", async ({ page }) => {
  await open(page, onVacation(), { waitFor: "Next up" });
  const c = new Capture(page, "time-off", "on-vacation");
  await c.shot("Overview on a break", "The streak badge turns to a beach and holds the count.");
  await tab(page, "Today").click();
  await c.shot("Today on a break", "Tasks stay visible and doable, but nothing is expected, reminded or missed.");
  await page.getByRole("button", { name: "Back early" }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Back early", "Ending the break makes today a normal day again; days already taken stay off.");
});

test("settings / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "settings", "busy");
  await openMenu(page, "Settings");
  await page.waitForTimeout(600);
  await c.shot("Settings", "Account, appearance and schedule come first.");
  await page.getByText("Reminders", { exact: true }).first().scrollIntoViewIfNeeded();
  await c.shot("Reminders and time off", "Reminders, time off and categories in the middle.");
  await page.getByText("Delete", { exact: true }).last().scrollIntoViewIfNeeded().catch(() => {});
  await c.shot("Data", "Export, restore, version history and delete at the end.");
});

test("notes / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "notes", "busy");
  await openMenu(page, "Notes");
  await page.waitForTimeout(600);
  await c.shot("Notes", "Notes with search and templates.");
  await page.getByText("Race day plan", { exact: true }).first().click();
  await page.waitForTimeout(600);
  await c.shot("A note", "Rich text, tables and links to tasks.");
  for (let i = 0; i < 2; i++) { await page.getByRole("button", { name: "Back", exact: true }).first().click(); await page.waitForTimeout(400); }
  await openMenu(page, "Wallpaper");
  await page.waitForTimeout(600);
  await c.shot("Lock-screen wallpaper", "Today's plan as a wallpaper for the lock screen.");
});
