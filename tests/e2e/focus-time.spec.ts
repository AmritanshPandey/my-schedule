/**
 * Focus counts: Start on Today's current task, the time saved and shown on the
 * task page, the question about a clock left running, and a task ticked done
 * while its session was in the background.
 */
import { expect, test, type Page } from "@playwright/test";
import type { Schedule } from "@planr/core/lib/scheduleTypes";
import { emptySchedule, open, openRow, tab } from "../ux-guide/helpers";

function day(): Schedule {
  const s = emptySchedule();
  const tasks = [
    { id: "write", title: "Write the report", days: ["sunday"], startTime: "9:00 AM", endTime: "10:00 AM", planId: "", subtasks: [{ id: "a", task: "Outline" }, { id: "b", task: "Draft" }] },
    { id: "later", title: "Tidy the desk", days: ["sunday"], startTime: "4:00 PM", endTime: "4:30 PM", planId: "" },
    { id: "rent", title: "Pay rent", days: ["sunday"], startTime: "", endTime: "", allDay: true, planId: "" },
  ];
  return { ...s, activities: { ...s.activities, sunday: tasks } as unknown as Schedule["activities"] };
}

const isDesktop = (project: string) => !project.startsWith("mobile");
const focus = (page: Page) => page.getByRole("dialog", { name: "Focus: Write the report" });
const finished = (page: Page) => page.getByRole("dialog", { name: "Finished: Write the report" });

/** The current task's page, on either layout. */
async function openTask(page: Page, desktop: boolean) {
  if (!desktop) {
    await tab(page, "Today").click();
    await openRow(page, "Write the report");
    return;
  }
  await page.getByRole("button", { name: "Overview" }).first().click();
  await page.getByRole("button", { name: /^Open subtasks/ }).first().click();
}

/** The session clock is wall time: move the page's clock on. */
async function pass(page: Page, minutes: number) {
  await page.evaluate((ms) => {
    const key = Object.keys(localStorage).find((k) => /focus/i.test(k) && /runningSince/.test(localStorage.getItem(k) ?? ""));
    if (!key) throw new Error("no running session");
    const s = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...s, startedAt: s.startedAt - ms, runningSince: s.runningSince - ms }));
  }, minutes * 60_000);
  await page.reload();
  await expect(focus(page)).toBeVisible();
}

/** Seconds saved for the task, read from the stored schedule; saving is debounced, so callers poll. */
const savedSeconds = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open("daily-planner");
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction("schedule").objectStore("schedule").get("guest:data");
          get.onsuccess = () => {
            db.close();
            const logs = (get.result?.focusLogs ?? []) as Array<{ taskId: string; seconds: number }>;
            resolve(logs.filter((l) => l.taskId === "write").reduce((sum, l) => sum + l.seconds, 0));
          };
        };
      }),
  );
const expectSaved = (page: Page, minutes: number) => expect.poll(async () => Math.floor((await savedSeconds(page)) / 60), { timeout: 10_000 }).toBe(minutes);

async function finishNow(page: Page) {
  await focus(page).getByRole("button", { name: "Leave focus" }).click();
  await page.getByRole("button", { name: /Finish now/ }).click();
  await expect(finished(page)).toBeVisible();
}

test("Start is on the current task only, and its time is saved", async ({ page }, info) => {
  const desktop = isDesktop(info.project.name);
  await open(page, day(), desktop ? { desktop: true } : {});
  if (desktop) {
    await openTask(page, true);
    await page.getByRole("button", { name: "Start", exact: true }).click();
  } else {
    await tab(page, "Today").click();
    await expect(page.getByRole("button", { name: "Start Tidy the desk" })).toHaveCount(0);
    await page.getByRole("button", { name: "Start Write the report", exact: true }).click();
  }
  await expect(focus(page)).toBeVisible();
  await pass(page, 52);
  await finishNow(page);
  await expect(finished(page)).toContainText("52m · Planned 1h");
  await finished(page).getByRole("button", { name: "Done" }).click();

  if (!desktop) {
    // The page was reloaded mid-session, so it is back on Overview.
    await tab(page, "Today").click();
    await expect(page.getByRole("button", { name: "Start Write the report", exact: true })).toBeVisible();
  }
  await expectSaved(page, 52);
  await page.reload();
  await openTask(page, desktop);
  await expect(page.getByText("Focused 52m")).toBeVisible();
});

test("a clock left running asks which time to save", async ({ page }, info) => {
  const desktop = isDesktop(info.project.name);
  await open(page, day(), desktop ? { desktop: true } : {});
  await openTask(page, desktop);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await pass(page, 250);
  await finishNow(page);
  await expect(finished(page)).toContainText("Save 4h 10m, or 1h?");
  await finished(page).getByRole("button", { name: "Save 4h 10m" }).click();
  await expect(finished(page).getByRole("group", { name: "Focus time to save" })).toHaveCount(0);
  await finished(page).getByRole("button", { name: "Done" }).click();
  await expectSaved(page, 250);
  await page.reload();
  await openTask(page, desktop);
  await expect(page.getByText("Focused 4h 10m")).toBeVisible();
});

test("ticking the task done mid-session keeps its time", async ({ page }, info) => {
  const desktop = isDesktop(info.project.name);
  await open(page, day(), desktop ? { desktop: true } : {});
  await openTask(page, desktop);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await pass(page, 20);
  await focus(page).getByRole("button", { name: "Leave focus" }).click();
  await page.getByRole("button", { name: /Keep it running|Leave, keep/ }).first().click();
  await openTask(page, desktop);
  await expect(page.getByRole("button", { name: /^Resume · 20:/ })).toBeVisible();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expectSaved(page, 20);
});

test("a plain any-time task keeps Done as its main button", async ({ page }, info) => {
  test.skip(isDesktop(info.project.name), "the any-time strip is the phone's");
  await open(page, day());
  await tab(page, "Today").click();
  await page.getByRole("button", { name: /Pay rent/ }).first().click();
  await expect(page.getByRole("button", { name: "Start", exact: true })).toHaveCount(0);
});
