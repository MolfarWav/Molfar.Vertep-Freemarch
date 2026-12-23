// The side of the isometric board: the province lies on a slab of ground, as the town does. The two sides the
// viewer sees are cut from the strips of sheet I4 (scripts/iso-atlas.py): a forest's edge shows roots, a mountain's bare rock,
// a marsh's peat, each country with its own. Only the rim the party has seen has a side: the board ends in the colour of the
// screen where the land is unknown, so the slab never tells where the land stops before the party has been there.
import { HH, HW, TOP } from "@/ui/map-iso";
import { lastImage, type Country } from "@/ui/map-country";

export const DEEP = 32; // the slab's height in world pixels, its grass included
const LIP = 5; // how far the strip's ragged top reaches over the ground
const TAG: Record<string, string> = { ".": "earth", h: "earth2", m: "rock", "^": "snow", w: "sand", s: "peat", f: "forest" };

export interface RimCell { x: number; y: number; tag: string; seen: boolean }
/** The two sides, each as its cells from left to right on the screen. A strip is the one most of the five cells round it ask
 *  for, so a lone tree at the rim does not break the side into scraps. */
export function rimOf(grid: { w: number; h: number; rows: string[] | string[][] }, seen: string[]): { left: RimCell[]; right: RimCell[] } {
  const side = (cells: [number, number][]): RimCell[] => cells.map(([x, y], i) => {
    const votes: Record<string, number> = {};
    for (let k = -2; k <= 2; k++) {
      const c = cells[i + k];
      if (!c) continue;
      const tag = TAG[grid.rows[c[1]][c[0]]] || "earth";
      votes[tag] = (votes[tag] || 0) + (k === 0 ? 1.5 : 1);
    }
    const tag = Object.keys(votes).reduce((a, b) => (votes[b] > votes[a] ? b : a));
    // the fog's puffs reach into a cell from its neighbours, so a lone seen cell shows no ground and gets no side
    const known = [cells[i - 1], cells[i], cells[i + 1]].every((c) => !c || seen[c[1]]?.[c[0]] === "1");
    return { x, y, tag, seen: known };
  });
  return {
    left: side(Array.from({ length: grid.w }, (_, x) => [x, grid.h - 1])),
    right: side(Array.from({ length: grid.h }, (_, k) => [grid.w - 1, grid.h - 1 - k])),
  };
}
/** What the drawing depends on, so it is not repeated for every cell the party uncovers inland. */
export const rimKey = (rim: { left: RimCell[]; right: RimCell[] }): string => [...rim.left, ...rim.right].map((c) => (c.seen ? "1" : "0")).join("");

const loadEdge = lastImage();
const canvas = (w: number, h: number) => {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return cv;
};
/** Keeps of `ctx`'s picture only what stands over the cells that `keep`, fading over the half cell to a neighbour. */
function keepCells(ctx: CanvasRenderingContext2D, cells: RimCell[], cell: number, h: number, keep: (c: RimCell) => boolean): void {
  const w = cells.length * cell, g = ctx.createLinearGradient(0, 0, w, 0);
  cells.forEach((c, i) => {
    const colour = keep(c) ? "#000" : "rgba(0,0,0,0)";
    g.addColorStop((i + 0.25) / cells.length, colour);
    g.addColorStop((i + 0.75) / cells.length, colour);
  });
  ctx.globalCompositeOperation = "destination-in";
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "source-over";
}

/** Draws both sides on a canvas that lies over the board's lower part, its top at `edgeTop`. */
export const edgeTop = (grid: { w: number; h: number }): number => Math.min(grid.w, grid.h) * HH + TOP - LIP - 2;
export async function paintEdge(cv: HTMLCanvasElement, grid: any, seen: string[], country: Country, res: number, live: () => boolean = () => true): Promise<void> {
  const { left, right } = rimOf(grid, seen);
  const top = edgeTop(grid), width = (grid.w + grid.h) * HW, bottom = (grid.w + grid.h) * HH + TOP + DEEP;
  const img = [...left, ...right].some((c) => c.seen) ? await loadEdge(country.edge.url) : null;
  if (!live()) return;
  cv.width = Math.round(width * res);
  cv.height = Math.round((bottom - top) * res);
  if (!img) return;
  const ctx = cv.getContext("2d")!;
  const cell = HW * res, h = Math.round(DEEP * res);
  const paint = (cells: RimCell[], x0: number, y0: number, slope: number, shade: number) => {
    const w = Math.round(cells.length * cell), face = canvas(w, h), fc = face.getContext("2d")!;
    // the commonest strip lies under the whole side, so no seam is see-through
    const count = (tag: string) => cells.filter((c) => c.tag === tag).length;
    const tags = [...new Set(cells.map((c) => c.tag))].sort((a, b) => count(b) - count(a));
    tags.forEach((tag, n) => {
      const runs = country.edge.strips.filter((s) => s.tag === tag);
      const strip = runs[(shade > 0 ? 1 : 0) % Math.max(1, runs.length)] || country.edge.strips[0];
      const layer = canvas(w, h), lc = layer.getContext("2d")!, long = strip.w * (h / strip.h);
      for (let x = 0; x < w; x += long) lc.drawImage(img, strip.x, strip.y, strip.w, strip.h, x, 0, long, h);
      if (n) keepCells(lc, cells, cell, h, (c) => c.tag === tag);
      fc.drawImage(layer, 0, 0);
    });
    // the light comes from the upper left, so the right side is in shade
    fc.globalCompositeOperation = "source-atop";
    fc.fillStyle = `rgba(16,20,34,${shade})`;
    fc.fillRect(0, 0, w, h);
    keepCells(fc, cells, cell, h, (c) => c.seen);
    ctx.setTransform(1, slope, 0, 1, x0 * res, (y0 - top - LIP) * res);
    ctx.drawImage(face, 0, 0);
  };
  paint(right, grid.w * HW, (grid.w + grid.h) * HH + TOP, -HH / HW, 0.34);
  paint(left, 0, grid.h * HH + TOP, HH / HW, 0.06);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
