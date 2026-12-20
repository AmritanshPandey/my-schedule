/**
 * Tracking: the list says what's due first, a tracker opens on its own page,
 * and an entry logged there shows straight away. Desktop keeps the list beside
 * the page; the phone goes back to it.
 */
import { expect, test, type Page } from "@playwright/test";
import { demo, open, openMenu } from "../ux-guide/helpers";

const list = (page: Page) => page.getByTestId("tracker-list");

test("a tracker is logged from its own page", async ({ page }, info) => {
  const phone = info.project.name.startsWith("mobile");
  if (phone) {
    await open(page, demo());
    await openMenu(page, "Tracking");
  } else {
    await open(page, demo(), { desktop: true });
    await page.getByRole("button", { name: "Tracking" }).first().click();
  }

  // One row each, the due one first, gaps in round figures.
  await expect(list(page).getByRole("listitem").first()).toContainText("Long run distance");
  await expect(list(page).getByRole("listitem").first()).toContainText("Due this week");
  await expect(list(page)).toContainText("382 behind plan");

  await list(page).getByRole("button", { name: /^Vocabulary known/ }).click();
  await expect(page.getByTestId("tracker-verdict")).toHaveText("382 behind plan");
  await expect(list(page)).toBeVisible({ visible: !phone });

  await page.getByRole("button", { name: "Log a value for Vocabulary known" }).click();
  await expect(page.getByText("Last time 1,527.3")).toBeVisible();
  await page.getByRole("textbox", { name: "Vocabulary known, words" }).fill("1600");
  await page.getByRole("button", { name: "Save entry" }).click();
  await expect(page.getByTestId("tracker-verdict")).toHaveText("309 behind plan");

  if (phone) {
    await page.getByRole("button", { name: "Back from Vocabulary known" }).click();
    await expect(list(page)).toContainText("1,600");
  }
});
