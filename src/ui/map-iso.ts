// The province map seen as the town is: a 2:1 isometric diorama. The grid, the terrain and every rule stay
// exactly as they were; only the picture changes. The flat layers (ground, rivers, roads, fog) are the same canvases the
// flat map uses, laid on the board by one CSS matrix; what stands up (trees, hills, peaks) is drawn upright on its own
// canvas; places and miniatures are placed by `proj`. Nothing here touches the page, so tests can use it.
// The half-cell size is the town's (src/ui/town/iso.js: HW 20, HH 10), so a miniature is the same size in both.
export const HW = 20;
export const HH = 10;
/** Room above the top corner for a peak that stands on the first row, and below the bottom corner. */
export const TOP = 90;
export const BOTTOM = 40;

export interface GridSize { w: number; h: number }

/** Where the middle of a grid place (in cells; a cell's own middle is x + 0.5) falls on the board, in world pixels. */
export const proj = (grid: GridSize, x: number, y: number): [number, number] => [(x - y) * HW + grid.h * HW, (x + y) * HH + TOP];
/** The grid place under a world pixel of the board (floor both for the cell). */
export const unproj = (grid: GridSize, px: number, py: number): [number, number] => {
  const u = (px - grid.h * HW) / HW, v = (py - TOP) / HH;
  return [(u + v) / 2, (v - u) / 2];
};
/** The board's size in world pixels. */
export const boardSize = (grid: GridSize): { width: number; height: number } => ({ width: (grid.w + grid.h) * HW, height: (grid.w + grid.h) * HH + TOP + BOTTOM });
/** The CSS matrix that lays a flat layer, `cell` pixels to a grid cell, onto the board. */
export const groundMatrix = (grid: GridSize, cell: number): string => {
  const [e, f] = proj(grid, 0, 0);
  return `matrix(${HW / cell}, ${HH / cell}, ${-HW / cell}, ${HH / cell}, ${e}, ${f})`;
};

export type MapView = "iso" | "flat";
export interface Device {
  /** the main pointer is a finger */
  coarse: boolean;
  /** `navigator.deviceMemory` in GB (Chromium only; it never reports more than 8) */
  memory?: number;
  cores?: number;
}
/** Which view a device starts in. A computer gets the isometric one. A touch device gets it only when it says it is strong
 *  (6 GB and 8 cores or more); one that says nothing, as Safari does, starts flat. The player's own choice wins over this. */
export function autoView(d: Device): MapView {
  if (!d.coarse) return "iso";
  return (d.memory ?? 0) >= 6 && (d.cores ?? 0) >= 8 ? "iso" : "flat";
}
