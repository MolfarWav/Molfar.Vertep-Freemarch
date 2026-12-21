// Freemarch, the build plugin: a world for a new reign, written by a model from a direction.
// One step per route call (the pattern of Roleplay's World DM Start: a draft the player trims and
// accepts), each step one small JSON answer, so a small free model can do it. A step whose model call
// fails can be retried or filled with a plain default, so creation never depends on a model.
// Nothing here decides a number of the game: the realm plugin's `cleanRealm` clamps the spec when a
// reign starts. This file only keeps the words and keeps them short.
// Sandbox rules: no imports, no Unicode property escapes. Model calls are two-phase (pass A asks and
// writes nothing, pass B reads `host.llm.results` and commits).

export const STEPS = ["premise", "fronts", "court", "seeds", "book"];
const DOMAINS = ["force", "wealth", "sway", "intrigue", "lore"];
const DECK_KINDS = ["offer", "claim", "quarrel", "petition", "secret", "recruit", "favor"]; // copy of the realm plugin's list
const TONES = ["soft", "harsh", "merciless"];
const DRAFT_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

const text = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const int = (n, lo, hi, def) => (Number.isFinite(Number(n)) ? Math.max(lo, Math.min(hi, Math.round(Number(n)))) : def);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const writeJson = (host, path, v) => host.fs.write(path, JSON.stringify(v));
const bad = (status, error, more) => ({ status, json: { error, ...(more || {}) } });

// JSON as models really send it: wrapped in prose or a code fence, the last brace forgotten, or cut off
// when the answer ran out of room. Whatever was complete is kept: a list loses only its unfinished item.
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
  // close what was left open, first as it stands, then after the last value that was finished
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
    const s = body.slice(0, cut).replace(/[,s]+$/, "");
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
const SYSTEM = (lang) =>
  [
    "You help prepare a world for a game in which the player starts small and rises to rule: a company, a ship, a city, a kingdom.",
    "Answer with one JSON object and nothing else: no prose before or after it, no code fence.",
    `Write every name and every text value in ${lang || "the language of the player's direction"}. Keys stay in English.`,
    "Invent your own names: no real people, nothing taken from published books, games or films.",
    "Be concrete and short. A name is a name, not a description.",
  ].join("\n");
const TONE_LINE = { soft: "The world is forgiving: rivals can be won over.", harsh: "The world is hard: every gain has a price.", merciless: "The world is merciless: the weak are eaten and mercy is rare." };
function soFar(d) {
  const s = d.spec;
  const lines = [`The player's direction: ${d.direction}`, TONE_LINE[d.tone]];
  if (s.world) lines.push(`World: ${s.world}. ${s.premise}`, `The player is ${s.ruler.name}, starting as "${s.titles[0]}" and aiming for "${s.titles[s.titles.length - 1]}". What they lead: ${s.kind}.`);
  if (s.fronts) lines.push(`Powers: ${s.fronts.map((f) => `${f.name} (${f.threat ? "a threat" : "a faction"}; wants: ${f.goal})`).join("; ")}.`);
  if (s.people) lines.push(`The player's people: ${s.people.map((p) => `${p.name} (${p.role})`).join("; ")}.`);
  return lines.join("\n");
}
const ASK = {
  premise: () =>
    `Write the premise. JSON shape:
{"world": "name of the land or setting", "premise": "2-3 sentences: the place, the time, what is at stake", "kind": "what the player leads at the start, 2-4 words", "period": "week" or "month" or "season" (how long one turn of this story is),
 "titles": ["the player's title at the start", "second rank", "third", "fourth", "the top title"],
 "res": {"wealth": "this world's word for money", "supply": "its word for food and stores", "force": "its word for fighting strength", "sway": "its word for standing or legitimacy"},
 "ruler": {"name": "", "origin": "one sentence: where they come from", "nemesis": "one sentence: who stands against them and why", "secret": "one sentence: what must not come out",
   "skills": {"force": 0-3, "wealth": 0-3, "sway": 0-3, "intrigue": 0-3, "lore": 0-3}}}
The five skill numbers add up to 6 or 7.`,
  fronts: () =>
    `Write four or five powers of this world that move by themselves. One or two are threats nobody can bargain with (raiders, a plague, a cult); the rest are factions the player can deal with. JSON shape:
{"fronts": [{"name": "", "goal": "what it is working towards, one short sentence", "wants": "what it wants from the player, one short sentence", "threat": true or false,
  "stance": -6 to 6 (how it looks at the player now; leave 0 for a threat), "power": 1 to 3}]}
At least one faction is friendly (2 or more) and at least one is hostile (-3 or less).`,
  court: () =>
    `Write four people who stand closest to the player at the start. Each is best at one thing; make them four different things. JSON shape:
{"people": [{"name": "", "role": "what they are to the player, 1-3 words", "domain": "force" or "wealth" or "sway" or "intrigue" or "lore", "seat": "this world's name for the office of that domain",
  "skill": 2 or 3, "loyalty": -1 to 5, "drive": 1 to 3 (how much they want for themselves), "note": "one sentence: what moves them, or what they hide"}]}
One of them is not to be trusted yet (loyalty 0 or -1) and one wants a lot (drive 3).`,
  seeds: () =>
    `Write ten story seeds the game can turn into events later. Each fits one kind:
offer (a faction offers work or a deal), claim (a chance to take land or a place), quarrel (two of the player's people fall out), petition (common people ask for something), secret (something about the player may come out), recruit (someone offers their service), favor (a chance to win a faction over).
JSON shape: {"seeds": [{"kind": "", "text": "one sentence, names the people and places involved"}]}
Use every kind at least once.`,
  book: () =>
    `Write the lore of this world. JSON shape:
{"overview": "150-220 words: the lay of the land, its recent history, how people live, what everyone fears",
 "entries": [{"title": "a place, a custom, a law, a belief, a thing", "keys": ["1-3 words or short names that would appear in a story when this matters"], "text": "2-3 sentences"}]}
Eight to ten entries. Do not repeat the powers and the people already written: add what stands around them.`,
};

// ---------- cleaning each step's answer into the draft ----------
const CLEAN = {
  premise(j) {
    const r = j.ruler || {};
    const titles = list(j.titles, 5).map((t) => text(t, 40)).filter(Boolean);
    if (!text(j.world, 80) || !text(j.premise, 900) || !text(r.name, 60) || titles.length < 2) return null;
    while (titles.length < 5) titles.splice(titles.length - 1, 0, titles[titles.length - 2]);
    const res = {};
    for (const k of ["wealth", "supply", "force", "sway"]) res[k] = { name: text(j.res && j.res[k], 40) };
    const skills = {};
    for (const d of DOMAINS) skills[d] = int(r.skills && r.skills[d], 0, 3, 1);
    return { world: text(j.world, 80), premise: text(j.premise, 900), kind: text(j.kind, 60), period: ["week", "month", "season"].includes(j.period) ? j.period : "week", titles, res,
      ruler: { name: text(r.name, 60), origin: text(r.origin, 240), nemesis: text(r.nemesis, 240), secret: text(r.secret, 240), skills } };
  },
  fronts(j) {
    const fronts = list(j.fronts, 6).map((f) => ({ name: text(f && f.name, 60), goal: text(f && f.goal, 160), wants: text(f && f.wants, 160), threat: !!(f && f.threat), stance: int(f && f.stance, -6, 6, 0), power: int(f && f.power, 1, 3, 1), size: 6 })).filter((f) => f.name);
    if (fronts.length < 2) return null;
    if (!fronts.some((f) => !f.threat)) fronts[0].threat = false; // someone must be there to talk to
    return { fronts };
  },
  court(j) {
    const people = list(j.people, 6).map((p) => {
      const domain = DOMAINS.includes(p && p.domain) ? p.domain : "force";
      return { name: text(p && p.name, 60), role: text(p && p.role, 40), domain, seat: text(p && p.seat, 40), skill: { [domain]: int(p && p.skill, 1, 3, 2) }, loyalty: int(p && p.loyalty, -3, 6, 2), drive: int(p && p.drive, 1, 3, 1), note: text(p && p.note, 240), circle: true };
    }).filter((p) => p.name);
    if (!people.length) return null;
    return { people };
  },
  seeds(j) {
    const seeds = list(j.seeds, 14).map((s) => ({ kind: s && s.kind, text: text(s && s.text, 240) })).filter((s) => DECK_KINDS.includes(s.kind) && s.text);
    return seeds.length ? { seeds } : null;
  },
  book(j) {
    const entries = list(j.entries, 14).map((e) => ({ title: text(e && e.title, 80), keys: list(e && e.keys, 4).map((k) => text(k, 40)).filter(Boolean), text: text(e && e.text, 600) })).filter((e) => e.title && e.text);
    const overview = text(j.overview, 2000);
    return overview || entries.length ? { lore: { overview, entries } } : null;
  },
};
// The same steps without a model: plain, in English, built from the player's own words where possible.
const PLAIN = {
  premise: (d) => ({ world: "Unnamed land", premise: d.direction, kind: "a small company", period: "week", titles: ["Captain", "Commander", "Lord", "Prince", "Sovereign"],
    res: { wealth: { name: "Coin" }, supply: { name: "Stores" }, force: { name: "Blades" }, sway: { name: "Standing" } },
    ruler: { name: "The Captain", origin: "", nemesis: "", secret: "", skills: { force: 1, wealth: 1, sway: 2, intrigue: 1, lore: 1 } } }),
  fronts: () => ({ fronts: [
    { name: "The Free Town", goal: "Keep the trade road open", wants: "Guards it can afford", threat: false, stance: 2, power: 1, size: 6 },
    { name: "The Old House", goal: "Take back what it once held", wants: "The newcomers gone", threat: false, stance: -3, power: 2, size: 6 },
    { name: "The Order", goal: "Raise a house of its own", wants: "Safe roads for pilgrims", threat: false, stance: 0, power: 1, size: 5 },
    { name: "The Raiders", goal: "A winter raid", wants: "", threat: true, stance: 0, power: 2, size: 6 }] }),
  court: () => ({ people: [["Banner", "second in command", "force", "Marshal", 3, 1, 3], ["Purse", "keeper of the chest", "wealth", "Treasurer", 2, 3, 1], ["Voice", "the one who speaks for you", "sway", "Speaker", 2, 3, 2], ["Shadow", "the one who listens", "intrigue", "Spymaster", 3, 4, 2]]
    .map(([name, role, domain, seat, skill, loyalty, drive]) => ({ name, role, domain, seat, skill: { [domain]: skill }, loyalty, drive, note: "", circle: true })) }),
  seeds: () => ({ seeds: [] }),
  book: (d) => ({ lore: { overview: d.direction, entries: [] } }),
};
function merge(d, part) {
  if (part.lore) d.lore = part.lore;
  else Object.assign(d.spec, part);
  if (part.people) {
    // the first person of a domain takes its seat
    const seats = [];
    for (const [i, p] of part.people.entries()) if (!seats.some((s) => s.domain === p.domain)) seats.push({ domain: p.domain, name: p.seat, holder: `p${i + 1}` });
    d.spec.offices = seats;
  }
}

// ---------- the world's book and document, assembled by code from the draft ----------
// The book is a Roleplay-format lorebook and the document a Data Bank file, so both can be carried into
// Roleplay or come from it later.
export function assemble(d) {
  const s = d.spec;
  if (!s.world) return;
  const entries = [];
  const add = (title, keys, content, memo, constant) => entries.push({ uid: entries.length + 1, title, memo, keys: keys.filter(Boolean), status: constant ? "constant" : "normal", content, enabled: true, position: "before_char", order: 100 });
  add(s.world, [s.world], `${s.world}: ${s.premise}`, "freemarch:world", true);
  for (const f of s.fronts || []) add(f.name, [f.name], `${f.name}: ${f.goal}${f.wants ? ` It wants: ${f.wants}` : ""}`, "freemarch:front");
  for (const p of s.people || []) add(p.name, [p.name], `${p.name}: ${p.role}.${p.note ? ` ${p.note}` : ""}`, "freemarch:person");
  for (const e of (d.lore && d.lore.entries) || []) add(e.title, e.keys.length ? e.keys : [e.title], `${e.title}: ${e.text}`, "freemarch:lore");
  d.book = { id: `freemarch-${d.id}`, name: s.world, globalActive: false, entries };
  const chunks = [`${s.world}. ${s.premise}`];
  if (d.lore && d.lore.overview) for (const para of d.lore.overview.split(/(?<=[.!?])\s+(?=\S)/).reduce((acc, sent) => {
    if (!acc.length || (acc[acc.length - 1] + sent).length > 500) acc.push(sent);
    else acc[acc.length - 1] += ` ${sent}`;
    return acc;
  }, [])) chunks.push(para);
  if (s.ruler) chunks.push([`${s.ruler.name}, ${s.titles[0]}.`, s.ruler.origin, s.ruler.nemesis].filter(Boolean).join(" "));
  for (const e of entries.slice(1)) chunks.push(e.content);
  const size = chunks.reduce((n, c) => n + c.length, 0);
  d.doc = { id: `freemarch-${d.id}`, name: `${s.world}: the world`, enabled: true, size, chunks: chunks.map((t, i) => ({ i, text: t })) };
}
export function viewOf(d) {
  return { id: d.id, direction: d.direction, tone: d.tone, lang: d.lang, steps: STEPS.map((id) => ({ id, state: d.done.includes(id) ? (d.plain.includes(id) ? "plain" : "done") : "todo" })), next: STEPS.find((x) => !d.done.includes(x)) || null,
    ready: d.done.length >= 3, spec: d.spec, lore: d.lore || null, book: d.book ? { entries: d.book.entries.length } : null, doc: d.doc ? { chunks: d.doc.chunks.length, size: d.doc.size } : null, failed: d.failed || null };
}
// A questionnaire's answers become one direction: the same pipeline builds both doors.
export function directionOf(body) {
  const a = body.answers && typeof body.answers === "object" ? body.answers : null;
  const own = text(body.direction, 600);
  if (!a) return own;
  const lines = [["genre", "Genre and time"], ["who", "Who the player is"], ["start", "What they start with"], ["aim", "What they want to become"], ["magic", "Magic and the uncanny"], ["enemy", "Who stands against them"], ["mood", "Mood"]]
    .map(([k, label]) => (text(a[k], 160) ? `${label}: ${text(a[k], 160)}.` : "")).filter(Boolean);
  return text([own].concat(lines).filter(Boolean).join(" "), 1400);
}

export function handleRoute(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  if (path !== "/build/drafts" && !path.startsWith("/build/drafts/")) return null;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const parts = path.split("/").slice(3);
  if (!parts.length) {
    if (req.method !== "POST") return bad(405, "method not allowed");
    const direction = directionOf(body);
    if (direction.length < 8) return bad(400, "a direction is needed: one sentence about the world and who you are in it");
    const idx = readJson(host, "drafts/index.json") || { next: 1 };
    const d = { id: `d${idx.next}`, direction, tone: TONES.includes(body.tone) ? body.tone : "harsh", lang: text(body.lang, 30), done: [], plain: [], spec: {}, at: new Date().toISOString() };
    writeJson(host, "drafts/index.json", { next: idx.next + 1 });
    writeJson(host, `drafts/${d.id}.json`, d);
    return { status: 201, json: viewOf(d) };
  }
  const id = parts[0];
  if (!DRAFT_ID.test(id)) return bad(400, "bad draft id");
  const d = readJson(host, `drafts/${id}.json`);
  if (!d) return bad(404, "no such draft");
  const act = parts[1] || "";
  if (!act && req.method === "GET") return { status: 200, json: viewOf(d) };
  if (!act && req.method === "DELETE") {
    host.fs.remove(`drafts/${id}.json`);
    return { status: 200, json: { ok: true } };
  }
  if (req.method !== "POST") return bad(405, "method not allowed");
  if (act === "step") {
    const step = STEPS.find((x) => !d.done.includes(x));
    if (!step) return { status: 200, json: viewOf(d) };
    const commit = (part, plain) => {
      merge(d, part);
      d.done.push(step);
      if (plain) d.plain.push(step);
      d.failed = null;
      assemble(d);
      writeJson(host, `drafts/${id}.json`, d);
      return { status: 200, json: viewOf(d) };
    };
    if (body.plain) return commit(PLAIN[step](d), true);
    const r = host.llm.results.step;
    if (!r) {
      // pass A: ask, write nothing
      host.llm.request("step", { messages: [{ role: "system", content: SYSTEM(d.lang) }, { role: "user", content: `${soFar(d)}\n\n${ASK[step]()}${d.lang ? `\nLanguage of every text value: ${d.lang}.` : ""}` }], reasoning: "low", presetParams: { temperature: 0.9, max_tokens: step === "book" ? 5000 : 3500 } });
      return { __llmPending: true, stash: { step } };
    }
    // pass B: a failed or unusable answer changes nothing but the note of the failure; the client offers
    // "try again" and "fill this step plainly"
    const j = r.error || !r.text ? null : parseAnswer(r);
    const part = j ? CLEAN[step](j) : null;
    if (!part) {
      d.failed = { step, reason: r.error ? "model" : j ? "unusable" : "not-json", detail: text(r.error || r.text, 200) };
      writeJson(host, `drafts/${id}.json`, d);
      return { status: 502, json: { error: "the model's answer could not be used for this step", ...viewOf(d) } };
    }
    return commit(part, false);
  }
  if (act === "trim") {
    // the player removes what they do not want; nothing is added here
    const drop = body.drop && typeof body.drop === "object" ? body.drop : {};
    const cut = (arr, idxs) => (Array.isArray(arr) ? arr.filter((_, i) => !list(idxs, 20).includes(i)) : arr);
    if (d.spec.fronts) {
      const left = cut(d.spec.fronts, drop.fronts);
      if (left.length < 2 || !left.some((f) => !f.threat)) return bad(409, "a world needs at least two powers, one of them open to talk");
      d.spec.fronts = left;
    }
    if (d.spec.people && list(drop.people, 20).length) {
      d.spec.people = cut(d.spec.people, drop.people);
      merge(d, { people: d.spec.people });
    }
    if (d.spec.seeds) d.spec.seeds = cut(d.spec.seeds, drop.seeds);
    if (d.lore) d.lore.entries = cut(d.lore.entries, drop.entries);
    assemble(d);
    writeJson(host, `drafts/${id}.json`, d);
    return { status: 200, json: viewOf(d) };
  }
  return bad(404, "unknown action");
}
