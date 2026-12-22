/**
 * Single tasks typed to the Assistant, and the card each should get.
 * The person and their week are in fixture.mjs (Tuesday 15 Dec 2026, 1pm).
 *
 * TASKS is for working on the reader. HELD is kept back: score it before and
 * after a change, but don't tune to its failures. Once you've read them, they
 * belong in TASKS and HELD needs new ones.
 *
 * expect, beyond the fields `say` checks (title, dateISO, startTime,
 * durationMinutes, categoryId; null means it must be left out):
 *  - goal: true        starts a new goal, not a task
 *  - ask: true         asks which one first, because two things were said
 *  - repeat: {...}     unit, interval and days; or perWeek for "3 times a week"
 *  - endBy: "18:00"    finishes by then
 *  - maxMinutes: 30    a sensible length when none was said
 *  - free: true        doesn't land on something already in their week
 */

const task = (split) => (id, text, expect) => ({ kind: "task", split, id: `${split}-${id}`, text, expect });
const t = task("dev");
const h = task("held");
const daily = { unit: "day", interval: 1 };

export const TASKS = [
  // A one-off that names an amount or a length
  t("pages", "read 20 pages", { title: /^read/i, categoryId: "c-read" }),
  t("easy-run", "45 minute easy run", { title: /easy run/i, durationMinutes: 45, categoryId: "c-run" }),
  t("exam", "study for the exam in 3 days, 2 hours", { title: /study/i, dateISO: "2026-12-18", durationMinutes: 120 }),
  t("write", "write for 30 minutes", { title: /^write/i, durationMinutes: 30 }),
  // …and goals that look like one
  t("goal-books", "read 20 books", { goal: true }),
  t("goal-daily", "read 20 pages a day", { goal: true }),
  t("goal-5k", "run 5k in 25 minutes", { goal: true }),
  t("goal-medit", "meditate 10 minutes a day for a month", { goal: true }),
  t("goal-exam", "pass the exam in 3 months", { goal: true }),
  // Ranges
  t("mock", "schedule a mock test on sunday 10 to 1", { title: /^mock test$/i, dateISO: "2026-12-20", startTime: "10:00", durationMinutes: 180 }),
  t("range-dash", "deep work block 2-4pm tomorrow", { title: /deep work/i, dateISO: "2026-12-16", startTime: "14:00", durationMinutes: 120, categoryId: "c-work" }),
  t("range-chapters", "read chapters 10 to 12 tomorrow", { title: /chapters 10 to 12/i, dateISO: "2026-12-16", categoryId: "c-read" }),
  // Finish by a time
  t("before-6", "finish the slides before 6pm today", { title: /^finish the slides$/i, dateISO: "2026-12-15", endBy: "18:00" }),
  t("by-5", "submit the report by 5pm tomorrow", { title: /^submit the report$/i, dateISO: "2026-12-16", endBy: "17:00" }),
  // Two things in one sentence
  t("two", "dentist tomorrow at 3pm and groceries at 6pm", { ask: true }),
  t("one-and", "lunch with mum and dad friday at 1", { title: /^lunch with mum and dad$/i, dateISO: "2026-12-18", startTime: "13:00" }),
  // Times a week
  t("swim-3", "add 3 sessions of swimming a week", { title: /^swimming$/i, repeat: { unit: "week", perWeek: 3 } }),
  t("mum-2", "remind me to call mum twice a week", { title: /^call mum$/i, repeat: { unit: "week", perWeek: 2 }, maxMinutes: 30 }),
  t("goal-gym-3", "go to the gym 3 times a week", { goal: true }),
  // Part of the day, clear of what's there
  t("medit", "add meditation every morning", { title: /^meditation$/i, repeat: daily, free: true, maxMinutes: 30 }),
  t("walk-morning", "add a walk tomorrow morning", { title: /^walk$/i, dateISO: "2026-12-16", free: true }),
  t("tonight", "guitar tonight for half an hour", { title: /^guitar$/i, dateISO: "2026-12-15", durationMinutes: 30, free: true }),
  // Hinglish days and times
  t("kal", "book train tickets kal subah 10 baje", { title: /^(book )?train tickets$/i, dateISO: "2026-12-16", startTime: "10:00" }),
  t("aaj", "aaj shaam 7 baje doctor", { title: /^doctor$/i, dateISO: "2026-12-15", startTime: "19:00" }),
  // Categories
  t("gym", "gym friday 7am for an hour", { title: /^gym$/i, dateISO: "2026-12-18", startTime: "07:00", durationMinutes: 60, categoryId: "c-str" }),
  t("run", "add a run tomorrow at 6am", { title: /^run$/i, dateISO: "2026-12-16", startTime: "06:00", categoryId: "c-run" }),
  t("spanish", "spanish homework saturday at 4", { title: /spanish homework/i, dateISO: "2026-12-19", startTime: "16:00", categoryId: "c-lang" }),
  t("errands", "run errands saturday at 11", { title: /^run errands$/i, dateISO: "2026-12-19", startTime: "11:00", categoryId: null }),
  t("book-table", "book a table for friday 8pm", { title: /table/i, dateISO: "2026-12-18", startTime: "20:00", categoryId: null }),
  t("call-gym", "call the gym tomorrow", { title: /^call the gym$/i, dateISO: "2026-12-16", categoryId: null, maxMinutes: 30 }),
  // Found by trying to break the rules above
  t("goal-reach", "get to 45 minutes of running", { goal: true }),
  t("goal-less", "spend 2 hours less on my phone", { goal: true }),
  t("goal-train", "train for a marathon 3 hours", { goal: true }),
  t("kal-ho", "kal ho na ho movie tonight", { title: /^kal ho na ho movie$/i, dateISO: "2026-12-15", free: true }),
  t("materials", "strength of materials exam on monday", { dateISO: "2026-12-21", categoryId: null }),
  t("gym-2-at-7", "gym twice a week at 7am", { title: /^gym$/i, startTime: "07:00", repeat: { unit: "week", perWeek: 2 }, categoryId: "c-str" }),
  t("before-date", "submit form before 25 dec", { title: /^submit form$/i, dateISO: "2026-12-25" }),
  // Already right
  t("bill", "remind me to pay the electricity bill on 25 dec", { title: /^pay the electricity bill$/i, dateISO: "2026-12-25", maxMinutes: 30 }),
  t("yoga", "add yoga every monday and thursday at 7am", { title: /^yoga$/i, startTime: "07:00", repeat: { unit: "week", interval: 1, days: ["monday", "thursday"] } }),
  // Held back until 22 December, when 21 of these 28 passed
  t("poems", "read 3 poems", { title: /^read 3 poems$/i, categoryId: "c-read" }),
  t("tempo", "20 minute tempo run", { title: /tempo run/i, durationMinutes: 20, categoryId: "c-run" }),
  t("revise", "revise physics for an hour and a half", { title: /revise physics/i, durationMinutes: 90 }),
  t("emails", "reply to emails, 25 minutes", { title: /^reply to emails$/i, durationMinutes: 25 }),
  t("prep-days", "prep for the interview in 2 days, 1 hour", { title: /interview/i, dateISO: "2026-12-17", durationMinutes: 60 }),
  t("goal-poems", "read 30 poems by march", { goal: true }),
  t("goal-pushups", "do 50 pushups in a row", { goal: true }),
  t("goal-savings", "save 20000 rupees in 4 months", { goal: true }),
  t("goal-cycle", "cycle 100 km a week", { goal: true }),
  t("class-range", "pottery class saturday 3 to 5:30", { title: /^pottery class$/i, dateISO: "2026-12-19", startTime: "15:00", durationMinutes: 150 }),
  t("range-am", "house cleaning sunday 9am-11am", { title: /^house cleaning$/i, dateISO: "2026-12-20", startTime: "09:00", durationMinutes: 120 }),
  t("ex-range", "solve questions 15 to 30 tomorrow", { title: /questions 15 to 30/i, dateISO: "2026-12-16" }),
  t("before-lunch", "pay the rent before 11am tomorrow", { title: /^pay the rent$/i, dateISO: "2026-12-16", endBy: "11:00" }),
  t("by-day", "return library books by thursday", { title: /^return library books$/i, dateISO: "2026-12-17" }),
  t("two-days", "vet on thursday at 5pm and barber on saturday at noon", { ask: true }),
  t("one-pair", "drinks with ravi and meera saturday 8pm", { title: /^drinks with ravi and meera$/i, dateISO: "2026-12-19", startTime: "20:00" }),
  t("sketch-3", "add sketching three times a week", { title: /^sketching$/i, repeat: { unit: "week", perWeek: 3 } }),
  t("dad-week", "remind me to text dad once a week", { title: /^text dad$/i, repeat: { unit: "week", perWeek: 1 }, maxMinutes: 30 }),
  t("weekdays", "add a standup every weekday at 9:15am", { title: /^standup$/i, startTime: "09:15", repeat: { unit: "week", interval: 1, days: ["monday", "tuesday", "wednesday", "thursday", "friday"] } }),
  t("breathing", "add breathing exercises every night", { title: /^breathing exercises$/i, repeat: daily, free: true, maxMinutes: 30 }),
  t("subah", "kal subah 7 baje yoga", { title: /^yoga$/i, dateISO: "2026-12-16", startTime: "07:00" }),
  t("somvar", "somvar ko 5 baje parents meeting", { title: /^parents meeting$/i, dateISO: "2026-12-21", startTime: "17:00" }),
  t("aadha", "aaj raat aadha ghanta padhna hai", { title: /padhna/i, dateISO: "2026-12-15", durationMinutes: 30 }),
  t("weights", "lift weights on monday at 6am", { title: /lift weights/i, dateISO: "2026-12-21", startTime: "06:00", categoryId: "c-str" }),
  t("french", "french grammar practice tomorrow 9pm", { title: /french grammar/i, dateISO: "2026-12-16", startTime: "21:00", categoryId: "c-lang" }),
  t("coding", "coding session sunday 4pm for 2 hours", { title: /coding/i, dateISO: "2026-12-20", startTime: "16:00", durationMinutes: 120, categoryId: "c-work" }),
  t("nose", "runny nose appointment tomorrow 4pm", { dateISO: "2026-12-16", startTime: "16:00", categoryId: null }),
  t("gym-bag", "buy a gym bag friday", { title: /gym bag/i, dateISO: "2026-12-18", categoryId: null }),
];

export const HELD = [
  h("chapter", "read 2 chapters", { title: /^read/i, categoryId: "c-read" }),
  h("jog", "30 min jog", { title: /jog/i, durationMinutes: 30, categoryId: "c-run" }),
  h("practise", "practise guitar for 40 minutes", { title: /guitar/i, durationMinutes: 40 }),
  h("study-gate", "study for gate in 2 days, 90 minutes", { title: /study/i, dateISO: "2026-12-17", durationMinutes: 90 }),
  h("goal-words", "write 50000 words", { goal: true }),
  h("goal-walk", "walk 30 minutes every day", { goal: true }),
  h("goal-10k", "run 10k under 55 minutes", { goal: true }),
  h("goal-learn", "learn python in 30 days, 1 hour a day", { goal: true }),
  h("goal-plank", "hold a plank for 5 minutes", { goal: true }),
  h("workshop", "workshop saturday 11 to 2", { title: /^workshop$/i, dateISO: "2026-12-19", startTime: "11:00", durationMinutes: 180 }),
  h("from-to", "add revision tomorrow from 6 to 8", { title: /^revision$/i, dateISO: "2026-12-16", startTime: "18:00", durationMinutes: 120 }),
  h("pages-range", "read pages 5 to 9 on friday", { title: /pages 5 to 9/i, dateISO: "2026-12-18", categoryId: "c-read" }),
  h("before-noon", "send the invoice before 12pm tomorrow", { title: /^send the invoice$/i, dateISO: "2026-12-16", endBy: "12:00" }),
  h("by-8", "finish packing by 8pm on friday", { title: /^finish packing$/i, dateISO: "2026-12-18", endBy: "20:00" }),
  h("two-times", "haircut saturday at 11am and lunch with a friend at 1pm", { ask: true }),
  h("two-comma", "standup at 9:30 tomorrow, design review at 4pm", { ask: true }),
  h("salt", "buy bread and milk tomorrow at 6pm", { title: /^buy bread and milk$/i, dateISO: "2026-12-16", startTime: "18:00", categoryId: null }),
  h("yoga-4", "schedule yoga 4 times a week", { title: /^yoga$/i, repeat: { unit: "week", perWeek: 4 } }),
  h("piano-2", "add two piano sessions per week", { title: /piano/i, repeat: { unit: "week", perWeek: 2 } }),
  h("goal-swim", "swim twice a week", { goal: true }),
  h("journal", "add journaling every evening", { title: /^journaling$/i, repeat: daily, free: true, maxMinutes: 30 }),
  h("stretch", "add stretching thursday morning", { title: /^stretching$/i, dateISO: "2026-12-17", free: true, maxMinutes: 30 }),
  h("clean", "clean the kitchen tomorrow evening", { title: /^clean the kitchen$/i, dateISO: "2026-12-16", free: true }),
  h("parso", "parso shaam 6 baje movie", { title: /^movie$/i, dateISO: "2026-12-17", startTime: "18:00" }),
  h("kal-raat", "kal raat 9 baje call with nani", { title: /call with nani/i, dateISO: "2026-12-16", startTime: "21:00" }),
  h("intervals", "interval run thursday at 6am", { title: /interval run/i, dateISO: "2026-12-17", startTime: "06:00", categoryId: "c-run" }),
  h("workout", "add a workout sunday at 9am", { title: /^workout$/i, dateISO: "2026-12-20", startTime: "09:00", categoryId: "c-str" }),
  h("novel", "read my novel tomorrow at 9pm", { title: /^read my novel$/i, dateISO: "2026-12-16", startTime: "21:00", categoryId: "c-read" }),
  h("work-party", "work party friday 8pm", { title: /work party/i, dateISO: "2026-12-18", startTime: "20:00", categoryId: null }),
  h("shoes", "buy running shoes on saturday", { title: /^buy running shoes$/i, dateISO: "2026-12-19", categoryId: null }),
  h("bank", "call the bank tomorrow at 11", { title: /^call the bank$/i, dateISO: "2026-12-16", startTime: "11:00", maxMinutes: 30 }),
  h("plants", "water the plants every other day", { title: /^water the plants$/i, repeat: { unit: "day", interval: 2 }, maxMinutes: 30 }),
  // Written after the 22 December fixes: 22 of these 24 passed first time. Both misses are fixed since, so new ones are due
  h("article", "read an article about climate", { title: /^read an? article|^read article/i, categoryId: "c-read" }),
  h("hill", "15 minute hill run", { title: /hill run/i, durationMinutes: 15, categoryId: "c-run" }),
  h("maths", "solve 10 maths problems", { title: /solve 10 maths problems/i }),
  h("tidy", "tidy my desk for 20 minutes", { title: /tidy/i, durationMinutes: 20 }),
  h("goal-headstand", "hold a headstand for 60 seconds", { goal: true }),
  h("goal-novel", "write a novel in 6 months", { goal: true }),
  h("goal-steps", "walk 10000 steps a day", { goal: true }),
  h("goal-chess", "win 5 chess games in a row", { goal: true }),
  h("range-eve", "badminton sunday 6-7:30pm", { title: /^badminton$/i, dateISO: "2026-12-20", startTime: "18:00", durationMinutes: 90 }),
  h("by-10", "send the contract by 10am thursday", { title: /^send the contract$/i, dateISO: "2026-12-17", endBy: "10:00" }),
  h("two-eve", "gym tomorrow at 7am and call mum at 9pm", { ask: true }),
  h("pair", "breakfast with sister and nephew sunday 9am", { title: /^breakfast with sister and nephew$/i, dateISO: "2026-12-20", startTime: "09:00" }),
  h("violin-4", "add violin four times a week", { title: /^violin$/i, repeat: { unit: "week", perWeek: 4 } }),
  h("floss", "add flossing every night", { title: /^flossing$/i, repeat: daily, maxMinutes: 30 }),
  h("ravivar", "ravivar ko subah 8 baje cricket", { title: /^cricket$/i, dateISO: "2026-12-20", startTime: "08:00" }),
  h("do-ghante", "kal do ghante padhai", { title: /^padhai$/i, dateISO: "2026-12-16", durationMinutes: 120 }),
  h("kapde", "aaj shaam 6:30 baje kapde dhona", { title: /^kapde dhona$/i, dateISO: "2026-12-15", startTime: "18:30" }),
  h("flight", "book flight tickets tomorrow at 1pm", { title: /^book flight tickets$/i, dateISO: "2026-12-16", startTime: "13:00", categoryId: null }),
  h("german", "german vocab thursday 9pm", { title: /german vocab/i, dateISO: "2026-12-17", startTime: "21:00", categoryId: "c-lang" }),
  h("leetcode", "leetcode practice saturday 5pm", { title: /leetcode/i, dateISO: "2026-12-19", startTime: "17:00", categoryId: "c-work" }),
  h("french-food", "french restaurant friday 8pm", { title: /french restaurant/i, dateISO: "2026-12-18", startTime: "20:00", categoryId: null }),
  h("squats", "squats and lunges friday 6am", { title: /squats and lunges/i, dateISO: "2026-12-18", startTime: "06:00", categoryId: "c-str" }),
  h("runway", "watch project runway tonight", { title: /project runway/i, dateISO: "2026-12-15", categoryId: null }),
  h("medicine", "remind me to take my medicine every day at 9am", { title: /take my medicine/i, startTime: "09:00", repeat: daily, maxMinutes: 30 }),
];
