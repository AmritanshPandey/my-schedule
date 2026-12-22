/**
 * One plan, one verdict: its card, its page, the Overview and its goal all say
 * the same word, and a plan ticked for the first time today gets none yet.
 */
import { expect, test, type Page } from "@playwright/test";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const NOW = "2026-11-25T18:00:00";

const daysAgo = (n: number) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const event = (id: string, n: number, completionType: string) => ({ id: `${id}-${n}`, taskId: id, completedAt: `${daysAgo(n)}T12:00:00.000Z`, completionType });
const daily = (id: string, title: string, planId: string, done: number[], missed: number[], startTime: string) => ({
  id, title, planId, startTime, endTime: startTime.replace(":00", ":30"),
  completed: done.includes(0), completedAt: done.includes(0) ? `${daysAgo(0)}T12:00:00.000Z` : undefined,
  completionHistory: [...done.map((n) => event(id, n, "task")), ...missed.map((n) => event(id, n, "missed"))],
});
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const plan = (id: string, title: string, startDate: string, goalId?: string) => ({
  id, title, startDate, goalId, category: "learning", emoji: "book", color: "emerald", items: [], metaFields: [], summary: [], goals: [],
});

function seed() {
  const tasks = [
    daily("t-new", "Practice scales", "new", [0], [], "07:00 AM"),
    daily("t-good", "Read a chapter", "good", range(0, 20), [], "08:00 AM"),
    daily("t-slow", "Write a page", "slow", [1, 3, 5, 7, 9, 11], [2, 4, 6, 8, 10, 12], "09:00 AM"),
    daily("t-race", "Easy run", "race", [], range(1, 20), "10:00 AM"),
  ];
  return {
    modelVersion: 4,
    plans: [plan("new", "Learn piano", daysAgo(0)), plan("good", "Read more", daysAgo(40)), plan("slow", "Write a book", daysAgo(40), "g1"), plan("race", "Run a 10K", daysAgo(40))],
    goals: [{ id: "g1", title: "Publish a novel", status: "active", createdAt: `${NOW}.000Z`, updatedAt: `${NOW}.000Z`, schemaVersion: 1 }],
    activities: Object.fromEntries(DAYS.map((d) => [d, tasks])),
    milestones: [{
      id: "m1", planId: "race", title: "Run 5K", startDate: daysAgo(30), plannedDurationDays: 60, plannedEndDate: daysAgo(-30), status: "active",
      linkedActivities: [], linkedTrackers: [], createdAt: `${NOW}.000Z`, updatedAt: `${NOW}.000Z`, sortOrder: 0,
    }],
    progressTrackers: [], metricEntries: [], rituals: [], strategies: [], ritualCompletions: [], notes: [],
    preferences: { dayStartTime: "05:00", lastRolloverISO: daysAgo(0) },
  };
}

async function open(page: Page) {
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
  }, seed());
  await load(page);
}

async function load(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Dismiss" }).click({ timeout: 1_500 }).catch(() => {});
  await page.getByRole("button", { name: "Maybe later" }).click({ timeout: 1_500 }).catch(() => {});
  await expect(page.locator("body")).toContainText("Practice scales", { timeout: 20_000 });
}

const tab = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first();

const VERDICTS: [string, string][] = [
  ["Learn piano", "Too early to say"],
  ["Read more", "On pace"],
  ["Write a book", "Behind"],
  ["Run a 10K", "Off track"],
];

test("a plan gets the same verdict everywhere it is shown", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium", "the phone lists only plans with milestones");
  await page.clock.setFixedTime(new Date(NOW));
  await open(page);

  await tab(page, "Overview").click();
  const overview = page.getByTestId("overview-goal-pace");
  for (const [title, verdict] of VERDICTS) {
    await expect(overview.getByRole("button").filter({ hasText: title }), `${title} on the Overview`).toContainText(verdict);
  }

  await tab(page, "Plans").click();
  for (const [title, verdict] of VERDICTS) {
    await expect(page.getByRole("button").filter({ has: page.getByRole("heading", { name: title }) }), `${title}'s card`).toContainText(verdict);
  }
  await expect(page.locator("body")).toContainText("2 need focus");

  await page.getByRole("button", { name: "Goals", exact: true }).first().click();
  const goal = page.getByRole("button").filter({ hasText: "Publish a novel" });
  await expect(goal, "the goal of the plan that is behind").toContainText("Behind");
  await goal.click();
  await expect(page.getByText("6 of 12 done in the last 2 weeks.", { exact: false }).last(), "why, in the goal").toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).first().click();

  await page.getByRole("heading", { name: "Run a 10K" }).click();
  await expect(page.getByText("Plan progress").locator("..")).toContainText("Off track");
});
