import { test, type Page } from "@playwright/test";
import { Capture, closeSheet, demo, missedYesterday, open, openRow, sheet, tab } from "./helpers";

/** Later today, Skip and Mark as missed sit behind the task's ⋯ menu. */
async function more(page: Page, item: string) {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: item }).click();
  await page.waitForTimeout(600);
}

test("when-things-slip / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "when-things-slip", "busy");
  await tab(page, "Today").click();
  const box = (await page.getByRole("button", { name: "9:00PM" }).first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByText("Changes just today").first().waitFor();
  await c.shot("Retime from the row", "Tapping a row's time moves just today's occurrence, without opening the full form.", { fullPage: false });
  await closeSheet(page);
  await openRow(page, "Read in Spanish");
  await page.getByRole("button", { name: "More actions" }).click();
  await c.shot("Task actions", "Later today, Skip this day and Mark as missed are behind the ⋯ button.");
  await page.getByRole("menuitem", { name: "Later today" }).click();
  await page.waitForTimeout(600);
  await c.shot("Later today", "The task moves to the next free slot today.");
  await openRow(page, "Read in Spanish");
  await more(page, "Skip this day");
  await c.shot("Skipped", "Skipping takes it off today only; the rest of the week is untouched.");
  await openRow(page, "Weekly planning");
  await more(page, "Mark as missed");
  await c.shot("Marked missed", "A missed row turns red and is struck through; it shows up in Needs attention.");
});

test("when-things-slip / missed-yesterday", async ({ page }) => {
  await open(page, missedYesterday(), { waitFor: "Needs attention" });
  const c = new Capture(page, "when-things-slip", "missed-yesterday");
  await c.shot("Needs attention", "Overview gathers what needs a decision: runs about to break, slipping milestones and yesterday's misses.");
  const na = page.getByTestId("overview-needs-attention");
  await na.getByRole("button", { name: /^\+\d+ more$/ }).click();
  for (const r of ["Weekly planning", "Race week taper"]) { await na.getByRole("button", { name: `Dismiss ${r}` }).click(); await page.waitForTimeout(350); }
  await c.shot("After dismissing", "A dismissed row drops away, with Undo for a few seconds.");
  await na.getByRole("button", { name: /^30km long run:/ }).first().click();
  await c.shot("Milestone at risk", "A slipping milestone opens with the choices: reschedule missed sessions, extend the target, or pause the plan. Nothing is deleted.");
  await closeSheet(page);
  await na.getByRole("button", { name: /^Move \d+ missed to today$/ }).click();
  await tab(page, "Today").click();
  await page.waitForTimeout(600);
  await page.mouse.wheel(0, -3000);
  await page.waitForTimeout(400);
  await c.shot("Moved to today", "One tap brings what was missed to today. Each task keeps its usual time if that's still free, or goes to any time. Undo puts it all back.");
  await page.getByRole("button", { name: /^Sat/ }).first().click();
  await page.waitForTimeout(600);
  await c.shot("Yesterday on Today", "Looking back, missed rows show red with a cross.");
});
