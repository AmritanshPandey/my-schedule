import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
type DayKey = typeof DAYS[number];

function makeTask(day: DayKey, index: number, title: string, startTime: string, endTime: string, planId: string) {
  return {
    id: `${day}-${index}`,
    title,
    description: `${title} seeded by Playwright`,
    startTime,
    endTime,
    icon: planId === "cardio" ? "run" : planId === "study" ? "book" : "star",
    color: planId === "cardio" ? "orange" : planId === "study" ? "emerald" : "pink",
    planId,
    taskType: planId === "routine" ? "session" : "task",
    completed: false,
    completedSubtaskIds: [],
    subtasks: planId === "routine"
      ? [
          { id: `${day}-routine-a`, task: "Stretch" },
          { id: `${day}-routine-b`, task: "Journal" },
        ]
      : undefined,
  };
}

function seedSchedule() {
  const activities = Object.fromEntries(
    DAYS.map((day) => [
      day,
      [
        makeTask(day, 1, "Morning Run", "06:00 AM", "06:45 AM", "cardio"),
        makeTask(day, 2, "Morning Routine", "07:00 AM", "07:30 AM", "routine"),
        makeTask(day, 3, "GMAT", "07:30 AM", "11:00 AM", "study"),
      ],
    ]),
  );
  const createdAt = "2026-06-01T09:00:00.000Z";
  const makeMilestone = (id: string, planId: string, title: string, status: "active" | "completed", sortOrder: number) => ({
    id,
    planId,
    title,
    startDate: "2026-06-01",
    plannedDurationDays: 14,
    plannedEndDate: "2026-06-15",
    actualCompletedDate: status === "completed" ? "2026-06-14" : undefined,
    status,
    linkedActivities: [`monday-${sortOrder + 1}`],
    linkedTrackers: [],
    createdAt,
    updatedAt: createdAt,
    sortOrder,
  });

  return {
    plans: [
      {
        id: "cardio",
        title: "Cardio",
        description: "Running and conditioning",
        category: "fitness",
        emoji: "run",
        color: "orange",
        items: [{ id: "cardio-warmup", task: "Warm up" }, { id: "cardio-run", task: "Run" }],
        metaFields: [],
        summary: [],
        goals: [],
      },
      {
        id: "routine",
        title: "Routine",
        description: "Morning routine",
        category: "routine",
        emoji: "star",
        color: "pink",
        items: [],
        metaFields: [],
        summary: [],
        goals: [],
      },
      {
        id: "study",
        title: "Study",
        description: "Study blocks",
        category: "learning",
        emoji: "book",
        color: "emerald",
        items: [{ id: "study-review", task: "Review" }, { id: "study-practice", task: "Practice" }],
        metaFields: [],
        summary: [],
        goals: [],
      },
    ],
    activities,
    progressTrackers: [
      {
        id: "run-distance",
        planId: "cardio",
        title: "Run Distance",
        type: "number",
        unit: "km",
        goalDirection: "increase_good",
        goalValue: 10,
      },
      {
        id: "study-hours",
        planId: "study",
        title: "Study Hours",
        type: "number",
        unit: "h",
        goalDirection: "increase_good",
        goalValue: 4,
      },
    ],
    metricEntries: [
      { id: "run-distance-prev", planId: "cardio", trackerId: "run-distance", value: 4, date: "2026-06-25" },
      { id: "run-distance-now", planId: "cardio", trackerId: "run-distance", value: 6, date: "2026-06-26" },
      { id: "study-hours-prev", planId: "study", trackerId: "study-hours", value: 2, date: "2026-06-25" },
      { id: "study-hours-now", planId: "study", trackerId: "study-hours", value: 3, date: "2026-06-26" },
    ],
    milestones: [
      makeMilestone("cardio-base", "cardio", "Build aerobic base", "completed", 0),
      makeMilestone("cardio-10k", "cardio", "Comfortable 10K", "active", 1),
      makeMilestone("study-foundation", "study", "Foundation review", "completed", 2),
      makeMilestone("study-practice", "study", "Practice set rhythm", "active", 3),
    ],
    rituals: [
      {
        id: "ritual-water",
        title: "Hydrate",
        time: "08:00",
        duration: 5,
        repeatDays: [...DAYS],
        color: "sky",
      },
    ],
    strategies: [],
    ritualCompletions: [],
    notes: [
      {
        id: "note-seed",
        title: "Skin and Dental Care",
        body: "- [ ] Sunscreen\n- [ ] Floss",
        createdAt: "2026-06-26T09:00:00.000Z",
        updatedAt: "2026-06-26T09:00:00.000Z",
        tags: ["Skin", "Dental"],
      },
    ],
    preferences: { dayStartTime: "05:00" },
  };
}

async function writeGuestSchedule(page: Page) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async (schedule) => {
    // First-run overlays aren't what these specs exercise, and both swallow
    // clicks: the AI notice mounts a full-screen backdrop, and a running coach
    // tour covers the page with a "Skip tour" button. Mark them seen, as for a
    // returning user (same flags two-tabs.spec.ts sets).
    localStorage.setItem("planr_ai_default_notice_v2", "true");
    for (const id of ["today", "plans", "routine", "tracking"]) localStorage.setItem(`planr-tour-${id}`, "1");
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("daily-planner", 10);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("schedule")) db.createObjectStore("schedule");
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("schedule", "readwrite");
        tx.objectStore("schedule").put(schedule, "guest:data");
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      };
    });
  }, seedSchedule());
}

async function dismissInstallPrompt(page: Page) {
  await page.getByRole("button", { name: "Dismiss" }).click({ timeout: 2_000 }).catch(() => {});
  await page.getByRole("button", { name: "Maybe later" }).click({ timeout: 2_000 }).catch(() => {});
}

async function openSeededApp(page: Page, path = "/", readyText = "Morning Run") {
  await writeGuestSchedule(page);
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await dismissInstallPrompt(page);
  await expect(page.locator("body")).toContainText(readyText, { timeout: 20_000 });
}

function collectRuntimeErrors(page: Page, testInfo: TestInfo) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (text.includes("Failed to load resource: net::ERR_CONNECTION_REFUSED")) return;
    errors.push(`console.error: ${text}`);
  });
  return async () => {
    if (errors.length > 0) {
      await testInfo.attach("runtime-errors", {
        body: errors.join("\n"),
        contentType: "text/plain",
      });
    }
    expect(errors).toEqual([]);
  };
}

async function expectNoDocumentOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    bodyTextLength: document.body.innerText.trim().length,
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(metrics.bodyTextLength).toBeGreaterThan(20);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 2);
}

async function expectVisibleControlsInsideViewport(page: Page, scope?: Locator) {
  const root = scope ?? page.locator("body");
  const offenders = await root.evaluate((container) => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    return Array.from(container.querySelectorAll("button, [role='button'], input, textarea, select"))
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        const style = window.getComputedStyle(element);
        if (style.visibility === "hidden" || style.display === "none") return false;
        if (rect.width <= 0 || rect.height <= 0) return false;
        if (rect.bottom <= 0 || rect.top >= viewportHeight) return false;
        // A chip row that scrolls sideways (DESIGN.md "One line per row of
        // choices") clips its chips on purpose; they are a swipe away.
        for (let parent = element.parentElement; parent; parent = parent.parentElement) {
          const overflowX = window.getComputedStyle(parent).overflowX;
          if ((overflowX === "auto" || overflowX === "scroll") && parent.scrollWidth > parent.clientWidth + 1) return false;
        }
        return rect.left < -1 || rect.right > viewportWidth + 1;
      })
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          text: (element.textContent ?? "").trim().slice(0, 80),
          aria: element.getAttribute("aria-label"),
          left: Math.round(rect.left),
          right: Math.round(rect.right),
        };
      });
  });
  expect(offenders).toEqual([]);
}

async function expectNoBannedVisualEffects(page: Page) {
  const offenders = await page.evaluate(() => {
    const bannedClass = /(^|\s)(shadow-|bg-gradient|backdrop-blur)/;
    const bannedStyle = /(box-shadow|linear-gradient|conic-gradient|backdrop-filter)/i;
    return Array.from(document.body.querySelectorAll<HTMLElement>("*"))
      .filter((element) => {
        // Purposeful glass/elevation on floating chrome (nav bars, sticky
        // headers, modal panels) is a sanctioned exception, marked with
        // data-glass; a live readout's glow (the filling bar, the now line) is
        // marked data-signal. The guard still catches decorative glass/shadow
        // slop everywhere else.
        if (element.closest("[data-glass], [data-signal]")) return false;
        // The phone's streak badge is the one designed gradient (rose to amber).
        if (element.matches("[data-testid='overview-streak']")) return false;
        const className = element.getAttribute("class") ?? "";
        const style = element.getAttribute("style") ?? "";
        return bannedClass.test(className) || bannedStyle.test(style);
      })
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: (element.textContent ?? "").trim().slice(0, 80),
        className: element.getAttribute("class") ?? "",
        style: element.getAttribute("style") ?? "",
      }));
  });
  expect(offenders).toEqual([]);
}

async function exerciseTaskSheetInputs(page: Page, isMobile: boolean) {
  if (isMobile) {
    // The iPhone tab bar only navigates; Today's header adds a task.
    await expect(page.getByRole("button", { name: "Create" })).toHaveCount(0);
    await page.getByRole("button", { name: "Add task" }).first().click();
  } else {
    await page.getByText("New task").first().click();
  }

  // A name and when it happens; the rest is behind More options, each a sub-page.
  const sheet = page.getByRole("dialog").last();
  const title = sheet.getByRole("textbox", { name: "Task name" });
  await expect(title).toBeVisible();
  await title.fill("Playwright text input check");

  await expect(sheet.getByRole("button", { name: /^(Goal|Category|Steps|Note)/ })).toHaveCount(0);
  await sheet.getByRole("button", { name: "More options" }).click();
  await sheet.getByRole("button", { name: /^Note, reminder/ }).click();
  const note = sheet.getByLabel("Task note");
  await note.fill("Line one");
  await note.press("Enter");
  await note.type("Line two");
  await expect(note).toHaveValue("Line one\nLine two");
  await sheet.getByRole("button", { name: "Save", exact: true }).click();

  // The full schedule page: Once / Repeat / Range / Custom is a SegmentedControl radiogroup.
  await sheet.getByRole("combobox", { name: "Repeats" }).selectOption("custom");
  await sheet.getByRole("radio", { name: "Once" }).click();
  await pickDate(page, "Date", 26);
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sheet.getByRole("group", { name: "When" })).toContainText("26");
  // More options was open before the schedule page, and still is.
  await expect(sheet.getByRole("button", { name: "Fewer options" })).toBeVisible();

  await sheet.getByRole("button", { name: /^(Steps|Exercises|Checklist|Items|Ingredients)/ }).click();
  const addLine = sheet.getByRole("textbox", { name: /^Add (step|exercise|item|ingredient)$/ });
  // Labels use the category's word: "Exercise name", "Step name".
  const noun = (await addLine.getAttribute("aria-label"))!.replace("Add ", "");
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  await addLine.fill("Prepare input states");
  await addLine.press("Enter");
  await sheet.getByRole("button", { name: "Edit Prepare input states" }).click();
  await page.getByLabel(`${Noun} time (minutes or hours)`).fill("10m");
  // A step's row shows only its category's fields; the rest come from "+ Add field".
  const ensureField = async (name: string, label: string) => {
    if ((await page.getByLabel(label).count()) > 0) return;
    await sheet.getByRole("button", { name: "Add field" }).first().click();
    await sheet.getByRole("group", { name: "Add a field" }).first().getByRole("button", { name, exact: true }).click();
  };
  await ensureField("Detail", `${Noun} detail`);
  await page.getByLabel(`${Noun} detail`).first().fill("3x10");
  await ensureField("Info", `${Noun} info`);
  await page.getByLabel(`${Noun} info`).first().fill("No overflow on mobile");
  await ensureField("Deadline", `${Noun} deadline date`);
  await pickDate(page, `${Noun} deadline date`, 27);

  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page, isMobile ? undefined : page.getByRole("dialog").last());
  await expectNoBannedVisualEffects(page);

  // Save the page to go back to the main page, then close the sheet.
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  if (!isMobile) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
  } else {
    await page.getByRole("button", { name: "Close" }).click();
    await expect(title).toBeHidden();
  }
}

/**
 * ui/DateInput is a native `<input type="date">` on touch and a button that
 * opens a calendar with a mouse; pick the given day of the shown month either way.
 */
async function pickDate(page: Page, label: string, day: number) {
  const field = page.getByLabel(label).first();
  if ((await field.evaluate((el) => el.tagName)) === "INPUT") {
    const now = new Date();
    const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    await field.fill(iso);
    await expect(field).toHaveValue(iso);
    return;
  }
  await field.click();
  const calendar = page.getByRole("dialog", { name: /^Choose / }).last();
  await calendar.getByRole("button", { name: new RegExp(`\\b${day}\\b`) }).first().click();
  await expect(page.getByRole("button", { name: new RegExp(`^${label}, `) }).first()).toBeVisible();
}

/** The phone's Overview: what's next first, then what slipped, the day and the week. */
async function expectMobileOverview(page: Page) {
  const dashboard = page.getByTestId("overview-dashboard");
  await expect(dashboard).toBeVisible();
  const next = dashboard.getByRole("heading", { name: "Morning Run" });
  const week = page.getByTestId("overview-week");
  await expect(next).toBeVisible();
  await expect(page.getByTestId("overview-check-ins")).toContainText("Run Distance");
  await expect(page.getByTestId("overview-your-day")).toBeVisible();
  await expect(week).toContainText("This week");
  // The strategy cards stay on desktop.
  for (const id of ["overview-day-breakdown", "overview-routine-card", "overview-progress-card"]) {
    await expect(page.getByTestId(id)).toHaveCount(0);
  }
  const nextBox = await next.boundingBox();
  const weekBox = await week.boundingBox();
  expect(nextBox).not.toBeNull();
  expect(weekBox).not.toBeNull();
  expect(nextBox!.y).toBeLessThan(weekBox!.y);

  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);
}

async function expectOverviewDashboard(page: Page) {
  const dashboard = page.getByTestId("overview-dashboard");
  await expect(dashboard).toBeVisible();

  // Execution first (lib/overview.ts): today's tasks,
  // routines and trackers, then the goals and the week.
  await expect(page.getByTestId("overview-today-plan")).toContainText("Morning Run");
  await expect(page.getByTestId("overview-today-routine")).toBeVisible();
  await expect(page.getByTestId("overview-tracking-card")).toContainText("Run Distance");
  await expect(page.getByTestId("overview-week-status")).toContainText("Weekly progress");

  await expect(page.getByTestId("overview-day-breakdown")).toBeVisible();
  await expect(page.getByTestId("overview-progress-card")).toContainText("Task completion trend");
  await expect(page.getByTestId("overview-goal-pace")).toContainText("Cardio");
  await expect(page.getByTestId("overview-routine-card")).toContainText("Hydrate");

  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);
}

async function exerciseDesktopHighImpactRoutes(page: Page) {
  await page.getByRole("button", { name: "Goals" }).click();
  await expect(page.getByRole("heading", { name: "Goals", exact: true })).toBeVisible();
  await expectNoBannedVisualEffects(page);
  await page.getByRole("button", { name: /Cardio/ }).first().click();
  await expect(page.getByText("Planned Tasks").first()).toBeVisible();
  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);

  // Desktop plan detail exposes an Edit affordance that opens the edit sheet.
  await page.getByRole("button", { name: "Edit plan" }).click();
  const editSheet = page.getByRole("dialog").last();
  await expect(editSheet.getByText("Plan Details")).toBeVisible();
  await expect(editSheet.getByRole("button", { name: "Save changes" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editSheet.getByText("Plan Details")).toBeHidden();

  await page.getByRole("button", { name: "Routine" }).click();
  await expect(page.getByText("Routine").first()).toBeVisible();
  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);

  await page.getByRole("button", { name: "Notes" }).click();
  await expect(page.getByText("Skin and Dental Care").first()).toBeVisible();
  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Settings").first()).toBeVisible();
  await expect(page.getByText("Appearance").first()).toBeVisible();
  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);
}

async function exerciseMobileHighImpactRoutes(page: Page) {
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Goals" }).click();
  await expect(page.getByText("Goals").first()).toBeVisible();
  await expectNoBannedVisualEffects(page);
  await page.getByRole("button", { name: /Cardio/ }).first().click();
  await expect(page.getByText("Planned Tasks").first()).toBeVisible();
  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);

  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await nav.getByRole("button", { name: "Overview" }).click();
  await expectMobileOverview(page);

  // Everything but the three daily tabs is in the header's menu.
  const openFromMenu = async (name: string) => {
    await nav.getByRole("button", { name: "Overview" }).click();
    await page.getByRole("button", { name: "Menu", exact: true }).click();
    const menu = page.getByRole("menu", { name: "More" });
    await expect(menu).toBeVisible();
    await expectVisibleControlsInsideViewport(page, menu);
    await menu.getByRole("menuitem", { name, exact: true }).click();
    await expect(page.getByRole("menu", { name: "More" })).toHaveCount(0);
  };
  for (const [name, text] of [["Routine", "Hydrate"], ["Notes", "Skin and Dental Care"], ["Settings", "Appearance"]]) {
    await openFromMenu(name);
    await expect(page.getByText(text).first()).toBeVisible();
    await expectNoDocumentOverflow(page);
    await expectVisibleControlsInsideViewport(page);
    await expectNoBannedVisualEffects(page);
    // Notes takes the whole screen, tab bar included.
    if (name === "Notes") await page.getByRole("button", { name: "Back" }).click();
  }
}

async function expectDesktopSchedule(page: Page) {
  await openSeededApp(page);
  await expect(page.getByText("Morning Run").first()).toBeVisible();
  await expect(page.getByText("GMAT").first()).toBeVisible();
  await expect(page.getByText("New task").first()).toBeVisible();

  await exerciseTaskSheetInputs(page, false);
  await exerciseDesktopHighImpactRoutes(page);

  await page.getByText("Overview", { exact: true }).first().click();
  await expect(page.getByText("Overview").first()).toBeVisible();
  await expect(page.locator("body")).toContainText("Goals");
  await expectOverviewDashboard(page);

  await expectNoDocumentOverflow(page);
  await expectNoBannedVisualEffects(page);
}

async function expectMobileSchedule(page: Page) {
  await openSeededApp(page, "/?mobileShell=1");
  await expectMobileOverview(page);

  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Today" }).click();
  await expect(page.getByText("Today").first()).toBeVisible();
  await expect(page.getByText("Morning Routine").first()).toBeVisible();

  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);
  await exerciseTaskSheetInputs(page, true);
  await exerciseMobileHighImpactRoutes(page);
}

test("renders seeded schedule in the configured viewport", async ({ page }, testInfo) => {
  const assertNoRuntimeErrors = collectRuntimeErrors(page, testInfo);

  if (testInfo.project.name === "mobile-chromium") {
    await expectMobileSchedule(page);
  } else {
    await expectDesktopSchedule(page);
  }
  await assertNoRuntimeErrors();
});

test("Today's plan marks a task done from Overview", async ({ page }, testInfo) => {
  const assertNoRuntimeErrors = collectRuntimeErrors(page, testInfo);

  await openSeededApp(page);

  if (testInfo.project.name === "mobile-chromium") {
    // The phone shows one task at a time: ticking it moves on to the next.
    const overview = page.getByTestId("overview-dashboard");
    const progress = overview.getByRole("progressbar", { name: "Today's progress" });
    await expect(overview.getByRole("heading", { name: "Morning Run" })).toBeVisible();
    await expect(progress).toHaveAttribute("aria-valuenow", "0");
    await overview.getByRole("button", { name: "Mark done", exact: true }).click();
    await expect(progress).not.toHaveAttribute("aria-valuenow", "0");
    await expect(overview.getByRole("heading", { name: "Morning Run" })).toHaveCount(0);
    await expectNoBannedVisualEffects(page);
    await assertNoRuntimeErrors();
    return;
  }
  await page.getByText("Overview", { exact: true }).first().click();

  const plan = page.getByTestId("overview-today-plan");
  await expect(plan).toContainText("Morning Run");
  const pctBefore = await plan.getByText(/^\d+%$/).first().textContent();
  // Checking a row is the one-tap "mark done".
  await plan.getByRole("button", { name: "Not completed, Mark done" }).first().click();

  await expect(plan.getByRole("button", { name: "Completed, Mark not done" }).first()).toBeVisible();
  await expect(plan.getByText(/^\d+%$/).first()).not.toHaveText(pctBefore ?? "");
  await expect(page.getByTestId("overview-week-status")).toBeVisible();

  await expectNoBannedVisualEffects(page);
  await assertNoRuntimeErrors();
});

test("a plan can be paused and resumed from its page", async ({ page }, testInfo) => {
  const assertNoRuntimeErrors = collectRuntimeErrors(page, testInfo);
  const isMobile = testInfo.project.name === "mobile-chromium";

  await openSeededApp(page, isMobile ? "/?mobileShell=1" : "/");
  const nav = isMobile ? page.getByRole("navigation", { name: "Main navigation" }) : page;
  await nav.getByRole("button", { name: "Goals" }).first().click();
  await page.getByRole("button", { name: /Cardio/ }).first().click();

  const held = page.getByText("Its tasks aren't expected while it's paused");
  const pause = page.getByRole("button", { name: "Pause plan" });
  const resume = page.getByRole("button", { name: "Resume plan" });
  await expect(pause).toHaveCount(1);
  await expect(held).toBeHidden();
  if (isMobile) {
    const box = await pause.boundingBox();
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
  }

  await pause.click();
  await expect(held).toBeVisible();
  await expect(pause).toHaveCount(0);
  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);

  await resume.click();
  await expect(held).toBeHidden();
  await expect(pause).toBeVisible();
  await assertNoRuntimeErrors();
});

test("exports a restorable JSON backup from Settings", async ({ page }, testInfo) => {
  const assertNoRuntimeErrors = collectRuntimeErrors(page, testInfo);
  test.skip(testInfo.project.name === "mobile-chromium", "Backup export covered on desktop nav");

  await openSeededApp(page);
  await page.getByRole("button", { name: "Settings" }).click();

  // New Data-section affordances render and read consistently.
  await expect(page.getByText("Export backup").first()).toBeVisible();
  await expect(page.getByText("Restore from backup").first()).toBeVisible();
  await expect(page.getByText("Reminders").first()).toBeVisible();
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);

  // Exporting produces a dated PlanR backup whose payload round-trips the schedule.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^planr-backup-\d{4}-\d{2}-\d{2}\.json$/);

  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  expect(parsed.app).toBe("PlanR");
  expect(parsed.format).toBeGreaterThanOrEqual(1);
  expect(parsed.schedule?.plans?.map((p: { id: string }) => p.id)).toContain("cardio");

  await assertNoRuntimeErrors();
});

test("asks a fresh user one question", async ({ page }, testInfo) => {
  const assertNoRuntimeErrors = collectRuntimeErrors(page, testInfo);

  // No seeded data + no dismissal flag → the first-plan question should lead.
  const path = testInfo.project.name === "mobile-chromium" ? "/?mobileShell=1" : "/";
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await dismissInstallPrompt(page);

  await expect(page.locator("body")).toContainText("What do you want to get done?", { timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Get fit" })).toBeVisible();
  await expectNoDocumentOverflow(page);
  await expectVisibleControlsInsideViewport(page);
  await expectNoBannedVisualEffects(page);

  await assertNoRuntimeErrors();
});
