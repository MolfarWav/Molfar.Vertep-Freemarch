// The isometric dungeon: the atlas holds every picture the renderer asks for, and the projection is its own inverse.
import { describe, expect, test } from "bun:test";
import atlas from "../src/ui/art/dungeon-iso.json";
import { isoFrameOf, proj, unproj } from "../src/ui/dungeon/iso";

const A = atlas as unknown as Record<string, { name: string; run: number; x: number; y: number; w: number; h: number }[]>;
const names = (group: string) => new Set(A[group].map((p) => p.name));

describe("dungeon iso atlas", () => {
  test("every theme has wall strips, and a door of every name the renderer picks", () => {
    for (const theme of ["crypt", "cave", "sewer", "ruin", "cellar"]) expect(names("wall").has(theme)).toBe(true);
    for (const n of ["closed", "open", "locked", "arch", "iron", "iron_open", "boss", "boss_open", "secret_open"]) expect(names("door").has(n)).toBe(true);
  });
  test("traps come found and spent, boxes closed, and the way down and the spring have pictures", () => {
    for (const k of ["pit", "dart", "gas", "spikes", "boulder"]) for (const s of ["found", "spent"]) expect(names("trap").has(`${k}_${s}`)).toBe(true);
    for (const k of ["urn", "crate", "chest", "iron", "ornate", "remains", "hoard", "mimic", "barrel", "sack"]) expect(names("box").has(`${k}:closed`)).toBe(true);
    expect(names("stairs").has("down") && names("stairs").has("guarded")).toBe(true);
    expect(names("feature").has("spring") && names("feature").has("spring_dry")).toBe(true);
  });
  test("every picture lies inside the page and has a size", () => {
    for (const g of ["wall", "door", "box", "trap", "stairs", "feature", "decor", "furn"]) for (const p of A[g]) {
      expect(p.w).toBeGreaterThan(0);
      expect(p.h).toBeGreaterThan(0);
      expect(p.x + p.w).toBeLessThanOrEqual((atlas as any).w);
      expect(p.y + p.h).toBeLessThanOrEqual((atlas as any).h);
    }
  });
});

describe("dungeon iso projection", () => {
  const f = isoFrameOf(32, [10, 12], 800, 600);
  test("unproj undoes proj", () => {
    for (const [x, y] of [[0.5, 0.5], [10.5, 12.5], [30.2, 4.9]]) {
      const [gx, gy] = unproj(f, ...proj(f, x, y));
      expect(gx).toBeCloseTo(x, 9);
      expect(gy).toBeCloseTo(y, 9);
    }
  });
  test("the party's cell is kept near the middle of the screen", () => {
    const [sx, sy] = proj(f, 10.5, 12.5);
    expect(Math.abs(sx - 400)).toBeLessThan(2);
    expect(Math.abs(sy - 300)).toBeLessThan(f.wh + f.hh * 2);
  });
  test("one step east goes right and down, one step south goes left and down", () => {
    const [x0, y0] = proj(f, 5, 5), [x1, y1] = proj(f, 6, 5), [x2, y2] = proj(f, 5, 6);
    expect(x1 - x0).toBeCloseTo(f.hw, 9);
    expect(y1 - y0).toBeCloseTo(f.hh, 9);
    expect(x2 - x0).toBeCloseTo(-f.hw, 9);
    expect(y2 - y0).toBeCloseTo(f.hh, 9);
  });
});
