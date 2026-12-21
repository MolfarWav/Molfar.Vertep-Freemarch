// The isometric province map's own pictures: what stands, lies or floats on the board is picked from the atlas
// made of the sheets I1 to I7 (scripts/iso-atlas.py, the art notes), four runs of each, so the same kind of
// ground looks different from cell to cell. Everything follows a hash of the cell and the world's seed, so a world always
// looks the same; a picture is only ever picked by what the grid says is under it. The older flat sprites stay for the flat view.
import atlasJson from "@/ui/art/map-iso.json";
import pageUrl from "@/ui/art/map-iso-0.webp";
import { hashId } from "@/lib/icons";
import { hasherOf, type Extra, type TilePlace } from "@/ui/map-tiles";
import { HH, HW } from "@/ui/map-iso";

/** One picture of the atlas: its place on the page, and where the ground under it is (fractions of its size). */
export interface Pic { tag: string; run: number; page: number; x: number; y: number; w: number; h: number; fx: number; fy: number }
export const POOLS = atlasJson.sprites as unknown as Record<string, Pic[]>;
export const PAGE_COUNT = atlasJson.pages.length;
const CELL = HW * 2; // world pixels across one cell

/** What is drawn: a picture, the grid point its ground is at, how wide it is on the board (world pixels), and its depth. */
export interface IsoThing { pic: Pic; cx: number; cy: number; width: number; depth: number }

let page: Promise<HTMLImageElement | null> | null = null;
/** The atlas page; resolves to null when it cannot be loaded (the map then keeps the flat pictures). */
export function loadIsoPage(): Promise<HTMLImageElement | null> {
  page ??= new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = pageUrl; });
  return page;
}

const listed = new Map<string, Pic[]>();
/** The pictures of a pool, optionally only some tags. */
export function pics(pool: string, tags?: string[]): Pic[] {
  const key = `${pool}:${tags ? tags.join() : ""}`;
  let found = listed.get(key);
  if (!found) listed.set(key, (found = (POOLS[pool] || []).filter((p) => !tags || tags.includes(p.tag))));
  return found;
}
const choose = (list: Pic[], k: number): Pic | undefined => list[Math.min(list.length - 1, Math.floor(k * list.length))];

// Woods come in patches of one kind (broadleaf, pine, birch, autumn), the way they grow.
const WOODS = [
  { trees: ["oak", "linden", "birch", "oak", "linden"], groves: ["broadleaf", "oak", "mossy", "mixed"] },
  { trees: ["pine", "pine2", "spruce", "fir", "spruce"], groves: ["pine", "spruce", "darkspruce"] },
  { trees: ["birch", "birch", "linden", "sapling"], groves: ["birch", "young"] },
  { trees: ["autumn", "birch", "oak"], groves: ["autumn", "mixed"] },
];
const woodOf = (k: number) => (k < 0.4 ? 0 : k < 0.75 ? 1 : k < 0.9 ? 2 : 3);
const FIELDS = ["wheat", "wheat", "wheat", "plough", "plough", "crop", "crop", "hay", "orchard", "garden", "sheep", "cows", "paddock", "hops", "bees"];
const YARDS = ["cart", "wood", "graves", "market"];

/** Everything that stands, lies or floats on the board, farthest first. `clear` cells round a settlement are left bare, for its
 *  buildings. `size` is the longest side of a picture in cells (a field's is its diamond: one cell). */
export function isoThings(grid: any, places: TilePlace[], clear = 1): IsoThing[] {
  const w: number = grid.w, h: number = grid.h;
  const hash = hasherOf(grid);
  const at = (x: number, y: number): string => grid.rows[Math.max(0, Math.min(h - 1, y))][Math.max(0, Math.min(w - 1, x))];
  const taken = new Set(places.map((p) => p.y * w + p.x));
  const bare = new Set<number>();
  const fieldsAt = new Map<number, number>(); // cell -> distance to the nearest village or town, for the farm ring
  for (const p of places) {
    if (!["village", "town", "castle", "fortress"].includes(p.kind)) continue;
    const r = p.kind === "village" ? clear : clear + 1 - (p.kind === "fortress" ? 1 : 0);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) bare.add((p.y + dy) * w + p.x + dx);
    if (p.kind === "village" || p.kind === "town") {
      const far = r + 2;
      for (let dy = -far; dy <= far; dy++) for (let dx = -far; dx <= far; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (d <= r) continue;
        const i = (p.y + dy) * w + p.x + dx;
        fieldsAt.set(i, Math.min(fieldsAt.get(i) ?? 99, d - r));
      }
    }
  }
  const onRoad = new Set<number>();
  for (const road of grid.roads || []) for (const i of road) onRoad.add(i);
  const onRiver = new Set<number>();
  for (const river of grid.rivers || []) for (const [x, y] of river) onRiver.add(y * w + x);

  const list: IsoThing[] = [];
  const put = (pool: string, tags: string[] | undefined, k: number, cx: number, cy: number, size: number, depthShift = 0, flat = false) => {
    const pic = choose(pics(pool, tags), k);
    if (!pic) return;
    const width = flat ? CELL * 1.04 : size * CELL * (pic.w >= pic.h ? 1 : pic.w / pic.h);
    list.push({ pic, cx, cy, width, depth: cx + cy + depthShift });
  };

  // crossings: a bridge or a ford over the river, across the way the river runs
  for (const c of grid.crossings || []) {
    const river = (grid.rivers || []).find((r: number[][]) => r.some((q) => q[0] === c.x && q[1] === c.y));
    if (!river) continue;
    const i = river.findIndex((q: number[]) => q[0] === c.x && q[1] === c.y);
    const a = river[Math.max(0, i - 1)], b = river[Math.min(river.length - 1, i + 1)];
    const rx = b[0] - a[0], ry = b[1] - a[1], ex = -ry, ey = rx; // the way over: across the river
    const sx = (ex - ey) * HW, sy = (ex + ey) * HH; // that way on screen
    const side = Math.abs(sx) < 1e-6 ? (hash(c.x, c.y, 90) < 0.5 ? "A" : "B") : sx * sy < 0 ? "A" : "B";
    const ofKind = c.kind === "bridge" ? ["stone", "wood", "wood", "foot"].map((t) => `${t}-${side}`) : [side];
    const pool = c.kind === "bridge" ? "bridge" : "ford";
    const pic = choose(pics(pool, ofKind), hash(c.x, c.y, 91));
    if (pic) list.push({ pic, cx: c.x + 0.5, cy: c.y + 0.5, width: CELL * 1.25, depth: c.x + c.y + 1 - 0.4 });
    taken.add(c.y * w + c.x);
  }

  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, t = at(x, y), j = (k: number) => hash(x, y, k) - 0.5;
    const cx = x + 0.5, cy = y + 0.5;
    if (taken.has(i)) continue;
    // water is not blocked by roads or rivers drawn on it: the rivers are the cells' own
    if (t === "w") {
      const shore = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => x + dx >= 0 && y + dy >= 0 && x + dx < w && y + dy < h && at(x + dx, y + dy) !== "w");
      const k = hash(x, y, 80);
      const px = cx + j(81) * 0.5, py = cy + j(82) * 0.5;
      if (shore && k < 0.07) put("shore", undefined, hash(x, y, 83), px, py, 0.95);
      else if (k < 0.05) put("waterPlants", undefined, hash(x, y, 84), px, py, 0.95);
      else if (k < 0.075) put("waterRocks", undefined, hash(x, y, 85), px, py, 0.9);
      else if (k < 0.09) put("islets", undefined, hash(x, y, 86), px, py, 1.1);
      continue;
    }
    if (bare.has(i) || onRiver.has(i)) continue;
    if (onRoad.has(i)) {
      if (hash(x, y, 70) < 0.025) put("roadside", ["signpost", "milestone", "cross"], hash(x, y, 71), cx + (hash(x, y, 72) < 0.5 ? -0.32 : 0.32), cy + 0.12, 0.55);
      continue;
    }
    if (t === "f") {
      const fam = WOODS[woodOf(hash(x >> 2, y >> 2, 75))];
      const r = hash(x, y, 20);
      if (r < 0.03) put("groves", ["burned"], hash(x, y, 22), cx, cy, 1.55);
      else if (r < 0.4) put("groves", fam.groves, hash(x, y, 23), cx + j(24) * 0.3, cy + j(25) * 0.3, 1.65);
      else {
        const n = 1 + Math.floor(hash(x, y, 26) * 2);
        for (let k = 0; k < n; k++) put("trees", fam.trees, hash(x, y, 30 + k), cx + j(40 + k) * 0.9, cy + j(50 + k) * 0.9, 1.05 + hash(x, y, 60 + k) * 0.3);
        if (hash(x, y, 27) < 0.25) put("bushes", undefined, hash(x, y, 28), cx + j(29) * 0.8, cy + j(34) * 0.8, 0.5);
      }
    } else if (t === "h") {
      if (hash(x, y, 21) >= 0.55) continue;
      const dry = hash(x >> 2, y >> 2, 77) < 0.3, r = hash(x, y, 35);
      const tags = r < 0.04 ? ["stones"] : r < 0.08 ? ["terraced"] : dry ? ["heather", "scree", "heather"] : ["round", "double", "ridge", "oak", "round"];
      put("hills", tags, hash(x, y, 22), cx + j(23) * 0.3, cy + j(24) * 0.3, 1.7);
    } else if (t === "m") {
      const r = hash(x, y, 38);
      if (r >= 0.55) continue;
      if (r < 0.01) put("volcano", undefined, hash(x, y, 25), cx, cy, 2.5, 0);
      else put("peaks", hash(x, y, 36) < 0.1 ? ["falls"] : ["jagged", "twin", "pine", "jagged", "twin"], hash(x, y, 25), cx + j(26) * 0.3, cy + j(27) * 0.3, 2.05);
    } else if (t === "^") put("snowPeaks", undefined, hash(x, y, 28), cx, cy, 2.05);
    else if (t === "s") {
      const r = hash(x, y, 34);
      if (r < 0.12) put("trees", ["willow", "dead"], hash(x, y, 39), cx + j(36) * 0.5, cy + j(37) * 0.5, 1.1);
      else if (r < 0.32) put("reeds", undefined, hash(x, y, 35), cx + j(36) * 0.5, cy + j(37) * 0.5, 0.85);
      else if (r < 0.5) put("waterPlants", ["reeds", "cattails", "lilies"], hash(x, y, 33), cx + j(36) * 0.5, cy + j(37) * 0.5, 0.95);
    } else if (t === ".") {
      const ring = fieldsAt.get(i);
      if (ring && hash(x, y, 8) < (ring === 1 ? 0.55 : 0.4)) {
        if (ring === 1 && hash(x, y, 7) < 0.12) put("yard", YARDS, hash(x, y, 6), cx, cy, 1, -0.9, true);
        else put("field", FIELDS, hash(x, y, 5), cx, cy, 1, -0.9, true);
      } else if (hash(x, y, 29) < 0.07) put("bushes", undefined, hash(x, y, 31), cx + j(32) * 0.5, cy + j(33) * 0.5, 0.5);
      else if (hash(x, y, 9) < 0.012) put("hedge", undefined, hash(x, y, 10), cx, cy, 0.7);
      else if (hash(x, y, 12) < 0.01) put("logs", undefined, hash(x, y, 14), cx, cy, 0.6);
    }
  }
  list.sort((a, b) => a.depth - b.depth);
  return list;
}

/** Draws one picture with its ground point on (x, y) of a canvas whose pixels are `res` times the board's. */
export function drawPic(ctx: CanvasRenderingContext2D, img: HTMLImageElement, pic: Pic, x: number, y: number, width: number, res: number): void {
  const k = (width * res) / pic.w;
  ctx.drawImage(img, pic.x, pic.y, pic.w, pic.h, x * res - pic.fx * pic.w * k, y * res - pic.fy * pic.h * k, pic.w * k, pic.h * k);
}

/** Paints the whole board's pictures on the canvas of what stands up. `at` maps a point of the grid to a board pixel.
 *  Resolves to false when the atlas page cannot be loaded. */
export async function paintIso(cv: HTMLCanvasElement, grid: any, places: TilePlace[], at: (x: number, y: number) => number[], res: number, clear = 1): Promise<boolean> {
  const img = await loadIsoPage();
  if (!img) return false;
  const ctx = cv.getContext("2d")!;
  ctx.clearRect(0, 0, cv.width, cv.height);
  for (const t of isoThings(grid, places, clear)) {
    const [x, y] = at(t.cx, t.cy);
    drawPic(ctx, img, t.pic, x, y, t.width, res);
  }
  return true;
}

/** The kinds of place that have a picture here instead of an icon, and the pool each takes it from. */
export const PLACE_POOL: Record<string, string> = { ruins: "ruins", dungeon: "dungeon", camp: "camp" };

/** The ruins, dungeon mouths and camps of the places given, as extras for the canvas over the fog (a place that was found shows
 *  through it), and the ids of the places they stand for. The picture is picked from the place's id. */
export async function placeExtras(places: { id: string; x: number; y: number; kind: string }[], at: (x: number, y: number) => number[]): Promise<{ extras: Extra[]; drawn: Set<string> }> {
  const extras: Extra[] = [], drawn = new Set<string>();
  const img = await loadIsoPage();
  if (!img) return { extras, drawn };
  for (const p of places) {
    const pool = PLACE_POOL[p.kind];
    const pic = pool && choose(pics(pool), (hashId(p.id) % 1000) / 1000);
    if (!pic) continue;
    drawn.add(p.id);
    const cx = p.x + 0.5, cy = p.y + 0.5, width = CELL * 1.6;
    extras.push({ depth: cx + cy, draw: (ctx, res) => { const [x, y] = at(cx, cy); drawPic(ctx, img, pic, x, y, width, res); } });
  }
  return { extras, drawn };
}
