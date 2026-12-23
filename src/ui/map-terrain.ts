import { hashId } from "@/lib/icons";

const PX = 8;
const COLORS: Record<string, [number, number, number]> = { ".": [150, 180, 108], f: [78, 124, 76], h: [176, 154, 104], s: [98, 134, 116], m: [138, 130, 120], "^": [220, 224, 230], w: [74, 132, 186] };
const ROAD = "rgba(214,184,128,0.95)";
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function drawTerrain(cv: HTMLCanvasElement, grid: any): void {
  cv.width = grid.w * PX;
  cv.height = grid.h * PX;
  const ctx = cv.getContext("2d")!;
  const half = PX / 2;
  for (let y = 0; y < grid.h; y++)
    for (let x = 0; x < grid.w; x++) {
      const [r, g, b] = COLORS[grid.rows[y][x]] || COLORS["."];
      for (let s = 0; s < 4; s++) {
        const j = ((hashId(`${x},${y},${s}`) % 1000) / 1000 - 0.5) * 0.16;
        ctx.fillStyle = `rgb(${Math.round(clamp(r * (1 + j), 0, 255))},${Math.round(clamp(g * (1 + j), 0, 255))},${Math.round(clamp(b * (1 + j), 0, 255))})`;
        ctx.fillRect(x * PX + (s % 2) * half, y * PX + Math.floor(s / 2) * half, half, half);
      }
    }
}

export function drawRivers(cv: HTMLCanvasElement, grid: any, seen: string[], colour = "#4388ad"): void {
  cv.width = grid.w * PX;
  cv.height = grid.h * PX;
  const ctx = cv.getContext("2d")!;
  // Only paint river geometry inside revealed cells; translucent fog alone would leak its position.
  ctx.save();
  ctx.beginPath();
  for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) {
    if (seen[y]?.[x] === "1") ctx.rect(x * PX, y * PX, PX, PX);
  }
  ctx.clip();
  ctx.strokeStyle = colour;
  ctx.lineWidth = PX * 0.48;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const river of grid.rivers || []) {
    if (!river.length) continue;
    ctx.beginPath();
    river.forEach(([x, y]: number[], n: number) => {
      if (n === 0) ctx.moveTo((x + 0.5) * PX, (y + 0.5) * PX);
      else ctx.lineTo((x + 0.5) * PX, (y + 0.5) * PX);
    });
    ctx.stroke();
  }
  ctx.restore();
}

export function drawRoads(cv: HTMLCanvasElement, grid: any): void {
  cv.width = grid.w * PX;
  cv.height = grid.h * PX;
  const ctx = cv.getContext("2d")!;
  ctx.strokeStyle = ROAD;
  ctx.lineWidth = PX * 0.3;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const road of grid.roads || []) {
    ctx.beginPath();
    road.forEach((i: number, n: number) => {
      const px = (i % grid.w) * PX + PX / 2;
      const py = Math.floor(i / grid.w) * PX + PX / 2;
      if (n === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
}

export function drawCrossings(cv: HTMLCanvasElement, grid: any, seen: string[]): void {
  cv.width = grid.w * PX;
  cv.height = grid.h * PX;
  const ctx = cv.getContext("2d")!;
  // A ford is a light dashed crossing; a bridge has a dark outline and a pale deck.
  for (const crossing of grid.crossings || []) {
    const { x, y, kind } = crossing;
    if (seen[y]?.[x] !== "1") continue;
    const river = (grid.rivers || []).find((r: number[][]) => r.some((c: number[]) => c[0] === x && c[1] === y));
    if (!river) continue;
    const i = river.findIndex((c: number[]) => c[0] === x && c[1] === y);
    const a = river[Math.max(0, i - 1)], b = river[Math.min(river.length - 1, i + 1)];
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x * PX, y * PX, PX, PX);
    ctx.clip();
    ctx.translate((x + 0.5) * PX, (y + 0.5) * PX);
    ctx.rotate(angle);
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(-PX * 0.4, 0);
    ctx.lineTo(PX * 0.4, 0);
    ctx.strokeStyle = kind === "bridge" ? "#604832" : "#f0dbac";
    ctx.lineWidth = kind === "bridge" ? PX * 0.38 : PX * 0.19;
    if (kind === "ford") ctx.setLineDash([PX * 0.16, PX * 0.12]);
    ctx.stroke();
    if (kind === "bridge") {
      ctx.strokeStyle = "#efdaa6";
      ctx.lineWidth = PX * 0.2;
      ctx.stroke();
    }
    ctx.restore();
  }
}
