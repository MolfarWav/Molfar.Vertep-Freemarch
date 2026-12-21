import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import { play } from "../scripts/headless";

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const balance = (s: any) => s.ledger.opening + Object.values<number>(s.ledger.in).reduce((a, b) => a + b, 0) - Object.values<number>(s.ledger.out).reduce((a, b) => a + b, 0);

describe("money ledger", () => {
  test("records every game flow over long deterministic runs for each style", () => {
    for (const style of ["default", "cautious", "brawler", "spender"] as const) {
      for (const seed of ["kingmaker", "a", "b"]) {
        const { st, grid } = play(seed, 60, "en", false, style);
        expect(balance(st)).toBe(st.party.purse);
        expect(st.ledger.opening).toBe(L.RULES.purse);
        expect(L.mergeSnapshot(st, copy(st), grid).ledger).toEqual(st.ledger);
      }
    }
  }, 60000);
  test("old saves start with their existing purse; restart starts a new ledger", () => {
    const { state, grid } = L.newWorld({ seed: "ledger-old" });
    const old = copy(state); delete old.ledger; old.party.purse = 37;
    const restored = L.mergeSnapshot(state, old, grid);
    expect(restored.ledger.opening).toBe(37);
    expect(Object.values(restored.ledger.in).every((n) => n === 0)).toBe(true);
    expect(Object.values(restored.ledger.out).every((n) => n === 0)).toBe(true);
    expect(L.lodge(restored).ok).toBe(true);
    expect(restored.ledger.out.inn).toBe(L.RULES.inn.town);
    expect(balance(restored)).toBe(restored.party.purse);
    restored.dead = { t: restored.clock.t, by: "band", at: null };
    expect(L.restartParty(restored, grid).ok).toBe(true);
    expect(restored.ledger.opening).toBe(L.RULES.purse);
    expect(balance(restored)).toBe(restored.party.purse);
    expect(Object.values(restored.ledger.out).every((n) => n === 0)).toBe(true);
  });
  test("a malformed ledger cannot fabricate historical totals", () => {
    const { state, grid } = L.newWorld({ seed: "ledger-clamp" });
    const raw = copy(state); raw.ledger.in.contract = 1e12; raw.ledger.out.inn = -12;
    const saved = L.mergeSnapshot(state, raw, grid);
    expect(saved.ledger.opening).toBe(saved.party.purse);
    expect(saved.ledger.in.contract).toBe(0);
    expect(saved.ledger.out.inn).toBe(0);
    expect(balance(saved)).toBe(saved.party.purse);
  });
  test("grid battle losses and raid rewards use the same ledger", () => {
    const { state, grid } = L.newWorld({ seed: "ledger-grid" });
    state.pause = { kind: "raid", t: state.clock.t, place: state.places.find((p: any) => p.kind === "village").id };
    expect(L.resolveBattle(state, grid, { band: "full", hero: 1 }).ok).toBe(true);
    expect(state.ledger.in.thanks).toBe(L.RULES.raidLoot);
    expect(state.ledger.in.loot).toBeGreaterThan(0);
    expect(balance(state)).toBe(state.party.purse);
    state.pause = { kind: "band", t: state.clock.t };
    expect(L.resolveBattle(state, grid, { band: "miss", hero: 0.5 }).ok).toBe(true);
    expect(state.ledger.out.robbed).toBeGreaterThan(0);
    expect(balance(state)).toBe(state.party.purse);
  });
});
