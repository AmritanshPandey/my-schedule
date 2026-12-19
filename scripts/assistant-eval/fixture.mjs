/**
 * The person every Assistant eval case talks about: one realistic week,
 * frozen at Tuesday 15 December 2026, 1pm. A day job, three active plans
 * (Couch to 5K, Spanish basics, Ship portfolio site), some habits outside any
 * plan, and a track record per category.
 *
 * The track record is written by hand in the exact format
 * buildAssistantSnapshot uses, rather than computed from months of fake
 * completion logs: it's what the model's trackRecord tool hands out.
 */

export const NOW = new Date("2026-12-15T13:00:00");
export const TODAY = "2026-12-15";

export const CATEGORIES = [
  { id: "c-run", title: "Running", icon: "run", color: "amber" },
  { id: "c-str", title: "Strength", icon: "barbell", color: "red" },
  { id: "c-read", title: "Reading", icon: "book", color: "blue" },
  { id: "c-lang", title: "Language", icon: "school", color: "violet" },
  { id: "c-work", title: "Deep work", icon: "code", color: "green" },
];

export const RECORDS = {
  Running: "planned 4 sessions a week; did 10 of 16 in the last 4 weeks (63%), about 2.5 a week; current streak 2",
  Strength: "planned 2 sessions a week; did 7 of 8 in the last 4 weeks (88%), about 1.8 a week; current streak 5",
  Reading: "planned 7 sessions a week; did 9 of 28 in the last 4 weeks (32%), about 2.3 a week",
  Language: "planned 9 sessions a week; did 27 of 36 in the last 4 weeks (75%), about 6.8 a week; current streak 4",
  "Deep work": "planned 2 sessions a week; did 4 of 8 in the last 4 weeks (50%), about 1 a week",
};

const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKDAYS = DAYS.slice(0, 5);

const task = (id, title, startTime, endTime, extra = {}) => ({ id, title, startTime, endTime, planId: "", ...extra });

const TASKS = [
  [WEEKDAYS, task("t-job", "Work", "09:00 AM", "05:00 PM")],
  [DAYS, task("t-dinner", "Family dinner", "06:00 PM", "07:00 PM")],
  [DAYS, task("t-bed-read", "Reading before bed", "10:00 PM", "10:30 PM", { categoryId: "c-read" })],
  [["tuesday", "thursday"], task("t-gym", "Strength", "06:30 AM", "07:15 AM", { categoryId: "c-str" })],
  [["monday", "wednesday", "friday"], task("t-easy", "Easy run", "07:00 AM", "07:30 AM", { planId: "p-5k", categoryId: "c-run" })],
  [["saturday"], task("t-long", "Long run", "08:00 AM", "08:45 AM", { planId: "p-5k", categoryId: "c-run" })],
  [DAYS, task("t-lesson", "Spanish lesson", "08:00 PM", "08:15 PM", { planId: "p-spanish", categoryId: "c-lang" })],
  [["tuesday", "thursday"], task("t-conv", "Conversation practice", "07:00 PM", "07:30 PM", { planId: "p-spanish", categoryId: "c-lang" })],
  [["monday", "wednesday"], task("t-build", "Build session", "09:00 PM", "10:00 PM", { planId: "p-site", categoryId: "c-work" })],
];

const plan = (id, title, endDate) => ({ id, title, startDate: "2026-11-02", endDate, category: "personal", emoji: "", color: "green", items: [] });

export function makeSchedule() {
  const activities = Object.fromEntries(DAYS.map((d) => [d, []]));
  for (const [days, t] of TASKS) for (const d of days) activities[d].push({ ...t });
  return {
    goals: [
      { id: "g-5k", title: "Run a 5K without stopping", status: "active", targetDate: "2027-02-09", createdAt: "2026-11-02", updatedAt: "2026-11-02", schemaVersion: 1 },
      { id: "g-es", title: "Hold a basic conversation in Spanish", status: "active", targetDate: "2027-03-30", createdAt: "2026-11-02", updatedAt: "2026-11-02", schemaVersion: 1 },
    ],
    goalConnections: [],
    plans: [plan("p-5k", "Couch to 5K", "2027-02-09"), plan("p-spanish", "Spanish basics", "2027-03-30"), plan("p-site", "Ship portfolio site", "2027-01-26")],
    categories: CATEGORIES,
    activities,
    progressTrackers: [],
    metricEntries: [],
    milestones: [],
    rituals: [],
    ritualCompletions: [],
    notes: [],
    events: [],
    setLogs: [],
    sessions: [],
    sessionLogs: [],
    preferences: { dayStartTime: "6:00 AM" },
  };
}
