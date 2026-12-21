// The dungeon atlas (scripts/dungeon-atlas.py): the json must name everything the plugin can put on a board,
// and every cell it points at must lie inside the picture.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import atlas from "../src/ui/art/dungeon-tiles.json";
import * as D from "../src/shared/dungeon.js";

const inside = (p: number[]) => p[0] >= 0 && p[1] >= 0 && (p[0] + 1) * atlas.cell <= atlas.size[0] && (p[1] + 1) * atlas.cell <= atlas.size[1];
const all = (v: any): number[][] => (Array.isArray(v) && typeof v[0] === "number" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(all) : []);

describe("dungeon atlas", () => {
  test("every theme has four floors and four wall tops", () => {
    for (const t of D.THEMES) {
      expect((atlas.floor as any)[t]).toHaveLength(4);
      expect((atlas.wall as any)[t]).toHaveLength(4);
    }
  });
  test("a picture for every trap kind and every box kind the plugin makes", () => {
    for (const k of D.TRAP_KINDS) expect((atlas.trap as any)[k]).toBeDefined();
    const plans = [0, 1, 2, 3, 4].map((i) => D.dungeonPlan({ seed: `atlas${i}`, place: { id: "p1" }, rank: ["F", "E", "D", "C", "B"][i] }));
    const kinds = new Set(plans.flatMap((p: any) => p.boxes.map((b: any) => b.kind)));
    for (const k of kinds) expect((atlas.box as any)[k]).toBeDefined();
    const doors = new Set(plans.flatMap((p: any) => p.doors.map((d: any) => d.kind)));
    for (const k of doors) expect(["wood", "iron", "arch", "locked", "secret", "boss"]).toContain(k as string);
  });
  test("the cells the screen asks for exist", () => {
    for (const n of ["closed", "open", "iron", "iron_open", "locked", "arch", "secret", "secret_open", "boss", "boss_open"]) expect((atlas.door as any)[n]).toBeDefined();
    expect(atlas.feature.spring).toBeDefined();
    expect(atlas.stairs).toBeDefined();
  });
  test("every cell lies inside the picture", () => {
    const cells = all(atlas);
    expect(cells.length).toBeGreaterThan(60);
    // the json also holds numbers that are not cells (cell, cols, size): filter to pairs that came from the tables
    const tables = [atlas.floor, atlas.wall, atlas.door, atlas.box, atlas.trap, atlas.feature, atlas.decor, atlas.stairs].flatMap(all);
    for (const p of tables) expect(inside(p)).toBe(true);
  });
  test("the picture is the size the json says", () => {
    const b = readFileSync(new URL("../src/ui/art/dungeon-tiles.webp", import.meta.url));
    expect(b.toString("ascii", 0, 4)).toBe("RIFF");
    expect(b.toString("ascii", 8, 12)).toBe("WEBP");
    if (b.toString("ascii", 12, 16) === "VP8X") {
      const w = 1 + b.readUIntLE(24, 3);
      const h = 1 + b.readUIntLE(27, 3);
      expect([w, h]).toEqual(atlas.size);
    }
  });
});
