// Freemarch, the voice plugin: the model's words for the first slice's world (task 001).
// It decides nothing. The `land` plugin owns the world and its numbers and already holds plain names and
// plain sentences; this plugin only asks a model for better ones and keeps them in `words.json` and `talks/`,
// files only this plugin writes (the page merges them over the state). Every call has a plain fallback: when
// the model fails, answers nothing usable, or the caller sends `{ plain: true }`, the route answers
// `{ plain: true }` and the page uses the plain words that code already has.
// The model is never inside the clock: the page asks for these during a pause or ahead of time.
//
// Prompt budgets (characters, a hard cut; the tests check the largest prompt of each call):
// world 3500, card 2000, talk 3500 (of it at most 600 of memory, RECALL), encounter 1500 (300 of memory), guest 1200, mate 1500,
// party 2500 (600 of memory), banter 1800 (300 of memory), quest 6000; an assembled quest's steps: premise 3500, scene
// 4500, endings 4800 (measured on the longest inputs in test/quest-tell.test.ts); fill 2000 (Fill empty, a draft the
// player takes or drops; it uses the `card` kind's model); a field book entry 1500 (the `rumours` kind's model). Output limits leave room for models that think
// first. The `chronicle` kind is the dm plugin's call and `memory` the memory plugin's; they are listed here because
// voice keeps every kind's model in `models.json`. A talk and the party chat may take one more pass first: the scan's
// vector for the recall (`scanVector`), only when the memory has vectors.
//
// Sandbox rules (the engine's QuickJS worker): no imports, no Unicode property escapes. Model calls are
// two-phase: pass A asks and writes nothing, pass B reads `host.llm.results` and commits.
// Copied from this repository, `plugins/build/plugin.js` (commit a4d08d7, the parent of this slice): `looseJson`,
// `parseAnswer`, the text cleaner and the route pattern.

export const BUDGET = { world: 3500, realm: 6000, card: 2000, trouble: 1800, talk: 3500, encounter: 1500, guest: 1200, mate: 1500, party: 2500, banter: 1800, quest: 6000, questWords: 7000, questPremise: 3600, questScene: 5000, questEnd: 4800, questDesign: 6000, questLayer: 4500, rumours: 1200, entry: 1500, recap: 2900, fill: 2000, hero: 1500, soul: 2000 };
export const OUT = { world: 4000, realm: 4000, card: 2500, trouble: 1200, talk: 2000, encounter: 2000, guest: 1000, mate: 2500, party: 3000, banter: 2500, quest: 8000, questWords: 6000, questPremise: 2000, questScene: 2400, questEnd: 3000, questDesign: 6000, questLayer: 1200, rumours: 1200, entry: 800, recap: 2000, fill: 2500, hero: 1600, soul: 1500 };
const ID = /^[a-z][a-z0-9]{0,15}$/;
// how the player's line may land (land turns it into a deed)
const TONES = ["warm", "honest", "interest", "rude", "threat", "flirt"];
// How the player's line landed on this person: land weighs it against their temperament, in code.
const LANDS = ["well", "flat", "badly"];
// A social check the page rolled before the line was sent: the intent and the band come from closed lists,
// and the model is told the outcome so it only words it. Anything else in `check` is ignored.
export const CHECK_INTENTS = { persuade: "persuade you", intimidate: "frighten you into it", deceive: "deceive you", flirt: "flirt with you" };
const CHECK_BANDS = {
  full: "it works fully: you agree, and gladly",
  yesbut: "it works only in part: you agree, but with a condition or only to part of it",
  nobut: "it does not work, but no harm done: you refuse politely and are not offended",
  miss: "it backfires: you refuse and feel pushed or played; it costs the player your trust",
};
// A threat and a lie have words of their own: you give way out of fear, or you never learn it was a lie.
const THREAT_BANDS = {
  full: "it works fully: you are frightened and give way, though you hate it",
  yesbut: "it works only in part: you give way in something small, grudgingly, and will remember it",
  nobut: "it does not work: you are not frightened and refuse",
  miss: "it backfires: you refuse in anger and act against the player",
};
const LIE_BANDS = {
  full: "it works fully: you believe the player's words; never hint that they are false",
  yesbut: "it works only in part: you half believe it, and ask for proof or agree only to a part",
  nobut: "it does not work: you doubt it and let it pass, without calling it a lie",
  miss: "it backfires: you see that it is a lie and say so",
};
// What a miss brings on top (pass B49), picked and applied by land; the reply only shows it coming.
const CHECK_TWISTS = {
  shut: "You end the talk here and want no more words with the player today.",
  gossip: "You mean to tell everyone around about this: let it show.",
  fine: "You call the watch, and the player has to pay a small fine: name no sum.",
  heard: "You mean to warn somebody you both know about the player: name nobody.",
};
// A flirt's bands: the same dice, other words. A refusal is allowed and kept.
const FLIRT_BANDS = {
  full: "it lands: you are pleased and flirt back, as fits who you are",
  yesbut: "it half lands: you are amused or a little flattered, but keep some distance for now",
  nobut: "it does not land, no harm done: you let it pass or turn it aside lightly",
  miss: "it falls flat: you are put off or embarrassed and say so; it cools you toward the player",
};
// The game moves no thing by a talk: a yes that hands over an axe would leave the bag empty.
const NO_GOODS = " Even so, this talk moves no goods and no coins. If the player asks for a thing or for money, you keep it: never say take it. You give way by offering something else in its place: news you know, silence, a good word to others, a promise for later.";
// What the player asked for before the dice: land gives it on a yes, and the reply says so. `what` and `n` are land's.
const ASK_GIVES = {
  news: (c) => `you tell the player of one hidden place they did not know${c.what ? `: ${c.what}` : ""}; the game marks it on their map, so name no other place, no direction and no distance`,
  price: () => "you agree to better prices for the player for a few days; hand nothing over now",
  item: (c) => `you give the player one thing for nothing: ${c.what || "a small thing from your shelf"}. Nothing else`,
  bed: () => "you let the player sleep at the inn here tonight for nothing",
  loan: (c) => `you lend the player ${c.n} coins now`,
};
const ASK_WANTS = { news: "news of a hidden place", price: "better prices", item: "a small thing for nothing", bed: "a free night at the inn", loan: "a loan" };
const vowWords = (v) => (v.k === "pay" ? `pay you ${v.n} coins` : v.k === "bring" ? `bring you ${v.what || v.base}` : "come back to you");
function askLine(c) {
  if (c.band !== "full" && c.band !== "yesbut") return ` They wanted ${ASK_WANTS[c.ask]}: you do not give it.`;
  return ` What you give: ${ASK_GIVES[c.ask](c)}.${c.vow ? ` In return the player has to ${vowWords(c.vow)} within ${c.vow.days} days: say this condition plainly, and no other.` : ""}`;
}
const cleanVow = (v) => (v && typeof v === "object" && ["back", "pay", "bring"].includes(v.k) ? { k: v.k, n: Math.max(0, Math.round(Number(v.n) || 0)), days: Math.max(1, Math.min(14, Math.round(Number(v.days) || 1))), what: text(v.what, 40) } : null);
export function cleanCheck(raw) {
  if (!raw || typeof raw !== "object") return null;
  const intent = typeof raw.intent === "string" && Object.prototype.hasOwnProperty.call(CHECK_INTENTS, raw.intent) ? raw.intent : null;
  const band = typeof raw.band === "string" && Object.prototype.hasOwnProperty.call(CHECK_BANDS, raw.band) ? raw.band : null;
  const twist = band === "miss" && intent !== "flirt" && typeof raw.twist === "string" && Object.prototype.hasOwnProperty.call(CHECK_TWISTS, raw.twist) ? raw.twist : null;
  if (!intent || !band) return null;
  const ask = intent !== "flirt" && typeof raw.ask === "string" && Object.prototype.hasOwnProperty.call(ASK_GIVES, raw.ask) ? raw.ask : null;
  const vow = ask ? cleanVow(raw.vow) : null;
  return { intent, band, ...(twist ? { twist } : {}), ...(ask ? { ask, what: text(raw.what, 40), n: Math.max(0, Math.round(Number(raw.n) || 0)), ...(vow ? { vow } : {}) } : {}) };
}
/** A flirt the player may be hinting at: the dice are already cast, the voice decides only whether the line
 *  is a flirt at all. Only a band, never anything else from the page. */
export const cleanHint = (raw) => (raw && typeof raw === "object" && typeof raw.band === "string" && Object.prototype.hasOwnProperty.call(FLIRT_BANDS, raw.band) ? { band: raw.band } : null);
export const hintLine = (hint) => `If the player's line flirts with you, openly or by a hint (a compliment on you, a lingering look, a touch, an innuendo, a playful tease), the outcome is already decided by dice: ${FLIRT_BANDS[hint.band]}. Then word that outcome in character and give "tone": "flirt". If the line does not flirt, ignore this and never give "tone": "flirt".`;
/** The one line of a talk prompt that carries a decided check. */
// The talk's vibe, a word from land's `vibeWord`; code moved it, the model only plays it. Neutral says nothing.
const VIBE_LINES = {
  cold: "You are cold toward the player in this talk: irritated, short, guarded.",
  cool: "You are cool toward the player in this talk: polite but distant.",
  warm: "You are warming to the player in this talk: easier, more open.",
  fond: "You like the player in this talk: friendly, generous with what you know.",
  charmed: "The player has charmed you in this talk: you may share something you would not tell a stranger.",
};
export const vibeLine = (v) => (typeof v === "string" && Object.prototype.hasOwnProperty.call(VIBE_LINES, v) ? VIBE_LINES[v] : "");
export const checkLine = (check) => `The player tries to ${CHECK_INTENTS[check.intent]}. The outcome is already decided by dice: ${({ flirt: FLIRT_BANDS, intimidate: THREAT_BANDS, deceive: LIE_BANDS }[check.intent] || CHECK_BANDS)[check.band]}.${check.twist ? ` ${CHECK_TWISTS[check.twist]}` : ""} Word that outcome in character; do not change it.${check.ask ? askLine(check) : check.intent !== "flirt" && (check.band === "full" || check.band === "yesbut") ? NO_GOODS : ""}`;
const SAVE_ID = /^[a-z][a-z0-9]{0,19}$/;
const TERRAIN = { ".": "open fields", f: "forest", h: "hills", s: "marsh", m: "mountains", "^": "bare rock", w: "water" };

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

// ---------- which model does which kind of call ----------
// Every kind of model call can have its own model, chosen in the page and changed at any time (models are picked and reassigned per kind of action). The choice is the player's, not a world's, so it is kept for
// the whole app in `models.json`, not in a save. No choice means the engine's default model. A model ref is the
// engine's `provider/modelId`; the check is copied from MolfarWav/Molfar.Vertep-Social d319e90,
// plugins/chatter/plugin.js `modelRef`.
export const MODEL_KINDS = ["shape", "world", "card", "talk", "encounter", "quest", "questWords", "questDesign", "mate", "party", "banter", "rumours", "chronicle", "memory", "vision", "image"];
// Two kinds are not text calls: `vision` is the model that reads a picture (a request with
// `images`; the engine's own pick for pictures when none is chosen), `image` the model that draws one (the engine's
// images bridge, called by the page). Nothing in the game reads or draws pictures yet; the choice is kept for when
// it does. The page lists them from their own sources: `vision` from the chat models that take pictures, `image` from
// the engine's image models.
export const MODEL_SOURCE = { vision: "vision", image: "image" };
const MODELS_FILE = "models.json";
export const modelRef = (v) => {
  const m = typeof v === "string" ? v.trim() : "";
  return m && m !== "default" && /^[^\s]{1,200}$/.test(m) ? m : "";
};
// The stored choices, cleaned: only known kinds with a usable ref.
export function cleanModels(raw) {
  const out = {};
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  for (const k of MODEL_KINDS) {
    const m = modelRef(src[k]);
    if (m) out[k] = m;
  }
  return out;
}
const modelsOf = (host) => cleanModels((readJson(host, MODELS_FILE) || {}).kinds);
// How the calls are made (a quest's words starved on thinking): `think` is the reasoning level asked
// of the model, `room` multiplies every call's answer limit. Kept beside the models in models.json.
export const THINK = ["off", "low", "medium"];
export const ROOM = [1, 2, 4];
// `context` multiplies what a prompt may carry (calls cost next to nothing now): the budgets
// above, the memory recall and the room for earlier talks. The rule stays that a prompt never carries the whole world:
// at x4 it is still a fixed, measured size. dm and memory copy the reading of it.
export const CONTEXT = [1, 2, 4];
// `keep` is how much the memory plugin keeps (memory is not cut, its size is controlled): its store
// caps times 1, 2 or 4, or 0, the default, for everything. The memory plugin reads it; what a call carries stays `context`.
export const KEEP = [0, 1, 2, 4];
export const cleanTune = (raw) => ({
  think: raw && THINK.includes(raw.think) ? raw.think : THINK[0],
  room: raw && ROOM.includes(Number(raw.room)) ? Number(raw.room) : ROOM[0],
  context: raw && CONTEXT.includes(Number(raw.context)) ? Number(raw.context) : CONTEXT[0],
  keep: raw && raw.keep !== undefined && KEEP.includes(Number(raw.keep)) ? Number(raw.keep) : KEEP[0],
});
// The multiplier of the call in hand: set for the length of one route (`handleRoute`), 1 for anything called directly.
let ctx = 1;
const bud = (k) => BUDGET[k] * ctx;
const recall = (k) => RECALL[k] * ctx;
const tuneOf = (host) => cleanTune((readJson(host, MODELS_FILE) || {}).tune);
const callOpts = (host, temperature, max) => {
  const t = tuneOf(host);
  return { reasoning: t.think, presetParams: { temperature, max_tokens: max * t.room } };
};
// the `model` field of a request for this kind, or nothing (the engine's default)
const modelField = (host, kind) => {
  const m = modelsOf(host)[kind];
  return m ? { model: m } : {};
};

// JSON as models really send it: wrapped in prose or a code fence, the last brace forgotten, or cut off.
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
  // Some model answers insert one extra quote just before an array or object closes.
  // Accept a repair only if deleting that single quote makes the entire object valid.
  if (b > a) {
    const candidate = t.slice(a, b + 1);
    for (let i = 0; i < candidate.length; i++) {
      if (candidate[i] !== '"' || !/^\s*[\]}]/.test(candidate.slice(i + 1))) continue;
      const repaired = tryParse(candidate.slice(0, i) + candidate.slice(i + 1));
      if (repaired) return repaired;
    }
  }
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

// ---------- prompts ----------
const langName = (l) => (l === "uk" ? "Ukrainian" : "English");
const SYSTEM = (lang) =>
  [
    "You word a small world for a game. The rules and every number are already decided by the game; you only name things and write short texts.",
    "Answer with one JSON object and nothing else: no prose before or after it, no code fence.",
    `Write every name and text value in ${langName(lang)}. Keys stay in English.`,
    "Invent your own names: no real people, nothing taken from published books, games or films.",
    "Be concrete and short. Nobody in the story speaks in game terms: no hit points, no coin counts as numbers of a game; people speak as people do.",
  ].join("\n");
function around(grid, x, y) {
  const n = {};
  for (let dy = -3; dy <= 3; dy++)
    for (let dx = -3; dx <= 3; dx++) {
      const c = grid.rows[y + dy] ? grid.rows[y + dy][x + dx] : null;
      if (c) n[c] = (n[c] || 0) + 1;
    }
  const top = Object.keys(n).sort((a, b) => n[b] - n[a])[0] || ".";
  return TERRAIN[top];
}
const placeOf = (st, id) => st.places.find((p) => p.id === id) || null;
// the world's people, the fighters at the guild and the townsfolk the hero has met
const personOf = (st, id) => st.people.find((p) => p.id === id) || (st.fighters || []).find((p) => p.id === id) || (st.folk || []).find((p) => p.id === id) || null;
// what to call someone in a prompt: a townsman is their trade
// the world's own words (the design notes): `st.terms` overrides an entry of a built-in table. A copy of
// `termOf` in the land plugin (this repository); a fix there is made here by hand.
const termOf = (st, group, key) => {
  const t = st && st.terms && st.terms.en; // the prompts are in English whatever the world's language

  const v = t && t[group] && t[group][key];
  return typeof v === "string" && v ? v : null;
};
const roleOf = (p, st) => (p.role === "townsfolk" && p.folk ? String(p.folk.kind) : (st && termOf(st, "role", p.role)) || p.role);
// the trouble a townsman has, as a fact for the talk, with what the help quest of the quest plugin really pays:
// without the bound a model promised wares and haggling
const TROUBLE_FACT = {
  debt: "You owe a lender in town money you cannot find, and the lender is losing patience. You have no coins or goods to pay a helper with, so never promise any. You mention it if asked about work or yourself.",
  strays: "Your goat got out of the yard and has not come back from the thickets past the wall. If someone brings the goat home you can spare one coin at most: never promise more, goods or other terms. You mention it if asked about work or yourself.",
};
// What a townsman says of their trouble when asked about work or themselves: the catalogue's line, as land
// chose it for them, so that no two neighbours tell the same story. The helper's pay is bounded as before.
const troubleFact = (p, seek = true) => {
  const f = p.folk || {};
  const w = f.premise && text(f.premise.trouble, 240);
  if (w) return `You have a trouble, in your own words: "${w}" ${seek ? "You mention it if asked about work or yourself, in your own way and without telling more than that." : "Speak of it only if the player asks about it, briefly, and do not ask for help with it."} You have little to give a helper: perhaps a coin or two. Never promise more, goods or other terms.`;
  return TROUBLE_FACT[f.trouble] || "";
};
const personName = (words, p) => text((words.people && words.people[p.id] && words.people[p.id].name) || p.name, 60);
const placeName = (words, p) => text((words.places && words.places[p.id] && words.places[p.id].name) || p.name, 50);
// the model's band words name the start province's band; another province's goes by its own (as the page's)
const startBand = (st) => { const pv = st.province || {}; return !(pv.id && pv.world && pv.id !== pv.world.start); };
const bandName = (words, st) => text((startBand(st) && words.band && words.band.name) || st.band.name, 60);
// another adventuring company: a copy of the DM plugin's companyName
const companyName = (words, c) => text((words.companies && words.companies[c.id] && words.companies[c.id].name) || c.name, 60);

// Time and danger are copies from plugins/land/plugin.js (this repository, commit 1c5b66d): clockOf, nightAt
// (RULES.nightStart 21, RULES.nightEnd 5) and dangerAt. test/land-routes.test.ts compares them with land's own.
export function timeOfDay(t) {
  const hour = (6 + Math.floor((Math.max(0, Math.floor(t)) % 1440) / 60)) % 24;
  if (hour >= 21 || hour < 5) return "night";
  if (hour < 7) return "dawn";
  if (hour < 12) return "morning";
  if (hour < 13) return "noon";
  if (hour < 18) return "afternoon";
  return "evening";
}
const inGrid = (grid, x, y) => x >= 0 && y >= 0 && x < grid.w && y < grid.rows.length;
export function dangerAt(st, grid, x, y) {
  const ch = inGrid(grid, x, y) ? grid.rows[y][x] : "w";
  let d = ch === "." ? 0 : ch === "s" || ch === "m" ? 2 : 1;
  let near = 99;
  for (const p of st.places) if (p.kind === "town" || p.kind === "village" || p.kind === "castle" || p.kind === "fortress") near = Math.min(near, Math.max(Math.abs(x - p.x), Math.abs(y - p.y)));
  if (near > 8) d += 1;
  if (near <= 2) d = 0;
  if ((grid.roads || []).some((road) => road.includes(y * grid.w + x))) d -= 1;
  return Math.max(0, Math.min(3, d));
}
// What a person knows of the country around their place: the worst danger within ROAD_REACH cells, on the roads and
// off them. The place itself is always safe (danger 0 within two cells of a settlement), so measuring only there said
// "safe" for everyone. Roads near settlements are mostly safe by land's rules too; off the road is where
// the measure differs. Walls of water and bare rock (land's BLOCKED) do not count.
const ROAD_REACH = 6;
export function roadDanger(st, grid, x, y) {
  const roads = new Set();
  for (const road of grid.roads || []) for (const i of road) roads.add(i);
  let road = -1, wild = -1;
  for (let cy = Math.max(0, y - ROAD_REACH); cy <= Math.min(grid.rows.length - 1, y + ROAD_REACH); cy++)
    for (let cx = Math.max(0, x - ROAD_REACH); cx <= Math.min(grid.w - 1, x + ROAD_REACH); cx++) {
      if ("w^".includes(grid.rows[cy][cx])) continue;
      const d = dangerAt(st, grid, cx, cy);
      if (roads.has(cy * grid.w + cx)) road = Math.max(road, d);
      else wild = Math.max(wild, d);
    }
  const here = dangerAt(st, grid, x, y);
  return { road: road < 0 ? here : road, wild: wild < 0 ? here : wild };
}
const DANGER_WORD = ["relatively safe", "somewhat dangerous", "dangerous", "very dangerous"];
function roadFacts(st, grid, p) {
  const home = placeOf(st, p.place);
  if (!home) return "";
  const { road, wild } = roadDanger(st, grid, home.x, home.y);
  const night = timeOfDay(st.clock.t) === "night" ? " Night makes every way worse." : "";
  const band = st.band.at;
  // The band's true position stands in for sightings until they exist; worded as hearsay, so a person may know it.
  const nearby = band && Math.max(Math.abs(home.x - band[0]), Math.abs(home.y - band[1])) <= 8;
  return `Near this person's place the roads are ${DANGER_WORD[road]}; off the roads it is ${DANGER_WORD[wild]}.${night} ${nearby ? "People say the raider band was seen nearby." : "No one has seen the raider band nearby lately."}`;
}
// Prompt fields: cut at a word boundary with an ellipsis, and end with exactly one stop.
function brief(s, max) {
  const t = text(s, 10000);
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1), space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.!?-]+$/, "") + "…";
}
function field(s, max) {
  const t = brief(s, max);
  return /[.!?…]$/.test(t) ? t : `${t}.`;
}
// Who walks with the hero, read from the state: a new game starts with two companions, but they can leave, die or be
// sent away, and a fixed "archer and mage" made the model write companions an empty party does not have. The hero's gender is not in the state, so prompts ask for an address without it.
const LONE = "a lone traveller with no companions; no companion appears, speaks or acts";
function partyWords(st) {
  const types = ((st && st.party && st.party.mates) || []).map((m) => personOf(st, m.id)).filter((p) => p && p.fighter && MATE_TYPE[p.fighter.type]).map((p) => MATE_TYPE[p.fighter.type]);
  if (!types.length) return LONE;
  return `a traveller with ${types.length === 1 ? "one companion" : `${["two", "three", "four"][types.length - 2] || types.length} companions`}: ${types.map((x) => `a ${x}`).join(", ")}`;
}
const NO_GENDER = "The traveller's gender is unknown: speak to the whole party in the plural, so no word marks a gender.";
const NO_GENDER_TALK = "The player's gender is unknown: use the polite plural and no gendered words for them.";
// The hero's sex, when the player chose one at the start; unknown keeps the plural lines above.
const heroSexOf = (st) => (st && st.party && (st.party.sex === "f" || st.party.sex === "m") ? st.party.sex : "");
export const genderLine = (st) => ({ f: "The traveller who leads is a woman: words about her use feminine forms (in Ukrainian too).", m: "The traveller who leads is a man: words about him use masculine forms (in Ukrainian too)." })[heroSexOf(st)] || NO_GENDER;
export const genderTalk = (st) => ({ f: "The player is a woman: address her with feminine forms where the language marks them (in Ukrainian, feminine past tense and adjectives).", m: "The player is a man: address him with masculine forms where the language marks them (in Ukrainian, masculine past tense and adjectives)." })[heroSexOf(st)] || NO_GENDER_TALK;
const NO_DATES ="Do not name dates, holidays or seasons.";
// Choices the player may click next, written for this moment of the talk (not fixed questions);
// the player can always type their own line instead.
const OPTIONS_ASK = 'Also give "options": two or three things the player might say next, in the player\'s own voice, each at most 8 words, different in tone (one curious, one practical, one bold or teasing).';
// An ordinary talk and a search for work (grew from the quiet visit, C17). A talk is just a talk
// unless the player switched "Any trouble?" on: the person asks for no help and steers to no trouble of theirs (the
// page sends no villages, and the route drops a job). Switched on, they lead to their trouble, and once land allows a
// job (`body.job`) they are told to name it now.
// The reply as roleplay prose: one or two short actions of the speaker in the first person between
// asterisks, the spoken words in quotes. The page already shows a line's `*...*` as an action (src/lib/authorship.ts).
const PROSE_LINE = 'Reply as roleplay prose, at most 70 words: a short action or two of yours in *asterisks*, first person, past tense; your words in quotes; the player is "you" ("ви").';
// The same in a talk with a person (screenshots, "I scrubbed a stubborn stain..." in every reply). The
// action is optional and must be new; the gestures already made in this talk are named so they are not made again.
const TALK_PROSE_LINE = 'Reply as roleplay prose, at most 70 words: your words in quotes; the player is "you" ("ви"). An *action* of yours (first person, past tense) only if it adds something, and a new one.';
const usedLine = (used) => (used.length ? `Gestures you already made in this talk, not to repeat or paraphrase: ${used.map((a) => `"${brief(a, 90)}"`).join("; ")}.` : "");
const selfSex = (p) => (p.sex === "f" ? " You are a woman." : p.sex === "m" ? " You are a man." : " Your sex is unknown: no gendered forms for yourself.");
const PLAIN_LINE = "This is an ordinary talk, the player is not looking for work: do not ask them for help, offer them an errand or steer the talk to a trouble of yours. Talk of what they talk of.";
const PLAIN_OPTIONS = `${OPTIONS_ASK} In this ordinary talk none of them asks for a quest or an errand: stay with the subject.`;
const SEEK_WAIT = "The player is looking for something to do for you. Name no new errand in this reply: if you have a trouble, let a little of it show, as to someone you are still getting to know; if you already asked, stand by what you asked.";
// Lines left in the day (land's patience), as the person shows it. A closed list; no number reaches the model.
const PATIENCE_LINES = {
  low: "You have little time left for this talk: let it show a little.",
  last: 'This is the last thing you have time for: answer in a sentence or two, then take your leave in your own words, and ask nothing. Set "bye": true.',
};
// A talk is not an interview: a reply ends on a statement or an action, and the person asks only
// when they truly need an answer (the errand they ask for). `dropEndQuestion` trims what the model still ends on a question.
// ---------- a gesture once per talk (screenshots) ----------
// A reply opens with its *action*, and the history in the prompt was cut to 120 characters a line, so the model saw little
// but its own gestures and wrote them again, word for word. The history now carries a person's words without the
// actions, the last few actions are named apart, and code drops an action that repeats one of them.
const ACTION = /\*([^*\n]{2,})\*/g;
/** The actions between paired asterisks in a line, in order. */
export function actionsOf(raw) {
  return [...String(raw || "").matchAll(ACTION)].map((m) => m[1].trim()).filter(Boolean);
}
/** A line without its actions: the words and any narration left, spaces tidied. */
export function speechOf(raw) {
  return String(raw || "").replace(ACTION, " ").replace(/\s+/g, " ").trim();
}
/** The last `most` actions the person made in this talk, oldest first. */
export function usedActions(history, most = 3) {
  const out = [];
  for (const h of history || []) if (h && h.who === "them") out.push(...actionsOf(h.text));
  return out.slice(-most);
}
const actionStems = (a) => new Set(wordTokens(a).filter((w) => w.length >= 3).map(wordStem));
/** Two actions are the same gesture when most of the shorter one's words (stems) are in the other. */
export function sameAction(a, b) {
  const x = actionStems(a), y = actionStems(b);
  const small = Math.min(x.size, y.size);
  if (small < 2) return false;
  let both = 0;
  for (const w of x) if (y.has(w)) both += 1;
  return both / small >= 0.6;
}
/** A reply with every action that repeats one of `used` taken out, unless no speech would be left. */
export function dropRepeatedAction(raw, used) {
  const s = String(raw || "");
  if (!used || !used.length) return s;
  let dropped = false;
  const out = s.replace(ACTION, (all, a) => (used.some((u) => sameAction(a, u)) ? ((dropped = true), " ") : all));
  if (!dropped) return s;
  const left = out.replace(/\s+/g, " ").trim();
  return (speechOf(left).match(/[A-Za-zЀ-ӿ]/g) || []).length < 3 ? s : left;
}
const NO_ASK_LINE = "Do not end your reply with a question: end on a statement or an action. Ask only when you truly need their answer.";
const CLOSE_MARKS = '[\\s"»”*_)]';
const CLOSE_PAIRS = [['"', '"'], ["«", "»"], ["“", "”"], ["*", "*"]];
/** A reply that still ends on a question loses that last sentence (up to three), unless nothing of the speech would be
 *  left, so a talk does not read as an interview. Quotes and asterisks left open are closed. */
export function dropEndQuestion(raw) {
  let s = String(raw || "").trim();
  for (let i = 0; i < 3; i++) {
    const m = new RegExp(`^([\\s\\S]*?[.!?…]${CLOSE_MARKS}*?)\\s+([^.!?…]*\\?${CLOSE_MARKS}*)$`).exec(s);
    if (!m) break;
    let head = m[1];
    if ((head.replace(/\*[^*]*\*/g, "").match(/[a-zA-ZЀ-ӿ]/g) || []).length < 3) break; // no speech would be left
    for (const [open, close] of CLOSE_PAIRS) {
      const o = head.split(open).length - 1, c = open === close ? o % 2 : head.split(close).length - 1;
      if (open === close ? c : o > c) head += close;
    }
    s = head;
  }
  return s;
}
// A model sometimes answers an option as an object ({"text": "..."}) instead of a string: take its words, never "[object Object]".
const optionText = (o) => {
  if (typeof o === "string" || typeof o === "number") return String(o);
  if (o && typeof o === "object") {
    for (const k of ["text", "say", "line", "option", "label", "reply", "message"]) if (typeof o[k] === "string") return o[k];
    const first = Object.values(o).find((v) => typeof v === "string");
    if (first) return first;
  }
  return "";
};
export function cleanOptions(raw) {
  const out = [];
  for (const o of Array.isArray(raw) ? raw : []) {
    const s = brief(optionText(o).replace(/^["'\s-]+|["'\s]+$/g, ""), 80);
    if (s && !out.some((x) => x.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length >= 3) break;
  }
  return out;
}
const KIND_WORD = { town: "town with the guild", village: "village", castle: "lord's castle", fortress: "border fort", ruins: "ruins", dungeon: "dungeon entrance", camp: "hidden camp of raiders" };
// a town or village belongs to a people: the prompts name it, so names and descriptions fit
const PEOPLE_WORD = { human: "human", elf: "elven", dwarf: "dwarven", demon: "demon", beastfolk: "beastfolk" };
const kindWord = (p, st) => `${p.race && PEOPLE_WORD[p.race] ? `${PEOPLE_WORD[p.race]} ` : ""}${(st && termOf(st, "place", p.kind)) || KIND_WORD[p.kind] || p.kind}`;
const aKindWord = (p, st) => { const w = kindWord(p, st); return `${/^[aeiou]/i.test(w) ? "an" : "a"} ${w}`; };

export function worldAsk(st, grid, direction) {
  const lines = [];
  lines.push(direction ? `The player's direction for this province: ${text(direction, 300)}` : "No direction from the player: invent a fitting small province.");
  lines.push("Places (id, kind, surroundings):");
  for (const p of st.places) lines.push(`${p.id}, ${kindWord(p, st)}, ${around(grid, p.x, p.y)}`);
  lines.push("People (id, role, sex, where, traits):");
  for (const n of st.people) {
    const home = placeOf(st, n.place);
    lines.push(`${n.id}, ${termOf(st, "role", n.role) || (n.role === "bandit" ? "leader of the raiders" : n.role === "head" ? "village head" : n.role === "guildmaster" ? "guild master" : "lord")}, ${n.sex === "f" ? "woman" : n.sex === "m" ? "man" : "sex not given"}, ${home ? `at ${home.id}` : "on the road"}, ${n.traits.join(", ")}`);
  }
  lines.push(`The band of ${termOf(st, "group", "band") || "raiders"}: id b1, about ${st.band.size} people, led by ${st.band.leader}.`);
  lines.push(`JSON shape:
{"province": {"name": "", "blurb": "one or two sentences"},
 "places": {"<id>": {"name": "two or three words at most", "words": "one or two sentences: what a visitor sees"}},
 "people": {"<id>": {"name": "a full name", "line": "one sentence: how they carry themselves"}},
 "band": {"name": "what the ${termOf(st, "group", "band") || "raiders"} call themselves", "line": "one sentence"}}
Name every place and every person listed above and keep each one's role. A place's name fits its people; a person's name fits the people of the place they live in and their sex (a woman gets a woman's name).`);
  return clip(lines.join("\n"), bud("world"));
}
function cardAsk(st, p, words) {
  const home = placeOf(st, p.place);
  const w = words || {};
  const homeWords = (w.places && home && w.places[home.id] && w.places[home.id].words) || "";
  const name = (w.people && w.people[p.id] && w.people[p.id].name) || p.name;
  const ties = p.ties.map((t) => { const other = personOf(st, t.to); return `${t.kind} of ${other ? personName(w, other) : "?"}`; }).join("; ");
  return clip(
    [
      `World: ${field((w.province && w.province.blurb) || "a small border province", 300)}`,
      `Person: ${name}, ${roleOf(p, st)}${home ? ` at ${(w.places && w.places[home.id] && w.places[home.id].name) || home.name}, ${aKindWord(home, st)}. ${homeWords}` : ""}`,
      `Traits: ${p.traits.join(", ")}.${ties ? ` Ties: ${ties}.` : ""}`,
      `Write this person's card once. JSON shape:
{"look": "one sentence", "manner": "how they speak and act, one sentence", "wants": "what they want right now, one sentence", "secret": "one small secret, one sentence", "speech": "three to six words on their way of speaking"}`,
    ].join("\n"),
    bud("card"),
  );
}
// ---------- a townsman's own trouble ----------
// Land keeps a catalogue of sixty troubles, and the same ones came back in every town. The page asks for a townsman's own
// trouble when a talk with them opens and theirs is still the catalogue's: small, from their own trade and household, in
// their own place, never one they had and never a neighbour's. Land checks it again (`setFolkTrouble`) and keeps the
// catalogue's when this fails. Played with the card's model.
export function troubleAsk(st, p, words) {
  const w = words || {};
  const home = placeOf(st, p.folk.home);
  const at = home ? `${placeName(w, home)}, ${aKindWord(home, st)}` : "their home";
  const homeWords = (home && w.places && w.places[home.id] && w.places[home.id].words) || "";
  const c = (w.people && w.people[p.id] && w.people[p.id].card) || {};
  const had = [...(p.folk.had || []).map((h) => text(h.title, 60)), p.folk.premise ? text(p.folk.premise.title, 60) : ""].filter(Boolean).slice(-20);
  const near = (st.folk || []).filter((x) => x.id !== p.id && x.folk && x.folk.home === p.folk.home && x.folk.premise).map((x) => text(x.folk.premise.title, 60)).slice(0, 12);
  return clip(
    [
      `Person: ${personName(w, p)}, ${text(roleOf(p, st), 30)}, lives in ${at}. ${field(homeWords, 200)}`,
      `Traits: ${(p.traits || []).join(", ")}.${c.look ? ` Look: ${field(c.look, 120)}` : ""}${c.wants ? ` Wants: ${field(c.wants, 120)}` : ""}`,
      `Invent the one small trouble that weighs on this person now. It comes from their own trade, household, kin or neighbours, and it happens in ${home ? placeName(w, home) : "their place"} or right by it: no far places, no ruins, mines, quarries, caves or monsters, nothing grand. A stranger could help with it in an afternoon.`,
      `"title": at most 6 words. "trouble": what is wrong, in the person's own words, first person, one or two sentences; when the language shows the speaker's gender in the past tense, write so that it never shows. "truth": the plain human or natural cause, which the person does not know, one sentence.`,
      had.length ? `Troubles this person already had, never again: ${had.join("; ")}.` : "",
      near.length ? `Troubles of their neighbours, not to be copied: ${near.join("; ")}.` : "",
      `JSON shape: {"title": "", "trouble": "", "truth": ""}`,
    ].filter(Boolean).join("\n"),
    bud("trouble"),
  );
}
export const cleanTrouble = (j) => {
  const title = j ? text(j.title, 60) : "", trouble = j ? sentenceCut(j.trouble, 240) : "", truth = j ? sentenceCut(j.truth, 240) : "";
  return title && trouble && truth ? { title, trouble, truth } : null;
};
// ---------- Fill empty: a draft for the card fields that are still blank ----------
// The pattern of Roleplay's "Fill empty" (Molfar.Vertep-Roleplay 1e6a941a, plugins/profile/plugin.js): one model call,
// the answer filed as a draft, and the card changes only when the player takes it. What differs is the source: not the
// card's text but the world (the design notes, "Filling the card by a model"). The model may fill only the fields
// code does not own, never the secret; a field that names someone the world does not know is dropped; a failed or late
// call changes nothing. The draft waits in `fills.json`; `words.json` is touched only by an accept.
export const FILL_FIELDS = { look: 240, manner: 240, wants: 240, fears: 240, speech: 80, backstory: 600 };
const FILL_HINT = {
  look: "how they look, one sentence",
  manner: "how they act and carry themselves, one sentence",
  wants: "what they want right now, one sentence",
  fears: "what they fear, one sentence",
  speech: "three to six words on their way of speaking",
  backstory: "two or three sentences: where they come from and what shaped them",
};
const hasText = (v) => typeof v === "string" && v.trim() !== "";
// the fields of a stored card that have no words yet
export const emptyFields = (card) => Object.keys(FILL_FIELDS).filter((k) => !hasText(card && card[k]));
// letters of the scripts the game writes in (the plugin sandbox has no Unicode property escapes)
const WORD = /[A-Za-zÀ-ɏЀ-ӿ]+(?:['’-][A-Za-zÀ-ɏЀ-ӿ]+)*/g;
const isUpper = (ch) => ch !== ch.toLowerCase() && ch === ch.toUpperCase();
// Every capitalised word inside a sentence must belong to the world: a name of a person, a place, the province, the
// band or the hero (also in a case ending: the first letters of a name stand for it). A sentence's first word is
// capitalised anyway, so it counts as a stranger only when the text opens two sentences or more with it, it is never
// written in small letters, and it is not a common opener ("Mira taught her. Mira is gone." names Mira).
// A name met once at a sentence's start still slips through; the check is a guard against invented neighbours, not a proof.
const OPENERS = new Set(("the a an he she they it his her their its we you this that these those there here then when while after before " +
  "if but and or so yet one some many most every each no not now once still even only all both as at by for from in into of on " +
  "to with without over under through near far long old young our my your what who whose why how where which never always often " +
  "sometimes nothing someone something everyone everything nobody none another other such since because though although maybe perhaps " +
  "він вона воно вони його її їх їхній їхня це цей ця ці той та ті там тут тоді коли поки після до від але і й а або чи бо як що хто " +
  "де чому ще вже лише тільки навіть усі всі кожен кожна жоден ніхто ніщо хтось щось завжди ніколи часто іноді колись досі у в з із " +
  "на по за над під при про для без через мій моя мої твій наш ваш свій своя свої одна один одне багато мало дуже також тому проте втім адже").split(" "));
export function strangersIn(s, known) {
  const body = String(s || "");
  // a Ukrainian name changes its vowel in the cases (the live run: "Двір" lost "Сірого Двору"): i, o and e are one letter here
  const fold = (x) => x.replace(/[\u0456\u0457\u0435\u0454]/g, "\u043E");
  const stems = [...known].map((k) => fold(k.slice(0, Math.max(3, k.length - 2))));
  const isKnown = (low) => known.has(low) || stems.some((k) => fold(low).startsWith(k));
  const out = [];
  const starts = new Map(); // a sentence's first word: how many sentences open with it
  const small = new Set(); // words written in small letters somewhere in the text
  let m;
  WORD.lastIndex = 0;
  while ((m = WORD.exec(body))) {
    const w = m[0];
    if (w.length < 2) continue;
    if (!isUpper(w[0])) {
      small.add(w.toLowerCase());
      continue;
    }
    if (w === w.toUpperCase()) continue;
    const low = w.toLowerCase().replace(/['’]s$/, "");
    const before = body.slice(0, m.index).replace(/\s+$/, "");
    if (!before || /[.!?…:;—–"«“(]$/.test(before)) {
      starts.set(w, (starts.get(w) || 0) + 1);
      continue;
    }
    if (isKnown(low)) continue;
    out.push(w);
  }
  for (const [w, n] of starts) {
    const low = w.toLowerCase().replace(/['’]s$/, "");
    if (n >= 2 && !OPENERS.has(low) && !small.has(low) && !isKnown(low) && !out.includes(w)) out.push(w);
  }
  return out;
}
// the words of every name the world has given: people, places, the province, the band and the hero
export function knownNames(st, words) {
  const names = [];
  const w = words || {};
  for (const n of [...(st.people || []), ...(st.fighters || []), ...(st.folk || [])]) names.push(personName(w, n), n.name);
  for (const p of st.places || []) names.push(placeName(w, p), p.name);
  if (w.province && w.province.name) names.push(w.province.name);
  if (st.province && st.province.name) names.push(st.province.name);
  if (st.band) names.push(bandName(w, st));
  if (st.party && st.party.name) names.push(st.party.name);
  const set = new Set();
  for (const n of names) for (const t of String(n || "").match(WORD) || []) if (t.length > 1) set.add(t.toLowerCase());
  return set;
}
// the draft: only the fields asked for, cut to size, none that names a stranger or is empty
export function cleanFill(j, want, st, words) {
  if (!j || typeof j !== "object") return null;
  const known = knownNames(st, words);
  const fields = {};
  for (const k of want) {
    const v = text(j[k], FILL_FIELDS[k]);
    if (v && !strangersIn(v, known).length) fields[k] = v;
  }
  return Object.keys(fields).length ? fields : null;
}
// A companion's `party.mates` row, when this person walks with the hero.
const mateRowOf = (st, p) => ((st.party && st.party.mates) || []).find((m) => m.id === p.id && MATE_ID.test(String(m.who))) || null;
// The card a person of the world or a companion has: a companion's own (`words.party`), its blanks from the card they had
// before they were hired.
function cardOf(st, words, p) {
  const own = (words.people && words.people[p.id] && words.people[p.id].card) || {};
  const m = mateRowOf(st, p);
  const with_ = m && words.party && words.party[m.who] && words.party[m.who].card;
  if (!with_) return own;
  return { ...own, ...Object.fromEntries(Object.entries(with_).filter(([, x]) => hasText(x))) };
}
// Writes a card where it is read from: a companion is one person in the party's talk and in a talk of their own.
function putCard(st, words, p, card) {
  const m = mateRowOf(st, p);
  if (m) {
    words.party = words.party && typeof words.party === "object" ? words.party : {};
    words.party[m.who] = { name: p.name, type: p.fighter && p.fighter.type, ...(words.party[m.who] || {}), card };
  }
  words.people = words.people && typeof words.people === "object" ? words.people : {};
  words.people[p.id] = { ...(words.people[p.id] || {}), card };
}
function fillAsk(st, p, words, want, lore) {
  const tail = `Write only these fields of their card, each in the person's own world and no more than asked. The secret is never written here. JSON shape:\n{${want.map((k) => `"${k}": "${FILL_HINT[k]}"`).join(", ")}}`;
  return clip(personHead(st, p, words, lore), Math.max(200, bud("fill") - tail.length - 1)) + "\n" + tail;
}
// Who a person is, for the calls that write or read their card (Fill empty and the temperament words).
function personHead(st, p, words, lore) {
  const home = placeOf(st, p.place);
  const w = words || {};
  const card = cardOf(st, w, p);
  const mate = mateRowOf(st, p);
  const homeWords = (w.places && home && w.places[home.id] && w.places[home.id].words) || "";
  const ties = (p.ties || []).map((t) => { const other = personOf(st, t.to); return `${t.kind} of ${other ? personName(w, other) : "?"}`; }).join("; ");
  const written = ["look", "manner", "wants", "speech", "fears", "backstory"].filter((k) => hasText(card[k])).map((k) => `${k}: ${field(card[k], 140)}`);
  const bond = p.bond && typeof p.bond === "object" ? (Number(p.bond.trust) + Number(p.bond.respect) + Number(p.bond.affection)) / 3 : 0;
  // who the model may name: the people and the places it was given, no one else
  const allowed = [...(st.people || []), ...(st.folk || [])].filter((n) => n.id !== p.id && (n.place === p.place || (p.ties || []).some((t) => t.to === n.id))).slice(0, 8).map((n) => personName(w, n));
  const places = (st.places || []).slice(0, 8).map((x) => placeName(w, x));
  return [
    `World: ${field((w.province && w.province.blurb) || "a small border province", 240)}`,
    `Person: ${personName(w, p)}, ${mate ? `${MATE_TYPE[p.fighter && p.fighter.type] || "fighter"} who travels with the hero's small party as a companion` : roleOf(p, st)}${home ? ` at ${placeName(w, home)}, ${aKindWord(home, st)}. ${field(homeWords, 160)}` : ""}${p.sex === "f" ? " A woman." : p.sex === "m" ? " A man." : " Their sex is not given: use no gendered words."}`,
    `Traits: ${(p.traits || []).join(", ")}.${ties ? ` Ties: ${ties}.` : ""}`,
    written.length ? `Already written, keep to it:\n${written.join("\n")}` : "",
    lore && lore.length ? `Known of them:\n${lore.map((l) => brief(l, 160)).join("\n")}` : "",
    `Their standing toward the hero: ${stanceWord(bond)}.`,
    `Names you may use: ${[...new Set([...allowed, ...places])].join(", ") || "none"}. Name nobody else: write "a cousin in the south", not a name.`,
  ].filter(Boolean).join("\n");
}
// ---------- the soul's temperament words (the design notes, "Filling the card by a model") ----------
// A soul's traits and spectra are rolled by code from the role and the card traits. Once a companion has a story, the model
// may read it and pick one word a line from these closed lists; the answer is each word's place in its list (0 to 4), and
// land turns the places into numbers, within its own bounds (`shapeSoul`). The keys are land's `SOUL_TRAITS` and `SPECTRA`.
export const TEMPER_WORDS = {
  dominance: ["submissive", "yielding", "balanced", "assertive", "domineering"],
  confidence: ["timid", "unsure", "steady", "self-assured", "cocksure"],
  shyness: ["bold", "open", "ordinary", "shy", "painfully shy"],
  patience: ["hot-tempered", "restless", "even", "patient", "unshakeable"],
  curiosity: ["incurious", "settled", "interested", "curious", "prying"],
  introvert_extrovert: ["loner", "quiet", "middling", "sociable", "never alone"],
  cautious_reckless: ["wary", "careful", "measured", "daring", "reckless"],
  reserved_emotional: ["stone-faced", "reserved", "composed", "warm-blooded", "stormy"],
  lawful_rebellious: ["obedient", "law-abiding", "practical", "wilful", "rebellious"],
  suspicious_trusting: ["distrustful", "suspicious", "watchful", "trusting", "gullible"],
  pessimist_optimist: ["bleak", "gloomy", "sober", "hopeful", "sunny"],
};
const TEMPER_MIN = 6; // fewer lines than this read is no reading
export function soulAsk(st, p, words, lore) {
  const tail = `Read what is written of this person and pick the one word a line that fits them best. Copy the words exactly as they stand here, in English. Take the middle word of a line when the text says nothing of it, and an outer one only when the text shows it strongly. Answer with one JSON object, every key once:\n{${Object.entries(TEMPER_WORDS).map(([k, l]) => `"${k}": "${l.join(" | ")}"`).join(",\n")}}`;
  return clip(personHead(st, p, words, lore), Math.max(200, bud("soul") - tail.length - 1)) + "\n" + tail;
}
/** The picked words as places in their lists, or null when too few of them are from the lists. */
export function cleanTemper(j) {
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const out = {};
  for (const [k, list] of Object.entries(TEMPER_WORDS)) {
    const i = typeof j[k] === "string" ? list.indexOf(j[k].trim().toLowerCase()) : -1;
    if (i >= 0) out[k] = i;
  }
  return Object.keys(out).length >= TEMPER_MIN ? out : null;
}
// the stored card with accepted fields written into it; a card written by the model keeps what a player took
const keepWritten = (old, fresh) => {
  const out = { ...fresh };
  for (const k of Object.keys(FILL_FIELDS)) if (hasText(old && old[k])) out[k] = old[k];
  return out;
};
// ---------- the world book in a talk (the design notes) ----------
// What the person talked to knows of the world lately: the newest line of their own record, their home's, and of
// records the player's line names, from the dm plugin's `book.json`. A line counts only when its fact has reached the
// person's home (land's `reach`), or is their own deed, or happened at their home; a fact old enough to have left the
// state is known by now. A person with no home knows only their own deeds.
export const LORE_MAX = 400;
// Copied from plugins/dm/plugin.js `bookLines` (added in the same change as this copy).
function bookLines(book, ids, said, max, heard) {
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
export function loreFor(st, book, p, said) {
  const home = p.place || null;
  const facts = new Map(((st.dm && st.dm.facts) || []).map((f) => [f.id, f]));
  const now = st.clock.t;
  const heard = (l) => {
    const f = facts.get(l.d);
    if (!f) return !!home;
    if (f.who === p.id || (home && f.where === home)) return true;
    const r = home && f.reach && f.reach[home];
    return !!(r && r.t <= now && !r.g);
  };
  return bookLines(book, home ? [p.id, home] : [p.id], home ? said : "", LORE_MAX, heard);
}
// ---------- memory: what a speaker remembers (the design notes) ----------
// The memory plugin keeps `memory.json` (deeds, chapters, notes) and `vectors.json`; this is the recall. The reader
// decides the pool, code decides who knows what, the scorer orders it and a fixed character budget cuts it.
// The scorer is a copy of Litopys's recall (Molfar.Vertep-Roleplay 1f91f1fc, plugins/litopys/plugin.js: WORD_STOP_M3B,
// WORD_SUFFIX_M3B, wordStemM3b, scanMatcherM3b, lexicalScorer, factRecency, cosine, semanticBonuses), changed for this
// sandbox (no Unicode property escapes: letters are Latin and Cyrillic ranges) and for a world: names are the world's
// own names, recency counts world days, and a reader who is the note's subject or in the deed gets a bonus.
export const RECALL = { talk: 600, party: 600, banter: 300, encounter: 300 };
const NAME_WEIGHT = 1.6;
const PHRASE_SHARE = 0.5;
const SEM_WEIGHT = 12;
const SEM_Z_CAP = 2;
const SEM_MIN_POOL = 4;
const DIRECT_BONUS = 8;
const PIN_BONUS = 30; // a pinned note (the player's, or one the chronicle marked as never to be lost) comes first
const RECENCY_DAYS = 10;
const WEIGHT_BONUS = { key: 6, important: 3 };
const DEED_CELL_MINUTES = 180; // land's RULES.dm.cellMinutes: news travels a cell in three hours
const WORD_STOP = new Set(
  (
    "the and for are but not you all any can had her was his that this with have " +
    "from they them then than there here what when where which while who whom will your into upon over under " +
    "again once only very just also been being because both each more most other some such too own same about " +
    "after before between during through above below off out up down further she him hers its our ours " +
    "their theirs myself yourself himself herself itself ourselves themselves " +
    "\u0456 \u0439 \u0442\u0430 \u0430 \u0430\u043B\u0435 \u0430\u0431\u043E \u0449\u043E \u0446\u0435 \u044F\u043A \u0442\u0430\u043A \u043D\u0435 \u043D\u0456 \u0436 \u0436\u0435 \u0431\u0438 \u0431 \u0431\u043E \u0432 \u0443 \u043D\u0430 \u0434\u043E \u0437 \u0456\u0437 \u0437\u0456 \u0437\u0430 \u0432\u0456\u0434 \u0434\u043B\u044F \u043F\u043E \u043F\u0440\u043E \u043F\u0440\u0438 \u043F\u0456\u0434 \u043D\u0430\u0434 \u043C\u0456\u0436 \u0447\u0435\u0440\u0435\u0437 \u0449\u043E\u0431 " +
    "\u043A\u043E\u043B\u0438 \u0434\u0435 \u0442\u0430\u043C \u0442\u0443\u0442 \u0432\u0436\u0435 \u0449\u0435 \u0442\u0435\u0436 \u0442\u0430\u043A\u043E\u0436 \u043B\u0438\u0448\u0435 \u0442\u0456\u043B\u044C\u043A\u0438 \u0434\u0443\u0436\u0435 \u0439\u043E\u0433\u043E \u0457\u0457 \u0457\u0445 \u0457\u0439 \u0439\u043E\u043C\u0443 \u0432\u0456\u043D \u0432\u043E\u043D\u0430 \u0432\u043E\u043D\u043E \u0432\u043E\u043D\u0438 \u043C\u0438 \u0432\u0438 \u044F \u0442\u0438 \u043C\u0435\u043D\u0435 \u0442\u0435\u0431\u0435 \u0441\u0435\u0431\u0435 " +
    "\u043C\u0456\u0439 \u043C\u043E\u044F \u043C\u043E\u0454 \u043C\u043E\u0457 \u0442\u0432\u0456\u0439 \u0442\u0432\u043E\u044F \u0441\u0432\u0456\u0439 \u0441\u0432\u043E\u044F \u0446\u0435\u0439 \u0446\u044F \u0446\u0456 \u0442\u043E\u0439 \u0442\u0435 \u0431\u0443\u0432 \u0431\u0443\u043B\u0430 \u0431\u0443\u043B\u043E \u0431\u0443\u043B\u0438 \u0454 \u0431\u0443\u0434\u0435 \u0431\u0443\u0442\u0438 \u043C\u043E\u0436\u0435 \u0442\u0440\u0435\u0431\u0430 " +
    "\u0438 \u0432\u043E \u0447\u0442\u043E \u043E\u043D \u043E\u043D\u0430 \u043E\u043D\u043E \u043E\u043D\u0438 \u0441 \u0441\u043E \u043A\u0430\u043A \u0442\u043E \u0432\u0441\u0435 \u0442\u0430\u043A \u0435\u0433\u043E \u0435\u0435 \u043D\u043E \u0434\u0430 \u043A \u0432\u044B \u0431\u044B \u0442\u043E\u043B\u044C\u043A\u043E \u043C\u043D\u0435 \u0432\u043E\u0442 \u043E\u0442 \u043C\u0435\u043D\u044F \u0435\u0449\u0435 \u043D\u0435\u0442 \u043E \u0438\u0437 \u0435\u043C\u0443 \u043A\u043E\u0433\u0434\u0430 \u0434\u0430\u0436\u0435 " +
    "\u043D\u0443 \u043B\u0438 \u0435\u0441\u043B\u0438 \u0443\u0436\u0435 \u0438\u043B\u0438 \u043D\u0438 \u0431\u044B\u0442\u044C \u0431\u044B\u043B \u043D\u0435\u0433\u043E \u0432\u0430\u0441 \u0432\u0435\u0434\u044C \u043F\u043E\u0442\u043E\u043C \u0441\u0435\u0431\u044F \u043D\u0438\u0447\u0435\u0433\u043E \u0435\u0439 \u0442\u0443\u0442 \u0433\u0434\u0435 \u0435\u0441\u0442\u044C \u043D\u0430\u0434\u043E \u043D\u0435\u0439 \u043C\u044B \u0442\u0435\u0431\u044F \u0447\u0435\u043C \u0441\u0430\u043C \u0431\u0435\u0437 " +
    "\u0447\u0435\u0433\u043E \u0440\u0430\u0437 \u0442\u043E\u0436\u0435 \u043F\u043E\u0434 \u043A\u0442\u043E \u044D\u0442\u043E\u0442 \u0442\u043E\u0433\u043E \u043F\u043E\u0442\u043E\u043C\u0443 \u044D\u0442\u043E\u0433\u043E \u043A\u0430\u043A\u043E\u0439 \u0437\u0434\u0435\u0441\u044C \u044D\u0442\u043E\u043C \u043C\u043E\u0439 \u0442\u0435\u043C \u0447\u0442\u043E\u0431\u044B \u0441\u0435\u0439\u0447\u0430\u0441"
  ).split(" "),
);
const WORD_SUFFIX = /(\u0430\u043C\u0438|\u044F\u043C\u0438|\u043E\u0432\u0456|\u0435\u0432\u0456|\u043E\u0433\u043E|\u043E\u043C\u0443|\u0438\u043C\u0438|\u0435\u043C\u0443|\u0456\u0439|\u043E\u0457|\u043E\u044E|\u0435\u044E|\u044F\u0445|\u0430\u0445|\u0456\u0432|\u044F\u043C|\u0430\u043C|\u043E\u043C|\u0435\u043C|\u0438\u043C|\u0438\u0445|\u0438\u0439|\u044B\u0439|\u0430\u044F|\u044F\u044F|\u043E\u0435|\u0435\u0435|\u0443\u044E|\u044E\u044E|\u043E\u0432|\u0435\u0432|\u0435\u0439|\u044B|\u0438|\u0456|\u0430|\u044F|\u0443|\u044E|\u043E|\u0435|\u044C|\u0439)$/;
const WORD_APOS = /['\u2019\u02BC\u2018`\u00B4\u02B9\u2032]/g;
const normWord = (s) => String(s).replace(/\u0301/g, "").toLowerCase().replace(WORD_APOS, "'").replace(/\u0451/g, "\u0435");
export function wordTokens(s) {
  return normWord(s)
    .split(/[^a-z0-9\u00df-\u024f\u0400-\u04ff']+/)
    .map((t) => t.replace(/^'+|'+$/g, ""))
    .filter((t) => t && !WORD_STOP.has(t));
}
function wordStem(t) {
  if (t.length <= 3) return t;
  const r = t.replace(WORD_SUFFIX, "");
  return r.length >= 3 ? r : t;
}
function scanMatcher(scanWords) {
  const exact = new Set(scanWords);
  const stems = new Set();
  const prefixes = new Set();
  for (const w of exact) {
    if (w.length <= 3) continue;
    const y = wordStem(w);
    stems.add(y);
    for (const cut of [1, 2]) if (y.length - cut >= 4) prefixes.add(y.slice(0, y.length - cut));
  }
  return (word) => {
    if (word.length <= 3) return exact.has(word);
    const x = wordStem(word);
    if (stems.has(x) || prefixes.has(x)) return true;
    for (const cut of [1, 2]) if (x.length - cut >= 4 && stems.has(x.slice(0, x.length - cut))) return true;
    return false;
  };
}
export function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return null;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na === 0 || nb === 0 ? null : dot / Math.sqrt(na * nb);
}
// Litopys's lexicalScorer with the world's names: a pool's word scores 10 * ln(1 + N / df); a name 1.6 times more;
// two words in a row that the scan has in a row add half their weights again.
function lexical(list, scanText, nameStems) {
  const df = new Map();
  const toks = new Map();
  for (const it of list) {
    const all = wordTokens(it.text);
    toks.set(it, all);
    for (const w of new Set(all.map(wordStem))) df.set(w, (df.get(w) || 0) + 1);
  }
  const n = Math.max(1, list.length);
  const scan = wordTokens(scanText || "");
  const inScan = scanMatcher(scan);
  const pairs = new Set();
  for (let i = 0; i + 1 < scan.length; i++) pairs.add(wordStem(scan[i]) + " " + wordStem(scan[i + 1]));
  return (it) => {
    if (!scan.length) return 0;
    const all = toks.get(it);
    const weight = (k) => {
      const stem = wordStem(k);
      const w = 10 * Math.log(1 + n / (df.get(stem) || 1));
      return nameStems.has(stem) ? w * NAME_WEIGHT : w;
    };
    let score = 0;
    for (const k of new Set(all)) if (inScan(k)) score += weight(k);
    const seen = new Set();
    for (let i = 0; i + 1 < all.length; i++) {
      const pair = wordStem(all[i]) + " " + wordStem(all[i + 1]);
      if (seen.has(pair) || !pairs.has(pair)) continue;
      seen.add(pair);
      score += PHRASE_SHARE * (weight(all[i]) + weight(all[i + 1]));
    }
    return score;
  };
}
// Litopys's semanticBonuses: cosines are compared inside the pool, not against a fixed line.
function semantic(list, qvec) {
  const out = new Map();
  if (!Array.isArray(qvec) || !qvec.length) return out;
  const cos = [];
  for (const it of list) {
    const c = it.vec ? cosine(it.vec, qvec) : null;
    if (c !== null) cos.push([it, c]);
  }
  if (cos.length < SEM_MIN_POOL) return out;
  const mean = cos.reduce((t, [, c]) => t + c, 0) / cos.length;
  const sd = Math.sqrt(cos.reduce((t, [, c]) => t + (c - mean) * (c - mean), 0) / cos.length);
  if (!(sd > 1e-6)) return out;
  for (const [it, c] of cos) {
    const z = (c - mean) / sd;
    if (z > 0) out.set(it, SEM_WEIGHT * Math.min(SEM_Z_CAP, z));
  }
  return out;
}
const fnv1a = (s) => {
  let h = 0x811c9dc5;
  const t = String(s);
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
};
// A stored vector, when it is still of the text it was made from and of the model the scan was embedded with.
function vectorOf(vecs, id, t, model) {
  const e = vecs && vecs.v && vecs.v[id];
  if (!e || e.h !== fnv1a(t) || !Array.isArray(e.v)) return null;
  if (model && vecs.model && vecs.model !== model) return null;
  return e.v;
}
function worldNameStems(st, words) {
  const out = new Set();
  const add = (n) => {
    for (const w of wordTokens(n)) if (w.length >= 3) out.add(wordStem(w));
  };
  for (const p of st.people || []) add(personName(words, p));
  for (const p of st.places || []) if (p.name) add(placeName(words, p));
  if (st.band) add(bandName(words, st));
  return out;
}
const DEED_LOUD_SETTLED = ["town", "village", "castle", "fortress"];
// Has a deed reached a home? It happened there or was the person's own; a loud one travels as news does.
function deedHeard(st, d, home, now) {
  if (!home) return false;
  if (d.place === home) return true;
  if (!d.loud || !d.place) return false;
  const a = placeOf(st, d.place);
  const b = placeOf(st, home);
  if (!a || !b || !DEED_LOUD_SETTLED.includes(b.kind)) return false;
  const cells = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  return d.t + cells * DEED_CELL_MINUTES <= now;
}
const noteText = (x) => (x.label ? `${x.label}. ${x.text}` : x.text);
/**
 * What a reader remembers: lines `day N: text` (a week's story `week N: label. its opening, cut at a word`), oldest
 * first, within `max` characters.
 * reader: { kind: "person", p } | { kind: "mate", p, since } | { kind: "party" } | { kind: "band" }. A companion (`mate`)
 * remembers the road since they joined (`since`, land's `party.mates[].since`): what the leader and the party know, the
 * weeks of the chronicle and the deeds not yet in one, besides what is their own. `mem` is memory.json, `book` book.json, `vecs`
 * vectors.json and `q` the scan's vector with the model that made it ({ vec, model }), all optional.
 */
export function memoryFor(st, words, mem, book, vecs, reader, scan, max, q) {
  const w = words || {};
  const now = (st.clock && st.clock.t) || 0;
  const m = mem && mem.v === 1 ? mem : { deeds: [], chapters: [], notes: [] };
  const pool = [];
  const put = (id, t, body, weight, direct, vecText, when, pinned) => {
    if (!body) return;
    pool.push({ id, t, text: body, weight, direct, when, pinned: !!pinned, vec: vecText ? vectorOf(vecs, id, vecText, q && q.model) : null });
  };
  const notes = (m.notes || []).filter((n) => !n.gone && Array.isArray(n.knownBy));
  if (reader.kind === "person") {
    const p = reader.p;
    const home = p.place || null;
    for (const n of notes) if (n.knownBy.includes("all") || n.knownBy.includes(p.id)) put(n.id, n.t, n.text, n.weight, n.about === p.id, noteText(n), "", n.pinned);
    for (const d of m.deeds || []) {
      const own = Array.isArray(d.who) && d.who.includes(p.id);
      if (own || deedHeard(st, d, home, now)) put(d.id, d.t, d.text, d.loud ? "important" : "everyday", own, "");
    }
    // the world book: what reached them (voice's loreFor), each line once
    for (const line of loreFor(st, book, p, "")) put(`b${pool.length}`, now, line, "everyday", false, "");
  } else if (reader.kind === "mate") {
    // a companion travelled with the party: what it knows since they joined, and whatever is their own at any time
    const p = reader.p;
    const since = Number(reader.since) || 0;
    const chD = Number(m.chD) || 0;
    for (const n of notes) {
      const own = n.knownBy.includes(p.id) || n.about === p.id;
      if (own || (n.t >= since && n.knownBy.some((k) => k === "me" || k === "party" || k === "all"))) put(n.id, n.t, n.text, n.weight, n.about === p.id, noteText(n), "", n.pinned);
    }
    for (const c of m.chapters || []) if (c.to >= since) put(c.id, c.to, noteText(c), "everyday", false, noteText(c), c.week ? `week ${c.week}` : "");
    // the deeds of the week not told yet (a chapter tells the older ones)
    for (const d of m.deeds || []) if (d.t >= since && (Number(String(d.id).slice(1)) || 0) > chD) put(d.id, d.t, d.text, d.loud ? "important" : "everyday", Array.isArray(d.who) && d.who.includes(p.id), "");
  } else if (reader.kind === "party") {
    for (const n of notes) if (n.knownBy.some((k) => k === "me" || k === "party" || k === "all")) put(n.id, n.t, n.text, n.weight, n.about === "party" || n.about === "me", noteText(n), "", n.pinned);
    for (const c of m.chapters || []) put(c.id, c.to, noteText(c), "everyday", false, noteText(c), c.week ? `week ${c.week}` : "");
  } else if (reader.kind === "band") {
    const ids = [st.band && st.band.leader, st.band && st.band.id].filter(Boolean);
    for (const n of notes) if (ids.includes(n.about)) put(n.id, n.t, n.text, n.weight, true, noteText(n));
    for (const d of m.deeds || []) if (Array.isArray(d.who) && d.who.some((x) => ids.includes(x))) put(d.id, d.t, d.text, d.loud ? "important" : "everyday", true, "");
  }
  if (!pool.length) return [];
  const lex = lexical(pool, scan, worldNameStems(st, w));
  const sem = semantic(pool, q && q.vec);
  const scored = pool.map((it) => {
    const age = Math.max(0, now - it.t) / 1440;
    const recency = 0.5 + 0.5 * Math.exp(-age / RECENCY_DAYS);
    const score = (WEIGHT_BONUS[it.weight] || 0) + lex(it) + (sem.get(it) || 0);
    return { it, score: score * recency + (it.direct ? DIRECT_BONUS : 0) + (it.pinned ? PIN_BONUS : 0) + recency };
  });
  scored.sort((a, b) => b.score - a.score || b.it.t - a.it.t);
  const out = [];
  let used = 0;
  for (const { it } of scored) {
    const line = it.id.startsWith("b") ? text(it.text, 220) : it.when ? `${it.when}: ${brief(it.text, 300)}` : `day ${Math.floor(it.t / 1440) + 1}: ${brief(it.text, 220)}`;
    if (used + line.length + 1 > max) continue;
    out.push({ t: it.t, line });
    used += line.length + 1;
  }
  return out.sort((a, b) => a.t - b.t).map((x) => x.line);
}
/** Who recalls in a talk with `p`: a companion of the party remembers the road since they joined; anyone else is a person. */
export function readerOf(st, p) {
  const mate = ((st.party && st.party.mates) || []).find((m) => m.id === p.id);
  return mate ? { kind: "mate", p, since: Number(mate.since) || 0 } : { kind: "person", p };
}
/** Are there vectors to compare a scan with? (A talk embeds its scan only then.) */
export function hasVectors(vecs) {
  return !!(vecs && vecs.v && Object.keys(vecs.v).length >= SEM_MIN_POOL);
}
// ---------- what a person keeps of earlier talks ----------
// `talks/<person>.json` holds the lines of the talk that is open; `talks/recaps.json` holds, per person, that talk's id,
// a line or two about each of the last ones, and `known`: one short note on the player that the model rewrites, so a
// long game is remembered in a fixed size. A recap with `kept` is already in that note. Long-term memory is the memory plugin's, filed when a week closes; this
// covers the time until then.
const RECAPS = 3; // kept per person
const KNOWN_MAX = 300;
const RECAP_ROOM = 1300; // of the talk prompt, the story, its arcs, the note and the recaps together
const ARC_ROOM = 360; // of it, the arcs (older weeks), newest kept
const STORY_MAX = 400; // the person's story with the party, as the memory plugin keeps it
// The person's story with the party, retold by the memory plugin when a week closes (`memory.json` people).
export const storyOf = (mem, id) => (mem && mem.people && typeof mem.people === "object" && mem.people[id] ? text(mem.people[id].story, STORY_MAX) : "");
// The closed parts of that story (arcs), oldest first: weeks, a label, the facts kept and how the person felt then.
export function arcsOf(mem, id) {
  const r = mem && mem.people && typeof mem.people === "object" ? mem.people[id] : null;
  return (r && Array.isArray(r.arcs) ? r.arcs : []).filter((a) => a && Array.isArray(a.facts) && a.facts.length).map((a) => ({ from: Number(a.from) || 0, to: Number(a.to) || 0, label: text(a.label, 40), facts: a.facts.slice(0, 4).map((x) => text(x, 120)), feel: text(a.feel, 120) }));
}
const arcLine = (a) => `weeks ${a.from}-${a.to}${a.label ? `, ${a.label}` : ""}: ${a.facts.join("; ")}${a.feel ? `. You felt: ${a.feel}` : ""}`;
// The person's note on the player lives in their record in `memory.json`; an older save still has it in
// `talks/recaps.json`, read until the next talk closes and moves it.
export const knownOf = (mem, rec, id) => {
  const r = mem && mem.people && typeof mem.people === "object" ? mem.people[id] : null;
  return r && typeof r.known === "string" ? text(r.known, KNOWN_MAX) : rec.known;
};
// Voice writes one field of the memory plugin's file: a person's `known`. The file is read fresh and every other part
// is kept, so the memory plugin's own passes (read, change, write within one call) lose nothing.
export function writeKnown(host, id, pid, note) {
  const file = `saves/${id}/memory.json`;
  const raw = readJson(host, file);
  const m = raw && raw.v === 1 && Array.isArray(raw.deeds) ? raw : { v: 1, n: 0, logT: -1, logK: 0, chD: 0, saidI: 0, deeds: [], chapters: [], notes: [], people: {} };
  if (!m.people || typeof m.people !== "object" || Array.isArray(m.people)) m.people = {};
  m.people[pid] = { story: "", ...(m.people[pid] || {}), known: text(note, KNOWN_MAX) };
  writeJson(host, file, m);
}
const readRecaps = (all, id) => {
  const r = all && typeof all === "object" && all[id] ? all[id] : {};
  return { open: text(r.open, 40), known: text(r.known, KNOWN_MAX), past: (Array.isArray(r.past) ? r.past : []).filter((x) => x && typeof x.text === "string").slice(-RECAPS) };
};
const saidBy = (lines, who) => [...lines].reverse().find((h) => h.who === who);
// without a model: the last thing each side said
export function plainRecap(lines, lang) {
  const me = saidBy(lines, "me"), them = saidBy(lines, "them");
  if (!me) return "";
  if (lang === "uk") {
    return `слова гравця: «${brief(me.text, 80)}»${them ? `; твоя відповідь: «${brief(them.text, 100)}»` : ""}`;
  }
  return `the player said "${brief(me.text, 80)}"${them ? `, you answered "${brief(them.text, 100)}"` : ""}`;
}
const addRecap = (past, t, line, talk) => (line ? past.concat([{ t, text: brief(line, 220), talk }]).slice(-RECAPS) : past);
function pastFact(past, known, room, story = "", arcs = []) {
  const tale = story && story.length + 60 <= room ? `Your story with the player so far (earlier weeks): ${story}` : "";
  // the arcs before it, newest kept while they fit their share
  const old = [];
  for (const a of [...arcs].reverse()) {
    const line = arcLine(a);
    if (old.join("\n").length + line.length + 1 > Math.min(ARC_ROOM * ctx, room - tale.length - 60)) break;
    old.unshift(line);
  }
  const before = old.length ? `Before that, with the player (oldest first):\n${old.join("\n")}` : "";
  const note = known && tale.length + before.length + known.length + 40 <= room ? `What you know of this player: ${known}` : "";
  const out = [];
  let used = tale.length + before.length + note.length;
  for (const x of [...past].reverse()) {
    const line = `day ${Math.floor(x.t / 1440) + 1}: ${x.text}`;
    if (used + line.length + 1 > room) break;
    out.unshift(line);
    used += line.length + 1;
  }
  return [before, tale, note, out.length ? `Earlier talks with this player, oldest first:\n${out.join("\n")}` : ""].filter(Boolean).join("\n");
}
function recapAsk(name, lines, known, waiting) {
  const talk = lines.map((h) => `${h.who === "me" ? "PLAYER" : "YOU"}: ${brief(h.text, 120)}`);
  // over the budget the oldest line goes, and a line that may hold a promise last
  while (talk.length > 2 && talk.join("\n").length > bud("recap") - 1800) {
    const i = talk.findIndex((x) => !(x.startsWith("PLAYER") && PROMISING.test(x)));
    talk.splice(Math.max(0, i), 1);
  }
  return [
    `You are ${name}. Keep your own memory of the player. "recap": this talk in at most two short sentences: what was asked, promised or learned. "known": everything you know of the player, at most 50 words: your note so far, updated; keep names, promises, debts and what they did; drop small talk. Say who said what. Add nothing that was not said.`,
    `Your note so far: ${known || "-"}`,
    waiting.length ? `Earlier talks not yet in the note:\n${waiting.map((x) => x.text).join("\n")}` : "",
    `This talk:\n${talk.join("\n")}`,
    `"promise": only if the PLAYER plainly promised you one of these, else null: {"k": "back" (to return to you), "pay" (a sum of coins they named) or "bring" (one of: ${VOW_GOODS.join(", ")}), "n": coins, "thing": "", "days": how many they gave, or 3, "quote": their exact words}. A wish, a maybe or your own request is no promise. "words": the one line of the PLAYER you will not forget, or null: {"k": "promise", "insult", "threat" or "kindness", "quote": their exact words}. Most talks have none.`,
    `JSON shape: {"recap": "", "known": "", "promise": null, "words": null}`,
  ].filter(Boolean).join("\n");
}
// A copy of land's list (plugins cannot import).
export const VOW_GOODS = ["provisions", "drink", "herbs", "bandage", "honey", "salve", "wool", "hide", "fur", "cloth"];
const plainWords = (s) => String(s || "").toLowerCase().replace(/[^a-zа-яёіїєґ0-9]+/g, " ").trim();
/** What the recap found in the player's words, for land (`noteWords`). A quote counts only when the player said it: it is
 *  looked up in their lines; a promised sum must stand in the quote. */
export function cleanFound(j, lines) {
  const mine = lines.filter((h) => h.who === "me").map((h) => ` ${plainWords(h.text)} `);
  const quote = (x) => {
    const q = x && typeof x === "object" ? text(x.quote, 120).replace(/^["'«“]+|["'»”]+$/g, "") : "";
    const w = plainWords(q);
    return w.length >= 6 && mine.some((m) => m.includes(` ${w} `)) ? q : "";
  };
  const out = {};
  const pr = j && j.promise, wo = j && j.words;
  const pq = quote(pr);
  if (pq && ["back", "pay", "bring"].includes(pr.k)) {
    const n = Math.round(Number(pr.n) || 0);
    const days = Math.max(1, Math.min(14, Math.round(Number(pr.days) || 3)));
    if (pr.k === "back" || (pr.k === "pay" && n > 0 && pq.match(/\d+/g)?.includes(String(n))) || (pr.k === "bring" && VOW_GOODS.includes(pr.thing))) out.vow = { k: pr.k, days, q: pq, ...(pr.k === "pay" ? { n } : {}), ...(pr.k === "bring" ? { base: pr.thing } : {}) };
  }
  const wq = quote(wo);
  if (wq && ["promise", "insult", "threat", "kindness"].includes(wo.k)) out.words = { k: wo.k, q: wq };
  return out.vow || out.words ? out : null;
}
// Words that may be a promise: a talk of one line is worth the call then.
const PROMISING = /обіця|клян|присяг|даю слово|поверн|принес|заплачу|віддам|promise|swear|my word|i(?:'| wi)ll (?:be back|return|come back|bring|pay)/i;

// ---------- a job asked for in a talk ----------
// The page sends the villages land lets this giver name (`body.job.places`), only when land allows a job now. The model may
// ask for help with one errand it makes up; it picks a task and a village from closed lists and names no number, and land
// builds the job. JOB_TASKS is a copy of land's list (plugins cannot import).
export const JOB_TASKS = ["fetch", "deliver", "find", "guard", "settle", "investigate"];
export function jobOfferOf(st, raw) {
  if (st.job || !raw || typeof raw !== "object" || !Array.isArray(raw.places)) return null;
  const places = raw.places.map((id) => placeOf(st, String(id))).filter((x) => x && x.kind === "village" && x.found).slice(0, 5);
  return places.length ? { places } : null;
}
const jobAsk = (words, offer) =>
  `The player is looking for something to do for you, and you know them well enough by now. In this reply ask them for one errand of your own: say so in your words and fill "job". The errand comes from your own trade, household or kin (your trouble, if you have one), not a new adventure far away: the trip goes to the village you name and no farther. Name no sum, no goods and no date: at most "a fair purse". "job": {"title": "at most 6 words", "trouble": "what you need, in your own voice, one sentence", "truth": "what the player will find out and you do not know, one sentence", "task": one of ${JOB_TASKS.join(", ")}, "place": the id of the village to send them to, one of: ${offer.places.map((x) => `${x.id} (${placeName(words, x)})`).join("; ")}}.`;
// This person's errand closed less than a day ago (land's `RULES.job.gap`, 1440 minutes, and `st.jobFrom`): a copy.
const JOB_GAP = 1440;
const recentJobOf = (st, p) => st.jobFrom === p.id && st.jobAt != null && st.clock.t - st.jobAt < JOB_GAP;
// The model's job against the closed lists: a known task, one of the offered villages (by id or by name), short texts.
export function cleanJobOffer(j, offer, words) {
  if (!j || typeof j !== "object" || !offer) return null;
  const task = JOB_TASKS.includes(j.task) ? j.task : null;
  const said = text(j.place, 60).toLowerCase();
  const place = offer.places.find((x) => x.id.toLowerCase() === said || placeName(words || {}, x).toLowerCase() === said);
  const title = text(j.title, 60), trouble = sentenceCut(j.trouble, 240), truth = sentenceCut(j.truth, 240);
  return task && place && title && trouble && truth ? { title, trouble, truth, task, place: place.id } : null;
}
// The hand-in of a layered job: land offers the rewards (`handInOffer`, sent by the page); the giver picks
// one in the talk and land pays it. JOB_REWARDS is a copy of land's list (plugins cannot import).
const JOB_REWARDS = ["coins", "item", "stay", "rumour", "debt"];
const REWARD_WORD = { coins: "the whole pay in coins", item: "part in coins and a thing from your own stores", stay: "part in coins and bed and board here for a while", rumour: "part in coins and word of a hidden place", debt: "part in coins now and the rest later, on your word" };
const ENDED_WORD = { win: "they did it, and did it well", part: "they did part of it: the worst was avoided, not all was saved" };
export function handInOf(st, raw) {
  if (!st.job || st.job.stage !== "back" || !raw || typeof raw !== "object" || !Array.isArray(raw.rewards)) return null;
  const rewards = raw.rewards.filter((r) => r && JOB_REWARDS.includes(r.id)).slice(0, JOB_REWARDS.length).map((r) => ({ id: r.id, coins: Math.max(0, Math.round(Number(r.coins) || 0)) }));
  if (!rewards.length) return null;
  return { ending: raw.ending === "part" ? "part" : "win", rewards, ...(typeof raw.item === "string" && /^[a-z]{2,20}$/.test(raw.item) ? { item: raw.item } : {}) };
}
const handInLine = (st, words, h) =>
  `The player is back from the errand you gave them, "${text(st.job.title, 60)}": ${ENDED_WORD[h.ending]}${h.item ? `, and they bring you the ${h.item}` : ""}. Thank them in your own way and pay them with one of these, whichever fits you and how it went: ${h.rewards.map((r) => `${r.id} (${REWARD_WORD[r.id]}, ${r.coins} coins)`).join("; ")}. Fill "reward" with its id. Do not ask for another job.`;
// ---------- the speaker's record: how they stand with the player (first piece) ----------
// Copies of land's `standingOf` (tiers of RULES.soul: 5 of 20 points), `TIER_WORDS.en`, `CONSTELLATIONS` and
// `BOND_NAMES.en`, so the talk states the relation code keeps and the model never has to guess it. test/records.test.ts
// checks the copies against land.
const DISPOSITION = ["trust", "comfort", "attraction", "respect", "affection"];
const TIER_EN = ["sworn enemy", "hostile", "unfriendly", "cold", "wary", "neutral", "friendly", "warm", "trusted", "devoted", "sworn friend"];
export function tierOf(bond) {
  const w = ((Number(bond && bond.trust) || 0) + (Number(bond && bond.respect) || 0) + (Number(bond && bond.affection) || 0)) / 3;
  const tier = Math.min(5, Math.floor(Math.min(Math.abs(w), 100) / 20));
  return w < 0 ? -tier : tier;
}
const within = (v, n) => Math.abs(v) <= n;
const MIXES = [
  ["contempt", (s) => s.respect < -50],
  ["hatred", (s) => s.affection < -50 && s.trust < -20],
  ["grudging_respect", (s, cls) => cls === "hostile" && s.respect > 30],
  ["fear", (s) => s.comfort < -50 && s.respect > 0],
  ["betrayed", (s) => s.trust < -40 && s.affection > 15],
  ["love_hate", (s) => s.attraction > 35 && s.affection < -15],
  ["not_that_way", (s) => s.attraction < -30 && s.affection > 20],
  ["passion", (s) => s.attraction > 60 && s.affection > 50 && s.trust > 40 && s.comfort > 40],
  ["romance", (s) => s.attraction > 40 && s.affection > 40 && s.trust > 20],
  ["dangerous_pull", (s) => s.attraction > 50 && s.trust < 0],
  ["honor_without_trust", (s) => s.respect > 50 && s.trust < 0],
  ["infatuation", (s) => s.attraction > 35 && s.trust < 30],
  ["resentment", (s) => s.affection < -30],
  ["uneasy_respect", (s) => s.comfort < -25 && s.respect > 25],
  ["devoted", (s) => s.trust > 60 && s.affection > 60 && s.comfort > 40],
  ["admiration", (s) => s.respect > 50 && s.affection > 25 && s.trust <= 50],
  ["loyal", (s) => s.trust > 50 && s.respect > 40 && s.attraction < 20],
  ["family", (s) => s.comfort > 45 && s.affection > 40 && s.attraction < 10],
  ["friendship", (s) => s.trust > 30 && s.comfort > 30 && s.affection > 30],
  ["outsider", (s) => s.trust < -30 && s.comfort < -20],
  ["wary", (s) => s.trust < -15 && s.comfort < 0],
  ["distant", (s) => s.affection < -15 && s.trust < 10],
  ["cautious_warmth", (s) => s.affection > 20 && s.trust < 10 && s.trust > -15],
  ["ease", (s) => s.comfort > 30 && s.trust >= 0],
  ["friendly", (s) => s.trust > 15 && s.comfort > 15 && s.affection > 15],
  ["strangers", (s) => DISPOSITION.every((k) => within(s[k], 15))],
  ["unsettled", () => true],
];
const MIX_EN = { contempt: "contempt", grudging_respect: "grudging respect", fear: "fear", romance: "romance", dangerous_pull: "a dangerous pull", honor_without_trust: "honour without trust", loyal: "loyalty", friendship: "friendship", outsider: "an outsider to you", strangers: "strangers", unsettled: "unsettled", hatred: "hatred", betrayed: "broken trust", love_hate: "love and anger", not_that_way: "fondness, but not that way", passion: "passion", infatuation: "infatuation", resentment: "resentment", uneasy_respect: "uneasy respect", devoted: "devotion", admiration: "admiration", family: "like family", wary: "wariness", distant: "distance", cautious_warmth: "cautious warmth", ease: "at ease", friendly: "friendly" };
export function mixOf(bond, cls) {
  const s = Object.fromEntries(DISPOSITION.map((k) => [k, Number(bond && bond[k]) || 0]));
  return MIXES.find(([, test]) => test(s, cls))[0];
}
const agoWords = (min) => {
  const days = Math.floor(Math.max(0, min) / 1440);
  return days === 0 ? "earlier today" : days === 1 ? "yesterday" : `${days} days ago`;
};
const SAME_TALK = 120; // minutes: a `seen.last` this close to now is this talk's own opening, already counted
/** How the speaker and the player stand, from code: how often and when they talked (land's `greet` keeps `seen`), the
 *  standing tier and the mix of the bond. The page may not have saved this talk's opening yet, so a `last` older than
 *  `SAME_TALK` is the talk before this one. */
export function relationFact(st, p) {
  const s = p.seen && p.seen.n ? p.seen : null;
  const now = Number(st.clock && st.clock.t) || 0;
  const counted = s && now - s.last <= SAME_TALK;
  const before = s ? (counted ? s.n - 1 : s.n) : 0;
  const prevT = s ? (counted ? s.prev : s.last) : null;
  const times = before === 1 ? "once" : `${before} times`;
  const met = !before
    ? "You have never spoken with the player before: you do not know them yet, whatever you may have heard."
    : `You have talked with the player ${times} before: first on day ${Math.floor(s.first / 1440) + 1}${prevT == null ? "" : `, last ${agoWords(now - prevT)}`}.`;
  const bond = p.bond || {};
  const mix = mixOf(bond, p.soul && p.soul.class);
  return `${met} How you stand with them: ${TIER_EN[tierOf(bond) + 5]}${mix === "strangers" || mix === "unsettled" ? "" : `; what you feel: ${MIX_EN[mix]}`}.`;
}
// The heart: what this person feels for the player in that way, and how far an intimate moment is written.
// `spice` is the player's setting: fade (the scene cuts away), hint (a touch, a look, a closing door) or open.
export const SPICES = ["fade", "hint", "open"];
const SPICE_LINES = {
  fade: "If the moment turns intimate, fade to black: the scene cuts away before it.",
  hint: "If the moment turns intimate, only hint at it: a touch, a look, a door that closes; nothing explicit.",
  open: "If the moment turns intimate and both want it, you may write it openly, as adults, in character.",
};
const DRAWN = ["romance", "passion", "infatuation", "dangerous_pull", "love_hate"];
/** A child, or a look under 18 (the land's `minorOf`; plugins share no imports). */
export const minorOf = (p) => !!p && ((p.folk && p.folk.kind === "child") || !!(p.look && Number.isFinite(p.look.age) && p.look.age < 18));
const MINOR_LINE = "You are a child. Romance and flirting never enter your talk with the player: you do not understand such words, answer as a child would and turn to something else.";
export function heartLine(st, p, spice) {
  if (minorOf(p)) return MINOR_LINE;
  const bond = p.bond || {};
  const pet = petLine(p);
  const mix = mixOf(bond, p.soul && p.soul.class);
  const lover = p.lover && Number.isFinite(p.lover.since);
  const sp = SPICES.includes(spice) ? spice : "hint";
  if (lover) return `You and the player are lovers, since day ${Math.floor(p.lover.since / 1440) + 1}: tenderness, teasing and closeness come naturally between you. ${SPICE_LINES[sp]}${pet}`;
  if (DRAWN.includes(mix)) return `You are drawn to the player: you notice a flirt and may answer it, as fits who you are. ${SPICE_LINES[sp]}${pet}`;
  if (mix === "not_that_way") return "You like the player, but not that way: turn any flirting aside kindly.";
  return `If the player flirts, react as a real person would by how well you know them: a stranger's flirt is a surprise, not an invitation.${pet}`;
}
// Pet names: close enough is a lover or a standing of 3 or more (the land's `petOk`), never a child.
const petClose = (p) => !minorOf(p) && ((p.lover && Number.isFinite(p.lover.since)) || tierOf(p.bond || {}) >= 3);
const PET_WORD = /^[A-Za-zÀ-ɏЀ-ӿ'’ -]{1,24}$/; // the game's scripts (the sandbox has no Unicode property escapes)
const petWord = (raw) => (typeof raw === "string" && PET_WORD.test(raw.trim()) ? raw.trim() : "");
/** Wants a pet name from this answer: close, and none picked yet. */
export const petWanted = (p) => petClose(p) && !petWord(p.pet && p.pet.me);
function petLine(p) {
  if (!petClose(p)) return "";
  const me = petWord(p.pet && p.pet.me), they = petWord(p.pet && p.pet.they);
  return `${me ? ` You call the player "${me}" when the moment is tender.` : ""}${they ? ` The player calls you "${they}", and you know it is theirs alone.` : ""}`;
}
// A gift the player gave just before this line: the land's verdict, never the model's.
const GIFT_TASTE = { liked: "it is much to your taste", plain: "it is a kind thought, nothing more", disliked: "it is not to your taste, and it shows a little" };
export const giftOf = (raw) => (raw && typeof raw === "object" && /^[a-z]{2,20}$/.test(raw.base) && GIFT_TASTE[raw.taste] ? { base: raw.base, taste: raw.taste } : null);
const giftLine = (g) => `The player has just given you a gift (${g.base}): ${GIFT_TASTE[g.taste]}. React to it in this reply, in character.`;
/** A companion in a talk of two: how they stand with the player, never as with a stranger. */
export function mateFact(p) {
  const bond = p.bond || {};
  const mix = mixOf(bond, p.soul && p.soul.class);
  return `You are the player's companion: you travel in their small party, share the camp and the fights, and speak to them informally, as a comrade. The two of you talk apart from the others now. How you stand with them: ${TIER_EN[tierOf(bond) + 5]}${mix === "strangers" || mix === "unsettled" ? "" : `; what you feel: ${MIX_EN[mix]}`}.`;
}
/** Today's talk prompt as one user message ("Classic"). The parts it was built from, after every cut, are in `talkPlan`. */
// What the player promised this person and the words of theirs that stay with them (passes A4 and B25), from land's
// `st.vows` and `st.words`; a broken word or an insult to somebody of the same place is heard of for two weeks.
const WORDS_SAID = { promise: "The player once promised you", insult: "The player once insulted you", threat: "The player once threatened you", kindness: "The player once told you kindly", broken: "The player broke their promise to you", kept: "The player kept their promise to you" };
export function wordsFact(st, p, words) {
  const out = [];
  const v = (st.vows || []).find((x) => x.who === p.id);
  const mine = st.words && st.words[p.id];
  const quoted = (q) => (q ? `: "${brief(q, 90)}"` : "");
  if (v) {
    const left = Math.max(1, Math.ceil((v.due - st.clock.t) / 1440));
    out.push(`The player still owes you a promise: to ${vowWords({ ...v, what: v.base })}, ${left} ${left === 1 ? "day" : "days"} left${v.q ? `. Their words${quoted(v.q)}` : ""}.`);
  }
  if (mine && WORDS_SAID[mine.k] && !(v && mine.k === "promise")) out.push(`${WORDS_SAID[mine.k]}${quoted(mine.q)}. Throw it back at them if it fits.`);
  if (!out.length) {
    const hit = Object.entries(st.words || {}).find(([id, w]) => id !== p.id && (w.k === "broken" || w.k === "insult") && st.clock.t - w.t < 14 * 1440 && (personOf(st, id) || {}).place === p.place && p.place);
    if (hit) out.push(`You have heard that the player ${hit[1].k === "broken" ? "broke a promise to" : "insulted"} ${personName(words, personOf(st, hit[0]))}${quoted(hit[1].q)}.`);
  }
  return out.join(" ");
}
function talkAsk(...args) {
  return talkPlan(...args).text;
}
/** The talk prompt and its parts: `text` is the Classic user message, `parts` the same pieces, cut by the same budget,
 *  for a talk preset to lay out. */
function talkPlan(st, grid, p, words, card, history, said, topic, lore, past, known, check, offer, vibe, handIn, seek = false, story = "", arcs = [], patience = "", spice = "hint", gift = null, hint = null) {
  // one of the party talks as a comrade, with the card the party chat and their Profile use
  const mate = (st.party.mates || []).find((m) => m.id === p.id);
  const c = (mate && mateCard(words, mate.who)) || card || {};
  const jobs = (st.guild.board || []).filter((job) => !job.taken && !job.done).slice(0, 12).map((job) => {
    const target = placeOf(st, job.target);
    return `${text(job.kind, 12)}, rank ${text(job.rank || "F", 4)}, ${target ? placeName(words, target) : "unknown place"}`;
  });
  const jobLine = (n) => (p.role === "guildmaster" ? `Open guild jobs: ${jobs.slice(0, n).join("; ") || "none"}.` : p.role === "townsfolk" ? troubleFact(p, seek) : "");
  let job = jobLine(jobs.length);
  // a band leader, a lord and the guild master speak for a side: how the side stands with the party, and for the leader whether they have met
  const leads = !!st.band && p.id === st.band.leader;
  const side = leads ? ["band", "Their band's"] : p.role === "guildmaster" ? ["guild", "The guild's"] : p.role === "lord" ? [p.id, "Their house's"] : [null, ""];
  const heard = heardFact(st, p, words);
  const fame = fameFact(st, p, words); // pass P31
  const rank = rankFact(st); //
  // a companion was there for all of it: no hearsay, no fame and no village to keep the talk to
  let facts = mate ? "" : [job, leads ? meetFact(st) : "", stanceFact(st, side[0], side[1]), heard, rank, fame, localFact(st, p, words)].filter(Boolean).join(" ");
  // Road facts when the topic, this line or the last exchange is about roads.
  const recent = history.slice(-2).map((h) => h.text).join(" ");
  const roads = topic === "road" || /road|route|travel|дорог|шлях|траса/i.test(`${topic} ${said} ${recent}`) ? roadFacts(st, grid, p) : "";
  // the context setting lets in more lines of this talk, and more of each
  // a person's lines go in without their actions: cut at 120 characters, a line kept the gesture and lost the words
  const hist = history.slice(-4 * ctx).map((h) => `${h.who === "me" ? "PLAYER" : "THEM"}: ${brief(h.who === "me" ? h.text : speechOf(h.text) || h.text, Math.min(300, 120 * ctx))}`);
  const used = usedActions(history);
  // the lines on what this talk is for and how long it may go on; a companion's talk is neither
  const plainTalk = !seek && !mate;
  const waits = seek && !offer && !(st.job && st.job.giver === p.id) && !recentJobOf(st, p);
  const talkRules = [plainTalk ? PLAIN_LINE : "", waits ? SEEK_WAIT : "", PATIENCE_LINES[patience] || ""].filter(Boolean);
  // the pieces both layouts use (Classic joins them in this order; a talk preset lays them out its own way)
  const who = { name: personName(words, p), role: text((mate && MATE_TYPE[p.fighter?.type]) || roleOf(p, st), 30), sex: selfSex(p).trim(), look: field(c.look || "-", 100), manner: field(c.manner || p.traits.join(", "), 100), wants: field(c.wants || "-", 100), speech: field(c.speech || "plain", 80), fears: c.fears ? field(c.fears, 80) : "", background: c.backstory ? field(c.backstory, 160) : "" };
  let relation = mate ? mateFact(p) : relationFact(st, p);
  const wordsSaid = mate ? "" : wordsFact(st, p, words);
  const heart = heartLine(st, p, spice);
  const giftSaid = gift ? giftLine(gift) : "";
  const hintSaid = hint && !check && !minorOf(p) ? hintLine(hint) : "";
  const time = `Time: ${timeOfDay(st.clock.t)}.`;
  const loreSaid = lore && lore.length ? lore.join("\n") : "";
  const vibeSaid = vibeLine(vibe);
  const checkSaid = check ? checkLine(check) : "";
  // a job of yours that the player took: do not ask again, say where it stands
  const jobLines = [
    st.job && st.job.giver === p.id ? (handIn ? handInLine(st, words, handIn) : `You asked the player to help: "${text(st.job.title, 60)}", in ${placeOf(st, st.job.place) ? placeName(words, placeOf(st, st.job.place)) : "a village"}. They agreed. Do not ask for another job.`) : "",
    offer && seek ? jobAsk(words, offer) : "",
    !st.job && recentJobOf(st, p) ? "You gave the player an errand not long ago, and it is over. You have no new errand for them yet: if they ask about work, say so in your own way, perhaps in a day or so." : "",
  ];
  const lines = [
    `You play ${who.name}, ${who.role}. ${who.sex} Look: ${who.look} Manner: ${who.manner} Wants: ${who.wants} Speech: ${who.speech}${who.fears ? ` Fears: ${who.fears}` : ""}${who.background ? ` Background: ${who.background}` : ""}`,
    relation,
    heart,
    giftSaid,
    hintSaid,
    time, facts, roads,
    loreSaid ? `What you remember (bring it up only if it fits the talk):\n${loreSaid}` : "",
    vibeSaid,
    `The player says: "${text(said, 300)}"${topic ? ` (they are asking about: ${text(topic, 20)})` : ""}`,
    checkSaid,
    ...jobLines,
    ...talkRules,
    `Reply in character, no game terms. ${TALK_PROSE_LINE}${offer && seek ? "" : ` ${NO_ASK_LINE}`} ${genderTalk(st)} ${plainTalk ? PLAIN_OPTIONS : OPTIONS_ASK} "tone" is how the player's line treats you, one of: warm, honest, interest, flirt, rude, threat, none. "land" is how it lands on you, by who you are and what you remember: well, flat or badly. JSON shape: {"reply": "", "options": ["", "", ""], "tone": "none", "land": "flat"${patience === "last" ? ', "bye": false' : ""}${offer && seek ? ', "job": null' : ""}${handIn ? ', "reward": ""' : ""}${petWanted(p) ? ', "pet": ""' : ""}}${petWanted(p) ? ' If it comes naturally, you may give the player a pet name of your own: one or two words in the language of the talk in "pet", else leave it empty.' : ""}`,
  ].filter(Boolean);
  // promises and remembered words stand with the relation, when the reply rules still fit after them
  if (wordsSaid && lines.join("\n").length + wordsSaid.length + 1 <= bud("talk") - 60) lines[lines.indexOf(relation)] = relation = `${relation} ${wordsSaid}`;
  // A decided check and the reply rules must fit: the guild master's job list gives way, from its end, then the rumours.
  if (p.role === "guildmaster") {
    let n = jobs.length, news = 3;
    const at = lines.indexOf(facts);
    while ((n > 1 || news > 0) && lines.join("\n").length > bud("talk") - 60) {
      if (n > 1) { n -= 1; job = jobLine(n); } else news -= 1; // then the place's rumours, from the last
      lines[at] = facts = [job, leads ? meetFact(st) : "", stanceFact(st, side[0], side[1]), heard, rank, fame, localFact(st, p, words, news)].filter(Boolean).join(" ");
    }
  }
  // the road facts give way next, so the reply rules always fit (the prose rule made them longer)
  const ri = roads ? lines.indexOf(roads) : -1;
  const over = lines.join("\n").length - (bud("talk") - 60);
  let roadsKept = roads;
  if (ri >= 0 && over > 0) {
    if (roads.length - over >= 80) lines[ri] = roadsKept = brief(roads, roads.length - over);
    else { lines.splice(ri, 1); roadsKept = ""; }
  }
  // earlier talks take what is left, leaving room for the lines of this one
  const before = pastFact(past || [], known || "", Math.min(RECAP_ROOM * ctx, bud("talk") - lines.join("\n").length - 350), story || "", arcs || []);
  const tail = (check ? 3 : 2) + (offer && seek ? 1 : 0) + (st.job && st.job.giver === p.id ? 1 : 0) + (!st.job && recentJobOf(st, p) ? 1 : 0) + talkRules.length; // "The player says", the check line when there is one, the job lines, the talk's rules and the reply rules stay last
  if (before) lines.splice(lines.length - tail, 0, before);
  // Whole lines of the talk, newest kept, while they fit the budget (a cut by characters lost a label).
  // the gestures already made go first, so a long talk loses an old line before them
  const room = bud("talk") - 50 - lines.join("\n").length - 14;
  const gestures = usedLine(used);
  const gesturesIn = !!gestures && gestures.length + 1 <= room;
  const historyRoom = gesturesIn ? room - gestures.length - 1 : room;
  while (hist.length && hist.join("\n").length > historyRoom) hist.shift();
  if (hist.length) lines.splice(lines.length - tail, 0, `Recent talk:\n${hist.join("\n")}`);
  if (gesturesIn) lines.splice(lines.length - tail, 0, gestures);
  const parts = {
    mate: !!mate, who, relation, heart, gift: giftSaid, hint: hintSaid, time, facts, roads: roadsKept, lore: loreSaid, vibe: vibeSaid,
    said: text(said, 300), topic: topic ? text(topic, 20) : "", check: checkSaid, jobs: jobLines.filter(Boolean), talkRules, before: before || "",
    kept: hist.length, used, gesturesIn, noAsk: !(offer && seek), gender: genderTalk(st), options: plainTalk ? PLAIN_OPTIONS : OPTIONS_ASK,
    keys: { bye: patience === "last", job: !!(offer && seek), reward: !!handIn, pet: petWanted(p) },
  };
  return { text: lines.join("\n"), parts };
}
// ---------- talk presets ----------
// A talk is laid out by a preset: an ordered list of sections, variables picked with buttons, and samplers, after the
// main app's preset studio (Molfar.Vertep at bf15559, .fork/handbook/roleplay-presets.md: sections + prompt order,
// markers filled by the engine, conditions on variables, read-only stock presets and editable copies). The format idea
// is copied, the code and every text are this game's own. "Classic" is today's prompt, unchanged. "Freemarch Souls" lets
// the person live from the inside ("I am ..."), takes the game's data as short notes in square brackets, sends the talk
// as real turns and asks for prose with a <talk>{...}</talk> tag after it. The game's rules and the answer shape are
// locked: a saved preset carries only the editable texts, the variable picks and the samplers, so it can never drop a
// closed list, the child line or a decided outcome.
export const TALK_PRESETS_FILE = "talk-presets.json";
export const STOCK_TALK = ["souls", "classic"];
// The sections of a Souls preset, in order. `edit` sections carry text the person may change (capped, in characters);
// the rest are filled by code. `at`: system (the frame), turn (the last user turn, before the player's line) or after
// (the last user turn, after the player's line). `when` names the condition, read by `talkWhen`.
export const TALK_SECTIONS = [
  { id: "frame", at: "system", edit: true, cap: 1200 },
  { id: "card", at: "system", edit: true, cap: 300 },
  { id: "companion", at: "system", edit: true, cap: 400, when: "mate" },
  { id: "world", at: "system", edit: true, cap: 1000 },
  { id: "notes", at: "system", edit: true, cap: 900 },
  { id: "page", at: "system", edit: true, cap: 800 },
  { id: "lens", at: "system", var: "lens", when: "lens" },
  { id: "custom", at: "system", var: "custom", when: "custom" },
  { id: "game", at: "system", locked: true },
  { id: "format", at: "system", locked: true },
  { id: "history", at: "turns", locked: true },
  { id: "where", at: "turn", locked: true },
  { id: "bond", at: "turn", locked: true },
  { id: "memory", at: "turn", locked: true, when: "memory" },
  { id: "gestures", at: "turn", locked: true, when: "gestures" },
  { id: "line", at: "turn", locked: true },
  { id: "decided", at: "after", locked: true, when: "decided" },
  { id: "rules", at: "after", locked: true },
  { id: "reply", at: "after", edit: true, cap: 500 },
  { id: "anchor", at: "after", edit: true, cap: 300 },
];
// The default texts of the editable sections. {{char}} is the person, {{user}} the player as this person knows them,
// {{var:x}} a variable's text, {{#if x}}...{{/if}} kept when the variable is set.
export const SOULS_TEXT = {
  frame: [
    "I am {{char}}. This is my life in Freemarch, and I live it from the inside: my own body, my past, my work, my wants and fears, my plans for today. {{user}} is someone in my world. I am not telling a story about {{char}}, and nobody directs me from behind a curtain.",
    "My life does not turn around {{user}}. I have my own people, work, worries and moods, and they go on whether {{user}} stands in front of me or not. What I feel for {{user}} I came to through what happened between us, and what happens can change it. Being asked twice does not wear down a real no.",
    "I know what I lived, saw, was told or can work out. Where I was not, I do not know what happened, and what I heard may be wrong.",
  ].join("\n"),
  card: "## what I am\nHow I look, how I carry myself, what I want and how I talk. This is me, not a list of rules: I act from it without naming it, and I do not invent new wants each time we talk.",
  companion: "I travel in {{user}}'s small party: we share the road, the camp and the fights. I speak to {{user}} as a comrade does, plainly, and I remember what we went through together, the bad days too.",
  world: [
    "## living here",
    "* I perceive only what I can from where I stand: what I see, hear, smell and touch, and what I remember.",
    "* My hands are on something: my work, my tools, the place around me. What I do with them changes as a real day does.",
    "* The world holds: the hour, the weather and who is near carry over. Nothing appears because it would be convenient.",
    "* Coins, food and favours are scarce here. What I give costs me something.",
    "* I talk back at the weight of what I was told: a real question gets a real answer, a joke gets a joke or a frown, an insult gets what it earns.",
    "* I answer what {{user}} meant and never repeat their words back.",
  ].join("\n"),
  notes: [
    "## what I know without thinking",
    "Between our lines short notes come in square brackets. They are what I know and feel without having to think: where I am, how I stand with {{user}}, what I remember, what has already happened. I read them before I answer and let them change what I do. I never quote, count or name a note.",
    "* [Where and when] the hour, the place and what people say today.",
    "* [{{user}} and me] how well we know each other and what I feel. It is the ground I stand on, not a line to say.",
    "* [What I remember] earlier talks and things I lived. Newer facts win.",
    "* [Already decided] something that has happened: I meet it as myself and do not change it.",
    "* [Gestures I already made] what my hands and face did in this talk. I do not do them again.",
  ].join("\n"),
  page: [
    "## the page",
    "* Every reply moves something: a fact, an opinion, a decision, a step.",
    "* I do not repeat a gesture, an image or an opening from my last replies.",
    "* {{var:actions}}",
    "* I never hand {{user}} a menu of choices. I ask only when I truly want the answer; most replies end on what I say or do.",
    "* Formatting: {{var:format}}",
    "{{#if voice}}* {{var:voice}}{{/if}}",
  ].join("\n"),
  reply: "[This reply: {{var:length}} Point of view: {{var:pov}} Tense: {{var:tense}}. Whoever is spoken to answers before I stop.]",
  anchor: "[I am {{char}}. I live this from inside my body, with my own wants and reasons, not ones made up for this turn.]",
};
// The variables, shown as buttons. A choice's `text` is what the prompt gets; the page shows its label and hint.
export const TALK_VARS = [
  { id: "length", choices: [
    { id: "medium", text: "about 70 words." },
    { id: "short", text: "about 40 words." },
    { id: "long", text: "about 120 words." },
  ] },
  { id: "actions", choices: [
    { id: "sometimes", text: "An action of mine only if it adds something, and a new one each time, tied to what was just said." },
    { id: "speech", text: "Speech only: my words, with no action of mine." },
    { id: "every", text: "One short action of mine in every reply, new each time, tied to what was just said." },
  ] },
  { id: "format", choices: [
    { id: "italic", text: "my actions in *asterisks*, in the first person; my words in straight double quotes \"...\"." },
    { id: "plain", text: "my actions as plain text; my words in straight double quotes \"...\"." },
  ] },
  { id: "pov", choices: [
    { id: "first", text: "first person: I, me, my." },
    { id: "third", text: "third person: my name, or he, she or they; never I." },
  ] },
  { id: "tense", choices: [{ id: "past", text: "past" }, { id: "present", text: "present" }] },
  { id: "lens", choices: [
    { id: "off", text: "" },
    { id: "folk", text: "## lens: folk tale\nPlain, warm words, a saying now and then, the rhythm of a story told by the stove." },
    { id: "grim", text: "## lens: grim road\nShort, dry sentences. Hard times show in small things, never in fine words." },
    { id: "hearth", text: "## lens: warm hearth\nUnhurried and friendly: small comforts, gentle humour, time to listen." },
  ] },
  { id: "voice", multi: true, choices: [
    { id: "blunt", text: "When {{user}} shares something heavy, I react as a flawed person would, awkward or blunt, not with advice and comforting lines." },
    { id: "opinion", text: "I have my own opinions: I disagree, judge and prefer things out loud, and I do not agree just to be pleasant." },
    { id: "texture", text: "Small talk has texture: a name, a price, a smell, a bit of gossip, never vague words." },
  ] },
  { id: "notesAs", choices: [{ id: "turn", text: "turn" }, { id: "system", text: "system" }] },
];
export const CUSTOM_CAP = 600;
// Samplers: [min, max, default value, on by default]. The engine passes top_p, min_p and the penalties through
// (`presetParams.params`, Molfar.Vertep src/model-params.ts at bf15559); a provider that does not take one may refuse the
// call, so only temperature and top_p are on by default.
export const TALK_SAMPLERS = { temperature: [0, 2, 0.9, true], top_p: [0, 1, 0.95, true], min_p: [0, 1, 0.05, false], frequency_penalty: [-2, 2, 0.1, false], presence_penalty: [-2, 2, 0, false] };
const varDefault = (v) => (v.multi ? [] : v.choices[0].id);
export function stockTalk(id) {
  if (id === "classic") return { id: "classic", name: "Classic", stock: true, base: "classic" };
  return {
    id: "souls", name: "Freemarch Souls", stock: true, base: "souls",
    sections: Object.fromEntries(TALK_SECTIONS.filter((s) => s.edit).map((s) => [s.id, { on: true, text: SOULS_TEXT[s.id] }])),
    vars: Object.fromEntries(TALK_VARS.map((v) => [v.id, varDefault(v)])), custom: "",
    samplers: Object.fromEntries(Object.entries(TALK_SAMPLERS).map(([k, d]) => [k, { on: d[3], value: d[2] }])),
  };
}
const PRESET_ID = /^p_[a-z0-9]{1,16}$/;
const clampNum = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
// A preset as it may be kept: a person's copy of Souls with the texts capped, picks from the closed lists, samplers
// clamped. Anything else (locked sections, unknown keys) is dropped.
export function cleanTalkPreset(raw) {
  if (!raw || typeof raw !== "object" || !PRESET_ID.test(String(raw.id))) return null;
  const base = stockTalk("souls");
  const sec = raw.sections && typeof raw.sections === "object" ? raw.sections : {};
  const sections = {};
  for (const s of TALK_SECTIONS.filter((x) => x.edit)) {
    const r = sec[s.id] && typeof sec[s.id] === "object" ? sec[s.id] : {};
    const txt = typeof r.text === "string" ? r.text.replace(/\r/g, "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").slice(0, s.cap) : base.sections[s.id].text;
    sections[s.id] = { on: r.on !== false, text: txt };
  }
  const vr = raw.vars && typeof raw.vars === "object" ? raw.vars : {};
  const vars = {};
  for (const v of TALK_VARS) {
    const ids = v.choices.map((c) => c.id);
    vars[v.id] = v.multi ? [...new Set((Array.isArray(vr[v.id]) ? vr[v.id] : []).filter((x) => ids.includes(x)))] : ids.includes(vr[v.id]) ? vr[v.id] : varDefault(v);
  }
  const sm = raw.samplers && typeof raw.samplers === "object" ? raw.samplers : {};
  const samplers = {};
  for (const [k, [lo, hi, d, on]] of Object.entries(TALK_SAMPLERS)) {
    const r = sm[k] && typeof sm[k] === "object" ? sm[k] : {};
    samplers[k] = { on: typeof r.on === "boolean" ? r.on : on, value: clampNum(r.value, lo, hi, d) };
  }
  const custom = typeof raw.custom === "string" ? raw.custom.replace(/\r/g, "").slice(0, CUSTOM_CAP) : "";
  return { id: raw.id, name: text(raw.name, 40) || "My preset", base: "souls", sections, vars, custom, samplers };
}
export function cleanTalkPresets(raw) {
  const own = [];
  for (const p of Array.isArray(raw && raw.presets) ? raw.presets : []) {
    const c = cleanTalkPreset(p);
    if (c && !own.some((x) => x.id === c.id)) own.push(c);
    if (own.length >= 20) break;
  }
  const active = raw && (STOCK_TALK.includes(raw.active) || own.some((x) => x.id === raw.active)) ? raw.active : "souls";
  return { active, presets: own };
}
const talkPresetsOf = (host) => cleanTalkPresets(readJson(host, TALK_PRESETS_FILE) || {});
/** The preset a talk uses: the stock one or the person's copy that is active. */
export function activeTalk(host) {
  const all = talkPresetsOf(host);
  return all.presets.find((x) => x.id === all.active) || stockTalk(all.active);
}
// {{var:x}}, {{#if x}}...{{/if}}, {{char}}, {{user}}: a small copy of the studio's macros (no nesting of ifs).
function talkVarText(preset, id) {
  const v = TALK_VARS.find((x) => x.id === id);
  if (!v) return "";
  const pick = preset.vars && preset.vars[id];
  if (v.multi) return (Array.isArray(pick) ? pick : []).map((c) => (v.choices.find((x) => x.id === c) || {}).text).filter(Boolean).join("\n* ");
  return ((v.choices.find((x) => x.id === pick) || v.choices[0]).text) || "";
}
function talkMacros(raw, preset, names) {
  return String(raw || "")
    .replace(/\{\{#if (\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (all, id, body) => (id === "custom" ? (preset.custom || "").trim() : talkVarText(preset, id)) ? body : "")
    .replace(/\{\{var:(\w+)\}\}/g, (all, id) => talkVarText(preset, id))
    .replace(/\{\{custom\}\}/g, (preset.custom || "").trim())
    .replace(/\{\{char\}\}/g, names.char)
    .replace(/\{\{user\}\}/g, names.user)
    // a name used as a sentence's first word, or as a note's, starts with a capital ("the traveller is..." at a start)
    .replace(/(^|[.!?]\s+|\n\s*(?:\* )?|\[)([a-z])/g, (all, at, ch) => `${at}${ch.toUpperCase()}`)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
const talkWhen = (when, parts, preset) =>
  !when ? true
  : when === "mate" ? parts.mate
  : when === "lens" ? talkVarText(preset, "lens") !== ""
  : when === "custom" ? !!(preset.custom || "").trim()
  : when === "memory" ? !!(parts.lore || parts.before)
  : when === "gestures" ? parts.gesturesIn && parts.used.length > 0
  : when === "decided" ? !!(parts.gift || parts.hint || parts.check || parts.jobs.length)
  : true;
// The locked blocks: the game's rules and the answer's shape. Code's own words, never stored in a preset.
function talkGame(parts) {
  return [
    "## the game's rules for this talk",
    "The game decides every number and every outcome; I only speak. Nobody here speaks in game terms: no hit points, no coin counts as numbers of a game, no ranks as scores. Any name I invent is my own: no real people, nothing from published books, games or films.",
    parts.heart,
  ].filter(Boolean).join("\n");
}
function talkFormat(parts, lang) {
  const k = parts.keys;
  const extra = `${k.bye ? ', "bye": false' : ""}${k.job ? ', "job": null' : ""}${k.reward ? ', "reward": ""' : ""}${k.pet ? ', "pet": ""' : ""}`;
  return [
    "## how I answer",
    `First my reply, as prose in ${langName(lang)}. Then, on its own last line, one tag and nothing after it:`,
    `<talk>{"options": ["", "", ""], "tone": "none", "land": "flat"${extra}}</talk>`,
    parts.options.replace(/^Also give /, "In the tag, give ").replace(/the player/g, "the traveller"),
    '"tone" is how the traveller\'s last line treats me, one of: warm, honest, interest, flirt, rude, threat, none. "land" is how it lands on me, by who I am and what I remember: well, flat or badly.',
    k.pet ? 'If it comes naturally, I may give the traveller a pet name of my own: one or two words in "pet", else it stays empty.' : "",
    `Any key a note asks me to fill goes inside the tag. Keys stay in English; every text value is in ${langName(lang)}.`,
  ].filter(Boolean).join("\n");
}
const bracket = (head, body) => (body ? `[${head}: ${body}]` : "");
const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
/** The messages of a talk laid out by a Souls preset. `history` is the talk as the route keeps it, newest last. */
export function talkMessages(preset, parts, history, st, lang) {
  const known = parts.mate;
  const names = { char: parts.who.name, user: known && st.party && st.party.name ? text(st.party.name, 40) : "the traveller" };
  const on = (id) => preset.sections && preset.sections[id] && preset.sections[id].on !== false;
  const txt = (id) => talkMacros(preset.sections[id].text, preset, names);
  const w = parts.who;
  // the card in the person's own voice: "I am a woman", not "You are a woman"
  const sexSaid = w.sex.replace(/^You are /, "I am ").replace(/^Your sex is unknown: no gendered forms for yourself\./, "My sex is unknown: no gendered forms for myself.");
  const cardData = [`${w.name}, ${w.role}. ${sexSaid}`, `Look: ${w.look}`, `Manner: ${w.manner}`, `Wants: ${w.wants}`, `Speech: ${w.speech}`, w.fears ? `Fears: ${w.fears}` : "", w.background ? `Background: ${w.background}` : ""].filter(Boolean).join("\n");
  const block = {
    card: () => [on("card") ? txt("card") : "", cardData].filter(Boolean).join("\n"),
    lens: () => talkVarText(preset, "lens"),
    custom: () => `## the Human's own notes\n${(preset.custom || "").trim()}`,
    game: () => talkGame(parts),
    format: () => talkFormat(parts, lang),
    where: () => bracket("Where and when", [parts.time, parts.facts, parts.roads].filter(Boolean).join(" ")),
    bond: () => bracket(`${cap(names.user)} and me`, [parts.relation, parts.vibe].filter(Boolean).join(" ")),
    memory: () => bracket("What I remember", [parts.lore, parts.before].filter(Boolean).join("\n")),
    gestures: () => bracket("Gestures I already made", parts.used.map((a) => `"${brief(a, 90)}"`).join("; ")),
    line: () => `${cap(names.user)}: "${parts.said}"${parts.topic ? ` (asking about: ${parts.topic})` : ""}`,
    decided: () => bracket("Already decided", [parts.gift, parts.hint, parts.check, ...parts.jobs].filter(Boolean).join(" ")),
    rules: () => bracket("This talk", [...parts.talkRules, parts.noAsk ? NO_ASK_LINE : "", parts.gender, `Language: ${langName(lang)}.`].filter(Boolean).join(" ")),
  };
  // the game's lines call the player "the player"; in a person's notes they are who this person knows
  const named = (s) => String(s).replace(/\bthe player's\b/g, `${names.user}'s`).replace(/\bThe player's\b/g, `${cap(names.user)}'s`).replace(/\bthe player\b/g, names.user).replace(/\bThe player\b/g, cap(names.user));
  const sys = [], before = [], after = [];
  for (const s of TALK_SECTIONS) {
    if (s.at === "turns" || !talkWhen(s.when, parts, preset)) continue;
    if (s.edit && !on(s.id) && s.id !== "card") continue;
    const out = s.edit && s.id !== "card" ? txt(s.id) : block[s.id] ? block[s.id]() : "";
    if (!out) continue;
    (s.at === "system" ? sys : s.at === "turn" ? before : after).push(s.locked ? named(out) : out);
  }
  const messages = [{ role: "system", content: sys.join("\n\n") }];
  // the talk as real turns: the newest lines that fit (the same count Classic kept), a person's lines as their words only
  const room = Math.min(300, 200 * ctx);
  for (const h of parts.kept ? history.slice(-parts.kept) : []) {
    const role = h.who === "me" ? "user" : "assistant";
    const content = brief(h.who === "me" ? h.text : speechOf(h.text) || h.text, room);
    const last = messages[messages.length - 1];
    if (last.role === role) last.content += `\n${content}`;
    else messages.push({ role, content });
  }
  const line = before.pop(); // the player's line is the last of the "turn" blocks
  if ((preset.vars && preset.vars.notesAs) === "system") {
    if (before.length) messages.push({ role: "system", content: before.join("\n") });
    messages.push({ role: "user", content: line });
    if (after.length) messages.push({ role: "system", content: after.join("\n") });
  } else {
    const last = messages[messages.length - 1];
    const content = [...before, line, ...after].join("\n");
    if (last.role === "user") last.content += `\n${content}`;
    else messages.push({ role: "user", content });
  }
  return messages;
}
/** The sampler params of a preset for the engine (`presetParams`): temperature apart, the rest under `params`. */
export function talkParams(preset) {
  const sm = preset.samplers || {};
  const params = {};
  let temperature = 0.9;
  for (const [k, [lo, hi, d]] of Object.entries(TALK_SAMPLERS)) {
    const r = sm[k];
    if (!r || !r.on) continue;
    const v = clampNum(r.value, lo, hi, d);
    if (k === "temperature") temperature = v;
    else params[k] = v;
  }
  return { temperature, params };
}
/** A reply in prose with its <talk>{...}</talk> tag; a whole-JSON answer (Classic's shape) is read too, and prose
 *  with no tag keeps the prose with no options. */
export function parseTalk(r) {
  const raw = String((r && r.text) || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<plan>[\s\S]*?<\/plan>/gi, "");
  const m = /<talk>([\s\S]*?)(?:<\/talk>|$)/i.exec(raw);
  if (m) {
    const meta = looseJson(m[1]) || {};
    const prose = raw.slice(0, m.index).replace(/```[a-z]*\s*$/i, "").trim();
    return { ...(meta && typeof meta === "object" && !Array.isArray(meta) ? meta : {}), reply: prose || (typeof meta.reply === "string" ? meta.reply : "") };
  }
  const j = parseAnswer(r);
  if (j && typeof j === "object" && typeof j.reply === "string") return j;
  const prose = raw.replace(/```[\s\S]*$/, "").trim();
  return prose && !/^[{[]/.test(prose) ? { reply: prose } : j;
}
// What a person of a place talks about: the local things, the place's own talk of the day as code
// knows it (the gate's rumours, `gateFacts`), and the talk carried on by a remark or a question of their own, so that a
// talk is more than the road to an errand. Nothing far away and no adventures.
// A speaker met on the road who rides with another adventuring company knows which one and what it did last (land's `folk.road.co` names the record in `st.companies`). Code's words; the level is the record's, read by the
// DM plugin's copy of land's rule (company: a level every 20 days and every 3 wins, max 10). One short sentence or nothing.
const COMPANY_LAST = { won: "held off prowlers on the road", band: "beat off the raiders on the road", lost: "lost a fight on the road", delve: "went down into a dungeon and came back", lair: "cleared out a lair", formed: "took to the roads" };
export function roadCompany(st, p, words) {
  const id = p && p.folk && p.folk.road && p.folk.road.co;
  const c = id ? (st.companies || []).find((x) => x.id === id) : null;
  if (!c || c.broken != null) return "";
  const age = Number.isFinite(c.born) ? Math.max(0, st.clock.t - c.born) : 0;
  const level = Math.max(1, Math.min(10, 1 + Math.floor(age / (20 * 1440)) + Math.floor(Math.round(Number(c.wins) || 0) / 3)));
  const last = (Array.isArray(c.log) ? c.log : []).slice(-1)[0];
  const did = last && COMPANY_LAST[last.k] ? ` Lately your company ${COMPANY_LAST[last.k]}.` : "";
  return `You ride with ${companyName(words || {}, c)}, an adventuring company of ${Math.max(1, Number(c.size) || 3)} (level ${level} of 10).${did} `;
}
export function localFact(st, p, words, most = 3) {
  const placeId = p.place || (p.folk && p.folk.home) || null;
  const place = placeId ? placeOf(st, placeId) : null;
  if (!place || (st.band && p.id === st.band.leader)) return "";
  const news = plainRumours(gateFacts(st, words, place.id), "en").slice(0, Math.max(0, most)).map((x) => text(x, 160));
  const econ = most > 0 ? econLine(st, place.id) : ""; // a talk short of room drops it with the last rumour
  const ride = roadCompany(st, p, words);
  return `${ride}Keep the talk to ${placeName(words, place)} and what is near it: your work, your neighbours, the weather, the road, the talk of the place${news.length ? ` (what people say now: ${news.join(" ")})` : ""}.${econ ? ` ${econ}` : ""} Share a bit of it when the talk allows, and carry the talk on with a remark of your own. Invent no far places, no events beyond these and no adventures.`;
}
// How the place lives, as code knows it: land's `st.econ` node of the place, in one sentence of at
// most two things, so a talk can say that bread is dear or the lord's tax weighs. Edges are copies of land's rules: a
// price of 1.5 is dear, 0.6 is cheap (RULES.econ.drift.glut 0.55), a tax over RULES.econ.tax.fair 0.1 weighs, an order
// under RULES.econ.trouble.unrest 35 is unrest.
export function econLine(st, placeId) {
  const node = st.econ && Array.isArray(st.econ.nodes) ? st.econ.nodes.find((n) => n.place === placeId) : null;
  if (!node) return "";
  const said = [];
  const prices = Object.entries(node.price || {}).filter(([g, v]) => GOOD_WORDS.en[g] && Number.isFinite(v));
  const dear = prices.filter(([, v]) => v >= 1.5).sort((a, b) => b[1] - a[1])[0];
  const cheap = prices.filter(([, v]) => v <= 0.6).sort((a, b) => a[1] - b[1])[0];
  if (node.hungry) said.push("bread is short and people go hungry");
  else if (dear) said.push(`${goodWord("en", dear[0])} is dear here`);
  if ((Number(node.tax) || 0) > 0.1) said.push("the lord's tax weighs on people");
  else if ((Number(node.order) || 100) < 35) said.push("people are restless");
  if (said.length < 2 && cheap) said.push(`${goodWord("en", cheap[0])} is cheap`);
  if (said.length < 2 && (Number(node.owes) || 0) > 0) said.push("the place is in debt to its lord");
  return said.length ? `How the place lives now: ${said.slice(0, 2).join(", and ")}.` : "";
}
// ---------- what the band and the party have been through ----------
// Code states the past, so the model never has to invent one ("when we last met" came from a prompt that said nothing).
// `st.band.met` counts the band encounters (land); the last deed comes from the log; the stance word is a copy of land's
// `standingWord` for `st.standing` (edges: RULES.standing.words).
const HEARD_DAYS = 20; // land's RULES.standing.heardDays
const STANCE_WORDS = ["hostile", "unfriendly", "neutral", "friendly", "allied"];
const stanceWord = (n) => {
  const v = Number(n) || 0;
  return STANCE_WORDS[v < -60 ? 0 : v < -25 ? 1 : v <= 25 ? 2 : v <= 60 ? 3 : 4];
};
function lastBandDeed(st) {
  const log = Array.isArray(st.log) ? st.log : [];
  for (let i = log.length - 1; i >= 0; i--) {
    const e = log[i];
    const days = Math.max(0, Math.floor((st.clock.t - e.t) / 1440));
    const ago = (what) => `${what}, ${days ? `${days} day${days === 1 ? "" : "s"} ago` : "earlier today"}`;
    if (e.k === "fight" && e.a === "band") return ago(e.b === "yesbut" || e.b === "full" ? "the party beat them in a fight" : "the party lost a fight to them");
    if (e.k === "paid" && e.a === "band") return ago("the party paid them a toll");
    if (e.k === "fled" && e.a === "band") return ago("the party ran from them");
    if (e.k === "thanks") return ago("the party defended a village from them");
  }
  return "";
}
/** The meetings of the party and the band before this moment, in one or two sentences. */
export function meetFact(st) {
  const b = st.band || {};
  const now = st.pause && st.pause.kind === "band" ? 1 : 0; // the encounter that is open counts in `met`, but is not "before"
  const before = Math.max(0, Math.floor(Number(b.met) || 0) - now);
  if (!before) return "The party has never met this band before, so nobody may speak as if they had.";
  const last = lastBandDeed(st);
  return `The party has met this band ${before === 1 ? "once" : `${before} times`} before${last ? `; the last time ${last}` : ""}. Mention it only if it fits.`;
}
/** The stance of a side toward the party, as a word and how to use it; "" for a person who speaks for no side. */
export function stanceFact(st, key, side) {
  if (!key) return "";
  const f = st.standing && st.standing.f ? st.standing.f : {};
  return `${side} stance toward the party: ${stanceWord(f[key])}; let it colour the tone.`;
}
/** What the person's place has lately seen of the party, as one fact for the model; "" when there is nothing to say. A copy of
 * land's `heardOf` (the same order: the newest deed in the place, then how the place regards the party), so the model and the
 * plain line say the same thing (pass P06). The edges of the regard are land's `placeAttitude`. Land's greeting by fame
 * (pass P31) is told to the model by `fameFact` instead. */
export function heardFact(st, p, words) {
  if (!p || (st.band && p.id === st.band.leader)) return "";
  const placeId = p.place || (p.folk && p.folk.home) || null;
  const place = placeId ? placeOf(st, placeId) : null;
  if (!place) return "";
  const log = Array.isArray(st.log) ? st.log : [];
  const since = st.clock.t - HEARD_DAYS * 1440;
  const name = placeName(words, place);
  for (let i = log.length - 1; i >= 0 && Number(log[i].t) >= since; i--) {
    const e = log[i];
    if (e.k === "thanks" && e.a === place.id) return `You have heard that the party stood up for ${name}. Mention it only if it fits.`;
    if (e.k === "hid" && e.a === place.id) return `You have heard that the party hid while ${name} burned. Mention it only if it fits.`;
    if (e.k === "done") {
      const c = ((st.guild && st.guild.board) || []).find((x) => x.id === e.a);
      if (c && c.target === place.id) return `You have heard that the party did work for ${name}. Mention it only if it fits.`;
    }
  }
  const g = Number(st.standing && st.standing.g && st.standing.g[place.id]) || 0;
  if (g >= 5) return `People in ${name} speak well of the party. Let it warm your tone.`;
  if (g < 0) return `People in ${name} speak ill of the party. Let it cool your tone.`;
  return "";
}
// ---------- the hero's fame and the name the land gives (pass P31) ----------
// Land keeps the last word in `st.fame` ({ v, tier 0..4, nick, nn: { en, uk }, bad }), read from standing and titles; the model
// only hears it. The tier words are land's FAME_WORDS (en), said as a fact.
export const FAME_MORE = 90; // characters for the titles past the nickname
const FAME_EN = ["unknown here", "heard of in places", "known across the land", "famous", "a living legend"];
// What the party's guild rank says to the one they talk to: code names the standing, the model only plays it.
// The ranks are land's `RULES.ranks`, F to S.
export const RANK_STANDING = { F: "a new hand", E: "a beginner who has proved a little", D: "a known hand", C: "a seasoned adventurer", B: "a veteran the region knows", A: "one of the guild's best", S: "a living legend of the guild" };
export function rankFact(st) {
  const rank = st.party && st.party.rank;
  return RANK_STANDING[rank] ? `The player is a guild adventurer of rank ${rank} (F to S): ${RANK_STANDING[rank]}.` : "";
}
// The settlement of a "Shield of ..." title keeps code's name in `st.fame`; the model hears the one it gave.
const shieldWords = (st, words, s) => (st.places || []).reduce((out, x) => (x.name && out.endsWith(` ${x.name}`) ? `${out.slice(0, -x.name.length)}${placeName(words || {}, x)}` : out), s);
export function fameFact(st, p, words) {
  const f = st.fame && Number.isInteger(st.fame.tier) ? st.fame : null;
  if (!f || (f.tier < 1 && !(p && p.sought))) return "";
  const say = (n) => shieldWords(st, words, text((n && (n[st.lang === "uk" ? "uk" : "en"] || n.en)) || "", 60));
  const nick = f.nick ? say(f.nn) : "";
  const name = text(st.party && st.party.name, 40);
  const the = st.lang === "uk" || /^the /i.test(nick) ? nick : `the ${nick}`;
  const call = nick ? ` People call them "${name ? `${name} ${the}` : the}".` : "";
  // the other names earned from deeds, whole ones while they fit
  const others = [];
  for (const n of Array.isArray(f.more) ? f.more.slice(0, 3) : []) if (say(n) && [...others, say(n)].join(", ").length <= FAME_MORE) others.push(say(n));
  const more = others.length ? ` Also earned by deeds: ${others.join(", ")}.` : "";
  const seek = p && p.sought ? " You came looking for them because of what you heard." : "";
  const ill = f.bad ? " The talk about them is ill: people distrust them." : "";
  return `The player is ${FAME_EN[Math.max(0, Math.min(4, f.tier))]}.${call}${more}${ill}${seek} Let it shape how you meet them.`;
}
// ---------- a guest: somebody the party sees to a place ----------
// Land picks who they are, how they are met and where they are bound; the model gives a name and their own words. The
// keys are land's GUEST_KINDS (test/guest.test.ts compares them).
export const GUEST_WORDS = {
  pilgrim: "a pilgrim with a hurt ankle", peddler: "a peddler who was robbed of the goods", herder: "a shepherd who followed a stray sheep and got lost",
  woodcutter: "a woodcutter with an axe wound in the leg", copyist: "a copyist who came for old inscriptions and lost the way back", cook: "a cook whom a caravan left behind",
  midwife: "a midwife called to a birth", elder: "an old person on the way to a daughter", apprentice: "a grown apprentice on the way to a new master",
  fiddler: "a fiddler hired for a wedding", heir: "an heir on the way to an inherited house", courier: "a messenger with a letter for one pair of hands",
};
const guestKind = (g) => (g && Object.prototype.hasOwnProperty.call(GUEST_WORDS, g.kind) ? GUEST_WORDS[g.kind] : null);
const guestOnRoad = (st, words) => {
  const g = st.guest, to = g && guestKind(g) ? placeOf(st, g.to) : null;
  return (to ? ` With them walks ${text(g.name, 40)}, ${guestKind(g)}, whom they are seeing to ${placeName(words, to)}.` : "") + caravanOnRoad(st, words);
};
// The caravan the party guards for pay: it is there in every meeting on the way.
const caravanOnRoad = (st, words) => {
  const to = st.escort ? placeOf(st, st.escort.to) : null;
  return to ? ` They are guarding a merchant's caravan bound for ${placeName(words, to)}; its wagon is with them.` : "";
};
export function guestAsk(st, g, words) {
  const to = placeOf(st, g.to), from = placeOf(st, g.from);
  const site = (st.sites || []).find((x) => x.id === g.site);
  const W = (p) => (words.places && words.places[p.id] && words.places[p.id].words) || "";
  return clip([
    `A stranger asks a party of travellers to see them safely to ${to ? `${placeName(words, to)}, ${aKindWord(to, st)}` : "the nearest town"}. ${to ? field(W(to), 160) : ""}`,
    `The stranger: ${guestKind(g)}, ${g.sex === "f" ? "a woman" : "a man"}. ${site ? `The party found them, alone, at this spot: ${text(site.name, 40)}.` : from ? `They are asking in ${placeName(words, from)}, ${aKindWord(from, st)}.` : ""} They pay little, they do not fight, and they are nobody important.`,
    `"name": a first name and a surname or byname that fit this land and this person. "story": what they say to the party, first person, two or three short sentences, at most 220 characters: how they came to be in this trouble and why they do not go alone, with one odd, concrete detail and some dry humour. No promise of treasure, no prophecy, no crime of theirs, no coins or days named. When the language shows the speaker's gender in the past tense, use the right one.`,
    `JSON shape: {"name": "", "story": ""}`,
  ].join("\n"), bud("guest"));
}
export const cleanGuestWords = (j) => {
  const name = j ? text(j.name, 40) : "", story = j ? sentenceCut(j.story, 240) : "";
  return story ? { ...(name && !/[\d<>{}[\]]/.test(name) ? { name } : {}), story } : null;
};

function encounterAsk(st, grid, words, remember) {
  const past = remember && remember.length ? `\nWhat the band remembers of this party:\n${remember.join("\n")}` : "";
  const ps = st.pause;
  const at = st.party.at;
  const when = timeOfDay(st.clock.t);
  const ground = TERRAIN[grid.rows[at[1]][at[0]]] || "open ground";
  const band = bandName(words, st);
  const guest = guestOnRoad(st, words);
  if (ps.kind === "band") {
    const l = personOf(st, st.band.leader);
    return clip(`On the road, a band of raiders meets the party: ${partyWords(st)}.${guest} Ground: ${ground}, time: ${when}.\nThe band: ${band}, about ${st.band.size} people. Their leader: ${l ? `${personName(words, l)}, ${text(l.traits.join(", "), 100)}` : "unknown"}.${past}\n${meetFact(st)} ${stanceFact(st, "band", "The band's")}\nWrite the moment of meeting. ${genderLine(st)} ${NO_DATES} JSON shape: {"scene": "two or three sentences: what the traveller sees", "line": "the leader's first words, one sentence"}`, bud("encounter") - 50);
  }
  if (ps.kind === "raid") {
    const v = placeOf(st, ps.place);
    return clip(`Raiders storm a village at night. At its inn sleeps the party: ${partyWords(st)}. Time: ${when}. The village: ${v ? placeName(words, v) : "a village"}. The band: ${band}, about ${st.band.size} people.${past}\nWrite the moment the traveller wakes. ${genderLine(st)} ${NO_DATES} JSON shape: {"scene": "two or three sentences: what the traveller hears and sees"}`, bud("encounter") - 50);
  }
  if (ps.kind === "beasts") return clip(`${{ boars: "Wild boars notice", vermin: "A swarm of vermin notices", dead: "The walking dead notice", monsters: "A monster of old tales notices" }[ps.family] || "Wild beasts notice"} the party: ${partyWords(st)}.${caravanOnRoad(st, words)}${ps.escort ? " The beasts go for the caravan." : ""} Ground: ${ground}, time: ${when}.\nWrite the moment. ${genderLine(st)} ${NO_DATES} JSON shape: {"scene": "two or three sentences: what the traveller sees and hears"}`, bud("encounter") - 50);
  const p = personOf(st, ps.person);
  return clip(`On the road the party meets another person. The party: ${partyWords(st)}.${guest} Ground: ${ground}, time: ${when}.\nThe other person: ${p ? `${personName(words, p)}, ${text(p.traits.join(", "), 100)}` : "a wanderer"}.\nWrite the moment. ${genderLine(st)} ${NO_DATES} JSON shape: {"scene": "two sentences: what the traveller sees", "line": "their first words, one sentence"}`, bud("encounter") - 50);
}

// ---------- the party: companions' cards, the party chat and short barks ----------
// The companions come from the page (land's companionsOf: an id, a name, a battle type); this plugin checks them
// against closed lists. Code decides when the party speaks and who speaks first; the model only writes the lines.
const MATE_ID = /^c\d{1,7}$/;
const MATE_TYPE = { arch: "archer", mage: "mage", line: "foot soldier", spear: "spearman", skirm: "skirmisher" };
export const BANTER_CAUSES = ["walk", "found", "contract", "done", "fight", "fled", "paid", "hid", "downed", "camp", "inn", "woke", "rank", "town", "hungry", "tired", "watch", "feast", "lean"];
const CAUSE_WORD = {
  walk: "they are walking; something on the way, the plan or the leader's last choice",
  found: "they have just found a new place",
  contract: "the leader has just taken a guild job",
  done: "a guild job is done; the pay waits at the guild",
  fight: "a fight has just ended",
  fled: "they have just run from a fight",
  paid: "the leader has just paid raiders a toll",
  hid: "they hid while raiders hit a village",
  downed: "they were beaten and carried to safety",
  camp: "they make camp for the night",
  inn: "they settle at an inn for the night",
  woke: "they get up after resting",
  hungry: "nobody has eaten properly for a day and the party is hungry",
  tired: "a long march has worn the party out and it needs a camp",
  watch: "the camp's watch saw something move in the dark and the party lay still until it passed",
  feast: "the evening hunt at camp brought game and there is a hot supper",
  lean: "there was no supper at camp tonight: the hunt found nothing or nobody cooked",
  rank: "the guild has just raised the party's standing",
  town: "they walk the streets of a village or town",
};
export function cleanMates(raw) {
  const seen = new Set();
  return (Array.isArray(raw) ? raw : [])
    .filter((m) => m && MATE_ID.test(String(m.who)) && MATE_TYPE[m.type] && !seen.has(m.who) && seen.add(m.who))
    .slice(0, 4)
    .map((m) => ({ who: String(m.who), name: text(m.name, 40) || String(m.who), type: m.type }));
}
const mateCard = (words, who) => (words.party && words.party[who] && words.party[who].card) || null;
// `wants` only in the chat: in short barks it pulled every line back to the same wish (live run).
function mateLine(words, m, wants) {
  const c = mateCard(words, m.who);
  return `${m.who}: ${m.name}, ${MATE_TYPE[m.type]}.${c ? ` Manner: ${field(c.manner, 90)} Speech: ${field(c.speech || "plain", 60)}${wants ? ` Wants: ${field(c.wants || "-", 80)}` : ""}` : ""}`;
}
// What the party knows of its own state, in words (no numbers of the game reach a prompt).
function partyFacts(st, grid, words) {
  const p = st.party;
  const [x, y] = p.at;
  const here = st.places.find((pl) => pl.x === x && pl.y === y);
  const end = p.path && p.path.length ? p.path[p.path.length - 1] : null;
  const goal = end ? st.places.find((pl) => pl.x === end[0] && pl.y === end[1]) : null;
  const share = p.hpMax ? p.hp / p.hpMax : 1;
  const jobs = (st.guild.board || []).filter((j) => j.taken && !j.done).slice(0, 2).map((j) => {
    const target = placeOf(st, j.target);
    return `${text(j.kind, 12)} at ${target ? placeName(words, target) : "a far place"}`;
  });
  return [
    `Time: ${timeOfDay(st.clock.t)}. Around them: ${around(grid, x, y)}${here ? `, at ${placeName(words, here)} (${kindWord(here, st)})` : ""}.`,
    goal && goal !== here ? `They are heading for ${placeName(words, goal)}.` : p.path && p.path.length ? "They are on the move." : "They are standing still.",
    `The party is ${share < 0.35 ? "badly hurt" : share < 0.7 ? "bruised" : "in good shape"}; the purse is ${p.purse <= 0 ? "empty" : p.purse < 10 ? "thin" : "not bad"}.`,
    jobs.length ? `Guild jobs in hand: ${jobs.join("; ")}.` : "No guild job in hand.",
  ].join(" ");
}
const recentLines = (raw) => (Array.isArray(raw) ? raw : []).slice(-5).map((s) => brief(s, 110)).filter(Boolean);
const LEADER = (st) => `The player is the leader${st.party && st.party.name ? `, called ${text(st.party.name, 40)}` : ""}. ${{ f: "The leader is a woman: feminine forms for her (in Ukrainian too).", m: "The leader is a man: masculine forms for him (in Ukrainian too)." }[heroSexOf(st)] || "The leader's gender is unknown: no word may mark it (in Ukrainian, no gendered past tense or adjective about the leader)."}`;

function mateAsk(st, words, m) {
  return clip(
    [
      `World: ${field((words.province && words.province.blurb) || "a small border province", 300)}`,
      `Person: ${m.name}, a ${MATE_TYPE[m.type]} who travels with the player's small party as a hired companion.`,
      `Write this companion's card once. Make them a person with an edge, not a servant. JSON shape:
{"look": "one sentence", "manner": "how they speak and act, one sentence", "wants": "what they want from this life, one sentence", "secret": "one small secret, one sentence", "speech": "three to six words on their way of speaking"}`,
    ].join("\n"),
    bud("mate"),
  );
}
// Whole lines from the newest back, while they fit the room left (so the closing instruction is never cut).
function fitLines(items, room) {
  const kept = items.slice();
  while (kept.length && kept.join("\n").length > room) kept.shift();
  return kept;
}
export function partyAsk(st, grid, words, mates, first, said, history, recent, open, remember) {
  const head = [
    `You voice the player's companions in a small travelling party:\n${mates.map((m) => mateLine(words, m, true)).join("\n")}`,
    LEADER(st),
    partyFacts(st, grid, words),
    remember && remember.length ? `What the party remembers (bring it up only if it fits):\n${remember.join("\n")}` : "",
  ].filter(Boolean);
  const tail = [
    open ? "The leader turns to the party to talk; nothing is said yet." : `The leader says to the party: "${text(said, 300)}"`,
    `${first} ${open ? "speaks first, about the moment or what is on their mind, at most 35 words" : "answers first, in character, at most 45 words"}. One other companion may add one short line (at most 15 words) or stay silent. Companions speak to the leader informally, as comrades; no stage directions, no game terms. ${NO_DATES} ${OPTIONS_ASK} JSON shape: {"lines": [{"who": "${first}", "text": ""}], "options": ["", "", ""]}`,
  ];
  let room = bud("party") - [...head, ...tail].join("\n").length - 40;
  const late = fitLines(recent, Math.min(room, 600) - 8);
  if (late.length) room -= late.join(" ").length + 9;
  const hist = fitLines(history.map((h) => `${h.who === "me" ? "LEADER" : h.who}: ${brief(h.text, 110)}`), room - 14);
  return [...head, late.length ? `Lately: ${late.join(" ")}` : "", hist.length ? `Recent talk:\n${hist.join("\n")}` : "", ...tail].filter(Boolean).join("\n");
}
export function banterAsk(st, grid, words, mates, cause, about, recent, remember) {
  const head = [
    `You voice the companions of a small travelling party, overheard in passing:\n${mates.map((m) => mateLine(words, m)).join("\n")}`,
    LEADER(st),
    partyFacts(st, grid, words),
    `Moment: ${CAUSE_WORD[cause]}${about ? ` (${brief(about, 120)})` : ""}.`,
    remember && remember.length ? `What the party remembers (only if it fits the moment):\n${remember.join("\n")}` : "",
  ].filter(Boolean);
  const tail = `Write a short exchange between the companions, one to three lines, each at most 14 words: a joke, a worry, a jab at the leader's choice, a thought about the plan. Spoken words only, no stage directions, no game terms. ${NO_DATES} JSON shape: {"lines": [{"who": "c1", "text": ""}]}`;
  const late = fitLines(recent, bud("banter") - [...head, tail].join("\n").length - 20);
  return [...head, late.length ? `Lately: ${late.join(" ")}` : "", tail].filter(Boolean).join("\n");
}
// The model's lines, kept only from known companions, in order, cut to size; null when nothing usable is left.
// With `first` (the party chat) the first line must be theirs and any later line another companion's aside.
export function cleanLines(j, mates, max, maxChars, first) {
  const ids = new Set(mates.map((m) => m.who));
  const raw = j && Array.isArray(j.lines) ? j.lines : [];
  const out = [];
  for (const l of raw) {
    const who = l && String(l.who);
    if (!who || !ids.has(who)) continue;
    if (first && (out.length ? who === first : who !== first)) continue;
    const s = brief(String(l.text == null ? "" : l.text).replace(/^\s*[[(*][^\])*]{0,60}[\])*]\s*/, ""), maxChars);
    if (s) out.push({ who, text: s });
    if (out.length >= max) break;
  }
  return out.length ? out : null;
}

// Plain words when the model is away: a few lines a type, picked by code (`n` is any integer the caller turns).
const PLAIN_MATE = {
  en: {
    arch: { look: "Lean, sunburnt, a bowstring callus on two fingers.", manner: "Says little, watches the treeline while others talk.", wants: "Enough coin to stop walking other people's roads.", speech: "short, dry, a little mocking" },
    mage: { look: "Ink on the cuffs, a satchel heavier than it should be.", manner: "Curious about everything, explains too much.", wants: "To see the old places before someone loots them.", speech: "quick, bookish, easily amused" },
    other: { look: "Weathered and steady.", manner: "Does the work and keeps the grumbling short.", wants: "A warm bed and a fair share.", speech: "plain and blunt" },
  },
  uk: {
    arch: { look: "Худий, засмаглий, на двох пальцях мозолі від тятиви.", manner: "Говорить мало, поки інші балакають, дивиться на узлісся.", wants: "Заробити стільки, щоб більше не ходити чужими дорогами.", speech: "коротко, сухо, трохи глузливо" },
    mage: { look: "Чорнило на манжетах, торба важча, ніж мала б бути.", manner: "Усім цікавиться, пояснює забагато.", wants: "Побачити давні місця, поки їх не розграбували.", speech: "швидко, книжно, легко сміється" },
    other: { look: "Обвітрений і спокійний.", manner: "Робить справу і бурчить недовго.", wants: "Теплу постіль і чесну частку.", speech: "просто й прямо" },
  },
};
export const plainMate = (type, lang) => { const l = PLAIN_MATE[lang === "uk" ? "uk" : "en"]; return { ...(l[type] || l.other), secret: "" }; };
const PLAIN_BANTER = {
  en: {
    walk: { arch: ["Keep to the road. The grass hides more than rabbits.", "My boots and I disagree about this plan.", "Quiet out here. I don't trust quiet."], mage: ["Do you think anyone has mapped this stretch properly?", "Walking is just thinking with your feet.", "If we get lost, I'm blaming the map, not the leader."] },
    found: { arch: ["New place. Let's see who lives there before they see us.", "Smoke ahead. People, then."], mage: ["Somewhere new. I love somewhere new.", "Mark it on the map before we forget it."] },
    contract: { arch: ["Another job. Hope it pays better than it sounds.", "Fine. Point me at it."], mage: ["Work at last. I was getting fond of being poor.", "I'll read the terms twice. Someone should."] },
    done: { arch: ["Done. Now let's get paid before they forget us.", "That's one off the board."], mage: ["Finished! The guild owes us, and I intend to remind them.", "Not bad work, all told."] },
    fight: { arch: ["Still breathing. Good.", "Count your fingers. All there? Then we move."], mage: ["My hands are still shaking. Give them a moment.", "Well. That was louder than I'd like."] },
    fled: { arch: ["Running is a skill too.", "We live. That's the part that counts."], mage: ["A tactical retreat. Very tactical.", "Let's not tell anyone about that."] },
    paid: { arch: ["Paid to pass. I'll remember their faces.", "Cheaper than graves, I suppose."], mage: ["Coin for the road. Robbery with manners.", "Lighter purse, whole skin."] },
    hid: { arch: ["We hid. Next time we don't.", "Not proud of that."], mage: ["Alive, but that sat badly with me.", "Those people deserved better than us hiding."] },
    downed: { arch: ["Never again like that. Never.", "Who carried me? I owe them a drink."], mage: ["Everything hurts. Even my opinions.", "Lesson learned. Painfully."] },
    camp: { arch: ["I'll take first watch.", "Small fire. We're not the only ones out here."], mage: ["Stars are out. Wake me if one falls.", "Hand me the pot, I'll do the stew."] },
    inn: { arch: ["A real roof. Don't get used to it.", "Back to the wall, eyes on the door."], mage: ["Beds! Actual beds!", "I'll ask the locals for stories. Old ones."] },
    woke: { arch: ["Up. The road won't walk itself.", "Morning. Boots on."], mage: ["Five more minutes. No? Fine.", "I dreamt of maps again."] },
    hungry: { arch: ["My stomach is louder than the wolves.", "Somebody shoot something. Anything."], mage: ["I could eat a book. Not mine, though.", "Is it too late to be a vegetarian? Anything green will do."] },
    tired: { arch: ["Legs are done. A fire would help.", "We should stop before we start making mistakes."], mage: ["My feet have opinions and none are kind.", "Find a spot, any spot. I will sleep standing otherwise."] },
    watch: { arch: ["Something walked the tree line. It's gone. Sleep light.", "Eyes in the dark, a long way off. They lost interest."], mage: ["I heard it too. Let's not talk about it until it's light.", "Something passed by. I kept very still. Very."] },
    feast: { arch: ["Fresh meat. Tonight we eat like people.", "Good shot, whoever it was. Pass the knife."], mage: ["Hot food! I forgive the whole road.", "Who knew a rabbit could taste like a feast."] },
    lean: { arch: ["Empty pot. We'll hunt harder tomorrow.", "Belt in a notch. We've done worse."], mage: ["I'll dream of bread. It's free.", "A hungry night. At least the stars are generous."] },
    rank: { arch: ["The guild finally noticed us.", "Better rank, bigger trouble."], mage: ["A new rank! I'll write it down somewhere official.", "We're climbing. Mind the fall."] },
    town: { arch: ["Watch your purse in a crowd.", "Too many windows here."], mage: ["Everyone here has a story. I want them all.", "Smell that? Bread. Real bread."] },
  },
  uk: {
    walk: { arch: ["Тримаймося дороги. Трава ховає не лише зайців.", "Мої чоботи з цим планом не згодні.", "Тихо тут. Не люблю тиші."], mage: ["Цікаво, хтось цю дорогу колись чесно намалював?", "Ходьба — це думання ногами.", "Як заблукаємо, винна мапа, а не ватажок."] },
    found: { arch: ["Нове місце. Глянемо, хто там, поки нас не помітили.", "Попереду дим. Отже, люди."], mage: ["Щось нове! Обожнюю щось нове.", "Познач на мапі, поки не забули."] },
    contract: { arch: ["Ще одна робота. Аби платили краще, ніж звучить.", "Гаразд. Покажіть, куди стріляти."], mage: ["Нарешті робота. Я вже звик до бідності.", "Я перечитаю умови двічі. Хтось мусить."] },
    done: { arch: ["Готово. Тепер по гроші, поки про нас не забули.", "Мінус одна з дошки."], mage: ["Зроблено! Гільдія нам винна, і я їм нагадаю.", "Непогано попрацювали, як на нас."] },
    fight: { arch: ["Дихаємо. Добре.", "Порахуй пальці. Усі на місці? Тоді рушаймо."], mage: ["Руки ще трусяться. Дайте їм хвилинку.", "Ну. Це було гучніше, ніж хотілося б."] },
    fled: { arch: ["Тікати теж треба вміти.", "Живі. Це головне."], mage: ["Тактичний відступ. Дуже тактичний.", "Давайте нікому про це не розповідати."] },
    paid: { arch: ["Заплатили за прохід. Я їхні пики запам'ятав.", "Дешевше, ніж могили, мабуть."], mage: ["Мито за дорогу. Грабунок, але ввічливий.", "Гаманець легший, шкура ціла."] },
    hid: { arch: ["Ми сховалися. Наступного разу — ні.", "Не пишаюся цим."], mage: ["Живі, але мені від цього гірко.", "Ті люди заслуговували кращого, ніж наші сховки."] },
    downed: { arch: ["Більше ніколи так. Ніколи.", "Хто мене ніс? Я винен йому чарку."], mage: ["Болить усе. Навіть думки.", "Урок засвоєно. Боляче."] },
    camp: { arch: ["Перша варта моя.", "Вогонь маленький. Ми тут не самі."], mage: ["Зорі висипали. Збудіть, як котрась упаде.", "Давайте казанок, я зварю юшку."] },
    inn: { arch: ["Справжній дах. Не звикайте.", "Спиною до стіни, очима на двері."], mage: ["Ліжка! Справжні ліжка!", "Розпитаю місцевих про байки. Старі."] },
    woke: { arch: ["Підйом. Дорога сама себе не пройде.", "Ранок. Взуваймося."], mage: ["Ще п'ять хвилин. Ні? Добре.", "Мені знову снилися мапи."] },
    hungry: { arch: ["Мій живіт гучніший за вовків.", "Хтось, підстріліть щось. Будь-що."], mage: ["Я б з'їв книжку. Не свою, звісно.", "Чи не пізно стати вегетаріанцем? Згодиться все зелене."] },
    watch: { arch: ["Щось ходило по краю лісу. Пішло. Спіть чуйно.", "Очі в темряві, далеко. Їм стало нецікаво."], mage: ["Я теж чув. Не говорімо про це, доки не розвидниться.", "Щось пройшло повз. Я сидів дуже тихо. Дуже."] },
    feast: { arch: ["Свіже м'ясо. Сьогодні їмо, як люди.", "Влучно, хто б це не був. Передайте ніж."], mage: ["Гаряча їжа! Прощаю всю дорогу.", "Хто знав, що заєць може смакувати, як бенкет."] },
    lean: { arch: ["Порожній казан. Завтра полюватимемо завзятіше.", "Пасок на дірку тугіше. Бувало й гірше."], mage: ["Мені снитиметься хліб. Це безкоштовно.", "Голодна ніч. Принаймні зорі щедрі."] },
    tired: { arch: ["Ноги віддали все. Вогонь би не завадив.", "Треба зупинитися, поки не наробили помилок."], mage: ["У моїх ступнях є думка, і вона недобра.", "Знайдіть місце, будь-яке. Інакше засну стоячи."] },
    rank: { arch: ["Гільдія нарешті нас помітила.", "Вищий ранг — більша халепа."], mage: ["Новий ранг! Запишу десь офіційно.", "Ми дряпаємося вгору. Обережно з падінням."] },
    town: { arch: ["У натовпі тримай гаманець.", "Забагато вікон."], mage: ["Тут у кожного своя історія. Хочу всі.", "Чуєте? Хліб. Справжній хліб."] },
  },
};
const PLAIN_PARTY = {
  en: { arch: ["Ask me again when we're off the open road.", "Hm. I'll think on it while I watch the trees."], mage: ["Good question. I need a fire and a quiet hour for it.", "Let me get back to you on that, I have a theory brewing."] },
  uk: { arch: ["Спитай ще раз, як зійдемо з відкритої дороги.", "Гм. Подумаю, поки стежу за лісом."], mage: ["Гарне питання. На нього треба вогнище й тиху годину.", "Дай подумати, в мене назріває теорія."] },
};
const kindOf = (m) => (m.type === "arch" || m.type === "mage" ? m.type : "arch");
const at = (list, n) => list[((n % list.length) + list.length) % list.length];
/** One plain bark: one companion's line for the cause, picked by `n`. */
export function plainBanter(cause, mates, lang, n) {
  if (!mates.length) return [];
  const m = at(mates, n);
  const table = PLAIN_BANTER[lang === "uk" ? "uk" : "en"][cause] || PLAIN_BANTER[lang === "uk" ? "uk" : "en"].walk;
  return [{ who: m.who, text: at(table[kindOf(m)], Math.floor(n / mates.length)) }];
}
export function plainParty(first, mates, lang, n) {
  const m = mates.find((x) => x.who === first) || mates[0];
  return m ? [{ who: m.who, text: at(PLAIN_PARTY[lang === "uk" ? "uk" : "en"][kindOf(m)], n) }] : [];
}
// Who answers the leader first: a companion named in the line, else the one whose trade the line touches (the archer
// for roads, tracks and fights, the mage for old places, magic and lore), else the one who spoke less lately.
const TRADE = {
  arch: /road|track|trail|hunt|bow|arrow|fight|band|raider|beast|wolf|forest|wood|scout|watch|дорог|шлях|слід|стежк|полюв|лук|стріл|бій|бит|банд|розбійн|звір|вовк|ліс|розвід|варт/i,
  mage: /magic|spell|ruin|dungeon|ancient|book|lore|stars|curse|dream|ghost|rune|маг|чар|закля|руїн|підзем|давн|стар|книг|зор|зір|прокл|сон|сни|привид|руна|руни/i,
};
export function firstSpeaker(said, mates, history) {
  if (!mates.length) return null;
  const s = String(said || "").toLowerCase();
  const named = mates.find((m) => m.name && s.includes(m.name.toLowerCase().split(" ")[0]));
  if (named) return named.who;
  const byTrade = mates.filter((m) => TRADE[m.type] && TRADE[m.type].test(s));
  if (byTrade.length === 1) return byTrade[0].who;
  const spoke = (who) => (history || []).filter((h) => h.who === who).length;
  return mates.slice().sort((a, b) => spoke(a.who) - spoke(b.who))[0].who;
}

// ---------- a text quest ----------
// The page builds the manifest with the quest plugin's code (`makeManifest`) and sends it here; this plugin only words
// it. The answer goes back raw: the quest plugin parses it strictly and walks every path (`acceptQuest`), and the page
// uses the plain quest when that fails. Nothing in the prompt is cut to fit: a manifest whose prompt passes the budget
// is refused, and the plain quest is used.
const QID = /^[a-z][a-z0-9_]{0,23}$/;
// A live run on 2026-12-10 (DeepSeek V4.1 Flash) answered {"roll": id} for a dice slot when the legend only named the
// outcomes: the legend shows each "next" as JSON.
const MODES_LEGEND = `How a slot resolves, and the exact "next" its choice must have:
- [once]: "next": {"done": "<id>"}
- [dice]: "next": {"miss": "<id>", "nobut": "<id>", "yesbut": "<id>", "full": "<id>"} (failure, failure with a gain, success with a cost, full success; the ids may repeat)
- [fight]: "next": {"win": "<id>", "withdraw": "<id>", "lose": "<id>"}`;
const MODE_WORD = { done: "once", roll: "dice", battle: "fight" };
const list = (a) => (Array.isArray(a) ? a.filter((f) => QID.test(String(f))).join(", ") : "");
function needsWord(n) {
  if (!n || typeof n !== "object") return "";
  const parts = [];
  if (list(n.all)) parts.push(`has all of: ${list(n.all)}`);
  if (list(n.any)) parts.push(`has one of: ${list(n.any)}`);
  if (list(n.not)) parts.push(`has none of: ${list(n.not)}`);
  return parts.length ? `Usable only if the party ${parts.join("; ")}.` : "";
}
function effectWord(e) {
  if (!e || typeof e !== "object") return "";
  const parts = [];
  const coins = Number(e.coins) || 0;
  if (coins > 0) parts.push("coins gained");
  if (coins < 0) parts.push("coins lost");
  if ((Number(e.hp) || 0) < 0) parts.push("a wound");
  if ((Number(e.hp) || 0) > 0) parts.push("some health back");
  if ((Number(e.xp) || 0) > 0) parts.push("experience");
  if ((Number(e.minutes) || 0) > 0) parts.push("time lost");
  if (e.record === "clue") parts.push("a clue to a place");
  // the currencies of a quest assembled from blocks
  if ((Number(e.mateHp) || 0) < 0) parts.push("a companion hurt");
  const way = (n, up, down) => ((Number(n) || 0) > 0 ? up : (Number(n) || 0) < 0 ? down : "");
  parts.push(way(e.bond, "the companion's trust grows", "the companion's trust falls"), way(e.giver, "the asker's trust grows", "the asker's trust falls"), way(e.standing, "the place's goodwill grows", "the place's goodwill falls"), way(e.item, "an item found", "an item lost"));
  if ((Number(e.tick) || 0) > 0) parts.push("time runs short");
  if (list(e.set)) parts.push(`marks ${list(e.set)}`);
  return parts.filter(Boolean).join(", ");
}
// One line per slot: what it is, how it resolves, what it costs and needs, what each outcome does.
export function questSlots(manifest) {
  const acts = manifest && typeof manifest.actions === "object" ? manifest.actions : {};
  const ends = manifest && typeof manifest.endings === "object" ? manifest.endings : {};
  const lines = [MODES_LEGEND, "Action slots:"];
  for (const [id, a] of Object.entries(acts).slice(0, 30)) {
    if (!QID.test(id) || !a || !MODE_WORD[a.mode]) continue;
    const notes = [Number(a.cost?.coins) > 0 ? "Costs coins." : "", Number(a.cost?.minutes) > 0 ? "Takes time." : "", a.optOut ? "An opt-out: it may end the quest at once." : "", a.once ? "Once per quest." : "", needsWord(a.needs)];
    const outs = Object.entries(a.out || {}).map(([k, e]) => [k, effectWord(e)]).filter(([, w]) => w).map(([k, w]) => (a.mode === "done" ? w : `${k}: ${w}`));
    if (outs.length) notes.push(`Results: ${outs.join("; ")}.`);
    lines.push(`- ${id}: [${MODE_WORD[a.mode]}] ${field(a.label?.en || id, 80)} ${notes.filter(Boolean).join(" ")}`.trim());
  }
  lines.push("Ending slots (finish id: what the game gives at the end):");
  for (const [id, e] of Object.entries(ends).slice(0, 6)) {
    if (!QID.test(id)) continue;
    lines.push(`- ${id}: ${effectWord(e?.effects) || "nothing"}. ${needsWord(e?.needs)}`.trim());
  }
  return lines.join("\n");
}
const acts0 = (m) => (m && typeof m.actions === "object" ? m.actions : {});
// The words of a quest whose graph code already holds (variant A): the model sees each scene's facts, each
// choice's meaning and where it leads, and writes only the text. No prose is shown: given placeholder prose, a live run
// copied it back (bounds instead of examples). The quest plugin's `applyWords` puts the words over
// the graph.
function leadsTo(next) {
  const by = {};
  for (const [k, v] of Object.entries(next || {})) (by[v] = by[v] || []).push(k);
  const parts = Object.entries(by).map(([to, ks]) => (ks.length === 1 && ks[0] === "done" ? to : `${ks.join("/")}: ${to}`));
  return parts.join("; ");
}
export function questWordsAsk(st, grid, words, manifest, brief, placeId) {
  const at = st.party.at;
  const ground = TERRAIN[grid.rows[at[1]] && grid.rows[at[1]][at[0]]] || "open ground";
  const place = placeOf(st, String(placeId || ""));
  const acts = acts0(manifest);
  const ends = manifest && typeof manifest.endings === "object" ? manifest.endings : {};
  const lines = [
    "Write the words of a short text quest for this place and these people. The game's code holds the quest's shape: the scenes, the choices, where each choice leads and every result. You write only the text.",
    `Situation: ${field(manifest.premise || "a small trouble on the road", 400)} Ground: ${ground}, time: ${timeOfDay(st.clock.t)}.${place ? ` Nearby: ${placeName(words, place)}.` : ""}`,
    `The party: ${partyWords(st)}. ${genderLine(st)} ${NO_DATES}`,
    "The quest's bounds. Each scene with its facts, then its choices as: action id [once or dice]: what the party does -> where it leads (for a dice choice, by result: miss, nobut, yesbut, full):",
  ];
  for (const s of (brief.scenes || []).slice(0, 14)) {
    lines.push(`scene ${s.id}: ${text(s.facts, 300)}`);
    for (const c of s.choices || []) {
      const a = acts[c.action] || {};
      lines.push(`  - ${c.action} [${a.mode === "roll" ? "dice" : a.mode === "battle" ? "fight" : "once"}]: ${text(a.label?.en || c.action, 80)} -> ${leadsTo(c.next)}`);
    }
  }
  for (const e of (brief.endings || []).slice(0, 6)) lines.push(`ending ${e.id} (gives: ${effectWord(ends[e.finish]?.effects) || "nothing"}): ${text(e.facts, 300)}`);
  lines.push(`Rules:
- Facts are notes, not text: write every scene, label and ending as your own sentences. Say what the facts say, add colour, a name or a detail that fits the place, the ground and the time, and add nothing that changes what happens.
- Write natural, grammatical sentences; read each one again before you answer.
- A scene reached by several choices or dice results must read true for each of them.
- Say nothing about costs, dice or numbers, and promise nothing an ending does not give.
- Scene and ending text: two to four sentences, at most 500 characters. A label: what the party does, at most 72 characters.
JSON shape, every scene, label and ending above:
{"scenes": {"<scene id>": {"text": "", "labels": {"<action id>": ""}}}, "endings": {"<ending id>": ""}}`);
  return lines.join("\n");
}

export function questAsk(st, grid, words, manifest, placeId) {
  const at = st.party.at;
  const ground = TERRAIN[grid.rows[at[1]] && grid.rows[at[1]][at[0]]] || "open ground";
  const place = placeOf(st, String(placeId || ""));
  const [lo, hi] = Array.isArray(manifest.decisions) ? manifest.decisions : [3, 5];
  return [
    "Write a short text quest as one JSON object. The game's code runs it: it rolls the dice, checks what the party can do, charges costs and gives every result. You write the scenes and connect the slots below. Never invent numbers, items, rewards or results that the slots do not give.",
    `Situation: ${field(manifest.premise || "a small trouble on the road", 400)} Ground: ${ground}, time: ${timeOfDay(st.clock.t)}.${place ? ` Nearby: ${placeName(words, place)}.` : ""}`,
    `The party: ${partyWords(st)}. ${genderLine(st)} ${NO_DATES}`,
    questSlots(manifest),
    `Rules:
- Keep it small: ${lo + 1} to ${Math.min(14, hi * 2)} scenes (never more than 14) and 3 to 6 endings. Branches meet again: several choices may lead to the same scene. Each scene has 2 to 4 choices, each a different action slot. A slot may appear in several scenes. An ending has no choices.
- A choice leads straight to a scene or an ending. Do not make a scene for a dice result: most dice results lead to the same next scene, and the text there must fit every result.
- Every route from the start to an ending makes ${lo} to ${hi} choices; only a route through an opt-out may be shorter. Count the choices on the longest route before you answer.
- In every scene at least two choices must stay usable on every route that reaches it: pair a choice with a condition, and a choice that costs coins (a poor party cannot take it), with one that has neither.
- A choice that needs a mark can only be usable after a slot that gives that mark. An ending must give what fits the route that reaches it.
- "action" is one action slot id exactly as listed above (for example "${Object.keys(acts0(manifest))[0] || "go"}"), with nothing added; an ending id is never an action.
- No loops: a choice leads only to a scene listed after its own scene in "scenes", or to an ending. Every scene and every ending must be reachable.
- Scene and ending text: two to four sentences, at most 500 characters. A label: what the party does, at most 72 characters. Text that several routes reach must be true for each of them; say nothing about costs, dice or numbers.
- Ids: lowercase letters, digits and _, starting with a letter. Each ending names one ending slot in "finish". Use only the keys shown below: no notes or comments.
JSON shape:
{"v": 1, "start": "<scene id>", "scenes": [{"id": "", "text": "", "choices": [{"action": "<a [once] slot>", "label": "", "next": {"done": "<scene or ending id>"}}, {"action": "<a [dice] slot>", "label": "", "next": {"miss": "<id>", "nobut": "<id>", "yesbut": "<id>", "full": "<id>"}}]}], "endings": [{"id": "", "text": "", "finish": "<ending slot>"}]}`,
  ].join("\n");
}

// ---------- a quest assembled from blocks, told step by step (variant C) ----------
// The quest plugin's `assembleQuest` holds the graph, every choice and every result; the model tells it in three kinds
// of call: a premise (who asks, what is wrong, the hidden truth), one call per scene in the brief's order (its text,
// its labels and a beat that later scenes read), and one for the endings with a line for the person's card. Each call
// has a fixed budget and a plain answer in code: a failed call keeps the code's words for that piece only.
const GEN_BLOCK = {
  hook: "the request", probe: "looking for traces", twist: "a turn", find: "a find", bargain: "a bargain", question: "questioning someone",
  judge: "a judgement", mate_word: "a companion speaks up", helper: "an offer of help", obstacle: "an obstacle", sneak: "getting in unseen",
  ambush: "an ambush", split: "the party splits", check: "the decisive moment", setback: "a setback", sacrifice: "a sacrifice",
};
const GEN_ENDING = { win: "the matter is done well", part: "only part is saved", fail: "it slips away", refused: "the party walked away at the start", dark: "the party took the gain for themselves" };
const GEN_MODE = { roll: "dice", done: "once", battle: "fight" };
// `withTime` false after the first scene: a live run opened nearly every scene with the dawn
function genSituation(st, grid, words, placeId, withTime = true) {
  const at = st.party.at;
  const ground = TERRAIN[grid.rows[at[1]] && grid.rows[at[1]][at[0]]] || "open ground";
  const place = placeOf(st, String(placeId || ""));
  return `Ground: ${ground}${withTime ? `, time: ${timeOfDay(st.clock.t)}` : ""}.${place ? ` Nearby: ${placeName(words, place)}, a ${place.kind}.` : ""}`;
}
// The party of a quest prompt, from the companions the page sends: none means the traveller is alone, never the old
// stop-gap pair (an empty party still read "the archer watches her hands; the mage watches her eyes").
function genParty(mates, st = null) {
  const named = mates.map((m) => `${m.name} (${MATE_TYPE[m.type] || "companion"})`);
  if (!named.length) return `The party: ${LONE}. ${genderLine(st)} ${NO_DATES}`;
  return `The party: a traveller with ${named.join(" and ")}; the companions stand with the traveller and are never the culprit, the trouble or its owner. No other companion appears. ${genderLine(st)} ${NO_DATES}`;
}
const genScenes = (brief) => (brief && Array.isArray(brief.scenes) ? brief.scenes.slice(0, 20) : []);
// the scenes that lead straight to `id`, and every scene that can come before it, in the brief's order
function genBefore(brief, id) {
  const scenes = genScenes(brief);
  const into = new Map();
  for (const s of scenes) for (const c of s.choices || []) for (const to of Object.values(c.next || {})) {
    if (!into.has(to)) into.set(to, new Set());
    into.get(to).add(s.id);
  }
  const seen = new Set();
  const stack = [...(into.get(id) || [])];
  while (stack.length) {
    const s = stack.pop();
    if (seen.has(s)) continue;
    seen.add(s);
    stack.push(...(into.get(s) || []));
  }
  return { direct: [...(into.get(id) || [])], before: scenes.map((s) => s.id).filter((s) => seen.has(s)) };
}
function premiseLines(p) {
  if (!p || typeof p !== "object") return ["Premise: a small trouble on the road; invent the details."];
  const people = Array.isArray(p.people) ? p.people.map((x) => `${text(x.name, 40)} (${text(x.who, 80)})`).join("; ") : "";
  return [
    `Premise: "${text(p.title, 60)}". The one who asks: ${text(p.asker?.name, 40)}, ${text(p.asker?.who, 80)}. Trouble: ${text(p.trouble, 240)}`,
    `Hidden truth (comes out only step by step): ${text(p.truth, 240)}`,
    ...(people ? [`Other people: ${people}.`] : []),
    ...(p.place ? [`Where: ${text(p.place, 80)}.`] : []),
  ];
}
const choiceLine = (m, c) => {
  const a = (m.actions || {})[c.action] || {};
  const outs = Object.entries(a.out || {}).map(([k, e]) => [k, effectWord(e)]).filter(([, w]) => w).map(([k, w]) => (a.mode === "done" ? w : `${k}: ${w}`));
  const ends = [...new Set(Object.values(c.next || {}))].filter((to) => GEN_ENDING[to]);
  const skill = a.mode === "roll" && /^[a-z]{2,16}$/.test(String(a.skill || "")) ? `, ${a.skill}` : "";
  return `- ${c.action} [${GEN_MODE[a.mode] || "once"}${skill}]: ${text(c.intent || a.intent || c.action, 120)}${outs.length ? `. Results: ${outs.join("; ")}` : ""}${ends.length ? `. May end the quest: ${ends.join(", ")}` : ""}`;
};
// ---------- a quest designed by a model in layers ----------
// One call designs the whole quest when the player takes a job: first the giver's own persona (card and what they know
// of the player), then a game master who invents the errand freely within a shape of layers. Every word the model
// picks comes from closed lists (copies of the quest plugin's: plugins cannot import); the quest plugin's
// `cleanDesign` and `layeredQuest` check it and set every number. Later calls narrate one layer at a time, after the
// player's choice, from what code decided.
export const DESIGN = {
  approaches: ["scouting", "survival", "hunting", "taming", "healing", "herbalism", "oratory", "intimidation", "deceit", "haggling", "leadership", "tactics", "stealth", "thievery", "evasion", "lore", "bestiary", "rites", "arcana"],
  stakes: { time: "time lost", coins: "coins", wound: "a wound", mate_wound: "a companion is hurt", giver_trust: "the giver's trust", standing: "the village's goodwill", item_lost: "something they carry", item_gained: "they may find something", clue: "nothing, but it may turn up a clue" },
  gives: { clue: "a clue found", truth: "the truth told", deal: "a deal struck", ally: "someone helps them", inside: "a way in", won: "someone won over", mate_way: "a companion's own way", opened: "a door opened", heard: "they heard the story", lead: "a lead", wary: "they are on guard", honest: "they acted honestly", owed: "someone owes them" },
  risks: { shaken: "shaken", tired: "worn out", noticed: "they were noticed", suspected: "they are suspected", sour: "someone turned sour", rift: "a quarrel in the party", closed: "a door shut" },
};
const listOf = (o) => Object.entries(o).map(([k, v]) => `${k} (${v})`).join(", ");
// the catalogue land lets a fetch or find job's thing be from, sent by the page: plain item ids, at most 48
const bringOf = (job) => {
  const l = Array.isArray(job && job.bring) ? job.bring.filter((x) => typeof x === "string" && /^[a-z]{2,20}$/.test(x)).slice(0, 48) : [];
  return l.length ? l : null;
};
export function questDesignAsk(st, grid, words, giver, card, known, job, decisions, mates) {
  const c = card || {};
  const name = personName(words, giver);
  const place = placeOf(st, String(job.place || ""));
  const where = place ? placeName(words, place) : "a nearby village";
  return [
    `Part one, the one who asks. Be ${name}, ${text(roleOf(giver, st), 30)}. Look: ${field(c.look || "-", 100)} Manner: ${field(c.manner || (giver.traits || []).join(", "), 100)} Wants: ${field(c.wants || "-", 100)} Speech: ${field(c.speech || "plain", 80)}${c.fears ? ` Fears: ${field(c.fears, 80)}` : ""}${c.backstory ? ` Background: ${field(c.backstory, 160)}` : ""}`,
    known ? `What you know of the player: ${text(known, 400)}` : "",
    `You asked the player for help: "${text(job.title, 60)}". In your words: ${text(job.trouble, 240)} What you do not know and they will find out: ${text(job.truth, 240)} You sent them to ${where}.`,
    `Part two, the game master. Step out of the role and invent this errand as a text quest, freely: whom and what the party meets in ${where}, what goes wrong, how the truth comes out. It must feel like ${name}'s own trouble.`,
    ...designRules(st, grid, words, name, decisions, mates, true, bringOf(job)),
  ].filter(Boolean).join("\n");
}
// A stranger's quest designed in layers: someone met on the road, or who posted a contract on the guild's
// board, whom the premise step invented (`premise`: title, asker, trouble, truth). No card and no memory: the premise is
// all there is of them, and with no person behind it there is no trust to lose.
export function questStrangerDesignAsk(st, grid, words, premise, placeId, board, decisions, mates) {
  const name = text(premise.asker.name, 40);
  const place = placeOf(st, String(placeId || ""));
  const where = place ? placeName(words, place) : "the road";
  return [
    `Part one, the one who asks: ${name}, ${text(premise.asker.who, 80) || "a local"}. ${board ? `They posted a job on the adventurers' guild board; the party took the contract and has come to them at ${where}.` : `They stopped the party on the road near ${where}.`} The trouble, in their words: "${text(premise.title, 60)}": ${text(premise.trouble, 240)} What they do not know and the party will find out: ${text(premise.truth, 240)}`,
    `Part two, the game master. Invent this as a text quest, freely: whom and what the party meets, what goes wrong, how the truth comes out. It must feel like ${name}'s own trouble.`,
    ...designRules(st, grid, words, name, decisions, mates, false, null),
  ].filter(Boolean).join("\n");
}
// The shape and rules of a layered design, the same for a job and a stranger. `giverTrust`: whether a person stands
// behind the quest whose trust can be lost (a stranger has none, so the stake is not offered).
function designRules(st, grid, words, name, decisions, mates, giverTrust, bring) {
  const [lo, hi] = Array.isArray(decisions) ? decisions : [3, 5];
  const stakes = giverTrust ? DESIGN.stakes : Object.fromEntries(Object.entries(DESIGN.stakes).filter(([k]) => k !== "giver_trust"));
  return [
    `Situation: ${genSituation(st, grid, words, null)}`,
    genParty(mates, st),
    `Shape: layers of choices, then a final layer. Every route has ${lo} to ${hi} choices in all, the final one included. A layer: a scene of two or three sentences and two or three options. A layer may stand only on the routes where the layer just before gave or risked a flag ("only_if"), and the layer after it may be its "otherwise", for the other routes: use it for "if they were noticed, then ..." and for "not this, but that". A layer with "only_if" counts only on the routes that pass it, so write at least ${Math.max(1, lo - 1)} layers without "only_if": every route walks those. "otherwise" is true or false on the layer after a conditional one, never a layer of its own.`,
    `An option: "label", what the party does, a short phrase in the infinitive (for example "Піти слідом", "Follow the tracks"); "approach", the skill it tests, one of ${DESIGN.approaches.join(", ")}, or "none" for a sure step; "stake", what it puts at risk, one of: ${listOf(stakes)}; "gives", a flag it earns when it works, or null, one of: ${listOf(DESIGN.gives)}; "risks", a flag it brings when it goes wrong, or null, one of: ${listOf(DESIGN.risks)}; "needs", a flag an earlier layer gives, or null. Only an option of the first layer may have "refuse": true (they walk away). The stake is what going wrong costs: make most stakes something real (a wound, coins, ${giverTrust ? "the giver's trust, " : ""}the village's goodwill, a thing they carry); time is the mildest, for at most one option of a layer. A failed roll costs something real even when its stake is time.`,
    `The final layer: a scene and two or three options, each with "kind": risk (the decisive try, with an approach), safe (save what can still be saved) or dark (take the gain at others' cost; leave it out when it does not fit). What the party earned or lost on the way helps or hinders the decisive try.`,
    bring ? `You want one thing brought back to you; "bring" is what it is, one of: ${bring.join(", ")}. The endings may name it.` : "",
    `Endings: one or two sentences each: win, part, fail, and dark when there is a dark option.`,
    `Rules:
- Code sets every number and decides every result: name no sum, no dice, no chance.
- Keep ${name}'s name and the truth; invent other names. Small and local: a village matter.
- title: at most 60 characters; premise: what the quest is about, at most 300; a scene: at most 500; a label: at most 72.
JSON shape:
{"title": "", "premise": "", "layers": [{"scene": "", "only_if": null, "otherwise": false, "options": [{"label": "", "approach": "scouting", "stake": "wound", "gives": null, "risks": null, "needs": null}]}], "final": {"scene": "", "options": [{"label": "", "approach": "tactics", "kind": "risk"}]}, "endings": {"win": "", "part": "", "fail": "", "dark": ""}${bring ? ', "bring": ""' : ""}}`,
  ];
}
// The design as it came, if it has the shape: the quest plugin checks every word of it.
export function designOf(j) {
  if (!j || typeof j !== "object" || !Array.isArray(j.layers) || !j.final || typeof j.final !== "object") return null;
  const s = JSON.stringify(j);
  return s.length <= 24576 && j.layers.length <= 16 ? JSON.parse(s) : null;
}
const BAND_WORD = { miss: "it failed badly", nobut: "it did not work", yesbut: "it worked, at a price", full: "it worked well", done: "they did it", win: "they won the fight", withdraw: "they drew back", lose: "they lost the fight" };
const CHANGE_WORD = { hurt: "they were hurt", mate: "a companion was hurt", paid: "it cost them coins", lostCoins: "they lost coins", gotCoins: "they gained coins", trustDown: "the one who asked trusts them less", trustUp: "the one who asked trusts them more", standDown: "the village thinks less of them", standUp: "the village thinks better of them", itemOut: "they lost something they carried", itemIn: "they found something", time: "it took time" };
const ENDING_WORD = { win: "the task is done, and done well", part: "partly done: the worst was avoided, not all was saved", fail: "it failed", refused: "the party refused and walked on", dark: "the party took the gain for themselves at others' cost" };
// `story`: what code decided so far, oldest first ({ scene, chose, result, changed, flags }); `next`: the scene the
// party now stands at ({ scene, options }) or `ending`: { id, text }.
export function questLayerAsk(st, grid, words, quest, giver, story, next, ending, mates) {
  // the last six steps: each names its scene briefly, the choice and what code decided
  const steps = (Array.isArray(story) ? story : []).slice(-6).map((x) => {
    const changed = (Array.isArray(x.changed) ? x.changed : []).map((k) => CHANGE_WORD[k]).filter(Boolean);
    const flags = (Array.isArray(x.flags) ? x.flags : []).map((f) => DESIGN.gives[f] || DESIGN.risks[f]).filter(Boolean);
    const what = [...changed, ...flags].slice(0, 5);
    return `- ${text(x.scene, 120)} They chose: "${text(x.chose, 72)}": ${BAND_WORD[x.result] || "they did it"}${what.length ? `; ${what.join("; ")}` : ""}.`;
  });
  return [
    "Narrate one step of a text quest. The game's code has decided what happened; you tell it.",
    `Quest: "${text(quest.title, 60)}". ${text(quest.premise, 300)}${giver ? ` The one who asked: ${text(giver, 40)}.` : ""}`,
    `Situation: ${genSituation(st, grid, words, null, false)}`,
    genParty(mates, st),
    steps.length ? `What happened so far, oldest first:\n${steps.join("\n")}` : "Nothing has happened yet.",
    next ? `Now they come to this (a draft written before the choice: where it assumes a choice or a result that did not happen, follow what happened): ${text(next.scene, 500)} The options the player will see: ${(Array.isArray(next.options) ? next.options : []).slice(0, 3).map((o) => `"${text(o, 72)}"`).join(", ")}.`
      : `The quest ends: ${ENDING_WORD[ending && ending.id] || "it is over"}.${ending && ending.text ? ` The plan for this ending: ${text(ending.text, 400)}` : ""}`,
    `Rules:
- Open with what came of the last choice, exactly as decided: do not soften a failure or add a success.
- ${next ? "Then lead into the scene; do not tell how the options will end." : "Then close the story; promise nothing the ending does not give."}
- Two to four sentences, at most 500 characters. No numbers, no dice. Keep the names.
JSON shape:
{"text": ""}`,
  ].join("\n");
}
// `avoid`: names and titles of recent quests (the page's), so the model does not hand out the same asker again: a live
// run named five of six askers Hanna
export function questPremiseAsk(st, grid, words, manifest, brief, placeId, mates, giver, avoid, board = false) {
  const scenes = genScenes(brief);
  const [lo, hi] = Array.isArray(manifest.decisions) ? manifest.decisions : [3, 5];
  const taken = (Array.isArray(avoid) ? avoid : []).map((x) => text(x, 40)).filter(Boolean).slice(0, 12);
  const asker = giver ? `The one who asks is ${text(giver.name, 40)}, ${text(giver.who, 80)}: keep that name.` : `Invent the one who asks: a local person with a name.${taken.length ? ` Recent quests already used these names and titles; choose different ones and a different trouble: ${taken.join(", ")}.` : ""}`;
  return [
    "Invent the premise of a short text quest. The game's code already holds its shape: the scenes in order, every choice and every result. You give it a story: who asks, what is wrong, and a hidden truth that the scenes reveal step by step. Later calls write each scene from your premise.",
    `Situation: ${genSituation(st, grid, words, placeId)}`,
    genParty(mates, st),
    asker,
    // a board contract: the asker posted the job at the guild, and the party has come to them
    ...(board ? ["They posted this job on the adventurers' guild board in town; the party took the contract and has now come to them."] : []),
    `Size: ${text(manifest.size, 12)}, ${lo} to ${hi} choices on a route.${manifest.twist ? ` The turn in the middle is a ${text(manifest.twist, 12)}.` : ""}`,
    "Its scenes in order (block: notes):",
    ...scenes.map((s, i) => `${i + 1}. ${GEN_BLOCK[s.block] || text(s.block, 20)}: ${text(s.facts, 200)}`),
    `Possible endings: ${(brief.endings || []).map((e) => `${e.id} (${GEN_ENDING[e.id] || ""})`).join(", ")}.`,
    `Rules:
- Small and local: a village or road matter, not a kingdom's. The truth must fit every ending above.
- Say nothing about costs, dice or numbers. Invent your own names.
- title: at most 60 characters; names: at most 40; "who": a few words, at most 80; trouble and truth: one or two sentences, at most 240 each; at most three other people.
JSON shape:
{"title": "", "asker": {"name": "", "who": ""}, "trouble": "", "truth": "", "people": [{"name": "", "who": ""}], "place": ""}`,
  ].join("\n");
}
// Ukrainian verbs a dice choice's label may start from, by skill (a live run wrote «Втішити … торгом» for
// haggling and coined words). Only the skills of the scene's own dice choices go into the prompt.
export const UK_SKILL_VERBS = {
  scouting: "розвідати, роздивитися, вистежити", survival: "пробратися, перечекати, вибратися", hunting: "вистежити, підстерегти, вполювати",
  taming: "приручити, заспокоїти звіра", healing: "перев'язати, підлікувати, виходити", herbalism: "назбирати трав, зварити відвар",
  oratory: "умовити, переконати, заговорити до", intimidation: "залякати, пригрозити, натиснути на", deceit: "обдурити, збрехати, вдати",
  haggling: "поторгуватися, сторгуватися, збити ціну", leadership: "повести за собою, зібрати людей, підбадьорити",
  tactics: "обійти, влаштувати засідку, розставити людей", stealth: "прокрастися, підкрастися, сховатися",
  thievery: "поцупити, витягти нишком, відімкнути", evasion: "ухилитися, вислизнути, відскочити", lore: "пригадати, розтлумачити, прочитати знаки",
  bestiary: "розпізнати звіра, знайти слабке місце", rites: "провести обряд, освятити, замовити", arcana: "сплести чари, розгадати закляття",
};
const ukVerbLines = (st, manifest, s) => {
  if (!st || st.lang !== "uk") return [];
  const skills = [...new Set((s.choices || []).map((c) => (manifest.actions || {})[c.action]).filter((a) => a && a.mode === "roll").map((a) => String(a.skill || "")))];
  const lines = skills.filter((k) => UK_SKILL_VERBS[k]).map((k) => `- ${k}: ${UK_SKILL_VERBS[k]}`);
  return lines.length ? ["Words for the dice labels: start from a verb for its skill, or a plain one of the same meaning:", ...lines] : [];
};
export function questSceneAsk(st, grid, words, manifest, brief, sceneId, premise, beats, mates) {
  const s = genScenes(brief).find((x) => x.id === sceneId);
  if (!s) return null;
  const { direct, before } = genBefore(brief, sceneId);
  const said = before.map((id) => (beats && typeof beats[id] === "string" ? text(beats[id], 140) : "")).filter(Boolean).slice(-6);
  return [
    "Write one scene of a text quest. The game's code holds the scene's choices and every result; you write the scene's text, a label for each choice, and a beat: one line that says what this scene adds, for the scenes after it.",
    ...premiseLines(premise),
    `Situation: ${genSituation(st, grid, words, null, !before.length)}${before.length ? " The first scene has set the time of day: do not open with it or with the weather again." : ""}`,
    genParty(mates, st),
    said.length ? `Story so far (scenes that can come before this one):\n${said.map((b) => `- ${b}`).join("\n")}` : "This is the first scene.",
    ...(direct.length > 1 ? [`The party can reach this scene from ${direct.length} earlier scenes or results: the text must be true for each.`] : []),
    `This scene: ${GEN_BLOCK[s.block] || text(s.block, 20)}. Notes: ${text(s.facts, 300)}`,
    "Its choices (action id [how it resolves]: what the party does):",
    ...(s.choices || []).map((c) => choiceLine(manifest, c)),
    ...ukVerbLines(st, manifest, s),
    `Rules:
- The notes are not text: write your own sentences that fit the premise, the place and the time. Keep the premise's names.
- Reveal the hidden truth only as far as these notes allow; add nothing that changes what happens.
- Say nothing about costs, dice or numbers. A dice choice's label says what the party tries, never how it ends, and fits the skill named in its brackets.
- Every label is a short phrase in the infinitive, what the party does (for example "Піти слідом", "Follow the tracks").
- Use common words; never coin one.
- text: two to five sentences, at most 500 characters: what the party sees and hears, and what the people say. A label: at most 72 characters. beat: at most 140 characters.
JSON shape:
{"text": "", "labels": {${(s.choices || []).map((c) => `"${c.action}": ""`).join(", ")}}, "beat": ""}`,
  ].join("\n");
}
export function questEndingsAsk(st, grid, words, manifest, brief, premise, beats) {
  const ends = (brief && Array.isArray(brief.endings) ? brief.endings : []).slice(0, 6);
  const said = genScenes(brief).map((s) => (beats && typeof beats[s.id] === "string" ? text(beats[s.id], 140) : "")).filter(Boolean).slice(0, 16);
  const slots = manifest && typeof manifest.endings === "object" ? manifest.endings : {};
  return [
    "Write the endings of a text quest, and for each a line that the people of this place would say about the party afterwards. The game's code has decided what each ending gives.",
    ...premiseLines(premise),
    `Situation: ${genSituation(st, grid, words, null)}`,
    said.length ? `What the scenes told:\n${said.map((b) => `- ${b}`).join("\n")}` : "",
    "Endings (id: what it means; what the game gives):",
    ...ends.map((e) => `- ${e.id}: ${GEN_ENDING[e.id] || text(e.facts, 120)}; gives: ${effectWord(slots[e.id]?.effects) || "nothing"}`),
    `Rules:
- An ending may bring the hidden truth out where it fits; promise nothing the ending does not give, and name no numbers.
- An ending: two to four sentences, at most 500 characters. A line: what people retell about the travellers, in the third person, at most 120 characters.
JSON shape:
{"endings": {${ends.map((e) => `"${e.id}": ""`).join(", ")}}, "lines": {${ends.map((e) => `"${e.id}": ""`).join(", ")}}}`,
  ].filter(Boolean).join("\n");
}
// The answers, cut to their bounds; null when nothing usable came back. Prose over its bound is cut after its last whole
// sentence (a live run, ended a scene in the middle of one).
export function sentenceCut(s, max) {
  const t = text(s, 4000);
  if (t.length <= max) return t;
  const head = t.slice(0, max);
  let end = -1;
  for (const m of head.matchAll(/[.!?…]["»”]?(?=\s|$)/g)) end = m.index + m[0].length;
  return end >= max / 2 ? head.slice(0, end) : head;
}
export function cleanPremise(j) {
  if (!j || typeof j !== "object") return null;
  const title = text(j.title, 60), trouble = sentenceCut(j.trouble, 240), truth = sentenceCut(j.truth, 240);
  const name = text(j.asker && j.asker.name, 40);
  if (!title || !trouble || !truth || !name) return null;
  const people = (Array.isArray(j.people) ? j.people : []).filter((x) => x && text(x.name, 40)).slice(0, 3).map((x) => ({ name: text(x.name, 40), who: text(x.who, 80) }));
  return { title, asker: { name, who: text(j.asker.who, 80) }, trouble, truth, people, place: text(j.place, 80) };
}
export function cleanScene(j, brief, sceneId) {
  const s = genScenes(brief).find((x) => x.id === sceneId);
  if (!s || !j || typeof j !== "object") return null;
  const out = { text: sentenceCut(j.text, 600), labels: {}, beat: sentenceCut(j.beat, 140) };
  const labels = j.labels && typeof j.labels === "object" ? j.labels : {};
  for (const c of s.choices || []) {
    const l = text(labels[c.action], 72);
    if (l) out.labels[c.action] = l;
  }
  return out.text || Object.keys(out.labels).length ? out : null;
}
export function cleanEndings(j, brief) {
  if (!j || typeof j !== "object") return null;
  const out = { endings: {}, lines: {} };
  for (const e of (brief && Array.isArray(brief.endings) ? brief.endings : []).slice(0, 6)) {
    const t = sentenceCut(j.endings && j.endings[e.id], 600);
    const l = sentenceCut(j.lines && j.lines[e.id], 120);
    if (t) out.endings[e.id] = t;
    if (l) out.lines[e.id] = l;
  }
  return Object.keys(out.endings).length ? out : null;
}
// The plain premise when the call fails: the scenes keep the code's words, which need none.
export const plainPremise = (lang) =>
  lang === "uk"
    ? { title: "Прохання в дорозі", asker: { name: "місцевий", who: "той, хто просить допомоги" }, trouble: "Тут сталася біда, і самим не впоратися.", truth: "", people: [], place: "" }
    : { title: "A request on the road", asker: { name: "a local", who: "someone asking for help" }, trouble: "Something has gone wrong here, and they cannot mend it alone.", truth: "", people: [], place: "" };

// ---------- cleaning ----------
function cleanWorld(j, st) {
  if (!j || typeof j !== "object") return null;
  const out = { province: null, places: {}, people: {}, band: null };
  const pr = j.province || {};
  if (text(pr.name, 60)) out.province = { name: text(pr.name, 60), blurb: text(pr.blurb, 320) };
  for (const p of st.places) {
    const w = j.places && j.places[p.id];
    if (w && text(w.name, 50)) out.places[p.id] = { name: text(w.name, 50), words: text(w.words, 300) };
  }
  for (const n of st.people) {
    const w = j.people && j.people[n.id];
    if (w && text(w.name, 60)) out.people[n.id] = { name: text(w.name, 60), line: text(w.line, 200) };
  }
  if (j.band && text(j.band.name, 60)) out.band = { name: text(j.band.name, 60), line: text(j.band.line, 200) };
  // thin answers are not worth keeping: at least the province and half the places must be named
  if (!out.province || Object.keys(out.places).length < Math.ceil(st.places.length / 2)) return null;
  return out;
}
// `fears` and `backstory` come only from an accepted Fill empty draft; the card call never asks for them
const cleanCard = (j) => (j && text(j.look, 240) && text(j.manner, 240) ? { look: text(j.look, 240), manner: text(j.manner, 240), wants: text(j.wants, 240), secret: text(j.secret, 240), speech: text(j.speech, 80), ...(text(j.fears, 240) ? { fears: text(j.fears, 240) } : {}), ...(text(j.backstory, 600) ? { backstory: text(j.backstory, 600) } : {}) } : null);

// Copied from plugins/land/plugin.js at c7f7a3f253909388b41895bf3a15c49a800b4142.
export const SHAPE = {
  side: ["n", "s", "e", "w", "ne", "nw", "se", "sw", "center"],
  mountains: ["none", "few", "some", "many"],
  water: ["none", "lake", "sea"],
  forest: ["sparse", "normal", "dense"],
  wetness: ["dry", "normal", "wet"],
  hills: ["few", "normal", "many"],
};
export function cleanShape(raw) {
  if (!raw || typeof raw !== "object") return null;
  const pick = (k, list, d) => (list.includes(raw[k]) ? raw[k] : d);
  const out = {
    mountains: pick("mountains", SHAPE.mountains, "some"),
    mountainSide: pick("mountainSide", SHAPE.side, "center"),
    water: pick("water", SHAPE.water, "lake"),
    waterSide: pick("waterSide", SHAPE.side, "center"),
    forest: pick("forest", SHAPE.forest, "normal"),
    wetness: pick("wetness", SHAPE.wetness, "normal"),
    hills: pick("hills", SHAPE.hills, "normal"),
  };
  // the sea lies at an edge; a lake never sits in the range (a range on the sea's side stands back from the coast)
  if (out.water === "sea" && out.waterSide === "center") out.waterSide = "s";
  if (out.mountains !== "none" && out.water === "lake" && out.waterSide === out.mountainSide) out.waterSide = OPPOSITE[out.waterSide] || "s";
  return out;
}
const OPPOSITE = { n: "s", s: "n", e: "w", w: "e", ne: "sw", sw: "ne", nw: "se", se: "nw", center: "s" };
const SHAPE_PROMPT = `You sketch the land of a fantasy province for a strategy game. Code builds the map from your choices, so choose only from the lists.

Fields and their allowed values:
- mountains: none | few | some | many
- mountainSide: n | s | e | w | ne | nw | se | sw | center   (where the main range stands)
- water: none | lake | sea
- waterSide: n | s | e | w | ne | nw | se | sw | center   (a sea lies at an edge, never in the center)
- forest: sparse | normal | dense
- wetness: dry | normal | wet   (wet means marshes)
- hills: few | normal | many

Fit the choices to the player's idea of the world below. Answer with JSON only, with these seven fields and nothing else.

The player's idea:`;

// ---------- heard at the gate ----------
// Code picks what is talked about at a settlement's gate, only from what the party may already know: trouble at
// places it has found, work on the guild's board, what happened lately and what the party did. A hidden or unfound
// place is never named. The model only words the picked facts; nothing here gives XP or changes the world.
const RUMOUR_DAYS = 3; // how old an event may be and still be talked about
const mix = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  return (h ^ (h >>> 13)) >>> 0;
};
export function gateFacts(st, words, placeId) {
  const now = st.clock.t;
  const day = Math.floor(now / 1440);
  const known = new Map((st.places || []).filter((p) => p.found).map((p) => [p.id, p]));
  const name = (id) => placeName(words, known.get(id));
  const trouble = [...known.values()].filter((p) => p.trouble > now).map((p) => ({ k: "trouble", id: p.id, place: name(p.id) }));
  const jobs = ((st.guild && st.guild.board) || []).filter((c) => !c.taken && !c.done && c.due > now && known.has(c.target))
    .map((c) => ({ k: "job", job: c.kind, id: c.target, place: name(c.target) }));
  const lately = (st.log || []).filter((e) => e.t >= now - RUMOUR_DAYS * 1440);
  // a world with the DM hears of raids as the DM's facts that reached this place; an older world from the log
  const raids = st.dm ? [] : lately.filter((e) => (e.k === "raid" || e.k === "raidnight") && known.has(e.a)).map((e) => ({ k: "raid", id: e.a, place: name(e.a) }));
  const news = dmNews(st, words, placeId, known);
  const deeds = [];
  for (const e of lately) {
    if (e.k === "thanks" && known.has(e.a)) deeds.push({ k: "thanks", id: e.a, place: name(e.a) });
    else if (e.k === "done" || e.k === "contractpay") deeds.push({ k: "work" });
    else if (e.k === "fight" && (e.b === "full" || e.b === "yesbut")) deeds.push({ k: "fight" });
  }
  // one of each sort, the newest events first, in an order that changes with the day and the settlement
  const sorts = [trouble, raids.slice(-1), jobs, deeds.slice(-1)];
  const picked = [];
  const seen = new Set();
  // the DM's news first, newest first, at most two and of different kinds: it is how the far world reaches the player
  for (const f of news) {
    if (picked.length >= 2 || picked.some((x) => x.k === f.k)) continue;
    seen.add(f.id || f.k);
    picked.push(f);
  }
  sorts
    .map((list, i) => ({ list, at: mix(`${st.seed}|${placeId}|${day}|${i}`) }))
    .sort((a, b) => a.at - b.at)
    .forEach(({ list, at }) => {
      if (picked.length >= 3 || !list.length) return;
      const fact = list[at % list.length];
      const key = fact.id || fact.k;
      if (seen.has(key)) return;
      seen.add(key);
      picked.push(fact);
    });
  while (picked.length < 2) {
    const n = mix(`${st.seed}|${placeId}|${day}|quiet`) + picked.length;
    picked.push({ k: "quiet", n: n % 4 });
  }
  return picked;
}
// The DM's facts (land's `st.dm.facts`, the design notes) heard here: arrived, still talked of, not garbled. A twisted
// raid or burning names the village the talk got wrong (`reach.w`). A place the party has not found is never named:
// such a fact is not told here.
function dmNews(st, words, placeId, known) {
  const now = st.clock.t;
  const out = [];
  const facts = ((st.dm && st.dm.facts) || []).slice().sort((a, b) => b.t - a.t);
  for (const f of facts) {
    const r = f.reach && f.reach[placeId];
    if (!r || r.t > now || now > r.u || (f.k === "clue" && r.g)) continue;
    const who = (st.people || []).find((p) => p.id === f.who);
    const whoName = who ? personName(words, who) : "";
    const at = known.get(f.k === "clue" ? f.clue : r.w || f.where);
    const co = f.co ? (st.companies || []).find((c) => c.id === f.co) : null;
    const fact = { k: f.k, id: f.id, who: whoName, place: at ? placeName(words, at) : "", band: bandName(words, st), ...(f.good ? { good: f.good } : {}), ...(co ? { co: companyName(words, co) } : {}) };
    if ((f.k === "raid" || f.k === "burn" || f.k === "clue" || f.k === "delve" || f.k === "lairtaken" || ECON_RUMOURS.includes(f.k)) && !at) continue;
    if ((f.k === "burn" || f.k === "muster" || f.k === "hunt") && !whoName) continue;
    out.push(fact);
  }
  return out;
}
// The province economy's facts that reach a place as talk: a copy of land's ECON_FACT_KINDS, and the
// good names of land's GOOD_NAMES (plugins have no imports).
const ECON_RUMOURS = ["shortage", "glut", "tax_raise", "caravan_lost", "prosper", "relief", "extort", "pact"];
const GOOD_WORDS = {
  en: { grain: "grain", stock: "livestock", timber: "timber", ore: "ore", salt: "salt", cloth: "cloth", tools: "tools", arms: "arms", hides: "hides", luxury: "fine goods" },
  uk: { grain: "зерно", stock: "худоба", timber: "деревина", ore: "руда", salt: "сіль", cloth: "сукно", tools: "знаряддя", arms: "зброя", hides: "шкури", luxury: "дорогі товари" },
};
const goodWord = (lang, g) => GOOD_WORDS[lang][g] || GOOD_WORDS[lang].grain;
const RUMOUR_WORDS = {
  en: {
    shortage: (f) => `They say ${f.place} is short of ${goodWord("en", f.good)}, and the price has climbed.`,
    glut: (f) => `At ${f.place} ${goodWord("en", f.good)} goes for next to nothing, they say.`,
    tax_raise: (f) => `Word is, ${f.who || "the lord"} has raised the tax at ${f.place}.`,
    caravan_lost: (f) => `A caravan bound for ${f.place} never arrived, they say.`,
    prosper: (f) => `They say ${f.place} is doing well these days.`,
    relief: (f) => `${f.who || "The lord"} sent bread to ${f.place}, they say.`,
    extort: (f) => `They say ${f.who || "the lord"} squeezes ${f.place} hard.`,
    pact: (f) => `Word is, ${f.who || "the lord"} has made a pact.`,
    haul: (f) => `${f.place} will pay well for goods brought in.`,
    tax: (f) => `A lord wants the dues of ${f.place} collected.`,
    burn: (f) => `They say barns burned at ${f.place}, set alight on the word of ${f.who}.`,
    muster: (f) => `They say ${f.who} is gathering armed men.`,
    hunt: (f) => `Riders sent by ${f.who} chased the raiders back into the wilds, they say.`,
    delve: (f) => `They say ${f.co || "another company"} went down into ${f.place} and came back alive.`,
    lairtaken: (f) => `Word is, ${f.co || "another company"} cleared out a lair near ${f.place}.`,
    recruit: (f) => `Word is, ${f.band} are taking on new blades.`,
    swell: (f) => `They say ${f.band} have never been so many.`,
    clue: (f) => `A guild man swears there is something worth finding at ${f.place}.`,
    trouble: (f) => `They say there is trouble at ${f.place}.`,
    raid: (f) => `Raiders were at ${f.place} not long ago.`,
    carry: (f) => `The guild wants a load taken to ${f.place}.`,
    clear: (f) => `There is pay for whoever clears the way near ${f.place}.`,
    scout: (f) => `Someone wants eyes on ${f.place}.`,
    thanks: (f) => `At ${f.place} they still speak well of your company.`,
    work: () => "Word is, your company finishes the work it takes.",
    fight: () => "A carter saw your company win a fight on the road.",
    quiet: ["Carts, mud and the price of bread, the guard says.", "A quiet week. The old men argue about the weather.", "Nothing new, only a goose loose by the well.", "The miller's wife says the nights are getting cold."],
  },
  uk: {
    shortage: (f) => `Кажуть, бракує: ${goodWord("uk", f.good)}. Ціна злетіла: ${f.place}.`,
    glut: (f) => `Кажуть, ${goodWord("uk", f.good)} майже задарма: ${f.place}.`,
    tax_raise: (f) => `Кажуть, підняли податок: ${f.place}.${f.who ? ` Підняв: ${f.who}.` : ""}`,
    caravan_lost: (f) => `Кажуть, караван так і не дійшов: ${f.place}.`,
    prosper: (f) => `Кажуть, нині там добре живуть: ${f.place}.`,
    relief: (f) => `Кажуть, туди привезли хліб: ${f.place}.${f.who ? ` Послав: ${f.who}.` : ""}`,
    extort: (f) => `Кажуть, людей там тиснуть поборами: ${f.place}.${f.who ? ` Тисне: ${f.who}.` : ""}`,
    pact: (f) => `Кажуть, уклали угоду.${f.who ? ` Уклав: ${f.who}.` : ""}`,
    haul: (f) => `Добре заплатять тому, хто привезе товар: ${f.place}.`,
    tax: (f) => `Пан шукає, хто збере данину: ${f.place}.`,
    burn: (f) => `Кажуть, клуні горіли: ${f.place}. Підпалили за наказом: ${f.who}.`,
    muster: (f) => `Кажуть, скликають озброєних людей. Кличе: ${f.who}.`,
    hunt: (f) => `Кажуть, вершники гнали розбійників аж до хащів. Послав їх: ${f.who}.`,
    delve: (f) => `Кажуть, інший загін${f.co ? ` («${f.co}»)` : ""} спустився в підземелля і вийшов живим: ${f.place}.`,
    lairtaken: (f) => `Кажуть, інший загін${f.co ? ` («${f.co}»)` : ""} зачистив лігво неподалік: ${f.place}.`,
    recruit: () => "Кажуть, до розбійників пристають нові люди.",
    swell: () => "Кажуть, розбійників ще ніколи не було так багато.",
    clue: (f) => `Хтось із гільдії божиться, що варто пошукати: ${f.place}.`,
    trouble: (f) => `Кажуть, неспокійно там: ${f.place}.`,
    raid: (f) => `Нещодавно розбійники навідалися: ${f.place}.`,
    carry: (f) => `Гільдія шукає, хто віднесе вантаж: ${f.place}.`,
    clear: (f) => `Заплатять тому, хто розчистить шлях: ${f.place}.`,
    scout: (f) => `Комусь треба розвідати місце: ${f.place}.`,
    thanks: (f) => `Про ваш загін досі добре згадують: ${f.place}.`,
    work: () => "Кажуть, ваш загін доводить роботу до кінця.",
    fight: () => "Візник бачив, як ваш загін переміг у дорозі.",
    quiet: ["Вози, болото й ціна хліба, каже вартовий.", "Тихий тиждень. Діди сперечаються про погоду.", "Нічого нового, хіба гуска втекла біля криниці.", "Мірошничка каже, що ночі холоднішають."],
  },
};
export function plainRumours(facts, lang) {
  const w = RUMOUR_WORDS[lang === "uk" ? "uk" : "en"];
  return facts.map((f) => (f.k === "quiet" ? w.quiet[f.n % w.quiet.length] : f.k === "job" ? (w[f.job] || w.carry)(f) : w[f.k](f)));
}
export function rumoursAsk(st, words, facts, placeId) {
  const here = st.places.find((p) => p.id === placeId);
  const lines = plainRumours(facts, "en").map((line, i) => `${i + 1}. ${line}`);
  return clip(
    [
      `At the gate of ${placeName(words, here)}, ${aKindWord(here, st)}, travellers overhear talk.`,
      "These are the only things being said:",
      ...lines,
      `Retell each as one short line of overheard talk, in the same order, ${lines.length} lines in all, at most 120 characters each. Add no places, no names and no events that are not above.`,
      'JSON: {"lines": ["", ""]}',
    ].join("\n"),
    bud("rumours"),
  );
}
// a line that names a place the party has not found would give it away
const hiddenNames = (st, words) => st.places.filter((p) => !p.found).flatMap((p) => [placeName(words, p), p.name]).filter(Boolean).map((n) => n.toLowerCase());
export function cleanRumours(j, st, words) {
  const hidden = hiddenNames(st, words);
  const lines = (j && Array.isArray(j.lines) ? j.lines : []).map((l) => text(l, 160)).filter(Boolean).slice(0, 3);
  return lines.length >= 2 && !lines.some((l) => hidden.some((n) => l.toLowerCase().includes(n))) ? lines : null;
}

// ---------- the field book ----------
// An entry's text (a person, a group or a place), worded once per level of knowledge and kept in `words.field`; the page
// shows its own plain sentences until then, and for good when the model fails. The page sends the facts the
// player may already see, and the prompt carries those and nothing else of the world: what a prompt never held cannot
// leak. `st.field` is never read in this plugin, here or anywhere: the player's private notes live there
// (`st.field.notes`) and must never reach a prompt.
const ENTRY_KEY = /^(?:person|group|place):[a-z][a-z0-9._-]{0,60}$/;
const ENTRY_LEVELS = 3;
export const cleanFacts = (raw) => (Array.isArray(raw) ? raw : []).filter((f) => typeof f === "string").map((f) => text(f, 200)).filter(Boolean).slice(0, 12);
export function entryAsk({ name, kind, facts }) {
  const head = [`An entry in the party's own field book: ${text(name, 60)}${text(kind, 60) ? `, ${text(kind, 60)}` : ""}.`, "This is all the party knows:"];
  const tail = [
    'Write the entry as one paragraph of 2 to 3 sentences, at most 320 characters, in the hand of the traveller who keeps the book: plain, concrete, "we" for the party.',
    'Use only the facts above. Add no names, places, events, numbers, secrets or causes that are not listed. What is hearsay there ("they say", "heard") stays hearsay. No advice to the reader.',
    'JSON: {"text": ""}',
  ];
  // Twelve long facts pass the budget: whole facts go, from the last (the page lists the most telling first). A fact cut
  // in half could lose its "they say", and the rules after the list must stay.
  const lines = facts.map((f) => `- ${f}`);
  while (lines.length > 1 && [...head, ...lines, ...tail].join("\n").length > bud("entry")) lines.pop();
  return clip([...head, ...lines, ...tail].join("\n"), bud("entry"));
}
// A place the party has not found may be named only when the facts name it already (a road sign, a rumour).
export function cleanEntry(j, facts, st, words) {
  const said = j && typeof j.text === "string" ? sentenceCut(j.text, 400) : "";
  if (said.length < 20) return null;
  const low = said.toLowerCase(), told = facts.join("\n").toLowerCase();
  return hiddenNames(st, words).some((n) => low.includes(n) && !told.includes(n)) ? null : said;
}

// ---------- what voice adds to the memory ----------
// Every line of a talk with a person and of the party chat goes to `said.json` (voice alone writes it): the memory
// plugin's chapters read the lines past their cursor. Each line has a running number `i`.
export const SAID_KEEP = 300;
export function addSaid(said, t, withId, lines) {
  const s = said && Array.isArray(said.lines) ? said : { n: 0, lines: [] };
  s.n = Number(s.n) || 0;
  for (const l of lines) if (l && l.text) s.lines.push({ i: ++s.n, t, with: withId, who: l.who, text: text(l.text, 300) });
  if (s.lines.length > SAID_KEEP) s.lines.splice(0, s.lines.length - SAID_KEEP);
  return s;
}
// The scan's vector for a recall, when the memory has vectors to compare and no embed failed in the last six world
// hours (world time: this plugin reads no wall clock): the route asks for it first (one more pass), then for the words.
// { wait } while it is asked, { q } after (null without).
const EMBED_PAUSE = 360;
function scanVector(host, id, st, vecs, scan) {
  if (!hasVectors(vecs) || !host.llm || typeof host.llm.embed !== "function" || !scan) return { q: null };
  const res = host.llm.embedResults || {};
  if ("q" in res) {
    const vec = Array.isArray(res.q) && Array.isArray(res.q[0]) ? res.q[0] : null;
    if (!vec) writeJson(host, `saves/${id}/embed.json`, { ok: false, t: st.clock.t });
    const info = (host.llm.embedInfo && host.llm.embedInfo.q) || {};
    return { q: vec ? { vec, model: typeof info.model === "string" ? info.model : "" } : null };
  }
  const status = readJson(host, `saves/${id}/embed.json`);
  if (status && status.ok === false && st.clock.t - (Number(status.t) || 0) < EMBED_PAUSE) return { q: null };
  host.llm.embed("q", { texts: [text(scan, 600)], kinds: ["query"] });
  return { wait: true };
}

// ---------- the world's words: the DM names what code laid ----------
// The land plugin lays the world (`makeWorld`): provinces, kingdoms, rulers, relations, all in code's plain names. This
// step asks the model, once, for a premise, the kingdoms' names and lines, the main figures' names and lines and the
// names of the provinces nearest the start; later batches name the rest, nearest first. Code keeps every number, people
// and relation; a name lands only on a known id and only if no other thing carries it. The start province and its lord
// are the drawn province's, named by the world step (`words.json`), so this step leaves them alone. A failed or late
// answer keeps code's names.
const REALM_FIRST = 12; // provinces the first call names
const REALM_BATCH = 40; // and each later batch
const RELATION_WORD = (v) => (v <= -40 ? "hostile" : v < 0 ? "cool" : v < 30 ? "neutral" : "friendly");
const REALM_PEOPLE = { human: "humans", elf: "elves", dwarf: "dwarves", demon: "demons", beastfolk: "beastfolk" };
/** The provinces still to name (not the start, not named by the model yet), nearest to the start first. */
export function realmQueue(world) {
  const at = new Map(world.provinces.map((p) => [p.id, p]));
  const dist = new Map([[world.start, 0]]);
  const q = [world.start];
  for (let i = 0; i < q.length; i++) for (const m of (at.get(q[i]) || {}).neighbours || []) if (!dist.has(m)) { dist.set(m, dist.get(q[i]) + 1); q.push(m); }
  return world.provinces.filter((p) => p.id !== world.start && !p.named).sort((a, b) => (dist.get(a.id) ?? 1e9) - (dist.get(b.id) ?? 1e9) || (a.id < b.id ? -1 : 1));
}
/** The ids this step must not rename: the start province and the lord seated there (the drawn province's). */
export function realmFixed(world) {
  const start = world.provinces.find((p) => p.id === world.start);
  return [world.start, ...(start && start.lord ? [start.lord] : [])];
}
export function realmAsk(world, direction, batch) {
  const fixed = new Set(realmFixed(world));
  const kName = (id) => (world.kingdoms.find((k) => k.id === id) || {}).name || id;
  const pName = (id) => (world.provinces.find((p) => p.id === id) || {}).name || id;
  const sexWord = (s) => (s === "f" ? "woman" : "man");
  const queue = realmQueue(world).slice(0, batch ? REALM_BATCH : REALM_FIRST);
  const lordOf = (p) => world.people.find((f) => f.id === p.lord);
  const provLine = (p) => {
    const l = lordOf(p);
    const lord = l && l.role === "lord" && !fixed.has(l.id) ? `; lord ${l.id}, ${REALM_PEOPLE[l.race] || l.race}, ${sexWord(l.sex)}` : "";
    return `${p.id}: ${p.climate}${p.coast ? ", coast" : ""}, ${p.kingdom}${p.capital ? ", capital" : ""}, ${Object.keys(p.peoples).map((r) => REALM_PEOPLE[r] || r).join(" and ")}${lord}`;
  };
  const wantLord = queue.some((p) => { const l = lordOf(p); return l && l.role === "lord" && !fixed.has(l.id); });
  const provShape = `"provinces": {${queue.slice(0, 1).map((p) => `"${p.id}": {"name": ""${wantLord ? ', "lord": ""' : ""}}`).join(", ")}}`;
  if (batch) {
    return clip([
      "Name more provinces of a fantasy world for a strategy RPG. Code has laid them; you give each a name, and its lord a name when one is listed. Names fit the climate, the people and the kingdom, and differ from each other and from the names below.",
      `Kingdoms: ${world.kingdoms.map((k) => `${k.id} ${k.name}`).join("; ")}.`,
      `Names already taken: ${clip(world.provinces.filter((p) => p.named || p.id === world.start).map((p) => p.name).join(", "), 900)}.`,
      `Provinces to name (id: climate, kingdom, people; lord):\n${queue.map(provLine).join("\n")}`,
      `JSON shape: {${provShape}}`,
    ].join("\n"), BUDGET.realm);
  }
  const counts = {};
  for (const p of world.provinces) counts[p.kingdom] = counts[p.kingdom] || { n: 0, cl: {} };
  for (const p of world.provinces) { counts[p.kingdom].n++; counts[p.kingdom].cl[p.climate] = (counts[p.kingdom].cl[p.climate] || 0) + 1; }
  const kingLine = (k) => {
    const c = counts[k.id] || { n: 0, cl: {} };
    const climates = Object.keys(c.cl).sort((a, b) => c.cl[b] - c.cl[a]).slice(0, 3).join(", ");
    const ties = Object.entries(k.relations || {}).map(([o, v]) => `${RELATION_WORD(v)} to ${o}`).join(", ");
    return `${k.id}: ${k.name}; ${k.peoples.map((r) => REALM_PEOPLE[r] || r).join(", ")}; capital ${k.capital === world.start ? pName(k.capital) : k.capital}; ${c.n} provinces, ${climates}${ties ? `; ${ties}` : ""}`;
  };
  const figs = world.people.filter((f) => f.main && !fixed.has(f.id));
  const role = (f) => (f.kingdom ? `${f.role} of ${f.kingdom}` : f.role);
  const setup = world.setup || {};
  const start = world.provinces.find((p) => p.id === world.start);
  return clip([
    "You name a fantasy world for a strategy RPG. Code has already built it: the provinces, the kingdoms, who rules them, their peoples and how they stand with each other. You give it words only. Never change a number, a people, a ruler or a relation; where the player's notes below name a kingdom, a figure or an old event, use their names and keep to them.",
    direction ? `The player's idea of the world: ${clip(text(direction, 300), 300)}` : "",
    setup.premise ? `The player's notes on the world's past and its lands: ${clip(setup.premise, 1000)}` : "",
    setup.figures ? `The player's notes on the main figures: ${clip(setup.figures, 600)}` : "",
    `Kingdoms (id: plain name; peoples; capital; size and climates; stance to the others):\n${world.kingdoms.map(kingLine).join("\n")}`,
    figs.length ? `Main figures (id: role, people, sex):\n${figs.map((f) => `${f.id}: ${role(f)}, ${REALM_PEOPLE[f.race] || f.race}, ${sexWord(f.sex)}`).join("\n")}` : "",
    start ? `The player starts in the province ${start.name} (${start.kingdom}); keep that name.` : "",
    queue.length ? `Provinces to name (id: climate, kingdom, people; lord):\n${queue.map(provLine).join("\n")}` : "",
    `JSON shape: {"premise": "three to five sentences: what happened and what is tense now", "kingdoms": {"${world.kingdoms[0].id}": {"name": "", "line": "one sentence"}}${figs.length ? `, "figures": {"${figs[0].id}": {"name": "", "line": "one sentence"}}` : ""}${queue.length ? `, ${provShape}` : ""}} Fill every id listed above.`,
  ].filter(Boolean).join("\n"), BUDGET.realm);
}
/** The model's words laid on the world, in place: names on known ids only, never twice the same name, cut to size. */
export function applyWorldWords(world, words, keep) {
  if (!world || !words || typeof words !== "object") return 0;
  const fixed = new Set(keep || []);
  let n = 0;
  if (text(words.premise, 900)) { world.premise = text(words.premise, 900); n++; }
  const ks = words.kingdoms && typeof words.kingdoms === "object" ? words.kingdoms : {};
  const knames = new Set(world.kingdoms.map((k) => k.name));
  for (const k of world.kingdoms) {
    const x = ks[k.id];
    if (!x || typeof x !== "object") continue;
    const name = text(x.name, 60);
    if (name && !knames.has(name)) { knames.delete(k.name); k.name = name; knames.add(name); n++; }
    if (text(x.line, 200)) k.line = text(x.line, 200);
  }
  const fs = words.figures && typeof words.figures === "object" ? words.figures : {};
  const names = new Set(world.people.map((f) => f.name));
  const rename = (f, raw) => {
    const name = text(raw, 60);
    if (!name || names.has(name) || fixed.has(f.id)) return false;
    names.delete(f.name);
    f.name = name;
    names.add(name);
    return true;
  };
  for (const f of world.people) {
    const x = fs[f.id];
    if (!x || typeof x !== "object" || fixed.has(f.id)) continue;
    if (rename(f, x.name)) n++;
    if (text(x.line, 200)) f.line = text(x.line, 200);
  }
  const ps = words.provinces && typeof words.provinces === "object" ? words.provinces : {};
  const pnames = new Set(world.provinces.map((p) => p.name));
  for (const p of world.provinces) {
    const x = ps[p.id];
    if (x == null || fixed.has(p.id)) continue;
    const name = text(typeof x === "string" ? x : x && x.name, 50);
    if (name && !pnames.has(name)) { pnames.delete(p.name); p.name = name; pnames.add(name); p.named = true; n++; }
    else if (name && name === p.name) p.named = true;
    const lord = world.people.find((f) => f.id === p.lord);
    if (x && typeof x === "object" && lord && lord.role === "lord") rename(lord, x.lord);
  }
  return n;
}

// ---------- the hero's profile ----------
// The start screen's Random hero and its pen button ask the model for the profile fields the player left empty: looks,
// manner, what they want and a backstory. It runs before a world exists (like `shape`), so it hears only the hero: a name,
// a sex, a calling from the closed list, the fields already written and the world's direction. The page keeps what it has
// when the answer fails, so a hero without a profile (the plain fallback) always works; land clamps the fields again.
export const HERO_FIELDS = { look: 400, manner: 400, wants: 300, backstory: 1200 };
const HERO_CALLINGS = {
  farmhand: "a farmhand who hired out to other people's fields",
  hunter: "a hunter from the forest edge",
  deserter: "a deserter from a lord's levy, whose face some of the lord's men may know",
  novice: "a novice of a roadside shrine",
  peddler: "a peddler who walked the villages with a pack",
  sellsword: "a sellsword who fought for whoever paid",
  bastard: "a lord's bastard, half welcome in a castle",
  witch: "a hedge witch some villages fear",
};
const HERO_SAYS = {
  look: "how they look, two short sentences",
  manner: "how they talk and carry themselves, two short sentences",
  wants: "what they want from life now, one sentence",
  backstory: "where they come from and why they took to the road, three to five sentences",
};
export function heroAsk(body) {
  const sex = body.sex === "f" ? "a woman" : body.sex === "m" ? "a man" : "of a sex the player leaves open";
  const calling = HERO_CALLINGS[body.calling] || HERO_CALLINGS.sellsword;
  const kept = body.profile && typeof body.profile === "object" ? body.profile : {};
  const has = Object.keys(HERO_FIELDS).filter((k) => text(kept[k], 1));
  const want = Object.keys(HERO_FIELDS).filter((k) => !has.includes(k));
  const name = text(body.name, 40);
  // asked from the hero's own Profile tab, the road is already walked: how long, the guild rank, what they are called
  const now = body.now && typeof body.now === "object" ? body.now : null;
  const called = now && Array.isArray(now.titles) ? now.titles.map((x) => text(x, 40)).filter(Boolean).slice(0, 4) : [];
  const so = now ? `on the road for ${Math.max(1, Math.min(9999, Math.round(Number(now.days) || 1)))} days, of guild rank ${/^[SA-F]$/.test(String(now.rank)) ? now.rank : "F"}${called.length ? `, called: ${called.join("; ")}` : ""}` : "";
  const lines = [
    now
      ? `Write the profile of the hero of a game under way: ${name ? `${name}, ` : ""}${sex}; before the road ${calling}. The hero is an adult, ${so}.`
      : `Write the profile of the hero a player starts a game with: ${name ? `${name}, ` : ""}${sex}, ${calling}. The hero is an adult, at the start of their road, poor and unknown.`,
    ...(has.length ? ["What the player already wrote (keep to it, do not repeat it):", ...has.map((k) => `${k}: ${text(kept[k], HERO_FIELDS[k])}`)] : []),
    ...(text(body.direction, 300) ? [`The world, as the player sees it: ${text(body.direction, 300)}`] : []),
    `Answer with these keys only: ${want.map((k) => `"${k}"`).join(", ")}.`,
    want.map((k) => `"${k}": ${HERO_SAYS[k]}.`).join(" "),
    now
      ? "The backstory ends where the road begins: tell no deed of the road itself, and name no person or place. No magic powers, no noble destiny: an ordinary person with one sharp detail."
      : "No magic powers, no noble destiny, no famous deeds yet: an ordinary person with one sharp detail.",
  ];
  return clip(lines.join("\n"), bud("hero"));
}
/** The fields the model wrote, clipped, and only those that were asked for. */
export function cleanHeroDraft(raw, kept) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const k0 = kept && typeof kept === "object" ? kept : {};
  const out = {};
  for (const [k, max] of Object.entries(HERO_FIELDS)) if (!text(k0[k], 1) && text(raw[k], max)) out[k] = text(raw[k], max);
  return Object.keys(out).length ? out : null;
}

// ---------- routes ----------
export function handleRoute(req, host) {
  if (!String((req && req.path) || "").replace(/^\/+/, "").startsWith("voice/")) return null;
  ctx = tuneOf(host).context;
  try {
    return route(req, host);
  } finally {
    ctx = 1;
  }
}
function route(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  if (!path.startsWith("/voice/")) return null;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const [id, act] = path.split("/").slice(2);
  if (id === "models" && !act) {
    if (req.method === "GET") return { status: 200, json: { kinds: modelsOf(host), tune: tuneOf(host), list: MODEL_KINDS } };
    if (req.method !== "PUT") return bad(405, "method not allowed");
    // a save of the tune alone keeps the models, and the other way round
    const kinds = body.kinds === undefined && body.tune !== undefined ? modelsOf(host) : cleanModels(body.kinds);
    const tune = body.tune === undefined ? tuneOf(host) : cleanTune(body.tune);
    writeJson(host, MODELS_FILE, { v: 1, kinds, tune });
    return { status: 200, json: { kinds, tune, list: MODEL_KINDS } };
  }
  // talk presets: the person's copies and which one talks use; the stock ones live in code
  if (id === "talkpresets" && !act) {
    const out = () => { const all = talkPresetsOf(host); return { status: 200, json: { active: all.active, presets: [stockTalk("souls"), stockTalk("classic"), ...all.presets] } }; };
    if (req.method === "GET") return out();
    if (req.method !== "PUT") return bad(405, "method not allowed");
    const have = talkPresetsOf(host);
    writeJson(host, TALK_PRESETS_FILE, cleanTalkPresets({ active: body.active === undefined ? have.active : body.active, presets: body.presets === undefined ? have.presets : body.presets }));
    return out();
  }
  if (!SAVE_ID.test(id || "")) return bad(400, "bad save id");
  if (act === "shape") {
    if (req.method !== "POST") return bad(405, "method not allowed");
    const direction = text(body.direction, 500);
    if (!direction) return { status: 200, json: { plain: true } };
    const r = host.llm.results.shape;
    if (!r) {
      host.llm.request("shape", { ...modelField(host, "shape"), messages: [{ role: "system", content: "Choose the world shape as JSON." }, { role: "user", content: `${SHAPE_PROMPT}\n${direction}` }], ...callOpts(host, 0.9, 800) });
      return { __llmPending: true, stash: {} };
    }
    let raw = null;
    try { const answer = String(r.text || ""); raw = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1)); } catch {}
    const usable = !r.error && raw && !Array.isArray(raw) && typeof raw === "object" && Object.keys(raw).some((k) => (SHAPE[k === "mountainSide" || k === "waterSide" ? "side" : k] || []).includes(raw[k]));
    return usable ? { status: 200, json: { shape: cleanShape(raw) } } : { status: 200, json: { plain: true, failed: r.error ? text(r.error, 200) : "the answer could not be read" } };
  }
  if (act === "hero") {
    if (req.method !== "POST") return bad(405, "method not allowed");
    const lang = body.lang === "uk" ? "uk" : "en";
    const kept = body.profile && typeof body.profile === "object" ? body.profile : {};
    if (Object.keys(HERO_FIELDS).every((k) => text(kept[k], 1))) return { status: 200, json: { plain: true } }; // nothing left to write
    const r = host.llm.results.hero;
    if (!r) {
      host.llm.request("hero", { ...modelField(host, "card"), messages: [{ role: "system", content: SYSTEM(lang) }, { role: "user", content: `${heroAsk(body)}\nLanguage of every text value: ${langName(lang)}.` }], ...callOpts(host, 0.9, OUT.hero) });
      return { __llmPending: true, stash: {} };
    }
    const profile = r.error ? null : cleanHeroDraft(parseAnswer(r), kept);
    return profile ? { status: 200, json: { profile } } : { status: 200, json: { plain: true, failed: r.error ? text(r.error, 200) : "the answer could not be read" } };
  }
  // the world's words: the first call names the kingdoms, the main figures and the provinces nearest the
  // start, `batch` names the next provinces; `left` says how many still carry code's names
  if (act === "realm") {
    if (req.method !== "POST") return bad(405, "method not allowed");
    const worldFile = `saves/${id}/world.json`;
    const world = readJson(host, worldFile);
    if (!world || !Array.isArray(world.provinces) || !Array.isArray(world.kingdoms)) return bad(404, "this world has no kingdoms");
    const batch = body.batch === true;
    const left = () => realmQueue(world).length;
    if (!batch && world.told && !body.again) return { status: 200, json: { world, left: left() } };
    if (batch && !left()) return { status: 200, json: { world, left: 0 } };
    if (body.plain) return { status: 200, json: { plain: true, left: left() } };
    const rr = host.llm.results.realm;
    if (!rr) {
      host.llm.request("realm", { ...modelField(host, "world"), messages: [{ role: "system", content: SYSTEM(world.lang) }, { role: "user", content: `${realmAsk(world, text(body.direction, 300), batch)}\nLanguage of every name and text value: ${langName(world.lang)}.` }], ...callOpts(host, 0.9, OUT.realm) });
      return { __llmPending: true, stash: {} };
    }
    const before = left();
    const n = rr.error ? 0 : applyWorldWords(world, parseAnswer(rr), realmFixed(world));
    // a batch that named nothing is a failed one: the page stops asking
    if (!n || (batch && left() === before)) return { status: 200, json: { plain: true, left: before, failed: rr.error ? text(rr.error, 200) : "the answer could not be read" } };
    if (!batch) world.told = true;
    writeJson(host, worldFile, world);
    return { status: 200, json: { world, left: left() } };
  }
  const st = readJson(host, `saves/${id}/state.json`);
  const grid = readJson(host, `saves/${id}/grid.json`);
  if (!st || !grid) return bad(404, "no such world");
  const wordsFile = `saves/${id}/words.json`;
  const words = readJson(host, wordsFile) || { v: 1, province: null, places: {}, people: {}, band: null };
  if (act === "words" && req.method === "GET") return { status: 200, json: words };
  const fillsFile = `saves/${id}/fills.json`;
  const fills = readJson(host, fillsFile) || { v: 1, drafts: {} };
  if (!fills.drafts || typeof fills.drafts !== "object") fills.drafts = {};
  if (act === "fills" && req.method === "GET") return { status: 200, json: { drafts: fills.drafts } };
  const mem = readJson(host, `saves/${id}/memory.json`);
  const vecs = readJson(host, `saves/${id}/vectors.json`);
  const saidFile = `saves/${id}/said.json`;
  if (req.method !== "POST") return bad(405, "method not allowed");
  const r = host.llm.results.words;
  // `kind` picks the model chosen for this kind of call (`act`, or questWords for the words of a code graph)
  const ask = (user, max, kind = act, temperature = 0.9) => {
    host.llm.request("words", { ...modelField(host, kind), messages: [{ role: "system", content: SYSTEM(st.lang) }, { role: "user", content: `${user}\nLanguage of every name and text value: ${langName(st.lang)}.` }], ...callOpts(host, temperature, max) });
    return { __llmPending: true, stash: {} };
  };
  const plain = (why) => ({ status: 200, json: { plain: true, ...(why ? { failed: text(why, 200) } : {}) } });
  const failed = () => (r && r.error ? text(r.error, 200) : "the answer could not be read");

  if (act === "world") {
    if (words.province && !body.again) return { status: 200, json: { words } };
    if (body.plain) return plain();
    if (!r) return ask(worldAsk(st, grid, body.direction), OUT.world);
    const w = cleanWorld(parseAnswer(r), st);
    if (!w) return plain(failed());
    // what was written while the answer was on its way stays: a card of somebody already spoken to is asked for only once
    if (!body.again) {
      for (const [pid, x] of Object.entries(words.people || {})) if (x && x.card) w.people[pid] = { ...(w.people[pid] || {}), card: x.card };
      for (const k of ["party", "field", "rumours"]) if (words[k]) w[k] = words[k];
    }
    writeJson(host, wordsFile, { v: 1, ...w });
    return { status: 200, json: { words: { v: 1, ...w } } };
  }
  if (act === "card") {
    const p = personOf(st, String(body.person || ""));
    if (!p) return bad(404, "no such person");
    const old = words.people[p.id] && words.people[p.id].card;
    // a card that Fill empty began (accepted fields only) is not yet the model's card: look and manner are still due
    const have = old && hasText(old.look) && hasText(old.manner) ? old : null;
    if (have && !body.again) return { status: 200, json: { card: have } };
    if (body.plain) return plain();
    if (!r) return ask(cardAsk(st, p, words), OUT.card);
    const fresh = cleanCard(parseAnswer(r));
    if (!fresh) return plain(failed());
    const card = keepWritten(old, fresh);
    words.people[p.id] = { ...(words.people[p.id] || {}), card };
    writeJson(host, wordsFile, words);
    return { status: 200, json: { card } };
  }
  if (act === "trouble") {
    const p = personOf(st, String(body.person || ""));
    if (!p || p.role !== "townsfolk" || !p.folk) return bad(404, "no such townsman");
    if (body.plain) return plain();
    if (!r) return ask(troubleAsk(st, p, words), OUT.trouble, "card");
    const trouble = cleanTrouble(parseAnswer(r));
    if (!trouble) return plain(failed());
    return { status: 200, json: { trouble } };
  }
  if (act === "guest") {
    const g = [st.pause && st.pause.kind === "guest" ? st.pause.guest : null, st.guestAsk, st.guest].find((x) => x && x.id === body.guest);
    if (!g || !guestKind(g)) return bad(404, "no such guest");
    if (body.plain) return plain();
    if (!r) return ask(guestAsk(st, g, words), OUT.guest, "card");
    const guest = cleanGuestWords(parseAnswer(r));
    return guest ? { status: 200, json: { guest } } : plain(failed());
  }
  // Fill empty: ask for a draft of the blank fields (step "ask"), then take it (`accept`, all or some fields) or drop it
  // (`discard`). Only an accept writes the card, and only into fields that are still blank.
  if (act === "fill") {
    const p = personOf(st, String(body.person || ""));
    if (!p) return bad(404, "no such person");
    const card = cardOf(st, words, p);
    const draft = fills.drafts[p.id] || null;
    const step = body.step === "accept" || body.step === "discard" ? body.step : "ask";
    if (step === "discard") {
      delete fills.drafts[p.id];
      writeJson(host, fillsFile, fills);
      return { status: 200, json: { draft: null } };
    }
    if (step === "accept") {
      if (!draft) return bad(409, "there is no draft");
      const take = (Array.isArray(body.fields) ? body.fields : Object.keys(draft.fields)).filter((k) => FILL_FIELDS[k] && hasText(draft.fields[k]));
      const merged = { ...card };
      for (const k of take) if (!hasText(card[k])) merged[k] = draft.fields[k];
      const left = {};
      for (const k of Object.keys(draft.fields)) if (!take.includes(k) && !hasText(merged[k])) left[k] = draft.fields[k];
      putCard(st, words, p, merged);
      writeJson(host, wordsFile, words);
      if (Object.keys(left).length) fills.drafts[p.id] = { ...draft, fields: left };
      else delete fills.drafts[p.id];
      writeJson(host, fillsFile, fills);
      return { status: 200, json: { card: merged, draft: fills.drafts[p.id] || null } };
    }
    const want = (Array.isArray(body.fields) ? body.fields.filter((k) => FILL_FIELDS[k]) : Object.keys(FILL_FIELDS)).filter((k) => !hasText(card[k]));
    if (!want.length) return { status: 200, json: { nothing: true } };
    if (draft && !body.again) return { status: 200, json: { draft } };
    if (body.plain) return plain();
    if (!r) return ask(fillAsk(st, p, words, want, loreFor(st, readJson(host, `saves/${id}/book.json`), p, "")), OUT.fill, "card", 0.7);
    const fields = cleanFill(parseAnswer(r), want, st, words);
    if (!fields) return plain(failed());
    const made = { fields, at: Math.floor(Number(st.clock && st.clock.t) || 0) };
    fills.drafts[p.id] = made;
    writeJson(host, fillsFile, fills);
    return { status: 200, json: { draft: made } };
  }
  // The soul's temperament in words, read from the card's story. Nothing is stored here: the page shows the
  // reading and land takes it, once. Only a companion's, since nobody else's temperament is shown.
  if (act === "soul") {
    const p = personOf(st, String(body.person || ""));
    if (!p || !mateRowOf(st, p)) return bad(404, "no such companion");
    if (body.plain) return plain();
    if (!r) return ask(soulAsk(st, p, words, loreFor(st, readJson(host, `saves/${id}/book.json`), p, "")), OUT.soul, "card", 0.3);
    const temper = cleanTemper(parseAnswer(r));
    return temper ? { status: 200, json: { temper } } : plain(failed());
  }
  if (act === "talk") {
    const p = personOf(st, String(body.person || ""));
    if (!p) return bad(404, "no such person");
    const said = text(body.text, 300);
    if (!said) return bad(400, "text required");
    if (body.plain) return plain();
    const seek = body.seek === true; // the player is looking for work ("Any trouble?"); without it no errand is asked
    const preset = activeTalk(host);
    const file = `saves/${id}/talks/${p.id}.json`;
    const hist = (Array.isArray(body.history) ? body.history : readJson(host, file) || []).slice(-6 * ctx).filter((h) => h && (h.who === "me" || h.who === "them") && typeof h.text === "string").map((h) => ({ who: h.who, text: text(h.text, 300) }));
    // a new talk window (its id changed): the one before is summed up in code, if its close did not already do it
    const recapFile = `saves/${id}/talks/recaps.json`;
    const recaps = readJson(host, recapFile) || {};
    const rec = readRecaps(recaps, p.id);
    const talk = text(body.talk, 40);
    const stored = readJson(host, file) || [];
    const fresh = !!talk && talk !== rec.open;
    const past = fresh && !rec.past.some((x) => x.talk === rec.open) ? addRecap(rec.past, st.clock.t, plainRecap(stored, st.lang), rec.open) : rec.past;
    if (!r) {
      const scan = [said, text(body.topic, 20), ...hist.slice(-2).map((h) => h.text)].join(" ");
      const sv = body.dry === true ? { q: null } : scanVector(host, id, st, vecs, scan);
      if (sv.wait) return { __llmPending: true, stash: {} };
      const remember = memoryFor(st, words, mem, readJson(host, `saves/${id}/book.json`), vecs, readerOf(st, p), scan, recall("talk"), sv.q);
      const plan = talkPlan(st, grid, p, words, words.people[p.id] && words.people[p.id].card, hist, said, text(body.topic, 20), remember, past, knownOf(mem, rec, p.id), (minorOf(p) && body.check && body.check.intent === "flirt" ? null : cleanCheck(body.check)), seek ? jobOfferOf(st, body.job) : null, body.vibe, handInOf(st, body.handin), seek, storyOf(mem, p.id), arcsOf(mem, p.id), text(body.patience, 8), SPICES.includes(body.spice) ? body.spice : "hint", giftOf(body.gift), cleanHint(body.hint));
      // the talk preset lays the call out; Classic is today's single user message
      const messages = preset.base === "classic"
        ? [{ role: "system", content: SYSTEM(st.lang) }, { role: "user", content: `${plan.text}\nLanguage of every name and text value: ${langName(st.lang)}.` }]
        : talkMessages(preset, plan.parts, hist, st, st.lang);
      // a dry run shows the call as it would go, with its sizes, and asks nothing (the preset editor's preview)
      if (body.dry === true) return { status: 200, json: { dry: true, preset: preset.id, messages, sizes: messages.map((m) => m.content.length), total: messages.reduce((n, m) => n + m.content.length, 0) } };
      if (preset.base === "classic") return ask(plan.text, OUT.talk);
      const sp = talkParams(preset);
      const opts = callOpts(host, sp.temperature, OUT.talk);
      host.llm.request("words", { ...modelField(host, "talk"), messages, ...opts, presetParams: { ...opts.presetParams, ...(Object.keys(sp.params).length ? { params: sp.params } : {}) } });
      return { __llmPending: true, stash: {} };
    }
    const j = preset.base === "classic" ? parseAnswer(r) : parseTalk(r);
    const spoken = j ? text(j.reply, 600) : "";
    if (!spoken) return plain(failed());
    // a job the giver asks for: only when this call offered one, and only what passes the closed lists
    const job = !seek ? null : cleanJobOffer(j.job, jobOfferOf(st, body.job), words);
    // a person asks only when they need the answer: the errand they offer. Else a closing question is trimmed.
    const asked = job || (seek && jobOfferOf(st, body.job)) ? spoken : dropEndQuestion(spoken);
    // a gesture already made in this talk is not made again
    const reply = dropRepeatedAction(asked, usedActions(hist));
    // the reward the giver picked at a hand-in: only one land offered
    const handIn = handInOf(st, body.handin);
    const reward = handIn && handIn.rewards.some((x) => x.id === j.reward) ? j.reward : null;
    // the whole of this window's talk, not only the lines the prompt was given
    const kept = !talk ? hist : fresh ? [] : stored;
    writeJson(host, file, kept.concat([{ who: "me", text: said }, { who: "them", text: reply }]).slice(-40)); // the whole talk: a promise may stand at its start
    if (talk) {
      writeJson(host, recapFile, { ...recaps, [p.id]: { open: talk, past } });
      if (rec.known && knownOf(mem, { known: "" }, p.id) === "") writeKnown(host, id, p.id, rec.known); // an older save's note moves
    }
    writeJson(host, saidFile, addSaid(readJson(host, saidFile), st.clock.t, p.id, [{ who: "me", text: said }, { who: p.id, text: reply }]));
    return { status: 200, json: { reply, options: cleanOptions(j.options), ...(TONES.includes(j.tone) ? { tone: j.tone } : {}), ...(LANDS.includes(j.land) ? { land: j.land } : {}), ...(job ? { job } : {}), ...(reward ? { reward } : {}), ...(body.patience === "last" && j.bye === true ? { bye: true } : {}), ...(petWanted(p) && petWord(j.pet) ? { pet: petWord(j.pet) } : {}) } };
  }
  if (act === "recap") {
    const p = personOf(st, String(body.person || ""));
    if (!p) return bad(404, "no such person");
    const recapFile = `saves/${id}/talks/recaps.json`;
    const recaps = readJson(host, recapFile) || {};
    const rec = readRecaps(recaps, p.id);
    // the page's window on what this person holds: the note, the last talks and the long-term notes they know
    if (body.view) {
      // the notes this person holds, retired ones too (the player may restore them), the pinned first; a companion's are
      // the ones a talk with them recalls from
      const reader = readerOf(st, p);
      const since = reader.kind === "mate" ? reader.since : 0;
      const holds = (n) => Array.isArray(n.knownBy) && (n.knownBy.includes("all") || n.knownBy.includes(p.id) || n.about === p.id || (reader.kind === "mate" && n.t >= since && n.knownBy.some((k) => k === "me" || k === "party")));
      const all = (mem && Array.isArray(mem.notes) ? mem.notes : []).filter(holds);
      const notes = [...all.filter((n) => n.pinned), ...all.filter((n) => !n.pinned && !n.gone).slice(-30), ...all.filter((n) => !n.pinned && n.gone).slice(-10)];
      const day = (t) => Math.floor(t / 1440) + 1;
      // for the checks: what the world book lets them know, and what the talk would recall now
      const book = readJson(host, `saves/${id}/book.json`);
      const lore = loreFor(st, book, p, "");
      const now = memoryFor(st, words, mem, book, null, reader, "", recall("talk"));
      return { status: 200, json: { story: storyOf(mem, p.id), arcs: arcsOf(mem, p.id), known: knownOf(mem, rec, p.id), talks: rec.past.map((x) => ({ day: day(x.t), text: x.text })), notes: notes.map((n) => ({ id: n.id, day: day(n.t), text: text(n.text, 300), weight: n.weight, mine: Array.isArray(n.knownBy) && n.knownBy.includes(p.id), ...(n.pinned ? { pinned: true } : {}), ...(n.gone ? { gone: true } : {}), ...(n.by === "player" ? { player: true } : {}) })), lore, recall: now, relation: relationFact(st, p), mate: reader.kind === "mate" } };
    }
    const talk = text(body.talk, 40);
    const done = rec.past.find((x) => x.talk === talk);
    // nothing to do for a talk that is not the open one: a newer talk has already summed it up
    if (!talk || rec.open !== talk || done) return { status: 200, json: { recap: done ? done.text : null } };
    const lines = readJson(host, `saves/${id}/talks/${p.id}.json`) || [];
    const code = plainRecap(lines, st.lang);
    if (!code) return { status: 200, json: { recap: null } };
    const waiting = rec.past.filter((x) => !x.kept);
    const keep = (line, note, found = null) => {
      const past = addRecap(rec.past, st.clock.t, line, talk).map((x) => (note ? { ...x, kept: true } : x));
      writeJson(host, recapFile, { ...recaps, [p.id]: { open: rec.open, past } });
      const was = knownOf(mem, rec, p.id);
      if (note || (was && knownOf(mem, { known: "" }, p.id) === "")) writeKnown(host, id, p.id, note || was);
      return { status: 200, json: { recap: brief(line, 220), ...(found ? { found } : {}) } };
    };
    // one exchange is short enough to keep as it was said, with no call, until one would drop out unnoted
    const own = lines.filter((h) => h.who === "me");
    if (body.plain || (own.length < 2 && waiting.length < RECAPS - 1 && !own.some((h) => PROMISING.test(h.text)))) return keep(code);
    if (!r) return ask(recapAsk(personName(words, p), lines, knownOf(mem, rec, p.id), waiting), OUT.recap, "memory");
    const j = parseAnswer(r);
    return keep((j && text(j.recap, 300)) || code, j ? brief(text(j.known, 600), KNOWN_MAX) : "", cleanFound(j, lines));
  }
  if (act === "encounter") {
    if (!st.pause) return bad(409, "nothing is happening");
    if (st.pause.kind === "robbers") return plain();
    if (body.plain) return plain();
    if (!r) return ask(encounterAsk(st, grid, words, st.pause.kind === "band" || st.pause.kind === "raid" ? memoryFor(st, words, mem, null, null, { kind: "band" }, "", recall("encounter")) : []), OUT.encounter);
    const j = parseAnswer(r);
    const scene = j ? text(j.scene, 500) : "";
    if (!scene) return plain(failed());
    return { status: 200, json: { scene, line: text(j.line, 200) } };
  }
  if (act === "mate") {
    const m = cleanMates([body.mate])[0];
    if (!m) return bad(400, "bad companion");
    words.party = words.party && typeof words.party === "object" ? words.party : {};
    // whoever the hero has already talked to is the same person beside the hero: their card comes along
    const row = ((st.party && st.party.mates) || []).find((x) => x.who === m.who);
    const p = row ? personOf(st, row.id) : null;
    const old = p ? cardOf(st, words, p) : words.party[m.who] && words.party[m.who].card;
    const have = old && hasText(old.look) && hasText(old.manner) ? old : null;
    if (have && !body.again) {
      if (!(words.party[m.who] && words.party[m.who].card)) {
        words.party[m.who] = { name: m.name, type: m.type, card: have };
        writeJson(host, wordsFile, words);
      }
      return { status: 200, json: { card: have } };
    }
    if (body.plain) return plain();
    if (!r) return ask(mateAsk(st, words, m), OUT.mate);
    const fresh = cleanCard(parseAnswer(r));
    if (!fresh) return plain(failed());
    const card = body.again ? fresh : keepWritten(old, fresh);
    words.party[m.who] = { name: m.name, type: m.type, card };
    if (p) putCard(st, words, p, card);
    writeJson(host, wordsFile, words);
    return { status: 200, json: { card } };
  }
  if (act === "party") {
    const mates = cleanMates(body.mates);
    if (!mates.length) return bad(400, "no companions");
    const open = body.open === true;
    const said = open ? "" : text(body.text, 300);
    if (!said && !open) return bad(400, "text required");
    if (body.plain) return plain();
    const file = `saves/${id}/talks/party.json`;
    const ids = new Set(mates.map((m) => m.who));
    const hist = (Array.isArray(body.history) ? body.history : readJson(host, file) || []).slice(-8).filter((h) => h && (h.who === "me" || ids.has(h.who)) && typeof h.text === "string").map((h) => ({ who: h.who, text: text(h.text, 300) }));
    const first = ids.has(String(body.first)) ? String(body.first) : firstSpeaker(said, mates, hist);
    if (!r) {
      const scan = [said, ...hist.slice(-2).map((h) => h.text), ...recentLines(body.recent).slice(-2)].join(" ");
      const sv = scanVector(host, id, st, vecs, scan);
      if (sv.wait) return { __llmPending: true, stash: {} };
      const remember = memoryFor(st, words, mem, null, vecs, { kind: "party" }, scan, recall("party"), sv.q);
      return ask(partyAsk(st, grid, words, mates, first, said, hist, recentLines(body.recent), open, remember), OUT.party);
    }
    const j = parseAnswer(r);
    const lines = cleanLines(j, mates, 2, 400, first);
    if (!lines) return plain(failed());
    writeJson(host, file, hist.concat(open ? [] : [{ who: "me", text: said }], lines).slice(-12));
    writeJson(host, saidFile, addSaid(readJson(host, saidFile), st.clock.t, "party", (open ? [] : [{ who: "me", text: said }]).concat(lines)));
    return { status: 200, json: { lines, options: cleanOptions(j && j.options) } };
  }
  if (act === "banter") {
    const mates = cleanMates(body.mates);
    if (!mates.length) return bad(400, "no companions");
    if (!BANTER_CAUSES.includes(body.cause)) return bad(400, "bad cause");
    if (body.plain) return plain();
    if (!r) return ask(banterAsk(st, grid, words, mates, body.cause, text(body.about, 120), recentLines(body.recent), memoryFor(st, words, mem, null, vecs, { kind: "party" }, `${text(body.about, 120)} ${CAUSE_WORD[body.cause]}`, recall("banter"))), OUT.banter);
    const lines = cleanLines(parseAnswer(r), mates, 3, 120);
    if (!lines) return plain(failed());
    return { status: 200, json: { lines } };
  }
  if (act === "quest") {
    // a quest designed by a model in layers: the design when the job is taken, then one narration per step
    if (body.step === "design") {
      // a stranger's quest (the road's, or a board contract's): the premise the model told for it stands for the person
      if (!body.giver && body.premise) {
        const pr = cleanPremise(body.premise);
        if (!pr) return bad(400, "premise required");
        if (body.plain) return plain();
        const prompt = questStrangerDesignAsk(st, grid, words, pr, body.place, body.board === true, body.decisions, cleanMates(body.mates));
        if (prompt.length > bud("questDesign")) return plain(`the prompt is ${prompt.length} characters, over ${bud("questDesign")}`);
        if (!r) return ask(prompt, OUT.questDesign, "questDesign");
        if (r.error) return plain(failed());
        const design = designOf(parseAnswer(r));
        return design ? { status: 200, json: { design } } : plain(failed());
      }
      const p = personOf(st, String(body.giver || ""));
      const job = body.job && typeof body.job === "object" ? body.job : null;
      if (!p || !job) return bad(400, "giver and job required");
      if (body.plain) return plain();
      const rec = readRecaps(readJson(host, `saves/${id}/talks/recaps.json`) || {}, p.id);
      const prompt = questDesignAsk(st, grid, words, p, words.people[p.id] && words.people[p.id].card, knownOf(mem, rec, p.id), job, body.decisions, cleanMates(body.mates));
      if (prompt.length > bud("questDesign")) return plain(`the prompt is ${prompt.length} characters, over ${bud("questDesign")}`);
      if (!r) return ask(prompt, OUT.questDesign, "questDesign");
      if (r.error) return plain(failed());
      const design = designOf(parseAnswer(r));
      return design ? { status: 200, json: { design } } : plain(failed());
    }
    if (body.step === "layer") {
      const q = body.quest && typeof body.quest === "object" ? body.quest : {};
      const next = body.next && typeof body.next === "object" ? body.next : null;
      const ending = body.ending && typeof body.ending === "object" ? body.ending : null;
      if (!next && !ending) return bad(400, "next or ending required");
      if (body.plain) return plain();
      const gp = body.giver ? personOf(st, String(body.giver)) : null;
      // a stranger has no person in the world: the name the premise gave them
      const prompt = questLayerAsk(st, grid, words, q, gp ? personName(words, gp) : text(body.asker, 40), body.story, next, ending, cleanMates(body.mates));
      if (prompt.length > bud("questLayer")) return plain(`the prompt is ${prompt.length} characters, over ${bud("questLayer")}`);
      if (!r) return ask(prompt, OUT.questLayer, "questWords");
      if (r.error) return plain(failed());
      const j = parseAnswer(r);
      const told = j ? sentenceCut(j.text, 500) : "";
      return told ? { status: 200, json: { text: told } } : plain(failed());
    }
    const m = body.manifest;
    if (!m || typeof m !== "object" || !m.actions || !m.endings) return bad(400, "manifest required");
    if (body.plain) return plain();
    // a quest assembled from blocks, told in steps: the page keeps the premise and the beats between calls
    if (m.gen && ["premise", "scene", "endings"].includes(body.step)) {
      const gb = body.brief && typeof body.brief === "object" && Array.isArray(body.brief.scenes) ? body.brief : null;
      if (!gb) return bad(400, "brief required");
      const mates = cleanMates(body.mates);
      const premise = cleanPremise(body.premise);
      const beats = body.beats && typeof body.beats === "object" && !Array.isArray(body.beats) ? body.beats : {};
      const giverP = body.giver ? personOf(st, String(body.giver)) : null;
      const giver = giverP ? { name: (words.people[giverP.id] && words.people[giverP.id].name) || giverP.name, who: text(giverP.folk ? giverP.folk.kind : giverP.role, 40) } : null;
      const step = body.step;
      const prompt = step === "premise" ? questPremiseAsk(st, grid, words, m, gb, body.place, mates, giver, body.avoid, body.board === true)
        : step === "scene" ? questSceneAsk(st, grid, words, m, gb, String(body.scene || ""), premise, beats, mates)
        : questEndingsAsk(st, grid, words, m, gb, premise, beats);
      if (!prompt) return bad(404, "no such scene");
      const key = step === "premise" ? "questPremise" : step === "scene" ? "questScene" : "questEnd";
      if (prompt.length > bud(key)) return plain(`the prompt is ${prompt.length} characters, over ${bud(key)}`);
      if (!r) return ask(prompt, OUT[key], "questWords");
      if (r.error) return plain(failed());
      const j = parseAnswer(r);
      const got = step === "premise" ? cleanPremise(j) : step === "scene" ? cleanScene(j, gb, String(body.scene)) : cleanEndings(j, gb);
      if (!got) return plain(failed());
      return { status: 200, json: { [step]: got } };
    }
    // with a `brief` (a graph from code, the quest plugin's `wordsBrief`) the model only words it; without one it links
    // the slots itself
    const sk = body.brief && typeof body.brief === "object" && Array.isArray(body.brief.scenes) ? body.brief : null;
    const prompt = sk ? questWordsAsk(st, grid, words, m, sk, body.place) : questAsk(st, grid, words, m, body.place);
    const budget = sk ? bud("questWords") : bud("quest");
    if (prompt.length > budget) return plain(`the prompt is ${prompt.length} characters, over ${budget}`);
    if (!r) return ask(prompt, sk ? OUT.questWords : OUT.quest, sk ? "questWords" : "quest");
    if (r.error) return plain(failed());
    if (r.json && typeof r.json === "object") return { status: 200, json: { raw: r.json } };
    const raw = String(r.text || "").trim();
    if (!raw) return plain(failed());
    return { status: 200, json: { raw: raw.slice(0, 40000) } };
  }
  if (act === "rumours") {
    const here = placeOf(st, String(body.place || ""));
    if (!here || !here.found) return bad(404, "no such place");
    const day = Math.floor(st.clock.t / 1440);
    const have = words.rumours && words.rumours[here.id];
    if (have && have.day === day) return { status: 200, json: { lines: have.lines } };
    if (body.plain) return plain();
    const facts = gateFacts(st, words, here.id);
    if (!r) return ask(rumoursAsk(st, words, facts, here.id), OUT.rumours);
    const lines = cleanRumours(parseAnswer(r), st, words);
    if (!lines) return plain(failed());
    words.rumours = { ...(words.rumours || {}), [here.id]: { day, lines } };
    writeJson(host, wordsFile, words);
    return { status: 200, json: { lines } };
  }
  // the field book's entry: a higher level of knowledge is worded anew, a lower one reads what is stored
  if (act === "entry") {
    const key = typeof body.key === "string" ? body.key : "";
    if (!ENTRY_KEY.test(key)) return bad(400, "bad key");
    const name = text(body.name, 60), facts = cleanFacts(body.facts);
    if (!name || !facts.length) return bad(400, "name and facts required");
    const level = Math.max(0, Math.min(ENTRY_LEVELS, Math.trunc(Number(body.level)) || 0));
    const have = words.field && words.field[key];
    if (have && have.level >= level) return { status: 200, json: { text: have.text } };
    if (body.plain) return plain();
    // the `rumours` kind's model: the same small retelling of given lines, so it needs no line of its own in the settings
    if (!r) return ask(entryAsk({ name, kind: text(body.kind, 60), facts }), OUT.entry, "rumours");
    // the entry's own name was sent by the page too, so it may stand in the text even when it is a place only heard of
    const told = cleanEntry(parseAnswer(r), [name, ...facts], st, words);
    if (!told) return plain(failed());
    words.field = { ...(words.field || {}), [key]: { level, text: told } };
    writeJson(host, wordsFile, words);
    return { status: 200, json: { text: told } };
  }
  return bad(404, "no such route");
}
