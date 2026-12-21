// Base magic: the six schools' spells at ranks 1 to 3 on the grid. A spell is a battle active of a magic
// school, a mage's only, run through the creature actives' path (`spell` holds their fields); ally spells heal and cheer.
import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const SCHOOLS = ["fire", "water", "earth", "air", "curses", "arcana"];
const STAFF = { skill: "arcana", atk: 1 };

// An open field: the hero at (3,3), a foe three cells away at (6,3), an ally beside the hero, the rest off the field.
function field(skills: Record<string, number>, gear: any = STAFF) {
  const sh = L.newSheet("witch", { attrs: false });
  for (const [k, r] of Object.entries(skills)) sh.skills[k] = { rank: r, marks: 40 };
  const b: any = B.createBattle({ seed: "spell-field", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, sheet: sh, gear, companions: [{ who: "a", type: "line" }] }, deploy: false });
  b.blockers = {}; b.mud = []; b.holy = []; b.fire = {};
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  const hero = B.unitById(b, "hero"), ally = B.unitById(b, "ally1"), foe = B.unitById(b, "foe1"), foe2 = B.unitById(b, "foe2");
  Object.assign(hero, { gone: null, c: 3, r: 3 });
  Object.assign(foe, { gone: null, c: 6, r: 3 });
  Object.assign(ally, { gone: null, c: 2, r: 3 });
  Object.assign(foe2, { gone: null, c: 8, r: 6 });
  b.order = ["hero", "foe1", "ally1", "foe2"]; b.turn = 0; b.phase = "fight";
  return { b, hero, ally, foe, foe2 };
}
const spells = () => Object.entries(B.BATTLE_ACTIVES).filter(([, a]: any) => a.spell) as [string, any][];

test("every school has a spell at ranks 1, 2 and 3 (Arcana's third is Ward), a mage's only", () => {
  for (const s of SCHOOLS) {
    const ranks = spells().filter(([, a]) => a.skill === s).map(([, a]) => a.rank).sort();
    expect(ranks).toEqual(s === "arcana" ? [1, 2] : [1, 2, 3]);
  }
  expect(B.BATTLE_ACTIVES.ward.skill).toBe("arcana");
  for (const [, a] of spells()) {
    expect(a.types).toEqual(["mage"]);
    if (a.spell.blow) expect(B.MAGIC_KINDS).toContain(a.spell.kind);
  }
});

test("a staff in hand keeps every school's spells; a sword makes a line figure with none", () => {
  const skills = { fire: 1, water: 2, arcana: 1 };
  const { hero } = field(skills);
  expect(hero.type).toBe("mage");
  expect(Object.keys(hero.skills).sort()).toEqual(["arcane_bolt", "fire_bolt", "frost_bind", "frost_shard"]);
  expect(field(skills, { skill: "blades", atk: 1 }).hero.skills).toBeUndefined();
});

test("a blow spell strikes a foe within three cells with its own kind of damage", () => {
  const { b, hero, foe } = field({ fire: 1 });
  expect(B.skillTargets(b, hero, "fire_bolt")).toEqual(["foe1"]);
  const before = foe.pool;
  const r: any = B.act(b, { k: "skill", id: "fire_bolt", target: "foe1" });
  expect(r.ok).toBe(true);
  expect(hero.skills.fire_bolt).toBe(1);
  const hit = r.events.find((e: any) => e.k === "hit" || e.k === "miss");
  expect(hit).toBeDefined();
  if (hit.k === "hit") expect(foe.pool).toBeLessThan(before);
  expect(hero.dmg).toBe("arcana"); // the staff's own kind is back after the spell
  // out of reach: four cells
  const far = field({ fire: 1 });
  Object.assign(far.foe, { c: 7, r: 3 });
  expect(B.skillTargets(far.b, far.hero, "fire_bolt")).toEqual([]);
});

test("Frost bind pins on a hit, Shatter takes a tier of armour, Fireball sets the cell burning", () => {
  for (let i = 0; i < 20; i++) {
    const { b, foe } = field({ water: 2 });
    b.seed = `bind-${i}`;
    const r: any = B.act(b, { k: "skill", id: "frost_bind", target: "foe1" });
    if (r.events.some((e: any) => e.k === "hit")) { if (!foe.gone) expect(foe.pinned).toBe(true); break; }
  }
  for (let i = 0; i < 20; i++) {
    const { b, foe } = field({ earth: 2 });
    b.seed = `shatter-${i}`;
    foe.armour = 2;
    const r: any = B.act(b, { k: "skill", id: "shatter", target: "foe1" });
    if (r.events.some((e: any) => e.k === "hit")) { if (!foe.gone) expect(foe.armour).toBe(1); break; }
  }
  const { b, foe } = field({ fire: 2 });
  const at = B.key(foe.c, foe.r);
  B.act(b, { k: "skill", id: "fireball", target: "foe1" });
  expect(b.fire[at]).toBeTruthy();
});

test("Dread shakes every foe within three cells; Will takes some of it off", () => {
  const { b, foe, foe2 } = field({ curses: 3 });
  foe.morale = 80; foe.wil = 0; foe2.morale = 80;
  expect(B.skillTargets(b, B.unitById(b, "hero"), "dread")).toBeNull();
  expect(B.act(b, { k: "skill", id: "dread" }).ok).toBe(true);
  expect(foe.morale).toBe(80 - B.RULES.creature.roar);
  expect(foe2.morale).toBe(80); // five cells away
});

test("ally spells heal a hurt ally and lift morale, within what is lost", () => {
  const { b, hero, ally } = field({ water: 3, arcana: 2 });
  ally.pool = Math.round(ally.per * ally.count * 0.5);
  ally.morale = 50;
  expect(B.skillTargets(b, hero, "healing_tide")).toContain("ally1");
  const gift = B.spellGift(B.BATTLE_ACTIVES.healing_tide.spell, ally);
  const pool = ally.pool;
  expect(B.act(b, { k: "skill", id: "healing_tide", target: "ally1" }).ok).toBe(true);
  expect(ally.pool).toBe(pool + gift.heal);
  expect(ally.morale).toBe(55);
  // a whole, steady ally is no target
  const whole = field({ arcana: 2 });
  whole.ally.morale = 100;
  expect(B.skillTargets(whole.b, whole.hero, "hearth_glow")).not.toContain("ally1");
});

test("the code that steers a mage casts its spells", () => {
  let cast = 0;
  for (let i = 0; i < 12; i++) {
    const { b } = field({ fire: 1, air: 2 });
    b.seed = `steer-${i}`;
    const plan: any = B.planTurn(b);
    if (plan?.action?.k === "skill" && B.BATTLE_ACTIVES[plan.action.id]?.spell) cast++;
  }
  expect(cast).toBeGreaterThan(0);
});

test("a whole battle with a caster on our side ends without errors", () => {
  const sh = L.newSheet("witch", { attrs: false });
  for (const k of SCHOOLS) sh.skills[k] = { rank: 3, marks: 40 };
  const b: any = B.createBattle({ seed: "spell-run", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, sheet: sh, gear: STAFF, companions: [{ who: "a", type: "line" }] }, deploy: false });
  let guard = 0;
  let spells = 0;
  while (b.phase !== "over" && guard++ < 2000) {
    for (const e of B.autoTurn(b) || []) if (e.k === "skill" && B.BATTLE_ACTIVES[e.skill]?.spell) spells++;
  }
  expect(b.phase).toBe("over");
  expect(spells).toBeGreaterThan(0);
});
