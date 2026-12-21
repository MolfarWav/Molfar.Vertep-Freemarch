// Experience from more than fights and contracts: the map, ruins entered, rumours followed, a raid beaten
// off, and the quest table; contracts at rank F pay a share.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const built = new Map<string, any>();
// one world per seed, copied (a new world takes about 0.1 s)
const worldOf = (seed: string) => {
  if (!built.has(seed)) built.set(seed, L.newWorld({ seed }));
  const w = built.get(seed);
  const state = clone(w.state);
  state.band.cooldown = 1e8;
  state.xpBy = {};
  return { state, grid: w.grid };
};
function walk(state: any, grid: any, x: number, y: number) {
  expect(L.travelTo(state, grid, x, y).ok).toBe(true);
  for (let i = 0; state.party.path.length && i < 2000; i++) {
    // these walk for days without camping: hold the bar at empty, so exhaustion (test/exhaustion.test.ts) does not stop them
    if (state.party.stamina < 0) state.party.stamina = 0;
    L.advance(state, grid, 60);
    if (state.pause) L.resolve(state, grid, ["traveller", "quest"].includes(state.pause.kind) ? "pass" : state.pause.kind === "raid" ? "hide" : "fight");
  }
  expect(state.party.at).toEqual([x, y]);
}

describe("contracts", () => {
  test("pay their XP by kind, rank and reward, scaled by the share of their rank", () => {
    const c = { kind: "carry", rank: "F", reward: 20 };
    expect(L.contractXp(c)).toBe(Math.round((L.RULES.xpContract.carry + 20) * L.RULES.xpContractShare[0]));
    expect(L.contractXp({ ...c, rank: "E" })).toBe(Math.round((L.RULES.xpContract.carry * 2 + 20) * L.RULES.xpContractShare[1]));
    expect(L.contractXp({ kind: "nothing", rank: "F", reward: 0 })).toBe(0);
  });
});

describe("the map", () => {
  test("every hundred cells newly seen pay once, and the start's own view pays nothing", () => {
    const { state, grid } = worldOf("xp-map");
    expect(state.party.seenPaid).toBe(L.seenCount(state));
    const far = state.places.filter((p: any) => p.kind !== "town").sort((a: any, b: any) => Math.max(Math.abs(b.x - state.party.at[0]), Math.abs(b.y - state.party.at[1])) - Math.max(Math.abs(a.x - state.party.at[0]), Math.abs(a.y - state.party.at[1])))[0];
    const start = L.seenCount(state);
    walk(state, grid, far.x, far.y);
    const now = L.seenCount(state), step = L.RULES.xpSeen.cells;
    expect(Math.floor(now / step)).toBeGreaterThan(Math.floor(start / step));
    expect(state.xpBy.seen).toBe((Math.floor(now / step) - Math.floor(start / step)) * L.RULES.xpSeen.xp);
    expect(state.party.seenPaid).toBe(now);
    // these walk for days without camping: hold the bar at empty, so exhaustion (test/exhaustion.test.ts) does not stop them
    if (state.party.stamina < 0) state.party.stamina = 0;
    L.advance(state, grid, 60); // standing still sees nothing new
    expect(state.xpBy.seen).toBe((Math.floor(now / step) - Math.floor(start / step)) * L.RULES.xpSeen.xp);
  });
  test("a save keeps what was paid; a save from before this was added pays nothing for what it has seen", () => {
    const { state, grid } = worldOf("xp-map");
    state.seen = state.seen.map((r: string, y: number) => (y < 10 ? "1".repeat(r.length) : r));
    const saved = clone(state);
    expect(L.mergeSnapshot(state, saved, grid).party.seenPaid).toBe(state.party.seenPaid);
    delete saved.party.seenPaid;
    const old = L.mergeSnapshot(state, saved, grid);
    expect(old.party.seenPaid).toBe(L.seenCount(old));
    const xp = old.party.xp;
    old.xpBy = {};
    L.advance(old, grid, 0);
    expect(old.party.xp).toBe(xp);
  });
});

describe("places", () => {
  test("ruins and a dungeon are worth more to find, and entering one pays once", () => {
    const { state, grid } = worldOf("xp-ruins");
    const ruin = state.places.find((p: any) => p.kind === "ruins" || p.kind === "dungeon");
    const village = state.places.find((p: any) => p.kind === "village");
    expect(L.foundXp(ruin)).toBe(L.RULES.xpFoundRare);
    expect(L.foundXp(village)).toBe(L.RULES.xpFound);
    walk(state, grid, ruin.x, ruin.y);
    expect(state.xpBy.enter).toBe(L.RULES.xpEnter);
    const away = L.findPath(grid, state.party.at, [ruin.x + 1, ruin.y]) ? [ruin.x + 1, ruin.y] : [ruin.x - 1, ruin.y];
    walk(state, grid, away[0], away[1]);
    walk(state, grid, ruin.x, ruin.y);
    expect(state.xpBy.enter).toBe(L.RULES.xpEnter);
  });
  test("a place a traveller told of pays its lead once the party gets there, and the lead survives a save", () => {
    const { state, grid } = worldOf("xp-lead");
    const told = L.topicEffect(state, { role: "traveller", told: false }, "road");
    expect(told).not.toBeNull();
    expect(state.party.leads).toEqual([told.found]);
    expect(state.xpBy.talk).toBe(L.foundXp(L.placeById(state, told.found)));
    const saved = L.mergeSnapshot(state, clone(state), grid);
    expect(saved.party.leads).toEqual([told.found]);
    const place = L.placeById(state, told.found);
    walk(state, grid, place.x, place.y);
    expect(state.xpBy.lead).toBe(L.RULES.xpLead);
    expect(state.party.leads).toEqual([]);
  });
  test("a rumour in a contract's pay is a lead too; a visited place is never one", () => {
    const { state } = worldOf("xp-lead");
    const hidden = state.places.find((p: any) => !p.found && (p.kind === "ruins" || p.kind === "dungeon"));
    state.party.visited = [hidden.id];
    const told = L.topicEffect(state, { role: "traveller", told: false }, "road");
    if (told && told.found === hidden.id) expect(state.party.leads).toEqual([]);
    const raw = clone(state);
    raw.party.leads = [hidden.id, "nowhere"];
    const { grid } = worldOf("xp-lead");
    expect(L.mergeSnapshot(state, raw, grid).party.leads).toEqual([]);
  });
});

describe("helping a place", () => {
  const raid = (fight: number) => {
    const { state, grid } = worldOf("xp-raid");
    const v = state.places.find((p: any) => p.kind === "village");
    state.party.at = [v.x, v.y];
    state.party.sheet.skills.blades.rank = fight; // far past the cap: the roll's band is certain
    state.pause = { kind: "raid", t: state.clock.t, place: v.id };
    return { state, grid };
  };
  test("a raid beaten off pays XP beside the thanks, by one roll or on the field; a loss pays none", () => {
    const won = raid(40);
    L.resolve(won.state, won.grid, "defend");
    expect(won.state.xpBy.defend).toBe(L.RULES.xpDefend);
    const field = raid(0);
    expect(L.resolveBattle(field.state, field.grid, { band: "full", hero: 5 }).ok).toBe(true);
    expect(field.state.xpBy.defend).toBe(L.RULES.xpDefend);
    const lost = raid(-40);
    L.resolve(lost.state, lost.grid, "defend");
    expect(lost.state.xpBy.defend).toBeUndefined();
  });
});

describe("quests", () => {
  test("a finished quest's XP grows with its size; an unknown size pays nothing", () => {
    expect(L.questXp("trifle")).toBeLessThan(L.questXp("adventure"));
    expect(L.questXp("adventure")).toBeLessThan(L.questXp("matter"));
    expect(L.questXp("dragon")).toBe(0);
  });
});
