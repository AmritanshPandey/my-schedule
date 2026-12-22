/**
 * Worked example plans, for the Assistant's plan builder to refer to.
 *
 * Apple's on-device model is small and follows what it's shown: given a guitar
 * guide it plans guitar well, and given nothing for "wake up at 6" it plans a
 * run. So each common goal has an example here, found by its words
 * (planExampleFor), and only that one goes into the prompts.
 *
 * An example fits itself to the person before the model sees it: checkpoints
 * are spread over their plan's length and carry their own numbers ({n}), and
 * sessions are shared out over the days they offered.
 *
 * To add one: put it before any broader example its words also match, keep to
 * 3-5 checkpoints they can tell they reached, and name sessions after what
 * they do. tests/planExamples.test.mjs checks the shape of every entry.
 *
 * Pacing follows published advice where there is some: NHS Couch to 5K (9
 * weeks, 3 runs a week), WHO activity guidelines (150-300 minutes a week and
 * strength on 2 days), NHS stop-smoking advice (first 28 days), Sleep
 * Foundation (15-minute steps, fixed wake time), Cambridge guided learning
 * hours (about 100 for A1, 200 for A2), habit studies (about two months, with a
 * wide spread) and Dunlosky 2013 (practice tests and spaced revision). The
 * rest is ordinary coaching practice, not a source to quote.
 *
 * Pure and React-free.
 */

import type { PlanCategory } from "../scheduleTypes";

/** Name, share of the week's sessions, minutes at the start, minutes at the end. 0 minutes: not in that part of the plan. */
export type ExampleSession = readonly [title: string, share: number, early: number, late: number];

export interface PlanExample {
  id: string;
  category: PlanCategory;
  match: RegExp;
  /** A usual length, for when they gave no deadline. */
  weeks: number;
  /** What to count, when progress can be counted. */
  measure?: string;
  /** The unit {n} counts in, with an example start and goal. */
  count?: { unit: RegExp; from: number; to: number };
  /** In order; the last is the goal. {n}: how far along they'd be, in their numbers. */
  checkpoints: readonly string[];
  sessions: readonly ExampleSession[];
  /** How it builds up, and its safe limits. */
  build: string;
  /** Eases off just before the day: a race, an exam. */
  taper?: boolean;
}

const KM = /^(km|kms|k|kilomet(er|re)s?)$/i;
const KG = /^(kg|kgs|kilos?|kilograms?)$/i;
const REPS = /^(reps?|pull-?ups?|push-?ups?|chin-?ups?|squats?)$/i;
const RUPEES = /^(₹|rs\.?|inr|rupees?)$/i;

const FITNESS: PlanExample[] = [
  {
    id: "marathon", category: "fitness", weeks: 20, taper: true,
    match: /\b(?<!half[- ])(?<!\d ?km? )(marathon|42 ?k)\b/i,
    measure: "Longest run in km, from their longest run now to 42.2.",
    count: { unit: KM, from: 12, to: 42.2 },
    checkpoints: ["Long run of 16 km", "Long run of 22 km", "Long run of 28 km", "Long run of 32 km", "Finish the marathon"],
    sessions: [["Easy run", 3, 40, 60], ["Long run", 1, 90, 180], ["Strength for runners", 1, 25, 30]],
    build: "Most running is easy. The long run grows 1-2 km a week with an easier week every fourth, tops out near 32 km, and drops for the last 2-3 weeks.",
  },
  {
    id: "half-marathon", category: "fitness", weeks: 14, taper: true,
    match: /\b(half[- ]?marathon|21 ?k)\b/i,
    measure: "Longest run in km, from their longest run now to 21.1.",
    count: { unit: KM, from: 6, to: 21.1 },
    checkpoints: ["Long run of {n} km", "Long run of {n} km", "Long run of {n} km", "Finish the half marathon"],
    sessions: [["Easy run", 2, 30, 45], ["Long run", 1, 50, 120], ["Strength for runners", 1, 20, 30]],
    build: "Keep most running easy. The long run grows about 1 km a week, and the last week is light.",
  },
  {
    id: "10k", category: "fitness", weeks: 10, taper: true,
    match: /^(?!.*\b(cycl|bik|rid|steps|walk|swim)\w*).*\b10 ?(k|kms?)\b/i,
    measure: "Longest run in km, from their longest run now to 10.",
    count: { unit: KM, from: 4, to: 10 },
    checkpoints: ["Run {n} km without stopping", "Run {n} km without stopping", "Run {n} km without stopping", "Run {n} km without stopping"],
    sessions: [["Easy run", 2, 25, 35], ["Long run", 1, 35, 65], ["Tempo or interval run", 1, 0, 30]],
    build: "One long run a week, about 1 km longer each time. Add faster running only once 5 km feels comfortable.",
  },
  {
    id: "first-5k", category: "fitness", weeks: 9, taper: true,
    match: /\b(5 ?k|5 ?kms?|couch to|start(ing)? (running|jogging)|(start|begin|learn) to (run|jog)|run(ning)? (without stopping|regularly|every|daily)|go(ing)? (running|jogging))\b/i,
    measure: "Longest run in km, from their longest run now to 5.",
    count: { unit: KM, from: 1, to: 5 },
    checkpoints: ["Run {n} km without stopping", "Run {n} km without stopping", "Run {n} km without stopping", "Run {n} km without stopping"],
    sessions: [["Run-walk", 2, 25, 0], ["Easy run", 2, 0, 30], ["Long run", 1, 25, 40]],
    build: "3 runs a week with a rest day between. Start with 1 minute running and 2 minutes walking, then lengthen the runs until 30 minutes is non-stop.",
  },
  {
    id: "faster-run", category: "fitness", weeks: 8, taper: true,
    match: /\b(run|5 ?k|10 ?k|mile|marathon)\b.*\b(faster|under \d|(in|to|within) \d+ min\w*|personal best|pb)\b|\b(mile|5 ?k|10 ?k|running) (time|pace)\b/i,
    measure: "Finish time in minutes for the distance, going down.",
    checkpoints: ["Run 4 x 1 km at goal pace", "Run half the distance at goal pace", "Run three quarters of it at goal pace", "Run the distance in the goal time"],
    sessions: [["Easy run", 2, 35, 45], ["Interval run", 1, 30, 40], ["Tempo run", 1, 25, 40]],
    build: "Only one or two fast sessions a week, never on days in a row. The last week is light.",
  },
  {
    id: "cycling", category: "fitness", weeks: 12, taper: true,
    match: /\b(cycl(e|ing)|bike|biking|bicycle|century ride)\b/i,
    measure: "Longest ride in km, from their longest ride now to the goal.",
    count: { unit: KM, from: 20, to: 80 },
    checkpoints: ["Ride {n} km in one go", "Ride {n} km in one go", "Ride {n} km in one go", "Ride {n} km in one go"],
    sessions: [["Easy ride", 2, 40, 60], ["Long ride", 1, 75, 180], ["Hill ride", 1, 0, 45]],
    build: "The long ride grows 10-15% a week. Practise eating and drinking on the bike once rides pass 90 minutes.",
  },
  {
    id: "swimming", category: "fitness", weeks: 12,
    match: /\b(swim|swimming|swimmer|freestyle)\b/i,
    measure: "Metres swum without stopping, only if they gave a distance.",
    checkpoints: ["Float and glide for 10 seconds", "Swim 10 metres with breathing", "Swim one full length", "Swim 100 metres without stopping"],
    sessions: [["Swim lesson", 1, 45, 45], ["Breathing and kick drills", 1, 30, 30], ["Swim lengths", 1, 0, 45]],
    build: "Learn with a coach or in shallow water with a lifeguard, never alone. Breathing first, then kick, then arms, then distance.",
  },
  {
    id: "trek", category: "fitness", weeks: 12, taper: true,
    match: /\b(trek\w*|hik(e|ing)|base camp|climb (a |the )?(mountain|hill|fort)|summit|kedarnath|kailash)\b/i,
    measure: "Longest walk in km with a loaded bag.",
    count: { unit: KM, from: 5, to: 15 },
    checkpoints: ["Walk {n} km without a break", "Climb 30 floors in one session", "Walk {n} km with a 5 kg bag", "Do a full practice trek with the packed bag"],
    sessions: [["Brisk walk", 2, 40, 60], ["Stair climbing", 1, 20, 45], ["Leg and core strength", 1, 30, 40], ["Long walk with bag", 1, 0, 150]],
    build: "Legs and lungs first, then add the bag, never more than a tenth of body weight at a time. Wear in the shoes. Above 3,000 m, ask a doctor about altitude.",
  },
  {
    id: "steps", category: "fitness", weeks: 8,
    match: /\b(steps|walk(s|ing)?)\b(?!.*\bdog\b)/i,
    measure: "Steps a day, from their usual day now to the goal.",
    count: { unit: /^steps?$/i, from: 4000, to: 10000 },
    checkpoints: ["Walk {n} steps a day for a week", "Walk {n} steps a day for a week", "Walk {n} steps a day for a week", "Walk {n} steps a day for 2 weeks"],
    sessions: [["Brisk walk", 4, 20, 45], ["Walk after dinner", 2, 10, 25], ["Long weekend walk", 1, 30, 60]],
    build: "Add about 1,000 steps a day every week or two. Fix the walks to meals or the commute so they happen.",
  },
  {
    id: "pull-ups", category: "fitness", weeks: 12,
    match: /\b(pull[- ]?ups?|chin[- ]?ups?|muscle[- ]?ups?)\b/i,
    measure: "Most reps in one set, from now to the goal.",
    count: { unit: REPS, from: 1, to: 10 },
    checkpoints: ["Do {n} pull-ups in a row", "Do {n} pull-ups in a row", "Do {n} pull-ups in a row", "Do {n} pull-ups in a row"],
    sessions: [["Pull-up sets", 2, 25, 40], ["Negatives and hangs", 1, 20, 25], ["Rows and core", 1, 25, 35]],
    build: "A rest day between pulling sessions. Slow negatives until there are 3 clean reps, then more sets, then more reps.",
  },
  {
    id: "push-ups", category: "fitness", weeks: 8,
    match: /\b(push[- ]?ups?|press[- ]?ups?|plank|sit[- ]?ups?|dips)\b/i,
    measure: "Most reps in one set, from now to the goal.",
    count: { unit: REPS, from: 5, to: 40 },
    checkpoints: ["Do {n} push-ups in a row", "Do {n} push-ups in a row", "Do {n} push-ups in a row", "Do {n} push-ups in a row"],
    sessions: [["Push-up sets", 2, 15, 30], ["Core and plank", 1, 15, 25], ["Shoulder and back strength", 1, 20, 30]],
    build: "Raise the hands on a table if full ones are hard. Stop 2 reps short of failing, and add 1-2 reps a session.",
  },
  {
    id: "body-skill", category: "fitness", weeks: 16,
    match: /\b(handstand|headstand|splits|flexib\w*|stretching|touch my toes|backbend|calisthenics|planche|l-sit|cartwheel)\b/i,
    checkpoints: ["Hold the easiest version for 30 seconds", "Hold it with light support for 30 seconds", "Hold it for 5 seconds without support", "Hold it for 15 seconds, 3 times in a row"],
    sessions: [["Mobility and stretching", 2, 15, 20], ["Skill practice at the wall", 2, 15, 30], ["Core and shoulder strength", 1, 25, 35]],
    build: "Short, frequent practice when fresh. Warm up wrists, shoulders and hips first, and never force a stretch.",
  },
  {
    id: "lift", category: "fitness", weeks: 12,
    match: /\b(bench( press)?|squat|deadlift|overhead press|1 ?rm|powerlift\w*)\b/i,
    measure: "Best weight for one good set, in kg, from now to the goal.",
    count: { unit: KG, from: 50, to: 80 },
    checkpoints: ["Lift {n} kg for 3 clean reps", "Lift {n} kg for 3 clean reps", "Lift {n} kg for 2 clean reps", "Lift {n} kg"],
    sessions: [["Heavy strength day", 1, 45, 60], ["Volume strength day", 1, 45, 60], ["Accessory strength work", 1, 30, 45]],
    build: "Add 1-2.5 kg at a time, only after every rep was clean. Rest 48 hours between sessions for the same muscles, and use a spotter for heavy sets.",
  },
  {
    id: "muscle", category: "fitness", weeks: 16,
    match: /\b(muscles?|bulk|gain (\d+ ?)?(kg|kgs|kilos?|weight)|put on weight|biceps|abs|six[- ]?pack|get (strong|stronger)|build (up )?(my )?strength|strength training|weights|gym)\b/i,
    measure: "Body weight in kg, only if they want to gain a number.",
    count: { unit: KG, from: 60, to: 64 },
    checkpoints: ["Train 3 times a week for 3 weeks", "Add 5 kg to the squat and row", "Do 10 clean push-ups in every session", "Train 3 times a week for 12 weeks"],
    sessions: [["Full body strength", 2, 40, 60], ["Upper body strength", 1, 0, 50], ["Weekly protein meal prep", 1, 30, 45]],
    build: "2-4 sessions a week with a rest day between. Learn the movements light, then add a rep or a little weight each week. Gain at most 0.25-0.5 kg a week.",
  },
  {
    id: "sport", category: "fitness", weeks: 10,
    match: /\b(sports? (league|team|club)|badminton|tennis|cricket|football|soccer|basketball|volleyball|squash|table tennis|ping pong|pickleball|hockey|kabaddi|bowling|batting|golf|skating|serve)\b/i,
    checkpoints: ["Rally 20 shots without a miss", "Land 8 of 10 serves where aimed", "Win a practice game", "Win a match against someone better"],
    sessions: [["Skill drills", 1, 40, 60], ["Footwork and agility", 1, 20, 30], ["Practice match", 1, 45, 75]],
    build: "Work on one weakness at a time: drill it early in the week, use it in a match at the end. Warm up shoulders, knees and ankles.",
  },
  {
    id: "martial-art", category: "fitness", weeks: 16,
    match: /\b(boxing|kickboxing|karate|taekwondo|judo|mma|krav maga|jiu[- ]?jitsu|martial arts?|self[- ]?defen[cs]e|kalaripayattu)\b/i,
    checkpoints: ["Do the stance and basic moves without prompts", "Finish 3 rounds of drills", "Hold a light round with a partner", "Pass the first grading or full test round"],
    sessions: [["Martial arts class", 2, 60, 60], ["Technique practice", 1, 20, 35], ["Conditioning workout", 1, 20, 35]],
    build: "Learn with a coach. Technique before power, and light contact only after the basics.",
  },
  {
    id: "yoga", category: "fitness", weeks: 8,
    match: /\b(yoga|surya ?namaskar|sun salutations?|asanas?|pilates)\b/i,
    measure: "Rounds or minutes a session, only if they gave a number.",
    checkpoints: ["Practise 5 days in one week", "Do 4 rounds of surya namaskar without a pause", "Practise 6 days a week for 4 weeks", "Do 12 rounds of surya namaskar without a pause"],
    sessions: [["Surya namaskar", 4, 10, 25], ["Standing and balance poses", 1, 20, 30], ["Breathing and relaxation", 1, 10, 15]],
    build: "Same time every day, before breakfast. Add one or two rounds a week, and stop at a stretch, never at pain.",
  },
  {
    id: "dance", category: "fitness", weeks: 20,
    match: /\b(danc(e|es|ing|er)|bharatanatyam|bharatnatyam|kathak|odissi|kuchipudi|salsa|zumba|hip[- ]?hop|bhangra|garba|ballet|choreograph\w*)\b/i,
    checkpoints: ["Hold the basic posture for a full song", "Do the first set of steps in time", "Dance one short piece from memory", "Perform a full piece for someone"],
    sessions: [["Dance class", 1, 60, 60], ["Basic steps practice", 2, 20, 35], ["Practise a full piece", 1, 0, 40]],
    build: "Posture and rhythm first, slowly, then speed. Practise the last class's steps within two days. Classical forms take years, so plan for a first piece.",
  },
  {
    id: "after-baby", category: "health", weeks: 12,
    match: /\b(postpartum|postnatal|after (the |my |having a )?(baby|pregnancy|delivery|c[- ]?section)|pregnan\w*|prenatal)\b/i,
    checkpoints: ["Get the doctor's OK to exercise", "Walk 20 minutes, 4 days in a week", "Do pelvic floor and core work for 3 weeks", "Do 3 full workouts in a week without pain"],
    sessions: [["Gentle walk", 3, 15, 35], ["Pelvic floor and breathing", 2, 10, 15], ["Light full body strength", 1, 0, 30]],
    build: "Only after the doctor says yes. Start gently, no jumping or heavy lifting early, and stop for pain or bleeding.",
  },
  {
    id: "pain-posture", category: "health", weeks: 8,
    match: /\b(back pain|neck pain|knee pain|posture|slouch\w*|stiff\w*|physio\w*|rehab)\b/i,
    checkpoints: ["Do the exercises 5 days in one week", "Sit through a work day with hourly breaks", "Do the exercises for 4 weeks", "Go a full week without the usual ache"],
    sessions: [["Mobility and stretching", 3, 10, 15], ["Back and core strength", 2, 15, 25], ["Easy walk", 1, 20, 30]],
    build: "Gentle and often. If pain is strong, spreading, or lasts, see a doctor or physio before starting.",
  },
  {
    id: "stamina", category: "fitness", weeks: 10,
    match: /\b(stamina|endurance|cardio|get (fit|fitter|in shape|active)|fitness|exercis(e|ing)|work ?out|working out)\b/i,
    checkpoints: ["Exercise 3 times a week for 2 weeks", "Walk 5 km in under 55 minutes", "Do 15 push-ups and a 45-second plank", "Move for 150 minutes a week, 4 weeks in a row"],
    sessions: [["Brisk walk", 2, 25, 45], ["Full body strength", 2, 20, 40], ["Cardio workout", 1, 0, 35]],
    build: "Start shorter than feels necessary. Work up to 150 minutes a week with strength on 2 days.",
  },
];

const HEALTH: PlanExample[] = [
  {
    id: "weight-loss", category: "health", weeks: 14,
    match: /\b(lose|losing|drop|shed|reduce|cut)\b.*\b(weight|kgs?|kilos?|pounds|lbs|fat|belly|tummy|inches)\b|\b(weight loss|fat loss|slim down|get lean)\b|\bfrom \d+ ?(kgs?|kilos?)? to \d+ ?(kgs?|kilos?)\b/i,
    measure: "Body weight in kg, from their weight now to their goal weight.",
    count: { unit: KG, from: 80, to: 74 },
    checkpoints: ["Weigh {n} kg", "Weigh {n} kg", "Weigh {n} kg", "Weigh {n} kg"],
    sessions: [["Brisk walk", 2, 30, 45], ["Full body strength", 1, 30, 45], ["Weekly meal prep", 1, 45, 60]],
    build: "Slow and steady, about 0.5 kg a week and never more than 1. Plan home meals with protein and vegetables.",
  },
  {
    id: "wake-early", category: "routine", weeks: 6,
    match: /\b(wak(e|ing) up|get(ting)? up|early riser|morning person|5 ?am club|up (at|by) [4-8])\b/i,
    checkpoints: ["Wake up 30 minutes earlier for 5 days", "Wake up an hour earlier for 5 days", "Wake up at the goal time for a week", "Wake up at the goal time for 2 weeks"],
    sessions: [["Wind-down and lights out", 3, 30, 30], ["Morning light walk", 3, 15, 20], ["Set out clothes and alarm", 1, 10, 10]],
    build: "Move the alarm 15-30 minutes earlier every few days, and bedtime with it, so sleep stays 7-9 hours. Same time on weekends.",
  },
  {
    id: "sleep", category: "health", weeks: 6,
    match: /\b(sleep\w*|bed ?time|in bed by|to bed|insomnia|night owl)\b/i,
    checkpoints: ["Go to bed 30 minutes earlier for 5 nights", "Keep screens off in the last hour for a week", "Go to bed by the goal time for a week", "Go to bed by the goal time for 2 weeks"],
    sessions: [["Wind-down routine", 4, 30, 30], ["Screens off", 2, 20, 45], ["Morning light walk", 1, 15, 20]],
    build: "Move bedtime 15-30 minutes earlier at a time and keep one wake-up time all week. No caffeine after lunch. If sleep stays bad for a month, see a doctor.",
  },
  {
    id: "quit-smoking", category: "health", weeks: 12,
    match: /\b(smok\w*|cigarettes?|vap(e|ing)|tobacco|gutk[ah]a|nicotine|bidi)\b/i,
    measure: "Cigarettes a day, from now down to 0.",
    count: { unit: /^cig\w*$/i, from: 10, to: 0 },
    checkpoints: ["Set a quit date and tell 2 people", "Go 7 days without smoking", "Go 4 weeks without smoking", "Go 8 weeks without smoking"],
    sessions: [["Craving walk", 3, 10, 20], ["Log triggers and cravings", 2, 10, 10], ["Call a support person", 1, 15, 15]],
    build: "Pick a quit date in the first two weeks. The first days are hardest, and 28 days makes lasting success far likelier. A doctor can add nicotine patches or gum.",
  },
  {
    id: "drink-less", category: "health", weeks: 8,
    match: /\b(alcohol|drinking less|drink less(?! (tea|coffee|soda|cola))|quit drinking|stop drinking|sober|beers?|whisky|dry january)\b/i,
    checkpoints: ["Have 3 alcohol-free days in a week", "Have 5 alcohol-free days in a week", "Get through a party without a drink", "Go 4 weeks at the goal"],
    sessions: [["Alcohol-free evening plan", 3, 30, 45], ["Log drinks and triggers", 1, 10, 10], ["Evening walk", 2, 20, 30]],
    build: "Cut down in steps. Anyone who drinks heavily every day should see a doctor before stopping, because stopping suddenly can be dangerous.",
  },
  {
    id: "water", category: "health", weeks: 6,
    match: /\b(water|hydrat\w*)\b(?!.*\b(plants?|garden|colou?r|fast))/i,
    measure: "Litres a day, from now to the goal.",
    count: { unit: /^(l|lit(re|er)s?)$/i, from: 1, to: 2.5 },
    checkpoints: ["Drink {n} litres a day for 5 days", "Drink {n} litres a day for a week", "Drink {n} litres a day for 2 weeks"],
    sessions: [["Fill and set out bottles", 5, 10, 10], ["Water check at lunch", 2, 10, 10]],
    build: "Add a glass at a fixed moment: on waking, with meals, mid-afternoon. Spread it over the day. With kidney or heart trouble, ask a doctor how much.",
  },
  {
    id: "eat-better", category: "health", weeks: 8,
    match: /\b(eat(ing)? (healthy|healthier|better|clean|less|more)|diet|sugar|junk( food)?|protein|vegetables|veggies|fruits?|healthy weight|vegan|vegetarian|calories|snack\w*|sweets|fried|gut health)\b/i,
    checkpoints: ["Eat a home-cooked lunch 4 days in a week", "Have vegetables at 2 meals a day for a week", "Go 10 days without the food they're cutting", "Eat as planned 6 days a week for 3 weeks"],
    sessions: [["Weekly meal plan and groceries", 1, 45, 45], ["Meal prep", 2, 40, 60], ["Log the day's meals", 2, 10, 10]],
    build: "Change one meal at a time and swap foods, don't just remove them. No fasting or skipped meals. With diabetes or another condition, follow the doctor's advice.",
  },
  {
    id: "blood-numbers", category: "health", weeks: 12,
    match: /\b(cholesterol|blood pressure|bp|blood sugar|diabet\w*|hba1c|heart health)\b/i,
    checkpoints: ["See the doctor and agree a target", "Walk 30 minutes, 5 days in a week", "Cook low-salt, low-sugar dinners for 3 weeks", "Repeat the test and review it with the doctor"],
    sessions: [["Brisk walk", 3, 25, 40], ["Full body strength", 1, 20, 35], ["Weekly meal plan and groceries", 1, 45, 45]],
    build: "Alongside the doctor's treatment, never instead of it, and no change to medicines alone.",
  },
  {
    id: "meditation", category: "health", weeks: 8,
    match: /\b(meditat\w*|mindful\w*|vipassana|breathwork|pranayam\w*|breathing)\b/i,
    measure: "Minutes a day, only if they gave a number.",
    count: { unit: /^min(ute)?s?$/i, from: 5, to: 20 },
    checkpoints: ["Meditate 5 days in one week", "Meditate {n} minutes without checking the time", "Meditate 6 days a week for 4 weeks", "Meditate {n} minutes a day for 2 weeks"],
    sessions: [["Guided meditation", 4, 5, 15], ["Breathing practice", 2, 5, 10], ["Silent sitting", 1, 0, 20]],
    build: "Same place and time each day. Start with 5 minutes and add a minute or two a week. A missed day is fine, two in a row isn't.",
  },
  {
    id: "stress", category: "health", weeks: 8,
    match: /\b(stress\w*|anxi\w*|calmer?|overthink\w*|burn ?out|angry|anger|temper|mood|mental health|worry\w*|relax)\b/i,
    checkpoints: ["Name the 3 biggest triggers", "Do the breathing practice 5 days in a week", "Use it in the moment 3 times in a week", "Keep the routine for 4 weeks"],
    sessions: [["Breathing practice", 3, 10, 15], ["Evening journal", 2, 10, 15], ["Walk outdoors", 2, 20, 35]],
    build: "Small daily practice beats a long weekly one. If it gets in the way of work, sleep or eating, talk to a doctor or counsellor too.",
  },
  {
    id: "journal", category: "routine", weeks: 8,
    match: /\b(journal\w*|diary|gratitude|morning pages)\b/i,
    checkpoints: ["Write 5 days in one week", "Fill 15 pages", "Write 6 days a week for 4 weeks", "Write 6 days a week for 8 weeks"],
    sessions: [["Evening journal", 5, 10, 15], ["Weekly look back", 1, 15, 20]],
    build: "Two or three lines count. Keep the notebook where they'll sit, and use one question on days with nothing to say.",
  },
  {
    id: "screen-time", category: "health", weeks: 6,
    match: /\b(screen[- ]?time|(less|off|reduce|cut|stop|quit|limit|addict\w*)\b.*\b(phone|screens?|social media|instagram|reels|youtube|scrolling|gaming|netflix)|doom ?scroll\w*|digital detox|scrolling)\b/i,
    measure: "Hours of screen time a day, from now down to the goal.",
    checkpoints: ["Keep the phone out of the bedroom for a week", "Cut an hour a day for a week", "Have one phone-free evening every week for 3 weeks", "Stay at the goal for 2 weeks"],
    sessions: [["Phone-free reading", 3, 20, 40], ["Phone-free walk", 2, 20, 30], ["Check screen time and app limits", 1, 10, 10]],
    build: "Cut 30-60 minutes a day each phase. Put something better in the gap, and remove the worst apps from the home screen first.",
  },
  {
    id: "break-habit", category: "health", weeks: 8,
    match: /\b(stop|quit|break|give up|get rid of)\b.*\b(biting|nails?|picking|hair pulling|procrastinat\w*|swearing|snoozing|impulse|habit|gambling|porn|coffee|tea|caffeine|soda|cola)\b/i,
    checkpoints: ["Log every time it happens for a week", "Swap in another action 5 times in a week", "Go 7 days without it", "Go 4 weeks with at most one slip"],
    sessions: [["Log triggers", 3, 10, 10], ["Practise the swap action", 3, 10, 15], ["Weekly look back", 1, 15, 15]],
    build: "Find when and where it happens, then give the hands or mind something else to do right then. A slip isn't a restart. New habits take about two months.",
  },
  {
    id: "self-care", category: "routine", weeks: 8,
    match: /\b(skin ?care|hair ?care|acne|grooming|self[- ]?care|floss\w*|teeth)\b/i,
    checkpoints: ["Do the full routine 5 days in a week", "Do it 2 weeks without a miss", "Take a photo or note at 4 weeks", "Keep it 6 days a week for 8 weeks"],
    sessions: [["Evening routine", 5, 10, 15], ["Weekly deep care", 1, 25, 30]],
    build: "Start with 2-3 steps and add one new thing every two weeks, so it's clear what helps. For anything painful or lasting, see a doctor.",
  },
];

const LEARNING: PlanExample[] = [
  {
    id: "upsc", category: "learning", weeks: 48, taper: true,
    match: /\b(upsc|ias|ips|civil services?|prelims|state psc|psc)\b/i,
    checkpoints: ["Finish polity and history once", "Finish geography, economy and environment once", "Revise all subjects and score 90 in a full mock", "Take 10 full mocks and review each", "Sit the exam"],
    sessions: [["Subject study", 3, 90, 120], ["Current affairs notes", 1, 45, 45], ["Previous papers and mock test", 1, 60, 120], ["Revision", 1, 60, 90]],
    build: "Standard books once, then revise from notes. Practise CSAT weekly, and in the last 8 weeks give most time to mocks and revision.",
  },
  {
    id: "mba-exam", category: "learning", weeks: 26, taper: true,
    match: /\b((the|for|crack|clear|ace|my) cat\b(?! (to|food|litter))|cat (exam|20\d\d|prep\w*|percentile)|gmat|gre|xat|snap|nmat|mba entrance)\b/i,
    measure: "Mock score or percentile, from now to the goal, if they gave a score.",
    count: { unit: /^(percentile|%ile|%|percent|points?|marks?)$/i, from: 60, to: 95 },
    checkpoints: ["Finish the Quant syllabus once", "Finish Verbal and DILR once", "Score {n} percentile in a full mock", "Take 12 full mocks and review each"],
    sessions: [["Quant practice", 2, 60, 75], ["Verbal and reading practice", 1, 45, 60], ["DILR sets", 1, 45, 60], ["Full mock test and review", 1, 0, 180]],
    build: "Most time on the weakest section. Sectional tests from the second month, then a full mock every week or two, always with a review.",
  },
  {
    id: "engineering-medical-exam", category: "learning", weeks: 40, taper: true,
    match: /\b(jee|neet|gate|bitsat|entrance exam)\b/i,
    measure: "Mock test marks, if they gave a score.",
    checkpoints: ["Finish a third of the syllabus with problems", "Finish the full syllabus once", "Solve 10 years of past papers", "Score the target in 3 full mocks"],
    sessions: [["Topic study", 2, 75, 90], ["Problem practice", 2, 75, 120], ["Mock test and review", 1, 60, 180]],
    build: "Learn a topic, solve problems on it the same day, revise it a week later. Keep an error list. Full mocks in the last 10 weeks.",
  },
  {
    id: "government-bank-exam", category: "learning", weeks: 22, taper: true,
    match: /\b(ssc|cgl|chsl|bank(ing)? (po|clerk|exam)|ibps|sbi po|rrb|railway|nda|cds|ctet|ugc net|rbi)\b/i,
    measure: "Mock test marks, from now to the goal, if they gave a score.",
    count: { unit: /^(marks?|points?|%|percent)$/i, from: 90, to: 150 },
    checkpoints: ["Finish maths and reasoning topics once", "Finish English and general awareness once", "Score the cut-off in a full mock", "Beat the cut-off in 5 mocks in a row"],
    sessions: [["Maths and reasoning practice", 2, 60, 75], ["English practice", 1, 40, 45], ["General awareness revision", 1, 30, 45], ["Timed mock test and review", 1, 60, 120]],
    build: "Speed decides these exams: time every practice set. A mock every two weeks at first, then two a week near the end.",
  },
  {
    id: "english-test", category: "learning", weeks: 10, taper: true,
    match: /\b(ielts|toefl|pte|duolingo english)\b/i,
    measure: "Band or test score, from now to the goal.",
    count: { unit: /^(bands?|points?|score)$/i, from: 6, to: 7.5 },
    checkpoints: ["Finish one timed test in each skill", "Reach the target in Listening and Reading", "Write 8 essays with feedback", "Score the target in 2 full mocks"],
    sessions: [["Writing task practice", 2, 45, 60], ["Speaking practice", 1, 20, 30], ["Timed reading and listening", 1, 60, 60], ["Full mock test", 1, 0, 165]],
    build: "Writing and speaking move slowest, so give them the most time and get feedback. A full mock every two weeks.",
  },
  {
    id: "school-exam", category: "learning", weeks: 14, taper: true,
    match: /\b(boards|board exams?|class (9|10|11|12)|10th|12th|semester (exams?|finals?|papers?|results?|grades?)|(pass|clear|ace|top) (this |the |my )?(\w+ )?semester|finals|midterms?|school exams?|college exams?)\b/i,
    measure: "Marks in %, if they gave a score.",
    count: { unit: /^(%|percent|marks?)$/i, from: 60, to: 85 },
    checkpoints: ["Finish the weakest subject's chapters", "Finish every subject once", "Solve 5 past papers in each subject", "Score the target in a full timed paper"],
    sessions: [["Weakest subject practice", 2, 50, 60], ["Other subjects revision", 2, 45, 60], ["Timed past paper and review", 1, 60, 150]],
    build: "Weakest subject first in the week. Test from memory, don't reread. Past papers under exam time in the last 5 weeks.",
  },
  {
    id: "professional-exam", category: "learning", weeks: 12, taper: true,
    match: /\b(aws|azure|gcp|pmp|cfa|cpa|acca|ca (inter|final|foundation)|scrum|cissp|certif\w*|licen[cs]e exam)\b/i,
    measure: "Practice exam score in %, if they gave a score.",
    count: { unit: /^(%|percent)$/i, from: 50, to: 80 },
    checkpoints: ["Finish half the course topics", "Finish all topics with notes", "Score 70% in a practice exam", "Score 80% in 3 practice exams"],
    sessions: [["Study a course topic", 2, 60, 60], ["Hands-on practice", 1, 45, 60], ["Practice exam and review", 1, 45, 120]],
    build: "Topics first, then questions on each within a day. The last third is practice exams and going back over wrong answers.",
  },
  {
    id: "thesis", category: "learning", weeks: 24,
    match: /\b(thesis|dissertation|research paper|ph\.?d)\b/i,
    checkpoints: ["Agree the outline with the supervisor", "Finish the reading and data for every chapter", "Send a full first draft to the supervisor", "Submit the final version"],
    sessions: [["Write the next section", 2, 60, 75], ["Read and take notes", 1, 45, 45], ["Edit and fix references", 1, 0, 60]],
    build: "Write from the first week, even rough pages. Reading shrinks as drafting grows, and the last weeks are for edits and references.",
  },
  {
    id: "exam", category: "learning", weeks: 12, taper: true,
    match: /\b(exams?|test prep|sat (test|prep)|the sat|mock tests?|syllabus|viva)\b(?! hall)/i,
    measure: "Practice test score, if they gave one.",
    checkpoints: ["Finish half the syllabus", "Finish the whole syllabus once", "Solve 5 past papers", "Score the target in 2 timed papers"],
    sessions: [["Study a new topic", 2, 50, 50], ["Practice questions", 2, 40, 60], ["Timed paper and review", 1, 45, 120]],
    build: "Test from memory instead of rereading, and come back to each topic after a day, a week and a month.",
  },
  {
    id: "sign-language", category: "learning", weeks: 20,
    match: /\bsign language\b|\b(isl|asl|bsl)\b/i,
    checkpoints: ["Fingerspell names without pausing", "Sign 100 everyday words", "Introduce themselves in signs", "Hold a 5-minute signed conversation"],
    sessions: [["New signs practice", 2, 20, 30], ["Watch signed videos", 1, 20, 30], ["Signed conversation", 1, 0, 30]],
    build: "Practise in front of a mirror or on video. Learn Indian Sign Language from Deaf teachers if they can, and use it with people early.",
  },
  {
    id: "language", category: "learning", weeks: 20,
    match: /^(?!.*\b(programming|coding|kotlin|cook\w*|cuisine|recipes?)\b)(?!.*c\+\+).*\b(spanish|french|german|japanese|korean|mandarin|chinese|italian|portuguese|arabic|russian|hindi|tamil|telugu|kannada|malayalam|marathi|bengali|gujarati|punjabi|urdu|sanskrit|(spoken|speak\w*|fluent|better|improve my) english|english speaking|(new|foreign|second|another) language|fluen\w*|conversational)\b/i,
    checkpoints: ["Introduce themselves and greet people", "Order food and ask prices", "Hold a 5-minute conversation", "Hold a 15-minute conversation with a native speaker"],
    sessions: [["Vocabulary practice", 2, 15, 20], ["Listening practice", 1, 15, 30], ["Speaking practice", 2, 15, 40]],
    build: "A little on most days beats one long session. Speak from week 1. Everyday basics take about 100 hours, simple conversation about 200.",
  },
  {
    id: "tabla", category: "learning", weeks: 20,
    match: /\b(tabla|mridangam|dholak|drums?|cajon|djembe|percussion)\b/i,
    checkpoints: ["Play the basic strokes cleanly", "Keep a slow 16-beat pattern for 2 minutes", "Play 3 patterns at medium speed", "Keep time through a full song"],
    sessions: [["Basic strokes practice", 2, 15, 25], ["Rhythm patterns with a metronome", 2, 15, 30], ["Play along with a song", 1, 0, 30]],
    build: "Slow and even before fast. Count or say the beats aloud. A teacher once a week fixes hand position early.",
  },
  {
    id: "piano", category: "learning", weeks: 20,
    match: /\b(piano|keyboard(?! shortcuts?)|harmonium|organ|synth)\b/i,
    checkpoints: ["Play a five-note tune with each hand", "Play a simple tune hands together", "Play 3 songs from memory", "Play a full song for someone"],
    sessions: [["Scales and finger exercises", 2, 10, 15], ["Hands-together practice", 1, 15, 25], ["Learn a song", 2, 15, 35]],
    build: "15-45 minutes on most days. Each hand alone, then together slowly, then up to speed.",
  },
  {
    id: "singing", category: "learning", weeks: 20,
    match: /\b(sing|singing|singer|vocals?|carnatic|hindustani|riyaz|raga?s?)\b/i,
    checkpoints: ["Hold a steady note for 15 seconds", "Sing a full scale in tune", "Sing one song in tune with the track", "Sing 3 songs for someone"],
    sessions: [["Breath and long notes", 2, 10, 15], ["Scales practice", 2, 15, 20], ["Learn a song", 1, 20, 40]],
    build: "Warm up every time and stop if the throat hurts. Record one song a week to hear the change.",
  },
  {
    id: "guitar", category: "learning", weeks: 20,
    match: /\b(guitar|ukulele|violin|sitar|veena|flute|bansuri|cello|saxophone|trumpet|(an|musical) instrument|banjo|bass)\b/i,
    measure: "Songs they can play all the way through, only if they named a number.",
    checkpoints: ["Play the first notes or chords cleanly", "Change between 3 chords or notes in time", "Play one simple song all the way through", "Play 3 songs along with the recording"],
    sessions: [["Chord and note changes", 2, 15, 20], ["Scales and finger exercises", 1, 10, 15], ["Learn a song", 2, 15, 35]],
    build: "15-45 minutes on most days. Slow and clean first, then speed. Sore fingertips are normal; wrist pain isn't.",
  },
  {
    id: "chess", category: "learning", weeks: 16,
    match: /\b(chess|lichess|elo)\b/i,
    measure: "Their rating, from now to the goal.",
    count: { unit: /^(elo|rating|points?)$/i, from: 900, to: 1200 },
    checkpoints: ["Reach a rating of {n}", "Reach a rating of {n}", "Reach a rating of {n}", "Reach a rating of {n}"],
    sessions: [["Tactics puzzles", 2, 20, 30], ["Play a longer game", 1, 30, 45], ["Review my games", 1, 20, 30]],
    build: "Tactics on most days, slower games over blitz, and a look at every loss. Endgames before opening theory.",
  },
  {
    id: "drawing", category: "learning", weeks: 14,
    match: /\b(draw(ing)?|sketch\w*|portraits?|illustrat\w*)\b(?! (up|down)\b)/i,
    checkpoints: ["Fill 5 pages with lines, shapes and shading", "Copy 3 simple drawings from a reference", "Finish a drawing from a photo", "Finish 3 drawings worth showing"],
    sessions: [["Drawing drills", 2, 15, 20], ["Draw from a reference", 1, 30, 45], ["Work on a full drawing", 1, 0, 60]],
    build: "Lines and shapes first, then shading and proportions, then whole drawings. Date everything and compare each month.",
  },
  {
    id: "art", category: "learning", weeks: 14,
    match: /\b(draw(ing)?|sketch\w*|paint(ing)?(?! (the|my) (house|room|wall|fence))|portraits?|illustrat\w*|calligraph\w*|watercolou?r|acrylics?|digital art|mandala|rangoli|pottery|ceramics|origami)\b/i,
    checkpoints: ["Fill 5 pages with basic drills", "Copy 3 simple pieces from a reference", "Finish a piece from a photo", "Finish 3 pieces worth showing"],
    sessions: [["Technique drills", 2, 15, 20], ["Study from a reference", 1, 30, 45], ["Work on a finished piece", 1, 0, 60]],
    build: "Drills first, then one element at a time, then whole pieces. Date everything and compare each month.",
  },
  {
    id: "craft", category: "learning", weeks: 10,
    match: /\b(knit\w*|crochet\w*|sew(ing)?|stitch\w*|embroider\w*|woodwork\w*|carpentry|diy|jewell?ery|quilt\w*|tailoring)\b/i,
    checkpoints: ["Make a clean practice piece", "Finish one small item", "Follow a full pattern", "Finish something to wear, use or gift"],
    sessions: [["Technique practice", 1, 25, 25], ["Work on the project", 2, 40, 75]],
    build: "One small finished item teaches more than a big unfinished one. Add one new technique per project.",
  },
  {
    id: "photo-video-skill", category: "learning", weeks: 10,
    match: /\b(photograph\w*|camera|video editing|photo editing|lightroom|premiere|film ?making|animation|blender|photoshop|figma|graphic design|ui design|ux)\b/i,
    checkpoints: ["Learn the main controls and tools", "Finish 5 small exercises", "Finish one full piece with feedback", "Put 6 finished pieces in one place"],
    sessions: [["Follow a lesson", 1, 40, 40], ["Practise one technique", 1, 40, 45], ["Work on a finished piece", 1, 45, 90]],
    build: "Copy work they like, then make their own. One technique a week, used the same day.",
  },
  {
    id: "coding-skill", category: "learning", weeks: 14,
    match: /\b(learn|study|practi[cs]e|master|better at|get into|understand)\b.*\b(python|javascript|java|sql|coding|to code|programming|react|web dev\w*|machine learning|ml|data science|ai|dsa|leetcode|algorithms|html|excel vba|kotlin|kubernetes|object-oriented)\b|\b(cod(e|ing) (skills?|problems?|course|bootcamp|writing|practi[cs]e)|typescript|kotlin|kubernetes|react skills|leetcode|hackerrank|c\+\+)/i,
    checkpoints: ["Write small programs without looking things up", "Finish 30 practice problems", "Get one project of their own running", "Show a finished project to someone"],
    sessions: [["Follow a lesson and type it out", 2, 45, 45], ["Practice problems", 1, 40, 50], ["Build a small project", 1, 0, 75]],
    build: "Write code in every session, not only videos. Start a project of their own by the halfway point.",
  },
  {
    id: "software-skill", category: "learning", weeks: 6,
    match: /\b(excel|google sheets|spreadsheets?|power ?bi|tableau|powerpoint|tally|sap|autocad|salesforce|notion|touch[- ]?typ\w*|keyboard shortcuts)\b/i,
    checkpoints: ["Do the everyday tasks without help", "Use 10 key functions from memory", "Rebuild a real work file from scratch", "Finish a report or dashboard others can use"],
    sessions: [["Follow a lesson", 2, 30, 30], ["Practice exercises", 1, 30, 40], ["Use it on a real file", 1, 0, 50]],
    build: "Simple things first: formulas, sorting, then lookups, summaries and charts. Use each one on real work the same week.",
  },
  {
    id: "typing", category: "learning", weeks: 8,
    match: /\b(typ(e|ing)|words per minute|wpm)\b/i,
    measure: "Typing speed in words per minute, from now to the goal.",
    count: { unit: /^(wpm|words? per min\w*|words?)$/i, from: 30, to: 60 },
    checkpoints: ["Type {n} words a minute", "Type {n} words a minute", "Type {n} words a minute", "Type {n} words a minute with 95% accuracy"],
    sessions: [["Home row and finger drills", 2, 10, 10], ["Typing practice", 2, 15, 25], ["Timed typing test", 1, 10, 10]],
    build: "Accuracy before speed: slow down until 95% is right. 15-20 minutes on most days.",
  },
  {
    id: "driving", category: "learning", weeks: 8,
    match: /\b(driv(e|ing)|driver'?s? licen[cs]e|ride a (bike|scooter|motorcycle)|scooty|motorbike)\b/i,
    checkpoints: ["Start, stop and change gears smoothly", "Drive 20 minutes on quiet roads", "Park and reverse without help", "Drive in evening traffic and pass the test"],
    sessions: [["Driving lesson", 2, 45, 60], ["Parking and reversing practice", 1, 30, 40], ["Traffic rules study", 1, 20, 0]],
    build: "With an instructor or licensed driver, on a learner's licence. Empty roads, then quiet streets, then traffic, then night and rain.",
  },
  {
    id: "public-speaking", category: "learning", weeks: 12,
    match: /\b(public speaking|speak(ing)? (in public|in front|up in|to a (crowd|group))|stage fright|speech(es)?|presentations?|presenting|present better|toastmasters|debat\w*|confiden\w*|communication)\b/i,
    checkpoints: ["Record a 2-minute talk", "Give a 3-minute talk to 2 friends", "Give a 5-minute talk to a small group", "Give a 10-minute talk to 10 people"],
    sessions: [["Prepare a short talk", 1, 25, 40], ["Practise the talk aloud", 1, 20, 30], ["Talk to an audience", 1, 0, 45]],
    build: "Record, watch, fix one thing. Raise the audience a little at a time: camera, friends, small group, room.",
  },
  {
    id: "study-subject", category: "learning", weeks: 12,
    match: /\b(calculus|maths?|mathematics|physics|chemistry|biology|statistics|economics|history|philosophy|geography|accounting|astronomy|psychology|online course|(?<!-)(?<!\d ?k )course|homework|study habit|study (more|regularly|every))\b/i,
    checkpoints: ["Finish the first quarter with exercises", "Explain 5 key ideas without notes", "Finish the exercises for every chapter", "Score 80% on a test of the whole subject"],
    sessions: [["Study a new topic", 2, 45, 50], ["Solve exercises", 1, 40, 60], ["Recall from memory", 1, 20, 30]],
    build: "Close the book and write what they remember. Come back to each topic after a day, a week and a month.",
  },
  {
    id: "reading", category: "learning", weeks: 12,
    match: /\b(read(ing)?|books?|novels?|gita|mahabharat\w*|ramayan\w*|bible|quran|pages)\b(?!.*\b(write|publish|cook ?book|draft))/i,
    measure: "Books or pages finished, starting from 0.",
    count: { unit: /^books?$/i, from: 0, to: 6 },
    checkpoints: ["Finish {n} books", "Finish {n} books", "Finish {n} books", "Finish {n} books"],
    sessions: [["Read a book", 4, 20, 30], ["Long weekend reading", 1, 40, 60]],
    build: "Same chair, same time, 20-30 minutes a day; that's a book every 2-3 weeks. Drop a book that isn't working.",
  },
];

const WORK: PlanExample[] = [
  {
    id: "job-search", category: "work", weeks: 14,
    match: /\b((new|better|another|first|get a|find a|land a|dream|switch|change) (my )?(jobs?|careers?|internship|role)|job (search|hunt|switch|interviews?)|interviews?|placements?|resume|cv|linkedin profile|get hired|internship)\b/i,
    measure: "Applications sent, only if they want to count them.",
    checkpoints: ["Finish the CV and online profile", "Finish 2 projects or stories that show the skill", "Send 20 tailored applications", "Do 5 interviews", "Accept an offer"],
    sessions: [["Skill or portfolio work", 2, 60, 45], ["Tailored applications", 2, 45, 60], ["Mock interview practice", 1, 0, 45], ["Message people in the field", 1, 20, 30]],
    build: "Close the skill gap first, then apply every week. Referrals beat cold applications, so talk to two people a week.",
  },
  {
    id: "promotion", category: "work", weeks: 26,
    match: /\b(promot(ion|ed)|raise|appraisal|leadership|manager|be a better (boss|lead|leader)|performance review)\b/i,
    checkpoints: ["Agree with the manager what's needed", "Lead one visible piece of work", "Collect feedback from 5 people", "Write up results and ask for the review"],
    sessions: [["Work on the key project", 2, 60, 75], ["Learn a leadership skill", 1, 30, 30], ["Note wins and feedback", 1, 15, 20]],
    build: "Get the criteria in writing first. One visible result beats many small ones. Talk to the manager every month.",
  },
  {
    id: "portfolio-site", category: "work", weeks: 8,
    match: /\b(portfolio|personal (site|website)|website|web ?site|landing page|online store|blog site)\b/i,
    checkpoints: ["Choose the pages and write the outline", "Finish the main content", "Have every page working on a phone", "Go live and send it to 10 people"],
    sessions: [["Write and design content", 1, 60, 45], ["Build the pages", 2, 60, 75], ["Test and fix", 1, 0, 45]],
    build: "Content before looks. A small site that's live beats a big one that isn't. Keep the last two weeks for checks and fixes.",
  },
  {
    id: "app-project", category: "work", weeks: 10,
    match: /\b(apps?|ship|side[- ]?project|saas|mvp|software(?! (engineering|skills?|develop\w*))|game dev\w*|(make|build|create|finish|launch) (a|an|my|the) (\w+ )?(game|bot|tool|product|prototype))\b/i,
    checkpoints: ["Have one main feature working", "Have all the planned features working", "Let 5 people test it", "Release it"],
    sessions: [["Build features", 2, 75, 90], ["Fix bugs and test", 1, 45, 75], ["Release prep", 1, 0, 60]],
    build: "One small working part at a time. Cut features before moving the date, and keep the last fifth for testing and release.",
  },
  {
    id: "business", category: "work", weeks: 16,
    match: /\b(business|startup|start-up|freelanc\w*|side (hustle|income|gig)|clients?|customers?|sell(ing)? (online|on \w+|my (own )?(art|craft\w*|work|cakes?|food|products?|services?))|etsy|(open|start|run) (a|my) (\w+ )?shop|cloud kitchen|passive income|consult\w*)\b/i,
    measure: "Paying customers or monthly income, only if they gave a number.",
    checkpoints: ["Hear from 10 people who might buy", "Offer one thing at one price", "Get the first paying customer", "Get 5 paying customers"],
    sessions: [["Talk to possible customers", 1, 45, 60], ["Build or improve the offer", 2, 60, 75], ["Post and reach out", 1, 30, 45], ["Weekly money check", 1, 0, 30]],
    build: "Talk to customers before building or spending much. Sell to one kind of person first.",
  },
  {
    id: "podcast", category: "work", weeks: 14,
    match: /^(?!.*\blisten).*\bpodcasts?\b/i,
    measure: "Episodes published, starting from 0.",
    count: { unit: /^episodes?$/i, from: 0, to: 8 },
    checkpoints: ["Publish {n} episodes", "Publish {n} episodes", "Publish {n} episodes", "Publish {n} episodes"],
    sessions: [["Research and script an episode", 1, 60, 60], ["Record the episode", 1, 45, 60], ["Edit and publish", 1, 60, 75]],
    build: "One episode every 1-2 weeks. Record two before publishing the first, and keep episodes under 30 minutes.",
  },
  {
    id: "video-channel", category: "work", weeks: 16,
    match: /\b(youtube|video channel|channel|vlogs?|videos|instagram|tiktok|reels|content creat\w*|followers|subscribers|influencer)\b/i,
    measure: "Videos published, starting from 0.",
    count: { unit: /^(videos?|posts?|reels?|vlogs?)$/i, from: 0, to: 12 },
    checkpoints: ["Publish {n} videos", "Publish {n} videos", "Publish {n} videos", "Publish {n} videos"],
    sessions: [["Plan and script a video", 1, 45, 45], ["Record a video", 1, 60, 75], ["Edit and upload", 1, 60, 90]],
    build: "One every two weeks, then weekly. Count what they publish, not followers. Improve one thing per video.",
  },
  {
    id: "book-writing", category: "work", weeks: 26,
    match: /\b(write|writing|draft)\b(?!.*\b(thesis|dissertation)\b).*\b(novel|book|memoir|manuscript|screenplay|first draft)\b|\bfinish (my|the) (\w+ )?(novel|book|memoir|manuscript|screenplay|first draft)\b(?!.*\bread)/i,
    measure: "Words written, starting from what they have. Plan on 2,000-4,000 words a week.",
    count: { unit: /^words?$/i, from: 0, to: 60000 },
    checkpoints: ["Reach {n} words", "Reach {n} words", "Reach {n} words", "Finish the full draft"],
    sessions: [["Writing session", 4, 45, 60], ["Outline the next chapter", 1, 30, 30]],
    build: "Same time on most days, with a word target. Finish the draft before editing it.",
  },
  {
    id: "blog", category: "work", weeks: 12,
    match: /\b(blog\w*|newsletter|articles?|essays?|substack|medium|linkedin posts?|post\w* on linkedin|write (more|regularly|daily|every)|poems?|poetry|short stor(y|ies)|writing)\b/i,
    measure: "Posts published, only if they gave a number.",
    count: { unit: /^(posts?|articles?|essays?|poems?|stories)$/i, from: 0, to: 12 },
    checkpoints: ["List 15 topics and publish the first piece", "Publish 3 weeks in a row", "Publish 6 pieces in all", "Publish 10 weeks in a row"],
    sessions: [["Pick a topic and outline", 1, 25, 30], ["Write the draft", 1, 50, 60], ["Edit and publish", 1, 30, 40]],
    build: "One piece a week on a fixed day. Keep one finished piece in reserve for busy weeks.",
  },
  {
    id: "focus", category: "work", weeks: 8,
    match: /\b((?<!with )focus(ed)?\b(?! on (?!(my )?(work|stud)))|productiv\w*|deep work|concentrat\w*|procrastinat\w*|time management|organi[sz]ed at work|work[- ]life|inbox)\b/i,
    checkpoints: ["Do one phone-free hour 4 days in a week", "Plan the next day every evening for a week", "Do 5 focus blocks a week for 3 weeks", "Finish the week's top 3 tasks, 4 weeks in a row"],
    sessions: [["Deep work block", 3, 45, 90], ["Plan tomorrow", 2, 10, 10], ["Weekly review", 1, 25, 30]],
    build: "Hardest task first, phone in another room. Lengthen the block by 10-15 minutes a phase.",
  },
];

const HOME: PlanExample[] = [
  {
    id: "debt", category: "routine", weeks: 40,
    match: /\b(debts?|loans?|emi|credit card|pay off|repay|owe)\b/i,
    measure: "Amount still owed in rupees, from now down to 0.",
    count: { unit: RUPEES, from: 90000, to: 0 },
    checkpoints: ["Bring the debt down to ₹{n}", "Bring the debt down to ₹{n}", "Bring the debt down to ₹{n}", "Pay off the last of the debt"],
    sessions: [["Review spending and make a payment", 1, 25, 25], ["Plan the week's budget", 1, 20, 20]],
    build: "List every debt with its interest and clear the costliest first. Pay on salary day, and stop new card spending. If payments can't be met, call the bank early.",
  },
  {
    id: "saving", category: "routine", weeks: 26,
    match: /\b(sav(e|ing|ings)\b(?! (time|the planet|energy|water))|emergency fund|budget\w*|spend(ing)? less|expenses|down payment|lakhs?|money)\b/i,
    measure: "Money saved in rupees, from what they have now to the goal.",
    count: { unit: RUPEES, from: 0, to: 100000 },
    checkpoints: ["Have ₹{n} saved", "Have ₹{n} saved", "Have ₹{n} saved", "Have ₹{n} saved"],
    sessions: [["Review spending and move savings", 1, 25, 25], ["Plan the week's budget", 1, 20, 20]],
    build: "Move the money on salary day, before spending. Cut the two biggest extras first. Keep it somewhere safe and separate.",
  },
  {
    id: "money-skills", category: "learning", weeks: 10,
    match: /\b((?<!return on )invest(ing|ments?|or)?(?! \d+ (min|hour))|personal finance|financial (literacy|planning)|mutual funds?|stock market|stocks|taxes|tax filing|itr)\b/i,
    checkpoints: ["List all income, costs, savings and debts", "Explain the main options in their own words", "Write a one-page money plan", "Review the plan with a qualified adviser"],
    sessions: [["Study one money topic", 2, 30, 30], ["Update my money sheet", 1, 25, 35]],
    build: "Learn before putting money in. No tips or promised returns, and see a registered adviser before big decisions.",
  },
  {
    id: "baking", category: "routine", weeks: 10,
    match: /\b(bak(e|ing)|sourdough|bread|cakes?|pastry|cookies)\b/i,
    checkpoints: ["Bake a simple recipe that rises", "Bake the same recipe twice with the same result", "Bake 3 different recipes", "Bake something good enough to gift"],
    sessions: [["Bake a recipe", 1, 90, 120], ["Prepare dough or starter", 1, 20, 30], ["Note what to change", 1, 10, 10]],
    build: "Weigh ingredients and change one thing at a time. Repeat a recipe until it works, then try a harder one. A sourdough starter needs 1-2 weeks first.",
  },
  {
    id: "cooking", category: "routine", weeks: 8,
    match: /\b(cook\w*|recipes?|kitchen skills|dinners?|lunch(es)?|order(ing)? (in|food|out)|eat(ing)? at home|meals?|tiffin|swiggy|zomato|takeout|takeaway)\b/i,
    checkpoints: ["Cook 2 dinners in one week", "Cook 5 dishes without a recipe", "Cook 4 dinners a week for 2 weeks", "Cook 4 dinners a week for a month"],
    sessions: [["Cook dinner", 3, 40, 50], ["Weekly meal plan and groceries", 1, 40, 45], ["Learn a new recipe", 1, 0, 60]],
    build: "Start from dishes they already make. Add a night or a new dish each phase, and shop once a week.",
  },
  {
    id: "declutter", category: "routine", weeks: 8,
    match: /\b(declutter\w*|tidy\w*|(house|home) cleaning|clean (up |out )?(my |the )?(house|home|flat|apartment|room|garage|kitchen|wardrobe|closet)|organi[sz]e (my |the )?(\w+ )?(house|home|flat|apartment|room|garage|kitchen|wardrobe|closet|cupboards?)|minimalis\w*|spring clean\w*|messy)\b/i,
    checkpoints: ["Finish the wardrobe and give away 2 bags", "Finish the kitchen", "Finish the bedrooms", "Finish every room and set a weekly reset"],
    sessions: [["Sort one area", 2, 45, 75], ["Take out donations and scrap", 1, 30, 30], ["Weekly reset", 1, 0, 30]],
    build: "One drawer or shelf at a time: keep, give away, throw. Easy rooms first, papers and keepsakes last. Take bags out the same week.",
  },
  {
    id: "home-project", category: "routine", weeks: 12,
    match: /\b(renovat\w*|redecorat\w*|paint (the|my) (house|room|walls?)|move (house|home|to a new)|moving (house|home)|interiors?|furnish\w*|home (office|repair\w*))\b/i,
    checkpoints: ["Fix the budget and the list of work", "Book the people and buy materials", "Finish the biggest room or job", "Finish the last jobs and clean up"],
    sessions: [["Plan and get quotes", 1, 60, 30], ["Work on the room", 1, 90, 150], ["Buy and arrange", 1, 45, 45]],
    build: "Keep a tenth of the budget spare. Messy work first, finishing last, and one room at a time.",
  },
  {
    id: "gardening", category: "routine", weeks: 14,
    match: /\b(garden\w*|plants?|grow\w* (\w+ )?(\w+ )?(vegetables|tomatoes|herbs|chill?ies|flowers|plants|food)|balcony|terrace farm\w*|compost\w*|bonsai|seeds)\b/i,
    checkpoints: ["Set up pots, soil and sunlight", "See the seedlings with 4 leaves", "Move healthy plants to big pots", "Pick the first harvest"],
    sessions: [["Water and check plants", 3, 10, 15], ["Repot, prune and feed", 1, 25, 40], ["Sow or plant", 1, 30, 0]],
    build: "2 or 3 easy plants first. Water when the top of the soil is dry, feed every two weeks, and look under leaves for pests.",
  },
  {
    id: "event", category: "routine", weeks: 20,
    match: /\b(plan(ning)?|organi[sz]e|host)\b.*\b(wedding|party|event|trip|holiday|vacation|reunion|birthday|function|honeymoon|sangeet)\b/i,
    checkpoints: ["Fix the budget, date and guest list", "Book the place and the main bookings", "Finish invitations, outfits and travel", "Confirm everything a week before"],
    sessions: [["Compare and book", 1, 60, 60], ["Update budget and checklist", 1, 25, 30], ["Calls and confirmations", 1, 20, 40]],
    build: "Book what runs out first. Keep one list with owner and date, and a tenth of the budget spare.",
  },
  {
    id: "relationships", category: "routine", weeks: 10,
    match: /\b(friends?|(with|for|call|visit|see|closer to) (my |the )?family|parents|partner|wife|husband|kids?|children|relationship|dating|more social|social life|sociali[sz](e|ing)|network(ing)?|lonely|keep in touch|quality time|better (dad|mum|mom|parent|father|mother|listener))\b/i,
    checkpoints: ["Reach out to 3 people", "Spend 4 unhurried evenings together", "Start one regular plan with someone", "Keep the regular plan for 6 weeks"],
    sessions: [["Call or message someone", 2, 15, 20], ["Time together, phones away", 1, 60, 90], ["Plan the next meet-up", 1, 10, 10]],
    build: "Small and regular beats grand. Fix a day, and do something together rather than only talking.",
  },
  {
    id: "volunteer", category: "routine", weeks: 12,
    match: /\b(volunteer\w*|ngo|charity|give back|donat\w* (blood|money|to)|community (service|work|clean\w*)|the environment|environmental|plastic|sustainab\w*|zero waste)\b/i,
    checkpoints: ["Choose one cause and contact 2 groups", "Do the first session", "Do 4 sessions", "Take on one regular duty"],
    sessions: [["Volunteer session", 1, 90, 120], ["Prepare and follow up", 1, 20, 30]],
    build: "One cause, a time that always suits. Ask what they need before offering ideas.",
  },
  {
    id: "spiritual", category: "routine", weeks: 8,
    match: /\b(pray\w*|puja|pooja|namaz|church|temple|spiritual\w*|chant\w*|satsang|bhajans?|scripture|gurbani)\b/i,
    checkpoints: ["Keep the practice 5 days in one week", "Learn one prayer or verse by heart", "Keep it 6 days a week for 4 weeks", "Keep it 6 days a week for 8 weeks"],
    sessions: [["Daily prayer", 5, 10, 20], ["Read and reflect", 1, 15, 25]],
    build: "Same place and time each day. Start short and let it grow.",
  },
  {
    id: "pet", category: "routine", weeks: 8,
    match: /\b(puppy|dogs?|cat|kitten|pets?)\b/i,
    checkpoints: ["Get a response to the name every time", "Do the first command 8 times out of 10", "Do 3 commands at home", "Do them outside with distractions"],
    sessions: [["Short training session", 4, 10, 15], ["Walk and play", 2, 20, 35]],
    build: "5-10 minutes at a time with small rewards. One command at a time, never punish.",
  },
  {
    id: "daily-routine", category: "routine", weeks: 8,
    match: /\b((morning|evening|night|daily|better|consistent|new) (routine|habits?)|routine|habits?|disciplin\w*|consisten\w*)\b/i,
    checkpoints: ["Do the first habit 5 days in a week", "Do two habits together for a week", "Do the full routine 5 days a week for 2 weeks", "Do the full routine for 4 weeks"],
    sessions: [["Follow the routine", 5, 15, 35], ["Weekly look back", 1, 15, 15]],
    build: "One habit first, then attach the next to it. About two months for it to feel automatic. Missing once is fine, twice isn't.",
  },
];

/**
 * First match wins. Work and learning come before health and fitness where
 * words overlap ("write a book about running"), but a stated way to lose weight
 * or a race comes first of all.
 */
const first = (list: readonly PlanExample[], ids: readonly string[]) => list.filter((e) => ids.includes(e.id));
const EARLY = ["weight-loss", "after-baby", "thesis", "book-writing", "podcast", "quit-smoking", "screen-time", "break-habit", "debt", "faster-run", "app-project", "event", "push-ups", "martial-art", "yoga"];
const EVERY = [...HEALTH, ...FITNESS, ...LEARNING, ...WORK, ...HOME];
export const PLAN_EXAMPLES: readonly PlanExample[] = [
  ...EARLY.flatMap((id) => first(EVERY, [id])),
  ...[...LEARNING, ...WORK, ...HEALTH, ...FITNESS, ...HOME].filter((e) => !EARLY.includes(e.id) && !["reading", "relationships", "daily-routine", "stamina"].includes(e.id)),
  // The broadest words last.
  ...["stamina", "reading", "daily-routine", "relationships"].flatMap((id) => first(EVERY, [id])),
];

/** The closest example for what they asked, or null. Only the request counts: "Exercise now: none" doesn't make a plan a fitness plan. */
export function planExampleFor(request: string): PlanExample | null {
  return PLAN_EXAMPLES.find((e) => e.match.test(request)) ?? null;
}

// ── Fitting it to the person ─────────────────────────────────────────────────

export interface CountedFrom {
  unit: string;
  start: number;
  goal: number;
}

/** 33,333 is a sum, 35,000 is a target: rounded to a number someone would set. */
function roundTarget(n: number, span: number): number {
  const rough = Math.abs(span) / 12;
  const power = 10 ** Math.floor(Math.log10(rough || 1));
  const step = [1, 2, 5, 10].map((x) => x * power).find((x) => x >= rough) ?? power;
  return Number((Math.round(n / step) * step).toFixed(2));
}
const sayNumber = (n: number) => n.toLocaleString("en-IN");

/** "For 8 weeks" can't be reached by week 4 of the plan. */
const withinPlan = (title: string, week: number) =>
  title.replace(/\b(\d+) weeks\b/g, (m, n) => (Number(n) <= week ? m : week === 1 ? "1 week" : `${week} weeks`));

/** The checkpoints with a week each, spread over the plan, and their own numbers where the example counts the same thing. */
export function fitCheckpoints(e: PlanExample, weeks: number, measure?: CountedFrom): { title: string; week: number }[] {
  const n = Math.min(e.checkpoints.length, Math.max(3, Math.min(weeks, 5)));
  const chosen = e.checkpoints.length > n ? [...e.checkpoints.slice(0, n - 1), e.checkpoints[e.checkpoints.length - 1]] : e.checkpoints;
  const theirs = measure && e.count?.unit.test(measure.unit.trim());
  const [from, to] = theirs ? [measure.start, measure.goal] : [e.count?.from ?? 0, e.count?.to ?? 0];
  return chosen.map((title, i) => {
    const part = (i + 1) / chosen.length;
    const at = part === 1 ? to : roundTarget(from + (to - from) * part, to - from);
    const week = Math.max(i + 1, Math.round(weeks * part));
    return { title: withinPlan(title.replace("{n}", sayNumber(at)), week), week };
  });
}

/** One week at the start or the end of the plan: up to 3 activities shared over the days they have. */
export function fitWeek(e: PlanExample, daysPerWeek: number, part: "early" | "late"): { title: string; sessionsPerWeek: number; minutes: number }[] {
  const minutes = (s: ExampleSession) => (part === "early" ? s[2] : s[3]);
  const on = e.sessions.filter((s) => minutes(s) > 0).slice(0, Math.min(3, Math.max(1, daysPerWeek)));
  const share = on.reduce((n, s) => n + s[1], 0);
  const days = on.map((s) => Math.max(1, Math.floor((s[1] / share) * daysPerWeek)));
  let left = daysPerWeek - days.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i = (i + 1) % on.length, left--) days[i] += 1;
  for (let i = days.length - 1; left < 0; i = (i - 1 + days.length) % days.length) if (days[i] > 1) (days[i] -= 1), left++;
  return on.map((s, i) => ({ title: s[0], sessionsPerWeek: days[i], minutes: Math.max(10, minutes(s)) }));
}

/**
 * The weekly sessions of every phase, straight from the example, for when the
 * model couldn't draft them. From the middle on, the activities of the end.
 */
export function examplePhases(e: PlanExample, count: number, daysPerWeek: number): { sessions: ReturnType<typeof fitWeek> }[] {
  return Array.from({ length: count }, (_, i) => {
    const part = count > 1 ? i / (count - 1) : 1;
    return {
      sessions: fitWeek(e, daysPerWeek, part < 0.5 ? "early" : "late").map((s) => {
        const [, , early, late] = e.sessions.find((x) => x[0] === s.title)!;
        const minutes = early && late ? early + (late - early) * part : s.minutes;
        return { ...s, minutes: Math.max(10, Math.round(minutes / 5) * 5) };
      }),
    };
  });
}
