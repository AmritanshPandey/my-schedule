/**
 * Tablets and narrow windows use the phone's layout, not a third one, and
 * crossing into the desktop layout keeps your place and any open form.
 */
import { expect, test, type Page } from "@playwright/test";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const stretch = { id: "t1", title: "Stretch", startTime: "07:00 AM", endTime: "07:10 AM", planId: "" };

function seed() {
  return {
    modelVersion: 4, goals: [], plans: [], routines: [],
    activities: Object.fromEntries(DAYS.map((d) => [d, [stretch]])),
    milestones: [], progressTrackers: [], metricEntries: [], strategies: [], notes: [], goalConnections: [], preferences: { dayStartTime: "05:00" },
  };
}

async function open(page: Page, schedule: unknown) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async (data) => {
    localStorage.setItem("planr_ai_default_notice_v2", "true");
    for (const id of ["today", "plans", "routine", "tracking"]) localStorage.setItem(`planr-tour-${id}`, "1");
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("daily-planner", 10);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("schedule")) request.result.createObjectStore("schedule");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction("schedule", "readwrite");
        tx.objectStore("schedule").put(data, "guest:data");
        tx.oncomplete = () => { request.result.close(); resolve(); };
      };
    });
  }, schedule);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  for (const name of ["Dismiss", "Maybe later"]) await page.getByRole("button", { name }).click({ timeout: 1_500 }).catch(() => {});
  await page.getByRole("button", { name: "Goals", exact: true }).first().click();
}

const card = (page: Page, title: string) => page.getByRole("button").filter({ has: page.getByRole("heading", { name: title, exact: true }) });

const phoneNav = (page: Page) => page.getByRole("navigation", { name: "Main navigation" });

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop-chromium", "sets its own sizes");
});

for (const [width, height] of [[600, 900], [768, 1024], [1000, 760]]) {
  test(`${width}x${height} has the phone's three tabs, inside the page`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, seed());
    await expect(phoneNav(page).getByRole("button")).toHaveText(["Overview", "Today", "Goals"]);
    await expect(page.getByRole("button", { name: "Menu" })).toBeVisible();
    for (const name of ["Overview", "Today", "Goals"]) {
      await phoneNav(page).getByRole("button", { name, exact: true }).click();
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
  });
}

test("turning to landscape keeps the tab you were on", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await open(page, seed());
  await phoneNav(page).getByRole("button", { name: "Goals", exact: true }).click();
  await expect(page.getByText("No goals yet")).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("button", { name: "Tracking" })).toBeVisible();
  await expect(page.getByText("No goals yet")).toBeVisible();
});

test("an open form survives the turn", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 1280 });
  await open(page, seed());
  await phoneNav(page).getByRole("button", { name: "Goals", exact: true }).click();
  await page.getByRole("button", { name: "New goal" }).first().click();
  const field = page.getByRole("dialog").getByRole("textbox").first();
  await field.fill("Learn to sail");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(500);
  await expect(field).toHaveValue("Learn to sail");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Tracking" })).toBeVisible();
});

test("a landscape tablet is not told to rotate", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: "Tracking" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Rotate to portrait")).toBeHidden();
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByText("Rotate to portrait")).toBeVisible();
  await context.close();
});
