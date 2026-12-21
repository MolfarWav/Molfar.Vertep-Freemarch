// The world while the screen is closed: the stamp, the cap, and the same advance the clock uses.
import { describe, expect, test } from "bun:test";
import { CATCH_UP, catchUpMinutes, parseStamp, runCatchUp } from "../src/game/catch-up";
import * as L from "../plugins/land/plugin.js";

const H = 60_000 * 60;

describe("catch-up on return", () => {
  const st = { seed: "s1", clock: { t: 1000 } };
  const stamp = (over: object = {}) => ({ seed: "s1", t: 1000, at: 0, ...over });

  test("real time away is world time, whole substeps", () => {
    expect(catchUpMinutes(stamp(), st, 2 * H)).toBe(120);
    expect(catchUpMinutes(stamp(), st, 2 * H + 7 * 60_000)).toBe(125);
  });
  test("capped at three world days", () => {
    expect(catchUpMinutes(stamp(), st, 30 * 24 * H)).toBe(CATCH_UP.capMinutes);
    expect(CATCH_UP.capMinutes).toBe(3 * 1440);
  });
  test("a short absence, another world or another clock gives nothing", () => {
    expect(catchUpMinutes(stamp(), st, CATCH_UP.minRealMs - 1)).toBe(0);
    expect(catchUpMinutes(stamp({ seed: "s2" }), st, 5 * H)).toBe(0);
    expect(catchUpMinutes(stamp({ t: 995 }), st, 5 * H)).toBe(0);
    expect(catchUpMinutes(null, st, 5 * H)).toBe(0);
    expect(catchUpMinutes(stamp({ at: 10 * H }), st, 5 * H)).toBe(0); // a clock that went back
  });
  test("a broken stamp is no stamp", () => {
    expect(parseStamp(null)).toBeNull();
    expect(parseStamp("{")).toBeNull();
    expect(parseStamp(JSON.stringify({ seed: 1, t: 1, at: 1 }))).toBeNull();
    expect(parseStamp(JSON.stringify({ seed: "a", t: 5, at: 9 }))).toEqual({ seed: "a", t: 5, at: 9 });
  });

  test("three days in chunks equal the clock's own calls, and a pause stops it", () => {
    const a = L.newWorld({ seed: "away" });
    const b = L.newWorld({ seed: "away" });
    const town = a.state.places.find((p: any) => p.kind !== "town");
    L.travelTo(a.state, a.grid, town.x, town.y);
    L.travelTo(b.state, b.grid, town.x, town.y);
    const out = runCatchUp(L.advance, a.state, a.grid, CATCH_UP.capMinutes, L.RULES.maxAdvance);
    let used = 0;
    const events: any[] = [];
    while (used < CATCH_UP.capMinutes && !b.state.pause) {
      const o = L.advance(b.state, b.grid, 5);
      used += o.used;
      events.push(...o.events);
      if (!o.used) break;
    }
    expect(out.used).toBe(used);
    expect(out.events).toEqual(events);
    expect(a.state).toEqual(b.state);
    if (a.state.pause) expect(out.used).toBeLessThan(CATCH_UP.capMinutes);
    else expect(out.used).toBe(CATCH_UP.capMinutes);
  });
  test("a paused world does not move", () => {
    const w = L.newWorld({ seed: "paused" });
    w.state.pause = { kind: "beasts", t: w.state.clock.t, strength: 3, terrain: "." };
    const t0 = w.state.clock.t;
    expect(runCatchUp(L.advance, w.state, w.grid, 600, L.RULES.maxAdvance)).toEqual({ used: 0, events: [] });
    expect(w.state.clock.t).toBe(t0);
  });
});
