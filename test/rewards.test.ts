import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function fixture(seed = "rewards") {
  const { state, grid } = L.newWorld({ seed });
  state.band.cooldown = 1e8;
  const town = L.placeById(state, state.guild.place);
  const village = state.places.find((p: any) => p.kind === "village");
  return { state, grid, town, village };
}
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
function leaveAndReturn(st: any, grid: any, town: any) {
  const next = [[1,0],[-1,0],[0,1],[0,-1]].map(([x,y]) => [town.x+x,town.y+y]).find(([x,y]) => L.findPath(grid, st.party.at, [x,y])?.path.length === 1)!;
  walk(st, grid, next[0], next[1]); walk(st, grid, town.x, town.y);
}
function idFor(seed: string, refused: boolean) {
  for (let i = 1; i < 10000; i++) if ((L.rng(seed, "refusal", `c${i}`)() < L.RULES.refusalChance) === refused) return `c${i}`;
  throw new Error("no id");
}
function completed(st: any, village: any, kind = "coins", refused = false) {
  const id = idFor(st.seed, refused);
  const c = { id, kind: "carry", target: village.id, rank: "F", reward: 20, due: 5, taken: false, done: true, pay: { kind, coins: kind === "coins" ? 20 : 8 } };
  st.guild.board.push(c); return c;
}

describe("contract rewards", () => {
  test("completion gives XP once and pay is collected at the guild", () => {
    const { state: st, grid, town, village } = fixture();
    const id = idFor(st.seed, false), c = { id, kind: "carry", target: village.id, rank: "F", reward: 20, due: 1e8, taken: true, done: false, pay: { kind: "coins", coins: 20 } };
    st.guild.board = [c]; st.party.active = [id];
    const before = st.party.purse, xp = st.party.xp;
    walk(st, grid, village.x, village.y);
    expect(c.done).toBe(true); expect(st.party.active).toEqual([]);
    expect(st.party.purse).toBe(before); expect(st.party.xp).toBeGreaterThanOrEqual(xp + L.contractXp(c));
    const afterXp = st.party.xp;
    L.advance(st, grid, 5); expect(st.party.xp).toBe(afterXp);
    walk(st, grid, town.x, town.y);
    expect(st.party.purse).toBe(before + 20);
    expect(st.guild.board.some((x: any) => x.id === id)).toBe(false);
    expect(st.ledger.in.contract).toBe(20);
  });
  test("refusal is stable across snapshots and choices resolve once", () => {
    const { state: st, grid, town, village } = fixture("refusal");
    const c = completed(st, village, "coins", true);
    leaveAndReturn(st, grid, town);
    expect(["gone", "broke", "dispute"]).toContain(c.refused);
    const saved = L.mergeSnapshot(st, clone(st), grid);
    expect(saved.guild.board.find((x: any) => x.id === c.id).refused).toBe(c.refused);
    const before = saved.party.purse;
    expect(L.settleContract(saved, c.id, "half").ok).toBe(true);
    expect(saved.party.purse).toBe(before + 10);
    expect(L.settleContract(saved, c.id, "half").ok).toBe(false);
  });
  test("an IOU is decided once on arrival after the due time", () => {
    const { state: st, grid, village } = fixture("iou");
    let paid = "", failed = "";
    for (let i = 1; i < 1000 && (!paid || !failed); i++) { const id = `c${i}`; if (L.rng(st.seed, "debt", id)() < 0.6) paid ||= id; else failed ||= id; }
    st.debts = [{ id: paid, place: village.id, amount: 13, due: 0, chance: 0.6, defaulted: false }, { id: failed, place: village.id, amount: 11, due: 0, chance: 0.6, defaulted: false }];
    const before = st.party.purse;
    walk(st, grid, village.x, village.y);
    expect(st.party.purse).toBe(before + 13);
    expect(st.ledger.in.debt).toBe(13);
    expect(st.debts).toEqual([{ id: failed, place: village.id, amount: 11, due: 0, chance: 0.6, defaulted: true }]);
    expect(L.mergeSnapshot(st, clone(st), grid).debts).toEqual(st.debts);
  });
  test("noncash rewards are granted on turn-in with their posted cash", () => {
    for (const kind of ["stay", "rumour", "debt"]) {
      const { state: st, grid, town, village } = fixture(`pay-${kind}`);
      const c = completed(st, village, kind);
      const hidden = st.places.filter((p: any) => !p.found && ["ruins", "dungeon"].includes(p.kind)).length;
      const before = st.party.purse;
      leaveAndReturn(st, grid, town);
      expect(st.guild.board.some((x: any) => x.id === c.id)).toBe(false);
      expect(st.party.purse).toBe(before + 8);
      if (kind === "stay") expect(st.stays[0]).toMatchObject({ place: village.id, discount: true });
      if (kind === "debt") expect(st.debts[0]).toMatchObject({ id: c.id, place: village.id, amount: 14, chance: 0.6 });
      if (kind === "rumour") expect(st.places.filter((p: any) => !p.found && ["ruins", "dungeon"].includes(p.kind)).length).toBe(hidden - 1);
    }
  });
  test("press succeeds or fails on a seeded roll and never pays twice", () => {
    for (const success of [true, false]) {
      let result: any;
      for (let i = 0; i < 100; i++) {
        const { state: st, village } = fixture(`press${i}`);
        const r = L.rng(st.seed, "settle", st.rngN), roll = 2 + Math.floor(r() * 6) + Math.floor(r() * 6);
        if ((roll >= L.RULES.pressTarget) !== success) continue;
        const c = completed(st, village); c.refused = "dispute";
        const before = st.party.purse;
        result = L.settleContract(st, c.id, "press");
        expect(result.ok).toBe(true);
        expect(st.party.purse).toBe(before + (success ? c.reward : 0));
        expect(L.settleContract(st, c.id, "press").ok).toBe(false);
        break;
      }
      expect(result).toBeTruthy();
    }
  });
  test("completed claims survive a snapshot and do not consume board slots", () => {
    const { state: st, grid, village } = fixture("claims");
    st.guild.board = [];
    for (let i = 0; i < 20; i++) st.guild.board.push({ id: `c${i+200}`, kind: "carry", target: village.id, rank: "F", reward: 20, due: 0, done: true, taken: false, pay: { kind: "coins", coins: 20 } });
    for (let day = 1; day <= 40 && !st.guild.board.some((x: any) => !x.done); day++) { st.clock.t = day * 1440; L.refillBoard(st, grid); }
    expect(st.guild.board.filter((x: any) => !x.done).length).toBeGreaterThan(0);
    const snapshot = L.mergeSnapshot(st, clone(st), grid);
    expect(snapshot.guild.board.filter((x: any) => x.done).length).toBe(20);
    expect(snapshot.guild.board.filter((x: any) => !x.done).length).toBeLessThanOrEqual(L.RULES.boardSize);
  });
  test("lodging is free for a valid stay and old saves have no benefit", () => {
    const { state: st, grid, village } = fixture("stay");
    const old = clone(st); delete old.debts; delete old.stays;
    expect(L.mergeSnapshot(st, old, grid).stays).toEqual([]);
    st.party.at = [village.x, village.y];
    st.stays = [{ id: "c1", place: village.id, until: st.clock.t + 1440, discount: true }];
    const before = st.party.purse;
    expect(L.lodge(st).ok).toBe(true);
    expect(st.party.purse).toBe(before);
  });
  test("a pressed payment reports the dice it was decided by", () => {
    for (let i = 0; i < 20; i++) {
      const { state: st, village } = fixture(`dice-${i}`);
      const c = completed(st, village); c.refused = "dispute";
      const out = L.settleContract(st, c.id, "press");
      const { dice, mod, total, need } = out.roll;
      expect(dice).toHaveLength(2);
      for (const n of dice) { expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(6); }
      expect(dice[0] + dice[1] + mod).toBe(total);
      expect(out.events.some((e: any) => e.k === "contractpay")).toBe(total >= need);
    }
  });
  test("a flight reports its dice, and the fight it fails into its own", () => {
    let failed = 0;
    for (let i = 0; i < 40; i++) {
      const { state: st, grid } = fixture(`flight-${i}`);
      st.pause = { kind: "beasts", t: st.clock.t, strength: 2, terrain: ".", family: "wolves", count: 2, person: null };
      const { result } = L.resolve(st, grid, "flee");
      expect(result.roll).toMatchObject({ what: "flee", need: 7, total: result.total });
      expect(result.roll.dice[0] + result.roll.dice[1] + result.roll.mod).toBe(result.total);
      expect(result.ok).toBe(result.total >= 7);
      if (result.ok) continue;
      failed++;
      const roll = result.fight.roll;
      expect(roll).toMatchObject({ what: "fight", total: result.fight.total, band: result.fight.band });
      expect(roll.dice[0] + roll.dice[1] + roll.mod).toBe(roll.total);
    }
    expect(failed).toBeGreaterThan(0);
  });
  test("the terms shown for a refusal are what each answer then gives", () => {
    const { state: st, village } = fixture("terms");
    const c = completed(st, village); c.refused = "gone";
    const terms = L.settleTerms(st, c);
    expect(terms).toMatchObject({ half: 10, iou: 30, days: 10, place: village.id, room: true });
    expect(terms.press).toBeGreaterThan(0);
    expect(terms.press).toBeLessThanOrEqual(1);
    const half = JSON.parse(JSON.stringify(st));
    expect(L.settleContract(half, c.id, "half").ok).toBe(true);
    expect(half.party.purse - st.party.purse).toBe(terms.half);
    expect(L.settleContract(st, c.id, "leave").ok).toBe(true);
    expect(st.debts[0]).toMatchObject({ amount: terms.iou, place: terms.place, due: st.clock.t + terms.days * 1440 });
  });
  test("leave creates an IOU and reset discards unpaid claims", () => {
    const { state: st, grid, village } = fixture("leave");
    const c = completed(st, village); c.refused = "broke";
    expect(L.settleContract(st, c.id, "leave").ok).toBe(true);
    expect(st.debts[0]).toMatchObject({ id: c.id, amount: 30, chance: 0.35 });
    st.dead = { by: "band", t: st.clock.t, at: null };
    expect(L.restartParty(st, grid).ok).toBe(true);
    expect(st.debts).toEqual([]); expect(st.stays).toEqual([]);
  });
});
