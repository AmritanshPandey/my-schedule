import { test } from "@playwright/test";
import { Capture, emptySchedule, open, sheet, tab } from "./helpers";

test("first-run / fresh", async ({ page }) => {
  await open(page, emptySchedule(), { gettingStarted: true, waitFor: "What do you want to get done?" });
  const c = new Capture(page, "first-run", "fresh");
  await c.shot("Empty Overview", "A new user is asked one question; the answer becomes a plan with something to do today.");
  await tab(page, "Plans").click();
  await c.shot("No plans yet", "Plans starts empty, with a way to create one or start from a template.");
  await page.getByRole("button", { name: "New plan" }).first().click();
  await page.getByPlaceholder("Plan title").fill("Get fit");
  await c.shot("Create a plan", "A plan needs only a title; dates, icon and colour are optional.");
  await sheet(page).getByRole("button", { name: "Create new plan" }).click();
  await page.waitForTimeout(600);
  await c.shot("Plan created", "The new plan is in the list, ready to have tasks scheduled against it.");
  await tab(page, "Today").click();
  await c.shot("Empty Today", "Nothing scheduled yet; the add button is the next step.");
  await page.getByRole("button", { name: "Add task" }).first().click();
  await page.getByRole("textbox", { name: "Task name" }).fill("Morning run 7-8am");
  await c.shot("First task", "Typing a time in the title fills in the time; the plan defaults to the one just made.");
  await sheet(page).getByRole("button", { name: "Create task" }).click();
  await page.waitForTimeout(800);
  await c.shot("First task on Today", "The day now has its first block.");
});
