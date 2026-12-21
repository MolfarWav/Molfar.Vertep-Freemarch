// What came to the party and what left it, and what it earned: coins with their reason, things,
// XP, levels and ranks, skill ranks, perks waiting to be chosen, titles and fame. Shown as short notices above the
// companions' barks in the lower left corner (src/game/haul.ts, src/ui/Barks.tsx). Kept apart from src/game/haul.ts so
// the rules are tested without a page: a snapshot of what the party holds, and the difference between two snapshots.
// It reads the world and changes nothing. An item moved between the hero, a companion, the belt and the bag is
// neither gained nor lost; a companion who joins or leaves brings or takes their worn gear and their growth without a
// notice.
import * as L from "@/shared/land.js";
import { perkTiles } from "@/game/hero";

export interface HaulItem { id: string; base: string; q: number; known: boolean; look?: string }
interface Growth { who: string; name: string; rank: string; level: number; free: number; skills: Record<string, number>; picks: string[]; titles: string[] }
export interface Stock {
  purse: number;
  ledger: { in: Record<string, number>; out: Record<string, number> } | null;
  items: Map<string, { item: HaulItem; owner: string }>;
  owners: Set<string>; // "hero" and the person id of each companion
  xp: number;
  growth: Map<string, Growth>; // by owner
  fame: number;
  dead: boolean;
  sign: string; // everything but the items in one line, to tell a change cheaply
}
/** `who`: "hero" or a companion's slot ("c1"); `name` is set for a companion. */
export type HaulRow =
  | { kind: "coin"; sign: 1 | -1; n: number; why?: string }
  | { kind: "item"; sign: 1 | -1; n: number; item: HaulItem }
  | { kind: "xp"; n: number }
  | { kind: "rank"; who: string; name?: string; rank: string; points: number }
  | { kind: "level"; who: string; name?: string; level: number; points: number }
  | { kind: "skill"; who: string; name?: string; skill: string; rank: number }
  | { kind: "perk"; who: string; name?: string; skill: string; rank: number }
  | { kind: "title"; who: string; name?: string; id: string }
  | { kind: "fame"; tier: number };
export interface Haul { rows: HaulRow[]; more: number }

const take = (out: Stock["items"], owner: string, kit: any): void => {
  if (!kit) return;
  for (const item of L.carried(kit) as HaulItem[]) if (item?.id) out.set(item.id, { item: { ...item }, owner });
};
const copyLedger = (l: any): Stock["ledger"] => (l && l.in && l.out ? { in: { ...l.in }, out: { ...l.out } } : null);
const skillsOf = (sheet: any): Record<string, number> =>
  Object.fromEntries(Object.entries((sheet?.skills || {}) as Record<string, { rank: number }>).map(([k, x]) => [k, Number(x?.rank) || 0]));
const picksOf = (st: any, who: string): string[] => perkTiles(st, who).flatMap((p) => (p.kind === "pick" ? [`${p.skill}:${p.rank}`] : []));

/** What the party holds now: purse and ledger, every thing carried by the hero and each companion, and their growth. */
export function stockOf(st: any): Stock {
  const p = st.party;
  const items: Stock["items"] = new Map();
  const owners = new Set<string>(["hero"]);
  const growth: Stock["growth"] = new Map();
  take(items, "hero", p.kit);
  growth.set("hero", { who: "hero", name: "", rank: p.rank, level: p.level, free: p.sheet?.free || 0, skills: skillsOf(p.sheet), picks: picksOf(st, "hero"), titles: L.heroTitles(st) });
  for (const c of L.companionsOf(st) as any[]) {
    owners.add(c.id);
    take(items, c.id, L.personById(st, c.id)?.fighter?.kit);
    growth.set(c.id, { who: c.who, name: c.name, rank: c.rank, level: c.level, free: c.sheet?.free || 0, skills: skillsOf(c.sheet), picks: picksOf(st, c.who), titles: c.titles || [] });
  }
  const fame = L.fameNow(st).tier;
  const purse = Number(p.purse) || 0;
  const xp = Number(p.xp) || 0;
  const sign = JSON.stringify([purse, xp, fame, [...growth.values()].map((x) => [x.rank, x.level, x.free, x.skills, x.picks, x.titles])]);
  return { purse, ledger: copyLedger(st.ledger), items, owners, xp, growth, fame, dead: !!st.dead, sign };
}

const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, n) => a + n, 0);
// What each category of the ledger moved between two snapshots; null when a number is broken or went back.
function moved(a: Record<string, number>, b: Record<string, number>): Record<string, number> | null {
  const out: Record<string, number> = {};
  for (const k of Object.keys(b)) {
    const d = (b[k] ?? 0) - (a[k] ?? 0);
    if (!Number.isFinite(d) || d < 0) return null;
    if (d > 0) out[k] = d;
  }
  return out;
}
const biggest = (o: Record<string, number>): string | undefined => Object.entries(o).sort((x, y) => y[1] - x[1])[0]?.[0];

// The money: coins in and coins out apart, each with its main reason, when the ledger accounts for the whole change;
// else the plain difference of the purse.
function coinRows(a: Stock, b: Stock): HaulRow[] {
  const net = b.purse - a.purse;
  const ins = a.ledger && b.ledger ? moved(a.ledger.in, b.ledger.in) : null;
  const outs = a.ledger && b.ledger ? moved(a.ledger.out, b.ledger.out) : null;
  if (ins && outs && sum(ins) - sum(outs) === net) {
    const rows: HaulRow[] = [];
    if (sum(ins) > 0) rows.push({ kind: "coin", sign: 1, n: sum(ins), why: biggest(ins) });
    if (sum(outs) > 0) rows.push({ kind: "coin", sign: -1, n: sum(outs), why: biggest(outs) });
    return rows;
  }
  return net ? [{ kind: "coin", sign: net > 0 ? 1 : -1, n: Math.abs(net) }] : [];
}

// Things alike (same base, quality, look and whether known) make one row with a count.
function itemRows(list: HaulItem[], sign: 1 | -1): HaulRow[] {
  const rows = new Map<string, { kind: "item"; sign: 1 | -1; n: number; item: HaulItem }>();
  for (const item of list) {
    const key = item.known ? `${item.base}|${item.q}|${item.look || ""}` : "?";
    const row = rows.get(key);
    if (row) row.n++;
    else rows.set(key, { kind: "item", sign, n: 1, item });
  }
  return [...rows.values()];
}

// What each of ours grew by: a new rank or level (with the free points it gave), skill ranks, perks now waiting for a
// pick, titles. Only for someone in both snapshots: a companion's first look is no gain.
function growthRows(a: Stock, b: Stock): HaulRow[] {
  const rows: HaulRow[] = [];
  for (const [owner, now] of b.growth) {
    const was = a.growth.get(owner);
    if (!was) continue;
    const who = now.who;
    const name = owner === "hero" ? undefined : now.name;
    const points = Math.max(0, now.free - was.free);
    // a new rank starts at level 1, so its row stands for the level too
    if (now.rank !== was.rank) rows.push({ kind: "rank", who, name, rank: now.rank, points });
    else if (now.level > was.level) rows.push({ kind: "level", who, name, level: now.level, points });
    for (const [k, r] of Object.entries(now.skills)) if (r > (was.skills[k] ?? 0)) rows.push({ kind: "skill", who, name, skill: k, rank: r });
    for (const key of now.picks) {
      if (was.picks.includes(key)) continue;
      const [skill, r] = key.split(":");
      rows.push({ kind: "perk", who, name, skill, rank: Number(r) });
    }
    for (const id of now.titles) if (!was.titles.includes(id)) rows.push({ kind: "title", who, name, id });
  }
  return rows;
}

/** What changed from `a` to `b`: coins, things gained, things lost, XP, then growth; at most `max` rows, the rest counted in `more`. */
export function haulBetween(a: Stock, b: Stock, max = 6): Haul {
  const gained: HaulItem[] = [];
  const lost: HaulItem[] = [];
  for (const [id, x] of b.items) if (!a.items.has(id) && a.owners.has(x.owner)) gained.push(x.item);
  for (const [id, x] of a.items) if (!b.items.has(id) && b.owners.has(x.owner)) lost.push(x.item);
  const rows: HaulRow[] = [...coinRows(a, b), ...itemRows(gained, 1), ...itemRows(lost, -1)];
  if (b.xp > a.xp) rows.push({ kind: "xp", n: b.xp - a.xp });
  rows.push(...growthRows(a, b));
  if (b.fame > a.fame) rows.push({ kind: "fame", tier: b.fame });
  const keep = rows.length > max ? max - 1 : max;
  return { rows: rows.slice(0, keep), more: rows.length - keep > 0 ? rows.length - keep : 0 };
}

/** Whether anything that a notice would show changed: cheap enough to run on every redraw of the page. */
export function stockMoved(a: Stock, b: Stock): boolean {
  if (a.sign !== b.sign || a.items.size !== b.items.size) return true;
  for (const id of b.items.keys()) if (!a.items.has(id)) return true;
  return false;
}

export const HAUL_SHOW = { settleMs: 900, maxWaitMs: 2500, baseMs: 4200, perRowMs: 600, maxMs: 8000, keep: 3 };
/** How long one notice stays, by its number of rows. */
export const haulMs = (h: Haul): number => Math.min(HAUL_SHOW.maxMs, HAUL_SHOW.baseMs + HAUL_SHOW.perRowMs * (h.rows.length + (h.more ? 1 : 0)));
