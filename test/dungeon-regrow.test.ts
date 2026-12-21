// Dungeons grow back. A dungeon not cleared sends prowlers out near its entrance; rooms the party
// cleared fill again while it is away.
import { afterEach, describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const keep = { ...L.RULES.dungeonLife };
afterEach(() => Object.assign(L.RULES.dungeonLife, keep));
const DAY = 1440;
function withDungeon() {
  for (let i = 0; i < 40; i++) {
    const w: any = L.newWorld({ seed: `dg-regrow-${i}` });
    const d = w.state.places.find((p: any) => p.kind === "dungeon");
    if (d) return { st: w.state, grid: w.grid, d };
  }
  throw new Error("no dungeon");
}
const runs = () => ({ "1": { r: { a: "cleared", b: "cleared", c: "visited" } }, "2": { r: { x: "cleared" }, done: false } });

describe("rooms fill again", () => {
  test("nothing before `regrow` days away; every cleared room after `full` days", () => {
    const { st, d } = withDungeon();
    const slot: any = L.dungeonSlot(st, d.id);
    slot.runs = runs();
    slot.out = st.clock.t;
    st.clock.t += (L.RULES.dungeonLife.regrow - 1) * DAY;
    expect(L.regrowDungeon(st, d.id, slot)).toBe(0);
    expect(slot.out).toBeDefined();
    st.clock.t += 20 * DAY;
    expect(L.regrowDungeon(st, d.id, slot)).toBe(3);
    expect(slot.runs["1"].r).toEqual({ a: "visited", b: "visited", c: "visited" });
    expect(slot.out).toBeUndefined();
    // once only: the next entry with no new time away changes nothing
    expect(L.regrowDungeon(st, d.id, slot)).toBe(0);
  });
  test("leaving marks the time; entering after days away brings foes back", () => {
    const { st, grid, d } = withDungeon();
    const slot: any = L.dungeonSlot(st, d.id);
    slot.runs = runs();
    L.leaveDungeon(st, d.id, 1);
    expect(slot.out).toBe(st.clock.t);
    st.clock.t += 30 * DAY;
    st.party.at = [d.x, d.y];
    st.pause = null;
    const e: any = L.enterDungeon(st, grid, d.id);
    expect(e.ok).toBe(true);
    expect(e.regrown).toBe(3);
  });
  test("a page's snapshot keeps when the party came out", () => {
    const { st, grid, d } = withDungeon();
    const slot: any = L.dungeonSlot(st, d.id);
    slot.runs = {};
    st.clock.t = 5 * DAY;
    L.leaveDungeon(st, d.id, 1);
    const merged: any = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(merged.dungeons[d.id].out).toBe(5 * DAY);
  });
});

describe("a dungeon not cleared sends prowlers out", () => {
  test("near its entrance, level 1, and none from a cleared one", () => {
    const { st, grid, d } = withDungeon();
    Object.assign(L.RULES.dungeonLife, { spawn: 10 });
    L.RULES.prowlers.perDay = 0;
    try {
      st.prowlers = [];
      st.party.at = [d.x < grid.w / 2 ? grid.w - 2 : 1, d.y < grid.h / 2 ? grid.h - 2 : 1];
      st.clock.t = 2 * DAY;
      L.prowlersDay(st, grid);
      const near = st.prowlers.filter((w: any) => Math.max(Math.abs(w.at[0] - d.x), Math.abs(w.at[1] - d.y)) <= L.RULES.dungeonLife.near[1]);
      expect(near.length).toBeGreaterThan(0);
      for (const w of near) expect(L.roamLevel(st, w)).toBe(1);
      for (const x of st.places) if (x.kind === "dungeon") x.cleared = 1;
      st.prowlers = [];
      st.clock.t += DAY;
      L.prowlersDay(st, grid);
      expect(st.prowlers.length).toBe(0);
    } finally {
      L.RULES.prowlers.perDay = 2;
    }
  });
});
