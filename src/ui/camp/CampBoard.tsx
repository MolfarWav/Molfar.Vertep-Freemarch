// The camp as a diorama of its own, in the town's look: a 2:1 isometric slab laid with the ground of the land the party
// stands on, the painted pieces of the camp (`src/ui/art/camp/`, cut by `scripts/camp-art.py` from the sheets of
// the art notes) and the town's trees and rocks. The small code-drawn models stay as what shows until the pictures
// have loaded, or if they cannot be. Three places are kept free for what comes later and show their piece faintly. This draws
// only; the buttons on top of it are CampScene's. Nothing here changes the game.
import { useEffect, useRef, useState } from "react";
import { PARTY, depthSort, disc, line, miniature, poly, sprite, standee } from "@/ui/town/paint.js";
import { HH, HW, P } from "@/ui/town/iso.js";
import { bareArt, loadArt, type Art } from "@/ui/town/packs";
import type { Look as Mini } from "@/ui/town/party";
import groundJson from "@/ui/art/camp/ground.json";
import groundUrl from "@/ui/art/camp/ground.webp";
import piecesJson from "@/ui/art/camp/pieces.json";
import piecesUrl from "@/ui/art/camp/pieces.webp";

interface Assets { pieces: HTMLImageElement | null; ground: HTMLImageElement | null }
const pics = new Map<string, Promise<HTMLImageElement | null>>();
function picture(url: string): Promise<HTMLImageElement | null> {
  let p = pics.get(url);
  if (!p) {
    p = new Promise((done) => {
      const img = new Image();
      img.onload = () => done(img);
      img.onerror = () => { pics.delete(url); done(null); }; // a failed load is tried again next time
      img.src = url;
    });
    pics.set(url, p);
  }
  return p;
}
const loadAssets = async (): Promise<Assets> => {
  const [pieces, ground] = await Promise.all([picture(piecesUrl), picture(groundUrl)]);
  return { pieces, ground };
};
/** The ground texture a land character stands on (`L.TERRAIN` keys); anything else is meadow. */
const GROUND_OF: Record<string, string> = { ".": "grass", f: "forest", h: "hill", s: "swamp", m: "mountain", "^": "snow" };
const FLAT: Record<string, string> = { grass: "#6f8f3c", forest: "#5a3a22", earth: "#8a6a44", hill: "#9b8a68", swamp: "#3f4a2e", mountain: "#7d7f80", sand: "#d8c490", ash: "#2c2a28", snow: "#e8eef2" };
const textures = new Map<string, HTMLCanvasElement>();
function groundFill(g: CanvasRenderingContext2D, assets: Assets, name: string, span: number): CanvasPattern {
  let c = textures.get(name);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = 256;
    const cg = c.getContext("2d")!;
    const at = (groundJson.tiles as Record<string, number[]>)[name];
    if (assets.ground && at) { cg.drawImage(assets.ground, at[0], at[1], 256, 256, 0, 0, 256, 256); textures.set(name, c); }
    else { cg.fillStyle = FLAT[name] || "#6f8f3c"; cg.fillRect(0, 0, 256, 256); }
  }
  const p = g.createPattern(c, "repeat")!;
  p.setTransform(new DOMMatrix().scale(span / 256));
  return p;
}

/** The slab is 13 by 8 cells (it was 9 by 7: the owner wanted more ground, not a bigger picture of the same
 *  ground). The places keep their old order round the fire, set further apart. */
export const PLAN = { w: 13, h: 8 };
/** Where each place stands (a cell of the plan). The first five are in the game (the hunt is a marker at the edge of the wood,
 *  no piece); the rest are kept free. */
export const CELLS: Record<string, [number, number]> = {
  fire: [6, 4], tent: [2, 1], pot: [9, 5], watch: [11, 2], hunt: [11, 0],
  alchemy: [1, 6], bench: [11, 6], whetstone: [6, 6],
};
/** How high above the ground a place's button sits, in world pixels. */
export const LIFT: Record<string, number> = { fire: 10, tent: 16, pot: 14, watch: 30, hunt: 6, alchemy: 4, bench: 4, whetstone: 4 };
/** Cells round the fire where the companions sit (the old ring, a fifth wider). */
export const SEATS: [number, number][] = [[3.4, 4.5], [7.5, 3.0], [4.4, 1.7], [5.0, 5.9]];
/** Whether the log seat at the same index lies along the grid's x axis (else along y), so it faces the fire. */
const SEAT_ALONG_X = [false, false, true, true];
/** Where the member who has seat `i` stands: by the log, a step towards the fire (cell-origin coordinates, like `CELLS`). */
export function crewAt(i: number): [number, number] {
  const [sx, sy] = SEATS[i];
  const dx = CELLS.fire[0] - sx, dy = CELLS.fire[1] - sy, len = Math.hypot(dx, dy) || 1;
  return [sx + (dx / len) * 0.75, sy + (dy / len) * 0.75];
}
const PAD = 10;
/** The picture is cut close round what is drawn (measured  on the canvas: the tops of the trees on the back row are
 *  41 world pixels above the slab's far corner, the shadow reaches 10 to the right and 34 below the near corner). */
export const VIEW = { x: -PLAN.h * HW - 5, y: -47, w: (PLAN.w + PLAN.h) * HW + PAD + 5, h: (PLAN.w + PLAN.h) * HH + 87 };
/** A cell's centre, as a share of the picture's width and height, `z` world pixels above the ground. */
export function pct(cell: [number, number], z = 0): { left: string; top: string } {
  const [x, y] = P(cell[0] + 0.5, cell[1] + 0.5, z);
  return { left: `${(((x - VIEW.x) / VIEW.w) * 100).toFixed(2)}%`, top: `${(((y - VIEW.y) / VIEW.h) * 100).toFixed(2)}%` };
}
const RES = 2;
const EDGE = "#2a1d12";

type G = CanvasRenderingContext2D;

function slab(g: G, assets: Assets, terrain: string) {
  const { w, h } = PLAN;
  const A = P(0, 0), B = P(w, 0), C = P(w, h), D = P(0, h);
  poly(g, [A, B, C, D].map(([x, y]): [number, number] => [x + 10, y + 34]), "rgba(0,0,0,.4)");
  poly(g, [D, C, [C[0], C[1] + 22], [D[0], D[1] + 22]], "#5e3d20", EDGE, 1.5);
  poly(g, [C, B, [B[0], B[1] + 22], [C[0], C[1] + 22]], "#4d2f18", EDGE, 1.5);
  g.save();
  g.transform(HW, HH, -HW, HH, 0, 0);
  g.beginPath();
  g.rect(0, 0, w, h);
  g.clip();
  g.fillStyle = groundFill(g, assets, GROUND_OF[terrain] || "grass", 6);
  g.fillRect(0, 0, w, h);
  // the trodden ground round the fire and the path to the edge of the slab
  const blob = (cx: number, cy: number, r: number, fill: string | CanvasPattern) => {
    g.beginPath();
    g.ellipse(cx, cy, r, r * 0.9, 0, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  blob(CELLS.fire[0] + 0.5, CELLS.fire[1] + 0.5, 3.4, "rgba(60,42,22,.45)");
  blob(CELLS.fire[0] + 0.5, CELLS.fire[1] + 0.5, 3.0, groundFill(g, assets, "earth", 5));
  blob(CELLS.fire[0] + 0.5, CELLS.fire[1] + 0.5, 1.0, groundFill(g, assets, "ash", 3));
  for (const k of ["tent", "watch"]) blob(CELLS[k][0] + 1, CELLS[k][1] + 1, 1.1, "rgba(60,42,22,.3)");
  blob(CELLS.pot[0] + 0.5, CELLS.pot[1] + 0.5, 1.0, "rgba(60,42,22,.3)");
  g.restore();
}

interface Thing { x: number; y: number; w: number; d: number; draw: (g: G) => void; id?: string }
type Look = { id: string; w: number; ay: number; ghost?: boolean; mirror?: boolean; wobble?: boolean };
/** Which painted piece stands for a place, how wide it is in world pixels and where on the picture the ground under it is
 *  (`ay`, a share of its height from the top). */
function looks(filled: Record<string, boolean>, meal: string, big: boolean, whet = false): Record<string, Look> {
  // tonight's supper shows at the fire: nobody cooks (a cold ring), a catch to roast (the spit), or the ordinary fire;
  // a party of three or more sleeps in the large tent
  const fire: Look = meal === "skip" ? { id: "fire-cold", w: 52, ay: 0.55 } : meal === "hunt" ? { id: "fire-spit", w: 54, ay: 0.72, wobble: true } : { id: "fire-lit", w: 52, ay: 0.7, wobble: true };
  return {
    fire,
    tent: big ? { id: filled.tent ? "tent-large-kit" : "tent-large", w: 106, ay: 0.66 } : { id: filled.tent ? "tent-kit" : "tent-bare", w: 92, ay: 0.66 },
    pot: { id: filled.pot ? "pot-stew" : "pot-empty", w: 46, ay: 0.84 },
    watch: { id: filled.watch ? "watch-sword" : "watch", w: 36, ay: 0.94 },
    alchemy: { id: "alchemy", w: 48, ay: 0.8, ghost: true },
    bench: { id: "bench", w: 50, ay: 0.8, ghost: true },
    whetstone: { id: "whetstone", w: 42, ay: 0.82, ghost: !whet }, // solid once the party owns one
  };
}
function paint(g: G, assets: Assets, look: Look, wx: number, wy: number, t: number) {
  const at = (piecesJson.sprites as Record<string, { x: number; y: number; w: number; h: number }>)[look.id];
  if (!assets.pieces || !at) return false;
  const w = look.w, h = (look.w * at.h) / at.w;
  g.save();
  g.translate(wx, wy);
  if (look.mirror) g.scale(-1, 1);
  if (look.wobble) g.scale(1 + Math.sin(t * 7.3) * 0.006, 1 + Math.sin(t * 9) * 0.018 + Math.sin(t * 13.7) * 0.008);
  if (look.ghost) g.globalAlpha = 0.62;
  g.drawImage(assets.pieces, at.x, at.y, at.w, at.h, -w / 2, -h * look.ay, w, h);
  g.restore();
  return true;
}
function things(art: Art, assets: Assets, filled: Record<string, boolean>, crew: (Mini | null)[], meal: string, t: number, whet = false): Thing[] {
  const at = (c: [number, number], dx = 0, dy = 0): [number, number] => { const [x, y] = P(c[0] + 0.5 + dx, c[1] + 0.5 + dy); return [x, y]; };
  const prop = (name: string, cx: number, cy: number, width: number): Thing => ({ x: cx, y: cy, w: 0.6, d: 0.6, draw: (g) => { const [x, y] = P(cx + 0.5, cy + 0.5); sprite(g, art, name, x, y + 4, width); } });
  // the wood stands along the two back edges and the right one; the rest of the slab is open ground with a few stones and bushes
  const out: Thing[] = [
    prop("pine", 0, 0, 66), prop("pine", 2, 0, 56), prop("oak", 4, 0, 70), prop("pine", 6, 0, 58), prop("pine", 8, 0, 64), prop("oak", 10, 0, 68), prop("pine", 12, 0, 62),
    prop("pine", 0, 1, 60), prop("pine", 0, 3, 54), prop("oak", 0, 5, 66), prop("pine", 12, 2, 56), prop("pine", 12, 4, 60), prop("pine", 12, 7, 54),
    prop("bush", 3, 0, 34), prop("bush", 9, 0, 32), prop("bush", 0, 7, 32), prop("bush", 12, 6, 32), prop("bush", 4, 7, 30), prop("bush", 9, 7, 34),
    prop("rock", 9, 2, 30), prop("rocks", 5, 0, 38), prop("rocks", 12, 3, 36), prop("rock", 2, 7, 30), prop("rock", 8, 6, 28),
    prop("stump", 12, 5, 26), prop("stump", 8, 2, 24),
  ];
  // the seats round the fire and the supply cart: painted pieces, or the town's logs and crates until they have loaded
  const piece = (id: string, cx: number, cy: number, w: number, ay: number, mirror = false): Thing => ({
    x: cx, y: cy, w: 0.8, d: 0.8,
    draw: (g) => { const [x, y] = P(cx + 0.5, cy + 0.5); paint(g, assets, { id, w, ay, mirror }, x, y, t); },
  });
  if (assets.pieces) {
    SEATS.forEach(([sx, sy], i) => out.push(piece("seat", sx, sy, 40, 0.62, SEAT_ALONG_X[i])));
    out.push(piece("cart", 0.7, 3.6, 54, 0.8));
  } else {
    out.push(prop("log", 3, 4, 42), prop("log", 7, 3, 42), prop("log", 4, 2, 38), prop("log", 5, 6, 38));
  }
  // the supplies lie by the cart, and a barrel and a crate stand by the pot, whichever way the cart is drawn
  out.push(prop("crate", 0, 4.6, 32), prop("barrel", 1.4, 5, 30), prop("sacks", 2, 4.2, 30), prop("barrel", 10, 5.4, 30), prop("crate", 10.4, 4.4, 30));
  // the party, leader first, each by a log: their miniatures from the battle board (a plain standee until the picture loads)
  crew.forEach((who, i) => {
    if (i >= SEATS.length) return;
    const [mx, my] = crewAt(i);
    out.push({
      x: mx + 0.3, y: my + 0.3, w: 0.4, d: 0.4,
      draw: (g) => {
        const [x, y] = P(mx + 0.5, my + 0.5);
        if (who) miniature(g, who.img, who.art, x, y, PARTY[i % PARTY.length], 0.8);
        else standee(g, x, y, PARTY[i % PARTY.length], i, 1.15);
      },
    });
  });
  const look = looks(filled, meal, crew.length >= 3, whet);
  // fire: stones, crossed logs, the flame
  const [fx, fy] = at(CELLS.fire);
  out.push({
    id: "fire", x: CELLS.fire[0], y: CELLS.fire[1], w: 1, d: 1,
    draw: (g) => {
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; disc(g, fx + Math.cos(a) * 15, fy + Math.sin(a) * 7.5, 4.5, 3, i % 2 ? "#8a8578" : "#6f6a5e"); }
      disc(g, fx, fy, 11, 5.5, "#2a1d12");
      line(g, [[fx - 11, fy + 2], [fx + 10, fy - 3]], "#6b4527", 4);
      line(g, [[fx - 9, fy - 3], [fx + 10, fy + 3]], "#523319", 4);
      const f = 1 + Math.sin(t * 9) * 0.07 + Math.sin(t * 13.7) * 0.04, s = 1 + Math.sin(t * 7.3) * 0.05;
      g.save();
      g.translate(fx, fy);
      g.scale(s, f);
      g.beginPath(); g.moveTo(0, -34); g.bezierCurveTo(10, -20, 15, -12, 9, -2); g.bezierCurveTo(4, 3, -5, 3, -9, -2); g.bezierCurveTo(-14, -12, -4, -18, 0, -34); g.fillStyle = "#ff8a1f"; g.fill();
      g.beginPath(); g.moveTo(0, -20); g.bezierCurveTo(5, -13, 7, -8, 3, -2); g.bezierCurveTo(1, 0, -3, 0, -4, -3); g.bezierCurveTo(-6, -8, -1, -11, 0, -20); g.fillStyle = "#ffd25e"; g.fill();
      g.restore();
    },
  });
  // the tent: a tarpaulin on a ridge pole
  const [tx, ty] = CELLS.tent;
  out.push({
    id: "tent", x: tx, y: ty, w: 2, d: 2,
    draw: (g) => {
      const x0 = tx + 0.1, y0 = ty + 0.1, w = 1.8, d = 1.8, hh = 34, mid = y0 + d / 2;
      poly(g, [P(x0, y0 + d, 0), P(x0 + w, y0 + d, 0), P(x0 + w, mid, hh), P(x0, mid, hh)], filled.tent ? "#a98856" : "#8c7149", EDGE, 1.2);
      poly(g, [P(x0 + w, y0, 0), P(x0 + w, y0 + d, 0), P(x0 + w, mid, hh)], filled.tent ? "#7c6239" : "#66522f", EDGE, 1.2);
      poly(g, [P(x0 + w, y0 + d * 0.3, 0), P(x0 + w, y0 + d * 0.7, 0), P(x0 + w, mid, hh * 0.55)], "#241a10", null);
      line(g, [P(x0, mid, hh), P(x0 + w, mid, hh)], "#3a2a18", 2.5);
      if (filled.tent) { const [bx, by] = P(x0 + 0.5, y0 + d + 0.12, 2); disc(g, bx, by, 9, 4, "#c9b48a"); }
    },
  });
  // the pot over its own small fire, on a tripod
  const [px, py] = at(CELLS.pot);
  out.push({
    id: "pot", x: CELLS.pot[0], y: CELLS.pot[1], w: 1, d: 1,
    draw: (g) => {
      disc(g, px, py, 7, 3.5, "#2a1d12");
      line(g, [[px - 13, py + 2], [px, py - 30]], "#4a3320", 2.4);
      line(g, [[px + 13, py + 2], [px, py - 30]], "#4a3320", 2.4);
      line(g, [[px + 1, py + 5], [px, py - 30]], "#5a4028", 2.4);
      disc(g, px, py - 15, 11, 5, "#12131a");
      g.beginPath(); g.moveTo(px - 11, py - 15); g.bezierCurveTo(px - 11, py + 1, px + 11, py + 1, px + 11, py - 15); g.fillStyle = "#2e3036"; g.fill(); g.strokeStyle = "#12131a"; g.lineWidth = 1.2; g.stroke();
      disc(g, px, py - 15, 10, 4.2, filled.pot ? "#c08a4b" : "#3a3b44");
      const f = 1 + Math.sin(t * 11) * 0.12;
      g.save(); g.translate(px, py + 2); g.scale(1, f); g.beginPath(); g.moveTo(0, -9); g.bezierCurveTo(4, -4, 5, -1, 1, 1); g.bezierCurveTo(-2, 1, -4, -2, 0, -9); g.fillStyle = "#ff9a2f"; g.fill(); g.restore();
      if (filled.pot) { for (let i = 0; i < 3; i++) { const k = (t * 0.6 + i / 3) % 1; g.globalAlpha = 0.5 * (1 - k); disc(g, px + Math.sin(k * 6 + i) * 4, py - 20 - k * 22, 3 + k * 3, 2 + k * 2, "#e8e4da"); } g.globalAlpha = 1; }
    },
  });
  // the watch: a post with a lantern, a banner and a rack for the weapon
  const [wx, wy] = at(CELLS.watch);
  out.push({
    id: "watch", x: CELLS.watch[0], y: CELLS.watch[1], w: 1, d: 1,
    draw: (g) => {
      disc(g, wx, wy + 1, 12, 6, "rgba(0,0,0,.3)");
      line(g, [[wx, wy], [wx, wy - 60]], "#4a3320", 4);
      poly(g, [[wx, wy - 58], [wx + 18, wy - 53], [wx, wy - 44]], filled.watch ? "#a83232" : "#7b3a3a", EDGE, 1);
      line(g, [[wx, wy - 44], [wx + 12, wy - 44]], "#4a3320", 2);
      const gl = filled.watch ? 1 : 0.6;
      g.globalAlpha = 0.28 * gl; disc(g, wx + 12, wy - 36, 16, 12, "#ffd25e"); g.globalAlpha = 1;
      poly(g, [[wx + 8, wy - 42], [wx + 16, wy - 42], [wx + 16, wy - 31], [wx + 8, wy - 31]], "#ffd25e", EDGE, 1);
      if (filled.watch) { line(g, [[wx - 9, wy + 1], [wx - 12, wy - 30]], "#c9c2b0", 3); line(g, [[wx - 12, wy - 30], [wx - 12, wy - 36]], "#8a8578", 3); }
    },
  });
  // the places kept for later: a footprint, nothing built
  for (const k of ["alchemy", "bench", "whetstone"]) {
    const [rx, ry] = CELLS[k];
    out.push({
      id: k, x: rx, y: ry, w: 1, d: 1,
      draw: (g) => {
        const q = [P(rx + 0.08, ry + 0.08), P(rx + 0.92, ry + 0.08), P(rx + 0.92, ry + 0.92), P(rx + 0.08, ry + 0.92)];
        g.save(); g.setLineDash([5, 4]); poly(g, q, "rgba(255,240,200,.07)", "rgba(255,240,200,.5)", 1.4); g.restore();
      },
    });
  }
  return out.map((it) => {
    const l = it.id ? look[it.id] : undefined;
    if (!l || !assets.pieces) return it;
    const [wx, wy] = P(it.x + it.w / 2, it.y + it.d / 2);
    const code = it.draw;
    // the kept places keep their dashed footprint under the faint piece; the others are the piece alone
    return { ...it, draw: l.ghost ? (g: G) => { code(g); paint(g, assets, l, wx, wy, t); } : (g: G) => { paint(g, assets, l, wx, wy, t); } };
  });
}

export interface BoardState { filled: Record<string, boolean>; night: boolean; terrain: string; crew: (Mini | null)[]; meal?: string; whet?: boolean }

export function CampBoard({ state }: { state: BoardState }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [art, setArt] = useState<Art>(() => bareArt("human"));
  const [assets, setAssets] = useState<Assets>({ pieces: null, ground: null });
  const live = useRef(state);
  live.current = state;
  useEffect(() => {
    let alive = true;
    void loadArt("human").then((a) => alive && setArt(a));
    void loadAssets().then((a) => alive && setAssets(a));
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d");
    if (!g) return;
    c.width = VIEW.w * RES;
    c.height = VIEW.h * RES;
    const still = document.createElement("canvas");
    still.width = c.width;
    still.height = c.height;
    const sg = still.getContext("2d")!;
    sg.scale(RES, RES);
    sg.translate(-VIEW.x, -VIEW.y);
    slab(sg, assets, live.current.terrain);
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, stop = false, last = 0;
    const frame = (ms: number) => {
      if (stop) return;
      raf = requestAnimationFrame(frame);
      if (ms - last < 80) return; // about twelve frames a second is plenty for a flame
      last = ms;
      const s = live.current, t = reduce ? 0 : ms / 1000;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(still, 0, 0);
      g.setTransform(RES, 0, 0, RES, -VIEW.x * RES, -VIEW.y * RES);
      const items = depthSort(things(art, assets, s.filled, s.crew, s.meal || "provisions", t, !!s.whet), (i: Thing) => [(i.x - i.y - i.d) * HW, (i.x + i.w - i.y) * HW]);
      for (const it of items as Thing[]) it.draw(g);
      // evening: everything darkens but the ground the fire lights
      const [fx, fy] = P(CELLS.fire[0] + 0.5, CELLS.fire[1] + 0.5);
      const flick = 1 + Math.sin(t * 9) * 0.04;
      g.globalCompositeOperation = "source-atop";
      const dark = g.createRadialGradient(fx, fy - 10, 14, fx, fy - 10, 300 * flick);
      dark.addColorStop(0, "rgba(14,18,44,0)");
      dark.addColorStop(0.45, `rgba(14,18,44,${s.night ? 0.42 : 0.22})`);
      dark.addColorStop(1, `rgba(10,12,34,${s.night ? 0.74 : 0.5})`);
      g.fillStyle = dark;
      g.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
      g.globalCompositeOperation = "lighter";
      const glow = g.createRadialGradient(fx, fy - 12, 4, fx, fy - 12, 140 * flick);
      glow.addColorStop(0, s.meal === "skip" ? "rgba(255,160,60,.1)" : "rgba(255,160,60,.34)"); // a cold ring gives little light
      glow.addColorStop(1, "rgba(255,160,60,0)");
      g.fillStyle = glow;
      g.fillRect(VIEW.x, VIEW.y, VIEW.w, VIEW.h);
      g.globalCompositeOperation = "source-over";
    };
    raf = requestAnimationFrame(frame);
    return () => { stop = true; cancelAnimationFrame(raf); };
  }, [art, assets, state.terrain]);
  return <canvas ref={canvas} className="camp-canvas" aria-hidden="true" />;
}
