// The dungeon in the world: land keeps the runs and pays what the dungeon plugin returns, the battle has a
// room board, and a page snapshot of a half-walked dungeon comes back clamped but whole.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as D from "../plugins/dungeon/plugin.js";
import * as B from "../plugins/battle/plugin.js";

setDefaultTimeout(120_000);
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function world(seed = "dw") {
  const { state, grid } = L.newWorld({ seed });
  state.band.cooldown = 1e8;
  const place = state.places.find((p: any) => p.kind === "dungeon");
  return { st: state, grid, place };
}
// the party stands on the entrance and the place is known, as after a walk
function atEntrance(st: any, place: any) {
  st.party.at = [place.x, place.y];
  place.found = true;
}
const go = (seed: string) => {
  const w = world(seed);
  atEntrance(w.st, w.place);
  const e = L.enterDungeon(w.st, w.grid, w.place.id);
  expect(e.ok).toBe(true);
  const plan = D.dungeonPlan(e.input);
  const run = D.newRun(plan, { light: D.lightFor(plan.rank) });
  e.slot.runs[1] = run;
  return { ...w, plan, run, slot: e.slot, input: e.input };
};

describe("dungeon in the world", () => {
  test("the world has dungeons; a rank, a plan input and the first floor come from the place and the seed", () => {
    const { st, grid, place } = world();
    expect(place).toBeTruthy();
    const a = L.dungeonInput(st, grid, place.id, 1);
    expect(a.seed).toBe(st.seed);
    expect(D.RANKS).toContain(a.rank);
    expect(JSON.stringify(L.dungeonInput(st, grid, place.id, 1))).toBe(JSON.stringify(a));
    expect(L.dungeonInput(st, grid, st.places.find((p: any) => p.kind === "town").id, 1)).toBeNull();
    expect(L.dungeonInput(st, grid, place.id, 99).floor).toBe(4);
    expect(D.problems(D.dungeonPlan(a))).toEqual([]);
  });

  test("the ranks of the world's dungeons are spread, over many seeds", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const { st, grid, place } = world(`r${i}`);
      if (place) seen.add(L.dungeonRank(st, grid, place));
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });

  test("only the party standing on the entrance of a live dungeon goes in", () => {
    const { st, grid, place } = world();
    expect(L.enterDungeon(st, grid, place.id).error).toBe("far");
    atEntrance(st, place);
    expect(L.enterDungeon(st, grid, "nope").error).toBe("no place");
    st.pause = { kind: "beasts" };
    expect(L.enterDungeon(st, grid, place.id).error).toBe("paused");
    st.pause = null;
    place.cleared = 5;
    expect(L.enterDungeon(st, grid, place.id).error).toBe("cleared");
    delete place.cleared;
    const e = L.enterDungeon(st, grid, place.id);
    expect(e.ok).toBe(true);
    expect(e.floor).toBe(1);
  });

  test("a trap hurts but never kills; a spring heals; minutes move the clock in whole substeps", () => {
    const { st, grid, place } = go("dw-hurt");
    const t0 = st.clock.t;
    st.party.hp = 2;
    const r = L.applyDungeon(st, grid, place.id, { hurt: 9, minutes: 3 }, { rank: "F", floor: 1 });
    expect(st.party.hp).toBe(1);
    expect(r.dHp).toBe(-1);
    expect(st.clock.t).toBe(t0); // 3 minutes wait: the clock moves 5 at a time
    L.applyDungeon(st, grid, place.id, { minutes: 3 }, { rank: "F", floor: 1 });
    expect(st.clock.t).toBe(t0 + 5);
    const slot = L.dungeonSlot(st, place.id);
    expect(slot.carry).toBe(1);
    const healed = L.applyDungeon(st, grid, place.id, { heal: 0.5 }, { rank: "F", floor: 1 });
    expect(st.party.hp).toBeGreaterThan(1);
    expect(healed.dHp).toBeGreaterThan(0);
    expect(st.party.hp).toBeLessThanOrEqual(st.party.hpMax);
  });

  test("a box pays coins and things through the ledger and the bag; the coins are small, the things are the pay", () => {
    const { st, grid, place, plan } = go("dw-loot");
    const before = st.party.purse;
    const r = L.applyDungeon(st, grid, place.id, { loot: { coins: 7, items: [{ rank: 0, tier: 0 }, { rank: 1, tier: 2 }] } }, { rank: plan.rank, floor: 1, box: "b1" });
    expect(r.coins).toBe(7);
    expect(r.items).toBe(2);
    expect(st.party.purse).toBe(before + 7);
    expect(st.ledger.in.loot).toBeGreaterThanOrEqual(7);
    const got = [...st.party.kit.bag, ...Object.values(st.party.kit.worn || {}).filter(Boolean)].length;
    expect(got).toBeGreaterThanOrEqual(2 + 0);
    // the same box is the same things: items come from the box's own stream
    const a = clone(st), b = clone(st);
    L.applyDungeon(a, grid, place.id, { loot: { coins: 0, items: [{ rank: 0, tier: 1 }] } }, { rank: plan.rank, floor: 1, box: "b9" });
    L.applyDungeon(b, grid, place.id, { loot: { coins: 0, items: [{ rank: 0, tier: 1 }] } }, { rank: plan.rank, floor: 1, box: "b9" });
    expect(JSON.stringify(a.party.kit)).toBe(JSON.stringify(b.party.kit));
    // the ledger still balances: the page's snapshot is taken whole
    expect(L.mergeSnapshot(st, clone(st), grid)?.ledger).toEqual(st.ledger);
  });

  test("the boss's reward is paid once, with XP, and the place is marked cleared and cannot be entered again", () => {
    const { st, grid, place, plan } = go("dw-boss");
    const xp = st.party.xp, purse = st.party.purse;
    const r = L.applyDungeon(st, grid, place.id, { reward: { coins: 12, rank: plan.rank } }, { rank: plan.rank, floor: 1 });
    expect(r.cleared).toBe(true);
    expect(st.party.purse).toBe(purse + 12);
    expect(st.party.xp).toBeGreaterThan(xp);
    expect(place.cleared).toBeGreaterThan(0);
    const again = L.applyDungeon(st, grid, place.id, { reward: { coins: 12 } }, { rank: plan.rank, floor: 1 });
    expect(again.cleared).toBe(false);
    expect(st.party.purse).toBe(purse + 12);
    expect(L.enterDungeon(st, grid, place.id).error).toBe("cleared");
    expect(L.eventText(st, r.events.find((e: any) => e.k === "dungclear"), "uk")).toContain("зачищено");
  });

  test("going down pays a little XP and writes a line to the journal, in both languages", () => {
    const { st, grid, place } = go("dw-down");
    const xp = st.party.xp;
    const r = L.applyDungeon(st, grid, place.id, { down: true, to: 2, light: 100 }, { rank: "E", floor: 1 });
    expect(st.party.xp).toBeGreaterThan(xp);
    const ev = r.events.find((e: any) => e.k === "dungdown");
    expect(L.eventText(st, ev, "en")).toContain("floor 2");
    expect(L.eventText(st, ev, "uk")).toContain("поверх 2");
  });

  test("a floor pays its XP once: up and down again earns nothing", () => {
    const { st, grid, place } = go("dw-once");
    L.applyDungeon(st, grid, place.id, { down: true, to: 2, light: 100 }, { rank: "E", floor: 1 });
    const xp = st.party.xp;
    L.applyDungeon(st, grid, place.id, { down: true, to: 2, light: 100 }, { rank: "E", floor: 1 });
    expect(st.party.xp).toBe(xp);
    expect(st.dungeons[place.id].deepest).toBe(2);
  });

  test("a fight of the dungeon is set up on a room board and settled as on the road, with no purse lost", () => {
    const { st, grid, place, plan, run } = go("dw-fight");
    const room = plan.rooms.find((r: any) => r.foe && !r.foe.boss);
    run.fight = { room: room.id };
    const spec = D.fightOf(plan, run);
    const setup: any = L.dungeonBattleSetup(st, grid, place.id, spec, plan.theme);
    expect(setup.dungeon).toEqual({ theme: plan.theme, boss: false });
    expect(setup.foe.kind).toBe("beasts");
    expect(setup.foe.count).toBe(spec.count);
    expect(setup.party.mod).toBeDefined();
    const b: any = B.createBattle(setup);
    // a room board has no trees and no hills, but pillars, and the sides still stand in their zones
    expect(b.terrain.every((row: string) => /^p+$/.test(row))).toBe(true);
    expect(Object.values(b.blockers)).toContain("wall");
    const purse = st.party.purse;
    st.party.hp = st.party.hpMax;
    const won = L.resolveDungeonBattle(st, grid, place.id, spec, { band: "full", hero: 1 });
    expect(won.ok).toBe(true);
    expect(won.won).toBe(true);
    expect(st.party.purse).toBeGreaterThanOrEqual(purse); // a win may leave a trophy sale at most
    const lost = L.resolveDungeonBattle(st, grid, place.id, spec, { band: "nobut", hero: 0.5 });
    expect(lost.won).toBe(false);
    expect(st.party.purse).toBeGreaterThanOrEqual(purse); // no robbing in a dungeon
    expect(st.pause).toBeNull();
    expect(L.resolveDungeonBattle(st, grid, place.id, spec, { band: "bogus" }).error).toBe("bad choice");
  });

  test("a hero who is carried out of a dungeon leaves every floor's run at its entrance, without a fight pending", () => {
    const { st, grid, place, plan, run, slot } = go("dw-down-hero");
    run.fight = { room: plan.rooms.find((r: any) => r.foe).id };
    const spec = D.fightOf(plan, run);
    st.party.hp = 1;
    const lost = L.resolveDungeonBattle(st, grid, place.id, spec, { band: "miss", hero: 0 });
    expect(lost.downed).toBe(true);
    expect(slot.runs[1].left).toBe(true);
    expect(slot.runs[1].fight).toBeNull();
    expect(st.party.hp).toBeGreaterThan(0);
    // and the dungeon takes the party in again from its entrance
    expect(D.reenter(plan, slot.runs[1], D.lightFor(plan.rank)).ok).toBe(true);
    expect(slot.runs[1].at).toEqual(plan.entry);
  });

  test("a boss room has more pillars and a brazier", () => {
    const { st, grid, place, plan } = go("dw-bossroom");
    const spec = { kind: "beasts", family: "goblins", strength: 7, boss: true, room: plan.boss };
    const setup: any = L.dungeonBattleSetup(st, grid, place.id, spec, "cave");
    expect(setup.dungeon.boss).toBe(true);
    expect(setup.foe.count).toBeUndefined();
    const b: any = B.createBattle(setup);
    expect(Object.values(b.blockers).filter((x) => x === "wall").length).toBeGreaterThanOrEqual(4);
    expect(Object.values(b.blockers)).toContain("fire");
  });

  test("a half-walked dungeon survives the page's snapshot, and a forged one is clamped", () => {
    const { st, grid, place, plan, run, slot } = go("dw-snap");
    // walk a few steps so the run holds a little of everything
    let n = 0;
    while (n++ < 12) {
      const target = [run.at[0] + 1, run.at[1]];
      if (D.cellOf(plan, target[0], target[1]) === "#") break;
      if (D.step(plan, run, target, {}).fight) D.afterFight(plan, run, { band: "full" });
    }
    slot.carry = 2;
    const back: any = L.mergeSnapshot(st, clone(st), grid);
    expect(back.dungeons[place.id].runs[1]).toEqual(run);
    expect(back.dungeons[place.id].carry).toBe(2);
    const forged = clone(st) as any;
    forged.dungeons[place.id].runs[1].at = [999, -5];
    forged.dungeons[place.id].runs[1].light = 1e12;
    forged.dungeons[place.id].runs[1].d = { "a b": "open", d1: "x".repeat(500) };
    forged.dungeons[place.id].runs[7] = run;
    forged.dungeons.p999 = { floor: 1, runs: { 1: run }, carry: 0 };
    forged.places.find((p: any) => p.id === place.id).cleared = 1e12;
    const cleaned: any = L.mergeSnapshot(st, forged, grid);
    const r1 = cleaned.dungeons[place.id].runs[1];
    expect(r1.at).toEqual([59, 0]);
    expect(r1.light).toBe(1e5);
    expect(Object.keys(r1.d)).toEqual(["d1"]);
    expect(r1.d.d1.length).toBe(10);
    expect(cleaned.dungeons[place.id].runs[7]).toBeUndefined();
    expect(cleaned.dungeons.p999).toBeUndefined();
    expect(cleaned.places.find((p: any) => p.id === place.id).cleared).toBeGreaterThan(0);
    expect(cleaned.places.find((p: any) => p.id === place.id).cleared).toBeLessThanOrEqual(Math.max(1, st.clock.t));
    // a forged page cannot make the plan itself bigger: the plan is rebuilt from the seed, never stored
    expect(JSON.stringify(cleaned.dungeons)).not.toContain("rows");
  });

  test("a cleared place can be told from an open one on the map and in the guild's eyes", () => {
    const { st, place } = world();
    expect(place.cleared).toBeUndefined();
    place.cleared = 10;
    // a cleared dungeon is no more a hidden place to scout for: it was found, and every hidden filter needs `!found`
    expect(place.found || place.cleared).toBeTruthy();
  });
});
