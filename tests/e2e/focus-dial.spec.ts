/**
 * Focus mode, a lift: the dial counts this set's reps, Complete set saves it
 * and rests in the dial, the last set moves on to the next exercise, and the
 * last exercise finishes the workout. Wide screens split into two columns.
 */
import { expect, test, type Page } from "@playwright/test";
import type { Schedule } from "@planr/core/lib/scheduleTypes";
import { emptySchedule, open, openRow, tab } from "../ux-guide/helpers";

function workout(): Schedule {
  const s = emptySchedule();
  const task = {
    id: "focus-lift",
    title: "Lower body power",
    days: ["sunday"],
    startTime: "9:00 AM",
    endTime: "10:00 AM",
    categoryId: "demo-cat-strength",
    planId: "",
    subtasks: [
      { id: "squat", task: "Back Squat", targets: { sets: 2, reps: 8, weight: 60, weightUnit: "kg" }, restSeconds: 60 },
      { id: "split", task: "Split Squat", targets: { sets: 1, reps: 10, weight: 20, weightUnit: "kg" } },
    ],
  };
  return { ...s, activities: { ...s.activities, sunday: [task] } as unknown as Schedule["activities"] };
}

const focus = (page: Page) => page.getByRole("dialog", { name: "Focus: Lower body power" });
const dial = (page: Page) => focus(page).getByTestId("focus-dial");

async function startFocus(page: Page, desktop: boolean) {
  await open(page, workout(), desktop ? { desktop: true } : {});
  if (!desktop) {
    await tab(page, "Today").click();
    await openRow(page, "Lower body power");
  } else {
    // On desktop the Overview's "Next up" card opens the task's page.
    await page.getByRole("button", { name: "Overview" }).first().click();
    await page.getByRole("button", { name: /^Open subtasks/ }).first().click();
  }
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(focus(page)).toBeVisible();
}

test("a lift is done set by set from the dial", async ({ page }, info) => {
  const desktop = !info.project.name.startsWith("mobile");
  await startFocus(page, desktop);

  await expect(focus(page)).toContainText("Exercise 1 of 2");
  await expect(dial(page)).toHaveAttribute("aria-label", "8 of 8 reps, set 1 of 2");

  // One rep short, then the set: it saves, and rest takes the dial.
  await focus(page).getByRole("button", { name: "Less reps" }).first().click();
  await expect(dial(page)).toHaveAttribute("aria-label", "7 of 8 reps, set 1 of 2, 1 to go");
  await focus(page).getByRole("button", { name: "Complete set" }).first().click();
  await expect(dial(page)).toHaveAttribute("aria-label", /^Rest, 1:00 left/);
  await focus(page).getByRole("button", { name: "Skip rest" }).click();

  // The table has the first set as done at 7 reps.
  await focus(page).getByRole("button", { name: "All sets: 1 of 2 done" }).click();
  const table = page.getByRole("dialog", { name: "Back Squat: all sets" });
  await expect(table.getByRole("textbox", { name: "Set 1 reps" })).toHaveValue("7");
  await table.getByRole("button", { name: "Done", exact: true }).click();

  // The last set moves on to the next exercise.
  await focus(page).getByRole("button", { name: "Complete set" }).first().click();
  await focus(page).getByRole("button", { name: "Skip rest" }).click();
  await expect(focus(page)).toContainText("Exercise 2 of 2");
  await expect(dial(page)).toHaveAttribute("aria-label", "10 of 10 reps, set 1 of 1");

  await focus(page).getByRole("button", { name: "Complete set" }).first().click();
  await focus(page).getByRole("button", { name: "Finish workout" }).first().click();
  await expect(focus(page)).toBeHidden();
  await expect(page.getByText(/2 of 2 steps/).first()).toBeVisible();
});

test("a rest that ran out while the app was closed is over on return", async ({ page }, info) => {
  await startFocus(page, !info.project.name.startsWith("mobile"));
  await focus(page).getByRole("button", { name: "Complete set" }).first().click();
  await expect(dial(page)).toHaveAttribute("aria-label", /^Rest, /);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /"restEndsAt":\d/.test(localStorage.getItem(k) ?? ""));
    if (!key) throw new Error("no rest running");
    const s = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...s, restEndsAt: Date.now() - 60_000 }));
  });
  await page.reload();
  await expect(dial(page)).toHaveAttribute("aria-label", /^8 of 8 reps/);
});

test("on a wide screen the steps sit beside the dial", async ({ page }, info) => {
  test.skip(info.project.name.startsWith("mobile"), "desktop layout only");
  await startFocus(page, true);
  const steps = focus(page).getByRole("list", { name: "Steps" });
  await expect(steps).toBeVisible();
  await expect(steps.getByRole("button", { name: "Back Squat" })).toHaveAttribute("aria-current", "step");
  const dialBox = await dial(page).boundingBox();
  const listBox = await steps.boundingBox();
  expect(dialBox && listBox && listBox.x > dialBox.x + dialBox.width).toBeTruthy();
  // Pick a step from the list.
  await steps.getByRole("button", { name: "Split Squat" }).click();
  await expect(focus(page)).toContainText("Exercise 2 of 2");
});
