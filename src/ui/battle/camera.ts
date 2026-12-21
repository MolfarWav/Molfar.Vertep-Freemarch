export interface Rect { x: number; y: number; w: number; h: number }
export const STEPS = [1, 1.25, 1.5, 1.75, 2];
export const isDrag = (dx: number, dy: number) => Math.hypot(dx, dy) > 6;
export function fitScale(board: Rect, area: { w: number; h: number }) {
  return Math.min(area.w / board.w, area.h / board.h);
}
export function fillZoom(board: Rect, area: { w: number; h: number }) {
  return Math.min(1.5, Math.max(area.w / board.w, area.h / board.h) / fitScale(board, area));
}
// The opening view fills the area, but at the sides it crops only the table around the hexes, never the hexes:
// the two forces stand at the left and right edges. `keep` is the width of the hexes.
export function startZoom(board: Rect, area: { w: number; h: number }, keep: number) {
  return Math.max(1, Math.min(fillZoom(board, area), area.w / (fitScale(board, area) * keep)));
}
export function viewSize(board: Rect, area: { w: number; h: number }, zoom: number) {
  const scale = fitScale(board, area) * zoom;
  return { w: area.w / scale, h: area.h / scale };
}
export function clampView(view: Rect, board: Rect, margin = 15): Rect {
  const clamp = (n: number, lo: number, hi: number) => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, n));
  return { ...view, x: clamp(view.x, board.x - margin, board.x + board.w + margin - view.w), y: clamp(view.y, board.y - margin, board.y + board.h + margin - view.h) };
}
export function centeredView(board: Rect, area: { w: number; h: number }, zoom: number): Rect {
  const size = viewSize(board, area, zoom);
  return clampView({ ...size, x: board.x + (board.w - size.w) / 2, y: board.y + (board.h - size.h) / 2 }, board);
}
export function zoomAt(view: Rect, board: Rect, area: { w: number; h: number }, zoom: number, px: number, py: number): Rect {
  const size = viewSize(board, area, zoom);
  return clampView({ ...size, x: view.x + px * (view.w - size.w), y: view.y + py * (view.h - size.h) }, board);
}
export function follow(view: Rect, board: Rect, x: number, y: number): Rect {
  const margin = 30;
  const dx = x < view.x + margin ? x - view.x - margin : x > view.x + view.w - margin ? x - (view.x + view.w - margin) : 0;
  const dy = y < view.y + margin ? y - view.y - margin : y > view.y + view.h - margin ? y - (view.y + view.h - margin) : 0;
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, board);
}
export const GLIDE_MS = 260;
// A view between two views, eased out (fast start, soft stop); k runs 0..1.
export function between(from: Rect, to: Rect, k: number): Rect {
  const t = Math.max(0, Math.min(1, k)), e = 1 - (1 - t) ** 3;
  return { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, w: from.w + (to.w - from.w) * e, h: from.h + (to.h - from.h) * e };
}
