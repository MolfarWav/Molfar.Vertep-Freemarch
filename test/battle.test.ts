import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const SRC = fs.readFileSync(new URL("../plugins/battle/plugin.js", import.meta.url), "utf8");
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const companions = [
  { who: "c1", name: "A", type: "arch" },
  { who: "c2", name: "B", type: "mage" },
];
const make = (more: Record<string, unknown> = {}) =>
  B.createBattle({ seed: "s", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions }, deploy: false, ...more });

// a bare field with two figures set by hand
function field() {
  const b: any = make();
  b.blockers = {};
  b.mud = [];
  b.holy = [];
  b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
  return b;
}
const only = (b: any, ids: string[]) => {
  for (const u of b.units) if (!ids.includes(u.id)) u.gone = "rout";
  b.order = b.order.filter((id: string) => ids.includes(id));
  b.turn = b.order.indexOf(ids[0]);
};
const put = (b: any, id: string, c: number, r: number) => Object.assign(B.unitById(b, id), { c, r });

describe("the file", () => {
  test("obeys the plugin sandbox rules", () => {
    expect(SRC).not.toMatch(/^\s*import\s/m);
    expect(SRC).not.toMatch(/\\p\{/);
    expect(SRC).not.toMatch(/Math\.random|Date\.now/);
  });
});

describe("a draught from the belt", () => {
  const ready = () => {
    const { state, grid } = L.newWorld({ seed: "belt" });
    const st: any = state;
    st.party.kit.belt = [{ id: "i90", base: "draught", q: 1, known: true }, { id: "i91", base: "bandage", q: 1, known: true }, null];
    st.pause = { kind: "robbers", t: st.clock.t, strength: 4, count: 1, terrain: "." };
    const b: any = B.createBattle(L.battleSetup(st, grid));
    B.autoDeploy(b);
    B.startBattle(b);
    for (let i = 0; i < 50 && !B.activeUnit(b).hero; i++) B.autoTurn(b);
    return { st, grid, b, hero: B.activeUnit(b) };
  };
  test("heals the hero, takes the whole turn and leaves the belt", () => {
    const { b, hero } = ready();
    hero.pool = 1;
    expect(B.act(b, { k: "drink", item: "i90" }).ok).toBe(true);
    expect(hero.pool).toBeGreaterThan(1);
    expect(B.activeUnit(b)).not.toBe(hero);
    expect(b.drunk).toEqual(["i90"]);
    expect(b.belt.map((x: any) => x.id)).toEqual(["i91"]);
  });
  test("is refused after a move, at full health and for what is not on the belt", () => {
    const { b, hero } = ready();
    hero.pool = hero.per;
    expect(B.act(b, { k: "drink", item: "i90" }).error).toBe("full_health");
    hero.pool = 1;
    expect(B.act(b, { k: "drink", item: "i7" }).error).toBe("item");
    hero.moved = true;
    expect(B.act(b, { k: "drink", item: "i90" }).error).toBe("moved");
    expect(b.drunk).toEqual([]);
  });
  test("is gone after the fight and its health stays even after a flight", () => {
    const { st, grid } = ready();
    st.party.hp = 2;
    expect(L.resolveBattle(st, grid, { band: "nobut", hero: 1, fled: true, drunk: ["i90"] }).ok).toBe(true);
    expect(st.party.kit.belt[0]).toBeNull();
    expect(st.party.hp).toBeGreaterThan(2);
  });
});

describe("setting up", () => {
  test("a rank F hero alone can fight a wolf but not a full band", () => {
    const wins = (foe: Record<string, unknown>) => {
      let won = 0;
      for (let i = 0; i < 30; i++) {
        const b = make({ seed: `alone-${i}`, foe, party: { mod: 1, sheet: L.newSheet("sellsword", { attrs: false }), companions: [] } });
        expect(b.units.filter((u: any) => u.side === "us")).toHaveLength(1);
        B.autoBattle(b);
        if (b.winner === "us") won++;
      }
      return won;
    };
    expect(wins({ kind: "beasts", strength: 4, count: 1 })).toBeGreaterThan(0);
    expect(wins({ kind: "band", strength: 6, size: 8 })).toBe(0);
  });
  test("a small beast encounter keeps its count through a snapshot and battle setup", () => {
    const { state, grid } = L.newWorld({ seed: "small-snapshot" });
    const st: any = state;
    st.pause = { kind: "beasts", t: st.clock.t, strength: 4, family: "wolves", count: 2 };
    const loaded: any = L.mergeSnapshot(st, clone(st), grid);
    expect(loaded.pause.count).toBe(2);
    const setup: any = L.battleSetup(loaded, grid);
    expect(setup.foe.count).toBe(2);
    const battle: any = B.createBattle(setup);
    expect(battle.units.filter((u: any) => u.side === "them")).toHaveLength(2);
  });
  test("road foes are small beside a road and can be a full gang or pack far from one", () => {
    const { state, grid } = L.newWorld({ seed: "road-groups" });
    const st: any = state;
    const cells: Record<number, [number, number]> = {};
    for (let y = 0; y < 40; y++) for (let x = 0; x < 64; x++) cells[L.wildness(grid, x, y)] ??= [x, y];
    const share = (w: number) => {
      st.party.at = cells[w];
      let big = 0, men = 0;
      for (let t = 0; t < 600; t++) {
        const ps: any = L.roadFoe(st, grid, t, "road", 3);
        if (ps.count) { expect(ps.count).toBeGreaterThanOrEqual(1); expect(ps.count).toBeLessThanOrEqual(3); men += ps.count; continue; }
        big++;
        expect(ps.strength).toBeGreaterThanOrEqual(6);
        if (ps.kind === "robbers") { expect(ps.size).toBeGreaterThanOrEqual(5); expect(ps.size).toBeLessThanOrEqual(8); }
      }
      return { big: big / 600, small: men / (600 - big) };
    };
    const near = share(0), deep = share(2);
    expect(near.big).toBeGreaterThan(0);
    expect(near.big).toBeLessThan(0.12);
    expect(deep.big).toBeGreaterThan(near.big);
    expect(deep.small).toBeGreaterThan(near.small);
  });
  test("a full gang and a full pack keep their numbers through a snapshot", () => {
    const { state, grid } = L.newWorld({ seed: "big-snapshot" });
    const st: any = state;
    st.pause = { kind: "robbers", t: st.clock.t, strength: 6, size: 7, terrain: "." };
    const gang: any = L.mergeSnapshot(st, clone(st), grid);
    expect(gang.pause.size).toBe(7);
    expect(L.battleSetup(gang, grid).foe).toEqual({ kind: "band", strength: 6, size: 7 });
    st.pause = { kind: "beasts", t: st.clock.t, strength: 6, family: "wolves", terrain: "f" };
    const pack: any = L.mergeSnapshot(st, clone(st), grid);
    const battle: any = B.createBattle(L.battleSetup(pack, grid));
    expect(battle.units.some((u: any) => u.side === "them" && u.beast === "bear")).toBe(true);
  });
  test("a party of two or three meets a large gang with its own count step", () => {
    // Below the gang size every party keeps the old step of 2.
    expect(L.quickCountAdjustment(4, 2)).toBe(-2);
    expect(L.quickCountAdjustment(4, 3)).toBe(-Math.round(2 * (4 / 3 - 1)));
    // From five foes a pair uses 4 and a trio uses 1.
    expect(L.quickCountAdjustment(8, 2)).toBe(-12);
    expect(L.quickCountAdjustment(8, 3)).toBe(-2);
    // A lone hero and a party of four keep 2 at any size.
    expect(L.quickCountAdjustment(5, 1)).toBe(-8);
    expect(L.quickCountAdjustment(8, 4)).toBe(-2);
  });
  test("quick fight counts foes and company, including a lone hero", () => {
    const { state } = L.newWorld({ seed: "quick-count" });
    const st: any = state;
    st.pause = { kind: "beasts", t: 0, strength: 4, family: "wolves", count: 1 };
    const one = L.quickFightMod(st, 4, 0);
    st.pause.count = 2;
    expect(L.quickFightMod(st, 4, 0)).toBeLessThan(one);
    expect(L.quickFightMod(st, 4, 2)).toBeGreaterThan(L.quickFightMod(st, 4, 0));
    st.pause = { kind: "band", t: 0 };
    st.band.size = 8;
    expect(L.bandOdds(L.quickFightMod(st, 6, 0)).yesbut + L.bandOdds(L.quickFightMod(st, 6, 0)).full).toBe(0);
    expect(L.fightOdds(st, 6)).toEqual(L.bandOdds(L.quickFightMod(st, 6)));
  });
  test("quick fight shown bands use the modifier rolled for each group size", () => {
    const { state, grid } = L.newWorld({ seed: "quick-odds-parity" });
    for (const kind of ["robbers", "beasts", "band"]) for (const count of [1, 2, 3, 8]) {
      if (kind === "beasts" && count > 3) continue;
      const st: any = clone(state);
      st.band.size = count; st.band.strength = 4;
      st.pause = kind === "band" ? { kind, t: 0, strength: 4, terrain: "." } : { kind, t: 0, strength: 4, count, family: "wolves", terrain: "." };
      const shown = L.fightOdds(st, 4);
      const modifier = L.quickFightMod(st, 4);
      const result: any = L.resolve(st, grid, "fight");
      expect(result.ok).toBe(true);
      expect(result.result.fight.roll.mod).toBe(modifier);
      expect(shown).toEqual(L.bandOdds(result.result.fight.roll.mod));
    }
  });
  test("local robbers persist and never change the named band or its contracts", () => {
    const { state, grid } = L.newWorld({ seed: "local-robbers" });
    const st: any = state;
    st.pause = { kind: "robbers", t: st.clock.t, strength: 4, count: 2, terrain: "." };
    const loaded: any = L.mergeSnapshot(st, clone(st), grid);
    const before = clone(loaded.band);
    const contracts = clone(loaded.guild.board);
    const setup: any = L.battleSetup(loaded, grid);
    expect(setup.foe).toEqual({ kind: "band", strength: 4, count: 2 });
    expect(B.createBattle(setup).units.filter((u: any) => u.side === "them")).toHaveLength(2);
    expect(L.resolveBattle(loaded, grid, { band: "full", hero: 1 }).ok).toBe(true);
    expect(loaded.band).toEqual(before);
    expect(loaded.guild.board).toEqual(contracts);
    const quick: any = L.mergeSnapshot(st, clone(st), grid);
    const modifier = L.quickFightMod(quick, 4);
    const result: any = L.resolve(quick, grid, "fight");
    expect(result.ok).toBe(true);
    expect(result.result.fight.total - modifier).toBeGreaterThanOrEqual(2);
    expect(result.result.fight.total - modifier).toBeLessThanOrEqual(12);
    expect(quick.band).toEqual(before);
  });
  test("the same seed gives the same battle", () => {
    expect(make()).toEqual(make());
  });
  test("every figure stands on a free cell of its own, the party in the zone", () => {
    for (let i = 0; i < 200; i++) {
      const b: any = make({ seed: `x${i}`, ground: [".", "f", "h", "s", "m"][i % 5], river: i % 3 === 0, raid: i % 7 === 0, foe: i % 4 ? { kind: "band", size: 2 + (i % 30), strength: 1 + (i % 12) } : { kind: "beasts", strength: 3 + (i % 5) } });
      const cells = b.units.map((u: any) => B.key(u.c, u.r));
      expect(new Set(cells).size).toBe(cells.length);
      for (const u of b.units) {
        expect(B.inBoard(u.c, u.r)).toBe(true);
        expect(b.blockers[B.key(u.c, u.r)]).toBeUndefined();
        if (u.side === "us") expect(u.c).toBeLessThan(B.RULES.zone);
      }
    }
  });
  test("a band's men are all there as figures", () => {
    for (const size of [2, 4, 5, 8, 17, 30]) {
      const b: any = make({ foe: { kind: "band", size, strength: 6 } });
      expect(b.units.filter((u: any) => u.side === "them").reduce((s: number, u: any) => s + u.count, 0)).toBe(size);
    }
  });
  test("small groups contain individual men or wolves with count-independent stats", () => {
    // the figures as the type and strength make them: each foe's own roll left out
    const vary = { ...B.RULES.level.vary };
    Object.assign(B.RULES.level.vary, { hp: 0, rest: 0 });
    try {
      for (const kind of ["band", "beasts"]) for (const strength of [3, 4, 5]) {
        let first: any;
        for (const count of [1, 2, 3]) {
          const opts = { seed: "small", foe: { kind, count, strength }, deploy: false };
          const b = make(opts);
          const foes = b.units.filter((u: any) => u.side === "them");
          expect(foes).toHaveLength(count);
          for (const u of foes) {
            expect(u.count).toBe(1);
            expect(u.cmd).toBe(false);
            expect(u.beast).toBe(kind === "beasts" ? "wolf" : null);
            first ??= [u.per, u.pw];
            expect([u.per, u.pw]).toEqual(first);
          }
          const copy = make(opts);
          B.autoBattle(b);
          B.autoBattle(copy);
          expect(b).toEqual(copy);
        }
      }
    } finally {
      Object.assign(B.RULES.level.vary, vary);
    }
  });
  test("a count of nothing is no count", () => {
    const foes = (count: unknown) => make({ foe: { kind: "band", size: 8, strength: 6, count } }).units.filter((u: any) => u.side === "them");
    for (const count of [null, 0]) expect(foes(count)).toEqual(foes(undefined));
  });
  test("uncounted foes retain the original figures", () => {
    // the figures as the type and strength make them: each foe's own roll left out
    const vary = { ...B.RULES.level.vary };
    Object.assign(B.RULES.level.vary, { hp: 0, rest: 0 });
    try {
      const cases = [
        [{ kind: "band", size: 8, strength: 6 }, [["line", 1, 33, 1.255813953488372, true], ["line", 3, 10, 0.5820233736206132, false], ["arch", 2, 7, 0.5153627776792673, false], ["skirm", 2, 7, 0.5153627776792673, false]]],
        [{ kind: "beasts", strength: 4 }, Array(3).fill(["skirm", 1, 21, 1.2093023255813955, false])],
      ] as const;
      for (const [foe, expected] of cases) {
        const b = make({ foe });
        expect(b.units.filter((u: any) => u.side === "them").map((u: any) => [u.type, u.count, u.per, u.pw, u.cmd])).toEqual(expected);
      }
    } finally {
      Object.assign(B.RULES.level.vary, vary);
    }
  });
  test("deployment: only inside the zone, then the battle starts", () => {
    const b: any = make({ deploy: true });
    expect(b.phase).toBe("deploy");
    expect(B.startBattle(b)).toBe(false);
    expect(B.deploy(b, "hero", 5, 3)).toBe(false);
    expect(B.deploy(b, "hero", 2, 3)).toBe(true);
    B.autoDeploy(b);
    expect(B.startBattle(b)).toBe(true);
    expect(b.phase).toBe("fight");
    expect(B.activeUnit(b)).toBeDefined();
  });
  test("a wounded hero starts wounded", () => {
    const b: any = make({ party: { mod: 1, hpShare: 0.5, companions } });
    expect(B.hpShare(B.unitById(b, "hero"))).toBeCloseTo(0.5, 1);
  });
});

describe("the blow", () => {
  test("friends next to the target add to the hit and to the morale loss", () => {
    const b = field();
    put(b, "hero", 3, 3);
    put(b, "foe1", 4, 3);
    put(b, "ally1", 0, 0);
    const hero = B.unitById(b, "hero");
    const foe = B.unitById(b, "foe1");
    const alone = B.preview(b, hero, foe);
    const [c, r] = B.neighbours(4, 3).find(([x, y]: number[]) => !(x === 3 && y === 3))!;
    put(b, "ally2", c, r);
    const flanked = B.preview(b, hero, foe);
    expect(flanked.hit).toBe(alone.hit + B.RULES.hit.flank);
    expect(flanked.morale).toBeGreaterThan(alone.morale);
  });
  test("forest hides from shots, a hill helps, an archer is poor up close", () => {
    const b = field();
    put(b, "ally1", 1, 3);
    put(b, "foe1", 4, 3);
    put(b, "hero", 0, 6);
    put(b, "ally2", 0, 0);
    const arch = B.unitById(b, "ally1");
    const foe = B.unitById(b, "foe1");
    const open = B.preview(b, arch, foe).hit;
    b.terrain[3] = "ppppfpppp";
    expect(B.preview(b, arch, foe).hit).toBe(open - B.RULES.hit.cover);
    b.terrain[3] = "phppppppp";
    expect(B.preview(b, arch, foe).hit).toBe(open + B.RULES.hit.height);
    b.terrain[3] = "ppppppppp";
    put(b, "foe1", 2, 3);
    expect(B.preview(b, arch, foe).hit).toBe(open - B.RULES.hit.close);
  });
  test("a squad's damage grows more slowly than its count", () => {
    const b = field();
    const foe = B.unitById(b, "foe1");
    const hero = B.unitById(b, "hero");
    foe.count = 1;
    const one = B.preview(b, foe, hero).hi;
    foe.count = 16;
    const many = B.preview(b, foe, hero).hi;
    expect(many).toBeGreaterThan(one * 3);
    expect(many).toBeLessThan(one * 12);
  });
});

describe("a turn", () => {
  test("one move, then an action passes the turn on", () => {
    const b: any = make();
    const first = B.activeUnit(b);
    const [c, r] = B.unkey(Object.keys(B.reachCells(b, first))[0]);
    expect(B.act(b, { k: "move", c, r }).ok).toBe(true);
    expect(B.act(b, { k: "move", c, r }).error).toBe("moved");
    expect(B.act(b, { k: "guard" }).ok).toBe(true);
    expect(B.activeUnit(b).id).not.toBe(first.id);
  });
  test("a figure cannot walk through foes or onto blockers", () => {
    const b = field();
    put(b, "hero", 0, 0);
    b.blockers = { "1,0": "rock", "0,1": "wall" };
    expect(Object.keys(B.reachCells(b, B.unitById(b, "hero")))).toEqual([]);
  });
  test("a strike out of reach is refused", () => {
    const b = field();
    only(b, ["hero", "foe1"]);
    put(b, "hero", 0, 0);
    put(b, "foe1", 8, 6);
    expect(B.act(b, { k: "strike", target: "foe1" }).error).toBe("target");
  });
  test("morale at zero takes a figure off the field and ends a battle with no one left", () => {
    const b = field();
    only(b, ["hero", "foe1"]);
    put(b, "hero", 3, 3);
    put(b, "foe1", 4, 3);
    const foe = B.unitById(b, "foe1");
    foe.morale = 1;
    for (let i = 0; i < 40 && b.phase === "fight"; i++) B.activeUnit(b).side === "us" ? B.act(b, { k: "strike", target: "foe1" }) : B.act(b, { k: "wait" });
    expect(foe.gone).toBe("rout");
    expect(b.winner).toBe("us");
  });
  test("the hero holds the field with no morale while healthy, and runs only below the hold share", () => {
    const b = field();
    only(b, ["hero", "foe1"]);
    put(b, "hero", 0, 0);
    put(b, "foe1", 8, 6);
    const hero = B.unitById(b, "hero");
    const round = () => { for (let i = 0; i < 2 && b.phase === "fight"; i++) B.act(b, { k: "wait" }); };
    b.turn = b.order.indexOf("hero");
    hero.morale = 0;
    hero.pool = Math.round(hero.per * (B.RULES.morale.hold + 0.3));
    round();
    expect(hero.gone).toBeNull();
    hero.pool = Math.max(1, Math.floor(hero.per * (B.RULES.morale.hold - 0.1)));
    round();
    expect(hero.gone).toBe("rout");
  });
  test("a companion of the line holds with no morale while healthy, an archer runs", () => {
    for (const [type, runs] of [["line", false], ["arch", true]] as const) {
      const b: any = make({ party: { mod: 1, companions: [{ who: "c1", name: "A", type }] } });
      b.blockers = {};
      b.terrain = Array.from({ length: B.RULES.rows }, () => "p".repeat(B.RULES.cols));
      only(b, ["ally1", "foe1"]);
      put(b, "ally1", 0, 0);
      put(b, "foe1", 8, 6);
      const mate = B.unitById(b, "ally1");
      b.turn = b.order.indexOf("ally1");
      mate.morale = 0;
      mate.pool = Math.round(mate.per * 0.8);
      for (let i = 0; i < 2 && b.phase === "fight"; i++) B.act(b, { k: "wait" });
      expect(mate.gone).toBe(runs ? "rout" : null);
    }
  });
  test("the loss of a commander shakes the whole side", () => {
    const b = field();
    put(b, "foe0", 4, 3);
    put(b, "hero", 3, 3);
    const leader = B.unitById(b, "foe0");
    const far = B.unitById(b, "foe3");
    put(b, "foe3", 8, 6);
    leader.pool = 1;
    b.turn = b.order.indexOf("hero");
    const before = far.morale;
    for (let i = 0; i < 60 && !leader.gone && b.phase === "fight"; i++) {
      b.turn = b.order.indexOf("hero");
      B.act(b, { k: "strike", target: "foe0" });
    }
    expect(leader.gone).toBe("fell");
    expect(far.morale).toBeLessThanOrEqual(before - B.RULES.morale.fallCmd);
  });
  test("retreat ends the battle as a flight", () => {
    const b: any = make();
    B.retreat(b);
    expect(b.phase).toBe("over");
    expect(B.outcomeOf(b)).toMatchObject({ band: "nobut", fled: true });
  });
});

describe("code on both sides", () => {
  test("every battle ends, with a winner and no one on a shared cell", () => {
    for (let i = 0; i < 120; i++) {
      const b: any = make({ seed: `a${i}`, ground: [".", "f", "h", "s"][i % 4], deploy: true, foe: i % 3 ? { kind: "band", size: 3 + (i % 20), strength: 4 + (i % 6) } : { kind: "beasts", strength: 3 + (i % 5) }, party: { mod: 1 + (i % 4), companions: i % 5 ? companions : [] } });
      B.autoBattle(b);
      expect(b.phase).toBe("over");
      expect(["us", "them"]).toContain(b.winner);
      const cells = B.standing(b).map((u: any) => B.key(u.c, u.r));
      expect(new Set(cells).size).toBe(cells.length);
    }
  }, 30000);
  test("a battle is plain data: a copy plays out the same", () => {
    const a: any = make({ seed: "copy" });
    for (let i = 0; i < 5; i++) B.autoTurn(a);
    const b = clone(a);
    expect(B.autoBattle(a)).toEqual(B.autoBattle(b));
  });
});

describe("the world takes the result", () => {
  function atPause(kind: string) {
    const w = L.newWorld({ seed: "w", lang: "uk" });
    const st: any = w.state;
    if (kind === "raid") {
      const v = st.places.find((p: any) => p.kind === "village");
      st.party.at = [v.x, v.y];
      st.pause = { kind, t: 5, place: v.id };
    } else st.pause = { kind, t: 5, strength: 5 };
    return { st, grid: w.grid };
  }
  test("setup: the cell's ground, the foe and two companions with free names", () => {
    const { st, grid } = atPause("band");
    const s: any = L.battleSetup(st, grid);
    expect(s.foe.size).toBe(st.band.size);
    expect(s.party.companions.map((c: any) => c.type)).toEqual(["arch", "mage"]);
    const names = st.people.map((p: any) => p.name);
    for (const c of s.party.companions) expect(names).not.toContain(c.name);
    expect(L.companionsOf(st)).toEqual(s.party.companions);
    expect(s.deploy).toBe(true);
    expect(() => B.createBattle(s)).not.toThrow();
    expect((L.battleSetup(atPause("raid").st, grid) as any).deploy).toBe(false);
    st.pause = { kind: "traveller", t: 5 };
    expect(L.battleSetup(st, grid)).toBeNull();
  });
  test("a clean win: loot, the hero's wounds from the battle, the pause is over", () => {
    const { st, grid } = atPause("band");
    const purse = st.party.purse;
    const out: any = L.resolveBattle(st, grid, { band: "full", hero: 0.5 }, {});
    expect(out.ok).toBe(true);
    expect(st.pause).toBeNull();
    expect(st.party.hp).toBe(Math.round(st.party.hpMax * 0.5));
    expect(st.party.purse).toBeGreaterThan(purse);
  });
  test("a hero who fell in a won battle is carried on with one health", () => {
    const { st, grid } = atPause("beasts");
    const out: any = L.resolveBattle(st, grid, { band: "yesbut", hero: 0 }, {});
    expect(st.party.hp).toBe(1);
    expect(out.result.fight.downed).toBe(false);
  });
  test("a lost battle robs; the hero down is carried home, and dies only when fought to the end", () => {
    const a = atPause("band");
    const out: any = L.resolveBattle(a.st, a.grid, { band: "miss", hero: 0 }, {});
    expect(out.result.fight.downed).toBe(true);
    expect(a.st.dead).toBeNull();
    expect(a.st.party.purse).toBeLessThan(L.RULES.purse);
    const b = atPause("band");
    L.resolveBattle(b.st, b.grid, { band: "miss", hero: 0.4 }, { toEnd: true });
    expect(b.st.dead).not.toBeNull();
  });
  test("a retreat costs coins but no death", () => {
    const { st, grid } = atPause("band");
    L.resolveBattle(st, grid, { band: "nobut", hero: 0.9, fled: true }, { toEnd: true });
    expect(st.dead).toBeNull();
    expect(st.party.purse).toBeLessThan(L.RULES.purse);
  });
  test("a won raid is thanked", () => {
    const { st, grid } = atPause("raid");
    const out: any = L.resolveBattle(st, grid, { band: "full", hero: 1 }, {});
    expect(out.result.fight.thanks).toBe(L.RULES.raidLoot);
  });
  test("no battle result without a fight pause", () => {
    const { st, grid } = atPause("band");
    st.pause = null;
    expect(L.resolveBattle(st, grid, { band: "full", hero: 1 }, {}).ok).toBe(false);
  });
});

describe("pictures", () => {
  function host() {
    const files = new Map<string, string>([["saves/w1/state.json", "{}"]]);
    return {
      files,
      fs: {
        read: (p: string) => {
          if (!files.has(p)) throw new Error("no file");
          return files.get(p)!;
        },
        write: (p: string, v: string) => void files.set(p, v),
        remove: (p: string) => void files.delete(p),
      },
    };
  }
  const url = "/battle/w1/portraits";
  const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  test("keeps, replaces and removes a picture", () => {
    const h = host();
    const put = (body: unknown) => B.handleRoute({ method: "PUT", path: url, body }, h) as any;
    expect((B.handleRoute({ method: "GET", path: url }, h) as any).json).toEqual({ portraits: {}, minis: {} });
    // a miniature is kept beside the avatar: a figurine of the app's own or a picture, never "" or another name
    expect(put({ who: "c1", mini: "us-arch:1" }).json.minis).toEqual({ c1: "us-arch:1" });
    expect(put({ who: "c1", mini: jpeg }).json.minis).toEqual({ c1: jpeg });
    for (const wrong of ["", "them-boss:0", "us-arch", 'us-arch:1"/>']) expect(put({ who: "c1", mini: wrong }).status).toBe(400);
    expect(put({ who: "c1", mini: null }).json).toEqual({ portraits: {}, minis: {} });
    expect(put({ who: "c1", data: jpeg }).json.portraits).toEqual({ c1: jpeg });
    expect(put({ who: "c1", data: "" }).json.portraits).toEqual({ c1: "" });
    expect(put({ who: "c1", data: null }).json.portraits).toEqual({});
  });
  test("takes only small images and plain figure ids", () => {
    const h = host();
    const put = (body: unknown) => (B.handleRoute({ method: "PUT", path: url, body }, h) as any).status;
    expect(put({ who: "c1", data: "javascript:alert(1)" })).toBe(400);
    expect(put({ who: "c1", data: 'data:image/png;base64,AAAA"/><script>' })).toBe(400);
    expect(put({ who: "c1", data: "data:image/svg+xml;base64,AAAA" })).toBe(400);
    expect(put({ who: "c1", data: `data:image/png;base64,${"A".repeat(70000)}` })).toBe(400);
    expect(put({ who: "__proto__", data: jpeg })).toBe(400);
    expect((B.handleRoute({ method: "GET", path: "/battle/zz/portraits" }, h) as any).status).toBe(404);
    expect(B.handleRoute({ method: "GET", path: "/land/saves" }, h)).toBeNull();
  });
});

describe("agility and the hit chance", () => {
  const sheetOf = (agi: number) => ({ attrs: { mig: 3, agi, end: 3, wit: 3, pre: 3, wil: 3 } });
  // a hero with the given Agility next to a foe, bare field, no other modifier
  const duel = (heroAgi: number, foeAgi = 0) => {
    const b: any = B.createBattle({ seed: "agi", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, sheet: sheetOf(heroAgi), companions: [] }, deploy: false });
    const h = B.unitById(b, "hero");
    const f = b.units.find((u: any) => u.side === "them");
    f.agi = foeAgi;
    return { b, h, f };
  };

  test("a quicker hero hits more often and is hit less often, by the same step", () => {
    const base = duel(3);
    const quick = duel(8);
    const step = B.RULES.sheet.agiHit;
    expect(B.preview(quick.b, quick.h, quick.f, quick.h, "strike").hit - B.preview(base.b, base.h, base.f, base.h, "strike").hit).toBe(5 * step);
    expect(B.preview(base.b, base.f, base.h, base.f, "strike").hit - B.preview(quick.b, quick.f, quick.h, quick.f, "strike").hit).toBe(5 * step);
  });

  test("a clumsy hero is worse off, and the modifier is named in the preview", () => {
    const { b, h, f } = duel(1);
    const p = B.preview(b, h, f, h, "strike");
    expect(p.mods.find((m: any) => m.k === "agility")?.v).toBe(-2 * B.RULES.sheet.agiHit);
    const start = duel(3);
    expect(B.preview(start.b, start.h, start.f, start.h, "strike").mods.some((m: any) => m.k === "agility")).toBe(false);
  });

  test("two equally quick figures cancel out, and a quick foe dodges a quick hero less", () => {
    const even = duel(7, 4);
    expect(B.preview(even.b, even.h, even.f, even.h, "strike").mods.some((m: any) => m.k === "agility")).toBe(false);
    const quickFoe = duel(3, 4);
    const plain = duel(3);
    expect(B.preview(quickFoe.b, quickFoe.h, quickFoe.f, quickFoe.h, "strike").hit).toBeLessThan(B.preview(plain.b, plain.h, plain.f, plain.h, "strike").hit);
  });

  test("a companion's sheet counts too, and the chance stays inside its limits", () => {
    const b: any = B.createBattle({ seed: "agi2", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [{ who: "c1", name: "A", type: "arch", sheet: sheetOf(10) }] }, deploy: false });
    expect(B.unitById(b, "ally1").agi).toBe(7);
    const f = b.units.find((u: any) => u.side === "them");
    f.agi = -2; // far below the start value
    for (let i = 0; i < 3; i++) {
      const p = B.preview(b, B.unitById(b, "ally1"), f, B.unitById(b, "ally1"), "strike");
      expect(p.hit).toBeLessThanOrEqual(B.RULES.hit.max);
      expect(p.hit).toBeGreaterThanOrEqual(B.RULES.hit.min);
    }
  });

  test("the sheet's attributes make `unitFromSheet` give the points over the start", () => {
    expect(B.unitFromSheet(sheetOf(8), "line").agi).toBe(5);
    expect(B.unitFromSheet(undefined, "line").agi).toBe(0);
  });
});

describe("a point of Might shows in the damage", () => {
  // the mean damage of a hero's blows on a foe with a big pool, over many seeds; every blow that hits counts
  const meanHit = (mig: number, n = 500) => {
    let sum = 0, hits = 0;
    for (let i = 0; i < n; i++) {
      const b: any = B.createBattle({ seed: `might-${i}`, ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, sheet: { attrs: { mig, agi: 3, end: 3, wit: 3, pre: 3, wil: 3 } }, companions: [] }, deploy: false });
      only(b, ["hero", "foe0"]);
      put(b, "foe0", 4, 3);
      put(b, "hero", 3, 3);
      const foe = B.unitById(b, "foe0");
      foe.pool = foe.per * foe.max * 50;
      foe.agi = 0;
      b.turn = b.order.indexOf("hero");
      for (const e of B.act(b, { k: "strike", target: "foe0" }).events || []) if (e.k === "hit" && e.id === "foe0") { sum += e.dmg; hits++; }
    }
    return { mean: sum / hits, hits };
  };

  test("the mean damage follows the attack to the decimal, so +5% is not rounded away", () => {
    const low = meanHit(3);
    const high = meanHit(6); // +15% attack
    expect(high.mean / low.mean).toBeGreaterThan(1.1);
    expect(high.mean / low.mean).toBeLessThan(1.2);
  });
  test("a blow stays inside the range the preview shows", () => {
    const b: any = B.createBattle({ seed: "range", ground: ".", foe: { kind: "band", size: 8, strength: 6 }, party: { mod: 1, companions: [] }, deploy: false });
    only(b, ["hero", "foe0"]);
    put(b, "foe0", 4, 3);
    put(b, "hero", 3, 3);
    const foe = B.unitById(b, "foe0");
    const p = B.preview(b, B.unitById(b, "hero"), foe, null, "strike");
    expect(p.avg).toBeGreaterThanOrEqual(p.lo);
    expect(p.avg).toBeLessThanOrEqual(p.hi);
  });
});

describe("walking around what blocks, at each creature's pace", () => {
  test("a walk goes cell by cell around rocks and crates, and the event names every cell", () => {
    const b: any = field();
    only(b, ["hero", "foe1"]);
    put(b, "hero", 2, 2);
    put(b, "foe1", 8, 3);
    // a wall of crates and rocks across the way, with one gap at the top
    for (let r = 1; r < B.RULES.rows; r++) b.blockers[B.key(3, r)] = r % 2 ? "wall" : "rock";
    b.turn = b.order.indexOf("hero");
    const reach = B.reachCells(b, B.unitById(b, "hero"));
    expect(reach[B.key(4, 2)]).toBeUndefined(); // straight through the crate is not a walk
    const to = [4, 1];
    expect(reach[B.key(4, 1)]).toBe(3); // the way round, through the gap at the top
    const out: any = B.act(b, { k: "move", c: to[0], r: to[1] });
    expect(out.ok).toBe(true);
    const move = out.events.find((e: any) => e.k === "move");
    expect(move.path.at(-1)).toEqual(to);
    expect(move.path).toContainEqual([3, 0]);
    let at = move.from;
    for (const cell of move.path) {
      expect(B.dist({ c: at[0], r: at[1] }, { c: cell[0], r: cell[1] })).toBe(1);
      expect(b.blockers[B.key(cell[0], cell[1])]).toBeUndefined();
      at = cell;
    }
  });
  test("the code steering the foes never ends a walk on or across a blocker", () => {
    for (let i = 0; i < 40; i++) {
      const b: any = B.createBattle({ seed: `walk${i}`, ground: i % 2 ? "m" : ".", foe: { kind: "beasts", strength: 3 + (i % 6), family: ["wolves", "dead", "golems", "spiders"][i % 4] }, party: { mod: 1, companions } });
      if (b.phase === "deploy") { B.autoDeploy(b); B.startBattle(b); }
      for (let turn = 0; turn < 300 && b.phase === "fight"; turn++) {
        for (const e of B.autoTurn(b)) {
          if (e.k !== "move" || e.pushed) continue;
          let at = e.from;
          for (const cell of e.path) {
            expect(B.dist({ c: at[0], r: at[1] }, { c: cell[0], r: cell[1] })).toBe(1);
            expect(b.blockers[B.key(cell[0], cell[1])]).toBeUndefined();
            at = cell;
          }
        }
      }
    }
  });
  test("each creature walks at its own pace: the dead and golems slow, wolves and spiders quick", () => {
    const pace = (family: string) => {
      const b: any = B.createBattle({ seed: "s", ground: ".", foe: { kind: "beasts", strength: 8, family }, party: {}, deploy: false });
      return b.units.filter((u: any) => u.side === "them").map((u: any) => B.moveOf(u));
    };
    expect(pace("wolves")).toEqual([3, 5, 5, 5]); // the bear, then the wolves
    expect(pace("dead")).toEqual([2, 2, 2, 2]);
    expect(pace("golems")).toEqual([2, 2, 2, 2]);
    expect(pace("spiders")).toEqual([3, 5, 5, 5]);
    // every creature of land's catalogue has a pace, and a man walks as his type
    for (const id of Object.keys((L as any).CREATURES)) expect((B as any).BEAST_MOVE[id]).toBeGreaterThan(0);
    const band: any = make();
    for (const u of band.units) expect(B.moveOf(u)).toBe(B.RULES.types[u.type].move);
    // a single dead (a counted meeting) is as slow as a pack of them
    const one: any = B.createBattle({ seed: "s", ground: ".", foe: { kind: "beasts", strength: 4, family: "dead", count: 1 }, party: {}, deploy: false });
    expect(B.moveOf(one.units.find((u: any) => u.side === "them"))).toBe(2);
  });
});
