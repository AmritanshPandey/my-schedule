/**
 * Two or more missed tasks go to today in one tap, and come back with one Undo.
 *
 * The unit suite proves where each task lands; only a browser shows that the
 * card empties, today fills up, it is saved, and Undo puts all of it back.
 */
import { expect, test, type Page } from "@playwright/test";

// The card is on the phone layout; the desktop week grid handles a miss on its block.
test.use({ viewport: { width: 375, height: 812 } });

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const NOW = "2026-11-25T09:00:00"; // a Wednesday
const missed = (id: string, iso: string) => ({ id: `m-${id}-${iso}`, taskId: id, completedAt: `${iso}T12:00:00.000Z`, completionType: "missed" });
const oneOff = (id: string, title: string, startTime: string, endTime: string, iso: string) => ({
  id, title, planId: "", startTime, endTime, recurrence: { type: "once", dateISO: iso }, completionHistory: [missed(id, iso)],
});

function seed() {
  const activities = Object.fromEntries(DAYS.map((d) => [d, [] as unknown[]]));
  const run = { id: "run", title: "Easy run", planId: "", startTime: "05:00 PM", endTime: "05:45 PM", completionHistory: [missed("run", "2026-11-23"), missed("run", "2026-11-24")] };
  activities.monday = [run, oneOff("rent", "Pay rent", "08:00 AM", "08:30 AM", "2026-11-23")];
  // Something was done yesterday, so this is a missed day and not a comeback.
  activities.tuesday = [run, { id: "walk", title: "Walk", planId: "", startTime: "12:00 PM", endTime: "12:30 PM", completionHistory: [{ id: "w1", taskId: "walk", completedAt: "2026-11-24T12:30:00.000Z", completionType: "task" }] }];
  return {
    plans: [], goals: [], routines: [], activities, progressTrackers: [], metricEntries: [], milestones: [], rituals: [], strategies: [], ritualCompletions: [], notes: [],
    preferences: { dayStartTime: "05:00", lastRolloverISO: "2026-11-25" },
  };
}

async function load(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Dismiss", exact: true }).click({ timeout: 1_500 }).catch(() => {});
}

/** What is on Wednesday on this device: title, start, and whether it's any time. */
const wednesday = (page: Page) => page.evaluate(() => new Promise<unknown[]>((resolve) => {
  const request = indexedDB.open("daily-planner");
  request.onsuccess = () => {
    const get = request.result.transaction("schedule").objectStore("schedule").get("guest:data");
    get.onsuccess = () => {
      request.result.close();
      resolve(get.result.activities.wednesday.map((t: { title: string; startTime: string; allDay?: boolean }) => (t.allDay ? [t.title, "any time"] : [t.title, t.startTime])));
    };
  };
}));

test("missed tasks move to today together, and Undo puts them back", async ({ page }) => {
  await page.clock.setSystemTime(new Date(NOW));
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async (schedule) => {
    localStorage.setItem("planr_ai_default_notice_v2", "true");
    for (const id of ["today", "plans", "routine", "tracking"]) localStorage.setItem(`planr-tour-${id}`, "1");
    await new Promise<void>((resolve) => {
      const request = indexedDB.open("daily-planner", 10);
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("schedule")) request.result.createObjectStore("schedule"); };
      request.onsuccess = () => {
        const tx = request.result.transaction("schedule", "readwrite");
        tx.objectStore("schedule").put(schedule, "guest:data");
        tx.oncomplete = () => { request.result.close(); resolve(); };
      };
    });
  }, seed());
  await load(page);

  const card = page.getByTestId("overview-needs-attention");
  // Three missed rows, two tasks: the run was missed twice.
  const move = card.getByRole("button", { name: "Move 2 missed to today" });
  expect((await move.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await move.click();

  await expect(page.getByText("2 moved to today")).toBeVisible();
  await expect(card).toHaveCount(0);
  // The run's time is still ahead; 8 AM has gone by.
  await expect.poll(async () => (await wednesday(page)).sort()).toEqual([["Easy run", "05:00 PM"], ["Pay rent", "any time"]]);

  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(move).toBeVisible();
  await expect.poll(() => wednesday(page)).toEqual([]);
});
