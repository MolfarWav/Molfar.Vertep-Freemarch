import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";

// The quick fight counts what the party wears: the weapons in hand, whole or broken, and the armour.
const G = L.RULES.quickGear;
const kitOf = (worn: Record<string, any>) => {
  const kit: any = L.startKit("sellsword");
  for (const [slot, x] of Object.entries(worn)) kit.worn[slot] = { id: slot, q: 1, known: true, ...x };
  return kit;
};
const figure = (worn: Record<string, any>) => ({ sheet: L.newSheet("sellsword", { attrs: false }), gear: L.gearOf(kitOf(worn)), type: "line" });
const FULL = { armour: { base: "plate" }, helmet: { base: "helmet" }, gloves: { base: "gloves" } };

describe("the quick fight's gear modifier", () => {
  test("the armour table is the battle's own", () => {
    expect(L.QUICK_ARMOUR).toEqual(B.RULES.armour);
    expect(L.armourCut(0)).toBe(0);
    expect(L.armourCut(40)).toBe(Math.max(...B.RULES.armour.cut));
  });
  test("a plain whole sword and no armour is nothing; armour and a better weapon add", () => {
    expect(L.gearFightParts([figure({})])).toEqual({ gain: 0, mod: 0 });
    expect(L.gearFightParts([figure(FULL)]).gain).toBeCloseTo(0.3 * G.cut, 5);
    const good = figure({ weapon: { base: "greatsword", q: 3 } });
    expect(good.gear.atk).toBeGreaterThan(1.2);
    expect(L.gearFightParts([good]).gain).toBeCloseTo((good.gear.atk - 1) * G.atk.lead, 1);
    // the same sword in a companion's hands weighs less
    expect(L.gearFightParts([figure({}), good]).gain).toBeCloseTo((good.gear.atk - 1) * G.atk.mates, 1);
    // a party in full armour: held to the cap
    const many = Array.from({ length: 12 }, () => figure({ ...FULL, weapon: { base: "greatsword", q: 3 } }));
    expect(L.gearFightParts(many).mod).toBe(G.cap);
  });
  test("a broken weapon costs, whatever it was, and broken armour stops nothing", () => {
    for (const base of ["sword", "club", "greatsword", "knuckles"]) {
      const broken = figure({ weapon: { base, hp: 0 } });
      expect(broken.gear.atk).toBeCloseTo(L.RULES.items.wear.brokenAtk, 5);
      expect(broken.gear.atk).toBeLessThan(figure({ weapon: { base } }).gear.atk);
      expect(L.gearFightParts([broken]).mod).toBe(-1);
    }
    expect(L.gearFightParts([figure({ armour: { base: "plate", hp: 0 } })]).gain).toBe(0);
    // and on the grid too
    const at = (hp: number) => (B.createBattle({ seed: "broken", ground: ".", foe: { kind: "band", size: 6, strength: 6 }, party: { mod: 1, ...figure({ weapon: { base: "sword", hp } }), companions: [] }, deploy: false }) as any).units.find((u: any) => u.hero).pw;
    expect(at(0)).toBeLessThan(at(100));
  });
  test("the quick fight, its odds and the encounter's number hold it, against men and beasts", () => {
    const st: any = L.newWorld({ seed: "quick-gear" }).state;
    for (const pause of [{ kind: "band", t: 0 }, { kind: "beasts", t: 0, strength: 6, family: "wolves", count: 3 }]) {
      st.pause = pause;
      st.party.kit = kitOf({});
      const whole = L.quickFightMod(st, 6);
      expect(L.gearFightMod(st)).toBe(0);
      st.party.kit = kitOf({ weapon: { base: "sword", hp: 0 } });
      expect(L.gearFightMod(st)).toBe(-1);
      expect(L.quickFightMod(st, 6)).toBe(whole - 1);
      expect(L.fightOdds(st, 6)).toEqual(L.bandOdds(whole - 1));
    }
  });
  test("a named monster at the head of a pack makes the quick fight harder", () => {
    const st: any = L.newWorld({ seed: "quick-named" }).state;
    const ps = { kind: "beasts", strength: 9, family: "wolves", t: 0 };
    let named = 0;
    while (!L.namedMonster(st, { ...ps, t: named })) named++;
    let plain = 0;
    while (L.namedMonster(st, { ...ps, t: plain })) plain++;
    const at = (t: number) => { st.pause = { ...ps, t }; return L.foeFightMod(st); };
    expect(at(named)).toBe(at(plain) - 1);
  });
});
