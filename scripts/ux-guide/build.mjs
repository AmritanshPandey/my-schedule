#!/usr/bin/env node
/**
 * Builds docs/ux/guide/index.html from the screenshots and manifest that
 * `playwright test -c playwright.ux.config.ts` writes (tests/ux-guide/*).
 * Run both with `npm run ux:guide`. The output is generated and gitignored.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const OUT = "docs/ux/guide";
const MANIFEST = join(OUT, "manifest");

/** Flow order, titles and what each one is for. Keys match the spec's flow ids. */
const FLOWS = [
  { id: "first-run", title: "First run", goal: "A new user gets from an empty app to a plan and a first task on the day." },
  { id: "do-the-day", title: "Do the day", goal: "The core loop: see what's next, open it, work through it, mark it done." },
  { id: "when-things-slip", title: "When things slip", goal: "Moving, skipping or missing a task, and dealing with what slipped yesterday." },
  { id: "add-task", title: "Adding a task", goal: "Creating and editing a task, with the shortcuts that save typing." },
  { id: "task-types", title: "Task types", goal: "Tasks, and blocks that only hold time; one-off and multi-week schedules; exercises; tasks in several slots." },
  { id: "subtasks", title: "Steps", goal: "Breaking a task into steps: on the row, in the task, ticking them off and editing them." },
  { id: "plans", title: "Goals and plans", goal: "Each goal holds its plans and routines: a plan's tasks, its milestones and how it's tracking." },
  { id: "routines", title: "Routines", goal: "Daily habits, checked off in one tap, with runs and amounts." },
  { id: "tracking", title: "Tracking", goal: "Numbers that measure progress, logged as check-ins." },
  { id: "time-off", title: "Time off", goal: "Booking a break so nothing is expected and streaks hold." },
  { id: "settings", title: "Settings", goal: "Account, appearance, schedule, reminders, categories and data." },
  { id: "notes", title: "Notes and wallpaper", goal: "Notes linked to tasks, and today's plan as a lock-screen image." },
  { id: "more-screens", title: "More screens", goal: "The rest of the app: the full Overview, edit mode, past days, goals, the routine month, adding a routine and note templates." },
  { id: "dark-mode", title: "Dark mode", goal: "The key screens in the dark theme." },
];

/** The seeded situation each scenario starts from. */
const SCENARIOS = {
  fresh: { label: "New user", about: "An empty schedule, starting from one question." },
  busy: { label: "Busy day", about: "The demo schedule part-way through Sunday morning: three of seven tasks done." },
  "from-overview": { label: "From Overview", about: "The same day, finished straight from the Overview card without opening Today." },
  "day-done": { label: "Day done", about: "Every task for today is complete." },
  "missed-yesterday": { label: "Missed yesterday", about: "Saturday's tasks were all missed, so Overview has things to deal with." },
  "inside-a-goal": { label: "Several plans", about: "Spanish Fluency has two plans and a routine working toward it." },
  paused: { label: "Paused plan", about: "Spanish Fluency is on hold." },
  "on-vacation": { label: "On a break", about: "Time off runs from today to Saturday 5 December." },
};
const SCENARIO_ORDER = Object.keys(SCENARIOS);

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

if (!existsSync(MANIFEST)) {
  console.error(`No manifest in ${MANIFEST}. Run the capture first: npx playwright test -c playwright.ux.config.ts`);
  process.exit(1);
}

// flow -> scenario -> steps
const byFlow = new Map();
for (const f of readdirSync(MANIFEST).filter((n) => n.endsWith(".json"))) {
  const steps = JSON.parse(readFileSync(join(MANIFEST, f), "utf8"));
  if (!steps.length) continue;
  const { flow, scenario } = steps[0];
  if (!byFlow.has(flow)) byFlow.set(flow, new Map());
  byFlow.get(flow).set(scenario, steps.sort((a, b) => a.step - b.step));
}

const flows = FLOWS.filter((f) => byFlow.has(f.id));
const unknown = [...byFlow.keys()].filter((id) => !FLOWS.some((f) => f.id === id));
for (const id of unknown) flows.push({ id, title: id, goal: "" });

let screenCount = 0;
const flowHtml = flows.map((flow, fi) => {
  const scen = byFlow.get(flow.id);
  const keys = [...scen.keys()].sort((a, b) => SCENARIO_ORDER.indexOf(a) - SCENARIO_ORDER.indexOf(b));
  const tabs = keys.length > 1
    ? `<div class="tabs" role="tablist" aria-label="${esc(flow.title)} scenarios">${keys.map((k, i) =>
        `<button type="button" role="tab" id="tab-${flow.id}-${k}" aria-controls="panel-${flow.id}-${k}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${esc(SCENARIOS[k]?.label ?? k)}<span class="n">${scen.get(k).length}</span></button>`).join("")}</div>`
    : "";
  const panels = keys.map((k, i) => {
    const steps = scen.get(k);
    screenCount += steps.length;
    const dark = steps[0].theme === "dark";
    const cards = steps.map((s, si) => `
        <li class="step">
          <button type="button" class="shot${dark ? " is-dark" : ""}" data-full="shots/${esc(s.file)}" data-caption="${esc(`${flow.title} · ${SCENARIOS[k]?.label ?? k} · ${s.step}. ${s.title}`)}" aria-label="Enlarge step ${s.step}, ${esc(s.title)}">
            <img src="shots/${esc(s.file)}" alt="${esc(s.title)}: ${esc(s.note)}" loading="${fi < 2 ? "eager" : "lazy"}" width="390" height="844">
          </button>
          <div class="cap">
            <p class="t"><span class="num">${s.step}</span>${esc(s.title)}</p>
            <p class="note">${esc(s.note)}</p>
          </div>
          ${si < steps.length - 1 ? '<span class="arrow" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>' : ""}
        </li>`).join("");
    return `
      <div class="panel" role="${keys.length > 1 ? "tabpanel" : "group"}" id="panel-${flow.id}-${k}"${keys.length > 1 ? ` aria-labelledby="tab-${flow.id}-${k}"` : ""}${i === 0 ? "" : " hidden"}>
        <p class="scenario">${keys.length > 1 && !dark ? "" : `<span class="chip${dark ? " chip-dark" : ""}">${esc(dark ? "Dark theme" : (SCENARIOS[k]?.label ?? k))}</span>`}${esc(SCENARIOS[k]?.about ?? "")}</p>
        <div class="rail"><ol class="steps">${cards}
        </ol></div>
      </div>`;
  }).join("");
  return `
  <section class="flow" id="${flow.id}" aria-labelledby="h-${flow.id}">
    <header class="flow-head">
      <p class="eyebrow">Flow ${fi + 1}</p>
      <h2 id="h-${flow.id}">${esc(flow.title)}</h2>
      <p class="goal">${esc(flow.goal)}</p>
    </header>
    ${tabs}${panels}
  </section>`;
}).join("");

const nav = flows.map((f, i) => `<a href="#${f.id}"><span class="i">${i + 1}</span>${esc(f.title)}</a>`).join("");
const built = new Date().toISOString().slice(0, 10);

const html = `<title>PlanR UX Flow Guide</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito+Sans:opsz,wght@6..12,400;6..12,600;6..12,700;6..12,800&display=swap">
<style>
/* Layout: a header, a sticky flow index, then one section per flow whose steps run left to right as phone screens. */
:root {
  --page: #f2f1ee; --card: #ffffff; --ink: #121212; --body: #3b3a37; --muted: #6f6d68;
  --line: #e2e0db; --done: #14853f; --done-bg: #e6f3ea; --chip: #121212; --on-chip: #ffffff;
  --shadow: 0 1px 2px rgb(18 18 18 / .06), 0 8px 24px rgb(18 18 18 / .08);
  --scrim: rgb(18 18 18 / .82);
  --font: "Avenir Next", "Nunito Sans", system-ui, -apple-system, "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {
  --page: #0e0e0d; --card: #1a1a19; --ink: #f4f3f0; --body: #cfcdc8; --muted: #9a978f;
  --line: #2c2b29; --done: #3ccf74; --done-bg: #12301d; --chip: #f4f3f0; --on-chip: #121212;
  --shadow: 0 1px 2px rgb(0 0 0 / .4), 0 8px 24px rgb(0 0 0 / .35); --scrim: rgb(0 0 0 / .86); color-scheme: dark;
} }
:root[data-theme="dark"] {
  --page: #0e0e0d; --card: #1a1a19; --ink: #f4f3f0; --body: #cfcdc8; --muted: #9a978f;
  --line: #2c2b29; --done: #3ccf74; --done-bg: #12301d; --chip: #f4f3f0; --on-chip: #121212;
  --shadow: 0 1px 2px rgb(0 0 0 / .4), 0 8px 24px rgb(0 0 0 / .35); --scrim: rgb(0 0 0 / .86); color-scheme: dark;
}
* { box-sizing: border-box; }
[hidden] { display: none !important; }
body { background: var(--page); color: var(--body); font-family: var(--font); font-size: 15px; line-height: 1.5; -webkit-font-smoothing: antialiased; }
body::before { content: ""; position: fixed; inset: 0 0 auto; height: env(safe-area-inset-top, 0px); z-index: 10; background: var(--page); }
.wrap { max-width: 1320px; margin: 0 auto; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
h1, h2, .t { color: var(--ink); text-wrap: balance; }
.intro { padding-block: 48px 28px; display: grid; gap: 20px; }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 20px; color: var(--ink); letter-spacing: -.01em; }
.brand svg { color: var(--ink); }
.brand .dot { color: var(--done); }
h1 { font-size: clamp(30px, 5vw, 48px); line-height: 1.05; letter-spacing: -.025em; font-weight: 800; margin: 0; max-width: 18ch; }
.lede { margin: 0; max-width: 62ch; font-size: 17px; }
.facts { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.facts li { background: var(--card); border: 1px solid var(--line); border-radius: 6px; padding: 6px 12px; font-size: 13px; color: var(--muted); font-variant-numeric: tabular-nums; }
.facts b { color: var(--ink); font-weight: 700; }
.index { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 5; background: color-mix(in srgb, var(--page) 92%, transparent); backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px); border-bottom: 1px solid var(--line); }
.index .wrap { display: flex; gap: 6px; overflow-x: auto; padding-block: 10px; scrollbar-width: none; }
.index .wrap::-webkit-scrollbar { display: none; }
.index a { flex: none; display: inline-flex; align-items: center; gap: 8px; min-height: 36px; padding: 0 14px 0 6px; border-radius: 8px; color: var(--ink); text-decoration: none; font-weight: 600; font-size: 14px; border: 1px solid var(--line); background: var(--card); }
.index a .i { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 5px; background: var(--page); font-size: 12px; font-weight: 700; color: var(--muted); font-variant-numeric: tabular-nums; }
.index a[aria-current="true"] { background: var(--chip); color: var(--on-chip); border-color: var(--chip); }
.index a[aria-current="true"] .i { background: color-mix(in srgb, var(--on-chip) 18%, transparent); color: var(--on-chip); }
.flow { padding-block: 44px 8px; scroll-margin-top: 64px; border-bottom: 1px solid var(--line); }
.flow:last-of-type { border-bottom: 0; }
.flow-head { display: grid; gap: 4px; margin-bottom: 16px; }
.eyebrow { margin: 0; font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--muted); }
h2 { margin: 0; font-size: clamp(24px, 3.4vw, 32px); letter-spacing: -.02em; line-height: 1.15; font-weight: 800; }
.goal { margin: 0; max-width: 62ch; }
.tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.tabs button { font: inherit; font-weight: 600; font-size: 14px; min-height: 40px; padding: 0 8px 0 14px; display: inline-flex; align-items: center; gap: 8px; border-radius: 8px; border: 1px solid var(--line); background: var(--card); color: var(--ink); cursor: pointer; }
.tabs button .n { min-width: 22px; height: 22px; padding: 0 6px; border-radius: 5px; background: var(--page); color: var(--muted); font-size: 12px; display: grid; place-items: center; font-variant-numeric: tabular-nums; }
.tabs button[aria-selected="true"] { background: var(--chip); color: var(--on-chip); border-color: var(--chip); }
.tabs button[aria-selected="true"] .n { background: color-mix(in srgb, var(--on-chip) 18%, transparent); color: var(--on-chip); }
.scenario { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 0 0 4px; color: var(--muted); font-size: 14px; }
.chip { display: inline-flex; align-items: center; height: 24px; padding: 0 10px; border-radius: 5px; background: var(--done-bg); color: var(--done); font-size: 12px; font-weight: 700; letter-spacing: .02em; }
.chip-dark { background: #121212; color: #f4f3f0; }
.rail { overflow-x: auto; margin-inline: calc(-1 * max(16px, env(safe-area-inset-left, 0px))); padding-inline: max(16px, env(safe-area-inset-left, 0px)); scroll-snap-type: x proximity; scroll-padding-inline: 16px; }
.steps { list-style: none; margin: 0; padding: 16px 0 28px; display: flex; gap: 0; width: max-content; }
/* --phone is the screen width, --gap the space between screens; the arrow sits centred in that gap. */
.steps { --phone: 216px; --gap: 56px; }
.step { position: relative; width: calc(var(--phone) + var(--gap)); padding-right: var(--gap); scroll-snap-align: start; display: grid; align-content: start; gap: 14px; }
.step:last-child { width: calc(var(--phone) + 16px); padding-right: 16px; }
.shot { display: block; padding: 0; border: 0; background: none; cursor: zoom-in; border-radius: 12px; box-shadow: var(--shadow); outline: 1px solid var(--line); outline-offset: 0; overflow: hidden; width: var(--phone); aspect-ratio: 390 / 844; max-width: 100%; transition: transform .2s ease; }
.shot.is-dark { outline-color: #2c2b29; }
.shot img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
.shot:hover { transform: translateY(-2px); }
.shot:focus-visible, .tabs button:focus-visible, .index a:focus-visible, .lb button:focus-visible { outline: 3px solid var(--done); outline-offset: 3px; }
.arrow { position: absolute; right: calc((var(--gap) - 30px) / 2); top: calc(var(--phone) * 844 / 390 / 2 - 15px); width: 30px; height: 30px; display: grid; place-items: center; border-radius: 8px; background: var(--card); border: 1px solid var(--line); color: var(--ink); }
.cap { display: grid; gap: 4px; width: var(--phone); }
.t { margin: 0; font-weight: 700; font-size: 15px; line-height: 1.3; display: flex; gap: 8px; align-items: baseline; }
.num { flex: none; display: inline-grid; place-items: center; min-width: 22px; height: 22px; border-radius: 5px; background: var(--chip); color: var(--on-chip); font-size: 12px; font-weight: 700; font-variant-numeric: tabular-nums; transform: translateY(-1px); }
.note { margin: 0; font-size: 13.5px; line-height: 1.45; color: var(--body); }
.legend { padding-block: 40px 56px; display: grid; gap: 14px; }
.legend h2 { font-size: 22px; }
.legend dl { margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap: 10px; }
.legend div { background: var(--card); border: 1px solid var(--line); border-radius: 8px; padding: 14px 16px; }
.legend dt { color: var(--ink); font-weight: 700; }
.legend dd { margin: 2px 0 0; font-size: 14px; }
.legend p { margin: 0; color: var(--muted); font-size: 14px; max-width: 70ch; }
.lb { position: fixed; inset: 0; z-index: 20; background: var(--scrim); display: grid; grid-template-rows: 1fr auto; place-items: center; padding: calc(env(safe-area-inset-top, 0px) + 16px) max(16px, env(safe-area-inset-right, 0px)) calc(env(safe-area-inset-bottom, 0px) + 16px) max(16px, env(safe-area-inset-left, 0px)); gap: 12px; }
.lb img { max-height: calc(100vh - 120px); max-width: 100%; width: auto; border-radius: 12px; box-shadow: 0 20px 60px rgb(0 0 0 / .5); }
.lb .bar { display: flex; align-items: center; gap: 10px; color: #f4f3f0; font-weight: 600; font-size: 14px; max-width: 100%; }
.lb .bar span { min-width: 0; text-align: center; }
.lb button { flex: none; width: 44px; height: 44px; border-radius: 8px; border: 0; background: rgb(255 255 255 / .14); color: #fff; font: inherit; font-size: 20px; cursor: pointer; display: grid; place-items: center; }
.lb .close { position: absolute; top: calc(env(safe-area-inset-top, 0px) + 12px); right: max(12px, env(safe-area-inset-right, 0px)); }
footer { padding-block: 0 48px; color: var(--muted); font-size: 13px; }
@media (max-width: 560px) {
  .intro { padding-block: 28px 20px; }
  .steps { --phone: 180px; --gap: 44px; }
}
@media (prefers-reduced-motion: reduce) { .shot { transition: none; } .shot:hover { transform: none; } html { scroll-behavior: auto; } }
@media (prefers-reduced-motion: no-preference) { html { scroll-behavior: smooth; } }
</style>

<div class="wrap intro">
  <div class="brand" aria-label="planr.">
    <svg width="26" height="22" viewBox="0 0 26 22" aria-hidden="true"><rect x="0" y="0" width="26" height="5" rx="2.5" fill="currentColor"/><rect x="0" y="8.5" width="18" height="5" rx="2.5" fill="currentColor"/><circle cx="2.5" cy="19.5" r="2.5" class="dot" fill="currentColor"/></svg>
    planr.
  </div>
  <h1>How PlanR works, screen by screen</h1>
  <p class="lede">Every main flow on iPhone, captured from the real app with seeded data. Each flow runs left to right. Where a flow behaves differently depending on the situation, the tabs switch between scenarios. Tap any screen to see it full size.</p>
  <ul class="facts">
    <li><b>${flows.length}</b> flows</li>
    <li><b>${screenCount}</b> screens</li>
    <li>iPhone, 390 × 844 pt</li>
    <li>Clock fixed at <b>Sun 29 Nov 2026, 9:30 AM</b></li>
    <li>Captured ${built}</li>
  </ul>
</div>

<nav class="index" aria-label="Flows"><div class="wrap">${nav}</div></nav>

<main class="wrap">${flowHtml}
  <section class="legend" aria-labelledby="h-scen">
    <h2 id="h-scen">Scenarios</h2>
    <p>Each scenario starts from the same demo schedule and changes one thing. Rebuild this guide with <code>npm run ux:guide</code> after a UI change.</p>
    <dl>${SCENARIO_ORDER.map((k) => `<div><dt>${esc(SCENARIOS[k].label)}</dt><dd>${esc(SCENARIOS[k].about)}</dd></div>`).join("")}</dl>
  </section>
</main>
<footer class="wrap">Generated by scripts/ux-guide/build.mjs from tests/ux-guide.</footer>

<div class="lb" id="lb" role="dialog" aria-modal="true" aria-label="Screen" hidden>
  <img id="lb-img" alt="">
  <div class="bar"><button type="button" id="lb-prev" aria-label="Previous screen">&#8249;</button><span id="lb-cap"></span><button type="button" id="lb-next" aria-label="Next screen">&#8250;</button></div>
  <button type="button" class="close" id="lb-close" aria-label="Close">&#215;</button>
</div>

<script>
(() => {
  // Scenario tabs
  document.querySelectorAll(".tabs").forEach((list) => {
    const tabs = [...list.querySelectorAll("[role=tab]")];
    const select = (t) => {
      tabs.forEach((x) => { const on = x === t; x.setAttribute("aria-selected", on); x.tabIndex = on ? 0 : -1; document.getElementById(x.getAttribute("aria-controls")).hidden = !on; });
    };
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => select(t));
      t.addEventListener("keydown", (e) => {
        const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (d) { e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; select(n); n.focus(); }
      });
    });
  });

  // Lightbox over the visible panel's screens
  const lb = document.getElementById("lb"), img = document.getElementById("lb-img"), cap = document.getElementById("lb-cap");
  let set = [], at = 0, opener = null;
  const show = () => { const b = set[at]; img.src = b.dataset.full; img.alt = b.querySelector("img").alt; cap.textContent = b.dataset.caption; };
  const open = (b) => { opener = b; set = [...b.closest(".steps").querySelectorAll(".shot")]; at = set.indexOf(b); show(); lb.hidden = false; document.getElementById("lb-close").focus(); };
  const close = () => { lb.hidden = true; opener?.focus(); };
  const step = (d) => { at = (at + d + set.length) % set.length; show(); };
  document.querySelectorAll(".shot").forEach((b) => b.addEventListener("click", () => open(b)));
  document.getElementById("lb-close").addEventListener("click", close);
  document.getElementById("lb-prev").addEventListener("click", () => step(-1));
  document.getElementById("lb-next").addEventListener("click", () => step(1));
  lb.addEventListener("click", (e) => { if (e.target === lb) close(); });
  document.addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") close(); else if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1);
  });

  // Highlight the flow in view in the index
  const links = new Map([...document.querySelectorAll(".index a")].map((a) => [a.getAttribute("href").slice(1), a]));
  const mark = (id) => links.forEach((a, k) => a.setAttribute("aria-current", k === id));
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { mark(e.target.id); const a = links.get(e.target.id); if (a) { const r = a.parentElement; r.scrollTo({ left: a.offsetLeft - 16, behavior: "smooth" }); } } }), { rootMargin: "-30% 0px -60% 0px" });
    document.querySelectorAll(".flow").forEach((s) => io.observe(s));
  }
})();
</script>
`;

// ASCII-only output, so the page reads right with or without a charset header.
writeFileSync(join(OUT, "index.html"), html.replace(/[^\x00-\x7f]/gu, (c) => `&#${c.codePointAt(0)};`));
console.log(`Wrote ${join(OUT, "index.html")}: ${flows.length} flows, ${screenCount} screens.`);
