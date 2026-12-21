// The notices of coins and things that came to the party or left it (src/lib/haul.ts): what a
// snapshot holds and what differs between two, with moves inside the party and companions' own gear left out.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { haulBetween, haulMs, stockMoved, stockOf, HAUL_SHOW } from "../src/lib/haul";

function world(seed = "haul-1") {
  const w = L.newWorld({ seed, lang: "en" });
  return { st: w.state as any, grid: w.grid as any };
}
const c1 = (st: any) => (L.companionsOf(st) as any[])[0];
const give = (st: any, id: string, base: string, q = 1) => st.party.kit.bag.push({ id, base, q, known: true });

function shop(seed = "haul-shop") {
  const { st, grid } = world(seed);
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const r = L.meetFolk(st, place.id, "market:3", "innkeeper");
  return { st, grid, id: r.id as string };
}

describe("coins", () => {
  test("a sale and a purchase in one burst show in and out apart, each with its reason, not the net", () => {
    const { st, id } = shop();
    st.party.purse = 500;
    give(st, "w1", "wool");
    const a = stockOf(st);
    expect(haulBetween(a, stockOf(st)).rows).toEqual([]);
    const sold: any = L.sellItem(st, "w1", id);
    expect(sold.ok).toBe(true);
    const o = L.shopOffers(st, id)[0];
    const bought: any = L.buyOffer(st, id, o.i);
    expect(bought.ok).toBe(true);
    const h = haulBetween(a, stockOf(st));
    expect(h.rows[0]).toEqual({ kind: "coin", sign: 1, n: st.ledger.in.sale, why: "sale" });
    expect(h.rows[1]).toEqual({ kind: "coin", sign: -1, n: o.price, why: "shop" });
    expect(h.rows.slice(2).map((r) => [r.kind, r.sign])).toEqual([["item", 1], ["item", -1]]);
  });
  test("a change the ledger does not account for shows as the plain difference", () => {
    const { st } = world();
    const a = stockOf(st);
    st.party.purse -= 7;
    expect(haulBetween(a, stockOf(st)).rows).toEqual([{ kind: "coin", sign: -1, n: 7 }]);
  });
  test("a fame tier reached makes a row", () => {
    const { st } = world();
    const a = stockOf(st);
    st.standing.f.band = -Math.ceil(L.RULES.fame.edges[0] / L.RULES.fame.deed); // a standing point is worth `deed` fame points
    expect(L.fameNow(st).tier).toBe(1);
    expect(haulBetween(a, stockOf(st)).rows).toContainEqual({ kind: "fame", tier: 1 });
  });
  test("an errand's reward has its own line in the ledger (it went NaN and reset the ledger before)", () => {
    const { st } = world();
    expect(st.ledger.in.job).toBe(0);
  });
});

describe("things", () => {
  test("things alike make one row with a count; gains come before losses", () => {
    const { st } = world();
    give(st, "r1", "bandage");
    const a = stockOf(st);
    give(st, "h1", "hide");
    give(st, "h2", "hide");
    give(st, "h3", "hide", 2);
    st.party.kit.bag = st.party.kit.bag.filter((i: any) => i.id !== "r1");
    const rows = haulBetween(a, stockOf(st)).rows;
    expect(rows.map((r) => [r.kind, r.sign, r.n, r.kind === "item" ? `${r.item.base}${r.item.q}` : ""])).toEqual([
      ["item", 1, 2, "hide1"],
      ["item", 1, 1, "hide2"],
      ["item", -1, 1, "bandage1"],
    ]);
  });
  test("putting on, taking off and passing a thing to a companion is no gain and no loss", () => {
    const { st } = world();
    give(st, "s1", "sword");
    const a = stockOf(st);
    expect(L.equipMate(st, c1(st).who, "s1", "weapon").ok).toBe(true);
    const b = stockOf(st);
    expect(b.items.get("s1")?.owner).toBe(c1(st).id);
    expect(haulBetween(a, b).rows).toEqual([]);
    expect(stockMoved(a, b)).toBe(false);
  });
  test("a companion who leaves takes their worn gear without a notice", () => {
    const { st } = world();
    give(st, "s1", "sword");
    expect(L.equipMate(st, c1(st).who, "s1", "weapon").ok).toBe(true);
    const a = stockOf(st);
    st.party.mates = [];
    const b = stockOf(st);
    expect(stockMoved(a, b)).toBe(true);
    expect(haulBetween(a, b)).toEqual({ rows: [], more: 0 });
  });
  test("a long burst keeps the first rows and counts the rest", () => {
    const { st } = world();
    const a = stockOf(st);
    const bases = ["hide", "fang", "ore", "wool", "honey", "feathers", "cloth"];
    bases.forEach((b, i) => give(st, `g${i}`, b));
    give(st, "g9", "cloth");
    const h = haulBetween(a, stockOf(st), 5);
    expect(h.rows.length).toBe(4);
    expect(h.more).toBe(3); // the rows of honey, feathers and cloth
    expect(haulMs(h)).toBeLessThanOrEqual(HAUL_SHOW.maxMs);
  });
  test("a thing not yet known is grouped with other unknown things", () => {
    const { st } = world();
    const a = stockOf(st);
    st.party.kit.bag.push({ id: "u1", base: "sword", q: 2, known: false }, { id: "u2", base: "ore", q: 1, known: false });
    const rows = haulBetween(a, stockOf(st)).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "item", sign: 1, n: 2 });
  });
});

describe("growth", () => {
  test("XP shows as one row, a new level with the free points it gave, and the companion's level beside it", () => {
    const { st } = world();
    const a = stockOf(st);
    L.awardXp(st, [], L.xpToNext("F", 1) + 5);
    const rows = haulBetween(a, stockOf(st)).rows;
    expect(rows[0]).toEqual({ kind: "xp", n: L.xpToNext("F", 1) + 5 });
    const hero = rows.find((r) => r.kind === "level" && r.who === "hero") as any;
    expect(hero).toMatchObject({ level: 2, name: undefined });
    expect(hero.points).toBe(st.party.sheet.free - a.growth.get("hero")!.free);
    const mate = rows.find((r) => r.kind === "level" && r.who === c1(st).who) as any;
    expect(mate).toMatchObject({ level: 2, name: c1(st).name });
  });
  test("a new rank stands for its level", () => {
    const { st } = world();
    const a = stockOf(st);
    let n = 0;
    for (let l = 1; l <= L.RULES.levelsPerRank; l++) n += L.xpToNext("F", l);
    L.awardXp(st, [], n);
    const rows = haulBetween(a, stockOf(st), 20).rows;
    expect(rows.some((r) => r.kind === "rank" && r.who === "hero" && r.rank === "E")).toBe(true);
    expect(rows.some((r) => r.kind === "level" && r.who === "hero")).toBe(false);
  });
  test("a skill rank and a title each make a row; spending a free point makes none", () => {
    const { st } = world();
    const a = stockOf(st);
    const k = Object.keys(st.party.sheet.skills)[0];
    st.party.sheet.skills[k].rank += 1;
    st.party.feats = { won: 30 };
    const titles = L.heroTitles(st);
    const rows = haulBetween(a, stockOf(st), 50).rows;
    expect(rows).toContainEqual({ kind: "skill", who: "hero", name: undefined, skill: k, rank: st.party.sheet.skills[k].rank });
    for (const id of titles) expect(rows).toContainEqual({ kind: "title", who: "hero", name: undefined, id });
    expect(titles.length).toBeGreaterThan(0);
    st.party.sheet.free = 3;
    const b = stockOf(st);
    st.party.sheet.free = 2;
    expect(haulBetween(b, stockOf(st)).rows).toEqual([]);
  });
});
