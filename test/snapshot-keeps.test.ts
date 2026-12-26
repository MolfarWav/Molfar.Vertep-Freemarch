// What a save must not change (bug hunt): the page's world and the stored one part ways only where a rule
// says so. Each of these was lost, or came back, at a save and showed at the next load.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const copy = (x: any) => JSON.parse(JSON.stringify(x));
const cheb = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

describe("the party's way through land it has not seen", () => {
  const { state, grid } = L.newWorld({ seed: "hunt-0", lang: "en" }) as any;
  const ways = state.places.map((p: any) => {
    const st = copy(state);
    return L.travelTo(st, grid, p.x, p.y).ok && st.party.path.length ? st : null;
  }).filter(Boolean);
  const blind = ways.filter((st: any) => st.party.path.some((c: number[]) => !L.passable(grid, c[0], c[1])));
  test("is kept whole, with the water it does not know of", () => {
    expect(blind.length).toBeGreaterThan(0);
    for (const st of ways) expect(L.mergeSnapshot(copy(state), copy(st), grid)!.party.path).toEqual(st.party.path);
  });
  test("a loaded party walks as the one that never stopped", () => {
    for (const way of blind) {
      const a = copy(way), b: any = L.mergeSnapshot(copy(state), copy(way), grid);
      a.band.cooldown = b.band.cooldown = 1e9;
      for (let i = 0; i < 5; i++) {
        L.advance(a, grid, 360);
        L.advance(b, grid, 360);
        expect(b.party.at).toEqual(a.party.at);
      }
    }
  });
  test("water seen since is walked round after a load, not into, and the party still arrives", () => {
    const way = copy(blind[0]);
    way.seen = way.seen.map((r: string) => "1".repeat(r.length));
    const goal = [way.party.dest.x, way.party.dest.y];
    const st: any = L.mergeSnapshot(copy(state), way, grid);
    st.band.cooldown = 1e9;
    for (let i = 0; i < 400 && String(st.party.at) !== String(goal); i++) {
      st.pause = null; // whatever is met on the road is let be
      L.advance(st, grid, 30);
      expect(L.passable(grid, st.party.at[0], st.party.at[1])).toBe(true);
    }
    expect(st.party.at).toEqual(goal);
  });
  test("a gap ends the way", () => {
    const st = copy(blind[0]);
    st.party.path.splice(2, 1);
    const kept = L.mergeSnapshot(copy(state), st, grid)!.party.path;
    expect(kept.length).toBe(2);
    expect(kept.every((c: number[], i: number) => cheb(i ? kept[i - 1] : st.party.at, c) === 1)).toBe(true);
  });
});

test("a lord's warband that was beaten stays off the road", () => {
  const { state, grid } = L.newWorld({ seed: "lost" }) as any;
  const page = copy(state);
  page.lost = { cv1: page.clock.t + 900, "wb-f12": page.clock.t + 900 };
  expect(L.mergeSnapshot(state, page, grid)!.lost).toEqual(page.lost);
});

test("a caravan's load that has reached its end does not come back", () => {
  const { state, grid } = L.newWorld({ seed: "cart-0" }) as any;
  const load = { day: 3, a: state.econ.nodes[0].place, b: state.econ.nodes[1].place, ab: { grain: 5 }, ba: {} };
  const prev = copy(state);
  prev.econ.day = 3;
  prev.clock.t = 3 * 1440 + 60;
  prev.econ.carts = { cv1: load };
  const page = copy(prev);
  page.econ.carts = {};
  expect(L.mergeSnapshot(copy(prev), copy(page), grid)!.econ.carts.cv1).toEqual(load); // the same day: a page that lost it
  page.clock.t += 1440;
  page.econ.day = 4;
  expect(L.mergeSnapshot(copy(prev), page, grid)!.econ.carts.cv1).toBeUndefined();
});
