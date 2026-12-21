// Drawing helpers of the town view. Copied from the design mock, the mock the look was agreed on; changed only in where the pictures come from: what was a global there is
// passed in as `art` (art.js loads it). Nothing here touches the page when the module is imported, so tests can use it.

// flat colours stand in for a texture until its atlas has loaded
const FLAT = { grass: "#7f9a4a", furrow: "#7a5330", wheat: "#c49a3e", crop: "#74893a", dirt: "#b99160", water: "#3f6f94", cobble: "#9a8f7c" };

function texture(art, name) {
  const cache = art.textures || (art.textures = {});
  if (cache[name]) return cache[name];
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = FLAT[name];
  g.fillRect(0, 0, 256, 256);
  if (art.ground) {
    const [x, y] = art.atlas.ground[name];
    const s = art.atlas.groundSize;
    g.drawImage(art.ground, x, y, s, s, 0, 0, 256, 256);
    cache[name] = c;
  }
  return c;
}
/** A repeating fill of a texture where one repeat spans `span` units of the current transform. */
export function pattern(ctx, art, name, span) {
  const p = ctx.createPattern(texture(art, name), "repeat");
  p.setTransform(new DOMMatrix().scale(span / 256));
  return p;
}
/** A prop standing with its foot at (x, y), `width` wide. */
export function sprite(ctx, art, name, x, y, width) {
  const img = art.props;
  if (!img) { ctx.fillStyle = "#5d4a2e"; ctx.beginPath(); ctx.arc(x, y - width / 3, width / 3, 0, 7); ctx.fill(); return; }
  const [px, py] = art.atlas.props[name];
  const s = art.atlas.propSize;
  ctx.drawImage(img, px, py, s, s, x - width / 2, y - width * 0.86, width, width);
}

/** A building from the people's pack with the middle of its ground at (x, y). `scale` is world pixels per atlas pixel. */
export function packSprite(ctx, art, index, x, y, scale, mirrored) {
  const s = art.pack.sprites[index];
  const img = art.images[s.from];
  if (!img) return;
  const cx = s.fx + (s.b - s.a) / 2, cy = s.fy - (s.sl * s.a + s.sr * s.b) / 2;
  ctx.save();
  ctx.translate(x, y);
  if (mirrored) ctx.scale(-1, 1);
  ctx.drawImage(img, s.x, s.y, s.w, s.h, -cx * scale, -cy * scale, s.w * scale, s.h * scale);
  ctx.restore();
}

export function poly(ctx, pts, fill, stroke, width = 1) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}
export function line(ctx, pts, stroke, width = 1) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.stroke();
}
export function disc(ctx, x, y, rx, ry, fill) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}
export function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k)));
  return "#" + [n >> 16, (n >> 8) & 255, n & 255].map((v) => f(v).toString(16).padStart(2, "0")).join("");
}
export function label(ctx, text, x, y, size = 11) {
  ctx.font = "700 " + size + "px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const w = ctx.measureText(text).width + 10;
  ctx.fillStyle = "#f6e8c4";
  ctx.strokeStyle = "#6b4b12";
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x - w / 2, y - size * 0.75, w, size * 1.5, 3);
  else ctx.rect(x - w / 2, y - size * 0.75, w, size * 1.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#2a1d12";
  ctx.fillText(text, x, y + 0.5);
}
/** A party member as the battle board's standee, foot at (x, y). */
export function standee(ctx, x, y, colour, kind, scale = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  disc(ctx, 3, 2, 13, 5, "rgba(0,0,0,.35)");
  disc(ctx, 0, 0, 11, 5, shade(colour, -0.45));
  disc(ctx, 0, -2, 11, 5, colour);
  ctx.beginPath();
  ctx.moveTo(-8, -3);
  ctx.lineTo(-8, -20);
  ctx.bezierCurveTo(-8, -31, 8, -31, 8, -20);
  ctx.lineTo(8, -3);
  ctx.closePath();
  ctx.fillStyle = "#f2e3bd";
  ctx.fill();
  ctx.strokeStyle = "#c99a24";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  poly(ctx, [[-5, -4], [-3, -14], [3, -14], [5, -4]], "#2a1d12");
  disc(ctx, 0, -18, 3.6, 3.6, "#2a1d12");
  if (kind === 1) poly(ctx, [[-6, -19], [0, -29], [6, -19]], "#2a1d12");
  if (kind === 2) line(ctx, [[6, -4], [6, -25]], "#2a1d12", 1.6);
  if (kind === 0) disc(ctx, -5, -9, 4, 4, "#7c5a34");
  ctx.restore();
}
export const PARTY = ["#2a6690", "#8f4a26", "#4a7a35"];

/** A party member as their miniature (`figureArt` of the battle board), the middle of its base at (x, y), on a ring in
 *  the member's colour. `scale` turns board units into world pixels. */
export function miniature(ctx, img, art, x, y, colour, scale) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  disc(ctx, 3, 3, 24, 12, "rgba(0,0,0,.35)");
  disc(ctx, 0, 1, 21, 11, colour);
  if (art.rect) ctx.drawImage(img, ...art.rect, art.x, art.y, art.w, art.h);
  else {
    const k = Math.min(art.w / img.naturalWidth, art.h / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    ctx.drawImage(img, art.x + (art.w - w) / 2, art.y + art.h - h, w, h);
  }
  ctx.restore();
}

/** Painter's order for things on a grid: `a` is drawn first when it lies wholly before `b` on either axis. */
export function depthSort(items, xRange) {
  const before = (a, b) => a.x + a.w <= b.x + 1e-6 || a.y + a.d <= b.y + 1e-6;
  const near = items.map((i) => i.x + i.y + (i.w + i.d) / 2);
  const next = items.map(() => []), degree = items.map(() => 0);
  const ranges = items.map(xRange);
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    if (ranges[i][1] <= ranges[j][0] || ranges[j][1] <= ranges[i][0]) continue;
    const a = before(items[i], items[j]), b = before(items[j], items[i]);
    // footprints that overlap (a tower over a wall) have no true order: the nearer centre goes on top
    const first = a !== b ? a : near[i] <= near[j];
    const [from, to] = first ? [i, j] : [j, i];
    next[from].push(to);
    degree[to]++;
  }
  const waiting = new Set(items.keys());
  const ready = [...waiting].filter((i) => !degree[i]);
  const out = [];
  while (waiting.size) {
    // a ring of "behind" leaves nothing ready: take the farthest one left, so nothing is ever dropped
    if (!ready.length) ready.push([...waiting].reduce((a, b) => (near[a] <= near[b] ? a : b)));
    ready.sort((a, b) => near[b] - near[a]);
    const i = ready.pop();
    if (!waiting.delete(i)) continue;
    out.push(items[i]);
    for (const j of next[i]) if (!--degree[j] && waiting.has(j)) ready.push(j);
  }
  out.total = items.length;
  return out;
}
