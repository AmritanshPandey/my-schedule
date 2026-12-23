/**
 * Adding a task needs a name and, if you like, a time. Where it is kept is
 * worked out, and what it changes shows on the goal and on Today.
 */
import { expect, test, type Page } from "@playwright/test";

const STAMP = "2026-11-01T00:00:00.000Z";
const MON = "2026-11-30T09:00:00";
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const done = (id: string, dates: string[]) => dates.map((d) => ({ id: `${id}-${d}`, taskId: id, completedAt: `${d}T12:00:00.000Z`, completionType: "task" }));
const daily = { id: "walk", title: "Evening walk", planId: "", startTime: "06:00 PM", endTime: "06:30 PM", subtasks: [], createdAt: STAMP, updatedAt: STAMP, completionHistory: done("walk", ["2026-11-27", "2026-11-28", "2026-11-29"]) };
const gym = { ...daily, id: "gym", title: "Book gym class", planId: "a", startTime: "07:00 PM", endTime: "08:00 PM", completionHistory: [] };

function seed() {
  return {
    activities: Object.fromEntries(DAYS.map((d) => [d, d === "monday" ? [daily, gym] : [daily]])),
    goals: [{ id: "g1", title: "Get fit", status: "active", createdAt: STAMP, updatedAt: STAMP, schemaVersion: 1 }],
    plans: [{ id: "a", title: "Get fit", goalId: "g1", startDate: "2026-11-01", endDate: "2026-12-05", category: "fitness", emoji: "run", color: "emerald", items: [], metaFields: [], summary: [], status: "active", createdAt: STAMP, updatedAt: STAMP }],
    routines: [], rituals: [], ritualCompletions: {}, categories: [], tasks: [], sessions: [],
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
}

/** The saved schedule, as the app stored it. */
const stored = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<any>((resolve, reject) => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const request = indexedDB.open("daily-planner");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const get = request.result.transaction("schedule").objectStore("schedule").get("guest:data");
          get.onsuccess = () => { request.result.close(); resolve(get.result); };
        };
      }),
  );
const savedTask = async (page: Page, title: string) => {
  const s = await stored(page);
  const days = DAYS.filter((d) => s.activities[d].some((t: { title: string }) => t.title === title));
  return days.length ? { ...s.activities[days[0]].find((t: { title: string }) => t.title === title), days } : null;
};

const tab = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).first().click();
const sheet = (page: Page) => page.getByRole("dialog").last();
const name = (page: Page) => page.getByRole("textbox", { name: "Task name" });
const add = (page: Page) => sheet(page).getByRole("button", { name: "Add task", exact: true }).click();
async function newTask(page: Page) {
  await tab(page, "Today");
  await page.getByRole("button", { name: /^(Add|New) task$/ }).first().click();
  await expect(name(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(MON));
  await open(page, seed());
});

test("from Today, a name is enough", async ({ page }) => {
  await newTask(page);
  await expect(sheet(page).getByRole("button", { name: /^(Goal|Category|Steps|Note)/ })).toHaveCount(0);
  await name(page).fill("Buy groceries");
  await add(page);
  await expect(name(page)).toBeHidden();
  await expect.poll(() => savedTask(page, "Buy groceries")).toMatchObject({ allDay: true, planId: "", recurrence: { type: "once", dateISO: "2026-11-30" } });
  await expect(page.locator("body")).toContainText("Buy groceries");
});

test("typed days and a time fill in When, and stay out of the name", async ({ page }) => {
  await newTask(page);
  await name(page).fill("Stretch Tue Thu 7am");
  await expect(sheet(page).getByRole("button", { name: "Time, 7:00 – 7:30 AM" })).toBeVisible();
  await expect(sheet(page).getByRole("group", { name: "Starts" })).toContainText("Every Tue, Thu");
  await add(page);
  await expect.poll(() => savedTask(page, "Stretch")).toMatchObject({ startTime: "07:00 AM", endTime: "07:30 AM", days: ["tuesday", "thursday"] });
});

test("a sentence said out loud sets the days and the time", async ({ page }) => {
  await open(page, seed());
  await newTask(page);
  await name(page).pressSequentially("gym Monday, Wednesday, Friday at 7", { delay: 20 });
  await expect(sheet(page).getByText("7:00–7:30 AM · Mo We Fr")).toBeVisible();
  await add(page);
  await expect.poll(async () => (await savedTask(page, "gym"))?.days).toEqual(["monday", "wednesday", "friday"]);
  await page.getByRole("button", { name: "Next week" }).click();
  await page.getByRole("button", { name: /^Mon/ }).first().click();
  await expect(page.getByText("gym", { exact: true }).filter({ visible: true }).first()).toBeVisible();
});

test("a task added from a goal belongs to it, repeating or not", async ({ page }) => {
  await tab(page, "Goals");
  const plan = page.getByRole("button").filter({ has: page.getByRole("heading", { name: "Get fit", exact: true }) });
  await plan.first().click();
  await page.getByRole("button", { name: /Works toward this goal/ }).click();
  const work = page.getByRole("region", { name: "How you'll get there" });
  await work.getByRole("button", { name: "Add task" }).click();
  await expect(sheet(page).getByRole("button", { name: /^Goal/ })).toContainText("Get fit");
  await name(page).fill("Swim Mon Wed 7am");
  await add(page);
  await expect(name(page)).toBeHidden();
  await expect(work).toContainText("Swim");
  await expect.poll(() => savedTask(page, "Swim")).not.toBeNull();
  const s = await stored(page);
  const swim = await savedTask(page, "Swim");
  const owner = swim.routineId ? s.routines.find((r: { id: string }) => r.id === swim.routineId) : s.plans.find((p: { id: string }) => p.id === swim.planId);
  expect(owner.goalId).toBe("g1");
});

test("a day after the goal ends asks to move the end first", async ({ page }) => {
  await newTask(page);
  await name(page).fill("Fitness test");
  await sheet(page).getByRole("button", { name: "More options" }).click();
  await sheet(page).getByRole("button", { name: /^Goal/ }).click();
  await sheet(page).getByRole("button", { name: "Get fit" }).click();
  const field = sheet(page).getByLabel("Pick a day");
  if ((await field.first().evaluate((el) => el.tagName)) === "INPUT") await field.first().fill("2026-12-10");
  else {
    await field.first().click();
    await page.getByRole("button", { name: "Next month" }).click();
    await page.locator('[data-iso="2026-12-10"]').click();
  }
  await expect(sheet(page).getByRole("alert")).toContainText("This is after Get fit ends on Dec 5.");
  await expect(sheet(page).getByRole("button", { name: "Add task", exact: true })).toBeDisabled();
  await sheet(page).getByRole("button", { name: "Move the end to Dec 10" }).click();
  await add(page);
  await expect.poll(async () => (await stored(page)).plans[0].endDate).toBe("2026-12-10");
  expect((await savedTask(page, "Fitness test")).recurrence).toMatchObject({ dateISO: "2026-12-10" });
});

test("changing how a task repeats keeps what was done", async ({ page }) => {
  if (test.info().project.name.includes("mobile")) {
    await tab(page, "Today");
    await page.getByText("Evening walk", { exact: true }).last().click();
  } else {
    await tab(page, "Overview");
    await page.getByTestId("overview-dashboard").getByRole("button", { name: /^Open (steps|task details)/ }).first().click();
  }
  await page.getByRole("button", { name: "Edit task" }).first().click();
  const repeats = page.getByRole("combobox", { name: "Repeats" });
  // It has been going for a while: its start isn't offered.
  await expect(page.getByRole("button", { name: "Tomorrow", exact: true })).toHaveCount(0);
  await repeats.selectOption("weekdays");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await savedTask(page, "Evening walk")).days).toEqual(DAYS.slice(0, 5));
  const walk = await savedTask(page, "Evening walk");
  // Each day's copy keeps its own; together they are all still there.
  const s = await stored(page);
  const history = DAYS.flatMap((d) => s.activities[d].flatMap((t: { completionHistory?: { id: string }[] }) => (t.completionHistory ?? []).map((e) => e.id)));
  expect([...new Set(history)].sort()).toEqual(["walk-2026-11-27", "walk-2026-11-28", "walk-2026-11-29"]);
  expect(walk.activeFrom).toBeUndefined();
});

test("held time asks for no goal and is never ticked", async ({ page }) => {
  await newTask(page);
  await name(page).fill("Commute");
  await sheet(page).getByRole("button", { name: "More options" }).click();
  await sheet(page).getByRole("switch", { name: "Just hold this time" }).click();
  await expect(sheet(page).getByRole("button", { name: /^(Goal|Steps)/ })).toHaveCount(0);
  // With no time there is nothing to hold.
  await expect(sheet(page).getByRole("button", { name: "Add task", exact: true })).toBeDisabled();
  await expect(sheet(page)).toContainText("Set the time to hold.");
  await name(page).fill("Commute 8-9am");
  await add(page);
  await expect.poll(() => savedTask(page, "Commute")).toMatchObject({ taskType: "commitment", planId: "", startTime: "08:00 AM" });
});

test("a guess that ends too soon is dropped, not a reason to stop", async ({ page }) => {
  await newTask(page);
  await name(page).fill("Book dentist");
  await expect(sheet(page)).toContainText("Suggested from a similar task: Get fit.");
  const field = sheet(page).getByLabel("Pick a day").first();
  if ((await field.evaluate((el) => el.tagName)) === "INPUT") await field.fill("2026-12-20");
  else {
    await field.click();
    await page.getByRole("button", { name: "Next month" }).click();
    await page.locator('[data-iso="2026-12-20"]').click();
  }
  await expect(sheet(page)).not.toContainText("Get fit");
  await expect(sheet(page).getByRole("alert")).toHaveCount(0);
  await add(page);
  await expect.poll(() => savedTask(page, "Book dentist")).toMatchObject({ planId: "", recurrence: { dateISO: "2026-12-20" } });
});

test("Enter right after the last key saves the whole name and its day", async ({ page }) => {
  await newTask(page);
  // The last key and Enter land in one go, with no frame between them.
  await name(page).fill("Call the bank tomorro");
  await name(page).evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "Call the bank tomorrow");
    el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  await expect.poll(() => savedTask(page, "Call the bank")).toMatchObject({ recurrence: { type: "once", dateISO: "2026-12-01" } });
});

for (const how of ["Enter", "the button"]) {
  test(`a guess made for an earlier name is not saved by ${how}`, async ({ page }) => {
    await newTask(page);
    await name(page).fill("Book gym class");
    await expect(sheet(page)).toContainText("Same as your Book gym class task");
    // Renamed and saved before the sheet has looked at the new name.
    await name(page).evaluate((el: HTMLInputElement, how) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "Buy milk");
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
      if (how === "Enter") el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      else [...el.closest('[role="dialog"]')!.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Add task")!.click();
    }, how);
    await expect.poll(() => savedTask(page, "Buy milk")).toMatchObject({ planId: "", allDay: true });
  });
}

test("every choice in the When row is at least 44px to tap on a phone", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 1024, "desktop uses tighter chips");
  await newTask(page);
  for (const control of [sheet(page).getByLabel("Pick a day").first(), sheet(page).getByRole("combobox", { name: "Repeats" }), sheet(page).getByRole("button", { name: /^Time,/ })]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});
