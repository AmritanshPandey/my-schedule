/**
 * Subtasks are typed as one line and read by the task's category: "Squat 3x10
 * 60kg" in Gym, "Milk 2 $4" in Shopping. Each is one line until it's opened.
 */
import { expect, test, type Page } from "@playwright/test";

// A missing control fails in seconds, not at the 30s test limit.
test.use({ actionTimeout: 8_000 });

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
const TASKS = ["Leg day", "Groceries", "Revision", "Loose ends"] as const;

function seed() {
  const activities = Object.fromEntries(DAYS.map((d) => [d, [] as unknown[]]));
  activities.tuesday = [
    { id: "t1", title: "Leg day", planId: "p", categoryId: "gym", startTime: "07:00 AM", endTime: "08:00 AM", subtasks: [{ id: "a", task: "Lunge" }, { id: "b", task: "Row", targets: { sets: 3, reps: 8 } }] },
    { id: "t2", title: "Groceries", planId: "p", categoryId: "shop", startTime: "08:00 AM", endTime: "09:00 AM", subtasks: [{ id: "c", task: "Salt" }] },
    { id: "t3", title: "Revision", planId: "p", categoryId: "study", startTime: "09:00 AM", endTime: "10:00 AM", subtasks: [{ id: "d", task: "Bench", targets: { weight: 60, weightUnit: "kg" } }] },
    { id: "t4", title: "Loose ends", planId: "p", startTime: "10:00 AM", endTime: "11:00 AM", subtasks: [{ id: "e", task: "Post letter" }] },
  ];
  return {
    plans: [{ id: "p", title: "Sample plan", category: "learning", emoji: "book", color: "emerald", items: [], metaFields: [], summary: [], goals: [] }],
    categories: [
      { id: "gym", title: "Gym", icon: "barbell", color: "emerald" },
      { id: "shop", title: "Shopping", icon: "coin", color: "blue" },
      { id: "study", title: "Study", icon: "book", color: "violet" },
    ],
    activities, progressTrackers: [], metricEntries: [], milestones: [], rituals: [], strategies: [], ritualCompletions: [], notes: [],
    preferences: { dayStartTime: "05:00", lastRolloverISO: "2026-11-24" },
  };
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 700;

async function openSubtasks(page: Page, title: (typeof TASKS)[number]) {
  await page.clock.setFixedTime(new Date("2026-11-24T06:00:00"));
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
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Maybe later" }).click({ timeout: 1_500 }).catch(() => {});
  await expect(page.locator("body")).toContainText("Leg day", { timeout: 20_000 });
  if (isPhone(page)) {
    await page.getByRole("button", { name: "Today", exact: true }).first().click();
    await page.getByText(title, { exact: true }).last().click();
  } else {
    await page.getByRole("button", { name: "Overview", exact: true }).first().click();
    const chips = page.getByTestId("overview-dashboard").getByRole("button", { name: /^Open (steps|task details)/ });
    await chips.nth(TASKS.indexOf(title)).click();
  }
  await page.getByRole("button", { name: "Edit task" }).click();
  await subtasksRow(page).click();
}

const subtasksRow = (page: Page) => page.getByRole("button", { name: /^(Steps|Exercises|Checklist|Items|Ingredients)/ });
const line = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true }).click();

test("typed lines become items", async ({ page }) => {
  await openSubtasks(page, "Leg day");
  await expect(page.getByRole("heading", { name: "Exercises" })).toBeVisible();
  const box = page.getByLabel("Add exercise", { exact: true });
  await expect(box).toHaveAttribute("placeholder", "Squat 3x10 60kg");
  await box.fill("Squat 3x10 60kg");
  await expect(page.getByTestId("subtask-preview")).toHaveText("Squat · 3 × 10 · 60 kg");
  await box.press("Enter");
  await expect(line(page, "Edit Squat, 3 × 10 · 60 kg")).toBeVisible();
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
  // A plain name is still just a name, and shows no preview.
  await box.fill("Stretch");
  await expect(page.getByTestId("subtask-preview")).toBeEmpty();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(line(page, "Edit Stretch")).toBeVisible();
  await expect(box).toBeFocused();
});

test("save keeps text not yet added", async ({ page }) => {
  await openSubtasks(page, "Leg day");
  await page.getByLabel("Add exercise", { exact: true }).fill("Bench 3x8");
  await save(page);
  await subtasksRow(page).click();
  await expect(line(page, "Edit Bench, 3 × 8")).toBeVisible();
});

test("one item is open at a time", async ({ page }) => {
  await openSubtasks(page, "Leg day");
  await expect(page.getByLabel("Exercise name")).toHaveCount(0);
  await line(page, "Edit Lunge").click();
  await page.getByLabel("Sets", { exact: true }).fill("4");
  await line(page, "Edit Row, 3 × 8").click();
  await expect(page.getByLabel("Exercise name")).toHaveCount(1);
  await expect(page.getByLabel("Exercise name")).toHaveValue("Row");
  await expect(line(page, "Edit Lunge, 4 sets")).toBeVisible();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByLabel("Exercise name")).toHaveCount(0);
  await expect(line(page, "Edit Row, 3 × 8")).toBeFocused();
});

test("return while composing doesn't add", async ({ page }) => {
  await openSubtasks(page, "Leg day");
  const box = page.getByLabel("Add exercise", { exact: true });
  await box.fill("すくわっと");
  await box.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(box).toHaveValue("すくわっと");
  // Safari ends the composition first, then sends its Return with keyCode 229.
  await box.dispatchEvent("keydown", { key: "Enter", keyCode: 229 });
  await expect(box).toHaveValue("すくわっと");
  await box.dispatchEvent("keydown", { key: "Enter" });
  await expect(line(page, "Edit すくわっと")).toBeVisible();
});

test("pasted lines are read", async ({ page }) => {
  await openSubtasks(page, "Groceries");
  await page.getByRole("button", { name: "Paste a list" }).click();
  await page.getByLabel("Paste items, one per line").fill("- Milk 2 $4\nBread\n2 cups flour");
  await page.getByRole("button", { name: "Add 3 items" }).click();
  await expect(line(page, "Edit Milk, 2 · 4")).toBeVisible();
  await expect(line(page, "Edit Bread")).toBeVisible();
  await expect(line(page, "Edit flour, 2 cups")).toBeVisible();
});

test("values the category doesn't show are still there", async ({ page }) => {
  await openSubtasks(page, "Revision");
  await line(page, "Edit Bench, 60 kg").click();
  await expect(page.getByLabel("Weight", { exact: true })).toHaveValue("60");
});

test("without a category they are steps", async ({ page }) => {
  await openSubtasks(page, "Loose ends");
  await expect(page.getByRole("heading", { name: "Steps" })).toBeVisible();
  await page.getByLabel("Add step", { exact: true }).fill("Call the bank 10min");
  await page.keyboard.press("Enter");
  await expect(line(page, "Edit Call the bank, 10m")).toBeVisible();
});

/** The category's stored subtask fields; null when it uses the defaults. */
const storedFields = (page: Page, id: string) =>
  page.evaluate((categoryId) => new Promise<string[] | null>((resolve, reject) => {
    const request = indexedDB.open("daily-planner");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const get = db.transaction("schedule").objectStore("schedule").get("guest:data");
      get.onsuccess = () => {
        db.close();
        const category = get.result.categories.find((c: { id: string }) => c.id === categoryId);
        resolve("subtaskFields" in category ? category.subtaskFields : null);
      };
      get.onerror = () => reject(get.error);
    };
  }), id);

async function addDetail(page: Page) {
  await page.getByRole("button", { name: "Add field" }).click();
  await page.getByRole("group", { name: "Add a field" }).getByRole("button", { name: "Detail", exact: true }).click();
}

test("a field added once can be shown for the whole category", async ({ page }) => {
  await openSubtasks(page, "Leg day");
  await line(page, "Edit Lunge").click();
  await expect(page.getByRole("button", { name: /^Show for all/ })).toHaveCount(0);
  await addDetail(page);
  await page.getByRole("button", { name: "Show for all Gym exercises" }).click();
  await expect(page.getByText("Shown for all Gym exercises")).toBeVisible();
  await line(page, "Edit Row, 3 × 8").click();
  await expect(page.getByLabel("Exercise detail")).toBeVisible();
  // It is a change to the category, so leaving without Save keeps it.
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect.poll(() => storedFields(page, "gym")).toEqual(["time", "setsReps", "weight", "rest", "progression", "detail"]);
  expect(await storedFields(page, "study")).toBeNull();
});

test("undo puts the category back exactly", async ({ page }) => {
  await openSubtasks(page, "Leg day");
  await line(page, "Edit Lunge").click();
  await addDetail(page);
  await page.getByRole("button", { name: "Show for all Gym exercises" }).click();
  await expect.poll(() => storedFields(page, "gym")).toContain("detail");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => storedFields(page, "gym")).toBeNull();
  // The one exercise keeps the field it was given.
  await expect(page.getByLabel("Exercise detail")).toBeVisible();
});

test("nothing to show for all without a category", async ({ page }) => {
  await openSubtasks(page, "Loose ends");
  await line(page, "Edit Post letter").click();
  await addDetail(page);
  await expect(page.getByLabel("Step detail")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Show for all/ })).toHaveCount(0);
});

test("save keeps a pasted list not yet added", async ({ page }) => {
  await openSubtasks(page, "Groceries");
  await page.getByRole("button", { name: "Paste a list" }).click();
  await page.getByLabel("Paste items, one per line").fill("Milk 2 $4\nBread");
  await save(page);
  await subtasksRow(page).click();
  await expect(line(page, "Edit Milk, 2 · 4")).toBeVisible();
  await expect(line(page, "Edit Bread")).toBeVisible();
});

test("a time that can't be read leaves the saved one alone", async ({ page }) => {
  await openSubtasks(page, "Leg day");
  await page.getByLabel("Add exercise", { exact: true }).fill("Plank 20min");
  await page.keyboard.press("Enter");
  await line(page, "Edit Plank, 20m").click();
  const time = page.getByLabel("Exercise time (minutes or hours)");
  await time.fill("abc");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await line(page, "Edit Plank, 20m").click();
  await expect(time).toHaveValue("20m");
  await time.fill("");
  await expect(line(page, "Edit Plank")).toBeVisible();
});
