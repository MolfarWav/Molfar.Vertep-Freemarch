import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const clone = (x: any) => JSON.parse(JSON.stringify(x));
describe("guild post days", () => {
  test("old snapshots default their schedule and clamp untrusted fields", () => {
    const { state, grid } = L.newWorld({ seed: "old-guild" });
    const raw = clone(state); delete raw.guild.nextPostDay; delete raw.guild.quietReason;
    const old = L.mergeSnapshot(state, raw, grid);
    expect(old.guild.nextPostDay).toBe(0); expect(old.guild.quietReason).toBeNull();
    raw.guild.nextPostDay = -100; raw.guild.quietReason = "unknown";
    const bad = L.mergeSnapshot(state, raw, grid);
    expect(bad.guild.nextPostDay).toBe(0); expect(bad.guild.quietReason).toBeNull();
  });
  test("post gaps are seeded, repeatable, and ordinary jobs do not refill on the same day", () => {
    const { state, grid } = L.newWorld({ seed: "post-days" });
    const first = clone(state); first.guild.board = []; first.guild.nextPostDay = 1;
    first.clock.t = 1440; L.refillBoard(first, grid);
    expect(first.guild.nextPostDay).toBeGreaterThanOrEqual(3);
    expect(first.guild.nextPostDay).toBeLessThanOrEqual(5);
    const second = clone(first); const n = first.guild.board.length;
    L.refillBoard(first, grid); L.refillBoard(second, grid);
    expect(first.guild.board.length).toBe(n); expect(first).toEqual(second);
  });
  test("post-day and quiet-week shares are seeded and within broad bounds", () => {
    const { state, grid } = L.newWorld({ seed: "post-share" });
    let quiet = 0, ordinary = 0, empty = 0;
    for (let i = 0; i < 600; i++) {
      const st = clone(state); st.seed = `post-share-${i}`; st.clock.t = 0;
      st.guild.board = []; st.guild.nextPostDay = 0;
      L.refillBoard(st, grid);
      if (st.guild.quietReason) { quiet++; expect(st.guild.board).toHaveLength(0); }
      else { ordinary++; if (!st.guild.board.length) empty++; }
      expect(st.guild.board.length).toBeLessThanOrEqual(L.RULES.postMax);
    }
    expect(quiet / 600).toBeGreaterThan(0.14);
    expect(quiet / 600).toBeLessThan(0.26);
    expect(empty / ordinary).toBeGreaterThan(0.18);
    expect(empty / ordinary).toBeLessThan(0.32);
  });
  test("village trouble posts on a quiet week even between post days", () => {
    const { state, grid } = L.newWorld({ seed: "quiet" });
    let day = 1;
    for (; day < 1000; day++) { state.clock.t = day * 1440; state.guild.board = []; state.guild.nextPostDay = 1001; L.refillBoard(state, grid); if (state.guild.quietReason) break; }
    expect(day).toBeLessThan(1000);
    const village = state.places.find((p: any) => p.kind === "village"); village.trouble = state.clock.t + 1440;
    state.guild.nextPostDay = day;
    L.refillBoard(state, grid);
    expect(state.guild.board.every((c: any) => c.kind === "clear")).toBe(true);
    expect(state.guild.board.some((c: any) => c.kind === "clear" && c.target === village.id)).toBe(true);
    expect(L.emptyBoardText(state, "en")).toContain("villages");
    expect(L.emptyBoardText(state, "uk")).toContain("селах");
  });
  test("advance in chunks matches one call", () => {
    const { state, grid } = L.newWorld({ seed: "guild-chunks" });
    const a = clone(state), b = clone(state);
    for (let day = 0; day < 8; day++) {
      L.advance(a, grid, L.RULES.maxAdvance);
      for (let i = 0; i < 24; i++) L.advance(b, grid, 60);
      expect(a.clock.t).toBe(b.clock.t);
      if (a.pause || a.dead) break;
    }
    expect(a).toEqual(b);
  });
});
