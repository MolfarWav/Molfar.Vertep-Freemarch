// The guild board's new kinds. A scout contract says where to look (a circle at low ranks, the place itself from
// D), a `remove` contract names a lair that stops the party when it comes near, a `quest` contract sends it to a place
// where a text quest starts.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as D from "../plugins/dungeon/plugin.js";

const clone = (x: any) => JSON.parse(JSON.stringify(x));
const world = (seed: string, rank = "F") => {
  const w: any = L.newWorld({ seed });
  w.state.party.rank = rank;
  for (const p of w.state.places) p.found = true;
  w.state.guild.board = []; w.state.guild.nextPostDay = 0; w.state.guild.quietReason = null;
  return w;
};
// The first world of a series that has posted a contract of this kind.
function withKind(kind: string, rank = "F", pred: (c: any) => boolean = () => true) {
  for (let i = 0; i < 400; i++) {
    const w = world(`board-${kind}-${i}`, rank);
    for (let day = 0; day < 30; day++) {
      w.state.clock.t = day * 1440; w.state.guild.board = w.state.guild.board.filter((c: any) => c.taken); L.refillBoard(w.state, w.grid);
      const c = w.state.guild.board.find((x: any) => x.kind === kind && !x.taken && pred(x));
      if (c) return { ...w, c };
    }
  }
  throw new Error(`no ${kind} contract posted`);
}
// Put the party one step from a cell, with a path into a free neighbour of it.
function approach(st: any, grid: any, to: number[], dist = 2) {
  const free = (x: number, y: number) => L.passable(grid, x, y);
  const near = (x: number, y: number) => Math.max(Math.abs(x - to[0]), Math.abs(y - to[1]));
  let from: number[] | null = null, step: number[] | null = null;
  for (let dx = -dist; dx <= dist && !from; dx++) for (let dy = -dist; dy <= dist && !from; dy++) {
    const a = [to[0] + dx, to[1] + dy];
    if (near(a[0], a[1]) !== dist || !free(a[0], a[1])) continue;
    for (let sx = -1; sx <= 1 && !step; sx++) for (let sy = -1; sy <= 1 && !step; sy++) {
      const b = [a[0] + sx, a[1] + sy];
      if ((sx || sy) && free(b[0], b[1]) && near(b[0], b[1]) === dist - 1 && (sx === 0 || sy === 0)) { from = a; step = b; }
    }
  }
  if (!from || !step) throw new Error("no approach");
  st.party.at = from; st.party.path = [step]; st.party.dest = null; st.party.leg = 1e4; st.party.rest = null;
}

describe("scout contracts say where to look", () => {
  test("low ranks get a circle that holds the place; D and above get the place marked", () => {
    let area = 0, exact = 0;
    for (const rank of ["F", "E", "D", "C"]) {
      for (let i = 0; i < 10; i++) {
        const { state, c } = withKind("scout", rank);
        const place = L.placeById(state, c.target);
        const ri = L.RULES.ranks.indexOf(c.rank);
        if (ri >= L.RULES.board.scoutExactRank) { expect(c.hint).toEqual({ k: "exact" }); exact++; continue; }
        expect(c.hint.k).toBe("area");
        expect(c.hint.r).toBe(L.RULES.board.scoutRadius[ri]);
        expect(Math.hypot(place.x - c.hint.x, place.y - c.hint.y)).toBeLessThanOrEqual(c.hint.r - 0.5);
        area++;
      }
    }
    expect(area).toBeGreaterThan(0); expect(exact).toBeGreaterThan(0);
  }, 30000);
  test("the circle is the same on every refill of the same world and day", () => {
    const a = withKind("scout", "F", (c) => c.hint?.k === "area"), b = withKind("scout", "F", (c) => c.hint?.k === "area");
    expect(a.c).toEqual(b.c);
  });
  test("taking a contract with a marked place puts it on the map; a circle leaves it hidden", () => {
    const m = withKind("scout", "D", (c) => c.hint?.k === "exact");
    const place = L.placeById(m.state, m.c.target); place.found = false;
    const xp = m.state.party.xp;
    expect(L.takeContract(m.state, m.c.id).ok).toBe(true);
    expect(place.found).toBe(true);
    expect(m.state.party.xp).toBeGreaterThan(xp);
    const f = withKind("scout", "F", (c) => c.hint?.k === "area");
    const hidden = L.placeById(f.state, f.c.target); hidden.found = false;
    L.takeContract(f.state, f.c.id);
    expect(hidden.found).toBe(false);
  });
  test("the words name a direction for a circle and say so for a marked place", () => {
    const f = withKind("scout", "F", (c) => c.hint?.k === "area");
    expect(L.contractText(f.state, f.c, "en")).toContain("circle");
    expect(L.contractText(f.state, f.c, "uk")).toContain("кола");
    const d = withKind("scout", "D", (c) => c.hint?.k === "exact");
    expect(L.contractText(d.state, d.c, "en")).toContain("marked");
  });
});

describe("remove a group", () => {
  test("a posted lair is open ground a few cells from the client, with a foe that fits the rank", () => {
    for (let i = 0; i < 20; i++) {
      const { state, grid, c } = withKind("remove", ["F", "D"][i % 2]);
      const client = L.placeById(state, c.target);
      const near = Math.max(Math.abs(c.at[0] - client.x), Math.abs(c.at[1] - client.y));
      expect(near).toBeGreaterThanOrEqual(L.RULES.board.lairNear[0]);
      expect(near).toBeLessThanOrEqual(L.RULES.board.lairNear[1] + 6); // a lair of the map near the client, or a new one a few cells out
      expect(L.passable(grid, c.at[0], c.at[1])).toBe(true);
      expect(L.isRoad(grid, c.at[0], c.at[1])).toBe(false);
      expect(state.places.some((p: any) => p.x === c.at[0] && p.y === c.at[1])).toBe(false);
      const ri = L.RULES.ranks.indexOf(c.rank);
      expect(c.foe.strength).toBe(L.RULES.board.lairBase + ri);
      if (c.foe.kind === "robbers") expect(c.foe.size).toBeGreaterThanOrEqual(L.RULES.board.lairMen[0] + ri);
      else expect(L.FAMILIES).toContain(c.foe.family);
      expect(L.contractText(state, c, "en").length).toBeGreaterThan(20);
      expect(L.contractText(state, c, "uk")).toContain("лігво");
    }
  });
  test("only one lair and one board quest are open at a time", () => {
    for (let i = 0; i < 60; i++) {
      const w = world(`board-one-${i}`, "D");
      for (let day = 0; day < 40; day++) {
        w.state.clock.t = day * 1440; L.refillBoard(w.state, w.grid);
        for (const k of ["remove", "quest", "hunt"]) expect(w.state.guild.board.filter((c: any) => c.kind === k && !c.done).length).toBeLessThanOrEqual(1);
        expect(w.state.guild.board.filter((c: any) => !c.done).length).toBeLessThanOrEqual(L.RULES.boardSize);
      }
    }
  });
  test("coming near the lair stops the party with that foe; a win ends the contract; the pay follows at the guild", () => {
    const { state, grid, c } = withKind("remove");
    expect(L.takeContract(state, c.id).ok).toBe(true);
    approach(state, grid, c.at);
    const out: any = L.advance(state, grid, 60);
    expect(c.lairId).toBeTruthy();
    expect(state.pause).toMatchObject({ kind: c.foe.kind, lair: c.lairId, strength: c.foe.strength });
    if (c.foe.kind === "robbers") expect(state.pause.size).toBe(c.foe.size); else expect(state.pause.family).toBe(c.foe.family);
    expect(out.pause).toBe(state.pause);
    const res: any = L.resolveBattle(state, grid, { band: "full", hero: 1 });
    expect(res.ok).toBe(true);
    const done = state.guild.board.find((x: any) => x.id === c.id);
    expect(done.done).toBe(true); expect(done.taken).toBe(false);
    expect(state.party.active).not.toContain(c.id);
    expect(state.log.some((e: any) => e.k === "done" && e.a === c.id)).toBe(true);
  });
  test("a lost fight or a flight leaves the contract open, and the lair waits before it stops the party again", () => {
    const { state, grid, c } = withKind("remove");
    L.takeContract(state, c.id);
    approach(state, grid, c.at);
    L.advance(state, grid, 60);
    expect(state.pause.lair).toBe(c.lairId);
    L.resolveBattle(state, grid, { band: "nobut", hero: 0.5, fled: true });
    const open = state.guild.board.find((x: any) => x.id === c.id);
    expect(open.done).toBe(false); expect(open.taken).toBe(true);
    expect(L.lairById(state, c.lairId).cd).toBeGreaterThan(state.clock.t); // the wait is the lair's own
    state.party.hp = state.party.hpMax;
    approach(state, grid, c.at);
    L.advance(state, grid, 60);
    expect(state.pause?.lair).toBeUndefined();
  });
  test("a lair no contract has taken still stops the party: it stands on the map either way", () => {
    const { state, grid, c } = withKind("remove");
    approach(state, grid, c.at);
    L.advance(state, grid, 60);
    expect(state.pause?.lair).toBe(c.lairId);
  });
  test("the lair, its foe and the pause survive the page's snapshot; a broken lair is dropped", () => {
    const { state, grid, c } = withKind("remove");
    L.takeContract(state, c.id);
    approach(state, grid, c.at);
    L.advance(state, grid, 60);
    const back: any = L.mergeSnapshot(state, clone(state), grid);
    expect(back.guild.board.find((x: any) => x.id === c.id)).toMatchObject({ kind: "remove", at: c.at, foe: c.foe, taken: true });
    expect(back.pause.lair).toBe(c.lairId);
    const raw = clone(state); raw.guild.board.find((x: any) => x.id === c.id).foe = { kind: "dragons" };
    expect(L.mergeSnapshot(state, raw, grid).guild.board.some((x: any) => x.id === c.id)).toBe(false);
  });
});

describe("a text quest on the board", () => {
  const posted = () => {
    const w = world("board-quest", "F");
    const town = L.placeById(w.state, w.state.guild.place);
    const place = w.state.places.find((p: any) => p.kind === "village" && p.id !== town.id);
    const c = { id: "c900", kind: "quest", target: place.id, rank: "F", reward: 8, due: 1e7, taken: false, done: false, pay: { kind: "coins", coins: 8 } };
    w.state.guild.board.push(c);
    return { ...w, c, place };
  };
  const arrive = (w: any) => {
    expect(L.takeContract(w.state, "c900").ok).toBe(true);
    approach(w.state, w.grid, [w.place.x, w.place.y], 1);
    L.advance(w.state, w.grid, 60);
  };
  test("arriving at the place offers a quest that the contract owns", () => {
    const w = posted(); arrive(w);
    // assembled from blocks, like a road quest: no hand-written frame
    expect(w.state.pause).toMatchObject({ kind: "quest", board: "c900", frame: "gen" });
    expect(w.state.log.some((e: any) => e.k === "questoffer")).toBe(true);
  });
  test("the board quest keeps the premise and the design the page got for it; a quest begun with a hand-written frame keeps it", () => {
    const w = posted(); arrive(w);
    const premise = { id: "road", title: "Зниклий пес", asker: { name: "Орися", who: "пасічниця" }, trouble: "Пес утік у ліс.", truth: "Його забрали вовки.", people: [], place: "" };
    const design = { title: "Пес", layers: [], final: { scene: "x", options: [] } };
    const snap = clone(w.state);
    Object.assign(snap.pause, { premise, design });
    const back: any = L.mergeSnapshot(w.state, snap, w.grid);
    expect(back.pause).toMatchObject({ board: "c900", frame: "gen", premise: { title: "Зниклий пес", asker: { name: "Орися" } }, design: { title: "Пес" } });
    // an old save that took the contract's quest with a frame plays it to the end with that frame
    L.resolve(w.state, w.grid, "accept", { frame: "toll", size: "trifle" });
    const old: any = L.mergeSnapshot(w.state, clone(w.state), w.grid);
    expect(old.pause).toMatchObject({ board: "c900", frame: "toll", size: "trifle" });
  });
  test("an assembled board quest: a fail or a dark ending voids the contract, a win settles it", () => {
    for (const [finish, settled] of [["win", true], ["part", true], ["fail", false], ["dark", false]] as const) {
      const w = posted(); arrive(w);
      expect(L.resolve(w.state, w.grid, "accept", { frame: "gen", size: "adventure" }).ok).toBe(true);
      L.settleQuest(w.state, w.grid, {}, { finish });
      const c = w.state.guild.board.find((x: any) => x.id === "c900");
      if (settled) expect(c.done).toBe(true);
      else expect(c).toBeUndefined();
    }
  });
  test("a quest played to the end settles the contract; passing it leaves the contract for a later visit", () => {
    const w = posted(); arrive(w);
    L.resolve(w.state, w.grid, "pass");
    expect(w.state.pause).toBeNull();
    expect(w.state.guild.board.find((x: any) => x.id === "c900").done).toBe(false);
    const v = posted(); arrive(v);
    L.resolve(v.state, v.grid, "accept", { frame: "toll", size: "trifle" });
    const out: any = L.settleQuest(v.state, v.grid, { coins: 0 });
    expect(out.ok).toBe(true);
    const done = v.state.guild.board.find((x: any) => x.id === "c900");
    expect(done.done).toBe(true);
    expect(v.state.party.active).not.toContain("c900");
    expect(out.events.some((e: any) => e.k === "done" && e.a === "c900")).toBe(true);
  });
  test("walking away from the quest keeps the contract; a plain failure voids it with a mark against the guild's trust", () => {
    const w = posted(); arrive(w);
    L.resolve(w.state, w.grid, "accept", { frame: "toll", size: "trifle" });
    L.settleQuest(w.state, w.grid, {}, { optOut: true });
    expect(w.state.guild.board.find((x: any) => x.id === "c900")).toMatchObject({ done: false, taken: true });
    const f = posted(); arrive(f);
    L.resolve(f.state, f.grid, "accept", { frame: "toll", size: "trifle" });
    const before = L.factionStanding(f.state, "guild");
    const out: any = L.settleQuest(f.state, f.grid, {}, { finish: "failed" });
    expect(f.state.guild.board.some((x: any) => x.id === "c900")).toBe(false);
    expect(out.events.some((e: any) => e.k === "expired")).toBe(true);
    expect(L.factionStanding(f.state, "guild")).toBeLessThan(before);
  });
  test("the contract and its quest pause survive the page's snapshot", () => {
    const w = posted(); arrive(w);
    const back: any = L.mergeSnapshot(w.state, clone(w.state), w.grid);
    expect(back.guild.board.find((x: any) => x.id === "c900")).toMatchObject({ kind: "quest", taken: true });
    expect(back.pause.board).toBe("c900");
  });
});

describe("the mix of the board", () => {
  test("every kind is posted, none beyond the board's size, and quests and lairs stay rare", () => {
    const n: Record<string, number> = {};
    for (let i = 0; i < 40; i++) {
      const w = world(`board-mix-${i}`, "D");
      for (let day = 0; day < 60; day++) {
        w.state.clock.t = day * 1440;
        const before = new Set(w.state.guild.board.map((c: any) => c.id));
        L.refillBoard(w.state, w.grid);
        for (const c of w.state.guild.board) if (!before.has(c.id)) n[c.kind] = (n[c.kind] || 0) + 1;
        w.state.guild.board = [];
      }
    }
    for (const k of ["carry", "scout", "remove", "quest", "hunt"]) expect(n[k]).toBeGreaterThan(0);
    const total = Object.values(n).reduce((a, b) => a + b, 0);
    expect(n.quest / total).toBeLessThan(0.15);
    expect(n.carry).toBeGreaterThan(n.quest);
  });
});

describe("a hunt in a circle", () => {
  // Two free neighbouring cells inside the circle, for the party to walk between.
  function pair(grid: any, a: any) {
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
      const p = [a.x + dx, a.y + dy], q = [p[0] + 1, p[1]];
      if (L.passable(grid, p[0], p[1]) && L.passable(grid, q[0], q[1])) return [p, q];
    }
    throw new Error("no free pair");
  }
  const walk = (st: any, grid: any, p: number[], q: number[]) => {
    st.party.at = st.party.at[0] === p[0] ? q : p;
    st.party.path = [st.party.at[0] === p[0] ? q : p]; st.party.dest = null; st.party.leg = 0; st.party.rest = null;
    return L.advance(st, grid, 60);
  };
  test("a posted hunt has a circle a few cells from the client, a pack of one family and a count", () => {
    for (let i = 0; i < 12; i++) {
      const { state, grid, c } = withKind("hunt", ["F", "D"][i % 2]);
      const client = L.placeById(state, c.target);
      const d = Math.max(Math.abs(c.area.x - client.x), Math.abs(c.area.y - client.y));
      expect(d).toBeGreaterThanOrEqual(L.RULES.board.huntNear[0]); expect(d).toBeLessThanOrEqual(L.RULES.board.huntNear[1]);
      expect(L.passable(grid, c.area.x, c.area.y)).toBe(true);
      expect(c.area.r).toBe(L.RULES.board.huntRadius);
      expect(c.foe.kind).toBe("beasts"); expect(L.FAMILIES).toContain(c.foe.family);
      expect(c.need).toBeGreaterThanOrEqual(L.RULES.board.huntNeed[0]); expect(c.got).toBe(0);
      expect(L.contractText(state, c, "en")).toContain(String(c.need));
      expect(L.contractText(state, c, "uk")).toContain("Здобуто");
    }
  });
  test("walking inside the circle meets the foe; wins count; the last one ends the contract", () => {
    const { state, grid, c } = withKind("hunt");
    L.takeContract(state, c.id);
    const [p, q] = pair(grid, c.area);
    state.party.at = p; state.party.hp = state.party.hpMax;
    let met = 0, fights = 0;
    for (let i = 0; i < 400 && !state.guild.board.find((x: any) => x.id === c.id).done; i++) {
      const before = state.guild.board.find((x: any) => x.id === c.id).got;
      walk(state, grid, p, q);
      if (!state.pause) continue;
      met++;
      expect(state.pause).toMatchObject({ kind: "beasts", hunt: c.id, family: c.foe.family });
      expect(state.pause.count).toBeGreaterThanOrEqual(1); expect(state.pause.count).toBeLessThanOrEqual(3);
      const n = state.pause.count;
      if (met % 3 === 0) { // every third meeting is fled: nothing counts
        L.resolveBattle(state, grid, { band: "nobut", hero: 0.6, fled: true });
        expect(state.guild.board.find((x: any) => x.id === c.id).got).toBe(before);
      } else {
        L.resolveBattle(state, grid, { band: "full", hero: 1 }); fights++;
        const now = state.guild.board.find((x: any) => x.id === c.id);
        expect(now.got).toBe(Math.min(c.need, before + n));
      }
      state.party.hp = state.party.hpMax;
    }
    const done = state.guild.board.find((x: any) => x.id === c.id);
    expect(done.done).toBe(true); expect(done.got).toBe(c.need);
    expect(met).toBeGreaterThan(1); expect(fights).toBeGreaterThan(0);
    // the circle is gone with the contract: more walking meets nothing of the hunt
    for (let i = 0; i < 60; i++) { walk(state, grid, p, q); if (state.pause) { expect(state.pause.hunt).toBeUndefined(); L.resolve(state, grid, state.pause.kind === "traveller" ? "talk" : ["quest", "site"].includes(state.pause.kind) ? "pass" : "flee"); } }
  });
  test("an untaken hunt, or a walk outside the circle, meets nothing of it", () => {
    const { state, grid, c } = withKind("hunt");
    const [p, q] = pair(grid, c.area);
    for (let i = 0; i < 80; i++) { walk(state, grid, p, q); if (state.pause) { expect(state.pause.hunt).toBeUndefined(); state.pause = null; } }
    L.takeContract(state, c.id);
    const far = state.places.find((x: any) => Math.hypot(x.x - c.area.x, x.y - c.area.y) > c.area.r + 3 && L.passable(grid, x.x + 1, x.y) && L.passable(grid, x.x, x.y));
    for (let i = 0; i < 80; i++) { walk(state, grid, [far.x, far.y], [far.x + 1, far.y]); if (state.pause) { expect(state.pause.hunt).toBeUndefined(); state.pause = null; } }
  });
  test("the hunt, its count and its pause survive the page's snapshot; a broken one is dropped", () => {
    const { state, grid, c } = withKind("hunt");
    L.takeContract(state, c.id);
    state.guild.board.find((x: any) => x.id === c.id).got = 2;
    const back: any = L.mergeSnapshot(state, clone(state), grid);
    expect(back.guild.board.find((x: any) => x.id === c.id)).toMatchObject({ kind: "hunt", area: c.area, foe: c.foe, need: c.need, got: 2, taken: true });
    const raw = clone(state); raw.guild.board.find((x: any) => x.id === c.id).got = 999;
    expect(L.mergeSnapshot(state, raw, grid).guild.board.find((x: any) => x.id === c.id).got).toBe(c.need);
    raw.guild.board.find((x: any) => x.id === c.id).area = null;
    expect(L.mergeSnapshot(state, raw, grid).guild.board.some((x: any) => x.id === c.id)).toBe(false);
  });
});

describe("contracts that aim at a dungeon", () => {
  // A world whose party stands at the rank of one of its dungeons, with that dungeon found.
  function dungeonWorld(kind: string) {
    for (let i = 0; i < 200; i++) {
      const w = world(`board-dungeon-${kind}-${i}`, "F");
      const place = w.state.places.find((p: any) => p.kind === "dungeon");
      if (!place) continue;
      const rank = L.dungeonRank(w.state, w.grid, place);
      w.state.party.rank = rank;
      for (let day = 0; day < 40; day++) {
        w.state.clock.t = day * 1440; w.state.guild.board = w.state.guild.board.filter((c: any) => c.taken); L.refillBoard(w.state, w.grid);
        const c = w.state.guild.board.find((x: any) => x.kind === kind);
        if (c) return { ...w, c, place, rank };
      }
    }
    throw new Error(`no ${kind} contract`);
  }
  test("a survey or a delve takes the dungeon's rank and aims at a found dungeon", () => {
    for (const kind of ["survey", "delve"]) {
      const { state, c, place, rank } = dungeonWorld(kind);
      expect(c.target).toBe(place.id); expect(c.rank).toBe(rank);
      expect(place.found).toBe(true);
      expect(state.guild.board.filter((x: any) => x.kind === kind).length).toBe(1);
      expect(L.contractText(state, c, "en").length).toBeGreaterThan(20);
      expect(L.contractText(state, c, "uk").length).toBeGreaterThan(20);
    }
  });
  test("a survey is done when two thirds of the first floor's rooms were seen, and not by a deeper floor", () => {
    const { state, grid, c, place, rank } = dungeonWorld("survey");
    L.takeContract(state, c.id);
    const seen = (visited: number, floor = 1) => L.applyDungeon(state, grid, place.id, {}, { rank, floor, status: { rooms: 9, visited } });
    seen(5);
    expect(state.guild.board.find((x: any) => x.id === c.id).done).toBe(false);
    seen(6, 2);
    expect(state.guild.board.find((x: any) => x.id === c.id).done).toBe(false);
    seen(3); // a lower count later never takes it back
    expect(L.dungeonSlot(state, place.id).survey.visited).toBe(5);
    const out: any = seen(6);
    expect(state.guild.board.find((x: any) => x.id === c.id).done).toBe(true);
    expect(out.events.some((e: any) => e.k === "done" && e.a === c.id)).toBe(true);
    expect(state.party.active).not.toContain(c.id);
  });
  test("a delve is done when the boss falls, on top of the dungeon's own pay; a survey of the same place is void", () => {
    const { state, grid, c, place, rank } = dungeonWorld("delve");
    L.takeContract(state, c.id);
    const survey: any = { id: "c901", kind: "survey", target: place.id, rank, reward: 10, due: 1e7, taken: false, done: false, pay: { kind: "coins", coins: 10 } };
    state.guild.board.push(survey);
    const guild = L.factionStanding(state, "guild");
    const out: any = L.applyDungeon(state, grid, place.id, { reward: { coins: 30 } }, { rank, floor: 1 });
    expect(out.cleared).toBe(true);
    expect(state.guild.board.find((x: any) => x.id === c.id).done).toBe(true);
    expect(state.guild.board.some((x: any) => x.id === "c901")).toBe(false);
    expect(state.log.some((e: any) => e.k === "expired")).toBe(false);
    expect(L.factionStanding(state, "guild")).toBeGreaterThanOrEqual(guild);
    expect(state.party.active).not.toContain(c.id);
  });
  test("a dungeon cleared any other way voids a taken delve with no mark", () => {
    const { state, grid, c, place } = dungeonWorld("delve");
    L.takeContract(state, c.id);
    place.cleared = state.clock.t || 1;
    const guild = L.factionStanding(state, "guild");
    state.clock.t += 1440; L.refillBoard(state, grid);
    expect(state.guild.board.some((x: any) => x.id === c.id)).toBe(false);
    expect(state.party.active).not.toContain(c.id);
    expect(L.factionStanding(state, "guild")).toBe(guild);
  });
  test("the contracts and the survey count survive the page's snapshot; one aimed at a village is dropped", () => {
    const { state, grid, c, place, rank } = dungeonWorld("survey");
    L.takeContract(state, c.id);
    L.applyDungeon(state, grid, place.id, {}, { rank, floor: 1, status: { rooms: 9, visited: 4 } });
    const back: any = L.mergeSnapshot(state, clone(state), grid);
    expect(back.guild.board.find((x: any) => x.id === c.id)).toMatchObject({ kind: "survey", target: place.id, taken: true });
    expect(back.dungeons[place.id].survey).toEqual({ rooms: 9, visited: 4 });
    const raw = clone(state); raw.guild.board.find((x: any) => x.id === c.id).target = state.places.find((p: any) => p.kind === "village").id;
    expect(L.mergeSnapshot(state, raw, grid).guild.board.some((x: any) => x.id === c.id)).toBe(false);
  });
});

describe("a survey against the real dungeon plugin", () => {
  test("the plugin's own status finishes a survey once enough rooms are visited, and a boss reward finishes a delve", () => {
    for (const kind of ["survey", "delve"]) {
      let found: any = null;
      for (let i = 0; i < 200 && !found; i++) {
        const w: any = world(`board-real-${kind}-${i}`, "F");
        const place = w.state.places.find((p: any) => p.kind === "dungeon");
        if (!place) continue;
        w.state.party.rank = L.dungeonRank(w.state, w.grid, place);
        for (let day = 0; day < 40 && !found; day++) {
          w.state.clock.t = day * 1440; w.state.guild.board = w.state.guild.board.filter((c: any) => c.taken); L.refillBoard(w.state, w.grid);
          const c = w.state.guild.board.find((x: any) => x.kind === kind);
          if (c) found = { ...w, c, place };
        }
      }
      const { state, grid, c, place } = found;
      L.takeContract(state, c.id);
      const input: any = L.dungeonInput(state, grid, place.id, 1);
      const plan = D.dungeonPlan(input), run = D.newRun(plan, { light: 100 });
      if (kind === "survey") {
        const need = Math.ceil(plan.rooms.length * L.RULES.board.surveyShare);
        // the entry is seen from the start, so it counts among the first rooms wherever the plan lists it
        const ids = plan.rooms.filter((r: any) => r.kind !== "boss").map((r: any) => r.id).sort((a: any, b: any) => Number(!!run.r[b]) - Number(!!run.r[a]));
        for (const id of ids.slice(0, need - 1)) run.r[id] = run.r[id] || "visited";
        L.applyDungeon(state, grid, place.id, {}, { rank: plan.rank, floor: 1, status: D.status(plan, run) });
        expect(state.guild.board.find((x: any) => x.id === c.id).done).toBe(false);
        for (const id of ids.slice(0, need)) run.r[id] = run.r[id] || "visited";
        L.applyDungeon(state, grid, place.id, {}, { rank: plan.rank, floor: 1, status: D.status(plan, run) });
        expect(state.guild.board.find((x: any) => x.id === c.id).done).toBe(true);
      } else {
        L.applyDungeon(state, grid, place.id, { reward: { coins: 20 } }, { rank: plan.rank, floor: 1, status: D.status(plan, run) });
        expect(state.guild.board.find((x: any) => x.id === c.id).done).toBe(true);
      }
    }
  }, 30000);
});
