// Kids' side: reads data/catalog.json and shows categories and pictures.
// Tapping a picture plays its sound, or says the word with the browser's voice.

import { el, picture, LEVELS, visibleIn } from "./ui.js";
import { makeQuiz, pickOne, speakable } from "./quiz.js?v=2026-12-08b";

const app = document.getElementById("app");
let catalog = null;
let pickedQuestions = null; // data/quiz.json: hand-picked quiz questions for each class

// "enabled": ["preschool", "k1"] in data/quiz.json opens the quiz for just those classes;
// without it, every class has a quiz.
const quizOpen = (levelId) => !Array.isArray(pickedQuestions?.enabled) || pickedQuestions.enabled.includes(levelId);
let currentAudio = null;
let playingTile = null;
let playToken = 0; // goes up on every stop, so a waiting "say the word" step knows it was cancelled
let pauseTimer = null;

async function loadCatalog() {
  // ?v= skips the browser cache so newly added words show up quickly
  const res = await fetch(`data/catalog.json?v=${Date.now()}`);
  if (!res.ok) throw new Error(`Could not load catalog (${res.status})`);
  return res.json();
}

// Shows the speaker badge on a tile while its word is being said.
function setPlaying(tile) {
  if (playingTile) playingTile.classList.remove("playing");
  playingTile = tile;
  if (tile) tile.classList.add("playing");
}

// Every spoken word uses British English, to match the spelling on screen ("colour").
// Setting the language alone is not enough in some browsers (desktop Chrome keeps its
// US voice), so a British voice is also picked when the device has one. Voices can
// arrive a moment after the page loads, hence the "voiceschanged" listener.
const VOICE_LANG = "en-GB";
let britishVoice = null;
function findBritishVoice() {
  const voices = speechSynthesis.getVoices();
  britishVoice = voices.find((v) => /^en[-_]GB$/i.test(v.lang) && /female|libby|sonia|serena|kate|martha|uk english/i.test(v.name))
    || voices.find((v) => /^en[-_]GB$/i.test(v.lang)) || null;
}
if ("speechSynthesis" in window) {
  findBritishVoice();
  speechSynthesis.addEventListener?.("voiceschanged", findBritishVoice);
}
function useBritish(u) {
  u.lang = VOICE_LANG;
  if (britishVoice) u.voice = britishVoice;
}

function speak(text, onDone, rate = 0.85) {
  if (!("speechSynthesis" in window)) return onDone?.();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  useBritish(u);
  u.rate = rate;
  u.pitch = 1.1;
  if (onDone) {
    u.addEventListener("end", onDone);
    u.addEventListener("error", onDone);
  }
  speechSynthesis.speak(u);
}

// Long quiz questions (more than 7 words) are read more slowly, one sentence (or
// phrase) at a time with a short pause between, so they are easier to follow. Short
// ones keep the usual speed, with a pause only between two sentences.
// Keeps a sum like "2 + 2" or "7 × 8" on one line so it never breaks in the middle.
const keepMathTogether = (t) => String(t).replace(/(\S) ([+×÷=−-]) (?=[\d?])/g, "$1\u00a0$2\u00a0");
const LONG_QUESTION_WORDS = 7;
function speakQuestion(text, onDone) {
  const words = String(text).trim().split(/\s+/).length;
  const long = words > LONG_QUESTION_WORDS;
  const rate = long ? 0.72 : 0.85;
  // split into sentences; a long sentence with no commas also gets a breath before "and tap"
  // ("Look at the pictures" … "and tap the grandfather.")
  let parts = String(text).split(/(?<=[.?!])\s+/).filter((p) => p.trim());
  if (long) parts = parts.flatMap((p) => (p.split(/\s+/).length > 6 ? p.split(/\s+(?=and\s+tap\b)/i) : [p]));
  if (parts.length < 2 || !("speechSynthesis" in window)) return speak(text, onDone, rate);
  const token = playToken;
  let i = 0;
  const next = () => {
    if (token !== playToken) return; // stopped or another tap meanwhile
    if (i >= parts.length) return onDone?.();
    const part = parts[i++];
    if (i === 1) speak(part, next, rate);
    else pauseTimer = setTimeout(() => token === playToken && speak(part, next, rate), 350);
  };
  next();
}

function stopAll() {
  playToken++;
  clearTimeout(pauseTimer);
  if (currentAudio) {
    currentAudio.pause();
    currentAudio = null;
  }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  setPlaying(null);
}

// "One" -> "o-n-e"
// "Twenty-One" -> ["t-w-e-n-t-y", "o-n-e"] (one entry per word)
function spelledWords(word) {
  return String(word)
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .map((w) => [...w].join("-"));
}

function spelled(word) {
  return spelledWords(word).join(" ");
}

const SPELL_PAUSE_MS = 700; // gap between the last letter and the whole word

// Says the word with the device voice. For spelling categories: "O, N, E" … pause … "One".
function sayItem(item, spell, done) {
  // "say" (if there is one) is read instead of the name, e.g. a poster's definition
  if (!spell) return speak(item.say || item.name, done);
  const letters = [...spelled(item.name)].filter((c) => /\p{L}/u.test(c)).map((c) => c.toUpperCase()).join(", ");
  const token = playToken;
  speak(letters, () => {
    if (token !== playToken) return; // another card was tapped meanwhile
    pauseTimer = setTimeout(() => {
      if (token === playToken) speak(item.name, done);
    }, SPELL_PAUSE_MS);
  });
}

function playItem(item, tile, spell = false) {
  stopAll();
  setPlaying(tile);
  const done = () => {
    if (playingTile === tile) setPlaying(null);
  };
  if (!item.sound) return sayItem(item, spell, done);

  let fellBack = false;
  const fallback = () => {
    if (!fellBack) {
      fellBack = true;
      sayItem(item, spell, done);
    }
  };
  const audio = new Audio(item.sound);
  currentAudio = audio;
  audio.addEventListener("ended", done);
  audio.addEventListener("error", fallback);
  audio.play().catch(fallback);
}

// Chevron for the back button (SVG needs its own namespace, so el() can't make it).
function backIcon() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const attrs = { width: 32, height: 32, viewBox: "0 0 24 24", fill: "none", stroke: "#fff", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, v);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M15 5l-7 7 7 7");
  svg.append(path);
  return svg;
}

function bounce(node) {
  node.classList.remove("pop");
  void node.offsetWidth; // restart the animation
  node.classList.add("pop");
}

// letters in the longest part of a name ("Twenty-seven" wraps at the dash, so 6)
// A short word answer ("Montego Bay", 12 letters or fewer) is sized by its whole length,
// so it stays on one line; a longer one by its longest word, so it wraps neatly.
function answerLen(text) {
  const t = String(text);
  return t.length <= 12 ? t.length : longestWord(t);
}

function longestWord(name) {
  return Math.max(...String(name).split(/[\s-]+/).map((w) => w.length), 1);
}

// Shortcut buttons under the title on deeper pages: "🏠 Home", the class, and the category.
// Shortcut buttons: Home / class / category (and its parent category, if it has one).
function crumbs(level, cat) {
  const go = (hash) => () => {
    stopAll();
    location.hash = hash;
  };
  return el(
    "nav",
    { class: "crumbs", "aria-label": "Go back to" },
    el("button", { class: "crumb", type: "button", onclick: go("#/") }, "🏠 Home"),
    el("button", { class: "crumb", type: "button", onclick: go(`#/k/${level.id}`) }, level.name),
    ...catTrail(cat, level.id).map((c) => el("button", { class: "crumb", type: "button", onclick: go(`#/k/${level.id}/c/${encodeURIComponent(c.id)}`) }, c.name))
  );
}

// A category kept inside another one ("parent": "language-arts") is reached from that category.
// "parentFrom": "g4" keeps it inside its parent only from that class up; below that it has its own tile.
function parentOf(cat, levelId) {
  if (!cat?.parent) return null;
  const at = (id) => LEVELS.findIndex((l) => l.id === id);
  if (cat.parentFrom && at(levelId) < at(cat.parentFrom)) return null;
  return catalog.categories.find((c) => c.id === cat.parent) || null;
}

function catTrail(cat, levelId) {
  if (!cat) return [];
  const parent = parentOf(cat, levelId);
  return parent ? [parent, cat] : [cat];
}

// The big title at the top of a page; tapping it says it.
function pageTitle(text) {
  return el("h1", { class: "say-title", onclick: () => speak(text) }, text);
}

function backButton(hash) {
  return el("button", { class: "back", "aria-label": "Back", onclick: () => { stopAll(); location.hash = hash; } }, backIcon());
}

// Home: the four classes.
// ---------- welcome voice ----------

const GREETING = "Select your class and let's begin";
let greeted = false; // only once, when the website is first opened

// Says the greeting when the site opens. Most browsers block speech until the visitor
// has tapped the page, so if it can't start, it waits for the first tap or key press
// (unless that tap is on a class, which already says the class name).
function greetOnce() {
  if (greeted || !("speechSynthesis" in window)) return;
  greeted = true;
  let started = false;
  const onHome = () => !location.hash || location.hash === "#/";
  const say = () => {
    if (started || !onHome()) return;
    const u = new SpeechSynthesisUtterance(GREETING);
    useBritish(u);
    u.rate = 0.85;
    u.pitch = 1.1;
    u.addEventListener("start", () => (started = true));
    // Chrome can drop speech asked for straight after cancel(), so only cancel when needed
    if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
    speechSynthesis.speak(u);
    // if the browser swallowed it, try once more
    setTimeout(() => {
      if (!started && !speechSynthesis.speaking && !speechSynthesis.pending && onHome()) speechSynthesis.speak(u);
    }, 400);
  };
  // Listen for the first tap straight away, so an early click is not lost
  const events = ["pointerdown", "keydown", "touchend"];
  const onFirstTap = (e) => {
    events.forEach((t) => window.removeEventListener(t, onFirstTap, true));
    if (started || e.target.closest?.("button, a, .say-title")) return; // already talking, or they tapped something that talks
    say();
  };
  events.forEach((t) => window.addEventListener(t, onFirstTap, true));
  say(); // works straight away where the browser allows it
}

function renderHome() {
  const grid = el("div", { class: "grid classes" });
  for (const level of LEVELS) {
    grid.append(
      el(
        "button",
        {
          class: "tile class-tile",
          onclick: () => {
            speak(level.name);
            location.hash = `#/k/${level.id}`;
          },
        },
        el("span", { class: "class-name" }, level.name)
      )
    );
  }

  app.replaceChildren(
    el("header", { class: "top home-top" }, pageTitle("Brain Booster"), el("span", { class: "tagline" }, " - by Aunty Karen")),
    el(
      "div",
      { class: "intro" },
      el("p", {}, "Brain Booster is an interactive learning reinforcement tool designed to strengthen foundational skills."),
      el(
        "p",
        {},
        el("strong", {}, "Parent Instructions:"),
        " Select your child’s class level and encourage them to explore and enjoy the learning activities."
      )
    ),
    grid
  );
  setTimeout(greetOnce, 500);
}

// Classes that aren't ready yet show a "working on it" page instead of their words.
// Their words are kept in the catalog; take a class out of this list to open it up.
const COMING_SOON = new Set([]);

function renderComingSoon(level) {
  app.replaceChildren(
    el("header", { class: "top" }, backButton("#/"), pageTitle(level.name)),
    el(
      "div",
      { class: "soon" },
      el("span", { class: "soon-pic", "aria-hidden": "true" }, "🛠️"),
      el("p", { class: "soon-title" }, "We are working on it!"),
      el("p", { class: "soon-text" }, "Come back soon for new words.")
    )
  );
}

// A class: its categories (only ones with at least one word for this class).
function renderClass(levelId) {
  const level = LEVELS.find((l) => l.id === levelId);
  if (!level) {
    location.hash = "#/";
    return;
  }
  if (COMING_SOON.has(level.id)) return renderComingSoon(level);

  const grid = el("div", { class: "grid" });
  for (const cat of catalog.categories) {
    if (!visibleIn(cat, level.id) || parentOf(cat, level.id)) continue; // inner categories show inside their parent
    const items = (cat.items || []).filter((item) => visibleIn(item, level.id));
    if (!items.length) continue;
    const first = items[0];
    grid.append(
      el(
        "button",
        {
          class: "tile",
          "aria-label": cat.name,
          onclick: () => {
            speak(cat.name);
            location.hash = `#/k/${level.id}/c/${encodeURIComponent(cat.id)}`;
          },
        },
        // "useEmoji": true shows the category's emoji instead of a picture
        el("div", { class: "pic" }, picture(cat.useEmoji ? null : cat.cover || first.image, cat.emoji || first.emoji, cat.name)),
        el("span", { class: "label", style: `--len:${longestWord(cat.name)}` }, cat.name)
      )
    );
  }

  const best = readBest(level.id);
  app.replaceChildren(
    el("header", { class: "top" }, backButton("#/"), pageTitle(level.name)),
    grid.children.length ? grid : el("p", { class: "empty" }, "No pictures for this class yet."),
    // the quiz comes last: children explore every category first, then test themselves
    grid.children.length && quizOpen(level.id)
      ? el(
          "div",
          { class: "quiz-entry" },
          el(
            "button",
            { class: "quiz-start", type: "button", onclick: () => (location.hash = `#/k/${level.id}/quiz`) },
            "🎯 Quiz Time!",
            best ? el("span", { class: "quiz-start-best" }, `Best: ${best}`) : null
          )
        )
      : ""
  );
}

// A category inside a class: only the words for this class.
function renderCategory(levelId, catId) {
  const level = LEVELS.find((l) => l.id === levelId);
  const cat = catalog.categories.find((c) => c.id === catId);
  if (!level || !cat || COMING_SOON.has(level.id) || !visibleIn(cat, level.id)) {
    location.hash = level ? `#/k/${level.id}` : "#/";
    return;
  }

  const grid = el("div", { class: cat.poster ? "grid posters" : "grid" });
  const shown = (cat.items || []).filter((i) => visibleIn(i, level.id));
  // word cards (the picture is the word) all get the size that fits the longest one
  const isWordCard = (i) => !i.image && i.emoji === i.name;
  const longestCardWord = Math.max(0, ...shown.filter(isWordCard).map((i) => i.name.length));
  for (const item of shown) {
    const tile = el(
      "button",
      {
        class: "tile",
        "aria-label": item.name,
        onclick: () => {
          if (item.opensCategory) {
            // a card that opens a category kept inside this one (e.g. Parts of Speech in Language Arts)
            speak(item.name);
            location.hash = `#/k/${level.id}/c/${encodeURIComponent(item.opensCategory)}`;
            return;
          }
          if (opensPage(item)) {
            // a times table, division table, skip-counting or facts card opens its own page
            // every card says its name (look-only charts and posters stay silent inside);
            // a chart with an intro reads the intro instead, as soon as its page opens
            if (!item.chart?.intro) speak(item.name);
            location.hash = `#/k/${level.id}/c/${encodeURIComponent(cat.id)}/t/${encodeURIComponent(item.id)}`;
            return;
          }
          playItem(item, tile, cat.spell);
          bounce(tile);
        },
      },
      el("div", { class: "pic" }, picture(item.image, item.emoji, item.name)),
      cat.spell
        ? el(
            "span",
            { class: "label spell-label" },
            el(
              "span",
              {
                class: "spelled",
                style: `--len:${Math.max(...spelledWords(item.name).map((w) => w.length), 1)}`,
                "aria-hidden": "true",
              },
              // each word stays on one line; two-word numbers ("twenty-one") go on two lines
              spelledWords(item.name).map((w) => el("span", { class: "spelled-part" }, w))
            ),
            el("span", { class: "spelled-word" }, item.name.toLowerCase())
          )
        : el("span", { class: "label", style: `--len:${longestWord(item.name)}` }, item.name)
    );
    // the picture already IS the word (like "Wednesday"), so don't show it twice
    if (isWordCard(item)) {
      tile.classList.add("text-tile");
      const word = tile.querySelector(".pic .emoji");
      if (word && longestCardWord >= 2) {
        word.classList.add("text-long");
        word.style.setProperty("--len", Math.max(longestCardWord, 2));
      }
    }
    // skip-counting cards ("2s", "10s", "100s") all get the size that fits the longest
    if (item.skip) {
      const word = tile.querySelector(".pic .emoji");
      if (word) {
        word.classList.add("text-long");
        word.style.setProperty("--len", Math.max(3, ...shown.filter((i) => i.skip).map((i) => String(i.emoji || "").length)));
      }
    }
    if (cat.spell) tile.classList.add("spell-tile");
    grid.append(tile);
  }

  app.replaceChildren(
    // an inner category goes back to its parent category
    el("header", { class: "top" }, backButton(parentOf(cat, level.id) ? `#/k/${level.id}/c/${encodeURIComponent(cat.parent)}` : `#/k/${level.id}`), pageTitle(cat.name)),
    crumbs(level, parentOf(cat, level.id)),
    grid.children.length ? grid : el("p", { class: "empty" }, "No pictures here yet.")
  );
}

// ---------- pages with a list to read (times tables, skip counting, facts) ----------

// A "Read all" button for a list of rows. Each row has data-say with what to speak.
// Returns the button and a reset() for rows to call when tapped on their own.
function readAllButton(rows, label, pauseMs) {
  const button = el("button", { class: "read-all", type: "button" }, `▶ ${label}`);
  let reading = false;
  function reset() {
    reading = false;
    button.textContent = `▶ ${label}`;
  }
  button.addEventListener("click", () => {
    if (reading) {
      stopAll();
      return reset();
    }
    stopAll();
    reading = true;
    button.textContent = "■ Stop";
    const token = playToken;
    const next = (idx) => {
      if (token !== playToken) return; // stopped, or a row was tapped
      if (idx >= rows.length) {
        setPlaying(null);
        return reset();
      }
      setPlaying(rows[idx]);
      rows[idx].scrollIntoView({ block: "nearest", behavior: "smooth" });
      speak(rows[idx].dataset.say, () => {
        if (token !== playToken) return;
        pauseTimer = setTimeout(() => next(idx + 1), pauseMs);
      });
    };
    next(0);
  });
  return { button, reset };
}

// A row that says `text` when tapped.
function sayRow(cls, text, reader, ...children) {
  const row = el(
    "button",
    {
      class: cls,
      "aria-label": text,
      onclick: () => {
        reader.reset();
        stopAll();
        setPlaying(row);
        if (cls === "skip-bubble") bounce(row);
        speak(text, () => {
          if (playingTile === row) setPlaying(null);
        });
      },
    },
    ...children
  );
  row.dataset.say = text;
  return row;
}

function listPage(level, cat, item, ...content) {
  app.replaceChildren(
    el("header", { class: "top" }, backButton(`#/k/${level.id}/c/${encodeURIComponent(cat.id)}`), pageTitle(item.name)),
    crumbs(level, cat),
    ...content
  );
}

// ---------- multiplication tables ----------

const TABLE_UP_TO = 12; // each table runs 1 to 12
const TABLE_PAUSE_MS = 600; // gap between rows when reading the whole table

// A times table page: rows like "2 × 1 = 2". Tapping a row says "2 times 1 equals 2".
function renderTable(level, cat, item) {
  const n = Number(item.table);
  const rows = [];
  const reader = readAllButton(rows, "Read the whole table", TABLE_PAUSE_MS);
  for (let i = 1; i <= TABLE_UP_TO; i++) {
    rows.push(
      sayRow(
        "times-row",
        `${n} times ${i} equals ${n * i}`,
        reader,
        el("span", { class: "t-n" }, String(n)),
        el("span", { class: "t-op", "aria-hidden": "true" }, "×"),
        el("span", { class: "t-i" }, String(i)),
        el("span", { class: "t-op", "aria-hidden": "true" }, "="),
        el("span", { class: "t-ans" }, String(n * i))
      )
    );
  }
  listPage(level, cat, item, el("div", { class: "table-actions" }, reader.button), el("div", { class: "times-table" }, rows));
}

// ---------- division tables ----------

// A division table page: rows like "24 ÷ 2 = 12" (the times table turned around).
// Tapping a row says "24 divided by 2 equals 12". In the catalog: "divide": 2
function renderDivide(level, cat, item) {
  const n = Number(item.divide);
  const rows = [];
  const reader = readAllButton(rows, "Read the whole table", TABLE_PAUSE_MS);
  for (let i = 1; i <= TABLE_UP_TO; i++) {
    rows.push(
      sayRow(
        "times-row divide-row",
        `${n * i} divided by ${n} equals ${i}`,
        reader,
        el("span", { class: "t-n" }, String(n * i)),
        el("span", { class: "t-op", "aria-hidden": "true" }, "÷"),
        el("span", { class: "t-i" }, String(n)),
        el("span", { class: "t-op", "aria-hidden": "true" }, "="),
        el("span", { class: "t-ans" }, String(i))
      )
    );
  }
  listPage(level, cat, item, el("div", { class: "table-actions" }, reader.button), el("div", { class: "times-table" }, rows));
}

// ---------- skip counting ----------

const SKIP_PAUSE_MS = 350; // gap between numbers when counting along

// A skip-counting page: bubbles 2, 4, 6 … Tapping one says it; "Count along" says them all.
function renderSkip(level, cat, item) {
  const step = Number(item.skip);
  const upTo = Number(item.upTo) || step * 12;
  const bubbles = [];
  const reader = readAllButton(bubbles, "Count along", SKIP_PAUSE_MS);
  for (let n = step; n <= upTo; n += step) bubbles.push(sayRow("skip-bubble", String(n), reader, String(n)));
  listPage(
    level,
    cat,
    item,
    el("div", { class: "table-actions" }, reader.button),
    el("p", { class: "skip-hint" }, `Each jump adds ${step}`),
    el("div", { class: "skip-grid" }, bubbles)
  );
}

// ---------- facts ----------

const FACTS_PAUSE_MS = 700;

// A facts page: rows like "12 months = 1 year", said as "12 months equals 1 year".
// In the catalog: "facts": [["12 months", "1 year"], …]
function renderFacts(level, cat, item) {
  const rows = [];
  const reader = readAllButton(rows, "Read all the facts", FACTS_PAUSE_MS);
  for (const [left, right] of item.facts) {
    rows.push(
      sayRow(
        "times-row fact-row",
        `${left} equals ${right}`,
        reader,
        el("span", { class: "t-n f-left" }, left),
        el("span", { class: "t-op", "aria-hidden": "true" }, "="),
        el("span", { class: "t-ans f-right" }, right)
      )
    );
  }
  listPage(level, cat, item, el("div", { class: "table-actions" }, reader.button), el("div", { class: "times-table" }, rows));
}

// ---------- reference charts ----------

// A reference chart page: a plain table to look at (no voice).
// In the catalog: "chart": { "head": ["Fraction", …], "rows": [["1/2", "0.5", "50%"], …], "note": "optional line under the table", "voice": true to read rows aloud }
function renderChart(level, cat, item) {
  if (item.chart.groups) return renderGroupChart(level, cat, item);
  if (item.chart.sections) return renderSectionChart(level, cat, item);
  const { head = [], rows = [], note, voice } = item.chart;
  // tables with sentences in them (rules, formulas) get smaller, left-aligned text
  const wordy = rows.some((r) => r.some((c) => c.length > 14));
  // "voice": true makes each row say its words when tapped, e.g. "Begin, began, begun"
  const trs = [];
  const reader = voice ? readAllButton(trs, "Read the whole table", TABLE_PAUSE_MS) : null;
  for (const r of rows) {
    const tr = el("tr", {}, r.map((c) => el("td", {}, c)));
    if (voice) {
      const text = r.join(", ");
      tr.dataset.say = text;
      tr.classList.add("say-row");
      tr.tabIndex = 0;
      tr.setAttribute("role", "button");
      tr.setAttribute("aria-label", text);
      const play = () => {
        reader.reset();
        stopAll();
        setPlaying(tr);
        speak(text, () => {
          if (playingTile === tr) setPlaying(null);
        });
      };
      tr.addEventListener("click", play);
      tr.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          play();
        }
      });
    }
    trs.push(tr);
  }
  const table = el(
    "table",
    { class: wordy ? "chart chart-wordy" : "chart" },
    el("thead", {}, el("tr", {}, head.map((h) => el("th", {}, h)))),
    el("tbody", {}, trs)
  );
  listPage(
    level,
    cat,
    item,
    reader ? el("div", { class: "table-actions" }, reader.button) : "",
    el("div", { class: "times-table chart-card" }, table, note ? el("p", { class: "chart-note" }, note) : "")
  );
}

// Speech wants "Saint", not "St." (which can come out as "Street").
const sayable = (text) => text.replace(/\bSt\. /g, "Saint ");

// A row (or any element) that says `text` when tapped or picked with the keyboard.
function makeSayable(node, text, reader) {
  node.dataset.say = text;
  node.classList.add("say-row");
  node.tabIndex = 0;
  node.setAttribute("role", "button");
  node.setAttribute("aria-label", text);
  const play = (e) => {
    e.stopPropagation();
    reader.reset();
    stopAll();
    setPlaying(node);
    speak(text, () => {
      if (playingTile === node) setPlaying(null);
    });
  };
  node.addEventListener("click", play);
  node.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      play(e);
    }
  });
}

// A chart grouped under headings that span their rows, with an intro read when the page opens:
// "chart": { "intro": "…", "head": ["County", "Parish", "Capital"],
//            "groups": [{ "name": "Cornwall", "rows": [["Hanover", "Lucea"], …] }, …] }
// A row says "Hanover, capital Lucea"; a heading says just its name ("Cornwall").
function renderGroupChart(level, cat, item) {
  const { intro, head = [], groups = [] } = item.chart;
  const parts = []; // everything "Read the whole table" reads, in order
  const reader = readAllButton(parts, "Read the whole table", TABLE_PAUSE_MS);
  const introBox = intro ? el("p", { class: "chart-intro" }, "🔊 ", intro) : null;
  if (introBox) {
    makeSayable(introBox, intro, reader);
    parts.push(introBox);
  }
  const body = [];
  groups.forEach((g, gi) => {
    g.rows.forEach((r, ri) => {
      const tr = el("tr", { class: `group-${gi % 3}${ri === 0 ? " group-start" : ""}` });
      if (ri === 0) {
        const th = el("td", { class: "group-name", rowspan: g.rows.length }, g.name);
        makeSayable(th, sayable(g.name), reader);
        tr.append(th);
      }
      tr.append(...r.map((c) => el("td", {}, c)));
      makeSayable(tr, sayable(`${r[0]}, capital ${r[1]}`), reader);
      parts.push(tr);
      body.push(tr);
    });
  });
  const table = el(
    "table",
    { class: "chart chart-groups" },
    el("thead", {}, el("tr", {}, head.map((h) => el("th", {}, h)))),
    el("tbody", {}, body)
  );
  listPage(level, cat, item, el("div", { class: "table-actions" }, reader.button), el("div", { class: "times-table chart-card" }, introBox || "", table));
  if (intro) {
    setPlaying(introBox);
    speak(intro, () => {
      if (playingTile === introBox) setPlaying(null);
    });
  }
}

// Several small tables on one page, each under its own title:
// "chart": { "head": ["Term", "Fact"], "voice": true,
//            "sections": [{ "title": "Human Body", "rows": [["Heart", "Pumps blood around the body."], …] }, …] }
// With voice, a title says itself, a row says "Heart, Pumps blood…", and
// "Read the whole table" reads each title followed by its rows.
function renderSectionChart(level, cat, item) {
  const { head = [], sections = [], voice } = item.chart;
  const parts = [];
  const reader = voice ? readAllButton(parts, "Read the whole table", TABLE_PAUSE_MS) : null;
  const blocks = sections.map((sec, si) => {
    const title = el("h2", { class: `chart-section-title section-${si % 6}` }, sec.title);
    if (voice) {
      makeSayable(title, sec.title, reader);
      parts.push(title);
    }
    const trs = sec.rows.map((r) => {
      const tr = el("tr", {}, r.map((c) => el("td", {}, c)));
      if (voice) {
        makeSayable(tr, sayable(r.join(", ")), reader);
        parts.push(tr);
      }
      return tr;
    });
    const wordy = sec.rows.some((r) => r.some((c) => c.length > 14));
    return el(
      "section",
      { class: "chart-section" },
      title,
      el(
        "table",
        { class: wordy ? "chart chart-wordy" : "chart" },
        el("thead", {}, el("tr", {}, head.map((h) => el("th", {}, h)))),
        el("tbody", {}, trs)
      )
    );
  });
  listPage(
    level,
    cat,
    item,
    reader ? el("div", { class: "table-actions" }, reader.button) : "",
    el("div", { class: "times-table chart-card" }, blocks)
  );
}

// ---------- posters to look at ----------

// A poster page: the picture shown big, to read (no voice). In the catalog: "image": "…", "view": true
function renderPoster(level, cat, item) {
  listPage(
    level,
    cat,
    item,
    el("div", { class: "poster-view" }, el("img", { src: item.image, alt: item.name, decoding: "async" }))
  );
}

// ---------- smart quiz ----------

// #/k/<class>/quiz: a round of questions made from what this class can see (see quiz.js).
// A right answer on the first try scores a point; a wrong one says "try again" and
// lets the child keep going, so every question ends on the right answer.

const PRAISE = ["Well done!", "Great job!", "Super!", "You got it!", "Brilliant!", "Fantastic!"];
const TRY_AGAIN = ["Try again!", "Oops! Try again.", "Not quite. Try again!"];
const NEXT_QUESTION_MS = 1500; // pause after the praise, before the next question
const PRAISE_PAUSE_MS = 600; // pause between "Great job!" and the answer
const PRAISE_MAX_MS = 8000; // move on even if the device voice never says it has finished

let quizRun = 0; // goes up whenever a quiz starts or the page changes, so old quiz timers know to stop
let quizTimer = null;

// The best score for each class is kept on this device only.
const bestKey = (levelId) => `brainbooster.quiz.best.${levelId}`;
function readBest(levelId) {
  try {
    return Number(localStorage.getItem(bestKey(levelId))) || 0;
  } catch {
    return 0;
  }
}
function saveBest(levelId, score) {
  try {
    if (score > readBest(levelId)) localStorage.setItem(bestKey(levelId), String(score));
  } catch {
    /* private browsing: just don't keep it */
  }
}

// A choice (or the question's picture) shows as a picture when it has one, when its
// "picture" is a number or letter different from its name (like "7" for "Seven"),
// or when it is a single letter ("A"), shown big like on the Alphabet page.
const showsPicture = (c) => Boolean(c.image || (c.emoji && (c.emoji !== c.text || c.emoji.length <= 2)));

// An answer that is a colour (the word "Red" or the red circle) gets tape in that
// colour, so a card never shows red under yellow tape. Same shades as the Colours cards.
const TAPE_COLOURS = {
  red: "#E53935", blue: "#1E88E5", yellow: "#FDD835", green: "#43A047", orange: "#FB8C00",
  purple: "#8E24AA", pink: "#F48FB1", brown: "#8D5B3A", grey: "#9E9E9E", gray: "#9E9E9E", black: "#212121",
};
const tapeFor = (text) => TAPE_COLOURS[String(text).trim().toLowerCase()];

// Says the question; for "listen" questions, then plays the word itself.
function askAloud(q, button, lead = q.say) {
  stopAll();
  setPlaying(button);
  const token = playToken;
  speakQuestion(lead, () => {
    if (token !== playToken) return; // another tap meanwhile
    if (!q.word) return playingTile === button && setPlaying(null);
    pauseTimer = setTimeout(() => {
      if (token === playToken) playItem(q.word, button);
    }, 250);
  });
}

function renderQuiz(levelId) {
  const level = LEVELS.find((l) => l.id === levelId);
  if (!level || COMING_SOON.has(level.id) || !quizOpen(level.id)) {
    location.hash = level ? `#/k/${level.id}` : "#/";
    return;
  }
  const questions = makeQuiz(catalog, level.id, undefined, pickedQuestions);
  if (!questions.length) {
    location.hash = `#/k/${level.id}`;
    return;
  }
  clearTimeout(quizTimer);
  const run = ++quizRun;
  const alive = () => run === quizRun;
  let at = 0;
  let score = 0;

  const dots = questions.map(() => el("span", { class: "quiz-dot" }));
  const counter = el("p", { class: "quiz-count" });
  const stage = el("div", { class: "quiz-stage" });
  app.replaceChildren(
    el("header", { class: "top" }, backButton(`#/k/${level.id}`), pageTitle("Quiz Time")),
    crumbs(level, null),
    el("div", { class: "quiz-progress", "aria-hidden": "true" }, dots),
    counter,
    stage
  );
  show();

  function show() {
    const q = questions[at];
    let firstTry = true;
    let done = false;
    counter.textContent = `Question ${at + 1} of ${questions.length}`;
    dots[at].classList.add("now");

    const hear = el("button", { class: "quiz-hear", type: "button", "aria-label": "Hear the question again", onclick: () => askAloud(q, hear) }, "🔊");
    let prompt = null;
    if (q.prompt && showsPicture(q.prompt)) {
      // a number or letter ("27", "B", "3rd") needs less room than a photo
      prompt = el("div", { class: q.prompt.image ? "pic quiz-prompt-pic" : "pic quiz-prompt-pic quiz-prompt-sym" }, picture(q.prompt.image, q.prompt.emoji, ""));
    } else if (q.prompt) {
      prompt = el("p", { class: `quiz-prompt-text${q.prompt.text.length > 28 ? " long" : ""}` }, q.prompt.text);
    }

    // pictures sit in one row; 3 words sit in a row, 4 words make a 2 × 2 block
    const pics = q.choices.every(showsPicture);
    const count = q.choices.length;
    const cols = pics || count === 3 ? count : 2;
    const grid = el("div", { class: pics ? "quiz-choices" : "quiz-choices text-choices", style: `--cols:${cols}` });
    q.choices.forEach((c, i) => {
      const face = showsPicture(c)
        ? el("div", { class: "pic" }, picture(c.image, c.emoji, ""))
        : el("span", { class: "quiz-choice-text", style: `--len:${answerLen(c.text)}` }, c.text);
      // the name under the picture, styled like the cards on the category page
      const label = c.label && showsPicture(c) ? el("span", { class: "label", style: `--len:${longestWord(c.text)}` }, c.text) : null;
      const b = el("button", { class: "tile quiz-choice", type: "button", "aria-label": c.text, onclick: () => pick(b, i) }, face, label);
      if (tapeFor(c.text)) b.style.setProperty("--tape", tapeFor(c.text));
      grid.append(b);
    });

    stage.replaceChildren(
      el("div", { class: "quiz-card" }, el("div", { class: "quiz-ask" }, hear, el("p", { class: "quiz-question" }, keepMathTogether(q.ask))), prompt),
      grid
    );
    askAloud(q, hear);

    function pick(b, i) {
      if (done || b.disabled) return;
      if (i !== q.answer) {
        firstTry = false;
        b.disabled = true;
        b.classList.add("wrong");
        // "Try again!", then the word once more for listening questions
        askAloud(q, hear, pickOne(TRY_AGAIN));
        return;
      }
      done = true;
      if (firstTry) score++;
      dots[at].classList.remove("now");
      dots[at].classList.add(firstTry ? "got" : "helped");
      b.classList.add("right");
      bounce(b);
      for (const other of grid.children) if (other !== b) other.disabled = true;

      let moved = false;
      const next = () => {
        if (moved || !alive()) return;
        moved = true;
        clearTimeout(quizTimer);
        quizTimer = setTimeout(() => {
          if (!alive()) return;
          at++;
          if (at < questions.length) show();
          else finish();
        }, NEXT_QUESTION_MS);
      };
      stopAll();
      // "Great job!" … short pause … then the answer (if the question has one to explain)
      const explain = q.explain ? speakable(q.explain) : "";
      speak(pickOne(PRAISE), () => {
        if (!explain) return next();
        setTimeout(() => !moved && alive() && speak(explain, next), PRAISE_PAUSE_MS);
      });
      quizTimer = setTimeout(next, PRAISE_MAX_MS);
    }
  }

  function finish() {
    saveBest(level.id, score);
    const total = questions.length;
    // 3 stars for nearly all right (13 of 15, or 5 of 5), 2 for most of them
    const stars = score >= Math.ceil(total * 0.85) ? 3 : score >= Math.ceil(total * 0.6) ? 2 : 1;
    const cheer = stars === 3 ? "Amazing!" : stars === 2 ? "Great job!" : "Good try!";
    counter.textContent = "";
    stage.replaceChildren(
      el(
        "div",
        { class: "soon quiz-done" },
        el("p", { class: "quiz-stars", "aria-label": `${stars} of 3 stars` }, [1, 2, 3].map((s) => el("span", { class: s <= stars ? "on" : "off" }, "⭐"))),
        el("p", { class: "soon-title" }, cheer),
        el("p", { class: "quiz-score" }, `You got ${score} out of ${total}!`),
        el("p", { class: "quiz-best" }, `Best score: ${readBest(level.id)} out of ${total}`),
        el(
          "div",
          { class: "quiz-actions" },
          el("button", { class: "read-all", type: "button", onclick: () => { stopAll(); renderQuiz(level.id); window.scrollTo(0, 0); } }, "🔁 Play again"),
          el("button", { class: "read-all quiz-back", type: "button", onclick: () => { stopAll(); location.hash = `#/k/${level.id}`; } }, `Back to ${level.name}`)
        )
      )
    );
    stopAll();
    speak(`${cheer} You got ${score} out of ${total}!`);
  }
}

// Cards that open their own page instead of just saying their name.
function opensPage(item) {
  return Boolean(item.table || item.divide || item.skip || item.facts || item.chart || item.view);
}

// #/k/<class>/c/<category>/t/<card>: a times table, division table, skip-counting or facts page.
function renderCardPage(levelId, catId, itemId) {
  const level = LEVELS.find((l) => l.id === levelId);
  const cat = catalog.categories.find((c) => c.id === catId);
  const item = cat?.items.find((i) => i.id === itemId);
  if (!level || !cat || !item || !opensPage(item) || !visibleIn(cat, level.id) || !visibleIn(item, level.id)) {
    location.hash = level && cat ? `#/k/${level.id}/c/${encodeURIComponent(cat.id)}` : "#/";
    return;
  }
  if (item.table) renderTable(level, cat, item);
  else if (item.divide) renderDivide(level, cat, item);
  else if (item.skip) renderSkip(level, cat, item);
  else if (item.chart) renderChart(level, cat, item);
  else if (item.view) renderPoster(level, cat, item);
  else renderFacts(level, cat, item);
}

function route() {
  // don't stopAll() here: tapping a tile says its name and then changes the page
  setPlaying(null);
  quizRun++; // a quiz that was showing stops moving on to its next question
  clearTimeout(quizTimer);
  const hash = location.hash;
  // the home page fills exactly one screen (see .on-home in style.css)
  document.body.classList.toggle("on-home", !/^#\/k\//.test(hash));
  let m;
  if ((m = hash.match(/^#\/k\/([^/]+)\/c\/([^/]+)\/t\/(.+)$/)))
    renderCardPage(decodeURIComponent(m[1]), decodeURIComponent(m[2]), decodeURIComponent(m[3]));
  else if ((m = hash.match(/^#\/k\/([^/]+)\/quiz$/))) renderQuiz(decodeURIComponent(m[1]));
  else if ((m = hash.match(/^#\/k\/([^/]+)\/c\/(.+)$/))) renderCategory(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
  else if ((m = hash.match(/^#\/k\/([^/]+)$/))) renderClass(decodeURIComponent(m[1]));
  else renderHome();
  window.scrollTo(0, 0);
}

async function start() {
  try {
    catalog = await loadCatalog();
    catalog.categories ||= [];
    // the hand-picked questions are optional: without them the quiz makes all its own
    pickedQuestions = await fetch(`data/quiz.json?v=${Date.now()}`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
    window.addEventListener("hashchange", route);
    route();
  } catch (err) {
    app.replaceChildren(el("p", { class: "empty" }, "Oops, could not load the pictures. Please refresh."));
    console.error(err);
  }
}

start();
