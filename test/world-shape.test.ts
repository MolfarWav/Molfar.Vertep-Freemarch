// A world shape: a model picks the land's broad features from closed lists, code clamps them and builds
// the grid. Without a shape the world is exactly what it was.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const share = (rows: string[], test: (x: number, y: number, c: string) => boolean) => {
  let n = 0, all = 0;
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === "w") { all++; if (test(x, y, c)) n++; } }));
  return all ? n / all : 0;
};

describe("world shape", () => {
  test("cleanShape keeps only listed values and fixes impossible ones", () => {
    expect(L.cleanShape(null)).toBe(null);
    const s = L.cleanShape({ mountains: "huge", water: "sea", waterSide: "center", forest: "dense", extra: "x" });
    expect(s).toEqual({ mountains: "some", mountainSide: "center", water: "sea", waterSide: "s", forest: "dense", wetness: "normal", hills: "normal" });
    expect(L.cleanShape({ mountains: "some", mountainSide: "n", water: "lake", waterSide: "n" }).waterSide).toBe("s");
  });
  test("no shape gives the same world as before", () => {
    const a = L.newWorld({ seed: "shape-same" });
    const b = L.newWorld({ seed: "shape-same", shape: undefined });
    expect(b.grid.rows).toEqual(a.grid.rows);
  });
  test("a western sea puts most of the water in the west", () => {
    for (const seed of ["s1", "s2", "s3"]) {
      const w = L.newWorld({ seed, shape: { mountains: "few", mountainSide: "e", water: "sea", waterSide: "w" } });
      expect(share(w.grid.rows, (x) => x < w.grid.w / 3)).toBeGreaterThan(0.7);
    }
  });
  test("a northern range keeps the mountains in the north", () => {
    for (const seed of ["n1", "n2", "n3"]) {
      const w = L.newWorld({ seed, shape: { mountains: "many", mountainSide: "n", water: "none" } });
      let north = 0, all = 0;
      w.grid.rows.forEach((r: string, y: number) => { for (const c of r) if (c === "m" || c === "^") { all++; if (y < w.grid.h / 2) north++; } });
      expect(all).toBeGreaterThan(40);
      expect(north / all).toBeGreaterThan(0.85);
    }
  });
});
