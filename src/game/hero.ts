// What the Hero screen (the design notes) shows of a person, read from the world. It adds no rule: the numbers
// come from the land plugin's sheet and kit and from the battle plugin's figures. Three kinds of person: the hero,
// a companion (their own sheet and worn gear, the party's one bag) and a person of the world (nothing the party has
// learned is recorded yet, so their numbers are unknown).
import * as B from "@/shared/battle.js";
import * as L from "@/shared/land.js";

export type Kind = "hero" | "companion" | "person";
export type Lang = "en" | "uk";
export interface Item { id: string; base: string; q: number; known: boolean; look?: string; hp?: number }
export interface Kit { worn: Record<string, Item | null>; belt: (Item | null)[]; bag: Item[] }
export type Place = { where: "worn"; at: string } | { where: "belt"; at: number } | { where: "bag"; at: number };

export interface AttrRow { id: string; value: number | null; base: number; bonus: number; wound: number }
/** `hp`: health on the map (points of `party.hpMax`); `fight`: the same share counted in the battle's points (`unit.pool` of `unit.per`), the way the blows are counted. */
export interface Derived { hp: [number, number] | null; fight: [number, number] | null; morale: number | null; init: number | null; armour: number | null; cut: number; sight: number | null; load: [number, number] | null }
export interface SkillRow { id: string; rank: number; marks: number; next: number | null; cap: number }
export type PerkTile =
  | { kind: "passive" | "active"; id: string; skill: string; rank: number; resting: boolean }
  | { kind: "pick"; skill: string; rank: number; options: string[] };

export const kindOf = (st: any, who: string): Kind => {
  if (who === "hero") return "hero";
  return (L.companionsOf(st) as { who: string }[]).some((c) => c.who === who) ? "companion" : "person";
};
export const companionOf = (st: any, who: string): { who: string; id: string; name: string; sex: "f" | "m"; type: string; sheet: any } | null =>
  (L.companionsOf(st) as any[]).find((c) => c.who === who) || null;
export const sheetOf = (st: any, who: string): any => (who === "hero" ? st.party.sheet : companionOf(st, who)?.sheet || null);
const wornOf = (st: any, who: string): Record<string, Item | null> => {
  if (who === "hero") return st.party.kit.worn;
  const c = companionOf(st, who);
  return (c && L.personById(st, c.id)?.fighter?.kit?.worn) || L.emptyKit().worn;
};
const beltOf = (st: any, who: string): (Item | null)[] => {
  const c = companionOf(st, who);
  return (c && L.personById(st, c.id)?.fighter?.kit?.belt) || L.emptyKit().belt;
};
/** What a figure wears, with the bag that serves it: the hero's kit, or a companion's gear and belt beside the party's bag. */
export const kitOf = (st: any, who: string): Kit =>
  who === "hero" ? st.party.kit : { worn: wornOf(st, who), belt: beltOf(st, who), bag: st.party.kit.bag };
/** The guild rank that caps a figure's skills. */
export const rankOf = (st: any, who: string): string => (who === "hero" ? st.party.rank : (companionOf(st, who) as any)?.rank || st.party.rank);

// The figurine a person of the party stands as, the same on the battle board, the Hero screen and the town board. The
// sex is the person's own: a companion's is saved in the world (land's `sexFor`); the hero's is the player's choice on the
// Hero screen, kept in this browser (src/ui/hero/HeroView.tsx: the same key and the same default). The pick inside the
// pool goes by the world's seed and the person, never by the fight, so it does not change from one fight to the next.
const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7) % 997;
/** The hero's sex from the start screen, when one was picked. */
export const heroSex = (st: any): "f" | "m" | undefined => (st?.party?.sex === "m" || st?.party?.sex === "f" ? st.party.sex : undefined);
/** `seed`: the world's seed; `sex`: the person's saved sex (a companion's, or the hero's from the start screen). */
export function partyFigure(seed: string, who: string, type: string, sex: "f" | "m" = "f"): { v: number; sex: "f" | "m" } {
  if (who === "hero") {
    try {
      if (JSON.parse(localStorage.getItem("freemarch:doll") || "{}")?.hero?.sex === "m") sex = "m";
    } catch {
      // no choice kept: the default
    }
  }
  return { v: hash(`${seed}:${who}:${type}`), sex };
}

/** The battle's figure of one of ours, as the party stands now: its type, health, morale and initiative. */
export function figureOf(st: any, who: string): { type: string; pool: number; per: number; morale: number; init: number } | null {
  // one weak foe only so that the battle can be set up; nothing is played
  const b: any = B.createBattle({ seed: "sheet", party: L.partyOf(st), foe: { kind: "beasts", strength: 1, count: 1 } });
  return b.units.find((u: any) => u.side === "us" && u.who === who) || null;
}

export function attrRows(st: any, who: string): AttrRow[] {
  const sheet = sheetOf(st, who);
  const gear = (sheet ? L.gearOf(kitOf(st, who)).attr : {}) as Record<string, number>;
  return (L.ATTRS as string[]).map((id) => {
    if (!sheet) return { id, value: null, base: 0, bonus: 0, wound: 0 };
    const base = L.attrOf(sheet, id);
    const wound = (L.woundLoss(sheet) as Record<string, number>)[id] || 0;
    const value = Math.max(L.RULES.sheet.attrMin, Math.min(L.RULES.sheet.attrMax, base + (gear[id] || 0) - wound));
    return { id, value, base, bonus: gear[id] || 0, wound };
  });
}
/** The injuries and scars on one sheet (CHARACTER-SHEET section 4), for the card. */
export function woundsOf(st: any, who: string): { injuries: { sev: string; attr: string; n: number; left: number | null; treated: boolean }[]; scars: { attr: string }[] } {
  const sheet = sheetOf(st, who);
  return { injuries: Array.isArray(sheet?.injuries) ? sheet.injuries : [], scars: Array.isArray(sheet?.scars) ? sheet.scars : [] };
}

export function derivedOf(st: any, who: string): Derived {
  const kind = kindOf(st, who);
  if (kind === "person") return { hp: null, fight: null, morale: null, init: null, armour: null, cut: 0, sight: null, load: null };
  const unit = figureOf(st, who);
  const hero = kind === "hero";
  const armour: number = L.gearOf(kitOf(st, who)).armour;
  const tier: number = B.armourTier(armour);
  return {
    hp: hero ? [st.party.hp, st.party.hpMax] : unit ? [unit.pool, unit.per] : null,
    fight: hero && unit ? [Math.max(0, Math.ceil(unit.pool)), unit.per] : null,
    morale: unit ? unit.morale : null,
    init: unit ? unit.init : null,
    armour,
    cut: Math.round((B.RULES.armour.cut as number[])[tier] * 100),
    sight: hero ? L.sightOf(st) : null,
    // a companion carries only what they wear
    load: hero ? [L.kitLoad(st.party.kit), L.loadCap(st.party.sheet)] : [L.kitLoad({ ...kitOf(st, who), bag: [] }), L.loadCap(sheetOf(st, who))],
  };
}

/** The skills with a rank or marks, and (for the hero) the ones with a working rule that have neither yet. */
export function skillRows(st: any, who: string): { shown: SkillRow[]; rest: string[] } {
  const sheet = sheetOf(st, who);
  if (!sheet) return { shown: [], rest: [] };
  const cap: number = L.skillCap(rankOf(st, who));
  const shown: SkillRow[] = [];
  const rest: string[] = [];
  for (const id of L.SKILLS as string[]) {
    const x = sheet.skills?.[id];
    const rank = x?.rank || 0, marks = x?.marks || 0;
    if (rank || marks) {
      const next = rank < L.RULES.sheet.skillMax ? (L.SKILL_THRESHOLDS as number[])[rank] : null;
      shown.push({ id, rank, marks, next, cap });
    } else if (who === "hero" && (L.SKILL_READY as Record<string, boolean>)[id]) rest.push(id);
  }
  shown.sort((a, b) => b.rank - a.rank || b.marks - a.marks);
  return { shown, rest };
}

const perks = () => L.PERKS as any[];
const sheetHasPick = (sheet: any, skill: string, rank: number) => (sheet.perks || []).some((id: string) => perks().some((p) => p.id === id && p.skill === skill && p.rank === rank));

/** The perks that work, the actives learned (no hook yet) and the pairs that wait for a pick. */
export function perkTiles(st: any, who: string): PerkTile[] {
  const sheet = sheetOf(st, who);
  if (!sheet) return [];
  const held: string | null = L.gearOf(kitOf(st, who)).skill;
  const out: PerkTile[] = [];
  const active: string[] = L.learnedPerks(sheet);
  for (const p of perks()) {
    // a weapon's perk rests while another weapon is in hand (the battle's rule); a magic school's item in hand (the staff
    // is Arcana's) keeps every school's spells and perks
    const weapon = p.where === "battle" && p.skill in B.GEAR_TYPES;
    const magic = (k: string | null) => !!k && (L.MAGIC_SCHOOLS as string[]).includes(k);
    const resting = !!held && weapon && p.skill !== held && !(magic(held) && magic(p.skill));
    if (p.kind === "passive" && L.hasPerk(sheet, p.id)) out.push({ kind: "passive", id: p.id, skill: p.skill, rank: p.rank, resting });
    else if (p.kind === "active" && active.includes(p.id)) out.push({ kind: "active", id: p.id, skill: p.skill, rank: p.rank, resting });
  }
  const seen = new Set<string>();
  for (const p of perks()) {
    const key = `${p.skill}:${p.rank}`;
    if (p.kind !== "passive" || seen.has(key)) continue;
    seen.add(key);
    if (!(L.SKILL_READY as Record<string, boolean>)[p.skill] || !L.pairReady(p)) continue;
    if (L.skillRank(sheet, p.skill) < p.rank || L.skillCap(rankOf(st, who)) < p.rank || sheetHasPick(sheet, p.skill, p.rank)) continue;
    out.push({ kind: "pick", skill: p.skill, rank: p.rank, options: perks().filter((x) => x.kind === "passive" && x.skill === p.skill && x.rank === p.rank).map((x) => x.id) });
  }
  return out;
}

/** What waits for the player on a sheet: attribute points not spent and perks not chosen. */
export const heroTodo = (st: any, who = "hero"): number => (sheetOf(st, who)?.free || 0) + perkTiles(st, who).filter((p) => p.kind === "pick").length;

export const perkById = (id: string): any => perks().find((p) => p.id === id) || null;

export function findItem(kit: Kit, id: string): (Place & { item: Item }) | null {
  for (const slot of L.WORN_SLOTS as string[]) if (kit.worn[slot]?.id === id) return { where: "worn", at: slot, item: kit.worn[slot]! };
  const b = kit.belt.findIndex((i) => i?.id === id);
  if (b >= 0) return { where: "belt", at: b, item: kit.belt[b]! };
  const g = kit.bag.findIndex((i) => i.id === id);
  return g >= 0 ? { where: "bag", at: g, item: kit.bag[g] } : null;
}

export interface ItemFacts {
  slot: string;
  atk: number | null;
  hands: number;
  skill: string | null;
  armour: number | null;
  cls: string | null;
  attrs: { attr: string; n: number }[];
  heal: number | null;
  weight: number;
  value: number;
  cond: number; // 0 to 100: what is left of a piece that wears; 100 for one that is whole or never wears
  broken: boolean;
}
/** A catalogue item with its quality and its look's numbers applied, as `gearOf` and `useItem` apply them. */
export function itemFacts(item: Item): ItemFacts {
  const it = (L.ITEMS as any)[item.base];
  const s = (L as any).itemStats(item);
  return {
    slot: it.slot,
    atk: s.atk ? Math.round(s.atk * 100) / 100 : null,
    hands: it.hands || 1,
    skill: it.skill || null,
    armour: s.armour,
    cls: it.cls || null,
    attrs: Object.entries(s.attr as Record<string, number>).map(([attr, n]) => ({ attr, n })),
    heal: s.heal ? Math.round(s.heal * 100) : null,
    weight: s.weight,
    value: Math.max(1, Math.round(s.value)),
    cond: Math.round(s.cond),
    broken: !!s.broken,
  };
}

// ---------- who they are and how they stand (the Profile and Soul tabs, CHARACTER-SHEET section 0) ----------
export const BOND_STATS = ["trust", "comfort", "attraction", "respect", "affection"] as const;
export type BondStat = (typeof BOND_STATS)[number];

/** The record of a companion or a person of the world (their soul, bond and traits); the hero has none. */
export function personOf(st: any, who: string): any | null {
  if (who === "hero") return null;
  const c = companionOf(st, who);
  return L.personById(st, c ? c.id : who);
}

export interface Bond {
  who: string; // the id a sheet opens by: a companion's "c1", else the person's own id
  id: string; // the person's record id
  role: string;
  mate: boolean;
  bond: Record<BondStat, number>;
  tier: number;
  progress: number;
  mix: string; // the name of the Dashboard's constellation
  warmth: number;
}
export function bondOf(p: any, who: string, mate: boolean): Bond {
  const raw = p.bond || L.bondFrom(p.soul);
  const bond = Object.fromEntries(BOND_STATS.map((k) => [k, Number(raw[k]) || 0])) as Record<BondStat, number>;
  const s = L.standingOf(raw);
  return { who, id: p.id, role: p.role, mate, bond, tier: s.tier, progress: s.progress, mix: L.bondOf(raw, p.soul?.class) as unknown as string, warmth: (bond.trust + bond.respect + bond.affection) / 3 };
}

/** Everyone the party has a bond with: those walking with it first, then the people met, warmest first. */
export function bondsOf(st: any): Bond[] {
  const mates = (L.companionsOf(st) as { who: string; id: string }[]).map((c) => ({ c, p: L.personById(st, c.id) })).filter((x) => x.p);
  const seen = new Set(mates.map((x) => x.p.id));
  const met = [...(st.people || []), ...(st.folk || []), ...(st.fighters || [])].filter((p: any) => p.met && p.soul && !seen.has(p.id));
  const by = (a: Bond, b: Bond) => Math.abs(b.warmth) - Math.abs(a.warmth) || a.id.localeCompare(b.id);
  return [
    ...mates.map((x) => bondOf(x.p, x.c.who, true)).sort(by),
    ...met.map((p: any) => bondOf(p, p.id, false)).sort(by),
  ];
}

// ---------- titles ----------
export interface TitleRow { id: string; name: string; fx: { k: string; v: string }[]; against: boolean; mark?: string }
// The sheet's painted marks (`mark_*` in the sheet icons) beside the titles of the same meaning; a title with
// none shows its name alone. A kind title against beasts (slayer, dread) takes the beast slayer's mark, one against men none.
const TITLE_MARKS: Record<string, string> = {
  word_keeper: "mark_oathkeeper", oathkeeper: "mark_oathkeeper",
  promise_breaker: "mark_turncloak", faithless: "mark_turncloak", oathbreaker: "mark_turncloak", two_faced: "mark_turncloak",
  peacemaker: "mark_peacemaker",
  guild_hand: "mark_guild", guildsworn: "mark_guild", guild_legend: "mark_guild",
  monster_hunter: "mark_beast_slayer", beast_lord_bane: "mark_beast_slayer",
};
export const titleMark = (id: string): string | undefined => {
  const kind = /^(?:slayer|dread):([a-z]+)$/.exec(id);
  return kind ? (kind[1] === "men" ? undefined : "mark_beast_slayer") : TITLE_MARKS[id];
};
/** The state with its settlements under the names the page shows (the model's, where it gave some), for the titles that
 *  name one ("Shield of ..."). */
const placeNamed = (st: any, nameOf?: (id: string) => string): any =>
  nameOf ? { ...st, places: (st.places || []).map((p: any) => ({ ...p, name: nameOf(p.id) })) } : st;
/** One title's name, a settlement's under the name the page shows. */
export const titleNamed = (st: any, id: string, lang: Lang, nameOf?: (id: string) => string): string => L.titleName(id, lang, placeNamed(st, nameOf));
const signed = (n: number): string => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n * 100) / 100)}`;
/** The titles a figure wears, most telling first, each with its name and what it does (as numbers for the words). */
export function titleRows(st: any, who: string, lang: Lang, nameOf?: (id: string) => string): TitleRow[] {
  const ids: string[] = who === "hero" ? L.heroTitles(st) : (L.companionsOf(st) as any[]).find((c) => c.who === who)?.titles || [];
  const named = placeNamed(st, nameOf);
  return ids.map((id) => {
    const e = L.titleEffects(id);
    const fx: { k: string; v: string }[] = [];
    for (const [k, v] of Object.entries(e.b as Record<string, number>)) fx.push({ k, v: k === "dmg" || k === "hp" ? `${signed((v - 1) * 100)}%` : signed(v) });
    for (const [k, v] of Object.entries(e.w as Record<string, number>)) fx.push({ k, v: k === "loot" || k === "buy" || k === "sell" ? `${signed(v * 100)}%` : signed(v) });
    const mark = titleMark(id);
    return { id, name: L.titleName(id, lang, named), fx, against: !!e.against, ...(mark ? { mark } : {}) };
  });
}

// ---------- fame and the nickname (pass P31: sheet ideas A11 + B60) ----------
export interface FameFx { k: string; v: string }
export interface FameView {
  tier: number; pts: number; from: number; next: number | null;
  nick: string | null; nickName: string; phrase: string; tone: string;
  held: string | null; bad: boolean; repute: number;
  now: FameFx[]; ahead: FameFx[];
}
const pct = (n: number): string => `${signed(n)}%`;
/** What one fame tier does, as lines for the sheet: a greeting by name, an inn bed, a shop's prices, people who come. An
 *  ill name turns the discounts into surcharges and opens nothing else. */
export function fameFx(tier: number, bad = false): FameFx[] {
  const fx = L.fameEffects(tier, bad);
  const out: FameFx[] = [];
  if (fx.greet) out.push({ k: "greet", v: "" });
  if (fx.sought) out.push({ k: "seek", v: `${Math.round(fx.sought * 100)}%` });
  if (fx.inn) out.push({ k: "inn", v: pct(fx.inn) });
  if (fx.buy) out.push({ k: "buy", v: pct(fx.buy) });
  return out;
}
/** The hero's fame as the sheet shows it: the tier on a ladder of five, the points toward the next, the rank that holds
 *  the next tier back, the nickname and its effect on a band's toll, a good or ill name, what this tier does and what the
 *  next one would. */
export function fameView(world: any, lang: Lang, nameOf?: (id: string) => string): FameView {
  const st = placeNamed(world, nameOf);
  const f = L.fameNow(st);
  const R = L.RULES.fame;
  const tone = L.nickTone(f.nick);
  return {
    tier: f.tier, pts: f.pts, from: f.tier ? R.edges[f.tier - 1] : 0, next: f.next,
    nick: f.nick, nickName: f.nick ? L.titleName(f.nick, lang, st) : "", phrase: L.nickPhrase(st, lang), tone,
    held: f.held, bad: f.bad, repute: f.repute,
    now: fameFx(f.tier, f.bad), ahead: f.tier < 4 ? fameFx(f.tier + 1, f.bad) : [],
  };
}
