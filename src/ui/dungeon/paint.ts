// The painted look of the dungeon board: the atlas cut by scripts/dungeon-atlas.py from the T sheets. Until the
// image has loaded, the board is drawn by code on coloured squares (DungeonBoard.tsx), so nothing waits for it.
import url from "@/ui/art/dungeon-tiles.webp";
import atlas from "@/ui/art/dungeon-tiles.json";

type Pos = [number, number];
const A = atlas as unknown as {
  cell: number;
  floor: Record<string, Pos[]>;
  wall: Record<string, Pos[]>;
  door: Record<string, Pos>;
  box: Record<string, { closed: Pos; open?: Pos }>;
  trap: Record<string, { found: Pos; spent: Pos }>;
  feature: Record<string, Pos>;
  decor: Record<string, Pos>;
  stairs: Pos;
};

let img: HTMLImageElement | null = null;
let state: "idle" | "loading" | "ready" | "failed" = "idle";
const waiting = new Set<() => void>();
/** Start loading the atlas once; `onReady` runs when it is there (a redraw). Returns whether it is ready now. */
export function paintReady(onReady?: () => void): boolean {
  if (state === "ready") return true;
  if (onReady) waiting.add(onReady);
  if (state === "idle") {
    state = "loading";
    const im = new Image();
    // The app frame has an opaque origin: without this the atlas taints every canvas it is drawn on, and `dimmed` cannot export.
    im.crossOrigin = "anonymous";
    im.onload = () => {
      img = im;
      state = "ready";
      waiting.forEach((fn) => fn());
      waiting.clear();
    };
    im.onerror = () => {
      state = "failed"; // the coloured squares stay
      console.warn("freemarch: the dungeon atlas did not load");
    };
    im.src = url;
  }
  return false;
}

/** A small stable number from a cell, so the same square always gets the same variant. */
export const hash = (x: number, y: number, salt = 0): number => {
  let h = (x * 374761393 + y * 668265263 + salt * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function blit(c: CanvasRenderingContext2D, at: Pos, px: number, py: number, size: number, turn = 0): void {
  if (!img) return;
  const k = A.cell;
  if (!turn) {
    c.drawImage(img, at[0] * k, at[1] * k, k, k, px, py, size, size);
    return;
  }
  c.save();
  c.translate(px + size / 2, py + size / 2);
  c.rotate((turn * Math.PI) / 2);
  c.drawImage(img, at[0] * k, at[1] * k, k, k, -size / 2, -size / 2, size, size);
  c.restore();
}

export const floorTile = (c: CanvasRenderingContext2D, theme: string, x: number, y: number, px: number, py: number, cs: number): void => {
  const list = A.floor[theme] || A.floor.crypt;
  blit(c, list[Math.floor(hash(x, y) * list.length)], px, py, cs);
};
export const wallTile = (c: CanvasRenderingContext2D, theme: string, x: number, y: number, px: number, py: number, cs: number): void => {
  const list = A.wall[theme] || A.wall.crypt;
  blit(c, list[Math.floor(hash(x, y, 7) * list.length)], px, py, cs);
};

/** The picture of a door: its kind and state name one cell of the atlas; `across` says the passage runs left to right. */
export function doorTile(c: CanvasRenderingContext2D, door: { kind: string; state: string }, across: boolean, px: number, py: number, cs: number): void {
  const open = door.state === "open";
  let name = open ? "open" : "closed";
  if (door.state === "locked") name = "locked";
  else if (door.kind === "arch") name = "arch";
  else if (door.kind === "secret") name = open ? "secret_open" : "secret";
  else if (door.kind === "boss") name = open ? "boss_open" : "boss";
  else if (door.kind === "iron") name = open ? "iron_open" : "iron";
  blit(c, A.door[name] || A.door.closed, px, py, cs, across ? 1 : 0);
}

/** A box stands on the floor with a soft shadow; its open picture is the emptied one. */
export function boxTile(c: CanvasRenderingContext2D, kind: string, open: boolean, px: number, py: number, cs: number): void {
  const b = A.box[kind] || A.box.chest;
  c.fillStyle = "rgba(0,0,0,0.28)";
  c.beginPath();
  c.ellipse(px + cs / 2, py + cs * 0.82, cs * 0.34, cs * 0.12, 0, 0, 7);
  c.fill();
  blit(c, open && b.open ? b.open : b.closed, px, py, cs);
}
export function trapTile(c: CanvasRenderingContext2D, kind: string, found: boolean, px: number, py: number, cs: number): void {
  const t = A.trap[kind];
  if (t) blit(c, found ? t.found : t.spent, px, py, cs);
}
export const springTile = (c: CanvasRenderingContext2D, px: number, py: number, cs: number): void => blit(c, A.feature.spring, px, py, cs);
export const stairsTile = (c: CanvasRenderingContext2D, px: number, py: number, cs: number): void => blit(c, A.stairs, px, py, cs);

// The litter a theme scatters on its floors: a name per theme, about one square in fifteen.
const LITTER: Record<string, string[]> = {
  crypt: ["bones", "web", "blood"],
  cave: ["bones", "rubble", "blood", "nest"],
  sewer: ["puddle", "slime", "shards"],
  ruin: ["rubble", "shards", "web"],
  cellar: ["shards", "web", "puddle"],
};
export function litterTile(c: CanvasRenderingContext2D, theme: string, x: number, y: number, px: number, py: number, cs: number): boolean {
  if (hash(x, y, 31) > 0.065) return false;
  const list = LITTER[theme] || LITTER.crypt;
  const name = list[Math.floor(hash(x, y, 53) * list.length)];
  c.globalAlpha = 0.85;
  blit(c, A.decor[name], px, py, cs);
  c.globalAlpha = 1;
  return true;
}

// The same atlas laid on an isometric board: a top-down square becomes a diamond whose top corner is (X, Y), the
// diamond being 2 * hw wide and 2 * hh high. It is drawn a little larger, so neighbouring diamonds leave no seam.
// Remembered cells are drawn from a darkened copy of an atlas, made once, on first need. A `ctx.filter` on every draw made a
// revealed floor crawl. Black at 0.45 over the painted pixels only is what brightness(0.55) gave.
// The canvas is then turned into a picture: drawn small, a picture stays as smooth as the lit atlas, a canvas turns grainy.
const darkened = new WeakMap<HTMLImageElement, HTMLCanvasElement | HTMLImageElement>();
export function dimmed(src: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  const got = darkened.get(src);
  if (got) return got;
  const cv = document.createElement("canvas");
  cv.width = src.naturalWidth;
  cv.height = src.naturalHeight;
  const c = cv.getContext("2d")!;
  c.drawImage(src, 0, 0);
  c.globalCompositeOperation = "source-atop";
  c.fillStyle = "rgba(0,0,0,0.45)";
  c.fillRect(0, 0, cv.width, cv.height);
  darkened.set(src, cv);
  try {
    cv.toBlob((blob) => {
      if (!blob) return; // the canvas stays
      const im = new Image();
      im.onload = () => darkened.set(src, im);
      im.src = URL.createObjectURL(blob); // lives as long as the page, one for each of the two atlases
    });
  } catch {
    // a tainted canvas cannot be exported; it can still be drawn from, only grainier
  }
  return cv;
}

function diamond(c: CanvasRenderingContext2D, at: Pos, X: number, Y: number, hw: number, hh: number, dim = false): void {
  if (!img) return;
  const k = A.cell, g = 1.025;
  c.save();
  c.translate(X, Y + hh);
  c.scale(g, g);
  c.transform(hw / k, hh / k, -hw / k, hh / k, 0, -hh);
  c.drawImage(dim ? dimmed(img) : img, at[0] * k, at[1] * k, k, k, 0, 0, k, k);
  c.restore();
}
export const floorDiamond = (c: CanvasRenderingContext2D, theme: string, x: number, y: number, X: number, Y: number, hw: number, hh: number): void => {
  const list = A.floor[theme] || A.floor.crypt;
  diamond(c, list[Math.floor(hash(x, y) * list.length)], X, Y, hw, hh);
};
export const wallTopDiamond = (c: CanvasRenderingContext2D, theme: string, x: number, y: number, X: number, Y: number, hw: number, hh: number, dim = false): void => {
  const list = A.wall[theme] || A.wall.crypt;
  diamond(c, list[Math.floor(hash(x, y, 7) * list.length)], X, Y, hw, hh, dim);
};
