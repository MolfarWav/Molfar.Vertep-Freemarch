// The pictures of the spells and the magic schools, drawn in code: the painted sheets have none of them yet.
// One emblem per spell on a 96 by 96 field, lit from the upper left like the painted icons, in its school's colours. A
// picture painted later and added to the sheet atlas under the spell's id takes its place (`SheetIcon`).

type Pal = [string, string, string, string]; // light, bright, body, deep
const FIRE: Pal = ["#fff6c2", "#ffb531", "#e64f17", "#7d1c08"];
const WATER: Pal = ["#f4fdff", "#a5e4fa", "#3f93d3", "#163d72"];
const EARTH: Pal = ["#f0dcb4", "#bd9661", "#7c5a34", "#3a2612"];
const AIR: Pal = ["#ffffff", "#dcf2f7", "#94bfd1", "#40627a"];
const STORM: Pal = ["#ffffff", "#dbe6ff", "#86a4ff", "#3a3f9e"];
const CURSE: Pal = ["#efffd2", "#a9dd4c", "#58902b", "#23401a"];
const HEX: Pal = ["#f3dcff", "#b678dd", "#6d3496", "#2a0f42"];
const ARCANA: Pal = ["#ffffff", "#f3c4ff", "#b268f0", "#481d84"];
const HEARTH: Pal = ["#fffbe0", "#ffdb7a", "#e79a2e", "#7f430c"];
const BONE: Pal = ["#fffdf2", "#e6dcc0", "#b3a27c", "#5b4c31"];
const BLOOD: Pal = ["#ffd9cf", "#ff6a5a", "#c22330", "#5a0a18"];
const IRON: Pal = ["#f5f8fa", "#b9c4cc", "#77858f", "#39434a"];
const PALS = { f: FIRE, w: WATER, e: EARTH, a: AIR, s: STORM, c: CURSE, x: HEX, m: ARCANA, h: HEARTH, b: BONE, r: BLOOD, i: IRON };
type Key = keyof typeof PALS;

const INK = "#170d08";
/** A filled shape in a palette's colours with a dark edge. */
const shape = (d: string, k: Key, w = 2.6) => `<path d="${d}" fill="url(#${k})" stroke="${INK}" stroke-width="${w}" stroke-linejoin="round"/>`;
const flat = (d: string, fill: string, op = 1) => `<path d="${d}" fill="${fill}" opacity="${op}"/>`;
/** A line drawn twice: a dark one under a coloured one. */
const line = (d: string, colour: string, w = 4) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${w + 3.6}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const streak = (d: string, colour: string, w = 3, op = 0.75) => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round" opacity="${op}"/>`;
const at = (x: number, y: number, s: number, body: string, turn = 0) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${s})">${body}</g>`;
const glow = (body: string) => `<g filter="url(#glow)">${body}</g>`;
const halo = (k: Key, r = 44, op = 0.55, y = 48) => `<circle cx="48" cy="${y}" r="${r}" fill="url(#${k}r)" opacity="${op}"/>`;

// ---------- the parts, each drawn around 0,0 ----------
const FLAME = "M0 38C-22 38-32 22-25 3C-22-6-17-9-17-19C-9-14-6-8-7-1C1-9 2-25-6-39C14-32 21-16 18-3C22-6 23-11 22-16C31-3 33 12 26 24C21 33 12 38 0 38Z";
const flame = (k: Key = "f") => shape(FLAME, k) + `<g transform="translate(1 15) scale(.52)">${flat(FLAME, PALS[k][0], 0.95)}</g>`;
const rock = () =>
  shape("M-25 7L-17-17L4-26L23-13L27 9L9 24L-14 22Z", "e") +
  flat("M-17-17L4-26L1-5L-14-1Z", EARTH[0], 0.75) + flat("M1-5L23-13L27 9L9 4Z", EARTH[3], 0.4) + flat("M-14-1L1-5L9 4L9 24L-14 22L-25 7Z", EARTH[3], 0.16) +
  streak("M-14-1L1-5L9 4M1-5L4-24", EARTH[3], 1.6, 0.6);
const shard = () => shape("M0-42L13-12L8 32L0 42L-9 30L-13-10Z", "w") + flat("M0-42L-13-10L-9 30L-1 6Z", WATER[0], 0.8) + flat("M0-42L13-12L8 32L-1 6Z", WATER[2], 0.35) + streak("M-1 6L0 40", WATER[0], 1.6);
const bolt = (k: Key = "s") => shape("M10-44L-21 5L-4 6L-13 44L23-9L5-10L19-42Z", k) + flat("M8-38L-14 2L0 3L-5 22L12-6L1-7L14-38Z", "#ffffff", 0.75);
const star = (k: Key) => shape("M0-34C3-10 10-3 34 0C10 3 3 10 0 34C-3 10-10 3-34 0C-10-3-3-10 0-34Z", k) + flat("M0-17C1-5 5-1 17 0C5 1 1 5 0 17C-1 5-5 1-17 0C-5-1-1-5 0-17Z", "#ffffff", 0.95);
const drop = (k: Key) => shape("M0-30C13-11 20 0 20 11C20 23 11 31 0 31C-11 31-20 23-20 11C-20 0-13-11 0-30Z", k) + streak("M-11 12C-10 19-6 23-1 24", PALS[k][0], 3.4, 0.9);
const heart = (k: Key) => shape("M0 28C-27 9-31-7-24-17C-17-27-4-25 0-12C4-25 17-27 24-17C31-7 27 9 0 28Z", k) + streak("M-19-8C-19-13-15-17-10-16", PALS[k][0], 3.6, 0.9);
const skull = (k: Key) =>
  shape("M0-29C19-29 27-16 26-1C25 8 20 11 17 14L16 26L-16 26L-17 14C-20 11-25 8-26-1C-27-16-19-29 0-29Z", k) +
  flat("M-17-4C-15-10-6-10-4-3C-3 4-7 8-12 7C-17 6-18 1-17-4ZM17-4C15-10 6-10 4-3C3 4 7 8 12 7C17 6 18 1 17-4ZM0 7L4 15H-4Z", INK) + streak("M-7 18V25M0 19V25M7 18V25", INK, 2.4, 1) + streak("M-17-15C-13-21-7-23-1-23", PALS[k][0], 3, 0.8);
const cloud = (k: Key) => shape("M-31 14C-43 12-42-5-30-6C-30-20-12-26-4-16C4-27 24-22 24-8C40-9 42 12 29 14Z", k) + streak("M-24-3C-23-11-14-15-8-10M2-10C8-16 16-14 18-7", PALS[k][0], 3, 0.7);
const plus = (k: Key) => shape("M-6-17H6V-6H17V6H6V17H-6V6H-17V-6H-6Z", k);
const wind = (colour: string) => line("M-36-9H10C24-9 25-28 11-28C4-28 1-22 4-17", colour, 5) + line("M-40 5H27C42 5 42 25 27 25C19 25 16 18 20 13", colour, 5) + line("M-30 19H0C12 19 12 35 1 35C-5 35-7 31-5 27", colour, 4.4);
const ground = (k: Key) => shape("M8 82C20 74 34 77 48 75C64 73 77 75 88 82C78 90 20 91 8 82Z", k, 2.2);

export const SPELL_ART: Record<string, string> = {
  // the schools (Arcana has a painted icon)
  fire: halo("f") + at(48, 50, 1.02, flame()),
  water: halo("w") + at(48, 47, 1.25, drop("w")),
  earth: ground("e") + shape("M10 80L35 27L48 47L61 16L88 80Z", "e") + flat("M61 16L52 45L62 40L69 48L74 47ZM35 27L27 45L36 42L42 47L43 40Z", "#fff8e6", 0.92) + flat("M61 16L88 80H64L58 52Z", EARTH[3], 0.32),
  air: halo("a", 42, 0.4) + at(48, 46, 1.05, wind(AIR[1])),
  curses: halo("x", 46, 0.8) + at(48, 48, 1.12, skull("x")),

  fire_bolt: halo("f", 40, 0.4) + streak("M10 74L30 58M18 88L38 68M8 56L22 46", FIRE[1], 3.6) + at(57, 40, 0.98, flame(), 48),
  fireball:
    halo("f") + at(48, 40, 1.05, shape(FLAME, "f")) + `<circle cx="48" cy="54" r="24" fill="url(#fr2)" stroke="${INK}" stroke-width="2.6"/>` + streak("M34 48C36 40 43 36 50 37", "#ffffff", 4, 0.85) + streak("M38 66C46 72 58 70 63 60", FIRE[3], 3, 0.5),
  immolate: halo("f") + at(48, 45, 1.14, shape(FLAME, "f")) + `<g fill="${INK}"><circle cx="48" cy="42" r="7"/><path d="M48 50C56 50 58 55 59 62L62 74L56 76L54 66L54 86H42V66L40 76L34 74L37 62C38 55 40 50 48 50Z"/></g>` + streak("M43 53C40 57 40 60 39 64", FIRE[1], 2, 0.9),
  wildfire: ground("e") + at(24, 58, 0.6, flame()) + at(73, 60, 0.56, flame()) + at(48, 46, 0.92, flame()),
  firestorm:
    halo("f", 46, 0.6, 58) + at(26, 62, 0.44, flame(), 194) + at(49, 68, 0.6, flame(), 194) + at(73, 61, 0.44, flame(), 194) + at(48, 27, 1.05, cloud("r")) + streak("M36 47L33 55M62 47L59 55", FIRE[0], 3),

  frost_shard: halo("w", 40, 0.4) + streak("M12 68L28 54M22 84L38 68M10 86L22 74", WATER[1], 3.4) + at(56, 40, 0.98, shard(), 45),
  frost_bind:
    halo("w", 44, 0.45) + line("M48 12V84M17 30L79 66M79 30L17 66", WATER[1], 5) + line("M40 18L48 26L56 18M40 78L48 70L56 78M20 41L31 38L28 27M76 55L65 58L68 69M76 41L65 38L68 27M20 55L31 58L28 69", WATER[0], 3) +
    `<circle cx="48" cy="48" r="17" fill="none" stroke="${INK}" stroke-width="10"/><circle cx="48" cy="48" r="17" fill="none" stroke="url(#i)" stroke-width="6" stroke-dasharray="15 3"/>`,
  healing_tide:
    halo("w", 42, 0.35) + shape("M6 78C6 46 26 30 46 34C62 37 66 54 54 58C48 60 43 55 46 50C36 50 34 66 48 69C64 72 78 66 90 58C90 72 86 84 80 86H14Z", "w") + streak("M15 72C17 54 28 42 42 41M24 78C28 74 32 74 38 77M56 78C64 78 72 76 80 72", WATER[0], 3.2, 0.9) + at(72, 27, 0.92, plus("h")),
  ice_storm: at(48, 28, 1.05, cloud("w")) + at(27, 66, 0.4, shard(), 14) + at(49, 70, 0.52, shard(), 14) + at(71, 64, 0.4, shard(), 14) + streak("M36 48L34 55M60 48L58 56M80 47L78 53", WATER[0], 3),
  wellspring:
    halo("w", 44, 0.45) + line("M48 62V26M46 34C36 18 22 26 22 44M50 34C60 18 74 26 74 44", WATER[1], 5) + at(48, 18, 0.36, drop("w")) + shape("M12 58H84C82 76 70 84 48 84C26 84 14 76 12 58Z", "e") + `<ellipse cx="48" cy="58" rx="36" ry="8" fill="url(#w)" stroke="${INK}" stroke-width="2.4"/>` + streak("M30 57C38 54 48 60 58 56", WATER[0], 2.4, 0.9) + streak("M20 68C24 74 30 77 36 78", EARTH[0], 3, 0.6),

  stone_shot: streak("M8 66L30 52M14 82L36 66M30 88L46 74", EARTH[1], 4) + at(58, 40, 1.12, rock(), -12),
  shatter:
    shape("M46 10C34 18 24 20 14 20V46C14 66 28 80 42 87L38 66L50 54L38 40L50 28Z", "i") + shape("M58 12C66 18 74 20 84 20V46C84 66 70 80 54 88L50 68L62 55L50 41L62 28Z", "i") + streak("M21 27V46C21 58 28 68 34 74", "#ffffff", 3.4, 0.55) + streak("M77 27V46", "#ffffff", 2.4, 0.3) +
    shape("M44 34L54 40L46 48Z", "e", 1.8) + shape("M50 60L58 66L48 72Z", "e", 1.8) + shape("M44 2L52 6L46 14Z", "e", 1.8),
  rockfall: streak("M22 6V18M52 2V12M78 10V22", EARTH[1], 4) + at(25, 36, 0.58, rock(), 20) + at(55, 34, 0.84, rock(), -20) + at(79, 42, 0.44, rock(), 50) + ground("e") + at(37, 72, 0.48, rock(), 100) + at(67, 73, 0.4, rock(), 8) + streak("M10 72C6 66 10 60 16 62M88 70C92 64 86 58 81 62", EARTH[0], 3.4, 0.7),
  stone_skin:
    halo("e", 44, 0.4) + shape("M48 8L72 17L80 40L72 68L58 86H38L24 68L16 40L24 17Z", "e") + flat("M24 17L48 8L44 30L18 38Z", EARTH[0], 0.7) + flat("M72 17L80 40L72 68L62 52L66 34Z", EARTH[3], 0.36) + flat("M38 86L36 70H60L58 86Z", EARTH[3], 0.3) +
    streak("M44 30L48 8M44 30L18 38M44 30L66 34L72 17M36 70L25 66M60 70L72 68M66 34L80 40", EARTH[3], 2.2, 0.7) + glow(flat("M27 43L43 47L41 53L30 51ZM69 43L53 47L55 53L66 51Z", HEARTH[1])) + streak("M38 71H58", INK, 3.4, 0.9) + shape("M48 47L54 63H42Z", "e", 1.8),
  earthquake:
    shape("M4 56L48 36L92 56V68L48 92L4 68Z", "e") + flat("M4 56L48 36L92 56L48 79Z", EARTH[1], 0.75) + flat("M4 56L48 79V92L4 68Z", EARTH[3], 0.35) + flat("M48 79L92 56V68L48 92Z", EARTH[3], 0.6) +
    glow(shape("M52 37L38 48L51 55L34 66L44 77L48 92L55 78L46 67L64 56L50 48L58 40Z", "f", 2)) + at(24, 26, 0.42, rock(), 20) + at(52, 16, 0.5, rock(), 60) + at(77, 29, 0.36, rock(), -10) + streak("M24 44V50M52 32V36M77 42V47", EARTH[0], 3, 0.8),

  gust: at(48, 44, 1.08, wind(AIR[1])) + shape("M70 72C78 66 86 68 88 76C80 82 74 80 70 72Z", "c", 1.8) + shape("M14 20C22 16 28 20 28 28C20 30 15 27 14 20Z", "c", 1.8),
  lightning: halo("s", 44, 0.6) + at(48, 48, 1.03, bolt()),
  chain_lightning:
    halo("s", 46, 0.45) + glow(streak("M18 24L36 34L30 46L50 48L44 60L62 58L58 70L78 74", STORM[2], 9, 0.9)) + streak("M18 24L36 34L30 46L50 48L44 60L62 58L58 70L78 74", "#ffffff", 4, 1) +
    [[18, 24, 11], [50, 48, 10], [78, 74, 11]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#sr2)" stroke="${INK}" stroke-width="2.4"/>`).join("") + streak("M78 18L70 28L78 30L70 42M18 84L26 74L20 70L28 62", STORM[1], 3, 0.7),
  thunderclap:
    `<g fill="none" stroke-linecap="round"><circle cx="48" cy="48" r="40" stroke="${STORM[2]}" stroke-width="3" stroke-dasharray="24 18" opacity=".7"/><circle cx="48" cy="48" r="30" stroke="${STORM[1]}" stroke-width="5" stroke-dasharray="34 13"/></g>` + halo("s", 32, 0.9) + at(48, 48, 0.62, bolt("h")) + streak("M12 12L19 19M84 12L77 19M12 84L19 77M84 84L77 77", "#ffffff", 4, 0.9),
  tempest:
    [[48, 18, 36, 9], [50, 34, 28, 8], [45, 49, 20, 7], [50, 62, 13, 6], [47, 74, 8, 5], [49, 84, 4, 4]].map(([x, y, rx, ry]) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="url(#a)" stroke="${INK}" stroke-width="2.4"/>`).join("") + streak("M20 17C30 23 52 24 70 20M29 34C38 39 54 39 66 36M31 50C37 53 46 53 54 51", "#ffffff", 2.6, 0.9) + at(18, 66, 0.5, bolt(), 8) + at(79, 64, 0.54, bolt(), -8),

  evil_eye:
    halo("x", 46, 0.8) + shape("M5 49C20 24 36 17 48 17C60 17 76 24 91 49C76 72 60 79 48 79C36 79 20 72 5 49Z", "x") + shape("M15 49C26 33 38 27 48 27C58 27 70 33 81 49C70 63 58 69 48 69C38 69 26 63 15 49Z", "b", 2) + `<circle cx="48" cy="48" r="19" fill="url(#cr2)" stroke="${INK}" stroke-width="2.4"/>` + flat("M48 31C54 41 54 55 48 65C42 55 42 41 48 31Z", INK) + `<circle cx="41" cy="41" r="3.6" fill="#fff"/>` + streak("M20 50L28 48M22 56L30 52M76 50L69 47", "#b0392d", 1.8, 0.8),
  wither:
    halo("x", 42, 0.5) + line("M44 90C50 70 48 56 40 42", "#6b5330", 4.6) + shape("M42 44C20 46 8 34 12 12C34 10 48 24 42 44Z", "c") + shape("M49 66C54 48 68 40 86 46C84 64 68 74 49 66Z", "e") + streak("M17 17C28 24 36 34 41 43M80 50C70 54 60 60 51 65", INK, 2, 0.6) + flat("M22 27C26 24 30 28 27 32C23 33 20 31 22 27ZM70 50C74 50 75 55 71 56C67 56 67 51 70 50Z", INK, 0.85) + shape("M28 78C34 74 40 78 38 84C32 86 28 84 28 78Z", "e", 1.8) + streak("M68 78L66 86M80 74L80 82", CURSE[1], 3, 0.7),
  dread:
    halo("x", 46, 0.9) + shape("M48 7C70 7 80 24 79 46C78 60 84 72 88 86C78 82 74 84 68 90C62 82 56 82 48 90C40 82 34 82 28 90C22 84 18 82 8 86C12 72 18 60 17 46C16 24 26 7 48 7Z", "x") + flat("M31 32C40 34 44 40 42 48C33 48 29 42 31 32ZM65 32C56 34 52 40 54 48C63 48 67 42 65 32Z", CURSE[0]) + flat("M48 54C56 54 59 62 57 72C54 79 42 79 39 72C37 62 40 54 48 54Z", INK) + streak("M27 28C30 19 37 14 45 14", HEX[0], 3.4, 0.7),
  life_drain:
    halo("x", 44, 0.6) + at(40, 36, 1.02, heart("r")) + line("M52 56C74 58 80 40 68 32M44 64C46 84 74 88 86 68", "#ff6a5a", 4) + at(87, 60, 0.36, drop("r"), 24) + at(66, 26, 0.34, drop("r"), -30) + flat("M34 26L42 36L36 42L44 56L40 44L46 37L40 27Z", INK, 0.85),
  pestilence: at(48, 60, 1.16, cloud("c")) + at(48, 42, 0.98, skull("b")) + at(48, 78, 0.74, cloud("c")) + `<g fill="${CURSE[1]}" stroke="${INK}" stroke-width="1.8"><circle cx="16" cy="28" r="6"/><circle cx="82" cy="24" r="7"/><circle cx="78" cy="42" r="3.6"/><circle cx="24" cy="14" r="3.6"/></g>`,

  arcane_bolt: halo("m", 42, 0.5) + streak("M8 84L36 58M22 90L42 70M6 66L28 50", ARCANA[1], 4) + at(58, 40, 1.02, star("m")) + at(20, 30, 0.22, star("m")) + at(82, 76, 0.26, star("m")),
  hearth_glow:
    halo("h", 47, 0.9) + streak("M48 4V14M48 82V92M4 48H14M82 48H92M17 17L24 24M79 17L72 24M17 79L24 72M79 79L72 72", HEARTH[1], 4, 0.95) + shape("M24 48L48 26L72 48V74H24Z", "h") + flat("M36 74V58C36 46 60 46 60 58V74Z", INK, 0.9) + at(48, 62, 0.3, flame()) + streak("M20 50L48 24L76 50", EARTH[2], 5, 1),
  circle_of_wards:
    halo("m", 46, 0.6) + `<circle cx="48" cy="48" r="37" fill="none" stroke="${INK}" stroke-width="10"/><circle cx="48" cy="48" r="37" fill="none" stroke="url(#m)" stroke-width="6"/>` + [0, 60, 120, 180, 240, 300].map((d) => `<g transform="rotate(${d} 48 48)">${shape("M48 3L55 11L48 19L41 11Z", "h", 2)}</g>`).join("") + shape("M48 27C54 31 60 32 66 32V48C66 60 57 67 48 71C39 67 30 60 30 48V32C36 32 42 31 48 27Z", "m") + at(48, 49, 0.42, star("h")),
};

const DEFS = (() => {
  const linear = Object.entries(PALS).map(([k, p]) => `<linearGradient id="${k}" x1=".2" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset=".3" stop-color="${p[1]}"/><stop offset=".7" stop-color="${p[2]}"/><stop offset="1" stop-color="${p[3]}"/></linearGradient>`);
  const radial = Object.entries(PALS).map(([k, p]) => `<radialGradient id="${k}r"><stop offset="0" stop-color="${p[1]}"/><stop offset=".55" stop-color="${p[2]}" stop-opacity=".55"/><stop offset="1" stop-color="${p[2]}" stop-opacity="0"/></radialGradient><radialGradient id="${k}r2" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="${p[0]}"/><stop offset=".4" stop-color="${p[1]}"/><stop offset=".8" stop-color="${p[2]}"/><stop offset="1" stop-color="${p[3]}"/></radialGradient>`);
  return `<defs>${linear.join("")}${radial.join("")}<filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
})();

const made = new Map<string, string>();
/** The picture of a spell or a magic school as a CSS image, null for anything else. Its own document, so ids never clash. */
export function spellImage(id: string): string | null {
  const body = SPELL_ART[id];
  if (!body) return null;
  let url = made.get(id);
  if (!url) made.set(id, (url = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${DEFS}${body}</svg>`)}")`));
  return url;
}
