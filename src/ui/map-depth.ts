// Who stands behind what on the isometric board. The trees, hills and houses are painted once on big canvases,
// and the miniatures are small canvases over them, so a figure behind a tree would stand on top of it. Instead a miniature
// is rubbed partly away where a nearer picture covers it: it is seen to stand behind, and it is never lost in a wood.
import { HH, TOP } from "@/ui/map-iso";

/** Something painted on the board: its box in board pixels, its depth (grid x + y of its ground point), and how to paint it. */
export interface Front { depth: number; x0: number; y0: number; x1: number; y1: number; draw: (ctx: CanvasRenderingContext2D) => void }

const BUCKET = 80; // board pixels
/** Fronts kept by where they are, so a figure asks only for the few round it. */
export class Fronts {
  version = 0;
  private layers = new Map<string, Map<string, Front[]>>();
  /** Replaces one layer: the land's pictures, or the settlements'. */
  set(layer: string, list: Front[]): void {
    const by = new Map<string, Front[]>();
    for (const f of list)
      for (let bx = Math.floor(f.x0 / BUCKET); bx <= Math.floor(f.x1 / BUCKET); bx++)
        for (let by2 = Math.floor(f.y0 / BUCKET); by2 <= Math.floor(f.y1 / BUCKET); by2++) {
          const key = `${bx}:${by2}`, here = by.get(key);
          if (here) here.push(f);
          else by.set(key, [f]);
        }
    this.layers.set(layer, by);
    this.version++;
  }
  /** What is nearer than `depth` and touches the box. */
  over(depth: number, x0: number, y0: number, x1: number, y1: number): Front[] {
    const found = new Set<Front>();
    for (const by of this.layers.values())
      for (let bx = Math.floor(x0 / BUCKET); bx <= Math.floor(x1 / BUCKET); bx++)
        for (let by2 = Math.floor(y0 / BUCKET); by2 <= Math.floor(y1 / BUCKET); by2++)
          for (const f of by.get(`${bx}:${by2}`) || [])
            if (f.depth > depth && f.x0 < x1 && f.x1 > x0 && f.y0 < y1 && f.y1 > y0) found.add(f);
    return [...found];
  }
}
/** The board shown now. One map is on screen at a time. */
export const fronts = new Fronts();

/** The depth of a board pixel's row: grid x + y, as the pictures have it. */
export const depthAt = (py: number): number => (py - TOP) / HH;

/** The figures of the board: each stack says how to paint itself with what covers it. */
export interface Stack { el: HTMLElement; paint: (over: Front[], px: number, py: number, scale: number) => void; box: number[]; last: string; covered: boolean }
const stacks = new Set<Stack>();
export const addStack = (s: Stack): (() => void) => { stacks.add(s); return () => { stacks.delete(s); }; };

const NEAR = 0.2; // a picture this close in depth stands beside the figure, not before it
/** Once a frame: every stack that moved, or whose surroundings changed, is painted again. `mk` is the miniatures' scale. */
export function coverStacks(mk: number): void {
  for (const s of stacks) {
    if (s.el.style.display === "none") continue;
    const px = Number.parseFloat(s.el.style.left), py = Number.parseFloat(s.el.style.top);
    if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
    const scale = mk * (s.el.classList.contains("km-mover") ? 0.8 : 1);
    const key = `${Math.round(px * 2)}:${Math.round(py * 2)}:${scale.toFixed(3)}:${fronts.version}:${s.el.style.getPropertyValue("--face")}`;
    if (key === s.last) continue;
    s.last = key;
    const [l, t, r, b] = s.box;
    const over = fronts.over(depthAt(py) + NEAR, px + l * scale, py + t * scale, px + r * scale, py + b * scale);
    if (!over.length && !s.covered) continue; // it was whole and stays so
    s.covered = over.length > 0;
    s.paint(over, px, py, scale);
  }
}
