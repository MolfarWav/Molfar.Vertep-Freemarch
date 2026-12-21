// The dungeon board in isometry: the same plan, view and rules as the top-down board, only drawn as the town and
// the province map are, 2:1. The floors are the top-down tiles laid as diamonds; the walls stand up, their faces cut from the
// seamless strips of the sheet DI1 (south and east faces only: those are the ones that face the viewer), their tops from the
// top-down wall tiles; doors are panels of wall with a door in it; boxes, traps, stairs, litter and furniture are pictures of
// the isometric atlas. A wall that stands between the viewer and the floor is cut down to a low kerb, so it hides nothing.
// The party is the hero's miniature, in its place in the order of depth, so it can go behind a pillar or a wall.
import { floorDiamond, hash, wallTopDiamond } from "./paint";
import { page, pics, pick, WALL_H, type Pic } from "./iso-art";
import { PARTY, miniature, standee } from "@/ui/town/paint.js";
import type { Mini } from "@/ui/MapMinis";

export interface IsoFrame { hw: number; hh: number; wh: number; ox: number; oy: number; w: number; h: number }
/** The frame that keeps the party's cell in the middle: `cs` is the top-down board's cell size (so zoom works the same). */
export function isoFrameOf(cs: number, at: [number, number], w: number, h: number, pan: [number, number] = [0, 0]): IsoFrame {
  const hw = cs * 0.8, hh = hw / 2, wh = hw * 1.15;
  const [x, y] = at;
  return { hw, hh, wh, w, h, ox: Math.round(w / 2 - (x - y) * hw + pan[0]), oy: Math.round(h / 2 - (x + y + 1) * hh + wh * 0.35 + pan[1]) };
}
/** A point of the plan (in cells; a cell's middle is x + 0.5) on the screen. */
export const proj = (f: IsoFrame, x: number, y: number): [number, number] => [f.ox + (x - y) * f.hw, f.oy + (x + y) * f.hh];
/** The point of the plan under a screen point, on the floor. */
export const unproj = (f: IsoFrame, sx: number, sy: number): [number, number] => {
  const u = (sx - f.ox) / f.hw, v = (sy - f.oy) / f.hh;
  return [(u + v) / 2, (v - u) / 2];
};

// the litter a theme scatters on its floors, by the names of the sheet DI4
const LITTER: Record<string, string[]> = {
  crypt: ["bones", "web", "blood"], cave: ["bones", "rubble", "blood", "nest"], sewer: ["puddle", "slime", "shards"],
  ruin: ["rubble", "shards", "web", "banner"], cellar: ["shards", "web", "puddle", "coins"],
};
// furniture a theme puts along its walls, by the names of the sheet DI5 ("theme:name")
const FURNITURE: Record<string, string[]> = {
  crypt: ["crypt:sarcophagus", "crypt:coffin", "crypt:statue", "crypt:urn", "crypt:candelabra", "hall:pillar2"],
  cave: ["cave:stalagmites", "cave:column", "cave:mushrooms", "cave:crystal", "cave:stalagmites"],
  sewer: ["sewer:pillar", "sewer:pipe", "sewer:valve", "sewer:ladder", "hall:pillar2"],
  ruin: ["ruin:broken_column", "ruin:fallen_column", "ruin:head", "ruin:arch", "ruin:dead_tree", "ruin:altar_fire", "hall:pillar"],
  cellar: ["cellar:wine", "cellar:barrels", "cellar:table", "cellar:shelf", "cellar:meat", "cellar:cot", "hall:brazier"],
};
const COLOUR = { sand: "#e5c277", party: "#33d0e0", gold: "#c99a3b", trap: "#d9534a", goldDim: "#6e5520", trapDim: "#772e29" };

type Kind = 0 | 1 | 2; // void, wall, floor
const kindAt = (v: any, x: number, y: number): Kind => (x < 0 || y < 0 || x >= v.w || y >= v.h ? 0 : v.rows[y][x] === " " ? 0 : v.rows[y][x] === "#" ? 1 : 2);

function sprite(c: CanvasRenderingContext2D, p: Pic, cx: number, bottom: number, w: number, h: number, dim = false): void {
  const img = page(dim);
  if (img) c.drawImage(img, p.x, p.y, p.w, p.h, cx - w / 2, bottom - h, w, h);
}

/** A strip of wall face, `along` cells from the start of its line, onto the face whose ground edge starts at `p0` and runs by `u`
 *  per cell (south faces go right and down, east faces left and down), `wh` high; `frac` of the strip's height is used (a kerb). */
function face(c: CanvasRenderingContext2D, strip: Pic, along: number, offset: number, p0: [number, number], u: [number, number], wh: number, frac: number, dim: boolean): void {
  const img = page(dim);
  if (!img) return;
  const tw = strip.h * 1.5; // texture pixels to a cell
  const sh = Math.max(2, Math.round(strip.h * frac));
  let at = (((along * tw + offset) % strip.w) + strip.w) % strip.w, done = 0;
  while (done < tw - 0.01) {
    const take = Math.min(tw - done, strip.w - at);
    const sw = Math.min(strip.w - at, Math.ceil(take) + 1); // one pixel over, against hairlines between cells
    c.save();
    c.transform(u[0] / tw, u[1] / tw, 0, wh / sh, p0[0] + (u[0] * done) / tw, p0[1] + (u[1] * done) / tw - wh);
    c.drawImage(img, strip.x + at, strip.y, sw, sh, 0, 0, sw, sh);
    c.restore();
    done += take;
    at = (at + take) % strip.w;
  }
}
function shade(c: CanvasRenderingContext2D, pts: [number, number][], a: number): void {
  c.fillStyle = `rgba(6,4,3,${a})`;
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
}

function doorName(door: { kind: string; state: string }): string | null {
  const open = door.state === "open";
  if (door.state === "locked") return "locked";
  if (door.kind === "arch") return "arch";
  if (door.kind === "secret") return open ? "secret_open" : null; // a closed secret door is only wall
  if (door.kind === "boss") return open ? "boss_open" : "boss";
  if (door.kind === "iron") return open ? "iron_open" : "iron";
  return open ? "open" : "closed";
}

/** Draws the whole board. `minis` is the party's miniature; `ready` says the top-down atlas (floors, wall tops) has loaded. */
export function drawIso(c: CanvasRenderingContext2D, d: any, v: any, f: IsoFrame, minis: Mini[]): void {
  const theme: string = d.plan.theme;
  const { hw, hh, wh } = f;
  const at = (x: number, y: number) => proj(f, x, y);
  // the cells that may reach the screen: a wall stands wh above its ground
  const corners = [unproj(f, 0, -wh), unproj(f, f.w, -wh), unproj(f, 0, f.h + hh * 2), unproj(f, f.w, f.h + hh * 2)];
  const x0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[0]))) - 1), x1 = Math.min(v.w - 1, Math.ceil(Math.max(...corners.map((q) => q[0]))) + 1);
  const y0 = Math.max(0, Math.floor(Math.min(...corners.map((q) => q[1]))) - 1), y1 = Math.min(v.h - 1, Math.ceil(Math.max(...corners.map((q) => q[1]))) + 1);
  const used = new Set<number>();
  const mark = (o: { x: number; y: number }) => used.add(o.y * v.w + o.x);
  [...v.doors, ...v.boxes, ...v.traps, ...v.features].forEach(mark);
  if (v.stairs) mark(v.stairs);
  mark({ x: d.plan.entry[0], y: d.plan.entry[1] });
  mark({ x: d.run.at[0], y: d.run.at[1] });
  const doorAt = new Map<number, any>(v.doors.map((o: any) => [o.y * v.w + o.x, o]));
  const boxAt = new Map<number, any>(v.boxes.map((o: any) => [o.y * v.w + o.x, o]));
  const wall = (x: number, y: number) => kindAt(v, x, y) !== 2;

  // 1: the floors, then what lies flat on them
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (kindAt(v, x, y) !== 2) continue;
    const [X, Y] = at(x, y);
    floorDiamond(c, theme, x, y, X, Y, hw, hh);
  }
  const flat = (p: Pic | undefined, x: number, y: number, k = 1.9) => {
    if (!p) return;
    const w = hw * k, h = (p.h * w) / p.w, [X, Y] = at(x + 0.5, y + 0.5);
    sprite(c, p, X, Y + h / 2 + hh * 0.08, w, h);
  };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (kindAt(v, x, y) !== 2) continue;
    const i = y * v.w + x;
    if (v.rows[y][x] === "." && !used.has(i) && hash(x, y, 31) <= 0.065) {
      const list = LITTER[theme] || LITTER.crypt;
      flat(pick(pics("decor", list[Math.floor(hash(x, y, 53) * list.length)]), hash(x, y, 54)), x, y);
    }
  }
  for (const s of v.features) flat(pick(pics("feature", s.used ? "spring_dry" : "spring"), hash(s.x, s.y, 5)), s.x, s.y);
  if (v.stairs) flat(pick(pics("stairs", v.stairs.open ? "down" : "guarded"), hash(v.stairs.x, v.stairs.y, 6)), v.stairs.x, v.stairs.y, 2.0);
  for (const t of v.traps) flat(pick(pics("trap", `${t.kind}_${t.state === "found" ? "found" : "spent"}`), hash(t.x, t.y, 7)), t.x, t.y);
  // the floors the party remembers but does not see now are dimmer (walls and things are dimmed as they are drawn)
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (kindAt(v, x, y) !== 2 || v.lit[y][x] === "1") continue;
    const [X, Y] = at(x, y);
    shade(c, [[X, Y], [X + hw, Y + hh], [X, Y + hh * 2], [X - hw, Y + hh]], 0.5);
  }
  // the way out, marked on the floor
  {
    const [ex, ey] = d.plan.entry as [number, number];
    if (kindAt(v, ex, ey) === 2) {
      const [X, Y] = at(ex, ey);
      c.strokeStyle = COLOUR.sand;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(X, Y + hh * 0.25);
      c.lineTo(X + hw * 0.75, Y + hh);
      c.lineTo(X, Y + hh * 1.75);
      c.lineTo(X - hw * 0.75, Y + hh);
      c.closePath();
      c.stroke();
      c.lineWidth = 1;
    }
  }
  // the path in hand
  c.fillStyle = COLOUR.party;
  c.globalAlpha = 0.6;
  for (const [x, y] of d.path) {
    const [X, Y] = at(x + 0.5, y + 0.5);
    c.beginPath();
    c.ellipse(X, Y, hw * 0.14, hh * 0.14, 0, 0, 7);
    c.fill();
  }
  c.globalAlpha = 1;

  // 2: what stands up, by depth (x + y), so a thing nearer the viewer is drawn over a farther one
  const furniture = FURNITURE[theme] || FURNITURE.crypt;
  const partyAt = d.run.at as [number, number];
  const hero = minis[0];
  const drawParty = () => {
    const [X, Y] = at(partyAt[0] + 0.5, partyAt[1] + 0.5);
    c.save();
    c.translate(X, Y + hh * 0.35);
    const k = (hw / 20) * 0.8;
    if (hero?.look) miniature(c, hero.look.img, hero.look.art, 0, 0, hero.colour, k);
    else standee(c, 0, 0, PARTY[0], 0, 1.15 * (hw / 20));
    c.restore();
  };
  for (let s = x0 + y0; s <= x1 + y1; s++) {
    for (let x = Math.max(x0, s - y1); x <= Math.min(x1, s - y0); x++) {
      const y = s - x, k = kindAt(v, x, y), i = y * v.w + x;
      if (k === 0) continue;
      const lit = v.lit[y][x] === "1";
      if (k === 1) {
        // a wall that borders no floor is never seen
        let touches = false;
        for (let dy = -1; dy <= 1 && !touches; dy++) for (let dx = -1; dx <= 1; dx++) if (kindAt(v, x + dx, y + dy) === 2) { touches = true; break; }
        if (!touches) continue;
        // a wall between the viewer and the floor (floor north or west of it, none south or east) is a low kerb
        const kerb = (kindAt(v, x, y - 1) === 2 || kindAt(v, x - 1, y) === 2) && kindAt(v, x, y + 1) !== 2 && kindAt(v, x + 1, y) !== 2;
        const dim = !lit; // remembered, not seen now
        const h = kerb ? wh * 0.3 : wh, frac = kerb ? 0.3 : 1;
        const [X, Y] = at(x, y);
        const strips = pics("wall", pickTheme(theme));
        if (kindAt(v, x, y + 1) !== 1) {
          const strip = pick(strips, hash(Math.floor(x / 6), y, 3));
          if (strip) face(c, strip, x, hash(y, 0, 5) * strip.w, at(x, y + 1), [hw, hh], h, frac, dim);
        }
        if (kindAt(v, x + 1, y) !== 1) {
          const strip = pick(strips, hash(x, Math.floor(y / 6), 4));
          if (strip) {
            face(c, strip, y, hash(x, 0, 6) * strip.w, at(x + 1, y), [-hw, hh], h, frac, dim);
            shade(c, [at(x + 1, y), at(x + 1, y + 1), [at(x + 1, y + 1)[0], at(x + 1, y + 1)[1] - h], [at(x + 1, y)[0], at(x + 1, y)[1] - h]], 0.3);
          }
        }
        wallTopDiamond(c, theme, x, y, X, Y - h, hw, hh, dim);
        continue;
      }
      // a floor cell: a box, a piece of furniture, a door, the party
      const door = doorAt.get(i), box = boxAt.get(i);
      let lift = 0;
      const dim = !lit;
      if (door) {
        const across = wall(x - 1, y) && wall(x + 1, y); // walls left and right: the plane of the door lies along x, on the south edge
        const name = doorName(door);
        const [X, Y] = at(x, y);
        const strips = pics("wall", pickTheme(theme));
        const p0 = across ? at(x, y + 1) : at(x + 1, y), u: [number, number] = across ? [hw, hh] : [-hw, hh];
        const panel = name ? pick(pics("door", name), hash(x, y, 9)) : undefined;
        const img = page(dim);
        if (panel && img) {
          c.save();
          c.transform(u[0] / panel.w, u[1] / panel.w, 0, wh / panel.h, p0[0], p0[1] - wh);
          c.drawImage(img, panel.x, panel.y, panel.w, panel.h, 0, 0, panel.w, panel.h);
          c.restore();
          if (!across) shade(c, [p0, [p0[0] - hw, p0[1] + hh], [p0[0] - hw, p0[1] + hh - wh], [p0[0], p0[1] - wh]], 0.3);
        } else {
          const strip = pick(strips, hash(x, y, 3));
          if (strip) face(c, strip, across ? x : y, 0, p0, u, wh, 1, dim);
        }
        wallTopDiamond(c, theme, x, y, X, Y - wh, hw, hh, dim);
        lift = wh;
      }
      if (box) {
        const kind: string = box.kind, open = box.state === "open";
        const p = pick(pics("box", `${kind}:${open ? "open" : "closed"}`), hash(x, y, 11)) || pick(pics("box", `${kind}:closed`), hash(x, y, 11));
        if (p) {
          const [X, Y] = at(x + 0.5, y + 0.5);
          const L = hw * 1.5, w = p.w >= p.h ? L : (L * p.w) / p.h, h = (p.h * w) / p.w;
          c.fillStyle = "rgba(0,0,0,0.22)";
          c.beginPath();
          c.ellipse(X, Y + hh * 0.42, hw * 0.5, hh * 0.45, 0, 0, 7);
          c.fill();
          sprite(c, p, X, Y + hh * 0.62, w, h, dim);
          if (box.locked) { c.fillStyle = dim ? COLOUR.goldDim : COLOUR.gold; c.beginPath(); c.arc(X + w * 0.36, Y - h * 0.62 + hh * 0.62, hw * 0.07, 0, 7); c.fill(); }
          if (box.trap) { c.fillStyle = dim ? COLOUR.trapDim : COLOUR.trap; c.beginPath(); c.arc(X - w * 0.36, Y - h * 0.62 + hh * 0.62, hw * 0.08, 0, 7); c.fill(); }
        }
        lift = Math.max(lift, wh * 0.8);
      } else if (!door && v.rows[y][x] === "." && !used.has(i) && hash(x, y, 41) < 0.07 && (wall(x, y - 1) || wall(x - 1, y) || theme === "cave")) {
        // furniture along the north and west walls (or anywhere in a cave); never next to a door, so no way is hidden
        let nearDoor = false;
        for (const o of v.doors) if (Math.abs(o.x - x) <= 1 && Math.abs(o.y - y) <= 1) nearDoor = true;
        if (!nearDoor) {
          const [t, nm] = furniture[Math.floor(hash(x, y, 43) * furniture.length)].split(":");
          const p = pick(pics("furn", `${t}:${nm}`), hash(x, y, 44));
          if (p) {
            const [X, Y] = at(x + 0.5, y + 0.5);
            const k2 = Math.min((hw * 1.8) / p.w, (hw * 2.7) / p.h), w = p.w * k2, h = p.h * k2;
            sprite(c, p, X, Y + hh * 0.6, w, h, dim);
            lift = Math.max(lift, wh * 0.9);
          }
        }
      }
      if (x === partyAt[0] && y === partyAt[1]) drawParty();
    }
  }
  if (v.dark) {
    const [qx, qy] = at(partyAt[0] + 0.5, partyAt[1] + 0.5);
    const g = c.createRadialGradient(qx, qy - wh * 0.3, hw * 0.8, qx, qy - wh * 0.3, hw * 4);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.78)");
    c.fillStyle = g;
    c.fillRect(0, 0, f.w, f.h);
  }
}

// the strip theme of a plan's theme: the five themes have strips of their own, anything else takes the crypt's
const pickTheme = (theme: string): string => (["crypt", "cave", "sewer", "ruin", "cellar"].includes(theme) ? theme : "crypt");
export const WALL_STRIP_HEIGHT = WALL_H;
