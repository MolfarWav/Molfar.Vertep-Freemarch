// Villages and towns as maps of their own: which quarters a settlement has and how they join, the plan of
// one quarter, and walking in it. Code only: no model call, no clock, nothing saved. The same seed, place, quarter and
// sprite sizes give the same plan. No imports (the plugin sandbox rule).
//
// The plan of a quarter is copied from the design mock, the
// mock the look was agreed on: grid, river, walls, streets, buildings beside streets, yards, trees and the pass that
// keeps every door reachable. Changed here: the fixed names and residents are gone, the one four-quarter graph became
// a seeded one, there are more quarter types and street layouts, and gates are kept reachable too.

// a walk runs in real time at `cellsPerSecond`, whatever the world speed; each cell walked costs `minutesPerCell`
export const RULES = {
  minutesPerCell: 1,
  cellsPerSecond: 5.5,
  quarters: { village: [1, 2], town: [3, 5], capital: [5, 7] },
  size: { village: [44, 30], town: [46, 40] },
  // townsfolk by quarter at the busiest hour (mock, iso.js CROWD), and the share of them out by the hour
  crowd: { village: 9, farm: 5, old: 14, market: 24, crafts: 12, castle: 7, temple: 10, harbour: 16, gardens: 8, homes: 14 },
  crowdCap: 25,
};

export const T = { GRASS: 0, ROAD: 1, SQUARE: 2, WATER: 3, BRIDGE: 4, YARD: 5, GARDEN: 6, FIELD: 7, WALL: 8, GATE: 9, BUILDING: 10, TREE: 11, PROP: 12 };

export function makeRnd(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  let a = h >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
  r.pick = (list) => list[Math.floor(r() * list.length)];
  return r;
}
const shuffled = (r, list) => {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = r.int(0, i); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
};

// ---------- words ----------
const word = (en, uk) => ({ en, uk });
// name and one plain line of every kind of building
export const BUILDINGS = {
  inn: [word("Inn", "Корчма"), word("A bed and a hot meal.", "Ліжко й гаряча вечеря.")],
  guild: [word("Guild hall", "Гільдія"), word("Work is pinned to its board.", "Роботу вішають на дошку.")],
  head: [word("Head's house", "Дім старости"), word("The village is run from here.", "Звідси правлять селом.")],
  chapel: [word("Chapel", "Каплиця"), word("A small bell and a quiet bench.", "Малий дзвін і тиха лава.")],
  smithy: [word("Smithy", "Кузня"), word("Hammers ring behind the door.", "За дверима дзвенять молоти.")],
  mill: [word("Mill", "Млин"), word("The wheel turns all day.", "Колесо крутиться цілий день.")],
  barn: [word("Barn", "Комора"), word("Sacks, tools and dry straw.", "Мішки, знаряддя й суха солома.")],
  cottage: [word("Cottage", "Хата"), word("A family lives here.", "Тут живе родина.")],
  house: [word("House", "Будинок"), word("Townsfolk live here.", "Тут живуть містяни.")],
  tavern: [word("Tavern", "Шинок"), word("Loud talk and cheap beer.", "Гучні балачки й дешеве пиво.")],
  workshop: [word("Workshop", "Майстерня"), word("Shavings cover the floor.", "Підлога вся в стружках.")],
  keep: [word("Keep", "Донжон"), word("Thick walls and narrow windows.", "Товсті мури й вузькі вікна.")],
  barracks: [word("Barracks", "Казарма"), word("The watch sleeps in shifts.", "Варта спить позмінно.")],
  tower: [word("Watchtower", "Дозорна вежа"), word("Someone is watching the road.", "Хтось пильнує дорогу.")],
  bakery: [word("Bakery", "Пекарня"), word("It smells of fresh bread.", "Пахне свіжим хлібом.")],
  tailor: [word("Tailor", "Кравець"), word("Cloth in the window, pins on the sill.", "Сувої у вікні, шпильки на підвіконні.")],
  butcher: [word("Butcher", "М'ясник"), word("Sausages hang under the eaves.", "Під стріхою висять ковбаси.")],
  townhall: [word("Town hall", "Ратуша"), word("Clerks and a clock that is slow.", "Писарі й годинник, що відстає.")],
  markethall: [word("Market hall", "Крита торгівля"), word("Stalls stand under one roof.", "Ятки під одним дахом.")],
  bathhouse: [word("Bathhouse", "Лазня"), word("Steam creeps from the shutters.", "З-за віконниць повзе пара.")],
  alchemist: [word("Herbalist", "Знахар"), word("Bunches of herbs dry by the door.", "Біля дверей сохнуть пучки трав.")],
  scribe: [word("Scribe", "Писар"), word("Letters are written for those who cannot.", "Тут пишуть листи за тих, хто не вміє.")],
  shrine: [word("Shrine", "Капличка"), word("A candle burns.", "Горить свічка.")],
  potter: [word("Potter", "Гончар"), word("Pots cool on a long shelf.", "На довгій полиці стигнуть горщики.")],
  tannery: [word("Tannery", "Чинбарня"), word("You smell it before you see it.", "Її чути носом здалеку.")],
  dyer: [word("Dyer", "Фарбувальня"), word("Bright cloth drips on a line.", "На мотузці скрапує яскраве полотно.")],
  stonemason: [word("Stonemason", "Каменяр"), word("Blocks wait for the chisel.", "Брили чекають на долото.")],
  monastery: [word("Cloister", "Обитель"), word("The brothers keep silence.", "Брати тримають мовчання.")],
  manor: [word("Manor house", "Панський дім"), word("Curtains drawn, boots by the step.", "Штори запнуті, біля порога чоботи.")],
  windmill: [word("Windmill", "Вітряк"), word("Its sails creak in the wind.", "Крила риплять на вітрі.")],
  farmhouse: [word("Farmhouse", "Хутірська хата"), word("A farming family lives here.", "Тут живе селянська родина.")],
  hayloft: [word("Hayloft", "Сінник"), word("Hay up to the beams.", "Сіно під самі сволоки.")],
  coop: [word("Hen house", "Курник"), word("Hens, and nobody else.", "Кури й більше нікого.")],
  temple: [word("Temple", "Храм"), word("Incense and old carvings.", "Ладан і давнє різьблення.")],
  greenhouse: [word("Greenhouse", "Оранжерея"), word("Warm glass over green leaves.", "Тепле скло над зеленим листям.")],
  gazebo: [word("Gazebo", "Альтанка"), word("A place to sit out the rain.", "Тут можна перечекати дощ.")],
  boathouse: [word("Boathouse", "Човнярня"), word("Hulls and tar by the water.", "Днища й смола біля води.")],
  lighthouse: [word("Lighthouse", "Маяк"), word("A lamp for late boats.", "Світло для пізніх човнів.")],
  storehouse: [word("Storehouse", "Склад"), word("Locked, and smelling of salt.", "Замкнено, пахне сіллю.")],
};
export const QUARTER_NAMES = {
  village: word("The village", "Село"), farm: word("Farms and the mill", "Хутори й млин"),
  old: word("Old quarter", "Старе місто"), market: word("Market square", "Ринкова площа"),
  crafts: word("Crafts quarter", "Ремісничий квартал"), castle: word("Castle hill", "Замковий пагорб"),
  temple: word("Temple close", "Храмовий двір"), harbour: word("Harbour", "Пристань"),
  gardens: word("Gardens", "Сади"), homes: word("Lower quarter", "Нижнє місто"),
};
export const ROAD_NAMES = { n: word("North road", "Північний шлях"), e: word("East road", "Східний шлях"), s: word("South road", "Південний шлях"), w: word("West road", "Західний шлях") };
export const wordOf = (w, lang) => (w ? w[lang] || w.en : "");

// footprint, floors and roof, for the buildings drawn by code and for kinds with no picture
const SHAPES = {
  inn: [5, 4, 2, "tile"], guild: [6, 4, 3, "slate"], head: [4, 3, 2, "tile"], chapel: [3, 5, 2, "slate"],
  smithy: [3, 3, 1, "slate"], mill: [4, 3, 2, "wood"], barn: [4, 3, 1, "wood"], cottage: [3, 2, 1, "thatch"],
  house: [3, 3, 2, "tile"], tavern: [4, 4, 2, "tile"], workshop: [4, 3, 1, "wood"], keep: [9, 7, 3, "slate"],
  barracks: [6, 3, 2, "wood"], tower: [2, 2, 3, "tile"],
};
const shapeOf = (id) => SHAPES[id] || [3, 3, 2, "tile"];

// which pictures of a people's pack can stand for each kind of building
export const PICTURES = {
  inn: ["inn"], guild: ["guild"], head: ["merchant"], chapel: ["temple"], smithy: ["smithy"], mill: ["mill"], barn: ["barn"],
  cottage: ["cottage", "long"], house: ["cottage", "long", "house", "tall", "merchant", "storehouse"], tavern: ["tavern"],
  workshop: ["workshop"], keep: ["keep"], barracks: ["barracks"], tower: ["tower"], temple: ["temple"], storehouse: ["storehouse"],
  ...Object.fromEntries(["bakery", "tailor", "butcher", "townhall", "markethall", "bathhouse", "alchemist", "scribe", "shrine", "potter",
    "tannery", "dyer", "stonemason", "monastery", "manor", "windmill", "farmhouse", "hayloft", "coop", "greenhouse", "gazebo",
    "boathouse", "lighthouse"].map((id) => [id, [id]])),
};
// a kind a people has no picture of is shown as one it has (mock, common.js STAND_IN)
export const STAND_IN = {
  bakery: ["workshop"], tailor: ["house"], butcher: ["house"], townhall: ["guild"], markethall: ["barracks"],
  bathhouse: ["merchant"], alchemist: ["tall"], scribe: ["tall"], shrine: ["cottage"], potter: ["workshop"],
  tannery: ["barn"], dyer: ["workshop"], stonemason: ["workshop"], monastery: ["temple"], manor: ["merchant"],
  windmill: ["mill"], farmhouse: ["long"], hayloft: ["barn"], coop: ["stable"], greenhouse: ["cottage"],
  gazebo: ["stall"], boathouse: ["barn"], lighthouse: ["tower"], walltower: ["tower"],
};

// ---------- quarter recipes ----------
// `named` is [kind, dx, dy] from the middle; "bank" puts it on the river and drops it where there is none.
// `layouts` are the street plans a seed picks from; the first of each type is the mock's where it had one.
const ring = (cx, cy, x, y) => [[[cx - x, cy - y], [cx + x, cy - y]], [[cx + x, cy - y], [cx + x, cy + y]], [[cx + x, cy + y], [cx - x, cy + y]], [[cx - x, cy + y], [cx - x, cy - y]]];
const QUARTERS = {
  old: {
    river: true, cx: 0.42, houses: 18,
    named: [["inn", 5, 2], ["chapel", -7, -4], ["smithy", -6, 7], ["bathhouse", 10, -8], ["alchemist", -11, 0], ["scribe", 1, -10], ["shrine", 3, 11]],
    layouts: [
      { square: [9, 8], lanes: (cx, cy) => [[[8, 12], [cx - 3, cy - 5]], [[cx - 3, cy - 5], [cx + 5, 8]], [[cx + 5, 8], [28, 11]], [[8, 12], [9, 29]],
        [[9, 29], [cx - 2, 31]], [[cx - 2, 31], [cx + 6, 28]], [[cx + 6, 28], [38, 28]], [[cx + 6, 10], [39, 13]], [[38, 13], [37, 28]], [[9, 25], [cx, cy]]] },
      { square: [7, 7], lanes: (cx, cy) => [...ring(cx, cy, 9, 9), [[cx - 9, cy], [6, cy - 3]], [[cx + 9, cy - 9], [39, 9]], [[cx + 9, cy + 9], [38, 30]], [[cx - 9, cy + 9], [8, 32]]] },
      { square: [8, 6], lanes: (cx, cy) => [[[8, 9], [cx + 3, cy - 8]], [[cx + 3, cy - 8], [39, 14]], [[7, 21], [cx - 6, cy + 2]], [[cx - 6, cy + 2], [cx + 8, cy + 6]],
        [[cx + 8, cy + 6], [39, 25]], [[9, 31], [cx + 2, cy + 9]], [[cx + 2, cy + 9], [37, 32]], [[cx - 6, cy + 2], [cx - 8, 8]]] },
    ],
  },
  market: {
    river: false, cx: 0.5, houses: 22,
    named: [["guild", 0, -10], ["tavern", 10, 7], ["townhall", 0, 12], ["bakery", -12, 4], ["butcher", -11, -8], ["tailor", 12, -5]],
    layouts: [
      { square: [16, 13], lanes: (cx, cy) => [...ring(cx, cy, 11, 9), [[cx - 4, cy - 9], [cx - 5, 6]], [[cx + 5, cy + 9], [cx + 6, 34]]] },
      { square: [14, 11], lanes: (cx, cy) => [...ring(cx, cy, 10, 9), [[cx - 10, cy - 9], [7, 7]], [[cx + 10, cy - 9], [39, 7]], [[cx + 10, cy + 9], [38, 33]], [[cx - 10, cy + 9], [8, 33]]] },
      { square: [18, 10], lanes: (cx, cy) => [[[7, cy - 8], [39, cy - 8]], [[7, cy + 8], [39, cy + 8]], [[cx - 9, cy - 8], [cx - 9, cy + 8]], [[cx + 9, cy - 8], [cx + 9, cy + 8]], [[cx, cy - 8], [cx + 1, 6]], [[cx, cy + 8], [cx - 1, 34]]] },
    ],
  },
  crafts: {
    river: true, cx: 0.42, houses: 9,
    named: [["mill", "bank", 8], ["smithy", -5, -5], ["workshop", -9, 5], ["potter", 2, -9], ["tannery", -8, -10], ["dyer", -4, 10], ["stonemason", 3, 9], ["barn", -11, -4]],
    layouts: [
      { square: [7, 6], lanes: (cx, cy) => [[[8, 10], [cx, cy - 8]], [[cx, cy - 8], [26, 9]], [[8, 30], [cx, cy + 8]], [[cx, cy + 8], [26, 30]],
        [[cx - 8, 9], [cx - 9, 31]], [[cx + 6, 9], [cx + 5, 31]], [[cx + 6, 12], [39, 12]], [[cx + 5, 28], [39, 28]]] },
      { square: [9, 5], lanes: (cx, cy) => [...ring(cx, cy, 8, 7), [[cx - 8, cy - 7], [8, 8]], [[cx - 8, cy + 7], [8, 32]], [[cx + 8, cy - 7], [39, 10]], [[cx + 8, cy + 7], [39, 31]]] },
      { square: [6, 6], lanes: (cx, cy) => [[[7, cy - 6], [39, cy - 8]], [[7, cy + 7], [39, cy + 6]], [[cx - 7, 8], [cx - 6, 32]], [[cx + 5, 7], [cx + 6, 33]]] },
    ],
  },
  castle: {
    river: false, cx: 0.5, houses: 2, orchard: true,
    named: [["keep", -1, 10], ["barracks", -11, -1], ["barracks", 11, -1], ["tower", -9, 9], ["tower", 9, 9], ["monastery", 11, -8], ["manor", -11, -9]],
    layouts: [
      { square: [12, 7], lanes: (cx, cy) => [[[cx - 13, cy], [cx + 13, cy]], [[cx - 12, cy], [cx - 11, cy + 11]], [[cx + 12, cy], [cx + 11, cy + 11]]] },
      { square: [10, 9], lanes: (cx, cy) => [...ring(cx, cy, 12, 7), [[cx - 12, cy + 7], [cx - 11, cy + 12]], [[cx + 12, cy + 7], [cx + 11, cy + 12]]] },
    ],
  },
  temple: {
    river: false, cx: 0.5, houses: 7, graves: 14,
    named: [["temple", 0, -9], ["monastery", -11, 3], ["chapel", 10, -6], ["shrine", 11, 7], ["scribe", -9, -9], ["house", 0, 11]],
    layouts: [
      { square: [10, 8], lanes: (cx, cy) => ring(cx, cy, 9, 8) },
      { square: [8, 10], lanes: (cx, cy) => [[[cx - 12, cy - 4], [cx + 12, cy - 4]], [[cx - 12, cy + 8], [cx + 12, cy + 8]], [[cx - 12, cy - 4], [cx - 12, cy + 8]], [[cx + 12, cy - 4], [cx + 12, cy + 8]]] },
    ],
  },
  harbour: {
    river: true, cx: 0.4, houses: 10, cargo: 22,
    named: [["boathouse", "bank", -7], ["boathouse", "bank", 8], ["lighthouse", "bank", -12], ["storehouse", "bank", 1], ["storehouse", -9, -8], ["tavern", -6, 6], ["markethall", -2, -10]],
    layouts: [
      { square: [8, 6], lanes: (cx, cy) => [[[7, 8], [cx + 6, 9]], [[cx + 6, 9], [cx + 7, 31]], [[cx + 7, 31], [7, 32]], [[7, 8], [7, 32]], [[cx + 6, cy + 8], [39, cy + 9]]] },
      { square: [10, 5], lanes: (cx, cy) => [[[cx + 5, 6], [cx + 6, 34]], [[7, cy - 7], [cx + 5, cy - 6]], [[7, cy + 7], [cx + 6, cy + 8]], [[cx - 8, cy - 7], [cx - 8, cy + 7]], [[cx + 5, cy - 6], [39, cy - 9]]] },
    ],
  },
  gardens: {
    river: false, cx: 0.5, houses: 5, orchard: true, plots: 6,
    named: [["manor", 0, -10], ["greenhouse", -11, 4], ["greenhouse", 11, -3], ["gazebo", 8, 7], ["gazebo", -8, -6], ["shrine", 0, 11]],
    layouts: [
      { square: [6, 5], lanes: (cx, cy) => ring(cx, cy, 8, 7) },
      { square: [7, 6], lanes: (cx, cy) => [[[cx - 13, cy - 7], [cx + 13, cy + 7]], [[cx - 13, cy + 7], [cx + 13, cy - 7]], [[cx, cy - 12], [cx, cy + 12]]] },
    ],
  },
  homes: {
    river: false, cx: 0.45, houses: 26,
    named: [["tavern", 6, -5], ["bakery", -8, 3], ["shrine", 3, 10], ["workshop", 8, 7]],
    layouts: [
      { square: [7, 6], lanes: (cx, cy) => [[[7, cy - 8], [39, cy - 7]], [[7, cy + 8], [39, cy + 7]], [[cx - 9, 7], [cx - 8, 33]], [[cx + 9, 7], [cx + 10, 33]]] },
      { square: [6, 6], lanes: (cx, cy) => [...ring(cx, cy, 11, 10), [[cx - 11, cy], [cx + 11, cy]], [[cx, cy - 10], [cx, cy + 10]]] },
      { square: [8, 5], lanes: (cx, cy) => [[[8, 9], [37, 30]], [[8, 30], [38, 10]], [[cx - 10, cy - 11], [cx + 10, cy - 11]], [[cx - 10, cy + 11], [cx + 10, cy + 11]]] },
    ],
  },
};
// a village and the farms beside it are not walled and have their own recipe (mock, `makePlan`)
const VILLAGE_LAYOUTS = [
  (cx, cy) => [[[[cx - 3, cy], [11, 8]], 1.5], [[[cx + 2, cy], [25, 25]], 1.8], [[[13, cy + 2], [16, 24]], 1]],
  (cx, cy) => [[[[cx - 4, cy - 1], [12, 24]], 1.5], [[[cx + 3, cy], [27, 6]], 1.8], [[[12, 8], [cx, cy - 6]], 1]],
  (cx, cy) => [[[[cx - 8, 6], [cx - 6, 25]], 1.2], [[[cx + 8, 5], [cx + 7, 24]], 1.2], [[[cx - 8, 7], [cx + 8, 6]], 1], [[[cx - 6, 24], [cx + 7, 23]], 1]],
];
const FIELDS = [[2, 1, 10, 6], [3, 23, 11, 6], [35, 2, 8, 8], [34, 21, 9, 8], [14, 1, 7, 4]];

// ---------- the quarters of a settlement and how they join ----------
export const STEP = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const OPPOSITE = { n: "s", s: "n", e: "w", w: "e" };
const WORLD_DIRS = [["n"], ["n", "e"], ["e"], ["e", "s"], ["s"], ["s", "w"], ["w"], ["w", "n"]];

/**
 * The quarters of one settlement. `input`: seed, place {id, kind, capital}, roads (which of the eight world cells
 * around the place carry a road, 0 = north, then clockwise), river (a world river or water beside the place).
 */
export function townGraph(input) {
  const r = makeRnd(input.seed + "|" + input.place.id + "|graph");
  const village = input.place.kind === "village";
  const quarters = [];
  const at = (x, y) => quarters.find((q) => q.at[0] === x && q.at[1] === y);
  const add = (type, x, y) => { const q = { id: type, type, at: [x, y], links: {}, roads: [] }; quarters.push(q); return q; };
  const join = (a, side, b) => { a.links[side] = b.id; b.links[OPPOSITE[side]] = a.id; };
  const next = (q, side) => [q.at[0] + STEP[side][0], q.at[1] + STEP[side][1]];

  if (village) {
    const first = add("village", 0, 0);
    if (r.int(...RULES.quarters.village) === 2) {
      const side = r() < 0.5 ? "w" : "e";
      join(first, side, add("farm", ...next(first, side)));
    }
  } else {
    const n = r.int(...RULES.quarters[input.place.capital ? "capital" : "town"]);
    const core = shuffled(r, ["crafts", "castle"]);
    const more = shuffled(r, ["temple", "gardens", ...(input.river ? ["harbour"] : []), ...(input.place.capital ? ["homes"] : [])]);
    const wanted = ["market", "old", ...core, ...more].slice(0, n);
    while (wanted.length < n) wanted.push("homes");
    // the castle is joined last, from the north only: its keep stands across the yard from its one gate
    const order = [...wanted.filter((t) => t !== "castle"), ...wanted.filter((t) => t === "castle")];
    add("market", r.int(0, 2), r.int(0, 1));
    const spotsFor = (type) => {
      const spots = [];
      for (const q of quarters) for (const side of type === "castle" ? ["s"] : ["n", "e", "s", "w"]) {
        const [x, y] = next(q, side);
        if (x >= 0 && y >= 0 && x < 3 && y < 3 && !at(x, y) && q.type !== "castle") spots.push({ q, side, x, y });
      }
      return spots;
    };
    for (let type of order.slice(1)) {
      let spots = spotsFor(type);
      // no room below for the castle: the town so far moves up a row, and failing that another quarter takes its place
      if (!spots.length && quarters.every((q) => q.at[1] > 0)) {
        for (const q of quarters) q.at = [q.at[0], q.at[1] - 1];
        spots = spotsFor(type);
      }
      if (!spots.length) {
        type = ["homes", "gardens", "temple"].find((other) => !wanted.includes(other)) || type;
        spots = spotsFor(type);
      }
      if (!spots.length) continue;
      const s = r.pick(spots);
      join(s.q, s.side, add(type, s.x, s.y));
    }
    for (const q of quarters) for (const side of ["e", "s"]) {
      const other = at(...next(q, side));
      if (other && !q.links[side] && q.type !== "castle" && other.type !== "castle" && r() < 0.25) join(q, side, other);
    }
  }

  // outer gates stand where the world's roads leave; at least one
  const sides = new Set();
  for (const d of input.roads || []) if (WORLD_DIRS[d]) sides.add(r.pick(WORLD_DIRS[d]));
  const open = (q, side) => q.type !== "castle" && !q.links[side] && !at(...next(q, side));
  for (const side of ["n", "e", "s", "w"]) {
    if (!sides.has(side)) continue;
    const far = (q) => q.at[0] * STEP[side][0] + q.at[1] * STEP[side][1];
    const free = quarters.filter((q) => open(q, side));
    if (!free.length) continue;
    const best = Math.max(...free.map(far));
    r.pick(free.filter((q) => far(q) === best)).roads.push(side);
  }
  if (!quarters.some((q) => q.roads.length)) {
    const all = quarters.flatMap((q) => ["w", "e", "s", "n"].filter((side) => open(q, side)).map((side) => ({ q, side })));
    all[0].q.roads.push(all[0].side);
  }
  const minX = Math.min(...quarters.map((q) => q.at[0])), minY = Math.min(...quarters.map((q) => q.at[1]));
  for (const q of quarters) q.at = [q.at[0] - minX, q.at[1] - minY];
  return { kind: village ? "village" : "town", capital: !village && !!input.place.capital, river: !!input.river, quarters };
}

/** The quarters to pass from one to another, the first step first (both ends left out and in). */
export function quarterRoute(graph, from, to) {
  const prev = new Map([[from, null]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const q = graph.quarters.find((item) => item.id === queue[i]);
    for (const id of Object.values(q.links)) if (!prev.has(id)) { prev.set(id, queue[i]); queue.push(id); }
  }
  if (!prev.has(to)) return null;
  const out = [];
  for (let at = to; at !== from; at = prev.get(at)) out.unshift(at);
  return out;
}

// ---------- the plan of one quarter ----------
const needed = (input, graph, q) => {
  const out = [];
  if (q.type === "old" || q.type === "village") out.push("inn");
  if (q.type === "market" && input.guild) out.push("guild");
  if (q.type === "village") out.push("head");
  return out;
};

/**
 * The plan of one quarter of a settlement. `input`: what `townGraph` takes, plus guild (this place holds it),
 * residents [{id, role}] and sprites [{kind, a, b, k}] of the people's pack (empty: the buildings are drawn by code).
 * A named building that has no room is a reason to try the next variation of the same seed.
 */
export function townPlan(input, quarterId, graph = townGraph(input)) {
  const q = graph.quarters.find((item) => item.id === quarterId) || graph.quarters[0];
  const must = needed(input, graph, q);
  let plan = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    plan = drawPlan(input, graph, q, attempt);
    if (must.every((kind) => plan.buildings.some((b) => b.kind === kind))) break;
  }
  settle(input, graph, plan);
  return plan;
}

// residents stand at a door: by role where the role has a house, else at one chosen by their id
function settle(input, graph, plan) {
  const roleHouse = { guildmaster: ["market", "guild"], head: ["village", "head"] };
  for (const person of input.residents || []) {
    const [quarter, kind] = roleHouse[person.role] || [];
    const own = graph.quarters.some((q) => q.id === quarter);
    const home = own ? quarter : graph.quarters[makeRnd(person.id + "|quarter").int(0, graph.quarters.length - 1)].id;
    if (home !== plan.quarter) continue;
    const houses = plan.buildings.filter((b) => b.kind === "house" || b.kind === "cottage");
    const target = (own && plan.buildings.find((b) => b.kind === kind)) || (houses.length ? houses[makeRnd(person.id + "|house").int(0, houses.length - 1)] : plan.buildings[0]);
    if (target) target.residents.push(person.id);
  }
}

// the sprites of a pack that can stand for a building: its own kinds, or the stand-ins of those it has no picture of
function spritePool(id, sprites) {
  const drawn = new Set(sprites.map((p) => p.kind));
  const kinds = (PICTURES[id] || []).flatMap((kind) => (drawn.has(kind) ? [kind] : STAND_IN[kind] || []));
  return sprites.map((p, i) => i).filter((i) => kinds.includes(sprites[i].kind));
}

// ---------- a town the save keeps ----------
// A generated town is fixed for good. The page saves the quarter graph and each quarter's plan when they are first made
// (`/land/saves/<id>/town/<place>`, land plugin) and reads them back from then on, so a new version of the generator or of the
// sprite pack cannot move a building under the player. Only the picture can follow the pack: a plan names it twice, `art`
// (an index into the pack's list, which a repack shifts) and `artKey` (the sprite's place on its source sheet, which it keeps).
// In a runtime pack `from` is the people and `sheet` is the source image; in a raw pack `from` is the image.
export const TOWN_STORE_V = 1;
export const spriteKey = (s) => `${s.sheet || s.from}|${s.x}|${s.y}`;
/** Write each building's `artKey`, as the plan is saved. Mutates and returns the plan. */
export function stampArt(plan, sprites) {
  const list = Array.isArray(sprites) ? sprites : [];
  for (const b of plan.buildings || []) {
    const s = typeof b.art === "number" ? list[b.art] : null;
    if (s) b.artKey = spriteKey(s);
  }
  return plan;
}
/** Point each building at the same picture in today's pack; if it is gone, at one of the same purpose (chosen by the
 *  building's own seed), else at none, which the board draws by code. Mutates and returns the plan. */
export function bindArt(plan, sprites) {
  const list = Array.isArray(sprites) ? sprites : [];
  for (const b of plan.buildings || []) {
    if (b.art === null || b.art === undefined) { b.art = null; continue; }
    const at = typeof b.artKey === "string" ? list.findIndex((s) => s && spriteKey(s) === b.artKey) : -1;
    if (at >= 0) { b.art = at; continue; }
    const pool = spritePool(b.kind, list);
    b.art = pool.length ? pool[(Number(b.seed) >>> 0) % pool.length] : null;
  }
  return plan;
}
/** Put the residents at the doors of the saved buildings again (they are not part of the layout). */
export function reseat(input, graph, plan) {
  for (const b of plan.buildings || []) b.residents = [];
  settle(input, graph, plan);
  return plan;
}

function drawPlan(input, graph, quarter, attempt) {
  const town = graph.kind === "town";
  const q = town ? QUARTERS[quarter.type] : null;
  const seed = input.seed + "|" + input.place.id + "|" + quarter.id + (attempt ? "|" + attempt : "");
  const r = makeRnd(seed);
  const [w, h] = RULES.size[town ? "town" : "village"];
  const grid = Array.from({ length: h }, () => new Array(w).fill(T.GRASS));
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h;
  const set = (x, y, t) => { if (inside(x, y)) grid[y][x] = t; };
  const get = (x, y) => (inside(x, y) ? grid[y][x] : -1);
  const cx = Math.floor(w * (town ? q.cx : 0.45));
  const cy = Math.floor(h / 2);
  const buildings = [], props = [], trees = [], fences = [], gates = [], towers = [], fields = [];
  const layout = town ? r.pick(q.layouts) : null;

  // ---- river: a bent band from north to south, east of the centre ----
  const riverBase = Math.floor(w * (town ? 0.68 : 0.64));
  const phase = r() * 6;
  const wet = graph.river && (!town || q.river);
  const riverAt = (y) => riverBase + Math.sin(y / 5.2 + phase) * 2.2 + Math.sin(y / 2.7) * 0.6;
  for (let y = 0; wet && y < h; y++) {
    const x = Math.round(riverAt(y));
    for (let k = -1; k <= 1; k++) set(x + k, y, T.WATER);
  }

  // ---- fields (no walls), before the roads cut them ----
  if (!town) {
    for (const [fx, fy, fw, fh] of FIELDS) {
      let free = true;
      for (let y = fy; y < fy + fh; y++) for (let x = fx; x < fx + fw; x++) if (get(x, y) !== T.GRASS) free = false;
      if (!free) continue;
      for (let y = fy; y < fy + fh; y++) for (let x = fx; x < fx + fw; x++) set(x, y, T.FIELD);
      fields.push({ x: fx, y: fy, w: fw, h: fh, crop: r.int(0, 2) });
    }
  }

  // ---- walls (town): an uneven ring ----
  const rx = w * 0.44, ry = h * 0.43;
  const wallR = Array.from({ length: 12 }, () => 0.9 + r() * 0.12);
  const radial = (x, y) => {
    const dx = (x + 0.5 - w / 2) / rx, dy = (y + 0.5 - h / 2) / ry;
    const a = (Math.atan2(dy, dx) / (Math.PI * 2) + 1) % 1 * 12;
    const i = Math.floor(a), f = a - i;
    const k = wallR[i % 12] * (1 - f) + wallR[(i + 1) % 12] * f;
    return Math.pow(Math.pow(Math.abs(dx), 2.6) + Math.pow(Math.abs(dy), 2.6), 1 / 2.6) / k;
  };
  const isIn = (x, y) => !town || radial(x, y) < 1;
  if (town) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!isIn(x, y)) continue;
      const edge = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => !isIn(x + dx, y + dy));
      if (edge && grid[y][x] !== T.WATER) grid[y][x] = T.WALL;
    }
  }

  // ---- roads from the edges to the square ----
  const lay = (x, y, width) => {
    const o = width > 2 ? -1 : 0;
    for (let dy = o; dy < o + width; dy++) for (let dx = o; dx < o + width; dx++) {
      const gx = Math.round(x) + dx, gy = Math.round(y) + dy;
      const t = get(gx, gy);
      if (t === -1) continue;
      if (t === T.WATER) set(gx, gy, T.BRIDGE);
      else if (t === T.WALL) set(gx, gy, T.GATE);
      else if (t !== T.BRIDGE && t !== T.GATE && t !== T.SQUARE) set(gx, gy, T.ROAD);
    }
  };
  const road = (from, to, width, wobble) => {
    const [x0, y0] = from, [x1, y1] = to;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len;
    const p = r() * 6;
    const pts = [];
    for (let s = 0; s <= len * 2; s++) {
      const t = s / (len * 2);
      const bend = Math.sin(t * Math.PI) * Math.sin(t * 7 + p) * wobble;
      const x = x0 + (x1 - x0) * t + nx * bend, y = y0 + (y1 - y0) * t + ny * bend;
      // a diagonal step would leave a lane that can be walled in, so fill its corner
      const last = pts[pts.length - 1];
      if (last && Math.round(last[0]) !== Math.round(x) && Math.round(last[1]) !== Math.round(y)) lay(x, last[1], width);
      lay(x, y, width);
      pts.push([x, y]);
    }
  };
  // no two towns alike: where the gates stand, where the streets bend and where the named houses are move with the seed
  const sway = (n) => r.int(-n, n);
  const edge = town
    ? { w: [0, cy - 2 + sway(6)], e: [w - 1, cy + 1 + sway(6)], s: [cx + 2 + sway(7), h - 1], n: [cx - 1 + sway(7), 0] }
    : { w: [0, cy + 1], e: [w - 1, cy - 2], s: [cx + 2, h - 1], n: [cx - 1, 0] };
  // streets that met at a corner still do after the corner has moved
  const corners = new Map();
  const bent = (p) => corners.get(p.join()) || corners.set(p.join(), [p[0] + sway(3), p[1] + sway(3)]).get(p.join());
  const sides = ["w", "e", "s", "n"].filter((side) => quarter.links[side] || quarter.roads.includes(side));
  // a village keeps its through street even where nothing lies at one end of it
  const streets = town ? sides : [...new Set(["w", "e", ...sides])];
  for (const side of streets) road(edge[side], [cx, cy], 2, town ? 1.4 : 2.2);
  if (town) for (const [from, to] of layout.lanes(cx, cy)) road(bent(from), bent(to), 1, 1);
  else for (const [[from, to], wobble] of r.pick(VILLAGE_LAYOUTS)(cx, cy)) road(from, to, 1, wobble);
  const [sw, sh] = town ? layout.square : [6, 5];
  const square = { x: cx - Math.floor(sw / 2), y: cy - Math.floor(sh / 2), w: sw, h: sh };
  for (let y = square.y; y < square.y + square.h; y++) for (let x = square.x; x < square.x + square.w; x++) {
    const corner = (x === square.x || x === square.x + square.w - 1) && (y === square.y || y === square.y + square.h - 1);
    if (!corner && get(x, y) !== T.WATER) set(x, y, T.SQUARE);
  }
  if (town) {
    for (const side of sides) {
      const [ex, ey] = edge[side];
      // the gate cells nearest this road's end
      const list = [];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (grid[y][x] === T.GATE) list.push([x, y]);
      list.sort((a, b) => Math.hypot(a[0] - ex, a[1] - ey) - Math.hypot(b[0] - ex, b[1] - ey));
      if (!list.length) continue;
      const [gx, gy] = list[0];
      const group = list.filter(([x, y]) => Math.hypot(x - gx, y - gy) < 4);
      const mx = group.reduce((s, c) => s + c[0], 0) / group.length, my = group.reduce((s, c) => s + c[1], 0) / group.length;
      gates.push({ x: mx, y: my, cells: group, side, quarter: quarter.links[side] || null });
    }
    const wallCells = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (grid[y][x] === T.WALL) wallCells.push([x, y]);
    wallCells.sort((a, b) => Math.atan2(a[1] - h / 2, a[0] - w / 2) - Math.atan2(b[1] - h / 2, b[0] - w / 2));
    const far = (c, list, d) => list.every((o) => Math.hypot(o.x - c[0], o.y - c[1]) > d);
    for (const g of gates) {
      const flank = wallCells.filter((c) => g.cells.some(([x, y]) => Math.hypot(c[0] - x, c[1] - y) < 1.6));
      for (const c of flank) if (far(c, towers, 3)) towers.push({ x: c[0], y: c[1], gate: true });
    }
    for (const c of wallCells) if (far(c, towers, 9)) towers.push({ x: c[0], y: c[1] });
  } else {
    for (const side of sides) {
      const [x, y] = edge[side];
      gates.push({ x, y, cells: [[x, y]], side, quarter: quarter.links[side] || null });
    }
  }

  // ---- buildings beside streets, the door facing the street ----
  const sprites = input.sprites || [];
  const streetish = (t) => t === T.ROAD || t === T.SQUARE;
  const freeRect = (x, y, bw, bd, margin, crowd) => {
    for (let yy = y - margin; yy < y + bd + margin; yy++) for (let xx = x - margin; xx < x + bw + margin; xx++) {
      const core = xx >= x && xx < x + bw && yy >= y && yy < y + bd;
      const t = get(xx, yy);
      if (core && (t !== T.GRASS || !isIn(xx, yy))) return false;
      if (!core && ((t === T.BUILDING && !crowd) || t === T.WALL || t === T.WATER || t === -1)) return false;
    }
    return true;
  };
  const doorSpot = (x, y, bw, bd, face) => {
    if (face === "s") return [x + Math.floor(bw / 2), y + bd];
    if (face === "n") return [x + Math.floor(bw / 2), y - 1];
    if (face === "e") return [x + bw, y + Math.floor(bd / 2)];
    return [x - 1, y + Math.floor(bd / 2)];
  };
  const reachStreet = ([x, y], face, reach) => {
    const [dx, dy] = STEP[face];
    const path = [];
    for (let i = 0; i <= reach; i++) {
      const t = get(x + dx * i, y + dy * i);
      if (streetish(t)) return path;
      if (t !== T.GRASS && t !== T.YARD) return null;
      path.push([x + dx * i, y + dy * i]);
    }
    return null;
  };
  const place = (id, near) => {
    // town houses differ in footprint and height, so a street does not read as a row of copies
    let [kw, kd, floors, roof] = shapeOf(id);
    if (id === "house") { kw = r.int(2, 4); kd = r.int(2, 3); const f = r(); floors = f < 0.3 ? 1 : f < 0.8 ? 2 : 3; }
    // with a pack of pictures, the one picked here decides the footprint, so the building sits on its ground
    const pool = spritePool(id, sprites);
    const art = pool.length ? r.pick(pool) : null;
    const cells = (len) => Math.max(2, Math.round((len * sprites[art].k * (id === "keep" ? 1.5 : 1)) / 20));
    const found = [];
    // Faces we can see in a three-quarter view (south, east) are preferred, but every side stays possible.
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) for (const face of ["s", "e", "n", "w"]) {
      const turned = face === "e" || face === "w"; // the picture is mirrored for these
      const own = art === null ? [kw, kd] : [cells(sprites[art].a), cells(sprites[art].b)];
      const [bw, bd] = turned ? [own[1], own[0]] : own;
      if (!freeRect(x, y, bw, bd, 1, town && id === "house" && art === null)) continue;
      const door = doorSpot(x, y, bw, bd, face);
      const path = reachStreet(door, face, id === "keep" ? 14 : town ? (id === "house" ? 6 : id === "tower" ? 8 : 3) : 3);
      if (!path) continue;
      const dist = Math.hypot(x + bw / 2 - near[0], y + bd / 2 - near[1]);
      const bias = face === "s" ? -2.5 : face === "e" ? -1 : face === "w" ? 0.5 : 1.5;
      found.push({ x, y, w: bw, d: bd, face, door, path, score: dist + bias + path.length * 2 + r() * 3 });
    }
    if (!found.length) return null;
    found.sort((a, b) => a.score - b.score);
    const f = found[0];
    const b = {
      id: quarter.id + ":" + id + "-" + buildings.length, kind: id, x: f.x, y: f.y, w: f.w, d: f.d, face: f.face,
      floors, roof: id === "house" ? r.pick(["tile", "tile", "slate", "thatch"]) : roof, door: f.door, tone: r.int(0, 3), seed: r.int(1, 1e9), art, residents: [],
    };
    for (let yy = f.y; yy < f.y + f.d; yy++) for (let xx = f.x; xx < f.x + f.w; xx++) set(xx, yy, T.BUILDING);
    for (const [px, py] of f.path) set(px, py, T.ROAD);
    set(f.door[0], f.door[1], get(f.door[0], f.door[1]) === T.GRASS ? T.YARD : get(f.door[0], f.door[1]));
    buildings.push(b);
    return b;
  };
  // a named building keeps its distance from the middle and goes round it by a quarter turn or more, as the seed says;
  // the castle only swaps left for right, so the keep stays across the yard from its gate
  const castle = quarter.type === "castle";
  const turn = castle ? 0 : r.int(0, 3), flip = r() < 0.5 ? -1 : 1;
  const around = (dx, dy) => {
    const far = Math.hypot(dx, dy), way = Math.atan2(dy, castle ? dx * flip : dx) + (turn * Math.PI) / 2 + (r() - 0.5) * 0.9;
    return [cx + Math.cos(way) * far, cy + Math.sin(way) * far];
  };
  const byRiver = (dy) => [riverAt(cy + dy) - 4, cy + dy];
  if (town) {
    for (const [id, dx, dy] of q.named) {
      if (id === "guild" && !input.guild) continue;
      if (dx === "bank") { if (wet) place(id, byRiver(dy * flip)); }
      else place(id, around(dx, dy));
    }
    for (let i = 0, built = 0; i < 90 && built < q.houses; i++) if (place("house", [cx + (r() - 0.5) * 24, cy + (r() - 0.5) * 22])) built++;
  } else if (quarter.type === "village") {
    if (wet) place("mill", byRiver(5 * flip));
    for (const [id, dx, dy] of [["inn", 3, -4], ["head", -6, -5], ["chapel", -3, 6], ["smithy", -11, 3]]) place(id, around(dx, dy));
    for (const [id, x, y] of [["windmill", 8, 6], ["farmhouse", 5, 14], ["farmhouse", 33, 12], ["hayloft", 11, 9], ["coop", 15, 19], ["shrine", 20, 22]]) place(id, [x + sway(3), y + sway(3)]);
    for (const [x, y] of [[35, 18], [13, 14], [28, 8], [11, 20]]) place("cottage", [x + sway(3), y + sway(3)]);
    place("barn", [10 + sway(3), 22 + sway(3)]);
    place("barn", [34 + sway(2), 9 + sway(3)]);
  } else {
    if (wet) place("mill", byRiver(5 * flip));
    for (const [id, x, y] of [["windmill", 20, 9], ["farmhouse", 13, 14], ["farmhouse", 25, 20], ["farmhouse", 10, 21], ["barn", 24, 7],
      ["barn", 15, 22], ["hayloft", 30, 12], ["coop", 17, 11], ["cottage", 30, 22], ["cottage", 9, 10]]) place(id, [x + sway(3), y + sway(3)]);
  }

  // ---- yards: fences with an opening, gardens, small things ----
  const claim = (x, y, t) => { if (get(x, y) === T.GRASS && isIn(x, y)) { set(x, y, t); return true; } return false; };
  const garden = (gx, gy, gw, gh) => {
    for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) if (get(x, y) !== T.GRASS || !isIn(x, y)) return false;
    const crop = r.int(0, 2);
    for (let y = gy; y < gy + gh; y++) for (let x = gx; x < gx + gw; x++) set(x, y, T.GARDEN);
    fences.push({ x: gx, y: gy, w: gw, h: gh, crop });
    return true;
  };
  for (const b of buildings) {
    if (b.kind === "cottage" || b.kind === "head" || (town && b.kind === "house" && r() < 0.3)) {
      const side = b.face === "s" || b.face === "n" ? (r() < 0.5 ? "e" : "w") : (r() < 0.5 ? "s" : "n");
      const gw = side === "e" || side === "w" ? r.int(2, 4) : b.w;
      const gh = side === "e" || side === "w" ? b.d : r.int(2, 4);
      garden(side === "e" ? b.x + b.w + 1 : side === "w" ? b.x - gw - 1 : b.x, side === "s" ? b.y + b.d + 1 : side === "n" ? b.y - gh - 1 : b.y, gw, gh);
    }
    // a thing or two against the wall
    const things = { inn: ["barrel", "barrel", "cart", "crate"], smithy: ["rock", "barrel", "log"], mill: ["sacks", "sacks", "wagon"], barn: ["hay", "cart", "hay"], cottage: ["barrel", "stump", "log", "trough"], house: ["barrel", "crate", "sacks"], head: ["bush", "bush"], guild: ["crate", "barrel"], chapel: ["grave", "grave", "grave", "shrine"], boathouse: ["barrel", "crate", "sacks"], hayloft: ["hay", "hay"] }[b.kind] || [];
    for (const name of things) {
      for (let tries = 0; tries < 20; tries++) {
        const x = b.x - 1 + r.int(0, b.w + 1), y = b.y - 1 + r.int(0, b.d + 1);
        if (x === b.door[0] && y === b.door[1]) continue;
        if (claim(x, y, T.PROP)) { props.push({ name, x, y }); break; }
      }
    }
  }
  // the square: a well, stalls, a signpost
  const stand = (name, x, y) => { const t = get(x, y); if (t === T.SQUARE || t === T.GRASS) { set(x, y, T.PROP); props.push({ name, x, y }); } };
  stand("well", cx - 1, cy - 1);
  const scatter = (names, n, sx, sy) => { for (let i = 0; i < n; i++) stand(r.pick(names), cx + r.int(-sx, sx - 2), cy + r.int(-sy, sy)); };
  if (town) {
    if (quarter.type === "market") {
      for (const dy of [-5, -2, 2, 5]) for (const dx of [-6, -4, -2, 2, 4, 6]) if (r() < 0.75) stand("stall", cx + dx, cy + dy);
      for (const [name, dx, dy] of [["cart", -7, 0], ["wagon", 7, 1], ["sacks", -5, 4], ["crate", 5, -4], ["signpost", 1, 6]]) stand(name, cx + dx, cy + dy);
    } else if (quarter.type === "crafts") scatter(["log", "log", "barrel", "crate", "cart", "sacks", "rocks", "stump"], 26, 10, 10);
    else if (quarter.type === "old") for (const [dx, dy] of [[-3, 0], [3, -1]]) stand("stall", cx + dx, cy + dy);
    if (q.graves) scatter(["grave", "grave", "grave", "shrine", "bush"], q.graves, 11, 10);
    if (q.cargo) scatter(["barrel", "barrel", "crate", "crate", "sacks", "cart"], q.cargo, 8, 10);
    for (let i = 0, made = 0; q.plots && i < 60 && made < q.plots; i++) if (garden(cx + r.int(-14, 10), cy + r.int(-12, 9), r.int(3, 5), r.int(2, 4))) made++;
    // an orchard in rows
    if (q.orchard) for (let y = cy + 5; y < h - 6; y += 3) for (const dx of [-16, -14, -12, 12, 14, 16]) {
      const x = cx + dx;
      if (get(x, y) === T.GRASS && isIn(x, y)) { set(x, y, T.TREE); trees.push({ x, y, kind: "oak", size: 0.8, jx: 0, jy: 0 }); }
    }
  } else {
    stand("stall", cx + 2, cy + 1);
    stand("signpost", cx - 3, cy + 1);
  }
  // reeds and rocks on the banks, trees everywhere else
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (grid[y][x] !== T.GRASS) continue;
    const bank = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => get(x + dx, y + dy) === T.WATER);
    const roll = r();
    if (bank) { if (roll < 0.14) { set(x, y, T.PROP); props.push({ name: roll < 0.07 ? "rock" : "bush", x, y }); } continue; }
    const outside = town && radial(x, y) > 1.08;
    const rim = Math.min(x, y, w - 1 - x, h - 1 - y);
    const chance = town ? (outside ? 0.22 : 0.05) : rim < 3 ? 0.34 : 0.055;
    const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => streetish(get(x + dx, y + dy)));
    if (roll < chance && !(beside && r() < 0.7)) {
      set(x, y, T.TREE);
      trees.push({ x, y, kind: r() < (outside || rim < 3 ? 0.45 : 0.15) ? "pine" : r() < 0.75 ? "oak" : "bush", size: 0.85 + r() * 0.4, jx: (r() - 0.5) * 0.4, jy: (r() - 0.5) * 0.4 });
    }
  }

  // ---- no door and no gate may be walled in: open a way through trees, things and yards ----
  const plan = { kind: graph.kind, quarter: quarter.id, type: quarter.type, w, h, grid, buildings, props, trees, fences, fields, gates, towers, square, seed };
  const hub = nearestWalk(plan, [square.x + Math.floor(square.w / 2), square.y + 1]);
  const reach = () => {
    const seen = new Set([hub.join(",")]), queue = [hub];
    while (queue.length) {
      const [x, y] = queue.pop();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = x + dx + "," + (y + dy);
        if (!seen.has(key) && canWalk(plan, x + dx, y + dy)) { seen.add(key); queue.push([x + dx, y + dy]); }
      }
    }
    return seen;
  };
  const openWay = (from) => {
    const open = reach();
    if (open.has(from.join(",")) && canWalk(plan, ...from)) return true;
    const prev = new Map([[from.join(","), null]]), queue = [from];
    let end = open.has(from.join(",")) ? from : null;
    for (let i = 0; i < queue.length && !end; i++) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = queue[i][0] + dx, y = queue[i][1] + dy, key = x + "," + y;
        if (prev.has(key) || ![T.GRASS, T.ROAD, T.SQUARE, T.YARD, T.GARDEN, T.FIELD, T.TREE, T.PROP, T.BRIDGE, T.GATE].includes(get(x, y))) continue;
        prev.set(key, queue[i]);
        queue.push([x, y]);
        if (open.has(key)) { end = [x, y]; break; }
      }
    }
    for (let at = end; at; at = prev.get(at.join(","))) {
      const [x, y] = at;
      if (grid[y][x] === T.TREE) trees.splice(trees.findIndex((t) => t.x === x && t.y === y), 1);
      if (grid[y][x] === T.PROP) props.splice(props.findIndex((t) => t.x === x && t.y === y), 1);
      if ([T.GRASS, T.TREE, T.PROP, T.YARD].includes(grid[y][x])) grid[y][x] = T.ROAD;
    }
    return !!end;
  };
  for (const b of buildings.slice()) {
    if (openWay(b.door)) continue;
    // no way in at all: the house is taken down
    for (let y = b.y; y < b.y + b.d; y++) for (let x = b.x; x < b.x + b.w; x++) grid[y][x] = T.GRASS;
    buildings.splice(buildings.indexOf(b), 1);
  }
  for (const g of gates) openWay(gateCell(g));
  plan.spawn = entry(plan, gates[0]);
  return plan;
}

/** The cell of a gate the party walks to. */
export const gateCell = (gate) => gate.cells[Math.floor(gate.cells.length / 2)];

/** Where the party stands after coming in by a gate: the street a few steps inside it. */
export function entry(plan, gate) {
  const [dx, dy] = { w: [1, 0], e: [-1, 0], s: [0, -1], n: [0, 1] }[gate.side];
  const far = plan.kind === "town" ? 5 : 8;
  const x = Math.round(gate.x + dx * far), y = Math.round(gate.y + dy * far);
  for (let d = 0; d < 12; d++) for (let oy = -d; oy <= d; oy++) for (let ox = -d; ox <= d; ox++) {
    const t = plan.grid[y + oy] && plan.grid[y + oy][x + ox];
    if ((t === T.ROAD || t === T.SQUARE) && findPath(plan, [x + ox, y + oy], gateCell(gate)).length) return [x + ox, y + oy];
  }
  return nearestWalk(plan, [x, y]);
}

// ---------- walking ----------
export function canWalk(plan, x, y) {
  if (x < 0 || y < 0 || x >= plan.w || y >= plan.h) return false;
  const t = plan.grid[y][x];
  return t !== T.WATER && t !== T.WALL && t !== T.BUILDING && t !== T.TREE && t !== T.PROP;
}
export function nearestWalk(plan, [x, y]) {
  for (let d = 0; d < 20; d++) for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) if (canWalk(plan, x + dx, y + dy)) return [x + dx, y + dy];
  return [x, y];
}
// A* with cheaper streets, so the party keeps to them when it makes sense. The way without its first cell; [] when
// there is none or the party already stands there.
export function findPath(plan, from, to) {
  const target = nearestWalk(plan, to);
  const key = (x, y) => y * plan.w + x;
  const cost = new Map([[key(...from), 0]]);
  const prev = new Map();
  const open = [[0, from[0], from[1]]];
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[best][0]) best = i;
    const [, x, y] = open.splice(best, 1)[0];
    if (x === target[0] && y === target[1]) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (!canWalk(plan, nx, ny) || (dx && dy && (!canWalk(plan, x + dx, y) || !canWalk(plan, x, y + dy)))) continue;
      const t = plan.grid[ny][nx];
      const step = (dx && dy ? 1.414 : 1) * (t === T.ROAD || t === T.SQUARE || t === T.BRIDGE || t === T.GATE ? 1 : 1.7);
      const c = cost.get(key(x, y)) + step;
      if (c >= (cost.get(key(nx, ny)) ?? Infinity)) continue;
      cost.set(key(nx, ny), c);
      prev.set(key(nx, ny), [x, y]);
      open.push([c + Math.hypot(target[0] - nx, target[1] - ny), nx, ny]);
    }
  }
  const out = [];
  let cur = target;
  while (cur && (cur[0] !== from[0] || cur[1] !== from[1])) { out.push(cur); cur = prev.get(key(...cur)); }
  return cur ? out.reverse() : [];
}

/** A party standing at `at` (a cell), with `back` the cell its tail comes from. */
export function newWalk(at, back) {
  return { at: at.slice(), from: at.slice(), t: 1, path: [], trail: [(back || [at[0] - 2.4, at[1]]).slice(), at.slice()] };
}
/** The party walks `cells` of distance along its path (mock, app.js `step`). Returns the distance really walked. */
export function stepWalk(walk, cells) {
  let run = Math.max(0, cells), walked = 0;
  while (run > 1e-9 && (walk.t < 1 || walk.path.length)) {
    if (walk.t >= 1) { walk.from = walk.at; walk.at = walk.path.shift(); walk.t = 0; walk.trail.push(walk.from.slice()); }
    const len = Math.hypot(walk.at[0] - walk.from[0], walk.at[1] - walk.from[1]) || 1;
    const part = Math.min(1 - walk.t, run / len);
    walk.t += part;
    if (walk.t > 1 - 1e-9) walk.t = 1;
    run -= part * len;
    walked += part * len;
    walk.trail[walk.trail.length - 1] = [walk.from[0] + (walk.at[0] - walk.from[0]) * walk.t, walk.from[1] + (walk.at[1] - walk.from[1]) * walk.t];
    if (walk.t >= 1) walk.trail.push(walk.at.slice());
  }
  if (walk.trail.length > 60) walk.trail.splice(0, walk.trail.length - 60);
  return walked;
}
export const walking = (walk) => walk.path.length > 0 || walk.t < 1;
/** The point `back` cells behind the leader along the way walked: where the companions stand. */
export function behind(walk, back) {
  const t = walk.trail;
  for (let i = t.length - 1; i > 0; i--) {
    const len = Math.hypot(t[i][0] - t[i - 1][0], t[i][1] - t[i - 1][1]);
    if (back <= len && len) return { x: t[i][0] + ((t[i - 1][0] - t[i][0]) * back) / len, y: t[i][1] + ((t[i - 1][1] - t[i][1]) * back) / len };
    back -= len;
  }
  return { x: t[0][0], y: t[0][1] };
}
// The world moves in whole substeps only: the minutes to pass now, and those still owed.
export function walkCharge(owed, cells, substep) {
  const total = owed + Math.max(0, cells) * RULES.minutesPerCell;
  const minutes = Math.floor(total / substep + 1e-9) * substep;
  return { minutes, owed: total - minutes };
}

// ---------- townsfolk ----------
/** How many are out in a quarter at this hour: a full market by day, empty streets at night. */
export function crowdSize(type, hour) {
  const share = hour >= 22 || hour < 5 ? 0.08 : hour < 7 ? 0.4 : hour < 19 ? 1 : 0.5;
  return Math.min(RULES.crowdCap, Math.round((RULES.crowd[type] || 8) * share));
}
