/**
 * The Goals tab: plans and routines sit inside the goal they serve, a goal and
 * its only plan are one item when they share a name, and a plan can be added
 * to a goal, or a goal to a plan, from where you are.
 */
import { expect, test, type Page } from "@playwright/test";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const STAMP = "2026-11-01T12:00:00.000Z";
const plan = (id: string, title: string, goalId?: string) => ({
  id, title, goalId, startDate: "2026-11-01", endDate: "2027-02-11", category: "learning", emoji: "book", color: "emerald", items: [], metaFields: [], summary: [],
});
const goal = (id: string, title: string) => ({ id, title, status: "active", createdAt: STAMP, updatedAt: STAMP, schemaVersion: 1 });
const stretch = { id: "t1", title: "Stretch", routineId: "rt_1", planId: "", startTime: "07:00 AM", endTime: "07:10 AM" };

function seed(goals = [goal("g1", "Speak Spanish"), goal("g2", "Marathon")]) {
  return {
    modelVersion: 4,
    goals,
    plans: [plan("a", "Speak Spanish", "g1"), plan("b", "Travel phrases", "g1"), plan("c", "Marathon", "g2"), plan("d", "Kitchen refresh")],
    routines: [{ id: "rt_1", title: "Stretch", goalId: "g1" }],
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

test("plans and routines sit inside their goal, and open from it", async ({ page }) => {
  await open(page, seed());
  const spanish = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Speak Spanish" }) });
  await expect(spanish.getByRole("button", { name: /^Plan until Feb 11/ })).toBeVisible();
  await expect(spanish.getByRole("button", { name: /^Stretch/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Plans with no goal" })).toContainText("Kitchen refresh");
  await expect(page.getByRole("heading", { name: "Marathon", exact: true })).toHaveCount(1);

  await spanish.getByRole("button", { name: /^Travel phrases/ }).click();
  const link = page.getByRole("button", { name: /Works toward this goal/ });
  await expect(link).toContainText("Speak Spanish");
  await link.click();
  await expect(page.getByRole("region", { name: "How you'll get there" })).toContainText("Travel phrases");

  // One item for a goal and its only plan of the same name: it opens the plan.
  await page.getByRole("button", { name: "Goals", exact: true }).first().click();
  await card(page, "Marathon").click();
  await expect(page.getByRole("button", { name: /Works toward this goal/ })).toBeVisible();
});

test("a plan or a routine added from a goal belongs to it", async ({ page }) => {
  await open(page, seed());
  await card(page, "Speak Spanish").click();
  const work = page.getByRole("region", { name: "How you'll get there" });
  await work.getByRole("button", { name: "Add plan" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Grammar drills");
  await page.getByRole("button", { name: "30 days" }).click();
  await page.getByRole("button", { name: "Create new plan" }).click();
  await expect(work).toContainText("Grammar drills");

  await work.getByRole("button", { name: "Add routine" }).click();
  await page.getByRole("button", { name: "Custom" }).click();
  await page.getByPlaceholder(/^e\.g\. Skin care/).fill("Flashcards");
  await page.getByRole("button", { name: "Add routine" }).last().click();
  await expect(work).toContainText("Flashcards");
});

test("a new goal opens its page, and can be made for a plan that has none", async ({ page }) => {
  await open(page, { ...seed([]), plans: [plan("d", "Kitchen refresh")], routines: [], activities: Object.fromEntries(DAYS.map((d) => [d, []])) });
  await page.getByRole("button", { name: "Add a goal to Kitchen refresh" }).click();
  await page.getByLabel("Goal", { exact: true }).fill("A home I like");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByRole("region", { name: "How you'll get there" })).toContainText("Kitchen refresh");
});
