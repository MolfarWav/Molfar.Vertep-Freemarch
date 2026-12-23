// Walking away from a melee foe draws one strike in the back from it, and a careful step of one cell does not
// but takes the whole turn. Skirmishers slip away from anyone, and a skill's own step back is free.
import { expect, test } from "bun:test";
import * as B from "../plugins/battle/plugin.js";

/** An open field with only the figures placed on it, `who` to act. */
function field(place: Record<string, [number, number]>, who: string) {
  const b: any = B.createBattle({ seed: "parting", ground: ".", foe: { kind: "bandits", strength: 6 }, party: { mod: 1 }, deploy: false });
  b.blockers = {}; b.mud = []; b.holy = []; b.fire = {};
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  for (const u of b.units) u.gone = "rout";
  for (const [id, [c, r]] of Object.entries(place)) Object.assign(B.unitById(b, id), { gone: null, c, r });
  b.order = [who, ...Object.keys(place).filter((id) => id !== who)];
  b.turn = 0; b.phase = "fight"; b.round = 2;
  return b;
}
const melee = (b: any) => b.units.find((u: any) => u.side === "them" && B.RULES.types[u.type as "line"].range < 3).id;
const probe = field({}, "hero");
const foe = melee(probe);
const strikes = (r: any) => r.events.filter((e: any) => e.k === "counter" && e.perk === "parting");
/** Reachable cells of the hero at `dist` from the foe, nearest first. */
function away(b: any, n: number): [number, number] {
  const h = B.unitById(b, "hero"), f = B.unitById(b, foe);
  const cell = Object.keys(B.reachCells(b, h)).map(B.unkey).find(([c, r]: any) => B.dist(f, { c, r }) === n && B.dist(h, { c, r }) === n - 1);
  return cell as [number, number];
}

test("leaving a melee foe's side draws one strike from it, whatever the length of the walk", () => {
  const b = field({ hero: [4, 3], [foe]: [5, 3] }, "hero");
  B.unitById(b, "hero").type = "line";
  const prev = {}, to = away(b, 3), hero = B.unitById(b, "hero");
  B.reachCells(b, hero, prev);
  expect(B.partingOn(b, hero, to, prev).map((u: any) => u.id)).toEqual([foe]);
  const r = B.act(b, { k: "move", c: to[0], r: to[1] });
  expect(r.ok).toBe(true);
  expect(strikes(r)).toEqual([{ k: "counter", id: foe, target: "hero", perk: "parting" }]);
});

test("moving around a foe without leaving its side draws nothing", () => {
  const b = field({ hero: [4, 3], [foe]: [5, 3] }, "hero");
  B.unitById(b, "hero").type = "line";
  const to = Object.keys(B.reachCells(b, B.unitById(b, "hero"))).map(B.unkey).find(([c, r]: any) => B.dist({ c: 5, r: 3 }, { c, r }) === 1 && B.dist({ c: 4, r: 3 }, { c, r }) === 1) as [number, number];
  expect(strikes(B.act(b, { k: "move", c: to[0], r: to[1] }))).toEqual([]);
});

test("a careful step draws no strike, is one cell only and ends the turn", () => {
  const b = field({ hero: [4, 3], [foe]: [5, 3] }, "hero");
  B.unitById(b, "hero").type = "line";
  const far = away(b, 3), near = away(b, 2);
  expect(B.act(b, { k: "step", c: far[0], r: far[1] }).ok).toBe(false);
  const r = B.act(b, { k: "step", c: near[0], r: near[1] });
  expect(r.ok).toBe(true);
  expect(strikes(r)).toEqual([]);
  expect([B.unitById(b, "hero").c, B.unitById(b, "hero").r]).toEqual(near);
  expect(B.activeUnit(b)?.id).toBe(foe);
});

test("a skirmisher slips away, and a foe caught unawares or a shooter does not strike", () => {
  const b = field({ hero: [4, 3], [foe]: [5, 3] }, "hero");
  const hero = B.unitById(b, "hero"), f = B.unitById(b, foe), was = { c: 4, r: 3 }, to = { c: 3, r: 3 };
  hero.type = "line";
  expect(B.partingFoes(b, hero, was, to).length).toBe(1);
  f.surprised = true;
  expect(B.partingFoes(b, hero, was, to)).toEqual([]);
  f.surprised = false;
  hero.type = "skirm";
  expect(B.partingFoes(b, hero, was, to)).toEqual([]);
  hero.type = "line"; f.type = "arch";
  expect(B.partingFoes(b, hero, was, to)).toEqual([]);
});

test("a parting strike shakes morale by the health it takes, not for the foes around", () => {
  const others = probe.units.filter((u: any) => u.side === "them" && u.id !== foe).slice(0, 2).map((u: any) => u.id);
  for (let i = 0; i < 40; i++) {
    const b = field({ hero: [4, 3], [foe]: [5, 3], [others[0]]: [4, 2], [others[1]]: [4, 4] }, "hero");
    b.seed = `crowd-${i}`;
    const hero = B.unitById(b, "hero");
    hero.type = "line";
    for (const id of others) B.unitById(b, id).type = "arch"; // beside the hero, but only the one strikes
    const pool = hero.pool, morale = hero.morale, to = away(b, 3);
    const r = B.act(b, { k: "move", c: to[0], r: to[1] });
    if (hero.pool === pool) continue;
    expect(strikes(r).length).toBe(1);
    expect(morale - hero.morale).toBeLessThanOrEqual(Math.ceil(((pool - hero.pool) / (hero.per * hero.max)) * B.RULES.morale.perShare) + 1);
    return;
  }
  throw new Error("no strike hit in 40 tries");
});
