// What a spell looks like on the battle board: one short effect per spell, drawn in code as SVG
// strings like the rest of the scene and moved by CSS (`km-sp-…` in battle.css). An effect only shows what the rules have
// already decided; `spellLag` is when its blow lands, so the numbers come up then and not at the cast.
import type { Geo } from "@/ui/battle/art";

export interface SpellCast {
  id: string; // the spell
  from: [number, number]; // the caster's cell
  to: [number, number] | null; // the cell it is aimed at
  struck: [number, number][]; // the cells of the figures it reached, in the order the rules took them
  area: [number, number][]; // the cells a splash covers or a fire takes, the aimed one first
}

type Pal = [string, string, string]; // light, body, dark
const FIRE: Pal = ["#fff3b0", "#ff8a24", "#a82a0a"];
const ICE: Pal = ["#f4fdff", "#8fdcf8", "#2b6fae"];
const EARTH: Pal = ["#e8d3a8", "#a27a4a", "#4a321a"];
const AIR: Pal = ["#ffffff", "#cfeaf2", "#7fa9bb"];
const STORM: Pal = ["#ffffff", "#a9bcff", "#4a52c0"];
const CURSE: Pal = ["#ecd0ff", "#9a52c8", "#3a1458"];
const PLAGUE: Pal = ["#e6ffb8", "#86b838", "#35561b"];
const ARCANA: Pal = ["#ffffff", "#d890ff", "#6a2fb0"];
const HEARTH: Pal = ["#fffbe0", "#ffce5c", "#b86a12"];
const BLOOD: Pal = ["#ffd0c6", "#e8384a", "#6a0a1c"];

/** When the blow of a spell lands, in ms after the cast; 0 for what is not a spell of the book. */
const FLIGHT = 340;
const FALL = 380;
const LAG: Record<string, number> = {
  fire_bolt: FLIGHT, fireball: FLIGHT, immolate: 200, wildfire: FLIGHT, firestorm: FALL,
  frost_shard: FLIGHT, frost_bind: FLIGHT, healing_tide: 150, ice_storm: FALL, wellspring: 250,
  stone_shot: FLIGHT, shatter: FLIGHT, rockfall: FALL, stone_skin: 250, earthquake: 200,
  gust: 260, lightning: 120, chain_lightning: 120, thunderclap: 150, tempest: 250,
  evil_eye: 300, wither: FLIGHT, dread: 200, life_drain: 200, pestilence: 250,
  arcane_bolt: FLIGHT, hearth_glow: 150, circle_of_wards: 250, ward: 200, flame_wall: 200,
};
export const spellLag = (id: string): number => (Object.hasOwn(LAG, id) ? LAG[id] : 0);
export const SPELL_FX = Object.keys(LAG);
/** How long an effect stays in the scene, in ms. */
export const SPELL_LIFE = 1500;

const CELL = 52; // from a cell's centre to the next one's
const n1 = (v: number) => Math.round(v * 10) / 10;
const TAU = Math.PI * 2;

// ---------- the pieces, each drawn around 0,0 ----------
const two = (d: string, p: Pal, k = 0.52, dy = 0) => `<path d="${d}" fill="${p[1]}" stroke="${p[2]}" stroke-width="1.4" stroke-linejoin="round"/><path transform="translate(0 ${dy}) scale(${k})" d="${d}" fill="${p[0]}"/>`;
const flame = (p = FIRE) => two("M0 10C-9 10-11 2-7-4C-6-1-4 0-3-2C-1-7-3-12-1-17C5-12 5-7 7-4C11 2 8 10 0 10Z", p, 0.5, 4);
const shard = () => two("M0-15L4-3L2 11L0 14L-3 11L-4-3Z", ICE, 0.5);
const rock = () => two("M-10 2L-7-7L2-10L9-4L10 4L3 9L-6 8Z", EARTH, 0.5, -2);
const star = (p: Pal) => two("M0-13C1-4 4-1 13 0C4 1 1 4 0 13C-1 4-4 1-13 0C-4-1-1-4 0-13Z", p, 0.5);
const drop = (p: Pal) => two("M0-8C4-3 5 0 5 3C5 6 3 8 0 8C-3 8-5 6-5 3C-5 0-4-3 0-8Z", p, 0.45, 1);
const orb = (p: Pal, r = 8) => `<circle r="${r + 4}" fill="${p[1]}" opacity=".35"/><circle r="${r}" fill="${p[1]}" stroke="${p[2]}" stroke-width="1.4"/><circle cx="${n1(-r * 0.25)}" cy="${n1(-r * 0.3)}" r="${n1(r * 0.5)}" fill="${p[0]}"/>`;
const puff = (p: Pal) => `<path d="M-15 7C-22 6-21-4-14-4C-14-12-4-15 0-9C5-15 15-12 14-4C22-4 22 7 15 7Z" fill="${p[1]}" stroke="${p[2]}" stroke-width="1" opacity=".85"/><path d="M-10-2C-9-7-4-8-1-5" fill="none" stroke="${p[0]}" stroke-width="2" stroke-linecap="round"/>`;
const swirl = () => `<g fill="none" stroke-linecap="round" stroke="${AIR[2]}" stroke-width="4.6"><path d="M-22-6H4C12-6 12-16 5-16M-24 2H12C21 2 20 13 12 12M-16 9H-1"/></g><g fill="none" stroke-linecap="round" stroke="${AIR[0]}" stroke-width="2.4"><path d="M-22-6H4C12-6 12-16 5-16M-24 2H12C21 2 20 13 12 12M-16 9H-1"/></g>`;
const skull = () => `<path d="M0-17C11-17 16-9 15-1C14 4 12 6 10 8L9 15H-9L-10 8C-12 6-14 4-15-1C-16-9-11-17 0-17Z" fill="${CURSE[0]}" stroke="${CURSE[2]}" stroke-width="1.8"/><path d="M-10-2C-8-6-3-6-2-2C-2 2-4 4-7 4C-10 4-11 1-10-2ZM10-2C8-6 3-6 2-2C2 2 4 4 7 4C10 4 11 1 10-2ZM0 4L2 8H-2Z" fill="${CURSE[2]}"/>`;
const eye = () => `<path d="M-22 0C-13-12-6-15 0-15C6-15 13-12 22 0C13 11 6 14 0 14C-6 14-13 11-22 0Z" fill="${CURSE[1]}" stroke="${CURSE[2]}" stroke-width="2"/><path d="M-16 0C-9-8-4-10 0-10C4-10 9-8 16 0C9 8 4 9 0 9C-4 9-9 8-16 0Z" fill="${CURSE[0]}"/><circle r="6.5" fill="#c8202c"/><ellipse rx="2" ry="6" fill="#170d08"/>`;
const shield = (p: Pal) => `<path d="M0-20L15-14V0C15 10 7 17 0 21C-7 17-15 10-15 0V-14Z" fill="${p[1]}" fill-opacity=".45" stroke="${p[0]}" stroke-width="2.4"/>`;
const slab = () => two("M-7-10L6-12L9 6L0 12L-8 7Z", EARTH, 0.5, -1);

export function spellSvg(G: Geo, S: SpellCast, ago: number, seed: number): string {
  // the same effect must come out the same each time the scene is redrawn
  let s = (seed * 2654435761) >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const time = (at: number, d: number) => `--t:${Math.round(at - ago)}ms;--d:${d}ms`;
  const put = (x: number, y: number, body: string) => `<g transform="translate(${n1(x)} ${n1(y)})">${body}</g>`;
  const anim = (kind: string, at: number, d: number, body: string, vars = "") => `<g class="sp-${kind}" style="${time(at, d)};${vars}">${body}</g>`;
  const P = (c: [number, number], up = 0) => { const [x, y] = G.pos(c[0], c[1]); return [x, y - up]; };
  const BODY = 14; // a figure is struck in the body, not at its feet

  // from one cell to another, turned to face the way it flies (`face`: the piece points up when drawn)
  const fly = (a: number[], b: number[], body: string, at = 0, d = FLIGHT, face = false) => {
    const turn = face ? (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI + 90 : 0;
    return put(b[0], b[1], anim("fly", at, d, `<g transform="rotate(${n1(turn)})">${body}</g>`, `--dx:${n1(a[0] - b[0])}px;--dy:${n1(a[1] - b[1])}px`));
  };
  // a bright trail of a few smaller pieces behind what flies
  const trail = (a: number[], b: number[], p: Pal) => [1, 2, 3].map((i) => fly(a, b, `<circle r="${6 - i * 1.4}" fill="${p[1]}" opacity="${n1(0.8 - i * 0.18)}"/>`, i * 45)).join("");
  const fall = (b: number[], body: string, at = 0, d = FALL) => put(b[0], b[1], anim("fall", at, d, body));
  const flash = (b: number[], p: Pal, at: number, r = 26) => put(b[0], b[1], anim("flash", at, 420, `<circle r="${r}" fill="${p[1]}" opacity=".7"/><circle r="${n1(r * 0.55)}" fill="${p[0]}"/>`));
  // a ring that lies on the ground and spreads to `r` pixels
  const ring = (b: number[], p: Pal, at: number, r: number, d = 650, w = 5) =>
    put(b[0], b[1], `<g transform="scale(1 ${G.k})">${anim("ring", at, d, `<circle r="${n1(r)}" fill="${p[1]}" fill-opacity=".16" stroke="${p[2]}" stroke-width="${w + 2.5}"/><circle r="${n1(r)}" fill="none" stroke="${p[0]}" stroke-width="${w}"/>`)}</g>`);
  // pieces thrown out from a point
  const spray = (b: number[], piece: () => string, at: number, n: number, r: number, size = 0.5) => {
    let out = "";
    const a0 = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * TAU + (rnd() - 0.5) * 0.5;
      const k = r * (0.7 + rnd() * 0.5);
      out += put(b[0], b[1], anim("spray", at, 560, `<g transform="rotate(${n1((a * 180) / Math.PI + 90)}) scale(${size})">${piece()}</g>`, `--dx:${n1(Math.cos(a) * k)}px;--dy:${n1(Math.sin(a) * k * G.k - 6)}px`));
    }
    return out;
  };
  // pieces that rise slowly round a figure
  const rise = (b: number[], piece: () => string, at: number, n: number, size = 0.6) => {
    let out = "";
    for (let i = 0; i < n; i++) out += put(b[0] - 18 + (36 * (i + 0.5)) / n, b[1] + 6 - rnd() * 14, anim("rise", at + rnd() * 260, 800, `<g transform="scale(${size})">${piece()}</g>`));
    return out;
  };
  // a piece that stands up on the spot and fades
  const grow = (b: number[], body: string, at: number, d = 800) => put(b[0], b[1], anim("grow", at, d, body));
  const bolt = (a: number[], b: number[], at: number) => {
    const n = 6;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dy) || 1;
    let d = `M${n1(a[0])},${n1(a[1])}`;
    for (let i = 1; i < n; i++) {
      const off = (rnd() - 0.5) * Math.min(26, len * 0.35);
      d += `L${n1(a[0] + (dx * i) / n - (dy / len) * off)},${n1(a[1] + (dy * i) / n + (dx / len) * off)}`;
    }
    d += `L${n1(b[0])},${n1(b[1])}`;
    return anim("bolt", at, 620, `<path d="${d}" fill="none" stroke="${STORM[2]}" stroke-width="9" stroke-linejoin="round" opacity=".55"/><path d="${d}" fill="none" stroke="${STORM[1]}" stroke-width="5" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>`);
  };
  const cracks = (b: number[], at: number, r: number) => {
    let d = "";
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + rnd() * 0.7;
      const m = a + (rnd() - 0.5) * 0.7;
      d += `M0,0L${n1(Math.cos(m) * r * 0.5)},${n1(Math.sin(m) * r * 0.5 * G.k)}L${n1(Math.cos(a) * r)},${n1(Math.sin(a) * r * G.k)}`;
    }
    return grow(b, `<path d="${d}" fill="none" stroke="#1c120a" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${FIRE[1]}" stroke-width="1.4" stroke-linecap="round"/>`, at, 900);
  };

  const lag = spellLag(S.id);
  const a = P(S.from, BODY);
  const feet = P(S.from);
  const aim = S.to ?? S.from;
  const b = P(aim, BODY);
  const ground = P(aim);
  const area = S.area.length ? S.area : [aim];
  const struck = S.struck.length ? S.struck : [aim];
  const stagger = (i: number) => (i ? 50 + Math.round(rnd() * 170) : 0);

  switch (S.id) {
    case "fire_bolt": return trail(a, b, FIRE) + fly(a, b, flame(), 0, FLIGHT, true) + flash(b, FIRE, lag, 20) + spray(b, flame, lag, 6, 26);
    case "fireball": return trail(a, b, FIRE) + fly(a, b, orb(FIRE, 11)) + ring(ground, FIRE, lag, CELL * 1.45) + flash(b, FIRE, lag, 38) + spray(b, flame, lag, 10, 58, 0.75);
    case "immolate": return ring(ground, FIRE, 0, 30) + grow([ground[0] - 11, ground[1] + 4], `<g transform="scale(1.7)">${flame()}</g>`, 90) + grow([ground[0] + 11, ground[1] + 4], `<g transform="scale(1.7)">${flame()}</g>`, 150) + grow([ground[0], ground[1] + 8], `<g transform="scale(2.5)">${flame()}</g>`, 40, 1000);
    case "wildfire": return trail(a, b, FIRE) + fly(a, b, orb(FIRE, 9)) + flash(b, FIRE, lag, 28) + area.map((c, i) => grow(P(c, -4), `<g transform="scale(${i ? 1.3 : 1.8})">${flame()}</g>`, lag + (i ? 60 + i * 45 : 0), 750)).join("");
    case "firestorm": return area.map((c, i) => { const p = P(c); const t = stagger(i); return fall(p, `<g transform="rotate(180) scale(1.5)">${flame()}</g>`, t) + flash(p, FIRE, t + FALL, i ? 20 : 30) + spray(p, flame, t + FALL, 4, 24, 0.5); }).join("") + ring(ground, FIRE, FALL, CELL * 1.5);

    case "frost_shard": return trail(a, b, ICE) + fly(a, b, `<g transform="scale(1.2)">${shard()}</g>`, 0, FLIGHT, true) + flash(b, ICE, lag, 18) + spray(b, shard, lag, 7, 28);
    case "frost_bind": return trail(a, b, ICE) + fly(a, b, orb(ICE, 7)) + ring(ground, ICE, lag, 30) + [-18, -7, 6, 17].map((x, i) => grow([ground[0] + x, ground[1] + 10 - (i % 2) * 4], `<g transform="translate(0 -12) rotate(${x * 1.1}) scale(1.15)">${shard()}</g>`, lag + i * 40, 950)).join("");
    case "healing_tide": return ring(ground, ICE, 0, 34, 750) + ring(ground, ICE, 180, 26, 750, 3) + rise(b, () => drop(ICE), 60, 7, 0.9);
    case "ice_storm": return area.flatMap((c, i) => { const p = P(c, 4); const t = stagger(i); return [-9, 9].map((x, j) => { const q = [p[0] + x, p[1] + j * 5]; return fall(q, `<g transform="rotate(180) scale(1.05)">${shard()}</g>`, t + j * 90) + spray(q, shard, t + j * 90 + FALL, 3, 16, 0.38); }); }).join("") + ring(ground, ICE, FALL, CELL * 1.5);
    case "wellspring": return ring(feet, ICE, 0, CELL * 3, 900) + ring(feet, ICE, 160, CELL * 2, 850, 3) + struck.map((c) => rise(P(c, BODY), () => drop(ICE), 220, 5, 0.9)).join("");

    case "stone_shot": return fly(a, b, `<g transform="scale(1.15)">${rock()}</g>`) + flash(b, EARTH, lag, 16) + spray(b, rock, lag, 6, 28, 0.42);
    case "shatter": return fly(a, b, slab(), 0, FLIGHT, true) + flash(b, EARTH, lag, 18) + grow(b, `<path d="M-15-15L-4-4L-9 3L4 8L1 16M15-13L5-3L12 6" fill="none" stroke="#1c120a" stroke-width="4.4" stroke-linejoin="round"/><path d="M-15-15L-4-4L-9 3L4 8L1 16M15-13L5-3L12 6" fill="none" stroke="#fff6de" stroke-width="1.8" stroke-linejoin="round"/>`, lag, 650) + spray(b, () => two("M-7-6L7-8L4 7L-5 6Z", ["#f0f4f6", "#9aa7b0", "#3a444c"]), lag, 7, 32, 0.6);
    case "rockfall": return area.map((c, i) => { const p = P(c); const t = stagger(i); return fall(p, `<g transform="rotate(${Math.round(rnd() * 360)}) scale(${i ? 1.15 : 1.7})">${rock()}</g>`, t) + spray(p, () => puff(EARTH), t + FALL, 4, 20, 0.36); }).join("");
    case "stone_skin": return ring(ground, EARTH, 0, 30) + [[-15, 0], [15, 0], [-8, -17], [9, -17], [0, 6]].map(([x, y], i) => put(b[0] + x, b[1] + y, anim("close", i * 55, 900, slab(), `--dx:${x * 2}px;--dy:${y * 2 + 24}px`))).join("");
    case "earthquake": return ring(feet, EARTH, 0, CELL * 2.4, 800, 7) + cracks(feet, 60, CELL * 2) + struck.map((c, i) => cracks(P(c), lag + i * 40, 26) + spray(P(c), rock, lag + i * 40, 5, 24, 0.5)).join("");

    case "gust": return fly([a[0], a[1] - 6], [b[0], b[1] - 6], swirl(), 0, 420) + fly([a[0], a[1] + 9], [b[0], b[1] + 9], `<g transform="scale(.8)">${swirl()}</g>`, 90, 420) + spray(b, () => puff(AIR), lag, 5, 28, 0.35);
    case "lightning": return bolt([b[0] + 14, b[1] - 150], b, 60) + flash(b, STORM, lag, 30) + spray(b, () => star(STORM), lag, 6, 28, 0.4);
    case "chain_lightning": {
      const way = [S.from, ...struck].map((c) => P(c, BODY));
      // from the caster to the first foe, and from it to each of the others
      return way.slice(1).map((p, i) => bolt(i ? way[1] : way[0], p, 60 + i * 80) + flash(p, STORM, lag + i * 80, i ? 18 : 26)).join("");
    }
    case "thunderclap": return flash(a, STORM, 0, 34) + ring(feet, STORM, 0, CELL * 2.4, 620, 6) + ring(feet, AIR, 130, CELL * 2, 620, 3) + struck.map((c) => spray(P(c, BODY), () => star(STORM), lag + 60, 4, 22, 0.4)).join("");
    case "tempest": return struck.map((c, i) => { const p = P(c, BODY); const top = [p[0], p[1] - 92]; return grow(top, `<g transform="scale(1.5)">${puff(["#b9c3e6", "#5d6796", "#252a52"])}</g>`, i * 90, 1050) + bolt([top[0], top[1] + 8], p, 170 + i * 110) + flash(p, STORM, lag + i * 110, 26) + spray(p, () => star(STORM), lag + i * 110, 5, 26, 0.38); }).join("");

    case "evil_eye": return grow([b[0], b[1] - 26], `<g transform="scale(1.25)">${eye()}</g>`, 0, 1000) + ring(ground, CURSE, lag, 30) + flash(b, CURSE, lag, 22);
    case "wither": return trail(a, b, PLAGUE) + fly(a, b, orb(PLAGUE, 7)) + flash(b, PLAGUE, lag, 20) + rise(b, () => puff(PLAGUE), lag, 5, 0.4);
    case "dread": return ring(feet, CURSE, 0, CELL * 3, 850, 7) + ring(feet, CURSE, 180, CELL * 2.2, 800, 4) + grow([a[0], a[1] - 26], `<g transform="scale(1.25)">${skull()}</g>`, 0, 1050);
    case "life_drain": return flash(b, BLOOD, 60, 22) + ring(ground, BLOOD, 60, 28) + [0, 1, 2, 3, 4].map((i) => fly([b[0] + (rnd() - 0.5) * 18, b[1] + (rnd() - 0.5) * 18], a, drop(BLOOD), lag + i * 80, 420)).join("") + flash(a, BLOOD, lag + 520, 14);
    case "pestilence": return area.map((c, i) => grow(P(c, 8), `<g transform="scale(${i ? 1.15 : 1.5})">${puff(PLAGUE)}</g>`, 60 + stagger(i), 1000) + rise(P(c, 4), () => `<circle r="5" fill="${PLAGUE[1]}" stroke="${PLAGUE[2]}"/>`, 200, 3, 0.6)).join("") + grow([b[0], b[1] - 22], `<g transform="scale(1.1)">${skull()}</g>`, 120, 950);

    case "arcane_bolt": return trail(a, b, ARCANA) + fly(a, b, star(ARCANA)) + flash(b, ARCANA, lag, 20) + spray(b, () => star(ARCANA), lag, 6, 28, 0.42);
    case "hearth_glow": return ring(ground, HEARTH, 0, 34, 800) + flash(b, HEARTH, 60, 30) + rise(b, () => star(HEARTH), 120, 7, 0.5);
    case "circle_of_wards": return ring(feet, ARCANA, 0, CELL * 2.4, 850) + struck.map((c, i) => grow(P(c, 16), shield(ARCANA), 160 + i * 60, 1000)).join("");
    case "ward": return ring(ground, ARCANA, 0, 32, 750) + grow([b[0], b[1] - 2], `<g transform="scale(1.35)">${shield(ARCANA)}</g>`, 60, 1050);
    case "flame_wall": return area.map((c, i) => { const p = P(c); return ring(p, FIRE, i * 70, 26, 550, 3) + [-13, 0, 13].map((x, j) => grow([p[0] + x, p[1] + 8], `<g transform="scale(${j === 1 ? 2.1 : 1.6})">${flame()}</g>`, 60 + i * 70 + j * 40, 950)).join(""); }).join("");
    default: return "";
  }
}
