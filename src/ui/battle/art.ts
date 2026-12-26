// The tabletop look of the battle board: SVG written as strings, ported from variant B of this repository's mock,
// the design mock (geometry, tiles, blockers, standees, marks and motion). The ground is built once
// per battle; only what moves is rebuilt. Every name goes through `esc`: names can come from a model.
import { PICTURE, RULES, key, neighbours, inBoard } from "@/shared/battle.js";
import groundUrl from "@/ui/art/battle-ground.webp";
import propsUrl from "@/ui/art/battle-props.webp";
import atlas from "@/ui/art/battle-atlas.json";
import { POOLS as ALL_POOLS, atlasReady, figuresUrl, fitFigure, realSize, usable } from "@/ui/art/figure-atlas";
import SEXES from "@/ui/art/battle-figure-sex.json";
import sealUs from "@/ui/art/battle-ui/seal-us.webp";
import sealThem from "@/ui/art/battle-ui/seal-them.webp";
import sealLead from "@/ui/art/battle-ui/seal-lead.webp";
import { ICON_ATLAS, WEAPON_ICON, iconAt } from "@/ui/battle/icons";
import { spellSvg, type SpellCast } from "@/ui/battle/spell-fx";

let loading: Promise<boolean> | undefined;
export function loadBattleArt() {
  const load = (src: string) => new Promise<void>((resolve, reject) => {
    const img = new Image(); img.onload = () => resolve(); img.onerror = () => reject(); img.src = src;
  });
  return loading ??= Promise.all([load(groundUrl), load(propsUrl), atlasReady().then(() => undefined), load(ICON_ATLAS.url), load(sealUs), load(sealThem), load(sealLead)]).then(() => true, () => false);
}
const crop = (url: string, rect: number[], x: number, y: number, w: number, h: number, totalW: number, totalH: number) =>
  `<svg x="${n1(x)}" y="${n1(y)}" width="${w}" height="${h}" viewBox="${rect.join(" ")}" preserveAspectRatio="none"><image href="${esc(url)}" width="${totalW}" height="${totalH}"/></svg>`;
/** A prop standing on (x, y): fitted into a w by h box with its own proportions, so it is never stretched. */
const prop = (name: keyof typeof atlas.sprites, x: number, y: number, w: number, h: number, variant = 0) => {
  const rect = atlas.sprites[name][variant % atlas.sprites[name].length];
  const k = Math.min(w / rect[2], h / rect[3]);
  const [pw, ph] = [rect[2] * k, rect[3] * k];
  return crop(propsUrl, rect, x - pw / 2, y - ph, pw, ph, atlas.spriteAtlas[0], atlas.spriteAtlas[1]);
};


export interface Figure {
  id: string;
  side: "us" | "them";
  type: string;
  name: string;
  cmd: boolean;
  hero: boolean;
  beast: string | null;
  who: string | null;
  v?: number; // which figurine of its pool
  sex?: "f" | "m"; // the sex of the person, when the figure is one: its figurine is of that sex when the pool has one
  count: number;
  max: number;
  hp: number; // share, 0..1
  morale: number;
  guard: boolean;
  braced: boolean;
  c: number;
  r: number;
}
export type Pictures = Record<string, string>;
export type Fx =
  | { n: number; t0: number; kind: "move"; id: string; from: [number, number]; path?: [number, number][] }
  | { n: number; t0: number; kind: "hit"; id: string; c: number; r: number; label: string; heal?: boolean; plain?: boolean; row?: number } // plain: a spell's own effect is the splash
  | ({ n: number; t0: number; kind: "spell"; spell: string } & Omit<SpellCast, "id">)
  | { n: number; t0: number; kind: "leave"; id: string; figure: Figure };

export interface Geo {
  cols: number;
  rows: number;
  turn: boolean;
  w: number;
  h: number;
  pos: (c: number, r: number) => number[];
  corners: (c: number, r: number, k?: number) => number[][];
  flee: (side: string) => number[];
  k: number; // how much the table is tilted away: 1 is straight from above
}

const R = 30;
const HH = Math.sqrt(3) * R;
const n1 = (v: number) => Math.round(v * 10) / 10;
/** How long a walk of `steps` cells takes on the board: one hop as before, a longer walk cell by cell, at most 1.1 s. */
export const walkMs = (steps: number): number => (steps <= 1 ? 550 : Math.min(1100, 230 * steps));
const pts = (a: number[][]) => a.map((p) => `${n1(p[0])},${n1(p[1])}`).join(" ");
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
const unkey = (k: string) => k.split(",").map(Number) as [number, number];

function rnd(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// "flat": own side on the left. "turn": the same board a quarter turn round, own side at the bottom (7 across).
// The table is tilted away from the viewer, like the town view: every height is squashed, the figures stay upright.
// Less on a phone, where a cell is a small thing to tap.
export function geo(turn: boolean): Geo {
  const { cols, rows } = RULES;
  const W = R * (2 + 1.5 * (cols - 1));
  const H = HH * (rows + 0.5);
  const k = turn ? 0.76 : 0.66;
  const P = (x: number, y: number) => (turn ? [y, (W - x) * k] : [x, y * k]);
  const raw = (c: number, r: number) => [R * (1 + 1.5 * c), HH * (r + 0.5 + 0.5 * (c & 1))];
  const base = [0, 1, 2, 3, 4, 5].map((i) => [R * Math.cos((i * Math.PI) / 3), R * Math.sin((i * Math.PI) / 3)]);
  return {
    cols,
    rows,
    turn,
    k,
    w: turn ? H : W,
    h: (turn ? W : H) * k,
    pos: (c, r) => P(raw(c, r)[0], raw(c, r)[1]),
    corners: (c, r, k = 1) => {
      const [x, y] = raw(c, r);
      return base.map(([dx, dy]) => P(x + dx * k, y + dy * k));
    },
    flee: (side) => (turn ? [0, side === "us" ? 90 : -90] : [side === "us" ? -90 : 90, 0]),
  };
}

// the outline of a set of cells: every edge whose other side is not in the set
function outline(G: Geo, cells: string[]) {
  const set = new Set(cells);
  const nb = (c: number, r: number, i: number): [number, number] => {
    const o = c & 1;
    const all: [number, number][] = [[c + 1, r + (o ? 1 : 0)], [c, r + 1], [c - 1, r + (o ? 1 : 0)], [c - 1, r - (o ? 0 : 1)], [c, r - 1], [c + 1, r - (o ? 0 : 1)]];
    return all[i];
  };
  let d = "";
  for (const k of cells) {
    const [c, r] = unkey(k);
    const p = G.corners(c, r);
    for (let i = 0; i < 6; i++) {
      if (!set.has(key(...nb(c, r, i)))) d += `M${n1(p[i][0])},${n1(p[i][1])}L${n1(p[(i + 1) % 6][0])},${n1(p[(i + 1) % 6][1])}`;
    }
  }
  return d;
}
const eachCell = (G: Geo, fn: (c: number, r: number, k: string) => string) => {
  let s = "";
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) s += fn(c, r, key(c, r));
  return s;
};

// type glyphs, drawn in a 20 x 20 box around 0,0
const GLYPH: Record<string, string> = {
  line: "M0,-10 L2.6,-6 V3 H-2.6 V-6 Z M-6.5,3.5 H6.5 M0,3.5 V9.5",
  spear: "M-8,9 L4,-3 M3,-9 L10,-10 L9,-3 L5,-2 L2,-5 Z",
  arch: "M-8,-6 Q9,-9 6,8 M-8,-6 L6,8 M-5,5 L9,-9 M3,-9 H9 V-3 M-5,5 L-10,5 M-5,5 V10",
  mage: "M-7,10 L2,-1 M4,-10 L5.8,-6.8 L9,-5 L5.8,-3.2 L4,0 L2.2,-3.2 L-1,-5 L2.2,-6.8 Z",
  skirm: "M-8,-9 L4,3 M1,6.5 L7.5,0 M4.5,3.5 L9,8.5 M8,-9 L-4,3 M-1,6.5 L-7.5,0 M-4.5,3.5 L-9,8.5",
};
const glyph = (t: string, x: number, y: number, k: number, col: string, w = 2.2) =>
  `<path transform="translate(${x} ${y}) scale(${k})" d="${GLYPH[t]}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const crown = (x: number, y: number, k: number, fill: string, line: string) =>
  `<path transform="translate(${x} ${y}) scale(${k})" d="M-8,4 L-9.5,-5 L-4,-1 L0,-8 L4,-1 L9.5,-5 L8,4 Z" fill="${fill}" stroke="${line}" stroke-width="1.4" stroke-linejoin="round"/>`;
// The weapon badge by a figure: its painted emblem on a seal, one for each side and a laurel one for our commanders.
const SEAL = { us: sealUs, them: sealThem, lead: sealLead };
function badge(type: string, r: number, seal: keyof typeof SEAL) {
  const { url, cell, cols, rows } = ICON_ATLAS;
  const [col, row] = iconAt(WEAPON_ICON[type]);
  const inner = n1(r * 1.9);
  return `<image href="${esc(SEAL[seal])}" x="${-r * 1.2}" y="${-r * 1.2}" width="${n1(r * 2.4)}" height="${n1(r * 2.4)}"/><circle r="${n1(r * 0.72)}" fill="#ffefc4" opacity=".22"/>` + crop(url, [col * cell, row * cell, cell, cell], -r * 0.95, -r * 0.95, inner, inner, cols * cell, rows * cell);
}
const sealOf = (x: Pick<Figure, "cmd" | "side">): keyof typeof SEAL => (x.side === "them" ? "them" : x.cmd ? "lead" : "us");
export const mood = (m: number) => (m >= 60 ? 2 : m >= 30 ? 1 : 0);
const txt = (x: number, y: number, s: unknown, size: number, fill: string, extra = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" dominant-baseline="central" font-weight="800" ${extra}>${esc(s)}</text>`;

const DEFS = `<defs>
<clipPath id="kmArch"><path d="M-14,11 V-17 C-14,-31 14,-31 14,-17 V11 Z"/></clipPath>
<radialGradient id="kmHoly"><stop offset="0%" stop-color="#fff3bd" stop-opacity=".85"/><stop offset="100%" stop-color="#ffd44a" stop-opacity=".12"/></radialGradient>
<radialGradient id="kmPebble" cx="35%" cy="30%" r="75%"><stop offset="0%" stop-color="#d9d5cc"/><stop offset="60%" stop-color="#8d877c"/><stop offset="100%" stop-color="#544f47"/></radialGradient>
<linearGradient id="kmCard" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#fbf0d4"/><stop offset="100%" stop-color="#e3cd9c"/></linearGradient>
</defs>`;
/** The gradients and the clip every board and small figure of the screen refers to: put once in the page. */
export const defsSvg = `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${DEFS}</svg>`;

// ---------- pictures and figurines ----------
// Every fighter stands as a painted figurine (scripts/figure-atlas.ps1). The
// hero and the companions may carry two pictures of the player's own, kept under their `who`: an avatar (`<who>`), shown
// beside the board, and a miniature (`mini:<who>`), one of the atlas figurines or an uploaded one, which stands on it.
// A figurine is scaled so that its own base is BASE board units wide, and the middle of that base stands FOOT below the
// middle of its cell: every figure sits on its hex the same way, whatever its sheet.
const BASE = 34;
const FOOT = 0;
// The atlas rects, as the real image has them (src/ui/art/figure-atlas.ts: a json and an image that do not match must not
// show one figure under another's head). `poolOf(name)` is the usable part of a pool (undefined when none of it is); a
// chosen rect that the image lacks gives a blank, and the ids of the miniatures keep the json's own indexes.
const poolOf = (name: string): number[][] | undefined => {
  const u = usable(ALL_POOLS[name], realSize());
  return u.length ? u : undefined;
};
const own = (x: Pick<Figure, "cmd" | "side" | "who">) => x.cmd && x.side === "us" && !!x.who;
const PAINTED = /^[^"<>:]*\.(webp|png|jpe?g)(\?[^"<>]*)?$/i;
// The avatar of a figure, or null.
export function faceOf(x: Pick<Figure, "cmd" | "side" | "who">, pictures: Pictures): string | null {
  const url = own(x) ? pictures[x.who!] : "";
  // the player's own (a data URL) or a companion's painted face (a file of the app's art)
  return url && (PICTURE.test(url) || PAINTED.test(url)) ? `<image href="${url}" x="-14" y="-30" width="28" height="41" preserveAspectRatio="xMidYMid slice"/>` : null;
}
// The atlas figurine of a pool: [x, y, w, h in the atlas, base centre x and y inside it, base width].
const cut = (rect: number[]) => {
  const [, , w, h, ax, ay, base] = rect, s = BASE / base, top = n1(FOOT - ay * s);
  const fit = fitFigure(rect, realSize());
  return { svg: fit ? crop(figuresUrl, fit.rect.slice(0, 4), -ax * s, FOOT - ay * s, n1(w * s), n1(h * s), fit.total[0], fit.total[1]) : "", top };
};
/** Which figurine of a pool a figure stands as: an index of `usable`, the pool's indexes the image has. `v` picks from the
 *  figurines of the figure's own sex when `sex` is given and the pool has some (`battle-figure-sex.json`, from
 *  scripts/figure-sex.py); else from those whose sex the sheets do not tell; else from all. A person and the figurine
 *  agree, whatever `v` is. */
export function figurineIndex(pool: string, usable: number[], v: number, sex?: "f" | "m"): number {
  const marks = (SEXES as Record<string, string>)[pool] || "";
  const of = (c: string) => usable.filter((i) => marks[i] === c);
  const list = (sex && [of(sex), of("?")].find((l) => l.length)) || usable;
  return list[v % list.length];
}
// Which picture a figure stands as: the player's own upload, a cell of the atlas, or none (a silhouette).
function pick(x: Pick<Figure, "cmd" | "side" | "who" | "hero" | "type" | "beast" | "v" | "sex">, pictures: Pictures): { url: string } | { rect: number[] } | null {
  if (x.beast) {
    // the big one of a family has its own pool, the many share one; a family without figures stays a silhouette
    const pool = (x.type === "line" && poolOf(`beast-${x.beast}-big`)) || poolOf(`beast-${x.beast}`);
    return pool ? { rect: pool[(x.v || 0) % pool.length] } : null;
  }
  const mine = own(x) ? pictures[`mini:${x.who}`] || "" : "";
  if (PICTURE.test(mine)) return { url: mine };
  const [pool, i] = mine.split(":");
  const chosen = mine ? ALL_POOLS[pool]?.[Number(i)] : undefined;
  const name = x.side === "them" ? (x.cmd ? "them-boss" : `them-${x.type}`) : x.hero && x.type === "line" ? "us-hero" : `us-${x.type}`;
  const full = ALL_POOLS[name] || [];
  const here = full.map((_, i) => i).filter((i) => fitFigure(full[i], realSize()));
  const at = here.length ? figurineIndex(name, here, x.v || 0, x.sex) : -1;
  const rect = chosen || (at >= 0 ? full[at] : undefined);
  return rect ? { rect } : null;
}
// { svg, top } of the figurine a figure stands as, or null for a silhouette.
function figurine(x: Figure, pictures: Pictures): { svg: string; top: number } | null {
  const got = pick(x, pictures);
  if (!got) return null;
  if ("url" in got) return { svg: `<image href="${got.url}" x="-22" y="-47" width="44" height="57" preserveAspectRatio="xMidYMax meet"/>`, top: -47 };
  return cut(got.rect);
}
/** The same figurine for a canvas (the town board): the picture, the part of it, and the box it takes around the middle
 *  of its base, in board units (the base is `BASE` wide). `rect` null: the whole picture, fitted and standing on the box. */
export interface FigureArt { src: string; rect: number[] | null; x: number; y: number; w: number; h: number }
export function figureArt(f: Parameters<typeof pick>[0], pictures: Pictures): FigureArt | null {
  const got = pick(f, pictures);
  if (!got) return null;
  if ("url" in got) return { src: got.url, rect: null, x: -22, y: -47, w: 44, h: 57 };
  const [, , w, h, ax, ay, base] = got.rect, s = BASE / base;
  const fit = fitFigure(got.rect, realSize());
  return fit ? { src: figuresUrl, rect: fit.rect.slice(0, 4), x: -ax * s, y: FOOT - ay * s, w: w * s, h: h * s } : null;
}
// Every figurine the player may give a hero or a companion.
export const miniChoices = (): { id: string; svg: string }[] =>
  Object.entries(ALL_POOLS).filter(([pool]) => pool.startsWith("us-")).flatMap(([pool, rects]) => rects.map((rect, i) => ({
    id: `${pool}:${i}`,
    svg: `<svg width="44" height="58" viewBox="-24 -52 48 64" aria-hidden="true">${cut(rect).svg}</svg>`,
  })));
/** The miniature of a figure alone, whatever its avatar: for the hero sheet. */
export function standeeSvg(x: Figure, size: number, pictures: Pictures) {
  return figurine(x, pictures)
    ? `<svg width="${size}" height="${size}" viewBox="-31 -54 62 72" aria-hidden="true">${token(x, pictures, true)}</svg>`
    : `<svg width="${size}" height="${size}" viewBox="-24 -32 48 56" aria-hidden="true">${token(x, pictures, true)}</svg>`;
}

/** The head and shoulders of the figurine a figure stands as, for a round frame; null when it has no painted one. */
export function bustSvg(x: Figure, pictures: Pictures): string | null {
  const man = figurine(x, pictures);
  return man && `<svg viewBox="-13 ${n1(man.top - 1)} 26 26" aria-hidden="true">${man.svg}</svg>`;
}

const SIL: Record<string, string> = {
  line: `<path d="M-4,-7 H4 L6,10 H-6 Z"/><circle cx="0" cy="-12" r="4.2"/><path d="M-5,-13 Q0,-21 5,-13 Z"/><path d="M8,9 L9,-17" stroke="#2a1d12" stroke-width="1.8"/><path d="M9,-17 Q15,-16 13,-9 L9,-11 Z"/><circle cx="-5" cy="0" r="8" fill="#7c5a34" stroke="#2a1d12" stroke-width="1.6"/><circle cx="-5" cy="0" r="2.2" fill="#e8d9b0"/>`,
  spear: `<path d="M-5,-7 H3 L5,10 H-7 Z"/><circle cx="-1" cy="-12" r="4"/><path d="M-6,-13 H4 L-1,-18 Z"/><path d="M8,11 L8,-18" stroke="#2a1d12" stroke-width="1.8"/><path d="M8,-26 L11,-19 L8,-16 L5,-19 Z"/><path d="M-1,-4 L8,0" stroke="#2a1d12" stroke-width="2.6"/>`,
  arch: `<path d="M-2,-7 H5 L8,10 H-4 Z"/><circle cx="2" cy="-11" r="4"/><path d="M-3,-10 Q2,-21 8,-10 L5,-13 H-1 Z"/><path d="M-6,-20 Q-16,-5 -6,10" fill="none" stroke="#6b4320" stroke-width="2.2"/><path d="M-6,-20 L2,-5 L-6,10" fill="none" stroke="#2a1d12" stroke-width=".8"/><path d="M-13,-5 H4" stroke="#2a1d12" stroke-width="1.3"/><path d="M-14,-5 L-9,-8 V-2 Z"/>`,
  mage: `<path d="M-3,-8 H3 L9,11 H-9 Z"/><circle cx="0" cy="-10" r="3.6"/><path d="M-9,-12 Q0,-14 9,-12 L2,-15 L1,-25 L-3,-15 Z"/><path d="M10,11 L10,-12" stroke="#6b4320" stroke-width="1.8"/><circle cx="10" cy="-15" r="3.6" fill="#3fb8d8" stroke="#2a1d12" stroke-width="1"/><path d="M-3,-3 L10,-2" stroke="#2a1d12" stroke-width="2.4"/>`,
  skirm: `<path d="M-6,-3 L3,-8 L7,2 L-2,4 Z"/><circle cx="2" cy="-12" r="4.2"/><path d="M-3,-10 Q1,-21 8,-12 L2,-15 Z"/><path d="M-3,2 L-10,10 M3,2 L9,5 L8,11" stroke="#2a1d12" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M-5,-4 L-12,-8" stroke="#2a1d12" stroke-width="1.8"/><path d="M-14,-13 L-10,-9 L-13,-7 Z"/><path d="M6,-4 L12,-1" stroke="#2a1d12" stroke-width="1.8"/><path d="M14,4 L10,0 L13,-2 Z"/>`,
  // the mock has no beasts: these two follow its silhouettes
  wolf: `<path d="M-11,3 C-9,-5 -1,-6 5,-5 L6,-13 L9,-9 L11,-14 L12,-7 L17,-3 L16,0 L9,0 L8,10 L5,10 L4,3 L-4,3 L-6,10 L-9,10 L-8,3 Z"/><path d="M-10,0 Q-18,-2 -16,-11 Q-12,-4 -8,-3 Z"/><circle cx="11" cy="-5" r="1" fill="#fbf0d4"/>`,
  bear: `<path d="M-13,10 C-16,-6 -8,-13 0,-13 C8,-13 16,-6 13,10 L7,10 L6,3 L-6,3 L-7,10 Z"/><circle cx="0" cy="-13" r="6.5"/><circle cx="-5.5" cy="-18" r="2.8"/><circle cx="5.5" cy="-18" r="2.8"/><ellipse cx="0" cy="-11" rx="3" ry="2.4" fill="#c9a96b"/><circle cx="-2.4" cy="-15" r="1" fill="#fbf0d4"/><circle cx="2.4" cy="-15" r="1" fill="#fbf0d4"/>`,
};

// A standee on its base. `small`: the figure alone, for the queue, the card and the tray.
function token(x: Figure, pictures: Pictures, small: boolean) {
  const foe = x.side === "them";
  const col = foe ? "#8f2a26" : "#2a6690";
  const dark = foe ? "#551210" : "#143c58";
  const card = foe ? "M-14,12 V-17 L0,-30 L14,-17 V12 Z" : "M-14,12 V-17 C-14,-31 14,-31 14,-17 V12 Z";
  let disc: (dy: number, f: string) => string;
  if (foe) {
    const g: number[][] = [];
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const k = i % 2 ? 0.84 : 1.1;
      g.push([Math.cos(a) * 19 * k, Math.sin(a) * 8.5 * k]);
    }
    disc = (dy, f) => `<polygon points="${pts(g.map(([px, py]) => [px, py + dy]))}" fill="${f}" stroke="#1d0706" stroke-width=".8"/>`;
  } else disc = (dy, f) => `<ellipse cx="0" cy="${dy}" rx="19" ry="8.5" fill="${f}"/>`;
  const man = figurine(x, pictures);
  // the weapon seal goes on last, over the foot of the morale flag
  const seal = man ? `<g transform="translate(-19 8)" pointer-events="none">${badge(x.type, 11, sealOf(x))}</g>` : "";
  let s = "";
  if (man) {
    // centred on the cell and wider than the base, so it reads as a coloured rim round it
    s += foe
      ? `<polygon points="${pts(Array.from({ length: 28 }, (_, i) => [Math.cos((i / 28) * Math.PI * 2) * 21 * (i % 2 ? 0.88 : 1.08), FOOT + 1 + Math.sin((i / 28) * Math.PI * 2) * 12 * (i % 2 ? 0.88 : 1.08)]))}" fill="${col}" stroke="#1d0706" stroke-width=".8"/>`
      : `<ellipse cx="0" cy="${FOOT + 1}" rx="21" ry="12" fill="${col}" stroke="#f3e6c8" stroke-width="1.3"/>`;
    // a tap anywhere on the standee's own height picks its cell; the picture itself passes taps to the cell behind
    s += `<rect x="-17" y="-22" width="34" height="38" fill="transparent"/><g pointer-events="none">${man.svg}</g>`;
  } else {
    s += small ? "" : `<ellipse cx="7" cy="19" rx="22" ry="9" fill="#000" opacity=".34"/>`;
    s += disc(16, dark) + disc(11.5, col) + (foe ? "" : `<ellipse cx="0" cy="11.5" rx="16" ry="6.6" fill="none" stroke="#f3e6c8" stroke-width="1.3"/>`);
    s += `<path d="${card}" transform="translate(1.6 0)" fill="#6b5430"/><path d="${card}" fill="url(#kmCard)" stroke="${x.cmd ? "#c99a24" : "#7d6338"}" stroke-width="${x.cmd ? 2.4 : 1.2}"/>`;
    s += `<g fill="#2a1d12" transform="translate(0 -3) scale(.92)">${(x.beast && SIL[x.beast]) || SIL[x.beast ? "wolf" : x.type]}</g>`;
    s += `<rect x="-10" y="9" width="20" height="15" rx="7" fill="${dark}" stroke="#f3e6c8" stroke-width="1.1"/>` + glyph(x.type, 0, 16.5, 0.62, "#fff6df", 2.7);
  }
  if (small) return s + seal;
  if (x.cmd) s += crown(0, man ? man.top - 5 : foe ? -33 : -31, 0.8, "#f4cd55", "#4d3600");
  s +=
    `<g transform="translate(${man ? -20 : -17} -8)"><path d="M0,18 V-10" stroke="#e9e0cc" stroke-width="1.6"/><circle cx="0" cy="-11" r="1.8" fill="#e9e0cc"/>` +
    [
      `<path d="M0,-9 L-8,-3 L-5,-1 L-8,4 L0,2 Z" fill="#f4f1ea" stroke="#9c2a2e" stroke-width="1.2"/>`,
      `<path d="M0,-9 L-11,-5 L-6,-3.5 L-11,-1 L0,0 Z" fill="#f0b52e" stroke="#4d3600" stroke-width="1"/>`,
      `<path d="M0,-9 L-11,-4.5 L0,0 Z" fill="#7fd18b" stroke="#183a1f" stroke-width="1"/>`,
    ][mood(x.morale)] +
    `</g>`;
  const hpc = x.hp > 0.6 ? "#8fe08a" : x.hp > 0.3 ? "#ffc94d" : "#ff8b82";
  const bar = man ? 15 : 23;
  s += `<rect x="-14" y="${bar}" width="28" height="5" rx="2.5" fill="#120a05" stroke="#f3e6c8" stroke-width=".6"/><rect x="-13" y="${bar + 1}" width="${n1(26 * x.hp)}" height="3" rx="1.5" fill="${hpc}"/>`;
  if (x.max > 1) s += `<g transform="translate(17 8)"><circle cx="1" cy="2" r="11" fill="#000" opacity=".35"/><circle r="11" fill="#fbf0d4" stroke="${col}" stroke-width="2.4"/>${txt(0, 0.5, x.count, x.count > 99 ? 9.5 : 11, "#2a1d12")}</g>`;
  return s + seal;
}
const label = (x: Figure) => {
  if (!x.cmd) return "";
  const name = x.name.split(" ")[0];
  const w = Math.max(42, name.length * 6.5 + 8);
  const foe = x.side === "them"; // an enemy's name stands on red, ours on gold
  return `<g transform="translate(0 ${x.beast ? 33 : 27})"><rect x="${-w / 2}" y="-6.5" width="${n1(w)}" height="13" rx="2" fill="${foe ? "#8f2a26" : "#e5c277"}" stroke="${foe ? "#3d0d0b" : "#6b4b12"}" stroke-width="1"/>${txt(0, 0.5, name, 11, foe ? "#fff0dc" : "#2a1d12")}</g>`;
};

/** A figure alone, as a whole <svg>, for the queue, the card and the tray. */
export function miniSvg(x: Figure, size: number, pictures: Pictures) {
  const face = faceOf(x, pictures);
  return face
    ? `<svg width="${size}" height="${size}" viewBox="-20 -31 40 49" aria-hidden="true"><g clip-path="url(#kmArch)">${face}</g><path d="M-14,11 V-17 C-14,-31 14,-31 14,-17 V11 Z" fill="none" stroke="#c99a24" stroke-width="2.4"/><g transform="translate(0 9)">${badge(x.type, 10, sealOf(x))}</g></svg>`
    : standeeSvg(x, size, pictures);
}

// ---------- the ground ----------
const TILE: Record<string, [string, string]> = { p: ["#a9b86e", "#8e9d56"], f: ["#6d8b52", "#58743f"], h: ["#c2a06a", "#a58352"] };
function cone(x: number, y: number, s: number) {
  return `<ellipse cx="${n1(x + 3 * s)}" cy="${n1(y + 1)}" rx="${n1(7 * s)}" ry="${n1(2.6 * s)}" fill="#14200d" opacity=".4"/><path d="M${n1(x)},${n1(y - 17 * s)} L${n1(x + 6 * s)},${n1(y)} Q${n1(x)},${n1(y + 3 * s)} ${n1(x - 6 * s)},${n1(y)} Z" fill="#3f6b3b"/><path d="M${n1(x)},${n1(y - 17 * s)} L${n1(x - 6 * s)},${n1(y)} Q${n1(x - 3 * s)},${n1(y + 2 * s)} ${n1(x - 1)},${n1(y + 1)} Z" fill="#6a9457"/>`;
}
function hexTile(G: Geo, c: number, rr: number, t: string, art: boolean) {
  const r = rnd(c * 59 + rr * 23 + 1);
  const [a, b] = TILE[t];
  const [x, y] = G.pos(c, rr);
  const p = G.corners(c, rr, 0.94);
  const cx = G.corners(c, rr, 0.86);
  if (art) {
    const options = atlas.ground[t as "p" | "f" | "h"] || atlas.ground.p;
    const [tx, ty] = options[Math.floor(r() * options.length)];
    const id = `kmTile${G.turn ? "T" : "F"}${c}_${rr}`;
    const texture = `<defs><clipPath id="${id}"><polygon points="${pts(cx)}"/></clipPath></defs><g clip-path="url(#${id})">${crop(groundUrl, [tx, ty, atlas.groundSize, atlas.groundSize], x - 30, y - 30 * G.k, 60, n1(60 * G.k), atlas.groundAtlas[0], atlas.groundAtlas[1])}</g>`;
    const trees = t === "f" ? prop("tree", x - 14, y - 1, 20, 25, 0) + prop("tree", x + 14, y + 13 * G.k, 20, 25, 1) : "";
    return `<polygon points="${pts(p.map(([px, py]) => [px, py + 2]))}" fill="#3a2715"/><polygon points="${pts(p)}" fill="${b}"/>${texture}${trees}`;
  }
  let s = `<polygon points="${pts(p.map(([px, py]) => [px, py + 2]))}" fill="#3a2715"/><polygon points="${pts(p)}" fill="${b}"/><polygon points="${pts(cx.map(([px, py]) => [px - 0.8, py - 0.8]))}" fill="${a}"/>`;
  for (let i = 0; i < 12; i++) s += `<circle cx="${n1(x + (r() - 0.5) * 34)}" cy="${n1(y + (r() - 0.5) * 34 * G.k)}" r="${n1(0.8 + r() * 1.1)}" fill="${r() < 0.5 ? "#fff6cf" : "#2d2a10"}" opacity=".3"/>`;
  if (t === "f") s += cone(x - 15, y - 3 * G.k, 0.9) + cone(x + 15, y - G.k, 0.8) + cone(x - 11, y + 18 * G.k, 0.7) + cone(x + 13, y + 17 * G.k, 0.85);
  if (t === "h") {
    for (const [k, d, col] of [[0.66, 4, "#cdac76"], [0.4, 8, "#dcbf8b"]] as [number, number, string][]) {
      s += `<polygon points="${pts(G.corners(c, rr, k).map(([px, py]) => [px, py - d + 3]))}" fill="#6f5330"/><polygon points="${pts(G.corners(c, rr, k).map(([px, py]) => [px, py - d]))}" fill="${col}"/>`;
    }
  }
  return s;
}
/** The table and the tiles: built once per battle and orientation. */
export function groundSvg(G: Geo, terrain: string[], art = false) {
  const r = rnd(11);
  let s = "";
  for (let y = -500, i = 0; y < G.h + 500; y += 46, i++) {
    s += `<rect x="-900" y="${y}" width="${n1(G.w + 1800)}" height="46" fill="${["#3a2416", "#412919", "#362113"][i % 3]}"/><path d="M-900,${y} h${n1(G.w + 1800)}" stroke="#1c1009" stroke-width="2"/>`;
    for (let k = 0; k < 5; k++) {
      const x = r() * (G.w + 200) - 100;
      const yy = y + 8 + r() * 30;
      s += `<path d="M${n1(x)},${n1(yy)} q${n1(30 + r() * 30)},${n1(-5 + r() * 10)} ${n1(80 + r() * 60)},${n1(-3 + r() * 6)}" fill="none" stroke="#5a3a22" stroke-width="1" opacity=".6"/>`;
    }
  }
  s += eachCell(G, (c, rr) => `<polygon points="${pts(G.corners(c, rr, 1.07).map(([x, y]) => [x + 4, y + 9]))}" fill="#140b05" opacity=".75"/>`);
  s += eachCell(G, (c, rr) => `<polygon points="${pts(G.corners(c, rr, 1.09).map(([x, y]) => [x, y + 4]))}" fill="#7a5530"/>`);
  s += eachCell(G, (c, rr) => `<polygon points="${pts(G.corners(c, rr, 1.09))}" fill="#b3875090"/>`);
  s += eachCell(G, (c, rr, k) => `<g class="cell" data-cell="${k}">${hexTile(G, c, rr, terrain[rr][c], art)}<polygon class="hl" points="${pts(G.corners(c, rr, 0.9))}" fill="transparent"/></g>`);
  return s;
}

// ---------- conditions, blockers, marks ----------
/** Burning cells: a red wash and three tongues of flame, the same with or without the painted art. */
function flames(G: Geo, cells: string[]) {
  let s = "";
  for (const k of cells) {
    const [c, rr] = unkey(k);
    const [x, y] = G.pos(c, rr);
    s += `<polygon points="${pts(G.corners(c, rr, 0.9))}" fill="#d2461e" opacity=".32"/>`;
    for (const [dx, h] of [[-9, 14], [0, 20], [9, 13]]) {
      const bx = n1(x + dx), by = n1(y + 6);
      s += `<path d="M${n1(bx - 5)} ${by} Q${bx} ${n1(by - h * 1.3)} ${n1(bx + 5)} ${by} Z" fill="#ff8a2a" stroke="#8a2408" stroke-width="1.2" opacity=".9"/><path d="M${n1(bx - 2.4)} ${by} Q${bx} ${n1(by - h * 0.7)} ${n1(bx + 2.4)} ${by} Z" fill="#ffe27a"/>`;
    }
  }
  return `<g pointer-events="none">${s}</g>`;
}
function condition(G: Geo, kind: "mud" | "holy", cells: string[], art: boolean) {
  if (!cells.length) return "";
  let s = "";
  const r = rnd(kind === "mud" ? 5 : 9);
  for (const k of cells) {
    const [c, rr] = unkey(k);
    const [x, y] = G.pos(c, rr);
    if (art) {
      if (kind === "holy") s += prop("holy", x, y + 24 * G.k, 48, 48 * G.k);
      else {
        const [tx, ty] = atlas.ground.mud[Math.floor(r() * atlas.ground.mud.length)];
        const id = `kmMud${G.turn ? "T" : "F"}${c}_${rr}`;
        s += `<defs><clipPath id="${id}"><polygon points="${pts(G.corners(c, rr, 0.9))}"/></clipPath></defs><g clip-path="url(#${id})">${crop(groundUrl, [tx, ty, atlas.groundSize, atlas.groundSize], x - 30, y - 30 * G.k, 60, n1(60 * G.k), atlas.groundAtlas[0], atlas.groundAtlas[1])}</g>`;
      }
      continue;
    }
    s +=
      kind === "mud"
        ? `<polygon points="${pts(G.corners(c, rr, 0.9))}" fill="#3f2a15" opacity=".4"/><ellipse cx="${n1(x + r() * 6 - 3)}" cy="${n1(y + r() * 6 - 3)}" rx="19" ry="13" fill="#4a2f17" opacity=".8"/><ellipse cx="${n1(x - 6)}" cy="${n1(y - 5)}" rx="8" ry="3" fill="#fff" opacity=".28"/><circle cx="${n1(x + 11)}" cy="${n1(y + 5)}" r="2.2" fill="#fff" opacity=".3"/>`
        : `<polygon points="${pts(G.corners(c, rr, 0.9))}" fill="url(#kmHoly)"/><circle cx="${n1(x)}" cy="${n1(y + 2)}" r="20" fill="none" stroke="#8a6410" stroke-width="4"/><circle cx="${n1(x)}" cy="${n1(y)}" r="20" fill="none" stroke="#ffdf73" stroke-width="2.4"/>`;
  }
  const d = outline(G, cells);
  return (
    s +
    (kind === "mud"
      ? `<path d="${d}" fill="none" stroke="#2a1a0c" stroke-width="6" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#c49a62" stroke-width="3" stroke-dasharray="3 4" stroke-linecap="round"/>`
      : `<path d="${d}" fill="none" stroke="#5e4305" stroke-width="5.5" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#ffd75a" stroke-width="3" stroke-dasharray="1 6" stroke-linecap="round"/>`)
  );
}
const conditionLabel = (kind: "mud" | "holy", x: number, y: number, text: string) => {
  const w = Math.max(46, text.length * 6.6 + 12);
  return `<g transform="translate(${x} ${y}) rotate(${kind === "mud" ? -3 : 3})" pointer-events="none"><rect x="${n1(-w / 2 + 2)}" y="-6" width="${n1(w)}" height="16" rx="3" fill="#000" opacity=".4"/><rect x="${n1(-w / 2)}" y="-8" width="${n1(w)}" height="16" rx="3" fill="#fbf0d4" stroke="#7a5530" stroke-width="1.2"/>${txt(0, 0.5, text, 11, "#2a1d12")}</g>`;
};
function blocker(G: Geo, k: string, kind: string, art: boolean) {
  const [c, r] = unkey(k);
  const [x, y] = G.pos(c, r);
  const T = `<g transform="translate(${n1(x)} ${n1(y)})" data-cell="${k}">`;
  if (art) return `${T}${prop(kind === "rock" ? "rock" : kind === "fire" ? "fire" : "crate", 0, 4 + 13 * G.k, 48, 48)}</g>`;
  if (kind === "rock") return `${T}<ellipse cx="5" cy="14" rx="24" ry="9" fill="#000" opacity=".4"/><path d="M-22,8 C-22,-10 -12,-18 -2,-16 C10,-14 13,-4 11,8 C8,16 -18,17 -22,8 Z" fill="url(#kmPebble)"/><path d="M0,13 C0,2 5,-4 13,-3 C22,-1 24,8 20,13 C14,18 3,18 0,13 Z" fill="url(#kmPebble)"/></g>`;
  if (kind === "fire") return `${T}<ellipse cx="4" cy="15" rx="20" ry="8" fill="#000" opacity=".4"/><ellipse cx="0" cy="13" rx="20" ry="9" fill="#2b1a10"/><ellipse cx="0" cy="9" rx="20" ry="9" fill="#5b3520"/><g transform="translate(0 -3)"><g class="flame"><path d="M0,12 C-17,10 -13,-7 -6,-12 C-7,-3 0,-3 -1,-8 C0,-15 4,-18 5,-24 C8,-12 17,-6 14,4 C12,11 7,13 0,12 Z" fill="#ff7a1f" stroke="#7a2000" stroke-width="1"/></g><g class="flame f2"><path d="M0,12 C-8,11 -8,2 -3,-2 C-2,3 2,1 2,-7 C7,-1 10,3 8,8 C6,12 3,12 0,12 Z" fill="#ffe27a"/></g></g></g>`;
  let w = "";
  for (const [bx, by] of [[-22, 2], [-6, 5], [10, 2], [-14, -11], [2, -9]]) w += `<path d="M${bx},${by} l4,-5 h13 l-4,5 Z" fill="#d6b37c"/><path d="M${bx + 13},${by} l4,-5 v10 l-4,5 Z" fill="#6f4f2b"/><rect x="${bx}" y="${by}" width="13" height="10" fill="#a97f4c" stroke="#4d3419" stroke-width="1"/>`;
  return `${T}<ellipse cx="5" cy="15" rx="27" ry="7" fill="#000" opacity=".4"/>${w}</g>`;
}
const hitSvg = (text: string, heal: boolean, plain: boolean) =>
  `${plain ? "" : `<g class="fx-splash">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<path transform="rotate(${a})" d="M-3,-14 L0,-30 L3,-14 Z" fill="${heal ? "#b9f0c0" : "#fff3c4"}"/>`).join("")}</g>`}<g class="fx-num"><g transform="translate(0 -16)"><rect x="-21" y="-13" width="42" height="26" rx="5" fill="#fbf0d4" stroke="${heal ? "#2f7d3f" : "#8f2a26"}" stroke-width="2"/>${txt(0, 1, text, text.length > 4 ? 12 : 17, heal ? "#1f5a2c" : "#8f1611")}</g></g>`;

export interface Scene {
  figures: Figure[]; // those standing
  pictures: Pictures;
  art?: boolean;
  blockers: Record<string, string>;
  mud: string[];
  holy: string[];
  conditionNames: { mud: string; holy: string };
  fire?: string[]; // burning cells, drawn whatever the layer toggle says
  layer: boolean;
  named?: string | null; // the cell whose ground is named: under the mouse, or the last one tapped
  zone: string[] | null; // the deployment zone
  selected: Figure | null;
  moves: string[]; // where the selected figure may walk
  range: string[]; // what it reaches
  aura: boolean;
  marked: string[]; // figures an ability may be aimed at
  ghost: string | null;
  target: Figure | null;
  actor: Figure | null;
  ranged: boolean; // the actor's blow flies in an arc
  helpers: Figure[]; // friends whose flank counts against the target
  flankLabel: string;
  fx: Fx[];
  now: number;
}

/** Everything above the tiles, in the mock's order: conditions, moves and reach, blockers, figures, names, marks. */
export function sceneSvg(G: Geo, S: Scene) {
  let over = "";
  if (S.layer) over += condition(G, "mud", S.mud, !!S.art) + condition(G, "holy", S.holy, !!S.art);
  if (S.fire?.length) over += flames(G, S.fire);
  if (S.zone) {
    over +=
      S.zone.map((k) => `<polygon points="${pts(G.corners(...unkey(k), 0.86))}" fill="#9fd2ff" opacity=".34"/>`).join("") +
      `<path d="${outline(G, S.zone)}" fill="none" stroke="#0c2c44" stroke-width="6"/><path d="${outline(G, S.zone)}" fill="none" stroke="#bfe6ff" stroke-width="3" stroke-dasharray="10 6"/>`;
  }
  const sel = S.selected;
  for (const k of S.moves) {
    const [c, r] = unkey(k);
    const [x, y] = G.pos(c, r);
    over += `<polygon points="${pts(G.corners(c, r, 0.86))}" fill="#dff4ff" opacity=".34"/><ellipse cx="${n1(x)}" cy="${n1(y + 2)}" rx="8" ry="4.4" fill="#0e3450"/><ellipse cx="${n1(x)}" cy="${n1(y)}" rx="8" ry="4.4" fill="#bfe6ff"/>`;
  }
  if (S.range.length) {
    const d = outline(G, S.range);
    over += `<path d="${d}" fill="none" stroke="#2b0d08" stroke-width="5.5" stroke-linecap="round"/><path class="march" d="${d}" fill="none" stroke="#ff8d6b" stroke-width="3" stroke-dasharray="5 7" stroke-linecap="round"/>`;
  }
  if (sel && S.aura) over += `<path d="${outline(G, [key(sel.c, sel.r), ...neighbours(sel.c, sel.r).filter(([c, r]) => inBoard(c, r)).map(([c, r]) => key(c, r))])}" fill="none" stroke="#f4cd55" stroke-width="1.6" stroke-dasharray="2 5" stroke-linecap="round"/>`;
  if (sel) over += `<polygon points="${pts(G.corners(sel.c, sel.r, 0.92))}" fill="#fff3c4" fill-opacity=".35" stroke="#fff3c4" stroke-width="3.5"/>`;

  let s = `<g pointer-events="none">${over}</g>`;
  s += Object.entries(S.blockers).map(([k, kind]) => blocker(G, k, kind, !!S.art)).join("");

  // figures far to near, their names above all of them
  const leaving = S.fx.filter((f): f is Extract<Fx, { kind: "leave" }> => f.kind === "leave").map((f) => f.figure);
  const order = [...S.figures, ...leaving].sort((p, q) => G.pos(p.c, p.r)[1] - G.pos(q.c, q.r)[1]);
  const wrap = (x: Figure, inner: string, attrs: string) => {
    const [px, py] = G.pos(x.c, x.r);
    const gone = S.fx.find((f) => f.kind === "leave" && f.id === x.id);
    const mv = S.fx.find((f) => f.kind === "move" && f.id === x.id) as Extract<Fx, { kind: "move" }> | undefined;
    const hit = S.fx.find((f) => f.kind === "hit" && f.id === x.id && !f.heal);
    let cls = "";
    let style = "";
    const live = gone || (mv && (mv.path?.length || 0) <= 1 ? mv : null) || hit;
    if (gone) {
      const [fx, fy] = G.flee(x.side);
      cls = "routing";
      style = `--fx:${fx}px;--fy:${fy}px;`;
    } else if (mv && (mv.path?.length || 0) > 1) {
      // a walk of several cells: one nested hop per cell, each in its own slice of time, so the figure follows the
      // cells the rules walked (around rocks and crates) instead of gliding straight from the start to the end
      const cells = [mv.from, ...mv.path!];
      const steps = cells.length - 1;
      const d = walkMs(steps) / steps;
      const ago = Math.round(S.now - mv.t0);
      for (let j = 1; j <= steps; j++) {
        const [ax, ay] = G.pos(cells[j - 1][0], cells[j - 1][1]);
        const [bx, by] = G.pos(cells[j][0], cells[j][1]);
        inner = `<g class="stepping" style="--dx:${n1(ax - bx)}px;--dy:${n1(ay - by)}px;--d:${Math.round(d)}ms;--t:${Math.round((j - 1) * d) - ago}ms">${inner}</g>`;
      }
    } else if (mv) {
      const [ox, oy] = G.pos(mv.from[0], mv.from[1]);
      cls = "moving";
      style = `--dx:${n1(ox - px)}px;--dy:${n1(oy - py)}px;`;
    } else if (hit) cls = "struck";
    if (live) style += `--t:${Math.round(live.t0 - S.now)}ms`; // later than now when a spell is still on its way
    return `<g transform="translate(${n1(px)} ${n1(py)})" ${attrs}><g class="${cls}" style="${style}">${inner}</g></g>`;
  };
  s += order
    .map((x) => {
      let marks = "";
      if (x.guard || x.braced) marks += `<path transform="translate(-18 6)" d="M-6,-7 H6 V0 C6,4 3,7 0,8 C-3,7 -6,4 -6,0 Z" fill="#fff3c4" stroke="#2b0d08" stroke-width="1.6"/>`;
      if (S.fx.some((f) => f.kind === "leave" && f.id === x.id)) marks += `<g transform="translate(0 -22)"><path d="M0,10 V-10" stroke="#2b0d08" stroke-width="2.2"/><path d="M1,-10 q9,-3 16,2 l-4,5 q-5,-3 -12,-1 Z" fill="#fff" stroke="#9c2a2e" stroke-width="1.2"/></g>`;
      if (S.marked.includes(x.id)) marks += `<circle class="pulse" r="25" fill="none" stroke="#ffd75a" stroke-width="3"/>`;
      return wrap(x, token(x, S.pictures, false) + marks, `class="unit" data-cell="${key(x.c, x.r)}"`);
    })
    .join("");
  s += `<g pointer-events="none">${order.map((x) => wrap(x, label(x), "")).join("")}`;

  // the ground of one cell is named, the one under the mouse or the last tapped, so no banner lies over the figures
  const ground = S.layer && S.named ? (["mud", "holy"] as const).find((k) => S[k].includes(S.named!)) : undefined;
  if (ground) {
    const [cx, cy] = G.pos(...unkey(S.named!));
    s += conditionLabel(ground, n1(Math.max(40, Math.min(G.w - 40, cx))), n1(cy + (S.figures.some((u) => `${u.c},${u.r}` === S.named) ? 40 : 4)), S.conditionNames[ground]);
  }

  const a = S.actor;
  // the move not yet confirmed. Drawn with no pointer events: a tap on the ghost or on its line goes to the cell
  // under it, so the second tap on the cell confirms the walk (it went nowhere before).
  if (S.ghost && a) {
    const [c, r] = unkey(S.ghost);
    const [x1, y1] = G.pos(a.c, a.r);
    const [x2, y2] = G.pos(c, r);
    const path = `M${n1(x1)},${n1(y1)} L${n1(x2)},${n1(y2)}`;
    s += `<g pointer-events="none"><path d="${path}" stroke="#2b0d08" stroke-width="6" stroke-linecap="round"/><path class="march" d="${path}" stroke="#fff3c4" stroke-width="2.6" stroke-dasharray="7 5" stroke-linecap="round"/><g transform="translate(${n1(x2)} ${n1(y2)})" opacity=".7">${token(a, S.pictures, true)}</g></g>`;
  }
  // the blow not yet confirmed
  const t = S.target;
  if (t && a) {
    s += `<g pointer-events="none">`; // the aim marks let a tap through to the figure under them
    const [x1, y1] = G.pos(a.c, a.r);
    const [x2, y2] = G.pos(t.c, t.r);
    const len = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / len;
    const uy = (y2 - y1) / len;
    const bend = S.ranged ? 34 : 6;
    const ex = x2 - ux * 22;
    const ey = y2 - uy * 22;
    const mx = (x1 + x2) / 2 + uy * bend;
    const my = (y1 + y2) / 2 - ux * bend;
    if (t.id !== a.id) {
      const path = `M${n1(x1 + ux * 18)},${n1(y1 + uy * 18)} Q${n1(mx)},${n1(my)} ${n1(ex)},${n1(ey)}`;
      const ang = (Math.atan2(ey - my, ex - mx) * 180) / Math.PI;
      s += `<path d="${path}" fill="none" stroke="#2b0707" stroke-width="7" stroke-linecap="round"/><path class="march" d="${path}" fill="none" stroke="#ffb3a6" stroke-width="3" stroke-dasharray="8 4" stroke-linecap="round"/><path transform="translate(${n1(ex)} ${n1(ey)}) rotate(${n1(ang)})" d="M9,0 L-5,-8 L-2,0 L-5,8 Z" fill="#ffb3a6" stroke="#2b0707" stroke-width="2"/>`;
    }
    s += `<g transform="translate(${n1(x2)} ${n1(y2)})"><circle class="pulse" r="25" fill="none" stroke="#ff6b5e" stroke-width="2.6"/><path d="M0,-31 V-20 M0,31 V20 M-31,0 H-20 M31,0 H20" stroke="#ff6b5e" stroke-width="2.6"/></g>`;
    for (const f of S.helpers) {
      const [fx, fy] = G.pos(f.c, f.r);
      s += `<path d="M${n1(fx)},${n1(fy)} L${n1((fx + x2) / 2)},${n1((fy + y2) / 2)}" stroke="#ffd75a" stroke-width="3" stroke-dasharray="2 4" stroke-linecap="round"/><g transform="translate(${n1((fx + x2) / 2)} ${n1((fy + y2) / 2)})"><rect x="-13" y="-7.5" width="26" height="15" rx="4" fill="#ffd75a" stroke="#4d3600"/>${txt(0, 0.5, S.flankLabel, 9.5, "#2b1c00")}</g>`;
    }
    s += `</g>`;
  }
  for (const f of S.fx) if (f.kind === "spell") s += `<g class="spell">${spellSvg(G, { ...f, id: f.spell }, Math.round(S.now - f.t0), f.n)}</g>`;
  for (const f of S.fx) {
    if (f.kind !== "hit") continue;
    const [x, y] = G.pos(f.c, f.r);
    s += `<g transform="translate(${n1(x)} ${n1(y - (f.row || 0) * 28)})" style="--t:${Math.round(f.t0 - S.now)}ms">${hitSvg(f.label, !!f.heal, !!f.plain)}</g>`;
  }
  return `${s}</g>`;
}
