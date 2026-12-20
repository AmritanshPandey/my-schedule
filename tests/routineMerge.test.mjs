import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

function resolveWithTsFallback(url, context, nextResolve) {
  try {
    return nextResolve(url, context);
  } catch {
    try {
      return nextResolve(`${url}.ts`, context);
    } catch {
      return nextResolve(`${url}.tsx`, context);
    }
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      return resolveWithTsFallback(url, context, nextResolve);
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        const url = new URL(specifier, context.parentURL).href;
        try {
          return nextResolve(`${url}.ts`, context);
        } catch {
          return nextResolve(`${url}.tsx`, context);
        }
      }
      throw error;
    }
  },
});

// Two devices merging a plan that became a routine on one of them: one
// membership per task, no task naming a missing routine, no stopped plan
// coming back to life. Core: settleConvertedPlans (goalTargetMigration.ts).

const { safeMigrate, emptySchedule } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { mergeSchedules } = await import("@/packages/core/lib/mergeSchedule.ts");
const { stampSchedule } = await import("@/packages/core/lib/stampSchedule.ts");
const { deleteRoutineTask, routinesOf, updateRoutine } = await import("@/packages/core/lib/routines.ts");
const { pausePlan, resumePlan, completePlan } = await import("@/packages/core/lib/planLifecycle.ts");
const { isListedPlan } = await import("@/packages/core/lib/goalTarget.ts");
const { collectRemindersFor } = await import("@/packages/core/lib/reminders.ts");
const { DAYS } = await import("@/packages/core/lib/scheduleConstants.ts");

// Edits are stamped relative to now: normalizeSyncMeta ages tombstones out.
const T0 = Math.floor(Date.now() / 1000) * 1000 - 10 * 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const clone = (v) => JSON.parse(JSON.stringify(v));
const at = (id, over = {}) => ({ id, title: id, planId: "p1", startTime: "07:00 PM", endTime: "08:00 PM", activeFrom: "2026-09-01", ...over });
const cut = { id: "p1", title: "Cut", category: "health", emoji: "barbell", color: "emerald", items: [], startDate: "2026-09-01" };
const v2 = (over = {}) => {
  const s = emptySchedule();
  const full = { ...s, plans: [cut], ...over, activities: { ...s.activities, ...(over.activities ?? { monday: [at("T")], tuesday: [at("T")], wednesday: [at("T")] }) } };
  return { ...stampSchedule(s, full, T0), modelVersion: 2 };
};
/** An edit `minute` minutes in, made by whichever build the schedule is in. */
const edit = (s, change, minute) => ({ ...stampSchedule(s, change(s), T0 + minute * MIN), modelVersion: s.modelVersion });
const load = (s) => safeMigrate(clone(s));
const setPlan = (over) => (s) => ({ ...s, plans: s.plans.map((p) => (p.id === "p1" ? { ...p, ...over } : p)) });
const setCopy = (day, id, over) => (s) => ({ ...s, activities: { ...s.activities, [day]: s.activities[day].map((t) => (t.id === id ? { ...t, ...over } : t)) } });
const setCopies = (id, change) => (s) => ({
  ...s, activities: Object.fromEntries(DAYS.map((d) => [d, s.activities[d].map((t) => (t.id === id ? change(t) : t))])),
});
const addTask = (day, t) => (s) => ({ ...s, activities: { ...s.activities, [day]: [...s.activities[day], t] } });
const copies = (s, id) => DAYS.flatMap((d) => s.activities[d].filter((t) => t.id === id));
const homes = (s, id) => [...new Set(copies(s, id).map((t) => `${t.planId || "-"}/${t.routineId ?? "-"}`))];
const planOf = (s) => s.plans.find((p) => p.id === "p1");
const pick = (s) => clone({ plans: s.plans, routines: s.routines, milestones: s.milestones, activities: s.activities });

/** Merge both ways round and with either clock ahead; re-merging and reloading must change nothing. */
function settle(a, b) {
  const all = [[0, 1], [1, 0]].flatMap(([x, y]) => {
    const A = { schedule: a, lastUpdated: T0 + (9000 + x) * MIN };
    const B = { schedule: b, lastUpdated: T0 + (9000 + y) * MIN };
    return [mergeSchedules(A, B), mergeSchedules(B, A)];
  });
  const [m] = all;
  for (const other of all) assert.deepEqual(pick(other), pick(m));
  for (const old of [a, b, load(m)]) {
    const M = { schedule: m, lastUpdated: T0 + 9500 * MIN };
    const O = { schedule: old, lastUpdated: T0 + 9000 * MIN };
    assert.deepEqual(pick(mergeSchedules(M, O)), pick(m));
    assert.deepEqual(pick(mergeSchedules(O, M)), pick(m));
  }
  assert.deepEqual(pick(load(m)), pick(m));
  return m;
}

// ── Stopped plans ───────────────────────────────────────────────────────────

test("a plan dated and stopped offline keeps its tasks off", () => {
  for (const status of ["paused", "completed"]) {
    const m = settle(load(v2()), load(edit(v2(), setPlan({ endDate: "2027-01-31", status }), 5)));
    assert.equal(planOf(m).status, status);
    assert.deepEqual(homes(m, "T"), ["p1/-"], status);
  }
});

test("a hidden plan that is stopped and shown again in one merge keeps its tasks off", () => {
  const a = edit(load(v2()), setPlan({ status: "paused" }), 20); // hidden on this device
  const party = at("party", { recurrence: { type: "once", dateISO: "2026-11-20" } });
  const b = load(edit(v2(), (s) => addTask("friday", party)(pausePlan(s, "p1")), 5));
  const m = settle(a, b);
  assert.equal(isListedPlan(planOf(m)), true);
  assert.deepEqual(homes(m, "T"), ["p1/-"]);
});

test("a plan stopped after it converted keeps its routine, also against a copy stopped earlier", () => {
  const party = at("party", { recurrence: { type: "once", dateISO: "2026-11-20" } });
  const raw = v2({ activities: { monday: [at("T"), party], tuesday: [at("T")] } });
  const a = edit(load(raw), (s) => pausePlan(s, "p1"), 30);
  assert.deepEqual(homes(settle(a, load(raw)), "T"), ["-/rt_p1"]);
  // Moved back into the routine by hand, after the other device's stop.
  const merged = settle(load(raw), load(edit(raw, (s) => pausePlan(s, "p1"), 5)));
  assert.deepEqual(homes(merged, "T"), ["p1/-"]);
  const chosen = edit(merged, setCopies("T", ({ planId: _p, ...t }) => ({ ...t, planId: "", routineId: "rt_p1" })), 40);
  assert.deepEqual(homes(settle(chosen, load(edit(raw, (s) => pausePlan(s, "p1"), 5))), "T"), ["-/rt_p1"]);
});

test("ticking or editing one day after the other device's stop is not a choice to keep the task going", () => {
  const stopped = load(edit(v2(), (s) => completePlan(s, "p1"), 5));
  const a = edit(edit(load(v2()), setCopy("monday", "T", { title: "Lift" }), 10), (s) => pausePlan(s, "p1"), 20);
  const m = settle(a, stopped);
  assert.equal(planOf(m).status, "paused");
  assert.deepEqual(homes(m, "T"), ["p1/-"]);
});

// ── One membership per task ─────────────────────────────────────────────────

const dated = { ...cut, endDate: "2027-01-31" };
const twoPlans = (over = {}) => load(v2({ plans: [dated, { ...dated, id: "p2", title: "Bulk" }], routines: [{ id: "rt_W", title: "Water" }], ...over }));
const move = (id, planId, routineId) => setCopies(id, ({ routineId: _r, ...t }) => ({ ...t, planId, ...(routineId ? { routineId } : {}) }));
const tick = (day, id, minute) => (s) => edit(s, setCopies(id, (t) => (t === s.activities[day].find((x) => x.id === id)
  ? { ...t, completionHistory: [...(t.completionHistory ?? []), { id: `e${minute}`, taskId: id, completedAt: new Date(T0 + minute * MIN).toISOString(), completionType: "task" }] }
  : t)), minute);
const ticks = (s, id) => copies(s, id).flatMap((t) => t.completionHistory ?? []).map((e) => e.id);

test("a stale tick doesn't undo moving a task to another plan", () => {
  const m = settle(edit(twoPlans(), move("T", "p2"), 10), tick("monday", "T", 20)(twoPlans()));
  assert.deepEqual(homes(m, "T"), ["p2/-"]);
  assert.deepEqual(ticks(m, "T"), ["e20"], "the tick is kept");
});

test("a stale tick doesn't undo moving a task out of a routine", () => {
  const raw = twoPlans({ activities: { monday: [at("T", { planId: "", routineId: "rt_W" })], tuesday: [at("T", { planId: "", routineId: "rt_W" })] } });
  for (const [planId, home] of [["p1", "p1/-"], ["", "-/-"]]) {
    const m = settle(edit(raw, move("T", planId), 10), tick("monday", "T", 20)(raw));
    assert.deepEqual(homes(m, "T"), [home]);
    assert.deepEqual(ticks(m, "T"), ["e20"]);
  }
});

test("a move made after the other device's tick holds too", () => {
  const m = settle(edit(twoPlans(), move("T", "p2"), 20), tick("monday", "T", 10)(twoPlans()));
  assert.deepEqual(homes(m, "T"), ["p2/-"]);
});

// With one copy, a tick and a move each write the whole task, so the later wins.
test("a one-weekday task follows whichever device wrote it last, even if that was a tick", () => {
  const raw = twoPlans({ activities: { monday: [at("T")] } });
  assert.deepEqual(homes(settle(edit(raw, move("T", "p2"), 10), tick("monday", "T", 20)(raw)), "T"), ["p1/-"]);
  assert.deepEqual(homes(settle(edit(raw, move("T", "p2"), 20), tick("monday", "T", 10)(raw)), "T"), ["p2/-"]);
});

test("a task doesn't follow its other copies to a plan that was deleted", () => {
  const converted = edit(load(v2()), (s) => ({ ...s, plans: [] }), 10);
  const b = edit(v2(), setPlan({ endDate: "2027-01-31" }), 5);
  const one = load(edit(b, setCopy("monday", "T", { title: "Lift" }), 20));
  const all = load(edit(b, setCopies("T", (t) => ({ ...t, title: "Lift" })), 20));
  for (const other of [one, all]) {
    const m = settle(converted, other);
    assert.deepEqual(m.plans, []);
    assert.deepEqual(homes(m, "T"), ["-/rt_p1"]);
    assert.equal(copies(m, "T")[0].title, "Lift");
  }
});

// A device whose own copies disagree counts as holding its newest copy's home.
test("copies that already disagree on one device settle on its newest", () => {
  const split = edit(edit(twoPlans(), setCopy("monday", "T", { planId: "p2" }), 10), setCopy("tuesday", "T", { title: "Run" }), 5);
  assert.deepEqual(homes(settle(split, split), "T"), ["p2/-"]);
  assert.deepEqual(homes(settle(split, edit(twoPlans(), move("T", "", "rt_W"), 3)), "T"), ["-/rt_W"], "its oldest stamp still decides between devices");
});

test("a plan dated offline doesn't take back a task from the routine for one edited day", () => {
  const offline = load(edit(edit(v2(), setPlan({ endDate: "2027-01-31" }), 5), setCopy("monday", "T", { title: "Lift" }), 6));
  const m = settle(load(v2()), offline);
  assert.deepEqual(homes(m, "T"), ["-/rt_p1"]);
  assert.deepEqual(copies(m, "T").map((t) => t.title), ["Lift", "T", "T"], "only the membership is shared");
  assert.deepEqual([isListedPlan(planOf(m)), planOf(m).endDate], [true, "2027-01-31"], "the dated plan is listed, with no tasks");
  // Writing the whole task does take it back.
  const whole = load(edit(edit(v2(), setPlan({ endDate: "2027-01-31" }), 5), setCopies("T", (t) => ({ ...t, title: "Lift" })), 6));
  assert.deepEqual(homes(settle(load(v2()), whole), "T"), ["p1/-"]);
});

test("two moves in the same second settle the same way on both devices", () => {
  const a = edit(twoPlans(), move("T", "p2"), 6);
  const b = edit(twoPlans(), move("T", "", "rt_W"), 6);
  assert.deepEqual(homes(settle(a, b), "T"), ["-/rt_W"]);
  // Same oldest stamp: the newer copy decides.
  assert.deepEqual(homes(settle(edit(a, setCopy("monday", "T", { title: "Lift" }), 9), b), "T"), ["p2/-"]);
});

test("a copy that joins the routine late brings the plan's own steps", () => {
  const raw = v2({ plans: [{ ...cut, items: [{ id: "i", task: "Warm up" }] }] });
  const a = edit(load(raw), setCopy("tuesday", "T", { title: "Run" }), 20);
  const b = load(edit(edit(raw, setPlan({ endDate: "2027-01-31" }), 5), setCopy("monday", "T", { title: "Lift" }), 6));
  const m = settle(a, b);
  assert.deepEqual(homes(m, "T"), ["-/rt_p1"]);
  for (const t of copies(m, "T")) assert.deepEqual(t.subtasks?.map((s) => s.id), ["i"]);
});

test("the settled membership outlives the copies it came from", () => {
  const stale = tick("monday", "T", 20)(twoPlans());
  const m = settle(edit(twoPlans(), move("T", "p2"), 10), stale);
  const trimmed = edit(m, (s) => ({ ...s, activities: { ...s.activities, tuesday: [], wednesday: [] } }), 50);
  assert.deepEqual(homes(settle(trimmed, stale), "T"), ["p2/-"]);
});

// ── Routines a task still names ─────────────────────────────────────────────

const ALL_ON = { enabled: true, tasks: true, rituals: true, streakNudge: false, nudgeTime: "21:00" };
const TUESDAY_8 = new Date("2026-12-15T08:00:00");
const heard = (s) => collectRemindersFor(s, ALL_ON, TUESDAY_8).map((r) => r.title);

test("a task added offline still reminds after the other device deleted the routine", () => {
  const a = edit(load(v2()), deleteRoutineTask("T"), 20);
  assert.equal(a.routines.length, 0);
  const b = load(edit(v2(), addTask("tuesday", at("NEW")), 15));
  const m = settle(a, b);
  assert.deepEqual(copies(m, "T"), []);
  assert.deepEqual(m.routines.map((r) => r.id), ["rt_p1"]);
  assert.deepEqual(routinesOf(m).rituals.map((r) => r.id), ["NEW"]);
  assert.deepEqual(heard(m), ["NEW"]);
  assert.equal(m.syncMeta.deleted["rt|rt_p1"], undefined, "its deletion mark is gone");
  const again = edit(m, deleteRoutineTask("NEW"), 60);
  assert.equal(settle(again, b).routines.length, 0, "a later deletion still counts");
});

test("a routine from before plans converted is kept the same way", () => {
  const raw = v2({ plans: [], routines: [{ id: "rt_W", title: "Water" }], activities: { tuesday: [at("W", { planId: "", routineId: "rt_W" })], friday: [at("W", { planId: "", routineId: "rt_W" })] } });
  const a = edit(load(raw), deleteRoutineTask("W"), 20);
  const b = edit(load(raw), setCopy("tuesday", "W", { title: "Drink" }), 30);
  const m = settle(a, b);
  assert.deepEqual(m.routines.map((r) => r.title), ["Water"]);
  assert.deepEqual(heard(m), ["Drink"]);
});

test("a task whose routine neither device has goes back to its plan, or stands alone", () => {
  const lost = { ...load(v2()), routines: [] };
  const m = settle(lost, lost);
  assert.deepEqual(homes(m, "T"), ["p1/-"]);
  assert.equal(isListedPlan(planOf(m)), true);
  assert.deepEqual(heard(m), ["T"]);
  const gone = { ...lost, plans: [] };
  assert.deepEqual(homes(settle(gone, gone), "T"), ["-/-"]);
  assert.deepEqual(heard(settle(gone, gone)), ["T"]);
});

// ── Shown again ─────────────────────────────────────────────────────────────

test("a plan shown again stays shown against a device that still hides it", () => {
  const party = at("party", { recurrence: { type: "once", dateISO: "2026-11-20" } });
  const stale = load(v2());
  const m = settle(stale, load(edit(v2(), addTask("friday", party), 5)));
  assert.equal(isListedPlan(planOf(m)), true);
  const done = edit(m, setCopy("friday", "party", { completionHistory: [{ id: "d", taskId: "party", completedAt: new Date(T0).toISOString(), completionType: "task" }] }), 30);
  assert.equal(isListedPlan(planOf(settle(done, stale))), true);
});

test("a plan shown because of a milestone stays shown after that milestone is deleted", () => {
  const m1 = { id: "m", planId: "p1", title: "M", startDate: "2026-11-01", plannedDurationDays: 28, plannedEndDate: "2026-11-28", status: "upcoming", linkedActivities: [], linkedTrackers: [], sortOrder: 0, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" };
  const dated = edit(v2(), (s) => ({ ...s, milestones: [m1] }), 5);
  const removed = edit(dated, (s) => ({ ...s, milestones: [] }), 7);
  const m = settle(load(removed), load(dated));
  assert.deepEqual(m.milestones, []);
  assert.equal(isListedPlan(planOf(m)), true);
  assert.equal(homes(m, "T").length, 1);
});

test("a routine chosen by hand holds when the other device had edited one day since", () => {
  const raw = v2();
  const stopped = load(edit(raw, (s) => pausePlan(s, "p1"), 5));
  const chosen = edit(edit(stopped, setCopies("T", (t) => ({ ...t, planId: "", routineId: "rt_p1" })), 10), setCopy("monday", "T", { title: "Lift" }), 30);
  const m = settle({ ...chosen, routines: [{ id: "rt_p1", title: "Cut" }] }, edit(stopped, setCopy("wednesday", "T", { title: "Run" }), 20));
  assert.deepEqual(homes(m, "T"), ["-/rt_p1"]);
});

// ── Random edits on two devices ─────────────────────────────────────────────

test("random edits on two devices: both end equal, one home per task (a real one if either had it), no task or completion lost", () => {
  let seed = 20261215;
  const rnd = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >>> 8) % n;
  };
  const start = v2({
    plans: [{ ...cut, items: [{ id: "i", task: "Warm up" }] }, { ...dated, id: "p2", title: "Bulk" }],
    routines: [{ id: "rt_W", title: "Water" }],
    activities: {
      monday: [at("T"), at("W", { planId: "", routineId: "rt_W" })],
      tuesday: [at("T"), at("S"), at("Q", { planId: "p2" })],
      wednesday: [at("T"), at("Q", { planId: "p2" })],
      friday: [at("S"), at("W", { planId: "", routineId: "rt_W" })],
    },
  });

  for (let run = 0; run < 400; run++) {
    const log = [];
    let clock = 0;
    let made = 0;
    const events = []; // [day, task, event id]
    const alive = new Set(["T", "S", "W", "Q"]);
    const deleted = new Set();
    let lastStop = null;

    const act = (s, who) => {
      const minute = ++clock;
      const plan = planOf(s);
      const shown = !!plan && isListedPlan(plan);
      const ids = [...new Set(DAYS.flatMap((d) => s.activities[d].map((t) => t.id)))];
      const id = ids.length ? ids[rnd(ids.length)] : null;
      const day = id && DAYS.filter((d) => s.activities[d].some((t) => t.id === id))[0];
      const isNew = s.modelVersion !== 2;
      const op = rnd(15);
      log.push(`${minute}:${who}${isNew ? "3" : "2"}:${op}:${id}`);
      const stop = (f) => {
        const next = edit(s, (x) => f(x, "p1"), minute);
        if (planOf(next).status === plan.status) return s;
        lastStop = { minute, held: ids.filter((x) => copies(s, x).some((t) => t.planId === "p1")) };
        return next;
      };
      if (op === 0 && shown) return stop(pausePlan);
      if (op === 1 && shown) return stop(completePlan);
      if (op === 2 && shown) return edit(s, (x) => resumePlan(x, "p1"), minute);
      if (op === 3 && shown) return edit(s, setPlan({ endDate: "2027-01-31" }), minute);
      if (op === 4 && shown) return edit(s, setPlan({ title: `Plan ${minute}` }), minute);
      if (op === 5 && shown) {
        const extra = `N${++made}`;
        alive.add(extra);
        return edit(s, addTask(DAYS[rnd(7)], at(extra, rnd(2) ? {} : { recurrence: { type: "once", dateISO: "2026-11-20" } })), minute);
      }
      if (op === 12 && shown && s.milestones.length === 0) {
        const m = { id: "m", planId: "p1", title: "M", startDate: "2026-11-01", plannedDurationDays: 28, plannedEndDate: "2026-11-28", targetDate: "2026-11-28", estimatedDays: 28, status: "delayed", completionStatus: "pending", linkedActivities: [], linkedTrackers: [], linkedRituals: [], sortOrder: 0, createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z" };
        return edit(s, (x) => ({ ...x, milestones: [...x.milestones, m] }), minute);
      }
      const targets = s.plans.filter(isListedPlan).map((p) => p.id);
      if (op === 13 && id && targets.length) return edit(s, move(id, targets[rnd(targets.length)]), minute);
      if (op === 14 && targets.length) {
        // As the app does: the plan's tasks go with it.
        const gone = targets[rnd(targets.length)];
        for (const x of ids) if (copies(s, x).some((t) => t.planId === gone)) deleted.add(x);
        return edit(s, (x) => ({
          ...x,
          plans: x.plans.filter((p) => p.id !== gone),
          milestones: x.milestones.filter((m) => m.planId !== gone),
          activities: Object.fromEntries(DAYS.map((d) => [d, x.activities[d].filter((t) => t.planId !== gone)])),
        }), minute);
      }
      if (op === 6 && id) {
        deleted.add(id);
        return edit(s, deleteRoutineTask(id), minute);
      }
      if (op === 7 && id && isNew) {
        const to = s.routines?.length ? s.routines[rnd(s.routines.length)].id : undefined;
        if (to) return edit(s, setCopies(id, (t) => ({ ...t, planId: "", routineId: to })), minute);
      }
      if (op === 8 && id && isNew && copies(s, id)[0].routineId) {
        const { id: _id, copies: _c, ...form } = routinesOf(s).rituals.find((r) => r.id === id);
        return edit(s, updateRoutine(id, { ...form, title: `${id} ${minute}` }), minute);
      }
      if (!id) return s;
      if (op >= 10) {
        const which = DAYS.filter((d) => s.activities[d].some((t) => t.id === id));
        return edit(s, setCopy(which[rnd(which.length)], id, { title: `${id} ${minute}` }), minute);
      }
      const e = { id: `e${minute}`, taskId: id, completedAt: new Date(T0 + minute * MIN).toISOString(), completionType: "task" };
      events.push([day, id, e.id]);
      return edit(s, setCopies(id, (t) => (t === s.activities[day].find((x) => x.id === id) ? { ...t, completionHistory: [...(t.completionHistory ?? []), e] } : t)), minute);
    };

    let devices = [clone(start), clone(start)];
    const work = (n) => {
      for (let i = 0; i < n; i++) {
        const who = rnd(2);
        devices[who] = act(devices[who], "AB"[who]);
      }
    };
    let before = devices;
    // Loading has always dropped a milestone whose plan the other device deleted.
    const withoutOrphans = (s) => ({ ...pick(s), milestones: pick(s).milestones.filter((m) => s.plans.some((p) => p.id === m.planId)) });
    const sync = () => {
      let [a, b] = devices;
      before = devices;
      const now = () => T0 + (5000 + ++clock) * MIN;
      a = mergeSchedules({ schedule: a, lastUpdated: now() }, { schedule: b, lastUpdated: now() });
      b = mergeSchedules({ schedule: b, lastUpdated: now() }, { schedule: a, lastUpdated: now() });
      const tasksAndPlans = (s) => clone({ plans: s.plans, activities: s.activities });
      assert.deepEqual(tasksAndPlans(a), tasksAndPlans(b), `same tasks and plans after one exchange: ${log.join(" ")}`);
      // A routine's title can take one more, when the plan it came from was
      // renamed on one device and deleted on the other.
      a = mergeSchedules({ schedule: a, lastUpdated: now() }, { schedule: b, lastUpdated: now() });
      b = mergeSchedules({ schedule: b, lastUpdated: now() }, { schedule: a, lastUpdated: now() });
      assert.deepEqual(pick(a), pick(b), `both devices equal: ${log.join(" ")}`);
      assert.deepEqual(withoutOrphans(load(a)), withoutOrphans(a), `reloading changes nothing: ${log.join(" ")}`);
      devices = [a, b];
    };
    const check = () => {
      const [s] = devices;
      const why = `run ${run}: ${log.join(" ")}`;
      const known = new Set((s.routines ?? []).map((r) => r.id));
      const ids = new Set(DAYS.flatMap((d) => s.activities[d].map((t) => t.id)));
      for (const id of ids) {
        assert.equal(homes(s, id).length, 1, `one home for ${id}. ${why}`);
        const { planId, routineId } = copies(s, id)[0];
        const real = (t) => !t.planId || s.plans.some((p) => p.id === t.planId);
        if (!real({ planId })) assert.ok(!before.some((x) => copies(x, id).some(real)), `${id} names a deleted plan only when neither device had it elsewhere. ${why}`);
        if (routineId) assert.ok(known.has(routineId), `${id} names a real routine. ${why}`);
      }
      for (const id of alive) if (!deleted.has(id)) assert.ok(ids.has(id), `${id} is still there. ${why}`);
      for (const [d, id, e] of events) {
        if (deleted.has(id)) continue;
        assert.ok(s.activities[d].find((t) => t.id === id)?.completionHistory?.some((x) => x.id === e), `${e} on ${id} is kept. ${why}`);
      }
      if (lastStop && lastStop.minute === lastEdit) {
        for (const id of lastStop.held) if (ids.has(id)) assert.notEqual(copies(s, id)[0].routineId, "rt_p1", `${id} stays stopped. ${why}`);
      }
    };

    let lastEdit = 0;
    const phase = (n) => {
      work(n);
      lastEdit = clock;
    };
    phase(rnd(5));
    devices = devices.map(load);
    phase(rnd(5));
    sync();
    check();
    if (run % 2) {
      phase(1 + rnd(4));
      sync();
      check();
    }
  }
});
