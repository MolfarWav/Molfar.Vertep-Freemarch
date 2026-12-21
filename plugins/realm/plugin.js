// Freemarch, the realm plugin: the rules of a reign. Code only: no prose, no model call.
// Everything here is a pure function of the state and a seed, so a turn can be replayed and tested.
// Sandbox rules (the engine's QuickJS worker): no imports, no Unicode property escapes.
//
// Borrowed shapes (copied ideas, since plugins cannot import each other):
// - fronts and clocks, the d6 clock step: Roleplay `plugins/world/plugin.js` (`tickClocks`, `clockStep`);
// - 2d6 plus a modifier read as four bands: Roleplay `plugins/world/plugin.js` (`rollFate`, `diceOutcome`);
// - "the model proposes, code clamps": `cleanRealm` below is the only door for anything a model wrote.

export const DOMAINS = ["force", "wealth", "sway", "intrigue", "lore"];
export const RES = ["wealth", "supply", "force", "sway"];
export const BANDS = ["miss", "nobut", "yesbut", "full"];
export const DECK_KINDS = ["offer", "claim", "quarrel", "petition", "secret", "recruit", "favor"];
export const DEEDS_PER_TURN = 2;

// Every number that shapes balance sits here, so the simulator can be re-run after a change.
export const RULES = {
  resCap: 400,
  upkeepWealth: 8, // one wealth per this much force, each turn
  upkeepSupply: 7,
  holdingWealth: 3, // what one holding gives each turn
  holdingSupply: 4,
  stipend: 3, // wealth per seated office holder and rank, each turn
  swayFade: 1, // sway lost each turn, plus this much per rank: a name must be fed
  hardenEvery: 9, // every so many turns each hostile front and threat grows stronger
  // one deck cycle: chances to claim land and to hire are rarer than the rest
  deck: ["offer", "offer", "claim", "quarrel", "quarrel", "petition", "petition", "secret", "secret", "recruit", "favor", "favor"],
  forceRoom: [30, 20, 15], // the force a realm can keep: base, per holding, per rank
  coreHoldings: 4, // holdings past this many give and garrison much less
  maxHoldings: 12,
  claimPrice: [40, 15], // buying a holding: base, per holding already held
  runwayTurns: 4, // "the chest empties in N turns" raises the pay matter
  woundTurns: 4,
  woundsFatal: 3,
  mattersBase: 3,
  routAt: 8, // a force at or below this is no force: the reign ends in defeat
  strike: [0.15, 0.08], // share of the force a hostile front's success costs: base, per power
  coupAt: -5, // an office holder at or below this loyalty may try a coup
  markAt: 3, // a deed of one kind repeated this often becomes a name
  skillEvery: 3, // successes in person per +1 skill
  skillMax: 5,
  ladder: [
    { sway: 0, holdings: 1, backing: 0 },
    { sway: 40, holdings: 2, backing: 0 },
    { sway: 90, holdings: 4, backing: 1 },
    { sway: 150, holdings: 6, backing: 2 },
    { sway: 220, holdings: 9, backing: 2 },
  ],
  officeRank: { force: 1, wealth: 0, sway: 2, intrigue: 2, lore: 3 },
};

const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(num(n))));
const text = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);

// ---------- seeded dice ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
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
const d6 = (r) => 1 + Math.floor(r() * 6);
const pick = (r, list) => list[Math.floor(r() * list.length)];
export function bandOf(total) {
  return total <= 5 ? "miss" : total <= 7 ? "nobut" : total <= 10 ? "yesbut" : "full";
}
// Chance of each band for a modifier; the client shows it and the simulator's bots use it.
export function bandOdds(mod) {
  const odds = { miss: 0, nobut: 0, yesbut: 0, full: 0 };
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) odds[bandOf(a + b + mod)] += 1 / 36;
  return odds;
}

// ---------- the state, and the only door for model-written worlds ----------
function cleanSkills(raw, each, total) {
  const out = {};
  let left = total;
  for (const d of DOMAINS) {
    const v = Math.min(clamp(raw && raw[d], 0, each), left);
    out[d] = v;
    left -= v;
  }
  return out;
}
export function cleanRealm(spec, seed) {
  const s = spec && typeof spec === "object" ? spec : {};
  const res = {};
  const start = { wealth: [30, 90, 60], supply: [30, 80, 50], force: [20, 60, 40], sway: [10, 30, 20] };
  for (const k of RES) {
    const r = (s.res && s.res[k]) || {};
    const [lo, hi, def] = start[k];
    res[k] = { name: text(r.name, 40) || k, val: clamp(r.val == null ? def : r.val, lo, hi) };
  }
  const ruler = s.ruler || {};
  const people = (Array.isArray(s.people) ? s.people : []).slice(0, 8).map((p, i) => ({
    id: `p${i + 1}`,
    name: text(p && p.name, 60) || `Person ${i + 1}`,
    skill: cleanSkills(p && p.skill, 4, 6),
    loyalty: clamp(p && p.loyalty, -3, 6),
    drive: clamp(p && p.drive == null ? 1 : p && p.drive, 1, 3),
    circle: !!(p && p.circle),
    role: text(p && p.role, 40),
    note: text(p && p.note, 240),
  }));
  const offices = DOMAINS.map((d, i) => {
    const o = (Array.isArray(s.offices) ? s.offices : []).find((x) => x && x.domain === d) || {};
    const holder = people.find((p) => p.id === o.holder) ? o.holder : null;
    return { id: `o${i + 1}`, domain: d, name: text(o.name, 40) || d, holder };
  });
  const fronts = (Array.isArray(s.fronts) ? s.fronts : []).slice(0, 6).map((f, i) => {
    const threat = !!(f && f.threat);
    return {
      id: `f${i + 1}`,
      name: text(f && f.name, 60) || `Front ${i + 1}`,
      goal: text(f && f.goal, 160),
      wants: text(f && f.wants, 160),
      size: clamp(f && f.size == null ? 6 : f && f.size, 4, 8),
      clock: clamp(f && f.clock, 0, 2),
      power: clamp(f && f.power == null ? 1 : f && f.power, 1, 3),
      stance: threat ? null : clamp(f && f.stance, -6, 6),
    };
  });
  const holdings = (Array.isArray(s.holdings) ? s.holdings : [{}]).slice(0, 2).map((h, i) => ({
    id: `h${i + 1}`,
    name: text(h && h.name, 60) || `Holding ${i + 1}`,
  }));
  if (!holdings.length) holdings.push({ id: "h1", name: "Holding 1" });
  return {
    v: 1,
    seed: text(seed, 80) || "seed",
    world: { name: text(s.world, 80) || "Unnamed land", premise: text(s.premise, 900), kind: text(s.kind, 60), period: text(s.period, 20) || "week", lang: text(s.lang, 30) },
    seeds: (Array.isArray(s.seeds) ? s.seeds : []).slice(0, 14).filter((x) => x && DECK_KINDS.includes(x.kind)).map((x) => ({ kind: x.kind, text: text(x.text, 240) })),
    phase: "dawn",
    turn: 0,
    reign: 1,
    rank: 0,
    titles: RULES.ladder.map((_, i) => text(s.titles && s.titles[i], 40) || `Rank ${i + 1}`),
    res,
    ruler: {
      name: text(ruler.name, 60) || "Ruler",
      skills: cleanSkills(ruler.skills, 3, 8),
      origin: text(ruler.origin, 240),
      nemesis: text(ruler.nemesis, 240),
      secret: text(ruler.secret, 240),
      wounds: [],
      marks: [],
      tally: {},
      deeds: {},
    },
    people,
    offices,
    fronts,
    holdings,
    deck: [],
    incomes: [],
    promises: [],
    matters: [],
    nextId: 100,
    frontAsked: 0,
    fallen: null,
    log: [],
  };
}
// A plain starting world for tests and the simulator; the build plugin will write real ones.
export function sampleSpec(seed) {
  const r = rng(seed, "spec");
  const sk = (main, n) => ({ [main]: n, [pick(r, DOMAINS.filter((d) => d !== main))]: 1 });
  const people = [
    { name: "Banner", skill: sk("force", 3), loyalty: 1 + Math.floor(r() * 4), drive: 3, circle: true },
    { name: "Purse", skill: sk("wealth", 2), loyalty: 2 + Math.floor(r() * 3), drive: 1, circle: true },
    { name: "Voice", skill: sk("sway", 2), loyalty: 2 + Math.floor(r() * 3), drive: 2, circle: true },
    { name: "Shadow", skill: sk("intrigue", 3), loyalty: 3 + Math.floor(r() * 3), drive: 2, circle: true },
  ];
  const skills = { force: 1, wealth: 1, sway: 2, intrigue: 1, lore: 0 };
  skills[pick(r, DOMAINS)] += 1;
  return {
    ruler: { name: "Ruler", skills },
    people,
    offices: DOMAINS.slice(0, 4).map((d, i) => ({ domain: d, holder: `p${i + 1}` })),
    fronts: [
      { name: "Free city", stance: 2, size: 6, power: 1 },
      { name: "Old house", stance: -3, size: 6, power: 2 },
      { name: "Order", stance: 0, size: 5, power: 1 },
      { name: "Raiders", threat: true, size: 6, power: 2 },
    ],
    holdings: [{ name: "Winter camp" }],
  };
}
export const newGame = (seed, spec) => cleanRealm(spec || sampleSpec(seed), seed);

// ---------- small readers ----------
const scale = (st) => 1 + st.rank * 0.5;
const amt = (st, n) => Math.round(n * scale(st));
const hasMark = (st, m) => st.ruler.marks.includes(m);
const person = (st, id) => st.people.find((p) => p.id === id);
const front = (st, id) => st.fronts.find((f) => f.id === id);
export function officeFor(st, domain) {
  const o = st.offices.find((x) => x.domain === domain);
  if (!o || RULES.officeRank[domain] > st.rank || !o.holder) return null;
  return person(st, o.holder) ? o : null;
}
function markMod(st, domain, mode) {
  let m = 0;
  if (domain === "force" && hasMark(st, "harsh")) m += 1;
  if (domain === "sway" && hasMark(st, "cruel")) m -= 1;
  if (domain === "sway" && hasMark(st, "oathkeeper")) m += 1;
  if (domain === "sway" && hasMark(st, "oathbreaker")) m -= 2;
  if (mode === "deed" && hasMark(st, "bold")) m += 1;
  return m;
}
// The modifier of a check: an office holder's skill, or the ruler's own in a deed or a scene.
export function modFor(st, domain, mode) {
  if (mode === "office") {
    const o = officeFor(st, domain);
    if (!o) return -1 + markMod(st, domain, mode);
    const p = person(st, o.holder);
    return p.skill[domain] - (p.loyalty <= -3 ? 1 : 0) + markMod(st, domain, mode);
  }
  const hurt = mode === "deed" ? st.ruler.wounds.length : 0;
  const aided = st.people.some((p) => p.circle && p.loyalty >= 1 && p.skill[domain] >= 2) ? 1 : 0;
  return st.ruler.skills[domain] - hurt + aided + markMod(st, domain, mode);
}
export function upkeep(st) {
  const f = st.res.force.val;
  const seated = st.offices.filter((o) => officeFor(st, o.domain)).length;
  return { wealth: Math.ceil(f / RULES.upkeepWealth) + seated * st.rank * RULES.stipend, supply: Math.ceil(f / RULES.upkeepSupply) };
}
export function yields(st) {
  const n = st.holdings.length;
  const core = Math.min(n, RULES.coreHoldings);
  return { wealth: core * RULES.holdingWealth + (n - core), supply: core * RULES.holdingSupply + (n - core) * 2 };
}
export function forceRoom(st) {
  const [base, perHolding, perRank] = RULES.forceRoom;
  const n = st.holdings.length;
  const core = Math.min(n, RULES.coreHoldings);
  return base + perHolding * core + 8 * (n - core) + perRank * st.rank;
}
export function backing(st) {
  return st.fronts.filter((f) => f.stance != null && f.stance >= 5).length;
}
export function nextRank(st) {
  const need = RULES.ladder[st.rank + 1];
  if (!need) return null;
  return {
    need,
    have: { sway: st.res.sway.val, holdings: st.holdings.length, backing: backing(st) },
    ready: st.res.sway.val >= need.sway && st.holdings.length >= need.holdings && backing(st) >= need.backing,
  };
}

// ---------- effects: the closed list a matter's options are made of ----------
function addRes(st, k, d) {
  let top = RULES.resCap;
  if (k === "force" && d > 0) top = Math.max(st.res.force.val, forceRoom(st));
  st.res[k].val = clamp(st.res[k].val + d, 0, top);
}
function addLoyalty(st, p, d) {
  if (!p) return;
  let x = d;
  if (d > 0 && hasMark(st, "generous")) x += 1;
  if (d < 0 && hasMark(st, "harsh")) x -= 1;
  p.loyalty = clamp(p.loyalty + x, -10, 10);
}
function tally(st, name) {
  st.ruler.tally[name] = (st.ruler.tally[name] || 0) + 1;
}
export function applyEffects(st, effects, amp) {
  for (const e of effects || []) {
    const [kind, a, b, c] = e;
    if (kind === "res") addRes(st, a, b > 0 && amp ? Math.round(b * amp) : b);
    else if (kind === "loy") {
      if (a === "all") for (const p of st.people) addLoyalty(st, p, b);
      else addLoyalty(st, person(st, a), b);
    } else if (kind === "stance") {
      const f = front(st, a);
      if (f && f.stance != null) f.stance = clamp(f.stance + b, -10, 10);
    } else if (kind === "clock") {
      const f = front(st, a);
      if (f) f.clock = clamp(f.clock + b, 0, f.size);
    } else if (kind === "income") st.incomes.push({ res: a, d: b, turns: c });
    else if (kind === "promise") st.promises.push({ amount: a, due: st.turn + b });
    else if (kind === "tally") tally(st, a);
    else if (kind === "holding") st.holdings.push({ id: `h${st.nextId++}`, name: `Holding ${st.holdings.length + 1}` });
    else if (kind === "unseat") {
      for (const o of st.offices) if (o.holder === a) o.holder = null;
      st.people = st.people.filter((p) => p.id !== a);
    } else if (kind === "person") {
      const r = rng(st.seed, st.turn, "recruit", st.nextId);
      const main = pick(r, DOMAINS);
      const p = { id: `p${st.nextId++}`, name: `Newcomer ${st.nextId}`, skill: cleanSkills({ [main]: 2 + Math.floor(r() * 2) }, 4, 6), loyalty: 2, drive: 1 + Math.floor(r() * 3), circle: false };
      st.people.push(p);
      const free = st.offices.find((o) => !o.holder && RULES.officeRank[o.domain] <= st.rank && p.skill[o.domain] > 0) || st.offices.find((o) => !o.holder && RULES.officeRank[o.domain] <= st.rank);
      if (free) free.holder = p.id;
    } else if (kind === "wound") for (let i = 0; i < a; i++) st.ruler.wounds.push({ turns: RULES.woundTurns + (hasMark(st, "bold") ? 1 : 0) });
  }
}

// ---------- matters: what a turn puts before the ruler ----------
// An option: { id, cost, check: domain or null, modes: which of office / scene / deed may carry it,
// win, part (added on "yes, but"), lose (on a miss) }. A deed is a check done in person: bigger gains, a wound on a miss.
function opt(id, o) {
  return { id, cost: o.cost || {}, check: o.check || null, hard: o.hard || 0, modes: o.modes || ["office"], win: o.win || [], part: o.part || [], lose: o.lose || [] };
}
function buildMatter(st, kind, r) {
  const A = (n) => amt(st, n);
  const talk = st.fronts.filter((f) => f.stance != null);
  const m = { kind, target: null, target2: null, source: DECK_KINDS.includes(kind) ? "deck" : "state", options: [], fallback: [] };
  if (kind === "pay") {
    const robbed = talk.slice().sort((a, b) => a.stance - b.stance)[0];
    m.options = [
      opt("cut", { win: [["loy", "all", -2], ["tally", "harsh"], ["res", "wealth", A(12)]] }),
      opt("promise", { check: "sway", modes: ["office", "scene"], win: [["promise", A(25), 4], ["res", "wealth", A(10)]], lose: [["loy", "all", -1]] }),
      opt("levy", { win: [["res", "wealth", A(28)], ["res", "sway", -8], ["loy", "all", -1], ["tally", "cruel"]] }),
      opt("raid", { check: "force", modes: ["office", "deed"], win: [["res", "wealth", A(25)], ["res", "supply", A(10)], ...(robbed ? [["stance", robbed.id, -1]] : [])], part: [["res", "sway", -3]], lose: [["res", "force", -A(5)]] }),
    ];
    m.fallback = [["loy", "all", -2]];
  } else if (kind === "hunger") {
    m.options = [
      opt("buy", { cost: { wealth: A(15) }, win: [["res", "supply", A(30)]] }),
      opt("ration", { win: [["res", "supply", A(15)], ["loy", "all", -1]] }),
      opt("forage", { check: "force", modes: ["office", "deed"], win: [["res", "supply", A(25)]], lose: [["res", "force", -A(3)]] }),
    ];
    m.fallback = [["res", "force", -Math.ceil(st.res.force.val * 0.1)]];
  } else if (kind === "disloyal") {
    const p = st.people.filter((x) => x.loyalty <= -2).sort((a, b) => a.loyalty - b.loyalty)[0];
    m.target = p.id;
    m.options = [
      opt("watch", { check: "intrigue", win: [["loy", p.id, 2]], lose: [["loy", p.id, -2]] }),
      opt("gift", { cost: { wealth: A(15) }, win: [["loy", p.id, 3], ["tally", "generous"]] }),
      opt("dismiss", { win: [["unseat", p.id], ["res", "force", -Math.ceil(st.res.force.val * 0.08)], ["tally", "harsh"]] }),
      opt("talk", { check: "sway", modes: ["scene"], win: [["loy", p.id, 4]], part: [["promise", A(10), 4]], lose: [["loy", p.id, -2]] }),
    ];
    m.fallback = [["loy", p.id, -2]];
  } else if (kind === "front") {
    const f = st.fronts.filter((x) => (x.stance == null || x.stance <= -3) && x.clock >= x.size - 2).sort((a, b) => b.clock / b.size - a.clock / a.size)[0];
    m.target = f.id;
    m.options = [
      opt("strike", { check: "force", modes: ["office", "deed"], win: [["clock", f.id, -2]], part: [["res", "force", -A(4)]], lose: [["res", "force", -A(8)], ["clock", f.id, 1]] }),
      opt("tribute", { cost: { wealth: A(20) * f.power }, win: [["clock", f.id, -1]] }),
    ];
    if (f.stance != null) m.options.unshift(opt("envoy", { check: "sway", modes: ["office", "scene"], win: [["clock", f.id, -1], ["stance", f.id, 1]], lose: [["stance", f.id, -1]] }));
    m.fallback = [["clock", f.id, 1]];
  } else if (kind === "offer") {
    const f = pick(r, talk);
    const rival = talk.filter((x) => x.id !== f.id).sort((a, b) => a.stance - b.stance)[0];
    m.target = f.id;
    const sour = rival ? [["stance", rival.id, -1]] : [];
    m.options = [
      opt("accept", { win: [["income", "wealth", A(6), 3], ["stance", f.id, 1], ...sour] }),
      opt("bargain", { check: "sway", modes: ["office", "scene"], win: [["income", "wealth", A(10), 3], ["stance", f.id, 2]], part: sour, lose: [["stance", f.id, -1]] }),
      opt("refuse", { win: [["stance", f.id, -1]] }),
    ];
    m.fallback = [["stance", f.id, -1]];
  } else if (kind === "claim") {
    const f = talk.length ? pick(r, talk) : null;
    m.options = [
      opt("seize", { cost: { force: A(3) }, hard: Math.floor(st.holdings.length / 3), check: "force", modes: ["office", "deed"], win: [["holding"], ["res", "sway", 6]], part: f ? [["stance", f.id, -2]] : [], lose: [["res", "force", -A(8)], ["res", "sway", -3]] }),
      opt("buy", { cost: { wealth: RULES.claimPrice[0] + RULES.claimPrice[1] * st.holdings.length }, win: [["holding"], ["res", "sway", 3]] }),
      opt("pass", {}),
    ];
  } else if (kind === "quarrel") {
    const a = pick(r, st.people);
    const b = pick(r, st.people.filter((x) => x.id !== a.id));
    m.target = a.id;
    m.target2 = b.id;
    m.options = [
      opt("side-a", { win: [["loy", a.id, 2], ["loy", b.id, -2]] }),
      opt("side-b", { win: [["loy", b.id, 2], ["loy", a.id, -2]] }),
      opt("mediate", { check: "sway", modes: ["office", "scene"], win: [["loy", a.id, 1], ["loy", b.id, 1], ["res", "sway", 2]], lose: [["loy", a.id, -1], ["loy", b.id, -1]] }),
    ];
    m.fallback = [["loy", a.id, -1], ["loy", b.id, -1]];
  } else if (kind === "petition") {
    m.options = [
      opt("grant", { cost: { wealth: A(12) }, win: [["res", "sway", 6], ["tally", "generous"]] }),
      opt("refuse", { win: [["res", "sway", -3], ["tally", "harsh"]] }),
      opt("judge", { check: "lore", modes: ["office", "scene"], win: [["res", "sway", 8]], lose: [["res", "sway", -4]] }),
    ];
    m.fallback = [["res", "sway", -2]];
  } else if (kind === "secret") {
    m.options = [
      opt("suppress", { check: "intrigue", win: [["res", "sway", 2]], lose: [["res", "sway", -8]] }),
      opt("silence", { cost: { wealth: A(20) }, win: [] }),
      opt("own", { check: "sway", modes: ["scene"], win: [["res", "sway", 5]], lose: [["res", "sway", -10]] }),
    ];
    m.fallback = [["res", "sway", -6]];
  } else if (kind === "recruit") {
    m.options = [
      opt("hire", { cost: { wealth: A(10) }, win: [["person"]] }),
      opt("muster", { cost: { wealth: A(10) }, win: [["res", "force", A(10)]] }),
      opt("decline", {}),
    ];
  } else if (kind === "favor") {
    const f = talk.slice().sort((a, b) => b.stance - a.stance).find((x) => x.stance < 5) || pick(r, talk);
    m.target = f.id;
    m.options = [
      opt("gift", { cost: { wealth: A(15) }, win: [["stance", f.id, 2], ["tally", "generous"]] }),
      opt("envoy", { check: "sway", modes: ["office", "scene"], win: [["stance", f.id, 3]], lose: [["stance", f.id, -1]] }),
      opt("pass", {}),
    ];
  }
  return m;
}
const usable = (st, kind) =>
  (kind !== "claim" || st.holdings.length < RULES.maxHoldings) &&
  (kind !== "quarrel" || st.people.length >= 2) &&
  (!["offer", "favor"].includes(kind) || st.fronts.some((f) => f.stance != null));
export function canPay(st, o) {
  return Object.keys(o.cost).every((k) => st.res[k].val >= o.cost[k]);
}

// ---------- a turn: dawn, orders, dusk ----------
export function dawn(st) {
  if (st.fallen) return { matters: [], facts: [] };
  st.turn += 1;
  st.deedsUsed = 0;
  st.early = [];
  const facts = [];
  const r = rng(st.seed, st.reign, st.turn, "dawn");
  // income that was agreed earlier, then what the holdings give, then what the force eats
  for (const i of st.incomes) {
    addRes(st, i.res, i.d);
    i.turns -= 1;
  }
  st.incomes = st.incomes.filter((i) => i.turns > 0);
  const y = yields(st);
  addRes(st, "wealth", y.wealth);
  addRes(st, "supply", y.supply);
  const u = upkeep(st);
  if (st.res.wealth.val < u.wealth) {
    st.res.wealth.val = 0;
    applyEffects(st, [["loy", "all", -1], ["res", "force", -Math.ceil(st.res.force.val * 0.05)]]);
    facts.push({ kind: "unpaid" });
  } else addRes(st, "wealth", -u.wealth);
  if (st.res.supply.val < u.supply) {
    st.res.supply.val = 0;
    applyEffects(st, [["loy", "all", -1], ["res", "force", -Math.ceil(st.res.force.val * 0.1)]]);
    facts.push({ kind: "hungry" });
  } else addRes(st, "supply", -u.supply);
  if (!facts.length && st.res.force.val < forceRoom(st)) addRes(st, "force", Math.min(st.holdings.length + 1, forceRoom(st) - st.res.force.val));
  if (st.res.force.val > forceRoom(st)) addRes(st, "force", -Math.ceil((st.res.force.val - forceRoom(st)) / 2));
  addRes(st, "sway", -RULES.swayFade * (1 + st.rank));
  if (st.turn % RULES.hardenEvery === 0) for (const f of st.fronts) if (f.stance == null || f.stance <= -3) f.power = Math.min(4, f.power + 1);
  // promises that fall due
  for (const p of st.promises.filter((x) => x.due <= st.turn)) {
    if (st.res.wealth.val >= p.amount) {
      addRes(st, "wealth", -p.amount);
      tally(st, "oathkeeper");
      facts.push({ kind: "promise-kept" });
    } else {
      applyEffects(st, [["loy", "all", -3], ["res", "sway", -5]]);
      tally(st, "oathbreaker");
      facts.push({ kind: "promise-broken" });
    }
  }
  st.promises = st.promises.filter((x) => x.due > st.turn);
  for (const w of st.ruler.wounds) w.turns -= 1;
  st.ruler.wounds = st.ruler.wounds.filter((w) => w.turns > 0);
  // ambition: someone who wants more and has no seat cools; a driven office holder cools slowly
  for (const p of st.people) {
    const seated = st.offices.some((o) => o.holder === p.id);
    if (!seated && p.drive >= 2 && st.turn % 4 === 0) addLoyalty(st, p, -1);
    if (seated && p.drive === 3 && st.turn % 4 === 0) addLoyalty(st, p, -1);
    if (seated && p.drive === 2 && st.turn % 8 === 0) addLoyalty(st, p, -1);
  }
  // fronts move by themselves: 1-2 nothing, 3-4 one segment, 5-6 one segment and stirred
  for (const f of st.fronts) {
    const d = d6(r);
    const before = f.clock;
    if (d >= 3) f.clock = Math.min(f.size, f.clock + 1);
    if (f.stance != null && f.stance <= -6 && d6(r) >= 5) f.clock = Math.min(f.size, f.clock + 1);
    if (f.power >= 3 && d6(r) >= 5) f.clock = Math.min(f.size, f.clock + 1);
    // the higher the ruler stands, the faster enemies move
    if ((f.stance == null || f.stance <= -3) && st.rank > 0 && d6(r) >= 7 - st.rank) f.clock = Math.min(f.size, f.clock + 1);
    if (d >= 5 && f.clock > before) facts.push({ kind: "stirred", front: f.id });
  }
  // matters: what the state itself raises comes first, the deck fills the rest
  const kinds = [];
  if (st.frontAsked !== st.turn - 1 && st.fronts.some((f) => (f.stance == null || f.stance <= -3) && f.clock >= f.size - 2)) {
    kinds.push("front");
    st.frontAsked = st.turn;
  }
  if (st.people.some((p) => p.loyalty <= -2)) kinds.push("disloyal");
  if (st.res.wealth.val < Math.max(0, u.wealth - y.wealth) * RULES.runwayTurns || st.res.wealth.val < u.wealth) kinds.push("pay");
  if (st.res.supply.val < Math.max(0, u.supply - y.supply) * RULES.runwayTurns || st.res.supply.val < u.supply) kinds.push("hunger");
  const want = RULES.mattersBase + (st.rank >= 2 ? 1 : 0);
  let guard = 0;
  while (kinds.length < want && guard++ < 20) {
    if (!st.deck.length) {
      st.deck = RULES.deck.slice();
      for (let i = st.deck.length - 1; i > 0; i--) {
        const j = Math.floor(r() * (i + 1));
        [st.deck[i], st.deck[j]] = [st.deck[j], st.deck[i]];
      }
    }
    const k = st.deck.shift();
    if (usable(st, k) && !kinds.includes(k)) kinds.push(k);
  }
  st.matters = kinds.slice(0, want + 1).map((k, i) => ({ id: `m${st.turn}-${i + 1}`, ...buildMatter(st, k, rng(st.seed, st.reign, st.turn, "matter", i)) }));
  return { matters: st.matters, facts };
}

// An order: { opt: <optionId>, mode: "office" | "scene" | "deed", domain? }. In a scene the player picks the
// approach, so `domain` may name another skill than the option's own; an approach the matter was not made
// for is one harder. A matter without an order is decided by the court: its fallback.
function resolveMatter(st, m, ord) {
  const o = ord && m.options.find((x) => x.id === ord.opt);
  if (!o || !canPay(st, o)) {
    applyEffects(st, m.fallback);
    return { matter: m.id, kind: m.kind, opt: null, band: null, court: true, refused: o ? "cannot-pay" : null, applied: m.fallback };
  }
  for (const k of Object.keys(o.cost)) addRes(st, k, -o.cost[k]);
  const paid = Object.keys(o.cost).map((k) => ["res", k, -o.cost[k]]);
  if (!o.check) {
    applyEffects(st, o.win);
    return { matter: m.id, kind: m.kind, opt: o.id, band: null, applied: paid.concat(o.win) };
  }
  let mode = o.modes.includes(ord.mode) ? ord.mode : o.modes[0];
  if (mode === "deed" && (st.deedsUsed || 0) >= DEEDS_PER_TURN) mode = o.modes.find((x) => x !== "deed") || "office";
  if (mode === "deed") st.deedsUsed = (st.deedsUsed || 0) + 1;
  const check = mode === "scene" && DOMAINS.includes(ord.domain) ? ord.domain : o.check;
  const r = rng(st.seed, st.reign, st.turn, "roll", m.id);
  const dice = [d6(r), d6(r)];
  const mod = modFor(st, check, mode) - o.hard - (check !== o.check ? 1 : 0);
  const total = dice[0] + dice[1] + mod;
  const band = bandOf(total);
  let applied = paid;
  if (band === "full" || band === "yesbut") {
    applyEffects(st, o.win, mode === "deed" ? 1.5 : 1);
    applied = applied.concat(o.win);
    if (band === "yesbut") {
      applyEffects(st, o.part);
      applied = applied.concat(o.part);
    }
    if (mode !== "office") {
      const n = (st.ruler.deeds[check] = (st.ruler.deeds[check] || 0) + 1);
      if (n % RULES.skillEvery === 0 && st.ruler.skills[check] < RULES.skillMax) st.ruler.skills[check] += 1;
    }
    if (mode === "deed") tally(st, "bold");
  } else if (band === "miss") {
    applyEffects(st, o.lose);
    applied = applied.concat(o.lose);
  }
  let wounds = 0;
  if (mode === "deed" && (band === "miss" || dice[0] + dice[1] === 2)) {
    wounds = dice[0] + dice[1] === 2 ? 2 : 1;
    applyEffects(st, [["wound", wounds]]);
    if (st.ruler.wounds.length >= RULES.woundsFatal) st.fallen = { how: "killed", turn: st.turn, reign: st.reign };
  }
  return { matter: m.id, kind: m.kind, opt: o.id, mode, check, dice, mod, total, band, wounds, applied };
}
// One matter settled now, before the turn ends: what a scene or a deed in person needs, since its roll is
// shown while it is played. The result waits in `st.early` and joins the turn's results at dusk.
export function actOne(st, matterId, ord) {
  const m = st.matters.find((x) => x.id === matterId);
  if (!m || st.fallen) return null;
  const res = resolveMatter(st, m, ord);
  st.matters = st.matters.filter((x) => x.id !== matterId);
  st.early = (st.early || []).concat([{ ...res, asked: m }]);
  return res;
}
// The rest of the turn's matters by their orders. Returns one result per matter of the turn, the early
// ones first; the prose is written from these.
export function resolve(st, orders) {
  const out = (st.early || []).map((x) => ({ ...x, asked: undefined }));
  for (const m of st.matters) {
    if (st.fallen) break;
    out.push(resolveMatter(st, m, orders && orders[m.id]));
  }
  st.matters = [];
  st.early = [];
  return out;
}

export function dusk(st) {
  const facts = [];
  if (st.fallen) return { facts, fallen: st.fallen, rose: false };
  const r = rng(st.seed, st.reign, st.turn, "dusk");
  // a front whose clock is full gets what it wanted
  for (const f of st.fronts.filter((x) => x.clock >= x.size)) {
    f.clock = 0;
    if (f.stance != null && f.stance >= 5) {
      addRes(st, "wealth", amt(st, 10));
      facts.push({ kind: "front-boon", front: f.id });
    } else if (f.stance == null || f.stance <= -3) {
      applyEffects(st, [["res", "force", -Math.max(5, Math.ceil(st.res.force.val * (RULES.strike[0] + RULES.strike[1] * f.power)))], ["res", "wealth", -10 * f.power], ["res", "sway", -6 * f.power], ["loy", "all", -1]]);
      if (st.holdings.length > 1) st.holdings.pop();
      facts.push({ kind: "front-struck", front: f.id });
      f.power = Math.min(4, f.power + 1);
    } else {
      f.power = Math.min(4, f.power + 1);
      facts.push({ kind: "front-grew", front: f.id });
    }
  }
  // a seat held by someone who has had enough
  const coupAt = hasMark(st, "cruel") ? RULES.coupAt - 2 : RULES.coupAt;
  for (const o of st.offices) {
    const p = o.holder && person(st, o.holder);
    if (!p || p.loyalty > coupAt || st.fallen) continue;
    const total = d6(r) + d6(r) + st.ruler.skills.sway + Math.floor(st.res.sway.val / 30) - p.drive;
    const band = bandOf(total);
    if (band === "miss") st.fallen = { how: "coup", by: p.id, turn: st.turn, reign: st.reign };
    else {
      if (band === "nobut") addRes(st, "force", -Math.ceil(st.res.force.val * 0.2));
      applyEffects(st, [["unseat", p.id]]);
    }
    facts.push({ kind: "coup", person: p.id, band });
  }
  if (!st.fallen && st.res.sway.val <= 0) st.fallen = { how: "deposed", turn: st.turn, reign: st.reign };
  if (!st.fallen && st.res.force.val <= RULES.routAt) st.fallen = { how: "defeated", turn: st.turn, reign: st.reign };
  // a kind of deed repeated often enough becomes a name
  for (const k of Object.keys(st.ruler.tally)) {
    if (st.ruler.tally[k] >= RULES.markAt && !hasMark(st, k)) {
      st.ruler.marks.push(k);
      facts.push({ kind: "mark", mark: k });
    }
  }
  let rose = false;
  const nr = !st.fallen && nextRank(st);
  if (nr && nr.ready) {
    st.rank += 1;
    rose = true;
    applyEffects(st, [["res", "sway", 5]]);
    for (const p of st.people) if (p.drive >= 2) addLoyalty(st, p, -1); // the ambitious want their share of a rise
    // the world answers a rise: those not on the ruler's side cool, and every clock moves
    const coolest = st.fronts.filter((f) => f.stance != null && f.stance < 5).sort((a, b) => a.stance - b.stance)[0];
    if (coolest) coolest.stance = clamp(coolest.stance - 2, -10, 10);
    for (const f of st.fronts) {
      if (f.stance != null && f.stance < 5) f.stance = clamp(f.stance - 1, -10, 10);
      f.clock = Math.min(f.size - 1, f.clock + 1);
    }
    facts.push({ kind: "rose", rank: st.rank });
  }
  st.log.push({ turn: st.turn, rank: st.rank, res: RES.map((k) => st.res[k].val), fallen: st.fallen ? st.fallen.how : null });
  if (st.log.length > 400) st.log.shift();
  return { facts, fallen: st.fallen, rose };
}

// ---------- after the fall: the world stays ----------
export function heirs(st) {
  return st.people.filter((p) => p.loyalty >= 3).map((p) => p.id);
}
// Go on in the same world as one of the court: a rank lower, half the chest, less sway, the same fronts and debts.
export function succeed(st, personId) {
  const p = person(st, personId);
  if (!st.fallen || !p) return false;
  applyEffects(st, [["unseat", p.id]]);
  st.ruler = { name: p.name, skills: cleanSkills(p.skill, RULES.skillMax, 10), wounds: [], marks: [], tally: {}, deeds: {} };
  st.res.wealth.val = Math.floor(st.res.wealth.val / 2);
  st.res.sway.val = Math.max(10, Math.floor(st.res.sway.val * 0.6));
  st.res.force.val = Math.max(15, st.res.force.val);
  st.rank = Math.max(0, st.rank - 1);
  applyEffects(st, [["loy", "all", -1]]);
  st.reign += 1;
  st.fallen = null;
  st.matters = [];
  return true;
}

// ---------- routes: saving a reign and playing its turns ----------
// Files (the app's data folder): saves/index.json, saves/<id>/realm.json, saves/<id>/turns/<n>.json,
// saves/<id>/book.json (a Roleplay-format lorebook) and saves/<id>/world.json (a Data Bank file).
const SAVE_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const INDEX = "saves/index.json";
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const writeJson = (host, path, v) => host.fs.write(path, JSON.stringify(v));
const bad = (status, error, more) => ({ status, json: { error, ...(more || {}) } });
function indexRow(id, st, at) {
  return { id, name: st.world.name, ruler: st.ruler.name, title: st.titles[st.rank], turn: st.turn, rank: st.rank, reign: st.reign, fallen: st.fallen ? st.fallen.how : null, at };
}
function saveState(host, id, st) {
  writeJson(host, `saves/${id}/realm.json`, st);
  const idx = readJson(host, INDEX) || { next: 1, saves: [] };
  const at = new Date().toISOString();
  idx.saves = [indexRow(id, st, at)].concat(idx.saves.filter((x) => x.id !== id));
  writeJson(host, INDEX, idx);
}
// What a screen needs: the state plus everything code can work out, so the client holds no rules.
export function viewOf(id, st) {
  const matters = st.matters.map((m) => ({
    ...m,
    options: m.options.map((o) => ({
      ...o,
      canPay: canPay(st, o),
      odds: o.check ? Object.fromEntries(o.modes.map((mode) => [mode, { mod: modFor(st, o.check, mode) - o.hard, ...bandOdds(modFor(st, o.check, mode) - o.hard) }])) : null,
    })),
  }));
  return { id, ...st, matters, upkeep: upkeep(st), yields: yields(st), forceRoom: forceRoom(st), next: nextRank(st), deedsPerTurn: DEEDS_PER_TURN, deedsLeft: DEEDS_PER_TURN - (st.deedsUsed || 0), heirs: st.fallen ? heirs(st) : [] };
}
function cleanOrders(raw) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of Object.keys(raw).slice(0, 12)) {
    const o = raw[k];
    if (o && typeof o.opt === "string") out[k] = { opt: o.opt.slice(0, 40), mode: ["office", "scene", "deed"].includes(o.mode) ? o.mode : "office" };
  }
  return out;
}
export function handleRoute(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  if (path !== "/realm/saves" && !path.startsWith("/realm/saves/")) return null;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const parts = path.split("/").slice(3);
  if (!parts.length) {
    if (req.method === "GET") return { status: 200, json: { saves: (readJson(host, INDEX) || { saves: [] }).saves } };
    if (req.method !== "POST") return bad(405, "method not allowed");
    // a new reign: from a finished draft of the build plugin, or the plain sample world
    const idx = readJson(host, INDEX) || { next: 1, saves: [] };
    const id = `r${idx.next}`;
    const stamp = new Date().toISOString();
    let st;
    let draft = null;
    if (typeof body.draft === "string" && SAVE_ID.test(body.draft)) {
      draft = readJson(host, `drafts/${body.draft}.json`);
      if (!draft || !draft.spec) return bad(404, "no such draft");
      if (!draft.done || draft.done.length < 3) return bad(409, "the draft is not built far enough: premise, fronts and court are needed");
      st = cleanRealm({ ...draft.spec, lang: draft.lang }, `${id}|${stamp}`);
    } else if (body.sample) st = newGame(`${id}|${stamp}`);
    else return bad(400, "draft or sample required");
    idx.next += 1;
    writeJson(host, INDEX, idx);
    if (draft && draft.book) writeJson(host, `saves/${id}/book.json`, { ...draft.book, id: `freemarch-${id}` });
    if (draft && draft.doc) writeJson(host, `saves/${id}/world.json`, { ...draft.doc, id: `freemarch-${id}`, addedAt: stamp });
    saveState(host, id, st);
    if (draft) host.fs.remove(`drafts/${body.draft}.json`);
    return { status: 201, json: viewOf(id, st) };
  }
  const id = parts[0];
  if (!SAVE_ID.test(id)) return bad(400, "bad save id");
  const st = readJson(host, `saves/${id}/realm.json`);
  if (!st) return bad(404, "no such reign");
  const act = parts[1] || "";
  if (!act && req.method === "GET") return { status: 200, json: viewOf(id, st) };
  if (!act && req.method === "DELETE") {
    host.fs.remove(`saves/${id}`);
    const idx = readJson(host, INDEX) || { next: 1, saves: [] };
    idx.saves = idx.saves.filter((x) => x.id !== id);
    writeJson(host, INDEX, idx);
    return { status: 200, json: { ok: true } };
  }
  if (req.method !== "POST") return bad(405, "method not allowed");
  if (act === "dawn") {
    if (st.fallen) return bad(409, "the reign has ended", { fallen: st.fallen });
    if (st.phase !== "orders") {
      const { facts } = dawn(st);
      st.phase = "orders";
      st.dawnFacts = facts;
      saveState(host, id, st);
    }
    return { status: 200, json: viewOf(id, st) };
  }
  if (act === "act") {
    if (st.fallen) return bad(409, "the reign has ended", { fallen: st.fallen });
    if (st.phase !== "orders") return bad(409, "no turn is open: call dawn first");
    const ord = cleanOrders({ x: body }).x;
    if (ord && DOMAINS.includes(body.domain)) ord.domain = body.domain;
    const m = st.matters.find((x) => x.id === body.matter);
    const o = m && ord && m.options.find((x) => x.id === ord.opt);
    if (!o) return bad(404, "no such matter or option");
    if (!canPay(st, o)) return bad(409, "this cannot be paid");
    if (!o.check || !o.modes.includes(ord.mode) || ord.mode === "office") return bad(400, "only a scene or a deed in person is settled at once");
    if (ord.mode === "deed" && (st.deedsUsed || 0) >= DEEDS_PER_TURN) return bad(409, "no deeds in person left this turn");
    const result = actOne(st, m.id, ord);
    saveState(host, id, st);
    return { status: 200, json: { ...viewOf(id, st), result } };
  }
  if (act === "dusk") {
    if (st.fallen) return bad(409, "the reign has ended", { fallen: st.fallen });
    if (st.phase !== "orders") return bad(409, "no turn is open: call dawn first");
    const matters = (st.early || []).map((x) => x.asked).concat(st.matters);
    const results = resolve(st, cleanOrders(body.orders));
    const d = dusk(st);
    st.phase = "dawn";
    // the record of the turn: what the chronicle is written from, and never rewritten
    const record = { turn: st.turn, reign: st.reign, matters, results, facts: (st.dawnFacts || []).concat(d.facts), rose: d.rose, fallen: d.fallen };
    st.dawnFacts = [];
    writeJson(host, `saves/${id}/turns/${st.reign}-${st.turn}.json`, record);
    saveState(host, id, st);
    return { status: 200, json: { ...viewOf(id, st), record } };
  }
  if (act === "succeed") {
    if (!st.fallen) return bad(409, "the ruler still stands");
    if (!heirs(st).includes(body.person)) return bad(400, "that person cannot go on");
    succeed(st, body.person);
    st.phase = "dawn";
    saveState(host, id, st);
    return { status: 200, json: viewOf(id, st) };
  }
  return bad(404, "unknown action");
}
