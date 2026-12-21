// The code that steers a figure (a companion the player does not steer, an auto turn, a foe with a sheet)
// uses its learned actives, and guards or braces where a perk makes it worth it.
import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const sheet = (skills: Record<string, number>) => {
  const sh = L.newSheet("sellsword", { attrs: false });
  for (const [k, r] of Object.entries(skills)) sh.skills[k] = { rank: r, marks: 40 };
  return sh;
};

// An open field: the hero at (3,3), a companion of `type` at (2,3), every foe off the field but those placed.
function field(opts: { hero?: any; ally?: { type: string; sheet?: any }; foes?: Record<string, [number, number]>; foe?: any } = {}) {
  const b: any = B.createBattle({
    seed: "code-skills", ground: ".", foe: { kind: "band", size: 8, strength: 6, ...(opts.foe || {}) },
    party: { mod: 1, sheet: opts.hero, companions: [{ who: "a", type: opts.ally?.type || "line", sheet: opts.ally?.sheet }] }, deploy: false,
  });
  b.blockers = {}; b.mud = []; b.holy = [];
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  const hero = B.unitById(b, "hero"), ally = B.unitById(b, "ally1");
  Object.assign(hero, { gone: null, c: 3, r: 3 });
  Object.assign(ally, { gone: null, c: 2, r: 3 });
  for (const [id, [c, r]] of Object.entries(opts.foes || { foe1: [8, 6] })) Object.assign(B.unitById(b, id), { gone: null, c, r });
  b.order = b.units.filter((u: any) => !u.gone).map((u: any) => u.id);
  b.turn = 0; b.phase = "fight"; b.round = 2;
  return { b, hero, ally };
}
const turnOf = (b: any, id: string) => { b.turn = b.order.indexOf(id); return B.planTurn(b)!; };

test("a companion the code steers binds a badly hurt friend beside it", () => {
  const { b, hero, ally } = field({ ally: { type: "line", sheet: sheet({ healing: 3 }) } });
  expect(ally.skills).toEqual({ bind_wounds: 2 });
  hero.pool = Math.round(hero.per * 0.25);
  const plan = turnOf(b, "ally1");
  expect(plan.action).toEqual({ k: "skill", id: "bind_wounds", target: "hero" });
  const before = hero.pool;
  B.autoTurn(b);
  expect(hero.pool).toBe(before + B.RULES.skill.bind);
  expect(ally.skills.bind_wounds).toBe(1);
});

test("a figure low on health with a foe beside it takes its Last stand; a spent one does not", () => {
  const { b, hero } = field({ hero: sheet({ shields: 5 }), foes: { foe1: [4, 3] } });
  const foe = B.unitById(b, "foe1");
  hero.pool = Math.round(hero.per * 0.2);
  foe.pw = 4;
  expect(turnOf(b, "hero").action).toEqual({ k: "skill", id: "last_stand" });
  hero.skills.last_stand = 0;
  const plan = turnOf(b, "hero");
  expect(plan.action.k).not.toBe("skill");
  // a healthy figure strikes instead
  hero.skills.last_stand = 1; hero.pool = hero.per;
  expect(turnOf(b, "hero").action.k).toBe("strike");
});

test("an archer whose volley is spent rains arrows on a clump of foes", () => {
  const { b, ally } = field({ ally: { type: "arch", sheet: sheet({ bows: 5 }) }, foes: { foe0: [6, 2], foe1: [5, 3], foe2: [5, 2], foe3: [6, 3] } });
  ally.c = 1;
  ally.uses = 0;
  const plan = turnOf(b, "ally1");
  expect(plan.action.k).toBe("skill");
  expect(plan.action.id).toBe("rain_of_arrows");
  B.autoTurn(b);
  expect(ally.skills.rain_of_arrows).toBe(0);
});

test("no skill with no use left is planned, through a whole battle", () => {
  const b: any = B.createBattle({
    seed: "no-uses", ground: ".", foe: { kind: "band", size: 8, strength: 6 },
    party: { mod: 1, sheet: sheet({ shields: 5, healing: 3, leadership: 5 }), companions: [{ who: "a", type: "arch", sheet: sheet({ bows: 5, healing: 3 }) }, { who: "b", type: "mage", sheet: sheet({ arcana: 5 }) }] },
    deploy: false,
  });
  for (const u of b.units) if (u.skills) for (const id of Object.keys(u.skills)) u.skills[id] = 0;
  const events: any[] = [];
  for (let i = 0; i < 2000 && b.phase === "fight"; i++) events.push(...B.autoTurn(b));
  expect(b.phase).toBe("over");
  expect(events.filter((e) => e.k === "skill")).toEqual([]);
});

test("the code never buys foes off with the party's purse", () => {
  for (let i = 0; i < 6; i++) {
    const b: any = B.createBattle({
      seed: `no-bribe-${i}`, ground: ".", foe: { kind: "band", size: 8, strength: 7 },
      party: { mod: 1, purse: 5000, sheet: sheet({ haggling: 5 }), companions: [{ who: "a", type: "mage", sheet: sheet({ haggling: 5 }) }] }, deploy: false,
    });
    expect(B.unitById(b, "hero").skills.buy_them_off).toBe(1);
    const events: any[] = [];
    for (let n = 0; n < 2000 && b.phase === "fight"; n++) events.push(...B.autoTurn(b));
    expect(events.some((e) => e.k === "skill" && e.skill === "buy_them_off")).toBe(false);
    expect(b.paid).toBeUndefined();
  }
});

test("a named foe with a sheet has its actives and the code uses them", () => {
  // strength 5: below the band trades of RULES.foe.skills, so the sheet is all the active it has
  const { b } = field({ foe: { strength: 5, sheets: { foe1: sheet({ healing: 3 }) } }, foes: { foe1: [7, 3], foe2: [7, 2] } });
  const foe1 = B.unitById(b, "foe1"), foe2 = B.unitById(b, "foe2");
  expect(foe1.skills).toEqual({ bind_wounds: 2 });
  expect(B.unitById(b, "foe3").skills).toBeUndefined(); // a foe without a sheet has none
  foe2.pool = Math.max(1, Math.round(foe2.per * foe2.count * 0.3));
  const plan = turnOf(b, "foe1");
  expect(plan.action).toEqual({ k: "skill", id: "bind_wounds", target: "foe2" });
});

test("a figure with Bulwark guards a hurt friend beside it who could fall, rather than land a weak blow", () => {
  // the only foes are huge: any blow at them is weak; one stands at the hurt companion's side
  const { b, hero, ally } = field({ ally: { type: "arch" }, foes: { foe1: [4, 3], foe2: [2, 4] } });
  for (const id of ["foe1", "foe2"]) Object.assign(B.unitById(b, id), { per: 400, max: 1, count: 1, pool: 400, pw: 3 });
  ally.pool = Math.round(ally.per * 0.3);
  b.order = ["hero", "foe1", "foe2", "ally1"]; // the companion's own turn would end the cover before it is looked at
  expect(turnOf(b, "hero").action.k).toBe("strike");
  hero.perks = ["bulwark"];
  const plan = turnOf(b, "hero");
  expect(plan).toEqual({ move: null, action: { k: "guard" } });
  B.autoTurn(b);
  expect(hero.guard).toBe(true);
  expect(ally.guard).toBe(true);
});

test("a spear with Set for charge braces against blades on their way in", () => {
  // the figures as the type and strength make them: each foe's own roll left out
  const vary = { ...B.RULES.level.vary };
  Object.assign(B.RULES.level.vary, { hp: 0, rest: 0 });
  try {
    const { b, ally } = field({ ally: { type: "spear" }, foes: { foe1: [5, 3] } });
    Object.assign(ally, { c: 3, r: 2 });
    const hero = B.unitById(b, "hero");
    Object.assign(hero, { c: 0, r: 0 });
    const foe = B.unitById(b, "foe1");
    Object.assign(foe, { type: "line" });
    b.turn = b.order.indexOf("ally1");
    const plain = B.planTurn(b)!;
    expect(plain.action.k).toBe("strike");
    ally.perks = ["set_for_charge"];
    const plan = B.planTurn(b)!;
    expect(plan.action).toEqual({ k: "ability" });
    expect(plan.move).toBeNull();
  } finally {
    Object.assign(B.RULES.level.vary, vary);
  }
});

test("the hero never slips away while another of ours still stands", () => {
  const { b, hero, ally } = field({ hero: sheet({ stealth: 3 }), foes: { foe1: [4, 3], foe2: [3, 4] } });
  for (const id of ["foe1", "foe2"]) B.unitById(b, id).pw = 6;
  hero.pool = 2;
  expect(turnOf(b, "hero").action.id).not.toBe("slip_away");
  ally.gone = "fell";
  expect(turnOf(b, "hero").action).toEqual({ k: "skill", id: "slip_away" });
});
