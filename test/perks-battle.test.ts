import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

function field() {
  const b: any = B.createBattle({ seed: "perk-field", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [{ who: "a", type: "arch" }, { who: "b", type: "mage" }] }, deploy: false });
  b.blockers = {}; b.mud = []; b.holy = [];
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  const hero = B.unitById(b, "hero"), ally = B.unitById(b, "ally1"), mage = B.unitById(b, "ally2"), foe = B.unitById(b, "foe1"), foe2 = B.unitById(b, "foe2");
  Object.assign(hero, { gone: null, c: 3, r: 3 });
  Object.assign(foe, { gone: null, c: 4, r: 3 });
  Object.assign(ally, { gone: null, c: 1, r: 3 });
  Object.assign(mage, { gone: null, c: 1, r: 2 });
  Object.assign(foe2, { gone: null, c: 7, r: 6 });
  b.order = ["hero", "foe1", "ally1", "ally2", "foe2"]; b.turn = 0; b.phase = "fight";
  return { b, hero, ally, mage, foe, foe2 };
}
test("land and battle agree on every enabled battle perk id", () => {
  expect(Object.keys(B.BATTLE_PERKS).sort()).toEqual(L.PERKS.filter((p: any) => p.ready && p.kind === "passive" && p.where === "battle").map((p: any) => p.id).sort());
});
test("Duellist raises damage against a lone foe", () => {
  const { b, hero, foe } = field(); const before = B.preview(b, hero, foe).hi;
  hero.perks = ["duellist"]; expect(B.preview(b, hero, foe).hi).toBeGreaterThan(before);
});
test("Beast lore raises damage against a beast", () => {
  const { b, hero, foe } = field(); foe.beast = "wolf"; const before = B.preview(b, hero, foe).hi;
  hero.perks = ["beast_lore"]; expect(B.preview(b, hero, foe).hi).toBeGreaterThan(before);
});
test("Phalanx reduces damage beside another spear", () => {
  const { b, hero, foe, foe2 } = field(); foe.type = foe2.type = "spear"; Object.assign(foe2, { c: 5, r: 3 });
  const before = B.preview(b, hero, foe).hi; foe.perks = ["phalanx"];
  expect(B.preview(b, hero, foe).hi).toBeLessThan(before);
});
test("Steady aim raises hit chance only when stationary", () => {
  const { b, ally, foe } = field(); const before = B.preview(b, ally, foe).hit; ally.perks = ["steady_aim"];
  expect(B.preview(b, ally, foe).hit).toBeGreaterThan(before);
  expect(B.preview(b, ally, foe, { c: 1, r: 4 }).mods.map((m: any) => m.k)).not.toContain("steady_aim");
  ally.moved = true; expect(B.preview(b, ally, foe).hit).toBe(before - B.RULES.hit.onMove); // a bow that moved also loses its aim
});
test("Butcher increases predicted morale loss", () => {
  const { b, hero, foe } = field(); const before = B.preview(b, hero, foe).morale; hero.perks = ["butcher"];
  expect(B.preview(b, hero, foe).morale).toBe(before + B.RULES.perk.butcher);
});
test("Iron discipline cuts the morale damage of flanking", () => {
  const { b, hero, ally, foe } = field(); Object.assign(ally, { c: 5, r: 3 }); foe.cmd = true;
  const before = B.preview(b, hero, foe).morale; foe.perks = ["iron_discipline"];
  expect(B.preview(b, hero, foe).morale).toBeLessThan(before);
});
test("Quick draw adds initiative to a trained archer", () => {
  const sh = L.newSheet("hunter", { attrs: false }); sh.skills.bows.rank = 2; sh.perks = ["quick_draw"];
  const make = (sheet: any) => B.createBattle({ seed: "quick", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [{ type: "arch", sheet }] }, deploy: false });
  const a = make(null), b = make(sh);
  expect(B.unitById(b, "ally1").init).toBe(B.unitById(a, "ally1").init + B.RULES.perk.quickDraw);
});
test("Drill raises companions' initiative", () => {
  const sh = L.newSheet("sellsword", { attrs: false }); sh.skills.leadership = { rank: 2, marks: 8 }; sh.perks = ["drill"];
  const make = (sheet: any) => B.createBattle({ seed: "drill", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, sheet, companions: [{ type: "arch" }] }, deploy: false });
  expect(B.unitById(make(sh), "ally1").init).toBe(B.unitById(make(null), "ally1").init + B.RULES.perk.drill);
});
test("Unbreakable restores morale when the shield wall holder acts again", () => {
  const { b, hero, foe } = field(); hero.perks = ["unbreakable"]; hero.morale = 40; b.order = ["hero", "foe1"]; b.turn = 0;
  expect(B.act(b, { k: "ability" }).ok).toBe(true); expect(B.act(b, { k: "wait" }).ok).toBe(true);
  expect(hero.morale).toBe(45);
});
test("Inspiring extends a commander's aura to distance two", () => {
  const { b, hero, ally, foe } = field(); Object.assign(hero, { c: 1, r: 3, perks: ["inspiring"] }); Object.assign(ally, { c: 3, r: 3, morale: 30 });
  b.order = ["foe1", "ally1"]; b.turn = 0; B.act(b, { k: "wait" });
  expect(ally.morale).toBe(30 + hero.aura);
});
test("Riposte can answer a melee hit", () => {
  let seen = false;
  for (let i = 0; i < 100 && !seen; i++) {
    const { b, hero, foe } = field(); b.seed = `riposte${i}`; hero.perks = ["riposte"]; b.order = ["foe1", "hero"]; b.turn = 0;
    const out = B.act(b, { k: "strike", target: "hero" });
    seen = out.events.some((e: any) => e.k === "counter" && e.id === "hero" && e.perk === "riposte");
  }
  expect(seen).toBe(true);
});
test("Cleave can strike another adjacent foe after a kill", () => {
  let seen = false;
  for (let i = 0; i < 100 && !seen; i++) {
    const { b, hero, foe, foe2 } = field(); b.seed = `cleave${i}`; hero.perks = ["cleave"]; foe.pool = 1;
    Object.assign(foe2, { c: 3, r: 2 });
    const out = B.act(b, { k: "strike", target: "foe1" });
    seen = out.events.some((e: any) => e.k === "counter" && e.id === "hero" && e.target === "foe2" && e.perk === "cleave");
  }
  expect(seen).toBe(true);
});
test("Rally can bring back a routed ally", () => {
  let seen = false;
  for (let i = 0; i < 100 && !seen; i++) {
    const { b, hero, ally } = field(); b.seed = `rally${i}`; hero.perks = ["rally"]; Object.assign(ally, { c: 2, r: 2, gone: "rout" });
    b.order = ["foe1", "hero"]; b.turn = 0; B.act(b, { k: "wait" });
    seen = ally.gone === null;
  }
  expect(seen).toBe(true);
});

test("every enabled perk transfers from an eligible sheet and rejects an ineligible rank", () => {
  for (const [id, spec] of Object.entries(B.BATTLE_PERKS) as [string, any][]) {
    const type = spec.types[0];
    const sheet = L.newSheet("sellsword", { attrs: false });
    sheet.skills[spec.skill] = { rank: spec.rank, marks: 25 }; sheet.perks = [id];
    const make = () => B.createBattle({ seed: `transfer-${id}`, foe: { kind: "band", size: 6, strength: 6 }, party: { mod: 1, companions: [{ type, sheet }] }, deploy: false });
    expect(B.unitById(make(), "ally1").perks).toContain(id);
    sheet.skills[spec.skill].rank = spec.rank - 1;
    expect(B.unitById(make(), "ally1").perks || []).not.toContain(id);
  }
});

test("damage and morale passives work for either side", () => {
  const { b, hero, foe } = field();
  const before = B.preview(b, foe, hero);
  foe.perks = ["duellist", "butcher"];
  const after = B.preview(b, foe, hero);
  expect(after.hi).toBeGreaterThan(before.hi);
  expect(after.morale).toBeGreaterThan(before.morale);
});

test("foe sheets transfer eligible passives and affect their side", () => {
  const sheet = L.newSheet("sellsword", { attrs: false });
  sheet.skills.blades.rank = 4; sheet.perks = ["duellist"];
  const b = B.createBattle({ seed: "foe-sheet", foe: { kind: "band", size: 8, strength: 6, sheets: { foe1: sheet } }, party: { mod: 1 }, deploy: false });
  const foe = B.unitById(b, "foe1");
  expect(foe.perks).toContain("duellist");
  const hero = B.unitById(b, "hero");
  const enabled = B.preview(b, foe, hero).hi;
  delete foe.perks;
  expect(enabled).toBeGreaterThan(B.preview(b, foe, hero).hi);
});

test("malformed perk ids in an enemy sheet are ignored", () => {
  const sheet = { perks: ["__proto__", "constructor", {}, null], skills: {} };
  const b = B.createBattle({ seed: "bad-enemy-sheet", foe: { kind: "band", size: 8, strength: 6, sheets: { foe1: sheet } }, party: { mod: 1 }, deploy: false });
  expect(B.unitById(b, "foe1").perks).toBeUndefined();
});

test("enemy sheets cannot equip both passives from one pair", () => {
  const sheet = L.newSheet("sellsword", { attrs: false });
  sheet.skills.blades.rank = 2; sheet.perks = ["riposte", "cleave"];
  const b = B.createBattle({ seed: "enemy-pair", foe: { kind: "band", size: 8, strength: 6, sheets: { foe1: sheet } }, party: { mod: 1 }, deploy: false });
  expect(B.unitById(b, "foe1").perks).toEqual(["riposte"]);
});

test("a missing skill rank does not qualify for an otherwise valid perk", () => {
  const sheet = { perks: ["riposte"], skills: {} };
  const b = B.createBattle({ seed: "missing-rank", foe: { kind: "band", size: 8, strength: 6, sheets: { foe1: sheet } }, party: { mod: 1 }, deploy: false });
  expect(B.unitById(b, "foe1").perks).toBeUndefined();
});

test("Butcher changes actual morale loss by four on a hit", () => {
  let checked = false;
  for (let i = 0; i < 50 && !checked; i++) {
    const { b, hero } = field(); b.seed = `butcher-actual-${i}`;
    const other = JSON.parse(JSON.stringify(b));
    hero.perks = ["butcher"];
    const oldHit = B.act(other, { k: "strike", target: "foe1" }).events.find((e: any) => e.k === "hit" && e.id === "foe1");
    const newHit = B.act(b, { k: "strike", target: "foe1" }).events.find((e: any) => e.k === "hit" && e.id === "foe1");
    if (oldHit && newHit) { expect(newHit.morale).toBe(oldHit.morale + B.RULES.perk.butcher); checked = true; }
  }
  expect(checked).toBe(true);
});
test("Iron discipline reduces actual flank morale loss", () => {
  let checked = false;
  for (let i = 0; i < 50 && !checked; i++) {
    const { b, ally, foe } = field(); b.seed = `discipline-actual-${i}`; Object.assign(ally, { c: 5, r: 3 }); foe.cmd = true;
    const other = JSON.parse(JSON.stringify(b)); foe.perks = ["iron_discipline"];
    const oldHit = B.act(other, { k: "strike", target: "foe1" }).events.find((e: any) => e.k === "hit" && e.id === "foe1");
    const newHit = B.act(b, { k: "strike", target: "foe1" }).events.find((e: any) => e.k === "hit" && e.id === "foe1");
    if (oldHit && newHit) { expect(newHit.morale).toBeLessThan(oldHit.morale); checked = true; }
  }
  expect(checked).toBe(true);
});

test("land and battle agree on which perks work without a pick", () => {
  const lone = L.PERKS.filter((p: any) => p.ready && p.kind === "passive" && p.where === "battle" && !L.pairReady(p)).map((p: any) => p.id);
  expect([...B.LONE_PERKS].sort()).toEqual(lone.sort());
});

test("a lone perk reaches the figure by rank, with no pick", () => {
  const sheet = L.newSheet("sellsword", { attrs: false });
  const make = () => B.createBattle({ seed: "lone", foe: { kind: "band", size: 6, strength: 6 }, party: { mod: 1, sheet }, deploy: false });
  expect(B.unitById(make(), "hero").perks).toBeUndefined();
  sheet.skills.shields = { rank: 2, marks: 8 };
  expect(B.unitById(make(), "hero").perks).toBeUndefined(); // Bulwark pairs with Shield bearer: a pick
  sheet.skills.shields = { rank: 4, marks: 8 };
  expect(B.unitById(make(), "hero").perks).toBeUndefined(); // Unbreakable pairs with Cover the fallen: a pick
  sheet.skills.lore = { rank: 2, marks: 8 };
  expect(B.unitById(make(), "hero").perks).toEqual(["beast_lore"]);
});

// a foe walking up to a spear: the walk starts out of reach and ends beside it
function approach(perks: string[], pool?: number) {
  const f = field();
  f.hero.type = "spear"; f.hero.perks = perks; Object.assign(f.foe, { c: 7, r: 3 });
  if (pool !== undefined) f.foe.pool = pool;
  f.b.order = ["foe1", "hero"]; f.b.turn = 0;
  return f;
}
test("Long guard strikes a foe that steps into reach, once, on the way", () => {
  const plain = approach([]), guard = approach(["long_guard"]);
  expect(B.act(plain.b, { k: "move", c: 4, r: 3 }).events.map((e: any) => e.k)).toEqual(["move"]);
  const events = B.act(guard.b, { k: "move", c: 4, r: 3 }).events;
  expect(events.filter((e: any) => e.k === "counter" && e.perk === "long_guard").length).toBe(1);
  expect(B.activeUnit(guard.b).id).toBe("foe1"); // it survived, the turn is still its own
});
test("a walker felled by a long guard stops there and the turn passes on", () => {
  let seen = false;
  for (let i = 0; i < 100 && !seen; i++) {
    const { b, foe } = approach(["long_guard"], 1);
    b.seed = `felled${i}`;
    const events = B.act(b, { k: "move", c: 4, r: 3 }).events;
    if (foe.gone !== "fell") continue;
    seen = true;
    const move = events.find((e: any) => e.k === "move");
    expect(move.to).toEqual([foe.c, foe.r]);
    expect(B.dist(foe, B.unitById(b, "hero"))).toBe(B.RULES.types.spear.range);
    expect(B.activeUnit(b)?.id ?? null).not.toBe("foe1");
  }
  expect(seen).toBe(true);
});
test("Set for charge halves the flank bonus while the stance lasts, after the brace strike is spent", () => {
  const { b, hero, ally, foe } = field();
  foe.type = "spear"; foe.perks = ["set_for_charge"]; Object.assign(ally, { c: 5, r: 3 });
  const flank = () => B.preview(b, hero, foe).mods.find((m: any) => m.k === "flank").v;
  const before = flank();
  b.order = ["foe1", "hero"]; b.turn = 0;
  B.act(b, { k: "ability" });
  foe.braced = false;
  expect(flank()).toBe(Math.round(before / 2));
});
test("Bulwark's guard covers one adjacent ally", () => {
  const { b, hero, ally } = field();
  hero.perks = ["bulwark"]; Object.assign(ally, { c: 3, r: 2 });
  b.order = ["hero", "foe1"]; b.turn = 0;
  B.act(b, { k: "guard" });
  expect(ally.guard).toBe(true);
});
test("Warm hearth and Kindle show in the support preview and in the support itself", () => {
  const { b, hero, mage } = field();
  Object.assign(hero, { pool: Math.round(hero.per / 2), morale: 30 });
  Object.assign(mage, { c: 3, r: 2 });
  const plain = B.supportOf(mage, hero);
  for (const [perk, key, bonus] of [["warm_hearth", "heal", B.RULES.perk.warmHearth], ["kindle", "morale", B.RULES.perk.kindle]] as const) {
    mage.perks = [perk];
    expect(B.supportOf(mage, hero)[key]).toBe(plain[key] + bonus);
  }
  const give = B.supportOf(mage, hero), pool = hero.pool;
  b.order = ["ally2", "foe1"]; b.turn = 0;
  const healed = B.act(b, { k: "ability", target: "hero" }).events.find((e: any) => e.k === "heal");
  expect(healed.n).toBe(Math.round(give.heal));
  expect(hero.pool).toBe(pool + give.heal);
});
