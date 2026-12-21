// The figurine atlas and its json must agree (the encounter scene and the battle board cut figures by the json's rects).
import { expect, test } from "bun:test";
import fs from "node:fs";
import { ATLAS_SIZE, POOLS, fitFigure, usable } from "@/ui/art/figure-atlas";

/** Width and height of a WebP file from its header (VP8X: 24-bit sizes minus one). */
function webpSize(path: string): [number, number] {
  const d = fs.readFileSync(path).subarray(0, 40);
  expect(d.subarray(8, 12).toString()).toBe("WEBP");
  expect(d.subarray(12, 16).toString()).toBe("VP8X");
  return [1 + d.readUIntLE(24, 3), 1 + d.readUIntLE(27, 3)];
}

test("battle-figures.json was cut for the battle-figures.webp that sits beside it", () => {
  expect(webpSize("src/ui/art/battle-figures.webp")).toEqual(ATLAS_SIZE);
});

test("every figure rect lies inside the atlas and has a base to stand on", () => {
  for (const [pool, rects] of Object.entries(POOLS)) {
    rects.forEach((r, i) => {
      const [x, y, w, h, ax, ay, base] = r;
      const where = `${pool}[${i}]`;
      expect(r.length, where).toBe(7);
      expect(x >= 0 && y >= 0 && x + w <= ATLAS_SIZE[0] && y + h <= ATLAS_SIZE[1], where).toBe(true);
      expect(ax >= 0 && ax <= w && ay >= 0 && ay <= h && base > 0, where).toBe(true);
    });
  }
});

test("fitFigure trusts the json until the image size is known", () => {
  const r = POOLS["them-boss"][0];
  expect(fitFigure(r, null)).toEqual({ rect: r, total: ATLAS_SIZE });
});

test("fitFigure scales a rect to a scaled copy and drops one an older, shorter atlas lacks", () => {
  const [W, H] = ATLAS_SIZE;
  const r = [1200, 1000, 120, 180, 50, 150, 100];
  // a copy at half size
  expect(fitFigure(r, [W / 2, H / 2])).toEqual({ rect: [600, 500, 60, 90, 50, 150, 100], total: [W / 2, H / 2] });
  // an older atlas: same width, the rows below 2800 do not exist (it was 2800 tall before the casters)
  expect(fitFigure(r, [W, 2800])?.rect.slice(0, 4)).toEqual([1200, 1000, 120, 180]);
  expect(fitFigure([1600, 3400, 120, 180, 50, 150, 100], [W, 2800])).toBeNull();
  expect(usable([r, [1600, 3400, 120, 180, 50, 150, 100]], [W, 2800])).toEqual([r]);
});
