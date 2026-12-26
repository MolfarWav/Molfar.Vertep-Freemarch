import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";

// The quick fight's foe modifier: a pack's creatures and the damage the party deals against them.
const F = L.RULES.quickFoes;
const hunter = () => ({ type: "arch", sheet: L.newSheet("hunter", { attrs: false }) });
const witch = (skill?: string) => ({ type: "mage", sheet: L.newSheet("witch", { attrs: false }), ...(skill ? { gear: { skill, atk: 1, armour: 0, attr: {} } } : {}) });
const weapon = (base: string) => L.gearOf({ ...(L.startKit("sellsword") as any), worn: { ...(L.startKit("sellsword") as any).worn, weapon: { id: "w", base, q: 1, known: true } } });
const party = (hero: any, mates = [hunter(), witch()]) => [{ sheet: L.newSheet("sellsword", { attrs: false }), gear: hero, type: "line" }, ...mates.map((m: any) => ({ sheet: m.sheet, gear: m.gear, type: m.type }))];

test("the copies in land agree with the battle plugin", () => {
  expect(L.QUICK_SKILL_DAMAGE).toEqual(B.SKILL_DAMAGE);
  expect(L.QUICK_TYPE_DAMAGE).toEqual(B.TYPE_DAMAGE);
  for (const id of Object.keys(F.family)) expect(L.FAMILIES).toContain(id);
});

test("a figure deals the damage the battle gives it", () => {
  for (const base of ["sword", "mace", "spear"]) {
    const gear = weapon(base);
    const companions = [{ who: "n1", name: "A", ...hunter() }, { who: "n2", name: "B", ...witch("fire") }];
    const b: any = B.createBattle({ seed: "qf", ground: ".", foe: { kind: "band", size: 6, strength: 6 }, party: { mod: 1, sheet: L.newSheet("sellsword", { attrs: false }), gear, companions } });
    const ours = b.units.filter((u: any) => u.side === "us");
    const figs = party(gear, companions);
    expect(ours.map((u: any) => u.dmg || B.TYPE_DAMAGE[u.type])).toEqual(figs.map((f) => L.figureDamage(f.gear, f.type)));
  }
});

test("bands of men and unknown foes add nothing", () => {
  expect(L.foeFightParts(party(weapon("sword")), { kind: "band" })).toEqual({ gain: 0, kinds: [], mod: 0 });
  expect(L.foeFightParts(party(weapon("sword")), null)).toEqual({ gain: 0, kinds: [], mod: 0 });
  // an unknown family is read as wolves, as the battle reads it
  expect(L.foeFightParts(party(weapon("sword")), { kind: "beasts", family: "dragons" })).toEqual(L.foeFightParts(party(weapon("sword")), { kind: "beasts", family: "wolves" }));
});

test("weak spots raise the gain and resistances lower it", () => {
  const of = (hero: string, family: string, mates?: any[]) => L.foeFightParts(party(weapon(hero), mates), { kind: "beasts", family });
  // the dead: crush is a weak spot, pierce a strong resistance (the archer's arrows meet it too)
  const dead = of("sword", "dead");
  expect(dead.kinds).toEqual([{ kind: "cut", gain: 0 }, { kind: "pierce", gain: F.kind.arch.much }, { kind: "arcana", gain: 0 }]);
  expect(of("mace", "dead").gain - dead.gain).toBe(F.kind.lead.weak);
  expect(of("spear", "dead").gain - dead.gain).toBe(F.kind.lead.much);
  // golems: a sword's cut is resisted, a mace's crush finds the weak spot
  expect(of("mace", "golems").gain - of("sword", "golems").gain).toBe(F.kind.lead.weak - F.kind.lead.resist);
  // a companion's school counts at the companions' weight
  expect(of("sword", "spiders", [hunter(), witch("fire")]).gain - of("sword", "spiders").gain).toBe(F.kind.mage.weak);
  expect(of("sword", "vermin", [hunter(), witch("curses")]).gain - of("sword", "vermin").gain).toBe(F.kind.mage.resist);
  // a companion with a spear in hand weighs more than an archer whose arrows meet the same hide
  const spearman = { type: "spear", sheet: L.newSheet("sellsword", { attrs: false }) };
  expect(of("sword", "dead", [spearman, witch()]).kinds[1]).toEqual({ kind: "pierce", gain: F.kind.mates.much });
  expect(F.kind.mates.much).toBeLessThan(F.kind.arch.much);
  expect(F.kind.lead.weak).toBeGreaterThan(0);
  expect(F.kind.lead.resist).toBeLessThan(0);
  expect(F.kind.lead.much).toBeLessThan(F.kind.lead.resist);
});

test("a led pack weighs its big one by its share, as the battle builds it", () => {
  const spear = party(weapon("spear"));
  // wolves: the wolf takes a spear as anything else, the bear resists it
  const at = (strength: number, count?: number) => L.foeFightParts(spear, { kind: "beasts", family: "wolves", strength, ...(count ? { count } : {}) }).kinds[0].gain;
  expect(at(5)).toBe(0);
  expect(at(7)).toBeCloseTo(L.QUICK_BEAR * F.kind.lead.resist, 5);
  // a few met on the road are all of the many kind
  expect(at(7, 2)).toBe(0);
  expect(L.QUICK_BEAR).toBe(B.RULES.beast.bear);
});

test("the gain becomes a modifier, rounded and capped", () => {
  for (const family of L.FAMILIES) for (const hero of ["sword", "mace", "spear"]) {
    const p = L.foeFightParts(party(weapon(hero)), { kind: "beasts", family, strength: 7 });
    expect(p.mod).toBe(Math.max(-F.cap, Math.min(F.cap, Math.round(p.gain / F.perMod))) || 0);
  }
  // nothing to the plain party against wolves: the quick fight was fitted against them
  for (const strength of [4, 7]) expect(L.foeFightParts(party(weapon("sword")), { kind: "beasts", family: "wolves", strength }).mod).toBe(0);
  // the plain party: easier against the dead, harder against mythic beasts; a mace turns golems, a spear the dead
  const mod = (hero: string, family: string) => L.foeFightParts(party(weapon(hero)), { kind: "beasts", family, strength: 7 }).mod;
  expect(mod("sword", "dead")).toBeGreaterThan(0);
  expect(mod("sword", "mythic")).toBeLessThan(0);
  expect(mod("mace", "golems")).toBeGreaterThan(mod("sword", "golems"));
  expect(mod("spear", "dead")).toBeLessThan(mod("sword", "dead"));
});

test("the quick fight and its odds hold the foe modifier", () => {
  const st: any = L.newWorld({ seed: "quick-foes" }).state;
  st.pause = { kind: "band", t: 0 };
  expect(L.foeFightMod(st)).toBe(0);
  st.pause = { kind: "beasts", t: 0, strength: 6, family: "wolves", count: 3 };
  const wolves = L.quickFightMod(st, 6);
  expect(L.foeFightMod(st)).toBe(L.foeFightParts(L.perkFightFigures(st), { kind: "beasts", family: "wolves", strength: 6, count: 3 }).mod);
  const seen = new Set<number>();
  for (const family of L.FAMILIES) {
    st.pause.family = family;
    const mod = L.foeFightMod(st);
    seen.add(mod);
    expect(mod).toBe(L.foeFightParts(L.perkFightFigures(st), { kind: "beasts", family, strength: 6, count: 3 }).mod);
    expect(L.quickFightMod(st, 6) - wolves).toBe(mod - L.foeFightParts(L.perkFightFigures(st), { kind: "beasts", family: "wolves", strength: 6, count: 3 }).mod);
    expect(L.fightOdds(st, 6)).toEqual(L.bandOdds(L.quickFightMod(st, 6)));
  }
  // the families do not all give the same odds any more
  expect(seen.size).toBeGreaterThan(1);
  // a pause without a family is wolves, as the battle reads it
  delete st.pause.family;
  expect(L.quickFightMod(st, 6)).toBe(wolves);
});
