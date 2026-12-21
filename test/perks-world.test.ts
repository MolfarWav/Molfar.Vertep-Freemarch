import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const copy = (value: any) => JSON.parse(JSON.stringify(value));

function setup(id?: string) {
  const w = L.newWorld({ seed: "survival-perks" });
  w.state.party.sheet.skills.survival = { rank: 2, marks: 8 };
  if (id) w.state.party.sheet.perks = [id];
  w.state.band.cooldown = 100000;
  return w;
}

test("Hardy makes camp heal like an inn", () => {
  const a = setup(), b = setup("hardy");
  for (const w of [a, b]) {
    w.state.party.hp = 1;
    L.campParty(w.state, 8);
    L.advance(w.state, w.grid, 480);
  }
  expect(b.state.party.hp).toBeGreaterThan(a.state.party.hp);
  expect(b.state.party.hp).toBe(b.state.party.hpMax);
});

test("Forager reduces the road living price, but not the settlement price", () => {
  function paid(perk: boolean, outside: boolean) {
    const w = setup(perk ? "forager" : undefined);
    w.state.party.purse = 100;
    w.state.ledger.opening = 100;
    w.state.clock.t = 1435;
    w.state.party.living = { level: "modest", next: "modest", due: 1440, warned: true };
    if (outside) w.state.party.at = [0, 0];
    L.advance(w.state, w.grid, 5);
    return w.state.ledger.out.living;
  }
  expect(paid(false, true)).toBe(L.RULES.livingPrices.modest);
  expect(paid(true, true)).toBe(L.RULES.livingPrices.rough);
  expect(paid(true, false)).toBe(L.RULES.livingPrices.modest);
});

test("Keen eye adds one cell to map sight", () => {
  const a = setup(), b = setup();
  for (const w of [a, b]) w.state.party.sheet.skills.scouting = { rank: 2, marks: 8 };
  b.state.party.sheet.perks = ["keen_eye"];
  expect(L.sightOf(b.state)).toBe(L.sightOf(a.state) + 1);
});

test("Pathfinder improves off-road cost, preserves roads and routes by the adjusted cost", () => {
  const a = setup(), b = setup();
  for (const w of [a, b]) w.state.party.sheet.skills.scouting = { rank: 2, marks: 8 };
  b.state.party.sheet.perks = ["pathfinder"];
  const grid = { w: 3, h: 1, rows: ["..."], roads: [[2]] };
  for (const w of [a, b]) { w.state.party.at = [0, 0]; w.state.seen = ["111"]; }
  expect(L.partyStepCost(b.state, grid, [0, 0], [1, 0])).toBeLessThan(L.partyStepCost(a.state, grid, [0, 0], [1, 0]));
  expect(L.partyStepCost(b.state, grid, [1, 0], [2, 0])).toBe(L.partyStepCost(a.state, grid, [1, 0], [2, 0]));
  expect(L.planPath(b.state, grid, [2, 0]).minutes).toBe(L.partyStepCost(b.state, grid, [0, 0], [1, 0]) + L.partyStepCost(b.state, grid, [1, 0], [2, 0]));
});

function perkWorld(id: string, skill: string, rank = 4) {
  const w = L.newWorld({ seed: "perk-world-more" });
  w.state.party.rank = rank >= 4 ? "D" : "F";
  w.state.party.sheet.skills[skill] = { rank, marks: 25 };
  w.state.party.sheet.perks = [id];
  return w;
}
test("Toll talker reduces the band toll", () => {
  const w = perkWorld("toll_talker", "haggling", 2);
  const discounted = L.tollOf(w.state);
  w.state.party.sheet.skills.haggling.rank = 1;
  expect(discounted).toBe(Math.ceil(L.tollOf(w.state) * L.RULES.perk.tollShare));
});
test("Silver tongue raises the certain settlement to three quarters", () => {
  const w = perkWorld("silver_tongue", "haggling");
  w.state.guild.board.push({ id: "test", done: true, refused: "broke", reward: 40 });
  const before = w.state.party.purse;
  expect(L.settleContract(w.state, "test", "half").ok).toBe(true);
  expect(w.state.party.purse - before).toBe(30);
});
test("Shadow prevents coins being taken while hiding", () => {
  function lost(perk: boolean, t: number) {
    const w = perkWorld("shadow", "stealth", 2);
    if (!perk) w.state.party.sheet.perks = [];
    const village = w.state.places.find((p: any) => p.kind === "village");
    w.state.clock.t = t;
    w.state.party.purse = 100;
    w.state.pause = { kind: "raid", t, place: village.id };
    return L.resolve(w.state, w.grid, "hide").result.lost;
  }
  // the clock keys the roll: take an hour where hiding does cost coins without the perk
  const t = Array.from({ length: 48 }, (_, i) => i * 60).find((t) => lost(false, t) > 0);
  expect(t).toBeDefined();
  expect(lost(true, t!)).toBe(0);
});
test("Hunter adds coins on a beast victory", () => {
  const w = perkWorld("hunter", "survival");
  w.state.pause = { kind: "beasts", t: 0, strength: 3 };
  const out = L.resolveBattle(w.state, w.grid, { band: "full", hero: 1 });
  expect(out.result.fight.loot).toBe(L.RULES.perk.hunterCoins);
});
test("Cutpurse increases band loot", () => {
  function loot(perk: boolean) {
    const w = perkWorld("cutpurse", "stealth");
    if (!perk) w.state.party.sheet.skills.stealth.rank = 1;
    w.state.pause = { kind: "band", t: 0 };
    return L.resolveBattle(w.state, w.grid, { band: "full", hero: 1 }).result.fight.loot;
  }
  expect(loot(true)).toBe(Math.round(loot(false) * L.RULES.perk.cutpurseShare));
});
test("Field dressing restores health after a fight", () => {
  const w = perkWorld("field_dressing", "healing", 2);
  w.state.pause = { kind: "beasts", t: 0, strength: 3 };
  L.resolveBattle(w.state, w.grid, { band: "yesbut", hero: 0.5 });
  expect(w.state.party.hp).toBe(Math.round(w.state.party.hpMax * 0.5) + 1);
});
test("Field dressing does not take away the Shields mark", () => {
  function fight(perk: boolean) {
    const w = perkWorld("field_dressing", "healing", 2);
    if (!perk) w.state.party.sheet.skills.healing.rank = 1;
    w.state.party.sheet.skills.shields = { rank: 1, marks: 3 };
    w.state.party.kit.worn.offhand = { id: "s1", base: "shield", q: 1, known: true };
    w.state.pause = { kind: "beasts", t: 0, strength: 3 };
    L.resolveBattle(w.state, w.grid, { band: "yesbut", hero: 0.85 });
    return { hp: w.state.party.hp, hpMax: w.state.party.hpMax, marks: w.state.party.sheet.skills.shields.marks };
  }
  expect(fight(true).hp).toBe(fight(true).hpMax);
  expect(fight(true).marks).toBe(fight(false).marks);
  expect(fight(false).marks).toBe(4);
});
test("Herbalist accelerates rest", () => {
  function rested(perk: boolean) {
    const w = perkWorld("herbalist", "healing");
    if (!perk) w.state.party.sheet.skills.healing.rank = 1;
    w.state.party.hpMax = 20;
    w.state.party.hp = 1;
    w.state.band.cooldown = 100000;
    L.campParty(w.state, 8);
    L.advance(w.state, w.grid, 480);
    return w.state.party.hp;
  }
  expect(rested(true)).toBeGreaterThan(rested(false));
});

test("Pathfinder treats a bridge as a road even without a road overlay", () => {
  const w = setup(); w.state.party.sheet.skills.scouting = { rank: 2, marks: 8 }; w.state.party.sheet.perks = ["pathfinder"];
  const bridge = { w: 2, h: 1, rows: [".."], roads: [], rivers: [[[1, 0]]], crossings: [{ x: 1, y: 0, kind: "bridge" }] };
  expect(L.partyStepCost(w.state, bridge, [0, 0], [1, 0])).toBe(L.stepCost(bridge, [0, 0], [1, 0]));
});
test("Hardy converts an old camp rest's carried fraction using its original scale", () => {
  const w = setup("hardy"); w.state.party.hp = 1;
  L.campParty(w.state, 8); w.state.party.rest.units = 8;
  L.advance(w.state, w.grid, 60);
  expect(w.state.party.rest.units).toBe(8);
  expect(w.state.party.hp).toBe(2);
});

test("Pathfinder saves actual travel time and preserves chunked advancement", () => {
  function go(perk: boolean, chunks: boolean) {
    const w = setup();
    w.state.party.sheet.skills.scouting = { rank: 2, marks: 8 };
    if (perk) w.state.party.sheet.perks = ["pathfinder"];
    let pair: number[][] | null = null;
    for (let y = 1; y < w.grid.h - 1 && !pair; y++) for (let x = 1; x < w.grid.w - 2 && !pair; x++) {
      if (L.passable(w.grid, x, y) && L.passable(w.grid, x + 1, y) && !L.isRoad(w.grid, x + 1, y)) pair = [[x, y], [x + 1, y]];
    }
    expect(pair).not.toBeNull();
    w.state.party.at = pair![0];
    L.reveal(w.state, w.grid, pair![0][0], pair![0][1]);
    const cost = L.partyStepCost(w.state, w.grid, pair![0], pair![1]);
    const result = L.travelTo(w.state, w.grid, pair![1][0], pair![1][1]);
    expect(result.ok).toBe(true);
    expect(result.minutes).toBe(cost);
    const total = Math.ceil(cost / L.RULES.substep) * L.RULES.substep;
    if (chunks) for (let t = 0; t < total; t += L.RULES.substep) L.advance(w.state, w.grid, L.RULES.substep);
    else L.advance(w.state, w.grid, total);
    return { cost, state: w.state };
  }
  const base = go(false, false), fast = go(true, false), chunks = go(true, true);
  expect(fast.cost).toBeLessThan(base.cost);
  expect(chunks.state).toEqual(fast.state);
  expect(fast.state.party.path).toEqual([]);
});

test("a malformed perk collection cannot enable a world passive", () => {
  const w = setup(); w.state.party.sheet.perks = { forager: true };
  expect(L.hasPerk(w.state.party.sheet, "forager")).toBe(false);
});

test("a lone perk works by rank alone, a paired one needs the pick", () => {
  const sheet: any = L.newSheet("sellsword", { attrs: false });
  sheet.skills.survival = { rank: 3, marks: 15 };
  expect(L.hasPerk(sheet, "hunter")).toBe(false);
  sheet.skills.survival = { rank: 4, marks: 25 };
  expect(L.hasPerk(sheet, "hunter")).toBe(true);
  // Field dressing pairs with Steady hands since injuries came (step 6): a pick
  sheet.skills.healing = { rank: 2, marks: 8 };
  expect(L.hasPerk(sheet, "field_dressing")).toBe(false);
  sheet.perks = ["field_dressing"];
  expect(L.hasPerk(sheet, "field_dressing")).toBe(true);
  sheet.perks = [];
  // the haggling perks of rank 2 are a built pair now: neither works until one is picked
  sheet.skills.haggling = { rank: 2, marks: 8 };
  expect(L.hasPerk(sheet, "toll_talker")).toBe(false);
  expect(L.hasPerk(sheet, "hard_bargain")).toBe(false);
  sheet.perks = ["hard_bargain"];
  expect(L.hasPerk(sheet, "hard_bargain")).toBe(true);
  expect(L.hasPerk(sheet, "toll_talker")).toBe(false);
  sheet.skills.blades = { rank: 2, marks: 8 };
  expect(L.hasPerk(sheet, "riposte")).toBe(false);
});

test("Quiet feet lets some night meetings slip by, never a day one", () => {
  const w = setup();
  const start = copy(w.state);
  function meet(rank: number, t: number) {
    w.state = copy(start);
    w.state.party.sheet.skills.stealth = { rank, marks: 8 };
    w.state.party.sheet.perks = ["quiet_feet"];
    const village = w.state.places.find((p: any) => p.kind === "village");
    w.state.party.at = [village.x > 3 ? village.x - 3 : village.x + 3, village.y];
    w.state.band.at = w.state.party.at.slice();
    w.state.band.cooldown = 0;
    w.state.clock.t = t - L.RULES.substep;
    const events = L.advance(w.state, w.grid, L.RULES.substep).events;
    return { pause: w.state.pause?.kind, slipped: events.some((e: any) => e.k === "slipped") };
  }
  // t = 0 is 06:00, so 960 minutes later it is 22:00
  const nights = Array.from({ length: 40 }, (_, i) => meet(2, 960 + i * 1440));
  expect(nights.some((n) => n.slipped)).toBe(true);
  expect(nights.some((n) => n.pause === "band")).toBe(true);
  expect(Array.from({ length: 40 }, (_, i) => meet(2, 240 + i * 1440)).some((n) => n.slipped)).toBe(false);
  expect(Array.from({ length: 40 }, (_, i) => meet(1, 960 + i * 1440)).some((n) => n.slipped)).toBe(false);
});

test("Tracker keeps where the band was last seen, and a snapshot and an old save load", () => {
  const w = setup();
  w.state.party.sheet.skills.scouting = { rank: 4, marks: 25 };
  w.state.party.sheet.perks = ["tracker"]; // a pick now: Ambusher is its battle partner
  w.state.band.at = w.state.party.at.slice();
  w.state.band.cooldown = 100000;
  L.advance(w.state, w.grid, L.RULES.substep);
  const seen = w.state.band.seen.slice();
  expect(L.bandLastSeen(w.state)).toBeNull(); // in sight: the band itself is on the map
  w.state.band.at = [(seen[0] + 30) % w.grid.w, seen[1]];
  expect(L.bandLastSeen(w.state)).toEqual(seen);
  expect(L.mergeSnapshot(w.state, copy(w.state), w.grid).band.seen).toEqual(seen);
  const old = copy(w.state);
  delete old.band.seen;
  expect(L.mergeSnapshot(old, old, w.grid).band.seen).toBeUndefined();
  w.state.party.sheet.skills.scouting.rank = 3;
  expect(L.bandLastSeen(w.state)).toBeNull();
});
