// Freemarch, the quest plugin: text quests as code (the design notes, the choices of
//  on that issue). A quest is a small acyclic graph of scenes. Code owns a manifest of action and ending
// slots (eligibility, costs, how a choice resolves, every effect); a model only writes the prose and links the slots.
// This file checks a graph against its manifest by walking every feasible path, runs a quest one choice at a time with
// seeded 2d6, holds four hand-written quests that need no model at all, and assembles new quests from a
// library of blocks: `assembleQuest`, at the end of the file.
//
// The model call is voice's; land settles a run's `done` summary. Land does not settle what only assembled quests
// move yet (a companion's wound and trust, the giver's trust, a place's gratitude, items), and no assembled quest is
// offered in play until samples are approved.
//
// Sandbox rules (the engine's QuickJS worker): no imports, no clock, no random calls: randomness is the seeded `rng`.
//
// Copied (plugins cannot import each other): the seeded hash, `rng` and `bandOf` from this repository,
// `plugins/land/plugin.js` at ca3b57a.

export const QUEST_RULES = {
  v: 1,
  rawMax: 24576, // bytes of a model's answer, checked before parsing
  depthMax: 12, // nesting of the parsed JSON
  scenes: [3, 14],
  endings: [1, 6],
  choices: [2, 4],
  textMax: 600,
  labelMax: 72,
  walkMax: 40000, // distinct states the path walk may visit before it gives up on a graph
  modMax: 3, // a roll's modifier, after flags, stays within plus or minus this
  // Path limits by size, as shares: `gain` and `loss` of the reward reference M (loss also of the disposable coins),
  // `hp` of the maximum health (also of a companion's), `xp` of a usual contract's XP at the party's rank. `bond` is
  // the steps a companion's or the quest giver's trust may move each way, `standing` the points a place's gratitude
  // may move each way. Starting hypotheses (review section 6). No dragon in the first slice.
  // Decisions 3 to 12 over the three sizes.
  sizes: {
    trifle: { decisions: [3, 5], gain: 0.1, loss: 0.05, hp: 0.15, xp: 0.25, bond: 1, standing: 3, items: 0 },
    adventure: { decisions: [5, 8], gain: 0.35, loss: 0.15, hp: 0.3, xp: 0.5, bond: 2, standing: 6, items: 1 },
    matter: { decisions: [8, 12], gain: 0.75, loss: 0.3, hp: 0.5, xp: 1, bond: 3, standing: 12, items: 1 },
  },
  weights: {
    road: { trifle: 80, adventure: 17, matter: 2.8 },
    guild: { trifle: 30, adventure: 50, matter: 19.5 },
  },
  refMax: 2, // M is at most this many times the benchmark
};

export const SIZES = ["trifle", "adventure", "matter"];
export const BANDS = ["miss", "nobut", "yesbut", "full"];
// how a choice resolves, and the outcomes a choice's `next` must name, exactly
export const MODES = { done: ["done"], roll: BANDS, battle: ["win", "withdraw", "lose"] };
// what an outcome or an ending may change; records are the durable results whose owner exists (a clue becomes a
// land rumour when land settles it). `mateHp` wounds the quest's companion, `bond` moves that companion's trust and
// `giver` the quest giver's (in steps), `standing` the place's gratitude (in points), `item` gains (+1) or loses (-1)
// one item (land picks which), `tick` moves the quest's clock. Land does not settle the new ones yet.
export const EFFECTS = ["coins", "hp", "xp", "minutes", "set", "record", "mateHp", "bond", "giver", "standing", "item", "tick"];
export const RECORDS = ["clue", "helped"];

const ID = /^[a-z][a-z0-9_]{0,23}$/;
const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, num(n)));
const own = (o, k) => o != null && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (o) => o != null && typeof o === "object" && !Array.isArray(o);
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------- seeded randomness (copy, see the header) ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
export function rng(seed, ...keys) {
  let a = hash(`${seed}|${keys.join("|")}`);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function bandOf(total) {
  return total <= 5 ? "miss" : total <= 7 ? "nobut" : total <= 10 ? "yesbut" : "full";
}

// ---------- sizes and the reward reference ----------
// M (review section 6): the larger of the routine contract benchmark and the disposable coins, at most `refMax`
// benchmarks. Frozen when the invitation is made.
export function rewardRef(o) {
  const bench = Math.max(1, Math.round(num(o?.benchmark)));
  const disposable = Math.max(0, num(o?.purse) - num(o?.reserve));
  return Math.round(clamp(disposable, bench, bench * QUEST_RULES.refMax));
}
// The limits of one complete path for a size and an entry snapshot. Health keeps the retreat floor of 1.
export function capsFor(size, entry) {
  const s = QUEST_RULES.sizes[size] || QUEST_RULES.sizes.trifle;
  const e = entryOf(entry);
  return {
    decisions: s.decisions.slice(),
    gain: Math.round(s.gain * e.M),
    loss: Math.round(s.loss * Math.min(e.M, disposableOf(e))),
    hp: Math.max(0, Math.min(Math.round(s.hp * e.hpMax), e.hp - 1)),
    xp: Math.round(s.xp * e.xpRef),
    // what exists only with a companion, a quest giver or a full bag is 0 without them
    mateHp: e.mate ? Math.max(0, Math.min(Math.round(s.hp * e.mate.hpMax), e.mate.hp - 1)) : 0,
    bond: e.mate ? num(s.bond) : 0,
    giver: e.giver ? num(s.bond) : 0,
    standing: num(s.standing),
    itemIn: num(s.items),
    itemOut: Math.min(1, e.bag),
  };
}
// A skill rank (0 to 5) as a roll modifier: 0, 1, 1, 2, 2, 3.
export function skillMod(rank) {
  return Math.floor((clamp(Math.round(num(rank)), 0, 5) + 1) / 2);
}
function entryOf(entry) {
  const e = entry || {};
  const hpMax = Math.max(1, Math.round(num(e.hpMax) || 1));
  let mate = null;
  if (isObj(e.mate)) {
    const mMax = Math.max(1, Math.round(num(e.mate.hpMax) || 1));
    mate = { who: String(e.mate.who ?? "c1").slice(0, 24), hpMax: mMax, hp: clamp(e.mate.hp == null ? mMax : Math.round(num(e.mate.hp)), 1, mMax) };
  }
  const giver = typeof e.giver === "string" && e.giver ? e.giver.slice(0, 40) : null;
  const bag = Math.max(0, Math.round(num(e.bag)));
  const skills = {};
  if (isObj(e.skills)) for (const [k, v] of Object.entries(e.skills)) if (/^[a-z]{2,16}$/.test(k)) skills[k] = clamp(Math.round(num(v)), 0, 5);
  const caps = new Set(Array.isArray(e.caps) ? e.caps.filter((c) => typeof c === "string") : []);
  if (mate) caps.add("mates");
  if (giver) caps.add("giver");
  if (bag > 0) caps.add("bag");
  return {
    mate,
    giver,
    place: typeof e.place === "string" ? e.place.slice(0, 40) : "",
    bag,
    skills,
    seed: String(e.seed ?? ""),
    id: String(e.id ?? "q"),
    lang: e.lang === "uk" ? "uk" : "en",
    purse: Math.max(0, Math.round(num(e.purse))),
    reserve: Math.max(0, Math.round(num(e.reserve))),
    hp: clamp(e.hp == null ? hpMax : Math.round(num(e.hp)), 1, hpMax), // a missing hp is full health; 0 is not
    hpMax,
    M: Math.max(1, Math.round(num(e.M) || 1)),
    xpRef: Math.max(0, Math.round(num(e.xpRef))),
    caps: [...caps],
  };
}
const disposableOf = (e) => Math.max(0, e.purse - e.reserve);

// A size for an invitation from the weights of its source. Sizes not in `allowed` (no frame or no plain quest for
// them) hand their weight to the nearest smaller allowed size (review section 6); none allowed gives null.
export function pickSize(seed, key, source, allowed) {
  const w = QUEST_RULES.weights[source] || QUEST_RULES.weights.road;
  const ok = SIZES.filter((s) => (allowed || SIZES).includes(s));
  if (!ok.length) return null;
  const mass = Object.fromEntries(ok.map((s) => [s, 0]));
  for (let i = 0; i < SIZES.length; i++) {
    let j = i;
    while (j >= 0 && !ok.includes(SIZES[j])) j--;
    if (j >= 0) mass[SIZES[j]] += w[SIZES[i]] || 0;
  }
  const total = ok.reduce((n, s) => n + mass[s], 0);
  if (total <= 0) return ok[0];
  let r = rng(seed, "quest-size", key)() * total;
  for (const s of ok) {
    r -= mass[s];
    if (r < 0) return s;
  }
  return ok[ok.length - 1];
}

// ---------- strict parsing of a model's answer ----------
function utf8Bytes(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c < 0xdc00) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}
// One complete object, optionally inside a single code fence; duplicate keys are an error. No loose brace recovery:
// it can change what a graph means (review section 3).
export function parseStrict(text) {
  if (typeof text !== "string") return { ok: false, error: "not text" };
  if (utf8Bytes(text) > QUEST_RULES.rawMax) return { ok: false, error: "too long" };
  let src = text.trim();
  const fence = /^```[A-Za-z]*\r?\n([\s\S]*?)\r?\n```$/.exec(src);
  if (fence) src = fence[1].trim();
  let i = 0;
  const fail = (m) => {
    throw new Error(`${m} at ${i}`);
  };
  const ws = () => {
    while (i < src.length && (src[i] === " " || src[i] === "\t" || src[i] === "\n" || src[i] === "\r")) i++;
  };
  const string = () => {
    i++; // the opening quote
    let out = "";
    for (;;) {
      if (i >= src.length) fail("unterminated string");
      const c = src[i];
      if (c === '"') {
        i++;
        return out;
      }
      if (c.charCodeAt(0) < 0x20) fail("control character in a string");
      if (c !== "\\") {
        out += c;
        i++;
        continue;
      }
      const e = src[i + 1];
      const simple = { '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t" };
      if (own(simple, e)) {
        out += simple[e];
        i += 2;
      } else if (e === "u" && /^[0-9a-fA-F]{4}$/.test(src.slice(i + 2, i + 6))) {
        out += String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16));
        i += 6;
      } else fail("bad escape");
    }
  };
  const value = (depth) => {
    if (depth > QUEST_RULES.depthMax) fail("nested too deep");
    ws();
    const c = src[i];
    if (c === "{") {
      i++;
      const out = {};
      ws();
      if (src[i] === "}") {
        i++;
        return out;
      }
      for (;;) {
        ws();
        if (src[i] !== '"') fail("expected a key");
        const k = string();
        if (k === "__proto__" || own(out, k)) fail(`duplicate or reserved key "${k}"`);
        ws();
        if (src[i] !== ":") fail("expected :");
        i++;
        out[k] = value(depth + 1);
        ws();
        if (src[i] === ",") {
          i++;
          continue;
        }
        if (src[i] === "}") {
          i++;
          return out;
        }
        fail("expected , or }");
      }
    }
    if (c === "[") {
      i++;
      const out = [];
      ws();
      if (src[i] === "]") {
        i++;
        return out;
      }
      for (;;) {
        out.push(value(depth + 1));
        ws();
        if (src[i] === ",") {
          i++;
          continue;
        }
        if (src[i] === "]") {
          i++;
          return out;
        }
        fail("expected , or ]");
      }
    }
    if (c === '"') return string();
    for (const [word, v] of [["true", true], ["false", false], ["null", null]]) {
      if (src.startsWith(word, i)) {
        i += word.length;
        return v;
      }
    }
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(src.slice(i, i + 40));
    if (!m) fail("unexpected character");
    i += m[0].length;
    return Number(m[0]);
  };
  try {
    const v = value(0);
    ws();
    if (i !== src.length) fail("text after the object");
    if (!isObj(v)) return { ok: false, error: "not an object" };
    return { ok: true, value: v };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

// Plain renderable text: whitespace collapsed, no control characters, no markup, within the length. Null when unusable.
export function cleanText(s, max) {
  if (typeof s !== "string") return null;
  const t = s.replace(/\s+/g, " ").trim();
  if (!t || t.length > max) return null;
  if (/[\u0000-\u001f\u007f]/.test(t) || /<[A-Za-z!/]/.test(t)) return null;
  return t;
}

// ---------- the shape (the review's JSON Schema, section 3) ----------
const keysExactly = (o, need, may) => Object.keys(o).every((k) => need.includes(k) || (may || []).includes(k)) && need.every((k) => own(o, k));
// Shape errors of a quest object; [] when it has the schema's shape. Text and labels are checked later, with the
// manifest at hand, because an unusable label of a known action can be replaced by the code label.
export function shapeErrors(q) {
  const errs = [];
  if (!isObj(q)) return ["not an object"];
  if (!keysExactly(q, ["v", "start", "scenes", "endings"])) errs.push("top-level keys");
  if (q.v !== 1) errs.push("v must be 1");
  if (typeof q.start !== "string" || !ID.test(q.start)) errs.push("start id");
  const [sMin, sMax] = QUEST_RULES.scenes;
  const [eMin, eMax] = QUEST_RULES.endings;
  const [cMin, cMax] = QUEST_RULES.choices;
  if (!Array.isArray(q.scenes) || q.scenes.length < sMin || q.scenes.length > sMax) errs.push(`scenes: ${sMin} to ${sMax}`);
  if (!Array.isArray(q.endings) || q.endings.length < eMin || q.endings.length > eMax) errs.push(`endings: ${eMin} to ${eMax}`);
  if (errs.length) return errs;
  q.scenes.forEach((s, n) => {
    const at = `scene ${n}`;
    if (!isObj(s) || !keysExactly(s, ["id", "text", "choices"])) return errs.push(`${at}: keys`);
    if (typeof s.id !== "string" || !ID.test(s.id)) errs.push(`${at}: id`);
    if (typeof s.text !== "string") errs.push(`${at}: text`);
    if (!Array.isArray(s.choices) || s.choices.length < cMin || s.choices.length > cMax) return errs.push(`${at}: ${cMin} to ${cMax} choices`);
    s.choices.forEach((c, k) => {
      const where = `${at} choice ${k}`;
      if (!isObj(c) || !keysExactly(c, ["action", "label", "next"])) return errs.push(`${where}: keys`);
      if (typeof c.action !== "string" || !ID.test(c.action)) errs.push(`${where}: action id`);
      if (typeof c.label !== "string") errs.push(`${where}: label`);
      if (!isObj(c.next) || !Object.values(MODES).some((outs) => keysExactly(c.next, outs))) return errs.push(`${where}: next`);
      for (const t of Object.values(c.next)) if (typeof t !== "string" || !ID.test(t)) errs.push(`${where}: target id`);
    });
  });
  q.endings.forEach((e, n) => {
    const at = `ending ${n}`;
    if (!isObj(e) || !keysExactly(e, ["id", "text", "finish"])) return errs.push(`${at}: keys`);
    if (typeof e.id !== "string" || !ID.test(e.id)) errs.push(`${at}: id`);
    if (typeof e.text !== "string") errs.push(`${at}: text`);
    if (typeof e.finish !== "string" || !ID.test(e.finish)) errs.push(`${at}: finish id`);
  });
  return errs;
}

// ---------- path state, shared by the walk and the runner ----------
// `strict` (the walk) reports any effect past a limit; the runner clamps instead, so even a graph that slipped past
// the walk cannot pay more than its size allows.
function freshState(e) {
  return {
    flags: [], once: [], gain: 0, loss: 0, spent: 0, hp: e.hp, hurt: 0, xp: 0, minutes: 0, records: [],
    mateHp: e.mate ? e.mate.hp : 0, mateHurt: 0, bondUp: 0, bondDown: 0, giverUp: 0, giverDown: 0, standUp: 0, standDown: 0,
    itemsIn: 0, itemsOut: 0, clock: 0, marks: [],
  };
}
// The parts of a path state the checks read (minutes are never limited; a flag counts only if some need reads it),
// in a fixed order: two paths that arrive at the same node with the same key meet the same checks from there
// on, so the walk visits the pair once.
// With `proven` (every limit but the coins left in the purse holds on every path, see `boundsHold`) only what can
// still lock a choice or overdraw the purse is kept: the flags needs read, the spent once-actions, the coins
// available and the clock.
function stateKey(st, read, proven) {
  const sorted = (a) => (Array.isArray(a) ? a.slice().sort().join(",") : "");
  const flags = read ? st.flags.filter((f) => read.has(f)) : st.flags;
  if (proven) return [sorted(flags), sorted(st.once), st.gain - st.loss - st.spent, num(st.clock)].join("|");
  return [sorted(flags), sorted(st.once), sorted(st.records), st.gain, st.loss, st.spent, st.hp, st.hurt, st.xp, num(st.mateHp), num(st.mateHurt), num(st.bondUp), num(st.bondDown), num(st.giverUp), num(st.giverDown), num(st.standUp), num(st.standDown), num(st.itemsIn), num(st.itemsOut), num(st.clock)].join("|");
}
const available = (st, e) => disposableOf(e) + st.gain - st.loss - st.spent;
function needsMet(needs, st) {
  if (!needs) return true;
  const has = (f) => st.flags.includes(f);
  if (Array.isArray(needs.all) && !needs.all.every(has)) return false;
  if (Array.isArray(needs.any) && needs.any.length && !needs.any.some(has)) return false;
  if (Array.isArray(needs.not) && needs.not.some(has)) return false;
  if (needs.clockMax != null && num(st.clock) > num(needs.clockMax)) return false;
  if (needs.clockMin != null && num(st.clock) < num(needs.clockMin)) return false;
  return true;
}
// Why an action cannot be taken now, or null when it can.
function lockOf(id, act, st, e) {
  if (!act) return "unknown";
  if (act.once && st.once.includes(id)) return "spent";
  if (act.mode === "battle" && !e.caps.includes("battle")) return "cap";
  if (act.needs?.cap && !e.caps.includes(act.needs.cap)) return "cap";
  if (!needsMet(act.needs, st)) return "needs";
  if (num(act.cost?.coins) > available(st, e)) return "coins";
  return null;
}
// Applies one effect; returns what was applied and whether a strict limit was passed.
function applyEffect(st, eff, caps, e, strict) {
  const got = {};
  let over = null;
  if (!eff) return { got, over };
  const coins = Math.round(num(eff.coins));
  if (coins > 0) {
    const g = strict ? coins : Math.max(0, Math.min(coins, caps.gain - st.gain));
    if (st.gain + g > caps.gain) over = "gain";
    st.gain += g;
    got.coins = g;
  } else if (coins < 0) {
    const want = -coins;
    const l = strict ? want : Math.max(0, Math.min(want, caps.loss - st.loss, available(st, e)));
    if (st.loss + l > caps.loss || l > available(st, e)) over = "loss";
    st.loss += l;
    got.coins = -l;
  }
  const hp = Math.round(num(eff.hp));
  if (hp < 0) {
    const want = -hp;
    const h = strict ? want : Math.max(0, Math.min(want, caps.hp - st.hurt, st.hp - 1));
    if (st.hurt + h > caps.hp || st.hp - h < 1) over = "hp";
    st.hurt += h;
    st.hp -= h;
    got.hp = -h;
  } else if (hp > 0) {
    const before = st.hp;
    st.hp = Math.min(e.hpMax, st.hp + hp);
    got.hp = st.hp - before;
  }
  const xp = Math.max(0, Math.round(num(eff.xp)));
  if (xp) {
    const x = strict ? xp : Math.max(0, Math.min(xp, caps.xp - st.xp));
    if (st.xp + x > caps.xp) over = "xp";
    st.xp += x;
    got.xp = x;
  }
  const minutes = Math.max(0, Math.round(num(eff.minutes)));
  if (minutes) {
    st.minutes += minutes;
    got.minutes = minutes;
  }
  if (Array.isArray(eff.set)) {
    for (const f of eff.set) if (typeof f === "string" && !st.flags.includes(f)) st.flags.push(f);
    if (eff.set.length) got.set = eff.set.slice();
  }
  if (RECORDS.includes(eff.record) && !st.records.includes(eff.record)) {
    st.records.push(eff.record);
    got.record = eff.record;
  }
  // the companion's wound: within the size's share of their health, never below 1
  const mh = Math.round(num(eff.mateHp));
  if (mh < 0) {
    const room = e.mate ? Math.min(num(caps.mateHp) - num(st.mateHurt), num(st.mateHp) - 1) : 0;
    const h = strict ? -mh : Math.max(0, Math.min(-mh, room));
    if (h > room) over = "mateHp";
    st.mateHurt = num(st.mateHurt) + h;
    st.mateHp = num(st.mateHp) - h;
    got.mateHp = -h;
  }
  // trust and gratitude move each way within their own limit; with nobody to hold them they cannot move
  for (const [key, up, down, has] of [["bond", "bondUp", "bondDown", !!e.mate], ["giver", "giverUp", "giverDown", !!e.giver], ["standing", "standUp", "standDown", true]]) {
    const n = Math.round(num(eff[key]));
    if (!n) continue;
    const field = n > 0 ? up : down;
    const room = has ? num(caps[key]) - num(st[field]) : 0;
    const v = strict ? Math.abs(n) : Math.max(0, Math.min(Math.abs(n), room));
    if (v > room) over = key;
    st[field] = num(st[field]) + v;
    got[key] = n > 0 ? v : -v;
  }
  const item = Math.round(num(eff.item));
  if (item) {
    const field = item > 0 ? "itemsIn" : "itemsOut";
    const room = num(item > 0 ? caps.itemIn : caps.itemOut) - num(st[field]);
    const v = strict ? Math.abs(item) : Math.max(0, Math.min(Math.abs(item), room));
    if (v > room) over = "item";
    st[field] = num(st[field]) + v;
    got.item = item > 0 ? v : -v;
  }
  const tick = Math.max(0, Math.round(num(eff.tick)));
  if (tick) {
    st.clock = num(st.clock) + tick;
    got.tick = tick;
  }
  return { got, over };
}
function payCost(st, act) {
  const coins = Math.max(0, Math.round(num(act.cost?.coins)));
  const minutes = Math.max(0, Math.round(num(act.cost?.minutes)));
  st.spent += coins;
  st.minutes += minutes;
  return { coins, minutes };
}

// ---------- the check ----------
// Checks a parsed answer against its manifest and the entry snapshot. Returns { ok, quest, errors }: `quest` is the
// graph with normalized text, code labels where a model's label was unusable, and the pinned language.
export function checkQuest(raw, manifest, entry) {
  const e = entryOf(entry);
  const errors = shapeErrors(raw);
  if (errors.length) return { ok: false, errors };
  const q = clone(raw);
  const acts = manifest?.actions || {};
  const ends = manifest?.endings || {};
  // text and labels
  for (const s of q.scenes) {
    const t = cleanText(s.text, QUEST_RULES.textMax);
    if (t == null) errors.push(`scene ${s.id}: unusable text`);
    else s.text = t;
    for (const c of s.choices) {
      const l = cleanText(c.label, QUEST_RULES.labelMax);
      if (l != null) c.label = l;
      else if (acts[c.action]?.label?.[e.lang]) c.label = acts[c.action].label[e.lang];
      else errors.push(`scene ${s.id}: unusable label for ${c.action}`);
    }
  }
  for (const end of q.endings) {
    const t = cleanText(end.text, QUEST_RULES.textMax);
    if (t == null) errors.push(`ending ${end.id}: unusable text`);
    else end.text = t;
  }
  // ids, links and slots
  const scenes = new Map(q.scenes.map((s) => [s.id, s]));
  const endings = new Map(q.endings.map((x) => [x.id, x]));
  const ids = q.scenes.map((s) => s.id).concat(q.endings.map((x) => x.id));
  if (new Set(ids).size !== ids.length) errors.push("node ids are not unique");
  if (!scenes.has(q.start)) errors.push("start is not a scene");
  for (const s of q.scenes) {
    const seen = new Set();
    for (const c of s.choices) {
      if (seen.has(c.action)) errors.push(`scene ${s.id}: action ${c.action} twice`);
      seen.add(c.action);
      const act = own(acts, c.action) ? acts[c.action] : null;
      if (!act) {
        errors.push(`scene ${s.id}: unknown action ${c.action}`);
        continue;
      }
      if (!keysExactly(c.next, MODES[act.mode] || [])) errors.push(`scene ${s.id}: ${c.action} must name ${(MODES[act.mode] || []).join(", ")}`);
      for (const t of Object.values(c.next)) if (!scenes.has(t) && !endings.has(t)) errors.push(`scene ${s.id}: ${c.action} goes to unknown ${t}`);
    }
  }
  for (const end of q.endings) if (!own(ends, end.finish)) errors.push(`ending ${end.id}: unknown finish ${end.finish}`);
  if (errors.length) return { ok: false, errors };
  // acyclic
  const color = new Map();
  const cyclic = (id) => {
    if (!scenes.has(id)) return false;
    if (color.get(id) === 1) return true;
    if (color.get(id) === 2) return false;
    color.set(id, 1);
    for (const c of scenes.get(id).choices) for (const t of Object.values(c.next)) if (cyclic(t)) return true;
    color.set(id, 2);
    return false;
  };
  for (const s of q.scenes) if (cyclic(s.id)) return { ok: false, errors: ["the graph has a cycle"] };
  // every feasible path
  const walk = walkPaths(q, manifest, e);
  if (walk.errors.length) return { ok: false, errors: walk.errors };
  return { ok: true, quest: { ...q, lang: e.lang }, errors: [], paths: walk.paths, states: walk.states };
}

// Whether every limit holds on every path through an acyclic graph, needs and locks ignored (so on more paths than
// can be played): per limit, the largest sum any path can add up, found once per node. Coins spent and coins lost
// against the purse depend on the path and stay with the walk; the size's limit on lost coins is proven here.
function boundsHold(q, manifest, caps) {
  const scenes = new Map(q.scenes.map((s) => [s.id, s]));
  const endings = new Map(q.endings.map((x) => [x.id, x]));
  const KEYS = ["gain", "loss", "hp", "xp", "mateHp", "bondUp", "bondDown", "giverUp", "giverDown", "standUp", "standDown", "itemsIn", "itemsOut"];
  const of = (eff) => {
    const v = Object.fromEntries(KEYS.map((k) => [k, 0]));
    if (!eff) return v;
    const c = Math.round(num(eff.coins));
    if (c > 0) v.gain = c;
    else v.loss = -c;
    v.hp = Math.max(0, -Math.round(num(eff.hp)));
    v.xp = Math.max(0, Math.round(num(eff.xp)));
    v.mateHp = Math.max(0, -Math.round(num(eff.mateHp)));
    for (const [key, up, down] of [["bond", "bondUp", "bondDown"], ["giver", "giverUp", "giverDown"], ["standing", "standUp", "standDown"], ["item", "itemsIn", "itemsOut"]]) {
      const n = Math.round(num(eff[key]));
      if (n > 0) v[up] = n;
      else v[down] = -n;
    }
    return v;
  };
  const memo = new Map();
  const best = (id) => {
    if (memo.has(id)) return memo.get(id);
    let out;
    if (endings.has(id)) out = of(manifest.endings[endings.get(id).finish]?.effects);
    else {
      out = Object.fromEntries(KEYS.map((k) => [k, 0]));
      for (const c of scenes.get(id)?.choices || []) {
        const act = manifest.actions[c.action];
        for (const outcome of MODES[act?.mode] || []) {
          const here = of(act.out?.[outcome]);
          const there = best(c.next[outcome]);
          for (const k of KEYS) out[k] = Math.max(out[k], here[k] + there[k]);
        }
      }
    }
    memo.set(id, out);
    return out;
  };
  const w = best(q.start);
  const limit = { gain: caps.gain, loss: caps.loss, hp: caps.hp, xp: caps.xp, mateHp: num(caps.mateHp), bondUp: num(caps.bond), bondDown: num(caps.bond), giverUp: num(caps.giver), giverDown: num(caps.giver), standUp: num(caps.standing), standDown: num(caps.standing), itemsIn: num(caps.itemIn), itemsOut: num(caps.itemOut) };
  return KEYS.every((k) => w[k] <= limit[k]);
}

// Walks every eligible choice and every outcome from the entry snapshot. Each decision must offer two usable choices,
// each path must end, meet its ending's needs, stay within the size limits and its decision range (a path that took
// an opt-out may end early), and every node must be reached by some path.
function walkPaths(q, manifest, e) {
  const caps = capsFor(manifest.size, e);
  const scenes = new Map(q.scenes.map((s) => [s.id, s]));
  const endings = new Map(q.endings.map((x) => [x.id, x]));
  const errors = [];
  const add = (m) => {
    if (!errors.includes(m) && errors.length < 20) errors.push(m);
  };
  const visited = new Set([q.start]);
  const seen = new Set();
  const read = new Set();
  const reads = (needs) => {
    for (const k of ["all", "any", "not"]) if (Array.isArray(needs?.[k])) for (const f of needs[k]) read.add(f);
  };
  // a bonus only moves the odds, and the walk takes every outcome whatever the odds, so only needs count
  for (const act of Object.values(manifest.actions || {})) reads(act?.needs);
  for (const slot of Object.values(manifest.endings || {})) reads(slot?.needs);
  const proven = boundsHold(q, manifest, caps);
  let states = 0;
  let paths = 0;
  const stack = [{ node: q.start, st: freshState(e), decisions: 0, optOut: false }];
  while (stack.length) {
    const cur = stack.pop();
    // a state already checked at this node meets the same checks again: once is enough (paths of 12
    // decisions are far too many to walk one by one, the distinct states are not)
    const key = `${cur.node}|${cur.decisions}|${cur.optOut ? 1 : 0}|${stateKey(cur.st, read, proven)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (++states > QUEST_RULES.walkMax) {
      add("too many paths to check");
      break;
    }
    const scene = scenes.get(cur.node);
    const usable = scene.choices.filter((c) => !lockOf(c.action, manifest.actions[c.action], cur.st, e));
    if (usable.length === 0) add(`dead end at ${scene.id}`);
    else if (usable.length === 1) add(`only one usable choice at ${scene.id}`);
    if (usable.length < 2) continue;
    for (const c of usable) {
      const act = manifest.actions[c.action];
      for (const outcome of MODES[act.mode]) {
        const st = clone(cur.st);
        payCost(st, act);
        if (act.once) st.once.push(c.action);
        const r = applyEffect(st, act.out?.[outcome], caps, e, true);
        if (r.over) add(`a path passes the ${r.over} limit at ${scene.id} (${c.action}, ${outcome})`);
        const to = c.next[outcome];
        visited.add(to);
        const next = { node: to, st, decisions: cur.decisions + 1, optOut: cur.optOut || !!act.optOut };
        if (scenes.has(to)) {
          stack.push(next);
          continue;
        }
        paths++;
        const end = endings.get(to);
        const slot = manifest.endings[end.finish];
        if (!needsMet(slot.needs, st)) add(`ending ${end.id} is reached without what it needs`);
        const fin = applyEffect(st, slot.effects, caps, e, true);
        if (fin.over) add(`a path passes the ${fin.over} limit at ending ${end.id}`);
        const [lo, hi] = caps.decisions;
        if (next.decisions > hi || (next.decisions < lo && !next.optOut)) add(`a path to ${end.id} has ${next.decisions} decisions, not ${lo} to ${hi}`);
      }
    }
  }
  for (const id of scenes.keys()) if (!visited.has(id)) add(`scene ${id} is never reached`);
  for (const id of endings.keys()) if (!visited.has(id)) add(`ending ${id} is never reached`);
  return { errors, paths, states };
}

// A model's raw answer (text or an already decoded object) to a checked quest, or the errors. The caller uses the
// plain quest once when this fails.
export function acceptQuest(raw, manifest, entry) {
  let obj = raw;
  if (typeof raw === "string") {
    const p = parseStrict(raw);
    if (!p.ok) return { ok: false, errors: [`parse: ${p.error}`] };
    obj = p.value;
  }
  return checkQuest(obj, manifest, entry);
}

// ---------- the runner ----------
// A run is plain data: it can be saved as it is. `rev` counts choices made; a move names the `rev` it was made at, so
// a reload or a stale tab that sends the same move again gets the saved receipt instead of a second roll.
export function newRun(quest, manifest, entry) {
  const e = entryOf(entry);
  return {
    v: 1,
    id: e.id,
    seed: e.seed,
    lang: quest.lang || e.lang,
    frame: manifest.frame,
    size: manifest.size,
    entry: e,
    caps: capsFor(manifest.size, e),
    rev: 0,
    node: quest.start,
    st: freshState(e),
    log: [],
    done: null,
  };
}
// The choices of the current scene with what code shows beside the label: the cost, how it resolves and why it is
// locked. A choice locked by a missing capability is left out (the player cannot know it); other locks are shown.
// What a failed or half-failed roll never goes without ("no, but" always takes something small you
// can see). The limits of a size are spent against the worst route through the graph, so a later roll often had nothing
// left to take, and a no-but never took anything but a hidden penalty.
const SHOWN_LOSSES = ["hp", "mateHp", "coins", "giver", "bond", "standing", "item"];
const takes = (got) => SHOWN_LOSSES.some((k) => got[k] < 0);
// The small price: one health or a few coins, picked by the run's seed (so the choice can show it beforehand); the other
// when one is out, and half an hour when both are.
function smallPrice(run, st, e, action) {
  const coins = Math.min(available(st, e), Math.max(1, Math.round(num(run.caps.loss) / 3)));
  const can = [...(st.hp > 1 ? [{ hp: -1 }] : []), ...(coins >= 1 ? [{ coins: -coins }] : [])];
  if (!can.length) {
    st.minutes += 30;
    return { minutes: 30 };
  }
  const price = can[Math.floor(rng(run.seed, "quest-price", run.id, run.rev, action)() * can.length)];
  if (price.hp) st.hp -= 1;
  else st.loss += -price.coins;
  return price;
}
// One outcome's effects put on `st` (the cost already paid): what `stepRun` does, and what a choice shows beforehand.
function applyOutcome(run, st, act, action, outcome) {
  const got = applyEffect(st, act.out?.[outcome], run.caps, run.entry, false).got;
  if (act.mode === "roll" && (outcome === "miss" || outcome === "nobut") && !takes(got)) {
    for (const [k, n] of Object.entries(smallPrice(run, st, run.entry, action))) got[k] = (got[k] || 0) + n;
  }
  return got;
}
// The losses of an outcome as the player reads them: amounts taken, and `penalty` when it sets a new mark that makes a
// later roll harder.
function lossesOf(got, flagsBefore, manifest) {
  const loss = {};
  for (const k of SHOWN_LOSSES) if (got[k] < 0) loss[k] = -got[k];
  if (got.minutes > 0) loss.minutes = got.minutes;
  const read = (f) => Object.values(manifest.actions).some((a) => num(a.bonus?.[f]) < 0);
  if ((got.set || []).some((f) => !flagsBefore.includes(f) && read(f))) loss.penalty = 1;
  return loss;
}
// What each way a choice can go badly would take, the ending it leads to counted in: { miss, nobut } of a roll, { done }
// of a sure step.
function stakesOf(run, quest, manifest, choice, act) {
  const out = {};
  for (const outcome of act.mode === "roll" ? ["miss", "nobut"] : act.mode === "done" ? ["done"] : []) {
    const st = clone(run.st);
    payCost(st, act);
    const got = applyOutcome(run, st, act, choice.action, outcome);
    const loss = lossesOf(got, run.st.flags, manifest);
    const end = quest.endings.find((x) => x.id === choice.next?.[outcome]);
    if (end) {
      const more = lossesOf(applyEffect(st, manifest.endings[end.finish]?.effects, run.caps, run.entry, false).got, st.flags, manifest);
      for (const [k, n] of Object.entries(more)) if (k !== "penalty" && k !== "minutes") loss[k] = (loss[k] || 0) + n;
    }
    // the time a sure step takes is already on the choice as its cost
    if (act.mode === "done") delete loss.minutes;
    if (Object.keys(loss).length) out[outcome] = loss;
  }
  return out;
}
export function choicesAt(run, quest, manifest) {
  if (run.done) return [];
  const scene = quest.scenes.find((s) => s.id === run.node);
  if (!scene) return [];
  const out = [];
  for (const c of scene.choices) {
    const act = manifest.actions[c.action];
    const lock = lockOf(c.action, act, run.st, run.entry);
    if (lock === "cap" || lock === "unknown") continue;
    out.push({ action: c.action, label: c.label, mode: act.mode, cost: { coins: num(act.cost?.coins), minutes: num(act.cost?.minutes) }, odds: act.mode === "roll" ? modOf(act, run.st, run.entry) : null, skill: act.skill || null, locked: lock, stakes: stakesOf(run, quest, manifest, c, act) });
  }
  return out;
}
// A roll's modifier: its own, the flags it reads, and the party's rank in its skill.
function modOf(act, st, e) {
  let m = num(act.mod);
  for (const [flag, n] of Object.entries(act.bonus || {})) if (st.flags.includes(flag)) m += num(n);
  if (act.skill && e?.skills) m += skillMod(e.skills[act.skill]);
  return clamp(m, -QUEST_RULES.modMax, QUEST_RULES.modMax);
}
// One choice. `move` = { action, rev, battle? } (`battle`: win, withdraw or lose, reported by the battle). Returns
// { run, receipt } with a new run, or { run, error } with the run unchanged. Never mutates the given run.
export function stepRun(run, quest, manifest, move) {
  // a repeat is answered first, so the move that ended the run still gets its receipt after a reload
  if (num(move?.rev) !== run.rev) {
    const old = run.log.find((r) => r.rev === num(move?.rev) && r.action === move?.action);
    return old ? { run, receipt: old, repeat: true } : { run, error: "stale" };
  }
  if (run.done) return { run, error: "done" };
  const scene = quest.scenes.find((s) => s.id === run.node);
  const choice = scene?.choices.find((c) => c.action === move?.action);
  if (!choice) return { run, error: "no such choice" };
  const act = manifest.actions[choice.action];
  const lock = lockOf(choice.action, act, run.st, run.entry);
  if (lock) return { run, error: `locked: ${lock}` };
  const next = clone(run);
  const st = next.st;
  const receipt = { rev: run.rev, node: run.node, action: choice.action, mode: act.mode, outcome: "done" };
  if (act.mode === "roll") {
    const r = rng(run.seed, "quest", run.id, run.rev);
    const dice = [1 + Math.floor(r() * 6), 1 + Math.floor(r() * 6)];
    receipt.dice = dice;
    receipt.mod = modOf(act, st, next.entry);
    receipt.outcome = bandOf(dice[0] + dice[1] + receipt.mod);
    if (act.skill) {
      // a skill used in a roll is named for land, which decides whether it earns a mark
      receipt.skill = act.skill;
      st.marks = Array.isArray(st.marks) ? st.marks : [];
      if (!st.marks.includes(act.skill)) st.marks.push(act.skill);
    }
  } else if (act.mode === "battle") {
    if (!MODES.battle.includes(move?.battle)) return { run, error: "battle outcome missing" };
    receipt.outcome = move.battle;
  }
  receipt.cost = payCost(st, act);
  if (act.once) st.once.push(choice.action);
  receipt.got = applyOutcome(run, st, act, choice.action, receipt.outcome);
  receipt.loss = lossesOf(receipt.got, run.st.flags, manifest);
  receipt.to = choice.next[receipt.outcome];
  next.rev += 1;
  next.node = receipt.to;
  const end = quest.endings.find((x) => x.id === receipt.to);
  if (end) {
    const slot = manifest.endings[end.finish] || {};
    receipt.ending = applyEffect(st, slot.effects, next.caps, next.entry, false).got;
    next.done = { ending: end.id, finish: end.finish, coins: st.gain - st.loss - st.spent, gain: st.gain, loss: st.loss, spent: st.spent, hp: st.hp - next.entry.hp, xp: st.xp, minutes: st.minutes, records: st.records.slice(), flags: st.flags.slice() };
    // what only an assembled quest moves; land does not settle these yet
    const extra = { mateHp: next.entry.mate ? num(st.mateHp) - next.entry.mate.hp : 0, bond: num(st.bondUp) - num(st.bondDown), giver: num(st.giverUp) - num(st.giverDown), standing: num(st.standUp) - num(st.standDown), items: { in: num(st.itemsIn), out: num(st.itemsOut) }, marks: Array.isArray(st.marks) ? st.marks.slice() : [], clock: num(st.clock) };
    if (manifest.gen) Object.assign(next.done, extra);
  }
  next.log.push(receipt);
  return { run: next, receipt };
}

// ---------- frames and plain quests ----------
// A frame builds its manifest from the size limits, so the plain quest and any model quest share the same slots and
// amounts. Its plain quest is written in both languages and has five decisions on every route that is not an opt-out,
// which fits trifle (3 to 5) and adventure (5 to 7); matter has no plain quest yet.
const L = (en, uk) => ({ en, uk });
const hit = (c) => (c.hp >= 1 ? -1 : 0);

export const FRAMES = {
  // A bargain: a new toll on a bridge. At stake: coins and face.
  toll: {
    sizes: ["trifle", "adventure"],
    premise: "A bargain on the road: a new toll on a bridge, kept by a toll-keeper and two spearmen. At stake: the party's coins and face.",
    manifest(c, e) {
      const fee = Math.max(1, Math.round(e.M * 0.1));
      const cheap = Math.max(1, Math.ceil(fee / 2));
      return {
        actions: {
          ask_who: { mode: "done", label: L("Ask who set this toll", "Спитати, хто поставив це мито"), cost: { minutes: 10 } },
          haggle: { mode: "roll", label: L("Haggle over the fee", "Торгуватися за плату"), cost: { minutes: 10 }, out: { yesbut: { set: ["soft"] }, full: { set: ["soft"] } } },
          turn_back: { mode: "done", optOut: true, label: L("Turn back and look for another crossing", "Повернути й шукати іншу переправу") },
          sympathise: { mode: "done", label: L("Say the flood hit everyone hard", "Сказати, що повінь вдарила по всіх"), out: { done: { set: ["trust"] } } },
          threaten: { mode: "roll", label: L("Hint that the steward may hear of his tenth", "Натякнути, що управитель може дізнатися про його десятину"), out: { miss: { set: ["sour"] }, yesbut: { set: ["soft"] }, full: { set: ["soft"] } } },
          apologise: { mode: "done", label: L("Step back and apologise", "Відступити й перепросити"), cost: { minutes: 5 } },
          stand_firm: { mode: "roll", label: L("Hold your ground", "Стояти на своєму"), out: { miss: { hp: hit(c), set: ["sour"] }, nobut: { set: ["sour"] }, full: { set: ["soft"] } } },
          pay_full: { mode: "done", label: L("Pay the full toll", "Заплатити повне мито"), cost: { coins: fee } },
          pay_less: { mode: "done", label: L("Pay the lowered toll", "Заплатити зменшене мито"), cost: { coins: cheap }, needs: { any: ["soft", "trust"], not: ["sour"] } },
          haul_cart: { mode: "done", label: L("Haul the stuck cart over in place of the toll", "Перетягти загрузлий віз замість плати"), cost: { minutes: 45 }, out: { done: { set: ["helped"] } } },
          swim: { mode: "roll", label: L("Swim across below the bridge", "Перепливти річку нижче мосту"), cost: { minutes: 20 }, out: { miss: { coins: -c.loss }, nobut: { minutes: 20 } } },
          to_boy: { mode: "done", label: L("Hear the boy out", "Вислухати хлопця") },
          to_shrine: { mode: "done", label: L("Stop at the shrine", "Зупинитися біля каплички"), cost: { minutes: 10 } },
          promise: { mode: "done", label: L("Promise to speak for his father", "Пообіцяти замовити слово за батька"), needs: { any: ["trust", "helped"] } },
          pay_boy: { mode: "done", label: L("Pay him for what he knows", "Заплатити йому за те, що знає"), cost: { coins: 1 } },
          press_boy: { mode: "roll", label: L("Ask him what he knows anyway", "Однаково розпитати, що він знає") },
          send_off: { mode: "done", label: L("Send him home", "Відіслати його додому") },
          leave_coin: { mode: "done", label: L("Leave a coin in the bowl", "Лишити монету в мисці"), cost: { coins: 1 } },
          pray: { mode: "done", label: L("Say a short prayer at the shrine", "Коротко помолитися біля каплички"), cost: { minutes: 15 } },
          take_bread: { mode: "done", label: L("Take the loaf and go", "Взяти окраєць і йти") },
          take_coins: { mode: "done", label: L("Take the coins from the bowl", "Забрати монети з миски") },
        },
        endings: {
          long_way: { effects: { minutes: 240 } },
          crossed: { effects: {} },
          warned: { effects: { record: "clue" } },
          took: { effects: { coins: c.gain } },
          offered: { effects: { xp: Math.round(c.xp / 2) } },
        },
      };
    },
    plain: {
      start: "chain",
      scenes: [
        { id: "chain", facts: "a chain across a bridge; a toll-keeper and two spearmen; a fee for each head; the toll is new since last spring", text: L("A chain hangs across the bridge. A toll-keeper and two spearmen stand by it and ask a fee for each head. Last spring there was no toll here.", "Через міст натягнуто ланцюг. Біля нього митник і двоє списників: беруть плату з кожної голови. Торік навесні мита тут не було."),
          choices: [["ask_who", { done: "reason" }], ["haggle", { miss: "angry", nobut: "angry", yesbut: "reason", full: "reason" }], ["turn_back", { done: "long_way" }]] },
        { id: "reason", facts: "the keeper explains: the steward set the toll after a flood took the old ferry; the keeper keeps a tenth for himself; he is poor (worn boots)", text: L("The keeper sighs. The steward set the toll after the flood took the old ferry, and the keeper keeps a tenth for himself. His boots are worn through.", "Митник зітхає. Мито поставив управитель, коли повінь забрала старий пором, а десяту частку митник лишає собі. Чоботи в нього стоптані до дірок."),
          choices: [["sympathise", { done: "offer" }], ["threaten", { miss: "offer", nobut: "offer", yesbut: "offer", full: "offer" }]] },
        { id: "angry", facts: "the spearmen step closer, the talk turns tense; the keeper holds them back, half-heartedly", text: L("The spearmen step closer. The keeper lifts a hand to hold them back, though not very high.", "Списники підходять ближче. Митник піднімає руку, щоб їх стримати, але не надто високо."),
          choices: [["apologise", { done: "offer" }], ["stand_firm", { miss: "offer", nobut: "offer", yesbut: "offer", full: "offer" }]] },
        { id: "offer", facts: "the keeper names his last price; behind the party a carter's wheel is stuck in the mud before the bridge", text: L("The keeper names his last word. Behind you a carter has stuck a wheel in the mud before the bridge and swears at his ox.", "Митник каже останнє слово. Позаду візник загруз колесом у багнюці перед мостом і лає вола."),
          choices: [["pay_full", { done: "far_bank" }], ["pay_less", { done: "far_bank" }], ["haul_cart", { done: "far_bank" }], ["swim", { miss: "far_bank", nobut: "far_bank", yesbut: "far_bank", full: "far_bank" }]] },
        { id: "far_bank", facts: "the party is across, by whatever way; the road forks at a small roadside shrine; the keeper's young son runs after them", text: L("On the far bank the road forks by a small roadside shrine. The keeper's boy runs after you, out of breath.", "На тому березі дорога розходиться біля придорожньої каплички. Вас доганяє захеканий син митника."),
          choices: [["to_boy", { done: "boy" }], ["to_shrine", { done: "shrine" }]] },
        { id: "boy", facts: "the boy says his father is not bad; if someone speaks for his father to the steward, he will tell where men lie in wait on the east road", text: L("The boy says his father is not a bad man. If someone spoke for him to the steward, he would tell where the men on the east road wait for travellers.", "Хлопець каже, що батько не лиха людина. Якби хтось замовив за нього слово перед управителем, він сказав би, де на східній дорозі чатують на подорожніх."),
          choices: [["promise", { done: "warned" }], ["pay_boy", { done: "warned" }], ["press_boy", { miss: "crossed", nobut: "crossed", yesbut: "warned", full: "warned" }], ["send_off", { done: "crossed" }]] },
        { id: "shrine", facts: "an offering bowl at the shrine with a few coins and a dry loaf; a painted sign: leave what you can, take what you need", text: L("The shrine's bowl holds a few coins and a dry loaf. A painted board asks travellers to leave what they can and take what they need.", "У мисці біля каплички кілька монет і черствий окраєць. Мальована дощечка просить лишити, що можеш, і взяти, що треба."),
          choices: [["leave_coin", { done: "offered" }], ["pray", { done: "offered" }], ["take_bread", { done: "crossed" }], ["take_coins", { done: "took" }]] },
      ],
      endings: [
        { id: "long_way", facts: "the party turns back; the next crossing is half a day upriver", finish: "long_way", text: L("You turn back. The next crossing is half a day upriver.", "Ви повертаєте назад. Наступна переправа за пів дня вгору річкою.") },
        { id: "crossed", facts: "the party leaves the bridge behind and walks on", finish: "crossed", text: L("You leave the bridge behind and walk on.", "Міст лишається позаду, ви йдете далі.") },
        { id: "warned", facts: "the boy tells where the men on the east road wait, so the party can go around", finish: "warned", text: L("The boy tells you where the men on the east road wait. You will know to go around.", "Хлопець розповідає, де на східній дорозі чатують на подорожніх. Тепер ви знаєте, як їх обійти.") },
        { id: "took", facts: "the party takes the coins from the shrine's bowl; nobody stops them", finish: "took", text: L("You pocket the coins from the bowl. Nobody sees, or nobody says.", "Ви ховаєте монети з миски. Ніхто не бачить, або ніхто не каже.") },
        { id: "offered", facts: "the party leaves the shrine in a quiet, lighter mood", finish: "offered", text: L("You leave the shrine in a quiet mood. The road feels a little lighter.", "Ви відходите від каплички в тихому настрої. Дорога здається трохи легшою.") },
      ],
    },
  },
  // An obstacle: a ford under high water. At stake: time and health.
  ford: {
    sizes: ["trifle", "adventure"],
    premise: "An obstacle on the road: a ford under high water after the rains, with a ferryman's hut upstream and charcoal burners on the far bank. At stake: time and health.",
    manifest(c, e) {
      const fee = Math.max(1, Math.round(e.M * 0.08));
      return {
        actions: {
          test_depth: { mode: "roll", label: L("Wade in and test the depth", "Зайти у воду й перевірити глибину"), cost: { minutes: 15 }, out: { miss: { coins: -c.loss }, full: { set: ["line"] } } },
          to_hut: { mode: "done", label: L("Go up to the hut", "Піти до хатини"), cost: { minutes: 20 } },
          wait_out: { mode: "done", optOut: true, label: L("Wait for the water to fall", "Чекати, поки вода спаде") },
          rope_up: { mode: "done", label: L("Tie everyone to one rope first", "Спершу обв'язатися однією мотузкою"), cost: { minutes: 20 }, out: { done: { set: ["roped"] } } },
          go_now: { mode: "done", label: L("Cross at once, while the light holds", "Переходити зараз, поки світло") },
          hire_raft: { mode: "done", label: L("Pay for the raft", "Заплатити за пліт"), cost: { coins: fee }, out: { done: { set: ["raft"] } } },
          mend_nets: { mode: "done", label: L("Help with the nets for the passage", "Допомогти з сітями за перевіз"), cost: { minutes: 90 }, out: { done: { set: ["raft"] } } },
          ask_line: { mode: "done", label: L("Ask him where the ford runs shallow", "Спитати, де брід мілкіший"), out: { done: { set: ["line"] } } },
          grab_pack: { mode: "roll", label: L("Reach for the pack", "Дотягтися до торби"), bonus: { roped: 1, raft: 2, line: 1 }, out: { miss: { hp: hit(c) }, nobut: { minutes: 10 }, yesbut: { set: ["pack"] }, full: { set: ["pack"] } } },
          let_go: { mode: "done", label: L("Leave it and keep your footing", "Лишити її й триматися на ногах") },
          make_fire: { mode: "done", label: L("Build a fire and dry out", "Розпалити вогонь і обсохнути"), cost: { minutes: 60 }, out: { done: { hp: 1 } } },
          push_on: { mode: "done", label: L("Walk on wet to the clearing", "Іти мокрими до галявини") },
          return_pack: { mode: "done", label: L("Give them the pack", "Віддати їм торбу"), needs: { all: ["pack"] } },
          keep_pack: { mode: "done", label: L("Keep the pack and say nothing", "Лишити торбу собі й змовчати"), needs: { all: ["pack"] } },
          say_nothing: { mode: "done", label: L("Say you saw nothing", "Сказати, що нічого не бачили") },
          trade_tale: { mode: "roll", label: L("Ask what the pedlar was doing here", "Спитати, що крамар тут робив") },
        },
        endings: {
          waited: { effects: { minutes: 480 } },
          returned: { effects: { xp: Math.round(c.xp / 2) } },
          kept: { effects: { coins: c.gain } },
          dry: { effects: {} },
          told: { effects: { record: "clue" } },
        },
      };
    },
    plain: {
      start: "bank",
      scenes: [
        { id: "bank", facts: "a ford under high brown water after rains; smoke from a hut upstream; the river loud over stones downstream", text: L("The ford is under brown water after the rains. Upstream, smoke rises from a hut. Downstream the river runs loud over stones.", "Після дощів брід під каламутною водою. Вгорі за течією з хатини йде дим. Нижче річка гучно біжить по камінню."),
          choices: [["test_depth", { miss: "shallows", nobut: "shallows", yesbut: "shallows", full: "shallows" }], ["to_hut", { done: "ferryman" }], ["wait_out", { done: "waited" }]] },
        { id: "shallows", facts: "a crooked line of shallows between two rocks; at midstream the water turns dark and fast", text: L("You find a crooked line of shallows between two rocks. Halfway across, the water turns dark and fast.", "Ви знаходите криву смугу мілини між двома каменями. На середині річки вода темнішає й біжить швидше."),
          choices: [["rope_up", { done: "midstream" }], ["go_now", { done: "midstream" }]] },
        { id: "ferryman", facts: "an old ferryman mends a raft by the hut; he will take the party over for a fee or for help with his nets", text: L("An old man is mending a raft by the hut. He will take you over for a fee, or for a hand with his nets.", "Біля хатини старий лагодить пліт. Він перевезе вас за плату або за поміч із сітями."),
          choices: [["hire_raft", { done: "midstream" }], ["mend_nets", { done: "midstream" }], ["ask_line", { done: "midstream" }]] },
        { id: "midstream", facts: "midway across, by whatever way; a drowned pack caught on a snag, strap tangled in roots; a strong current", text: L("Midway across, a drowned pack knocks against a snag, its strap caught in the roots. The current pulls at everything.", "Посеред річки об корч б'ється втоплена торба, її ремінь заплутався в коренях. Течія тягне все за собою."),
          choices: [["grab_pack", { miss: "far_shore", nobut: "far_shore", yesbut: "far_shore", full: "far_shore" }], ["let_go", { done: "far_shore" }]] },
        { id: "far_shore", facts: "the party climbs out on the far bank, cold and wet; smoke from a charcoal burners' clearing up the slope", text: L("You climb out on the far bank, cold to the bone. Smoke rises from a charcoal burners' clearing up the slope.", "Ви вибираєтеся на той берег, промерзлі до кісток. Вище по схилу димить галявина вуглярів."),
          choices: [["make_fire", { done: "burners" }], ["push_on", { done: "burners" }]] },
        { id: "burners", facts: "charcoal burners at their mound; one asks if the party saw anything in the river: a pedlar drowned at the ford last week", text: L("The burners look up from their mound. One asks if you saw anything in the river: a pedlar drowned at the ford last week.", "Вуглярі відриваються від своєї купи. Один питає, чи не бачили ви чогось у річці: минулого тижня на броді втопився мандрівний крамар."),
          choices: [["return_pack", { done: "returned" }], ["keep_pack", { done: "kept" }], ["say_nothing", { done: "dry" }], ["trade_tale", { miss: "dry", nobut: "dry", yesbut: "told", full: "told" }]] },
      ],
      endings: [
        { id: "waited", facts: "the party camps and waits for the water to fall; it takes most of a day", finish: "waited", text: L("You make camp and wait for the river to fall. It takes most of a day.", "Ви стаєте табором і чекаєте, поки вода спаде. На це йде майже весь день.") },
        { id: "returned", facts: "the party hands over the pack; the burners will send it to the pedlar's widow and share their bread", finish: "returned", text: L("You hand over the pack. The burners promise to send it to the pedlar's widow and share their bread with you.", "Ви віддаєте торбу. Вуглярі обіцяють передати її вдові крамаря й ділять із вами хліб.") },
        { id: "kept", facts: "the party keeps the pack and says nothing; inside, a few coins and a pedlar's ribbons", finish: "kept", text: L("You keep the pack and say nothing. Inside are a few coins and a pedlar's ribbons.", "Ви лишаєте торбу собі й мовчите. Усередині кілька монет і крамарські стрічки.") },
        { id: "dry", facts: "the party warms up at the burners' fire and goes on", finish: "dry", text: L("You warm your hands at their fire and go on your way.", "Ви грієте руки біля їхнього вогню й рушаєте далі.") },
        { id: "told", facts: "the burners tell of a place in the hills the pedlar used to visit", finish: "told", text: L("Over the fire they tell you of a place in the hills the pedlar used to visit.", "Біля вогню вони розповідають про місце в пагорбах, куди навідувався крамар.") },
      ],
    },
  },
  // ---------- help for a townsman: offered in a town, never on the road; "helped" marks a kept word ----------
  debt: {
    where: "town",
    sizes: ["trifle"],
    premise: "A neighbour in town owes a moneylender for a roof mended after a storm, and the lender's patience is over. At stake: the neighbour's tools and good name.",
    manifest(c, e) {
      const sum = Math.max(1, Math.round(e.M * 0.1));
      const part = Math.max(1, Math.ceil(sum / 2));
      return {
        actions: {
          hear: { mode: "done", label: L("Sit down and hear it all", "Присісти й вислухати все"), cost: { minutes: 15 } },
          step_back: { mode: "done", optOut: true, label: L("Say this is not your affair", "Сказати, що це не ваша справа") },
          read_tally: { mode: "roll", label: L("Go through the lender's tally sticks first", "Спершу перебрати боргові бирки"), cost: { minutes: 30 }, out: { yesbut: { set: ["proof"] }, full: { set: ["proof"] } } },
          go_now: { mode: "done", label: L("Go to the lender at once", "Одразу йти до лихваря"), cost: { minutes: 10 } },
          talk_down: { mode: "roll", label: L("Talk the sum down", "Збивати суму"), bonus: { proof: 2 }, cost: { minutes: 20 } },
          pay_debt: { mode: "done", label: L("Pay the debt from your own purse", "Сплатити борг зі свого гаманця"), cost: { coins: sum } },
          work_off: { mode: "done", label: L("Haul the lender's timber to cover it", "Відробити борг, тягаючи лихареві колоди"), cost: { minutes: 240 } },
          stand_by: { mode: "roll", label: L("Stand in the door and refuse to move", "Стати в дверях і не відступати"), bonus: { proof: 1 }, out: { miss: { hp: hit(c) } } },
          pay_part: { mode: "done", label: L("Pay half now to buy time", "Заплатити половину зараз за відстрочку"), cost: { coins: part } },
          give_up: { mode: "done", label: L("Admit there is nothing more to try", "Визнати, що більше нема чого пробувати") },
          seal: { mode: "done", label: L("Shake on the new terms", "Вдарити по руках на нових умовах") },
          witness: { mode: "done", label: L("Call a witness before you shake on it", "Перед рукостисканням покликати свідка"), cost: { minutes: 20 } },
        },
        endings: {
          left: { effects: {} },
          failed: { effects: {} },
          paid: { effects: { record: "helped" } },
          dealt: { effects: { record: "helped", xp: Math.round(c.xp / 2) } },
        },
      };
    },
    plain: {
      start: "plea",
      scenes: [
        { id: "plea", facts: "a neighbour at their door, worried; they owe a lender for a new roof; the lender's man comes at dusk", text: L("Your neighbour keeps their voice low. The new roof was paid for with a lender's coins, and the lender's man comes at dusk.", "Голос у знайомого тихий. За новий дах заплачено позиченими монетами, а на смерку прийде людина лихваря."),
          choices: [["hear", { done: "story" }], ["step_back", { done: "left" }]] },
        { id: "story", facts: "the story: the sum grew since spring; the debt is notched on tally sticks the lender keeps", text: L("Since spring the sum has grown by half. The lender keeps the debt notched on tally sticks and shows them to no one.", "З весни сума виросла в півтора раза. Лихвар тримає борг на бирках і нікому їх не показує."),
          choices: [["read_tally", { miss: "lender", nobut: "lender", yesbut: "lender", full: "lender" }], ["go_now", { done: "lender" }]] },
        { id: "lender", facts: "at the lender's table; he names the sum and means to take the tools if it is not met", text: L("The lender names the sum over his supper. If it is not met tonight, he takes the tools.", "Лихвар називає суму, не відриваючись від вечері. Не буде грошей сьогодні, забере інструмент."),
          choices: [["talk_down", { miss: "harsh", nobut: "harsh", yesbut: "deal", full: "deal" }], ["pay_debt", { done: "paid" }], ["work_off", { done: "paid" }]] },
        { id: "harsh", facts: "the lender loses patience; two porters rise to go for the tools", text: L("The lender pushes his bowl away. Two porters get up to fetch the tools.", "Лихвар відсуває миску. Двоє носіїв устають, щоб іти по інструмент."),
          choices: [["stand_by", { miss: "failed", nobut: "failed", yesbut: "deal", full: "deal" }], ["pay_part", { done: "paid" }], ["give_up", { done: "failed" }]] },
        { id: "deal", facts: "the lender gives way: the debt in four parts after harvest, no new notches", text: L("The lender grumbles and gives way: four parts after harvest, and no new notches.", "Лихвар бурчить, але поступається: чотирма частинами після жнив, і без нових зарубок."),
          choices: [["seal", { done: "dealt" }], ["witness", { done: "dealt" }]] },
      ],
      endings: [
        { id: "left", facts: "the party leaves the neighbour to the lender", finish: "left", text: L("You leave the matter where it lies.", "Ви лишаєте все як є.") },
        { id: "failed", facts: "the porters carry the tools away; the neighbour thanks you for trying", finish: "failed", text: L("The porters carry the tools away. Your neighbour nods to you all the same.", "Носії виносять інструмент. Знайомий однаково киває вам на прощання.") },
        { id: "paid", facts: "the debt is met, with coins or with a long haul of timber; the neighbour keeps the tools", finish: "paid", text: L("The debt is met by nightfall. The tools stay where they belong.", "До ночі борг закрито. Інструмент лишається вдома.") },
        { id: "dealt", facts: "new terms are struck; the neighbour can breathe", finish: "dealt", text: L("The new terms are struck. Your neighbour can breathe again.", "Нові умови скріплено. Знайомий нарешті видихає.") },
      ],
    },
  },
  strays: {
    where: "town",
    sizes: ["trifle"],
    premise: "A neighbour in town lost their only goat: it got through the fence and went into the thickets past the wall. At stake: the household's milk, and an evening.",
    manifest(c) {
      return {
        actions: {
          set_out: { mode: "done", label: L("Go and look before dark", "Піти шукати, доки видно"), cost: { minutes: 15 } },
          step_back: { mode: "done", optOut: true, label: L("Say a goat will find its own way", "Сказати, що коза сама вернеться") },
          follow: { mode: "roll", label: L("Follow the hoof prints", "Іти по слідах"), cost: { minutes: 30 } },
          ask_herd: { mode: "done", label: L("Pay the herd boy to point the way", "Заплатити пастушкові, щоб показав дорогу"), cost: { coins: 1 } },
          call_out: { mode: "done", label: L("Walk the edge and call her", "Обійти узлісся й погукати"), cost: { minutes: 45 } },
          push_in: { mode: "roll", label: L("Push straight through the thorns", "Продиратися крізь терни"), cost: { minutes: 20 }, out: { miss: { minutes: 60 }, nobut: { minutes: 30 } } },
          wait_dusk: { mode: "done", label: L("Sit and wait for her bell at dusk", "Дочекатися смерку й слухати дзвіночок"), cost: { minutes: 90 } },
          turn_home: { mode: "done", label: L("Give up and go back", "Покинути пошуки й вернутися") },
          free_her: { mode: "roll", label: L("Climb down and untangle her", "Спуститися й виплутати її"), out: { miss: { hp: hit(c) }, nobut: { minutes: 20 } } },
          lure: { mode: "done", label: L("Coax her out with bread", "Виманити хлібом"), cost: { minutes: 40 } },
          take_thanks: { mode: "done", label: L("Accept what they can spare", "Прийняти, що дають") },
          refuse_pay: { mode: "done", label: L("Wave the coins away", "Відмовитися від плати") },
        },
        endings: {
          left: { effects: {} },
          lost: { effects: {} },
          thanked: { effects: { record: "helped", coins: Math.min(1, c.gain) } },
          refused: { effects: { record: "helped", xp: Math.round(c.xp / 2) } },
        },
      };
    },
    plain: {
      start: "plea",
      scenes: [
        { id: "plea", facts: "a neighbour by a broken fence; the goat went into the thickets past the wall", text: L("The fence hangs open. The goat went into the thickets past the wall, and she is all the milk the house has.", "Пліт розсунутий. Коза пішла в чагарі за муром, а іншого молока в хаті немає."),
          choices: [["set_out", { done: "tracks" }], ["step_back", { done: "left" }]] },
        { id: "tracks", facts: "outside the wall; small hoof prints in soft ground; a herd boy with his flock nearby", text: L("Small hoof prints lead into the soft ground. A herd boy watches you from beside his flock.", "Дрібні сліди ведуть у м'який ґрунт. Пастушок стежить за вами з-поза своєї отари."),
          choices: [["follow", { miss: "deep", nobut: "deep", yesbut: "found", full: "found" }], ["ask_herd", { done: "found" }], ["call_out", { done: "deep" }]] },
        { id: "deep", facts: "the trail is lost among thorns; the light is going", text: L("The trail dies among the thorns, and the light is going.", "Слід губиться серед тернів, а вже смеркає."),
          choices: [["push_in", { miss: "found", nobut: "found", yesbut: "found", full: "found" }], ["wait_dusk", { done: "found" }], ["turn_home", { done: "lost" }]] },
        { id: "found", facts: "the goat stands on a ledge of a gully, her rope caught on a root", text: L("There she is: on a ledge in a gully, her rope caught on a root.", "Ось вона: на уступі в яру, мотузка зачепилася за корінь."),
          choices: [["free_her", { miss: "home", nobut: "home", yesbut: "home", full: "home" }], ["lure", { done: "home" }]] },
        { id: "home", facts: "back at the broken fence; the neighbour offers a few coins they can hardly spare", text: L("Back at the fence, your neighbour holds out a coin they can hardly spare.", "Біля плоту вам простягають монету, яка тут явно не зайва."),
          choices: [["take_thanks", { done: "thanked" }], ["refuse_pay", { done: "refused" }]] },
      ],
      endings: [
        { id: "left", facts: "the party leaves the search to the neighbour", finish: "left", text: L("You leave them to their search.", "Ви лишаєте пошуки господарям.") },
        { id: "lost", facts: "the party comes back without the goat", finish: "lost", text: L("You come back with empty hands. The fence stays open for the night.", "Ви вертаєтеся ні з чим. Пліт на ніч лишають відчиненим.") },
        { id: "thanked", facts: "the goat is home and the neighbour pays what they can", finish: "thanked", text: L("The goat is home, and the coin is yours.", "Коза вдома, а монета ваша.") },
        { id: "refused", facts: "the goat is home and the party takes nothing", finish: "refused", text: L("The goat is home. You take nothing, and that is noticed.", "Коза вдома. Ви нічого не берете, і це помічають.") },
      ],
    },
  },
};

// The manifest of a frame at a size for an entry snapshot. Null for an unknown frame or a size it has no quest for.
// `premise` (English, for the prompt) and `decisions` (the size's range) go to voice with it.
export function makeManifest(frame, size, entry) {
  const f = own(FRAMES, frame) ? FRAMES[frame] : null;
  if (!f || !f.sizes.includes(size)) return null;
  const e = entryOf(entry);
  const m = f.manifest(capsFor(size, e), e);
  return { v: QUEST_RULES.v, frame, size, premise: f.premise, decisions: QUEST_RULES.sizes[size].decisions.slice(), actions: m.actions, endings: m.endings };
}
// The plain quest of a manifest's frame in a language, with the manifest's code labels.
export function plainQuest(manifest, lang) {
  const f = FRAMES[manifest.frame];
  const lg = lang === "uk" ? "uk" : "en";
  return {
    v: 1,
    start: f.plain.start,
    scenes: f.plain.scenes.map((s) => ({ id: s.id, text: s.text[lg], choices: s.choices.map(([action, next]) => ({ action, label: manifest.actions[action].label[lg], next })) })),
    endings: f.plain.endings.map((x) => ({ id: x.id, text: x.text[lg], finish: x.finish })),
  };
}

// ---------- words over a code graph ----------
// What the model is told about a code graph: per scene and ending its facts (English notes, the bounds of what the text
// may say), per choice its slot and where it leads. No prose: a live run copied prose given as a placeholder (bounds instead of examples).
export function wordsBrief(manifest) {
  const f = FRAMES[manifest.frame];
  return {
    scenes: f.plain.scenes.map((s) => ({ id: s.id, facts: s.facts, choices: s.choices.map(([action, next]) => ({ action, next })) })),
    endings: f.plain.endings.map((x) => ({ id: x.id, facts: x.facts, finish: x.finish })),
  };
}
// The second way to use a model (variant A): code keeps the graph, the model rewrites
// its texts and labels. `raw` (text or an object) has the shape {"scenes": {id: {"text", "labels": {action: label}}},
// "endings": {id: text}}. Every usable piece replaces the code's words; an unusable or missing one keeps them, so the
// result always has the skeleton's graph. `worded` counts the pieces that changed: a live run (DeepSeek V4.1
// Flash) copied the code's words back, which is a usable answer that adds nothing.
// Run the result through `checkQuest`, which pins the language. Null when the answer is not an object at all.
export function applyWords(skeleton, raw) {
  let w = raw;
  if (typeof raw === "string") {
    const p = parseStrict(raw);
    if (!p.ok) return null;
    w = p.value;
  }
  if (!isObj(w)) return null;
  const q = clone(skeleton);
  delete q.lang;
  const scenes = isObj(w.scenes) ? w.scenes : {};
  const endings = isObj(w.endings) ? w.endings : {};
  let worded = 0;
  let total = 0;
  for (const s of q.scenes) {
    const ws = own(scenes, s.id) && isObj(scenes[s.id]) ? scenes[s.id] : {};
    total++;
    const t = cleanText(ws.text, QUEST_RULES.textMax);
    if (t != null && t !== s.text) {
      s.text = t;
      worded++;
    }
    const labels = isObj(ws.labels) ? ws.labels : {};
    for (const c of s.choices) {
      total++;
      const l = own(labels, c.action) ? cleanText(labels[c.action], QUEST_RULES.labelMax) : null;
      if (l != null && l !== c.label) {
        c.label = l;
        worded++;
      }
    }
  }
  for (const e of q.endings) {
    total++;
    const t = own(endings, e.id) ? cleanText(endings[e.id], QUEST_RULES.textMax) : null;
    if (t != null && t !== e.text) {
      e.text = t;
      worded++;
    }
  }
  return { quest: q, worded, total };
}

// ---------- the assembler: quests from blocks ----------
// Code builds the graph; a model will only tell it (models drawing graphs passed 1 of 18 times on). A quest is a spine of levels: the plea first, the decisive moment last, blocks of four families between
// (story, people, risk, consequence). A level may fork into two blocks that meet again on the next level; a risky roll
// may drop into a setback pocket on a bad result, which returns to the spine at a price. Every block keeps at least two
// choices that need nothing, so no state is a dead end. Every effect is placed against a worst-case ledger of the
// size's limits, so every path stays within them and the check passes. A bad roll never costs only time: it costs health, coins, a companion's health or trust, the giver's trust, a place's gratitude or an
// item, or, when none of these is left to take, it sets a flag that lowers the decisive roll.
//
// All numbers here are first guesses. The plain words are generic on purpose: they are the fallback for a failed or
// slow model, and the model's words will name the people and the place.

export const GEN = {
  pockets: { trifle: [0, 1], adventure: [1, 1], matter: [2, 2] },
  forks: { trifle: [0, 1], adventure: [1, 1], matter: [1, 2] },
  twist: { trifle: 0.35, adventure: 0.7, matter: 0.9 }, // chance of a twist block (always with a witness or rival)
  mods: [0, 2],
  dark: 0.5, // chance that the decisive moment offers to take the gain for yourselves
  // weights of the middle blocks; the companion blocks only with a companion
  weights: { probe: 3, find: 1.5, bargain: 2, question: 2, judge: 1.5, mate_word: 2, helper: 1.5, obstacle: 2, sneak: 1.5, ambush: 1.5, split: 1.5, sacrifice: 1 },
  pocketable: ["probe", "obstacle", "sneak"],
  finalSkills: ["scouting", "oratory", "stealth", "tactics", "survival", "lore"],
};
export const MODS = ["clock", "night", "weather", "witness", "rival", "mate_stake"];
const TWISTS = ["liar", "witness", "rival"];
// flags the decisive roll reads: earned on the way (+1) or lost on the way (-1)
const BOONS = { clue: 1, truth: 1, deal: 1, ally: 1, inside: 1, won: 1, mate_way: 1, opened: 1 };
const PENALTIES = { shaken: -1, tired: -1, noticed: -1, suspected: -1, sour: -1, rift: -1, closed: -1 };
const LOSS_FALLBACK = ["standing", "giver", "bond", "coins", "hp", "mateHp"];
// a currency: [its field in the ledger, its effect key]
const LOSS = { hp: ["hp", "hp"], coins: ["loss", "coins"], mateHp: ["mateHp", "mateHp"], bond: ["bondDown", "bond"], giver: ["giverDown", "giver"], standing: ["standDown", "standing"], item: ["itemOut", "item"] };
const GAIN = { coins: ["gain", "coins"], xp: ["xp", "xp"], bond: ["bondUp", "bond"], giver: ["giverUp", "giver"], standing: ["standUp", "standing"], item: ["itemIn", "item"] };
const LEDGER = ["hp", "loss", "spent", "mateHp", "bondDown", "bondUp", "giverDown", "giverUp", "standDown", "standUp", "itemOut", "itemIn", "gain", "xp", "tick"];

// A choice of a block. `out` per outcome: `l` the losses (each a list of currencies in order of preference, then the
// fallback; `{ only: [...] }` drops the choice when none is left; `{ opt: [...] }` is skipped when none is left), `g`
// the gains (`{ to: [...], share }`), `set` flags, `tick` the clock, `pen` the flag set when no loss is left.
const C = (kind, mode, en, uk, intent, more) => ({ kind, mode, label: en == null ? null : L(en, uk), intent, ...(more || {}) });

export const BLOCKS = {
  // ----- story -----
  hook: {
    family: "story",
    facts: "the plea: someone asks the party for help with a trouble",
    text: L("Someone stops you with a plea. The trouble is small for now, but it will not wait.", "Вас зупиняють із проханням. Біда поки невелика, але чекати не буде."),
    choices: [
      C("take_up", "done", "Hear them out and agree to help", "Вислухати й погодитися допомогти", "accept at once", { minutes: 10 }),
      C("ask_more", "done", "Ask for every detail first", "Спершу розпитати про все до дрібниць", "ask before agreeing; learns more", { minutes: 20, out: { done: { set: ["heard"] } } }),
      C("walk_away", "done", "Say it is not your affair", "Сказати, що це не ваша справа", "refuse and leave", { optOut: true }),
    ],
  },
  probe: {
    family: "story",
    facts: "looking for traces: tracks, talk, something left behind",
    text: L("There must be traces somewhere: tracks, talk at the well, something left behind.", "Десь мають бути сліди: відбитки, балачки біля криниці, щось забуте."),
    choices: [
      C("search", "roll", "Search the ground yourselves", "Обшукати місцину самим", "search in person; risky, may find a clue", { minutes: 30, skill: "scouting", pocket: true, out: { miss: { l: [["hp", "mateHp"]], tick: 1, pen: "tired" }, nobut: { tick: 1 }, yesbut: { set: ["clue"], tick: 1 }, full: { set: ["clue"] } } }),
      C("ask_around", "done", "Ask around among the locals", "Розпитати місцевих", "ask the locals; slow, gives a lead", { minutes: 40, out: { done: { set: ["lead"], tick: 1 } } }),
      C("buy_word", "done", "Pay someone who saw it", "Заплатити тому, хто бачив", "buy what a witness knows", { coinShare: 0.05, out: { done: { set: ["clue"] } } }),
    ],
  },
  twist: {
    family: "story",
    variants: {
      liar: { facts: "a twist: the one who asked has not told the whole truth", text: L("Something does not add up: the one who asked for help has not told you everything.", "Щось не сходиться: той, хто просив допомоги, сказав вам не все."), press: L("Demand the whole truth", "Вимагати всієї правди"), wait: L("Say nothing and keep watch", "Змовчати й пильнувати") },
      witness: { facts: "a twist: a witness saw more than they want to say", text: L("A witness turns up who saw more than they want to say.", "Знаходиться свідок, який бачив більше, ніж хоче сказати."), press: L("Make the witness talk", "Розговорити свідка"), wait: L("Leave the witness be for now", "Поки що дати свідкові спокій") },
      rival: { facts: "a twist: someone else is after the same thing and is a step ahead", text: L("Someone else is after the same thing, and they are a step ahead.", "Хтось інший шукає те саме, і він на крок попереду."), press: L("Find out who they are", "З'ясувати, хто вони"), wait: L("Let them lead you to it", "Нехай самі приведуть до мети") },
    },
    choices: [
      C("press", "roll", null, null, "press hard; may anger people", { skill: "intimidation", out: { miss: { l: [["giver", "standing"]], pen: "suspected" }, yesbut: { set: ["truth"], tick: 1 }, full: { set: ["truth"] } } }),
      C("wait", "done", null, null, "keep quiet and watch; slow", { minutes: 30, out: { done: { set: ["wary"], tick: 1 } } }),
      C("use_clue", "done", "Lay out what you already found", "Викласти те, що вже знайшли", "use a clue found earlier", { needs: { any: ["clue", "lead"] }, out: { done: { set: ["truth"] } } }),
    ],
  },
  find: {
    family: "story",
    facts: "a find on the way: something that belongs to someone else (a purse, a bundle, a letter)",
    text: L("On the way you find something that is not yours: a purse, a bundle, a sealed letter.", "Дорогою ви знаходите чуже: гаманець, клунок, запечатаний лист."),
    choices: [
      C("keep_it", "done", "Keep it", "Лишити собі", "keep the find; a companion or the locals disapprove", { out: { done: { g: [{ to: ["coins"], share: 0.2 }], l: [["bond", "standing"]] } } }),
      C("leave_it", "done", "Leave it where it lies", "Лишити, де лежить", "leave it untouched"),
      C("return_it", "done", "Look for the owner", "Розшукати власника", "spend time to return it; earns goodwill", { minutes: 40, out: { done: { g: [{ to: ["standing"] }], set: ["honest"], tick: 1 } } }),
    ],
  },
  // ----- people -----
  bargain: {
    family: "people",
    facts: "a bargain: the one who holds the key names a price",
    text: L("The one who holds the key to this names a price, and is in no hurry.", "Той, від кого все залежить, називає ціну й нікуди не поспішає."),
    choices: [
      C("haggle", "roll", "Haggle over it", "Торгуватися", "haggle; a bad haggle sours the deal", { minutes: 10, skill: "haggling", out: { miss: { l: [["standing", "coins"]], set: ["sour"] }, nobut: { tick: 1 }, yesbut: { set: ["deal"], tick: 1 }, full: { set: ["deal"] } } }),
      C("pay", "done", "Pay the price", "Заплатити ціну", "pay in coins", { coinShare: 0.1, out: { done: { set: ["deal"] } } }),
      C("offer_work", "done", "Offer work in place of coins", "Запропонувати відробити замість монет", "pay with labour; slow", { minutes: 90, out: { done: { set: ["deal"], tick: 2 } } }),
      C("walk_off", "done", "Walk away from the deal", "Піти від угоди", "refuse the price; the way gets harder", { out: { done: { set: ["closed"] } } }),
    ],
  },
  question: {
    family: "people",
    facts: "a questioning: someone here knows more than they say",
    text: L("Someone here knows more than they say. The question is how to get it out of them.", "Хтось тут знає більше, ніж каже. Питання, як це з нього витягти."),
    choices: [
      C("charm", "roll", "Win them over with talk", "Розговорити по-доброму", "talk kindly; may get a clue", { minutes: 15, skill: "oratory", out: { miss: { l: [["standing"]], set: ["suspected"] }, yesbut: { set: ["clue"], tick: 1 }, full: { set: ["clue"] } } }),
      C("threaten", "roll", "Lean on them hard", "Натиснути як слід", "threaten; quicker, makes enemies", { skill: "intimidation", out: { miss: { l: [["standing", "giver"]], set: ["suspected"] }, nobut: { l: [["standing"]] }, yesbut: { set: ["clue"], l: [["standing"]] }, full: { set: ["clue"] } } }),
      C("bribe", "done", "Slip them a coin", "Сунути монету", "bribe for what they know", { coinShare: 0.05, out: { done: { set: ["clue"] } } }),
      C("catch_lie", "done", "Catch them in a lie", "Піймати на брехні", "use what you know to expose a lie", { needs: { any: ["clue", "heard", "lead"] }, out: { done: { set: ["truth"] } } }),
    ],
  },
  judge: {
    family: "people",
    facts: "a judgement: two people each want the party on their side",
    text: L("Two people stand before you, and each wants you on their side. There is only one side to take.", "Перед вами двоє, і кожен хоче, щоб ви стали на його бік. А бік можна обрати лише один."),
    choices: [
      // The other side uses the place's standing. An absent party or spent budget cannot pass a loss to a bystander.
      C("side_one", "done", "Side with the one who asked you", "Стати на бік того, хто просив", "back the one who asked; the other side resents it", { out: { done: { g: [{ to: ["giver"] }], l: [{ opt: ["standing"] }] } } }),
      C("side_other", "done", "Side with the other one", "Стати на бік іншого", "back the other side; the one who asked is let down", { out: { done: { g: [{ to: ["standing"] }], l: [{ opt: ["giver"] }] } } }),
      C("reconcile", "roll", "Try to make them meet halfway", "Спробувати їх помирити", "reconcile both; a failure angers both", { minutes: 30, skill: "oratory", out: { miss: { l: [{ opt: ["giver"] }, { opt: ["standing"] }], set: ["sour"] }, nobut: { tick: 1 }, yesbut: { set: ["ally"], tick: 1 }, full: { set: ["ally"] } } }),
    ],
  },
  mate_word: {
    family: "people",
    mate: true,
    facts: "a companion steps in with a stake of their own and wants to be heard",
    text: L("One of your companions steps in. This matters to them, and they want to be heard.", "Слово бере ваш супутник. Для нього це особиста справа, і він хоче, щоб його почули."),
    choices: [
      C("back_mate", "done", "Do as your companion asks", "Зробити, як просить супутник", "follow the companion; their trust grows", { out: { done: { g: [{ to: ["bond"] }], set: ["mate_way"] } } }),
      C("overrule", "done", "Overrule them", "Наполягти на своєму", "overrule; their trust drops", { out: { done: { l: [{ only: ["bond"] }], set: ["own_way"] } } }),
      C("talk_round", "roll", "Talk them round", "Переконати супутника", "persuade them; a failure hurts trust", { skill: "oratory", out: { miss: { l: [["bond"]], set: ["rift"] }, nobut: { l: [["bond"]], set: ["own_way"] }, yesbut: { set: ["own_way"] }, full: { set: ["own_way", "mate_way"] } } }),
    ],
  },
  helper: {
    family: "people",
    facts: "a helper: a local offers aid for coin or a favour",
    text: L("A local offers to help, for coin or for a favour to be named later.", "Місцевий пропонує допомогу: за гроші або за послугу, яку назве згодом."),
    choices: [
      C("hire", "done", "Pay for the help", "Заплатити за допомогу", "hire the helper", { coinShare: 0.08, out: { done: { set: ["ally"] } } }),
      C("owe_favour", "done", "Promise a favour in return", "Пообіцяти послугу натомість", "help on credit; a debt remains", { out: { done: { set: ["ally", "owed"] } } }),
      C("test_them", "roll", "Find out what they really want", "З'ясувати, чого вони насправді хочуть", "probe their motives", { minutes: 15, skill: "oratory", out: { miss: { l: [["standing"]], set: ["suspected"] }, yesbut: { set: ["ally"], tick: 1 }, full: { set: ["ally"] } } }),
      C("go_alone", "done", "Manage without them", "Впоратися самим", "refuse the help"),
    ],
  },
  // ----- risk -----
  obstacle: {
    family: "risk",
    facts: "an obstacle blocks the way (a locked gate, a flooded gully, a fallen tree); more than one way past",
    text: L("The way is blocked: a locked gate, a flooded gully, a fallen tree. There is more than one way past.", "Шлях перекрито: замкнена брама, затоплений яр чи повалене дерево. Обійти можна не одним способом."),
    choices: [
      C("force", "roll", "Force your way through", "Пробитися силою", "force through; someone may get hurt", { skill: "survival", pocket: true, out: { miss: { l: [["hp", "mateHp"]], tick: 1 }, nobut: { tick: 1 }, yesbut: { l: [["hp", "mateHp"]] } } }),
      C("detour", "done", "Go the long way round", "Обійти довгою дорогою", "take the long way; costs time", { minutes: 60, out: { done: { tick: 2 } } }),
      C("pay_way", "done", "Pay someone to let you through", "Заплатити, щоб пропустили", "pay to pass", { coinShare: 0.05 }),
      C("trick", "roll", "Find a cleverer way past", "Знайти хитріший спосіб", "a trick; may get you noticed", { skill: "thievery", bonus: { clue: 1, lead: 1 }, out: { miss: { l: [["standing"]], set: ["noticed"] }, nobut: { tick: 1 } } }),
    ],
  },
  sneak: {
    family: "risk",
    facts: "getting in unseen: what is needed lies behind walls and watchful eyes",
    text: L("What you need is behind walls and watchful eyes. Getting in unseen is possible, but not certain.", "Те, що треба, за стінами й під чужим наглядом. Пробратися непоміченими можна, але не напевно."),
    choices: [
      C("slip_in", "roll", "Slip in unseen", "Прослизнути непоміченими", "sneak in; being seen has a price", { skill: "stealth", pocket: true, out: { miss: { l: [["standing", "hp"]], set: ["noticed"] }, nobut: { set: ["noticed"], tick: 1 }, yesbut: { set: ["inside"], tick: 1 }, full: { set: ["inside"] } } }),
      C("wait_dark", "done", "Wait for full dark", "Дочекатися глупої ночі", "wait for night; slow but safe", { minutes: 120, out: { done: { set: ["inside"], tick: 2 } } }),
      C("bluff", "roll", "Walk in openly and lie", "Зайти відкрито й збрехати", "bluff your way in", { skill: "deceit", out: { miss: { l: [["standing", "giver"]], set: ["noticed"] }, yesbut: { set: ["inside", "noticed"] }, full: { set: ["inside"] } } }),
    ],
  },
  ambush: {
    family: "risk",
    facts: "an ambush: armed people were waiting; steel comes out before words",
    text: L("They were waiting for you. Steel comes out before anyone speaks.", "На вас чекали. Зброя з'являється раніше, ніж хтось устигає заговорити."),
    choices: [
      C("fight", "roll", "Fight them off", "Відбитися", "fight; wounds are likely", { skill: "tactics", out: { miss: { l: [["hp"], ["mateHp", "coins"]] }, nobut: { l: [["hp", "mateHp"]] }, yesbut: { set: ["won"], l: [["hp", "mateHp"]] }, full: { set: ["won"] } } }),
      C("flee", "roll", "Run for it", "Тікати", "flee; may be caught, loses time", { skill: "evasion", out: { miss: { l: [["hp", "coins"]], tick: 1 }, nobut: { tick: 1 }, yesbut: { tick: 1 } } }),
      C("buy_off", "done", "Buy them off", "Відкупитися", "pay them to go", { coinShare: 0.1 }),
      C("give_way", "done", "Hand over what they want and back off", "Віддати, чого хочуть, і відступити", "give something up to avoid a fight", { out: { done: { l: [{ only: ["item", "coins", "standing"] }] } } }),
    ],
  },
  split: {
    family: "risk",
    mate: true,
    facts: "two things must be done at once; a companion could go alone",
    text: L("Two things need doing at once. You could send a companion off alone.", "Треба встигнути дві справи водночас. Можна послати супутника самого."),
    choices: [
      C("send_mate", "roll", "Send your companion alone", "Послати супутника самого", "the companion goes alone; may be hurt", { out: { miss: { l: [["mateHp"], ["bond"]] }, nobut: { l: [["mateHp", "bond"]] }, yesbut: { set: ["clue"], tick: 1 }, full: { set: ["clue"], g: [{ to: ["bond"] }] } } }),
      C("stay_together", "done", "Stay together and do it in turn", "Триматися разом і робити все по черзі", "keep together; slow", { minutes: 60, out: { done: { tick: 2 } } }),
      C("go_yourself", "roll", "Go yourself and leave them on watch", "Піти самим, а супутника лишити на варті", "the hero goes alone", { skill: "scouting", out: { miss: { l: [["hp"]] }, yesbut: { set: ["clue"], tick: 1 }, full: { set: ["clue"] } } }),
    ],
  },
  // ----- consequence -----
  setback: {
    family: "consequence",
    facts: "a setback after a bad roll: it went wrong and must be put right, at a price",
    text: L("It went wrong, and now it has to be put right, and not for free.", "Пішло не так, і тепер це треба виправляти, і не задарма."),
    choices: [
      C("pay_price", "done", "Pay to set it right", "Заплатити, щоб усе владнати", "pay to fix it", { out: { done: { l: [{ only: ["coins", "item", "standing"] }] } } }),
      C("push_on", "roll", "Grit your teeth and push on", "Зціпити зуби й іти далі", "push on, hurt", { skill: "survival", out: { miss: { l: [["hp", "mateHp"]], set: ["tired"] }, nobut: { l: [["hp", "mateHp"]] } } }),
      C("lose_time", "done", "Stop and put it right, however long it takes", "Зупинитися й усе виправити, хоч би скільки це забрало", "spend a long time to fix it", { minutes: 90, out: { done: { tick: 2 } } }),
    ],
  },
  sacrifice: {
    family: "consequence",
    facts: "a way forward that asks for something of value",
    text: L("There is a way forward, but it asks for something you value.", "Шлях уперед є, але він вимагає того, чим ви дорожите."),
    choices: [
      C("give_item", "done", "Give up something from your pack", "Віддати щось зі своєї торби", "give an item", { gate: "bag", out: { done: { l: [{ only: ["item"] }], set: ["opened"] } } }),
      C("give_coins", "done", "Give up coins", "Віддати монети", "give coins", { out: { done: { l: [{ only: ["coins"] }], set: ["opened"] } } }),
      C("give_blood", "done", "Pay with sweat and blood", "Заплатити потом і кров'ю", "pay with health", { out: { done: { l: [{ only: ["hp"] }], set: ["opened"] } } }),
      C("refuse_cost", "done", "Refuse to pay it", "Відмовитися платити", "refuse; the way stays harder", { out: { done: { set: ["closed"] } } }),
    ],
  },
  check: {
    family: "risk",
    facts: "the decisive moment: one move decides how it ends",
    text: L("It comes down to this. One move, and everything turns on it.", "Усе зводиться до цього. Один крок, і від нього залежить усе."),
    choices: [], // built by `finalBlock`
  },
};

// The endings: a class each, a generic text, and the line for the person's card (will keep it).
export const GEN_ENDINGS = {
  win: { facts: "the task is done, and done well", text: L("It is done, and done well. Word of it will get around.", "Справу зроблено, і зроблено добре. Про це ще говоритимуть."), line: L("helped, and it worked out", "допомогли, і все вдалося") },
  part: { facts: "partly done: the worst was avoided, not all was saved", text: L("Not everything was saved, but the worst was avoided.", "Врятували не все, але найгіршого вдалося уникнути."), line: L("helped, but not all was saved", "допомогли, але врятували не все") },
  fail: { facts: "it failed; some things cannot be mended", text: L("It slipped through your fingers. Some things cannot be mended.", "Усе вислизнуло з рук. Дещо вже не виправиш."), line: L("tried to help and failed", "намагалися допомогти, та не змогли") },
  refused: { facts: "the party refused and walked on", text: L("You walk on. Behind you, someone watches you go.", "Ви йдете далі. Хтось дивиться вам услід."), line: L("refused to help", "відмовилися допомогти") },
  dark: { facts: "the party took the gain for themselves at others' cost", text: L("You take what you can for yourselves. Nobody here will forget it.", "Ви забираєте собі, що можна. Тут цього не забудуть."), line: L("took the gain for themselves", "забрали вигоду собі") },
};
const MOD_TEXT = { clock: L(" It has to be done before nightfall.", " Впоратися треба до ночі."), night: L(" Night is falling.", " Уже смеркає."), weather: L(" Rain lashes down.", " Періщить дощ.") };
const MOD_FACTS = { clock: "a clock runs: it must be settled before nightfall", night: "it is night", weather: "foul weather slows everything", witness: "there is a witness", rival: "someone else wants the same", mate_stake: "a companion has a stake of their own" };

// ----- the worst-case ledger -----
const zeroLed = () => Object.fromEntries(LEDGER.map((k) => [k, 0]));
const addLed = (a, b) => Object.fromEntries(LEDGER.map((k) => [k, a[k] + b[k]]));
const subLed = (a, b) => Object.fromEntries(LEDGER.map((k) => [k, a[k] - b[k]]));
const maxLed = (a, b) => Object.fromEntries(LEDGER.map((k) => [k, Math.max(a[k], b[k])]));
function roomOf(field, acc, ctx) {
  const c = ctx.caps;
  const cap = { hp: c.hp, loss: c.loss, mateHp: c.mateHp, bondDown: c.bond, bondUp: c.bond, giverDown: c.giver, giverUp: c.giver, standDown: c.standing, standUp: c.standing, itemOut: c.itemOut, itemIn: c.itemIn, gain: c.gain, xp: c.xp }[field];
  let room = num(cap) - acc[field];
  if (field === "loss") room = Math.min(room, disposableOf(ctx.e) - acc.loss - acc.spent); // never more than is left
  return room;
}
// One loss of a currency: a third of the size's limit, at least 1 (trust and items move by one).
function unitLoss(cur, caps) {
  if (cur === "hp") return Math.max(1, Math.round(caps.hp / 3));
  if (cur === "coins") return Math.max(1, Math.round(caps.loss / 3));
  if (cur === "mateHp") return Math.max(1, Math.round(caps.mateHp / 3));
  if (cur === "standing") return Math.max(1, Math.round(caps.standing / 3));
  return 1;
}
// One outcome's effects from its spec, placed on top of `base`; null when an `only` loss finds nothing left.
function resolveOutcome(s, base, ctx) {
  const acc = { ...base };
  const eff = {};
  const set = (s.set || []).slice();
  const gained = new Set();
  for (const g of s.g || []) {
    for (const cur of g.to) {
      const [field, key] = GAIN[cur];
      const want = cur === "coins" ? Math.max(1, Math.round(ctx.caps.gain * (g.share || 0.2))) : cur === "xp" ? Math.max(1, Math.round(ctx.caps.xp * (g.share || 0.25))) : cur === "standing" ? unitLoss("standing", ctx.caps) : 1;
      const a = Math.min(want, roomOf(field, acc, ctx));
      if (a >= 1) {
        eff[key] = (eff[key] || 0) + a;
        acc[field] += a;
        gained.add(cur);
        break;
      }
    }
  }
  for (const prefs of s.l || []) {
    const only = !Array.isArray(prefs) && Array.isArray(prefs.only);
    const opt = !Array.isArray(prefs) && Array.isArray(prefs.opt);
    const list = only ? prefs.only : opt ? prefs.opt : prefs.concat(LOSS_FALLBACK);
    let placed = false;
    for (const cur of list) {
      if (gained.has(cur)) continue;
      const [field, key] = LOSS[cur];
      const a = Math.min(cur === "item" ? 1 : unitLoss(cur, ctx.caps), roomOf(field, acc, ctx));
      if (a >= 1) {
        eff[key] = (eff[key] || 0) - a;
        acc[field] += a;
        placed = true;
        break;
      }
    }
    if (placed || opt) continue;
    if (only) return null;
    const p = s.pen || "shaken";
    if (!set.includes(p)) set.push(p);
  }
  if (set.length) eff.set = set;
  if (s.tick) {
    eff.tick = s.tick;
    acc.tick += s.tick;
  }
  return { eff, acc };
}
// A block made into a node: its choices as manifest actions with resolved effects, what it may add to the ledger at
// worst, and the fewest clock ticks a path through it needs. Null when fewer than `minFree` choices need nothing.
function buildNode(block, kind, id, ctx, minFree = 2) {
  const v = kind === "twist" ? block.variants[ctx.twist] : null;
  const choices = [];
  let contrib = zeroLed();
  let tickMin = Infinity;
  for (const spec of block.choices) {
    if (spec.gate && !ctx.e.caps.includes(spec.gate)) continue;
    // a choice that needs a flag no earlier level can set would stay locked for good: leave it out
    if (spec.needs?.any && ctx.flags && !spec.needs.any.some((f) => ctx.flags.has(f))) continue;
    if (spec.needs?.all && ctx.flags && !spec.needs.all.every((f) => ctx.flags.has(f))) continue;
    const act = { mode: spec.mode, kind: spec.kind, block: kind, label: (v && v[spec.kind]) || spec.label, intent: spec.intent };
    const minutes = spec.minutes ? Math.round(spec.minutes * (ctx.mods.includes("weather") ? 1.5 : 1)) : 0;
    const coins = spec.coinShare ? Math.max(1, Math.round(ctx.e.M * spec.coinShare)) : 0;
    if (minutes || coins) act.cost = { ...(coins ? { coins } : {}), ...(minutes ? { minutes } : {}) };
    if (spec.skill) act.skill = spec.skill;
    if (spec.after) act.after = { ...spec.after };
    let mod = num(spec.mod);
    if (ctx.mods.includes("night") && spec.skill === "stealth") mod += 1;
    if (ctx.mods.includes("night") && spec.skill === "scouting") mod -= 1;
    if (mod) act.mod = mod;
    if (spec.bonus && Object.keys(spec.bonus).length) act.bonus = { ...spec.bonus };
    if (spec.needs) act.needs = clone(spec.needs);
    if (spec.optOut) act.optOut = true;
    const base = { ...ctx.led, spent: ctx.led.spent + coins };
    let worst = { ...base };
    let dropped = false;
    const out = {};
    let tmin = Infinity;
    for (const outcome of MODES[spec.mode]) {
      const s = spec.out?.[outcome];
      tmin = Math.min(tmin, num(s?.tick));
      if (!s) continue;
      const res = resolveOutcome(s, base, ctx);
      if (!res) {
        dropped = true;
        break;
      }
      if (Object.keys(res.eff).length) out[outcome] = res.eff;
      worst = maxLed(worst, res.acc);
    }
    if (dropped) continue;
    if (Object.keys(out).length) act.out = out;
    choices.push({ spec, act });
    contrib = maxLed(contrib, subLed(worst, ctx.led));
    if (!coins && !act.needs) tickMin = Math.min(tickMin, tmin);
  }
  const free = choices.filter(({ act }) => !act.cost?.coins && !act.needs).length;
  if (free < minFree || choices.length < 2) return null;
  return { id, kind, family: block.family, choices, contrib, tickMin: tickMin === Infinity ? 0 : tickMin, text: v ? v.text : block.text, facts: v ? v.facts : block.facts };
}
const LATE_APPROACHES = [
  { skill: "survival", intent: "push through the physical danger before the last chance is lost" },
  { skill: "tactics", intent: "improvise a new plan with the time and resources left" },
  { skill: "oratory", intent: "persuade someone to act before the last chance is lost" },
];

// The decisive moment: the roll reads every boon and penalty flag the quest can set. With a clock the full roll needs
// the clock not run out; after that only a late try with no full success is left.
function finalBlock(flags, skill, clock, dark, lateRoll) {
  const bonus = {};
  for (const f of flags) {
    if (own(BOONS, f)) bonus[f] = BOONS[f];
    if (own(PENALTIES, f)) bonus[f] = PENALTIES[f];
  }
  const choices = [C("decisive", "roll", "Stake everything on one move", "Поставити все на один крок", "the decisive roll; what was earned or lost on the way helps or hinders", { skill, bonus, ...(clock != null ? { needs: { clockMax: clock } } : {}), out: { miss: { l: [{ opt: ["hp", "mateHp", "coins"] }] } } })];
  if (clock != null) {
    const approaches = LATE_APPROACHES.filter((a) => a.skill !== skill);
    const late = approaches[Math.floor(lateRoll * approaches.length)];
    choices.push(C("late_try", "roll", "Try anyway, late as it is", "Спробувати, хоч уже й пізно",
      `${late.intent}; full success is gone`, {
        skill: late.skill, bonus, mod: -1, needs: { clockMin: clock + 1 },
        out: { miss: { l: [{ opt: ["hp", "mateHp", "coins"] }] } },
      }));
  }
  choices.push(C("careful", "done", "Save what can still be saved", "Врятувати те, що ще можна", "settle for a partial result", { minutes: 60, out: { done: { tick: 1 } } }));
  if (dark) choices.push(C("dark", "done", "Take what you can for yourselves", "Забрати собі, що вдасться", "take the gain for the party at others' cost"));
  return { ...BLOCKS.check, choices };
}

const between = (r, [a, b]) => a + Math.floor(r() * (b - a + 1));
function shuffle(r, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function pickWeighted(r, items) {
  const total = items.reduce((n, [, w]) => n + w, 0);
  let x = r() * total;
  for (const [k, w] of items) {
    x -= w;
    if (x < 0) return k;
  }
  return items[items.length - 1][0];
}
function pickMods(r, e) {
  const n = between(r, GEN.mods);
  const pool = MODS.filter((m) => m !== "mate_stake" || e.mate);
  const out = [];
  while (out.length < n && pool.length) {
    const m = pool.splice(Math.floor(r() * pool.length), 1)[0];
    if ((m === "witness" && out.includes("rival")) || (m === "rival" && out.includes("witness"))) continue;
    out.push(m);
  }
  return out;
}
// The spine: the kinds of each level, the plea first and the decisive moment last. A twist sits at 40 to 70 per cent
// of the way; no middle kind repeats while others are left; a fork never follows or precedes another fork.
function planLevels(r, L, size, e, mods) {
  const mid = L - 2;
  const slots = new Array(mid).fill(null);
  const used = new Set();
  if (mid >= 2 && (mods.includes("witness") || mods.includes("rival") || r() < GEN.twist[size])) {
    const level = Math.max(1, Math.min(L - 2, Math.round((0.4 + r() * 0.3) * (L - 1))));
    slots[level - 1] = "twist";
    used.add("twist");
  }
  const forced = [];
  if (mods.includes("mate_stake") && e.mate) forced.push("mate_word");
  if (mods.includes("weather")) forced.push("obstacle");
  for (const k of forced) {
    const free = slots.map((s, j) => (s ? -1 : j)).filter((j) => j >= 0);
    if (!free.length) break;
    slots[free[Math.floor(r() * free.length)]] = k;
    used.add(k);
  }
  const eligible = Object.entries(GEN.weights).filter(([k]) => e.mate || !BLOCKS[k].mate);
  const fresh = () => {
    const p = eligible.filter(([k]) => !used.has(k));
    const k = pickWeighted(r, p.length ? p : eligible);
    used.add(k);
    return k;
  };
  for (let j = 0; j < mid; j++) if (!slots[j]) slots[j] = fresh();
  const levels = [["hook"], ...slots.map((k) => [k]), ["check"]];
  let forks = between(r, GEN.forks[size]);
  for (const i of shuffle(r, Array.from({ length: mid }, (_, j) => j + 1))) {
    if (forks <= 0) break;
    if (levels[i][0] === "twist" || levels[i - 1].length > 1 || levels[i + 1].length > 1) continue;
    let k = fresh();
    if (k === levels[i][0]) k = fresh();
    if (k === levels[i][0]) continue;
    levels[i].push(k);
    forks--;
  }
  return levels;
}

// What each ending gives, from what is left of every limit on the worst path `end`: shared by assembled and layered
// quests. `keep` is the unit of gratitude held back so a failure or a refusal always costs something. Draws from `r` in
// a fixed order, so a seed's quest does not change.
function endingEffects(r, ctx, end, keep, dark) {
  const left = (field) => Math.max(0, roomOf(field, end, ctx));
  const lossOf = (spec, base) => {
    const res = resolveOutcome(spec, base, ctx);
    const eff = res ? { ...res.eff } : {};
    delete eff.set; // a flag means nothing once the quest is over
    return eff;
  };
  const effects = { win: {}, part: {}, fail: lossOf({ l: [["giver", "standing"]] }, end), refused: lossOf({ l: [["giver", "standing"]] }, zeroLed()) };
  if (Math.round(left("gain") * 0.7) > 0) effects.win.coins = Math.round(left("gain") * 0.7);
  if (left("xp") > 0) effects.win.xp = left("xp");
  if (left("giverUp") >= 1) effects.win.giver = 1;
  else if (left("standUp") >= 1) effects.win.standing = Math.min(keep, left("standUp"));
  if (left("itemIn") >= 1 && r() < 0.5) effects.win.item = 1;
  if (Math.round(left("gain") * 0.3) > 0) effects.part.coins = Math.round(left("gain") * 0.3);
  if (Math.round(left("xp") / 2) > 0) effects.part.xp = Math.round(left("xp") / 2);
  if (Math.round(left("xp") / 4) > 0) effects.fail.xp = Math.round(left("xp") / 4);
  if (dark) {
    effects.dark = lossOf({ l: [["giver", "standing"], ["standing"], { opt: ["bond"] }] }, end);
    if (left("gain") > 0) effects.dark.coins = left("gain");
  }
  return effects;
}
// Assembles a new quest for an entry snapshot (the same shape `newRun` takes, plus optional `mate` { who, hp, hpMax },
// `giver` (a person id), `place`, `bag` (items in the bag) and `skills` { name: rank }). `opts`: `size` (else rolled
// from `source`'s weights, road or guild), `key` (else the entry's id). The same entry and key give the same quest.
// Returns { manifest, quest, brief }: the manifest the runner and the check take, the quest in plain code words in the
// entry's language, and a brief for the model (each node's block, facts and choices with their intent).
export function assembleQuest(entryIn, opts = {}) {
  const e = entryOf(entryIn);
  const key = String(opts.key ?? e.id);
  const r = rng(e.seed, "gen", key);
  const size = own(QUEST_RULES.sizes, opts.size) ? opts.size : pickSize(e.seed, `gen-${key}`, opts.source === "guild" ? "guild" : "road", SIZES);
  const caps = capsFor(size, e);
  const [lo, hi] = caps.decisions;
  let mods = pickMods(r, e);
  const twist = mods.includes("witness") ? "witness" : mods.includes("rival") ? "rival" : TWISTS[Math.floor(r() * TWISTS.length)];
  const P = between(r, GEN.pockets[size]);
  const L = between(r, [lo, hi - P]);
  const levels = planLevels(r, L, size, e, mods);
  // pockets: on a single node whose next level is single, under a block that has a risky roll
  const pocketAt = new Set(shuffle(r, levels.map((lv, i) => i).filter((i) => i >= 1 && i <= L - 2 && levels[i].length === 1 && levels[i + 1].length === 1 && GEN.pocketable.includes(levels[i][0]))).slice(0, P));
  // one unit of gratitude is kept back for the endings, so a failure or a refusal always costs something
  const keep = unitLoss("standing", caps);
  const ctx = { e, caps: { ...caps, standing: Math.max(0, caps.standing - keep) }, mods, twist, led: zeroLed(), flags: new Set() };
  const learn = (node) => {
    for (const { act } of node.choices) for (const o of Object.values(act.out || {})) for (const f of o.set || []) ctx.flags.add(f);
  };
  const replacements = shuffle(r, Object.keys(GEN.weights).filter((k) => k !== "sacrifice" && (e.mate || !BLOCKS[k].mate)));
  const rows = [];
  const pockets = {};
  let led = zeroLed();
  let minTick = 0;
  for (let i = 0; i < L - 1; i++) {
    ctx.led = led;
    const row = levels[i].map((kind, k) => {
      const id = levels[i].length > 1 ? `n${i}${"ab"[k]}` : `n${i}`;
      let node = buildNode(BLOCKS[kind], kind, id, ctx);
      for (let n = 0; !node && n < replacements.length; n++) node = buildNode(BLOCKS[replacements[n]], replacements[n], id, ctx);
      return node;
    });
    let lc = row.reduce((m, n) => maxLed(m, n.contrib), zeroLed());
    minTick += Math.min(...row.map((n) => n.tickMin));
    if (pocketAt.has(i) && row[0].choices.some((c) => c.spec.pocket)) {
      ctx.led = addLed(led, lc);
      const p = buildNode(BLOCKS.setback, "setback", `p${i}`, ctx);
      if (p) {
        pockets[i] = p;
        lc = addLed(lc, p.contrib);
      }
    }
    rows.push(row);
    led = addLed(led, lc);
    for (const node of row) learn(node);
    if (pockets[i]) learn(pockets[i]);
  }
  // the clock runs out halfway between the slowest and the quickest way; with nothing to slow you, no clock
  let clock = null;
  if (mods.includes("clock") && led.tick > minTick) clock = minTick + Math.floor((led.tick - minTick) / 2);
  if (clock == null) mods = mods.filter((m) => m !== "clock");
  const flags = new Set();
  for (const node of [...rows.flat(), ...Object.values(pockets)]) for (const { act } of node.choices) for (const o of Object.values(act.out || {})) for (const f of o.set || []) flags.add(f);
  const skill = GEN.finalSkills[Math.floor(r() * GEN.finalSkills.length)];
  const dark = r() < GEN.dark;
  ctx.led = led;
  ctx.caps = caps;
  // A separate roll keeps existing seeds' layouts and rewards stable.
  const lateRoll = rng(e.seed, "gen-late-try", key)();
  const fin = buildNode(finalBlock(flags, skill, clock, dark, lateRoll), "check", `n${L - 1}`, ctx, 1);
  // the endings, from what is left of every limit on the worst path
  const end = addLed(led, fin.contrib);
  const effects = endingEffects(r, ctx, end, keep, dark);
  // links: one level to the next; a fork takes the free choices in turn; a pocket takes a risky roll's bad results
  const lg = e.lang;
  const actions = {};
  const scenes = [];
  const brief = { scenes: [], endings: [] };
  const targetsOf = (i) => (i + 1 < L - 1 ? rows[i + 1].map((n) => n.id) : [fin.id]);
  const emit = (node, nexts, text) => {
    const choices = node.choices.map(({ act }, n) => {
      const id = `${node.id}_${act.kind}`;
      actions[id] = act;
      return { action: id, label: act.label[lg], next: nexts[n] };
    });
    scenes.push({ id: node.id, text: text[lg], choices });
    brief.scenes.push({ id: node.id, block: node.kind, family: node.family, facts: node.facts, choices: choices.map((c) => ({ action: c.action, kind: actions[c.action].kind, intent: actions[c.action].intent, mode: actions[c.action].mode, next: c.next })) });
  };
  const all = (mode, to) => Object.fromEntries(MODES[mode].map((o) => [o, to]));
  for (let i = 0; i < L - 1; i++) {
    const N = targetsOf(i);
    for (const node of rows[i]) {
      let turn = 0;
      const nexts = node.choices.map(({ spec, act }) => {
        if (act.optOut) return all(act.mode, "refused");
        const free = !act.cost?.coins && !act.needs;
        const to = N.length === 1 ? N[0] : free ? N[turn++ % 2] : N[0];
        const next = all(act.mode, to);
        if (pockets[i] && spec.pocket && act.mode === "roll") next.miss = next.nobut = pockets[i].id;
        return next;
      });
      let text = node.text;
      if (i === 0) for (const m of mods) if (MOD_TEXT[m]) text = { en: text.en + MOD_TEXT[m].en, uk: text.uk + MOD_TEXT[m].uk };
      emit(node, nexts, text);
      if (i === 0) brief.scenes[0].facts = [node.facts, ...mods.map((m) => MOD_FACTS[m])].join("; ");
    }
    if (pockets[i]) emit(pockets[i], pockets[i].choices.map(({ act }) => all(act.mode, N[0])), pockets[i].text);
  }
  const finNext = { decisive: { miss: "fail", nobut: "part", yesbut: "part", full: "win" }, late_try: { miss: "fail", nobut: "fail", yesbut: "part", full: "part" }, careful: { done: "part" }, dark: { done: "dark" } };
  emit(fin, fin.choices.map(({ act }) => finNext[act.kind]), fin.text);
  const endingIds = ["win", "part", "fail", "refused", ...(dark ? ["dark"] : [])];
  const endings = Object.fromEntries(endingIds.map((id) => [id, { effects: effects[id], cls: id, line: GEN_ENDINGS[id].line }]));
  for (const id of endingIds) brief.endings.push({ id, cls: id, facts: GEN_ENDINGS[id].facts });
  brief.outline = { size, mods, twist: levels.some((lv) => lv.includes("twist")) ? twist : null, clock, levels: rows.map((row) => row.map((n) => n.kind)).concat([["check"]]), pockets: Object.keys(pockets).map(Number) };
  const manifest = { v: QUEST_RULES.v, gen: true, frame: "gen", size, key, mods, twist: brief.outline.twist, clock, skill, decisions: caps.decisions.slice(), premise: null, actions, endings };
  const quest = { v: 1, start: "n0", scenes, endings: endingIds.map((id) => ({ id, text: GEN_ENDINGS[id].text[lg], finish: id })) };
  return { manifest, quest, brief };
}

// ---------- layered quests designed by a model ----------
// A model designs the quest as layers of choices: each layer is a short situation with up to
// three options, and each option names an approach (a skill or none), a stake from a closed list and the flags it may
// give, risk or need. A layer may stand only on the routes where the layer before set a flag (`only_if`), with an
// `otherwise` layer for the routes where it did not. The last layer is the decisive moment; its options are a risk
// (the decisive roll), a safe way out or a dark one. Code owns everything else: what an option costs and gives (from
// the size's limits, as in an assembled quest), the dice, the bonus every earned or lost flag gives the decisive roll,
// and the links. A bad option or layer is dropped or made plain; a design that cannot make a quest gives null, and the
// caller plays an assembled quest instead.
export const STAKES = ["time", "coins", "wound", "mate_wound", "giver_trust", "standing", "item_lost", "item_gained", "clue"];
export const APPROACHES = ["scouting", "survival", "hunting", "taming", "healing", "herbalism", "oratory", "intimidation", "deceit", "haggling", "leadership", "tactics", "stealth", "thievery", "evasion", "lore", "bestiary", "rites", "arcana"];
// flags an option may give (boons, and plain marks the decisive roll does not read) and risk (penalties)
export const GIVES = [...Object.keys(BOONS), "heard", "lead", "wary", "honest", "owed"];
export const RISKS = Object.keys(PENALTIES);
export const FINAL_KINDS = ["risk", "safe", "dark"];
export const LAYERED = { layersMax: 12, options: 3, sceneMax: 500, premiseMax: 300, endMax: 400, afterMax: 220, rawMax: 24576 };
const LOSS_OF_STAKE = { coins: "coins", wound: "hp", mate_wound: "mateHp", giver_trust: "giver", standing: "standing", item_lost: "item" };
const WHAT_NOW = L("What now?", "Що робити далі?");

const pick = (v, list) => (typeof v === "string" && list.includes(v.trim().toLowerCase()) ? v.trim().toLowerCase() : null);
// A model's design against the closed lists: texts cut, unknown words dropped (an unknown stake is time), options
// without a label and layers with fewer than two options left out. Null when nothing usable is left.
function cleanOptions(list, first) {
  return list.slice(0, LAYERED.options).map((o) => {
    if (!isObj(o)) return null;
    const label = cleanText(o.label, QUEST_RULES.labelMax);
    if (label == null) return null;
    return {
      label,
      approach: pick(o.approach, APPROACHES),
      stake: pick(o.stake, STAKES) || "time",
      gives: pick(o.gives, GIVES),
      risks: pick(o.risks, RISKS),
      needs: pick(o.needs, GIVES),
      ...(o.refuse === true && first ? { refuse: true } : {}),
      // a quest written in advance (`src/quests`) says itself what came of the option: read before the next scene
      ...(cleanText(o.good, LAYERED.afterMax) ? { good: cleanText(o.good, LAYERED.afterMax) } : {}),
      ...(cleanText(o.bad, LAYERED.afterMax) ? { bad: cleanText(o.bad, LAYERED.afterMax) } : {}),
    };
  }).filter(Boolean);
}
export function cleanDesign(raw) {
  let d = raw;
  if (typeof raw === "string") {
    const p = parseStrict(raw);
    d = p.ok ? p.value : null;
  }
  if (!isObj(d) || !Array.isArray(d.layers) || !isObj(d.final) || !Array.isArray(d.final.options)) return null;
  if (utf8Bytes(JSON.stringify(d)) > LAYERED.rawMax) return null;
  const layers = [];
  for (const l of d.layers.slice(0, LAYERED.layersMax)) {
    if (!isObj(l) || !Array.isArray(l.options)) continue;
    const options = cleanOptions(l.options, !layers.length);
    if (options.length < 2) continue;
    const onlyIf = pick(l.only_if, [...GIVES, ...RISKS]);
    layers.push({ scene: cleanText(l.scene, LAYERED.sceneMax) || "", options, ...(onlyIf ? { onlyIf } : {}), ...(l.otherwise === true && !onlyIf ? { otherwise: true } : {}) });
    // an `otherwise` written as a layer of its own inside the conditional one (live runs): the layer after it
    const alt = onlyIf && isObj(l.otherwise) && Array.isArray(l.otherwise.options) ? cleanOptions(l.otherwise.options, false) : [];
    if (alt.length >= 2 && layers.length < LAYERED.layersMax) layers.push({ scene: cleanText(l.otherwise.scene, LAYERED.sceneMax) || "", options: alt, otherwise: true });
  }
  const final = d.final.options.slice(0, LAYERED.options).map((o) => {
    if (!isObj(o)) return null;
    const label = cleanText(o.label, QUEST_RULES.labelMax);
    return label == null ? null : { label, kind: pick(o.kind, FINAL_KINDS) || "risk", approach: pick(o.approach, APPROACHES) };
  }).filter(Boolean);
  // the decisive moment always has a roll: without a risk the first option that is not dark becomes one
  if (!final.some((o) => o.kind === "risk")) {
    const o = final.find((x) => x.kind !== "dark");
    if (o) o.kind = "risk";
  }
  if (!layers.length || final.length < 2 || !final.some((o) => o.kind === "risk")) return null;
  const endings = {};
  if (isObj(d.endings)) for (const k of ["win", "part", "fail", "dark", "refused"]) {
    const t = cleanText(d.endings[k], LAYERED.endMax);
    if (t != null) endings[k] = t;
  }
  return {
    title: cleanText(d.title, 60) || "",
    premise: cleanText(d.premise, LAYERED.premiseMax) || "",
    layers,
    final: { scene: cleanText(d.final.scene, LAYERED.sceneMax) || "", options: final },
    endings,
  };
}
// The layers as rows: a main layer, or a conditional one with its `otherwise` beside it. A condition stands only after
// a main layer that can set its flag; otherwise the layer is a main one. A route too short for the size: conditional
// layers without an `otherwise` stand on every route, from the first, until it is long enough (the model
// invents freely, code adapts). Then rows go, the conditional ones first and from the end, until no route has more
// decisions than the size allows.
export const fewestOf = (rows) => rows.length + 1 - rows.filter((row) => row.kind === "cond" && row.layers.length === 1).length;
function planRows(layers, lo, hi) {
  const sets = (lay) => new Set(lay.options.flatMap((o) => [o.gives, o.risks, o.stake === "clue" ? "clue" : null]).filter(Boolean));
  const rows = [];
  for (const lay of layers) {
    const prev = rows[rows.length - 1];
    if (lay.onlyIf && prev && prev.kind === "main" && rows.length && sets(prev.layers[0]).has(lay.onlyIf)) rows.push({ kind: "cond", flag: lay.onlyIf, layers: [lay] });
    else if (lay.otherwise && prev && prev.kind === "cond" && prev.layers.length === 1) prev.layers.push(lay);
    else rows.push({ kind: "main", layers: [lay] });
  }
  // a condition may not start a quest or follow another one
  for (let i = 0; i < rows.length; i++) if (rows[i].kind === "cond" && (i === 0 || rows[i - 1].kind !== "main")) rows[i] = { kind: "main", layers: [rows[i].layers[0]] };
  for (let i = 0; i < rows.length && fewestOf(rows) < lo; i++) if (rows[i].kind === "cond" && rows[i].layers.length === 1) rows[i] = { kind: "main", layers: rows[i].layers };
  const most = () => rows.length + 1;
  while (most() > hi) {
    let at = -1;
    for (let i = rows.length - 1; i >= 1 && at < 0; i--) if (rows[i].kind === "cond") at = i;
    for (let i = rows.length - 1; i >= 1 && at < 0; i--) if (rows[i].kind === "main" && rows[i + 1]?.kind !== "cond") at = i;
    if (at < 0) break;
    rows.splice(at, 1);
  }
  return rows;
}
// One option as a block choice (see `C`): a skill rolls, no skill is done for sure and pays its stake; a roll pays its
// stake on a miss, sets its risk (or a plain penalty) on a miss or a no-but, and gives its flag on a yes-but or a full
// success. A roll whose stake costs nothing real (time, a clue, a find) still pays a real loss on a miss, in code's
// seeded `order` (a failure costs something, not only time); a loss with no room left under the
// size's limits is skipped, and the penalty still weighs on the decisive roll.
function optionSpec(o, n, plain, order = SOFT_LOSS) {
  const kind = `o${n}`;
  const intent = `${o.label}${o.approach ? ` (${o.approach})` : ""}`;
  if (o.refuse) return C(kind, "done", o.label, o.label, "refuse and leave", { optOut: true });
  const more = {};
  if (o.good || o.bad) more.after = { ...(o.good ? { good: o.good } : {}), ...(o.bad ? { bad: o.bad } : {}) };
  if (o.needs && !plain) more.needs = { any: [o.needs] };
  const stake = plain && o.stake === "coins" ? "time" : o.stake;
  const loss = LOSS_OF_STAKE[stake] ? [LOSS_OF_STAKE[stake]] : null;
  const gain = stake === "item_gained" ? [{ to: ["item"] }] : null;
  const good = [...new Set([o.gives, stake === "clue" ? "clue" : null].filter(Boolean))];
  if (o.approach) {
    more.skill = o.approach;
    if (stake === "time") more.minutes = 30;
    const bad = o.risks ? { set: [o.risks] } : {};
    more.out = {
      miss: loss ? { l: [loss], pen: o.risks || "shaken", ...bad } : { tick: 1, l: [{ opt: order }], set: [o.risks || "tired"] },
      nobut: { tick: 1, set: [o.risks || "shaken"] },
      yesbut: { tick: 1, ...(good.length ? { set: good } : {}) },
      full: { ...(good.length ? { set: good } : {}), ...(gain ? { g: gain } : {}) },
    };
    return C(kind, "roll", o.label, o.label, intent, more);
  }
  const done = {};
  if (stake === "time") {
    more.minutes = 40;
    done.tick = 1;
  }
  if (stake === "coins") more.coinShare = 0.05;
  else if (loss) done.l = [loss];
  if (gain) done.g = gain;
  if (good.length) done.set = good;
  if (Object.keys(done).length) more.out = { done };
  return C(kind, "done", o.label, o.label, intent, more);
}
// the real losses a soft stake's miss may take, before code's seeded order; a companion's wound only with a companion
const SOFT_LOSS = ["hp", "coins", "giver", "mateHp"];
function softOrder(r) {
  const list = SOFT_LOSS.slice();
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
/** What a quest written in advance says of an outcome before the next scene: `good` for a sure step, a yes-but or a full
 *  success, `bad` for a miss or a no-but; "" when it says nothing. */
export function afterLine(act, outcome) {
  const a = act && act.after;
  return (a && (outcome === "miss" || outcome === "nobut" ? a.bad : a.good)) || "";
}
const layerBlock = (lay, plain, orderOf = () => SOFT_LOSS) => ({ family: "story", facts: lay.scene, text: L(lay.scene, lay.scene), choices: lay.options.map((o, n) => optionSpec(o, n, plain, orderOf(n))) });

// A quest from a model's design for an entry snapshot (as `assembleQuest` takes). `opts`: `size` (trifle when not
// given), `key` (else the entry's id). The same design, entry and key give the same quest. Returns { manifest, quest,
// brief, design } with the quest checked, or { errors } when the design cannot make one.
export function layeredQuest(designIn, entryIn, opts = {}) {
  const d = cleanDesign(designIn);
  if (!d) return { errors: ["the design is not usable"] };
  const e = entryOf(entryIn);
  const key = String(opts.key ?? e.id);
  const r = rng(e.seed, "layered", key);
  const size = own(QUEST_RULES.sizes, opts.size) ? opts.size : "trifle";
  const caps = capsFor(size, e);
  const [lo, hi] = caps.decisions;
  const rows = planRows(d.layers, lo, hi);
  const fewest = fewestOf(rows);
  if (fewest < lo) return { errors: [`the design has ${fewest} decisions on its shortest route, not ${lo} to ${hi}`] };
  const keep = unitLoss("standing", caps);
  const ctx = { e, caps: { ...caps, standing: Math.max(0, caps.standing - keep) }, mods: [], twist: null, led: zeroLed(), flags: new Set() };
  const learn = (node) => {
    for (const { act } of node.choices) for (const o of Object.values(act.out || {})) for (const f of o.set || []) ctx.flags.add(f);
  };
  let led = zeroLed();
  const built = [];
  for (let i = 0; i < rows.length; i++) {
    ctx.led = led;
    const nodes = rows[i].layers.map((lay, k) => {
      const id = rows[i].layers.length > 1 ? `n${i}${"ab"[k]}` : `n${i}`;
      const orderOf = (n) => softOrder(rng(e.seed, "layered-loss", key, id, n));
      return buildNode(layerBlock(lay, false, orderOf), "layer", id, ctx) || buildNode(layerBlock(lay, true, orderOf), "layer", id, ctx);
    });
    if (nodes.some((n) => !n)) return { errors: [`layer ${i + 1} has no two choices that fit`] };
    // a conditional layer alone is skipped on some routes: the ledger keeps the worse of the two
    led = addLed(led, nodes.reduce((m, n) => maxLed(m, n.contrib), zeroLed()));
    nodes.forEach(learn);
    built.push(nodes);
  }
  // the decisive moment reads every flag the quest can set
  const bonus = {};
  for (const f of ctx.flags) {
    if (own(BOONS, f)) bonus[f] = BOONS[f];
    if (own(PENALTIES, f)) bonus[f] = PENALTIES[f];
  }
  const finChoices = d.final.options.map((o, n) => o.kind === "risk"
    ? C(`risk${n}`, "roll", o.label, o.label, `${o.label} (the decisive roll)`, { skill: o.approach || "tactics", bonus, out: { miss: { l: [{ opt: ["hp", "mateHp", "coins"] }] } } })
    : o.kind === "safe"
      ? C(`safe${n}`, "done", o.label, o.label, `${o.label} (settle for a partial result)`, { minutes: 60, out: { done: { tick: 1 } } })
      : C(`dark${n}`, "done", o.label, o.label, `${o.label} (take the gain at others' cost)`));
  ctx.led = led;
  ctx.caps = caps;
  const fin = buildNode({ family: "story", facts: d.final.scene, text: L(d.final.scene, d.final.scene), choices: finChoices }, "check", `n${rows.length}`, ctx, 1);
  if (!fin) return { errors: ["the decisive moment has no two choices that fit"] };
  const dark = fin.choices.some(({ act }) => act.kind.startsWith("dark"));
  const refused = built[0][0].choices.some(({ act }) => act.optOut);
  const effects = endingEffects(r, ctx, addLed(led, fin.contrib), keep, dark);
  // links: a main layer to the next; into a conditional layer the outcomes that set its flag, the rest to its
  // `otherwise` or past it; a refusal to the refused ending; the decisive moment to the endings
  const lg = e.lang;
  const actions = {};
  const scenes = [];
  const brief = { premise: d.premise, title: d.title, scenes: [], endings: [] };
  const firstOf = (i) => (i < built.length ? built[i][0].id : fin.id);
  const emit = (node, nextOf, scene) => {
    const choices = node.choices.map(({ act }) => {
      const id = `${node.id}_${act.kind}`;
      actions[id] = act;
      return { action: id, label: act.label[lg], next: act.optOut ? Object.fromEntries(MODES[act.mode].map((o) => [o, "refused"])) : nextOf(act) };
    });
    scenes.push({ id: node.id, text: cleanText(scene, QUEST_RULES.textMax) || WHAT_NOW[lg], choices });
    brief.scenes.push({ id: node.id, scene, choices: choices.map((c) => ({ action: c.action, label: c.label, intent: actions[c.action].intent, mode: actions[c.action].mode })) });
  };
  for (let i = 0; i < built.length; i++) {
    const next = built[i + 1];
    const cond = rows[i + 1]?.kind === "cond" ? rows[i + 1] : null;
    for (let k = 0; k < built[i].length; k++) {
      const lay = rows[i].layers[k];
      emit(built[i][k], (act) => Object.fromEntries(MODES[act.mode].map((o) => {
        if (rows[i].kind === "cond") return [o, firstOf(i + 1)];
        if (!cond) return [o, firstOf(i + 1)];
        const sets = (act.out?.[o]?.set || []).includes(cond.flag);
        return [o, sets ? next[0].id : next[1] ? next[1].id : firstOf(i + 2)];
      })), lay.scene);
    }
  }
  const finNext = (act) => (act.mode === "roll" ? { miss: "fail", nobut: "part", yesbut: "part", full: "win" } : act.kind.startsWith("safe") ? { done: "part" } : { done: "dark" });
  emit(fin, finNext, d.final.scene);
  const endingIds = ["win", "part", "fail", ...(refused ? ["refused"] : []), ...(dark ? ["dark"] : [])];
  const endings = Object.fromEntries(endingIds.map((id) => [id, { effects: effects[id], cls: id, line: GEN_ENDINGS[id].line }]));
  for (const id of endingIds) brief.endings.push({ id, facts: GEN_ENDINGS[id].facts, text: d.endings[id] || "" });
  const manifest = { v: QUEST_RULES.v, gen: true, frame: "layered", size, key, mods: [], twist: null, clock: null, skill: null, decisions: caps.decisions.slice(), premise: null, actions, endings };
  const quest = { v: 1, start: "n0", scenes, endings: endingIds.map((id) => ({ id, text: d.endings[id] || GEN_ENDINGS[id].text[lg], finish: id })) };
  const checked = checkQuest(quest, manifest, e);
  if (!checked.ok) return { errors: checked.errors };
  return { manifest, quest: checked.quest, brief, design: d };
}
