/**
 * What a routine recorded stays recorded, on every screen: a new goal changes
 * today and not the days before it, a new routine has no misses, and a day
 * that hasn't come can't be done.
 */
import { expect, test, type Page } from "@playwright/test";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

const seed = {
  plans: [], activities: Object.fromEntries(DAYS.map((d) => [d, []])), milestones: [],
  rituals: [{ id: "water", title: "Sample water", time: "08:00", anyTime: true, trackingType: "quantity", target: 2000, unit: "ml" }],
  // Five full days before Tuesday 24 November, and part of today.
  ritualCompletions: [
    ...["19", "20", "21", "22", "23"].map((d) => ({ id: `w${d}`, ritualId: "water", date: `2026-11-${d}`, value: 2000 })),
    { id: "w24", ritualId: "water", date: "2026-11-24", value: 1200 },
  ],
  progressTrackers: [], metricEntries: [], strategies: [], notes: [],
  preferences: { dayStartTime: "05:00", lastRolloverISO: "2026-11-24" },
};

async function open(page: Page) {
  await page.clock.setFixedTime(new Date("2026-11-24T09:00:00"));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async (schedule) => {
    localStorage.setItem("planr_ai_default_notice_v2", "true");
    for (const id of ["today", "plans", "routine", "tracking"]) localStorage.setItem(`planr-tour-${id}`, "1");
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("daily-planner", 10);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("schedule")) request.result.createObjectStore("schedule");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("schedule", "readwrite");
        tx.objectStore("schedule").put(schedule, "guest:data");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }, seed);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Maybe later" }).click({ timeout: 1_500 }).catch(() => {});
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 700;

async function openRoutines(page: Page) {
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Routine" }).click();
  } else {
    await page.getByRole("button", { name: "Routine", exact: true }).first().click();
  }
}

async function setGoal(page: Page, goal: string) {
  await page.getByRole("button", { name: "Open Sample water" }).first().click();
  await page.getByRole("button", { name: "Edit routine" }).first().click();
  await page.getByLabel("Target", { exact: true }).fill(goal);
  await page.getByRole("button", { name: "Save routine" }).click();
}

test("a new goal changes today and leaves the days before it alone", async ({ page }) => {
  await open(page);
  await openRoutines(page);
  await expect(page.getByLabel("5-day streak").first()).toBeVisible();
  await setGoal(page, "3000");
  await expect(page.getByRole("button", { name: /1,?200 of 3,?000 ml logged/ })).toBeVisible();
  await expect(page.getByLabel("5-day streak").first()).toBeVisible();
  await setGoal(page, "1000");
  await expect(page.getByRole("button", { name: "Mark Sample water not done" })).toBeVisible();
  await expect(page.getByLabel("6-day streak").first()).toBeVisible();
});

test("a day that hasn't come can't be marked done", async ({ page }) => {
  await open(page);
  await openRoutines(page);
  await expect(page.getByRole("button", { name: "Mark Sample water done" })).toBeEnabled();
  await page.getByRole("button", { name: /^Select routine date/ }).first().click();
  await page.getByRole("button", { name: "2026-11-25", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sample water can be marked done on the day" })).toBeDisabled();
});

test("Overview opens a routine that was finished by logging", async ({ page }) => {
  test.skip(isPhone(page), "The card is on the desktop Overview.");
  await open(page);
  await openRoutines(page);
  await setGoal(page, "1000");
  await page.getByRole("button", { name: "Overview", exact: true }).first().click();
  await page.getByTestId("overview-today-routine").getByRole("button", { name: "Sample water is done. Open it" }).click();
  await expect(page.getByLabel("Logged today")).toContainText("1,200 ml");
});
