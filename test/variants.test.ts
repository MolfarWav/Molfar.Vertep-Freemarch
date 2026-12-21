// Variants: names with their own numbers (every base has at least ten names; each fits some quality tiers; each is a
// sidegrade; a look's numbers reach the fight, the weight, the price and the healing).
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const ITEM_IDS = Object.keys(L.ITEMS);
const variants = Object.entries(L.VARIANTS) as [string, any][];
const namesOf = (base: string) => [
  ...(Object.values(L.LOOKS) as any[]).filter((l) => l.base === base && l.name).map((l) => l.name.en),
  ...variants.filter(([, v]) => v.base === base).map(([, v]) => v.name.en),
];
const world = (seed = "variants") => L.newWorld({ seed }).state as any;

describe("the table", () => {
  test("every base has at least ten names, each in both languages, none twice", () => {
    for (const base of ITEM_IDS) {
      const names = namesOf(base);
      expect(names.length, base).toBeGreaterThanOrEqual(10);
      expect(new Set(names).size, base).toBe(names.length);
    }
    for (const [id, v] of variants) {
      expect(L.ITEMS[v.base as keyof typeof L.ITEMS], id).toBeDefined();
      expect(!!v.name.en && !!v.name.uk, id).toBe(true);
      expect(v.qs.length, id).toBeGreaterThan(0);
      for (const q of v.qs) expect([0, 1, 2, 3], id).toContain(q);
    }
    const uk = variants.map(([, v]) => `${v.base}:${v.name.uk}`);
    expect(new Set(uk).size).toBe(uk.length);
  });
  test("every base and quality has at least three named looks to draw from", () => {
    for (const base of ITEM_IDS) for (let q = 0; q < 4; q++) {
      const fits = [...Object.keys(L.LOOKS), ...Object.keys(L.VARIANTS)].filter((id) => {
        const l = L.lookEntry(id) as any;
        return l.name && l.base === base && (l.qs ? l.qs.includes(q) : l.q === q);
      });
      expect(fits.length, `${base} ${q}`).toBeGreaterThanOrEqual(3);
    }
  });
  test("the numbers differ within a base, stay small, and never break a profile's keys", () => {
    const keys = new Set(["atk", "armour", "weight", "value", "heal", "attr"]);
    for (const [name, m] of Object.entries(L.VARIANT_MODS) as [string, any][]) {
      for (const k of Object.keys(m)) expect(keys.has(k), `${name}.${k}`).toBe(true);
      expect(Math.abs(m.atk || 0), name).toBeLessThanOrEqual(0.1);
      expect(Math.abs(m.armour || 0), name).toBeLessThanOrEqual(1);
      expect(Math.abs(m.weight || 0), name).toBeLessThanOrEqual(2);
      expect(Math.abs(m.heal || 0), name).toBeLessThanOrEqual(0.1);
      expect(m.value || 1, name).toBeGreaterThanOrEqual(0.7);
      expect(m.value || 1, name).toBeLessThanOrEqual(1.5);
      for (const [a, n] of Object.entries(m.attr || {})) {
        expect(L.ATTRS, name).toContain(a);
        expect(Math.abs(n as number), name).toBeLessThanOrEqual(1);
      }
    }
    for (const base of ITEM_IDS) {
      const sig = new Set([...variants.filter(([, v]) => v.base === base).map(([, v]) => JSON.stringify(v.mods)),
        ...(Object.values(L.LOOKS) as any[]).filter((l) => l.base === base && l.name).map((l) => JSON.stringify(l.mods))]);
      expect(sig.size, base).toBeGreaterThanOrEqual(3);
    }
  });
  test("every named armour picture has numbers", () => {
    for (const [id, l] of Object.entries(L.LOOKS) as [string, any][]) if (l.name) expect(l.mods, id).toBeTruthy();
  });
});

describe("what a look does", () => {
  const knife = (look?: string, q = 2) => ({ id: "k", base: "knife", q, known: true, ...(look ? { look } : {}) });
  test("an item with no look is what its base and quality say, as before", () => {
    const Q = L.RULES.items.quality;
    for (const base of ITEM_IDS) for (let q = 0; q < 4; q++) {
      const s = L.itemStats({ base, q } as any);
      const it = (L.ITEMS as any)[base], e = it.effects;
      expect(s.atk, base).toBe(e.atk ? e.atk * Q.mul[q] : null);
      expect(s.armour, base).toBe(e.armour ? Math.max(0, e.armour + Q.add[q]) : null);
      expect(s.weight, base).toBe(it.weight);
      expect(s.value, base).toBe(it.value * Q.mul[q]);
    }
  });
  test("a keen knife hits harder and costs more; a boot dagger is lighter and adds agility", () => {
    const plain = L.itemStats(knife());
    const keen = L.itemStats(knife("knife:hunting-knife"));
    expect(keen.atk!).toBeCloseTo(plain.atk! * 1.06, 10);
    expect(keen.value).toBeCloseTo(plain.value * 1.15, 10);
    const light = L.itemStats(knife("knife:boot-dagger"));
    expect(light.weight).toBe(plain.weight - 1 > 0 ? plain.weight - 1 : 0.5);
    expect(light.attr).toEqual({ agi: 1 });
  });
  test("the fight, the load and the price all read the look", () => {
    const st = world();
    const kit = st.party.kit;
    const base = L.gearOf(kit);
    kit.worn.weapon = { id: "w1", base: "sword", q: 2, known: true };
    const plain = L.gearOf(kit).atk;
    kit.worn.weapon = { id: "w1", base: "sword", q: 2, known: true, look: "sword:knight-s-arming-sword" };
    expect(L.gearOf(kit).atk).toBeCloseTo(plain * 1.06, 10);
    expect(L.gearOf(kit).atk).not.toBe(base.atk);
    kit.worn.weapon = { id: "w1", base: "axe", q: 2, known: true, look: "axe:broad-axe" };
    const load = L.kitLoad(kit);
    kit.worn.weapon = { id: "w1", base: "axe", q: 2, known: true };
    expect(load - L.kitLoad(kit)).toBe(2);
  });
  test("a worn variant adds its attribute points and moves armour by its profile", () => {
    const st = world();
    const kit = st.party.kit;
    kit.worn.boots = { id: "b1", base: "boots", q: 1, known: true };
    const plain = L.gearOf(kit);
    kit.worn.boots = { id: "b1", base: "boots", q: 1, known: true, look: "boots:short-boots" };
    expect(L.gearOf(kit).attr.agi).toBe((plain.attr.agi || 0) + 1);
    kit.worn.helmet = { id: "h1", base: "helmet", q: 1, known: true, look: "helmet:kettle-hat" };
    expect(L.gearOf(kit).armour).toBe(plain.armour + L.itemStats(kit.worn.helmet).armour!);
    expect(L.itemStats(kit.worn.helmet).armour).toBe(L.itemStats({ base: "helmet", q: 1 } as any).armour! + 1);
  });
  test("a potent draught heals more than a weak one", () => {
    const heal = (look: string) => {
      const st = world();
      st.party.hpMax = 100;
      st.party.hp = 1;
      st.party.kit.bag.push({ id: "d1", base: "draught", q: 0, known: true, look });
      return (L.useItem(st, "d1") as any).events[0].n;
    };
    expect(heal("draught:honeyed-draught")).toBeGreaterThan(heal("draught:cloudy-tonic"));
  });
  test("a look names an item only at its own quality, and the title is its own name", () => {
    expect(L.itemTitle("knife", 2, "en", "knife:hunting-knife")).toBe("Hunting knife");
    expect(L.itemTitle("knife", 2, "uk", "knife:hunting-knife")).toBe("Мисливський ніж");
    expect(L.itemTitle("knife", 0, "en", "knife:hunting-knife")).toBe("Brigand's Knife");
    expect(L.cleanKit({ v: 1, worn: {}, belt: [], bag: [{ id: "a1", base: "knife", q: 0, known: true, look: "knife:hunting-knife" }] }, world().party.sheet)!.bag[0].look).toBeUndefined();
  });
});

describe("how an item gets its look", () => {
  test("a granted item gets one that fits, the same one for the same id and seed", () => {
    const give = (seed: string) => {
      const st = world(seed);
      L.grantItem(st, [], { id: "it9", base: "sword", q: 1, known: true });
      return st.party.kit.bag.at(-1);
    };
    const a = give("one"), b = give("one");
    expect(a.look).toBeDefined();
    expect(b.look).toBe(a.look);
    expect(L.lookEntry(a.look)).toMatchObject({ base: "sword" });
    const seen = new Set<string>();
    for (let n = 0; n < 40; n++) {
      const st = world("many");
      L.grantItem(st, [], { id: `it${n}`, base: "sword", q: 1, known: true });
      seen.add(st.party.kit.bag.at(-1).look);
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
  test("the title names the item once it is known, and not before", () => {
    const st = world();
    const events: any[] = [];
    L.grantItem(st, events, { id: "it9", base: "sword", q: 1, known: false });
    expect(L.eventText(st, events[0], "en")).toBe("You received an unidentified item.");
    expect(st.party.kit.bag.at(-1).look).toBeDefined();
  });

  // Measured with scripts/simulate-variants.ts: in a fight a point of Endurance is worth about ten points of
  // win rate and a point of Will nothing, so a name that gives Endurance must be dear; and what a consumable heals must not
  // grow faster than what it costs (food and drink heal little, so their steps are small).
  test("a name that gives Endurance costs at least 40% more, and healing grows no faster than the price", () => {
    for (const [id, v] of variants) {
      if (v.mods?.attr?.end > 0) expect(v.mods.value ?? 1, id).toBeGreaterThanOrEqual(1.4);
      if (!(v.mods?.heal > 0)) continue;
      for (const q of v.qs) {
        const plain = L.itemStats({ id: "x", base: v.base, q, known: true } as any);
        const s = L.itemStats({ id: "x", base: v.base, q, known: true, look: id } as any);
        expect(s.heal / plain.heal, `${id} at ${q}`).toBeLessThanOrEqual((s.value / plain.value) * 1.1);
      }
    }
  });
});
