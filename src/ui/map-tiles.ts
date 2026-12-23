// The painted map from Codex's tile sheets (variant A chosen by : tiles only, no drawn
// relief or cast shadows). Ground textures are stamped through a soft round brush, one random rotated piece per cell,
// and each kind of ground is cut by a blurred mask of its cells; trees, hills and peaks stand on top, back to front.
// Everything follows a hash of the cell and the world's seed, so a world always looks the same. The atlases are built
// by scripts/tile-atlas.py; if they fail to load, the map keeps the plain colours of map-terrain.ts.
import spritesUrl from "@/ui/art/map-sprites.webp";
import atlas from "@/ui/art/map-atlas.json";
import { hashId } from "@/lib/icons";
import { TEMPERATE, lastImage, loadPage, type Country } from "@/ui/map-country";

const RES = 32; // canvas pixels per grid cell
type Rect = number[];

const loadGround = lastImage(), loadSprites = lastImage();

type SpriteTable = Record<string, Rect[]>;
const PLAIN = atlas.sprites as SpriteTable;
const tables = new Map<string, SpriteTable>();
/** The sprites the flat map stands on a country's ground: the flat atlas's own, or the isometric page's of the same kinds
 *  (its trees and mountains are seen from the side too). The trees keep the shares of the country's woods, roughly. */
export function flatSprites(country: Country): SpriteTable {
  if (!country.flatFromIso) return PLAIN;
  let table = tables.get(country.id);
  if (!table) {
    const rects = (pool: string, tags?: string[]) => (country.pools[pool] || []).filter((p) => !tags || tags.includes(p.tag)).map((p) => [p.x, p.y, p.w, p.h]);
    table = {
      trees: country.woods.flatMap((w) => Array.from({ length: Math.max(1, Math.round(w.share * 8)) }, () => rects("trees", w.trees)).flat()),
      hills: rects("hills", ["round", "double", "ridge", "oak"]),
      peaks: rects("peaks", ["jagged", "twin", "pine"]),
      snowPeaks: rects("snowPeaks"), bushes: rects("bushes"), reeds: rects("reeds"),
    };
    tables.set(country.id, table);
  }
  return table;
}

const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

export interface TilePlace { x: number; y: number; kind: string }
/** One thing that stands on the ground: a piece of the sprite atlas, the middle of its cell, its width in cells, and how far
 *  below the middle its foot is. The flat map and the isometric one both draw from the same list. */
export interface Standing { r: Rect; cx: number; cy: number; size: number; foot: number }

export const hasherOf = (grid: any) => {
  const seed = hashId(String(grid.seed ?? "")) % 100000;
  return (x: number, y: number, s: number) => {
    let n = (x * 374761393 + y * 668265263 + (s + seed) * 2246822519) >>> 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
};

/** The things that stand on the ground, not on rivers, roads or places (those are drawn above the terrain), farthest first.
 *  `clear`: how many cells around a village or town (or any other settlement) are left bare, for the buildings drawn there. */
export function standingThings(grid: any, places: TilePlace[], clear = 0, sprites: SpriteTable = PLAIN): Standing[] {
  const w: number = grid.w, h: number = grid.h;
  const hash = hasherOf(grid);
  const at = (x: number, y: number): string => grid.rows[Math.max(0, Math.min(h - 1, y))][Math.max(0, Math.min(w - 1, x))];
  const isPlace = new Set(places.map((p) => p.y * w + p.x));
  if (clear > 0) {
    for (const p of places) {
      if (!["village", "town", "castle", "fortress"].includes(p.kind)) continue;
      const r = p.kind === "village" ? clear : clear + 1 - (p.kind === "fortress" ? 1 : 0);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) isPlace.add((p.y + dy) * w + p.x + dx);
    }
  }
  const onRoad = new Set<number>();
  for (const road of grid.roads || []) for (const i of road) onRoad.add(i);
  const onRiver = new Set<number>();
  for (const river of grid.rivers || []) for (const [x, y] of river) onRiver.add(y * w + x);
  const list: Standing[] = [];
  const add = (kind: string, k: number, cx: number, cy: number, size: number, foot = 0.35) => {
    const all = sprites[kind];
    if (all?.length) list.push({ r: all[Math.floor(k * all.length)], cx, cy, size, foot });
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, t = at(x, y), j = (k: number) => hash(x, y, k) - 0.5;
    if (isPlace.has(i) || onRiver.has(i) || onRoad.has(i)) continue;
    if (t === "f") {
      const n = 2 + Math.floor(hash(x, y, 20) * 2);
      for (let k = 0; k < n; k++) add("trees", hash(x, y, 30 + k), x + 0.5 + j(40 + k) * 0.9, y + 0.5 + j(50 + k) * 0.9, 0.75 + hash(x, y, 60 + k) * 0.35);
    } else if (t === "h" && hash(x, y, 21) < 0.55) add("hills", hash(x, y, 22), x + 0.5 + j(23) * 0.3, y + 0.5 + j(24) * 0.3, 1.15);
    else if (t === "m" && hash(x, y, 38) < 0.5) add("peaks", hash(x, y, 25), x + 0.5 + j(26) * 0.3, y + 0.5 + j(27) * 0.3, 1.75, 0.3);
    else if (t === "^") add("snowPeaks", hash(x, y, 28), x + 0.5, y + 0.5, 1.5, 0.3);
    else if (t === "." && hash(x, y, 29) < 0.05) add("bushes", hash(x, y, 31), x + 0.5 + j(32) * 0.5, y + 0.5 + j(33) * 0.5, 0.45);
    else if (t === "s" && hash(x, y, 34) < 0.35) add("reeds", hash(x, y, 35), x + 0.5 + j(36) * 0.5, y + 0.5 + j(37) * 0.5, 0.55);
  }
  list.sort((a, b) => a.cy - b.cy);
  return list;
}

/** Something else that stands on the isometric board and takes its turn by depth (x + y of its foot): the buildings of a
 *  settlement. `draw` paints it on a canvas whose pixels are `res` times the board's. */
/** `box` is set for what a figure can stand behind: its ground point on the grid and its width in world pixels. */
export interface Extra { depth: number; box?: [number, number, number]; draw: (ctx: CanvasRenderingContext2D, res: number) => void }

/** Puts the extras on a canvas of the isometric board, the nearer over the farther. The settlements have a canvas of their
 *  own, over the fog, because a place that was found shows through it. */
export function paintExtras(cv: HTMLCanvasElement, extras: Extra[], res: number): void {
  const ctx = cv.getContext("2d")!;
  ctx.clearRect(0, 0, cv.width, cv.height);
  for (const e of [...extras].sort((a, b) => a.depth - b.depth)) e.draw(ctx, res);
}

/** The standing things upright on a canvas of the isometric map: `at` maps a place on the grid to a pixel of that canvas,
 *  `res` is canvas pixels per world pixel, `width` the world pixels one cell takes across. Nearer things (greater x + y)
 *  are drawn over farther ones. `clear` cells round a settlement are left bare of trees, for its buildings.
 *  Resolves to false when the art is missing. */
export async function paintStanding(cv: HTMLCanvasElement, grid: any, places: TilePlace[], at: (x: number, y: number) => number[], res: number, width: number, clear = 1): Promise<boolean> {
  const img = await loadSprites(spritesUrl);
  if (!img) return false;
  const ctx = cv.getContext("2d")!;
  ctx.clearRect(0, 0, cv.width, cv.height);
  const things: { depth: number; draw: () => void }[] = [];
  for (const s of standingThings(grid, places, clear)) {
    things.push({ depth: s.cx + s.cy, draw: () => {
      const [sx0, sy0, sw, sh] = s.r, dw = s.size * width * res, k = dw / sw;
      const [fx, fy] = at(s.cx, s.cy);
      ctx.drawImage(img, sx0, sy0, sw, sh, fx * res - dw / 2, (fy + s.foot * width * 0.25) * res - sh * k, dw, sh * k);
    } });
  }
  things.sort((a, b) => a.depth - b.depth);
  for (const t of things) t.draw();
  return true;
}

/** Draws the tiled map into a new canvas; resolves to null when the art is missing. `upright: false` leaves out the things
 *  that stand on the ground (the isometric map draws those itself, standing up). */
export async function paintTiles(grid: any, places: TilePlace[], upright = true, country: Country = TEMPERATE): Promise<HTMLCanvasElement | null> {
  const [groundImg, spriteImg] = await Promise.all([loadGround(country.ground.url), !upright ? null : country.flatFromIso ? loadPage(country.page.url) : loadSprites(spritesUrl)]);
  if (!groundImg || (upright && !spriteImg)) return null;
  const w: number = grid.w, h: number = grid.h;
  const hash = hasherOf(grid);
  const at = (x: number, y: number): string => grid.rows[Math.max(0, Math.min(h - 1, y))][Math.max(0, Math.min(w - 1, x))];
  const patch = (x: number, y: number, n: number, s: number) => Math.floor(hash(Math.floor(x / 4), Math.floor(y / 4), s) * n);

  const out = canvas(w * RES, h * RES);
  const ctx = out.getContext("2d")!;
  const layer = canvas(w * RES, h * RES), lx = layer.getContext("2d")!;
  const small = canvas(w, h), sx = small.getContext("2d")!;
  const G = country.ground.size;

  // one kind of ground: stamps on the cells where pick >= 0, cut by a soft mask of those cells
  const stamp = (tiles: Rect[], pick: (x: number, y: number) => number, blur: number, cellsPerTile = 3, size = 2.3) => {
    const S = Math.round(RES * size), brush = canvas(S, S), bx = brush.getContext("2d")!;
    const fade = bx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    fade.addColorStop(0, "#000"); fade.addColorStop(0.6, "#000"); fade.addColorStop(1, "rgba(0,0,0,0)");
    lx.globalCompositeOperation = "source-over";
    lx.filter = "none";
    lx.clearRect(0, 0, layer.width, layer.height);
    const img = sx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = pick(x, y);
      if (v < 0) continue;
      img.data[(y * w + x) * 4 + 3] = 255;
      const [tx, ty] = tiles[v % tiles.length], chunk = (G / cellsPerTile) * size;
      const ox = tx + hash(x + 500, y, 11) * (G - chunk), oy = ty + hash(x + 500, y, 12) * (G - chunk);
      bx.globalCompositeOperation = "source-over";
      bx.clearRect(0, 0, S, S);
      bx.save();
      bx.translate(S / 2, S / 2);
      bx.rotate(Math.floor(hash(x, y, 13) * 4) * Math.PI / 2);
      bx.drawImage(groundImg, ox, oy, chunk, chunk, -S / 2, -S / 2, S, S);
      bx.restore();
      bx.globalCompositeOperation = "destination-in";
      bx.fillStyle = fade;
      bx.fillRect(0, 0, S, S);
      lx.drawImage(brush, (x + 0.5) * RES - S / 2, (y + 0.5) * RES - S / 2);
    }
    sx.putImageData(img, 0, 0);
    lx.globalCompositeOperation = "destination-in";
    lx.imageSmoothingEnabled = true;
    if (blur) lx.filter = `blur(${blur}px)`;
    lx.drawImage(small, 0, 0, layer.width, layer.height);
    lx.filter = "none";
    ctx.drawImage(layer, 0, 0);
  };

  const ground = country.ground.tiles;
  const farmland = places.filter((p) => p.kind === "village" || p.kind === "town");
  const isPlace = new Set(places.map((p) => p.y * w + p.x));
  const nearFarm = (x: number, y: number) => farmland.some((p) => Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= 2);
  stamp(ground.grass, (x, y) => patch(x, y, 4, 7), 0, 4);
  stamp(ground.farm, (x, y) => (at(x, y) === "." && nearFarm(x, y) && !isPlace.has(y * w + x) ? Math.floor(hash(x >> 1, y >> 1, 9) * 4) : -1), RES * 0.25, 3, 1.6);
  stamp(ground.meadow, (x, y) => (at(x, y) === "h" ? patch(x, y, 4, 8) : -1), RES * 0.5);
  stamp(ground.forest, (x, y) => (at(x, y) === "f" ? patch(x, y, 4, 9) : -1), RES * 0.45);
  stamp(ground.marsh, (x, y) => (at(x, y) === "s" ? patch(x, y, 4, 10) : -1), RES * 0.45);
  stamp(ground.rock, (x, y) => (at(x, y) === "m" || at(x, y) === "^" ? patch(x, y, 4, 11) : -1), RES * 0.45);
  stamp(ground.snow, (x, y) => (at(x, y) === "^" ? 0 : -1), RES * 0.4);
  stamp(ground.water, (x, y) => (at(x, y) === "w" ? 0 : -1), RES * 0.3);

  // roads: a soft stroke filled with the road texture
  lx.globalCompositeOperation = "source-over";
  lx.clearRect(0, 0, layer.width, layer.height);
  lx.lineCap = lx.lineJoin = "round";
  lx.lineWidth = RES * 0.3;
  lx.strokeStyle = "#000";
  lx.filter = "blur(1px)";
  const onRoad = new Set<number>();
  for (const road of grid.roads || []) {
    lx.beginPath();
    road.forEach((i: number, n: number) => {
      onRoad.add(i);
      const px = ((i % w) + 0.5) * RES, py = (Math.floor(i / w) + 0.5) * RES;
      if (n) lx.lineTo(px, py); else lx.moveTo(px, py);
    });
    lx.stroke();
  }
  lx.filter = "none";
  const [rx, ry] = ground.road[0], tex = canvas(G, G);
  tex.getContext("2d")!.drawImage(groundImg, rx, ry, G, G, 0, 0, G, G);
  lx.globalCompositeOperation = "source-in";
  lx.fillStyle = lx.createPattern(tex, "repeat")!;
  lx.fillRect(0, 0, layer.width, layer.height);
  if (country.roadTint) {
    lx.globalCompositeOperation = "source-atop";
    lx.fillStyle = country.roadTint;
    lx.fillRect(0, 0, layer.width, layer.height);
  }
  ctx.drawImage(layer, 0, 0);

  if (upright && spriteImg) {
    for (const s of standingThings(grid, places, 0, flatSprites(country))) {
      const [sx0, sy0, sw, sh] = s.r, k = (s.size * RES) / Math.max(sw, sh);
      const dw = sw * k, dh = sh * k;
      ctx.drawImage(spriteImg, sx0, sy0, sw, sh, s.cx * RES - dw / 2, (s.cy + s.foot) * RES - dh, dw, dh);
    }
  }
  return out;
}
