// The isometric board's side and who stands behind what.
import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { COUNTRIES } from "../src/ui/map-country";
import { Fronts, depthAt, type Front } from "../src/ui/map-depth";
import { edgeTop, rimKey, rimOf } from "../src/ui/map-edge";
import { proj } from "../src/ui/map-iso";

const grid = { w: 6, h: 4, rows: ["......", "......", ".....m", "ffff.m"] };
const none = ["000000", "000000", "000000", "000000"];

describe("the side of the board", () => {
  test("it runs along the last row and up the last column, left to right on the screen", () => {
    const { left, right } = rimOf(grid, none);
    expect(left.map((c) => [c.x, c.y])).toEqual([[0, 3], [1, 3], [2, 3], [3, 3], [4, 3], [5, 3]]);
    expect(right.map((c) => [c.x, c.y])).toEqual([[5, 3], [5, 2], [5, 1], [5, 0]]);
    const xs = [...left, ...right].map((c) => proj(grid, c.x + 0.5, c.y + 0.5)[0]);
    expect(xs.every((x, i) => i === 0 || x >= xs[i - 1])).toBe(true);
    expect(edgeTop(grid)).toBeLessThan(Math.min(proj(grid, 0, grid.h)[1], proj(grid, grid.w, 0)[1]));
  });
  test("the ground at the rim names its strip, and one odd cell does not", () => {
    const { left } = rimOf(grid, none);
    expect(left[1].tag).toBe("forest");
    expect(rimOf({ w: 5, h: 1, rows: ["..f.."] }, ["00000"]).left[2].tag).toBe("earth");
  });
  test("only a seen rim counts, and land uncovered inland does not ask for a new drawing", () => {
    const inland = ["000000", "011000", "000000", "000000"], lone = ["000000", "000000", "000000", "001000"], shore = ["000000", "000000", "000000", "111000"];
    expect(rimKey(rimOf(grid, inland))).toBe(rimKey(rimOf(grid, none)));
    expect(rimKey(rimOf(grid, shore))).not.toBe(rimKey(rimOf(grid, none)));
    expect(rimOf(grid, shore).left.map((c) => c.seen)).toEqual([true, true, false, false, false, false]);
    expect(rimOf(grid, lone).left.some((c) => c.seen)).toBe(false);
  });
  test("every country has a strip for every kind of ground, inside its page", () => {
    for (const c of COUNTRIES)
      for (const tag of ["earth", "earth2", "rock", "snow", "sand", "peat", "forest"])
        expect({ c: c.id, tag, n: c.edge.strips.filter((s) => s.tag === tag && s.w > 0 && s.h > 0).length > 0 }).toEqual({ c: c.id, tag, n: true });
    for (const c of COUNTRIES) expect(existsSync(`src/ui/art/map-iso${c.id === "temperate" ? "" : `-${c.id}`}-edge.webp`)).toBe(true);
  });
});

describe("who stands behind what", () => {
  const front = (depth: number, x: number, y: number): Front => ({ depth, x0: x - 20, y0: y - 60, x1: x + 20, y1: y, draw: () => {} });
  test("a nearer picture that touches the figure covers it; a farther one, or one beside it, does not", () => {
    const f = new Fronts(), near = front(12, 100, 110), far = front(8, 100, 80), aside = front(12, 300, 110);
    f.set("land", [near, far, aside]);
    expect(f.over(10, 80, 40, 120, 100)).toEqual([near]);
  });
  test("a picture over several buckets is found once, and a layer replaces only itself", () => {
    const f = new Fronts(), big: Front = { depth: 5, x0: 0, y0: 0, x1: 400, y1: 400, draw: () => {} }, house = front(6, 100, 110);
    f.set("land", [big]);
    f.set("places", [house]);
    expect(f.over(1, 60, 40, 200, 200)).toHaveLength(2);
    f.set("land", []);
    expect(f.over(1, 60, 40, 200, 200)).toEqual([house]);
  });
  test("the depth of a point of the board is its grid x + y", () => {
    expect(depthAt(proj(grid, 3.5, 2.5)[1])).toBeCloseTo(6, 9);
  });
});
