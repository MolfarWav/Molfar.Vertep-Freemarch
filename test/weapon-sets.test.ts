// Weapon sets, the archer's close blow and the second weapon in the off hand.
import { describe, expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const item = (id: string, base: string, q = 1) => ({ id, base, q, known: true });
function world(seed = "sets") {
  const { state, grid } = L.newWorld({ seed });
  return { state: state as any, grid };
}
const sheet = (attrs?: Record<string, number>) => {
  const s: any = L.newSheet("sellsword", { attrs: false });
  if (attrs) s.attrs = { ...s.attrs, ...attrs };
  return s;
};
// a kit from worn slots (set slots included), its first set's gear and the other sets
function kitOf(worn: Record<string, string>) {
  const kit: any = L.emptyKit();
  for (const [slot, base] of Object.entries(worn)) kit.worn[slot] = item(`t${slot}`, base);
  return kit;
}
const party = (kit: any, more: any = {}) => ({ mod: 1, sheet: sheet(more.attrs), gear: L.gearOf(kit), sets: L.setsOf(kit), companions: [], ...more.party });
// a battle in the fight phase with the hero at (c, r), one foe squad at (fc, fr), the hero to act
function duel(kit: any, at: [number, number], foeAt: [number, number], more: any = {}) {
  const b: any = B.createBattle({ seed: more.seed || "sets", foe: { kind: "band", size: 1, strength: 6, count: 1 }, party: party(kit, more) });
  B.autoDeploy(b);
  B.startBattle(b);
  const hero = B.unitById(b, "hero");
  const foe = b.units.find((u: any) => u.side === "them");
  for (const u of b.units) if (u !== hero && u !== foe) u.gone = "fled";
  [hero.c, hero.r] = at;
  [foe.c, foe.r] = foeAt;
  b.turn = b.order.indexOf("hero");
  delete b.bonus;
  return { b, hero, foe };
}

describe("weapon sets in the kit", () => {
  test("an empty kit has slots for the second and third sets", () => {
    const kit: any = L.emptyKit();
    for (const s of L.SET_SLOTS) expect(kit.worn[s]).toBeNull();
    expect(L.slotKind("offhand3")).toBe("offhand");
    expect(L.slotSet("weapon2")).toBe(2);
    expect(L.slotSet("weapon")).toBe(1);
  });
  test("equipping into another set, a two-handed weapon clearing that set's off hand only", () => {
    const { state: st } = world();
    st.party.kit.bag.push(item("k1", "knife"), item("b1", "bow"), item("s1", "shield"));
    expect(L.equipItem(st, "k1", "offhand2").ok).toBe(true);
    expect(L.equipItem(st, "s1", "offhand").ok).toBe(true);
    expect(L.equipItem(st, "b1", "weapon2").ok).toBe(true);
    const w = st.party.kit.worn;
    expect(w.weapon2.base).toBe("bow");
    expect(w.offhand2).toBeNull();
    expect(w.offhand.base).toBe("shield");
    expect(st.party.kit.bag.map((i: any) => i.id)).toContain("k1");
    expect(L.equipItem(st, "k1", "offhand2")).toMatchObject({ ok: false, error: "two_handed" });
    expect(L.equipItem(st, "k1", "armour2" as any)).toMatchObject({ ok: false, error: "wrong_slot" });
    expect(L.unequipSlot(st, "weapon2").ok).toBe(true);
    expect(st.party.kit.worn.weapon2).toBeNull();
  });
  test("the other sets weigh and survive a snapshot; an old kit reads as one set", () => {
    const kit = kitOf({ weapon: "sword", weapon2: "bow", offhand3: "shield" });
    expect(L.kitLoad(kit)).toBe(3 + 3 + 5);
    const clean: any = L.cleanKit(JSON.parse(JSON.stringify(kit)), sheet());
    expect(clean.worn.weapon2.base).toBe("bow");
    expect(clean.worn.offhand3.base).toBe("shield");
    const old: any = { v: 1, worn: { weapon: item("a", "sword") }, belt: [], bag: [] };
    const read: any = L.cleanKit(old, sheet());
    expect(read.worn.weapon.base).toBe("sword");
    expect(read.worn.weapon2).toBeNull();
    expect(L.setsOf(read)).toEqual([]);
    // a two-handed weapon in a set pushes that set's off hand to the bag
    const bad: any = L.cleanKit({ v: 1, worn: { weapon3: item("c", "crossbow"), offhand3: item("d", "knife") }, belt: [], bag: [] }, sheet());
    expect(bad.worn.offhand3).toBeNull();
    expect(bad.bag.map((i: any) => i.id)).toEqual(["d"]);
  });
  test("swapSet makes another set the first", () => {
    const { state: st } = world();
    st.party.kit.worn.weapon2 = item("b2", "bow");
    st.party.kit.worn.offhand = item("s2", "shield");
    expect(L.swapSet(st, 2).ok).toBe(true);
    const w = st.party.kit.worn;
    expect([w.weapon.base, w.offhand, w.weapon2.base, w.offhand2.base]).toEqual(["bow", null, "sword", "shield"]);
    expect(L.swapSet(st, 3)).toMatchObject({ ok: false, error: "no_item" });
    expect(L.partyOf(st).sets.map((s: any) => [s.set, s.skill])).toEqual([[2, "blades"]]);
  });
  test("gearOf names an off-hand weapon beside a one-handed one, not beside nothing or a shield", () => {
    expect(L.gearOf(kitOf({ weapon: "knife", offhand: "sword" })).off).toEqual({ skill: "blades", atk: 1 });
    expect(L.gearOf(kitOf({ offhand: "knife" })).off).toBeUndefined();
    expect(L.gearOf(kitOf({ weapon: "sword", offhand: "shield" })).off).toBeUndefined();
    expect(L.gearOf(kitOf({ weapon2: "knife", offhand2: "knife" }), 2).off).toEqual({ skill: "knives", atk: 1 });
  });
  test("the quick fight takes the best set against a pack", () => {
    const bowOnly = L.foeFightParts([{ gear: L.gearOf(kitOf({ weapon: "bow" })), sets: [], type: "line" }], { kind: "beasts", family: "dead", strength: 6 });
    const withMace = L.foeFightParts([{ gear: L.gearOf(kitOf({ weapon: "bow" })), sets: L.setsOf(kitOf({ weapon: "bow", weapon2: "mace" })), type: "line" }], { kind: "beasts", family: "dead", strength: 6 });
    expect(bowOnly.kinds[0].kind).toBe("pierce");
    expect(withMace.kinds[0].kind).toBe("crush");
    expect(withMace.gain).toBeGreaterThan(bowOnly.gain);
  });
});

describe("switching sets in a battle", () => {
  const kit = () => kitOf({ weapon: "bow", weapon2: "sword", offhand2: "shield" });
  test("the hero carries every set; a switch takes the move and changes the figure", () => {
    const { b, hero, foe } = duel(kit(), [3, 3], [4, 3]);
    expect(hero.type).toBe("arch");
    expect(hero.kits.map((k: any) => [k.set, k.type])).toEqual([[1, "arch"], [2, "line"]]);
    const r = B.act(b, { k: "swap", set: 1 });
    expect(r.ok).toBe(true);
    expect(r.events[0]).toMatchObject({ k: "swap", id: "hero", set: 1, type: "line" });
    expect(B.activeUnit(b).id).toBe("hero");
    expect(hero.type).toBe("line");
    expect(hero.dmg).toBe("cut");
    expect(hero.armour).toBe(B.armourTier(1));
    expect(B.act(b, { k: "move", c: 2, r: 3 }).ok).toBe(false);
    expect(B.act(b, { k: "swap", set: 0 }).ok).toBe(false);
    expect(B.act(b, { k: "strike", target: foe.id }).ok).toBe(true);
  });
  test("a figure that walked cannot switch", () => {
    const { b } = duel(kit(), [2, 3], [6, 3]);
    expect(B.act(b, { k: "move", c: 3, r: 3 }).ok).toBe(true);
    expect(B.act(b, { k: "swap", set: 1 })).toMatchObject({ ok: false, error: "moved" });
  });
  test("a shot after a switch is no shot on the move", () => {
    const { b, hero, foe } = duel(kitOf({ weapon: "sword", weapon2: "bow" }), [2, 3], [5, 3]);
    B.act(b, { k: "swap", set: 1 });
    expect(hero.type).toBe("arch");
    expect(B.preview(b, hero, foe).mods.map((m: any) => m.k)).not.toContain("on_move");
  });
  test("against a foe that shrugs off arrows the code switches to the mace, and the mace trains", () => {
    const { b, hero, foe } = duel(kitOf({ weapon: "bow", weapon2: "mace" }), [3, 3], [4, 3]);
    foe.res = { pierce: 2, crush: -1 };
    const plan: any = B.planTurn(b);
    expect(plan.action).toEqual({ k: "swap", set: 1 });
    B.act(b, plan.action);
    const next: any = B.planTurn(b);
    expect(next.move).toBeNull();
    expect(next.action).toMatchObject({ k: "strike", target: foe.id });
    B.act(b, next.action);
    expect(hero.used).toEqual(["maces"]);
  });
  test("a whole battle by code runs with sets", () => {
    const b: any = B.createBattle({ seed: "sets-auto", foe: { kind: "band", size: 6, strength: 6 }, party: party(kit()) });
    B.autoBattle(b);
    expect(b.phase).toBe("over");
  });
});

describe("the close blow", () => {
  test("an archer with no set for close work hits an adjacent foe crushing, without the point-blank penalty", () => {
    const { b, hero, foe } = duel(kitOf({ weapon: "bow" }), [3, 3], [4, 3]);
    expect(B.closeBlow(hero)).toBe(true);
    const shot = B.preview(b, hero, foe, null, "strike");
    const blow = B.preview(b, hero, foe, null, "close");
    expect(shot.mods.map((m: any) => m.k)).toContain("close");
    expect(blow.mods.map((m: any) => m.k)).not.toContain("close");
    expect(blow.hit).toBe(shot.hit + B.RULES.hit.close);
    expect(blow.dmg).toBeCloseTo(shot.dmg * B.RULES.closeBlow.mul);
    const r = B.act(b, { k: "strike", target: foe.id, close: true });
    expect(r.ok).toBe(true);
    expect(r.events[0]).toMatchObject({ k: "strike", close: true });
    expect(hero.used).toEqual(["brawl"]);
    expect(B.outcomeOf(b).used).toEqual({ hero: ["brawl"] });
  });
  test("no close blow from two cells, or with a melee set to switch to", () => {
    const far = duel(kitOf({ weapon: "bow" }), [3, 3], [5, 3]);
    expect(B.act(far.b, { k: "strike", target: far.foe.id, close: true }).ok).toBe(false);
    const armed = duel(kitOf({ weapon: "bow", weapon2: "knife" }), [3, 3], [4, 3]);
    expect(B.closeBlow(armed.hero)).toBe(false);
    expect(B.act(armed.b, { k: "strike", target: armed.foe.id, close: true }).ok).toBe(false);
  });
  test("a riposte answers a close blow, not a shot", () => {
    const { b, hero, foe } = duel(kitOf({ weapon: "bow" }), [3, 3], [4, 3]);
    foe.perks = ["riposte"];
    let answered = 0;
    for (let i = 0; i < 40; i++) {
      const c = JSON.parse(JSON.stringify(b));
      c.rngN = i;
      const ev = B.act(c, { k: "strike", target: foe.id, close: true }).events;
      if (ev.some((e: any) => e.k === "counter" && e.perk === "riposte")) answered++;
      const c2 = JSON.parse(JSON.stringify(b));
      c2.rngN = i;
      expect(B.act(c2, { k: "strike", target: foe.id }).events.some((e: any) => e.perk === "riposte")).toBe(false);
    }
    expect(answered).toBeGreaterThan(0);
    expect(hero.type).toBe("arch");
  });
});

describe("the second weapon in the off hand", () => {
  test("knife and knife strike twice; the second is weaker and less sure", () => {
    const { b, hero, foe } = duel(kitOf({ weapon: "knife", offhand: "knife" }), [3, 3], [4, 3]);
    expect(hero.off).toMatchObject({ dmg: "pierce", skill: "knives" });
    const main = B.preview(b, hero, foe, null, "strike");
    const off = B.preview(b, hero, foe, null, "off");
    expect(off.dmg).toBeCloseTo(main.dmg * B.RULES.offhand.factor);
    expect(off.mods).toContainEqual({ k: "offhand", v: -B.RULES.offhand.hit });
    foe.pool = 1000;
    foe.per = 1000;
    const ev = B.act(b, { k: "strike", target: foe.id }).events;
    expect(ev.some((e: any) => e.k === "offhand" && e.id === "hero")).toBe(true);
  });
  test("Agility over the start cuts the penalty, down to none", () => {
    const hit = (agi: number) => {
      const { b, hero, foe } = duel(kitOf({ weapon: "sword", offhand: "knife" }), [3, 3], [4, 3], { attrs: { agi } });
      return B.preview(b, hero, foe, null, "off").mods.find((m: any) => m.k === "offhand")?.v ?? 0;
    };
    const O = B.RULES.offhand;
    expect(hit(3)).toBe(-O.hit);
    expect(hit(5)).toBe(-(O.hit - 2 * O.agiStep));
    expect(hit(10)).toBe(0);
  });
  test("the off-hand strike deals its own weapon's kind and trains its skill", () => {
    const { b, hero, foe } = duel(kitOf({ weapon: "sword", offhand: "club" }), [3, 3], [4, 3]);
    expect(hero.off.dmg).toBe("crush");
    foe.pool = 1000;
    foe.per = 1000;
    B.act(b, { k: "strike", target: foe.id });
    expect(B.outcomeOf(b).used).toEqual({ hero: ["maces"] });
  });
  test("no second strike with a shield, a spear in the main hand or a reaction", () => {
    expect(duel(kitOf({ weapon: "sword", offhand: "shield" }), [3, 3], [4, 3]).hero.off).toBeUndefined();
    expect(duel(kitOf({ weapon: "spear", offhand: "knife" }), [3, 3], [4, 3]).hero.off).toBeUndefined();
  });
  test("land marks what else struck", () => {
    const { state, grid } = world("used-marks");
    state.pause = { kind: "beasts", t: 1, strength: 4, family: "wolves" };
    L.resolveBattle(state, grid, { band: "full", hero: 1, used: { hero: ["maces", "brawl", "nonsense"] } });
    expect(state.party.sheet.skills.maces.marks).toBe(1);
    expect(state.party.sheet.skills.brawl.marks).toBe(1);
  });
});

describe("Twin blades (a knives perk)", () => {
  const withKnives = (rank: number) => {
    const s: any = L.newSheet("sellsword", { attrs: false });
    s.skills.knives = { rank, marks: 0 };
    return s;
  };
  const offHit = (worn: Record<string, string>, rank: number) => {
    const kit = kitOf(worn);
    const b: any = B.createBattle({ seed: "twin", foe: { kind: "band", size: 1, strength: 6, count: 1 }, party: { mod: 1, sheet: withKnives(rank), gear: L.gearOf(kit), companions: [] } });
    B.autoDeploy(b);
    B.startBattle(b);
    const hero = B.unitById(b, "hero");
    const foe = b.units.find((u: any) => u.side === "them");
    [hero.c, hero.r] = [3, 3];
    [foe.c, foe.r] = [4, 3];
    return { hero, v: B.preview(b, hero, foe, null, "off").mods.find((m: any) => m.k === "offhand")?.v ?? 0 };
  };
  test("at knives rank 2 the off-hand penalty is smaller, with the knife in either hand", () => {
    expect(offHit({ weapon: "sword", offhand: "knife" }, 1).v).toBe(-B.RULES.offhand.hit);
    const main = offHit({ weapon: "sword", offhand: "knife" }, 2);
    expect(main.hero.perks).toContain("twin_blades");
    expect(main.v).toBe(-(B.RULES.offhand.hit - B.RULES.perk.twinBlades));
    expect(offHit({ weapon: "knife", offhand: "knife" }, 2).v).toBe(-(B.RULES.offhand.hit - B.RULES.perk.twinBlades));
  });
  test("it rests without a second weapon", () => {
    expect(offHit({ weapon: "sword", offhand: "shield" }, 2).hero.perks || []).not.toContain("twin_blades");
  });
});
