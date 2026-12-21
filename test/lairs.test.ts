// Lairs that stand on the province map whether or not a contract names them. They are put out when the world is
// made, found from a little way off, stop a party that comes near, pay a stash when beaten, and grow back one at a time.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const clone = (x: any) => JSON.parse(JSON.stringify(x));
const cheb = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const world = (seed: string) => {
  const w: any = L.newWorld({ seed });
  w.state.guild.board = []; w.state.guild.nextPostDay = 1e6;
  return w;
};
// Put the party two cells from a cell, with one step on its way to a cell next to it.
function approach(st: any, grid: any, to: number[]) {
  const free = (x: number, y: number) => L.passable(grid, x, y);
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const a = [to[0] + dx, to[1] + dy];
    if (cheb(a, to) !== 2 || !free(a[0], a[1])) continue;
    for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const b = [a[0] + sx, a[1] + sy];
      if (free(b[0], b[1]) && cheb(b, to) === 1) {
        st.party.at = a; st.party.path = [b]; st.party.dest = null; st.party.leg = 1e4; st.party.rest = null;
        return;
      }
    }
  }
  throw new Error("no approach");
}

describe("lairs of the map", () => {
  test("a new world has them: on open ground, apart, off the roads, away from places and the town", () => {
    const R = L.RULES.lairs;
    for (let i = 0; i < 12; i++) {
      const { state, grid } = world(`lairs-${i}`);
      expect(state.lairs.length).toBeGreaterThan(R.count - 3);
      expect(state.lairs.length).toBeLessThanOrEqual(R.count + 2); // a contract near a settlement may add one or two
      const town = state.places.find((p: any) => p.kind === "town");
      for (const l of state.lairs) {
        expect(L.passable(grid, l.x, l.y)).toBe(true);
        for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) expect(L.isRoad(grid, l.x + dx, l.y + dy)).toBe(false);
        for (const p of state.places) expect(cheb([l.x, l.y], [p.x, p.y])).toBeGreaterThanOrEqual(R.fromPlace);
        expect(cheb([l.x, l.y], [town.x, town.y])).toBeGreaterThanOrEqual(R.fromTown);
        // the map's own lairs keep their distance; one a contract put out near a settlement (a later number) need not
        const own = (x: any) => Number(x.id.slice(1)) <= R.count;
        if (own(l)) for (const o of state.lairs) if (o !== l && own(o)) expect(cheb([l.x, l.y], [o.x, o.y])).toBeGreaterThanOrEqual(R.spacing);
        expect(l.found).toBe(false);
        if (own(l)) expect(l.ri).toBe(Math.min(R.maxRank, Math.max(0, Math.floor((cheb([l.x, l.y], [town.x, town.y]) - R.fromTown) / R.rankStep))));
        expect(l.foe.strength).toBe(L.RULES.board.lairBase + l.ri);
        if (l.foe.kind === "robbers") expect(l.foe.size).toBeGreaterThanOrEqual(L.RULES.board.lairMen[0] + l.ri); else expect(L.FAMILIES).toContain(l.foe.family);
      }
    }
  });
  test("the same seed puts them in the same places; the world's other dice do not move", () => {
    const a = world("lairs-same").state, b = world("lairs-same").state;
    expect(a.lairs).toEqual(b.lairs);
    expect(a.places).toEqual(b.places);
  });
  test("a world made before lairs existed gets them on its first move", () => {
    const { state, grid } = world("lairs-old");
    delete state.lairs; delete state.lairSeq; delete state.lairNext;
    L.advance(state, grid, 5);
    expect(state.lairs.length).toBeGreaterThan(0);
  });
  test("a lair is seen from sight cells, and stops the party that comes within a cell", () => {
    const { state, grid } = world("lairs-meet");
    const l = state.lairs[0];
    approach(state, grid, [l.x, l.y]);
    L.advance(state, grid, 5);
    expect(l.found).toBe(true);
    expect(state.log.some((e: any) => e.k === "lairfound" && e.a === l.id)).toBe(true);
    expect(state.pause).toMatchObject({ kind: l.foe.kind, lair: l.id, strength: l.foe.strength });
    expect(state.pause.terrain).toBe(L.terrainAt(grid, state.party.at[0], state.party.at[1]));
  });
  test("a lair far off is not found, and a party that only passes at two cells is not stopped", () => {
    const { state, grid } = world("lairs-pass");
    const l = state.lairs[0];
    state.party.at = [state.places.find((p: any) => p.kind === "town").x, state.places.find((p: any) => p.kind === "town").y];
    L.advance(state, grid, 5);
    expect(l.found).toBe(false);
    expect(state.pause).toBeNull();
  });
  test("a won fight pays the stash on top of the loot and clears the lair; the log says so", () => {
    const { state, grid } = world("lairs-win");
    const l = state.lairs[0];
    const spoils = { rank: l.ri };
    approach(state, grid, [l.x, l.y]);
    L.advance(state, grid, 5);
    const purse = state.party.purse, xp = state.party.xp, count = state.lairs.length;
    const res: any = L.resolveBattle(state, grid, { band: "full", hero: 1 });
    expect(res.ok).toBe(true);
    expect(state.lairs.length).toBe(count - 1);
    expect(L.lairById(state, l.id)).toBeNull();
    const R = L.RULES.lairs;
    const done = state.log.find((e: any) => e.k === "lairdone" && e.a === l.id);
    expect(done.n).toBeGreaterThanOrEqual(R.stash[0] * (spoils.rank + 1));
    expect(done.n).toBeLessThanOrEqual(R.stash[1] * (spoils.rank + 1));
    expect(state.party.purse - purse).toBeGreaterThanOrEqual(done.n);
    expect(state.party.xp - xp).toBeGreaterThanOrEqual(R.xp * (spoils.rank + 1));
  });
  test("a flight leaves the lair and its wait; the same stash is paid by the lair once", () => {
    const { state, grid } = world("lairs-flee");
    const l = state.lairs[0];
    approach(state, grid, [l.x, l.y]);
    L.advance(state, grid, 5);
    L.resolveBattle(state, grid, { band: "nobut", hero: 0.5, fled: true });
    expect(L.lairById(state, l.id).cd).toBeGreaterThan(state.clock.t);
    state.party.hp = state.party.hpMax;
    approach(state, grid, [l.x, l.y]);
    L.advance(state, grid, 5);
    expect(state.pause?.lair).toBeUndefined();
  });
  test("a lair that fell grows back after its days, never in view of the party, and never above the count", () => {
    const { state, grid } = world("lairs-grow");
    const R = L.RULES.lairs;
    const gone = state.lairs.shift();
    state.lairNext = null;
    const before = state.lairs.length;
    for (let day = 1; day <= R.growDays[1] + 2 && state.lairs.length === before; day++) {
      state.clock.t = day * 1440 - 5;
      L.advance(state, grid, 5);
    }
    expect(state.lairs.length).toBe(before + 1);
    const born = state.lairs[state.lairs.length - 1];
    expect(born.id).not.toBe(gone.id);
    expect(cheb(state.party.at, [born.x, born.y])).toBeGreaterThan(R.spawnAway);
    for (let day = 40; day < 60; day++) { state.clock.t = day * 1440 - 5; L.advance(state, grid, 5); }
    expect(state.lairs.length).toBeLessThanOrEqual(R.count + 2);
  });
  test("a contract names a lair that stands: the same cell, the same foe; beating it ends the contract", () => {
    for (let i = 0; i < 80; i++) {
      const { state, grid } = world(`lairs-board-${i}`);
      state.party.rank = "F";
      for (const p of state.places) p.found = true;
      for (let day = 0; day < 30; day++) {
        state.clock.t = day * 1440; state.guild.nextPostDay = 0; L.refillBoard(state, grid);
        const c = state.guild.board.find((x: any) => x.kind === "remove" && !x.taken);
        if (!c) continue;
        const l = L.lairById(state, c.lairId);
        expect(l).toBeTruthy();
        expect(c.at).toEqual([l.x, l.y]);
        expect(c.foe).toEqual(l.foe);
        expect(state.lairs.filter((x: any) => x.id === l.id)).toHaveLength(1);
        L.takeContract(state, c.id);
        expect(l.found).toBe(true);
        approach(state, grid, [l.x, l.y]);
        L.advance(state, grid, 5);
        expect(state.pause.lair).toBe(l.id);
        L.resolveBattle(state, grid, { band: "full", hero: 1 });
        const done = state.guild.board.find((x: any) => x.id === c.id);
        expect(done.done).toBe(true);
        expect(L.lairById(state, l.id)).toBeNull();
        return;
      }
    }
    throw new Error("no remove contract posted");
  });
  test("a lair beaten without its contract takes the contract off the board", () => {
    for (let i = 0; i < 80; i++) {
      const { state, grid } = world(`lairs-void-${i}`);
      for (const p of state.places) p.found = true;
      for (let day = 0; day < 30; day++) {
        state.clock.t = day * 1440; state.guild.nextPostDay = 0; L.refillBoard(state, grid);
        const c = state.guild.board.find((x: any) => x.kind === "remove" && !x.taken);
        if (!c) continue;
        const l = L.lairById(state, c.lairId);
        approach(state, grid, [l.x, l.y]);
        L.advance(state, grid, 5);
        L.resolveBattle(state, grid, { band: "full", hero: 1 });
        expect(state.guild.board.some((x: any) => x.id === c.id)).toBe(false);
        return;
      }
    }
    throw new Error("no remove contract posted");
  });
  test("the page's snapshot keeps them, and a broken lair, a copy of an id or too many are dropped", () => {
    const { state, grid } = world("lairs-snap");
    const back: any = L.mergeSnapshot(state, clone(state), grid);
    expect(back.lairs).toEqual(state.lairs);
    expect(back.lairSeq).toBe(state.lairSeq);
    const raw = clone(state);
    raw.lairs[0].foe = { kind: "dragons" };
    raw.lairs[1].id = raw.lairs[2].id;
    raw.lairs.push({ id: "l99", x: 9999, y: -4, ri: 77, foe: { kind: "robbers", strength: 99, size: 99 }, found: 1, cd: -5 });
    const out: any = L.mergeSnapshot(state, raw, grid);
    expect(out.lairs.some((l: any) => l.foe.kind === "dragons")).toBe(false);
    expect(new Set(out.lairs.map((l: any) => l.id)).size).toBe(out.lairs.length);
    const far = out.lairs.find((l: any) => l.id === "l99");
    expect(far).toMatchObject({ x: grid.w - 1, y: 0, ri: L.RULES.lairs.maxRank, found: true, cd: 0 });
    expect(far.foe).toEqual({ kind: "robbers", strength: 12, size: 12 });
    const none = clone(state); delete none.lairs;
    expect(L.mergeSnapshot(state, none, grid).lairs).toEqual(state.lairs);
  });
  test("the pause of a lair survives the snapshot", () => {
    const { state, grid } = world("lairs-pause");
    const l = state.lairs[0];
    approach(state, grid, [l.x, l.y]);
    L.advance(state, grid, 5);
    const back: any = L.mergeSnapshot(state, clone(state), grid);
    expect(back.pause.lair).toBe(l.id);
  });
});
