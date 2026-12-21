// Foes' attributes, armour, resistances and weak spots: what land sends, what the battle makes of it, and
// what a blow of each kind does against it.
import { describe, expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const pack = (family: string, strength = 7, party: any = {}) =>
  B.createBattle({ seed: "f", ground: ".", foe: { kind: "beasts", strength, family, creatures: (L as any).creaturesOf(family) }, party, deploy: false });
const them = (b: any) => b.units.filter((u: any) => u.side === "them");
const sword = { skill: "blades", atk: 1, armour: 0, attr: {} };
const mace = { skill: "maces", atk: 1, armour: 0, attr: {} };

describe("the catalogue's numbers", () => {
  test("every creature has a sheet, an armour tier and levels on known damage kinds, and its multipliers follow Endurance and Might", () => {
    const { CREATURES, RULES } = L as any;
    for (const [id, c] of Object.entries(CREATURES) as [string, any][]) {
      for (const a of ["mig", "agi", "end", "wit", "pre", "wil"]) {
        expect(c.attrs[a]).toBeGreaterThanOrEqual(1);
        expect(c.attrs[a]).toBeLessThanOrEqual(10);
      }
      expect(c.armour).toBeGreaterThanOrEqual(0);
      expect(c.armour).toBeLessThan(B.RULES.armour.cut.length);
      for (const [k, v] of Object.entries(c.resist) as [string, number][]) {
        expect(B.DAMAGE_KINDS).toContain(k);
        expect([-1, 1, 2]).toContain(v);
      }
      expect(c.hp).toBeCloseTo(1 + RULES.beastAttr * (c.attrs.end - 3));
      expect(c.atk).toBeCloseTo(1 + RULES.beastAttr * (c.attrs.mig - 3));
      const family = Object.entries(L.PACKS).find(([, ids]) => (ids as string[]).includes(id))![0];
      const sent = (L as any).creaturesOf(family);
      const mine = [sent.many, sent.big].find((y: any) => y.id === id);
      expect(mine).toEqual({ id, hp: c.hp, atk: c.atk, attrs: c.attrs, armour: c.armour, resist: c.resist, skills: c.skills });
    }
  });
  test("every kind of weapon and school deals a kind of damage", () => {
    for (const skill of Object.keys(B.GEAR_TYPES)) expect(B.DAMAGE_KINDS).toContain(B.SKILL_DAMAGE[skill]);
    for (const type of B.TYPE_IDS) expect(B.DAMAGE_KINDS).toContain(B.TYPE_DAMAGE[type]);
    for (const k of B.MAGIC_KINDS) expect(B.DAMAGE_KINDS).toContain(k);
  });
});

describe("what the battle makes of a creature", () => {
  test("armour, Agility, Will and resistances reach the figures; a pack sent without numbers is the plain one of before", () => {
    const golems = them(pack("golems"));
    const golem = golems.find((u: any) => u.beast === "golem");
    const G = (L as any).CREATURES.golem;
    expect(golem.armour).toBe(G.armour);
    expect(golem.agi).toBe(G.attrs.agi - 3);
    expect(golem.wil).toBe(G.attrs.wil - 3);
    expect(golem.res).toEqual(G.resist);
    expect(golem.morale).toBe(B.RULES.morale.start + 3 * (G.attrs.wil - 3));
    const plain = them(B.createBattle({ seed: "f", ground: ".", foe: { kind: "beasts", strength: 7, family: "golems" }, party: {}, deploy: false }));
    for (const u of plain) {
      expect(u.armour).toBeUndefined();
      expect(u.res).toBeUndefined();
      expect(u.agi).toBe(0);
    }
  });
  test("an absurd entry is clamped", () => {
    const wild = { id: "wolf", hp: 1, atk: 1, attrs: { agi: 99, wil: -5 }, armour: 40, resist: { cut: 9, fire: -9, nonsense: 2 } };
    const b = B.createBattle({ seed: "f", ground: ".", foe: { kind: "beasts", strength: 7, family: "wolves", creatures: { many: wild, big: wild } }, party: {}, deploy: false });
    const u = them(b)[1];
    expect(u.agi).toBe(7);
    expect(u.wil).toBe(-2);
    expect(u.armour).toBe(B.RULES.armour.cut.length - 1);
    expect(u.res).toEqual({ cut: 2, fire: -1 });
  });
  test("a band's men wear more as its strength grows, the line and the leader more than archers", () => {
    expect(B.bandArmour(3, "line", false)).toBe(1);
    expect(B.bandArmour(3, "arch", false)).toBe(0);
    expect(B.bandArmour(12, "line", true)).toBeGreaterThan(B.bandArmour(6, "line", true));
    const band = them(B.createBattle({ seed: "f", ground: ".", foe: { kind: "band", size: 8, strength: 9 }, party: {}, deploy: false }));
    for (const u of band) expect(u.armour).toBe(B.bandArmour(9, u.type, u.cmd));
  });
});

describe("a blow against armour, resistances and weak spots", () => {
  const blowAt = (family: string, gear: any, creature: string, companions: any[] = []) => {
    const b: any = pack(family, 7, { mod: 1, gear, companions });
    const t = them(b).find((u: any) => u.beast === creature);
    const hero = B.unitById(b, "hero");
    t.c = hero.c + 1;
    t.r = hero.r;
    return { b, hero, t, p: B.preview(b, hero, t, null, "strike") };
  };
  test("the held weapon gives the blow its kind; a mace finds a golem's weak spot, a sword its resistance", () => {
    const withMace = blowAt("golems", mace, "golem");
    const withSword = blowAt("golems", sword, "golem");
    expect(withMace.hero.dmg).toBe("crush");
    expect(withSword.hero.dmg).toBe("cut");
    expect(withMace.p.mods.some((m: any) => m.k === "weak" && m.v === 30)).toBe(true);
    expect(withSword.p.mods.some((m: any) => m.k === "resist" && m.v === -30)).toBe(true);
    expect(withMace.p.dmg).toBeCloseTo(withSword.p.dmg * (1.3 / 0.7), 5);
    // armour is the party's scale: the golem's tier cuts every blow
    expect(withSword.p.factor).toBeCloseTo(1 - B.RULES.armour.cut[(L as any).CREATURES.golem.armour]);
  });
  test("an aimed shot finds the gap of a foe's armour, as it does ours", () => {
    const { b, hero, t } = blowAt("golems", sword, "golem");
    expect(B.preview(b, hero, t, null, "aimed").factor).toBeGreaterThan(B.preview(b, hero, t, null, "strike").factor);
  });
  test("a spell is turned by Will and a school's weak spot, and a burning cell hurts a creature that fears fire more", () => {
    const b: any = pack("golems", 7, { mod: 1 });
    const mage = { ...B.unitById(b, "hero"), id: "m", type: "mage", dmg: "curses" };
    const golem = them(b).find((u: any) => u.beast === "golem");
    const p = B.preview(b, mage, golem, null, "strike");
    const G = (L as any).CREATURES.golem;
    expect(p.mods.find((m: any) => m.k === "will").v).toBe(-Math.round(Math.min((G.attrs.wil - 3) * B.RULES.resist.wil, B.RULES.resist.wilMax) * 100));
    expect(p.mods.find((m: any) => m.k === "resist").v).toBe(-55);
    expect(B.spellWill({ wil: 0 })).toBe(1);
    expect(B.spellWill({ wil: -2 })).toBeCloseTo(1 + 2 * B.RULES.resist.wil);
    // every wolf stands in fire; the first whose turn starts takes the burn, a third more than a man would
    const wolves: any = pack("wolves", 4, { mod: 1 });
    for (const w of them(wolves)) wolves.fire = { ...(wolves.fire || {}), [B.key(w.c, w.r)]: 99 };
    const before = Object.fromEntries(them(wolves).map((w: any) => [w.id, w.pool]));
    // the turn in hand started before the fire; the next foe whose turn starts takes it
    B.act(wolves, { k: "wait" });
    for (let i = 0; i < 12 && B.activeUnit(wolves)?.side !== "them"; i++) B.act(wolves, { k: "wait" });
    const burnt = B.activeUnit(wolves);
    expect(burnt.side).toBe("them");
    expect(before[burnt.id] - burnt.pool).toBe(Math.round(B.RULES.fire.dmg * B.RULES.resist.mul[-1]));
  });
});
