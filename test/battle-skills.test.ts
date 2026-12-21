import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

test("land and battle agree on every ready active", () => {
  // the battle's actives are the ready actives that are used in a battle; the world's are used from the Hero screen
  expect(Object.keys(B.BATTLE_ACTIVES).sort()).toEqual(L.PERKS.filter((p: any) => p.ready && p.kind === "active" && p.where === "battle").map((p: any) => p.id).sort());
  expect(L.PERKS.filter((p: any) => p.ready && p.kind === "active" && p.where !== "battle").map((p: any) => p.id).sort()).toEqual([...L.WORLD_ACTIVES].sort());
  for (const id of L.WORLD_ACTIVES) expect(id in B.BATTLE_ACTIVES).toBe(false);
  for (const [id, a] of Object.entries(B.BATTLE_ACTIVES) as any) {
    const p = L.PERKS.find((x: any) => x.id === id);
    expect([p.skill, p.rank]).toEqual([a.skill, a.rank]);
  }
});

// An open field with the hero at (3,3), one foe next to it and the rest of the units out of the way.
function field(heroSheet: any, gear?: any, comp?: any) {
  const b: any = B.createBattle({ seed: "skill-field", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, sheet: heroSheet, gear, companions: [comp || { who: "a", type: "line" }] }, deploy: false });
  b.blockers = {}; b.mud = []; b.holy = [];
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  const hero = B.unitById(b, "hero"), ally = B.unitById(b, "ally1"), foe = B.unitById(b, "foe1"), foe2 = B.unitById(b, "foe2");
  Object.assign(hero, { gone: null, c: 3, r: 3 });
  Object.assign(foe, { gone: null, c: 4, r: 3 });
  Object.assign(ally, { gone: null, c: 2, r: 3 });
  Object.assign(foe2, { gone: null, c: 8, r: 6 });
  b.order = ["hero", "foe1", "ally1", "foe2"]; b.turn = 0; b.phase = "fight";
  return { b, hero, ally, foe, foe2 };
}
const sheet = (skills: Record<string, number>) => {
  const sh = L.newSheet("sellsword", { attrs: false });
  for (const [k, r] of Object.entries(skills)) sh.skills[k] = { rank: r, marks: 40 };
  return sh;
};

test("a sheet's learned actives come into the battle with their uses; others do not", () => {
  const { hero } = field(sheet({ blades: 3, leadership: 3 }));
  expect(hero.skills).toEqual({ lunge: 2, hold_the_line: 1 });
  expect(field(sheet({ blades: 2 })).hero.skills).toBeUndefined();
});

test("a weapon's actives need that weapon in hand", () => {
  const sh = sheet({ blades: 3, polearms: 3 });
  expect(Object.keys(field(sh, { skill: "polearms", atk: 1 }).hero.skills)).toEqual(["pin"]);
  expect(Object.keys(field(sh, { skill: "blades", atk: 1 }).hero.skills)).toEqual(["lunge"]);
});

test("Deep well adds a use to Arcana actives", () => {
  expect(field(sheet({ arcana: 3 })).hero.skills.ward).toBe(2);
  const deep = sheet({ arcana: 4 });
  expect(field(deep).hero.skills.ward).toBe(2); // Deep well is a pick now, beside Ember sight
  deep.perks = ["deep_well"];
  expect(field(deep).hero.skills.ward).toBe(3);
});

test("using an active spends a use and ends the turn; a spent one fails", () => {
  const { b, hero } = field(sheet({ leadership: 3 }));
  hero.morale = 50;
  const r = B.act(b, { k: "skill", id: "hold_the_line" });
  expect(r.ok).toBe(true);
  expect(hero.morale).toBe(50 + B.RULES.skill.holdMorale);
  expect(hero.skills.hold_the_line).toBe(0);
  expect(B.activeUnit(b).id).not.toBe("hero");
  b.turn = 0;
  expect(B.act(b, { k: "skill", id: "hold_the_line" }).error).toBe("spent");
  expect(B.act(b, { k: "skill", id: "lunge" }).error).toBe("skill");
});

test("Lunge steps one cell and strikes a foe two cells away", () => {
  const { b, hero, foe } = field(sheet({ blades: 3 }));
  Object.assign(foe, { c: 5, r: 3 });
  expect(B.skillTargets(b, hero, "lunge")).toContain("foe1");
  expect(B.act(b, { k: "skill", id: "lunge", target: "foe1" }).ok).toBe(true);
  expect(B.dist(hero, foe)).toBe(1);
});

test("Whirlwind strikes every adjacent foe", () => {
  const { b, foe2 } = field(sheet({ blades: 5 }));
  Object.assign(foe2, { c: 3, r: 2 });
  const r = B.act(b, { k: "skill", id: "whirlwind" });
  const struck = new Set(r.events.filter((e: any) => e.k === "hit" || e.k === "miss").map((e: any) => e.id));
  expect(struck).toEqual(new Set(["foe1", "foe2"]));
});

test("Pin keeps a struck foe in place on its next turn", () => {
  const { b, foe } = field(sheet({ polearms: 3 }), { skill: "polearms", atk: 1 });
  let r: any;
  for (let i = 0; i < 20; i++) {
    b.turn = 0; B.unitById(b, "hero").skills.pin = 2; foe.pool = foe.per * foe.max; delete foe.pinned;
    r = B.act(b, { k: "skill", id: "pin", target: "foe1" });
    if (foe.pinned) break;
  }
  expect(foe.pinned).toBe(true);
  expect(Object.keys(B.reachCells(b, foe))).toEqual([]);
  // its own turn passes the pin
  b.turn = 1;
  B.act(b, { k: "wait" });
  expect(foe.pinned).toBeUndefined();
});

test("Hedge of points lends Long guard until the spearman's next turn", () => {
  const { b, ally } = field(sheet({ polearms: 5 }), { skill: "polearms", atk: 1 });
  B.act(b, { k: "skill", id: "hedge_of_points" });
  expect(ally.lent).toEqual(["long_guard"]);
  b.turn = 3; B.act(b, { k: "wait" }); // the round turns over to the hero's turn
  expect(ally.lent).toBeUndefined();
});

test("Aimed shot ignores cover and the first armour tier", () => {
  const { b, foe, ally } = field(null, undefined, { who: "a", type: "arch", sheet: sheet({ bows: 3 }) });
  Object.assign(ally, { c: 1, r: 3 });
  b.terrain[3] = "p".repeat(4) + "f" + "p".repeat(B.RULES.cols - 5);
  foe.armour = 1;
  const plain = B.preview(b, ally, foe), aimed = B.preview(b, ally, foe, null, "aimed");
  expect(plain.mods.map((m: any) => m.k)).toContain("cover");
  expect(aimed.mods.map((m: any) => m.k)).not.toContain("cover");
  expect(aimed.factor).toBe(1);
  expect(ally.skills).toEqual({ aimed_shot: 2 });
});

test("Shield bash pushes a foe a cell away and costs it morale", () => {
  const { b, hero, foe } = field(sheet({ shields: 3 }));
  const before = foe.morale;
  B.act(b, { k: "skill", id: "shield_bash", target: "foe1" });
  expect(B.dist(hero, foe)).toBe(2);
  expect(foe.morale).toBe(before - B.RULES.skill.bashMorale);
});

test("Last stand holds the figure above zero until its next turn", () => {
  const { b, hero, foe } = field(sheet({ shields: 5 }));
  B.act(b, { k: "skill", id: "last_stand" });
  hero.pool = 3; foe.pw = 50;
  for (let i = 0; i < 10 && hero.pool > 0; i++) { b.turn = 1; foe.gone = null; B.act(b, { k: "strike", target: "hero" }); }
  expect(hero.pool).toBeGreaterThanOrEqual(1);
  expect(hero.gone).toBeNull();
});

test("Ward halves the damage an ally takes; Bind wounds heals an adjacent ally", () => {
  const { b, hero, ally, foe } = field(sheet({ arcana: 3, healing: 3 }));
  expect(B.skillTargets(b, hero, "ward")).toContain("ally1");
  B.act(b, { k: "skill", id: "ward", target: "ally1" });
  expect(ally.wardBy).toBe("hero");
  b.turn = 0;
  ally.pool -= 10;
  const before = ally.pool;
  B.act(b, { k: "skill", id: "bind_wounds", target: "ally1" });
  expect(ally.pool).toBe(before + B.RULES.skill.bind);
  expect(foe.gone).toBeNull();
});
