// Freemarch, the memory plugin: Litopys for a world without a chat (the design notes).
// It decides nothing. It keeps `memory.json`, a file only it writes: the party's deeds as code words them from land's
// log, one chapter per closed span of the world (a week's deeds and the words said in it, told as a story) and the notes a model takes
// out of the talks; and `vectors.json`, the vectors of notes and chapters. Voice reads both and recalls from them.
// `people` is the record of each person the party talked with: their story with the party, retold from their
// side when a week closes, so a long game is kept in a fixed size. Voice's `talks/recaps.json` is the short buffer until
// then; this plugin only reads it, for the plain story when there is no model. A story that covers ARC_WEEKS weeks (or
// that the model says has turned) is closed into an arc: a label, the facts that must not be lost and how the person
// felt about the party then, as Vertep's Litopys folds a long story into arcs. The record's `known` (one short note on
// the player) is written by voice when a talk closes: the one field of this file another plugin writes, kept as it is
// by every pass here.
// A failed model, an unusable answer or `{ plain: true }` files the plain chapter (the deeds' own lines) and no notes,
// and the cursors move either way: the model is never inside the clock and never holds the memory back.
//
// Prompt budget (characters, a hard cut; the tests check the largest prompt): memory 8000.
// How much is kept is the owner's choice (memory is not cut, its size is controlled): `tune.keep` in
// models.json multiplies every store cap below (deeds, chapters, notes, arcs) by 1, 2 or 4, and 0, the default, keeps
// everything. A pinned note (by the player, or a fact the model marks as one that must never be lost) is never capped
// and never retired by the model. The player reads and corrects the memory through `POST /memory/<id>/edit`.
//
// Sandbox rules (the engine's QuickJS worker): no imports, no Unicode property escapes. Model calls are two-phase:
// pass A asks and writes nothing, pass B reads `host.llm.results` (or `host.llm.embedResults`) and commits.
// Copied from this repository, `plugins/dm/plugin.js` at c6571f7: `looseJson`, `parseAnswer`, the text cleaner,
// `modelRef` and `modelField` (the model per kind of call, `models.json`, kept by voice), the name helpers.
// The worker's shape (one call per closed span: a chapter and the durable facts that came with it, add and retire by
// id, subject / knownBy / type / weight from closed lists) and `fnv1a` follow Litopys: Molfar.Vertep-Roleplay 1f91f1fc,
// plugins/litopys/plugin.js (DEFAULT_PROMPTS.chapter, WORKER_SHAPE, applying the worker result, vectorGaps).

export const BUDGET = { memory: 8000 };
export const OUT = { memory: 4000 };
// `notes` is a safety cap for the whole world; the real one is per keeper: a person's own notes `person`,
// notes everyone or the party knows `shared`, so a talk with one person never pushes out another person's memories.
export const MAX = { deeds: 400, chapters: 200, notes: 1200, person: 24, shared: 60, adds: 6, embed: 32 };
export const STORY_MAX = 1800; // characters of a week's story
export const SAID_LINE = 160; // characters of a talk line in the chapter prompt
export const PERSON_STORY = 400; // characters of a person's story with the party
export const ARC_WEEKS = 4; // a story older than this is closed into an arc (arcs as in Vertep)
export const ARCS_MAX = 6; // arcs a person keeps; past that, the two oldest merge
export const ARC_FACTS = 4; // facts an arc keeps
export const NOTE_KINDS = ["event", "promise", "trait", "relation", "plan", "world"];
export const NOTE_WEIGHTS = ["everyday", "important", "key"];
// The log's entries that are deeds; `loud` ones travel to every settlement as news (voice's recall).
export const DEED_KINDS = ["found", "done", "fight", "fled", "paid", "hid", "thanks", "downed", "died", "questdone", "rank", "raidnight", "traveller", "refused", "expired", "debtdefault", "jobdone", "joblost", "jobexpired", "jobbetrayed", "jobdropped", "vowkept", "vowbroken", "guesthome", "guestlost", "guestlate", "guestleft", "escorthome", "escortlost", "escortleft"];
const SAVE_ID = /^[a-z][a-z0-9]{0,19}$/;
const DAY = 1440;
const WEEK = 7 * DAY; // the chronicle's span: calendar weeks, days 1-7, 8-14, ...
// No call for a span of fewer deeds than this, with no talk and nothing loud in it: the plain chapter says it all.
export const QUIET_DEEDS = 3;
// How much is kept: a multiplier of the store caps, 0 for everything (`tune.keep`, read per route as `context` is).
export const KEEP = [0, 1, 2, 4];
let keep = 1; // 1 for anything called directly (the tests); a route sets the owner's choice
export const capOf = (n) => (keep ? n * keep : Infinity);

const text = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const clip = (s, max) => (s.length <= max ? s : s.slice(0, max));
// A story keeps its paragraphs (at most 3); each is cleaned as one line.
const story = (s, max) => clip(String(s == null ? "" : s).split(/\n\s*\n/).map((p) => text(p, max)).filter(Boolean).slice(0, 3).join("\n\n"), max);
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const writeJson = (host, path, v) => host.fs.write(path, JSON.stringify(v));
const bad = (status, error, more) => ({ status, json: { error, ...(more || {}) } });
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const lang = (st) => (st.lang === "uk" ? "uk" : "en");
const dayOf = (t) => Math.floor(t / DAY) + 1;
export const weekOf = (t) => Math.floor(t / WEEK) + 1;

/** FNV-1a over the UTF-16 units, as Litopys hashes a text to tell a stale vector (copied, see above). */
export function fnv1a(s) {
  let h = 0x811c9dc5;
  const t = String(s);
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

// ---------- which model (copied from dm, see above) ----------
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

// JSON as models really send it (copied from dm, see above).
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

// ---------- names: the model's words over the plain ones (copied from dm, see above) ----------
const personName = (words, p) => text((words.people && words.people[p.id] && words.people[p.id].name) || p.name, 60);
const placeName = (words, p) => text((words.places && words.places[p.id] && words.places[p.id].name) || p.name, 50);
// the model's band words name the start province's band; another province's goes by its own (as the page's)
const startBand = (st) => { const pv = st.province || {}; return !(pv.id && pv.world && pv.id !== pv.world.start); };
const bandName = (words, st) => text((startBand(st) && words.band && words.band.name) || st.band.name, 60);
// anyone with a name: the province's people, the fighters, and the townsfolk met (their ids are `t<n>`)
const personOf = (st, id) => [st.people, st.fighters, st.folk].reduce((hit, list) => hit || (list || []).find((p) => p.id === id), null) || null;
const placeOf = (st, id) => (st.places || []).find((p) => p.id === id) || null;
// the world's own words (the design notes): `st.terms` overrides an entry of a built-in table. A copy of
// `termOf` in the land plugin (this repository); a fix there is made here by hand.
const termOf = (st, group, key) => {
  const t = st && st.terms && st.terms[st.lang === "uk" ? "uk" : "en"];
  const v = t && t[group] && t[group][key];
  return typeof v === "string" && v ? v : null;
};
const ROLE = {
  en: { lord: "lord", guildmaster: "guild master", head: "village head", bandit: "leader of the raiders", traveller: "traveller", fighter: "fighter", townsfolk: "local" },
  uk: { lord: "володар", guildmaster: "голова гільдії", head: "старійшина села", bandit: "ватажок розбійників", traveller: "мандрівник", fighter: "боєць", townsfolk: "місцевий" },
};

// ---------- the store ----------
export function emptyMemory() {
  return { v: 1, n: 0, logT: -1, logK: 0, chD: 0, saidI: 0, deeds: [], chapters: [], notes: [], people: {} };
}
export function cleanMemory(raw) {
  const m = raw && raw.v === 1 && Array.isArray(raw.deeds) ? raw : emptyMemory();
  for (const k of ["deeds", "chapters", "notes"]) if (!Array.isArray(m[k])) m[k] = [];
  if (!m.people || typeof m.people !== "object" || Array.isArray(m.people)) m.people = {};
  for (const k of ["n", "logK", "chD", "saidI"]) m[k] = Math.max(0, Math.floor(num(m[k])));
  m.logT = Number.isFinite(Number(m.logT)) ? Number(m.logT) : -1;
  return m;
}
const nextId = (m, prefix) => `${prefix}${++m.n}`;
const deedNo = (d) => Number(String(d.id).slice(1)) || 0;

// ---------- deeds: land's log as code words it ----------
const WON = ["yesbut", "full"];
const JOB = {
  en: { clear: "clearing raiders", carry: "a delivery", scout: "scouting" },
  uk: { clear: "розбійники", carry: "доставка", scout: "розвідка" },
};
// An assembled quest's ending as the person who asked keeps it: the card lines of the quest plugin's GEN_ENDINGS
// (plugins/quest/plugin.js), said of the party.
const QUEST_END = {
  en: { win: "helped, and it worked out", part: "helped, but not all was saved", fail: "tried to help and failed", refused: "refused to help", dark: "took the gain for itself" },
  uk: { win: "допоміг, і все вдалося", part: "допоміг, але врятував не все", fail: "намагався допомогти, та не зміг", refused: "відмовився допомогти", dark: "забрав вигоду собі" },
};
// The party is "the party" / "Загін" (a noun, so no word marks the leader's gender).
const DEED_WORDS = {
  en: {
    found: (v) => `The party found ${v.place || "a new place"}.`,
    done: (v) => `The party finished a guild job (${v.job})${v.place ? ` at ${v.place}` : ""}.`,
    fightband: (v) => (v.won ? `The party beat ${v.band} in a fight.` : `The party lost a fight to ${v.band}.`),
    fightbeasts: (v) => (v.won ? "The party fought off wild beasts." : "Wild beasts mauled the party."),
    fightdead: (v) => (v.won ? "The party put the walking dead back down." : "The walking dead overran the party."),
    fightmonsters: (v) => (v.won ? "The party beat off a monster of the old tales." : "A monster of the old tales broke the party."),
    fight: (v) => (v.won ? "The party won a fight on the road." : "The party lost a fight on the road."),
    fled: (v) => `The party ran from ${v.band}.`,
    paid: (v) => `The party paid ${v.band} a toll.`,
    hid: (v) => `The party hid while ${v.band} raided ${v.place || "a village"}.`,
    thanks: (v) => `The party defended ${v.place || "a village"} from ${v.band}.`,
    downed: (v) => `The party was beaten and carried to ${v.place || "safety"}.`,
    died: () => "The party fell.",
    questdone: () => "The party saw an adventure on the road through.",
    questfor: (v) => `${v.who} asked the party for help. The party ${v.end}.`,
    rank: (v) => `The guild raised the party to rank ${v.rank}.`,
    raidnight: (v) => `${v.band} raided ${v.place || "a village"} while the party slept there.`,
    traveller: (v) => `The party met ${v.who || "a traveller"} on the road.`,
    refused: (v) => `The party gave up a guild job${v.place ? ` at ${v.place}` : ""}.`,
    expired: (v) => `The party let a guild job${v.place ? ` at ${v.place}` : ""} run out.`,
    debtdefault: () => "The party failed to pay its debt to the guild.",
    vowkept: (v) => `The leader kept a promise given to ${v.who}.`,
    vowbroken: (v) => `The leader broke a promise given to ${v.who}.`,
    jobdone: (v) => `The party did the errand ${v.who} asked for, and was paid.`,
    joblost: (v) => `The errand ${v.who} asked for came to nothing.`,
    jobexpired: (v) => `The party did not finish the errand ${v.who} asked for in time.`,
    jobbetrayed: (v) => `The party kept the gain of ${v.who}'s errand for itself.`,
    jobdropped: (v) => `The party gave up the errand ${v.who} asked for.`,
    escorthome: (v) => `The party guarded a caravan all the way to ${v.place}.`,
    escortlost: (v) => `The party lost the caravan it was guarding on the road to ${v.place}.`,
    escortleft: (v) => `The party left a caravan it had promised to guard on the road to ${v.place}.`,
    guesthome: (v) => `The party brought ${v.who} safely to ${v.place}.`,
    guestlost: (v) => `The party lost ${v.who} on the way to ${v.place}.`,
    guestlate: (v) => `The party was too slow, and ${v.who} went on to ${v.place} with others.`,
    guestleft: (v) => `The party promised to see ${v.who} to ${v.place} and parted with them on the way.`,
  },
  uk: {
    found: (v) => `Загін знайшов нове місце: ${v.place || "без назви"}.`,
    done: (v) => `Загін виконав завдання гільдії (${v.job})${v.place ? `: ${v.place}` : ""}.`,
    fightband: (v) => (v.won ? `Загін переміг у бою розбійників (${v.band}).` : `Загін програв бій розбійникам (${v.band}).`),
    fightbeasts: (v) => (v.won ? "Загін відбився від диких звірів." : "Дикі звірі потріпали загін."),
    fightdead: (v) => (v.won ? "Загін знову впокоїв мерців." : "Мерці здолали загін."),
    fightmonsters: (v) => (v.won ? "Загін відбив чудовисько зі старих казок." : "Чудовисько зі старих казок розметало загін."),
    fight: (v) => (v.won ? "Загін переміг у бою на дорозі." : "Загін програв бій на дорозі."),
    fled: (v) => `Загін утік від розбійників (${v.band}).`,
    paid: (v) => `Загін заплатив мито розбійникам (${v.band}).`,
    hid: (v) => `Загін сховався, поки розбійники (${v.band}) грабували: ${v.place || "село"}.`,
    thanks: (v) => `Загін захистив від розбійників (${v.band}): ${v.place || "село"}.`,
    downed: (v) => `Загін побили, його віднесли в безпечне місце: ${v.place || "місто"}.`,
    died: () => "Загін загинув.",
    questdone: () => "Загін пройшов пригоду в дорозі.",
    questfor: (v) => `Про допомогу просили (${v.who}). Загін ${v.end}.`,
    rank: (v) => `Гільдія підняла загін до рангу ${v.rank}.`,
    raidnight: (v) => `Розбійники (${v.band}) напали вночі: ${v.place || "село"}. Загін ночував там.`,
    traveller: (v) => `Загін зустрів у дорозі: ${v.who || "мандрівник"}.`,
    refused: (v) => `Загін відмовився від завдання гільдії${v.place ? `: ${v.place}` : ""}.`,
    expired: (v) => `Загін не встиг виконати завдання гільдії${v.place ? `: ${v.place}` : ""}.`,
    debtdefault: () => "Загін не віддав борг гільдії.",
    vowkept: (v) => `Ватажок дотримав обіцянки (кому: ${v.who}).`,
    vowbroken: (v) => `Ватажок порушив обіцянку (кому: ${v.who}).`,
    jobdone: (v) => `Загін виконав доручення, про яке просили (${v.who}), і отримав плату.`,
    joblost: (v) => `Доручення, про яке просили (${v.who}), закінчилося нічим.`,
    jobexpired: (v) => `Загін не встиг із дорученням, про яке просили (${v.who}).`,
    jobbetrayed: (v) => `Загін забрав собі вигоду з доручення, про яке просили (${v.who}).`,
    jobdropped: (v) => `Загін відмовився від доручення, про яке просили (${v.who}).`,
    escorthome: (v) => `Загін охороняв караван і довів його до місця. Куди: ${v.place}.`,
    escortlost: (v) => `Загін охороняв караван і втратив його в дорозі. Куди той їхав: ${v.place}.`,
    escortleft: (v) => `Загін обіцяв охороняти караван і покинув його в дорозі. Куди той їхав: ${v.place}.`,
    guesthome: (v) => `Загін провів подорожнього, як і обіцяв. Хто це: ${v.who}, куди: ${v.place}.`,
    guestlost: (v) => `Загін загубив подорожнього в дорозі. Хто це: ${v.who}, куди: ${v.place}.`,
    guestlate: (v) => `Загін забарився, і подорожній пішов з іншими. Хто це: ${v.who}, куди: ${v.place}.`,
    guestleft: (v) => `Загін обіцяв провести подорожнього й розпрощався з ним у дорозі. Хто це: ${v.who}, куди: ${v.place}.`,
  },
};
const headOf = (st, placeId) => (st.people || []).find((p) => p.role === "head" && p.place === placeId) || null;
const roleHolder = (st, role) => (st.people || []).find((p) => p.role === role) || null;

/** One log entry as a deed, or null when it is not one. Pure; `words` names things as the page shows them. */
export function deedOf(st, words, e) {
  if (!e || !DEED_KINDS.includes(e.k)) return null;
  const w = words || {};
  const l = lang(st);
  const band = st.band ? bandName(w, st) : "?";
  const leader = st.band && st.band.leader;
  const job = e.k === "done" || e.k === "refused" || e.k === "expired" ? ((st.guild && st.guild.board) || []).find((c) => c.id === e.a) : null;
  let placeId = null;
  const who = [];
  let loud = false;
  let key = e.k;
  const v = { band, won: false };
  if (e.k === "found" || e.k === "hid" || e.k === "thanks" || e.k === "raidnight" || e.k === "downed" || e.k.startsWith("guest") || e.k.startsWith("escort")) placeId = typeof e.a === "string" ? e.a : null;
  if (job) placeId = job.target || null;
  if (e.k === "fight") {
    key = e.a === "band" ? "fightband" : e.a === "beasts" ? "fightbeasts" : e.a === "dead" ? "fightdead" : e.a === "monsters" ? "fightmonsters" : "fight";
    v.won = WON.includes(e.b);
    if (e.a === "band") {
      who.push(leader, st.band && st.band.id);
      loud = v.won;
    }
  }
  if (["fled", "paid", "hid", "raidnight", "thanks"].includes(e.k)) who.push(leader, st.band && st.band.id);
  if (e.k === "thanks") {
    const h = headOf(st, placeId);
    if (h) who.push(h.id);
    loud = true;
  }
  if (["done", "refused", "expired", "rank", "debtdefault"].includes(e.k)) {
    const gm = roleHolder(st, "guildmaster");
    if (gm) who.push(gm.id);
  }
  if (e.k === "done") {
    loud = true;
    if (job && job.kind === "clear") {
      const h = headOf(st, placeId);
      if (h) who.push(h.id);
    }
  }
  if (e.k === "questdone" || e.k === "rank") loud = true;
  // an assembled quest for a person: they keep how it ended, in the words of the ending's card line
  if (e.k === "questdone" && typeof e.c === "string" && QUEST_END[l][e.b]) {
    const p = personOf(st, e.c);
    if (p) {
      who.push(p.id);
      v.who = personName(w, p);
      v.end = QUEST_END[l][e.b];
      key = "questfor";
    }
  }
  // an errand asked for in a talk: the giver remembers it; done or betrayed, the news travels
  if (["jobdone", "joblost", "jobexpired", "jobbetrayed", "jobdropped", "vowkept", "vowbroken"].includes(e.k)) {
    const p = personOf(st, e.a);
    v.who = l === "uk" ? "хтось" : "someone";
    if (p) {
      who.push(p.id);
      v.who = personName(w, p);
    }
    if (e.k === "jobdone" || e.k === "jobbetrayed") loud = true;
  }
  if (e.k.startsWith("guest")) v.who = text(e.c, 40) || (l === "uk" ? "хтось" : "someone"); // whom the party saw to a place
  if (e.k === "traveller") {
    const p = personOf(st, e.a);
    if (p) {
      who.push(p.id);
      v.who = personName(w, p);
    }
  }
  const place = placeOf(st, placeId);
  v.place = place ? placeName(w, place) : "";
  v.job = job ? JOB[l][job.kind] || job.kind : JOB[l].carry;
  v.rank = text(e.a, 4);
  const fn = DEED_WORDS[l][key];
  return { t: num(e.t), k: e.k, place: place ? place.id : null, who: [...new Set(who.filter(Boolean))], loud, text: text(fn(v), 200) };
}

// ---------- notes: a cap per keeper ----------
/** Whose memory a note is: the one person of the world who knows it (the leader and the party may know it too), else
 *  `shared` (known by all, by the leader or the party alone, or by several people). */
export const keeperOf = (n) => {
  const kb = Array.isArray(n.knownBy) ? n.knownBy : [];
  const people = kb.filter((k) => k !== "all" && k !== "me" && k !== "party");
  return people.length === 1 && !kb.includes("all") ? people[0] : "shared";
};
/** Each keeper keeps their newest active notes, `MAX.person` (or `MAX.shared`); the oldest everyday note goes first, then
 *  the oldest of any weight. Then the world's safety cap, the same way. Pure on `m`. */
export function capNotes(m) {
  const drop = (list, max) => {
    const active = list.filter((n) => !n.gone && !n.pinned);
    while (active.length > max) {
      const out = active.find((n) => n.weight === "everyday") || active[0];
      active.splice(active.indexOf(out), 1);
      m.notes.splice(m.notes.indexOf(out), 1);
    }
  };
  const by = new Map();
  for (const n of m.notes) {
    const k = keeperOf(n);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(n);
  }
  for (const [k, list] of by) drop(list, capOf(k === "shared" ? MAX.shared : MAX.person));
  drop(m.notes.slice(), capOf(MAX.notes));
  return m;
}

/** File the log's entries not filed yet as deeds; returns how many. Pure on `m`. */
export function fileDeeds(m, st, words) {
  const log = Array.isArray(st.log) ? st.log : [];
  let seenAtT = 0;
  let filed = 0;
  let lastT = m.logT;
  let lastK = m.logK;
  for (const e of log) {
    const t = num(e && e.t);
    if (t < m.logT) continue;
    if (t === m.logT) {
      seenAtT++;
      if (seenAtT <= m.logK) continue;
    }
    if (t !== lastT) {
      lastT = t;
      lastK = 0;
    }
    lastK++;
    const d = deedOf(st, words, e);
    if (!d) continue;
    m.deeds.push({ id: nextId(m, "e"), ...d });
    filed++;
  }
  m.logT = lastT;
  m.logK = lastK;
  if (m.deeds.length > capOf(MAX.deeds)) m.deeds.splice(0, m.deeds.length - capOf(MAX.deeds));
  return filed;
}

// ---------- the span: deeds and talk lines not yet in a chapter ----------
// `said` is voice's `said.json` lines: { i, t, with, who, text }. Oldest first; a span is the material of the oldest
// world week that has any, closed when that week is over (or, within the week, once it fills the prompt's room).
const saidLine = (s) => `[day ${dayOf(s.t)}, ${s.with === "party" ? "party talk" : `talk with ${s.withName}`}] ${s.whoName}: ${text(s.text, SAID_LINE)}`;
export function pendingSpan(m, said, st, words) {
  const w = words || {};
  const now = num(st.clock && st.clock.t);
  const nameOf = (id) => {
    if (id === "me") return "LEADER";
    const p = personOf(st, id);
    if (p) return personName(w, p);
    const mate = w.party && w.party[id];
    if (mate) return text(mate.name, 40);
    // someone forgotten since (a full list of townsfolk drops the oldest): never show the bare id
    return /^[a-z]\d+$/.test(String(id)) ? (lang(st) === "uk" ? "хтось із місцевих" : "a local") : text(id, 20);
  };
  const items = [
    ...m.deeds.filter((d) => deedNo(d) > m.chD).map((d) => ({ t: d.t, deed: d, line: `[day ${dayOf(d.t)}] ${d.text}` })),
    ...(Array.isArray(said) ? said : []).filter((s) => s && num(s.i) > m.saidI && typeof s.text === "string").map((s) => {
      const x = { ...s, withName: nameOf(s.with), whoName: nameOf(s.who) };
      return { t: num(s.t), said: x, line: saidLine(x) };
    }),
  ].sort((a, b) => a.t - b.t);
  if (!items.length) return null;
  const end = weekOf(items[0].t) * WEEK;
  const room = bud("memory") - 2600; // the head, the known notes' share and the instructions take the rest
  const span = [];
  let used = 0;
  let full = false;
  for (const it of items) {
    if (it.t >= end) break;
    if (used + it.line.length + 1 > room && span.length) {
      full = true;
      break;
    }
    span.push(it);
    used += it.line.length + 1;
  }
  if (!full && now < end) return null; // the week is not over and there is room left: wait
  return { week: weekOf(items[0].t), day: dayOf(items[0].t), items: span };
}

// ---------- the chapter prompt ----------
const langName = (l) => (l === "uk" ? "Ukrainian" : "English");
const SYSTEM = (l) =>
  [
    "You keep the travel journal of a small party in a game. The game has already decided what happened; you only write it down and note what people said that will matter later.",
    "Answer with one JSON object and nothing else: no prose before or after it, no code fence.",
    `Write every text value in ${langName(l)}. Keys stay in English.`,
    "Be concrete and short. No game terms, no numbers of a game.",
  ].join("\n");
// The model's province words (`words.province`) name the world's start province; another province the party crossed into
// goes by its own name.
const awayFromStart = (st) => !!(st && st.province && st.province.id && st.province.world && st.province.world.start && st.province.id !== st.province.world.start);
const LEADER_RULE = "The leader's gender is unknown: no word may mark it (in Ukrainian, no gendered past tense or adjective about the leader; write about the party, \"загін\", instead).";
// The people of a span: those its deeds touch and those talked with, as `id: name, role, home`.
export function spanPeople(st, words, span) {
  const w = words || {};
  const ids = new Set();
  for (const it of span.items) {
    if (it.deed) for (const id of it.deed.who) ids.add(id);
    if (it.said && it.said.with !== "party") ids.add(it.said.with);
  }
  const l = lang(st);
  const out = [];
  // the companions are always among the people: what is said of them in the party chat is theirs (issue: notes about a
  // companion named `c1` were thrown away)
  const mates = matesOf(st, w);
  for (const m of mates) {
    ids.delete(m.id);
    out.push({ id: m.id, line: `${m.id}: ${m.name}, ${l === "uk" ? "супутник загону" : "the party's companion"}` });
  }
  for (const id of ids) {
    const p = personOf(st, id);
    if (!p) continue;
    const home = placeOf(st, p.place);
    out.push({ id, line: `${id}: ${personName(w, p)}, ${termOf(st, "role", p.role) || ROLE[l][p.role] || p.role}${home ? `, ${placeName(w, home)}` : ""}` });
  }
  return out;
}
/** The party's companions as the chronicle names them: their person id (`f1`), never the party chat's `c1`. */
export function matesOf(st, words) {
  const w = words || {};
  return ((st.party && st.party.mates) || []).map((m) => {
    const p = personOf(st, m.id);
    const card = w.party && w.party[m.who];
    return p ? { who: m.who, id: m.id, name: text((card && card.name) || personName(w, p), 40) } : null;
  }).filter(Boolean);
}
/** The week a person's open story began. */
const sinceOf = (rec) => Math.max(0, Math.floor(num(rec && (rec.since || rec.week))));
/** Is a person's open story old enough to be closed into an arc this week? */
export const mustClose = (rec, week) => !!(rec && rec.story && sinceOf(rec) && week - sinceOf(rec) >= ARC_WEEKS);
/** The model's arc, checked: a label, 1-4 facts, a feel; null when it has no fact. */
export function cleanArc(a) {
  if (!a || typeof a !== "object") return null;
  const facts = (Array.isArray(a.facts) ? a.facts : []).map((x) => text(x, 120)).filter((x) => x.length >= 6).slice(0, ARC_FACTS);
  return facts.length ? { label: text(a.label, 40), facts, feel: text(a.feel, 120) } : null;
}
/** Without a model: an old story's last sentences become the arc's facts. */
export function plainArc(story) {
  const parts = text(story, 4000).replace(/([.!?…])\s+/g, "$1\n").split("\n").map((x) => text(x, 120)).filter((x) => x.length >= 6);
  return { label: "", facts: parts.slice(-ARC_FACTS), feel: "", plain: true };
}
/** Arcs past ARCS_MAX: the two oldest merge, two facts of each. Pure on `arcs`. */
export function capArcs(arcs) {
  while (arcs.length > capOf(ARCS_MAX)) {
    const [a, b] = arcs.splice(0, 2);
    arcs.unshift({ from: a.from, to: b.to, label: a.label || b.label, facts: [...a.facts.slice(0, 2), ...b.facts.slice(0, 2)], feel: b.feel || a.feel, ...(a.plain && b.plain ? { plain: true } : {}) });
  }
  return arcs;
}
/** The people of a span the party talked with (not the party's own talk), as ids, in the order they were met. */
export function talkedWith(st, span) {
  const ids = [];
  for (const it of span.items) if (it.said && it.said.with !== "party" && personOf(st, it.said.with) && !ids.includes(it.said.with)) ids.push(it.said.with);
  return ids;
}
/** A story kept to its size: the oldest sentences go first, so what happened last stays. */
export function fitStory(s, max = PERSON_STORY) {
  let out = text(s, 4000);
  while (out.length > max) {
    const cut = out.search(/[.!?…]\s/);
    if (cut < 0 || cut + 2 >= out.length) return out.slice(out.length - max).replace(/^\S*\s/, "");
    out = out.slice(cut + 2);
  }
  return out;
}
/** Without a model: the old story and the person's own recaps of this span's talks (voice's `talks/recaps.json`). */
export function plainStory(old, recaps, from, to) {
  const past = recaps && Array.isArray(recaps.past) ? recaps.past : [];
  const lines = past.filter((x) => x && typeof x.text === "string" && num(x.t) >= from && num(x.t) <= to + DAY).map((x) => `Day ${dayOf(num(x.t))}: ${text(x.text, 220)}.`.replace(/\.\.$/, "."));
  return fitStory([text(old, PERSON_STORY), ...lines].filter(Boolean).join(" "));
}
export function memoryAsk(st, words, m, span) {
  const w = words || {};
  const mates = matesOf(st, w).map((x) => `${x.id}: ${x.name}`);
  const people = spanPeople(st, words, span);
  const talk = span.items.some((it) => it.said);
  const met = talkedWith(st, span);
  const head = [
    `Province: ${text((awayFromStart(st) ? st.province.name : w.province && w.province.name) || "a small province", 60)}.`,
    `The leader${st.party && st.party.name ? `, called ${text(st.party.name, 40)}` : ""}, travels with companions${mates.length ? ` (${mates.join("; ")})` : ""}. ${LEADER_RULE}`,
    people.length ? `People (id: name, role, home):\n${people.map((p) => p.line).join("\n")}` : "",
  ].filter(Boolean);
  const what = `What happened, oldest first:\n${span.items.map((it) => it.line).join("\n")}`;
  const ask = [
    "Write the journal's story of this stretch, as the party's chronicler would tell it: label 2-6 words naming the stretch; text one or two short paragraphs (at most 1500 characters), past tense, flowing prose about the party and the people it met, names not pronouns, no lists and no dates. Tell it as a story: what the party set out to do, what happened on the way, how it turned out, what is still open. Use only what is above; add no event, person or place, change no outcome.",
    talk
      ? [
          "Notes: durable things that came out of the talks only (the game keeps the deeds itself): a promise, a plan, something learned about a person or the land. At most 6, one short self-contained sentence each, and none that repeats a Known note.",
          `- about: a person's id from People (a companion too), "me" (the leader), "party" or "world". knownBy: ids from People, "me", "party", or "all". kind: ${NOTE_KINDS.join("|")}. weight: ${NOTE_WEIGHTS.join("|")}.`,
          '- "pin": true only for a fact that must never be forgotten (a vow, a marriage, a child born, a death, a betrayal); else false.',
          '- A Known note that is no longer true (a promise kept or broken, a plan done): {"op": "retire", "id": "m4"}.',
        ].join("\n")
      : "There was no talk: give no notes.",
    met.length
      ? [
          `Stories: for each of ${met.join(", ")}, their story with the party so far, told by that person in the first person ("I"), past tense, at most ${PERSON_STORY} characters: their old story below, shortened, and what this stretch added. Keep what still matters (a promise, a debt, a favour, how they feel about the party); drop small talk. Use only what is above.`,
          `- An old story marked "close", or one where this stretch starts a new turn in their dealings with the party, is closed: "arc" keeps the old story as label (2-5 words), facts (at most ${ARC_FACTS} short facts that must not be lost: promises, debts, deeds, who is who) and feel (one short line: how they felt about the party then), and "story" tells this stretch only. Otherwise "arc" is null.`,
        ].join("\n")
      : "",
    `JSON shape: {"chapter": {"label": "", "text": ""}, "notes": [${talk ? '{"op": "add", "text": "", "about": "", "knownBy": [""], "kind": "", "weight": "", "pin": false}, {"op": "retire", "id": ""}' : ""}]${met.length ? ', "stories": [{"id": "", "story": "", "arc": null}]' : ""}}`,
  ].filter(Boolean);
  // the Known notes, newest first, while they fit: those about the span's people first
  const ids = new Set(people.map((p) => p.id));
  let room = bud("memory") - [...head, what, ...ask].join("\n").length - 40;
  // the old stories of the people talked with come first: the model retells them
  const told = [];
  for (const id of met) {
    const rec = m.people && m.people[id];
    const old = rec && rec.story;
    if (!old) continue;
    const line = `${id}${mustClose(rec, span.week) ? " (close)" : ""}: ${old}`;
    if (told.join("\n").length + line.length + 30 > room) break;
    told.push(line);
  }
  if (told.length) room -= told.join("\n").length + 30;
  const active = m.notes.filter((n) => !n.gone);
  const order = [...active.filter((n) => ids.has(n.about)).reverse(), ...active.filter((n) => !ids.has(n.about)).reverse()];
  const known = [];
  for (const n of order) {
    const line = `${n.id} [${n.about}]${n.pinned ? " (pinned)" : ""}: ${n.text}`;
    if (known.join("\n").length + line.length + 1 > room - 14) break;
    known.push(line);
  }
  return clip([...head, ...(known.length && talk ? [`Known notes:\n${known.join("\n")}`] : []), ...(told.length ? [`Their stories so far:\n${told.join("\n")}`] : []), what, ...ask].join("\n"), bud("memory"));
}

// ---------- the answer ----------
/** The model's chapter and notes, checked against closed lists; null when there is no usable chapter. */
export function cleanAnswer(j, st, m, span) {
  const ch = j && j.chapter && typeof j.chapter === "object" ? j.chapter : null;
  const body = ch ? story(ch.text, STORY_MAX) : "";
  if (body.length < 20) return null;
  const people = new Set(spanPeople(st, null, span).map((p) => p.id));
  const talk = span.items.some((it) => it.said);
  const aboutOk = (a) => people.has(a) || a === "me" || a === "party" || a === "world";
  const knowOk = (a) => people.has(a) || a === "me" || a === "party";
  const adds = [];
  const retire = [];
  const live = new Set(m.notes.filter((n) => !n.gone && !n.pinned).map((n) => n.id)); // a pinned note is the player's to retire
  // the party chat calls a companion `c1`: the model may too
  const alias = new Map(matesOf(st, null).map((x) => [x.who, x.id]));
  const idOf = (a) => alias.get(a) || a;
  for (const o of talk && Array.isArray(j.notes) ? j.notes : []) {
    if (!o || typeof o !== "object") continue;
    if (o.op === "retire") {
      if (live.has(String(o.id))) retire.push(String(o.id));
      continue;
    }
    if (adds.length >= MAX.adds) continue;
    const t = text(o.text, 200);
    const about = idOf(text(o.about, 20));
    if (t.length < 8 || !aboutOk(about)) continue;
    const all = o.knownBy === "all" || (Array.isArray(o.knownBy) && o.knownBy.includes("all"));
    const knownBy = all ? ["all"] : [...new Set((Array.isArray(o.knownBy) ? o.knownBy : []).map((x) => idOf(text(x, 20))).filter(knowOk))];
    if (!knownBy.length) knownBy.push("me");
    adds.push({ text: t, about, knownBy, kind: NOTE_KINDS.includes(o.kind) ? o.kind : "event", weight: NOTE_WEIGHTS.includes(o.weight) ? o.weight : "everyday", ...(o.pin === true ? { pinned: true } : {}) });
  }
  const met = new Set(talkedWith(st, span));
  const stories = {};
  for (const o of Array.isArray(j.stories) ? j.stories : []) {
    const id = o && text(o.id, 20);
    const t = o && fitStory(o.story);
    if (id && met.has(id) && t && t.length >= 20 && !stories[id]) stories[id] = { story: t, arc: cleanArc(o.arc) };
  }
  return { label: text(ch.label, 60), text: body, adds, retire, stories };
}
/** The plain chapter: the span's deeds as they are, and who was talked with. */
export function plainChapter(st, words, span) {
  const l = lang(st);
  const deeds = span.items.filter((it) => it.deed).map((it) => it.deed.text);
  const talked = [...new Set(span.items.filter((it) => it.said && it.said.with !== "party").map((it) => it.said.withName))];
  const party = span.items.some((it) => it.said && it.said.with === "party");
  const more = [];
  if (talked.length) more.push(l === "uk" ? `Розмови: ${talked.join(", ")}.` : `Talked with ${talked.join(", ")}.`);
  if (party) more.push(l === "uk" ? "Загін говорив між собою." : "The party talked among themselves.");
  return text([...deeds.slice(0, 12), ...more].join(" "), STORY_MAX) || (l === "uk" ? "Тихий тиждень." : "A quiet week.");
}
/** Commit a span: its chapter (the model's or the plain one), the notes, the cursors. Pure on `m`. */
export function fileChapter(m, st, words, span, answer, recaps) {
  const items = span.items;
  const ts = items.map((it) => it.t);
  const now = num(st.clock && st.clock.t);
  m.chapters.push({ id: nextId(m, "c"), from: Math.min(...ts), to: Math.max(...ts), week: span.week, day: span.day, last: dayOf(Math.max(...ts)), label: answer ? answer.label : "", text: answer ? answer.text : plainChapter(st, words, span), ...(answer ? {} : { plain: true }) });
  if (m.chapters.length > capOf(MAX.chapters)) m.chapters.splice(0, m.chapters.length - capOf(MAX.chapters));
  if (answer) {
    for (const id of answer.retire) {
      const n = m.notes.find((x) => x.id === id);
      if (n && !n.gone) n.gone = now;
    }
    const at = Math.max(...ts);
    for (const a of answer.adds) m.notes.push({ id: nextId(m, "m"), t: at, ...a });
    capNotes(m);
    // a retired note is kept a month (times the keep setting), then dropped; with everything kept it stays, to be restored
    if (keep) m.notes = m.notes.filter((n) => !n.gone || now - n.gone < 30 * DAY * keep);
  }
  // the stories of the people talked with: the model's, or the old one with their recaps of this span
  if (!m.people || typeof m.people !== "object") m.people = {};
  const r = recaps && typeof recaps === "object" ? recaps : {};
  for (const id of talkedWith(st, span)) {
    const rec = m.people[id] || {};
    const old = rec.story || "";
    const told = answer && answer.stories && answer.stories[id];
    const arcs = Array.isArray(rec.arcs) ? rec.arcs.slice() : [];
    let since = sinceOf(rec) || span.week;
    let next;
    if (told) {
      next = told.story;
      if (told.arc && old) {
        arcs.push({ from: since, to: Math.max(since, num(rec.week) || since), ...told.arc });
        since = span.week;
      }
    } else if (old && mustClose(rec, span.week)) {
      // no model and an old story: code closes it, and the new story starts with this span's recaps
      arcs.push({ from: since, to: Math.max(since, num(rec.week) || since), ...plainArc(old) });
      since = span.week;
      next = plainStory("", r[id], Math.min(...ts), Math.max(...ts));
    } else next = plainStory(old, r[id], Math.min(...ts), Math.max(...ts));
    const { plain: _p, ...keep } = rec; // `known` and anything else of the record stay as they are
    if (next || arcs.length) m.people[id] = { ...keep, story: next || "", since, t: Math.max(...ts), week: span.week, ...(arcs.length ? { arcs: capArcs(arcs) } : {}), ...(told ? {} : { plain: true }) };
  }
  for (const id of Object.keys(m.people)) if (!personOf(st, id)) delete m.people[id]; // forgotten since
  for (const it of items) {
    if (it.deed) m.chD = Math.max(m.chD, deedNo(it.deed));
    if (it.said) m.saidI = Math.max(m.saidI, num(it.said.i));
  }
  return m;
}
/** Does a span need the model? Not for a few quiet deeds with no talk. */
export function needsModel(span) {
  if (span.items.some((it) => it.said)) return true;
  const deeds = span.items.filter((it) => it.deed);
  return deeds.length >= QUIET_DEEDS || deeds.some((it) => it.deed.loud);
}

// ---------- vectors ----------
// `vectors.json`: { model, v: { id: { h, v } } }; `embed.json`: { ok, t } (a failed embed pauses embeds for six world
// hours, as Litopys pauses an hour; world time, so no plugin reads a wall clock).
export const EMBED_PAUSE = 360;
export function embedGaps(m, vecs, model) {
  const have = vecs && vecs.v && typeof vecs.v === "object" && (!model || !vecs.model || vecs.model === model) ? vecs.v : {};
  const out = [];
  for (const x of [...m.notes.filter((n) => !n.gone), ...m.chapters]) {
    const t = x.label ? `${x.label}. ${x.text}` : x.text;
    const e = have[x.id];
    if (!e || e.h !== fnv1a(t)) out.push({ id: x.id, text: t, h: fnv1a(t) });
  }
  return out.slice(-MAX.embed);
}
export function storeVectors(vecs, gaps, vectors, model) {
  const same = vecs && vecs.v && typeof vecs.v === "object" && (!model || !vecs.model || vecs.model === model);
  const out = { model: model || (vecs && vecs.model) || "", v: same ? vecs.v : {} };
  let stored = 0;
  for (let i = 0; i < gaps.length && Array.isArray(vectors) && i < vectors.length; i++) {
    const v = vectors[i];
    if (Array.isArray(v) && v.length && v.every((x) => typeof x === "number" && Number.isFinite(x))) {
      out.v[gaps[i].id] = { h: gaps[i].h, v };
      stored++;
    }
  }
  return { vecs: out, stored };
}
// Vectors of items no longer in the memory go.
export function pruneVectors(vecs, m) {
  if (!vecs || !vecs.v) return vecs;
  const ids = new Set([...m.notes.filter((n) => !n.gone), ...m.chapters].map((x) => x.id));
  for (const id of Object.keys(vecs.v)) if (!ids.has(id)) delete vecs.v[id];
  return vecs;
}

// ---------- what the Journal shows ----------
export function journalView(m) {
  return {
    chapters: m.chapters.slice(-60).reverse(),
    // the pinned ones first, then the newest
    notes: (() => {
      const known = m.notes.filter((n) => !n.gone && (n.knownBy.includes("me") || n.knownBy.includes("all") || n.knownBy.includes("party")));
      return [...known.filter((n) => n.pinned).reverse(), ...known.filter((n) => !n.pinned).slice(-30).reverse()];
    })(),
    deeds: m.deeds.length,
    people: bookPeople(m),
  };
}
// The field book's People section: for each person, their story with the party, its closed arcs and the kept
// notes about them, the pinned first, then by time. The person's own note on the player (`known`) stays out: the book
// shows what the party lived and heard, not what someone thinks in private. Nothing is cut here (the
// player sets the memory's size); the store's own caps are the only ones.
export function bookPeople(m) {
  const out = {};
  const of = (id) => out[id] || (out[id] = { story: "", week: 0, arcs: [], notes: [] });
  for (const [id, r] of Object.entries(m.people || {})) {
    if (!r || typeof r !== "object") continue;
    const e = of(id);
    e.story = text(r.story, 4000);
    e.week = Number(r.week) || 0;
    if (r.plain) e.plain = true;
    e.arcs = (Array.isArray(r.arcs) ? r.arcs : []).filter((a) => a && Array.isArray(a.facts) && a.facts.length).map((a) => ({ from: Number(a.from) || 0, to: Number(a.to) || 0, label: text(a.label, 40), facts: a.facts.map((x) => text(x, 120)), feel: text(a.feel, 120) }));
  }
  const notes = m.notes.filter((n) => !n.gone && typeof n.about === "string" && n.about && !["me", "party", "world"].includes(n.about));
  for (const n of [...notes.filter((x) => x.pinned), ...notes.filter((x) => !x.pinned)]) {
    of(n.about).notes.push({ id: n.id, day: Math.floor((Number(n.t) || 0) / 1440) + 1, text: n.text, ...(n.pinned ? { pinned: true } : {}) });
  }
  for (const id of Object.keys(out)) if (!out[id].story && !out[id].arcs.length && !out[id].notes.length) delete out[id];
  return out;
}

// ---------- the player's corrections (memory is read, cleaned and corrected in the game) ----------
export const EDIT_NOTE = 300; // characters of a note the player writes or corrects
/**
 * One correction, checked; returns an error word or "" when it is done. Pure on `m`.
 * - `{ note, op }`: op pin | unpin | retire | restore | text (with `text`) on a note.
 * - `{ add: { about, text } }`: a fact the player pins: about a person of the world, "me" or "party".
 * - `{ person, story?, known?, arc?: { i, label?, feel?, facts?, drop? } }`: a person's record with the party.
 * - `{ chapter, label?, text?, drop? }`: a week of the chronicle.
 */
export function editMemory(m, st, body, now) {
  const b = body && typeof body === "object" ? body : {};
  if (typeof b.note === "string") {
    const n = m.notes.find((x) => x.id === b.note);
    if (!n) return "no such note";
    if (b.op === "pin") n.pinned = true;
    else if (b.op === "unpin") delete n.pinned;
    else if (b.op === "retire") n.gone = now;
    else if (b.op === "restore") delete n.gone;
    else if (b.op === "text") {
      const t = text(b.text, EDIT_NOTE);
      if (t.length < 3) return "text too short";
      n.text = t;
    } else return "bad op";
    n.edited = now;
    return "";
  }
  if (b.add && typeof b.add === "object") {
    const about = text(b.add.about, 20);
    const t = text(b.add.text, EDIT_NOTE);
    if (t.length < 3) return "text too short";
    const person = about !== "me" && about !== "party" ? personOf(st, about) : null;
    if (!person && about !== "me" && about !== "party") return "no such person";
    m.notes.push({ id: nextId(m, "m"), t: now, about, text: t, kind: NOTE_KINDS.includes(b.add.kind) ? b.add.kind : "trait", weight: "key", knownBy: person ? [about, "me"] : ["me", "party"], by: "player", pinned: true });
    return "";
  }
  if (typeof b.person === "string") {
    if (!personOf(st, b.person)) return "no such person";
    const rec = m.people[b.person] || { story: "" };
    if (typeof b.story === "string") rec.story = text(b.story, PERSON_STORY);
    if (typeof b.known === "string") rec.known = text(b.known, 300);
    if (b.arc && typeof b.arc === "object") {
      const arcs = Array.isArray(rec.arcs) ? rec.arcs : [];
      // `i` counts the arcs that have facts, as voice's `arcsOf` shows them
      const a = arcs.filter((x) => x && Array.isArray(x.facts) && x.facts.length)[Math.floor(num(b.arc.i))];
      if (!a) return "no such arc";
      if (b.arc.drop === true) arcs.splice(arcs.indexOf(a), 1);
      else {
        if (typeof b.arc.label === "string") a.label = text(b.arc.label, 40);
        if (typeof b.arc.feel === "string") a.feel = text(b.arc.feel, 120);
        if (Array.isArray(b.arc.facts)) a.facts = b.arc.facts.map((x) => text(x, 120)).filter((x) => x.length >= 3).slice(0, ARC_FACTS);
        delete a.plain;
      }
      rec.arcs = arcs;
    }
    delete rec.plain;
    rec.edited = now;
    m.people[b.person] = rec;
    return "";
  }
  if (typeof b.chapter === "string") {
    const c = m.chapters.find((x) => x.id === b.chapter);
    if (!c) return "no such chapter";
    if (b.drop === true) m.chapters.splice(m.chapters.indexOf(c), 1);
    else {
      if (typeof b.label === "string") c.label = text(b.label, 60);
      if (typeof b.text === "string") {
        const t = story(b.text, STORY_MAX);
        if (t.length < 3) return "text too short";
        c.text = t;
      }
      delete c.plain;
      c.edited = now;
    }
    return "";
  }
  return "nothing to change";
}

// ---------- routes ----------
export function handleRoute(req, host) {
  const tune = (readJson(host, MODELS_FILE) || {}).tune || {};
  const c = Number(tune.context);
  ctx = [1, 2, 4].includes(c) ? c : 1;
  const k = Number(tune.keep);
  keep = tune.keep !== undefined && KEEP.includes(k) ? k : 0; // copied from voice's cleanTune: everything by default
  try {
    return route(req, host);
  } finally {
    ctx = 1;
    keep = 1;
  }
}
function route(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  if (!path.startsWith("/memory/")) return null;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const [id, act] = path.split("/").slice(2);
  if (!SAVE_ID.test(id || "")) return bad(400, "bad save id");
  const st = readJson(host, `saves/${id}/state.json`);
  if (!st) return bad(404, "no such world");
  const words = readJson(host, `saves/${id}/words.json`) || {};
  const file = `saves/${id}/memory.json`;
  const vfile = `saves/${id}/vectors.json`;
  const sfile = `saves/${id}/embed.json`;
  const m = cleanMemory(readJson(host, file));
  if (!act && req.method === "GET") return { status: 200, json: journalView(m) };
  if (req.method !== "POST") return bad(405, "method not allowed");

  if (act === "sync") {
    // the deeds are filed on every pass (pure code, the same each time); only the last pass writes them
    const filed = fileDeeds(m, st, words);
    const said = ((readJson(host, `saves/${id}/said.json`) || {}).lines) || [];
    const span = pendingSpan(m, said, st, words);
    const vecs = readJson(host, vfile);
    const done = (extra) => {
      writeJson(host, file, m);
      return { status: 200, json: { filed, ...extra, waiting: !!pendingSpan(m, said, st, words), embed: embedGaps(m, vecs).length } };
    };
    if (!span) return done({ chapter: null });
    const commit = (answer, why) => {
      fileChapter(m, st, words, span, answer, readJson(host, `saves/${id}/talks/recaps.json`));
      return done({ chapter: m.chapters[m.chapters.length - 1].id, notes: answer ? answer.adds.length : 0, ...(answer ? {} : { plain: true }), ...(why ? { failed: text(why, 200) } : {}) });
    };
    if (body.plain || !needsModel(span)) return commit(null);
    const r = host.llm.results.memory;
    if (!r) {
      host.llm.request("memory", { ...modelField(host, "memory"), messages: [{ role: "system", content: SYSTEM(lang(st)) }, { role: "user", content: `${memoryAsk(st, words, m, span)}\nLanguage of every text value: ${langName(lang(st))}.` }], ...callOpts(host, 0.6, OUT.memory) });
      return { __llmPending: true, stash: {} };
    }
    const answer = r.error ? null : cleanAnswer(parseAnswer(r), st, m, span);
    return commit(answer, answer ? "" : r.error || "the answer could not be read");
  }

  if (act === "embed") {
    if (typeof host.llm.embed !== "function") return { status: 200, json: { stored: 0, off: true } };
    const status = readJson(host, sfile);
    if (status && status.ok === false && num(st.clock && st.clock.t) - num(status.t) < EMBED_PAUSE) return { status: 200, json: { stored: 0, paused: true } };
    const vecs = readJson(host, vfile);
    const gaps = embedGaps(m, vecs);
    if (!gaps.length) return { status: 200, json: { stored: 0 } };
    const res = host.llm.embedResults || {};
    if (!("mem" in res)) {
      host.llm.embed("mem", { texts: gaps.map((g) => g.text), kinds: gaps.map(() => "document") });
      return { __llmPending: true, stash: {} };
    }
    const info = (host.llm.embedInfo && host.llm.embedInfo.mem) || {};
    if (!Array.isArray(res.mem)) {
      writeJson(host, sfile, { ok: false, t: num(st.clock && st.clock.t) });
      return { status: 200, json: { stored: 0, failed: "the embeddings model gave nothing" } };
    }
    const out = storeVectors(vecs, gaps, res.mem, typeof info.model === "string" ? info.model : "");
    writeJson(host, vfile, pruneVectors(out.vecs, m));
    writeJson(host, sfile, { ok: true, t: num(st.clock && st.clock.t), model: out.vecs.model });
    return { status: 200, json: { stored: out.stored } };
  }
  if (act === "edit") {
    const why = editMemory(m, st, body, num(st.clock && st.clock.t));
    if (why) return bad(400, why);
    writeJson(host, file, m);
    return { status: 200, json: { ok: true, ...journalView(m) } };
  }
  return bad(404, "no such route");
}
