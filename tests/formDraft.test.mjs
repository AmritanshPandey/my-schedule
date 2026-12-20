import test from "node:test";
import assert from "node:assert/strict";
import { followSaved } from "../packages/core/lib/formDraft.ts";

const saved = { title: "Sample race", description: "Run it", targets: { pace: "5" }, amount: "7", unit: "days" };

test("a field the user changed keeps what they typed", () => {
  const typed = { ...saved, title: "My title" };
  assert.equal(followSaved(typed, saved, { ...saved, title: "Renamed elsewhere" }).title, "My title");
});

test("a field the user left alone takes the newly saved value", () => {
  const typed = { ...saved, title: "My title" };
  assert.equal(followSaved(typed, saved, { ...saved, description: "Changed elsewhere" }).description, "Changed elsewhere");
});

test("entries in a record are followed one by one", () => {
  const typed = { ...saved, targets: { pace: "6", gone: "1" } };
  const before = { ...saved, targets: { pace: "5", gone: "1" } };
  const after = { ...saved, targets: { pace: "4", added: "9" } };
  assert.deepEqual(followSaved(typed, before, after).targets, { pace: "6", added: "9" });
});

test("fields that only mean something together are kept or followed together", () => {
  const after = { ...saved, amount: "2", unit: "weeks" };
  const pairs = [["amount", "unit"]];
  const typed = followSaved({ ...saved, amount: "10" }, saved, after, pairs);
  assert.deepEqual([typed.amount, typed.unit], ["10", "days"]);
  const untouched = followSaved(saved, saved, after, pairs);
  assert.deepEqual([untouched.amount, untouched.unit], ["2", "weeks"]);
});
