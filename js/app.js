// Kids' side: reads data/catalog.json and shows categories and pictures.
// Tapping a picture plays its sound, or says the word with the browser's voice.

import { el, picture, LEVELS, visibleIn } from "./ui.js";

const app = document.getElementById("app");
let catalog = null;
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

function speak(text, onDone) {
  if (!("speechSynthesis" in window)) return onDone?.();
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = 0.85;
  u.pitch = 1.1;
  if (onDone) {
    u.addEventListener("end", onDone);
    u.addEventListener("error", onDone);
  }
  speechSynthesis.speak(u);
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
  if (!spell) return speak(item.name, done);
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
function longestWord(name) {
  return Math.max(...String(name).split(/[\s-]+/).map((w) => w.length), 1);
}

function backButton(hash) {
  return el("button", { class: "back", "aria-label": "Back", onclick: () => { stopAll(); location.hash = hash; } }, backIcon());
}

// Home: the four classes.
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
    el("header", { class: "top home-top" }, el("h1", {}, "Brain Booster"), el("span", { class: "tagline" }, " - by Aunty Karen")),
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
}

// Classes that aren't ready yet show a "working on it" page instead of their words.
// Their words are kept in the catalog; take a class out of this list to open it up.
const COMING_SOON = new Set([]);

function renderComingSoon(level) {
  app.replaceChildren(
    el("header", { class: "top" }, backButton("#/"), el("h1", {}, level.name)),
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
    if (!visibleIn(cat, level.id)) continue;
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
        el("div", { class: "pic" }, picture(cat.cover || first.image, cat.emoji || first.emoji, cat.name)),
        el("span", { class: "label", style: `--len:${longestWord(cat.name)}` }, cat.name)
      )
    );
  }

  app.replaceChildren(
    el("header", { class: "top" }, backButton("#/"), el("h1", {}, level.name)),
    grid.children.length ? grid : el("p", { class: "empty" }, "No pictures for this class yet.")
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

  const grid = el("div", { class: "grid" });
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
          if (item.table || item.skip) {
            // a times table or skip-counting card opens its own page
            speak(item.name);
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
    el("header", { class: "top" }, backButton(`#/k/${level.id}`), el("h1", {}, cat.name)),
    grid.children.length ? grid : el("p", { class: "empty" }, "No pictures here yet.")
  );
}

// ---------- multiplication tables ----------

const TABLE_UP_TO = 12; // each table runs 1 to 12
const TABLE_PAUSE_MS = 600; // gap between rows when reading the whole table

// A times table page: rows like "2 × 1 = 2". Tapping a row says "2 times 1 equals 2".
function renderTable(levelId, catId, itemId) {
  const level = LEVELS.find((l) => l.id === levelId);
  const cat = catalog.categories.find((c) => c.id === catId);
  const item = cat?.items.find((i) => i.id === itemId);
  const n = Number(item?.table);
  const ok = item && (n || Number(item.skip) > 0);
  if (!level || !cat || !ok || !visibleIn(cat, level.id) || !visibleIn(item, level.id)) {
    location.hash = level && cat ? `#/k/${level.id}/c/${encodeURIComponent(cat.id)}` : "#/";
    return;
  }
  if (!n) return renderSkip(level, cat, item);

  const rows = [];
  for (let i = 1; i <= TABLE_UP_TO; i++) {
    const text = `${n} times ${i} equals ${n * i}`;
    const row = el(
      "button",
      {
        class: "times-row",
        "aria-label": text,
        onclick: () => {
          resetReadButton();
          stopAll();
          setPlaying(row);
          speak(text, () => {
            if (playingTile === row) setPlaying(null);
          });
        },
      },
      el("span", { class: "t-n" }, String(n)),
      el("span", { class: "t-op", "aria-hidden": "true" }, "×"),
      el("span", { class: "t-i" }, String(i)),
      el("span", { class: "t-op", "aria-hidden": "true" }, "="),
      el("span", { class: "t-ans" }, String(n * i))
    );
    row.dataset.say = text;
    rows.push(row);
  }

  const readBtn = el("button", { class: "read-all", type: "button" }, "▶ Read the whole table");
  let reading = false;
  function resetReadButton() {
    reading = false;
    readBtn.textContent = "▶ Read the whole table";
  }
  readBtn.addEventListener("click", () => {
    if (reading) {
      stopAll();
      return resetReadButton();
    }
    stopAll();
    reading = true;
    readBtn.textContent = "■ Stop";
    const token = playToken;
    const next = (idx) => {
      if (token !== playToken) return; // stopped, or a row was tapped
      if (idx >= rows.length) {
        setPlaying(null);
        return resetReadButton();
      }
      setPlaying(rows[idx]);
      rows[idx].scrollIntoView({ block: "nearest", behavior: "smooth" });
      speak(rows[idx].dataset.say, () => {
        if (token !== playToken) return;
        pauseTimer = setTimeout(() => next(idx + 1), TABLE_PAUSE_MS);
      });
    };
    next(0);
  });

  app.replaceChildren(
    el("header", { class: "top" }, backButton(`#/k/${level.id}/c/${encodeURIComponent(cat.id)}`), el("h1", {}, item.name)),
    el("div", { class: "table-actions" }, readBtn),
    el("div", { class: "times-table" }, rows)
  );
}

// ---------- skip counting ----------

const SKIP_PAUSE_MS = 350; // gap between numbers when counting along

// A skip-counting page: bubbles 2, 4, 6 … Tapping one says it; "Count along" says them all.
function renderSkip(level, cat, item) {
  const step = Number(item.skip);
  const upTo = Number(item.upTo) || step * 12;

  const bubbles = [];
  for (let n = step; n <= upTo; n += step) {
    const bubble = el(
      "button",
      {
        class: "skip-bubble",
        "aria-label": String(n),
        onclick: () => {
          resetReadButton();
          stopAll();
          setPlaying(bubble);
          bounce(bubble);
          speak(String(n), () => {
            if (playingTile === bubble) setPlaying(null);
          });
        },
      },
      String(n)
    );
    bubbles.push(bubble);
  }

  const readBtn = el("button", { class: "read-all", type: "button" }, "▶ Count along");
  let reading = false;
  function resetReadButton() {
    reading = false;
    readBtn.textContent = "▶ Count along";
  }
  readBtn.addEventListener("click", () => {
    if (reading) {
      stopAll();
      return resetReadButton();
    }
    stopAll();
    reading = true;
    readBtn.textContent = "■ Stop";
    const token = playToken;
    const next = (idx) => {
      if (token !== playToken) return; // stopped, or a bubble was tapped
      if (idx >= bubbles.length) {
        setPlaying(null);
        return resetReadButton();
      }
      setPlaying(bubbles[idx]);
      bubbles[idx].scrollIntoView({ block: "nearest", behavior: "smooth" });
      speak(bubbles[idx].textContent, () => {
        if (token !== playToken) return;
        pauseTimer = setTimeout(() => next(idx + 1), SKIP_PAUSE_MS);
      });
    };
    next(0);
  });

  app.replaceChildren(
    el("header", { class: "top" }, backButton(`#/k/${level.id}/c/${encodeURIComponent(cat.id)}`), el("h1", {}, item.name)),
    el("div", { class: "table-actions" }, readBtn),
    el("p", { class: "skip-hint" }, `Each jump adds ${step}`),
    el("div", { class: "skip-grid" }, bubbles)
  );
}

function route() {
  // don't stopAll() here: tapping a tile says its name and then changes the page
  setPlaying(null);
  const hash = location.hash;
  let m;
  if ((m = hash.match(/^#\/k\/([^/]+)\/c\/([^/]+)\/t\/(.+)$/)))
    renderTable(decodeURIComponent(m[1]), decodeURIComponent(m[2]), decodeURIComponent(m[3]));
  else if ((m = hash.match(/^#\/k\/([^/]+)\/c\/(.+)$/))) renderCategory(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
  else if ((m = hash.match(/^#\/k\/([^/]+)$/))) renderClass(decodeURIComponent(m[1]));
  else renderHome();
  window.scrollTo(0, 0);
}

async function start() {
  try {
    catalog = await loadCatalog();
    catalog.categories ||= [];
    window.addEventListener("hashchange", route);
    route();
  } catch (err) {
    app.replaceChildren(el("p", { class: "empty" }, "Oops, could not load the pictures. Please refresh."));
    console.error(err);
  }
}

start();
