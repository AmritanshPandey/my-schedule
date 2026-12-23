/**
 * Shared plumbing for the UX guide capture: a fixed clock, seeded data, quiet
 * UI (no tours, notices or dev overlays), and a shot() that saves a screenshot
 * plus its caption into a per-test manifest the page builder reads.
 */
import { expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildDemoSchedule } from "../../packages/core/lib/demoData";

export const OUT = join(process.cwd(), "docs/ux/guide");
export const SHOTS = join(OUT, "shots");
export const MANIFEST = join(OUT, "manifest");

/** Sunday 29 Nov 2026, mid-morning: the first task is done-able, later ones upcoming. */
export const NOW = new Date("2026-11-29T09:30:00");
export const TODAY_ISO = "2026-11-29";

export type Schedule = ReturnType<typeof buildDemoSchedule>;
export const demo = (): Schedule => buildDemoSchedule(NOW);
export const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

export function emptySchedule(): Schedule {
  const d = demo();
  return {
    ...d,
    plans: [], goals: [], goalConnections: [],
    activities: Object.fromEntries(DAYS.map((x) => [x, []])) as unknown as Schedule["activities"],
    progressTrackers: [], metricEntries: [], milestones: [], routines: [], rituals: [], ritualCompletions: [], notes: [], events: [],
    preferences: { dayStartTime: "06:00" },
  };
}

export interface ShotMeta { flow: string; scenario: string; step: number; title: string; note: string; file: string; theme: "light" | "dark" }

/** One capture session: a flow under one scenario, collecting numbered shots. */
export class Capture {
  shots: ShotMeta[] = [];
  constructor(public page: Page, public flow: string, public scenario: string, public theme: "light" | "dark" = "light") {}

  async shot(title: string, note: string, opts: { fullPage?: boolean } = {}) {
    const step = this.shots.length + 1;
    const file = `${this.flow}__${this.scenario}${this.theme === "dark" ? "__dark" : ""}__${String(step).padStart(2, "0")}.png`;
    mkdirSync(SHOTS, { recursive: true });
    await this.page.waitForTimeout(450); // let sheet/press transitions settle
    await this.page.screenshot({ path: join(SHOTS, file), fullPage: opts.fullPage ?? false, animations: "disabled" });
    this.shots.push({ flow: this.flow, scenario: this.scenario, step, title, note, file, theme: this.theme });
    this.save();
  }

  save() {
    mkdirSync(MANIFEST, { recursive: true });
    writeFileSync(join(MANIFEST, `${this.flow}__${this.scenario}${this.theme === "dark" ? "__dark" : ""}.json`), JSON.stringify(this.shots, null, 2));
  }
}

/** Seed IndexedDB with a schedule, quieten the UI, and land on Overview. */
export interface OpenOpts { theme?: "light" | "dark"; waitFor?: string; gettingStarted?: boolean; signInPrompt?: boolean; desktop?: boolean; extra?: Record<string, string> }
export async function open(page: Page, schedule: Schedule, opts: OpenOpts = {}) {
  await page.clock.setFixedTime(NOW);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.evaluate(async ({ schedule, theme, gettingStarted, signInPrompt, extra }) => {
    localStorage.clear();
    localStorage.setItem("planr_ai_default_notice_v2", "true");
    localStorage.setItem("theme", theme);
    localStorage.setItem("planr-missed-hint-seen", "true");
    localStorage.setItem("planr-install-prompt-snoozed-until", String(Date.now() + 365 * 864e5));
    if (!gettingStarted) localStorage.setItem("planr-getting-started-dismissed", "true");
    if (!signInPrompt) localStorage.setItem("planr-signin-prompt-dismissed", "1");
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    for (const id of ["today", "plans", "routine", "tracking"]) localStorage.setItem(`planr-tour-${id}`, "1");
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("daily-planner", 10);
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("schedule")) request.result.createObjectStore("schedule"); };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result; const tx = db.transaction("schedule", "readwrite");
        tx.objectStore("schedule").put(schedule, "guest:data");
        tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
  }, { schedule, theme: opts.theme ?? "light", gettingStarted: !!opts.gettingStarted, signInPrompt: !!opts.signInPrompt, extra: opts.extra ?? {} });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await quiet(page);
  // The desktop shell has a sidebar in place of the phone's tab bar.
  const ready = opts.desktop ? page.getByRole("button", { name: "Tracking" }).first() : page.getByRole("navigation", { name: "Main navigation" });
  await expect(ready).toBeVisible({ timeout: 30_000 });
  if (opts.waitFor) await expect(page.locator("body")).toContainText(opts.waitFor, { timeout: 15_000 });
  await page.waitForTimeout(800);
}

/** Hide dev-only overlays and dismiss one-off prompts so shots show the product only. */
export async function quiet(page: Page) {
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" }).catch(() => {});
  for (const name of ["Maybe later", "Dismiss"]) await page.getByRole("button", { name, exact: true }).first().click({ timeout: 1200 }).catch(() => {});
}

export const tab = (page: Page, name: "Overview" | "Today" | "Goals") => page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name, exact: true });

export async function openMenu(page: Page, item: string) {
  await page.getByRole("button", { name: "Menu" }).first().click();
  await page.getByRole("menu", { name: "More" }).getByRole("menuitem", { name: item }).click();
}

export async function back(page: Page) {
  await page.getByRole("button", { name: /^(Back|Close)$/ }).first().click();
}

// ── Scenario data ────────────────────────────────────────────────────────────
type Task = Schedule["activities"]["monday"][number];
const isTracked = (t: Task) => (t as { taskType?: string }).taskType !== "commitment";
const at = (iso: string, hhmm = "12:00") => new Date(`${iso}T${hhmm}:00`).toISOString();

/** Every tracked task on today's list completed, with today's history event. */
export function dayDone(): Schedule {
  const s = demo();
  s.activities.sunday = s.activities.sunday.map((t) => {
    if (!isTracked(t)) return t;
    const subs = ((t as { subtasks?: { id: string }[] }).subtasks ?? []).map((x) => x.id);
    return { ...t, completed: true, completedAt: at(TODAY_ISO, "09:00"), completedSubtaskIds: subs,
      completionHistory: [...((t as { completionHistory?: unknown[] }).completionHistory ?? []), { id: `done-${t.id}`, taskId: t.id, completedAt: at(TODAY_ISO, "09:00"), completionType: "task" }] } as Task;
  });
  return s;
}

/** Yesterday's (Saturday's) tracked tasks marked missed, so Needs attention fills up. */
export function missedYesterday(): Schedule {
  const s = demo(); const sat = "2026-11-28";
  s.activities.saturday = s.activities.saturday.map((t) => {
    if (!isTracked(t)) return t;
    const hist = ((t as { completionHistory?: { completedAt: string; completionType: string }[] }).completionHistory ?? [])
      .filter((e) => e.completedAt.slice(0, 10) !== sat);
    return { ...t, completionHistory: [...hist, { id: `miss-${t.id}`, taskId: t.id, completedAt: at(sat, "20:00"), completionType: "missed" }] } as Task;
  });
  return s;
}

/** A week off that covers today. */
export function onVacation(): Schedule {
  const s = demo();
  s.preferences = { ...s.preferences, vacations: [{ id: "v-trip", startISO: TODAY_ISO, endISO: "2026-12-05" }] } as Schedule["preferences"];
  return s;
}

/** Spanish Fluency paused. */
export function pausedPlan(): Schedule {
  const s = demo();
  s.plans = s.plans.map((p) => (p.title === "Spanish Fluency" ? { ...p, status: "paused" } : p)) as Schedule["plans"];
  return s;
}

/** Spanish Fluency with a second plan and a routine, so the goal has several things inside it. */
export function goalWithWork(): Schedule {
  const s = demo();
  const plan = s.plans.find((p) => p.title === "Spanish Fluency")!;
  s.plans = [...s.plans, { ...plan, id: "speaking", title: "Speaking practice", endDate: "2027-03-20" }] as Schedule["plans"];
  s.routines = [...(s.routines ?? []), { id: "rt_reading", title: "Read before bed", goalId: plan.goalId }] as Schedule["routines"];
  for (const d of DAYS) s.activities[d] = [...s.activities[d], { id: "reading", title: "Read before bed", routineId: "rt_reading", planId: "", startTime: "10:00 PM", endTime: "10:20 PM" } as Task];
  return s;
}

/** Open a Today row's detail by its title. */
export async function openRow(page: Page, title: string) {
  await page.getByRole("button", { name: new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }).first().click();
}

export const sheet = (page: Page) => page.getByRole("dialog").last();
export async function closeSheet(page: Page) {
  const s = sheet(page);
  const close = s.getByRole("button", { name: /^(Close|Cancel)$/ }).first();
  if (await close.isVisible().catch(() => false)) await close.click(); else await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
}
