import { describe, expect, test } from "bun:test";
import { between, centeredView, clampView, fillZoom, follow, isDrag, startZoom, viewSize, zoomAt } from "../src/ui/battle/camera";
const board = { x: 0, y: 0, w: 400, h: 300 }, area = { w: 800, h: 600 };
describe("battle camera", () => {
  test("fit and capped fill", () => {
    expect(centeredView(board, area, 1)).toEqual(board);
    expect(fillZoom(board, area)).toBe(1);
    expect(fillZoom(board, { w: 1200, h: 600 })).toBe(1.5);
  });
  test("the opening view never cuts the hexes at the sides", () => {
    // a table 448 wide around hexes 420 wide, as in the battle
    const table = { x: -14, y: -34, w: 448, h: 305 };
    for (const area of [{ w: 408, h: 660 }, { w: 974, h: 768 }, { w: 1528, h: 1080 }, { w: 1600, h: 600 }]) {
      const view = viewSize(table, area, startZoom(table, area, 420));
      expect(view.w).toBeGreaterThanOrEqual(420 - 1e-9);
    }
    expect(startZoom(table, { w: 408, h: 660 }, 420)).toBeCloseTo(448 / 420);
    // a wide area still fills: only the top and bottom are cropped
    expect(startZoom(table, { w: 1600, h: 600 }, 420)).toBe(fillZoom(table, { w: 1600, h: 600 }));
  });
  test("clamps all edges", () => {
    expect(clampView({ x: -100, y: -100, w: 200, h: 150 }, board)).toEqual({ x: -15, y: -15, w: 200, h: 150 });
    expect(clampView({ x: 500, y: 500, w: 200, h: 150 }, board)).toEqual({ x: 215, y: 165, w: 200, h: 150 });
  });
  test("zoom keeps the pointer's point still", () => {
    const v = centeredView(board, area, 1), z = zoomAt(v, board, area, 2, .4, .6);
    expect(z.x + .4 * z.w).toBeCloseTo(v.x + .4 * v.w);
    expect(z.y + .6 * z.h).toBeCloseTo(v.y + .6 * v.h);
  });
  test("drag threshold and follow", () => {
    expect(isDrag(3, 4)).toBe(false); expect(isDrag(6, 1)).toBe(true);
    expect(follow({ x: 0, y: 0, w: 200, h: 150 }, board, 250, 160).x).toBe(80);
  });
  test("glide runs from the view to the target and stops there", () => {
    const a = { x: 0, y: 0, w: 200, h: 150 }, b = { x: 80, y: 40, w: 200, h: 150 };
    expect(between(a, b, 0)).toEqual(a);
    expect(between(a, b, 1)).toEqual(b);
    expect(between(a, b, 2)).toEqual(b);
    const mid = between(a, b, .5);
    expect(mid.x).toBeGreaterThan(40); expect(mid.x).toBeLessThan(80);
  });
});
