/** Times in a pasted schedule are read the way people write them. */
import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/assistantSchedule.mjs";

const { parseSchedule } = await import("../packages/core/lib/scheduleParser.ts");
const read = (line) => {
  const task = parseSchedule(`Monday\n${line}`, []).days[0].tasks[0];
  return [task.title, task.startTime, task.endTime];
};

for (const [line, title, start, end] of [
  ["9-5pm Work", "Work", "9:00 AM", "5:00 PM"],
  ["11-1pm Lunch", "Lunch", "11:00 AM", "1:00 PM"],
  ["10-12pm Review", "Review", "10:00 AM", "12:00 PM"],
  ["1-3pm Study", "Study", "1:00 PM", "3:00 PM"],
  ["12-1pm Lunch", "Lunch", "12:00 PM", "1:00 PM"],
  ["6-7am Gym", "Gym", "6:00 AM", "7:00 AM"],
  ["10-6am Sleep", "Sleep", "10:00 PM", "6:00 AM"],
  ["11pm-7am Sleep", "Sleep", "11:00 PM", "7:00 AM"],
  ["9am-5pm Work", "Work", "9:00 AM", "5:00 PM"],
  ["6:00 - 7:00 Gym", "Gym", "6:00 AM", "7:00 AM"],
  ["9:00-5:00 Work", "Work", "9:00 AM", "5:00 PM"],
  ["11:30 to 1:00 Lunch", "Lunch", "11:30 AM", "1:00 PM"],
  ["14:00-15:30 Review", "Review", "2:00 PM", "3:30 PM"],
  ["22:00-06:00 Sleep", "Sleep", "10:00 PM", "6:00 AM"],
]) {
  test(line, () => assert.deepEqual(read(line), [title, start, end]));
}

test("numbers that aren't times stay in the title", () => {
  for (const line of ["Read pages 10-20", "Score 3:1", "Bible 3:16-18"]) assert.equal(read(line)[1], undefined, line);
});
