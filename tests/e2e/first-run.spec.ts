/**
 * A new user's first minute: the question comes first, nothing sells an AI
 * download over it, and a minute later there is one thing to do today.
 */
import { expect, test, type Page } from "@playwright/test";

async function fresh(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Maybe later" }).click({ timeout: 1_500 }).catch(() => {});
  const card = page.getByTestId("first-plan");
  await expect(card).toBeVisible({ timeout: 20_000 });
  return card;
}

test("nothing covers the question, and no download is offered unasked", async ({ page }) => {
  await fresh(page);
  // The old notice arrived two seconds in.
  await page.waitForTimeout(3_000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/download/i);
});

test("an answer becomes a goal with one thing to do today", async ({ page }) => {
  const card = await fresh(page);
  await expect(card).toContainText("It becomes a goal, with something to do today.");
  await card.getByRole("button", { name: "Continue" }).click();
  await expect(card.getByRole("alert")).toContainText("Type what you want to get done");

  await card.getByLabel("What you want to get done").fill("Learn Spanish");
  await card.getByLabel("What you want to get done").press("Enter");
  const step = card.getByLabel("One small step for today");
  await expect(step).toBeFocused();
  await expect(step).toHaveValue("List what you want to learn");
  await expect(card.getByRole("checkbox", { name: /Study session/ })).toBeChecked();
  await expect(card.getByRole("checkbox", { name: /Quick review/ })).not.toBeChecked();
  await expect(card).toContainText("7:00 – 7:25 PM");
  await card.getByRole("button", { name: "Morning" }).click();
  await expect(card).toContainText("8:00 – 8:25 AM");
  await step.fill("Pick a beginner course");
  await card.getByRole("button", { name: "Start", exact: true }).click();

  await expect(card).toHaveCount(0);
  const overview = page.getByTestId("overview-dashboard");
  await expect(overview).toContainText("Pick a beginner course");
  await expect(overview).not.toContainText("Study session");

  await page.getByRole("button", { name: "Goals", exact: true }).first().click();
  // One item for the goal and its plan, and nothing left over.
  await expect(page.getByText("Learn Spanish", { exact: true }).filter({ visible: true })).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "No goal" })).toHaveCount(0);
});

test("words with no starter ask for the step, and can repeat it", async ({ page }) => {
  const card = await fresh(page);
  await card.getByLabel("What you want to get done").fill("Plan the wedding");
  await card.getByRole("button", { name: "Continue" }).click();
  await card.getByRole("button", { name: "Start", exact: true }).click();
  await expect(card.getByRole("alert")).toContainText("Write one small thing");
  await card.getByRole("switch", { name: "Do this every day" }).click();
  await card.getByLabel("One small step for today").fill("List three venues");
  await card.getByRole("button", { name: "Start", exact: true }).click();
  await expect(page.getByTestId("overview-dashboard")).toContainText("List three venues");
});

test("doing it later is remembered", async ({ page }) => {
  const card = await fresh(page);
  await card.getByRole("button", { name: "I'll do this later" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("overview-dashboard")).toBeVisible({ timeout: 20_000 });
  await expect(card).toHaveCount(0);
});

test("using AI asks before downloading the model, and downloads nothing by itself", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "The in-browser model isn't offered on phones");
  const modelRequests: string[] = [];
  await page.route(/huggingface\.co|hf\.co/, (route) => {
    modelRequests.push(route.request().url());
    return route.abort();
  });
  const card = await fresh(page);
  await card.getByRole("button", { name: "I'll do this later" }).click();
  await page.getByRole("button", { name: "Goals", exact: true }).first().click();
  await page.getByRole("button", { name: "New goal" }).first().click();
  await page.getByRole("button", { name: "Add a plan without a goal" }).click();
  await page.getByRole("button", { name: /with AI/i }).first().click();
  await page.getByPlaceholder(/half marathon/).fill("Learn to swim");
  await page.getByRole("button", { name: /Generate Plan/ }).click();

  const sheet = page.getByRole("dialog", { name: "AI needs a one-time download" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: /^Download now \(.*MB\)$/ })).toBeVisible();
  expect(modelRequests).toEqual([]);
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.locator("body")).toContainText("The AI model isn't on this device yet.");
});

test("a page's tour waits for an open sheet to close", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.includes("mobile"), "The sheet's button is desktop chrome; the hook is shared");
  const card = await fresh(page);
  await card.getByRole("button", { name: "I'll do this later" }).click();
  await page.getByRole("button", { name: "Goals", exact: true }).first().click();
  await page.getByRole("button", { name: "New goal" }).first().click();
  await page.getByRole("button", { name: "Add a plan without a goal" }).click();
  const sheet = page.getByRole("dialog").filter({ hasText: "Create plan" });
  await expect(sheet).toBeVisible();
  // The tour is due about a second after the page opens.
  await page.waitForTimeout(2_000);
  const tour = page.getByRole("button", { name: "Skip tour" }).first();
  await expect(tour).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(tour).toBeAttached({ timeout: 5_000 });
});

test("coming back after days away is one choice, and it can be undone", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.includes("mobile"), "Missed tasks are on the phone's Overview");
  await page.clock.setFixedTime(new Date("2027-01-04T20:30:00"));
  const card = await fresh(page);
  await card.getByRole("button", { name: "Learn something new" }).click();
  await card.getByRole("button", { name: "Start", exact: true }).click();
  const overview = page.getByTestId("overview-dashboard");
  await overview.getByRole("button", { name: "Mark done" }).click();
  await expect(overview).toContainText("Day done");
  await page.waitForTimeout(1_500); // let it save

  await page.clock.setFixedTime(new Date("2027-01-08T12:00:00"));
  await page.reload();
  await page.getByRole("button", { name: "Maybe later" }).click({ timeout: 5_000 }).catch(() => {});
  const comeback = page.getByTestId("overview-comeback");
  await expect(comeback).toContainText("3 tasks slipped while you were away", { timeout: 20_000 });
  await expect(page.getByTestId("overview-needs-attention")).toHaveCount(0);
  await expect(overview).not.toContainText("Off track");
  await page.screenshot({ path: testInfo.outputPath("comeback.png") });

  await comeback.getByRole("button", { name: "Start from today" }).click();
  await expect(comeback).toHaveCount(0);
  await page.waitForTimeout(3_500); // Undo stays long enough to read and reach
  await page.getByRole("button", { name: "Undo" }).click({ timeout: 500 });
  await expect(comeback).toBeVisible();
  // Gone on the tap, well before it would time out by itself.
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0, { timeout: 1_000 });
  await comeback.getByRole("button", { name: "Review them" }).click();
  await expect(page.getByTestId("overview-needs-attention")).toContainText("Study session");
});
