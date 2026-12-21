import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import * as L from "../plugins/land/plugin.js";
import { play } from "../scripts/headless";

const SRC = fs.readFileSync(new URL("../plugins/land/plugin.js", import.meta.url), "utf8");
const world = (seed = "t1", lang = "en") => L.newWorld({ seed, lang });
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// A copy of one cached world with its own seed, for tests that need many rolls rather than many maps. A new world
// takes about 0.1 s, so a loop of sixty took six seconds and failed the default timeout under load. Every
// roll is keyed by `state.seed`, so a new seed on the copy gives new rolls; the grid is only written at creation.
const built = new Map<string, any>();
const worldAs = (base: string, seed: string) => {
  if (!built.has(base)) built.set(base, world(base));
  const w = built.get(base);
  const state = clone(w.state);
  state.seed = seed;
  return { grid: w.grid, state };
};

describe("the file", () => {
  test("obeys the plugin sandbox rules", () => {
    expect(SRC).not.toMatch(/^\s*import\s/m);
    expect(SRC).not.toMatch(/\\p\{/);
    expect(SRC).not.toMatch(/Math\.random|Date\.now/);
  });
});

describe("the generator", () => {
  test("the same seed gives the same world, another seed another", () => {
    expect(world("a")).toEqual(world("a"));
    expect(world("a").grid.rows).not.toEqual(world("b").grid.rows);
  });
  test("every seed: ten places on walkable cells, all reachable from the town, eight people", () => {
    for (let i = 0; i < 60; i++) {
      const { grid, state } = world(`seed${i}`);
      expect(state.places.length).toBe(10);
      expect(state.people.length).toBe(8);
      const town = state.places.find((p: any) => p.kind === "town");
      for (const p of state.places) {
        expect(L.passable(grid, p.x, p.y)).toBe(true);
        expect(L.findPath(grid, [town.x, town.y], [p.x, p.y])).not.toBeNull();
      }
      const kinds = state.places.map((p: any) => p.kind).sort().join(",");
      expect(kinds).toBe("camp,castle,dungeon,fortress,ruins,town,village,village,village,village");
      expect(grid.rows.length).toBe(L.RULES.h);
      expect(grid.rows.every((r: string) => r.length === L.RULES.w)).toBe(true);
    }
  }, 20000); // a seed sweep: 3 to 7 s on a busy machine
  test("the terrain mix is about the same for every seed", () => {
    for (const s of ["x", "y", "z"]) {
      const rows = world(s).grid.rows.join("");
      const share = (c: string) => rows.split(c).length - 1;
      expect(share("w") / rows.length).toBeGreaterThan(0.03);
      expect(share("w") / rows.length).toBeLessThan(0.1);
      expect(share(".") / rows.length).toBeGreaterThan(0.25);
    }
  });
  test("the start: the party in the town, the town and one village found, fog around the town, rank F", () => {
    const { grid, state } = world();
    const town = state.places.find((p: any) => p.kind === "town");
    expect(state.party.at).toEqual([town.x, town.y]);
    expect(state.party.rank).toBe("F");
    expect(state.places.filter((p: any) => p.found).length).toBeGreaterThanOrEqual(2);
    expect(L.isSeen(state, town.x, town.y)).toBe(true);
    expect(L.isSeen(state, 0, 0) && L.isSeen(state, grid.w - 1, grid.h - 1)).toBe(false);
    expect(state.guild.board.length).toBeLessThanOrEqual(L.RULES.postMax);
  });
  test("the plain words exist in both languages and never come out empty", () => {
    for (const lang of ["en", "uk"]) {
      const { grid, state } = world("w", lang);
      for (const p of state.places) expect(L.plainPlaceWords(state, grid, p, lang).length).toBeGreaterThan(10);
      for (const p of state.people) {
        expect(L.plainCard(state, p, lang).manner.length).toBeGreaterThan(3);
        for (const t of L.TOPICS) expect(L.plainTalk(state, p, t, lang).length).toBeGreaterThan(5);
      }
    }
  });
});

describe("paths and time", () => {
  test("a path goes by adjacent cells, costs what pathMinutes says, and roads are cheaper than open ground", () => {
    const { grid, state } = world("p");
    const town = state.places.find((p: any) => p.kind === "town");
    const far = state.places.find((p: any) => p.kind === "fortress");
    const f = L.findPath(grid, [town.x, town.y], [far.x, far.y])!;
    let at = [town.x, town.y];
    for (const c of f.path) {
      expect(Math.max(Math.abs(c[0] - at[0]), Math.abs(c[1] - at[1]))).toBe(1);
      expect(L.passable(grid, c[0], c[1])).toBe(true);
      at = c;
    }
    expect(L.pathMinutes(grid, [town.x, town.y], f.path)).toBe(f.minutes);
    const road = grid.roads[0];
    expect(L.stepCost(grid, [road[0] % grid.w, Math.floor(road[0] / grid.w)], [road[1] % grid.w, Math.floor(road[1] / grid.w)])).toBeLessThanOrEqual(Math.round(L.RULES.step.road * 1.42));
  });
  test("water and peaks are refused, a blocked corner is not cut", () => {
    const grid: any = { w: 3, h: 3, rows: ["...", ".w.", "w.."], roads: [] };
    expect(L.findPath(grid, [0, 0], [1, 1])).toBeNull();
    const p = L.findPath(grid, [0, 1], [1, 2])!; // (0,2) and (1,1) are water: no squeezing through the diagonal
    expect(p.path[0]).not.toEqual([1, 2]);
    expect(p.path.length).toBeGreaterThan(1);
    expect(L.findPath(grid, [0, 0], [2, 2])!.path.length).toBeGreaterThan(0);
  });
  test("the clock reads day and hour: t=0 is day 1, 06:00, and the date turns at midnight", () => {
    expect(L.clockOf(0)).toEqual({ day: 1, hour: 6, minute: 0 });
    expect(L.clockOf(18 * 60)).toEqual({ day: 2, hour: 0, minute: 0 });
    expect(L.clockOf(1440)).toEqual({ day: 2, hour: 6, minute: 0 });
  });
});

describe("river generation fallback", () => {
  test("world generation still places reachable settlements when no attempt has rivers", async () => {
    const forced = SRC.replace("return { rivers, crossings };", "return { rivers: [], crossings: [] };");
    expect(forced).not.toBe(SRC);
    const isolated = await import(`data:text/javascript;base64,${Buffer.from(forced).toString("base64")}`);
    const { grid, state } = isolated.newWorld({ seed: "fallback" });
    expect(grid.rivers).toEqual([]);
    expect(state.places.length).toBe(10);
    const town = state.places.find((p: any) => p.kind === "town");
    for (const p of state.places) expect(isolated.findPath(grid, [town.x, town.y], [p.x, p.y])).not.toBeNull();
  });
});

describe("rivers and crossings", () => {
  test("60 seeds have deterministic rivers, crossings, reachable places and bridges on roads", () => {
    let withRivers = 0;
    for (let i = 0; i < 60; i++) {
      const { grid, state } = world(`seed${i}`);
      if (grid.rivers.length) withRivers++;
      expect(grid.rivers.length).toBeGreaterThanOrEqual(2);
      expect(grid.rivers.length).toBeLessThanOrEqual(4);
      for (const river of grid.rivers) {
        expect(river.some(([x, y]: number[]) => grid.crossings.some((c: any) => c.x === x && c.y === y))).toBe(true);
        for (const [x, y] of river) {
          const crossing = grid.crossings.find((c: any) => c.x === x && c.y === y);
          expect(L.passable(grid, x, y)).toBe(Boolean(crossing));
          expect(state.places.some((p: any) => p.x === x && p.y === y)).toBe(false);
          if (grid.roads.some((road: number[]) => road.includes(y * grid.w + x))) expect(crossing.kind).toBe("bridge");
        }
      }
    }
    expect(withRivers).toBeGreaterThanOrEqual(55);
    expect(world("same-river").grid.rivers).toEqual(world("same-river").grid.rivers);
  }, 20000); // a seed sweep of 60 worlds: 4 to 6 s on a busy machine
  test("legacy grids and crossing costs", () => {
    const legacy: any = { w: 3, h: 1, rows: ["..."], roads: [] };
    expect(L.findPath(legacy, [0, 0], [2, 0])).toEqual({ path: [[1, 0], [2, 0]], minutes: 150 });
    const ford = { ...legacy, rivers: [[[1, 0]]], crossings: [{ x: 1, y: 0, kind: "ford" }] };
    const bridge = { ...legacy, rivers: [[[1, 0]]], crossings: [{ x: 1, y: 0, kind: "bridge" }] };
    expect(L.stepCost(ford, [0, 0], [1, 0])).toBeGreaterThan(L.stepCost(legacy, [0, 0], [1, 0]));
    expect(L.stepCost(bridge, [0, 0], [1, 0])).toBe(L.RULES.step.road);
  });
  test("an unseen river is planned through and revealed during a deterministic walk", () => {
    const { state } = world("fog0");
    const grid: any = { w: 12, h: 9, rows: Array(9).fill("............"), roads: [], rivers: [[[6, 4]]], crossings: [] };
    state.party.at = [1, 4];
    state.seen = Array(9).fill("000000000000");
    state.band.cooldown = 100000;
    expect(L.planPath(state, grid, [10, 4])!.path).toContainEqual([6, 4]);
    L.travelTo(state, grid, 10, 4);
    const other = clone(state);
    const events: any[] = [];
    for (let i = 0; i < 288; i++) {
      events.push(...L.advance(state, grid, 5).events);
      expect(L.passable(grid, ...state.party.at)).toBe(true);
      if (state.pause) break;
    }
    const out = L.advance(other, grid, 1440);
    expect(state).toEqual(other);
    expect(events).toEqual(out.events);
    expect(state.party.at).toEqual([10, 4]);
    expect(L.isSeen(state, 6, 4)).toBe(true);
  });
});

describe("fog routing", () => {
  function fixture() {
    const { state } = world("fog0");
    const grid: any = { w: 12, h: 9, rows: Array(9).fill("............"), roads: [] };
    grid.rows[4] = "......w.....";
    state.party.at = [1, 4];
    state.seen = Array(9).fill("000000000000");
    state.band.cooldown = 100000;
    return { state, grid };
  }
  test("unknown terrain is estimated until the lake is revealed", () => {
    const { state, grid } = fixture();
    const hidden = L.planPath(state, grid, [10, 4])!;
    expect(hidden.path).toContainEqual([6, 4]);
    expect(hidden.minutes).toBe(900);
    L.reveal(state, grid, 6, 4);
    expect(L.planPath(state, grid, [10, 4])!.path).not.toContainEqual([6, 4]);
    expect(L.findPath(grid, [1, 4], [10, 4])!.path).not.toContainEqual([6, 4]);
  });
  test("walking replans around water and remains deterministic across chunks", () => {
    const { state, grid } = fixture();
    L.travelTo(state, grid, 10, 4);
    const other = clone(state);
    const events: any[] = [];
    for (let i = 0; i < 288; i++) {
      events.push(...L.advance(state, grid, 5).events);
      expect(L.passable(grid, ...state.party.at)).toBe(true);
      if (state.pause) break;
    }
    const out = L.advance(other, grid, 1440);
    expect(state).toEqual(other);
    expect(events).toEqual(out.events);
    expect(state.party.at).toEqual([10, 4]);
  });
  test("the page clock stops on the substep the party arrives (issue: time ran on past the destination)", () => {
    const { state, grid } = fixture();
    L.reveal(state, grid, 6, 4);
    expect(L.travelTo(state, grid, 10, 4).ok).toBe(true);
    const free = clone(state);
    const t0 = state.clock.t;
    const out = L.advance(state, grid, 1440, { stopWhenWalkEnds: true });
    expect(state.party.at).toEqual([10, 4]);
    expect(state.party.dest).toBeNull();
    expect(out.walkEnded).toBe(true);
    expect(out.used).toBeLessThan(1440);
    expect(state.clock.t).toBe(t0 + out.used);
    // the next call with nowhere to go is a plain call: no walk ends in it
    expect(L.advance(state, grid, 60, { stopWhenWalkEnds: true }).walkEnded).toBe(false);
    // without the option (simulator, catch-up) the same call runs its minutes and only reports the arrival
    const all = L.advance(free, grid, 1440);
    expect(all.walkEnded).toBe(true);
    expect(all.used).toBe(1440);
    expect(free.party.at).toEqual([10, 4]);
  });
  test("the pace: 1x is a day in 90 real seconds and the screen's clock moves in 5-minute steps", () => {
    expect(L.RULES.speeds).toEqual([0, 16, 96, 360]);
    expect(1440 / L.RULES.speeds[1]).toBe(90);
    expect(L.RULES.clockStep).toBe(5);
    expect(L.RULES.clockSteps).toEqual([5, 5, 10, 15]);
    expect(L.clockOf(0 * 60 + 44)).toEqual({ day: 1, hour: 6, minute: 44 });
    expect(L.clockOf(44, 15)).toEqual({ day: 1, hour: 6, minute: 30 });
    expect(L.clockOf(59, 15)).toEqual({ day: 1, hour: 6, minute: 45 });
    expect(L.clockOf(60, 15)).toEqual({ day: 1, hour: 7, minute: 0 });
    expect(L.clockOf(1080 + 14, 15)).toEqual({ day: 2, hour: 0, minute: 0 });
    const hud = fs.readFileSync(new URL("../src/ui/Hud.tsx", import.meta.url), "utf8");
    expect(hud).toContain("L.clockOf(st.clock.t, L.RULES.clockSteps[st.speed] || L.RULES.clockStep)");
  });
  test("a stuck walk also ends the clock's run", () => {
    const { state, grid } = fixture();
    expect(L.travelTo(state, grid, 6, 4).ok).toBe(true);
    const out = L.advance(state, grid, 1440, { stopWhenWalkEnds: true });
    expect(out.walkEnded).toBe(true);
    expect(out.used).toBeLessThan(1440);
    expect(state.log.some((e: any) => e.k === "stuck")).toBe(true);
  });
  test("the page's clock asks advance to stop at the walk's end and pauses on it", () => {
    const store = fs.readFileSync(new URL("../src/game/store.ts", import.meta.url), "utf8");
    const frame = store.slice(store.indexOf("function frame("), store.indexOf("export function passTime("));
    expect(frame).toContain("stopWhenWalkEnds: true");
    expect(frame).toMatch(/if \(out\.walkEnded[^)]*\) \{[^}]*pauseGame\(\);/);
  });
  test("the page clock stops on the substep a camp night runs out", () => {
    const { grid, state } = world("rest-stop-camp");
    state.band.cooldown = 100000;
    expect(L.campParty(state, 2).ok).toBe(true);
    const until = state.party.rest.until;
    const free = clone(state);
    const out = L.advance(state, grid, 1440, { stopWhenRestEnds: true });
    expect(out.restEnded).toBe(true);
    expect(out.walkEnded).toBe(false);
    expect(state.party.rest).toBeNull();
    expect(state.clock.t).toBe(until);
    expect(out.used).toBeLessThan(1440);
    expect(out.events.map((e: any) => e.k)).toContain("woke");
    // the next call has no rest to end
    expect(L.advance(state, grid, 60, { stopWhenRestEnds: true }).restEnded).toBe(false);
    // without the option (simulator, catch-up) the call runs all its minutes and only reports the wake
    const all = L.advance(free, grid, 1440);
    expect(all.restEnded).toBe(true);
    expect(all.used).toBe(1440);
  });
  test("an inn night that runs out at dawn also stops the page clock", () => {
    const { grid, state } = world("rest-stop-inn");
    state.band.cooldown = 100000;
    state.clock.t = 12 * 60; // 18:00
    expect(L.lodge(state).ok).toBe(true);
    const until = state.party.rest.until;
    let out: any = { restEnded: false };
    for (let i = 0; i < 20 && !out.restEnded; i++) out = L.advance(state, grid, L.RULES.maxAdvance, { stopWhenRestEnds: true });
    expect(out.restEnded).toBe(true);
    expect(state.party.rest).toBeNull();
    expect(state.clock.t).toBe(until);
    expect(until).toBeGreaterThan(12 * 60);
  });
  test("a rest cancelled by travel is not a rest that ran out, and a walk alone never reports one", () => {
    const { grid, state } = world("rest-stop-walk");
    state.band.cooldown = 100000;
    L.campParty(state, 8);
    const v = state.places.find((p: any) => p.kind === "village");
    L.travelTo(state, grid, v.x, v.y); // travel clears the rest outside advance
    expect(state.party.rest).toBeNull();
    const out = L.advance(state, grid, 60, { stopWhenWalkEnds: true, stopWhenRestEnds: true });
    expect(out.restEnded).toBe(false);
  });
  test("the page's clock asks advance to stop when a rest ends and pauses on it; waking early pauses too", () => {
    const store = fs.readFileSync(new URL("../src/game/store.ts", import.meta.url), "utf8");
    const frame = store.slice(store.indexOf("function frame("), store.indexOf("export function passTime("));
    expect(frame).toContain("stopWhenRestEnds: true");
    expect(frame).toMatch(/if \(out\.walkEnded \|\| out\.restEnded\) \{[^}]*pauseGame\(\);/);
    const wake = store.slice(store.indexOf("export function wake("), store.indexOf("// ---------- the guild"));
    expect(wake).toContain("pauseGame();");
  });
  test("an unseen water destination stops the party with a stuck event", () => {
    const { state, grid } = fixture();
    expect(L.travelTo(state, grid, 6, 4).ok).toBe(true);
    L.advance(state, grid, 1440);
    expect(state.party.path).toEqual([]);
    expect(state.party.dest).toBeNull();
    expect(state.party.leg).toBe(0);
    expect(state.log.some((e: any) => e.k === "stuck")).toBe(true);
    expect(L.passable(grid, ...state.party.at)).toBe(true);
    expect(L.eventText(state, { k: "stuck" }, "uk")).toBe("Шлях заблоковано.");
  });
  test("coin lines in the journal take plural forms", () => {
    const { state } = L.newWorld({ seed: "plurals" });
    const uk = (k: string, n: number) => L.eventText(state, { k, n }, "uk");
    expect(uk("contractpay", 1)).toBe("Оплата контракту: +1 монета.");
    expect(uk("contractpay", 3)).toBe("Оплата контракту: +3 монети.");
    expect(uk("contractpay", 11)).toBe("Оплата контракту: +11 монет.");
    expect(uk("lodged", 21)).toBe("Ви відпочиваєте в заїзді: 21 монета.");
    expect(uk("paid", 22)).toBe("Ви заплатили 22 монети.");
    expect(uk("paid", 25)).toBe("Ви заплатили 25 монет.");
    expect(L.eventText(state, { k: "paid", n: 1 }, "en")).toBe("You paid 1 coin.");
    expect(L.eventText(state, { k: "done", n: 5 }, "en")).toBe("Contract completed; collect the pay at the guild.");
  });
});

// plays `total` minutes in chunks, answering every pause the same way
function run(seed: string, total: number, chunk: number, choice = "fight") {
  const { grid, state } = world(seed);
  const town = state.places.find((p: any) => p.kind === "town");
  const far = state.places.find((p: any) => p.kind === "village" && !p.found) || state.places.find((p: any) => p.kind === "village");
  expect(L.travelTo(state, grid, far.x, far.y).ok).toBe(true);
  const trace: any[] = [];
  while (state.clock.t < total) {
    const left = total - state.clock.t;
    const out = L.advance(state, grid, Math.min(chunk, left));
    for (const e of out.events) trace.push(e);
    if (state.pause) trace.push(L.resolve(state, grid, choice === "traveller" ? "pass" : ["traveller", "quest", "site"].includes(state.pause.kind) ? "pass" : choice));
    if (out.used === 0 && !state.pause) break;
  }
  return { state, trace, town };
}
describe("experience and ranks", () => {
  test("cumulative thresholds advance across ranks and cap at S20", () => {
    const { state } = world("xp-threshold");
    state.party.xp = 0; state.party.rank = "F"; state.party.level = 1;
    const events: any[] = [];
    L.awardXp(state, events, L.xpToNext("F", 1) - 1);
    expect(state.party.level).toBe(1);
    L.awardXp(state, events, 1);
    expect(state.party.level).toBe(2);
    let toE = 0;
    for (let level = 2; level <= 20; level++) toE += L.xpToNext("F", level);
    L.awardXp(state, events, toE);
    expect([state.party.rank, state.party.level]).toEqual(["E", 1]);
    expect(events.some((e: any) => e.k === "rank" && e.a === "E")).toBe(true);
    L.awardXp(state, events, 1000000);
    expect([state.party.rank, state.party.level]).toEqual(["S", 20]);
    expect(state.party.hpMax).toBeGreaterThan(L.RULES.hpMax);
  });
  test("finding places, meeting people and winning fights grant XP once", () => {
    const { state, grid } = world("xp-sources");
    const person = state.people.find((p: any) => p.role !== "traveller");
    let xp = state.party.xp;
    person.met = true;
    L.advance(state, grid, 0);
    expect(state.party.xp).toBe(xp + L.RULES.xpMet);
    L.advance(state, grid, 0);
    expect(state.party.xp).toBe(xp + L.RULES.xpMet);
    const traveller = { role: "traveller", told: false };
    xp = state.party.xp;
    const told = L.topicEffect(state, traveller, "road");
    expect(told).not.toBeNull();
    expect(state.party.xp).toBe(xp + L.foundXp(L.placeById(state, told.found)));
    state.pause = { kind: "beasts", t: state.clock.t, strength: 1, terrain: "." };
    xp = state.party.xp;
    L.resolve(state, grid, "fight");
    expect(state.party.xp).toBe(xp + L.RULES.xpFight);
  });
  test("ranked boards use current and previous rank, and combat improves", () => {
    const { state, grid } = world("xp-board");
    const before = L.fightOdds(state, 6);
    let amount = 0;
    for (let i = 1; i <= 20; i++) amount += L.xpToNext("F", i);
    L.awardXp(state, [], amount);
    expect(state.party.rank).toBe("E");
    expect(L.fightOdds(state, 6).full).toBe(before.full);
    const veteran = clone(state); veteran.party.rank = "C"; veteran.party.level = 1;
    expect(L.fightOdds(veteran, 6).full).toBeGreaterThan(before.full);
    state.guild.board = [];
    for (let day = 1; day <= 40 && !state.guild.board.length; day++) { state.clock.t = day * 1440; L.refillBoard(state, grid); }
    expect(state.guild.board.length).toBeGreaterThan(0);
    expect(state.guild.board.every((c: any) => ["E", "F"].includes(c.rank))).toBe(true);
    expect(state.guild.board.some((c: any) => c.rank === "E")).toBe(true);
  });
  // The owner will tune rank pace after non-guild work is implemented.
  test.todo("rank B takes three to five years once other XP sources are available");
  test("old saves derive XP from contracts; current saves preserve pending meetings", () => {
    const { state, grid } = world("xp-migrate");
    const old = clone(state); delete old.party.xp; delete old.party.level; delete old.party.skills;
    old.party.pts = 5; old.people[0].met = true;
    const migrated = L.mergeSnapshot(state, old, grid);
    expect(migrated.party.xp).toBe(5 * L.RULES.xpLegacyPerContract);
    expect(migrated.party.level).toBeGreaterThan(1);
    expect(migrated.party.skills).toBeUndefined();
    expect(migrated.party.sheet).toMatchObject({ v: 1, calling: "sellsword", free: 0, skills: { blades: { rank: 1 } } });
    expect(migrated.people[0].xpMet).toBe(true);
    const current = clone(state); current.people[0].met = true;
    const restored = L.mergeSnapshot(state, current, grid);
    const before = restored.party.xp;
    L.advance(restored, grid, 0);
    expect(restored.party.xp).toBe(before + L.RULES.xpMet);
  });
});

describe("night and rest", () => {
  test("night walking progresses more slowly and estimates remain daytime", () => {
    const { grid, state } = world("rest-night");
    const v = state.places.find((p: any) => p.kind === "village")!;
    const night = clone(state);
    night.clock.t = 15 * 60;
    expect(L.travelTo(state, grid, v.x, v.y).minutes).toBe(L.travelTo(night, grid, v.x, v.y).minutes);
    state.band.cooldown = night.band.cooldown = 100000;
    L.advance(state, grid, 5);
    L.advance(night, grid, 5);
    expect(night.party.leg).toBeLessThan(state.party.leg);
    const risky = { ...grid, roads: [], rows: grid.rows.map((r: string) => r.replace(/./g, "m")) };
    const exposed = { ...state, places: [] };
    expect(L.roadChance(exposed, risky, 0)).toBeGreaterThan(0);
    expect(L.roadChance(exposed, risky, 15 * 60)).toBe(L.roadChance(exposed, risky, 0) * L.RULES.nightDanger);
  });
  test("camp heals by elapsed time, wakes, and chunking preserves state", () => {
    const { grid, state } = world("rest-camp");
    state.party.hp = 1;
    state.band.cooldown = 100000;
    expect(L.campParty(state, 8).ok).toBe(true);
    const other = clone(state);
    L.advance(state, grid, 240);
    expect(state.party.hp).toBe(2);
    L.advance(state, grid, 240);
    for (let i = 0; i < 96; i++) L.advance(other, grid, 5);
    expect(state).toEqual(other);
    expect(state.party.hp).toBe(4); // eight hours of camp heal half the bar (3 of 6)
    expect(state.party.rest).toBeNull();
    expect(state.log.some((e: any) => e.k === "woke")).toBe(true);
  });
  test("inn charges, heals, refuses invalid requests and travel cancels rest", () => {
    const { grid, state } = world("rest-inn");
    const town = state.places.find((p: any) => p.kind === "town");
    const v = state.places.find((p: any) => p.kind === "village");
    state.party.hp = 1;
    const purse = state.party.purse;
    expect(L.lodge(state).ok).toBe(true);
    expect(state.party.purse).toBe(purse - L.RULES.inn.town);
    expect(state.party.hp).toBe(1); // no instant heal: the night does it
    expect(L.lodge(state).error).toBe("resting");
    L.travelTo(state, grid, v.x, v.y);
    expect(state.party.rest).toBeNull();
    state.party.at = [v.x, v.y];
    state.party.purse = 0;
    expect(L.lodge(state).error).toBe("no_coins");
    state.party.at = [town.x + 1, town.y];
    expect(L.lodge(state).error).toBe("not_here");
  });
  test("an inn night heals by the hour and is full by dawn; camp heals half as fast", () => {
    const { grid, state } = world("rest-heal");
    state.band.cooldown = 100000;
    state.clock.t = 12 * 60; // 18:00
    state.party.hp = 1;
    L.lodge(state);
    const other = clone(state);
    L.advance(state, grid, 240); // four hours
    expect(state.party.hp).toBe(4);
    L.advance(state, grid, 480);
    for (let i = 0; i < 144; i++) L.advance(other, grid, 5);
    expect(state).toEqual(other); // chunking does not change the healing
    expect(state.party.hp).toBe(state.party.hpMax);
    expect(state.party.rest).toBeNull();
    const camp = world("rest-heal2");
    camp.state.band.cooldown = 100000;
    camp.state.clock.t = 12 * 60;
    camp.state.party.hp = 1;
    L.campParty(camp.state, 8); // 18:00 to 02:00, before the dawn point
    L.advance(camp.state, camp.grid, 480);
    expect(camp.state.party.hp).toBe(1 + (8 * camp.state.party.hpMax) / L.RULES.restHours.camp); // half the bar
  });
  test("waking early keeps what was healed, and a late inn heals less", () => {
    const { grid, state } = world("rest-heal3");
    state.band.cooldown = 100000;
    state.clock.t = 22 * 60; // 04:00 world: dawn is 2 hours away
    state.party.hp = 1;
    L.lodge(state);
    L.advance(state, grid, 120);
    expect(state.party.hp).toBe(3); // two hours of inn heal 12 / 8 = 1 point, and dawn gives one more
    const early = world("rest-heal4");
    early.state.band.cooldown = 100000;
    early.state.party.hp = 1;
    L.lodge(early.state);
    L.advance(early.state, early.grid, 240);
    L.wakeParty(early.state);
    L.advance(early.state, early.grid, 600);
    expect(early.state.party.hp).toBe(4);
  });
  test("wake ends a rest early with a journal line, and refuses when not resting", () => {
    const { grid, state } = world("rest-wake");
    expect(L.wakeParty(state).error).toBe("not_resting");
    L.campParty(state, 8);
    L.advance(state, grid, 60);
    const out = L.wakeParty(state);
    expect(out.ok).toBe(true);
    expect(out.events.map((e: any) => e.k)).toEqual(["woke"]);
    expect(state.party.rest).toBeNull();
    expect(state.log[state.log.length - 1].k).toBe("woke");
    const t = state.clock.t;
    L.advance(state, grid, 600);
    expect(state.log.filter((e: any) => e.k === "woke" && e.t > t)).toEqual([]);
  });
  test("old saves default rest to null and current rest survives the snapshot", () => {
    const { grid, state } = world("rest-saves");
    const old = clone(state); delete old.party.rest;
    expect(L.mergeSnapshot(state, old, grid).party.rest).toBeNull();
    L.campParty(state, 4);
    expect(L.mergeSnapshot(state, clone(state), grid).party.rest).toEqual(state.party.rest);
    L.travelTo(state, grid, state.places.find((p: any) => p.kind === "village").x, state.places.find((p: any) => p.kind === "village").y);
    state.clock.t = 15 * 60; L.advance(state, grid, 5);
    expect(L.mergeSnapshot(state, clone(state), grid).party.leg).toBe(state.party.leg);
  });
  test("rest play remains within bounds for 60 seeds", () => {
    for (let i = 0; i < 60; i++) {
      const { state, grid } = world(`rest-seed${i}`);
      state.party.hp = 1;
      expect(L.campParty(state, 4).ok).toBe(true);
      L.advance(state, grid, 240);
      expect(state.party.hp).toBeGreaterThanOrEqual(1);
      expect(state.party.hp).toBeLessThanOrEqual(state.party.hpMax);
      expect(state.party.purse).toBeGreaterThanOrEqual(0);
    }
  }, 30000);
  test("an old rest without units loads with units 0 and an old save heals on", () => {
    const { grid, state } = world("rest-units");
    L.campParty(state, 4);
    const old = clone(state); delete old.party.rest.units;
    expect(L.mergeSnapshot(state, old, grid).party.rest.units).toBe(0);
  });
  test("a band meeting interrupts camp", () => {
    const { grid, state } = world("rest-band");
    const camp = state.places.find((p: any) => p.kind === "camp");
    state.party.at = [camp.x, camp.y];
    state.band.at = [camp.x, camp.y];
    state.band.cooldown = 0;
    L.campParty(state, 8);
    L.advance(state, grid, 5);
    expect(state.pause?.kind).toBe("band");
    expect(state.party.rest).toBeNull();
  });
});

describe("a raid reaches the party", () => {
  const setup = (seed: string) => {
    const { grid, state } = worldAs("raid", seed);
    const v = state.places.find((p: any) => p.kind === "village");
    state.party.at = [v.x, v.y];
    state.band.at = [v.x, v.y];
    state.band.path = [];
    state.band.goal = { kind: "raid", place: v.id, phase: "stay" };
    state.band.until = state.clock.t + 100000;
    state.band.cooldown = 0;
    return { grid, state, v };
  };
  test("a village inn is not safe: the raid wakes the party and it chooses", () => {
    const { grid, state, v } = setup("raid-inn");
    expect(L.lodge(state).ok).toBe(true);
    const out = L.advance(state, grid, 5);
    expect(state.pause).toMatchObject({ kind: "raid", place: v.id });
    expect(out.events.map((e: any) => e.k)).toContain("raidnight");
    expect(L.plainEncounter(state, "en")).toContain(v.name);
    expect(L.advance(state, grid, 60).used).toBe(0);
    expect(L.resolve(state, grid, "talk").error).toBe("bad choice");
    expect(state.pause).not.toBeNull();
  });
  test("an inn in a town is safe, and a raid on another village is no concern of a sleeper", () => {
    const { grid, state } = setup("raid-town");
    const town = state.places.find((p: any) => p.kind === "town");
    state.party.at = [town.x, town.y];
    state.band.at = [town.x, town.y];
    expect(L.lodge(state).ok).toBe(true);
    L.advance(state, grid, 60);
    expect(state.pause).toBeNull();
    const other = setup("raid-other");
    const vs = other.state.places.filter((p: any) => p.kind === "village");
    other.state.band.goal.place = vs[1].id;
    L.lodge(other.state);
    L.advance(other.state, other.grid, 60);
    expect(other.state.pause).toBeNull();
  });
  test("hide loses the paid night and maybe coins, and the band is held off for hours", () => {
    const lost = new Set<number>();
    for (let i = 0; i < 40; i++) {
      const { grid, state, v } = setup(`raid-hide${i}`);
      L.lodge(state);
      L.advance(state, grid, 5);
      const purse = state.party.purse;
      const res = L.resolve(state, grid, "hide");
      expect(res.ok).toBe(true);
      expect(state.party.rest).toBeNull();
      expect(state.pause).toBeNull();
      const n = purse - state.party.purse;
      lost.add(n);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(Math.ceil(purse * L.RULES.raidHide.frac));
      // the place's word spreads along its trade ties, which can lift fame a tier
      expect(res.events.map((e: any) => e.k).filter((k: string) => k !== "fame" && k !== "nick")).toEqual(["hid"]);
      expect(state.band.cooldown).toBeGreaterThan(state.clock.t);
      L.advance(state, grid, 60);
      expect(state.pause).toBeNull(); // not met again at once
      expect(L.eventText(state, res.events[0], "uk")).toContain(v.name);
    }
    expect(lost.size).toBeGreaterThan(1); // both outcomes happen
  });
  test("defend: a win pays the village's reward and the party sleeps on; a loss ends the night", () => {
    const win = setup("raid-win");
    win.state.party.sheet.skills.blades.rank = 40;
    L.lodge(win.state);
    L.advance(win.state, win.grid, 5);
    const purse = win.state.party.purse;
    const res = L.resolve(win.state, win.grid, "defend");
    expect(res.result.fight.band).toBe("full");
    expect(res.events.map((e: any) => e.k)).toContain("thanks");
    expect(win.state.party.purse).toBeGreaterThanOrEqual(purse + L.RULES.raidLoot);
    expect(win.state.party.rest?.kind).toBe("inn");
    expect(win.state.band.goal.kind).toBe("rest"); // the raid is over
    const lose = setup("raid-lose");
    lose.state.party.sheet.attrs.mig = lose.state.party.sheet.attrs.agi = -80;
    L.lodge(lose.state);
    L.advance(lose.state, lose.grid, 5);
    const res2 = L.resolve(lose.state, lose.grid, "defend");
    expect(res2.result.fight.band).toBe("miss");
    expect(lose.state.party.rest).toBeNull();
    expect(res2.events.map((e: any) => e.k)).not.toContain("thanks");
  });
  test("flee ends the night too; a failed flight is a fight", () => {
    const kinds = new Set<boolean>();
    for (let i = 0; i < 60; i++) {
      const { grid, state } = setup(`raid-flee${i}`);
      L.lodge(state);
      L.advance(state, grid, 5);
      const res = L.resolve(state, grid, "flee");
      expect(res.ok).toBe(true);
      expect(state.party.rest === null || state.party.rest === undefined).toBe(true);
      kinds.add(res.result.ok);
      if (!res.result.ok) expect(res.result.fight).toBeTruthy();
      expect(state.party.purse).toBeGreaterThanOrEqual(0);
    }
    expect(kinds.size).toBe(2);
  });
  test("a raid pause survives the snapshot and a bad place is dropped", () => {
    const { grid, state, v } = setup("raid-snap");
    L.lodge(state);
    L.advance(state, grid, 5);
    expect(L.mergeSnapshot(state, clone(state), grid).pause).toMatchObject({ kind: "raid", place: v.id });
    const bad = clone(state);
    bad.pause.place = state.places.find((p: any) => p.kind === "town").id;
    expect(L.mergeSnapshot(state, bad, grid).pause).toBeNull();
  });
});

describe("advance", () => {
  test("moves only whole substeps and never more than the cap", () => {
    const { grid, state } = world();
    expect(L.advance(state, grid, 7).used).toBe(5);
    expect(L.advance(state, grid, 3).used).toBe(0);
    expect(L.advance(state, grid, 99999).used).toBe(L.RULES.maxAdvance);
  });
  test("a long call equals many short ones (same seed, same state, same events)", () => {
    for (const seed of ["c1", "c2", "c3"]) {
      const a = run(seed, 1440 * 6, 1440);
      const b = run(seed, 1440 * 6, 5);
      expect(b.state).toEqual(a.state);
      expect(b.trace).toEqual(a.trace);
    }
  });
  test("the party walks, finds places on the way, and the fog opens", () => {
    const { grid, state } = world("walk");
    const before = state.seen.join("").split("1").length;
    const far = state.places.find((p: any) => p.kind === "village" && !p.found)!;
    L.travelTo(state, grid, far.x, far.y);
    let guard = 0;
    while (state.party.path.length && guard++ < 2000) {
      L.advance(state, grid, 60);
      if (state.pause) L.resolve(state, grid, ["traveller", "quest", "site"].includes(state.pause.kind) ? "pass" : "fight");
    }
    expect(state.party.at).toEqual([far.x, far.y]);
    expect(far.found).toBe(true);
    expect(state.seen.join("").split("1").length).toBeGreaterThan(before);
    expect(state.log.some((e: any) => e.k === "arrive" && e.a === far.id)).toBe(true);
  });
  test("a new destination replaces the path; an unreachable one is refused", () => {
    const { grid, state } = world("dest");
    const v = state.places.find((p: any) => p.kind === "village")!;
    expect(L.travelTo(state, grid, v.x, v.y).ok).toBe(true);
    const w = grid.rows.flatMap((r: string, y: number) => [...r].map((c, x) => [c, x, y] as const)).find((c) => c[0] === "w")!;
    L.reveal(state, grid, w[1], w[2]);
    expect(L.travelTo(state, grid, w[1], w[2]).error).toBe("unreachable");
    expect(state.party.path.length).toBeGreaterThan(0);
  });
  test("a contract to reach a place pays when the party stands there", () => {
    const { grid, state } = world("pay");
    const town = state.places.find((p: any) => p.kind === "town")!;
    const village = state.places.find((x: any) => x.kind === "village" && x.found)!;
    const c = { id: "test-carry", kind: "carry", target: village.id, rank: "F", reward: 10, due: 100000, taken: false, done: false, pay: { kind: "coins", coins: 10 } };
    state.guild.board.push(c);
    expect(L.takeContract(state, c.id).ok).toBe(true);
    const target = L.placeById(state, c.target)!;
    const purse = state.party.purse;
    const xp = state.party.xp;
    L.travelTo(state, grid, target.x, target.y);
    let guard = 0;
    while (state.party.path.length && guard++ < 3000) {
      L.advance(state, grid, 60);
      if (state.pause) L.resolve(state, grid, ["traveller", "quest", "site"].includes(state.pause.kind) ? "pass" : "fight");
    }
    expect(state.guild.board.find((x: any) => x.id === c.id)?.done).toBe(true);
    expect(state.party.purse).toBeLessThan(purse + c.reward);
    L.travelTo(state, grid, town.x, town.y);
    guard = 0;
    while (state.party.path.length && guard++ < 3000) {
      L.advance(state, grid, 60);
      if (state.pause) L.resolve(state, grid, ["traveller", "quest", "site"].includes(state.pause.kind) ? "pass" : "fight");
    }
    const pending = state.guild.board.find((x: any) => x.id === c.id);
    if (pending?.refused) L.settleContract(state, c.id, "half");
    expect(state.guild.board.find((x: any) => x.id === c.id)).toBeUndefined();
    expect(state.party.purse).toBeGreaterThanOrEqual(purse - 60);
    expect(town).toBeTruthy();
  });
  test("a contract can be taken only in the guild town, at most two at a time", () => {
    const { grid, state } = world("take");
    const v = state.places.find((p: any) => p.kind === "village")!;
    state.guild.board.push({ id: "test-take", kind: "carry", target: v.id, rank: "F", reward: 10, due: 100000, taken: false, done: false });
    const ids = state.guild.board.map((c: any) => c.id);
    L.travelTo(state, grid, v.x, v.y);
    for (let i = 0; i < 12; i++) L.advance(state, grid, 60);
    expect(L.takeContract(state, ids[0]).error).toBe("not_here");
    const w = world("take").state;
    for (const id of w.guild.board.map((c: any) => c.id)) L.takeContract(w, id);
    expect(w.party.active.length).toBeLessThanOrEqual(L.RULES.maxActive);
  });
});

describe("the band", () => {
  function meet(seed = "band") {
    const { grid, state } = worldAs("band", seed);
    // lead the party out of the town and put the band beside it
    const v = state.places.find((p: any) => p.kind === "village")!;
    state.party.at = [v.x, v.y];
    state.band.at = [v.x + 1 < grid.w && L.passable(grid, v.x + 1, v.y) ? v.x + 1 : v.x - 1, v.y];
    state.band.cooldown = 0;
    state.band.path = [];
    state.band.until = 1e9;
    return { grid, state };
  }
  test("meeting the band pauses the world; nothing moves until the player chooses", () => {
    const { grid, state } = meet();
    const out = L.advance(state, grid, 60);
    expect(out.pause!.kind).toBe("band");
    const t = state.clock.t;
    expect(L.advance(state, grid, 60).used).toBe(0);
    expect(state.clock.t).toBe(t);
    expect(L.resolve(state, grid, "dance").ok).toBe(false);
    expect(state.pause).not.toBeNull();
  });
  test("paying takes the toll and calms the band; without the coins it is refused", () => {
    const { grid, state } = meet();
    L.advance(state, grid, 60);
    state.party.purse = 3;
    expect(L.resolve(state, grid, "pay").error).toBe("cannot_pay");
    state.party.purse = 50;
    const toll = L.tollOf(state);
    const out: any = L.resolve(state, grid, "pay");
    expect(out.ok).toBe(true);
    expect(state.party.purse).toBe(50 - toll);
    expect(state.pause).toBeNull();
    expect(L.advance(state, grid, 60).pause).toBeNull(); // the band's cooldown
  });
  test("a fight is a 2d6 roll in four bands, loses coins or hp on a bad one, and never leaves a number out of range", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const { grid, state } = meet(`f${i}`);
      L.advance(state, grid, 60);
      const out: any = L.resolve(state, grid, "fight");
      seen.add(out.result.fight.band);
      expect(state.party.hp).toBeGreaterThan(0);
      expect(state.party.purse).toBeGreaterThanOrEqual(0);
      expect(state.band.size).toBeGreaterThanOrEqual(2);
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
  });
  test("losing at no hp carries the party to the town with half the purse; nobody dies", () => {
    const { grid, state } = meet("down");
    L.advance(state, grid, 60);
    state.party.hp = 1;
    state.party.purse = 40;
    state.band.strength = 12;
    let out: any = null;
    for (let i = 0; i < 50 && !(out && out.result.fight.downed); i++) {
      state.pause = { kind: "band", t: state.clock.t };
      out = L.resolve(state, grid, "fight");
      if (!out.result.fight.downed) state.party.hp = 1;
    }
    expect(out.result.fight.downed).toBe(true);
    const town = state.places.find((p: any) => p.kind === "town")!;
    expect(state.party.at).toEqual([town.x, town.y]);
    expect(state.party.hp).toBeGreaterThan(0);
  });
  test("a win ends a raid and finishes a taken clear contract", () => {
    const { grid, state } = meet("clear");
    const v = state.places.find((p: any) => p.kind === "village")!;
    v.trouble = state.clock.t + 5000;
    state.guild.board = [{ id: "c900", kind: "clear", target: v.id, reward: 25, due: state.clock.t + 99999, taken: true }];
    state.party.active = ["c900"];
    L.advance(state, grid, 60);
    state.band.strength = 1; // weak band: wins come easily
    let done = false;
    for (let i = 0; i < 40 && !done; i++) {
      state.pause = { kind: "band", t: state.clock.t };
      const out: any = L.resolve(state, grid, "fight");
      done = state.guild.board.some((c: any) => c.id === "c900" && c.done);
      if (!done) state.party.hp = state.party.hpMax;
      expect(out.ok).toBe(true);
    }
    expect(done).toBe(true);
    expect(v.trouble).toBeLessThanOrEqual(state.clock.t);
  });
  test("the band moves by itself, raids villages, and always comes home to rest", () => {
    const { grid, state } = world("alive");
    state.party.at = state.party.at; // the party stays in the town
    const kinds = new Set<string>();
    let raids = 0;
    for (let i = 0; i < 24 * 40; i++) {
      const out = L.advance(state, grid, 60);
      kinds.add(state.band.goal.kind);
      raids += out.events.filter((e: any) => e.k === "raid").length;
      if (state.pause) L.resolve(state, grid, "fight");
    }
    expect(kinds.has("rest")).toBe(true);
    expect(kinds.size).toBeGreaterThanOrEqual(2);
    expect(raids).toBeGreaterThan(0);
  });
});

describe("a snapshot", () => {
  test("keeps the fixed parts, clamps the rest, drops nonsense", () => {
    const { grid, state } = world("snap");
    const raw: any = clone(state);
    raw.places[0].x = 3;
    raw.places.push({ id: "p99", kind: "town", name: "Fake", x: 1, y: 1 });
    raw.party.purse = 1e12;
    raw.party.hp = 99;
    raw.party.at = [9999, -4];
    raw.party.path = [[0, 0], "x", [5000, 5000]];
    raw.speed = 17;
    raw.band.strength = 500;
    raw.guild.board.push({ id: "bad id!", kind: "carry", target: "p1" }, { id: "c77", kind: "hack", target: "p1" });
    raw.pause = { kind: "nuke" };
    const m = L.mergeSnapshot(state, raw, grid)!;
    expect(m.places.length).toBe(state.places.length);
    expect(m.places[0].x).toBe(state.places[0].x);
    expect(m.party.purse).toBe(1e6);
    expect(m.party.hp).toBe(m.party.hpMax);
    expect(L.passable(grid, m.party.at[0], m.party.at[1])).toBe(true);
    expect(m.party.path.every((c: number[]) => L.passable(grid, c[0], c[1]))).toBe(true);
    expect(m.speed).toBe(3);
    expect(m.band.strength).toBe(12);
    expect(m.guild.board.length).toBe(state.guild.board.length);
    expect(m.pause).toBeNull();
    expect(L.mergeSnapshot(state, null, grid)).toBeNull();
  });
  test("a state that came out of play survives its own snapshot", () => {
    const r = play("kingmaker", 8, "en", false);
    const m = L.mergeSnapshot(r.st, clone(r.st), r.grid)!;
    expect(m.clock).toEqual(r.st.clock);
    expect(m.party).toMatchObject({ at: r.st.party.at, purse: r.st.party.purse, hp: r.st.party.hp });
    expect(m.seen).toEqual(r.st.seen);
    expect(m.log).toEqual(r.st.log);
  });
});

describe("thirty world days", () => {
  test("play on several seeds: numbers stay in range, the band and the guild keep going, no pause is left hanging", () => {
    for (const seed of ["kingmaker", "alpha", "beta", "gamma"]) {
      const { st, stats } = play(seed, 30, "en", false);
      expect(st.pause).toBeNull();
      expect(st.party.hp).toBeGreaterThan(0);
      expect(st.party.hp).toBeLessThanOrEqual(st.party.hpMax);
      expect(st.party.purse).toBeGreaterThanOrEqual(0);
      expect(st.log.length).toBeLessThanOrEqual(L.RULES.logMax);
      expect(stats.contractsDone).toBeGreaterThan(1); // The bot camps when spent, so a month holds fewer contracts than the day-and-night march before
      expect(st.guild.board.filter((c: any) => !c.done).length).toBeLessThanOrEqual(L.RULES.boardSize + L.RULES.maxActive);
      for (const e of st.log) expect(L.eventText(st, e, "uk").length).toBeGreaterThan(3);
    }
  });
});

describe("a traveller's word about the road", () => {
  const withTraveller = () => {
    const w = world("road");
    const tp = { id: "n99", name: "Wanderer", role: "traveller", place: null, faction: "folk", traits: [], ties: [], level: "stub", met: false };
    w.state.people.push(tp);
    return { ...w, tp };
  };
  test("shows the nearest hidden ruin or dungeon once, and only for the road topic", () => {
    const { state, tp } = withTraveller();
    const hidden = () => state.places.filter((p: any) => !p.found && (p.kind === "ruins" || p.kind === "dungeon")).length;
    const before = hidden();
    expect(before).toBeGreaterThan(0);
    expect(L.topicEffect(state, tp, "work")).toBeNull();
    expect(tp.told).toBeFalsy();
    const r = L.topicEffect(state, tp, "road");
    expect(r?.found).toBeTruthy();
    expect(hidden()).toBe(before - 1);
    expect(state.log.some((e: any) => e.k === "found" && e.a === r!.found)).toBe(true);
    expect(L.topicEffect(state, tp, "road")).toBeNull();
    expect(hidden()).toBe(before - 1);
  });
  test("a person who is not a traveller tells nothing, and the told flag survives the save door", () => {
    const { state, grid, tp } = withTraveller();
    const guildMaster = state.people.find((n: any) => n.role !== "traveller");
    expect(L.topicEffect(state, guildMaster, "road")).toBeNull();
    L.topicEffect(state, tp, "road");
    const back = L.mergeSnapshot(state, clone(state), grid);
    expect(back.people.find((n: any) => n.id === "n99").told).toBe(true);
  });
});

describe("fight to the end", () => {
  const meet = (seed: string, kind = "band") => {
    const { grid, state } = worldAs("end", seed);
    state.pause = kind === "band" ? { kind: "band", t: 5 } : { kind: "beasts", t: 5, strength: 4, terrain: "." };
    return { grid, state };
  };
  test("without the switch a lost fight never kills: the party is robbed and carried home", () => {
    for (let i = 0; i < 40; i++) {
      const { grid, state } = meet(`end-off${i}`);
      state.party.sheet.attrs.mig = state.party.sheet.attrs.agi = -80;
      state.party.hp = 1;
      const res = L.resolve(state, grid, "fight");
      expect(res.result.fight.died).toBe(false);
      expect(state.dead).toBeNull();
      expect(res.result.fight.downed).toBe(true);
    }
  });
  test("with the switch a lost fight kills, the world stops, and nothing can be ordered", () => {
    const { grid, state } = meet("end-on");
    state.party.sheet.attrs.mig = state.party.sheet.attrs.agi = -80;
    const res = L.resolve(state, grid, "fight", { toEnd: true });
    expect(res.result.fight).toMatchObject({ band: "miss", died: true, downed: false });
    expect(res.events.map((e: any) => e.k)).toEqual(["fight", "died"]);
    expect(state.dead).toMatchObject({ by: "band" });
    expect(state.party.hp).toBe(0);
    expect(state.party.path).toEqual([]);
    expect(state.band.goal.kind).toBe("rest"); // the band goes home as after any fight
    const t = state.clock.t;
    expect(L.advance(state, grid, 600).used).toBe(0);
    expect(state.clock.t).toBe(t);
    expect(L.travelTo(state, grid, 3, 3).error).toBe("dead");
    expect(L.campParty(state).error).toBe("dead");
    expect(L.lodge(state).error).toBe("dead");
    expect(L.takeContract(state, state.guild.board[0].id).error).toBe("dead");
    expect(L.eventText(state, res.events[1], "uk")).toBe("Ваш загін загинув.");
  });
  test("with the switch a won fight is a won fight, and beasts can kill too", () => {
    const win = meet("end-win");
    win.state.party.sheet.skills.blades.rank = 40;
    const res = L.resolve(win.state, win.grid, "fight", { toEnd: true });
    expect(res.result.fight.died).toBe(false);
    expect(win.state.dead).toBeNull();
    const beasts = meet("end-beasts", "beasts");
    beasts.state.party.sheet.attrs.mig = beasts.state.party.sheet.attrs.agi = -80;
    L.resolve(beasts.state, beasts.grid, "fight", { toEnd: true });
    expect(beasts.state.dead).toMatchObject({ by: "beasts" });
  });
  test("a failed flight is a fight the switch applies to", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const { grid, state } = meet(`end-flee${i}`);
      state.band.strength = 100; // make the fight fatal without penalizing the Stealth flight check
      state.party.sheet.attrs.mig = -80;
      const res = L.resolve(state, grid, "flee", { toEnd: true });
      if (res.result.ok) {
        expect(state.dead).toBeNull();
        seen.add("got away");
      } else {
        expect(res.result.fight.died).toBe(true);
        seen.add("died");
      }
    }
    expect(seen.size).toBe(2);
  }, 20000); // a seed sweep of 60 worlds: 4 to 7 s on a busy machine
  test("hit points at zero also kill under the switch, and a raid defence too", () => {
    const { grid, state } = meet("end-hp");
    state.party.sheet.skills.blades.rank = 0;
    state.party.hp = 1;
    // find a seed state where the roll is a "nobut" or worse that takes the last point
    let died = false;
    for (let i = 0; i < 60 && !died; i++) {
      const w = meet(`end-hp${i}`);
      w.state.party.hp = 1;
      const r = L.resolve(w.state, w.grid, "fight", { toEnd: true });
      if (r.result.fight.band !== "full" && r.result.fight.band !== "yesbut") died = w.state.dead !== null;
    }
    expect(died).toBe(true);
    void grid; void state;
  });
  test("restart: a new party in the same world; not when alive", () => {
    const { grid, state } = meet("end-restart");
    expect(L.restartParty(state, grid).error).toBe("not_dead");
    const people = clone(state.people), t0 = state.clock.t;
    state.party.sheet.attrs.mig = state.party.sheet.attrs.agi = -80;
    state.party.purse = 99;
    state.party.xp = 500;
    L.resolve(state, grid, "fight", { toEnd: true });
    const res = L.restartParty(state, grid);
    expect(res.ok).toBe(true);
    expect(res.events.map((e: any) => e.k)).toEqual(["restart"]);
    const p = state.party;
    expect([p.rank, p.level, p.xp, p.purse, p.hp, p.hpMax, p.pts, p.active]).toEqual(["F", 1, 0, L.RULES.purse, L.RULES.hpMax, L.RULES.hpMax, 0, []]);
    const town = state.places.find((x: any) => x.id === state.guild.place);
    expect(p.at).toEqual([town.x, town.y]);
    expect(state.dead).toBeNull();
    expect(state.people).toEqual(people);
    expect(state.clock.t).toBeGreaterThanOrEqual(t0);
    expect(state.guild.board.every((c: any) => !c.taken)).toBe(true);
    expect(L.advance(state, grid, 60).used).toBe(60);
  });
  test("the dead state survives the snapshot, with a bad place dropped", () => {
    const { grid, state } = meet("end-snap");
    state.party.sheet.attrs.mig = state.party.sheet.attrs.agi = -80;
    L.resolve(state, grid, "fight", { toEnd: true });
    expect(L.mergeSnapshot(state, clone(state), grid).dead).toEqual(state.dead);
    const bad = clone(state);
    bad.dead.at = "zz9";
    expect(L.mergeSnapshot(state, bad, grid).dead).toEqual({ ...state.dead, at: null });
    const old = clone(state);
    delete old.dead;
    expect(L.mergeSnapshot(state, old, grid).dead).toBeNull();
  });
});
