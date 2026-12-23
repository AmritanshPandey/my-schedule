/**
 * A change made just before the page goes away is saved, and an empty tab says
 * what to do next instead of showing nothing.
 */
import { expect, test, type Page } from "@playwright/test";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const STAMP = "2026-11-01T00:00:00.000Z";

const empty = {
  plans: [] as object[], activities: Object.fromEntries(DAYS.map((d) => [d, [] as object[]])), milestones: [], routines: [], rituals: [], ritualCompletions: [],
  progressTrackers: [], metricEntries: [], strategies: [], notes: [] as { id: string; body: string }[],
  preferences: { dayStartTime: "05:00" },
};

async function open(page: Page, schedule: typeof empty) {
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
        const db = request.result;
        const tx = db.transaction("schedule", "readwrite");
        tx.objectStore("schedule").put(data, "guest:data");
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }, schedule);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Maybe later" }).click({ timeout: 1_500 }).catch(() => {});
}

/** The saved schedule, as storage has it. */
const stored = (page: Page) =>
  page.evaluate(() => new Promise<string>((resolve) => {
    const request = indexedDB.open("daily-planner", 10);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction("schedule").objectStore("schedule").get("guest:data");
      get.onsuccess = () => { db.close(); resolve(JSON.stringify(get.result)); };
    };
  }));

/** Lets the hydrated app settle, so the only save left to make is the one under test. */
const settled = (page: Page) => page.waitForTimeout(1_500);

test("a task ticked just before a reload stays ticked", async ({ page }) => {
  const task = { id: "t", title: "Sample stretch", startTime: "12:00 AM", endTime: "11:30 PM", completionHistory: [] };
  await open(page, { ...empty, activities: Object.fromEntries(DAYS.map((d) => [d, [task]])) });
  const done = page.getByRole("button", { name: /Mark done$/ }).last();
  await expect(done).toBeVisible();
  await settled(page);
  await done.click();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect.poll(() => stored(page)).toContain('"completionType":"task"');
});

test("words typed in a note just before a reload are kept", async ({ page }, info) => {
  test.skip(info.project.name.startsWith("mobile"), "the phone reaches the same editor another way");
  await open(page, { ...empty, notes: [{ id: "n", title: "Sample note", body: "First line", tags: [], createdAt: STAMP, updatedAt: STAMP } as never] });
  await page.getByRole("button", { name: "Notes", exact: true }).first().click();
  await page.getByText("Sample note").first().click();
  await page.locator(".note-prose").click();
  await settled(page);
  await page.keyboard.press("End");
  await page.keyboard.type(" and more");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect.poll(() => stored(page)).toContain("and more");
});

test("empty Today and Goals tabs say what to do next", async ({ page }, info) => {
  test.skip(!info.project.name.startsWith("mobile"), "the desktop has its own empty Today");
  await open(page, empty);
  for (const [tab, text] of [["Today", /^(Nothing scheduled|No tasks)/], ["Goals", /^No goals yet/]] as const) {
    await page.getByRole("button", { name: tab, exact: true }).first().click();
    const message = page.getByText(text).first();
    await expect(message).toBeVisible();
    // Fully drawn, not just in the page: `toBeVisible` accepts a see-through element.
    await expect.poll(() => message.evaluate((el) => {
      let shown = 1;
      for (let e: Element | null = el; e; e = e.parentElement) shown *= Number(getComputedStyle(e).opacity);
      return shown;
    })).toBe(1);
  }
});
