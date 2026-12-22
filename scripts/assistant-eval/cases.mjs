/**
 * What people type to the Assistant, and what should come of it. The person
 * and their week are in fixture.mjs (Tuesday 15 Dec 2026).
 *
 * Kinds, in the order the Assistant meets them:
 *  - route:  first message → which request it is (rules first, then the model)
 *  - intake: a goal → the 2-3 questions asked before drafting
 *  - plan:   a goal plus answers → goal card, milestones, weekly phases (one conversation)
 *  - adjust: "make it lighter" → changes to a plan's sessions
 *  - quick:  one sentence in Quick add, "Fill in from title" → a task draft
 *  - say:    the same sentences typed to the Assistant → the card it offers
 *  - task:   more single tasks, some held back from tuning (task-cases.mjs)
 *  - steps:  a task → its steps
 *  - today:  "what's on today" → a 1-2 sentence note true to the facts
 *
 * Add a case whenever the Assistant gets something wrong on a real phone:
 * that's how this set stays honest.
 */

import { HELD, TASKS } from "./task-cases.mjs";

// ── Routing ──────────────────────────────────────────────────────────────────
// expect: newPlan | today | catchUp | adjustPlan | progress | unclear.
// Noise, small talk and "make me a plan" all end in a clarifying question, so
// they count as unclear. planId is checked separately (the app asks "which
// plan?" when it isn't known).

const route = (id, text, expect, planId) => ({ kind: "route", id, text, expect, planId });

export const ROUTE = [
  route("goal-half", "Run a half marathon by May", "newPlan"),
  route("goal-chess", "i want to get better at chess", "newPlan"),
  route("goal-guitar", "learn to play guitar", "newPlan"),
  route("goal-gmat", "prepare for the GMAT in 3 months", "newPlan"),
  route("goal-books", "read more books this year", "newPlan"),
  route("goal-knee", "get back in shape after my knee surgery", "newPlan"),
  route("goal-novel", "I want to finally write the novel I keep thinking about", "newPlan"),
  route("goal-pullups", "wanna be able to do 10 pull ups", "newPlan"),
  route("goal-youtube", "start a youtube channel", "newPlan"),
  route("goal-cook", "cook dinner at home more often instead of ordering", "newPlan"),
  route("today-1", "what do I have today", "today"),
  route("today-2", "anything left for today?", "today"),
  route("today-3", "what should I be doing right now", "today"),
  route("today-4", "whats next", "today"),
  route("catch-1", "I missed my runs this week", "catchUp"),
  route("catch-2", "i was sick all week and did nothing", "catchUp"),
  route("catch-3", "had a crazy week, skipped everything", "catchUp"),
  route("catch-4", "I need to make up the sessions I lost", "catchUp"),
  route("adj-5k", "make the 5k plan lighter", "adjustPlan", "p-5k"),
  route("adj-spanish", "move my spanish practice to mornings", "adjustPlan", "p-spanish"),
  route("adj-site", "the portfolio sessions are too long", "adjustPlan", "p-site"),
  route("adj-runs", "can I only run twice a week instead", "adjustPlan", "p-5k"),
  route("adj-ease", "too much going on at work, ease off the website stuff", "adjustPlan", "p-site"),
  route("prog-1", "how am I doing", "progress"),
  route("prog-2", "am I on track for the 5k?", "progress"),
  route("prog-3", "how consistent have I been with spanish", "progress"),
  route("unc-weather", "what's the weather like tomorrow", "unclear"),
  route("unc-joke", "tell me a joke", "unclear"),
  route("unc-game", "who won the game last night", "unclear"),
  route("unc-pizza", "pizza", "unclear"),
  route("unc-mash", "asdf ghjk", "unclear"),
  route("unc-hi", "hey there", "unclear"),
  route("unc-vague", "make me a plan", "unclear"),
];

// ── Intake ───────────────────────────────────────────────────────────────────
// forbid: what they already said, so a question about it is wasted.

const intake = (id, request, forbid) => ({ kind: "intake", id, request, forbid });

export const INTAKE = [
  intake("half", "Run a half marathon by May", /\b(when|deadline|race date|by when)\b/i),
  intake("books", "Read 20 books this year", /\bhow many books (do|would) you (want|like|plan|hope)\b/i),
  intake("trip", "Learn Spanish for a trip to Mexico in June", /\b(which language|when is|when's) |\bwhy\b/i),
  intake("weight", "Lose 5 kg before my wedding in April", /\b(how much weight (do|are|would) you (want|aim|hop|plan)|how many kg|when is|wedding date)\b/i),
  intake("pullups", "Get to 10 pull-ups", /\bhow many pull-?ups do you want\b/i),
  intake("aws", "Pass the AWS Solutions Architect exam in 8 weeks", /\b(which exam|when is|exam date)\b/i),
  intake("meditate", "Meditate every day", null),
  intake("app", "Ship my side project, a habit tracker app, in 6 weeks", /\b(what is the project|what.*project is|deadline)\b/i),
  intake("wedding-said", "Lose 5 kg before my wedding in April, 3 mornings a week", /\b(when is|wedding date|how much weight (do|are|would) you (want|aim|hop|plan)|how many kg|how many (days|times)|what time|morning)\b/i),
  intake("diwali", "Get fit by Diwali", /\b(when is|by when|deadline|which date)\b/i),
  intake("cat", "Prepare for the CAT in 6 months", /\b(which exam|when is|exam date|deadline)\b/i),
];

// ── A whole new plan ─────────────────────────────────────────────────────────
// One conversation: intake (not graded here), goal, milestones, phases.
// weeks: acceptable plan length. measure: [start, goal] it should count, or
// false when nothing countable was said; leave out to not check.
// sessions: words a weekly session for this kind of goal would use. At least
// half the session titles should have one ("Guitar practice" alone doesn't).

// Sessions for getting fitter or lighter.
const FITNESS = /\b(walk\w*|run\w*|jog\w*|strength|cardio|workouts?|cycl\w*|swim\w*|yoga|hiit|mobility|weights?|circuits?|meals?|cook\w*)\b/i;

const planCase = (id, request, profile, prefs, expect) => ({ kind: "plan", split: "tuned", id, request, profile, prefs, expect });

export const PLAN = [
  planCase("half", "Run a half marathon by May 16", ["Longest run lately: 8 km", "Any injuries: none"], { daysPerWeek: 4, partOfDay: "morning" },
    { weeks: [20, 23], categoryId: "c-run", measure: [8, 21.1], icon: "run", sessions: /\b(run|tempo|interval|strength|strides?|hills?)\b/i }),
  planCase("books", "Read 20 books in 2027", ["Books read last year: 6", "Format: audiobooks and paper"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [48, 52], categoryId: "c-read", measure: [0, 20], icon: "book", sessions: /\b(read|reading|books?|audiobooks?|chapters?|pages?)\b/i }),
  planCase("trip", "Get conversational in Spanish for a trip to Mexico on June 1", ["Current level: Duolingo for 6 weeks"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [20, 25], categoryId: "c-lang", sessions: /\b(spanish|vocab\w*|speak\w*|conversation|listen\w*|grammar|lessons?|flashcards?|phrases?)\b/i }),
  planCase("pullups", "Get to 10 pull-ups", ["Max pull-ups now: 2", "Equipment: a bar at home"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [6, 16], categoryId: "c-str", measure: [2, 10], icon: "barbell", sessions: /\b(pull|pull-?ups?|hangs?|rows?|negatives?|chin|back|grip)\b/i }),
  planCase("aws", "Pass the AWS Solutions Architect exam in 8 weeks", ["Experience: use AWS at work for a year"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [7, 9], sessions: /\b(study|practice|exams?|labs?|hands-on|review|course|questions?|domains?|mock|tests?)\b/i }),
  planCase("weight", "Lose 5 kg by April 15", ["Current weight: 82 kg"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [15, 18], measure: [82, 77], sessions: FITNESS }),
  planCase("meditate", "Meditate 10 minutes a day for a month", [], { daysPerWeek: 7, partOfDay: "morning" },
    { weeks: [4, 5], categoryId: null, sessions: /\b(meditat\w*|breath\w*|mindful\w*|sit)\b/i }),
  planCase("app", "Ship my habit tracker app in 6 weeks", ["What's built: login and the database", "Stack: React Native"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [6, 6], categoryId: "c-work", icon: "code", sessions: /\b(build|code|coding|features?|tests?|testing|ship|fix\w*|design|release|deploy|bugs?|polish)\b/i }),
  planCase("wedding", "Lose 5 kg before my wedding in April, 3 mornings a week", ["Current weight: 80 kg"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [18, 19], measure: [80, 75], sessions: FITNESS }),
  planCase("diwali", "Get fit by Diwali", ["Exercise now: none"], { daysPerWeek: 4, partOfDay: "morning" },
    { weeks: [44, 45], sessions: FITNESS }),
  planCase("cat", "Prepare for the CAT in 6 months", ["Mock test score now: 60 percentile"], { daysPerWeek: 6, partOfDay: "evening" },
    { weeks: [25, 27], sessions: /\b(quant\w*|verbal|varc|dilr|lrdi|mocks?|sectionals?|logical|reading comprehension|data interpretation|arithmetic|algebra|analysis)\b/i }),
  // Kinds of goal with their own way of getting better.
  planCase("guitar", "learn to play guitar", ["Experience: complete beginner", "Guitar: acoustic, at home"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [8, 26], sessions: /\b(chords?|strum\w*|scales?|songs?|finger\w*|rhythm|technique|riffs?)\b/i }),
  planCase("chess", "get my chess rating to 1200", ["Rating now: 900 on chess.com"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [8, 40], measure: [900, 1200], sessions: /\b(tactics?|puzzles?|openings?|endgames?|games?|review\w*|analy\w*)\b/i }),
  planCase("novel", "write the first draft of my novel, about 60,000 words", ["Written so far: an outline"], { daysPerWeek: 5, partOfDay: "morning" },
    { weeks: [12, 52], measure: [0, 60000], sessions: /\b(writ\w*|draft\w*|outlin\w*|edit\w*|revis\w*|plot\w*|chapters?|scenes?)\b/i }),
  planCase("youtube", "start a youtube channel and post 12 videos", ["Videos made so far: none", "Topic: cooking"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [8, 30], measure: [0, 12], sessions: /\b(script\w*|film\w*|shoot\w*|record\w*|edit\w*|upload\w*|thumbnails?|videos?|ideas?)\b/i }),
  planCase("cook", "cook dinner at home more often instead of ordering", ["Can cook: dal, rice, eggs"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [3, 16], sessions: /\b(cook\w*|meals?|prep|recipes?|grocer\w*|dinners?|menu)\b/i }),
  planCase("sleep", "fix my sleep, I want to be in bed by 11", ["Bedtime now: around 1 am"], { daysPerWeek: 7, partOfDay: "evening" },
    { weeks: [2, 12], sessions: /\b(wind\w*|bed\w*|sleep|screens?|phone|routine|lights?|reading|stretch\w*|journal\w*)\b/i }),
  planCase("5k", "run 5k without stopping", ["Longest run now: 1 km", "Any injuries: none"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [6, 12], categoryId: "c-run", measure: [1, 5], icon: "run", sessions: /\b(run\w*|walk\w*|jog\w*|intervals?)\b/i }),
  planCase("drawing", "learn to draw portraits", ["Experience: doodles only", "Materials: pencils and a sketchbook"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [8, 26], sessions: /\b(draw\w*|sketch\w*|shad\w*|proportions?|portraits?|lines?|faces?|features?|studies|study|eyes?)\b/i }),
];

// Plan requests written after the guides, to see how they do on goals they
// weren't tuned to. Their results have been read since, so work with them
// (--kind plan --split dev) and keep NEW_PLANS for scoring.
const seenPlan = (...args) => ({ ...planCase(...args), id: `seen-${args[0]}`, split: "dev" });

export const SEEN_PLANS = [
  seenPlan("10k", "run a 10k at the end of march", ["Longest run now: 5 km", "Any injuries: none"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [13, 16], measure: [5, 10], sessions: /\b(run\w*|jog\w*|tempo|intervals?|strength|strides?|hills?)\b/i }),
  seenPlan("ielts", "get band 7.5 in IELTS in 10 weeks", ["Practice test score now: 6"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [10, 10], measure: [6, 7.5], sessions: /\b(writ\w*|speak\w*|listen\w*|read\w*|mocks?|tests?|essays?|vocab\w*|grammar|sectional)\b/i }),
  seenPlan("upsc", "clear UPSC prelims in May 2027", ["Attempt: first", "Syllabus done: polity only"], { daysPerWeek: 6, partOfDay: "morning" },
    { weeks: [19, 24], sessions: /\b(polity|history|geography|economy|csat|current affairs|newspaper|revis\w*|mocks?|tests?|syllabus|environment|topic|answers?|questions?|sectional)\b/i }),
  seenPlan("tabla", "learn the tabla", ["Experience: none", "Tabla: borrowed, at home"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [8, 30], sessions: /\b(tabla|bols?|taals?|teental|strokes?|rhythms?|kaidas?|theka|beats?|play along|finger\w*)\b/i }),
  seenPlan("swim", "learn to swim", ["Swimming now: can't float", "Pool: near work"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [6, 24], sessions: /\b(swim\w*|float\w*|kick\w*|breath\w*|strokes?|freestyle|pool|water|laps?|glid\w*)\b/i }),
  seenPlan("save", "save 1,00,000 rupees for a Ladakh trip by June", ["Saved so far: 20,000"], { daysPerWeek: 2, partOfDay: "evening" },
    { weeks: [22, 29], measure: [20000, 100000], sessions: /\b(budget\w*|sav\w*|spend\w*|expens\w*|money|transfer|track\w*|bills?|finances?)\b/i }),
  seenPlan("bench", "bench press 80 kg", ["Best bench now: 60 kg", "Gym: yes"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [8, 36], measure: [60, 80], sessions: /\b(bench|press|chest|upper|push|triceps?|strength|shoulders?|back|rows?)\b/i }),
  seenPlan("smoking", "quit smoking", ["Cigarettes a day now: 10"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [3, 26], sessions: /\b(crav\w*|smok\w*|cigarettes?|quit\w*|breath\w*|walk\w*|triggers?|urges?|support|nicotine|track\w*|journal\w*)\b/i }),
  seenPlan("sourdough", "learn to bake sourdough bread", ["Baking so far: cakes from a mix"], { daysPerWeek: 2, partOfDay: "morning" },
    { weeks: [4, 20], sessions: /\b(bak\w*|bread|loaf|loaves|dough|sourdough|starter|knead\w*|shap\w*|ferment\w*|proof\w*|recipes?)\b/i }),
  seenPlan("surya", "do surya namaskar every morning", ["Done so far: a few times"], { daysPerWeek: 7, partOfDay: "morning" },
    { weeks: [3, 16], sessions: /\b(surya|sun salut\w*|namaskar|yoga|stretch\w*|mobility|breath\w*)\b/i }),
  seenPlan("kannada", "learn enough Kannada to chat with my neighbours", ["Kannada now: a few words"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [8, 30], sessions: /\b(kannada|vocab\w*|speak\w*|listen\w*|conversation|grammar|phrases?|words)\b/i }),
  seenPlan("podcast", "start a podcast and put out 8 episodes", ["Episodes so far: none", "Topic: history"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [7, 26], measure: [0, 8], sessions: /\b(record\w*|edit\w*|script\w*|episodes?|research\w*|publish\w*|guests?|ideas?)\b/i }),
  seenPlan("lose-8", "I want to go from 78 kg to 70 kg", ["Exercise now: walks on weekends"], { daysPerWeek: 4, partOfDay: "morning" },
    { weeks: [8, 40], measure: [78, 70], sessions: FITNESS }),
  seenPlan("typing", "type at 60 words per minute", ["Typing speed now: 30 words per minute"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [4, 20], measure: [30, 60], sessions: /\b(typ\w*|keys?|keyboard|drills?|speed|accuracy|home row)\b/i }),
  seenPlan("portfolio", "have my design portfolio online by the end of February", ["Ready now: 2 case studies"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [9, 12], sessions: /\b(case stud\w*|design\w*|build\w*|writ\w*|pages?|site|portfolio|test\w*|publish\w*|release|projects?)\b/i }),
  seenPlan("speaking", "get comfortable speaking in front of people", ["Talks given: one, at college"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [4, 26], sessions: /\b(speech\w*|speak\w*|talks?|present\w*|record\w*|rehears\w*|toastmasters|stor(y|ies)|voice|audience)\b/i }),
  seenPlan("wake-6", "wake up at 6 every day", ["Wake-up time now: 8:30"], { daysPerWeek: 7, partOfDay: "morning" },
    { weeks: [2, 12], sessions: /\b(wak\w*|wind\w*|bed\w*|sleep|screens?|alarm|light|morning)\b/i }),
  seenPlan("boards", "help my daughter get ready for her class 10 boards in March", ["Weakest subject: maths"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [10, 16], sessions: /\b(math\w*|science|english|topic|revis\w*|papers?|tests?|mocks?|practice|stud(y|ies)|sectional)\b/i }),
];

// Written and committed before the example plans (planExamples.ts), across the
// app's five categories. Score them (--kind plan --split held); don't tune to them.
const heldPlan = (...args) => ({ ...planCase(...args), id: `held-${args[0]}`, split: "held" });

export const NEW_PLANS = [
  heldPlan("handstand", "be able to do a handstand", ["Handstands now: only against a wall", "Any injuries: none"], { daysPerWeek: 4, partOfDay: "morning" },
    { weeks: [6, 30], sessions: /\b(handstands?|wall|kick[- ]?ups?|wrists?|shoulders?|core|balance|holds?|planks?|upper body|push|mobility)\b/i }),
  heldPlan("cycle", "cycle 100 km in one go by april", ["Longest ride now: 30 km", "Bike: hybrid"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [14, 20], measure: [30, 100], sessions: /\b(rides?|cycl\w*|bike|biking|hills?|intervals?|tempo|strength|legs?)\b/i }),
  heldPlan("badminton", "get better at badminton", ["Playing now: weekends with friends"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [4, 26], sessions: /\b(badminton|footwork|serves?|smash\w*|shots?|rally|rallies|match\w*|games?|drills?|court|net|clears?|agility)\b/i }),
  heldPlan("steps", "walk 10,000 steps every day", ["Steps a day now: 4,000"], { daysPerWeek: 7, partOfDay: "evening" },
    { weeks: [3, 16], measure: [4000, 10000], sessions: /\b(walk\w*|steps?|stroll)\b/i }),
  heldPlan("half-oct", "run my first half marathon in October", ["Longest run now: 4 km", "Any injuries: none"], { daysPerWeek: 4, partOfDay: "morning" },
    { weeks: [41, 46], measure: [4, 21.1], sessions: /\b(run\w*|jog\w*|tempo|intervals?|strength|strides?|hills?)\b/i }),
  heldPlan("ssc", "clear the SSC CGL exam in 5 months", ["Mock score now: 95 out of 200"], { daysPerWeek: 6, partOfDay: "evening" },
    { weeks: [20, 23], sessions: /\b(quant\w*|maths?|reasoning|english|general (awareness|knowledge)|gk|current affairs|mocks?|tests?|sectional|revis\w*|topic|papers?)\b/i }),
  heldPlan("excel", "learn Excel for my new job", ["Excel now: simple sums"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [3, 16], sessions: /\b(excel|formulas?|pivots?|lookups?|charts?|spreadsheets?|functions?|data|dashboards?|exercises?|lessons?|tutorials?)\b/i }),
  heldPlan("bharatanatyam", "learn bharatanatyam", ["Dance experience: none", "Class: one near home"], { daysPerWeek: 3, partOfDay: "evening" },
    { weeks: [8, 52], sessions: /\b(dance\w*|adavus?|mudras?|hastas?|bharatanatyam|class|footwork|steps?|posture|rhythm|talam|araimandi|abhinaya|routine)\b/i }),
  heldPlan("sign", "learn sign language", ["Signs known: the alphabet"], { daysPerWeek: 4, partOfDay: "evening" },
    { weeks: [8, 40], sessions: /\b(signs?|signing|vocab\w*|fingerspell\w*|conversation|lessons?|grammar|videos?|watch)\b/i }),
  heldPlan("driving", "learn to drive a car", ["Driving so far: none", "Learner's licence: yes"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [3, 20], sessions: /\b(driv\w*|traffic|parking|parallel|gears?|clutch|roads?|lessons?|reverse|highway|car)\b/i }),
  heldPlan("analyst", "get a new job as a data analyst", ["Work now: customer support", "SQL: beginner"], { daysPerWeek: 5, partOfDay: "evening" },
    { weeks: [8, 36], sessions: /\b(sql|excel|python|projects?|portfolio|resumes?|cv|interviews?|appl(y|ications?)|network\w*|data|dashboards?|cases?)\b/i }),
  heldPlan("blog", "publish a blog post every week", ["Posts so far: 2", "Topic: personal finance"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [6, 52], sessions: /\b(writ\w*|draft\w*|edit\w*|outlin\w*|publish\w*|research|posts?|topics?|ideas?)\b/i }),
  heldPlan("debt", "clear my credit card debt of 90,000 rupees by september", ["Can pay each month: about 10,000"], { daysPerWeek: 2, partOfDay: "evening" },
    { weeks: [37, 42], sessions: /\b(budget\w*|spend\w*|expens\w*|pay\w*|debt|money|bills?|track\w*|sav\w*|finances?|card)\b/i }),
  heldPlan("nails", "stop biting my nails", ["When: mostly at work, when stressed"], { daysPerWeek: 7, partOfDay: "evening" },
    { weeks: [2, 16], sessions: /\b(nails?|habit|triggers?|hands?|relax\w*|breath\w*|stress|journal\w*|track\w*|log|manicure|fidget)\b/i }),
  heldPlan("water", "drink 3 litres of water a day", ["Water now: about 1 litre"], { daysPerWeek: 7, partOfDay: "morning" },
    { weeks: [2, 12], sessions: /\b(water|drink\w*|bottles?|hydrat\w*|refill\w*|glass\w*|sips?|track\w*)\b/i }),
  heldPlan("screen", "spend less time on my phone", ["Screen time now: 6 hours a day"], { daysPerWeek: 7, partOfDay: "evening" },
    { weeks: [2, 16], sessions: /\b(phone|screens?|apps?|offline|social media|notifications?|reading|read|walk|device|digital|detox)\b/i }),
  heldPlan("declutter", "declutter the whole flat before Holi", ["Rooms: 2 bedrooms, kitchen, hall"], { daysPerWeek: 2, partOfDay: "morning" },
    { weeks: [12, 14], sessions: /\b(declutter\w*|sort\w*|clear\w*|clean\w*|donat\w*|rooms?|kitchen|wardrobe|cupboards?|bedroom|hall|organis\w*|organiz\w*|tidy\w*)\b/i }),
  heldPlan("balcony", "grow tomatoes and chillies on my balcony", ["Plants kept so far: a money plant"], { daysPerWeek: 3, partOfDay: "morning" },
    { weeks: [8, 30], sessions: /\b(water\w*|plant\w*|seeds?|seedlings?|sow\w*|pots?|potting|prun\w*|feed\w*|fertili\w*|compost|garden\w*|soil|harvest\w*|pests?)\b/i }),
];

// ── Changing a plan ──────────────────────────────────────────────────────────
// expect per task: a number (exact), "up" or "down", or a part of day.
// Tasks not named must stay as they are. any: every change goes this way.
// Plan sessions (fixture): t-easy 3x 30 min morning, t-long 1x 45 morning;
// t-lesson 7x 15 evening, t-conv 2x 30 evening; t-build 2x 60 evening.

const adjust = (id, planId, change, expect) => ({ kind: "adjust", id, planId, change, expect });

export const ADJUST = [
  adjust("5k-lighter", "p-5k", "lighter", { any: "down" }),
  adjust("5k-harder", "p-5k", "make it harder, I'm finding it easy", { any: "up" }),
  adjust("5k-twice", "p-5k", "only twice a week for the easy runs", { "t-easy": { sessionsPerWeek: 2 } }),
  adjust("5k-long-hour", "p-5k", "make the long run an hour", { "t-long": { minutes: 60 } }),
  adjust("5k-evenings", "p-5k", "move all the runs to evenings", { "t-easy": { partOfDay: "evening" }, "t-long": { partOfDay: "evening" } }),
  adjust("es-conv-morning", "p-spanish", "move conversation practice to mornings", { "t-conv": { partOfDay: "morning" } }),
  adjust("es-lesson-4", "p-spanish", "a lesson every day is too much, 4 days is enough", { "t-lesson": { sessionsPerWeek: 4 } }),
  adjust("es-conv-45", "p-spanish", "longer conversation sessions, 45 min", { "t-conv": { minutes: 45 } }),
  adjust("site-shorter", "p-site", "the build sessions are too long", { "t-build": { minutes: "down" } }),
  adjust("site-four", "p-site", "I can do 4 build sessions a week now", { "t-build": { sessionsPerWeek: 4 } }),
  adjust("site-lunch", "p-site", "do the builds at lunch instead", { "t-build": { partOfDay: "midday" } }),
];

// ── Quick add ────────────────────────────────────────────────────────────────
// Today is Tuesday 2026-12-15. A field set to null must be left out; a field
// not listed isn't checked.

const quick = (id, text, expect) => ({ kind: "quick", id, text, expect });

export const QUICK = [
  quick("dentist", "dentist tomorrow at 3pm", { title: /dentist/i, dateISO: "2026-12-16", startTime: "15:00", durationMinutes: null }),
  quick("gym-fri", "gym friday 7am for an hour", { title: /gym/i, dateISO: "2026-12-18", startTime: "07:00", durationMinutes: 60, categoryId: "c-str" }),
  quick("call", "call mom", { title: /call mom/i, dateISO: null, startTime: null, durationMinutes: null }),
  quick("spanish-tonight", "30 min spanish practice tonight at 8", { title: /spanish/i, dateISO: "2026-12-15", startTime: "20:00", durationMinutes: 30, categoryId: "c-lang" }),
  quick("read-pages", "read 20 pages", { title: /read/i, dateISO: null, startTime: null, categoryId: "c-read" }),
  quick("long-run", "long run saturday morning 90 mins", { title: /long run/i, dateISO: "2026-12-19", startTime: null, durationMinutes: 90, categoryId: "c-run" }),
  quick("rent", "pay rent on monday", { title: /rent/i, dateISO: "2026-12-21", startTime: null }),
  quick("deep-work", "deep work block 2-4pm tomorrow", { dateISO: "2026-12-16", startTime: "14:00", durationMinutes: 120, categoryId: "c-work" }),
  quick("design-meeting", "meeting with the design team on thursday at 11am", { title: /design/i, dateISO: "2026-12-17", startTime: "11:00", categoryId: null }),
  quick("haircut", "haircut today 5pm", { title: /haircut/i, dateISO: "2026-12-15", startTime: "17:00" }),
  quick("easy-run", "45 minute easy run", { title: /easy run/i, dateISO: null, startTime: null, durationMinutes: 45, categoryId: "c-run" }),
  quick("study", "study for the exam in 3 days, 2 hours", { title: /study/i, dateISO: "2026-12-18", durationMinutes: 120 }),
  quick("groceries", "pick up groceries at 6:30pm", { title: /groceries/i, startTime: "18:30", categoryId: null }),
  quick("yoga", "yoga sunday 8:00", { title: /yoga/i, dateISO: "2026-12-20", startTime: "08:00" }),
  quick("standup", "standup at 9:30 for 15 min", { title: /standup/i, startTime: "09:30", durationMinutes: 15 }),
];

// The same sentences, typed to the Assistant. Its own rules read these first.
export const SAY = QUICK.map((c) => ({ ...c, kind: "say" }));

// ── Steps for a task ─────────────────────────────────────────────────────────

const steps = (id, title, kind, categoryTitle, durationMinutes) => ({ kind: "steps", id, title, taskKind: kind, categoryTitle, durationMinutes });

export const STEPS = [
  steps("push", "Upper body push", "strength", "Strength", 45),
  steps("legs", "Leg day", "strength", "Strength", 60),
  steps("easy", "Easy run", "cardio", "Running", 30),
  steps("intervals", "Interval run", "cardio", "Running", 40),
  steps("blog", "Write blog post", "general", "Deep work", 90),
  steps("review", "Weekly review", "general", undefined, 30),
  steps("conv", "Spanish conversation practice", "general", "Language", 30),
  steps("kitchen", "Clean the kitchen", "general", undefined, 20),
];

// ── Today's note ─────────────────────────────────────────────────────────────

export const TODAY_NOTES = [
  { kind: "today", id: "lunchtime", at: "2026-12-15T13:00:00" },
  { kind: "today", id: "early", at: "2026-12-15T06:00:00" },
  { kind: "today", id: "evening", at: "2026-12-15T19:45:00" },
];

export const ALL = [...ROUTE, ...INTAKE, ...PLAN, ...SEEN_PLANS, ...NEW_PLANS, ...ADJUST, ...QUICK, ...SAY, ...TASKS, ...HELD, ...STEPS, ...TODAY_NOTES];
