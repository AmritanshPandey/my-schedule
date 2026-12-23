/**
 * A sheet that opens must be on screen. Outside the animation provider a sheet
 * stays below the fold with an invisible scrim over the page, so nothing shows
 * and every tap is swallowed. "Visible" passes for that, so this checks place.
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

async function onScreen(page: Page, text: string) {
  await expect(page.getByRole("dialog").getByText(text).first()).toBeInViewport({ timeout: 5_000 });
}

test("templates slide into view", async ({ page }) => {
  await open(page, seed());
  await page.getByRole("button", { name: "Goals", exact: true }).first().click();
  await page.getByRole("button", { name: "Browse templates" }).first().click();
  await onScreen(page, "Example templates");
  await page.getByRole("button", { name: "Set up my plan" }).click();
  await onScreen(page, "Run a 5K");
});

test("the row's retime sheet slides into view", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 700, "the phone's row opens it");
  await open(page, seed());
  await page.getByRole("button", { name: "Today", exact: true }).first().click();
  await page.getByRole("button", { name: "7:00AM" }).first().click();
  await onScreen(page, "Changes just today");
});
