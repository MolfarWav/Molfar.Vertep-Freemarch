// The isometric diorama of one quarter (style A). Copied from the design mock, the mock the look was agreed on: the 2:1 grid, ground painted
// once, painter's order, see-through occluders, walls, towers, gate houses and the code-drawn buildings that stand in
// when there is no picture. Changed: pictures and the plan come in as arguments, and the townsfolk count by the hour.
// Nothing here touches the page when the module is imported, so tests can build a scene.
import { WALKER_KINDS } from "@/shared/land.js";
import { findPath, makeRnd, T } from "@/shared/town.js";
import { PARTY, depthSort, disc, label, line, miniature, packSprite, pattern, poly, shade, sprite, standee } from "./paint.js";

export const HW = 20, HH = 10;
const RES = 2;
// world pixels per battle-board unit: a party miniature about as tall as the townsfolk
const MINI = 0.8;
export const P = (x, y, z = 0) => [(x - y) * HW, (x + y) * HH - z];
const ROOF = { tile: "#a94b30", slate: "#53607a", thatch: "#bd9a4e", wood: "#79583a" };
const PLASTER = ["#e2cfa2", "#d8bd8e", "#cfc3a8", "#e6d6b4"];
// kinds too common to wear a name
const UNNAMED = ["house", "cottage", "barn", "farmhouse", "hayloft", "coop"];

function ground(plan, art) {
  const wpx = (plan.w + plan.h) * HW, hpx = (plan.w + plan.h) * HH;
  const c = document.createElement("canvas");
  c.width = (wpx + 40) * RES;
  c.height = (hpx + 70) * RES;
  const g = c.getContext("2d");
  const ox = plan.h * HW + 20, oy = 20;
  g.scale(RES, RES);
  g.translate(ox, oy);
  // the slab under the board
  const A = P(0, 0), B = P(plan.w, 0), C = P(plan.w, plan.h), D = P(0, plan.h);
  poly(g, [A, B, C, D].map(([x, y]) => [x + 10, y + 34]), "rgba(0,0,0,.4)");
  poly(g, [D, C, [C[0], C[1] + 22], [D[0], D[1] + 22]], "#6a4424", "#2a180b", 1.5);
  poly(g, [C, B, [B[0], B[1] + 22], [C[0], C[1] + 22]], "#4d2f18", "#2a180b", 1.5);
  g.save();
  g.transform(HW, HH, -HW, HH, 0, 0);
  g.beginPath();
  g.rect(0, 0, plan.w, plan.h);
  g.clip();
  g.fillStyle = pattern(g, art, "grass", 6);
  g.fillRect(0, 0, plan.w, plan.h);
  const cells = (types, fn) => {
    for (let y = 0; y < plan.h; y++) for (let x = 0; x < plan.w; x++) if (types.includes(plan.grid[y][x])) fn(x, y);
  };
  const blobs = (types, radius, fill) => {
    g.beginPath();
    cells(types, (x, y) => { g.moveTo(x + 0.5 + radius, y + 0.5); g.arc(x + 0.5, y + 0.5, radius, 0, Math.PI * 2); });
    g.fillStyle = fill;
    g.fill();
  };
  for (const f of plan.fields) {
    g.fillStyle = pattern(g, art, ["wheat", "furrow", "crop"][f.crop], 4);
    g.fillRect(f.x + 0.2, f.y + 0.2, f.w - 0.4, f.h - 0.4);
    g.strokeStyle = "#5a4020";
    g.lineWidth = 0.12;
    g.strokeRect(f.x + 0.2, f.y + 0.2, f.w - 0.4, f.h - 0.4);
  }
  blobs([T.ROAD, T.BRIDGE, T.GATE], 0.9, "rgba(88,62,30,.55)");
  blobs([T.ROAD, T.GATE], 0.74, pattern(g, art, "dirt", 7));
  blobs([T.SQUARE], 0.95, "rgba(60,45,30,.6)");
  blobs([T.SQUARE], 0.8, pattern(g, art, "cobble", 5));
  blobs([T.WATER, T.BRIDGE], 1.0, "#6b5a38");
  blobs([T.WATER, T.BRIDGE], 0.82, "#2f5a7a");
  blobs([T.WATER, T.BRIDGE], 0.7, pattern(g, art, "water", 8));
  for (const f of plan.fences) {
    g.fillStyle = pattern(g, art, "furrow", 3);
    g.fillRect(f.x, f.y, f.w, f.h);
    for (let y = f.y; y < f.y + f.h; y++) for (let x = f.x; x < f.x + f.w; x++) {
      disc(g, x + 0.3, y + 0.5, 0.2, 0.2, ["#6f9a3c", "#8ab04a", "#4f7f36"][f.crop]);
      disc(g, x + 0.75, y + 0.5, 0.18, 0.18, ["#85ad48", "#c5713a", "#6b9440"][f.crop]);
    }
  }
  g.restore();
  // bridges stand a little above the water
  cells([T.BRIDGE], (x, y) => {
    const top = [P(x - 0.15, y - 0.15, 6), P(x + 1.15, y - 0.15, 6), P(x + 1.15, y + 1.15, 6), P(x - 0.15, y + 1.15, 6)];
    poly(g, top.map(([a, b]) => [a, b + 6]), "#4a3622");
    poly(g, top, "#a38358", "#5a4126");
    line(g, [P(x + 0.5, y - 0.1, 6), P(x + 0.5, y + 1.1, 6)], "#6f5330", 1);
  });
  return { c, ox, oy };
}

function box(ctx, x, y, w, d, h, side, front, top, z = 0) {
  const B = P(x + w, y, z), C = P(x + w, y + d, z), D = P(x, y + d, z);
  const A1 = P(x, y, z + h), B1 = P(x + w, y, z + h), C1 = P(x + w, y + d, z + h), D1 = P(x, y + d, z + h);
  poly(ctx, [D, C, C1, D1], front, "#2c2014", 0.8);
  poly(ctx, [C, B, B1, C1], side, "#2c2014", 0.8);
  if (top) poly(ctx, [A1, B1, C1, D1], top, "#2c2014", 0.8);
}
// a point on the south face (t along it) or the east face, at height z
const onSouth = (b, t, z) => P(b.x + t * b.w, b.y + b.d, z);
const onEast = (b, t, z) => P(b.x + b.w, b.y + b.d - t * b.d, z);
function opening(ctx, at, b, t0, t1, z0, z1, fill, stroke = "#3a2814") {
  poly(ctx, [at(b, t0, z0), at(b, t1, z0), at(b, t1, z1), at(b, t0, z1)], fill, stroke, 1);
}
function slope(ctx, e0, e1, r1, r0, colour, thatch) {
  poly(ctx, [e0, e1, r1, r0], colour, shade(colour, -0.55), 1);
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let i = 1; i < 6; i++) line(ctx, [mix(e0, r0, i / 6), mix(e1, r1, i / 6)], shade(colour, i % 2 ? -0.28 : 0.16), thatch ? 1.6 : 1);
}

function keep(ctx, b) {
  const h = 58;
  box(ctx, b.x + 0.6, b.y + 0.6, b.w - 1.2, b.d - 1.2, h, "#7d7568", "#a29a88", "#b6ae9a");
  const corners = [[b.x, b.y], [b.x + b.w - 1.6, b.y], [b.x, b.y + b.d - 1.6], [b.x + b.w - 1.6, b.y + b.d - 1.6]];
  const turret = ([x, y]) => tower(ctx, { x: x + 0.4, y: y + 0.4 });
  corners.slice(0, 3).forEach(turret);
  const mx = b.x + b.w / 2 - 1.5, my = b.y + b.d / 2 - 1.5;
  box(ctx, mx, my, 3, 3, 52, "#7d7568", "#a29a88", null, h);
  const apex = P(mx + 1.5, my + 1.5, h + 108);
  poly(ctx, [P(mx - 0.3, my + 3.3, h + 52), P(mx + 3.3, my + 3.3, h + 52), apex], "#53607a", "#26303f");
  poly(ctx, [P(mx + 3.3, my + 3.3, h + 52), P(mx + 3.3, my - 0.3, h + 52), apex], "#3d4759", "#26303f");
  line(ctx, [apex, [apex[0], apex[1] - 18]], "#3a2814", 2);
  poly(ctx, [[apex[0], apex[1] - 18], [apex[0] + 20, apex[1] - 13], [apex[0], apex[1] - 8]], "#c6392d", "#4d1d12");
  turret(corners[3]);
  opening(ctx, onSouth, { x: b.x + 0.6, y: b.y + 0.6, w: b.w - 1.2, d: b.d - 1.2 }, 0.42, 0.58, 0, 28, "#4a2f18", "#1d1208");
}

const pictured = (art, b) => b.art !== null && b.art !== undefined && !!art.pack.sprites[b.art] && !!art.images[art.pack.sprites[b.art].from];
// fitted to the footprint, but never far from the pack's own scale, so doors stay one size
function scaleOf(art, b) {
  const s = art.pack.sprites[b.art], own = s.k * (b.kind === "keep" ? 1.5 : 1);
  return Math.max(own * 0.9, Math.min(own * 1.12, ((b.w + b.d) * HW) / (s.a + s.b)));
}
// how high a building reaches above the middle of its ground
function heightOf(art, b) {
  if (pictured(art, b)) { const s = art.pack.sprites[b.art]; return (s.fy - (s.sl * s.a + s.sr * s.b) / 2) * scaleOf(art, b); }
  return b.kind === "keep" ? 180 : b.kind === "tower" ? 96 : b.floors * 15 + 50;
}

const picture = (art, kind) => art.pack.sprites.findIndex((s) => s.kind === kind && art.images[s.from]);
// one cell of wall cut out of the long wall picture: along y as drawn, along x mirrored
// The H sheets' wall is drawn at 0.24; a wall from the 4 by 4 sheets is drawn as tall as that one (66 world
// pixels from its front foot), and its strip is taken from its middle, since those pieces are shorter.
function wallStrip(ctx, art, i, x, y, alongX) {
  const s = art.pack.sprites[i], h = /^H\d/.test(s.sheet || s.from);
  const scale = h ? 0.24 : 66 / s.fy, len = HW / scale, off = h ? len * 1.5 : Math.max(0, (s.b - len) / 2);
  const [px, py] = P(x + 1, y + 1);
  ctx.save();
  ctx.translate(px, py);
  if (alongX) ctx.scale(-1, 1);
  ctx.transform(1, s.sr - 0.5, 0, 1, 0, 0); // the picture's edge is not exactly 2:1
  ctx.drawImage(art.images[s.from], s.x + s.fx + off, s.y, len + 3, s.h, 0, -(s.fy - s.sr * off) * scale, (len + 3) * scale, s.h * scale);
  ctx.restore();
}
// A strip of cell (x, y) runs from that cell's front corner to the one of the cell before it (north along y, west along
// x), so the wall is the line through the front corners: one strip for each pair of neighbouring cells, and a corner has
// no stubs sticking out. A cell also draws the strip of a neighbour behind it that draws none (a tower's, a gate's).
function wallStrips(plan, x, y, drawn, wall) {
  const out = [];
  if (wall(x, y - 1)) out.push([x, y, false]);
  if (wall(x - 1, y)) out.push([x, y, true]);
  if (wall(x, y + 1) && !drawn(x, y + 1)) out.push([x, y + 1, false]);
  if (wall(x + 1, y) && !drawn(x + 1, y)) out.push([x + 1, y, true]);
  return out.length ? out : [[x, y, true]];
}
function pictureTower(ctx, art, i, t) {
  const s = art.pack.sprites[i];
  const [x, y] = P(t.x + 0.5, t.y + 0.5);
  packSprite(ctx, art, i, x, y, (t.gate ? 3.9 : 3.2) * HW / (s.a + s.b), false);
}

function house(ctx, art, raw) {
  if (pictured(art, raw)) {
    const [x, y] = P(raw.x + raw.w / 2, raw.y + raw.d / 2);
    packSprite(ctx, art, raw.art, x, y, scaleOf(art, raw), raw.face === "e" || raw.face === "w");
    return;
  }
  if (raw.kind === "keep") { keep(ctx, raw); return; }
  if (raw.kind === "tower") { tower(ctx, { x: raw.x + 0.4, y: raw.y + 0.4 }); return; }
  const b = { ...raw, x: raw.x + 0.1, y: raw.y + 0.1, w: raw.w - 0.2, d: raw.d - 0.2 };
  const wall = b.floors * 15 + 6;
  const alongX = b.w >= b.d;
  const rise = Math.min(b.w, b.d) * 8 + (b.roof === "thatch" ? 8 : 4);
  const planked = b.kind === "barn" || b.kind === "workshop" || b.kind === "barracks";
  const plaster = b.kind === "chapel" ? "#d9d3c4" : planked ? "#9b7446" : b.kind === "smithy" ? "#9d9488" : PLASTER[b.tone];
  const roof = ROOF[b.roof];
  poly(ctx, [P(b.x, b.y + b.d), P(b.x + b.w, b.y + b.d), P(b.x + b.w + 1.1, b.y + b.d - 0.4), P(b.x + b.w + 1.1, b.y - 0.3), P(b.x + b.w, b.y)], "rgba(20,14,6,.3)");
  const o = 0.28; // eaves
  const eave = wall - 2;
  if (alongX) {
    const r0 = P(b.x - o, b.y + b.d / 2, wall + rise), r1 = P(b.x + b.w + o, b.y + b.d / 2, wall + rise);
    slope(ctx, P(b.x - o, b.y - o, eave), P(b.x + b.w + o, b.y - o, eave), r1, r0, shade(roof, -0.25), b.roof === "thatch");
    box(ctx, b.x, b.y, b.w, b.d, wall, shade(plaster, -0.28), plaster, null);
    poly(ctx, [P(b.x + b.w, b.y, wall), P(b.x + b.w, b.y + b.d, wall), P(b.x + b.w, b.y + b.d / 2, wall + rise)], shade(plaster, -0.28), "#2c2014");
    line(ctx, [P(b.x + b.w, b.y + b.d / 2, wall), P(b.x + b.w, b.y + b.d / 2, wall + rise - 2)], "#4c321a", 2);
  } else {
    const r0 = P(b.x + b.w / 2, b.y - o, wall + rise), r1 = P(b.x + b.w / 2, b.y + b.d + o, wall + rise);
    slope(ctx, P(b.x - o, b.y - o, eave), P(b.x - o, b.y + b.d + o, eave), r1, r0, roof, b.roof === "thatch");
    box(ctx, b.x, b.y, b.w, b.d, wall, shade(plaster, -0.28), plaster, null);
    poly(ctx, [P(b.x, b.y + b.d, wall), P(b.x + b.w, b.y + b.d, wall), P(b.x + b.w / 2, b.y + b.d, wall + rise)], plaster, "#2c2014");
    line(ctx, [P(b.x + b.w / 2, b.y + b.d, wall), P(b.x + b.w / 2, b.y + b.d, wall + rise - 2)], "#4c321a", 2);
  }
  // stone footing and timber frame
  for (const at of [onSouth, onEast]) {
    const tone = at === onSouth ? 0 : -0.28;
    opening(ctx, at, b, 0, 1, 0, 5, shade("#8d8577", tone));
    if (b.kind !== "chapel" && !planked) {
      for (let i = 0; i <= 3; i++) line(ctx, [at(b, i / 3, 5), at(b, i / 3, wall)], "#4c321a", 1.8);
      for (let f = 1; f <= b.floors; f++) line(ctx, [at(b, 0, f * 15 + 5), at(b, 1, f * 15 + 5)], "#4c321a", 2);
    }
    if (planked) for (let i = 1; i < 9; i++) line(ctx, [at(b, i / 9, 5), at(b, i / 9, wall)], shade("#6c4d2c", tone), 1);
    for (let f = 0; f < b.floors; f++) for (const t of [0.17, 0.83]) {
      if (b.kind === "barn") continue;
      if (b.kind === "workshop" && t > 0.5) continue;
      const z = f * 15 + 11;
      opening(ctx, at, b, t - 0.09, t + 0.09, z, z + 8, (b.seed + f + Math.round(t * 9)) % 3 ? "#f3c25a" : "#5d6f7c");
    }
  }
  const doorAt = b.face === "e" ? onEast : onSouth;
  const wide = b.kind === "barn" ? 0.24 : 0.12;
  opening(ctx, doorAt, b, 0.5 - wide, 0.5 + wide, 0, 15, "#5a3a1e", "#26180a");
  if (alongX) {
    slope(ctx, P(b.x - o, b.y + b.d + o, eave), P(b.x + b.w + o, b.y + b.d + o, eave), P(b.x + b.w + o, b.y + b.d / 2, wall + rise), P(b.x - o, b.y + b.d / 2, wall + rise), roof, b.roof === "thatch");
  } else {
    slope(ctx, P(b.x + b.w + o, b.y - o, eave), P(b.x + b.w + o, b.y + b.d + o, eave), P(b.x + b.w / 2, b.y + b.d + o, wall + rise), P(b.x + b.w / 2, b.y - o, wall + rise), shade(roof, -0.18), b.roof === "thatch");
  }
  if (b.kind !== "barn" && b.kind !== "chapel") {
    const cx = b.x + b.w * (alongX ? 0.22 : 0.4), cy = b.y + b.d * (alongX ? 0.4 : 0.2);
    box(ctx, cx, cy, 0.4, 0.4, 16, "#6f675c", "#8d8577", "#3d372f", wall + rise - 14);
    const [sx, sy] = P(cx + 0.2, cy + 0.2, wall + rise + 6);
    disc(ctx, sx + 3, sy - 4, 5, 4, "rgba(235,232,222,.55)");
    disc(ctx, sx + 9, sy - 11, 7, 5, "rgba(235,232,222,.35)");
  }
  if (b.kind === "chapel") {
    const tx = b.x + b.w / 2 - 0.55, ty = b.y + 0.1;
    box(ctx, tx, ty, 1.1, 1.1, 34, "#b7b0a0", "#d9d3c4", null, wall + 4);
    const apex = P(tx + 0.55, ty + 0.55, wall + 74);
    poly(ctx, [P(tx - 0.1, ty + 1.2, wall + 38), P(tx + 1.2, ty + 1.2, wall + 38), apex], "#53607a", "#26303f");
    poly(ctx, [P(tx + 1.2, ty + 1.2, wall + 38), P(tx + 1.2, ty - 0.1, wall + 38), apex], "#3d4759", "#26303f");
    line(ctx, [apex, [apex[0], apex[1] - 12]], "#e8c96a", 2.2);
    line(ctx, [[apex[0] - 4, apex[1] - 8], [apex[0] + 4, apex[1] - 8]], "#e8c96a", 2.2);
  }
  if (b.kind === "guild") for (const t of [0.3, 0.7]) {
    const [x, y] = onSouth(b, t, wall - 6);
    poly(ctx, [[x - 5, y], [x + 5, y + 5], [x + 5, y + 27], [x, y + 21], [x - 5, y + 22]], "#5b3f8c", "#e8c96a", 1.2);
  }
  if (b.kind === "inn") {
    const [x, y] = onSouth(b, 0.82, 27);
    line(ctx, [[x, y], [x - 12, y + 6]], "#3a2814", 2);
    disc(ctx, x - 13, y + 14, 8, 8, "#e8c96a");
    ctx.fillStyle = "#5a3a1e";
    ctx.fillRect(x - 17, y + 11, 6, 7);
    ctx.strokeStyle = "#5a3a1e";
    ctx.strokeRect(x - 11, y + 12, 3, 4);
  }
  if (b.kind === "mill") {
    const [x, y] = onEast(b, 0.5, 16);
    ctx.save();
    ctx.translate(x + 7, y + 3);
    ctx.transform(1, -0.5, 0, 1, 0, 0);
    ctx.strokeStyle = "#4a3018";
    ctx.lineWidth = 3;
    for (const rad of [19, 13]) { ctx.beginPath(); ctx.arc(0, 0, rad, 0, 7); ctx.stroke(); }
    for (let i = 0; i < 8; i++) line(ctx, [[0, 0], [Math.cos(i * 0.785) * 22, Math.sin(i * 0.785) * 22]], "#6b4626", 2.4);
    ctx.restore();
  }
}

function wallBlock(ctx, x, y) {
  box(ctx, x, y, 1, 1, 30, "#776f63", "#98907f", "#b6ae9a");
  for (const z of [10, 20]) line(ctx, [P(x, y + 1, z), P(x + 1, y + 1, z), P(x + 1, y, z)], "#5d564b", 0.8);
  box(ctx, x + 0.25, y + 0.25, 0.5, 0.5, 8, "#776f63", "#a49c8a", "#c1b9a5", 30);
}
function tower(ctx, t) {
  const x = t.x - 0.4, y = t.y - 0.4, h = t.gate ? 62 : 48;
  box(ctx, x, y, 1.8, 1.8, h, "#7d7568", "#a29a88", null);
  for (const z of [12, 24, 36]) line(ctx, [P(x, y + 1.8, z), P(x + 1.8, y + 1.8, z), P(x + 1.8, y, z)], "#5d564b", 0.8);
  opening(ctx, onSouth, { x, y, w: 1.8, d: 1.8 }, 0.4, 0.6, h - 20, h - 10, "#2c2418");
  const apex = P(x + 0.9, y + 0.9, h + 34);
  poly(ctx, [P(x - 0.3, y - 0.3, h), P(x - 0.3, y + 2.1, h), apex], "#8f3c28", "#4d1d12");
  poly(ctx, [P(x - 0.3, y + 2.1, h), P(x + 2.1, y + 2.1, h), apex], "#b6533a", "#4d1d12");
  poly(ctx, [P(x + 2.1, y + 2.1, h), P(x + 2.1, y - 0.3, h), apex], "#8f3c28", "#4d1d12");
  if (t.gate) {
    line(ctx, [apex, [apex[0], apex[1] - 16]], "#3a2814", 1.6);
    poly(ctx, [[apex[0], apex[1] - 16], [apex[0] + 16, apex[1] - 12], [apex[0], apex[1] - 8]], "#c6392d", "#4d1d12");
  }
}
function fenceBit(ctx, a, b) {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const z of [5, 10]) line(ctx, [P(a[0], a[1], z), P(b[0], b[1], z)], "#8a6436", 2);
  for (const [x, y] of [a, m]) line(ctx, [P(x, y, 0), P(x, y, 13)], "#5d4122", 2.6);
}
const SIZE = { barrel: 30, crate: 28, cart: 44, wagon: 52, hay: 38, sacks: 28, rock: 30, log: 42, stump: 28, bush: 32, trough: 36, grave: 26, shrine: 28, stall: 52, well: 48, signpost: 36 };

// townsfolk: each walks to and fro along one stretch of street. They block nothing; a tap on one starts a talk, and a
// figure keeps its number (`i`) from day to day, so it is the same person.
//
// Which figurine a figure wears must not move when the pack grows. One draw per figure, as ever, so every path
// stays where it was; the draw picks a trade from the CLOSED list of trades (`FOLK_KINDS`, not from what the pack holds) and
// a variant of that trade. A person already met (`kept`, figure number -> `{ kind, fig }`) keeps their own trade and, while
// the pack still has it, their own figurine.
const KINDS = [...WALKER_KINDS].sort();
/** `<sheet>|<x>|<y>`: a copy of `spriteKey` of the town plugin (this repository); the key a person's figurine is saved by. */
export const spriteKey = (s) => `${s.sheet || s.from}|${s.x}|${s.y}`;
function figureFor(u, byKind, held, sprites) {
  if (held && held.fig) {
    const i = sprites.findIndex((s) => spriteKey(s) === held.fig);
    if (i >= 0) return i;
  }
  let kind = held && byKind.has(held.kind) ? held.kind : null;
  const x = u * KINDS.length, start = Math.floor(x) % KINDS.length;
  for (let j = 0; !kind && j < KINDS.length; j++) if (byKind.has(KINDS[(start + j) % KINDS.length])) kind = KINDS[(start + j) % KINDS.length];
  if (!kind) return [...byKind.values()][0][0]; // a pack whose trades are none of the closed list: its first figure
  const list = byKind.get(kind);
  return list[Math.floor((x - Math.floor(x)) * list.length) % list.length];
}
export function townsfolk(plan, art, wanted, kept = {}) {
  const sprites = art.pack.sprites;
  const byKind = new Map();
  sprites.forEach((s, i) => { if (s.kind.startsWith("folk-")) byKind.set(s.kind.slice(5), [...(byKind.get(s.kind.slice(5)) || []), i]); });
  const r = makeRnd(plan.seed + "|folk");
  const streets = [];
  for (let y = 1; y < plan.h - 1; y++) for (let x = 1; x < plan.w - 1; x++) if (plan.grid[y][x] === T.ROAD || plan.grid[y][x] === T.SQUARE) streets.push([x, y]);
  const folk = [];
  if (!streets.length) return folk;
  for (let tries = 0; folk.length < wanted && tries < wanted * 6; tries++) {
    const from = r.pick(streets);
    const near = streets.filter(([x, y]) => { const d = Math.abs(x - from[0]) + Math.abs(y - from[1]); return d > 2 && d < 10; });
    if (!near.length) continue;
    const path = [from, ...findPath(plan, from, r.pick(near))];
    if (path.length < 3) continue;
    folk.push({ i: folk.length, path, sprite: byKind.size ? figureFor(r(), byKind, kept[folk.length], sprites) : -1, speed: 0.5 + r() * 0.5, offset: r() * 100, jx: (r() - 0.5) * 0.5, jy: (r() - 0.5) * 0.5 });
  }
  return folk;
}
// where someone is at a given second: along the path, a pause, back again, a pause
function whereAt(f, seconds) {
  const length = f.path.length - 1, walkTime = length / f.speed, rest = 3;
  let t = (seconds + f.offset) % (2 * (walkTime + rest));
  const back = t > walkTime + rest;
  if (back) t -= walkTime + rest;
  const done = Math.min(length, t * f.speed), at = back ? length - done : done;
  const i = Math.min(length - 1, Math.floor(at)), part = at - i, a = f.path[i], b = f.path[i + 1];
  // facing: left or right on screen, which in this view follows x - y
  const heading = (b[0] - b[1] - a[0] + a[1]) * (back ? -1 : 1);
  return { x: a[0] + (b[0] - a[0]) * part + f.jx, y: a[1] + (b[1] - a[1]) * part + f.jy, left: heading < 0, sprite: f.sprite, folk: true };
}
/** The figure under this point of the board, or null; `reach` is a finger's half width in world pixels. */
export function hitFolk(scene, wx, wy, time, away, reach) {
  const { art, folk } = scene;
  let best = null;
  for (const f of folk) {
    if (away?.has(f.i)) continue;
    const at = whereAt(f, time / 1000);
    const [x, y] = P(at.x + 0.5, at.y + 0.5);
    const s = f.sprite < 0 ? null : art.pack.sprites[f.sprite];
    const w = s ? s.w * s.k * 1.2 : 8, h = s ? s.h * s.k * 1.2 : 17;
    if (Math.abs(wx - x) > Math.max(reach, w / 2) || wy > y + reach / 2 || wy < y - Math.max(h, reach)) continue;
    if (!best || at.x + at.y > best.depth) best = { i: f.i, kind: s ? s.kind.replace("folk-", "") : "man", fig: s ? spriteKey(s) : null, sexes: s?.sexes, old: s?.old, depth: at.x + at.y };
  }
  return best && { i: best.i, kind: best.kind, fig: best.fig, sexes: best.sexes, old: best.old };
}

// a gate's house spans the wall; the wall pieces and towers it covers are left out
function gatehouses(plan, art) {
  if (picture(art, "gatehouse") < 0 || !plan.towers.some((t) => t.gate)) return [];
  const out = [];
  for (const g of plan.gates) {
    const [sheet, arch] = art.pack.gates[g.quarter ? "passage" : "road"];
    const i = art.pack.sprites.findIndex((s) => s.kind === "gatehouse" && s.sheet === sheet);
    if (!g.cells.length || i < 0) continue;
    const s = art.pack.sprites[i];
    const long = Math.round((s.b * s.k) / HW), thick = 2;
    const mx = g.cells.reduce((sum, c) => sum + c[0], 0) / g.cells.length + 0.5;
    const my = g.cells.reduce((sum, c) => sum + c[1], 0) / g.cells.length + 0.5;
    const alongY = g.side === "w" || g.side === "e";
    const x = alongY ? mx - thick / 2 : mx + arch * long - long, y = alongY ? my + arch * long - long : my - thick / 2;
    out.push({ x, y, w: alongY ? thick : long, d: alongY ? long : thick, i, mirrored: !alongY });
  }
  return out;
}

/** Everything that stands on the ground, farthest first. `total` is how many there were before sorting. */
export function scenery(plan, art) {
  const items = [];
  const add = (x, y, w, d, draw, extra) => items.push({ x, y, w, d, draw, ...extra });
  for (const b of plan.buildings) add(b.x, b.y, b.w, b.d, (g) => house(g, art, b), { b, tall: heightOf(art, b) });
  const gates = gatehouses(plan, art);
  const covered = (x, y) => gates.some((h) => x + 0.5 > h.x - 0.3 && x + 0.5 < h.x + h.w + 0.3 && y + 0.5 > h.y - 0.3 && y + 0.5 < h.y + h.d + 0.3);
  for (const h of gates) add(h.x, h.y, h.w, h.d, (g) => {
    const [x, y] = P(h.x + h.w / 2, h.y + h.d / 2);
    packSprite(g, art, h.i, x, y, art.pack.sprites[h.i].k, h.mirrored);
  }, { tall: 150 });
  // only a tower that is drawn takes a wall cell's place: the ones a gate house hides leave no hole beside it
  const standing = plan.towers.filter((t) => !covered(t.x, t.y));
  const drawn = (x, y) => plan.grid[y]?.[x] === T.WALL && !covered(x, y) && !standing.some((t) => t.x === x && t.y === y);
  const wall = (x, y) => plan.grid[y]?.[x] === T.WALL || (plan.grid[y]?.[x] === T.GATE && covered(x, y));
  for (let y = 0; y < plan.h; y++) for (let x = 0; x < plan.w; x++) if (drawn(x, y)) {
    const strips = wallStrips(plan, x, y, drawn, wall);
    add(x, y, 1, 1, (g) => { const i = picture(art, "wall"); if (i < 0) wallBlock(g, x, y); else for (const [sx, sy, alongX] of strips) wallStrip(g, art, i, sx, sy, alongX); }, { tall: 44 });
  }
  for (const t of standing) add(t.x - 0.4, t.y - 0.4, 1.8, 1.8, (g) => { const w = picture(art, "walltower"), i = w < 0 ? picture(art, "tower") : w; if (i < 0) tower(g, t); else pictureTower(g, art, i, t); }, { tall: 120 });
  for (const t of plan.trees) add(t.x, t.y, 1, 1, (g) => {
    const [x, y] = P(t.x + 0.5 + t.jx, t.y + 0.5 + t.jy);
    sprite(g, art, t.kind, x, y + 3, (t.kind === "bush" ? 36 : 64) * t.size);
  }, { tall: t.kind === "bush" ? 24 : 56 });
  for (const p of plan.props) add(p.x, p.y, 1, 1, (g) => {
    const [x, y] = P(p.x + 0.5, p.y + 0.5);
    const own = p.name === "stall" || p.name === "well"
      ? art.pack.sprites.map((s, i) => i).filter((i) => art.pack.sprites[i].kind === p.name && art.images[art.pack.sprites[i].from]) : [];
    if (own.length) {
      const i = own[(p.x + p.y) % own.length], s = art.pack.sprites[i];
      packSprite(g, art, i, x, y, (p.name === "well" ? 44 : 56) / (s.a + s.b), false);
    } else sprite(g, art, p.name, x, y + 4, SIZE[p.name] || 30);
  }, { tall: 24 });
  for (const f of plan.fences) {
    for (let i = 0; i < f.w; i++) {
      const x = f.x + i;
      add(x, f.y - 0.01, 1, 0.01, (g) => fenceBit(g, [x, f.y], [x + 1, f.y]), { tall: 14 });
      if (i !== Math.floor(f.w / 2)) add(x, f.y + f.h, 1, 0.01, (g) => fenceBit(g, [x, f.y + f.h], [x + 1, f.y + f.h]), { tall: 14 });
    }
    for (let i = 0; i < f.h; i++) for (const x of [f.x, f.x + f.w]) add(x - (x === f.x ? 0.01 : 0), f.y + i, 0.01, 1, (g) => fenceBit(g, [x, f.y + i], [x, f.y + i + 1]), { tall: 14 });
  }
  return depthSort(items, (i) => [(i.x - i.y - i.d) * HW, (i.x + i.w - i.y) * HW]);
}

/** A quarter ready to draw: its ground painted once, what stands on it in order, and who walks there. */
export const prepare = (plan, art, wanted, kept) => ({ plan, art, ground: ground(plan, art), items: scenery(plan, art), folk: townsfolk(plan, art, wanted, kept) });

export const bounds = (plan) => ({ x: -plan.h * HW - 10, y: -60, w: (plan.w + plan.h) * HW + 20, h: (plan.w + plan.h) * HH + 100 });
export const toWorld = (cx, cy) => P(cx, cy);
export const toCell = (wx, wy) => [Math.floor((wy / HH + wx / HW) / 2), Math.floor((wy / HH - wx / HW) / 2)];
/** The building drawn nearest to the viewer under a point, roofs included. */
export function hit(scene, wx, wy) {
  for (let i = scene.items.length - 1; i >= 0; i--) {
    const it = scene.items[i];
    if (!it.b) continue;
    for (let z = 0; z <= it.tall - 20; z += 6) {
      const x = (wx / HW + (wy + z) / HH) / 2, y = ((wy + z) / HH - wx / HW) / 2;
      if (x >= it.x && x < it.x + it.w && y >= it.y && y < it.y + it.d) return it.b;
    }
  }
  return null;
}
/** Where the sign of a gate hangs, kept inside the board. */
export function signAt(plan, gate) {
  const [x, y] = toWorld(gate.x + 0.5, gate.y + 0.5);
  const b = bounds(plan);
  return [Math.max(b.x + 60, Math.min(b.x + b.w - 60, x)), y - 88];
}

/** `view`: members [{x, y}] (the leader first), time in ms, target cell or null, name(building), labelSize (world px, default 11). */
export function draw(ctx, scene, view) {
  const { plan, art, ground: gr, items, folk } = scene;
  ctx.drawImage(gr.c, -gr.ox, -gr.oy, gr.c.width / RES, gr.c.height / RES);
  const members = view.members.map((m, i) => ({ ...m, i }));
  // the party and the townsfolk, farthest first, slipped in between the buildings
  const drawMember = (m) => {
    const [x, y] = P(m.x + 0.5, m.y + 0.5);
    if (!m.folk) {
      const look = view.looks?.[m.i], colour = PARTY[m.i % PARTY.length];
      if (look) miniature(ctx, look.img, look.art, x, y, colour, MINI);
      else standee(ctx, x, y, colour, m.i, 1.15);
      return;
    }
    // without pictures a townsman is a small pawn
    if (m.sprite < 0 || !art.images[art.pack.sprites[m.sprite].from]) { disc(ctx, x, y, 5, 2.5, "rgba(0,0,0,.3)"); line(ctx, [[x, y - 3], [x, y - 11]], "#6b5334", 5); disc(ctx, x, y - 14, 3, 3, "#e2c9a0"); return; }
    packSprite(ctx, art, m.sprite, x, y, art.pack.sprites[m.sprite].k * 1.2, m.left);
  };
  const now = (view.time || 0) / 1000;
  const waiting = [...members, ...folk.filter((f) => !view.away?.has(f.i)).map((f) => whereAt(f, now))].sort((a, b) => a.x + a.y - b.x - b.y);
  const lead = view.members[0];
  const [lx, ly] = P(lead.x + 0.5, lead.y + 0.5);
  for (const it of items) {
    const range = [(it.x - it.y - it.d) * HW, (it.x + it.w - it.y) * HW];
    for (let k = 0; k < waiting.length; k++) {
      const m = waiting[k];
      const [mx] = P(m.x + 0.5, m.y + 0.5);
      const behindIt = it.x + it.w <= m.x + 0.5 || it.y + it.d <= m.y + 0.5;
      if (!behindIt && mx > range[0] - 12 && mx < range[1] + 12) { drawMember(m); waiting.splice(k--, 1); }
    }
    // what stands in front of the leader and hides them turns half transparent
    const front = !(it.x + it.w <= lead.x + 0.5 || it.y + it.d <= lead.y + 0.5);
    const foot = (it.x + it.w + it.y + it.d) * HH;
    const hides = front && it.tall > 20 && lx > range[0] - 6 && lx < range[1] + 6 && ly > (it.x + it.y) * HH - it.tall && ly - 24 < foot;
    ctx.globalAlpha = hides ? 0.42 : 1;
    it.draw(ctx);
    ctx.globalAlpha = 1;
  }
  waiting.forEach(drawMember);
  for (const b of plan.buildings) {
    if (UNNAMED.includes(b.kind)) continue;
    const [x, y] = P(b.x + b.w / 2, b.y + b.d / 2, pictured(art, b) ? heightOf(art, b) * 0.8 : b.kind === "keep" ? 190 : b.floors * 15 + Math.min(b.w, b.d) * 8 + (b.kind === "chapel" ? 88 : 30));
    label(ctx, view.name(b), x, y, view.labelSize || 11);
  }
  if (view.target) { const [x, y] = P(view.target[0] + 0.5, view.target[1] + 0.5); disc(ctx, x, y, 12, 6, "rgba(255,243,196,.65)"); }
}

/** The table under the board (the mock's app.js), drawn in screen pixels. */
export function drawTable(ctx, width, height) {
  const planks = makeRnd("planks");
  for (let y = 0, i = 0; y < height; y += 54, i++) {
    ctx.fillStyle = ["#3a2416", "#412919", "#362113"][i % 3];
    ctx.fillRect(0, y, width, 54);
    ctx.fillStyle = "#1c1009";
    ctx.fillRect(0, y, width, 2);
    for (let n = 0; n < 6; n++) {
      const x = planks() * width, yy = y + 10 + planks() * 34;
      line(ctx, [[x, yy], [x + 60 + planks() * 120, yy + planks() * 4 - 2]], "rgba(110,70,40,.45)", 1);
    }
  }
}
