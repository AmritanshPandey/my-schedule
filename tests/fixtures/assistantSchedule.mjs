import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (specifier.startsWith(".") && context.parentURL) return nextResolve(`${new URL(specifier, context.parentURL).href}.ts`, context);
      throw error;
    }
  },
});
export const A = await import("../../packages/core/lib/ai/assistantActions.ts");
const { emptySchedule } = await import("../../packages/core/lib/scheduleMigrate.ts");

/** Thursday 17 December 2026, 10:00. */
export const NOW = new Date(2026, 11, 17, 10, 0);
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEK = DAYS.slice(0, 5);

/** An ordinary week: a job, a marathon, Spanish, water, reading, and one appointment. */
export function week() {
  const s = emptySchedule();
  s.plans = [
    { id: "p-mar", title: "Marathon Training", emoji: "run", startDate: "2026-11-01", endDate: "2027-04-01" },
    { id: "p-spa", title: "Learn Spanish", emoji: "book", startDate: "2026-11-01", endDate: "2027-04-01" },
    { id: "p-side", title: "Side Project", emoji: "code", status: "paused", startDate: "2026-11-01", endDate: "2027-04-01" },
  ];
  s.activities = Object.fromEntries(DAYS.map((d) => [d, []]));
  s.milestones = [];
  const put = (days, id, title, startTime, endTime, extra = {}) => {
    for (const d of days) s.activities[d].push({ id, title, startTime, endTime, planId: "", completionHistory: [], ...extra });
  };
  put(WEEK, "deep", "Deep work", "09:00 AM", "11:00 AM");
  put(["monday", "wednesday", "friday"], "gym", "Gym", "06:00 PM", "07:00 PM");
  put(["tuesday", "thursday"], "easy", "Easy run", "07:00 AM", "07:45 AM", { planId: "p-mar" });
  put(["saturday"], "long", "Long run", "08:00 AM", "10:00 AM", { planId: "p-mar" });
  put(["wednesday"], "spanish", "Spanish lesson", "07:00 PM", "08:00 PM", { planId: "p-spa" });
  put(DAYS, "water", "Hydrate", "06:00 AM", "11:00 PM", { allDay: true, amount: { kind: "quantity", target: 2000, unit: "ml" } });
  put(DAYS, "read", "Reading", "09:00 PM", "09:30 PM", { amount: { kind: "quantity", target: 20, unit: "pages" } });
  put(DAYS, "pills", "Take vitamins", "08:00 AM", "08:05 AM", { slots: [{ startTime: "08:00 AM", endTime: "08:05 AM" }, { startTime: "08:00 PM", endTime: "08:05 PM" }] });
  put(["thursday"], "call", "Team call", "02:00 PM", "03:00 PM");
  put(["tuesday"], "dentist", "Dentist", "03:00 PM", "04:00 PM", { recurrence: { type: "once", dateISO: "2026-12-22" } });
  put(WEEK, "commute", "Commute", "08:15 AM", "08:45 AM", { taskType: "commitment" });
  put(["monday"], "app", "Ship the app", "08:00 PM", "09:00 PM", { planId: "p-side" });
  return s;
}

const hm = (m) => (m === undefined ? "any" : `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
const d = (iso) => iso.slice(5);

/** A reading in one line, to compare. */
export function short(r) {
  if (!r) return "none";
  if (r.kind === "days") return `days ${r.dates.map(d).join(" ")}`;
  if (r.kind === "say") return "say";
  if (r.kind === "ask") return `ask ${r.options.map((o) => (o.action ? shortAction(o.action) : o.openPlanId ? `open ${o.openPlanId}` : o.next ? `[${o.label}: ${short(o.next)}]` : `"${o.text}"`)).join(" | ")}`;
  return shortAction(r.action);
}
export function shortAction(a) {
  switch (a.kind) {
    case "add": {
      const r = a.repeat;
      const rep = !r ? "" : ` ${r.unit === "week" ? r.days.map((x) => x.slice(0, 2)).join("") : r.unit === "month" ? `month${r.dayOfMonth}` : "daily"}${r.interval > 1 ? `/${r.interval}` : ""}`;
      return `add ${a.title}, ${d(a.dateISO)} ${hm(a.start)}${a.minutes === 60 ? "" : ` ${a.minutes}m`}${rep}${a.done ? " done" : ""}`;
    }
    case "move": return `move ${a.taskId} ${d(a.fromISO)}>${d(a.toISO)} ${hm(a.start)}`;
    case "log": return `log ${a.taskId} ${d(a.dateISO)} ${a.value}`;
    case "pause": case "resume": return `${a.kind} ${a.planId}`;
    default: return `${a.kind} ${a.taskId} ${d(a.dateISO)}`;
  }
}
