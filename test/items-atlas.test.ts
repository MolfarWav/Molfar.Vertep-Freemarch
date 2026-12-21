// The item atlas: two files of one layout (128 px and 96 px cells), the file chosen by the screen, and pools of up to eight.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import atlas from "../src/ui/art/items.json";
import * as L from "../src/shared/land.js";
import { itemCell, itemsAtlasUrl } from "../src/ui/hero/art";

// The size of a WebP file (VP8X, VP8 and VP8L headers); enough to check the layout without an image library.
function webpSize(path: string): [number, number] {
  const b = readFileSync(path);
  const kind = b.toString("ascii", 12, 16);
  if (kind === "VP8X") return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  if (kind === "VP8L") {
    const v = b.readUInt32LE(21);
    return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1];
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

test("both atlas files hold the layout items.json describes", () => {
  const [w, h] = webpSize("src/ui/art/items.webp");
  expect([w, h]).toEqual([atlas.cols * atlas.cell, atlas.rows * atlas.cell]);
  const [sw, sh] = webpSize("src/ui/art/items-96.webp");
  expect([sw, sh]).toEqual([atlas.cols * 96, atlas.rows * 96]);
});

test("a phone gets the small atlas, a desktop the full one", () => {
  expect(itemsAtlasUrl(390)).not.toBe(itemsAtlasUrl(1280));
  expect(itemsAtlasUrl(600)).toBe(itemsAtlasUrl(390));
  expect(itemsAtlasUrl(601)).toBe(itemsAtlasUrl(1280));
  expect(itemsAtlasUrl(390)).toContain("96");
});

test("every picture is in a pool, and a bucket holds eight at most for the gear bases", () => {
  const pools = atlas.pools as Record<string, number[]>;
  const sizes = Object.entries(pools).filter(([k]) => /^(sword|axe|crossbow|bow|knife):/.test(k)).map(([, v]) => v.length);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(7);
  expect(Math.max(...sizes)).toBeLessThanOrEqual(8);
  const inPool = new Set(Object.values(pools).flat());
  expect(inPool.size).toBe(Object.keys(atlas.ids).length);
});

// A variant name may be tied to pictures (the art notes -> `variants` in items.json), so a "Duellist's
// dagger" is drawn as a dagger that looks like one. The table covers the poor and masterwork gear: where the pictures differ most.
const variants = (atlas as { variants: Record<string, number[]> }).variants;
const pools = atlas.pools as Record<string, number[]>;
const VARIANTS = L.VARIANTS as Record<string, { base: string; qs: number[] }>;

test("every tied picture is of the variant's base and of a quality the name fits", () => {
  expect(Object.keys(variants).length).toBeGreaterThan(100);
  for (const [id, cells] of Object.entries(variants)) {
    const v = VARIANTS[id];
    expect(v, id).toBeTruthy();
    for (const c of cells) {
      const homes = Object.entries(pools).filter(([k, pool]) => k.startsWith(`${v.base}:`) && pool.includes(c)).map(([k]) => Number(k.split(":")[1]));
      expect(homes.some((q) => v.qs.includes(q)), `${id} cell ${c}`).toBe(true);
    }
  }
});

test("where pictures are tied, every picture of the bucket has a name and every name has a picture", () => {
  const tiedBuckets = new Set<string>();
  for (const [id, cells] of Object.entries(variants)) {
    const v = VARIANTS[id];
    for (const q of v.qs) if (cells.some((c) => pools[`${v.base}:${q}`]?.includes(c))) tiedBuckets.add(`${v.base}:${q}`);
  }
  expect(tiedBuckets.size).toBeGreaterThanOrEqual(40);
  for (const key of tiedBuckets) {
    const [base, q] = [key.split(":")[0], Number(key.split(":")[1])];
    const names = Object.entries(VARIANTS).filter(([, v]) => v.base === base && v.qs.includes(q));
    const claimed = new Set<number>();
    for (const [id] of names) {
      const own = (variants[id] ?? []).filter((c) => pools[key].includes(c));
      expect(own.length, `${id} at quality ${q}`).toBeGreaterThan(0);
      own.forEach((c) => claimed.add(c));
    }
    expect(pools[key].filter((c) => !claimed.has(c)), `${key}: pictures no name claims`).toEqual([]);
  }
});

test("an item with a tied variant is drawn with one of its pictures, always the same one", () => {
  const cells = variants["knife:duellist-s-dagger"];
  const seen = new Set<number>();
  for (let n = 0; n < 40; n++) {
    const item = { id: `k${n}`, base: "knife", q: 3, look: "knife:duellist-s-dagger" };
    const c = itemCell(item);
    expect(cells).toContain(c);
    expect(itemCell(item)).toBe(c);
    seen.add(c as number);
  }
  expect(seen.size).toBeGreaterThan(1);
  // a variant with no pictures for the quality, or no look at all: any picture of the bucket, as before
  expect(pools["knife:1"]).toContain(itemCell({ id: "k1", base: "knife", q: 1, look: "knife:duellist-s-dagger" }) as number);
  expect(pools["knife:1"]).toContain(itemCell({ id: "k1", base: "knife", q: 1 }) as number);
});
