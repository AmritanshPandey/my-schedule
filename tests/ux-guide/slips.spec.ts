import { test } from "@playwright/test";
import { Capture, closeSheet, demo, missedYesterday, open, openRow, sheet, tab } from "./helpers";

test("when-things-slip / busy", async ({ page }) => {
  await open(page, demo(), { waitFor: "Next up" });
  const c = new Capture(page, "when-things-slip", "busy");
  await tab(page, "Today").click();
  const box = (await page.getByRole("button", { name: "9:00PM" }).first().boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const hint = page.getByText("Changes just today").first();
  await hint.waitFor();
  // In headless capture this sheet's slide-up animation stalls at its start
  // offset; settle it so the screenshot shows the sheet as a user sees it.
  await hint.evaluate((e) => { (e.closest(".overflow-y-auto") as HTMLElement).style.transform = "none"; });
  await c.shot("Retime from the row", "Tapping a row's time moves just today's occurrence, without opening the full form.", { fullPage: false });
  await closeSheet(page);
  await openRow(page, "Read in Spanish");
  await c.shot("Task detail", "Later today, Skip this day and Mark as missed sit under the main actions.");
  await page.getByRole("button", { name: "Later today" }).click();
  await page.waitForTimeout(600);
  await c.shot("Later today", "The task moves to the next free slot today.");
  await openRow(page, "Read in Spanish");
  await page.getByRole("button", { name: "Skip this day" }).click();
  await page.waitForTimeout(600);
  await c.shot("Skipped", "Skipping takes it off today only; the rest of the week is untouched.");
  await openRow(page, "Weekly planning");
  await page.getByRole("button", { name: "Mark as missed" }).click();
  await page.waitForTimeout(600);
  await c.shot("Marked missed", "A missed row turns red and is struck through; it shows up in Needs attention.");
});

test("when-things-slip / missed-yesterday", async ({ page }) => {
  await open(page, missedYesterday(), { waitFor: "Needs attention" });
  const c = new Capture(page, "when-things-slip", "missed-yesterday");
  await c.shot("Needs attention", "Overview gathers what needs a decision: runs about to break, slipping milestones and yesterday's misses.");
  const na = page.getByTestId("overview-needs-attention");
  for (const r of ["Evening shutdown", "Hydrate"]) { await na.getByRole("button", { name: `Dismiss ${r}` }).click(); await page.waitForTimeout(350); }
  await c.shot("After dismissing", "A dismissed row drops away, with Undo for a few seconds.");
  await na.getByRole("button", { name: /^[^:]+: (?!.*run ends)/ }).first().click();
  await c.shot("Milestone at risk", "A slipping milestone opens with the choices: extend the target, or pause the plan. Nothing is deleted.");
  await closeSheet(page);
  await tab(page, "Today").click();
  await page.getByRole("button", { name: /^Sat/ }).first().click();
  await page.waitForTimeout(600);
  await c.shot("Yesterday on Today", "Looking back, missed rows show red with a cross.");
});
