// The isometric province map: the projection, the matrix that lays the flat layers on it, which view a device
// starts in, and the list of things that stand up.
import { describe, expect, test } from "bun:test";
import { HH, HW, TOP, autoView, boardSize, groundMatrix, proj, unproj } from "../src/ui/map-iso";
import { standingThings } from "../src/ui/map-tiles";
import { COUNTRIES, TEMPERATE, countryHere, countryOf } from "../src/ui/map-country";
import * as L from "../plugins/land/plugin.js";

const grid = { w: 64, h: 48 };

describe("projection", () => {
  test("a cell's corners stay inside the board and the top corner is the origin of the diamond", () => {
    const { width, height } = boardSize(grid);
    for (const [x, y] of [[0, 0], [grid.w, 0], [0, grid.h], [grid.w, grid.h]]) {
      const [px, py] = proj(grid, x, y);
      expect(px).toBeGreaterThanOrEqual(0);
      expect(px).toBeLessThanOrEqual(width);
      expect(py).toBeGreaterThanOrEqual(TOP);
      expect(py).toBeLessThanOrEqual(height);
    }
    expect(proj(grid, 0, 0)).toEqual([grid.h * HW, TOP]);
  });
  test("unproj undoes proj, so a tap finds the cell that was drawn", () => {
    for (const [x, y] of [[0.5, 0.5], [10.5, 3.5], [63.5, 47.5], [20.2, 30.9]]) {
      const [gx, gy] = unproj(grid, ...proj(grid, x, y));
      expect(gx).toBeCloseTo(x, 9);
      expect(gy).toBeCloseTo(y, 9);
    }
  });
  test("one step east goes right and down, one step south goes left and down, by half a cell each", () => {
    const [x0, y0] = proj(grid, 5, 5), [x1, y1] = proj(grid, 6, 5), [x2, y2] = proj(grid, 5, 6);
    expect([x1 - x0, y1 - y0]).toEqual([HW, HH]);
    expect([x2 - x0, y2 - y0]).toEqual([-HW, HH]);
  });
  test("the matrix puts a flat layer's pixel where proj puts its cell", () => {
    const cell = 16, m = groundMatrix(grid, cell).match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
    const [a, b, c, d, e, f] = m;
    for (const [x, y] of [[0, 0], [7, 3], [63, 47]]) {
      const [px, py] = proj(grid, x, y);
      expect(a * x * cell + c * y * cell + e).toBeCloseTo(px, 6);
      expect(b * x * cell + d * y * cell + f).toBeCloseTo(py, 6);
    }
  });
});

describe("which view a device starts in", () => {
  test("a computer starts isometric", () => expect(autoView({ coarse: false })).toBe("iso"));
  test("a strong phone starts isometric", () => expect(autoView({ coarse: true, memory: 8, cores: 8 })).toBe("iso"));
  test("a weak phone, or one that does not say, starts flat", () => {
    expect(autoView({ coarse: true, memory: 4, cores: 8 })).toBe("flat");
    expect(autoView({ coarse: true, memory: 8, cores: 6 })).toBe("flat");
    expect(autoView({ coarse: true })).toBe("flat");
  });
});

describe("what stands up", () => {
  const { grid: g, state } = L.newWorld({ seed: "iso-map", lang: "en" }) as any;
  test("the same world always stands the same things, farthest row first, and none on a road or a place", () => {
    const places = state.places.map((p: any) => ({ x: p.x, y: p.y, kind: p.kind }));
    const a = standingThings(g, places), b = standingThings(g, places);
    expect(a.length).toBeGreaterThan(0);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    for (let i = 1; i < a.length; i++) expect(a[i].cy).toBeGreaterThanOrEqual(a[i - 1].cy);
    const blocked = new Set<number>(places.map((p: any) => p.y * g.w + p.x));
    for (const road of g.roads || []) for (const i of road) blocked.add(i);
    for (const s of a) expect(blocked.has(Math.floor(s.cy) * g.w + Math.floor(s.cx))).toBe(false);
  });
});

describe("settlements drawn as buildings", () => {
  test("every people has a picture for every kind of building the layouts use, its own or a stand-in", async () => {
    const { PEOPLES } = await import("../src/ui/town/packs");
    const { missingKinds, layoutOf, drawnKinds } = await import("../src/ui/map-settle");
    for (const people of Object.keys(PEOPLES)) expect({ people, missing: missingKinds(people) }).toEqual({ people, missing: [] });
    expect(drawnKinds.sort()).toEqual(["castle", "fortress", "town", "village"]);
    // a town is bigger than a village and keeps its buildings close to its cell
    expect(layoutOf("town").length).toBeGreaterThan(layoutOf("village").length);
    for (const kind of drawnKinds) for (const s of layoutOf(kind)) expect(Math.max(Math.abs(s.dx), Math.abs(s.dy))).toBeLessThanOrEqual(1.5);
  });
  test("trees leave the cells round a settlement bare", () => {
    const { grid: g, state } = L.newWorld({ seed: "iso-map", lang: "en" }) as any;
    const places = state.places.map((p: any) => ({ x: p.x, y: p.y, kind: p.kind }));
    const bare = standingThings(g, places, 1);
    for (const p of places.filter((q: any) => q.kind === "village" || q.kind === "town"))
      for (const s of bare) expect(Math.abs(Math.floor(s.cx) - p.x) <= 1 && Math.abs(Math.floor(s.cy) - p.y) <= 1).toBe(false);
  });
});

describe("the isometric pictures (sheets I1 to I7)", () => {
  const world = () => L.newWorld({ seed: "iso-art", lang: "en" }) as any;
  for (const country of COUNTRIES) test(`${country.id}: every picture lies inside the one page`, () => {
    const page = country.page;
    for (const [pool, list] of Object.entries(country.pools)) for (const p of list) {
      expect(p.page).toBe(0);
      expect({ pool, ok: p.x >= 0 && p.y >= 0 && p.x + p.w <= page.w && p.y + p.h <= page.h }).toEqual({ pool, ok: true });
      expect(p.fx).toBeGreaterThan(0);
      expect(p.fy).toBeLessThanOrEqual(1);
    }
  });
  for (const country of COUNTRIES) test(`${country.id}: every pool the board draws from has pictures, and enough of them to vary`, async () => {
    const art = await import("../src/ui/map-iso-art");
    for (const pool of ["trees", "groves", "hills", "peaks", "snowPeaks", "bushes", "reeds", "waterPlants", "waterRocks", "islets", "shore", "field", "ruins", "dungeon", "camp", "bridge", "ford", "roadside"])
      expect({ pool, n: art.pics(country, pool).length >= 6 }).toEqual({ pool, n: true });
    for (const kind of Object.keys(art.PLACE_POOL)) expect(art.pics(country, art.PLACE_POOL[kind]).length).toBeGreaterThan(0);
    // both directions of a crossing exist
    for (const pool of ["bridge", "ford"]) for (const side of ["A", "B"]) expect(art.pics(country, pool).some((p) => p.tag.endsWith(side))).toBe(true);
  });
  test("a world always draws the same pictures, farthest first, none on a road, a river or a settlement's bare ring", async () => {
    const { isoThings } = await import("../src/ui/map-iso-art");
    const { grid: g, state } = world();
    const places = state.places.map((p: any) => ({ x: p.x, y: p.y, kind: p.kind }));
    const a = isoThings(g, places, 1), b = isoThings(g, places, 1);
    expect(a.length).toBeGreaterThan(50);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    for (let i = 1; i < a.length; i++) expect(a[i].depth).toBeGreaterThanOrEqual(a[i - 1].depth);
    const road = new Set<number>(), river = new Set<number>();
    for (const r of g.roads || []) for (const i of r) road.add(i);
    for (const r of g.rivers || []) for (const [x, y] of r) river.add(y * g.w + x);
    const crossing = new Set<number>((g.crossings || []).map((c: any) => c.y * g.w + c.x));
    for (const t of a) {
      const cell = Math.floor(t.cy) * g.w + Math.floor(t.cx);
      if (crossing.has(cell)) continue;
      if (t.pic.w && t.depth > -1e8) expect({ cell, onRiver: river.has(cell) }).toEqual({ cell, onRiver: false });
    }
    for (const p of places.filter((q: any) => q.kind === "village" || q.kind === "town"))
      for (const t of a) expect(Math.abs(Math.floor(t.cx) - p.x) <= 1 && Math.abs(Math.floor(t.cy) - p.y) <= 1).toBe(false);
  });
  test("different worlds are not drawn alike, and a wood draws more than one kind of tree", async () => {
    const { isoThings } = await import("../src/ui/map-iso-art");
    const one = world(), two = L.newWorld({ seed: "another-iso-art", lang: "en" }) as any;
    const pl = (s: any) => s.state.places.map((p: any) => ({ x: p.x, y: p.y, kind: p.kind }));
    const a = isoThings(one.grid, pl(one), 1), b = isoThings(two.grid, pl(two), 1);
    expect(JSON.stringify(a.map((t) => [t.pic.tag, t.pic.run]))).not.toBe(JSON.stringify(b.map((t) => [t.pic.tag, t.pic.run])));
    const trees = new Set(a.filter((t) => ["oak", "pine", "pine2", "spruce", "fir", "linden", "birch", "autumn"].includes(t.pic.tag)).map((t) => t.pic.tag));
    expect(trees.size).toBeGreaterThan(2);
    // the runs are mixed: the same tag shows pictures of more than one run
    const runs = new Set(a.filter((t) => t.pic.tag === "oak" || t.pic.tag === "spruce").map((t) => t.pic.run));
    expect(runs.size).toBeGreaterThan(1);
  });
});

describe("kinds of country by climate", () => {
  test("every climate of the rules has its country, and what is no climate is temperate", () => {
    const want: Record<string, string> = { snow: "snow", taiga: "snow", temperate: "temperate", steppe: "steppe", desert: "desert", jungle: "jungle", ash: "ash", lava: "ash" };
    for (const climate of L.CLIMATES as string[]) expect({ climate, id: countryOf({ climate, archetype: "wild" }).id }).toEqual({ climate, id: want[climate] });
    for (const climate of ["constructor", "", undefined, null, 3]) expect(countryOf({ climate })).toBe(TEMPERATE);
    expect(countryOf(null)).toBe(TEMPERATE);
  });
  test("badlands are the dry land of two archetypes, and no other climate's", () => {
    expect(countryOf({ climate: "steppe", archetype: "border" }).id).toBe("badlands");
    expect(countryOf({ climate: "desert", archetype: "mining" }).id).toBe("badlands");
    expect(countryOf({ climate: "steppe", archetype: "breadbasket" }).id).toBe("steppe");
    expect(countryOf({ climate: "snow", archetype: "mining" }).id).toBe("snow");
  });
  test("a big world shows every country", () => {
    const seen = new Set<string>();
    for (const seed of ["a", "b", "c", "d"]) for (const p of (L.makeWorld(seed, { provinces: 80 }, "en") as any).provinces) seen.add(countryOf(p).id);
    expect([...seen].sort()).toEqual(COUNTRIES.map((c) => c.id).sort());
  });
  test("the country is that of the province the party is in, not of the start", () => {
    const world = { start: "p1", provinces: [{ id: "p1", climate: "temperate" }, { id: "p2", climate: "snow" }] };
    expect(countryHere({ world, st: { province: { id: "p1" } } }).id).toBe("temperate");
    expect(countryHere({ world, st: { province: { id: "p2" } } }).id).toBe("snow");
    expect(countryHere({ world: null, st: { province: { id: "p1" } } })).toBe(TEMPERATE);
    expect(countryHere({ world: null, st: null })).toBe(TEMPERATE);
  });
  for (const country of COUNTRIES) {
    test(`${country.id}: the same slots as the temperate atlas, so no tag the board asks for is missing`, () => {
      const slots = (c: typeof country) => Object.entries(c.pools).flatMap(([pool, l]) => [...new Set(l.map((p) => `${pool}/${p.tag}`))]).sort();
      // the jungle's sheets gave no such groves; its woods do not ask for them (the next test)
      const gaps = country.id === "jungle" ? ["autumn", "darkspruce", "mossy", "oak", "orchard"].map((g) => `groves/${g}`) : [];
      expect(slots(country)).toEqual(slots(TEMPERATE).filter((s) => !gaps.includes(s)));
    });
    test(`${country.id}: ground of every kind, and woods whose trees and groves exist and whose shares make a whole`, () => {
      for (const [kind, tiles] of Object.entries(TEMPERATE.ground.tiles)) expect({ kind, n: country.ground.tiles[kind]?.length }).toEqual({ kind, n: tiles.length });
      expect(country.woods.reduce((n, w) => n + w.share, 0)).toBeCloseTo(1, 9);
      const has = (pool: string, tag: string) => country.pools[pool].some((p) => p.tag === tag);
      for (const w of country.woods) {
        for (const tag of w.trees) expect({ tag, ok: has("trees", tag) }).toEqual({ tag, ok: true });
        for (const tag of w.groves) expect({ tag, ok: has("groves", tag) }).toEqual({ tag, ok: true });
      }
    });
    test(`${country.id}: the flat map has a sprite of every kind that stands`, async () => {
      const { flatSprites } = await import("../src/ui/map-tiles");
      const table = flatSprites(country);
      for (const kind of ["trees", "hills", "peaks", "snowPeaks", "bushes", "reeds"]) expect({ kind, ok: table[kind].length > 0 }).toEqual({ kind, ok: true });
    });
  }
  test("the same province stands its things in the same cells in every country", async () => {
    const { isoThings } = await import("../src/ui/map-iso-art");
    const { grid: g, state } = L.newWorld({ seed: "iso-snow", lang: "en" }) as any;
    const places = state.places.map((p: any) => ({ x: p.x, y: p.y, kind: p.kind }));
    const spots = (c: typeof TEMPERATE) => isoThings(g, places, 1, c).map((t) => `${t.cx},${t.cy}`);
    for (const c of COUNTRIES) expect(spots(c)).toEqual(spots(TEMPERATE));
    const snow = countryOf({ climate: "snow" }), own = new Set(Object.values(snow.pools).flat());
    for (const t of isoThings(g, places, 1, snow)) expect(own.has(t.pic)).toBe(true);
  });
});
