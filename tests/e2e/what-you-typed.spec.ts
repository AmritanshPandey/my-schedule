/**
 * What the user entered is what gets saved: a plan's milestones keep their
 * dates through an untouched save, and a routine's amounts keep their decimals.
 */
import { expect, test, type Page } from "@playwright/test";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

const milestone = (id: string, title: string, sortOrder: number, startDate: string, plannedEndDate: string) => ({
  id, planId: "race", title, sortOrder, startDate, plannedDurationDays: 7, plannedEndDate, targetDate: plannedEndDate, estimatedDays: 7,
  status: "upcoming", completionStatus: "pending", linkedActivities: [], linkedTrackers: [], createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
});

const seed = {
  plans: [{ id: "race", title: "Sample race", category: "health", emoji: "run", color: "emerald", startDate: "2026-12-01", endDate: "2027-01-31", items: [], metaFields: [], summary: [], goals: [] }],
  activities: Object.fromEntries(DAYS.map((d) => [d, []])),
  milestones: [milestone("base", "Base week", 0, "2026-12-05", "2026-12-11"), milestone("day", "Race week", 1, "2027-01-04", "2027-01-10")],
  rituals: [{ id: "water", title: "Sample water", time: "08:00", anyTime: true, trackingType: "quantity", target: 2, unit: "l" }],
  progressTrackers: [], metricEntries: [], strategies: [], ritualCompletions: [], notes: [],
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

/** The saved schedule, as storage has it. */
const stored = (page: Page) =>
  page.evaluate(() => new Promise<typeof seed>((resolve) => {
    const request = indexedDB.open("daily-planner", 10);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction("schedule").objectStore("schedule").get("guest:data");
      get.onsuccess = () => { db.close(); resolve(get.result); };
    };
  }));

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 700;

/** Each milestone's dates, by id. */
const milestoneDates = async (page: Page) =>
  Object.fromEntries((await stored(page)).milestones.map((m) => [m.id, `${m.startDate} to ${m.plannedEndDate}`]));

async function editPlan(page: Page) {
  await page.getByRole("button", { name: "Plans", exact: true }).first().click();
  await page.getByText("Sample race").first().click();
  await page.getByRole("button", { name: "Edit plan" }).first().click();
}

test("saving a plan keeps its milestones' dates, and moving its start keeps their gaps", async ({ page }) => {
  await open(page);
  await editPlan(page);
  // A new name is how the test knows the save reached storage.
  // Just after a load the app's own housekeeping can replace the plan, which
  // refills the form, so type until it sticks.
  const title = page.getByLabel("Title", { exact: true });
  await expect(async () => {
    await title.fill("Sample race, renamed");
    await page.waitForTimeout(300);
    await expect(title).toHaveValue("Sample race, renamed", { timeout: 100 });
  }).toPass();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await stored(page)).plans[0].title).toBe("Sample race, renamed");
  expect(await milestoneDates(page)).toEqual({ base: "2026-12-05 to 2026-12-11", day: "2027-01-04 to 2027-01-10" });

  // The phone's start date is a plain date field; the desktop's is a calendar.
  if (!isPhone(page)) return;
  await page.getByRole("button", { name: "Edit plan" }).first().click();
  await page.getByLabel("Start date", { exact: true }).fill("2026-12-04");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => milestoneDates(page)).toEqual({ base: "2026-12-08 to 2026-12-14", day: "2027-01-07 to 2027-01-13" });
});

test("a routine's goal and its logged amounts take a comma for decimals", async ({ page }) => {
  await open(page);
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Routine" }).click();
  } else {
    await page.getByRole("button", { name: "Routine", exact: true }).first().click();
  }
  await page.getByRole("button", { name: "Open Sample water" }).first().click();

  await page.getByLabel("Other amount", { exact: true }).fill("10,000");
  await page.getByRole("button", { name: "Log other amount" }).click();
  await expect(page.getByText("Enter a plain number")).toBeVisible();
  await page.getByLabel("Other amount", { exact: true }).fill("7,5");
  await expect(page.getByText("Enter a plain number")).toHaveCount(0);
  await page.getByRole("button", { name: "Log other amount" }).click();
  await expect(page.getByLabel("Logged today")).toContainText("7.5 l");

  await page.getByRole("button", { name: "Edit routine" }).first().click();
  await page.getByLabel("Goal", { exact: true }).fill("10,000");
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page.getByText("Enter a plain number")).toBeVisible();
  await expect(page.getByLabel("Goal", { exact: true })).toBeFocused();
  await page.getByLabel("Goal", { exact: true }).fill("7,5");
  await page.getByRole("button", { name: "Save routine" }).click();
  await expect(page.getByRole("button", { name: /^Sample water .*7\.5 of 7\.5 l logged/ })).toBeVisible();
});
