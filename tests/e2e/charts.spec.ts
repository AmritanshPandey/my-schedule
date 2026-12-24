import { expect, test } from "@playwright/test";
import { demo, open, openMenu } from "../ux-guide/helpers";

test("the week's two cards split it the same way, and the trend reads out", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "the trend is desktop only");
  await open(page, demo(), { desktop: true });
  await page.getByRole("button", { name: "Overview" }).first().click();
  const week = page.getByTestId("overview-week-status").getByRole("listitem");
  const trend = page.getByTestId("completion-trend-card");
  await expect(week.first()).toContainText("done");
  expect(await trend.getByRole("listitem").allInnerTexts()).toEqual(await week.allInnerTexts());

  const chart = trend.getByRole("slider", { name: "Task completion by week" });
  await chart.focus();
  await chart.press("ArrowLeft");
  await expect(chart).toHaveAttribute("aria-valuetext", /^Week of Nov 16: \d+%/);
  await expect(chart).toContainText("Week of Nov 16");
  await chart.press("Escape");
  await expect(chart).toHaveAttribute("aria-valuetext", /^This week: \d+%/);
});

test("the week says how each day turned out, in words and counts", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "the phone's card");
  await open(page, demo(), { waitFor: "Next up" });
  const card = page.getByTestId("overview-week");
  await expect(card.getByRole("button", { name: /^Fri: 4 of 7 done, \d missed$/ })).toBeVisible();
  await expect(card.getByRole("listitem").filter({ hasText: "to go" })).toBeVisible();
});

test("the phone's Tracking page lists categories, and one opens and closes", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "desktop shows them beside the page");
  await open(page, demo(), { waitFor: "Next up" });
  await openMenu(page, "Tracking");
  await page.getByRole("button", { name: /^Cardio/ }).click();
  await expect(page.getByRole("slider", { name: "Sessions per week" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Last 4 weeks" })).toHaveCount(0);

  // Its name is in the header, and back goes to the list, not to Overview.
  await page.getByRole("button", { name: "Back from Cardio" }).click();
  await expect(page.getByRole("heading", { name: "Last 4 weeks" })).toBeVisible();
});
