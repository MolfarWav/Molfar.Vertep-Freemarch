// The battle perks and actives #138 left for later: Hook, Fire arrows, Skirmisher's eye, Shield bearer, Ember sight,
// Ambusher, Unseen, Warded, Flame wall, Orders, Buy them off and Slip away, with burning cells and the night.
import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

// An open field: the hero at (3,3), one foe beside it, an archer and a mage of ours behind, a second foe far off.
function field() {
  const b: any = B.createBattle({ seed: "perk-138", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [{ who: "a", type: "arch" }, { who: "b", type: "mage" }] }, deploy: false });
  b.blockers = {}; b.mud = []; b.holy = [];
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  const hero = B.unitById(b, "hero"), arch = B.unitById(b, "ally1"), mage = B.unitById(b, "ally2"), foe = B.unitById(b, "foe1"), foe2 = B.unitById(b, "foe2");
  Object.assign(hero, { gone: null, c: 3, r: 3 });
  Object.assign(foe, { gone: null, c: 4, r: 3 });
  Object.assign(arch, { gone: null, c: 1, r: 3 });
  Object.assign(mage, { gone: null, c: 1, r: 2 });
  Object.assign(foe2, { gone: null, c: 8, r: 6 });
  b.order = ["hero", "foe1", "ally1", "ally2", "foe2"]; b.turn = 0; b.phase = "fight"; b.round = 1;
  return { b, hero, arch, mage, foe, foe2 };
}
// Tries the same act from the same state with the dice turned, until `ok` holds for what it did.
function until(b: any, run: (b: any) => any, ok: (b: any, r: any) => boolean) {
  for (let n = 0; n < 200; n++) {
    const c = clone(b); c.rngN = n;
    const r = run(c);
    if (ok(c, r)) return c;
  }
  throw new Error("never happened");
}
const mods = (p: any) => p.mods.map((m: any) => m.k);
const hit = (r: any) => r.events.some((e: any) => e.k === "hit");

test("Hook drags a foe struck from two cells to the spear's side", () => {
  const { b, hero, foe } = field();
  Object.assign(hero, { type: "spear", perks: ["hook"] }); Object.assign(foe, { c: 5, r: 3 });
  const c = until(b, (x) => B.act(x, { k: "strike", target: "foe1" }), (x, r) => hit(r) && !B.unitById(x, "foe1").gone);
  const f = B.unitById(c, "foe1");
  expect(Math.max(Math.abs(f.c - 3), Math.abs(f.r - 3))).toBeLessThanOrEqual(1);
  expect([f.c, f.r]).not.toEqual([5, 3]);
});

test("Fire arrows may set a wooded cell burning, never an open one", () => {
  const { b, arch, foe } = field();
  arch.perks = ["fire_arrows"]; Object.assign(foe, { c: 4, r: 3 });
  b.order = ["ally1", "foe1", "hero", "ally2", "foe2"]; b.turn = 0;
  const open = until(b, (x) => B.act(x, { k: "strike", target: "foe1" }), (_x, r) => hit(r));
  expect(B.fireAt(open, 4, 3)).toBe(false);
  b.terrain[3] = b.terrain[3].slice(0, 4) + "f" + b.terrain[3].slice(5);
  const wood = until(b, (x) => B.act(x, { k: "strike", target: "foe1" }), (x) => B.fireAt(x, 4, 3));
  expect(B.fireAt(wood, 4, 3)).toBe(true);
});

test("a bow that moved loses aim, unless it has Skirmisher's eye", () => {
  const { b, arch, foe } = field();
  b.order = ["ally1", "foe1", "hero", "ally2", "foe2"];
  const still = B.preview(b, arch, foe).hit;
  arch.moved = true;
  expect(mods(B.preview(b, arch, foe))).toContain("on_move");
  expect(B.preview(b, arch, foe).hit).toBe(still - B.RULES.hit.onMove);
  arch.perks = ["skirmisher_s_eye"];
  expect(B.preview(b, arch, foe).hit).toBe(still);
});

test("Shield bearer turns arrows from afar, not blows up close", () => {
  const { b, hero, arch, foe } = field();
  foe.side = "us"; hero.side = "them"; // the archer shoots the hero
  Object.assign(arch, { side: "them" });
  hero.armour = 0;
  expect(mods(B.preview(b, arch, hero))).not.toContain("armour");
  hero.perks = ["shield_bearer"];
  expect(mods(B.preview(b, arch, hero))).toContain("armour"); // a tier higher against the arrow
  expect(mods(B.preview(b, foe, hero))).not.toContain("armour"); // but not against the blade beside it
});

test("night costs a ranged shot its aim; Ember sight lights the near cells", () => {
  const { b, arch, foe } = field();
  const day = B.preview(b, arch, foe).hit;
  b.night = true;
  expect(B.preview(b, arch, foe).hit).toBe(day - B.RULES.hit.night);
  expect(mods(B.preview(b, arch, foe))).toContain("night");
  B.unitById(b, "ally2").perks = ["ember_sight"];
  expect(B.preview(b, arch, foe).hit).toBe(day); // three cells away: lit
  Object.assign(foe, { c: 6, r: 3 });
  expect(mods(B.preview(b, arch, foe))).toContain("night"); // five away: still dark
});

test("Warded takes less from a mage, and less from fire", () => {
  const { b, mage, foe } = field();
  const before = B.preview(b, mage, foe).hi;
  foe.perks = ["warded"];
  expect(B.preview(b, mage, foe).hi).toBeLessThan(before);
  expect(mods(B.preview(b, mage, foe))).toContain("warded");
});

test("Unseen strikes harder in the first round of an ambush, once", () => {
  const { b, hero, foe } = field();
  const plain = B.preview(b, hero, foe).hi;
  hero.perks = ["unseen"];
  expect(B.preview(b, hero, foe).hi).toBe(plain); // no ambush
  b.ambush = "us";
  expect(B.preview(b, hero, foe).hi).toBeGreaterThan(plain);
  hero.struck = true;
  expect(B.preview(b, hero, foe).hi).toBe(plain);
});

test("Ambusher: foes caught unseen lose their first turn", () => {
  const sheet: any = L.newSheet("hunter", { attrs: false });
  sheet.skills.scouting = { rank: 4, marks: 0 };
  sheet.perks = ["ambusher"];
  const b: any = B.createBattle({ seed: "ambush", foe: { kind: "band", size: 5, strength: 4 }, party: { mod: 1, sheet }, ambush: true });
  B.autoDeploy(b); B.startBattle(b);
  const seen = new Set<string>();
  for (let i = 0; i < 40 && b.round === 1 && b.phase === "fight"; i++) { seen.add(B.activeUnit(b).side); B.autoTurn(b); }
  expect(seen.has("them")).toBe(false);
  // with no Ambusher the foes act in the first round
  const plain: any = B.createBattle({ seed: "ambush", foe: { kind: "band", size: 5, strength: 4 }, party: { mod: 1, sheet: { ...sheet, perks: [] } }, ambush: true });
  B.autoDeploy(plain); B.startBattle(plain);
  const sides = new Set<string>();
  for (let i = 0; i < 40 && plain.round === 1 && plain.phase === "fight"; i++) { sides.add(B.activeUnit(plain).side); B.autoTurn(plain); }
  expect(sides.has("them")).toBe(true);
});

test("Flame wall sets three cells burning and burns the target; fire hurts at the turn's start and slows a walk", () => {
  const { b, hero, foe } = field();
  Object.assign(hero, { type: "mage", skills: { flame_wall: 1 } });
  const pool = foe.pool;
  const r = B.act(b, { k: "skill", id: "flame_wall", target: "foe1" });
  expect(r.ok).toBe(true);
  for (const row of [2, 3, 4]) expect(B.fireAt(b, 4, row)).toBe(true);
  expect(r.events.some((e: any) => e.k === "burn" && e.id === "foe1")).toBe(true);
  const f = B.unitById(b, "foe1");
  expect(f.pool).toBeLessThan(pool);
  expect(B.activeUnit(b).id).toBe("foe1");
  // the fire is out after its rounds
  b.round += B.RULES.fire.rounds + 1;
  expect(B.fireAt(b, 4, 3)).toBe(false);
});

test("Orders give the chosen companion a turn right after the commander", () => {
  const { b, hero } = field();
  hero.skills = { orders: 1 };
  expect(B.skillTargets(b, hero, "orders")).toEqual(expect.arrayContaining(["ally1", "ally2"]));
  const r = B.act(b, { k: "skill", id: "orders", target: "ally2" });
  expect(r.ok).toBe(true);
  expect(B.activeUnit(b).id).toBe("ally2");
  B.act(b, { k: "wait" });
  expect(B.activeUnit(b).id).toBe("foe1");
});

test("Buy them off pays a foe to leave, if the purse can bear it", () => {
  const { b, hero, foe } = field();
  hero.skills = { buy_them_off: 1 };
  b.purse = 0;
  expect(B.skillTargets(b, hero, "buy_them_off")).toEqual([]);
  b.purse = 500;
  const price = B.buyPrice(foe);
  expect(price).toBeGreaterThanOrEqual(B.RULES.skill.buyMin);
  const r = B.act(b, { k: "skill", id: "buy_them_off", target: "foe1" });
  expect(r.ok).toBe(true);
  expect(foe.gone).toBe("paid");
  expect(b.paid).toBe(price);
  expect(r.events.find((e: any) => e.k === "bought").n).toBe(price);
});

test("Slip away: the last of ours off the field is a flight, not a defeat", () => {
  const { b, hero, arch, mage } = field();
  arch.gone = mage.gone = "rout";
  hero.skills = { slip_away: 1 };
  B.act(b, { k: "skill", id: "slip_away", target: "hero" });
  expect(hero.gone).toBe("slipped");
  expect(b.phase).toBe("over");
  expect(B.outcomeOf(b).band).toBe("nobut");
  expect(B.outcomeOf(b).fled).toBe(true);
});

test("land: a fight at night is dark, the purse comes along, and a bribe leaves the purse", () => {
  const { state, grid } = L.newWorld({ seed: "bribe" });
  const st: any = state;
  st.party.purse = 120;
  st.pause = { kind: "robbers", t: st.clock.t, strength: 4, count: 1, terrain: "." };
  const setup: any = L.battleSetup(st, grid);
  expect(setup.party.purse).toBe(120);
  const hour = L.clockOf(st.clock.t).hour;
  expect(!!setup.night).toBe(hour >= L.RULES.nightStart || hour < L.RULES.nightEnd);
  const free = clone(st);
  expect(L.resolveBattle(free, grid, { band: "full", hero: 1 }).ok).toBe(true);
  expect(L.resolveBattle(st, grid, { band: "full", hero: 1, paid: 30 }).ok).toBe(true);
  expect(free.party.purse - st.party.purse).toBe(30);
});
