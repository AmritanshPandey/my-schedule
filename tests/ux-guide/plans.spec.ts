import { test } from "@playwright/test";
import { Capture, demo, goalWithWork, open, pausedPlan, sheet, tab } from "./helpers";

test("plans / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "plans", "busy");
  await tab(page, "Goals").click();
  await c.shot("Goals", "Every goal with its target, how it is going and what comes next.");
  await page.getByRole("button", { name: /Marathon Training/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Plan detail", "What the plan is for, its dates, and its planned tasks with their days.");
  await page.getByRole("button", { name: "Milestones", exact: true }).click();
  await page.waitForTimeout(500);
  await c.shot("Milestones", "The road to the goal: each milestone with its health and forecast.");
  await page.getByRole("button", { name: /30km long run/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Milestone", "Why it's on or off pace, what counts toward it, and Mark as done.");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const coach = page.getByRole("button", { name: "Coach", exact: true });
  if (await coach.isVisible().catch(() => false)) { await coach.click(); await page.waitForTimeout(500); await c.shot("Coach", "Plan-specific coaching, when AI is turned on."); }
});

test("plans / inside-a-goal", async ({ page }) => {
  await open(page, goalWithWork(), { waitFor: "Next up" });
  const c = new Capture(page, "plans", "inside-a-goal");
  await tab(page, "Goals").click();
  await c.shot("Plans inside a goal", "A goal with more than one thing working toward it lists them in its card. A goal and its only plan stay one item.");
  await page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Spanish Fluency" }) }).click();
  await page.waitForTimeout(500);
  await c.shot("Goal page", "The target on top, then how you'll get there. Plans and routines added here belong to the goal.");
  await page.getByRole("button", { name: /^Speaking practice/ }).click();
  await page.waitForTimeout(500);
  await c.shot("A plan in the goal", "The plan's page says which goal it works toward, and links back to it.");
});

test("plans / paused", async ({ page }) => {
  await open(page, pausedPlan(), { waitFor: "Next up" });
  const c = new Capture(page, "plans", "paused");
  await tab(page, "Goals").click();
  await c.shot("A paused plan", "A paused plan stays in the list but drops out of Today and the numbers.");
  await page.getByRole("button", { name: /Spanish Fluency/ }).first().click();
  await page.waitForTimeout(500);
  await c.shot("Paused plan detail", "The plan shows as held, with Resume one tap away.");
});
