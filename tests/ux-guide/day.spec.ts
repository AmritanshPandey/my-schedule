import { test } from "@playwright/test";
import { Capture, dayDone, demo, open, openRow, tab } from "./helpers";

test("do-the-day / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "do-the-day", "busy");
  await c.shot("Overview", "Opens on what's next: time and length, steps done, and the streak. Mark done works from here.");
  await tab(page, "Today").click();
  await c.shot("Today", "The day as a timeline. Done rows turn green; the dot and duration say what kind of time it is.");
  await openRow(page, "Weekly planning");
  await c.shot("Task detail", "Steps to tick, a note for today, and Start or Done. Later, skip and missed are behind the ⋯ button.");
  await page.getByRole("button", { name: "Mark subtask done" }).first().click();
  await c.shot("Tick a step", "Ticking a step moves the progress bar; the task stays open until it's done.");
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await c.shot("Focus mode", "One step at a time, full screen, with a timer and rest between steps.");
  await page.getByRole("button", { name: "Leave focus" }).click();
  await page.getByRole("button", { name: "Leave, keep the session" }).click().catch(() => {});
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await c.shot("Done", "Back on Today: the row is green and the count moves on.");
});

test("do-the-day / from-overview", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "do-the-day", "from-overview");
  await c.shot("Next up", "The hero card names the one thing to do now.");
  await page.getByRole("button", { name: "Mark done" }).first().click();
  await c.shot("Marked done from Overview", "One tap; the hero moves to the next task and the progress bar fills.");
});

test("do-the-day / day-done", async ({ page }) => {
  await open(page, dayDone(), { waitFor: "Day done" });
  const c = new Capture(page, "do-the-day", "day-done");
  await c.shot("Day done", "With everything finished the hero says so; the streak counts today.");
  await tab(page, "Today").click();
  await c.shot("Today, all done", "Every row is green and the rail is filled.");
});
