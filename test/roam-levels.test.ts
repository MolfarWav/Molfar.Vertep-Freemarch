// Levels of roaming parties (prowlers, lair raids, the band), fights between them and patrols, lords'
// men and companies on the road, and each foe figure's own roll in a battle.
import { afterEach, describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as B from "../plugins/battle/plugin.js";

const vary = { ...B.RULES.level.vary };
afterEach(() => Object.assign(B.RULES.level.vary, vary));
const world = (seed = "levels") => {
  const w: any = L.newWorld({ seed });
  return { st: w.state, grid: w.grid };
};
const DAY = 1440;

describe("levels of roaming parties", () => {
  test("level 1 when it turns up, one more every few days and for each attack that took somebody, at most 10", () => {
    const { st } = world();
    const w: any = { foe: { kind: "beasts", strength: 4 }, born: st.clock.t, wins: 0 };
    expect(L.roamLevel(st, w)).toBe(1);
    st.clock.t += L.RULES.roam.days * DAY;
    expect(L.roamLevel(st, w)).toBe(2);
    w.wins = 2;
    expect(L.roamLevel(st, w)).toBe(4);
    st.clock.t += 100 * DAY;
    expect(L.roamLevel(st, w)).toBe(10);
    // a party of an old save, with no time of its own, counts its wins only
    expect(L.roamLevel(st, { foe: w.foe, wins: 1 })).toBe(2);
  });
  test("the band grows slower, and a beaten band starts again", () => {
    const { st, grid } = world();
    expect(st.band.born).toBe(0);
    st.clock.t = L.RULES.roam.bandDays * DAY * 3;
    expect(L.roamLevel(st, st.band)).toBe(4);
    st.pause = { kind: "band", t: st.clock.t };
    L.resolveBattle(st, grid, { band: "full", hero: 1 });
    expect(L.roamLevel(st, st.band)).toBe(1);
  });
  test("prowlers and raids are born with their time", () => {
    const { st, grid } = world();
    st.clock.t = 3 * DAY;
    L.prowlersDay(st, grid);
    expect(st.prowlers.length).toBeGreaterThan(0);
    for (const w of st.prowlers) expect(w).toMatchObject({ born: st.clock.t, wins: 0 });
  });
  test("a level weighs on the one-roll fight", () => {
    const { st } = world();
    st.pause = { kind: "beasts", t: 0, strength: 5, family: "wolves", count: 2 };
    const at1 = L.quickFightMod(st, 5);
    st.pause.level = 4;
    expect(L.quickFightMod(st, 5)).toBeCloseTo(at1 - 3 * L.RULES.roam.quick, 6);
    expect(L.levelFightMod(1)).toBe(0);
  });
  test("a pause carries the level into the battle and through a snapshot", () => {
    const { st, grid } = world();
    st.pause = { kind: "robbers", t: 0, strength: 5, count: 2, level: 3, terrain: "." };
    expect(L.battleSetup(st, grid).foe.level).toBe(3);
    const merged: any = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(merged.pause.level).toBe(3);
  });
  test("a snapshot keeps a prowler's time and wins", () => {
    const { st, grid } = world();
    st.clock.t = 3 * DAY;
    L.prowlersDay(st, grid);
    st.prowlers[0].wins = 2;
    const merged: any = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(merged.prowlers[0]).toMatchObject({ born: st.prowlers[0].born, wins: 2 });
  });
});

describe("fights on the road", () => {
  test("a patrol usually holds off a fresh prowler; an old, strong one beats it more often than not", () => {
    const { st } = world();
    const fresh: any = { id: "w1", foe: { kind: "beasts", strength: 4 }, born: st.clock.t, wins: 0 };
    const old: any = { id: "w2", foe: { kind: "beasts", strength: 8 }, born: st.clock.t, wins: 6 };
    expect(L.guardOdds(st, "patrol", fresh)).toBeGreaterThan(0.8);
    expect(L.guardOdds(st, "patrol", old)).toBeLessThan(0.5);
    expect(L.guardOdds(st, "warband", old)).toBeGreaterThan(L.guardOdds(st, "patrol", old));
    expect(L.guardOdds(st, "caravan", fresh)).toBe(0);
  });
});

describe("each foe's own roll", () => {
  const pack = (level?: number) => B.createBattle({ seed: "vary-1", ground: ".", foe: { kind: "beasts", family: "wolves", strength: 4, count: 3, ...(level ? { level } : {}) }, party: { mod: 0, hpShare: 1 } });
  const them = (b: any) => b.units.filter((u: any) => u.side === "them");
  test("figures of one kind differ, and the same fight rolls the same", () => {
    const a = them(pack()), b = them(pack());
    expect(a.map((u: any) => u.per)).toEqual(b.map((u: any) => u.per));
    let differs = false;
    for (let i = 0; i < 20 && !differs; i++) {
      const u = them(B.createBattle({ seed: `vary-${i}`, ground: ".", foe: { kind: "beasts", family: "wolves", strength: 4, count: 3 }, party: { mod: 0, hpShare: 1 } }));
      differs = new Set(u.map((x: any) => x.per)).size > 1;
    }
    expect(differs).toBe(true);
  });
  test("the roll stays within its range", () => {
    Object.assign(B.RULES.level.vary, { hp: 0, rest: 0 });
    const plain = them(pack());
    Object.assign(B.RULES.level.vary, vary);
    for (let i = 0; i < 30; i++) {
      const u = them(B.createBattle({ seed: `vary-${i}`, ground: ".", foe: { kind: "beasts", family: "wolves", strength: 4, count: 3 }, party: { mod: 0, hpShare: 1 } }));
      u.forEach((x: any, j: number) => {
        expect(x.per).toBeGreaterThanOrEqual(Math.floor(plain[j].per * (1 - vary.hp)) - 1);
        expect(x.per).toBeLessThanOrEqual(Math.ceil(plain[j].per * (1 + vary.hp)) + 1);
      });
    }
  });
  test("a level adds health and attack to every foe figure", () => {
    Object.assign(B.RULES.level.vary, { hp: 0, rest: 0 });
    const one = them(pack()), four = them(pack(4));
    four.forEach((u: any, i: number) => {
      expect(u.per).toBe(one[i].per + Math.ceil(one[i].per * 3 * B.RULES.level.hp));
      expect(u.pw).toBeCloseTo(one[i].pw * (1 + 3 * B.RULES.level.rest), 6);
      expect(u.morale).toBeGreaterThan(one[i].morale);
      expect(u.level).toBe(4);
    });
  });
  test("a level is never rounded away, however small the figure", () => {
    Object.assign(B.RULES.level.vary, { hp: 0, rest: 0 });
    const small = (level: number) => them(B.createBattle({ seed: "vary-small", ground: ".", foe: { kind: "beasts", family: "vermin", strength: 1, count: 3, level }, party: { mod: 0, hpShare: 1 } }));
    // a level of a 15-health figure is under half a point: health is rounded up on the whole bonus, so level 2 already
    // has one more and level 10 has all of its 27%, never less
    const base = small(1);
    let prev = base;
    for (let level = 2; level <= 10; level++) {
      const now = small(level);
      now.forEach((u: any, i: number) => {
        const want = base[i].per + Math.ceil(base[i].per * B.RULES.level.hp * (level - 1));
        expect(u.per).toBe(want);
        expect(u.per).toBeGreaterThan(base[i].per);
        expect(u.per).toBeGreaterThanOrEqual(prev[i].per);
        expect(u.pool).toBeGreaterThanOrEqual(prev[i].pool);
        expect(u.morale).toBeGreaterThan(base[i].morale);
        expect(u.pw).toBeGreaterThan(prev[i].pw);
      });
      prev = now;
    }
  });
});
