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

const { setGoalTarget, createGoalTracker, deleteGoal } = await import("@/packages/core/lib/goalMutations.ts");
const { addTracker, deleteTrackerNote, deleteTrackers, updateTracker } = await import("@/packages/core/lib/trackerMutations.ts");
const { doneGoalNote, hasPlanPage, trackerTarget, trackersForGoal } = await import("@/packages/core/lib/goalTarget.ts");
const { emptySchedule, migrate } = await import("@/packages/core/lib/scheduleMigrate.ts");
const { stampSchedule, entityKey, NS } = await import("@/packages/core/lib/stampSchedule.ts");
const { pushHistory, popHistory, HISTORY_LIMIT } = await import("@/packages/core/lib/scheduleHistory.ts");
const { validateSchedule } = await import("@/packages/core/lib/scheduleSchema.ts");
const { restoreMissing } = await import("@/packages/core/lib/restoreMerge.ts");
const { applyAssistantBuild } = await import("@/packages/core/lib/ai/assistantBuild.ts");
const { amountError, parseFigure, readFigures } = await import("@/packages/core/lib/figure.ts");
const { planEndDateError, planStartOr } = await import("@/packages/core/lib/planDates.ts");
const { setPlanGoal, planGoalChangeNote, updatePlan } = await import("@/packages/core/lib/planMutations.ts");
const { openFinishDraft, openGoalForm, chooseFinishKind, pickFinishTracker, checkFinishDraft, saveGoal, finishLineText, finishTrackerOptions, editFinishDraft, finishFigures } =
  await import("@/packages/core/lib/goalForm.ts");
const { parseAIAction } = await import("@/lib/ai.ts");
const { parseSchedule } = await import("@/packages/core/lib/scheduleParser.ts");
const { isTaskScheduledOn } = await import("@/packages/core/lib/taskOccurrence.ts");
const { createRunPlan, rebuildRunPlan } = await import("@/packages/core/lib/runPlan.ts");
const { openTrackerForm, saveTrackerForm } = await import("@/packages/core/lib/trackerForm.ts");
const { TEMPLATES, applyTemplate } = await import("@/packages/core/lib/templates.ts");

const OLD = "2026-08-01T00:00:00.000Z";
const goal = (id, over = {}) => ({ id, title: id, status: "active", createdAt: OLD, updatedAt: OLD, schemaVersion: 1, ...over });
const tracker = (id, over = {}) => ({ id, planId: "p1", goalId: "g1", title: id, type: "number", ...over });
const plan = (id, over = {}) => ({ id, title: id, category: "health", emoji: "barbell", color: "emerald", items: [], ...over });
const weight = tracker("w", { title: "Weight", unit: "kg", goalValue: 70, goalDirection: "decrease_good" });
const to70 = { kind: "metric", trackerId: "w", value: 70, direction: "decrease_good" };
const schedule = (over = {}) => ({
  ...emptySchedule(),
  goals: [goal("g1", { title: "Get lean", target: to70 }), goal("g2", { title: "Feel good" })],
  plans: [plan("p1", { goalId: "g1", startDate: "2026-08-01", endDate: "2026-12-01" })],
  progressTrackers: [weight, tracker("s", { title: "Steps" })],
  events: [],
  ...over,
});
const goalOf = (s, id) => s.goals.find((g) => g.id === id);
const trackerOf = (s, id) => s.progressTrackers.find((t) => t.id === id);

// ── setGoalTarget ───────────────────────────────────────────────────────────

test("setGoalTarget metric links the tracker and writes its own figure", () => {
  const s = schedule({ goals: [goal("g1")], plans: [], progressTrackers: [tracker("w", { planId: "p9", goalId: undefined })] });
  const out = setGoalTarget(s, "g1", { kind: "metric", trackerId: "w", value: 72.5, direction: "decrease_good" });
  assert.deepEqual(goalOf(out, "g1").target, { kind: "metric", trackerId: "w", value: 72.5, direction: "decrease_good" });
  assert.equal(trackerOf(out, "w").goalId, "g1");
  assert.equal(trackerOf(out, "w").goalValue, 72.5);
  assert.equal(trackerOf(out, "w").goalDirection, "decrease_good");
  assert.ok(goalOf(out, "g1").updatedAt > OLD);
  assert.deepEqual(out.events.map((e) => [e.type, e.entityId]), [["GOAL_UPDATED", "g1"]]);
});

test("setGoalTarget null clears it and leaves the tracker's own figure", () => {
  const out = setGoalTarget(schedule(), "g1", null);
  assert.equal(goalOf(out, "g1").target, undefined);
  assert.deepEqual(trackerOf(out, "w"), weight);
  assert.equal(out.events.length, 1);
});

test("setGoalTarget done keeps figures, and an unchanged target is no edit", () => {
  const out = setGoalTarget(schedule(), "g1", { kind: "done" });
  assert.deepEqual(goalOf(out, "g1").target, { kind: "done" });
  assert.deepEqual(trackerOf(out, "w"), weight);
  const s = schedule();
  assert.equal(setGoalTarget(s, "g1", { ...to70 }), s);
  assert.equal(setGoalTarget(s, "g2", null), s);
});

test("setGoalTarget rejects another goal's tracker, a missing one and a figure that isn't a number", () => {
  const s = schedule();
  const metric = (over) => ({ ...to70, ...over });
  assert.equal(setGoalTarget(s, "g2", metric()), s);
  assert.equal(setGoalTarget(s, "g1", metric({ trackerId: "nope" })), s);
  assert.equal(setGoalTarget(s, "g1", metric({ value: NaN })), s);
  assert.equal(setGoalTarget(s, "g1", metric({ value: Infinity })), s);
  assert.equal(setGoalTarget(s, "nope", { kind: "done" }), s);
  // Owned through its plan, though the tracker itself doesn't say so.
  const viaPlan = schedule({ progressTrackers: [{ ...weight, goalId: undefined }] });
  assert.equal(setGoalTarget(viaPlan, "g2", metric()), viaPlan);
});

test("createGoalTracker returns a goal-owned tracker", () => {
  const { schedule: out, trackerId } = createGoalTracker(schedule(), "g2", { title: " Resting pulse ", unit: "bpm", startingValue: 70 });
  assert.deepEqual(trackerOf(out, trackerId), { id: trackerId, planId: "", goalId: "g2", title: "Resting pulse", type: "number", unit: "bpm", startingValue: 70 });
  assert.equal(validateSchedule(out).success, true);
  const s = schedule();
  for (const [g, title] of [["nope", "x"], ["g1", " "]]) {
    assert.deepEqual(createGoalTracker(s, g, { title }), { schedule: s, trackerId: "" });
  }
});

// ── The goal form ───────────────────────────────────────────────────────────

const formOf = (s, id) => openGoalForm(s, id ? goalOf(s, id) : null);
/** Saves the form opened on `s`, with these fields changed in it. */
const save = (s, id, changed, opened = formOf(s, id)) => saveGoal(s, id, opened, { ...opened, ...changed });

test("a new goal saves its finish line and the tracker it needs in one go", () => {
  const s = schedule();
  let draft = chooseFinishKind(s, null, openFinishDraft(s, null), "metric");
  assert.equal(draft.trackerId, "");
  draft = { ...draft, title: "Savings", unit: "EUR", starting: "1000", figure: "2500,50" };
  const out = save(s, null, { title: "Save up", finish: draft });
  const made = out.goals.at(-1);
  const [own] = trackersForGoal(out, made.id);
  assert.deepEqual(made.target, { kind: "metric", trackerId: own.id, value: 2500.5, direction: "increase_good" });
  assert.deepEqual([own.title, own.unit, own.startingValue, own.goalValue], ["Savings", "EUR", 1000, 2500.5]);
  assert.equal(s.progressTrackers.length, 2);
  assert.equal(validateSchedule(out).success, true);
});

test("a new tracker's direction follows its start and the number to reach", () => {
  const s = schedule();
  const empty = chooseFinishKind(s, null, openFinishDraft(s, null), "metric");
  const typed = (patch, from = empty) => editFinishDraft(from, patch).direction;
  assert.equal(typed({ starting: "82", figure: "72,5" }), "decrease_good");
  assert.equal(typed({ starting: "5", figure: "10" }), "increase_good");
  assert.equal(typed({ starting: "82", figure: "82" }), "increase_good");
  assert.equal(typed({ starting: "0", figure: "-5" }), "decrease_good");
  // One of them missing or unreadable says nothing about the direction.
  for (const patch of [{ figure: "72" }, { starting: "82" }, { starting: "82", figure: "abc" }, { starting: "10,000", figure: "72" }]) {
    assert.equal(typed(patch), "increase_good");
  }
  // It follows while typing, one field at a time.
  const down = editFinishDraft(editFinishDraft(empty, { starting: "82" }), { figure: "72" });
  assert.equal(down.direction, "decrease_good");
  assert.equal(typed({ figure: "90" }, down), "increase_good");
  const out = save(s, null, { title: "Lighter", finish: { ...down, title: "Weight" } });
  assert.equal(out.goals.at(-1).target.direction, "decrease_good");
});

test("a direction the person picked is never changed", () => {
  const s = schedule();
  const empty = chooseFinishKind(s, null, openFinishDraft(s, null), "metric");
  const early = editFinishDraft(empty, { direction: "increase_good" });
  assert.equal(editFinishDraft(early, { starting: "82", figure: "72" }).direction, "increase_good");
  const late = editFinishDraft(editFinishDraft(empty, { starting: "82", figure: "72" }), { direction: "increase_good" });
  assert.equal(editFinishDraft(late, { figure: "71" }).direction, "increase_good");
});

test("a tracker that already exists keeps its own direction", () => {
  const s = schedule();
  const opened = formOf(s, "g1");
  // An earlier "new tracker" start still sits in the draft.
  const draft = editFinishDraft({ ...opened.finish, starting: "60" }, { figure: "75" });
  assert.equal(draft.direction, "decrease_good");
  // Picking the direction it already has is no edit.
  assert.equal(save(s, "g1", { finish: editFinishDraft(opened.finish, { direction: opened.finish.direction }) }), s);
});

test("the form's figures for the safety check: a new tracker's as typed, an old one's from where it stands", () => {
  const s = schedule();
  const typed = { ...openFinishDraft(s, null), kind: "metric", title: "Weight", unit: "kg", starting: "90", figure: "70,5", direction: "decrease_good" };
  assert.deepEqual(finishFigures(s, typed), { label: "Weight", unit: "kg", start: 90, goal: 70.5, direction: "decrease_good" });
  for (const over of [{ starting: "" }, { figure: "" }, { figure: "seventy" }, { kind: "done" }, { kind: "" }]) assert.equal(finishFigures(s, { ...typed, ...over }), undefined, JSON.stringify(over));

  const opened = openFinishDraft(s, goalOf(s, "g1"));
  assert.equal(finishFigures(s, opened), undefined); // nothing says where it starts
  const from = (over, entries = []) => finishFigures(schedule({ progressTrackers: [{ ...weight, ...over }], metricEntries: entries }), opened);
  assert.deepEqual(from({ startingValue: 90 }), { label: "Weight", unit: "kg", start: 90, goal: 70, direction: "decrease_good" });
  // "Increasing is good" that nobody chose says nothing about the goal.
  const undirected = { ...weight, startingValue: 90, goalDirection: undefined, goalId: "g2" };
  const t = schedule({ goals: [goal("g2")], progressTrackers: [undirected] });
  const picked = pickFinishTracker(t, { ...openFinishDraft(t, null), kind: "metric" }, "w");
  assert.equal(finishFigures(t, picked).direction, undefined);
  assert.equal(finishFigures(t, editFinishDraft(picked, { direction: "increase_good" })).direction, "increase_good");
  const entry = (date, value) => ({ id: date, trackerId: "w", date, value });
  // Once it's logged, what's left counts, from today.
  const logged = from({ startingValue: 90 }, [entry("2026-09-01", 84), entry("2026-10-01", 80)]);
  assert.equal(logged.start, 80);
  assert.match(logged.sinceISO, /^\d{4}-\d\d-\d\d$/);
});

test("a finish line that can't be read blocks the save and changes nothing", () => {
  const s = schedule();
  const g = goalOf(s, "g1");
  const draft = { ...openFinishDraft(s, g), figure: "seventy" };
  assert.ok(checkFinishDraft(draft).errors.figure);
  assert.equal(save(s, "g1", { finish: draft }), s);
  assert.ok(checkFinishDraft({ ...draft, figure: " " }).errors.figure);
  const made = { ...draft, trackerId: "", title: " ", starting: "x", figure: "3" };
  assert.deepEqual(Object.keys(checkFinishDraft(made).errors).sort(), ["starting", "title"]);
});

test("saving only a new title leaves the finish line and the tracker alone", () => {
  const s = schedule({ progressTrackers: [{ ...weight, goalDirection: undefined }] });
  const out = save(s, "g1", { title: "Leaner" });
  assert.equal(goalOf(out, "g1").title, "Leaner");
  assert.equal(goalOf(out, "g1").target, s.goals[0].target);
  assert.equal(out.progressTrackers, s.progressTrackers);
});

test("a finish line that synced in while the form was open survives a title edit", () => {
  const before = schedule();
  const opened = formOf(before, "g1");
  const synced = setGoalTarget(before, "g1", { ...to70, value: 65 });
  const out = save(synced, "g1", { title: "Leaner" }, opened);
  assert.equal(goalOf(out, "g1").title, "Leaner");
  assert.equal(goalOf(out, "g1").target.value, 65);
  assert.equal(trackerOf(out, "w").goalValue, 65);

  // Opened with none, one arrived.
  const none = setGoalTarget(before, "g1", null);
  const arrived = save(setGoalTarget(none, "g1", to70), "g1", { title: "Leaner" }, formOf(none, "g1"));
  assert.deepEqual(goalOf(arrived, "g1").target, to70);
});

test("a goal save writes only what was changed in the form", () => {
  const before = schedule();
  const opened = formOf(before, "g1");
  const synced = { ...before, goals: before.goals.map((g) => (g.id === "g1" ? { ...g, title: "Synced", description: "why", targetDate: "2026-10-01" } : g)) };
  const out = goalOf(save(synced, "g1", { startDate: "2026-08-05" }, opened), "g1");
  assert.deepEqual([out.title, out.description, out.startDate, out.targetDate], ["Synced", "why", "2026-08-05", "2026-10-01"]);
  // One part of the finish line changed: the other keeps what synced in.
  const at65 = setGoalTarget(before, "g1", { ...to70, value: 65 });
  const turned = save(at65, "g1", { finish: { ...opened.finish, direction: "increase_good" } }, opened);
  assert.deepEqual(goalOf(turned, "g1").target, { ...to70, value: 65, direction: "increase_good" });
  // What was changed wins over what synced in.
  assert.equal(goalOf(save(at65, "g1", { finish: { ...opened.finish, figure: "68" } }, opened), "g1").target.value, 68);
});

test("saving the goal form with nothing changed is no edit", () => {
  const s = schedule();
  assert.equal(save(s, "g1", {}), s);
  assert.equal(save(s, "g1", { title: " Get lean " }), s);
});

test("a finish line whose tracker is gone reads as not set", () => {
  const s = schedule({ progressTrackers: [] });
  assert.equal(openFinishDraft(s, goalOf(s, "g1")).kind, "");
  assert.equal(finishLineText(s, goalOf(s, "g1")), null);
});

test("the form offers the goal's trackers and fills in the figure they hold", () => {
  const s = schedule({ goals: [goal("g1", { target: { kind: "done" } })] });
  const draft = openFinishDraft(s, goalOf(s, "g1"));
  assert.equal(draft.kind, "done");
  const metric = chooseFinishKind(s, "g1", draft, "metric");
  assert.deepEqual([metric.trackerId, metric.figure, metric.direction], ["w", "70", "decrease_good"]);
  const steps = pickFinishTracker(s, metric, "s");
  assert.deepEqual([steps.trackerId, steps.figure, steps.direction], ["s", "", "increase_good"]);
  assert.deepEqual(finishTrackerOptions(s, "g1").map((o) => [o.id, o.label]), [["w", "Weight"], ["s", "Steps"]]);
});

test("two trackers with one name are told apart by their plan", () => {
  const s = schedule({
    plans: [plan("p1", { title: "Spring", goalId: "g1" }), plan("p2", { title: "Autumn", goalId: "g1" })],
    progressTrackers: [weight, { ...weight, id: "w2", planId: "p2" }],
  });
  assert.deepEqual(finishTrackerOptions(s, "g1").map((o) => o.detail), ["Spring", "Autumn"]);
});

test("clearing the finish line in the form clears the goal's target", () => {
  const s = schedule();
  const out = save(s, "g1", { finish: { ...openFinishDraft(s, goalOf(s, "g1")), kind: "" } });
  assert.equal(goalOf(out, "g1").target, undefined);
  assert.deepEqual(trackerOf(out, "w"), weight);
});

test("finishLineText names the figure, the unit and where it stands", () => {
  const s = schedule();
  assert.equal(finishLineText(s, goalOf(s, "g1")), "Reach 70 kg · Weight");
  const logged = { ...s, metricEntries: [
    { id: "e2", planId: "p1", trackerId: "w", value: 78.5, date: "2026-09-02" },
    { id: "e1", planId: "p1", trackerId: "w", value: 80, date: "2026-09-01" },
  ] };
  assert.equal(finishLineText(logged, goalOf(s, "g1")), "Reach 70 kg · Weight now 78.5 kg");
  assert.equal(finishLineText(s, goal("x", { target: { kind: "done" } })), "Just get it done");
  assert.equal(finishLineText(s, goal("x")), null);
});

// ── Figures ─────────────────────────────────────────────────────────────────

test("parseFigure reads a comma or a point, blank as no figure, and nothing else", () => {
  for (const [text, value] of [["72,5", 72.5], ["72.5", 72.5], [" 1200 ", 1200], ["-3", -3], [",5", 0.5], ["0,125", 0.125], ["0.125", 0.125], ["72.125", 72.125], ["0.500", 0.5], ["7,", 7]]) {
    assert.equal(parseFigure(text), value, text);
  }
  assert.equal(parseFigure("  "), undefined);
  // "10,000" and "10.000" could be ten or ten thousand: asking beats guessing.
  for (const text of ["abc", "72kg", "1,2,3", "1.000,5", "10,000", "1.000", "10.000", "-1.000", "1.500", "-", ",", "1e5", "NaN", "Infinity", "9".repeat(400)]) {
    assert.equal(parseFigure(text), null, text);
  }
});

test("amountError asks again for anything that isn't an amount above 0", () => {
  for (const ok of ["7,5", "7.5", "1200", "0,5", "", "  "]) assert.equal(amountError(ok), null, ok);
  for (const unreadable of ["10,000", "abc", "7,5,"]) assert.match(amountError(unreadable), /plain number/, unreadable);
  for (const none of ["0", "0,0", "-5"]) assert.equal(amountError(none), "Enter an amount above 0.", none);
});

test("readFigures sorts a form's figures into what they say and what can't be read", () => {
  assert.deepEqual(readFigures({ goal: "72,5", start: "", daily: "two" }), {
    values: { goal: 72.5, start: undefined },
    errors: { daily: "Enter a plain number like 1200 or 72.5, without a thousands separator." },
  });
});

test("a done goal's trackers say why they have no figure", () => {
  const s = schedule({ goals: [goal("g1", { title: "Get lean", target: { kind: "done" } }), goal("g2")] });
  assert.match(doneGoalNote(s, "g1"), /"Get lean".*"Just get it done"/);
  assert.equal(doneGoalNote(s, "g2"), null);
  assert.equal(doneGoalNote(s, undefined), null);
});

test("the tracker form opens with the figure in effect and saves what it holds", () => {
  const s = schedule({ progressTrackers: [{ ...weight, startingValue: 82 }] });
  const form = openTrackerForm(s, trackerOf(s, "w"));
  assert.deepEqual([form.title, form.unit, form.figures, form.goalDirection], ["Weight", "kg", { goalValue: "70", startingValue: "82", dailyTarget: "" }, "decrease_good"]);
  const out = updateTracker(s, "w", saveTrackerForm(form, { ...form, figures: { ...form.figures, goalValue: "68,5" } }, null));
  assert.equal(goalOf(out, "g1").target.value, 68.5);
  assert.equal(saveTrackerForm(form, { ...form, title: " " }, null), null);
  assert.equal(saveTrackerForm(form, { ...form, figures: { ...form.figures, startingValue: "x" } }, null), null);
  const noted = { ...form, figures: { ...form.figures, goalValue: "60" } };
  assert.equal("goalValue" in saveTrackerForm(form, noted, "note"), false);
});

test("a tracker form saves only what was changed in it", () => {
  const s = schedule({ progressTrackers: [{ ...weight, startingValue: 82 }] });
  const opened = openTrackerForm(s, trackerOf(s, "w"));
  const type = (over, figures = {}) => saveTrackerForm(opened, { ...opened, ...over, figures: { ...opened.figures, ...figures } }, null);
  assert.deepEqual(type({}), {});
  assert.deepEqual(type({ title: " Weight " }, { goalValue: "70 " }), {}, "spaces aren't a change");
  assert.deepEqual(type({ title: "Body weight" }), { title: "Body weight" });
  assert.deepEqual(type({ unit: "" }), { unit: "" });
  assert.deepEqual(type({ goalDirection: "increase_good" }), { goalDirection: "increase_good" });

  // Clearing a figure is a change; leaving it blank isn't.
  const cleared = type({}, { startingValue: "" });
  assert.deepEqual(Object.keys(cleared), ["startingValue"]);
  assert.equal(trackerOf(updateTracker(s, "w", cleared), "w").startingValue, undefined);
  const noGoal = updateTracker(s, "w", type({}, { goalValue: "" }));
  assert.equal(goalOf(noGoal, "g1").target, undefined);
});

test("a tracker form left open doesn't undo a finish line that synced in", () => {
  const s = schedule({ progressTrackers: [{ ...weight, startingValue: 82 }] });
  const opened = openTrackerForm(s, trackerOf(s, "w"));
  const synced = setGoalTarget(s, "g1", { kind: "metric", trackerId: "w", value: 65, direction: "decrease_good" });

  const renamed = updateTracker(synced, "w", saveTrackerForm(opened, { ...opened, title: "Body weight" }, null));
  assert.equal(trackerOf(renamed, "w").title, "Body weight");
  assert.equal(goalOf(renamed, "g1").target.value, 65);
  assert.equal(trackerOf(renamed, "w").goalValue, 65);
  assert.equal(renamed.goals, synced.goals);

  const changed = updateTracker(synced, "w", saveTrackerForm(opened, { ...opened, figures: { ...opened.figures, goalValue: "68" } }, null));
  assert.equal(goalOf(changed, "g1").target.value, 68);
  assert.equal(trackerOf(changed, "w").goalValue, 68);
});

test("the check-in rhythm the form shows is the one it leaves behind", () => {
  const s = schedule();
  const opened = openTrackerForm(s, trackerOf(s, "w"));
  assert.equal(opened.cadence, "weekly");
  // Unset, the rhythm follows the daily target, which would turn this one daily.
  const out = updateTracker(s, "w", saveTrackerForm(opened, { ...opened, figures: { ...opened.figures, dailyTarget: "3" } }, null));
  assert.equal(openTrackerForm(out, trackerOf(out, "w")).cadence, "weekly");
});

// ── Plans need an end date ──────────────────────────────────────────────────

test("a plan needs an end date that isn't before its start", () => {
  assert.equal(planEndDateError("2026-08-01", "2026-08-01"), null);
  assert.equal(planEndDateError("", "2026-08-01"), null);
  assert.match(planEndDateError("2026-08-01", ""), /Add an end date/);
  assert.match(planEndDateError("2026-08-01", undefined), /Add an end date/);
  for (const bad of ["YYYY-MM-DD", "ongoing", "2026-02-30"]) assert.match(planEndDateError("", bad), /Add an end date/);
  assert.match(planEndDateError("2026-08-02", "2026-08-01"), /before the start/);
});

test("a start date filled in for the user never lands after the end", () => {
  assert.equal(planStartOr("2026-08-05", "2026-01-01", "2026-09-01"), "2026-08-05");
  assert.equal(planStartOr("", "2026-01-01", "2026-09-01"), "2026-01-01");
  assert.equal(planStartOr("", "2026-10-01", "2026-09-01"), undefined);
  assert.equal(planStartOr("", undefined, "2026-09-01"), undefined);
});

test("every template makes a plan with a sound end date", () => {
  for (const template of TEMPLATES) {
    const made = applyTemplate(template)(emptySchedule()).plans[0];
    assert.equal(planEndDateError(made.startDate, made.endDate), null, template.title);
  }
});

const edit = (over = {}) => ({ title: "Cut", description: "", startDate: "2026-08-01", endDate: "2026-12-01", icon: "barbell", color: "emerald", goalId: "g1", ...over });

test("editing an undated plan asks for the date instead of inventing one", () => {
  const s = schedule({ plans: [plan("p1", { goalId: "g1" })] });
  assert.equal(updatePlan(s, "p1", edit({ endDate: "" })), s);
  assert.equal(updatePlan(s, "p1", edit({ endDate: "2026-07-01" })), s);
  assert.equal(updatePlan(s, "p1", edit()).plans[0].endDate, "2026-12-01");
});

test("dating a kept plan bounds its own tasks and leaves its routine's alone", () => {
  const own = { id: "a", title: "Weigh in", planId: "p1", startTime: "08:00 AM", endTime: "08:15 AM", activeFrom: "2026-08-01" };
  const kept = { ...own, id: "b", title: "Lift", planId: "", routineId: "rt_p1" };
  const base = emptySchedule();
  const s = schedule({
    plans: [plan("p1", { goalId: "g1", startDate: "2026-08-01" })],
    routines: [{ id: "rt_p1", title: "Cut", goalId: "g1" }],
    activities: { ...base.activities, monday: [own, kept] },
  });
  const out = updatePlan(s, "p1", edit({ startDate: "2026-08-10" }));
  assert.deepEqual([out.activities.monday[0].activeFrom, out.activities.monday[0].activeUntil], ["2026-08-10", "2026-12-01"]);
  assert.equal(out.activities.monday[1], kept);
  assert.equal(out.routines, s.routines);
});

/** Two milestones with three weeks between them: a race the user put on fixed days. */
function gappedMilestones() {
  const ms = (id, sortOrder, startDate, plannedDurationDays, plannedEndDate) => ({
    id, planId: "p1", title: id, sortOrder, startDate, plannedDurationDays, plannedEndDate, targetDate: plannedEndDate,
    estimatedDays: plannedDurationDays, status: "upcoming", completionStatus: "pending", linkedActivities: [], linkedTrackers: [], createdAt: OLD, updatedAt: OLD,
  });
  return [ms("base", 0, "2026-08-05", 7, "2026-08-11"), ms("race", 1, "2026-09-02", 7, "2026-09-08")];
}
const spans = (s) => s.milestones.map((m) => [m.id, m.startDate, m.plannedEndDate]);

test("saving a plan with nothing changed leaves every milestone as it was", () => {
  const s = schedule({ milestones: gappedMilestones() });
  assert.deepEqual(updatePlan(s, "p1", edit()).milestones, s.milestones);
  assert.deepEqual(updatePlan(s, "p1", edit({ title: "New name", endDate: "2027-01-01" })).milestones, s.milestones);
});

test("moving a plan's start moves every milestone by as many days, gaps and all", () => {
  const s = schedule({ milestones: gappedMilestones() });
  const later = updatePlan(s, "p1", edit({ startDate: "2026-08-04" }));
  assert.deepEqual(spans(later), [["base", "2026-08-08", "2026-08-14"], ["race", "2026-09-05", "2026-09-11"]]);
  assert.equal(later.milestones[1].targetDate, "2026-09-11");
  assert.deepEqual(spans(updatePlan(later, "p1", edit())), spans(s));
});

test("giving an undated plan a start, or clearing one, leaves its milestones where they are", () => {
  const undated = schedule({ plans: [plan("p1", { goalId: "g1", endDate: "2026-12-01" })], milestones: gappedMilestones() });
  assert.deepEqual(updatePlan(undated, "p1", edit()).milestones, undated.milestones);
  const dated = schedule({ milestones: gappedMilestones() });
  assert.deepEqual(updatePlan(dated, "p1", edit({ startDate: "" })).milestones, dated.milestones);
});

/** A plan's own tasks on two weekdays, each with its window. */
function planTasks() {
  const own = (id, over) => ({ id, title: id, planId: "p1", startTime: "08:00 AM", endTime: "08:15 AM", ...over });
  const daily = own("daily", { activeFrom: "2026-08-01", activeUntil: "2026-12-01" });
  const late = own("late", { activeFrom: "2026-11-01", activeUntil: "2026-12-01" });
  const early = own("early", { activeFrom: "2026-08-01", activeUntil: "2026-08-20" });
  const once = own("once", { recurrence: { type: "once", dateISO: "2026-11-16" }, activeFrom: "2026-08-01", activeUntil: "2026-12-01" });
  const routine = own("routine", { planId: "", routineId: "rt_p1", activeUntil: "2026-12-01" });
  return { ...emptySchedule().activities, monday: [daily, late, early, once, routine], tuesday: [daily, late] };
}
const untils = (s) => Object.fromEntries([...s.activities.monday.map((t) => [t.id, t.activeUntil]), ...s.activities.tuesday.map((t) => [`${t.id}2`, t.activeUntil])]);

test("a plan's tasks follow its end date later, and any other end stays", () => {
  const s = schedule({ activities: planTasks() });
  const short = updatePlan(s, "p1", edit({ endDate: "2026-10-01" }));
  assert.deepEqual(untils(short), {
    daily: "2026-10-01", late: "2026-10-01", early: "2026-08-20", once: "2026-10-01", routine: "2026-12-01", daily2: "2026-10-01", late2: "2026-10-01",
  });
  const long = updatePlan(short, "p1", edit({ endDate: "2027-01-01" }));
  assert.deepEqual(untils(long), {
    daily: "2027-01-01", late: "2027-01-01", early: "2026-08-20", once: "2027-01-01", routine: "2026-12-01", daily2: "2027-01-01", late2: "2027-01-01",
  });
  // The late task and the one-off are due again, and starts never move earlier.
  assert.equal(long.activities.monday[1].activeFrom, "2026-11-01");
  assert.equal(isTaskScheduledOn(short.activities.monday[3], "2026-11-16", true), false);
  assert.equal(isTaskScheduledOn(long.activities.monday[3], "2026-11-16", true), true);
  assert.equal(long.activities.monday[4], s.activities.monday[4]);
});

test("a run plan whose runs end later takes its own tasks along", () => {
  const inputs = { targetDistanceKm: 5, currentDistanceKm: 3, easyPaceSecPerKm: 400, weeks: 6, runDays: ["monday", "wednesday", "saturday"], startISO: "2026-08-03" };
  const now = "2026-08-01T08:00:00.000Z";
  const made = createRunPlan(emptySchedule(), inputs, {}, now);
  const plan = made.schedule.plans[0];
  const stretch = { id: "x", title: "Stretch", planId: plan.id, startTime: "08:00 AM", endTime: "08:15 AM", activeUntil: plan.endDate };
  const s = {
    ...made.schedule,
    activities: { ...made.schedule.activities, monday: [stretch] },
    plans: [{ ...plan, generator: { ...plan.generator, inputs: { ...inputs, weeks: 8 } } }],
  };
  const out = rebuildRunPlan(s, plan.id, "2026-08-01", now);
  assert.ok(out.plans[0].endDate > plan.endDate);
  assert.equal(out.activities.monday[0].activeUntil, out.plans[0].endDate);
});

// ── A plan changing goals ───────────────────────────────────────────────────

test("a plan's trackers and routine move with it, and the old finish line goes", () => {
  const s = schedule({
    progressTrackers: [weight, tracker("s"), tracker("own", { goalId: "g2" }), tracker("other", { planId: "p2" })],
    routines: [{ id: "rt_p1", title: "Cut", goalId: "g1" }, { id: "rt_p2", title: "Other", goalId: "g1" }],
  });
  const out = setPlanGoal(s, "p1", "g2");
  assert.equal(out.plans[0].goalId, "g2");
  assert.deepEqual(out.progressTrackers.map((t) => t.goalId), ["g2", "g2", "g2", "g1"]);
  assert.deepEqual(out.routines.map((r) => r.goalId), ["g2", "g1"]);
  assert.equal(goalOf(out, "g1").target, undefined);
  assert.deepEqual(out.events.map((e) => [e.type, e.entityId]), [["GOAL_UPDATED", "g1"]]);
  assert.equal(trackerOf(out, "w").goalValue, 70);
});

test("unlinking clears the links the same way; linking for the first time sets them", () => {
  const s = schedule({ routines: [{ id: "rt_p1", title: "Cut", goalId: "g1" }] });
  const off = setPlanGoal(s, "p1", undefined);
  assert.equal(off.plans[0].goalId, undefined);
  assert.deepEqual(off.progressTrackers.map((t) => t.goalId), [undefined, undefined]);
  assert.equal(off.routines[0].goalId, undefined);
  assert.equal(goalOf(off, "g1").target, undefined);
  const on = setPlanGoal(off, "p1", "g2");
  assert.deepEqual(on.progressTrackers.map((t) => t.goalId), ["g2", "g2"]);
  assert.equal(on.routines[0].goalId, "g2");
});

test("a finish line on a tracker that stays is kept, and no change is no edit", () => {
  const s = schedule({ progressTrackers: [{ ...weight, planId: "" }, tracker("s")] });
  const out = setPlanGoal(s, "p1", "g2");
  assert.deepEqual(goalOf(out, "g1").target, to70);
  assert.equal(planGoalChangeNote(s, "p1", "g2"), null);
  assert.equal(setPlanGoal(s, "p1", "g1"), s);
  assert.equal(setPlanGoal(s, "p1", "nope"), s);
});

test("the sheet can say beforehand which finish line goes", () => {
  const s = schedule();
  assert.match(planGoalChangeNote(s, "p1", "g2"), /"Get lean".*"Weight"/);
  assert.match(planGoalChangeNote(s, "p1", ""), /"Get lean".*"Weight"/);
  assert.equal(planGoalChangeNote(s, "p1", "g1"), null);
});

test("editing a plan moves its links too", () => {
  const out = updatePlan(schedule(), "p1", edit({ goalId: "" }));
  assert.equal(out.plans[0].goalId, undefined);
  assert.equal(trackerOf(out, "w").goalId, undefined);
  assert.equal(goalOf(out, "g1").target, undefined);
});

// ── Deleting a goal ─────────────────────────────────────────────────────────

test("deleteGoal clears the goal off plans, trackers and routines, keeping figures", () => {
  const lone = { ...weight, id: "lone", planId: "" };
  const s = schedule({
    progressTrackers: [weight, lone, tracker("x", { goalId: "g2" })],
    metricEntries: [{ id: "e1", planId: "", trackerId: "lone", value: 80, date: "2026-09-01" }],
    routines: [{ id: "r1", title: "Walk", goalId: "g1" }, { id: "r2", title: "Read", goalId: "g2" }],
  });
  const out = deleteGoal(s, "g1");
  assert.equal(out.plans[0].goalId, undefined);
  assert.deepEqual(out.progressTrackers.map((t) => t.goalId), [undefined, undefined, "g2"]);
  assert.deepEqual(out.routines.map((r) => r.goalId), [undefined, "g2"]);
  assert.equal(trackerOf(out, "w").goalValue, 70);
  // A tracker left with no goal and no plan, and what was logged on it, survives a reload.
  assert.equal(validateSchedule(out).success, true);
  const loaded = migrate(JSON.parse(JSON.stringify(out)));
  assert.equal(trackerOf(loaded, "lone")?.goalValue, 70);
  assert.equal(loaded.metricEntries.length, 1);
});

test("undo brings back the goal and every link to it", () => {
  const s = schedule({ routines: [{ id: "r1", title: "Walk", goalId: "g1" }] });
  const before = structuredClone(s);
  const after = stampSchedule(s, deleteGoal(s, "g1"), 1_000_000);
  const [restored] = popHistory(pushHistory([], s, HISTORY_LIMIT));
  const undone = stampSchedule(after, restored, 2_000_000);
  const { syncMeta, ...rest } = undone;
  delete before.syncMeta;
  assert.deepEqual(rest, before);
  for (const key of [[NS.goal, "g1"], [NS.plan, "p1"], [NS.tracker, "w"], [NS.routine, "r1"]]) {
    assert.equal(syncMeta.updated[entityKey(...key)], 2000);
  }
});

test("addTracker ignores a goal that doesn't exist", () => {
  const s = schedule();
  assert.equal(trackerOf(addTracker(s, tracker("n", { goalId: "nope" })), "n").goalId, "g1");
  assert.equal("goalId" in trackerOf(addTracker(s, tracker("n", { planId: "p9", goalId: "nope" })), "n"), false);
  assert.equal(trackerOf(addTracker(s, tracker("n", { goalId: "g2" })), "n").goalId, "g2");
});

// ── The assistant, and restoring ────────────────────────────────────────────

const build = (measure) => ({
  goal: { goalTitle: "Run a half marathon", planTitle: "Half", summary: "", weeks: 12, icon: "run" },
  prefs: { daysPerWeek: 3, partOfDay: "morning" }, milestones: [], tasks: [], startISO: "2026-12-14", ...(measure ? { measure } : {}),
});

test("a goal the assistant builds around a number finishes at that number", () => {
  const out = applyAssistantBuild(build({ label: "Longest run", unit: "km", start: 8, goal: 21 }))(emptySchedule());
  const [made] = out.progressTrackers;
  assert.deepEqual(out.goals[0].target, { kind: "metric", trackerId: made.id, value: 21, direction: "increase_good" });
  assert.deepEqual(trackerTarget(out, made), { value: 21, direction: "increase_good" });
  assert.equal(applyAssistantBuild(build())(emptySchedule()).goals[0].target, undefined);
});

test("adding back a tracker brings back the finish line it was", () => {
  const backup = schedule();
  const lost = { ...backup, goals: [goal("g1", { title: "Renamed" }), goal("g2")], progressTrackers: [tracker("s")] };
  const out = restoreMissing(lost, backup);
  assert.deepEqual(goalOf(out, "g1").target, to70);
  assert.equal(goalOf(out, "g1").title, "Renamed");
  // Set since: it stays. Cleared by hand, the tracker still there: stays cleared.
  const since = { ...lost, goals: [goal("g1", { target: { kind: "done" } }), goal("g2")] };
  assert.deepEqual(goalOf(restoreMissing(since, backup), "g1").target, { kind: "done" });
  const cleared = { ...backup, goals: [goal("g1"), goal("g2")] };
  assert.equal(restoreMissing(cleared, backup), cleared);
});

test("adding back a deleted goal links its finish line's tracker again", () => {
  const backup = schedule();
  const gone = deleteGoal(backup, "g1");
  const out = restoreMissing(gone, backup);
  assert.deepEqual(goalOf(out, "g1").target, to70);
  assert.equal(trackerOf(out, "w").goalId, "g1");
  assert.equal(trackerOf(out, "s"), trackerOf(gone, "s"));
  // Its figure changed since: what there is now stays, and the two agree.
  const at65 = restoreMissing(updateTracker(gone, "w", { goalValue: 65 }), backup);
  assert.deepEqual([goalOf(at65, "g1").target.value, trackerOf(at65, "w").goalValue], [65, 65]);
});

test("adding back a deleted goal leaves a tracker another goal has since taken", () => {
  const backup = schedule();
  const gone = deleteGoal(backup, "g1");
  const viaPlan = setPlanGoal(gone, "p1", "g2");
  for (const taken of [setGoalTarget(gone, "g2", to70), viaPlan]) {
    const out = restoreMissing(taken, backup);
    assert.equal(goalOf(out, "g1").target, undefined);
    assert.equal(trackerOf(out, "w"), trackerOf(taken, "w"));
    assert.equal(goalOf(out, "g2"), goalOf(taken, "g2"));
  }
});

test("only trackers on a listed plan have a plan page to be edited on", () => {
  const s = schedule({ plans: [plan("p1"), plan("p2", { convertedToRoutineId: "rt_p2" })] });
  assert.deepEqual(["p1", "p2", "p9", ""].map((planId) => hasPlanPage(s.plans, tracker("x", { planId }))), [true, false, false, false]);
});

test("deleting a tracker says first whose finish line goes", () => {
  const s = schedule();
  assert.match(deleteTrackerNote(s, "w"), /entries.*clears the target on "Get lean"/);
  assert.doesNotMatch(deleteTrackerNote(s, "s"), /clears the target/);
  assert.equal(goalOf(deleteTrackers(s, ["w"]), "g1").target, undefined);
});

test("an edit that isn't a figure keeps one a done goal hides", () => {
  const s = schedule({ goals: [goal("g1", { target: { kind: "done" } })] });
  assert.equal(trackerOf(updateTracker(s, "w", { title: "Mass", goalDirection: "decrease_good" }), "w").goalValue, 70);
});

test("plan dates an AI or a pasted schedule gives are kept only when they are real dates", () => {
  const plan = parseAIAction(JSON.stringify({ type: "create_plan", payload: { title: "Run", startDate: "2026-09-01", endDate: "ongoing" } }));
  assert.equal(plan.payload.startDate, "2026-09-01");
  assert.equal(plan.payload.endDate, undefined);
  const oneDay = parseAIAction(JSON.stringify({ type: "create_plan", payload: { title: "Race", startDate: "2026-09-01", endDate: "2026-09-01" } }));
  assert.equal(oneDay.payload.endDate, "2026-09-01", "a plan may start and end on one day, as the forms allow");
  const typed = parseSchedule("# Run\nStart: 2026-09-01\nEnd: whenever\nMonday\n- Jog 7:00 AM", []);
  assert.deepEqual([typed.plans[0].startDate, typed.plans[0].endDate], ["2026-09-01", undefined]);
});

test("a tracker figure an AI writes as text is read as a typed one is", () => {
  const figure = (goalValue) =>
    parseAIAction(JSON.stringify({ type: "add_tracker", payload: { title: "Weight", goalValue } })).payload.goalValue;
  assert.equal(figure("72,5"), 72.5);
  assert.equal(figure("72.5"), 72.5);
  assert.equal(figure(72.5), 72.5);
  assert.equal(figure("10,000"), undefined, "ten or ten thousand: left for the person to fill in");
  assert.equal(figure("lots"), undefined);
});
