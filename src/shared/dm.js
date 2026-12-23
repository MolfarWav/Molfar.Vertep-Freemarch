// Freemarch, the dm plugin: the world book and its chronicle (the design notes).
// It decides nothing. The `land` plugin's DM (fronts, facts, where each fact reaches) is code and lives in the state;
// this plugin keeps `book.json`, a file only it writes: one record per person, place or group of the province, and
// a dated line in each record for every fact that touched it. A model words the facts as chronicle lines; when it
// fails, answers nothing usable or the caller sends `{ plain: true }`, the plain line made by code is filed instead,
// so the book grows with or without a model. The model is never inside the clock: the page asks for a chronicle in
// the background, when facts have piled up.
//
// Prompt budget (characters, a hard cut; the tests check the largest prompt): chronicle 3000.
//
// Sandbox rules (the engine's QuickJS worker): no imports, no Unicode property escapes. Model calls are two-phase:
// pass A asks and writes nothing, pass B reads `host.llm.results` and commits.
// Copied from this repository, `plugins/voice/plugin.js` at e62fb47: `looseJson`, `parseAnswer`, the text cleaner,
// `modelRef`, `cleanModels` and `modelField` (the choice of model per kind of call, `models.json`, kept by voice).
// The record's shape (kind person / place / group, keys, text, lines) follows the World DM's world book records:
// Molfar.Vertep-Roleplay 1f91f1fc, plugins/world/plugin.js (KINDS, a record per entity, retire keeps a short text).
// The DM turns the world, the chronicle keeps and serves: each person's story with the party lives
// in the memory plugin's `memory.json` (`people`). This plugin only reads it, for the chronicle's "who and where" and
// for the page's view of the book; it never copies a story into `book.json`.

export const BUDGET = { chronicle: 3000 };
export const OUT = { chronicle: 2500 };
export const BATCH_MAX = 8; // facts worded in one call
export const LINES_MAX = 8; // newest lines a record keeps
export const LINE_MAX = 200;
export const RECORD_TEXT = 360; // a record's text: its kind, what the party saw, and a place's economy (phase 8)
const SAVE_ID = /^[a-z][a-z0-9]{0,19}$/;
const FACT_ID = /^d\d{1,7}$/;

const text = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const clip = (s, max) => (s.length <= max ? s : s.slice(0, max));
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const writeJson = (host, path, v) => host.fs.write(path, JSON.stringify(v));
const bad = (status, error, more) => ({ status, json: { error, ...(more || {}) } });

// ---------- which model (copied from voice, see above) ----------
const MODELS_FILE = "models.json";
const modelRef = (v) => {
  const m = typeof v === "string" ? v.trim() : "";
  return m && m !== "default" && /^[^\s]{1,200}$/.test(m) ? m : "";
};
// copied from voice (see above): the thinking level and the room for an answer, set in the game's model settings
const callOpts = (host, temperature, max) => {
  const t = (readJson(host, MODELS_FILE) || {}).tune || {};
  const think = ["off", "low", "medium"].includes(t.think) ? t.think : "off";
  return { reasoning: think, presetParams: { temperature, max_tokens: max * ([1, 2, 4].includes(Number(t.room)) ? Number(t.room) : 1) } };
};
// copied from voice (see above): what a prompt may carry grows by the context setting, for one route call
let ctx = 1;
const bud = (k) => BUDGET[k] * ctx;
const modelField = (host, kind) => {
  const raw = (readJson(host, MODELS_FILE) || {}).kinds;
  const m = modelRef(raw && typeof raw === "object" ? raw[kind] : "");
  return m ? { model: m } : {};
};

// JSON as models really send it (copied from voice, see above).
export function looseJson(raw) {
  const t = String(raw || "");
  const a = t.indexOf("{");
  if (a < 0) return null;
  const tryParse = (s) => {
    try {
      const v = JSON.parse(s);
      return v && typeof v === "object" ? v : null;
    } catch (e) {
      return null;
    }
  };
  const b = t.lastIndexOf("}");
  const whole = b > a ? tryParse(t.slice(a, b + 1)) : null;
  if (whole) return whole;
  const closers = (s) => {
    const stack = [];
    let inStr = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (inStr) {
        if (c === "\\") i++;
        else if (c === "\"") inStr = false;
      } else if (c === "\"") inStr = true;
      else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
      else if (c === "}" || c === "]") stack.pop();
    }
    return inStr ? null : stack.reverse().join("");
  };
  const body = t.slice(a);
  for (let cut = body.length; cut > 1; cut = Math.max(body.lastIndexOf("}", cut - 2), body.lastIndexOf("]", cut - 2)) + 1) {
    const s = body.slice(0, cut).replace(/[,\s]+$/, "");
    const end = closers(s);
    const v = end == null ? null : tryParse(s + end);
    if (v) return v;
    if (cut <= 1) break;
  }
  return null;
}
export function parseAnswer(r) {
  if (r && r.json && typeof r.json === "object") return r.json;
  return looseJson(r && r.text);
}

// ---------- names: the model's words over the plain ones ----------
const personName = (words, p) => text((words.people && words.people[p.id] && words.people[p.id].name) || p.name, 60);
const placeName = (words, p) => text((words.places && words.places[p.id] && words.places[p.id].name) || p.name, 50);
// the model's band words name the start province's band; another province's goes by its own (as the page's)
const startBand = (st) => { const pv = st.province || {}; return !(pv.id && pv.world && pv.id !== pv.world.start); };
const bandName = (words, st) => text((startBand(st) && words.band && words.band.name) || st.band.name, 60);
// another adventuring company: the model may rename it in `words.companies`, code keeps the record
const capFirst = (s) => String(s).replace(/^./, (c) => c.toUpperCase());
const companyName = (words, c) => text((words.companies && words.companies[c.id] && words.companies[c.id].name) || c.name, 60);
const ROLE = {
  en: { lord: "lord", guildmaster: "guild master", head: "village head", bandit: "leader of the raiders", traveller: "traveller" },
  uk: { lord: "володар", guildmaster: "голова гільдії", head: "старійшина села", bandit: "ватажок розбійників", traveller: "мандрівник" },
};
const KIND = {
  en: { town: "the town with the guild", village: "a village", castle: "a lord's castle", fortress: "a border fort", market: "a market town" },
  uk: { town: "місто з гільдією", village: "село", castle: "замок володаря", fortress: "прикордонна фортеця", market: "торгове місто" },
};
// A place's economy in its record: bands and closed-list words of the land plugin's economy
// (`st.econ`), never its tables, so the model reads the same province the code runs. Copies of the land plugin's
// `band5` and goods' names; a fix there is made here by hand.
const band5 = (n) => (n < 20 ? 0 : n < 40 ? 1 : n < 60 ? 2 : n < 80 ? 3 : 4);
const ECON_WORDS = {
  en: {
    goods: { grain: "grain", stock: "livestock", timber: "timber", ore: "ore", salt: "salt", cloth: "cloth", tools: "tools", arms: "arms", hides: "hides", luxury: "fine goods" },
    prosper: ["poor", "lean", "getting by", "well off", "rich"],
    policy: { fair: "fair", greedy: "greedy", generous: "generous", warlike: "warlike" },
    households: (n) => `${n} households`, makes: "makes", short: "short of", lord: (p) => `its lord is ${p}`,
  },
  uk: {
    goods: { grain: "зерно", stock: "худоба", timber: "деревина", ore: "руда", salt: "сіль", cloth: "сукно", tools: "знаряддя", arms: "зброя", hides: "шкури", luxury: "дорогі товари" },
    prosper: ["бідне", "скрутне", "перебивається", "заможне", "багате"],
    policy: { fair: "справедливий", greedy: "жадібний", generous: "щедрий", warlike: "войовничий" },
    households: (n) => `дворів: ${n}`, makes: "дає:", short: "брак:", lord: (p) => `володар ${p}`,
  },
};
// The encyclopedia's ids (the design notes): a record points at the entry of its kind by `ref`.
// A copy of the land plugin's `dexRef` and the slots it knows (this repository); the tests hold the two the same.
export const DEX_SLOTS = {
  place: ["town", "village", "castle", "fortress", "ruins", "dungeon", "camp"],
  site: ["cache", "wreck", "fire", "grave", "tower", "shrine", "stones", "chapel", "cave", "mine", "barrow"],
  role: ["lord", "guildmaster", "head", "bandit", "traveller"],
  group: ["band", "guild", "company", "house"],
  building: ["mill", "smithy", "tannery", "mine", "fishery", "market", "weaver", "sawmill", "saltpan", "palisade"],
};
export const dexRef = (kind, slot) => (DEX_SLOTS[kind] && DEX_SLOTS[kind].includes(slot) ? `core:${kind}.${slot}` : null);
export const BOOK_SHORT_DAYS = 2; // a good is short when the stores hold less than this many days of what the place uses
/** The economy of a place as its record keeps it, or null: households, prosperity and order bands, what it makes, what it lacks, its lord's way. */
export function econOfPlace(st, placeId) {
  const e = st && st.econ;
  const node = e && Array.isArray(e.nodes) ? e.nodes.find((n) => n.place === placeId) : null;
  if (!node) return null;
  const makes = (node.makes || []).filter((m) => m.rate > 0).map((m) => [m.good, m.rate * node.pop]).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, 3).map((x) => x[0]);
  const short = Object.entries(node.needs || {}).filter(([g, n]) => n > 0 && (node.stock[g] || 0) < BOOK_SHORT_DAYS * n).map(([g]) => g).sort().slice(0, 3);
  const lord = node.liege && e.lords && e.lords[node.liege];
  const works = (node.works || []).map((w) => dexRef("building", w)).filter(Boolean);
  return { pop: node.pop, prosper: band5(node.prosper), order: band5(node.order), makes, short, works, liege: node.liege || null, policy: lord ? lord.policy : null };
}
function econWords(st, words, ec, l) {
  if (!ec) return "";
  const W = ECON_WORDS[l];
  const parts = [W.households(ec.pop), W.prosper[ec.prosper]];
  if (ec.makes.length) parts.push(`${W.makes} ${ec.makes.map((g) => W.goods[g] || g).join(", ")}`);
  if (ec.short.length) parts.push(`${W.short} ${ec.short.map((g) => W.goods[g] || g).join(", ")}`);
  const lord = ec.liege && personOf(st, ec.liege);
  if (lord && ec.policy) parts.push(W.lord(`${personName(words, lord)} (${W.policy[ec.policy] || ec.policy})`));
  return parts.join("; ");
}
// the world's own words (the design notes): `st.terms` overrides an entry of a built-in table. A copy of
// `termOf` in the land plugin (this repository); a fix there is made here by hand.
const termOf = (st, group, key) => {
  const t = st && st.terms && st.terms[st.lang === "uk" ? "uk" : "en"];
  const v = t && t[group] && t[group][key];
  return typeof v === "string" && v ? v : null;
};
const BOOK_PLACES = ["town", "village", "castle", "fortress"];
const BOOK_ROLES = ["lord", "guildmaster", "head", "bandit"];
const lang = (st) => (st.lang === "uk" ? "uk" : "en");
const personOf = (st, id) => (st.people || []).find((p) => p.id === id) || null;
const placeOf = (st, id) => (st.places || []).find((p) => p.id === id) || null;

// Keys a record is found by in a player's line: the full name, and each word of it of four letters or more.
export function keysOf(name) {
  const n = text(name, 80).toLowerCase();
  if (!n) return [];
  const parts = n.split(/[\s,.'’-]+/).filter((w) => w.length >= 4);
  return [n, ...parts.filter((w) => w !== n)].slice(0, 4);
}

// ---------- the book ----------
const SITE_LINES = {
  en: { found: "The party came upon it.", searched: "The party searched it.", den: "Something made its home there.", cleared: "The party drove out whatever lived there." },
  uk: { found: "Загін натрапив на це місце.", searched: "Загін оглянув це місце.", den: "Тут хтось оселився.", cleared: "Загін вигнав тих, хто тут жив." },
};
// Stored companies and lords' households: their level is a copy of land's `roamLevel` for them
// (RULES.roam.companyDays 20, houseDays 20, storedWins 3, max 10; a fix there is made here by hand), their deeds the
// record's lines.
export function recLevel(st, x) {
  const days = 20; // companyDays and houseDays
  const age = Number.isFinite(x.born) ? Math.max(0, st.clock.t - x.born) : 0;
  return Math.max(1, Math.min(10, 1 + Math.floor(age / (days * 1440)) + Math.floor(Math.round(Number(x.wins) || 0) / 3)));
}
const DEED_LINES = {
  en: {
    formed: (n) => `${n} took to the roads.`, won: (n) => `${n} held off prowlers on the road.`, band: (n) => `${n} beat off the raiders on the road.`,
    lost: (n) => `${n} lost a fight on the road.`, delve: (n, p) => `${n} went down into ${p || "a dungeon"} and came back.`, lair: (n, p) => `${n} cleared out a lair${p ? ` near ${p}` : ""}.`, broken: (n) => `${n} was broken.`,
  },
  uk: {
    formed: (n) => `Вийшли на дороги: ${n}.`, won: (n) => `Відбилися від хижаків на дорозі: ${n}.`, band: (n) => `Відбилися від розбійників на дорозі: ${n}.`,
    lost: (n) => `Програли бій на дорозі: ${n}.`, delve: (n, p) => `Спустилися в підземелля${p ? ` (${p})` : ""} і повернулися: ${n}.`, lair: (n, p) => `Зачистили лігво${p ? ` біля місця: ${p}` : ""}: ${n}.`, broken: (n) => `Розбито загін: ${n}.`,
  },
};
const deedLines = (st, w, l, id, name, log) => (Array.isArray(log) ? log : []).map((e) => {
  const fn = DEED_LINES[l][e.k];
  const at = e.p ? placeOf(st, e.p) : null;
  return { d: `${id}-${e.t}-${e.k}`, day: Math.floor((e.t + 360) / 1440) + 1, text: fn ? text(capFirst(fn(name, at ? placeName(w, at) : "")), LINE_MAX) : "" };
}).filter((x) => x.text).slice(-LINES_MAX);
export function emptyBook() {
  return { v: 1, cursor: 0, records: {} };
}
// A record for every power, head and settlement the state has, named as the words name them; a record already in
// the book keeps its lines and takes the newest name and text. Pure: the caller writes.
export function seedBook(book, st, words) {
  const b = book && book.v === 1 ? book : emptyBook();
  const w = words || {};
  const l = lang(st);
  const put = (id, kind, name, desc, ref) => {
    const old = b.records[id] || { lines: [] };
    b.records[id] = { id, kind, name, keys: keysOf(name), text: text(desc, RECORD_TEXT), lines: Array.isArray(old.lines) ? old.lines.slice(-LINES_MAX) : [] };
    if (ref) b.records[id].ref = ref; // the encyclopedia entry of its kind
  };
  for (const p of st.people || []) {
    if (!BOOK_ROLES.includes(p.role)) continue;
    const home = placeOf(st, p.place);
    const card = w.people && w.people[p.id] && w.people[p.id].card;
    const role = termOf(st, "role", p.role) || ROLE[l][p.role] || p.role;
    put(p.id, "person", personName(w, p), `${role}${home ? `, ${placeName(w, home)}` : ""}${card && card.look ? `. ${card.look}` : ""}`, dexRef("role", p.role));
  }
  for (const p of st.places || []) {
    if (!BOOK_PLACES.includes(p.kind) || !p.name) continue;
    const seen = w.places && w.places[p.id] && w.places[p.id].words;
    // a town of a generated province (phase 8) that is not the guild's is a market town
    const kind = p.kind === "town" && st.guild && st.guild.place !== p.id ? "market" : p.kind;
    const ec = econOfPlace(st, p.id);
    const eco = econWords(st, w, ec, l);
    put(p.id, "place", placeName(w, p), `${termOf(st, "place", kind) || KIND[l][kind]}${seen ? `. ${seen}` : ""}${eco ? `. ${eco}` : ""}`, dexRef("place", p.kind));
    if (ec) b.records[p.id].econ = ec;
  }
  // the places of interest the party has seen: the page's state holds their name and their history
  for (const q of st.sites || []) {
    if (!q.found || !q.name) continue;
    put(q.id, "place", q.name, l === "uk" ? "місце, яке бачив загін" : "a spot the party has seen", dexRef("site", q.kind));
    b.records[q.id].lines = (q.log || []).map((e) => ({ d: `${q.id}-${e.t}-${e.k}`, day: Math.floor((e.t + 360) / 1440) + 1, text: SITE_LINES[l][e.k] || "" })).filter((x) => x.text).slice(-LINES_MAX);
  }
  if (st.band) put(st.band.id, "group", bandName(w, st), termOf(st, "group", "band") || (l === "uk" ? "розбійники провінції" : "the raiders of the province"), dexRef("group", "band"));
  const town = st.guild && placeOf(st, st.guild.place);
  if (town) put("guild", "group", l === "uk" ? `Гільдія (${placeName(w, town)})` : `The guild of ${placeName(w, town)}`, termOf(st, "group", "guild") || (l === "uk" ? "гільдія найманців і шукачів" : "the guild of sellswords and seekers"), dexRef("group", "guild"));
  // the other adventuring companies and the lords' households, as factions with a level and their deeds
  for (const c of st.companies || []) {
    if (!c || !c.id || !c.name) continue;
    const name = companyName(w, c), home = placeOf(st, c.home), lvl = recLevel(st, c);
    const desc = c.broken != null ? (l === "uk" ? "загін шукачів пригод, розбитий" : "an adventuring company, broken") : l === "uk" ? `загін шукачів пригод (${c.size} осіб), рівень ${lvl}${home ? `, з міста: ${placeName(w, home)}` : ""}` : `an adventuring company of ${c.size}, level ${lvl}${home ? `, out of ${placeName(w, home)}` : ""}`;
    put(c.id, "group", name, desc, dexRef("group", "company"));
    b.records[c.id].lines = deedLines(st, w, l, c.id, name, c.log);
  }
  for (const [lordId, h] of Object.entries(st.houses || {})) {
    const lord = personOf(st, lordId);
    if (!lord || !h) continue;
    const who = personName(w, lord), seat = placeOf(st, lord.place), lvl = recLevel(st, { ...h, kind: "house" });
    const id = `h${lordId}`, name = l === "uk" ? `Двір: ${who}` : `House of ${who}`;
    put(id, "group", name, l === "uk" ? `двір і збройні люди володаря, рівень ${lvl}${seat ? `, ${placeName(w, seat)}` : ""}` : `a lord's household and men-at-arms, level ${lvl}${seat ? `, at ${placeName(w, seat)}` : ""}`, dexRef("group", "house"));
    b.records[id].lines = deedLines(st, w, l, id, name, h.log);
  }
  return b;
}

// The model's province words (`words.province`) name the world's start province; another province the party crossed into
// goes by its own name.
const awayFromStart = (st) => !!(st && st.province && st.province.id && st.province.world && st.province.world.start && st.province.id !== st.province.world.start);
// ---------- facts as plain lines ----------
// The truth of a fact, as the chronicle notes it. English for the prompt, the world's language for the plain book.
const FACT_WORDS = {
  en: {
    raid: (f) => `${f.band} raided ${f.place}.`,
    recruit: (f) => `${f.band} took on new men.`,
    swell: (f) => `${f.band} grew in numbers and boldness.`,
    muster: (f) => `${f.who} gathered armed men${f.place ? ` at ${f.place}` : ""}.`,
    hunt: (f) => `Riders sent by ${f.who} drove ${f.band} back to their camp.`,
    burn: (f) => `Men sent by ${f.who} burned barns at ${f.place}.`,
    clue: (f) => `The guild heard talk of ${f.place}.`,
    shortage: (f) => `${f.place} ran short of ${f.good}.`,
    glut: (f) => `${f.good} piled up unsold at ${f.place}.`,
    tax_raise: (f) => `${f.who} raised the tax at ${f.place}.`,
    caravan_lost: (f) => `A caravan bound for ${f.place} was lost on the road.`,
    prosper: (f) => `${f.place} grew prosperous.`,
    relief: (f) => `${f.who} sent bread to hungry ${f.place}.`,
    extort: (f) => `${f.who} squeezed ${f.place} for more than it owed.`,
    pact: (f) => `${f.who} made a pact with another lord.`,
    delve: (f) => `${capFirst(f.co)} went down into ${f.place} and came back.`,
    lairtaken: (f) => `${capFirst(f.co)} cleared out a lair near ${f.place}.`,
  },
  uk: {
    raid: (f) => `Розбійники (${f.band}) напали: ${f.place}.`,
    recruit: (f) => `До розбійників (${f.band}) пристали нові люди.`,
    swell: (f) => `Розбійників (${f.band}) стало більше, і вони сміливішають.`,
    muster: (f) => `Скликано озброєних людей${f.place ? ` (${f.place})` : ""}. Кликав: ${f.who}.`,
    hunt: (f) => `Вершники відігнали розбійників (${f.band}) до їхнього табору. Послав їх: ${f.who}.`,
    burn: (f) => `Спалено клуні: ${f.place}. Наказ дав: ${f.who}.`,
    clue: (f) => `У гільдії почули про місце: ${f.place}.`,
    shortage: (f) => `Забракло товару (${f.good}): ${f.place}.`,
    glut: (f) => `Товар (${f.good}) лежить непроданий: ${f.place}.`,
    tax_raise: (f) => `Піднято податок: ${f.place}. Підняв: ${f.who}.`,
    caravan_lost: (f) => `У дорозі пропав караван, що йшов сюди: ${f.place}.`,
    prosper: (f) => `Розбагатіло поселення: ${f.place}.`,
    relief: (f) => `Голодним привезли хліб: ${f.place}. Послав: ${f.who}.`,
    extort: (f) => `З поселення здерли більше, ніж воно винне: ${f.place}. Здирав: ${f.who}.`,
    pact: (f) => `Укладено угоду між панами. Уклав: ${f.who}.`,
    delve: (f) => `Інший загін (${f.co}) спустився в підземелля і повернувся: ${f.place}.`,
    lairtaken: (f) => `Інший загін (${f.co}) зачистив лігво біля місця: ${f.place}.`,
  },
};
// The goods of the province economy's facts: a copy of land's GOOD_NAMES.
const GOODS_WORDS = {
  en: { grain: "grain", stock: "livestock", timber: "timber", ore: "ore", salt: "salt", cloth: "cloth", tools: "tools", arms: "arms", hides: "hides", luxury: "fine goods" },
  uk: { grain: "зерно", stock: "худоба", timber: "деревина", ore: "руда", salt: "сіль", cloth: "сукно", tools: "знаряддя", arms: "зброя", hides: "шкури", luxury: "дорогі товари" },
};
function factView(st, words, f, l) {
  const w = words || {};
  const who = personOf(st, f.who);
  const at = placeOf(st, f.k === "clue" ? f.clue : f.where);
  const good = (GOODS_WORDS[l === "uk" ? "uk" : "en"] || {})[f.good] || (l === "uk" ? "товар" : "goods");
  const co = f.co ? (st.companies || []).find((c) => c.id === f.co) : null;
  return { k: f.k, who: who ? personName(w, who) : "?", place: at ? placeName(w, at) : "", band: st.band ? bandName(w, st) : "?", good, co: co ? companyName(w, co) : l === "uk" ? "інший загін" : "another company" };
}
export function plainLine(st, words, f, l) {
  const fn = FACT_WORDS[l === "uk" ? "uk" : "en"][f.k];
  return fn ? text(fn(factView(st, words, f, l)), LINE_MAX) : "";
}

// Facts not yet in the chronicle, oldest first, at most BATCH_MAX.
export function pendingFacts(st, book) {
  const cursor = (book && Number(book.cursor)) || 0;
  return ((st.dm && st.dm.facts) || []).filter((f) => FACT_ID.test(f.id) && Number(f.id.slice(1)) > cursor).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).slice(0, BATCH_MAX);
}
// The records a fact touches: who did it, where, the place it points to, and the band for its own deeds.
export function touched(st, f) {
  const ids = [f.who, f.where, f.k === "clue" ? f.clue : null];
  if (["raid", "recruit", "swell", "hunt"].includes(f.k) && st.band) ids.push(st.band.id);
  if (f.k === "clue") ids.push("guild");
  return [...new Set(ids.filter(Boolean))];
}

// ---------- the prompt ----------
const langName = (l) => (l === "uk" ? "Ukrainian" : "English");
const SYSTEM = (l) =>
  [
    "You keep the chronicle of a small province in a game. The game has already decided what happened; you only write it down.",
    "Answer with one JSON object and nothing else: no prose before or after it, no code fence.",
    `Write every text value in ${langName(l)}. Keys stay in English.`,
    "Be concrete and short. No game terms, no numbers of a game.",
  ].join("\n");
// The memory plugin's story of a person with the party (`memory.json` people), cut for a prompt from its start, so
// what happened last stays.
export const STORY_IN_CHRONICLE = 200;
export function storyOf(mem, id, max = 400) {
  const s = mem && mem.people && typeof mem.people === "object" && mem.people[id] ? text(mem.people[id].story, 4000) : "";
  return s.length <= max ? s : `…${s.slice(s.length - max + 1).replace(/^\S*\s/, "")}`;
}
export function chronicleAsk(st, words, book, batch, mem) {
  const w = words || {};
  const head = [
    awayFromStart(st) ? `Province: ${text(st.province.name, 60)}.` : `Province: ${text((w.province && w.province.name) || (st.province && st.province.name) || "a small province", 60)}. ${text(w.province && w.province.blurb, 200)}`.trim(),
  ];
  const facts = batch.map((f) => `${f.id}, day ${Math.floor(f.t / 1440) + 1}: ${plainLine(st, w, f, "en")}`);
  const tail = [
    `What happened (id, day, what):\n${facts.join("\n")}`,
    "For each id write one chronicle line: one or two plain sentences, past tense, at most 200 characters, as a chronicler of the province would note it. Keep every name as given. Add no event, person or place that is not above, and change no outcome.",
    'JSON shape: {"lines": {"<id>": ""}}',
  ];
  // who and where, from the book, while they fit: the text and the newest line of each record the batch touches
  const ids = [...new Set(batch.flatMap((f) => touched(st, f)))];
  const room = bud("chronicle") - head.join("\n").length - tail.join("\n").length - 40;
  const known = [];
  for (const id of ids) {
    const r = book.records[id];
    if (!r) continue;
    const last = r.lines.length ? ` Lately: ${r.lines[r.lines.length - 1].text}` : "";
    const tale = storyOf(mem, id, STORY_IN_CHRONICLE);
    const line = `- ${r.name}: ${r.text}.${last}${tale ? ` With the party, in their words: ${tale}` : ""}`;
    if (known.join("\n").length + line.length + 1 > room) break;
    known.push(line);
  }
  return clip([...head, ...(known.length ? [`Who and where:\n${known.join("\n")}`] : []), ...tail].join("\n"), bud("chronicle"));
}
// The model's lines: only ids of the batch, plain text, not empty. A missing id takes its plain line.
export function cleanChronicle(j, batch) {
  const raw = j && j.lines && typeof j.lines === "object" && !Array.isArray(j.lines) ? j.lines : null;
  if (!raw) return null;
  const out = {};
  for (const f of batch) {
    const s = text(raw[f.id], LINE_MAX);
    if (s.length >= 8) out[f.id] = s;
  }
  return Object.keys(out).length ? out : null;
}
// File each fact's line into the records it touches and move the cursor past the batch. Pure on `book`.
export function fileLines(book, st, words, batch, lines) {
  for (const f of batch) {
    const line = { d: f.id, day: Math.floor(f.t / 1440) + 1, text: (lines && lines[f.id]) || plainLine(st, words, f, st.lang) };
    for (const id of touched(st, f)) {
      const r = book.records[id];
      if (!r || r.lines.some((x) => x.d === f.id)) continue;
      r.lines.push(line);
      if (r.lines.length > LINES_MAX) r.lines.splice(0, r.lines.length - LINES_MAX);
    }
    book.cursor = Math.max(book.cursor, Number(f.id.slice(1)));
  }
  return book;
}

// ---------- the book in other prompts ----------
// The newest lines of the given records, then of records whose keys the text names, within `max` characters, newest
// first. `heard(line)` may refuse a line the speaker cannot know yet. Voice keeps a copy of this (plugins cannot
// import each other).
export function bookLines(book, ids, said, max, heard) {
  if (!book || !book.records) return [];
  const s = text(said, 400).toLowerCase();
  const picked = [...new Set([...ids, ...Object.values(book.records).filter((r) => s && r.keys.some((k) => s.includes(k))).map((r) => r.id)])];
  const out = [];
  let used = 0;
  for (const id of picked) {
    const r = book.records[id];
    if (!r) continue;
    for (const l of r.lines.slice().reverse()) {
      if (heard && !heard(l)) continue;
      const line = `${r.name}, day ${l.day}: ${l.text}`;
      if (out.includes(line)) continue;
      if (used + line.length + 1 > max) return out;
      out.push(line);
      used += line.length + 1;
      break; // one line a record, so more records fit
    }
  }
  return out;
}

// Every person's story with the party, named, for the page's view of the book (read from the memory plugin).
export function storiesView(st, words, mem) {
  const out = {};
  const people = mem && mem.people && typeof mem.people === "object" ? mem.people : {};
  for (const id of Object.keys(people)) {
    const p = [st.people, st.fighters, st.folk].reduce((hit, list) => hit || (list || []).find((x) => x.id === id), null);
    const story = storyOf(mem, id);
    const arcs = (Array.isArray(people[id].arcs) ? people[id].arcs : []).filter((a) => a && Array.isArray(a.facts)).map((a) => ({ from: Number(a.from) || 0, to: Number(a.to) || 0, label: text(a.label, 40), facts: a.facts.slice(0, 4).map((x) => text(x, 120)), feel: text(a.feel, 120) }));
    if (p && (story || arcs.length)) out[id] = { name: personName(words || {}, p), story, week: Number(people[id].week) || 0, ...(arcs.length ? { arcs } : {}), ...(people[id].plain ? { plain: true } : {}) };
  }
  return out;
}

// ---------- routes ----------
export function handleRoute(req, host) {
  const c = Number(((readJson(host, MODELS_FILE) || {}).tune || {}).context);
  ctx = [1, 2, 4].includes(c) ? c : 1;
  try {
    return route(req, host);
  } finally {
    ctx = 1;
  }
}
function route(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  if (!path.startsWith("/dm/")) return null;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const [id, act] = path.split("/").slice(2);
  if (!SAVE_ID.test(id || "")) return bad(400, "bad save id");
  const st = readJson(host, `saves/${id}/state.json`);
  if (!st) return bad(404, "no such world");
  const words = readJson(host, `saves/${id}/words.json`) || {};
  const file = `saves/${id}/book.json`;
  const book = seedBook(readJson(host, file), st, words);
  const mem = readJson(host, `saves/${id}/memory.json`);
  if (act === "book" && req.method === "GET") return { status: 200, json: { book, pending: pendingFacts(st, book).length, stories: storiesView(st, words, mem) } };
  if (act !== "chronicle") return bad(404, "no such route");
  if (req.method !== "POST") return bad(405, "method not allowed");
  const batch = pendingFacts(st, book);
  if (!batch.length) return { status: 200, json: { filed: 0 } };
  const commit = (lines, plain, why) => {
    fileLines(book, st, words, batch, lines);
    writeJson(host, file, book);
    return { status: 200, json: { filed: batch.length, cursor: book.cursor, ...(plain ? { plain: true } : {}), ...(why ? { failed: text(why, 200) } : {}) } };
  };
  if (body.plain) return commit(null, true);
  const r = host.llm.results.chronicle;
  if (!r) {
    host.llm.request("chronicle", { ...modelField(host, "chronicle"), messages: [{ role: "system", content: SYSTEM(lang(st)) }, { role: "user", content: `${chronicleAsk(st, words, book, batch, mem)}\nLanguage of every text value: ${langName(lang(st))}.` }], ...callOpts(host, 0.7, OUT.chronicle) });
    return { __llmPending: true, stash: {} };
  }
  const lines = r.error ? null : cleanChronicle(parseAnswer(r), batch);
  if (!lines) return commit(null, true, r.error || "the answer could not be read");
  return commit(lines, false);
}
