// The atlas of lair pictures (scripts/lair-atlas.py) has a picture for every family of foe a lair can hold.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import atlas from "../src/ui/art/lairs.json";

describe("lair pictures", () => {
  const pools = atlas.sprites as unknown as Record<string, { tag: string; x: number; y: number; w: number; h: number }[]>;
  test("every family, and the robbers, has an isometric picture and an icon", () => {
    for (const pool of ["lair", "lairIcon"]) for (const tag of ["robbers", ...L.FAMILIES]) expect(pools[pool].some((p) => p.tag === tag)).toBe(true);
  });
  test("every picture lies inside its page", () => {
    const page = atlas.pages[0];
    for (const p of [...pools.lair, ...pools.lairIcon]) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x + p.w).toBeLessThanOrEqual(page.w); expect(p.y + p.h).toBeLessThanOrEqual(page.h); }
  });
});
