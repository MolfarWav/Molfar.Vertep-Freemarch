// The coarse map of a world of many provinces: the provinces coloured by the kingdom that holds them, the
// capitals and the start province marked. The start screen draws it from the skeleton it makes, the Journal from the
// saved world.json; both read the owner map from `worldRaster`, the same seeded code the server ran.
import * as L from "@/shared/land.js";

export const KINGDOM_COLOURS = ["#c0504d", "#4f81bd", "#9bbb59", "#8064a2", "#f79646", "#4bacc6", "#c9a227", "#a05a8c"];
const SEA = "#2f5878";
const SCALE = 7;

export interface WorldRaster { w: number; h: number; owner: ArrayLike<number> }
export const rasterOf = (world: any): WorldRaster | null => {
  try {
    return L.worldRaster(world) as WorldRaster;
  } catch {
    return null;
  }
};
const kingdomIndex = (world: any, kid: string): number => Math.max(0, world.kingdoms.findIndex((k: any) => k.id === kid));
export const kingdomColour = (world: any, kid: string): string => KINGDOM_COLOURS[kingdomIndex(world, kid) % KINGDOM_COLOURS.length];

/** Draw the world on a canvas: kingdoms in colour, province borders darker, capitals as a crown dot, `mark` ringed. */
export function drawWorldMap(canvas: HTMLCanvasElement, world: any, raster: WorldRaster, mark?: string): void {
  const { w, h, owner } = raster;
  canvas.width = w * SCALE;
  canvas.height = h * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const fill = world.provinces.map((p: any) => kingdomColour(world, p.kingdom));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = owner[y * w + x];
    ctx.fillStyle = o < 0 ? SEA : fill[o];
    ctx.fillRect(x * SCALE, y * SCALE, SCALE, SCALE);
  }
  // province borders: a dark edge where the owner changes; kingdom borders thicker
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = owner[y * w + x];
    if (o < 0) continue;
    const right = x + 1 < w ? owner[y * w + x + 1] : -1;
    const down = y + 1 < h ? owner[(y + 1) * w + x] : -1;
    if (right >= 0 && right !== o) {
      const thick = world.provinces[right].kingdom !== world.provinces[o].kingdom;
      ctx.fillRect((x + 1) * SCALE - (thick ? 1.5 : 0.5), y * SCALE, thick ? 3 : 1, SCALE);
    }
    if (down >= 0 && down !== o) {
      const thick = world.provinces[down].kingdom !== world.provinces[o].kingdom;
      ctx.fillRect(x * SCALE, (y + 1) * SCALE - (thick ? 1.5 : 0.5), SCALE, thick ? 3 : 1);
    }
  }
  const mid = (v: number) => v * SCALE + SCALE / 2;
  const small = world.provinces.length > 60;
  for (const p of world.provinces) {
    if (!p.capital && p.id !== mark) continue;
    ctx.beginPath();
    ctx.arc(mid(p.x), mid(p.y), p.id === mark ? 6 : small ? 3 : 4, 0, Math.PI * 2);
    ctx.fillStyle = p.capital ? "#f1c24a" : "#fff";
    ctx.fill();
    ctx.lineWidth = p.id === mark ? 3 : 1.5;
    ctx.strokeStyle = p.id === mark ? "#fff" : "rgba(0,0,0,0.75)";
    ctx.stroke();
    if (p.id === mark) {
      ctx.beginPath();
      ctx.arc(mid(p.x), mid(p.y), 9, 0, Math.PI * 2);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.stroke();
    }
  }
}
/** The province under a click on the drawn map, or null for the sea. */
export function provinceAt(canvas: HTMLCanvasElement, world: any, raster: WorldRaster, clientX: number, clientY: number): string | null {
  const box = canvas.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const x = Math.floor(((clientX - box.left) / box.width) * raster.w);
  const y = Math.floor(((clientY - box.top) / box.height) * raster.h);
  if (x < 0 || y < 0 || x >= raster.w || y >= raster.h) return null;
  const o = raster.owner[y * raster.w + x];
  return o >= 0 ? world.provinces[o]?.id ?? null : null;
}
