// What a lair sends out. Monsters roam near it; now and then a party goes to the nearest village, troubles it, and goes home.
import { afterEach, describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const clone = (x: any) => JSON.parse(JSON.stringify(x));
const cheb = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const saved = { ...L.RULES.lairs };
afterEach(() => Object.assign(L.RULES.lairs, saved));
const world = (seed: string) => {
  const w: any = L.newWorld({ seed });
  w.state.guild.board = []; w.state.guild.nextPostDay = 1e6;
  return w;
};
// A world and a lair that has a village in range, with a raid already sent out from it.
function withRaid() {
  for (let i = 0; i < 60; i++) {
    const w = world(`raid-${i}`);
    L.RULES.lairs.raidChance = 1;
    L.raidSpawn(w.state, w.grid);
    if (w.state.raids.length) { L.RULES.lairs.raidChance = saved.raidChance; return w; }
  }
  throw new Error("no raid");
}
const farFrom = (st: any, grid: any, cells: number[][]) => {
  let best = [0, 0], d = -1;
  for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) if (L.passable(grid, x, y)) { const m = Math.min(...cells.map((c) => cheb(c, [x, y]))); if (m > d) { d = m; best = [x, y]; } }
  return best;
};

describe("monsters near a lair", () => {
  test("a party walking within the radius may meet the lair's own kind, in small numbers; far away it does not", () => {
    const { state, grid } = world("roam-1");
    L.RULES.lairs.roamChance = 1;
    const l = state.lairs[0];
    state.party.at = [l.x + 3, l.y]; // the cell need not be walkable for the roll itself
    expect(L.roamMeet(state, grid, [], 600)).toBe(true);
    expect(state.pause).toMatchObject({ kind: l.foe.kind, strength: l.foe.strength });
    expect(state.pause.lair).toBeUndefined();
    expect(state.pause.count).toBeGreaterThanOrEqual(1); expect(state.pause.count).toBeLessThanOrEqual(3);
    if (l.foe.kind === "beasts") expect(state.pause.family).toBe(l.foe.family);
    state.pause = null;
    state.party.at = [l.x + 30, l.y + 30];
    expect(L.roamMeet(state, grid, [], 660)).toBe(false);
    expect(state.pause).toBeNull();
  });
  test("with the chance at its own value, only some hours meet something", () => {
    const { state, grid } = world("roam-2");
    const l = state.lairs[0];
    state.party.at = [l.x + 2, l.y];
    let met = 0;
    for (let h = 1; h <= 100; h++) { state.pause = null; if (L.roamMeet(state, grid, [], h * 60)) met++; }
    expect(met).toBeGreaterThan(10); expect(met).toBeLessThan(60);
  });
});

describe("raids", () => {
  test("a lair sends a party to the nearest village in range; at most `raidsMax` at a time, one a lair", () => {
    const { state } = withRaid();
    const r = state.raids[0], l = L.lairById(state, r.lair);
    expect(r).toMatchObject({ phase: "go", at: [l.x, l.y], home: [l.x, l.y] });
    expect(state.places.find((p: any) => p.id === r.place).kind).toBe("village");
    expect(r.path.length).toBeGreaterThan(0);
    expect(state.raids.length).toBeLessThanOrEqual(L.RULES.lairs.raidsMax);
    expect(new Set(state.raids.map((x: any) => x.lair)).size).toBe(state.raids.length);
  });
  test("it walks, reaches the village, stays, goes home and is gone", () => {
    const { state, grid } = withRaid();
    const r = state.raids[0], v = L.placeById(state, r.place);
    state.party.at = farFrom(state, grid, [r.at, [v.x, v.y]]); state.party.path = []; state.party.rest = null;
    for (let step = 0; step < 24 * 12 && state.raids.length; step++) {
      L.advance(state, grid, 60);
      if (state.pause) state.pause = null;
    }
    expect(state.log.some((e: any) => e.k === "lairraid" && e.a === v.id)).toBe(true);
    expect(state.raids.length).toBe(0);
  });
  test("a party that comes within a cell of a raid meets it; a win ends it, a flight leaves it with a wait", () => {
    const a = withRaid(), { state, grid } = a;
    const r = state.raids[0];
    state.party.at = [r.at[0] + 1, r.at[1]]; state.party.rest = null;
    L.advance(state, grid, 5);
    expect(state.pause).toMatchObject({ kind: r.foe.kind, sortie: r.id, count: r.count });
    L.resolveBattle(state, grid, { band: "nobut", hero: 0.5, fled: true });
    const still = state.raids.find((x: any) => x.id === r.id);
    expect(still.cd).toBeGreaterThan(state.clock.t);
    state.clock.t = still.cd; state.party.hp = state.party.hpMax;
    const here = state.raids[0];
    state.party.at = [here.at[0], here.at[1] + 1]; state.party.rest = null;
    L.advance(state, grid, 5);
    expect(state.pause.sortie).toBe(here.id);
    L.resolveBattle(state, grid, { band: "full", hero: 1 });
    expect(state.raids.some((x: any) => x.id === here.id)).toBe(false);
    expect(state.log.some((e: any) => e.k === "sortiedown")).toBe(true);
  });
  test("a raid is seen only from sight cells", () => {
    const { state, grid } = withRaid();
    const r = state.raids[0];
    state.party.at = farFrom(state, grid, [r.at]);
    expect(L.raidVisible(state, r)).toBe(false);
    state.party.at = [r.at[0] + 1, r.at[1]];
    expect(L.raidVisible(state, r)).toBe(true);
  });
  test("the page's snapshot keeps raids and their pause; a broken one is dropped", () => {
    const { state, grid } = withRaid();
    const r = state.raids[0];
    state.party.at = [r.at[0] + 1, r.at[1]]; state.party.rest = null;
    L.advance(state, grid, 5);
    const back: any = L.mergeSnapshot(state, clone(state), grid);
    expect(back.raids).toEqual(state.raids);
    expect(back.pause.sortie).toBe(r.id);
    const raw = clone(state);
    raw.raids[0].phase = "flying"; raw.raids.unshift({ id: "r9", foe: { kind: "robbers", strength: 99, size: 99 }, at: [9999, -4], place: raw.raids[0].place, phase: "go", count: 77 });
    const out: any = L.mergeSnapshot(state, raw, grid);
    expect(out.raids.some((x: any) => x.phase === "flying")).toBe(false);
    expect(out.raids.find((x: any) => x.id === "r9")).toMatchObject({ at: [grid.w - 1, 0], count: 3 });
    expect(out.pause?.sortie).toBeUndefined();
  });
});
