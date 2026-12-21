import { describe, expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";
import figures from "../src/ui/art/battle-figures.json";
import { strings } from "../src/lib/strings";

// the game clock starts at 06:00
const DAY = 6 * 60; // noon
const NIGHT = 17 * 60; // 23:00
const many = (t: number, strength: number) => {
  const n: Record<string, number> = {};
  for (let i = 0; i < 2000; i++) {
    const f = (L as any).foeFamily(`s${i}`, t, strength);
    n[f] = (n[f] || 0) + 1;
  }
  return n;
};
const fight = (family: string | undefined, strength: number) =>
  (B as any).createBattle({ seed: "s", ground: ".", foe: { kind: "beasts", strength, family }, party: {}, deploy: false }).units.filter((u: any) => u.side === "them");

describe("the packs of wild things", () => {
  test("the dead walk only at night; every pack appears only inside its strength band", () => {
    expect(many(DAY, 4).dead).toBeUndefined();
    expect(Object.keys(many(DAY, 1)).sort()).toEqual(["boars", "vermin", "wolves"]);
    expect(Object.keys(many(DAY, 4)).sort()).toEqual(["boars", "folk", "goblins", "spiders", "vermin", "wolves"]);
    expect(Object.keys(many(DAY, 8)).sort()).toEqual(Object.keys((L as any).PACKS).filter((f) => f !== "dead").sort());
    expect(Object.keys(many(NIGHT, 8)).sort()).toEqual([...(L as any).FAMILIES].sort());
    expect(Object.keys(many(DAY, 12)).sort()).not.toContain("vermin");
    const n = many(DAY, 4);
    expect(n.wolves).toBeGreaterThan(700);
    expect(n.wolves).toBeGreaterThan(Math.max(n.boars, n.goblins, n.vermin, n.spiders, n.folk));
  });
  test("a pack's creatures carry numbers the battle clamps, and with every multiplier 1 the fight is the same", () => {
    const plain = (units: any[]) => units.map(({ beast, fam, mv, ...u }) => u); // the pace is the creature's own (BEAST_MOVE)
    for (const strength of [3, 5, 8]) {
      const wolves = fight("wolves", strength);
      for (const family of ["wolves", "boars", "vermin", "dead", "monsters"]) expect(plain(fight(family, strength))).toEqual(plain(wolves));
    }
    expect(fight("dead", 8).map((u: any) => u.beast)).toEqual(["dead", "dead", "dead", "dead"]);
    expect(fight("wolves", 8).map((u: any) => u.beast)).toEqual(["bear", "wolf", "wolf", "wolf"]);
    expect(fight("goblins", 8).map((u: any) => u.beast)).toEqual(["goblin-chief", "goblin", "goblin", "goblin"]);
    // a meeting saved before there were families
    expect(fight(undefined, 8).map((u: any) => u.beast)).toEqual(["bear", "wolf", "wolf", "wolf"]);
  });
  test("what the land plugin sends scales the numbers by the creature, and an absurd entry is clamped", () => {
    const sent = (family: string, strength: number, creatures: any) =>
      (B as any).createBattle({ seed: "s", ground: ".", foe: { kind: "beasts", strength, family, creatures }, party: {}, deploy: false }).units.filter((u: any) => u.side === "them");
    const hp = (units: any[]) => units.reduce((n, u) => n + u.pool, 0);
    const base = sent("wolves", 5, (L as any).creaturesOf("wolves"));
    const goblins = sent("goblins", 5, (L as any).creaturesOf("goblins"));
    const golems = sent("golems", 5, (L as any).creaturesOf("golems"));
    expect(hp(goblins)).toBeLessThan(hp(base));
    expect(hp(golems)).toBeGreaterThan(hp(base));
    const wild = sent("wolves", 5, { many: { id: "wolf", hp: 50, atk: -3 }, big: { id: "bear", hp: 0, atk: 99 } });
    // against the plain wolves: a creature's skills cost it health, and the absurd entry has none
    const c = (L as any).creaturesOf("wolves");
    const plain = sent("wolves", 5, { many: { ...c.many, skills: [] }, big: { ...c.big, skills: [] } });
    expect(hp(wild)).toBeLessThanOrEqual(hp(plain) * 1.61);
    expect(hp(wild)).toBeGreaterThan(0);
  });
  test("the catalogue is whole: ranks, multipliers, pictures, names in both languages and trophies that exist", () => {
    const { CREATURES, PACKS, FAMILIES, ITEMS, creaturesOf } = L as any;
    expect(Object.keys(PACKS).sort()).toEqual([...FAMILIES].sort());
    const pools = (figures as any).figures as Record<string, number[][]>;
    for (const [id, c] of Object.entries(CREATURES) as [string, any][]) {
      expect(["F", "E", "D", "C", "B"]).toContain(c.rank);
      expect(c.hp).toBeGreaterThanOrEqual(0.6);
      expect(c.hp).toBeLessThanOrEqual(1.6);
      expect(c.atk).toBeGreaterThanOrEqual(0.6);
      expect(c.atk).toBeLessThanOrEqual(1.6);
      expect(pools[`beast-${id}`] || pools[`beast-${id}-big`]).toBeTruthy();
      for (const lang of ["en", "uk"] as const) expect(strings[lang][`battle.beast.${id}`]).toBeTruthy();
      for (const base of c.trophy) expect(ITEMS[base]?.slot).toBe("goods");
    }
    for (const [family, ids] of Object.entries(PACKS) as [string, string[]][]) {
      for (const id of ids) expect(CREATURES[id]).toBeTruthy();
      expect(creaturesOf(family).many.id).toBe(ids[0]);
      expect(creaturesOf(family).big.id).toBe(ids[1]);
    }
  });
});
