import { describe, expect, test } from "bun:test";
import { drawTerrain, drawRivers, drawRoads, drawCrossings } from "../src/ui/map-terrain";

function render(grid: any, seen: string[]) {
  const strokes: any[] = [];
  let clips: number[][] = [], pending: number[][] = [], depth = 0;
  const ctx: any = {
    fillRect() {}, beginPath() { pending = []; }, rect(...r: number[]) { pending.push(r); },
    clip() { clips = pending.slice(); }, moveTo() {}, lineTo() {}, translate() {}, rotate() {}, setLineDash() {},
    save() { depth++; }, restore() { depth--; if (!depth) clips = []; },
    stroke() { strokes.push({ color: ctx.strokeStyle, clips: clips.slice() }); },
  };
  const canvas = { getContext: () => ctx } as any;
  drawTerrain(canvas, grid);
  drawRivers(canvas, grid, seen);
  drawRoads(canvas, grid);
  drawCrossings(canvas, grid, seen);
  return strokes;
}

describe("river map", () => {
  const base = { w: 3, h: 1, rows: ["..."], roads: [] };
  test("legacy grids draw without river layers", () => {
    expect(() => render(base, ["111"])).not.toThrow();
  });
  test("river strokes are clipped to seen cells and hidden crossings are not drawn", () => {
    const grid = { ...base, rivers: [[[0, 0], [1, 0], [2, 0]]], crossings: [{ x: 1, y: 0, kind: "ford" }, { x: 2, y: 0, kind: "bridge" }] };
    const partial = render(grid, ["100"]);
    expect(partial.filter((s) => s.color === "#4388ad")[0].clips).toEqual([[0, 0, 8, 8]]);
    expect(partial.some((s) => s.color === "#f0dbac" || s.color === "#604832")).toBe(false);
    const all = render(grid, ["111"]);
    expect(all.some((s) => s.color === "#f0dbac")).toBe(true);
    expect(all.some((s) => s.color === "#604832")).toBe(true);
  });
});
