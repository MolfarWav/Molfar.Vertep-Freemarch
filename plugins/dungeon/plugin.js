// Freemarch, the dungeon plugin: the inside of a dungeon as code. A seeded plan of rooms, corridors, doors
// (some locked, some secret), containers, traps, springs and foes, and the rules of walking it: fog of war with a
// remembered map, light, finding traps and secret doors, locks and keys, mimics, and when a dungeon counts as cleared.
// Code only: no model call, no clock, nothing saved here. The same seed, place and rank give the same plan, and a
// run (`newRun`) is a small JSON the world keeps; the plan is always rebuilt from the seed, never stored.
//
// What this plugin does not do (the world, `land`, does it, because plugins cannot import each other): pay coins and
// items, take health, charge the clock, run the grid battle, and remove a cleared place from the map. It returns what
// happened as events and as specs (`loot`, `hurt`, `heal`, `minutes`, `fight`) that land turns into those changes.
//
// Sandbox rules (the engine's QuickJS worker): no imports, no clock, no random calls: randomness is `rng(seed, ...keys)`.
// Copied shapes: the seeded hash and `rng`, the four bands of a 2d6 roll (`bandOf`) and the foe families with the least
// strength each is met at (`FROM`): this repository, `plugins/land/plugin.js` at c061db7 (`RULES.family.packs`).
//
// Decisions behind it are in the design notes.

export const RANKS = ["F", "E", "D", "C", "B"];
export const THEMES = ["crypt", "cave", "sewer", "ruin", "cellar"];
export const DOOR_KINDS = ["arch", "wood", "iron", "locked", "secret", "boss"];
export const BOX_KINDS = ["urn", "crate", "chest", "iron", "ornate", "remains", "hoard"];
export const TRAP_KINDS = ["pit", "dart", "gas", "spikes", "boulder"];
export const ROOM_KINDS = ["start", "combat", "guard", "empty", "trap", "loot", "spring", "vault", "secret", "stairs", "boss"];

// Every number of a dungeon sits here. A first guess: measure with `bun scripts/simulate-dungeon.ts`.
export const RULES = {
  // by rank F to B
  size: [[34, 26], [38, 28], [42, 30], [46, 32], [50, 34]], // cells, width and height
  rooms: [[5, 6], [6, 8], [7, 9], [8, 11], [9, 12]], // rooms including the entrance and the boss
  roomW: [4, 9],
  roomH: [4, 7],
  floors: [1, 2, 2, 3, 3], // floors of a dungeon by rank (several by rank); the boss lives on the last
  loops: [0, 1, 1, 2, 2], // corridors added to the tree, so a way round exists
  corridorTraps: [1, 1, 2, 3, 3],
  strength: [[2, 4], [4, 6], [6, 8], [8, 10], [10, 12]], // foe strength of a room on land's scale 1 to 12
  bossStrength: [6, 8, 9, 11, 12], // a full pack or gang, with its big one (from strength 6)
  counts: [[1, 2], [1, 3], [2, 3], [2, 3], [3, 3]], // foes in a small group (the battle takes 1 to 3)
  coinMul: [1, 1.5, 2.2, 3.2, 4.5],
  clearCoins: [6, 12, 24, 45, 80], // paid once when the boss falls (a rank F dungeon pays about 20 coins in all; the pay is things)
  hard: [0, 1, 1, 2, 2], // taken off every check's total: the dungeon's own difficulty
  vaultChance: [0.4, 0.6, 0.7, 0.8, 0.8],
  secretChance: [0.35, 0.5, 0.5, 0.6, 0.6],
  mimicChance: [0, 0.08, 0.1, 0.12, 0.12],
  lockedChance: [0.1, 0.15, 0.2, 0.25, 0.3], // of a chest that can be locked
  trappedChance: [0.1, 0.15, 0.2, 0.25, 0.3],
  // what an ordinary room is, by weight
  kinds: { combat: 32, guard: 14, empty: 10, trap: 14, loot: 22, spring: 4 },
  sight: { lit: 5, dark: 1 }, // cells seen with light and without
  lightStart: 240, // minutes of torches the party brings in (land may give more)
  minutes: { step: 1, door: 1, search: 10, unlock: 5, disarm: 5, open: 2, use: 5 },
  searchReach: 2, // cells around the party a search covers
  searchBonus: 2, // a deliberate search beats the glance of a passing step
  darkPenalty: 3, // finding things without light
  heal: 0.5, // share of health a spring gives, once
  modMin: -5,
  modMax: 10,
};

// What each kind of container holds: coins, the chance (or count) of items and their tier (a step up in quality).
// Coins are small on purpose and things are the pay; a count of 1.25 is one item and a quarter chance of a second.
export const BOXES = {
  urn: { coins: [0, 2], items: 0.2, tier: 0 },
  crate: { coins: [0, 3], items: 0.4, tier: 0 },
  chest: { coins: [1, 5], items: 0.9, tier: 0 },
  iron: { coins: [3, 9], items: 1.4, tier: 1 },
  ornate: { coins: [6, 14], items: 2, tier: 2 },
  remains: { coins: [0, 4], items: 0.6, tier: 0 },
  hoard: { coins: [5, 10], items: 3, tier: 2 },
};
// Foe families by theme (weights), and the least strength a family is met at (land's `RULES.family.packs`).
const THEME_FAMILIES = {
  crypt: { dead: 6, spiders: 1, vermin: 1 },
  cave: { goblins: 5, spiders: 3, vermin: 1, orcs: 2 },
  sewer: { vermin: 6, monsters: 1, goblins: 1 },
  ruin: { dead: 3, goblins: 2, orcs: 2, folk: 1, golems: 1 },
  cellar: { vermin: 3, dead: 2, goblins: 2, spiders: 1 },
};
const FROM = { dead: 1, vermin: 1, goblins: 2, spiders: 4, folk: 4, orcs: 6, monsters: 6, golems: 8, mythic: 8 };
// The theme a dungeon takes from the ground of its map cell (land's terrain letters), by weight
const GROUND_THEMES = { m: ["cave", "cave", "crypt"], h: ["cave", "crypt", "cellar"], f: ["ruin", "cave", "ruin"], s: ["sewer", "sewer", "crypt"], ".": ["cellar", "crypt", "ruin"] };

// ---------- plain helpers ----------
const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, num(n)));
const between = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const pick = (r, list) => list[Math.floor(r() * list.length)];
const rankNo = (rank) => Math.max(0, RANKS.indexOf(rank));
const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const NEIGHBOURS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}
export function rng(seed, ...keys) {
  let a = hash(`${seed}|${keys.join("|")}`);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function bandOf(total) {
  return total <= 5 ? "miss" : total <= 7 ? "nobut" : total <= 10 ? "yesbut" : "full";
}
function weighted(r, table) {
  const entries = Object.entries(table);
  let x = r() * entries.reduce((n, [, w]) => n + w, 0);
  for (const [k, w] of entries) if ((x -= w) < 0) return k;
  return entries[entries.length - 1][0];
}
function shuffled(r, list) {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = between(r, 0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---------- the plan ----------
const centre = (rc) => [rc.x + Math.floor(rc.w / 2), rc.y + Math.floor(rc.h / 2)];
const inRect = (rc, x, y) => x >= rc.x && x < rc.x + rc.w && y >= rc.y && y < rc.y + rc.h;

function layRooms(r, W, H, want, theme) {
  const rects = [];
  for (let tries = 0; tries < 1500 && rects.length < want; tries++) {
    let w = between(r, RULES.roomW[0], RULES.roomW[1]);
    let h = between(r, RULES.roomH[0], RULES.roomH[1]);
    if (theme === "sewer" && r() < 0.6) {
      w = between(r, 7, 11);
      h = between(r, 3, 4);
      if (r() < 0.3) [w, h] = [h, w];
    }
    w = Math.min(w, W - 6);
    h = Math.min(h, H - 6);
    const x = between(r, 2, W - w - 3);
    const y = between(r, 2, H - h - 3);
    if (rects.some((o) => x < o.x + o.w + 2 && o.x < x + w + 2 && y < o.y + o.h + 2 && o.y < y + h + 2)) continue;
    rects.push({ x, y, w, h });
  }
  return rects;
}
// A corridor from one room's middle to another's: an L, or in caves and sewers a Z with a random bend
function route(r, a, b, winding) {
  const [ax, ay] = centre(a);
  const [bx, by] = centre(b);
  const out = [];
  const go = (x, y) => {
    const last = out[out.length - 1];
    if (!last || last[0] !== x || last[1] !== y) out.push([x, y]);
  };
  const hline = (x0, x1, y) => { const s = x1 >= x0 ? 1 : -1; for (let x = x0; x !== x1 + s; x += s) go(x, y); };
  const vline = (y0, y1, x) => { const s = y1 >= y0 ? 1 : -1; for (let y = y0; y !== y1 + s; y += s) go(x, y); };
  if (winding) {
    const mx = between(r, Math.min(ax, bx), Math.max(ax, bx));
    hline(ax, mx, ay);
    vline(ay, by, mx);
    hline(mx, bx, by);
  } else if (r() < 0.5) {
    hline(ax, bx, ay);
    vline(ay, by, bx);
  } else {
    vline(ay, by, ax);
    hline(ax, bx, by);
  }
  return out;
}
const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

function pickTheme(r, ground) {
  const list = GROUND_THEMES[ground] || GROUND_THEMES["."];
  return pick(r, list);
}
function familyFor(r, theme, strength) {
  const table = {};
  for (const [f, w] of Object.entries(THEME_FAMILIES[theme])) if (FROM[f] <= strength) table[f] = w;
  return Object.keys(table).length ? weighted(r, table) : "vermin";
}

// Rooms, the corridors between them, the doors where a corridor enters a room, and which rooms touch which. `skims`
// lists corridor cells that run along a room's wall without entering it: each would be an opening with no door.
function layout(r, W, H, rn, theme, winding) {
  const rects = layRooms(r, W, H, between(r, RULES.rooms[rn][0], RULES.rooms[rn][1]), theme);
  const grid = Array.from({ length: H }, () => Array(W).fill(0));
  rects.forEach((rc) => { for (let y = rc.y; y < rc.y + rc.h; y++) for (let x = rc.x; x < rc.x + rc.w; x++) grid[y][x] = 1; });
  const roomOfRect = (x, y) => rects.findIndex((rc) => inRect(rc, x, y));
  // links: a tree by nearest centre, then a few more
  const centres = rects.map(centre);
  const links = [];
  const inTree = new Set([0]);
  while (inTree.size < rects.length) {
    let best = null;
    for (const i of inTree) for (let j = 0; j < rects.length; j++) if (!inTree.has(j)) {
      const d = dist(centres[i], centres[j]);
      if (!best || d < best.d) best = { i, j, d };
    }
    links.push([best.i, best.j]);
    inTree.add(best.j);
  }
  const linked = (a, b) => links.some(([i, j]) => (i === a && j === b) || (i === b && j === a));
  for (let n = 0; n < RULES.loops[rn]; n++) {
    const pairs = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) if (!linked(i, j)) pairs.push({ i, j, d: dist(centres[i], centres[j]) });
    pairs.sort((a, b) => a.d - b.d);
    const top = pairs.slice(0, 3);
    if (top.length) {
      const p = pick(r, top);
      links.push([p.i, p.j]);
    }
  }
  // corridors, doors where a path crosses into a room, and who touches whom
  const doorAt = new Map(); // "x,y" -> { x, y, rooms: Set }
  const touch = rects.map(() => new Set());
  for (const [i, j] of links) {
    const path = route(r, rects[i], rects[j], winding);
    for (const [x, y] of path) if (grid[y][x] === 0) grid[y][x] = 2;
    let prev = -1;
    const visited = [];
    path.forEach(([x, y], k) => {
      const here = roomOfRect(x, y);
      const door = (cx, cy, ri) => {
        const kk = `${cx},${cy}`;
        if (!doorAt.has(kk)) doorAt.set(kk, { x: cx, y: cy, rooms: new Set() });
        doorAt.get(kk).rooms.add(ri);
      };
      if (k > 0 && prev < 0 && here >= 0) door(path[k - 1][0], path[k - 1][1], here);
      else if (k > 0 && prev >= 0 && here < 0) door(x, y, prev);
      prev = here;
      if (here >= 0 && visited[visited.length - 1] !== here) visited.push(here);
    });
    for (let k = 1; k < visited.length; k++) { touch[visited[k - 1]].add(visited[k]); touch[visited[k]].add(visited[k - 1]); }
  }
  const skims = [];
  rects.forEach((rc, ri) => {
    for (let y = rc.y - 1; y <= rc.y + rc.h; y++) for (let x = rc.x - 1; x <= rc.x + rc.w; x++) {
      const inside = inRect(rc, x, y);
      const orth = (x >= rc.x && x < rc.x + rc.w) !== (y >= rc.y && y < rc.y + rc.h); // beside a side, not at a corner
      if (!inside && orth && grid[y][x] === 2 && !doorAt.has(`${x},${y}`)) skims.push([x, y, ri]);
    }
  });
  return { rects, grid, doorAt, touch, skims };
}

/** How many floors a dungeon of this rank has. */
export const floorsOf = (rank) => RULES.floors[rankNo(rank)];
/** The light a party brings in, free for now (torches may be bought later): a share for every floor. */
export const lightFor = (rank) => RULES.lightStart * floorsOf(rank);

/**
 * The plan of ONE FLOOR of a dungeon. input: { seed, place: { id }, rank, floor?, theme?, ground? }. Floor 1 is the
 * entrance floor and is the same plan a one-floor version of this dungeon would have; each floor below has its own
 * seed. Every floor but the last has a stairs room (a guard, the way down); the last has the boss and the hoard.
 * Rows use "#" rock, "." room floor, "," corridor; everything else (doors, containers, traps, springs, foes) is a list.
 */
export function dungeonPlan(input) {
  const rank = RANKS.includes(input && input.rank) ? input.rank : "F";
  const rn = rankNo(rank);
  const placeId = String((input && input.place && input.place.id) || "d");
  const floors = floorsOf(rank);
  const floor = Math.max(1, Math.min(floors, Math.floor(num(input && input.floor)) || 1));
  const base = `${(input && input.seed) || "seed"}|dungeon|${placeId}`;
  const seed = floor > 1 ? `${base}|f${floor}` : base;
  const last = floor === floors;
  // the theme belongs to the dungeon, not to the floor: it is drawn from the dungeon's own seed
  const theme = input && THEMES.includes(input.theme) ? input.theme : pickTheme(rng(base, "plan"), input && input.ground);
  const [W, H] = RULES.size[rn];
  const winding = theme === "cave" || theme === "sewer";

  // rooms, corridors and doors; a layout where a corridor skims a room's wall (a hole with no door) is thrown away
  let lay = null;
  for (let attempt = 0; attempt < 40; attempt++) {
    const next = layout(rng(seed, "plan", attempt), W, H, rn, theme, winding);
    if (!lay || next.rects.length > lay.rects.length || (next.rects.length === lay.rects.length && next.skims.length < lay.skims.length)) lay = next;
    if (lay.rects.length >= RULES.rooms[rn][0] && !lay.skims.length) break;
  }
  const { rects, grid, doorAt, touch } = lay;
  // what is left of a skim (rare): the opening becomes a doorway of the room it touches
  for (const [x, y, ri] of lay.skims) {
    const kk = `${x},${y}`;
    if (!doorAt.has(kk)) doorAt.set(kk, { x, y, rooms: new Set() });
    doorAt.get(kk).rooms.add(ri);
  }

  // the entrance: the room nearest the edge of the map; the boss: the room farthest from it by rooms crossed
  const edge = (rc) => Math.min(rc.x, rc.y, W - (rc.x + rc.w), H - (rc.y + rc.h));
  let start = 0;
  rects.forEach((rc, i) => { if (edge(rc) < edge(rects[start])) start = i; });
  const depth = rects.map(() => -1);
  depth[start] = 0;
  const queue = [start];
  for (let q = 0; q < queue.length; q++) for (const n of touch[queue[q]]) if (depth[n] < 0) { depth[n] = depth[queue[q]] + 1; queue.push(n); }
  let boss = start === 0 ? 1 : 0;
  rects.forEach((rc, i) => {
    if (i === start) return;
    const a = rects[boss], area = rc.w * rc.h, bestArea = a.w * a.h;
    if (depth[i] > depth[boss] || (depth[i] === depth[boss] && area > bestArea)) boss = i;
  });

  // doors as records, with a number each
  const doorList = [...doorAt.values()].sort((a, b) => a.y - b.y || a.x - b.x);
  const doors = doorList.map((d, i) => ({ id: `d${i + 1}`, x: d.x, y: d.y, kind: "wood", rooms: [...d.rooms].sort((a, b) => a - b) }));
  const doorsOfRoom = (ri) => doors.filter((d) => d.rooms.includes(ri));
  const dr = rng(seed, "doors");
  for (const d of doors) {
    d.kind = d.rooms.includes(boss) ? "boss" : weighted(dr, { arch: 2, wood: 6, iron: rn >= 1 ? 1 : 0 });
  }
  // a doorstep: the room cell just inside a door
  const doorsteps = new Set();
  for (const d of doors) for (const [dx, dy] of NEIGHBOURS) for (const ri of d.rooms) if (inRect(rects[ri], d.x + dx, d.y + dy)) doorsteps.add(`${d.x + dx},${d.y + dy}`);

  const rooms = rects.map((rc, i) => ({ id: `r${i + 1}`, x: rc.x, y: rc.y, w: rc.w, h: rc.h, kind: "combat", depth: depth[i], doors: doorsOfRoom(i).map((d) => d.id) }));
  rooms[start].kind = "start";
  rooms[boss].kind = last ? "boss" : "stairs";

  // dead ends with one door can be a vault (locked) or a secret room (hidden)
  const rr = rng(seed, "rooms");
  const deadEnds = shuffled(rr, rooms.map((_, i) => i).filter((i) => i !== start && i !== boss && touch[i].size === 1 && doorsOfRoom(i).length === 1));
  let vault = -1, secret = -1;
  if (deadEnds.length && rr() < RULES.vaultChance[rn]) vault = deadEnds.shift();
  if (deadEnds.length && rr() < RULES.secretChance[rn]) secret = deadEnds.shift();
  if (vault >= 0) rooms[vault].kind = "vault";
  if (secret >= 0) rooms[secret].kind = "secret";
  for (let i = 0; i < rooms.length; i++) if (![start, boss, vault, secret].includes(i)) rooms[i].kind = weighted(rr, RULES.kinds);
  const keys = [];
  if (vault >= 0) {
    const lock = doorsOfRoom(vault)[0];
    lock.kind = "locked";
    lock.key = "k1";
    keys.push({ id: "k1", door: lock.id });
  }
  if (secret >= 0) doorsOfRoom(secret)[0].kind = "secret";

  // the entrance cell: on the side of the start room that faces the nearest border, not on a doorstep
  const sr = rects[start];
  const sides = [[sr.x, [sr.x, sr.y + Math.floor(sr.h / 2)], (x, y) => x === sr.x], [sr.y, [sr.x + Math.floor(sr.w / 2), sr.y], (x, y) => y === sr.y],
    [W - (sr.x + sr.w), [sr.x + sr.w - 1, sr.y + Math.floor(sr.h / 2)], (x, y) => x === sr.x + sr.w - 1], [H - (sr.y + sr.h), [sr.x + Math.floor(sr.w / 2), sr.y + sr.h - 1], (x, y) => y === sr.y + sr.h - 1]];
  sides.sort((a, b) => a[0] - b[0]);
  let entry = null;
  for (const [, , onSide] of sides) {
    const cand = [];
    for (let y = sr.y; y < sr.y + sr.h; y++) for (let x = sr.x; x < sr.x + sr.w; x++) if (onSide(x, y) && !doorsteps.has(`${x},${y}`)) cand.push([x, y]);
    if (cand.length) { entry = cand[Math.floor(cand.length / 2)]; break; }
  }
  if (!entry) entry = centre(sr);

  // free cells of a room for what it holds: not a doorstep, not the entrance, in a fixed shuffled order
  const taken = new Set([`${entry[0]},${entry[1]}`]);
  const spots = (ri, rand) => {
    const rc = rects[ri], out = [];
    for (let y = rc.y; y < rc.y + rc.h; y++) for (let x = rc.x; x < rc.x + rc.w; x++) if (!doorsteps.has(`${x},${y}`) && !taken.has(`${x},${y}`)) out.push([x, y]);
    return shuffled(rand, out);
  };
  const claim = (ri, rand) => {
    const [cell] = spots(ri, rand);
    if (!cell) return null;
    taken.add(`${cell[0]},${cell[1]}`);
    return cell;
  };

  const boxes = [], traps = [], features = [];
  let stairs = null;
  const lootOf = (kind, id) => {
    const b = BOXES[kind];
    const lr = rng(seed, "loot", id);
    const coins = Math.max(0, Math.round(between(lr, b.coins[0], b.coins[1]) * RULES.coinMul[rn]));
    const count = Math.floor(b.items) + (lr() < b.items - Math.floor(b.items) ? 1 : 0);
    return { coins, items: Array.from({ length: count }, () => ({ rank: rn, tier: b.tier })) };
  };
  const addBox = (kind, ri, rand, over) => {
    const cell = claim(ri, rand);
    if (!cell) return null;
    const id = `b${boxes.length + 1}`;
    const box = { id, x: cell[0], y: cell[1], room: rooms[ri].id, kind, loot: lootOf(kind, id), ...over };
    boxes.push(box);
    return box;
  };
  const trapKind = (rand) => weighted(rand, theme === "sewer" ? { gas: 4, pit: 2, dart: 1, spikes: 1, boulder: 0 } : theme === "crypt" ? { dart: 3, pit: 2, spikes: 2, gas: 1, boulder: 1 } : { pit: 3, dart: 2, spikes: 2, gas: 1, boulder: 1 });
  const trapDmg = (kind) => 1 + (rn >= 2 ? 1 : 0) + (rn >= 4 ? 1 : 0) + ((kind === "spikes" || kind === "boulder") && rn >= 1 ? 1 : 0);
  const addTrap = (cell, rand, over) => {
    const kind = trapKind(rand);
    const id = `t${traps.length + 1}`;
    traps.push({ id, x: cell[0], y: cell[1], kind, dmg: trapDmg(kind), ...over });
    return id;
  };
  const strengthOf = (rand) => between(rand, RULES.strength[rn][0], RULES.strength[rn][1]);
  const foeOf = (id, rand) => {
    const strength = strengthOf(rand);
    return { kind: "beasts", family: familyFor(rand, theme, strength), strength, count: between(rand, RULES.counts[rn][0], RULES.counts[rn][1]) };
  };
  const ordinaryBox = (rand) => weighted(rand, { urn: 3, crate: 3, chest: 4, remains: 2, iron: rn >= 1 ? 1 + rn : 0 });
  const dress = (box, rand) => {
    if (box.kind === "chest" || box.kind === "iron") {
      if (rand() < RULES.mimicChance[rn]) { box.mimic = true; return; }
      if (rand() < RULES.lockedChance[rn]) box.locked = true;
    }
    if (!["urn", "crate", "hoard"].includes(box.kind) && rand() < RULES.trappedChance[rn]) box.trapped = addTrap([box.x, box.y], rand, { box: box.id });
  };

  rooms.forEach((room, ri) => {
    const rand = rng(seed, "room", room.id);
    if (room.kind === "combat" || room.kind === "guard") room.foe = foeOf(room.id, rand);
    if (room.kind === "guard") dress(addBox(weighted(rand, { chest: 3, iron: 1 + rn }), ri, rand), rand);
    if (room.kind === "loot") for (let n = between(rand, 1, 2); n > 0; n--) { const b = addBox(ordinaryBox(rand), ri, rand); if (b) dress(b, rand); }
    if (room.kind === "empty" && rand() < 0.5) addBox(pick(rand, ["urn", "crate"]), ri, rand);
    if (room.kind === "trap") {
      for (let n = between(rand, 1, 2); n > 0; n--) { const cell = claim(ri, rand); if (cell) addTrap(cell, rand, {}); }
      if (rand() < 0.4) { const b = addBox(ordinaryBox(rand), ri, rand); if (b) dress(b, rand); }
    }
    if (room.kind === "spring") {
      const cell = claim(ri, rand);
      if (cell) features.push({ id: `f${features.length + 1}`, x: cell[0], y: cell[1], kind: "spring", room: room.id, heal: RULES.heal });
    }
    if (room.kind === "vault") {
      const b = addBox("ornate", ri, rand);
      if (b && rand() < 0.3) b.trapped = addTrap([b.x, b.y], rand, { box: b.id });
    }
    if (room.kind === "secret") {
      const b = addBox(rn >= 1 ? "iron" : "chest", ri, rand);
      if (b && rand() < 0.4) b.trapped = addTrap([b.x, b.y], rand, { box: b.id });
    }
    if (room.kind === "stairs") {
      const strength = RULES.strength[rn][1];
      room.foe = { kind: "beasts", family: familyFor(rand, theme, strength), strength, count: RULES.counts[rn][1] };
      const cell = claim(ri, rand);
      if (cell) stairs = { x: cell[0], y: cell[1], room: room.id };
      const b = addBox(ordinaryBox(rand), ri, rand);
      if (b) dress(b, rand);
    }
    if (room.kind === "boss") {
      const strength = RULES.bossStrength[rn];
      room.foe = { kind: "beasts", family: familyFor(rand, theme, strength), strength, boss: true };
      addBox("hoard", ri, rand);
    }
  });
  // the key lies in an ordinary room, in the hand of a skeleton, never in the vault or behind the secret door
  if (keys.length) {
    const holders = rooms.map((_, i) => i).filter((i) => ![start, boss, vault, secret].includes(i));
    const holder = holders.length ? holders[Math.floor(rng(seed, "key")() * holders.length)] : start;
    const b = addBox("remains", holder, rng(seed, "keyspot"));
    if (b) { b.loot.key = "k1"; keys[0].box = b.id; }
  }
  // traps in the corridors
  const tr = rng(seed, "corridor-traps");
  const corridor = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (grid[y][x] === 2 && !doorAt.has(`${x},${y}`)) corridor.push([x, y]);
  for (const cell of shuffled(tr, corridor).slice(0, RULES.corridorTraps[rn])) addTrap(cell, tr, {});
  // every trap has its own difficulty: the dungeon's, a step higher when it is set on a lock
  for (const t of traps) t.hard = RULES.hard[rn] + (t.box ? 1 : 0);

  return {
    v: 1,
    seed,
    id: placeId,
    rank,
    floor,
    floors,
    theme,
    w: W,
    h: H,
    rows: grid.map((row) => row.map((v) => (v === 0 ? "#" : v === 1 ? "." : ",")).join("")),
    entry,
    start: rooms[start].id,
    boss: last ? rooms[boss].id : null,
    stairs, // the way down: { x, y, room }, on every floor but the last
    rooms,
    doors,
    boxes,
    traps,
    features,
    keys,
    reward: last ? { coins: RULES.clearCoins[rn] } : null,
  };
}

// ---------- indexes over a plan ----------
const planIndex = new WeakMap();
function index(plan) {
  let ix = planIndex.get(plan);
  if (ix) return ix;
  ix = { door: new Map(), box: new Map(), trap: new Map(), feat: new Map(), room: new Map(), byRoom: {}, doorById: {}, boxById: {}, trapById: {} };
  const k = (x, y) => y * plan.w + x;
  for (const d of plan.doors) { ix.door.set(k(d.x, d.y), d); ix.doorById[d.id] = d; }
  for (const b of plan.boxes) { ix.box.set(k(b.x, b.y), b); ix.boxById[b.id] = b; }
  for (const t of plan.traps) { ix.trapById[t.id] = t; if (!t.box) ix.trap.set(k(t.x, t.y), t); }
  for (const f of plan.features) ix.feat.set(k(f.x, f.y), f);
  for (const rm of plan.rooms) {
    ix.byRoom[rm.id] = rm;
    for (let y = rm.y; y < rm.y + rm.h; y++) for (let x = rm.x; x < rm.x + rm.w; x++) ix.room.set(k(x, y), rm);
  }
  planIndex.set(plan, ix);
  return ix;
}
export const roomAt = (plan, x, y) => index(plan).room.get(y * plan.w + x) || null;
export const cellOf = (plan, x, y) => (x >= 0 && y >= 0 && x < plan.w && y < plan.h ? plan.rows[y][x] : "#");

// ---------- the run ----------
/** A new run at the entrance: the little JSON the world keeps for this dungeon. */
export function newRun(plan, opts) {
  const run = {
    v: 1,
    id: plan.id,
    at: plan.entry.slice(),
    back: plan.entry.slice(),
    n: 0, // dice rolled so far: makes every roll repeatable
    floor: plan.floor,
    light: Math.round(clamp(opts && opts.light != null ? opts.light : RULES.lightStart, 0, 1e5)),
    minutes: 0,
    seen: Array.from({ length: plan.h }, () => "0".repeat(plan.w)),
    d: {}, // door id: "found" (a secret door seen) or "open"
    t: {}, // trap id: "tried" (a glance that missed), "found", "off", "sprung"
    b: {}, // box id: "open", or "revealed" (a mimic)
    r: {}, // room id: "visited" or "cleared"
    f: {}, // feature id: "used"
    keys: [],
    fight: null, // { room, box? } while a battle is owed
    done: false, // the boss has fallen
    paid: false, // the reward for it was handed out
    left: false, // the party stands outside
  };
  const ix = index(plan);
  const first = ix.room.get(plan.entry[1] * plan.w + plan.entry[0]);
  if (first) run.r[first.id] = "visited";
  look(plan, run);
  return run;
}

const mod = (m, k) => clamp(m && m[k], RULES.modMin, RULES.modMax);
function roll(plan, run, tag, modifier, hard) {
  const r = rng(plan.seed, tag, run.n);
  run.n += 1;
  const a = 1 + Math.floor(r() * 6);
  const b = 1 + Math.floor(r() * 6);
  const total = a + b + modifier - hard;
  return { dice: [a, b], mod: modifier - hard, total, band: bandOf(total) };
}
const good = (x) => x.band === "yesbut" || x.band === "full";
const dark = (run) => run.light <= 0;
const hardOf = (plan) => RULES.hard[rankNo(plan.rank)];

// What a door is now: wall (a secret one nobody found), shut, or open
export function doorState(run, door) {
  if (run.d[door.id] === "open") return "open";
  if (door.kind === "secret" && run.d[door.id] !== "found") return "hidden";
  if (door.kind === "arch") return "open";
  if (door.kind === "locked") return run.keys.includes(door.key) ? "shut" : "locked";
  return "shut";
}
// Does the cell stop sight?
function opaque(plan, run, x, y) {
  if (cellOf(plan, x, y) === "#") return true;
  const door = index(plan).door.get(y * plan.w + x);
  if (!door) return false;
  const s = doorState(run, door);
  return s !== "open";
}
// Can the party stand on the cell now? A shut door opens when stepped into; a locked or hidden one is a wall.
function walkable(plan, run, x, y) {
  if (cellOf(plan, x, y) === "#") return false;
  const door = index(plan).door.get(y * plan.w + x);
  if (!door) return true;
  const s = doorState(run, door);
  return s === "open" || s === "shut";
}

// The cells in sight: a straight line from the party that no wall or shut door cuts before the cell itself
export function visible(plan, run) {
  const out = new Set();
  const [px, py] = run.at;
  const R = dark(run) ? RULES.sight.dark : RULES.sight.lit;
  out.add(py * plan.w + px);
  for (let y = py - R; y <= py + R; y++) for (let x = px - R; x <= px + R; x++) {
    if (x < 0 || y < 0 || x >= plan.w || y >= plan.h) continue;
    if ((x - px) * (x - px) + (y - py) * (y - py) > R * R + R) continue;
    let dx = Math.abs(x - px), dy = Math.abs(y - py);
    const sx = px < x ? 1 : -1, sy = py < y ? 1 : -1;
    let cx = px, cy = py, err = dx - dy, clear = true;
    while (cx !== x || cy !== y) {
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; cx += sx; }
      if (e2 < dx) { err += dx; cy += sy; }
      if ((cx !== x || cy !== y) && opaque(plan, run, cx, cy)) { clear = false; break; }
    }
    if (clear) out.add(y * plan.w + x);
  }
  return out;
}
// Remember what is in sight now
function look(plan, run) {
  const rows = run.seen.map((s) => s.split(""));
  for (const k of visible(plan, run)) rows[Math.floor(k / plan.w)][k % plan.w] = "1";
  run.seen = rows.map((row) => row.join(""));
}
export const isSeen = (run, x, y) => !!run.seen[y] && run.seen[y][x] === "1";

// The way to a cell through what has been seen, a click's plan. A trap that is known is walked round when there is a
// way round; otherwise the way goes over it, and the step will ask for a disarm or for force.
export function pathTo(plan, run, to) {
  return walkPath(plan, run, to, true) || walkPath(plan, run, to, false);
}
function walkPath(plan, run, to, avoid) {
  const [tx, ty] = to;
  if (!isSeen(run, tx, ty) || !walkable(plan, run, tx, ty)) return null;
  const ix = index(plan);
  const start = run.at[1] * plan.w + run.at[0];
  const prev = new Map([[start, -1]]);
  const queue = [start];
  const goal = ty * plan.w + tx;
  for (let q = 0; q < queue.length && !prev.has(goal); q++) {
    const cur = queue[q];
    const cx = cur % plan.w, cy = Math.floor(cur / plan.w);
    for (const [dx, dy] of NEIGHBOURS) {
      const x = cx + dx, y = cy + dy, k = y * plan.w + x;
      if (prev.has(k) || x < 0 || y < 0 || x >= plan.w || y >= plan.h || !isSeen(run, x, y) || !walkable(plan, run, x, y)) continue;
      const t = ix.trap.get(k);
      if (avoid && t && k !== goal && run.t[t.id] === "found") continue;
      prev.set(k, cur);
      queue.push(k);
    }
  }
  if (!prev.has(goal)) return null;
  const path = [];
  for (let k = goal; k !== start; k = prev.get(k)) path.push([k % plan.w, Math.floor(k / plan.w)]);
  return path.reverse();
}

const out = (extra) => ({ ok: true, minutes: 0, events: [], hurt: 0, ...extra });
const no = (error, extra) => ({ ok: false, error, minutes: 0, events: [], hurt: 0, ...extra });
// Time passes: the clock of the run and the torches
function spend(run, res, minutes) {
  res.minutes += minutes;
  run.minutes += minutes;
  run.light = Math.max(0, run.light - minutes);
}
const foeOfRoom = (room) => (room.foe ? { ...room.foe, room: room.id } : null);

/** What the grid battle at a pending fight is set up from: the foe of the room, or of a mimic. */
export function fightOf(plan, run) {
  if (!run.fight) return null;
  const ix = index(plan);
  if (run.fight.box) {
    const rn = rankNo(plan.rank);
    return { kind: "beasts", family: "monsters", strength: RULES.strength[rn][0], count: 1, mimic: true, room: ix.boxById[run.fight.box].room };
  }
  const room = ix.byRoom[run.fight.room];
  return room ? foeOfRoom(room) : null;
}

/**
 * One step to a cell next to the party (four ways, no diagonals). Opens a shut door, may meet a trap, may notice
 * one near, may enter a room whose foes are not yet beaten: then `fight` says so and no further step is taken until
 * `afterFight`. `opts.force` walks onto a trap that is known.
 */
export function step(plan, run, to, mods, opts) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  if (run.left) return no("outside");
  const [x, y] = to;
  if (Math.abs(x - run.at[0]) + Math.abs(y - run.at[1]) !== 1) return no("far");
  const ix = index(plan);
  const k = y * plan.w + x;
  const door = ix.door.get(k);
  if (cellOf(plan, x, y) === "#" || (door && doorState(run, door) === "hidden")) return no("wall");
  if (door && doorState(run, door) === "locked") return no("locked", { door: door.id });
  const trap = ix.trap.get(k);
  if (trap && run.t[trap.id] === "found" && !(opts && opts.force)) return no("trap", { trap: trap.id });
  const res = out({});
  spend(run, res, RULES.minutes.step);
  run.back = run.at.slice();
  run.at = [x, y];
  if (door && doorState(run, door) === "shut") {
    run.d[door.id] = "open";
    spend(run, res, RULES.minutes.door);
    res.events.push({ k: "door", a: door.id, b: door.kind });
  }
  if (trap && run.t[trap.id] !== "sprung" && run.t[trap.id] !== "off") {
    run.t[trap.id] = "sprung";
    res.hurt += trap.dmg;
    res.events.push({ k: "trap", a: trap.id, b: trap.kind, n: trap.dmg });
  }
  // a glance at what is near: one roll for each hidden trap, once
  if (!dark(run)) {
    const m = mod(mods, "scouting");
    for (const t of plan.traps) {
      if (run.t[t.id] || cheb([t.x, t.y], run.at) > 1) continue;
      const rollOf = roll(plan, run, `notice-${t.id}`, m, t.hard);
      if (good(rollOf)) { run.t[t.id] = "found"; res.events.push({ k: "found", a: t.id, b: "trap" }); } else run.t[t.id] = "tried";
    }
  }
  look(plan, run);
  const room = ix.room.get(k);
  if (room && !run.r[room.id]) {
    run.r[room.id] = "visited";
    res.events.push({ k: "room", a: room.id, b: room.kind });
  }
  if (room && room.foe && run.r[room.id] !== "cleared") {
    run.fight = { room: room.id };
    res.fight = fightOf(plan, run);
    res.events.push({ k: "fight", a: room.id });
  }
  res.moved = true;
  return res;
}

/** The battle is over. outcome: { band, fled }. A win clears the room (or the mimic dies); otherwise the party steps back. */
export function afterFight(plan, run, outcome) {
  if (!run.fight) return no("no fight");
  const won = !!outcome && !outcome.fled && (outcome.band === "yesbut" || outcome.band === "full");
  const ix = index(plan);
  const fight = run.fight;
  run.fight = null;
  const res = out({ won });
  if (!won) {
    run.at = run.back.slice();
    look(plan, run);
    res.events.push({ k: "retreat", a: fight.room || (fight.box && ix.boxById[fight.box].room) });
    return res;
  }
  if (fight.box) {
    // the mimic is dead: its box is now plain and can be opened
    run.b[fight.box] = "revealed";
    res.events.push({ k: "mimic", a: fight.box, b: "dead" });
    return res;
  }
  run.r[fight.room] = "cleared";
  res.events.push({ k: "cleared", a: fight.room });
  if (plan.boss && fight.room === plan.boss && !run.done) {
    run.done = true;
    res.events.push({ k: "boss", a: fight.room });
    if (!run.paid) {
      run.paid = true;
      res.reward = { coins: plan.reward.coins, rank: plan.rank };
    }
  }
  return res;
}

/** Search the cells around the party for hidden traps and secret doors. A deliberate search beats a glance. */
export function search(plan, run, mods) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  const res = out({});
  spend(run, res, RULES.minutes.search);
  const m = mod(mods, "scouting") + RULES.searchBonus - (dark(run) ? RULES.darkPenalty : 0);
  for (const t of plan.traps) {
    if (run.t[t.id] === "found" || run.t[t.id] === "off" || run.t[t.id] === "sprung" || cheb([t.x, t.y], run.at) > RULES.searchReach) continue;
    if (good(roll(plan, run, `search-${t.id}`, m, t.hard))) { run.t[t.id] = "found"; res.events.push({ k: "found", a: t.id, b: "trap" }); }
  }
  for (const d of plan.doors) {
    if (d.kind !== "secret" || run.d[d.id] || cheb([d.x, d.y], run.at) > RULES.searchReach) continue;
    if (good(roll(plan, run, `search-${d.id}`, m, hardOf(plan) + 1))) { run.d[d.id] = "found"; res.events.push({ k: "found", a: d.id, b: "door" }); }
  }
  look(plan, run);
  if (!res.events.length) res.events.push({ k: "nothing" });
  return res;
}

const near = (run, o, reach) => cheb([o.x, o.y], run.at) <= reach;

/** Open a locked door next to the party: with the key, or by picking the lock (thievery). */
export function unlock(plan, run, doorId, mods) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  const door = index(plan).doorById[doorId];
  if (!door || door.kind !== "locked") return no("no door");
  if (!near(run, door, 1)) return no("far");
  if (doorState(run, door) !== "locked") return no("open");
  const res = out({});
  if (run.keys.includes(door.key)) return res;
  spend(run, res, RULES.minutes.unlock);
  const r = roll(plan, run, `lock-${door.id}`, mod(mods, "thievery") - (dark(run) ? RULES.darkPenalty : 0), hardOf(plan));
  res.roll = r;
  if (good(r)) {
    run.keys.push(door.key); // picked: the door counts as unlocked from now on
    res.events.push({ k: "unlock", a: door.id, b: r.band });
  } else res.events.push({ k: "stuck", a: door.id });
  return res;
}

/** Take a known trap apart (thievery). A miss springs it; a near miss costs time and may be tried again. */
export function disarm(plan, run, trapId, mods) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  const trap = index(plan).trapById[trapId];
  if (!trap) return no("no trap");
  if (run.t[trap.id] !== "found") return no("unknown");
  if (!near(run, trap, 1)) return no("far");
  const res = out({});
  spend(run, res, RULES.minutes.disarm);
  const r = roll(plan, run, `disarm-${trap.id}`, mod(mods, "thievery") - (dark(run) ? RULES.darkPenalty : 0), trap.hard);
  res.roll = r;
  if (good(r)) {
    run.t[trap.id] = "off";
    res.events.push({ k: "disarm", a: trap.id, b: r.band });
  } else if (r.band === "miss") {
    run.t[trap.id] = "sprung";
    res.hurt += trap.dmg;
    res.events.push({ k: "trap", a: trap.id, b: trap.kind, n: trap.dmg });
  } else res.events.push({ k: "stuck", a: trap.id });
  return res;
}

/**
 * Open a container on or next to the party. A mimic starts a fight instead. A locked one is picked first (thievery); a
 * trapped one may be noticed (stop), or sprung. Returns `loot` once: { coins, items: [{ rank, tier }], key? }.
 * `opts.force` opens a box whose trap is known, and springs it.
 */
export function open(plan, run, boxId, mods, opts) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  const ix = index(plan);
  const box = ix.boxById[boxId];
  if (!box) return no("no box");
  if (!near(run, box, 1)) return no("far");
  if (run.b[box.id] === "open") return no("empty");
  const res = out({});
  spend(run, res, RULES.minutes.open);
  if (box.mimic && run.b[box.id] !== "revealed") {
    run.fight = { room: box.room, box: box.id };
    run.b[box.id] = "revealed";
    res.fight = fightOf(plan, run);
    res.events.push({ k: "mimic", a: box.id, b: "wakes" });
    return res;
  }
  if (box.locked && !run.b[`${box.id}:lock`]) {
    spend(run, res, RULES.minutes.unlock);
    const r = roll(plan, run, `lock-${box.id}`, mod(mods, "thievery") - (dark(run) ? RULES.darkPenalty : 0), hardOf(plan));
    res.roll = r;
    if (!good(r)) {
      res.ok = false;
      res.error = "locked";
      res.events.push({ k: "stuck", a: box.id });
      if (r.band === "miss" && box.trapped && springBox(plan, run, box, res)) return res;
      return res;
    }
    run.b[`${box.id}:lock`] = "picked";
    res.events.push({ k: "unlock", a: box.id, b: r.band });
  }
  if (box.trapped && run.t[box.trapped] !== "off" && run.t[box.trapped] !== "sprung") {
    if (run.t[box.trapped] === "found") {
      if (!(opts && opts.force)) { res.ok = false; res.error = "trap"; res.trap = box.trapped; return res; }
      springBox(plan, run, box, res);
    } else {
      const t = ix.trapById[box.trapped];
      const r = roll(plan, run, `notice-${t.id}`, mod(mods, "scouting") - (dark(run) ? RULES.darkPenalty : 0) + RULES.searchBonus, t.hard);
      if (good(r)) {
        run.t[t.id] = "found";
        res.ok = false;
        res.error = "trap";
        res.trap = t.id;
        res.events.push({ k: "found", a: t.id, b: "trap" });
        return res;
      }
      springBox(plan, run, box, res);
    }
  }
  run.b[box.id] = "open";
  res.loot = { coins: box.loot.coins, items: box.loot.items.map((i) => ({ ...i })) };
  if (box.loot.key) {
    if (!run.keys.includes(box.loot.key)) run.keys.push(box.loot.key);
    res.loot.key = box.loot.key;
  }
  res.events.push({ k: "open", a: box.id, b: box.kind });
  return res;
}
function springBox(plan, run, box, res) {
  const t = index(plan).trapById[box.trapped];
  if (!t || run.t[t.id] === "sprung") return false;
  run.t[t.id] = "sprung";
  res.hurt += t.dmg;
  res.events.push({ k: "trap", a: t.id, b: t.kind, n: t.dmg });
  return true;
}

/** Use a feature next to the party (a spring heals a share of health, once). */
export function use(plan, run, featureId) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  const f = plan.features.find((x) => x.id === featureId);
  if (!f) return no("no feature");
  if (!near(run, f, 1)) return no("far");
  if (run.f[f.id] === "used") return no("used");
  const res = out({});
  spend(run, res, RULES.minutes.use);
  run.f[f.id] = "used";
  res.heal = f.heal;
  res.events.push({ k: "use", a: f.id, b: f.kind });
  return res;
}

/** Walk out: only from the entrance. After the boss it also marks the dungeon as left for good. */
export function leave(plan, run) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  if (!same(run.at, plan.entry)) return no("far");
  run.left = true;
  if (plan.floor > 1) return out({ up: true, to: plan.floor - 1, light: run.light, events: [{ k: "up", a: plan.id, b: plan.floor - 1 }] });
  return out({ cleared: run.done, events: [{ k: "leave", a: plan.id, b: run.done ? "cleared" : "kept" }] });
}
/**
 * Take the stairs down: the party stands next to them and the guard of the stairs room is beaten. The world then
 * builds floor `to` (`dungeonPlan` with `floor`) and gives it `newRun(plan, { light })`, or `reenter` if it was visited.
 */
export function descend(plan, run) {
  if (run.fight) return no("fight", { fight: fightOf(plan, run) });
  if (!plan.stairs) return no("no stairs");
  if (!near(run, plan.stairs, 1)) return no("far");
  if (run.r[plan.stairs.room] !== "cleared") return no("guarded");
  const res = out({ down: true, to: plan.floor + 1, light: run.light });
  spend(run, res, RULES.minutes.step);
  res.light = run.light;
  res.events.push({ k: "down", a: plan.id, b: plan.floor + 1 });
  return res;
}
/** The party comes back up to a floor: it stands on the stairs down, with the light it brought. */
export function arrive(plan, run, light) {
  if (!plan.stairs) return no("no stairs");
  run.at = [plan.stairs.x, plan.stairs.y];
  run.back = run.at.slice();
  run.left = false;
  if (light != null) run.light = Math.round(clamp(light, 0, 1e5));
  look(plan, run);
  return out({});
}

/** Go back in (a half-cleared dungeon keeps its state, with no new foes and no new chests). `light` is what is brought. */
export function reenter(plan, run, light) {
  if (!run.left) return no("inside");
  if (run.done) return no("cleared");
  run.left = false;
  run.at = plan.entry.slice();
  run.back = plan.entry.slice();
  run.light = Math.round(clamp(light != null ? light : RULES.lightStart, 0, 1e5));
  look(plan, run);
  return out({});
}

// ---------- what the screen needs ----------
/**
 * The picture of a run: rows of what is known (" " unknown, "#" wall, "." floor, "," corridor), what is in sight now, and
 * the objects on cells that have been seen. A secret door nobody found is a wall, a trap nobody found is not there, and
 * a mimic looks like the chest it pretends to be.
 */
export function view(plan, run) {
  const ix = index(plan);
  const seeNow = visible(plan, run);
  const rows = [];
  const lit = [];
  for (let y = 0; y < plan.h; y++) {
    let row = "", l = "";
    for (let x = 0; x < plan.w; x++) {
      const seen = isSeen(run, x, y);
      row += seen ? plan.rows[y][x] : " ";
      l += seeNow.has(y * plan.w + x) ? "1" : "0";
    }
    rows.push(row);
    lit.push(l);
  }
  const known = (o) => isSeen(run, o.x, o.y);
  const doors = plan.doors.filter(known).map((d) => ({ id: d.id, x: d.x, y: d.y, state: doorState(run, d), kind: doorState(run, d) === "hidden" ? "wall" : d.kind })).filter((d) => d.kind !== "wall");
  const boxes = plan.boxes.filter(known).map((b) => ({ id: b.id, x: b.x, y: b.y, kind: b.kind, state: run.b[b.id] === "open" ? "open" : "closed", locked: !!b.locked && !run.b[`${b.id}:lock`], trap: b.trapped ? run.t[b.trapped] === "found" : false }));
  const traps = plan.traps.filter((t) => run.t[t.id] && run.t[t.id] !== "tried" && known(t)).map((t) => ({ id: t.id, x: t.x, y: t.y, kind: t.kind, state: run.t[t.id] }));
  const features = plan.features.filter(known).map((f) => ({ id: f.id, x: f.x, y: f.y, kind: f.kind, used: run.f[f.id] === "used" }));
  const stairs = plan.stairs && isSeen(run, plan.stairs.x, plan.stairs.y) ? { x: plan.stairs.x, y: plan.stairs.y, open: run.r[plan.stairs.room] === "cleared" } : null;
  return { floor: plan.floor, floors: plan.floors, stairs, w: plan.w, h: plan.h, at: run.at.slice(), entry: plan.entry.slice(), rows, lit, doors, boxes, traps, features, light: run.light, dark: dark(run), keys: run.keys.slice(), fight: run.fight ? fightOf(plan, run) : null, done: run.done, left: run.left };
}

/** What has been done, for a status line and for the world: rooms and boxes done, and whether the boss is dead. */
export function status(plan, run) {
  const foes = plan.rooms.filter((r) => r.foe);
  return {
    rooms: plan.rooms.length,
    visited: plan.rooms.filter((r) => run.r[r.id]).length,
    foes: foes.length,
    beaten: foes.filter((r) => run.r[r.id] === "cleared").length,
    boxes: plan.boxes.length,
    opened: plan.boxes.filter((b) => run.b[b.id] === "open").length,
    floor: plan.floor,
    floors: plan.floors,
    boss: run.done,
    cleared: run.done,
    paid: run.paid,
  };
}

// ---------- checks the tests and the page can run over a plan ----------
/** Everything that must hold of a plan, as a list of what does not. Empty when the plan is sound. */
export function problems(plan) {
  const bad = [];
  const ix = index(plan);
  const k = (x, y) => y * plan.w + x;
  const floor = (x, y) => cellOf(plan, x, y) !== "#";
  if (plan.rooms.length < RULES.rooms[rankNo(plan.rank)][0]) bad.push(`only ${plan.rooms.length} rooms`);
  if (!floor(plan.entry[0], plan.entry[1]) || !ix.room.get(k(plan.entry[0], plan.entry[1]))) bad.push("entry is not in a room");
  const reach = (blocked) => {
    const seen = new Set([k(plan.entry[0], plan.entry[1])]);
    const q = [plan.entry.slice()];
    for (let i = 0; i < q.length; i++) for (const [dx, dy] of NEIGHBOURS) {
      const x = q[i][0] + dx, y = q[i][1] + dy;
      if (!floor(x, y) || seen.has(k(x, y))) continue;
      const d = ix.door.get(k(x, y));
      if (d && blocked(d)) continue;
      seen.add(k(x, y));
      q.push([x, y]);
    }
    return seen;
  };
  const all = reach(() => false);
  const free = reach((d) => d.kind === "locked" || d.kind === "secret");
  for (const rm of plan.rooms) if (!all.has(k(rm.x, rm.y))) bad.push(`${rm.id} cannot be reached`);
  const roomFree = (rm) => free.has(k(rm.x, rm.y));
  for (const rm of plan.rooms) {
    if (rm.kind === "vault" || rm.kind === "secret") { if (roomFree(rm)) bad.push(`${rm.id} (${rm.kind}) is open to all`); } else if (!roomFree(rm)) bad.push(`${rm.id} is shut behind a lock`);
  }
  for (const d of plan.doors) {
    if (cellOf(plan, d.x, d.y) !== ",") bad.push(`${d.id} is not on a corridor`);
    if (d.kind === "locked" && !plan.keys.some((x) => x.id === d.key && x.box)) bad.push(`${d.id} has no key`);
  }
  for (const key of plan.keys) {
    const box = ix.boxById[key.box];
    if (!box) { bad.push(`key ${key.id} has no holder`); continue; }
    if (!free.has(k(box.x, box.y))) bad.push(`key ${key.id} lies behind a lock`);
  }
  const used = new Set();
  for (const o of [...plan.boxes, ...plan.features, ...plan.traps.filter((t) => !t.box)]) {
    const kk = k(o.x, o.y);
    if (used.has(kk)) bad.push(`two things on ${o.x},${o.y}`);
    used.add(kk);
  }
  for (const b of plan.boxes) if (!ix.room.get(k(b.x, b.y))) bad.push(`${b.id} stands outside a room`);
  if (plan.entry && used.has(k(plan.entry[0], plan.entry[1]))) bad.push("the entrance is taken");
  if (plan.floor === plan.floors) {
    const boss = ix.byRoom[plan.boss];
    if (!boss || !boss.foe || !boss.foe.boss) bad.push("no boss");
    if (!plan.boxes.some((b) => b.kind === "hoard" && b.room === plan.boss)) bad.push("no hoard");
  } else {
    const st = plan.stairs;
    const room = st && ix.byRoom[st.room];
    if (!room || !room.foe || room.foe.boss) bad.push("no guarded stairs");
    if (st && (used.has(k(st.x, st.y)) || !ix.room.get(k(st.x, st.y)))) bad.push("the stairs are misplaced");
    if (plan.boss || plan.reward) bad.push("a boss or a reward above the last floor");
  }
  for (const rm of plan.rooms) if (rm.foe && rm.id !== plan.boss && (rm.foe.count < 1 || rm.foe.count > 3)) bad.push(`${rm.id} has ${rm.foe.count} foes`);
  return bad;
}
