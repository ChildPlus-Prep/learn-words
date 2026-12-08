// Smart quizzes: a round of questions for one class, made only from what that
// class can see on the site (the same visibleIn() rules as the class pages).
// Nothing here touches the page: app.js shows the questions and says them.
//
// A question looks like:
//   { key,                 unique, so a round never asks the same thing twice
//     ask: "What is this?",  short line shown above the question
//     say: "What is this?",  what the device voice reads out
//     word: item,          optional: a card whose sound (or name) is played after `say`
//     prompt: { text } or { image, emoji },  optional big thing to look at
//     choices: [{ text, image?, emoji? }, …], answer: index of the right choice,
//     explain: "3 times 4 equals 12" }      optional: said after the right answer

import { levelIndex, visibleIn } from "./ui.js";

export const QUIZ_LENGTH = 15;

// From this class up, questions may ask children to read words (K3 = index 3).
const READS_FROM = 3;
// The order of these categories means something, so "What comes after …?" makes sense.
// Days and months are words to read, so they start a class later than letters and numbers.
const ORDERED = { alphabets: 0, numbers: 0, "ordinal-numbers": 0, days: 1, months: 1 };

const shuffle = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
export const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
const randInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const lower = (s) => String(s).toLowerCase();
const same = (a, b) => lower(a).trim() === lower(b).trim();

// Maths signs and short forms the device voice reads badly.
export function speakable(text) {
  return String(text)
    .replace(/\bSt\. /g, "Saint ")
    .replace(/×/g, " times ")
    .replace(/÷/g, " divided by ")
    .replace(/[−–]/g, " minus ")
    .replace(/½/g, " half ")
    .replace(/%/g, " percent")
    .replace(/=/g, " equals ")
    .replace(/\+/g, " plus ")
    .replace(/_{2,}/g, " blank ") // "Fill the gap: 36, 37, __, 39"
    .replace(/\s+/g, " ")
    .trim();
}

// Cards that open their own page (tables, charts, posters) aren't simple tap-to-hear words.
const isWord = (i) => !(i.table || i.divide || i.skip || i.facts || i.chart || i.view || i.opensCategory);

// A choice (or prompt) showing a card the way the site shows it.
const card = (item) => ({ text: item.name, image: item.image, emoji: item.emoji });
const text = (t) => ({ text: String(t) });

// Up to `n` items from `pool`, none the same as `target` or each other (by `keyOf`).
function others(pool, target, n, keyOf = (x) => x.name) {
  const seen = new Set([lower(keyOf(target))]);
  const out = [];
  for (const x of shuffle(pool)) {
    const k = lower(keyOf(x));
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
    if (out.length === n) break;
  }
  return out;
}

// Up to `n` wrong answers (strings) for `answer`: the `first` ones are tried in order,
// then the rest of `pool` at random, preferring those `prefer` likes.
function wrongAnswers(answer, n, first = [], pool = [], prefer = () => true) {
  const out = [];
  const add = (x) => {
    if (out.length < n && x != null && String(x) !== "" && !same(x, answer) && !out.some((o) => same(o, x))) out.push(String(x));
  };
  first.forEach(add);
  const rest = shuffle(pool);
  rest.filter(prefer).forEach(add);
  rest.forEach(add);
  return out;
}

// Numbers close to `answer` (so the wrong answers look right), all above zero.
function nearNumbers(answer, steps) {
  return shuffle(steps.map((s) => answer + s).filter((x) => x > 0 && x !== answer));
}

const hasDigit = (s) => /\d/.test(s);

// Puts the right answer among the wrong ones. Fewer than 3 choices isn't a real question.
function question(key, parts, answer, wrong) {
  const all = [answer, ...wrong];
  if (all.length < 3) return null;
  const choices = shuffle(all);
  return { key, ...parts, choices, answer: choices.indexOf(answer) };
}

// ---------- question makers: each returns a new question, or null ----------

// Hear a word, tap its picture (or number, letter, word). Needs no reading.
function listenQ(cat, words, n) {
  if (words.length < 3) return null;
  const t = pickOne(words);
  // Words to read (Sight Words) are only heard, never shown, or the question would give them away:
  // "Tap the word you hear." Everything else is asked like the printed quiz: "Tap the colour red."
  const hidden = !t.image && same(t.emoji || "", t.name) && t.name.length > 2 && !["days", "months"].includes(cat.id);
  const ask = hidden ? "Tap the word you hear." : tapWording(cat.id, t);
  return question(
    `hear:${cat.id}:${t.id}`,
    hidden ? { ask, say: `${ask.slice(0, -1)}:`, word: t, explain: t.name } : { ask, say: ask, explain: t.name },
    card(t),
    others(words, t, n - 1).map(card)
  );
}

// "Tap the …" the way the printed quiz asks it, for each kind of card.
function tapWording(catId, t) {
  switch (catId) {
    case "alphabets":
      return `Tap the letter ${t.name}.`;
    case "colors":
      return `Tap the colour ${lower(t.name)}.`;
    case "numbers":
      return `Tap the number ${t.emoji || t.name}.`;
    case "days":
    case "months":
      return `Tap ${t.name}.`;
    case "weather":
      return `Tap the ${lower(t.name)} weather.`;
    case "ordinal-numbers":
      return `Tap the number for "${lower(t.name)}".`;
    default:
      return `Tap the ${lower(t.name)}.`;
  }
}

// See a picture, pick its name.
function lookQ(cat, words, n) {
  const pics = words.filter((w) => w.image);
  if (pics.length < 3) return null;
  const t = pickOne(pics);
  const ask = { colors: "Which colour is this?", shapes: "Which shape is this?", "body-parts": "Which body part is this?", family: "Who is this?", weather: "What is the weather?" }[cat.id] || "What is this?";
  return question(
    `look:${cat.id}:${t.id}`,
    { ask, say: ask, prompt: { image: t.image, emoji: t.emoji }, explain: t.name },
    text(t.name),
    others(words, t, n - 1).map((w) => text(w.name))
  );
}

// "How do you spell 7?" -> seven; "How do you write 3rd in words?" -> third.
function symbolQ(cat, words, n) {
  const syms = words.filter((w) => w.emoji && !w.image && !same(w.emoji, w.name));
  if (syms.length < 3) return null;
  const t = pickOne(syms);
  const ask = /^\d+$/.test(t.emoji) ? `How do you spell ${t.emoji}?` : `How do you write ${t.emoji} in words?`;
  return question(
    `sym:${lower(t.name)}`,
    { ask, say: ask, explain: `${t.emoji} is ${t.name}` },
    text(lower(t.name)),
    others(syms, t, n - 1).map((w) => text(lower(w.name)))
  );
}

// 'Which number is "seven"?' -> 7 (Number Names).
function spellQ(cat, words, n) {
  if (words.length < 3) return null;
  const t = pickOne(words);
  const ask = `Which number is "${lower(t.name)}"?`;
  return question(`spell:${cat.id}:${t.id}`, { ask, say: ask, explain: `${t.name} is ${t.emoji}` }, card(t), others(words, t, n - 1).map(card));
}

// "What comes after Tuesday?": only for lists whose order means something.
function afterQ(cat, words, n) {
  if (words.length < 4) return null;
  const i = randInt(0, words.length - 2);
  const t = words[i];
  const answer = words[i + 1];
  // wrong answers from nearby in the list, so they look plausible (never the shown one itself)
  const near = [i + 2, i + 3, i - 1, i + 4, i - 2, i + 5, i - 3, i - 4].filter((j) => j >= 0 && j < words.length).map((j) => words[j]);
  const wrong = [];
  for (const w of near) if (wrong.length < n - 1 && !same(w.name, answer.name) && !wrong.some((x) => same(x.name, w.name))) wrong.push(w);
  // asked like the printed quiz: "What number comes after 6?", 'Which comes after "third"?'
  const ask = {
    numbers: `What number comes after ${t.emoji || t.name}?`,
    alphabets: `Which letter comes after ${t.name}?`,
    days: `Which day comes after ${t.name}?`,
    months: `Which month comes after ${t.name}?`,
    "ordinal-numbers": `Which comes after "${lower(t.name)}"?`,
  }[cat.id] || `What comes after ${t.name}?`;
  // ordinals are answered in words ("fourth"), like the printed quiz; the rest show their cards
  const choice = cat.id === "ordinal-numbers" ? (w) => text(lower(w.name)) : card;
  return question(
    `after:${cat.id}:${t.id}`,
    { ask, say: ask, explain: `${answer.name} comes after ${t.name}` },
    choice(answer),
    wrong.map(choice)
  );
}

// "A word that describes a noun or pronoun." -> Adjective (Parts of Speech).
function meaningQ(cat, words, n) {
  const withMeaning = words.filter((w) => w.say);
  if (withMeaning.length < 3) return null;
  const t = pickOne(withMeaning);
  // "An adjective is a word that …" -> "A word that …", so the clue doesn't give the answer away
  // "…, phrases or clauses." -> "A word that joins words, phrases or clauses is a …" (as in the printed quiz)
  let clue = t.say.replace(/^(an?\s+)?[\p{L}-]+\s+is\s+/iu, "").replace(/\.\s*$/, "");
  clue = clue.charAt(0).toUpperCase() + clue.slice(1);
  const ask = `${clue} is ${/^[aeiou]/i.test(t.name) ? "an" : "a"} …`;
  return question(
    `meaning:${cat.id}:${t.id}`,
    { ask, say: `${clue} is ${/^[aeiou]/i.test(t.name) ? "an" : "a"}`, explain: t.say },
    text(lower(t.name)),
    others(withMeaning, t, n - 1).map((w) => text(lower(w.name)))
  );
}

// "3 × 4 = ?"
function timesQ(tables, n) {
  const k = Number(pickOne(tables).table);
  const i = randInt(1, 12);
  const ans = k * i;
  const wrong = wrongAnswers(ans, n - 1, nearNumbers(ans, [k, -k, 1, -1, 2, -2, 2 * k, 10]));
  return question(
    `times:${k}x${i}`,
    { ask: `${k} × ${i} = ?`, say: `What is ${k} times ${i}?`, explain: `${k} times ${i} equals ${ans}` },
    text(ans),
    wrong.map(text)
  );
}

// "24 ÷ 3 = ?"
function divideQ(tables, n) {
  const k = Number(pickOne(tables).divide);
  const i = randInt(1, 12);
  const wrong = wrongAnswers(i, n - 1, nearNumbers(i, [1, -1, 2, -2, 3, k]));
  return question(
    `divide:${k * i}/${k}`,
    { ask: `${k * i} ÷ ${k} = ?`, say: `What is ${k * i} divided by ${k}?`, explain: `${k * i} divided by ${k} equals ${i}` },
    text(i),
    wrong.map(text)
  );
}

// "Count by 5s: 15, 20, 25, ?"
function skipQ(skips, n) {
  const item = pickOne(skips);
  const step = Number(item.skip);
  const upTo = Number(item.upTo) || step * 12;
  const last = Math.floor(upTo / step); // how many numbers the page shows
  if (last < 4) return null;
  const k = randInt(1, last - 3);
  const shown = [k, k + 1, k + 2].map((x) => x * step);
  const ans = (k + 3) * step;
  const wrong = wrongAnswers(ans, n - 1, nearNumbers(ans, [1, -1, step, 2, -2, 2 * step]).filter((x) => !shown.includes(x)));
  const ask = `Count by ${step}s: ${shown.join(", ")}, __`;
  return question(`skip:${step}:${k}`, { ask, say: speakable(ask), explain: `${shown.join(", ")}, ${ans}` }, text(ans), wrong.map(text));
}

// Fun Facts, asked like the printed quiz:
//   ["60 minutes", "1 hour"] -> "How many minutes are in 1 hour?"  60
//   ["1 dozen", "12"]        -> "How many is 1 dozen?"            12
function factQ(item, n) {
  const facts = item.facts || [];
  if (facts.length < 3) return null;
  const [left, right] = pickOne(facts);
  const unit = String(left).match(/^([\d,]+)\s+(.+)$/);
  if (unit && /^1\s/.test(right)) {
    const ask = `How many ${unit[2]} are in ${right}?`;
    const wrong = wrongAnswers(unit[1], n - 1, [], facts.map((f) => String(f[0]).match(/^([\d,]+)\s/)?.[1]).filter(Boolean));
    return question(`fact:${item.id}:${left}`, { ask, say: ask, explain: `${left} equals ${right}` }, text(unit[1]), wrong.map(text));
  }
  const ask = `How many is ${left.charAt(0).toLowerCase()}${left.slice(1)}?`;
  const wrong = wrongAnswers(right, n - 1, [], facts.map((f) => f[1]));
  return question(`fact:${item.id}:${left}`, { ask, say: ask, explain: `${left} equals ${right}` }, text(right), wrong.map(text));
}

// How a column's name reads in a question: "Past" -> "past tense".
const columnWord = (h) => (same(h, "Past") ? "past tense" : lower(h));
// Long answers (whole sentences) make poor buttons: ask the other way round instead.
const wordy = (rows, col) => rows.reduce((sum, r) => sum + String(r[col] || "").length, 0) / Math.max(rows.length, 1) > 24;

// A plain chart. 3+ columns (Irregular Verbs): "What is the past tense of Go?"
// 2 columns (National Facts): "Capital" -> "Kingston", or the other way round when answers are long.
function chartRowsQ(item, n) {
  const { head = [], rows = [] } = item.chart;
  if (rows.length < 3 || head.length < 2) return null;
  const row = pickOne(rows);
  if (head.length >= 3) {
    const col = randInt(1, head.length - 1);
    const ans = row[col];
    // the same verb's other forms ("went" for "gone") make the best wrong answers
    const wrong = wrongAnswers(ans, n - 1, shuffle(row.slice(1)), rows.map((r) => r[col]));
    // 'What is the past participle of "speak"?', as in the printed quiz
    const q = `What is the ${columnWord(head[col])} of "${lower(row[0])}"?`;
    return question(`chart:${item.id}:${row[0]}:${col}`, { ask: q, say: q, explain: row.join(", ") }, text(lower(ans)), wrong.map((w) => text(lower(w))));
  }
  return pairQ(item.id, head, rows, row, n);
}

// The question for a "fact, answer" row (National Facts), phrased like the printed quiz.
function factRowWording(a, b) {
  if (/^\d/.test(b) && /January|February|March|April|May|June|July|August|September|October|November|December/.test(b)) return `When is ${a}?`;
  if (/^\d/.test(b)) return `How many ${lower(a)} are there?`;
  return `What is the ${lower(a)}?`;
}

// One row of a two-column table as a question (shared by plain charts and charts in sections).
function pairQ(id, head, rows, row, n, sameGroup = []) {
  const [a, b] = row;
  if (wordy(rows, 1)) {
    // "Pumps blood around the body." -> Heart
    const wrong = wrongAnswers(a, n - 1, shuffle(sameGroup.map((r) => r[0])), rows.map((r) => r[0]));
    return question(
      `pair:${id}:${a}`,
      { ask: `Which ${lower(head[0])} is this?`, say: `${speakable(b)} Which ${lower(head[0])} is this?`, prompt: { text: b }, explain: `${a}. ${b}` },
      text(a),
      wrong.map(text)
    );
  }
  // "Square area" -> "side × side"; numbers are matched with numbers, words with words
  const wrong = wrongAnswers(b, n - 1, shuffle(sameGroup.map((r) => r[1])), rows.map((r) => r[1]), (x) => hasDigit(x) === hasDigit(b));
  // "What is the national fruit?" / "What is the formula for square area?"
  const ask = same(head[1], "Answer") ? factRowWording(a, b) : `What is the ${lower(head[1])} for ${lower(a)}?`;
  return question(`pair:${id}:${a}`, { ask, say: speakable(ask), explain: `${a}: ${b}` }, text(b), wrong.map(text));
}

// A chart split into sections (Science Facts, Maths Formulas): wrong answers from the same section first.
function sectionsQ(item, n) {
  const { head = [], sections = [] } = item.chart;
  const all = sections.flatMap((s) => s.rows);
  if (all.length < 3 || head.length < 2) return null;
  const sec = pickOne(sections.filter((s) => s.rows.length));
  const row = pickOne(sec.rows);
  return pairQ(item.id, head, all, row, n, sec.rows.filter((r) => r !== row));
}

// A chart grouped under headings (Parishes and Capitals): "What is the capital of St. James?"
function groupCapitalQ(item, n) {
  const { head = [], groups = [] } = item.chart;
  const rows = groups.flatMap((g) => g.rows);
  if (rows.length < 3 || head.length < 3) return null;
  const row = pickOne(rows);
  const q = `What is the ${lower(head[2])} of ${row[0]}?`;
  return question(
    `capital:${item.id}:${row[0]}`,
    { ask: q, say: speakable(q), explain: speakable(`The ${lower(head[2])} of ${row[0]} is ${row[1]}`) },
    text(row[1]),
    wrongAnswers(row[1], n - 1, [], rows.map((r) => r[1])).map(text)
  );
}

// "Which county is Hanover in?"
function groupNameQ(item, n) {
  const { head = [], groups = [] } = item.chart;
  if (groups.length < 3) return null;
  const g = pickOne(groups.filter((x) => x.rows.length));
  const row = pickOne(g.rows);
  const q = `Which ${lower(head[0])} is ${row[0]} in?`;
  return question(
    `group:${item.id}:${row[0]}`,
    { ask: q, say: speakable(q), explain: speakable(`${row[0]} is in ${g.name}`) },
    text(g.name),
    wrongAnswers(g.name, n - 1, [], groups.map((x) => x.name)).map(text)
  );
}

// ---------- the round ----------

// Every kind of question this class can be asked, each made only from what it can see.
function makersFor(catalog, levelId) {
  const at = levelIndex(levelId);
  const n = at <= 1 ? 3 : 4; // Pre-school and K1 get 3 choices, everyone else 4
  const makers = [];
  const add = (fn) => makers.push(fn);

  for (const cat of catalog.categories || []) {
    if (!visibleIn(cat, levelId)) continue;
    const items = (cat.items || []).filter((i) => visibleIn(i, levelId));
    const words = items.filter(isWord);

    if (words.length) {
      if (cat.spell) {
        add(() => spellQ(cat, words, n));
        add(() => symbolQ(cat, words, n));
      } else if (words.some((w) => w.say)) {
        add(() => meaningQ(cat, words, n));
      } else {
        add(() => listenQ(cat, words, n));
        if (at >= READS_FROM && words.some((w) => w.image)) add(() => lookQ(cat, words, n));
        if (at >= READS_FROM && words.some((w) => w.emoji && !w.image && !same(w.emoji, w.name))) add(() => symbolQ(cat, words, n));
        if (cat.id in ORDERED && at >= ORDERED[cat.id]) add(() => afterQ(cat, words, n));
      }
    }

    const tables = items.filter((i) => i.table);
    if (tables.length) add(() => timesQ(tables, n));
    const divides = items.filter((i) => i.divide);
    if (divides.length) add(() => divideQ(divides, n));
    const skips = items.filter((i) => i.skip);
    if (skips.length) add(() => skipQ(skips, n));
    for (const item of items) {
      if (item.facts) add(() => factQ(item, n));
      if (!item.chart) continue;
      if (item.chart.groups) {
        add(() => groupCapitalQ(item, n));
        add(() => groupNameQ(item, n));
      } else if (item.chart.sections) add(() => sectionsQ(item, n));
      else add(() => chartRowsQ(item, n));
    }
  }
  return makers;
}

// ---------- hand-picked questions (data/quiz.json) ----------

// One question written in data/quiz.json, turned into the same shape as the made-up ones.
// With "pictures": "colors", each choice shows that category's picture (found by name,
// or by its number/letter, so "3" finds the card "Three").
function fromSheet(entry, levelId, catalog) {
  const choicesIn = Array.isArray(entry?.choices) ? entry.choices.map(String) : [];
  const answer = String(entry?.answer ?? "");
  if (!entry?.ask || choicesIn.length < 2 || !choicesIn.some((c) => same(c, answer))) return null;
  const cat = entry.pictures ? (catalog.categories || []).find((c) => c.id === entry.pictures) : null;
  const toChoice = (c) => {
    const item = cat?.items?.find((i) => same(i.name, c) || same(i.emoji || "", c));
    // "labels": true writes each picture's name under it, like the cards on the category page
    return item ? { text: c, image: item.image, emoji: item.emoji || c, label: entry.labels === true } : text(c);
  };
  const all = choicesIn.map(toChoice);
  const right = all[choicesIn.findIndex((c) => same(c, answer))];
  const choices = shuffle(all);
  return {
    key: `sheet:${levelId}:${entry.n ?? entry.ask}`,
    ask: entry.ask,
    say: speakable(entry.say || entry.ask),
    // "image" or "emoji": a picture to look at with the question (like 🍎 for "first letter")
    prompt: entry.image || entry.emoji ? { image: entry.image, emoji: entry.emoji } : undefined,
    choices,
    answer: choices.indexOf(right),
    explain: answer,
  };
}

/**
 * A fresh round of `count` questions for class `levelId` (fewer if the class has little to ask about).
 * A class in `picked` (data/quiz.json) gets its hand-picked questions, in a new order each time:
 *   "k1": [ …questions… ]                        only those
 *   "g2": { "auto": 3, "questions": [ … ] }      those plus 3 made-up ones
 * A class not listed gets `count` made-up questions.
 */
export function makeQuiz(catalog, levelId, count = QUIZ_LENGTH, picked = null) {
  const entry = picked?.[levelId];
  const list = Array.isArray(entry) ? entry : entry?.questions || [];
  const auto = Array.isArray(entry) ? 0 : Math.max(0, Number(entry?.auto) || 0);
  const sheet = list.map((e) => fromSheet(e, levelId, catalog)).filter(Boolean);
  if (sheet.length) count = sheet.length + auto;
  if (sheet.length && !auto) return shuffle(sheet);
  const makers = makersFor(catalog, levelId);
  const out = [...sheet];
  const seen = new Set(sheet.map((q) => q.key));
  // a made-up question that reads the same as a hand-picked one ("Tap the colour purple.") is skipped
  const asked = new Set(sheet.map((q) => lower(q.ask)));
  let turn = [];
  // take turns between the kinds of question, so a round is a mix, not 15 of one thing
  for (let tries = 0; makers.length && out.length < count && tries < count * 60; tries++) {
    if (!turn.length) turn = shuffle(makers);
    const q = turn.pop()();
    if (!q || seen.has(q.key) || asked.has(lower(q.ask))) continue;
    seen.add(q.key);
    asked.add(lower(q.ask));
    out.push(q);
  }
  return sheet.length ? shuffle(out) : out; // hand-picked ones land anywhere in the round
}
