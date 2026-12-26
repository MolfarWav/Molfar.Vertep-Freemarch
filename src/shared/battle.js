// Freemarch, the battle plugin: the grid battle as code (the design notes). A hex board, five fighter types with
// a `count`, turns by initiative (a move, then one action), flanks from neighbours, morale and rout, ground from the
// map cell. Both sides can be steered by code, so the same rules serve the screen, the simulator and, later, fights
// that happen while the party is away. No model call: a model never decides anything here.
//
// The page runs the battle itself (it imports a byte copy, src/shared/battle.js, as with the land plugin). The routes
// only keep the pictures a player gives to the party's figures.
//
// Sandbox rules (the engine's QuickJS worker): no imports, no clock, no random calls: randomness is the seeded `rng`.
//
// Copied shapes (plugins cannot import each other): the seeded hash and `rng` from this repository,
// `plugins/land/plugin.js` at 03a1a51. The hex maths (flat-top, odd columns half a row lower) comes from this
// repository's mock, the design mock, so the screen draws the board the rules use.

export const TYPE_IDS = ["line", "spear", "arch", "mage", "skirm"];
// Perk ids and ranks copied from plugins/land/plugin.js.
export const BATTLE_PERKS = {"twin_blades": {"skill": "knives", "rank": 2, "types": ["line", "skirm"]}, "riposte": {"skill": "blades", "rank": 2, "types": ["line", "skirm"]}, "cleave": {"skill": "blades", "rank": 2, "types": ["line", "skirm"]}, "duellist": {"skill": "blades", "rank": 4, "types": ["line", "skirm"]}, "butcher": {"skill": "blades", "rank": 4, "types": ["line", "skirm"]}, "phalanx": {"skill": "polearms", "rank": 2, "types": ["spear"]}, "steady_aim": {"skill": "bows", "rank": 2, "types": ["arch"]}, "quick_draw": {"skill": "bows", "rank": 2, "types": ["arch"]}, "unbreakable": {"skill": "shields", "rank": 4, "types": ["line"]}, "cover_the_fallen": {"skill": "shields", "rank": 4, "types": ["line"]}, "drill": {"skill": "leadership", "rank": 2, "types": ["line", "spear", "skirm", "arch", "mage"]}, "inspiring": {"skill": "leadership", "rank": 4, "types": ["line", "spear", "skirm", "arch", "mage"]}, "iron_discipline": {"skill": "leadership", "rank": 4, "types": ["line", "spear", "skirm", "arch", "mage"]}, "beast_lore": {"skill": "lore", "rank": 2, "types": ["line", "spear", "skirm", "arch", "mage"]}, "rally": {"skill": "leadership", "rank": 2, "types": ["line", "spear", "skirm", "arch", "mage"]}, "long_guard": {"skill": "polearms", "rank": 2, "types": ["spear"]}, "set_for_charge": {"skill": "polearms", "rank": 4, "types": ["spear"]}, "bulwark": {"skill": "shields", "rank": 2, "types": ["line"]}, "warm_hearth": {"skill": "arcana", "rank": 2, "types": ["mage"]}, "kindle": {"skill": "arcana", "rank": 2, "types": ["mage"]}, "deep_well": {"skill": "arcana", "rank": 4, "types": ["line", "spear", "skirm", "arch", "mage"]}, "hook": {"skill": "polearms", "rank": 4, "types": ["spear"]}, "fire_arrows": {"skill": "bows", "rank": 4, "types": ["arch"]}, "skirmisher_s_eye": {"skill": "bows", "rank": 4, "types": ["arch"]}, "shield_bearer": {"skill": "shields", "rank": 2, "types": ["line"]}, "ember_sight": {"skill": "arcana", "rank": 4, "types": ["line", "spear", "skirm", "arch", "mage"]}, "ambusher": {"skill": "scouting", "rank": 4, "world": true, "types": ["line", "spear", "skirm", "arch", "mage"]}, "unseen": {"skill": "stealth", "rank": 4, "world": true, "types": ["line", "spear", "skirm", "arch", "mage"]}, "warded": {"skill": "lore", "rank": 4, "types": ["line", "spear", "skirm", "arch", "mage"]}};
// A perk whose pair is not built yet is not chosen: it works as soon as the rank allows it.
// `world`: its rank partner is a world perk in land (Tracker, Cutpurse), so the player picks one and it is never lone.
export const LONE_PERKS = Object.keys(BATTLE_PERKS).filter((id) => !BATTLE_PERKS[id].world && !Object.entries(BATTLE_PERKS).some(([other, p]) => other !== id && p.skill === BATTLE_PERKS[id].skill && p.rank === BATTLE_PERKS[id].rank));
// `lent`: a perk another figure's active lends until that figure's next turn (Hedge of points lends Long guard).
const hasPerk = (unit, id) => (!!unit.perks && unit.perks.includes(id)) || (!!unit.lent && unit.lent.includes(id));
const ALL_TYPES = ["line", "spear", "skirm", "arch", "mage"];
// The battle actives: a skill's active is learned by rank alone and has `uses` a battle (CHARACTER-SHEET section 3;
// land's `PERKS` names and words them, test/battle-skills.test.ts keeps the two lists equal). `types`: the figures that
// can use it; a weapon's active needs that weapon in hand, as its perks do. `aim`: "foe", "ally" (self included for
// Ward) or "self" (no target; Pull them back picks the one it lifts itself). `blow`: the active strikes, so its target's
// card shows the odds.
export const BATTLE_ACTIVES = {
  lunge: { skill: "blades", rank: 3, uses: 2, types: ["line", "skirm"], aim: "foe", blow: true },
  whirlwind: { skill: "blades", rank: 5, uses: 1, types: ["line", "skirm"], aim: "self" },
  pin: { skill: "polearms", rank: 3, uses: 2, types: ["spear"], aim: "foe", blow: true },
  hedge_of_points: { skill: "polearms", rank: 5, uses: 1, types: ["spear"], aim: "self" },
  aimed_shot: { skill: "bows", rank: 3, uses: 2, types: ["arch"], aim: "foe", blow: true },
  rain_of_arrows: { skill: "bows", rank: 5, uses: 1, types: ["arch"], aim: "foe", blow: true },
  shield_bash: { skill: "shields", rank: 3, uses: 2, types: ["line"], aim: "foe" },
  last_stand: { skill: "shields", rank: 5, uses: 1, types: ["line"], aim: "self" },
  ward: { skill: "arcana", rank: 3, uses: 2, types: ALL_TYPES, aim: "ally" },
  hold_the_line: { skill: "leadership", rank: 3, uses: 1, types: ALL_TYPES, aim: "self" },
  bind_wounds: { skill: "healing", rank: 3, uses: 2, types: ALL_TYPES, aim: "ally" },
  flame_wall: { skill: "arcana", rank: 5, uses: 1, types: ["mage"], aim: "foe" },
  orders: { skill: "leadership", rank: 5, uses: 1, types: ALL_TYPES, aim: "ally" },
  buy_them_off: { skill: "haggling", rank: 5, uses: 1, types: ALL_TYPES, aim: "foe" },
  slip_away: { skill: "stealth", rank: 3, uses: 1, types: ALL_TYPES, aim: "self" },
  pull_them_back: { skill: "healing", rank: 5, uses: 1, types: ALL_TYPES, aim: "self" },
  // Spells: each school's spells at its ranks 1 to 5, learned by rank alone, a mage's only (a figure
  // holding the staff or another school's focus). `spell` holds the creature fields (`CREATURE_ACTIVES`' words: `reach`,
  // `blow`, `kind`, `mul`, `splash`, `fire`, `morale`, `push`, `pin`, `venom`, `sunder`, `roar`) and runs on the same path;
  // an ally spell heals `heal` of one man's health and gives `cheer` morale. Arcana's rank 3 spell is Ward and its rank 5
  // one Flame wall. The spells of ranks 4 and 5 add fields of their own: `spread` what a hit leaves behind (morale, push,
  // pin, venom, sunder) reaches the foes the `splash` hits too; `blaze` the cells around the target burn as well, where
  // none of the caster's side stands; `burst` a blow at every foe within that many cells of the caster; `bolts` so many
  // foes in reach are struck, the target and those nearest to it; `drain` the share of the damage dealt that heals the
  // caster; `harden` armour tiers an ally gains for the battle, once each; `circle` an ally spell on every friend within
  // that many cells, the caster included, with `ward` a Ward on each. First guesses; measure with
  // `bun scripts/simulate-battle.ts`.
  fire_bolt: { skill: "fire", rank: 1, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "fire", mul: 1.2 } },
  fireball: { skill: "fire", rank: 2, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "fire", mul: 0.9, splash: 0.5, fire: true } },
  immolate: { skill: "fire", rank: 3, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "fire", mul: 1.5, morale: 6, fire: true } },
  frost_shard: { skill: "water", rank: 1, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "water", mul: 1.1 } },
  frost_bind: { skill: "water", rank: 2, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "water", mul: 0.7, pin: true } },
  healing_tide: { skill: "water", rank: 3, uses: 2, types: ["mage"], aim: "ally", spell: { heal: 0.35, cheer: 5 } },
  stone_shot: { skill: "earth", rank: 1, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "earth", mul: 1, push: true } },
  shatter: { skill: "earth", rank: 2, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "earth", mul: 0.8, sunder: true } },
  rockfall: { skill: "earth", rank: 3, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "earth", mul: 1, splash: 0.6, morale: 4 } },
  gust: { skill: "air", rank: 1, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "air", mul: 0.8, push: true, morale: 4 } },
  lightning: { skill: "air", rank: 2, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "air", mul: 1.3 } },
  chain_lightning: { skill: "air", rank: 3, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "air", mul: 1.1, splash: 0.6 } },
  evil_eye: { skill: "curses", rank: 1, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "curses", mul: 0.9, morale: 8 } },
  wither: { skill: "curses", rank: 2, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "curses", mul: 0.7, venom: true } },
  dread: { skill: "curses", rank: 3, uses: 1, types: ["mage"], aim: "self", spell: { roar: 3 } },
  arcane_bolt: { skill: "arcana", rank: 1, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "arcana", mul: 1.2 } },
  hearth_glow: { skill: "arcana", rank: 2, uses: 2, types: ["mage"], aim: "ally", spell: { heal: 0.2, cheer: 15 } },
  wildfire: { skill: "fire", rank: 4, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "fire", mul: 1.1, fire: true, blaze: true } },
  firestorm: { skill: "fire", rank: 5, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "fire", mul: 1.3, splash: 0.8, morale: 6, spread: true, fire: true } },
  ice_storm: { skill: "water", rank: 4, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "water", mul: 0.8, splash: 0.8, pin: true, spread: true } },
  wellspring: { skill: "water", rank: 5, uses: 1, types: ["mage"], aim: "self", spell: { circle: 3, heal: 0.35, cheer: 10 } },
  stone_skin: { skill: "earth", rank: 4, uses: 2, types: ["mage"], aim: "ally", spell: { harden: 4 } },
  earthquake: { skill: "earth", rank: 5, uses: 1, types: ["mage"], aim: "self", spell: { burst: 2, kind: "earth", mul: 0.8, morale: 4, pin: true } },
  thunderclap: { skill: "air", rank: 4, uses: 1, types: ["mage"], aim: "self", spell: { burst: 2, kind: "air", mul: 0.7, morale: 6, push: true } },
  tempest: { skill: "air", rank: 5, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "air", mul: 1.2, bolts: 3 } },
  life_drain: { skill: "curses", rank: 4, uses: 2, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "curses", mul: 1.2, drain: 0.5 } },
  pestilence: { skill: "curses", rank: 5, uses: 1, types: ["mage"], aim: "foe", blow: true, spell: { reach: 3, blow: true, kind: "curses", mul: 0.9, splash: 0.6, morale: 6, venom: true, spread: true } },
  circle_of_wards: { skill: "arcana", rank: 4, uses: 1, types: ["mage"], aim: "self", spell: { circle: 2, ward: true } },
};
// The creatures' own actives: what a beast does by its nature, not by a learned rank, so they are
// apart from BATTLE_ACTIVES (which mirrors land's learned skills) and no sheet can learn them. Land's `CREATURES` lists a
// creature's ids, from this table or from BATTLE_ACTIVES (an orc swings a Whirlwind as a man does), and the battle runs
// them through the same `act`/`useSkill` path as ours and weighs them in the same planner. One table of plain fields, so
// a new creature skill is a row: `uses` a battle; `aim` "foe" or "self"; `reach` the cells to the target (1 if not
// given); `leap` it may jump a free cell first, as Lunge does; `blow` it strikes, with `mul` on the damage and `kind` in
// place of the creature's own damage kind (its target's resistances and Will count); `morale` more morale off on a hit;
// `push` drives the target a cell back; `pin` holds it in place a turn (Web needs no blow); `venom` poisons it for
// RULES.creature.venom rounds; `sunder` takes a tier off its armour for the battle; `back` the figure steps away after the
// blow; `splash` the foes next to the target take that share of a blow too; `fire` sets the target's cell burning;
// `ring` a blow at every foe next to the figure; `roar` every foe within that many cells loses morale; `raise` stands a
// fallen figure of its own kind up beside it, once a battle for its whole side. `cost`: the share of health a creature
// pays for the active, so that a pack with its skills wins about as often as it did without them (the plain party's
// odds stay; the skills change how the fight goes, not how hard it is). First guesses; measure with
// `bun scripts/simulate-battle.ts 300 --foes`.
export const CREATURE_ACTIVES = {
  pounce: { uses: 1, aim: "foe", leap: true, blow: true, mul: 1.15, cost: 0.1 },
  maul: { uses: 1, aim: "foe", blow: true, mul: 1.25, morale: 6, cost: 0.06 },
  gore: { uses: 1, aim: "foe", leap: true, blow: true, mul: 1.1, kind: "pierce", push: true, cost: 0.07 },
  gnaw: { uses: 2, aim: "foe", blow: true, sunder: true },
  grave_touch: { uses: 1, aim: "foe", blow: true, kind: "curses", morale: 4, cost: 0.04 },
  raise: { uses: 1, aim: "self", raise: true, cost: 0.07 },
  roar: { uses: 1, aim: "self", roar: 3 },
  stab_and_run: { uses: 2, aim: "foe", blow: true, back: 2 },
  web: { uses: 2, aim: "foe", reach: 3, pin: true, cost: 0.09 },
  venom: { uses: 1, aim: "foe", blow: true, venom: true, cost: 0.05 },
  slam: { uses: 2, aim: "foe", blow: true, kind: "crush", push: true, cost: 0.04 },
  quake: { uses: 1, aim: "self", ring: true, kind: "earth", mul: 0.6, morale: 4 },
  wisp: { uses: 1, aim: "foe", reach: 3, blow: true, kind: "arcana", mul: 0.7, cost: 0.12 },
  hex: { uses: 1, aim: "foe", reach: 3, blow: true, kind: "curses", mul: 0.7, morale: 8, cost: 0.08 },
  fire_breath: { uses: 1, aim: "foe", reach: 2, blow: true, kind: "fire", mul: 0.8, splash: 0.5, fire: true },
};
// An active of either table, or null.
export const activeOf = (id) => (Object.prototype.hasOwnProperty.call(BATTLE_ACTIVES, id) ? BATTLE_ACTIVES[id] : Object.prototype.hasOwnProperty.call(CREATURE_ACTIVES, id) ? CREATURE_ACTIVES[id] : null);
// A creature's actives as a figure carries them: id -> uses, for the ids of either table (others dropped).
export function creatureActives(list) {
  const out = {};
  for (const id of Array.isArray(list) ? list.slice(0, 4) : []) {
    const a = typeof id === "string" ? activeOf(id) : null;
    if (a) out[id] = a.uses;
  }
  return out;
}
// The actives a sheet has learned for a figure of `type`, with their uses this battle. Deep well adds a use to every
// Arcana active.
function sheetActives(sheet, type, perks) {
  const out = {};
  for (const [id, a] of Object.entries(BATTLE_ACTIVES)) {
    if (!a.types.includes(type) || !(Number(sheet?.skills?.[a.skill]?.rank) >= a.rank)) continue;
    out[id] = a.uses + (a.skill === "arcana" && (perks || []).includes("deep_well") ? 1 : 0);
  }
  return out;
}
// A figure's titles: land reads them from deeds; a word outside the closed list is dropped. What each
// title does on the board, a copy of the land plugin's table (`TITLES`, the battle column; test/titles.test.ts keeps
// them equal): `hit` points of hit chance, `dmg` a damage factor, `hp` a health factor, `morale` and `init` added at
// the start, `agi` Agility points for the hit chance, `fear` morale its blows take more. First guesses; measure with
// `bun scripts/simulate-battle.ts`.
export const TITLE_EFFECTS = {
  blooded: {morale: 2},
  seasoned: {hit: 2},
  unbroken: {morale: 10},
  veteran: {morale: 5, init: -1},
  warhorse: {hit: 3, morale: 5, init: -1},
  old_wolf: {hit: 5, morale: 5, init: -2},
  scarred: {hp: 1.1},
  coward: {morale: -10},
  fast_legs: {morale: -5, init: 1},
  flawless: {morale: 5},
  by_a_hair: {morale: 5, hp: 0.95},
  survivor: {hp: 1.05},
  deathless: {hp: 1.1, morale: -5},
  night_hunter: {init: 1},
  owl: {hit: 2, init: 1},
  giant_feller: {hit: 3, dmg: 1.05},
  kingbreaker: {dmg: 1.05, fear: 2},
  bully: {fear: 2},
  on_a_roll: {morale: 5},
  unstoppable: {morale: 5, init: 1},
  born_loser: {morale: -5},
  iron_hide: {hp: 1.1, init: -1},
  raid_shield: {morale: 5},
  march_wall: {morale: 5, hp: 1.05},
  lairbreaker: {dmg: 1.05},
  nest_burner: {dmg: 1.05, fear: 2},
  bloody_hands: {dmg: 1.05, morale: -3},
  cold_blade: {hit: 3, init: 1},
  lucky_fool: {},
  mouse: {morale: -10},
  no_quarter: {fear: 3},
  monster_hunter: {morale: 3},
  beast_lord_bane: {morale: 5, fear: 2},
  delver: {init: 1},
  deep_walker: {morale: 3},
  dungeon_breaker: {hit: 2},
  tomb_robber: {},
  trap_foot: {hp: 1.05, init: -1},
  trap_magnet: {hp: 1.05, agi: -1},
  spring_sipper: {hp: 1.03},
  lair_finder: {init: 1},
  lair_bane: {fear: 2},
  pathfinder: {init: 1},
  wanderer: {},
  everywhere: {},
  wildwalker: {hp: 1.03},
  moss_bed: {hp: 1.05},
  inn_hound: {init: -1},
  iron_heels: {init: 1},
  hollow_belly: {morale: -2, hp: 1.02},
  wolfs_belly: {hp: 1.05, morale: -3},
  stew_lord: {morale: 2},
  supper_saint: {morale: 2},
  light_sleeper: {init: 2},
  watchman: {init: 1},
  fell_over: {hp: 1.03},
  bog_eater: {},
  road_friend: {},
  bush_sitter: {morale: -3},
  eel: {agi: 1, morale: -2},
  waved_through: {},
  thanked: {},
  band_bait: {morale: 3},
  beast_bait: {init: 1},
  robber_magnet: {fear: 1},
  chatterbox: {},
  gossip: {init: -1},
  tongue_waggler: {morale: -3},
  honey_mouth: {},
  sugar_lips: {},
  blunt_log: {},
  truth_teller: {},
  nosy: {},
  listener: {},
  boor: {fear: 1},
  thug: {fear: 3},
  dread_voice: {fear: 3},
  charmer: {},
  heart_thief: {init: -1},
  silver_tongue: {},
  golden_tongue: {},
  brick_wall: {},
  walking_insult: {fear: 1},
  sour_face: {},
  peacemaker: {morale: -2},
  two_faced: {},
  word_keeper: {},
  oathkeeper: {},
  promise_breaker: {},
  faithless: {},
  market_magpie: {},
  spendthrift: {},
  packrat: {},
  haggler: {},
  easy_purse: {},
  tollpayer: {morale: -3},
  debtor: {},
  pays_on_time: {},
  potion_sot: {hp: 1.05},
  dandy: {init: -1},
  litterbug: {},
  robbed_blind: {},
  fat_purse: {},
  beggar_lord: {},
  loot_hound: {},
  guild_hand: {},
  guildsworn: {morale: 3},
  guild_legend: {morale: 3},
  cheated: {},
  errand_runner: {},
  fixer: {},
  oathbreaker: {},
  quitter: {},
  always_late: {},
  job_loser: {},
  good_neighbour: {},
  folk_hero: {morale: 3},
  fair_weather: {},
  questor: {morale: 2},
  tale_maker: {morale: 3},
  climber: {},
  high_rank: {morale: 3},
  quick_study: {init: 1},
  jack_of_all: {hit: 1},
  grown_up: {morale: 2},
  thrice_named: {},
  gatherer: {},
  captain: {morale: 3},
  good_boss: {morale: 3},
  skinflint: {morale: -3},
  heartbreaker: {morale: -2},
  lonely_wolf: {morale: 3},
  generous: {morale: 2},
  loyal_hand: {morale: 5},
  shadow: {hit: 2, init: 1},
  pillow_general: {morale: -3},
  sleepyhead: {init: -1},
  walking_pantry: {hp: 1.03, init: -1},
  goose_herder: {},
  professional_victim: {},
  owes_everyone: {},
  mushroom_king: {hp: 1.02},
  lost_in_three_pines: {},
  nobody: {},
  kettle: {},
  swamp_duck: {},
  chicken: {morale: -5},
  lucky_shirt: {hp: 1.02},
  pot_licker: {},
  shop_ghost: {},
  babbler: {},
  honest_thief: {},
  mama_bear: {},
  unkillable_cockroach: {hp: 1.05},
  lord_of_nothing: {},
  rat_whisperer: {},
  spider_bitten: {morale: -2, hp: 1.03},
  goblin_pal: {},
  sorry_sir: {},
  walking_disaster: {hp: 1.03},
  bread_and_onion: {},
  cruel: {fear: 4},
  swift: {init: 3, agi: 1},
  grizzled: {hit: 5},
  savage: {dmg: 1.1, morale: -10},
  bloodthirsty: {dmg: 1.1, morale: 5, hp: 0.95},
  cunning: {hit: 5, init: 1, hp: 0.9},
  huge: {hp: 1.2, init: -2},
  mangy: {hp: 0.9, fear: 2},
  one_eyed: {hit: -5, dmg: 1.15},
  hungry_foe: {dmg: 1.05, morale: -5},
  drunk: {hit: -5, morale: 10},
  old: {hit: 5, hp: 1.1, init: -2},
  maneater: {dmg: 1.15, morale: -5},
  named: {hp: 1.2, dmg: 1.1, morale: 10, fear: 2},
};
const KIND_TITLE = /^(slayer|dread):([a-z]{2,12})$/;
const isTitle = (x) => typeof x === "string" && (KIND_TITLE.test(x) || Object.prototype.hasOwnProperty.call(TITLE_EFFECTS, x));
const cleanTitles = (list) => (Array.isArray(list) ? [...new Set(list.filter(isTitle))].slice(0, RULES.title.max) : []);
// The sum (or, for factors, the product) of one number over a figure's titles, held to `RULES.title.cap`; a kind's
// title (slayer, dread) only against its kind (`fam`: a pack's family, or "men").
function titleNum(u, k, against) {
  const factor = k === "dmg" || k === "hp";
  let out = factor ? 1 : 0;
  for (const id of u.titles || []) {
    const m = KIND_TITLE.exec(String(id));
    if (m && (!against || against.fam !== m[2])) continue;
    const v = (m ? RULES.title.kind[m[1]] : TITLE_EFFECTS[id] || {})[k];
    if (v === undefined) continue;
    out = factor ? out * v : out + v;
  }
  const c = RULES.title.cap[k];
  return c ? clamp(factor ? round(out * 100) / 100 : out, c[0], c[1]) : out;
}
function sheetPerks(sheet, type, commander) {
  const pairs = new Set();
  return [...(Array.isArray(sheet?.perks) ? sheet.perks : []), ...LONE_PERKS].filter((id) => {
    const p = typeof id === "string" && Object.prototype.hasOwnProperty.call(BATTLE_PERKS, id) ? BATTLE_PERKS[id] : null;
    if (!p || !p.types.includes(type) || (p.skill === "leadership" && !commander) || !(Number(sheet?.skills?.[p.skill]?.rank) >= p.rank)) return false;
    const pair = `${p.skill}:${p.rank}`;
    if (pairs.has(pair)) return false;
    pairs.add(pair);
    return true;
  });
}

// The kinds of damage: the cut, the thrust and the blow of weapons, and the six schools of magic.
// A blow deals the kind of what is held (`SKILL_DAMAGE`), or with nothing held its type's (`TYPE_DAMAGE`: a mage without a
// school's focus deals plain arcana). A foe's resistances and weak spots (`res`) are levels on these kinds.
export const DAMAGE_KINDS = ["cut", "pierce", "crush", "fire", "water", "earth", "air", "arcana", "curses"];
export const MAGIC_KINDS = ["fire", "water", "earth", "air", "arcana", "curses"];
export const SKILL_DAMAGE = { blades: "cut", axes: "cut", twohanded: "cut", maces: "crush", brawl: "crush", polearms: "pierce", bows: "pierce", crossbows: "pierce", knives: "pierce", thrown: "pierce", fire: "fire", water: "water", earth: "earth", air: "air", arcana: "arcana", curses: "curses" };
export const TYPE_DAMAGE = { line: "cut", spear: "pierce", arch: "pierce", skirm: "pierce", mage: "arcana" };

// The figure type the weapon in hand makes, by the weapon's skill (land's `gearOf` names it). With no weapon: "line".
export const GEAR_TYPES = { blades: "line", axes: "line", maces: "line", twohanded: "line", brawl: "line", polearms: "spear", bows: "arch", crossbows: "arch", knives: "skirm", thrown: "skirm", fire: "mage", water: "mage", earth: "mage", air: "mage", arcana: "mage", curses: "mage" };

// Every number of a battle sits here. Measure with `bun scripts/simulate-battle.ts` after a change.
export const RULES = {
  cols: 9,
  rows: 7,
  zone: 3, // the columns of the deployment zone, from the own edge
  autoDrink: 0.4, // below this share of health a companion the game steers drinks from their belt
  roundCap: 30,
  types: {
    line: { move: 3, range: 1, atk: 5, hp: 22, init: 10, ability: "wall" },
    spear: { move: 3, range: 2, atk: 4.6, hp: 20, init: 11, ability: "brace" },
    arch: { move: 3, range: 4, atk: 4, hp: 15, init: 13, ability: "volley" },
    mage: { move: 3, range: 3, atk: 3.5, hp: 14, init: 12, ability: "support" },
    skirm: { move: 5, range: 1, atk: 4.2, hp: 16, init: 15, ability: "flank" },
  },
  uses: { wall: 2, brace: 2, volley: 1, support: 2, flank: 2 },
  perk: { rally: 0.3, rallyMorale: 1, riposte: 0.2, reactionDamage: 0.5, duellist: 1.15, butcher: 4, phalanx: 0.9, steadyAim: 15, quickDraw: 3, unbreakable: 5, drill: 2, beastLore: 1.15, chargeFlank: 0.5, warmHearth: 2, kindle: 5, twinBlades: 15 },
  // armour: the points of everything worn reach a tier at `tiers`, and a tier cuts `cut` of every hit
  armour: { tiers: [1, 2, 4, 5, 7, 8], cut: [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3] },
  // Resistances and weak spots: a level on a damage kind multiplies the blows of that kind, -1 a weak spot,
  // 1 resists, 2 resists much. Will (any figure's, over the start value 3) turns `wil` of a spell's damage per point,
  // within `wilMax` either way (Will is magic resistance). First guesses.
  resist: { mul: { "-1": 1.3, "1": 0.7, "2": 0.45 }, wil: 0.03, wilMax: 0.21 },
  // Titles (the design notes; the table is `TITLE_EFFECTS`): `kind` a kind title's effects (a copy of
  // the land plugin's `RULES.titles.kind`), `cap` the least and most all of a figure's titles may make one number,
  // `max` the titles a figure carries in. `foe`: a foe's leader (a band's captain, a pack's big one) wears a title with
  // `chance` from `from` strength, drawn from its kind's list by the battle's seed; a named monster (land names it)
  // always wears "named" and one more from `named`.
  title: {
    max: 40,
    kind: { slayer: { hit: 5, dmg: 1.1 }, dread: { hit: 5, dmg: 1.15, fear: 2 } },
    cap: { hit: [-15, 15], dmg: [0.8, 1.3], hp: [0.8, 1.3], morale: [-25, 25], init: [-5, 5], agi: [-2, 2], fear: [0, 8] },
    foe: {
      chance: 0.3, from: 6,
      band: ["scarred", "cruel", "swift", "grizzled", "bloodthirsty", "cunning", "one_eyed", "drunk", "old"],
      beasts: ["scarred", "swift", "grizzled", "savage", "bloodthirsty", "huge", "mangy", "one_eyed", "hungry_foe", "old"],
      named: ["old", "maneater", "huge", "savage", "bloodthirsty", "one_eyed"],
    },
  },
  countPow: 0.7, // damage of a squad grows as count^countPow, its health linearly
  hit: { base: 70, flank: 10, flankMax: 2, height: 10, cover: 20, guard: 15, close: 25, min: 15, max: 95, onMove: 5, night: 15 },
  spearVsFast: 1.3, // a spear's damage against a skirmisher
  known: 1.1, // the party's damage to a creature whose field book entry is full (land sends `party.known`)
  volleyShare: 0.6, // a volley's damage to the target and to each foe next to it
  // breaking contact: a melee foe a figure walks away from strikes it once at this share of a blow; `free` the
  // types that slip out of contact without it
  parting: { mul: 0.5, free: ["skirm"] },
  // the battle actives (`BATTLE_ACTIVES`): first guesses from the catalogue's words; measure in play
  // `pull`: the share of one man's health Pull them back stands a fallen ally up with, and at least `pullMorale` morale
  skill: { whirlwind: 0.7, rain: 0.5, bashMorale: 6, holdMorale: 10, bind: 6, ward: 0.5, buyCoins: 2, buyMin: 10, pull: 0.34, pullMorale: 40 },
  // the creatures' actives (`CREATURE_ACTIVES`): `venom` a poisoned figure loses `dmg` at the start of each of its next
  // `rounds` turns; `roar` the morale a roar takes, less `roarWil` for each point of the hearer's Will; `raise` the share
  // of one figure's health a raised one stands with, and its morale. First guesses.
  creature: { venom: { dmg: 3, rounds: 3 }, roar: 14, roarWil: 2, raise: 0.25, raiseMorale: 40 },
  // burning cells (Flame wall, Fire arrows): a figure that starts its turn on one takes `dmg` and loses `morale`; a cell
  // burns `rounds` rounds and costs `cost` more to walk through. Night: shots at two cells or more lose `hit.night`,
  // unless one of the shooter's side has Ember sight and the target is within `emberRange` (first guesses).
  fire: { dmg: 4, morale: 4, rounds: 2, cost: 2, arrow: 0.35 },
  emberRange: 3,
  // the 138 passives (first guesses): Warded cuts a mage's or a fire's damage, Unseen adds to the first blow from an ambush
  warded: 0.7,
  unseen: 1.5,
  support: { range: 3, heal: 0.25, morale: 20 },
  flankStrike: 20, // extra hit chance of the skirmisher's flank strike; it also ignores guard
  // a one-handed weapon in the off hand beside a one-handed melee weapon: after the blow of the main hand it
  // strikes the same foe for `factor` of what that weapon would deal, at `hit` less to hit; each Agility point over the
  // start value takes `agiStep` off that, down to none. Measured with a lone hero and one companion against a band of
  // strength 6: sword and knife won 28% at Agility 3 and 59% at 6, sword and shield 18% and 27%; 0.5, 15
  // and 3 won 36% and 70%.
  offhand: { factor: 0.3, hit: 25, agiStep: 4 },
  // a figure with a bow, crossbow or focus and no weapon set for close work hits an adjacent foe with the fists or the
  // wood of its weapon: `mul` of its attack, crushing, a melee blow without the point-blank penalty. First
  // guesses.
  closeBlow: { mul: 0.5 },
  morale: { start: 70, cmdStart: 85, perShare: 60, flank: 8, cmdSteady: 0.7, fallNear: 12, fallCmd: 20, surrounded: 10, holy: 8, aura: 5, guard: 5,
    // the hero and every figure of the line hold the field while their health is above this share: morale at zero
    // breaks them only below it (a tank holds the line to the end, he does not run at half health)
    hold: 0.25 },
  terrain: { forestCost: 2, mudCost: 1 },
  // the party: a commander is stronger than one man, and grows with the party's fight modifier (land's `partyMod`)
  // `hpMapBase` is land's `RULES.hpMax` (a copy): each point of the hero's map health above it (`party.hpMax`)
  // adds `hpMapAdd` to the base health before the commander and modifier multipliers, so growth on the map is growth in a fight
  cmd: { hp: 1.6, atk: 1.5, modStep: 0.08, modMin: 0.7, modMax: 2.6, hpMapBase: 6, hpMapAdd: 1.5 },
  // foes: the health and attack of a whole band or pack at strength 6, shared out among its figures, so that the
  // band's strength (which the one-roll fight and its odds use) stays the main measure and its size matters little
  foe: { hp: 80, atk: 18, strStep: 0.05, sizeBase: 8, sizePow: 0.04, leader: 0.3, men: { hp: 17.4, atk: 4.3 },
    // what a band's men wear and are: an armour tier from the band's strength (`armourAt`: the least strength
    // of each tier), a type's step on it and the leader's, and Agility and Will points over 3 by type
    armourAt: [5, 9, 12], armourType: { line: 1, spear: 0, arch: -1, skirm: -1, mage: -1 }, armourLeader: 0,
    agi: { line: 0, spear: 0, arch: 1, skirm: 1, mage: 0 }, wil: { line: 0, spear: 1, arch: 0, skirm: 0, mage: 1 }, leaderWil: 1,
    // a band's squads use the actives of their trade from a strength: [active, least strength] by type, and
    // the leader's; their uses are the active's own
    skills: { line: ["shield_bash", 6], spear: ["pin", 6], arch: ["aimed_shot", 7], skirm: ["lunge", 7], mage: null, leader: ["hold_the_line", 6] } },
  beast: { hp: 86, atk: 19.5, strStep: 0.1, bear: 0.4 },
  smallFoe: { band: { hp: 18.5, atk: 4.5 }, beasts: { hp: 16, atk: 4 }, strStep: 0.05 },
  // A roaming party's level, 1 to 10 (3% and 1%, the first 10% and 5% were too
  // steep): each level over the first adds `hp` of health and `rest` of attack and morale, health and morale rounded up so
  // a small figure never rounds a level away. Each foe figure also rolls its own numbers around its type's: two six-sided dice,
  // so most stand near the middle, health within `vary.hp` either way and attack within `vary.rest`. First guesses.
  level: { hp: 0.03, rest: 0.01, max: 10, vary: { hp: 0.2, rest: 0.1 } },
  // a figure from a character sheet (the design notes section 1): every number moves from the start value 3,
  // so a sheet of threes is the figure of before. Health per Endurance point, initiative per Agility point, the strike
  // per point of its attribute (Might for melee, Agility for the archer, Will for the mage), morale per Will point,
  // a commander's aura per two Presence points, and the hit chance per Agility point: the attacker's
  // Agility above the target's adds `agiHit` points to the chance, the target's above the attacker's takes as many.
  sheet: { start: 3, hpEnd: 2, initAgi: 1, atkStep: 0.05, moraleWil: 3, auraPre: 2, agiHit: 2 },
};

const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, num(n)));
const round = (n) => Math.round(n);

// ---------- seeded randomness ----------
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
function roll(b, tag) {
  const r = rng(b.seed, tag, b.rngN);
  b.rngN += 1;
  return r();
}

// ---------- the board ----------
export const key = (c, r) => `${c},${r}`;
export const unkey = (k) => k.split(",").map(Number);
const DIRS_ODD = [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const DIRS_EVEN = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]];
export const neighbours = (c, r) => (c & 1 ? DIRS_ODD : DIRS_EVEN).map(([dc, dr]) => [c + dc, r + dr]);
export const inBoard = (c, r) => c >= 0 && r >= 0 && c < RULES.cols && r < RULES.rows;
const cube = (c, r) => {
  const z = r - (c - (c & 1)) / 2;
  return [c, -c - z, z];
};
export function dist(a, b) {
  const p = cube(a.c, a.r);
  const q = cube(b.c, b.r);
  return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]));
}

export const unitById = (b, id) => b.units.find((u) => u.id === id);
export const unitAt = (b, c, r) => b.units.find((u) => !u.gone && u.c === c && u.r === r);
export const standing = (b, side) => b.units.filter((u) => !u.gone && (!side || u.side === side));
export const activeUnit = (b) => (b.phase !== "fight" ? null : b.bonus ? unitById(b, b.bonus) : unitById(b, b.order[b.turn]));
// A burning cell (Flame wall, Fire arrows): `b.fire` maps a cell to the round its fire goes out.
export const fireAt = (b, c, r) => !!b.fire && (b.fire[key(c, r)] || 0) >= b.round;
function setFire(b, c, r, events) {
  if (c < 0 || r < 0 || c >= RULES.cols || r >= RULES.rows || b.blockers[key(c, r)]) return;
  b.fire = b.fire || {};
  b.fire[key(c, r)] = b.round + RULES.fire.rounds;
  events.push({ k: "fire", c, r });
}
export const terrainOf = (b, c, r) => b.terrain[r][c];
export const mudAt = (b, c, r) => b.mud.includes(key(c, r));
export const holyAt = (b, c, r) => b.holy.includes(key(c, r));
export const hpShare = (u) => clamp(u.pool / (u.per * u.max), 0, 1);
// Whether a figure with no morale left runs. The hero and the line (the wall) stand while they are healthy enough.
const breaks = (u) => u.morale <= 0 && !((u.hero || u.type === "line") && hpShare(u) > RULES.morale.hold);

function stepCost(b, c, r) {
  return (terrainOf(b, c, r) === "f" ? RULES.terrain.forestCost : 1) + (mudAt(b, c, r) ? RULES.terrain.mudCost : 0) + (fireAt(b, c, r) ? RULES.fire.cost : 0);
}

// How far a figure walks in one turn: a creature's own pace (`mv`, from BEAST_MOVE) or its type's.
export const moveOf = (u) => u.mv || RULES.types[u.type].move;

// Every cell a figure can end its move on, with the cost. It passes through its own side, never through foes.
export function reachCells(b, u, prev) {
  if (u.pinned) return {}; // Pin: no step this turn
  const cost = { [key(u.c, u.r)]: 0 };
  const open = [[u.c, u.r]];
  const max = moveOf(u);
  while (open.length) {
    open.sort((x, y) => cost[key(x[0], x[1])] - cost[key(y[0], y[1])]);
    const [c, r] = open.shift();
    for (const [nc, nr] of neighbours(c, r)) {
      const k = key(nc, nr);
      if (!inBoard(nc, nr) || b.blockers[k]) continue;
      const o = unitAt(b, nc, nr);
      if (o && o.side !== u.side) continue;
      const t = cost[key(c, r)] + stepCost(b, nc, nr);
      if (t > max || (cost[k] !== undefined && cost[k] <= t)) continue;
      cost[k] = t;
      if (prev) prev[k] = [c, r];
      open.push([nc, nr]);
    }
  }
  for (const k of Object.keys(cost)) {
    const [c, r] = unkey(k);
    if (unitAt(b, c, r)) delete cost[k];
  }
  return cost;
}
export function rangeCells(u) {
  const out = [];
  for (let c = 0; c < RULES.cols; c++) {
    for (let r = 0; r < RULES.rows; r++) {
      const d = dist(u, { c, r });
      if (d >= 1 && d <= RULES.types[u.type].range) out.push(key(c, r));
    }
  }
  return out;
}

// ---------- the blow ----------
// What Will leaves of a spell's damage (RULES.resist): less for a strong will, more for a weak one.
export const spellWill = (t) => 1 - clamp((t.wil || 0) * RULES.resist.wil, -RULES.resist.wilMax, RULES.resist.wilMax);
const attack = (u) => RULES.types[u.type].atk * u.pw * Math.pow(Math.max(1, u.count), RULES.countPow);
// Whether the figure walked this turn: a switch of weapon sets takes the move but is no walk, so a shot after it
// is not a shot on the move.
const walked = (u) => !!u.moved && !u.swapped;
// Whether a figure strikes an adjacent foe with a close blow: it holds a ranged weapon or a focus and carries
// no weapon set for close work (with one, it switches).
export const closeBlow = (u) => !!u && RULES.types[u.type].range >= 3 && !(u.kits || []).some((k) => RULES.types[k.type].range < 3);
// The weapon skill a blow of `mode` trains (to 436): the fists for a close blow, the off-hand weapon's, else the
// one in hand.
const blowSkill = (a, mode) => (mode === "close" ? "brawl" : mode === "off" ? (a.off && a.off.skill) || null : a.held || null);

// What a blow by `a` (from `from`) at `t` would do. `mode`: "strike", "flank" (the skirmisher's), "volley", "off" (the
// off-hand weapon's second strike) or "close" (a ranged figure's close blow).
export function preview(b, a, t, from, mode) {
  const at = from || a;
  const H = RULES.hit;
  const d = dist(at, t);
  const ranged = RULES.types[a.type].range >= 3 && mode !== "close";
  const friends = neighbours(t.c, t.r)
    .map(([c, r]) => unitAt(b, c, r))
    .filter((x) => x && x.side === a.side && x.id !== a.id);
  const mods = [];
  const flankN = Math.min(H.flankMax, friends.length);
  const charge = t.setCharge ? RULES.perk.chargeFlank : 1;
  if (flankN) mods.push({ k: "flank", v: round(flankN * H.flank * charge) });
  // a preview from another cell (the AI weighing a move) is a shot after walking
  if (hasPerk(a, "steady_aim") && d >= 3 && !walked(a) && at.c === a.c && at.r === a.r) mods.push({ k: "steady_aim", v: RULES.perk.steadyAim });
  if (terrainOf(b, at.c, at.r) === "h" && terrainOf(b, t.c, t.r) !== "h") mods.push({ k: "height", v: H.height });
  if (ranged && d > 1 && terrainOf(b, t.c, t.r) === "f" && mode !== "aimed" && mode !== "rain") mods.push({ k: "cover", v: -H.cover });
  if (ranged && d === 1) mods.push({ k: "close", v: -H.close });
  // an archer who walked this turn shoots worse, unless they have Skirmisher's eye
  if (a.type === "arch" && mode !== "close" && (walked(a) || at.c !== a.c || at.r !== a.r) && !hasPerk(a, "skirmisher_s_eye")) mods.push({ k: "on_move", v: -H.onMove });
  if (b.night && ranged && d >= 2 && !(d <= RULES.emberRange && standing(b, a.side).some((x) => hasPerk(x, "ember_sight")))) mods.push({ k: "night", v: -H.night });
  if (t.guard && mode !== "flank") mods.push({ k: "guard", v: -H.guard });
  if (mode === "flank") mods.push({ k: "sneak", v: RULES.flankStrike });
  if (mode === "off") {
    const O = RULES.offhand;
    // Twin blades (a knives perk) takes `perk.twinBlades` off the penalty
    const v = Math.max(0, O.hit - (hasPerk(a, "twin_blades") ? RULES.perk.twinBlades : 0) - O.agiStep * Math.max(0, a.agi || 0));
    if (v) mods.push({ k: "offhand", v: -v });
  }
  // Agility: the one quicker of the two has the better of it, for the hero, a companion and a foe alike
  const quick = round(((a.agi || 0) - (t.agi || 0)) * RULES.sheet.agiHit);
  if (quick) mods.push({ k: "agility", v: quick });
  const named = titleNum(a, "hit", t);
  if (named) mods.push({ k: "title", v: named });
  const hit = clamp(H.base + mods.reduce((s, m) => s + (m.damage ? 0 : m.v), 0), H.min, H.max);
  let dmg = attack(a);
  if (mode === "off") dmg *= (a.off ? a.off.mul : 1) * RULES.offhand.factor;
  if (mode === "close") dmg *= RULES.closeBlow.mul;
  const lone = !neighbours(t.c, t.r).some(([c, r]) => { const x = unitAt(b, c, r); return x && x.side === t.side; });
  if (hasPerk(a, "duellist") && lone) { dmg *= RULES.perk.duellist; mods.push({ k: "duellist", v: 15, damage: true }); }
  if (hasPerk(a, "beast_lore") && ANIMAL_BEASTS.includes(t.beast)) { dmg *= RULES.perk.beastLore; mods.push({ k: "beast_lore", v: 15, damage: true }); }
  const named2 = titleNum(a, "dmg", t);
  if (named2 !== 1) { dmg *= named2; mods.push({ k: "title_dmg", v: round((named2 - 1) * 100), damage: true }); }
  if (a.side === "us" && t.beast && (b.known || []).includes(t.beast)) { dmg *= RULES.known; mods.push({ k: "bestiary", v: round((RULES.known - 1) * 100), damage: true }); }
  if (hasPerk(t, "phalanx") && neighbours(t.c, t.r).some(([c, r]) => { const x = unitAt(b, c, r); return x && x.side === t.side && x.type === "spear"; })) { dmg *= RULES.perk.phalanx; mods.push({ k: "phalanx", v: -10, damage: true }); }
  if (a.type === "spear" && t.type === "skirm") dmg *= RULES.spearVsFast;
  // the kind of the blow against the target's resistances and weak spots, and a spell against its Will
  const kind = mode === "close" ? "crush" : mode === "off" && a.off ? a.off.dmg : a.dmg || TYPE_DAMAGE[a.type];
  const level = (t.res && t.res[kind]) || 0;
  if (level) { const mul = RULES.resist.mul[level]; dmg *= mul; mods.push({ k: level < 0 ? "weak" : "resist", v: round((mul - 1) * 100), damage: true }); }
  const will = MAGIC_KINDS.includes(kind) ? spellWill(t) : 1;
  if (will !== 1) { dmg *= will; mods.push({ k: "will", v: round((will - 1) * 100), damage: true }); }
  if (a.type === "mage" && mode !== "close" && hasPerk(t, "warded")) { dmg *= RULES.warded; mods.push({ k: "warded", v: -round((1 - RULES.warded) * 100), damage: true }); }
  if (b.ambush === a.side && b.round === 1 && !a.struck && hasPerk(a, "unseen")) { dmg *= RULES.unseen; mods.push({ k: "unseen", v: round((RULES.unseen - 1) * 100), damage: true }); }
  // an aimed shot finds the gap of the first armour tier; a shield-bearer stands a tier higher against arrows
  const worn = Math.min(RULES.armour.cut.length - 1, (t.armour || 0) + (ranged && d > 1 && hasPerk(t, "shield_bearer") ? 1 : 0));
  const tier = mode === "aimed" ? Math.max(0, worn - 1) : worn;
  const cut = tier ? RULES.armour.cut[tier] : 0;
  if (cut) mods.push({ k: "armour", v: -round(cut * 100), damage: true });
  if (mode === "volley") dmg *= RULES.volleyShare;
  if (mode === "rain") dmg *= RULES.skill.rain;
  const rawLo = Math.max(1, round(dmg * 0.8));
  const rawHi = Math.max(rawLo + 1, round(dmg * 1.2));
  const factor = 1 - cut;
  const lo = Math.max(1, Math.floor(rawLo * factor));
  const hi = Math.ceil(rawHi * factor);
  // At this armour cap, only an original roll of one can hit the one-point minimum.
  // the mean of the real roll: it follows the attack to the decimal, so +5% moves it though the whole-number
  // range may not; kept inside the range shown, where the one-point minimum lifts it
  const avg = Math.min(hi, Math.max(lo, Math.max(1, dmg) * factor));
  const share = Math.min(1, avg / (t.per * t.max));
  const losses = t.max > 1 ? Math.max(0, t.count - Math.max(0, Math.ceil((t.pool - avg) / t.per))) : 0;
  const flankLoss = (mode === "off" ? 0 : flankN) * RULES.morale.flank * charge * (standing(b, t.side).some((u) => u.cmd && hasPerk(u, "iron_discipline")) ? 0.5 : 1);
  const morale = round((share * RULES.morale.perShare + flankLoss) * (t.cmd ? RULES.morale.cmdSteady : 1)) + (hasPerk(a, "butcher") ? RULES.perk.butcher : 0) + titleNum(a, "fear");
  return { hit, lo, hi, rawLo, rawHi, dmg, avg, factor, expected: (hit / 100) * Math.min(avg, t.pool), share, losses, morale, mods, friends: friends.slice(0, H.flankMax).map((x) => x.id), kills: lo >= t.pool };
}

// ---------- leaving the field ----------
function leave(b, u, how, events) {
  if (u.gone) return;
  u.gone = how;
  u.morale = Math.max(0, u.morale);
  events.push({ k: how, id: u.id, c: u.c, r: u.r, side: u.side });
  // a named figure that falls is hurt (land rolls the injury, CHARACTER-SHEET section 4); Cover the fallen: a shield
  // beside them makes it a step lighter
  if (how === "fell" && u.who) {
    u.fell = true;
    const cover = standing(b, u.side).find((x) => x.id !== u.id && dist(x, u) === 1 && hasPerk(x, "cover_the_fallen"));
    u.covered = !!cover;
    if (cover) events.push({ k: "covered", id: u.id, by: cover.id, c: u.c, r: u.r });
  }
  const shaken = [];
  for (const x of standing(b, u.side)) {
    const loss = u.cmd ? RULES.morale.fallCmd : dist(x, u) <= 2 ? RULES.morale.fallNear : 0;
    if (!loss) continue;
    x.morale = Math.max(0, x.morale - loss);
    if (breaks(x)) shaken.push(x);
  }
  for (const x of shaken) leave(b, x, "rout", events);
}
function damage(b, t, amount, flank, events, attacker) {
  if (t.wardBy) amount = Math.max(1, Math.ceil(amount * RULES.skill.ward));
  if (t.lastStand) amount = Math.min(amount, Math.max(0, t.pool - 1));
  const before = t.count;
  const share = Math.min(1, amount / (t.per * t.max));
  t.pool = Math.max(0, t.pool - amount);
  t.count = t.pool > 0 ? Math.max(1, Math.min(t.max, Math.ceil(t.pool / t.per - 1e-9))) : 0;
  const flankLoss = flank * RULES.morale.flank * (t.setCharge ? RULES.perk.chargeFlank : 1) * (standing(b, t.side).some((u) => u.cmd && hasPerk(u, "iron_discipline")) ? 0.5 : 1);
  const loss = round((share * RULES.morale.perShare + flankLoss) * (t.cmd ? RULES.morale.cmdSteady : 1)) + (attacker && hasPerk(attacker, "butcher") ? RULES.perk.butcher : 0) + (attacker ? titleNum(attacker, "fear") : 0);
  t.morale = Math.max(0, t.morale - loss);
  events.push({ k: "hit", id: t.id, c: t.c, r: t.r, dmg: amount, losses: t.max > 1 ? before - t.count : 0, morale: loss });
  if (t.pool <= 0) leave(b, t, "fell", events);
  else if (breaks(t)) leave(b, t, "rout", events);
}
function blow(b, a, t, mode, events, scale = 1, reactions = true, crowd = true) {
  const p = preview(b, a, t, null, mode);
  // a weapon other than the one held at the start trains too (land's `usedSkills`)
  const skill = blowSkill(a, mode);
  if (skill && a.who && skill !== a.first && !(a.used || (a.used = [])).includes(skill)) a.used.push(skill);
  if (roll(b, "hit") * 100 >= p.hit) {
    events.push({ k: "miss", id: t.id, c: t.c, r: t.r, by: a.id });
    return false;
  }
  // The damage is drawn as a real number between 80% and 120% of the attack (rounding the ends first made a
  // few percent of attack vanish, so a point of Might did nothing) and rounded without bias by the low digits of the
  // same roll, so no other RNG draw is made. It stays inside the whole-number range the preview shows.
  const u = roll(b, "dmg");
  const real = p.dmg * (0.8 + 0.4 * u) * p.factor;
  const drawn = Math.floor(real + ((u * 4096) % 1));
  const amount = Math.max(1, round(Math.max(1, Math.min(p.hi, Math.max(p.lo, drawn))) * scale));
  // the off hand's second strike shakes no one again for the friends around the foe: the first blow did; nor
  // do the parting strikes of a crowd (`crowd`), or leaving three foes would break anyone
  damage(b, t, amount, mode === "off" || !crowd ? 0 : p.friends.length, events, a);
  a.struck = true;
  // Hook: a spear's blow from two cells drags the foe to the cell next to it
  if (reactions && !t.gone && hasPerk(a, "hook") && dist(a, t) === 2) {
    const to = lungeCell(b, t, a);
    if (to) { events.push({ k: "move", id: t.id, from: [t.c, t.r], to, pushed: true }); t.c = to[0]; t.r = to[1]; }
  }
  // Fire arrows: a hit on a foe in the trees may set its cell burning
  if (reactions && !t.gone && hasPerk(a, "fire_arrows") && RULES.types[a.type].range >= 3 && mode !== "close" && terrainOf(b, t.c, t.r) === "f" && roll(b, "fire") < RULES.fire.arrow) setFire(b, t.c, t.r, events);
  if (reactions && t.gone === "fell" && hasPerk(a, "cleave")) {
    const other = neighbours(t.c, t.r).map(([c, r]) => unitAt(b, c, r)).find((u) => u && u.side !== a.side && dist(a, u) <= RULES.types[a.type].range);
    if (other) { events.push({ k: "counter", id: a.id, target: other.id, perk: "cleave" }); blow(b, a, other, "strike", events, RULES.perk.reactionDamage, false); }
  }
  if (reactions && !t.gone && !a.gone && hasPerk(t, "riposte") && (RULES.types[a.type].range < 3 || mode === "close") && dist(a, t) === 1 && roll(b, "riposte") < RULES.perk.riposte) {
    events.push({ k: "counter", id: t.id, target: a.id, perk: "riposte" });
    blow(b, t, a, "strike", events, RULES.perk.reactionDamage, false);
  }
  return true;
}

// ---------- turns ----------
function startTurn(b, u, events) {
  const M = RULES.morale;
  // what this figure's actives gave until its next turn ends now
  for (const x of b.units) {
    if (x.wardBy === u.id) delete x.wardBy;
    if (x.lentBy === u.id) { delete x.lent; delete x.lentBy; }
  }
  delete u.lastStand;
  if (hasPerk(u, "rally")) for (const ally of b.units.filter((x) => x.side === u.side && x.gone === "rout" && dist(x, u) <= 3)) {
    if (!unitAt(b, ally.c, ally.r) && roll(b, "rally") < RULES.perk.rally) {
      ally.gone = null;
      ally.morale = RULES.perk.rallyMorale;
      events.push({ k: "rally", id: ally.id, c: ally.c, r: ally.r });
    }
  }
  if (u.shieldWall) {
    if (hasPerk(u, "unbreakable")) u.morale = Math.min(100, u.morale + RULES.perk.unbreakable);
    delete u.shieldWall;
  }
  delete u.setCharge;
  delete u.swapped;
  u.guard = false;
  u.braced = false;
  u.moved = false;
  const around = neighbours(u.c, u.r).map(([c, r]) => unitAt(b, c, r)).filter(Boolean);
  let change = 0;
  if (around.filter((x) => x.side !== u.side).length >= 3) change -= M.surrounded;
  if (holyAt(b, u.c, u.r)) change += M.holy;
  change += Math.max(0, ...standing(b, u.side).filter((x) => x.id !== u.id && x.cmd && dist(x, u) <= (hasPerk(x, "inspiring") ? 2 : 1)).map((x) => (x.aura === undefined ? M.aura : x.aura)));
  if (change) u.morale = clamp(u.morale + change, 0, 100);
  // Venom (a creature's active): poison eats at the figure for a few of its turns
  if (u.venom) {
    const n = u.venom.dmg;
    u.venom.n -= 1;
    if (u.venom.n <= 0) delete u.venom;
    events.push({ k: "poison", id: u.id, c: u.c, r: u.r });
    damage(b, u, n, 0, events, null);
    if (u.gone) return;
  }
  if (fireAt(b, u.c, u.r)) burn(b, u, events);
  if (!u.gone && breaks(u)) leave(b, u, "rout", events);
}
// A figure on a burning cell: fire is magic for Warded, and frightens.
function burn(b, u, events) {
  events.push({ k: "burn", id: u.id, c: u.c, r: u.r });
  u.morale = Math.max(0, u.morale - RULES.fire.morale);
  const level = (u.res && u.res.fire) || 0;
  damage(b, u, Math.max(1, round(RULES.fire.dmg * (hasPerk(u, "warded") ? RULES.warded : 1) * (level ? RULES.resist.mul[level] : 1))), 0, events, null);
}
function checkOver(b, events) {
  if (b.phase === "over") return true;
  const us = standing(b, "us").length;
  const them = standing(b, "them").length;
  if (us && them) return false;
  b.phase = "over";
  b.winner = us ? "us" : "them";
  // the last of ours slipped away: a flight, not a defeat
  if (!us && b.units.some((u) => u.side === "us" && u.gone === "slipped")) b.fled = true;
  events.push({ k: "over", winner: b.winner, ...(b.fled ? { fled: true } : {}) });
  return true;
}
const strengthLeft = (b, side) => standing(b, side).reduce((s, u) => s + u.pool, 0) / Math.max(1, b.units.filter((u) => u.side === side).reduce((s, u) => s + u.per * u.max, 0));
function endTurn(b, events) {
  if (checkOver(b, events)) return;
  // Orders: the commander's turn is followed by the ordered companion's extra one, then the order goes on
  if (b.bonus) delete b.bonus;
  else if (b.ordered) {
    const x = unitById(b, b.ordered);
    delete b.ordered;
    if (x && !x.gone) {
      b.bonus = x.id;
      events.push({ k: "ordered", id: x.id });
      startTurn(b, x, events);
      if (checkOver(b, events)) return;
      if (!x.gone) return;
      delete b.bonus;
    }
  }
  for (let guard = 0; guard < b.order.length * 3; guard++) {
    b.turn = (b.turn + 1) % b.order.length;
    if (b.turn === 0) {
      b.round += 1;
      if (b.round > RULES.roundCap) {
        b.phase = "over";
        b.winner = strengthLeft(b, "us") > strengthLeft(b, "them") ? "us" : "them";
        events.push({ k: "over", winner: b.winner });
        return;
      }
    }
    const u = unitById(b, b.order[b.turn]);
    if (u.gone) continue;
    if (u.surprised) { delete u.surprised; events.push({ k: "surprised", id: u.id }); continue; }
    startTurn(b, u, events);
    if (checkOver(b, events)) return;
    if (!u.gone) return;
  }
}

// The abilities and whom each may be aimed at: null for none, else a list of ids.
export function abilityTargets(b, u) {
  const ab = RULES.types[u.type].ability;
  if (ab === "volley") return standing(b).filter((t) => t.side !== u.side && dist(u, t) >= 1 && dist(u, t) <= RULES.types[u.type].range).map((t) => t.id);
  if (ab === "support") return standing(b, u.side).filter((t) => dist(u, t) <= RULES.support.range && (hpShare(t) < 1 || t.morale < 100)).map((t) => t.id);
  if (ab === "flank") return standing(b).filter((t) => t.side !== u.side && dist(u, t) === 1).map((t) => t.id);
  return null;
}
// A free cell a lunge steps onto: next to both the figure and the foe (a foe already next to it needs none).
function lungeCell(b, u, t) {
  for (const [c, r] of neighbours(t.c, t.r)) {
    if (!inBoard(c, r) || b.blockers[key(c, r)] || unitAt(b, c, r) || dist(u, { c, r }) !== 1) continue;
    return [c, r];
  }
  return null;
}
// The cell a push (Shield bash, a slam, a Gust) drives a foe onto: one step further from the pusher, free and on the board.
function bashCell(b, u, t) {
  const away = dist(u, t) + 1;
  for (const [c, r] of neighbours(t.c, t.r)) {
    if (inBoard(c, r) && !b.blockers[key(c, r)] && !unitAt(b, c, r) && dist(u, { c, r }) === away) return [c, r];
  }
  return null;
}
// Whom an active may be aimed at: null for one with no target (self), else a list of ids (empty: nobody now).
export function skillTargets(b, u, id) {
  const A = activeOf(id);
  if (!A || !u.skills || !(u.skills[id] > 0)) return [];
  if (Object.prototype.hasOwnProperty.call(CREATURE_ACTIVES, id)) {
    if (A.raise) return raiseTarget(b, u) ? null : [];
    if (A.aim === "self") return null;
    return standing(b).filter((t) => t.side !== u.side && ((dist(u, t) >= 1 && dist(u, t) <= (A.reach || 1)) || (A.leap && dist(u, t) === 2 && lungeCell(b, u, t)))).map((t) => t.id);
  }
  if (A.spell) return spellTargets(b, u, A);
  if (id === "pull_them_back") return pullTarget(b, u) ? null : [];
  if (A.aim === "self") return null;
  const range = RULES.types[u.type].range;
  if (id === "lunge") return standing(b).filter((t) => t.side !== u.side && (dist(u, t) === 1 || (dist(u, t) === 2 && lungeCell(b, u, t)))).map((t) => t.id);
  if (id === "shield_bash") return standing(b).filter((t) => t.side !== u.side && dist(u, t) === 1).map((t) => t.id);
  // Buy them off: a figure of men that is not their leader, for what the purse can pay
  if (id === "buy_them_off") return standing(b).filter((t) => t.side !== u.side && !t.cmd && !t.beast && buyPrice(t) <= (b.purse || 0) - (b.paid || 0)).map((t) => t.id);
  if (A.aim === "foe") return standing(b).filter((t) => t.side !== u.side && dist(u, t) >= 1 && dist(u, t) <= range).map((t) => t.id);
  if (id === "ward") return standing(b, u.side).filter((t) => dist(u, t) <= RULES.support.range && !t.wardBy).map((t) => t.id);
  if (id === "bind_wounds") return standing(b, u.side).filter((t) => t.id !== u.id && dist(u, t) === 1 && t.pool < t.per * t.count).map((t) => t.id);
  if (id === "orders") return standing(b, u.side).filter((t) => t.id !== u.id).map((t) => t.id);
  return [];
}
// A spell's targets: a foe within its reach, an ally within the support's reach who has wounds or morale to
// mend, or none for a spell on the caster (null).
function spellTargets(b, u, A) {
  const S = A.spell;
  if (S.circle) return circleOf(b, u, S).length ? null : [];
  if (A.aim === "self") return null;
  if (S.harden) return standing(b, u.side).filter((t) => dist(u, t) <= RULES.support.range && hardenBy(S, t) > 0).map((t) => t.id);
  if (A.aim === "ally") return standing(b, u.side).filter((t) => dist(u, t) <= RULES.support.range && (t.pool < t.per * t.count || t.morale < 100)).map((t) => t.id);
  return standing(b).filter((t) => t.side !== u.side && dist(u, t) >= 1 && dist(u, t) <= (S.reach || RULES.types[u.type].range)).map((t) => t.id);
}
// What an ally spell gives its target: health up to one man's share (`heal`) and morale (`cheer`), within what is lost.
export function spellGift(S, t) {
  return {
    heal: Math.max(0, Math.min(t.per * t.count - t.pool, round(t.per * t.max * (S.heal || 0)))),
    morale: Math.max(0, Math.min(100 - t.morale, S.cheer || 0)),
  };
}
// The armour tiers Stone skin adds to a figure: up to the last tier, and only once a battle for each.
const hardenBy = (S, t) => (t.hardened ? 0 : Math.max(0, Math.min(S.harden, RULES.armour.cut.length - 1 - (t.armour || 0))));
// Whom a `circle` spell does something for: the friends within it, the caster included, who can take its gift.
function circleOf(b, u, S) {
  return standing(b, u.side).filter((x) => {
    if (dist(u, x) > S.circle) return false;
    if (S.ward) return !x.wardBy;
    const g = spellGift(S, x);
    return g.heal > 0 || g.morale > 0;
  });
}
// What a blow active (a spell or a creature's) would do to `t`, for the target's card: the blow in its own kind of damage,
// with its factor on the numbers. Any other active: the plain strike.
export function skillPreview(b, u, t, id, mode) {
  const A = activeOf(id);
  const S = A && (A.spell || A);
  if (!S || !S.kind) return preview(b, u, t, null, mode || "strike");
  const p = withKind(u, S.kind, () => preview(b, u, t, null, mode || "strike"));
  const mul = S.mul || 1;
  const lo = Math.max(1, round(p.lo * mul)), hi = Math.max(lo, round(p.hi * mul)), avg = p.avg * mul;
  const share = Math.min(1, avg / (t.per * t.max));
  return {
    ...p, lo, hi, avg, share,
    expected: (p.hit / 100) * Math.min(avg, t.pool),
    losses: t.max > 1 ? t.count - Math.max(0, Math.ceil((t.pool - avg) / t.per)) : 0,
    morale: p.morale + round((share - p.share) * RULES.morale.perShare * (t.cmd ? RULES.morale.cmdSteady : 1)) + (S.morale || 0),
    kills: lo >= t.pool,
  };
}
// Pull them back: a named figure of this side that fell (the hero first, then a commander, then the one who fell last)
// and a free cell beside the healer to stand them up on; null when there is none.
function pullTarget(b, u) {
  const fallen = b.units.filter((x) => x.side === u.side && x.gone === "fell" && x.who && !x.pulled);
  if (!fallen.length) return null;
  const cell = neighbours(u.c, u.r).find(([c, r]) => inBoard(c, r) && !b.blockers[key(c, r)] && !unitAt(b, c, r));
  if (!cell) return null;
  const t = fallen.find((x) => x.hero) || fallen.find((x) => x.cmd) || fallen[fallen.length - 1];
  return { t, c: cell[0], r: cell[1] };
}
// One active, after the checks in `act`; the turn ends after it as after any other order.
function useSkill(b, u, id, t, events) {
  const S = RULES.skill;
  if (Object.prototype.hasOwnProperty.call(CREATURE_ACTIVES, id)) return creatureSkill(b, u, CREATURE_ACTIVES[id], t, events);
  const A = BATTLE_ACTIVES[id];
  if (A.spell && A.spell.harden) {
    const n = hardenBy(A.spell, t);
    t.armour = (t.armour || 0) + n;
    t.hardened = n; // `wield` puts it on the armour of another weapon set too
    events.push({ k: "hardened", id: t.id, c: t.c, r: t.r, n });
    return;
  }
  if (A.spell && (A.aim === "ally" || A.spell.circle)) {
    for (const x of A.spell.circle ? circleOf(b, u, A.spell) : [t]) {
      if (A.spell.ward) {
        x.wardBy = u.id;
        events.push({ k: "warded", id: x.id, c: x.c, r: x.r });
        continue;
      }
      const give = spellGift(A.spell, x);
      x.pool += give.heal;
      x.morale += give.morale;
      events.push({ k: "heal", id: x.id, c: x.c, r: x.r, n: round(give.heal), morale: give.morale });
    }
    return;
  }
  if (A.spell) return creatureSkill(b, u, A.spell, t, events);
  if (id === "lunge") {
    if (dist(u, t) === 2) {
      const to = lungeCell(b, u, t);
      walk(b, u, to, { [key(to[0], to[1])]: [u.c, u.r] }, events);
    }
    if (!u.gone && !t.gone) blow(b, u, t, "strike", events);
  } else if (id === "whirlwind") {
    for (const x of neighbours(u.c, u.r).map(([c, r]) => unitAt(b, c, r)).filter((x) => x && x.side !== u.side)) if (!x.gone && !u.gone) blow(b, u, x, "strike", events, S.whirlwind, false);
  } else if (id === "pin") {
    if (blow(b, u, t, "strike", events) && !t.gone) { t.pinned = true; events.push({ k: "pinned", id: t.id, c: t.c, r: t.r }); }
  } else if (id === "hedge_of_points") {
    for (const x of standing(b, u.side)) if (!hasPerk(x, "long_guard")) { x.lent = ["long_guard"]; x.lentBy = u.id; }
  } else if (id === "aimed_shot") {
    blow(b, u, t, "aimed", events);
  } else if (id === "rain_of_arrows") {
    const near = neighbours(t.c, t.r).map(([c, r]) => unitAt(b, c, r)).filter((x) => x && x.side !== u.side);
    for (const x of [t, ...near]) if (!x.gone) blow(b, u, x, "rain", events, 1, false);
  } else if (id === "shield_bash") {
    const to = bashCell(b, u, t);
    if (to) { events.push({ k: "move", id: t.id, from: [t.c, t.r], to, pushed: true }); t.c = to[0]; t.r = to[1]; }
    t.morale = Math.max(0, t.morale - S.bashMorale);
    events.push({ k: "hit", id: t.id, c: t.c, r: t.r, dmg: 0, losses: 0, morale: S.bashMorale });
    if (breaks(t)) leave(b, t, "rout", events);
  } else if (id === "last_stand") {
    u.lastStand = true;
  } else if (id === "ward") {
    t.wardBy = u.id;
  } else if (id === "hold_the_line") {
    for (const x of standing(b, u.side)) x.morale = Math.min(100, x.morale + S.holdMorale);
  } else if (id === "flame_wall") {
    // three cells across the target's column burn; the one on the target's own cell burns it at once
    for (const dr of [-1, 0, 1]) setFire(b, t.c, t.r + dr, events);
    if (!t.gone) burn(b, t, events);
  } else if (id === "orders") {
    b.ordered = t.id;
  } else if (id === "buy_them_off") {
    const price = buyPrice(t);
    b.paid = (b.paid || 0) + price;
    events.push({ k: "bought", id: t.id, n: price });
    leave(b, t, "paid", events);
  } else if (id === "slip_away") {
    // off the field by any edge: not a flight of the side, and no one's morale suffers for it
    u.gone = "slipped";
    events.push({ k: "slipped", id: u.id, c: u.c, r: u.r, side: u.side });
  } else if (id === "bind_wounds") {
    const n = Math.min(t.per * t.count - t.pool, S.bind);
    t.pool += n;
    events.push({ k: "heal", id: t.id, c: t.c, r: t.r, n: round(n) });
  } else if (id === "pull_them_back") {
    // they stand again beside the healer, with a third of one man's health; the injury of the fall stays
    const p = pullTarget(b, u);
    if (!p) return;
    Object.assign(p.t, { gone: null, c: p.c, r: p.r, count: 1, pool: Math.max(1, round(p.t.per * S.pull)), morale: Math.max(p.t.morale, S.pullMorale), pulled: true, guard: false, braced: false });
    events.push({ k: "pulled", id: p.t.id, by: u.id, c: p.c, r: p.r });
  }
}
// A blow of another kind than the figure's own (a dead's grave touch is a curse, a golem's quake earth): the figure deals
// it for this one call.
function withKind(u, kind, fn) {
  if (!kind) return fn();
  const was = u.dmg;
  u.dmg = kind;
  try { return fn(); } finally { u.dmg = was; }
}
// Raise: a fallen figure of the same creature on this side (the last to fall), with a free cell beside the raiser; only
// once a battle for the whole side (`b.raised`).
function raiseTarget(b, u) {
  if (!u.beast || (b.raised && b.raised[u.side])) return null;
  const fallen = b.units.filter((x) => x.side === u.side && x.gone === "fell" && x.beast === u.beast && !x.raised);
  if (!fallen.length) return null;
  const cell = neighbours(u.c, u.r).find(([c, r]) => inBoard(c, r) && !b.blockers[key(c, r)] && !unitAt(b, c, r));
  return cell ? { t: fallen[fallen.length - 1], c: cell[0], r: cell[1] } : null;
}
// The cell `back` steps away a figure takes after its blow: the one furthest from the nearest foe, within its walk.
function backCell(b, u, steps) {
  const prev = {};
  const cost = reachCells(b, u, prev);
  let best = null;
  for (const [k, n] of Object.entries(cost)) {
    if (n > steps) continue;
    const [c, r] = unkey(k);
    const far = Math.min(99, ...standing(b).filter((x) => x.side !== u.side).map((x) => dist(x, { c, r })));
    if (!best || far > best.far) best = { far, c, r };
  }
  return best && best.far > 1 ? { to: [best.c, best.r], prev } : null;
}
// Morale off a figure by a creature's active; it may send the figure running.
function shake(b, t, n, events) {
  if (t.gone || n <= 0) return;
  t.morale = Math.max(0, t.morale - n);
  events.push({ k: "hit", id: t.id, c: t.c, r: t.r, dmg: 0, losses: 0, morale: n });
  if (breaks(t)) leave(b, t, "rout", events);
}
// What a hit of an active leaves on its target: morale off, a push, a pin, poison, a tier of armour gone.
function leaveBehind(b, u, A, t, events) {
  if (t.gone) return;
  if (A.morale) shake(b, t, A.morale, events);
  if (!t.gone && A.push) {
    const to = bashCell(b, u, t);
    if (to) { events.push({ k: "move", id: t.id, from: [t.c, t.r], to, pushed: true }); t.c = to[0]; t.r = to[1]; }
  }
  if (!t.gone && A.pin) { t.pinned = true; events.push({ k: "pinned", id: t.id, c: t.c, r: t.r }); }
  if (!t.gone && A.venom) { t.venom = { n: RULES.creature.venom.rounds, dmg: RULES.creature.venom.dmg }; events.push({ k: "venom", id: t.id, c: t.c, r: t.r }); }
  if (!t.gone && A.sunder && (t.armour || 0) > 0) { t.armour -= 1; events.push({ k: "sundered", id: t.id, c: t.c, r: t.r }); }
}
// The foes a `bolts` spell strikes: the target, then those nearest to it within the caster's reach.
function boltTargets(b, u, A, t) {
  const more = standing(b).filter((x) => x.side !== u.side && x.id !== t.id && dist(u, x) <= (A.reach || 1)).sort((x, y) => dist(x, t) - dist(y, t));
  return [t, ...more.slice(0, A.bolts - 1)];
}
// The cells a `blaze` sets burning beside the target's own: the ones around it where none of the caster's side stands.
const blazeCells = (b, u, at) => neighbours(at.c, at.r).filter(([c, r]) => inBoard(c, r) && !b.blockers[key(c, r)] && unitAt(b, c, r)?.side !== u.side);
// One of the creatures' actives (`CREATURE_ACTIVES`) or a foe-aimed spell, after the checks in `act`.
function creatureSkill(b, u, A, t, events) {
  const C = RULES.creature;
  if (A.raise) {
    const p = raiseTarget(b, u);
    if (!p) return;
    b.raised = { ...(b.raised || {}), [u.side]: true };
    Object.assign(p.t, { gone: null, c: p.c, r: p.r, count: 1, pool: Math.max(1, round(p.t.per * C.raise)), morale: Math.max(p.t.morale, C.raiseMorale), raised: true, guard: false, braced: false });
    delete p.t.venom;
    events.push({ k: "raised", id: p.t.id, by: u.id, c: p.c, r: p.r });
    return;
  }
  if (A.roar) {
    for (const x of standing(b).filter((x) => x.side !== u.side && dist(x, u) <= A.roar)) shake(b, x, C.roar - Math.max(0, x.wil || 0) * C.roarWil, events);
    return;
  }
  if (A.ring) {
    for (const x of neighbours(u.c, u.r).map(([c, r]) => unitAt(b, c, r)).filter((x) => x && x.side !== u.side)) {
      if (x.gone || u.gone) continue;
      if (withKind(u, A.kind, () => blow(b, u, x, "strike", events, A.mul || 1, false))) shake(b, x, A.morale || 0, events);
    }
    return;
  }
  if (A.burst) {
    // the far ones first, so a push has room behind the near ones
    for (const x of standing(b).filter((x) => x.side !== u.side && dist(x, u) <= A.burst).sort((x, y) => dist(y, u) - dist(x, u))) {
      if (!x.gone && withKind(u, A.kind, () => blow(b, u, x, "strike", events, A.mul || 1, false))) leaveBehind(b, u, A, x, events);
    }
    return;
  }
  if (A.bolts) {
    for (const x of boltTargets(b, u, A, t)) if (!x.gone && withKind(u, A.kind, () => blow(b, u, x, "strike", events, A.mul || 1, false))) leaveBehind(b, u, A, x, events);
    return;
  }
  if (A.leap && dist(u, t) === 2) {
    const to = lungeCell(b, u, t);
    if (to) walk(b, u, to, { [key(to[0], to[1])]: [u.c, u.r] }, events);
    if (u.gone) return;
  }
  if (!A.blow) {
    if (A.pin && !t.gone) { t.pinned = true; events.push({ k: "pinned", id: t.id, c: t.c, r: t.r }); }
    return;
  }
  const near = A.splash ? neighbours(t.c, t.r).map(([c, r]) => unitAt(b, c, r)).filter((x) => x && x.side !== u.side) : [];
  const at = { c: t.c, r: t.r };
  const had = t.pool;
  const hit = withKind(u, A.kind, () => blow(b, u, t, "strike", events, A.mul || 1));
  if (A.drain && hit && !u.gone) {
    const n = Math.min(u.per * u.count - u.pool, round((had - t.pool) * A.drain));
    if (n > 0) { u.pool += n; events.push({ k: "heal", id: u.id, c: u.c, r: u.r, n: round(n) }); }
  }
  for (const x of near) {
    if (x.gone || u.gone) continue;
    if (withKind(u, A.kind, () => blow(b, u, x, "strike", events, (A.mul || 1) * A.splash, false)) && A.spread) leaveBehind(b, u, A, x, events);
  }
  if (A.fire) setFire(b, at.c, at.r, events);
  if (A.blaze) for (const [c, r] of blazeCells(b, u, at)) setFire(b, c, r, events);
  if (hit) leaveBehind(b, u, A, t, events);
  if (A.back && !u.gone) {
    const step = backCell(b, u, A.back);
    if (step) walk(b, u, step.to, step.prev, events, true);
  }
}
// The coins one foe's figure takes to leave the field: by the health it has left.
export const buyPrice = (t) => Math.max(RULES.skill.buyMin, Math.ceil(t.pool * RULES.skill.buyCoins));
export const needsTarget = (type) => ["volley", "support", "flank"].includes(RULES.types[type].ability);

// The foes that strike at a figure as it steps from `was` to `to`: each melee foe it stood beside and leaves.
// A caught-unawares foe does not, and skirmishers slip away from anyone.
export function partingFoes(b, u, was, to) {
  if (RULES.parting.free.includes(u.type)) return [];
  return standing(b).filter((f) => f.side !== u.side && !f.surprised && RULES.types[f.type].range < 3 && dist(f, was) === 1 && dist(f, to) > 1);
}
// The foes that would strike on the whole walk to a cell of `reachCells` (`prev` from it), each once.
export function partingOn(b, u, to, prev) {
  const out = [];
  for (let cell = to; cell && (cell[0] !== u.c || cell[1] !== u.r); cell = prev[key(cell[0], cell[1])]) {
    const from = prev[key(cell[0], cell[1])];
    if (!from) break;
    for (const f of partingFoes(b, u, { c: from[0], r: from[1] }, { c: cell[0], r: cell[1] })) if (!out.includes(f)) out.push(f);
  }
  return out;
}
// The walk to a reachable cell, one cell at a time: stepping into the reach of a long guard draws its free strike, and
// leaving a melee foe's side draws one from it (`free`: a skill's own step back, or a careful step, draws none).
// The event carries the cells walked (`path`, without the start), so the screen moves the figure around what blocks.
function walk(b, u, to, prev, events, free) {
  const path = [];
  for (let cell = to; cell[0] !== u.c || cell[1] !== u.r; cell = prev[key(cell[0], cell[1])]) path.unshift(cell);
  const walked = [];
  const move = { k: "move", id: u.id, from: [u.c, u.r], to, path: walked };
  events.push(move);
  u.moved = true;
  const parted = [];
  for (const [c, r] of path) {
    const was = { c: u.c, r: u.r };
    if (!free) for (const f of partingFoes(b, u, was, { c, r })) {
      if (u.gone || parted.includes(f.id)) continue;
      parted.push(f.id);
      events.push({ k: "counter", id: f.id, target: u.id, perk: "parting" });
      blow(b, f, u, "strike", events, RULES.parting.mul, false, false);
    }
    if (u.gone) break;
    u.c = c;
    u.r = r;
    walked.push([c, r]);
    for (const f of standing(b)) {
      if (u.gone) break;
      if (f.side === u.side || !hasPerk(f, "long_guard")) continue;
      const reach = RULES.types[f.type].range;
      if (dist(f, was) <= reach || dist(f, u) > reach) continue;
      events.push({ k: "counter", id: f.id, target: u.id, perk: "long_guard" });
      blow(b, f, u, "strike", events, RULES.perk.reactionDamage, false);
    }
    if (u.gone) break;
  }
  move.to = [u.c, u.r];
}

// What a support gives its target; the screen shows the same numbers before the order.
export function supportOf(u, t) {
  const heal = Math.max(0, Math.min(t.per * t.count - t.pool, round(t.per * t.max * RULES.support.heal) + (hasPerk(u, "warm_hearth") ? RULES.perk.warmHearth : 0)));
  const morale = Math.min(100 - t.morale, RULES.support.morale + (hasPerk(u, "kindle") ? RULES.perk.kindle : 0));
  return { heal, morale };
}

// The weapon in the off hand strikes after the blow of the main hand, at the same foe if it still stands: a
// figure with a one-handed melee weapon in the main hand (`off` is only set then), never on a reaction blow.
function offStrike(b, u, t, events) {
  if (!u.off || u.gone || !t || t.gone || RULES.types[u.type].range !== 1 || dist(u, t) !== 1) return;
  events.push({ k: "offhand", id: u.id, target: t.id });
  blow(b, u, t, "off", events);
}
// Weapon set `n` into a figure's hands: its type, attack, kind of damage, armour, perks and actives become
// the set's. Health and initiative stay; the uses left of every active and of each type's ability are kept across switches.
function wield(u, n) {
  const k = u.kits[n];
  u.bank = u.bank || {};
  for (const [id, left] of Object.entries(u.skills || {})) u.bank[id] = left;
  u.usesBy = { ...(u.usesBy || {}), [u.type]: u.uses };
  u.type = k.type;
  u.pw = k.pw;
  u.dmg = k.dmg;
  const worn = Math.min(RULES.armour.cut.length - 1, (k.armour || 0) + (u.hardened || 0)); // Stone skin stays on
  if (worn) u.armour = worn;
  else delete u.armour;
  if (k.perks.length) u.perks = [...k.perks];
  else delete u.perks;
  const skills = Object.fromEntries(k.skills.map((id) => [id, num(u.bank[id])]));
  if (Object.keys(skills).length) u.skills = skills;
  else delete u.skills;
  if (k.held) u.held = k.held;
  else delete u.held;
  if (k.off) u.off = { ...k.off };
  else delete u.off;
  u.uses = u.usesBy[k.type] === undefined ? RULES.uses[RULES.types[k.type].ability] : u.usesBy[k.type];
  u.kitAt = n;
}
// One order of the figure whose turn it is. `move` and `swap` keep the turn; every other action ends it.
export function act(b, action) {
  const u = activeUnit(b);
  if (!u) return { ok: false, error: "not_fighting", events: [] };
  const events = [];
  const fail = (error) => ({ ok: false, error, events: [] });
  const T = RULES.types[u.type];
  if (action.k === "move") {
    if (u.moved) return fail("moved");
    const prev = {};
    if (reachCells(b, u, prev)[key(action.c, action.r)] === undefined) return fail("far");
    walk(b, u, [action.c, action.r], prev, events);
    if (u.gone) endTurn(b, events); // a long guard stopped the walk for good
    return { ok: true, events };
  }
  if (action.k === "step") {
    // a careful step: one cell, no parting strike, and it is the whole turn
    if (u.moved) return fail("moved");
    const prev = {};
    if (dist(u, { c: action.c, r: action.r }) !== 1 || reachCells(b, u, prev)[key(action.c, action.r)] === undefined) return fail("far");
    walk(b, u, [action.c, action.r], { [key(action.c, action.r)]: [u.c, u.r] }, events, true);
    if (!u.gone) delete u.pinned;
    endTurn(b, events);
    return { ok: true, events };
  }
  if (action.k === "swap") {
    // another weapon set into the hands: it takes the move, so a figure that walked cannot switch and one that
    // switched walks no more this turn; the turn goes on
    const n = Math.round(num(action.set));
    if (!u.kits || !u.kits[n] || n === (u.kitAt || 0)) return fail("set");
    if (u.moved) return fail("moved");
    wield(u, n);
    u.moved = true;
    u.swapped = true;
    events.push({ k: "swap", id: u.id, set: n, type: u.type });
    return { ok: true, events };
  }
  if (action.k === "strike") {
    const t = unitById(b, action.target);
    // a close blow: a figure with a ranged weapon and no set for close work, at an adjacent foe
    const close = !!action.close;
    if (!t || t.gone || t.side === u.side || dist(u, t) > T.range) return fail("target");
    if (close && !(closeBlow(u) && dist(u, t) === 1)) return fail("target");
    events.push({ k: "strike", id: u.id, target: t.id, ...(close ? { close: true } : {}) });
    if (t.braced && dist(u, t) <= RULES.types[t.type].range && (T.range < 3 || close)) {
      events.push({ k: "counter", id: t.id, target: u.id });
      t.braced = false;
      blow(b, t, u, "strike", events);
    }
    if (!u.gone && !t.gone) blow(b, u, t, close ? "close" : "strike", events);
    if (!close) offStrike(b, u, t, events);
  } else if (action.k === "ability") {
    if (u.uses <= 0) return fail("spent");
    const targets = abilityTargets(b, u);
    if (targets && !targets.includes(action.target)) return fail("target");
    u.uses -= 1;
    events.push({ k: "ability", id: u.id, ability: T.ability, target: action.target || null });
    if (T.ability === "wall") {
      u.guard = true;
      if (hasPerk(u, "unbreakable")) u.shieldWall = true;
      for (const [c, r] of neighbours(u.c, u.r)) {
        const x = unitAt(b, c, r);
        if (x && x.side === u.side) x.guard = true;
      }
    } else if (T.ability === "brace") {
      u.braced = true;
      u.guard = true;
      // apart from `braced`, which the first strike back spends before the attacker's blow lands
      if (hasPerk(u, "set_for_charge")) u.setCharge = true;
    } else if (T.ability === "volley") {
      const t = unitById(b, action.target);
      const near = neighbours(t.c, t.r).map(([c, r]) => unitAt(b, c, r)).filter((x) => x && x.side !== u.side);
      for (const x of [t, ...near]) if (!x.gone) blow(b, u, x, "volley", events);
    } else if (T.ability === "support") {
      const t = unitById(b, action.target);
      // health returns to the men still standing: the fallen do not rise
      const give = supportOf(u, t);
      t.pool += give.heal;
      t.morale += give.morale;
      events.push({ k: "heal", id: t.id, c: t.c, r: t.r, n: round(give.heal) });
    } else if (T.ability === "flank") {
      const t = unitById(b, action.target);
      blow(b, u, t, "flank", events);
      offStrike(b, u, t, events);
    }
  } else if (action.k === "skill") {
    const id = String(action.id || "");
    if (!activeOf(id) || !u.skills || !(id in u.skills)) return fail("skill");
    if (!(u.skills[id] > 0)) return fail("spent");
    const targets = skillTargets(b, u, id);
    if (targets && !targets.includes(action.target)) return fail("target");
    u.skills[id] -= 1;
    events.push({ k: "skill", id: u.id, skill: id, target: targets ? action.target : null });
    // what the party has seen a creature do, for land's field book: `b.seen`, creature id -> actives
    if (u.beast && u.side === "them") {
      b.seen = b.seen || {};
      const list = b.seen[u.beast] || (b.seen[u.beast] = []);
      if (!list.includes(id)) list.push(id);
    }
    useSkill(b, u, id, targets ? unitById(b, action.target) : null, events);
  } else if (action.k === "guard") {
    u.guard = true;
    u.morale = Math.min(100, u.morale + RULES.morale.guard);
    events.push({ k: "guard", id: u.id });
    if (hasPerk(u, "bulwark")) {
      const mate = neighbours(u.c, u.r).map(([c, r]) => unitAt(b, c, r)).filter((x) => x && x.side === u.side && !x.guard).sort((x, y) => hpShare(x) - hpShare(y))[0];
      if (mate) mate.guard = true;
    }
  } else if (action.k === "drink") {
    // from their own belt, instead of the whole turn: not after a move
    const item = u.side === "us" && u.who ? (b.belt || []).find((x) => x.id === action.item && (x.who || "hero") === u.who) : null;
    if (!item) return fail("item");
    if (u.moved) return fail("moved");
    const full = u.per * u.count;
    if (u.pool >= full) return fail("full_health");
    const n = Math.min(full - u.pool, Math.max(1, round(full * item.heal)));
    u.pool += n;
    b.belt = b.belt.filter((x) => x !== item);
    b.drunk.push(item.id);
    events.push({ k: "drink", id: u.id, base: item.base }, { k: "heal", id: u.id, c: u.c, r: u.r, n });
  } else if (action.k === "wait") {
    events.push({ k: "wait", id: u.id });
  } else return fail("action");
  delete u.pinned;
  endTurn(b, events);
  return { ok: true, events };
}

// The whole own side leaves the field: counts as a flight, not as a defeat.
export function retreat(b) {
  if (b.phase === "over") return { ok: false, events: [] };
  b.phase = "over";
  b.winner = "them";
  b.fled = true;
  return { ok: true, events: [{ k: "over", winner: "them", fled: true }] };
}

// ---------- the code that steers a side ----------
// How far every cell is, in move cost, from the nearest foe of `side` (units do not block: a plan for several turns).
function distanceToFoes(b, side) {
  const d = {};
  const open = [];
  for (const f of standing(b)) {
    if (f.side === side) continue;
    d[key(f.c, f.r)] = 0;
    open.push([f.c, f.r]);
  }
  while (open.length) {
    open.sort((x, y) => d[key(x[0], x[1])] - d[key(y[0], y[1])]);
    const [c, r] = open.shift();
    for (const [nc, nr] of neighbours(c, r)) {
      const k = key(nc, nr);
      if (!inBoard(nc, nr) || b.blockers[k]) continue;
      const t = d[key(c, r)] + stepCost(b, nc, nr);
      if (d[k] !== undefined && d[k] <= t) continue;
      d[k] = t;
      open.push([nc, nr]);
    }
  }
  return d;
}

// What the code would do with the current turn: { move: [c, r] | null, action }. The same planner steers a companion
// the player does not steer, every turn of an auto battle and every foe; it weighs the figure's learned actives against
// the plain blow (`skillPlan`), and guards or braces where a perk makes it worth more than a weak blow.
export function planTurn(b) {
  const u = activeUnit(b);
  if (!u) return null;
  // a companion the game steers drinks from their own belt when badly hurt; the hero's belt stays the player's call
  if (u.side === "us" && u.who && u.who !== "hero" && !u.moved && u.pool < u.per * u.count && hpShare(u) < RULES.autoDrink) {
    const own = (b.belt || []).find((x) => x.who === u.who);
    if (own) return { move: null, action: { k: "drink", item: own.id } };
  }
  const T = RULES.types[u.type];
  const foes = standing(b).filter((x) => x.side !== u.side);
  const friends = standing(b, u.side);
  const shy = T.range >= 3 ? 1 : 0.35; // the ranged keep away from blades
  const cells = [[u.c, u.r]];
  const way = {};
  if (!u.moved) for (const k of Object.keys(reachCells(b, u, way))) cells.push(unkey(k));
  // what walking to a cell costs in parting strikes, on the blow's scale: the share of health they may take,
  // their morale, and much more when they could end the figure
  const tolls = {};
  const toll = (c, r) => {
    const k = key(c, r);
    if (tolls[k] === undefined) {
      let took = 0;
      tolls[k] = 0;
      for (const f of partingOn(b, u, [c, r], way)) {
        const p = preview(b, f, u, null, "strike");
        took += p.hi * RULES.parting.mul;
        const share = (p.expected * RULES.parting.mul) / (u.per * u.max);
        tolls[k] += share * 100 + share * RULES.morale.perShare * 0.4;
      }
      if (took >= u.pool) tolls[k] += 40;
    }
    return tolls[k];
  };
  const threat = (c, r) => {
    let s = 0;
    for (const f of foes) if (dist(f, { c, r }) <= moveOf(f) + 1) s += Math.min(1, attack(f) / Math.max(1, u.pool)) * (dist(f, { c, r }) === 1 ? 1 : 0.5);
    return s;
  };
  const ground = (c, r) => (terrainOf(b, c, r) === "h" ? 4 : 0) + (terrainOf(b, c, r) === "f" ? 2 : 0) - (mudAt(b, c, r) ? 2 : 0) + (holyAt(b, c, r) ? 3 : 0) - (fireAt(b, c, r) ? 6 : 0);
  // what standing on a cell is worth to this figure: its ground, less the blades that can reach it
  const place = (c, r) => ground(c, r) - threat(c, r) * 12 * shy - toll(c, r);
  // what a blow at `t` from `from` is worth, without the cell: the share of its health, its morale, a kill, a leader
  const blowScore = (t, from, mode, who = u) => {
    const p = preview(b, who, t, from, mode);
    return { p, score: (p.expected / (t.per * t.max)) * 100 + p.morale * 0.4 + (p.kills ? 30 : 0) + (t.cmd ? 8 : 0) + (1 - hpShare(t)) * 10, decisive: p.kills || routsAfter(t, p.morale) };
  };

  let best = null;
  for (const [c, r] of cells) {
    const here = { ...u, c, r };
    for (const t of foes) {
      if (dist(here, t) > T.range) continue;
      const flank = T.ability === "flank" && u.uses > 0 && dist(here, t) === 1;
      let s = blowScore(t, here, flank ? "flank" : "strike");
      let action = flank ? { k: "ability", target: t.id } : { k: "strike", target: t.id };
      // a ranged figure with no set for close work weighs its close blow against the point-blank shot
      if (closeBlow(u) && dist(here, t) === 1) {
        const near = blowScore(t, here, "close");
        if (near.score > s.score) {
          s = near;
          action = { k: "strike", target: t.id, close: true };
        }
      }
      let score = s.score + place(c, r);
      // the off hand's second strike, if the foe still stands after the first
      if (u.off && T.range === 1 && dist(here, t) === 1 && !s.p.kills) score += blowScore(t, here, "off").score * 0.8;
      if (T.ability === "volley" && u.uses > 0) {
        const near = neighbours(t.c, t.r).filter(([x, y]) => unitAt(b, x, y)?.side === t.side).length;
        if (near) {
          score += near * 18;
          action = { k: "ability", target: t.id };
        }
      }
      if (!best || score > best.score) best = { score, c, r, action, kills: s.p.kills };
    }
  }

  const done = (c, r, action) => ({ move: c === u.c && r === u.r ? null : [c, r], action });
  const P = { b, u, T, foes, friends, cells, place, blowScore, best };

  // the figure's own last resorts: Last stand, Slip away
  const urgent = urgentSkill(P);
  if (urgent) return done(u.c, u.r, urgent);
  // another weapon set, when striking with it from here is clearly worth more than the plan with the one in hand
  const swap = swapPlan(P);
  if (swap) return done(u.c, u.r, swap);

  // support comes before a weak blow when someone near is in trouble; Kindle and Warm hearth answer smaller needs
  if (T.ability === "support" && u.uses > 0) {
    const warm = hasPerk(u, "kindle") || hasPerk(u, "warm_hearth");
    const hurt = warm ? 0.7 : 0.55, low = warm ? 50 : 35;
    for (const [c, r] of cells) {
      const here = { c, r };
      const need = friends
        .filter((x) => dist(here, x.id === u.id ? here : x) <= RULES.support.range && (hpShare(x) < hurt || x.morale < low))
        .sort((x, y) => hpShare(x) + x.morale / 100 - (hpShare(y) + y.morale / 100))[0];
      if (need && threat(c, r) <= 0.6 && toll(c, r) < 15) return done(c, r, { k: "ability", target: need.id });
    }
  }
  // an active, when it is worth clearly more than the plain plan (`keep` holds a last use for when it matters)
  const skill = skillPlan(P);
  if (skill && skill.score > (best ? best.score : 0) + skill.keep) return done(skill.c, skill.r, skill.action);
  if (best) {
    const cover = coverPlan(P);
    if (cover) return done(u.c, u.r, cover);
    return done(best.c, best.r, best.action);
  }

  // nothing in reach: come closer, to where the next turn can strike
  const field = distanceToFoes(b, u.side);
  let go = null;
  for (const [c, r] of cells) {
    const far = field[key(c, r)] === undefined ? 99 : field[key(c, r)];
    const want = T.range >= 3 ? Math.abs(far - (T.range + 1)) : far;
    const mates = neighbours(c, r).filter(([x, y]) => {
      const o = unitAt(b, x, y);
      return o && o.side === u.side && o.id !== u.id;
    }).length;
    const score = -want * 10 + ground(c, r) + mates * 2 - threat(c, r) * 6 * shy - toll(c, r);
    if (!go || score > go.score) go = { score, c, r };
  }
  const close = foes.some((f) => dist(f, go) <= moveOf(f) + RULES.types[f.type].range);
  let action = { k: "wait" };
  if (close && u.uses > 0 && (T.ability === "brace" || (T.ability === "wall" && neighbours(go.c, go.r).some(([x, y]) => unitAt(b, x, y)?.side === u.side && unitAt(b, x, y).id !== u.id)))) action = { k: "ability" };
  else if (close) action = { k: "guard" };
  return done(go.c, go.r, action);
}

// Another weapon set: the switch takes the move, so a set is worth taking when its best blow from where the
// figure stands beats the plan with the set in hand by a clear margin; with nothing in reach of the held one, any blow is.
// Each set is weighed as the figure would be with it (its type, attack, kind of damage, perks, off hand).
function swapPlan(P) {
  const { b, u, foes, best, blowScore, place } = P;
  if (!u.kits || u.kits.length < 2 || u.moved) return null;
  const now = best ? best.score * 1.15 + 4 : 0;
  let pick = null;
  u.kits.forEach((k, i) => {
    if (i === (u.kitAt || 0)) return;
    const shadow = { ...u, type: k.type, pw: k.pw, dmg: k.dmg, perks: k.perks, held: k.held, off: k.off, armour: k.armour, moved: true, swapped: true };
    const range = RULES.types[k.type].range;
    for (const t of foes) {
      if (dist(u, t) > range) continue;
      const s = blowScore(t, u, "strike", shadow);
      let score = s.score + place(u.c, u.r);
      if (k.off && range === 1 && !s.p.kills) score += blowScore(t, u, "off", shadow).score * 0.8;
      if (score > now && (!pick || score > pick.score)) pick = { score, set: i };
    }
  });
  return pick ? { k: "swap", set: pick.set } : null;
}
// Whether a loss of `morale` would send `t` running (the hero and a healthy line hold, as `breaks` says).
const routsAfter = (t, morale) => t.morale - morale <= 0 && !((t.hero || t.type === "line") && hpShare(t) > RULES.morale.hold);
// The damage `x` standing on `at` may take before its next turn: every foe that can reach it, a foe that must walk
// first at half (it may pick another). A rough sum for the planner, not a forecast.
function dangerTo(b, x, at = x) {
  let s = 0;
  for (const f of standing(b)) {
    if (f.side === x.side) continue;
    const F = RULES.types[f.type];
    const d = dist(f, at);
    if (d <= F.range) s += attack(f) * 0.7;
    else if (!f.pinned && d <= F.move + F.range) s += attack(f) * 0.35;
  }
  return s;
}
// What holding a use back is worth: a last use and a once-a-battle active in the first round wait for a better moment,
// unless the use kills or routs; from the fourth round on the battle may end with the use unspent, so less is held.
function keepOf(b, u, id, decisive) {
  if (decisive) return 0;
  let k = u.skills[id] <= 1 ? 8 : 4;
  if (activeOf(id).uses === 1 && b.round <= 1) k += 8;
  return b.round >= 4 ? k / 2 : k;
}
// The figure's last resorts, before anything else. Last stand: a line figure low on health with a foe beside it and
// more coming at it than it has left, unless its blow ends that foe. Slip away: only a figure of ours about to fall
// (never a foe), a companion when the side is losing, the hero only as the last of ours on a lost field. Buy them off
// is never the code's: the purse is the player's.
function urgentSkill({ b, u, foes, friends, best }) {
  const left = u.skills || {};
  const pressed = dangerTo(b, u);
  if (left.last_stand > 0 && hpShare(u) < 0.35 && foes.some((f) => dist(f, u) === 1) && pressed >= u.pool * 0.8 && !(best && best.kills)) return { k: "skill", id: "last_stand" };
  if (left.slip_away > 0 && u.side === "us" && hpShare(u) < 0.25 && pressed >= u.pool && !(best && best.kills)) {
    const losing = strengthLeft(b, "us") < strengthLeft(b, "them");
    if (losing && (u.hero ? friends.length === 1 : !!u.who)) return { k: "skill", id: "slip_away" };
  }
  return null;
}
// The best use of an active this turn, as { score, keep, c, r, action }, scored on the plain blow's scale (`blowScore`
// plus the cell): a blow active by the blow it gives; the others by the share of health or morale they save or take.
function skillPlan({ b, u, foes, friends, cells, place, blowScore }) {
  if (!u.skills) return null;
  const S = RULES.skill;
  let top = null;
  const add = (id, score, decisive, c, r, target) => {
    const keep = keepOf(b, u, id, decisive);
    if (!top || score - keep > top.score - top.keep) top = { score, keep, c, r, action: { k: "skill", id, ...(target ? { target } : {}) } };
  };
  const at = (c, r) => ({ c, r });
  const near = (cell, side) => neighbours(cell.c, cell.r).map(([c, r]) => unitAt(b, c, r)).filter((x) => x && !x.gone && x.side === side && x.id !== u.id);
  const range = RULES.types[u.type].range;
  const home = place(u.c, u.r);
  for (const [id, n] of Object.entries(u.skills)) {
    if (!(n > 0)) continue;
    if (id === "aimed_shot") {
      for (const [c, r] of cells) for (const t of foes) {
        if (dist(at(c, r), t) > range) continue;
        const s = blowScore(t, { ...u, c, r }, "aimed");
        add(id, s.score + place(c, r), s.decisive, c, r, t.id);
      }
    } else if (id === "rain_of_arrows") {
      // a second, lighter volley that cover does not stop: once the volley is spent, on two foes or more; each foe
      // counts by what the arrows take from it, the target's own worth (a leader, its wounds) once
      if (u.uses > 0 && RULES.types[u.type].ability === "volley") continue;
      for (const [c, r] of cells) for (const t of foes) {
        if (dist(at(c, r), t) > range) continue;
        const hit = [t, ...near(t, t.side)];
        if (hit.length < 2) continue;
        const each = hit.map((x) => preview(b, u, x, { ...u, c, r }, "rain"));
        const v = each.reduce((s, p, i) => s + (p.expected / (hit[i].per * hit[i].max)) * 100 + p.morale * 0.4 + (p.kills ? 30 : 0), 0) + (t.cmd ? 8 : 0) + (1 - hpShare(t)) * 10;
        add(id, v + place(c, r), each.some((p) => p.kills), c, r, t.id);
      }
    } else if (id === "lunge") {
      // a step and a blow: worth it where a walk cannot bring the figure to a foe (a long way round, a pin)
      for (const [c, r] of cells) for (const t of foes) {
        if (dist(at(c, r), t) !== 2) continue;
        const to = lungeCell(b, at(c, r), t);
        if (!to) continue;
        const s = blowScore(t, { ...u, c: to[0], r: to[1] }, "strike");
        add(id, s.score + place(to[0], to[1]), s.decisive, c, r, t.id);
      }
    } else if (id === "pin") {
      // a pin is worth most on a foe that would walk next turn to one of ours it can hurt badly
      for (const [c, r] of cells) for (const t of foes) {
        if (dist(at(c, r), t) > range || t.pinned) continue;
        const s = blowScore(t, { ...u, c, r }, "strike");
        const F = RULES.types[t.type];
        const prey = F.range < 3 && friends.some((x) => (x.type === "arch" || x.type === "mage" || hpShare(x) < 0.5) && dist(t, x) > F.range && dist(t, x) <= F.move + F.range);
        const worth = (prey ? 12 : friends.some((x) => dist(x, t) === 1) ? 2 : 0) + (t.type === "skirm" ? 4 : 0);
        add(id, s.score + worth * (s.p.hit / 100) + place(c, r), s.decisive, c, r, t.id);
      }
    } else if (id === "whirlwind") {
      for (const [c, r] of cells) {
        const ring = near(at(c, r), u.side === "us" ? "them" : "us");
        if (ring.length < 2) continue;
        const each = ring.map((x) => blowScore(x, { ...u, c, r }, "strike"));
        add(id, each.reduce((s, x) => s + x.score, 0) * S.whirlwind + place(c, r), each.some((x, i) => x.p.lo * S.whirlwind >= ring[i].pool), c, r);
      }
    } else if (id === "shield_bash") {
      // no damage: worth it when the push takes a foe off good ground or onto bad, frees one of ours, or routs it
      const worth = (cell) => (terrainOf(b, cell.c, cell.r) === "h" ? 4 : 0) + (terrainOf(b, cell.c, cell.r) === "f" ? 2 : 0) + (holyAt(b, cell.c, cell.r) ? 3 : 0) - (mudAt(b, cell.c, cell.r) ? 2 : 0);
      for (const [c, r] of cells) for (const t of foes) {
        if (dist(at(c, r), t) !== 1) continue;
        const routs = routsAfter(t, S.bashMorale);
        let v = S.bashMorale * 0.4 + (routs ? 30 + hpShare(t) * 40 : 0);
        const to = bashCell(b, at(c, r), t);
        if (to) {
          const cell = at(to[0], to[1]);
          v += Math.max(0, worth(t) - worth(cell)) * 4 + (fireAt(b, cell.c, cell.r) ? 15 : 0);
          for (const x of near(t, u.side)) if (dist(x, cell) > 1) v += 8 + (x.type === "arch" || x.type === "mage" || hpShare(x) < 0.5 ? 6 : 0);
        }
        add(id, v + place(c, r), routs, c, r, t.id);
      }
    } else if (id === "ward") {
      // on the friend in reach who stands to lose most before this figure's next turn
      for (const x of friends) {
        if (dist(u, x) > RULES.support.range || x.wardBy) continue;
        const d = dangerTo(b, x);
        if (!d) continue;
        add(id, ((d * (1 - S.ward)) / (x.per * x.max)) * 100 * (x.cmd ? 1.5 : 1) + (d >= x.pool ? 15 : 0) + home, false, u.c, u.r, x.id);
      }
    } else if (id === "bind_wounds") {
      for (const [c, r] of cells) for (const x of near(at(c, r), u.side)) {
        const heal = Math.min(x.per * x.count - x.pool, S.bind);
        if (heal <= 0) continue;
        add(id, (heal / (x.per * x.max)) * 100 * (hpShare(x) < 0.4 ? 2 : 1) * (x.cmd ? 1.3 : 1) + place(c, r), false, c, r, x.id);
      }
    } else if (id === "hold_the_line") {
      // most for the figures near running; the hero and a healthy line do not run
      let v = 0;
      for (const x of friends) {
        const gain = Math.min(S.holdMorale, 100 - x.morale);
        v += gain * (x.morale < 30 && routsAfter(x, x.morale) ? 1.2 : x.morale < 45 ? 0.6 : 0.2);
      }
      add(id, v + home, false, u.c, u.r);
    } else if (id === "flame_wall") {
      // on a clump: two foes or more on the three cells, none of ours
      const burnt = (x) => (Math.min(RULES.fire.dmg, x.pool) / (x.per * x.max)) * 100 + RULES.fire.morale * 0.4 + (RULES.fire.dmg >= x.pool ? 30 : 0);
      for (const [c, r] of cells) for (const t of foes) {
        if (dist(at(c, r), t) > range) continue;
        const wall = [-1, 0, 1].map((dr) => [t.c, t.r + dr]).filter(([x, y]) => inBoard(x, y) && !b.blockers[key(x, y)]);
        if (wall.some(([x, y]) => (x === c && y === r) || unitAt(b, x, y)?.side === u.side && unitAt(b, x, y).id !== u.id)) continue;
        const on = wall.map(([x, y]) => unitAt(b, x, y)).filter((x) => x && x.side !== u.side);
        if (on.length < 2) continue;
        add(id, on.reduce((s, x) => s + burnt(x), 0) + burnt(t) + place(c, r), on.some((x) => RULES.fire.dmg >= x.pool), c, r, t.id);
      }
    } else if (id === "pull_them_back") {
      // always worth it: a named friend back on the field, the hero most of all
      const p = pullTarget(b, u);
      if (p) add(id, (p.t.hero ? 60 : p.t.cmd ? 45 : 35) + home, true, u.c, u.r);
    } else if (id === "orders") {
      // the friend whose blow next is worth most gets an extra turn now, for this figure's own
      if (b.ordered) continue;
      for (const x of friends) {
        if (x.id === u.id) continue;
        const X = RULES.types[x.type];
        let v = 0;
        for (const f of foes) {
          if (dist(x, f) > (x.pinned ? 0 : X.move) + X.range) continue;
          const p = preview(b, x, f, null, "strike");
          v = Math.max(v, (p.expected / (f.per * f.max)) * 100 + p.morale * 0.4 + (p.kills ? 30 : 0) + (f.cmd ? 8 : 0));
        }
        if (v) add(id, v + home, false, u.c, u.r, x.id);
      }
    } else if (id === "hedge_of_points") {
      // foes on their way in, not yet at any of ours: each will walk into a Long guard
      const coming = foes.filter((f) => RULES.types[f.type].range < 3 && !f.pinned && !friends.some((x) => dist(x, f) === 1) && friends.some((x) => !hasPerk(x, "long_guard") && dist(x, f) <= RULES.types[f.type].move + 1));
      if (coming.length) add(id, 6 * coming.length + home, false, u.c, u.r);
    } else if (Object.prototype.hasOwnProperty.call(CREATURE_ACTIVES, id)) creaturePlan({ b, u, foes, friends, cells, place, blowScore }, id, add);
    else if (BATTLE_ACTIVES[id]?.spell?.harden) {
      // Stone skin: the share of what is coming that the new tiers stop, over the few turns it will stand, on the friend who gains most
      for (const t of friends) {
        const n = hardenBy(BATTLE_ACTIVES[id].spell, t);
        if (!n || dist(u, t) > RULES.support.range) continue;
        const cut = RULES.armour.cut;
        const saved = Math.min(t.pool, dangerTo(b, t) * (cut[(t.armour || 0) + n] - cut[t.armour || 0]) * 5);
        if (saved > 0) add(id, (saved / (t.per * t.max)) * 100 * (t.cmd ? 1.3 : 1) + home, false, u.c, u.r, t.id);
      }
    } else if (BATTLE_ACTIVES[id]?.spell?.circle) {
      // the same gift or Ward as on one, summed over everyone the circle would reach from here
      const A = BATTLE_ACTIVES[id].spell;
      let v = 0;
      for (const t of circleOf(b, u, A)) {
        if (A.ward) {
          const d = dangerTo(b, t);
          v += (Math.min(t.pool, d * (1 - S.ward)) / (t.per * t.max)) * 100 * (t.cmd ? 1.5 : 1) + (d >= t.pool ? 15 : 0);
        } else {
          const g = spellGift(A, t);
          v += (g.heal / (t.per * t.max)) * 100 * (t.cmd ? 1.3 : 1) + g.morale * 0.4 + (hpShare(t) < 0.35 && g.heal > 0 ? 10 : 0);
        }
      }
      if (v >= 12) add(id, v + home, false, u.c, u.r);
    } else if (BATTLE_ACTIVES[id]?.spell && BATTLE_ACTIVES[id].aim === "ally") {
      // an ally spell, as the support is weighed: the share of health and morale it gives back, most to one about to fall
      const S = BATTLE_ACTIVES[id].spell;
      for (const t of friends) {
        if (dist(u, t) > RULES.support.range) continue;
        const g = spellGift(S, t);
        const v = (g.heal / (t.per * t.max)) * 100 * (t.cmd ? 1.3 : 1) + g.morale * 0.4 + (hpShare(t) < 0.35 && g.heal > 0 ? 10 : 0);
        if (v >= 8) add(id, v + home, false, u.c, u.r, t.id);
      }
    } else if (BATTLE_ACTIVES[id]?.spell) creaturePlan({ b, u, foes, friends, cells, place, blowScore }, id, add);
    // last_stand and slip_away are last resorts (`urgentSkill`); buy_them_off is never the code's
  }
  return top;
}
// A creature's active on the plain blow's scale, as `skillPlan` weighs ours: a blow active by its blow (with its own kind
// and factor) and what it leaves behind; the others by the health or morale they take or give.
function creaturePlan({ b, u, foes, friends, cells, place, blowScore }, id, add) {
  const A = Object.prototype.hasOwnProperty.call(CREATURE_ACTIVES, id) ? CREATURE_ACTIVES[id] : BATTLE_ACTIVES[id].spell;
  const C = RULES.creature;
  const at = (c, r) => ({ c, r });
  const home = place(u.c, u.r);
  if (A.raise) {
    const p = raiseTarget(b, u);
    if (p) add(id, 40 + home, true, u.c, u.r);
    return;
  }
  if (A.roar) {
    let v = 0, routs = false;
    for (const x of foes) {
      if (dist(x, u) > A.roar) continue;
      const n = C.roar - Math.max(0, x.wil || 0) * C.roarWil;
      if (n <= 0) continue;
      const r = routsAfter(x, n);
      routs = routs || r;
      v += n * 0.9 + (r ? 30 : 0);
    }
    if (v) add(id, v + home, routs, u.c, u.r);
    return;
  }
  if (A.ring) {
    for (const [c, r] of cells) {
      const ring = foes.filter((x) => dist(x, at(c, r)) === 1);
      if (ring.length < 2) continue;
      const each = withKind(u, A.kind, () => ring.map((x) => blowScore(x, { ...u, c, r }, "strike")));
      add(id, each.reduce((s, x) => s + x.score + (A.morale || 0) * 0.4 * (x.p.hit / 100), 0) * (A.mul || 1) + place(c, r), each.some((x, i) => x.p.lo * (A.mul || 1) >= ring[i].pool), c, r);
    }
    return;
  }
  // what a hit leaves behind (`leaveBehind`), on the blow's scale
  const after = (t, hit) => {
    let v = 0;
    if (A.morale) v += A.morale * 0.4 * hit;
    if (A.push) v += 3 * hit;
    if (A.pin && !t.pinned) v += 6 * hit;
    if (A.venom && !t.venom) v += ((C.venom.dmg * C.venom.rounds) / (t.per * t.max)) * 100 * 0.6 * hit;
    if (A.sunder && (t.armour || 0) > 0) v += 8 * hit;
    return v;
  };
  if (A.burst) {
    for (const [c, r] of cells) {
      const near = foes.filter((x) => dist(x, at(c, r)) <= A.burst);
      if (near.length < 2) continue; // once a battle: not for a lone foe
      const each = withKind(u, A.kind, () => near.map((x) => blowScore(x, { ...u, c, r }, "strike")));
      add(id, each.reduce((s, x, i) => s + x.score * (A.mul || 1) + after(near[i], x.p.hit / 100), 0) + place(c, r), each.some((x, i) => x.p.lo * (A.mul || 1) >= near[i].pool), c, r);
    }
    return;
  }
  const reach = A.reach || 1;
  for (const [c, r] of cells) for (const t of foes) {
    const d = dist(at(c, r), t);
    let from = at(c, r);
    if (d > reach) {
      if (!A.leap || d !== 2) continue;
      const to = lungeCell(b, at(c, r), t);
      if (!to) continue;
      from = at(to[0], to[1]);
    }
    if (!A.blow) {
      // Web: worth most on a foe that would walk next turn to one of this side it can reach, or that is quick
      if (t.pinned || !A.pin) continue;
      const F = RULES.types[t.type];
      const prey = F.range < 3 && friends.some((x) => dist(t, x) > F.range && dist(t, x) <= moveOf(t) + F.range);
      const worth = (prey ? 16 : 0) + (moveOf(t) >= 4 ? 4 : 0) + (F.range >= 3 ? 0 : 4);
      if (worth) add(id, worth + place(c, r), false, c, r, t.id);
      continue;
    }
    const s = withKind(u, A.kind, () => blowScore(t, { ...u, c: from.c, r: from.r }, "strike"));
    const hit = s.p.hit / 100;
    let v = s.score * (A.mul || 1) + after(t, hit);
    if (A.drain) v += (Math.min(u.per * u.count - u.pool, s.p.expected * (A.mul || 1) * A.drain) / (u.per * u.max)) * 100;
    if (A.bolts) for (const x of boltTargets(b, { ...u, c: from.c, r: from.r }, A, t).slice(1)) v += withKind(u, A.kind, () => blowScore(x, { ...u, c: from.c, r: from.r }, "strike")).score * (A.mul || 1);
    if (A.back) v += 4;
    if (A.splash) {
      const others = foes.filter((x) => x.id !== t.id && dist(x, t) === 1);
      if (!others.length && A.fire) v -= 6; // a breath of fire is kept for a clump
      for (const x of others) {
        const o = withKind(u, A.kind, () => blowScore(x, { ...u, c: from.c, r: from.r }, "strike"));
        v += o.score * (A.mul || 1) * A.splash + (A.spread ? after(x, o.p.hit / 100) : 0);
      }
    }
    if (A.fire) v += 3;
    if (A.blaze) v += 6 * foes.filter((x) => x.id !== t.id && dist(x, t) === 1).length;
    add(id, v + place(from.c, from.r), s.decisive, c, r, t.id);
  }
}
// Guard or brace where a perk makes it worth more than this turn's weak blow, from where the figure stands. Bulwark: a
// line figure guards a threatened friend beside it (the wall, while it lasts, when two stand there). Set for charge or
// Long guard: a spear braces against blades on their way in, for a strike back before theirs lands.
function coverPlan({ b, u, T, foes, friends, best, blowScore }) {
  if (best.kills) return null;
  if (hasPerk(u, "bulwark")) {
    // a guard takes about a fifth of what is coming at the guard and the friend it covers; most when that friend could
    // fall to it
    const share = (x) => (Math.min(x.pool, dangerTo(b, x) * 0.2) / (x.per * x.max)) * 100 * (x.cmd ? 1.5 : 1);
    const mates = friends.filter((x) => x.id !== u.id && dist(x, u) === 1 && !x.guard && foes.some((f) => dist(f, x) <= RULES.types[f.type].range))
      .map((x) => ({ x, v: share(x) + (hpShare(x) < 0.5 && dangerTo(b, x) >= x.pool * 0.6 ? 20 : 0) }))
      .sort((p, q) => q.v - p.v);
    if (mates.length && mates[0].v >= 20 && share(u) + mates[0].v + RULES.morale.guard * 0.4 > best.score) return mates.length >= 2 && T.ability === "wall" && u.uses > 0 ? { k: "ability" } : { k: "guard" };
  }
  if (T.ability === "brace" && u.uses > 0 && (hasPerk(u, "set_for_charge") || hasPerk(u, "long_guard"))) {
    // a braced spear strikes the first blade that comes at it, but its guard turns some of them to another target
    const coming = foes.filter((f) => RULES.types[f.type].range < 3 && !f.pinned && dist(f, u) >= 2 && dist(f, u) <= RULES.types[f.type].move + 1);
    const worth = Math.max(0, ...coming.map((f) => blowScore(f, u, "strike").score)) * 0.7 + (hasPerk(u, "set_for_charge") ? 6 : 0) + (hasPerk(u, "long_guard") ? 4 : 0);
    if (coming.length && worth > best.score) return { k: "ability" };
  }
  return null;
}

// One whole turn by code. Returns the events.
export function autoTurn(b) {
  const plan = planTurn(b);
  if (!plan) return [];
  const u = activeUnit(b);
  let events = [];
  if (plan.move) {
    events = act(b, { k: "move", c: plan.move[0], r: plan.move[1] }).events;
    if (activeUnit(b) !== u) return events;
  }
  const done = act(b, plan.action);
  return events.concat(done.ok ? done.events : act(b, { k: "wait" }).events);
}
export function autoBattle(b) {
  if (b.phase === "deploy") {
    autoDeploy(b);
    startBattle(b);
  }
  for (let i = 0; i < 2000 && b.phase === "fight"; i++) autoTurn(b);
  return b;
}

// ---------- setting a battle up ----------
function figure(id, side, type, count, extra) {
  const T = RULES.types[type];
  const x = extra || {};
  const titles = cleanTitles(x.titles);
  const named = { titles };
  const per = Math.max(1, round((T.hp + (x.hpAdd || 0)) * (x.hpMul || 1) * titleNum(named, "hp")));
  return {
    id,
    side,
    type,
    count,
    max: count,
    per,
    pool: Math.max(1, round(per * count * (x.share === undefined ? 1 : clamp(x.share, 0, 1)))),
    pw: x.pw || 1,
    c: -1,
    r: -1,
    morale: clamp((x.cmd ? RULES.morale.cmdStart : RULES.morale.start) + (x.morale || 0) + titleNum(named, "morale"), 1, 100),
    agi: (x.agi || 0) + titleNum(named, "agi"), // Agility points over the start value (a sheet's `unitFromSheet`, a foe's profile)
    ...(x.wil ? { wil: x.wil } : {}), // Will points over the start value: magic resistance (RULES.resist)
    dmg: DAMAGE_KINDS.includes(x.dmg) ? x.dmg : TYPE_DAMAGE[type], // the kind of damage its blows deal
    ...(x.res && Object.keys(x.res).length ? { res: { ...x.res } } : {}), // resistances and weak spots: kind -> level
    init: T.init + (x.cmd ? 2 : 0) + (x.init || 0) + titleNum(named, "init") + ((x.perks || []).includes("quick_draw") ? RULES.perk.quickDraw : 0),
    ...(titles.length ? { titles } : {}),
    ...((x.perks || []).length ? { perks: x.perks } : {}),
    ...(x.skills && Object.keys(x.skills).length ? { skills: { ...x.skills } } : {}),
    ...(x.armour ? { armour: x.armour } : {}),
    aura: x.cmd ? Math.max(0, RULES.morale.aura + (x.aura || 0)) : 0,
    cmd: !!x.cmd,
    hero: !!x.hero,
    beast: x.beast || null,
    ...(x.mv ? { mv: clamp(Math.round(x.mv), 1, 6) } : {}),
    who: x.who || null,
    name: x.name || null,
    ...(x.sex === "f" || x.sex === "m" ? { sex: x.sex } : {}), // a person's sex: the page draws a figurine of it
    guard: false,
    braced: false,
    moved: false,
    uses: RULES.uses[T.ability],
    gone: null,
  };
}

// What a character sheet (land's `party.sheet`, CHARACTER-SHEET section 7) adds to a figure of a type. Reads only
// `sheet.attrs`; a missing sheet or attribute counts as the start value, so it changes nothing.
const STRIKE_ATTR = { line: "mig", spear: "mig", skirm: "mig", arch: "agi", mage: "wil" };
export function unitFromSheet(sheet, type) {
  const S = RULES.sheet;
  const at = (a) => {
    const v = sheet && sheet.attrs ? Number(sheet.attrs[a]) : NaN;
    return Number.isFinite(v) ? clamp(Math.round(v), 1, 10) - S.start : 0;
  };
  return {
    hpAdd: S.hpEnd * at("end"),
    init: S.initAgi * at("agi"),
    agi: at("agi"),
    atkMul: 1 + S.atkStep * at(STRIKE_ATTR[type] || "mig"),
    morale: S.moraleWil * at("wil"),
    wil: at("wil"),
    aura: Math.floor(at("pre") / S.auraPre),
  };
}
export const armourTier = (points) => RULES.armour.tiers.filter((n) => num(points) >= n).length;
// A sheet with the attribute points of what is worn added, within 1 to 10.
function withAttrs(sheet, add) {
  const keys = Object.keys(add || {});
  if (!keys.length) return sheet;
  const attrs = { ...(sheet?.attrs || {}) };
  for (const a of keys) attrs[a] = clamp((Number.isFinite(Number(attrs[a])) ? Number(attrs[a]) : RULES.sheet.start) + num(add[a]), 1, 10);
  return { ...(sheet || {}), attrs };
}
// The attribute points a sheet's injuries and scars take away (land's `woundLoss`, a copy: plugins cannot import each
// other; test/injuries.test.ts keeps them equal), added to what is worn.
export function woundLoss(sheet) {
  const out = {};
  const attrs = ["mig", "agi", "end", "wit", "pre", "wil"];
  for (const x of Array.isArray(sheet?.injuries) ? sheet.injuries : []) if (x && attrs.includes(x.attr)) out[x.attr] = (out[x.attr] || 0) + num(x.n);
  for (const x of Array.isArray(sheet?.scars) ? sheet.scars : []) if (x && attrs.includes(x.attr)) out[x.attr] = (out[x.attr] || 0) + 1;
  return out;
}
function wornAndWounds(sheet, worn) {
  const out = { ...(worn || {}) };
  for (const [a, n] of Object.entries(woundLoss(sheet))) out[a] = num(out[a]) - n;
  return out;
}
// One of ours as the worn gear makes them. A weapon's perks need that weapon in hand: with a sword, no axe-less rule
// changes, and with another weapon the sword's perks rest.
function gearFigure(sheet, worn, bare, cmd) {
  const gear = worn || null;
  const held = gear && Object.prototype.hasOwnProperty.call(GEAR_TYPES, gear.skill) ? gear.skill : null;
  const type = held ? GEAR_TYPES[held] : bare;
  const x = cmd(withAttrs(sheet, wornAndWounds(sheet, gear?.attr)), type);
  if (gear) {
    x.pw *= clamp(num(gear.atk) || 1, 0.5, 2);
    x.armour = armourTier(gear.armour);
  }
  if (held) {
    x.dmg = SKILL_DAMAGE[held];
    x.held = held;
  }
  // a one-handed weapon in the off hand beside a one-handed melee weapon (land's `gearOf` sends it): its
  // strike's share of the main hand's attack and its kind of damage
  if (gear?.off && RULES.types[type].range === 1 && Object.prototype.hasOwnProperty.call(SKILL_DAMAGE, gear.off.skill)) {
    x.off = { mul: clamp(num(gear.off.atk) || 1, 0.5, 2) / clamp(num(gear.atk) || 1, 0.5, 2), dmg: SKILL_DAMAGE[gear.off.skill], skill: gear.off.skill };
  }
  // a school's focus in hand keeps every school's spells and perks: the staff is an Arcana item
  const inHand = (skill) => !Object.prototype.hasOwnProperty.call(GEAR_TYPES, skill) || skill === held || (MAGIC_KINDS.includes(held) && MAGIC_KINDS.includes(skill));
  // Twin blades works with a knife in either hand, as long as there is an off-hand strike
  if (held) x.perks = x.perks.filter((id) => inHand(BATTLE_PERKS[id].skill) || (id === "twin_blades" && !!x.off));
  if (held && x.skills) for (const id of Object.keys(x.skills)) if (!inHand(BATTLE_ACTIVES[id].skill)) delete x.skills[id];
  return { type, x };
}
// What a figure of ours carries beyond its first weapon set (to 436): `off` the off-hand strike, and with more
// sets `held` and `first` the weapon skill in hand now and at the start, (land's `sets`, at most two more) `kits`, what each set
// makes of the figure (`wield` puts one in hand), `kitAt` the one in hand and `bank` the uses of every set's actives.
function armed(unit, first, sheet, sets, bare, cmd) {
  if (first.x.off) unit.off = first.x.off;
  const more = (Array.isArray(sets) ? sets : []).filter((g) => g && typeof g === "object").slice(0, 2);
  if (!more.length) return;
  // only a figure that can switch needs to know what it held first: land marks that weapon in any case
  if (first.x.held) unit.held = first.x.held;
  unit.first = first.x.held || null;
  const all = [first, ...more.map((g) => gearFigure(sheet, g, bare, cmd))];
  unit.bank = {};
  unit.kits = all.map((f, i) => {
    for (const [id, n] of Object.entries(f.x.skills || {})) unit.bank[id] = Math.max(num(unit.bank[id]), num(n));
    return {
      set: i ? clamp(Math.round(num(more[i - 1].set)) || i + 1, 2, 3) : 1,
      type: f.type,
      pw: f.x.pw,
      dmg: DAMAGE_KINDS.includes(f.x.dmg) ? f.x.dmg : TYPE_DAMAGE[f.type],
      armour: f.x.armour || 0,
      perks: [...(f.x.perks || [])],
      skills: Object.keys(f.x.skills || {}),
      held: f.x.held || null,
      off: f.x.off || null,
    };
  });
  unit.kitAt = 0;
}
function withActives(sheet, type) {
  const perks = sheetPerks(sheet, type, true);
  return { perks, skills: sheetActives(sheet, type, perks) };
}
function partyFigures(party) {
  const K = RULES.cmd;
  const m = clamp(1 + K.modStep * (num(party.mod) - 1), K.modMin, K.modMax);
  const cmd = (sheet, type, edge = 0) => {
    const s = unitFromSheet(sheet, type);
    // `edge`: a companion's own weapon ranks, on top of the party's common modifier
    const mm = edge ? clamp(1 + K.modStep * (num(party.mod) + edge - 1), K.modMin, K.modMax) : m;
    return { cmd: true, hpMul: K.hp * mm, pw: K.atk * mm * s.atkMul, hpAdd: s.hpAdd, init: s.init, agi: s.agi, wil: s.wil, morale: s.morale, aura: s.aura, ...withActives(sheet, type) };
  };
  const hero = gearFigure(party.sheet, party.gear, "line", cmd);
  // a party without `hpMax` (a test, the balance script) gets no bonus
  hero.x.hpAdd = (hero.x.hpAdd || 0) + Math.max(0, num(party.hpMax) - K.hpMapBase) * K.hpMapAdd;
  const units = [figure("hero", "us", hero.type, 1, { ...hero.x, titles: party.titles, hero: true, who: "hero", name: party.heroName || null, share: Math.max(0.15, clamp(party.hpShare === undefined ? 1 : party.hpShare, 0, 1)) })];
  armed(units[0], hero, party.sheet, party.sets, "line", cmd);
  // `hp`: the share of health a companion still has (land's `party.mates`); one without it is whole
  (party.companions || []).slice(0, 4).forEach((x, i) => {
    // their gear works as the hero's does; with no weapon on them they fight with their own, as their type
    const own = gearFigure(x.sheet, x.gear, x.type, (sheet, type) => cmd(sheet, type, num(x.edge)));
    own.x.hpAdd = (own.x.hpAdd || 0) + Math.max(0, num(x.hpMax) - K.hpMapBase) * K.hpMapAdd;
    units.push(figure(`ally${i + 1}`, "us", own.type, 1, { ...own.x, titles: x.titles, who: x.who, name: x.name, sex: x.sex, ...(x.hp === undefined ? {} : { share: Math.max(0.15, clamp(x.hp, 0, 1)) }) }));
    armed(units[units.length - 1], own, x.sheet, x.sets, x.type, (sheet, type) => cmd(sheet, type, num(x.edge)));
  });
  // Drill from any of ours: the others move sooner (a companion's Drill worked only on the hero's figure before).
  const driller = units.find((u) => hasPerk(u, "drill"));
  if (driller) for (const ally of units) if (ally !== driller) ally.init += RULES.perk.drill;
  return units;
}

// A figure with a share of its side's health and attack. A type keeps its own character: more or less of both than
// the average man.
function shareOf(id, side, type, count, hp, atk, extra) {
  const T = RULES.types[type];
  const men = RULES.foe.men;
  const per = Math.max(1, round((hp * (T.hp / men.hp)) / count));
  const pw = atk / (men.atk * Math.pow(count, RULES.countPow));
  return figure(id, side, type, count, { ...(extra || {}), hpMul: per / T.hp, pw });
}

// Counted encounters use individual fighters, independent of the number in the group.
// A "beasts" meeting by family: what the many are and what the big one among them is.
// The land plugin sends the pack's creatures with their multipliers (CREATURES there); a meeting without them, from a save
// or a test, is built from this list of names with every multiplier 1.
const FAMILY = { wolves: ["wolf", "bear"], boars: ["boar", "boar"], vermin: ["vermin", "vermin"], dead: ["dead", "dead"], monsters: ["monster", "monster"],
  goblins: ["goblin", "goblin-chief"], spiders: ["spider", "spider-queen"], orcs: ["orc", "orc-chief"], golems: ["golem", "golem-big"], folk: ["folk", "folk-big"], mythic: ["mythic", "mythic-big"] };
// How many cells each creature walks in a turn, by its nature (the dead ran as far as wolves).
// Keyed by the creature ids of land's CREATURES; an id not here walks as its figure type does. Hunters and spiders are
// quick, chargers and spirits a little quicker than a man (3), the heavy and the dead slower. The bear keeps the 3 it
// had as the pack's big one: at 4 a wolf pack of strength 6 went from 60% won to 47% (simulate-battle).
export const BEAST_MOVE = {
  wolf: 5, bear: 3, boar: 4, vermin: 4, dead: 2, monster: 3, goblin: 4, "goblin-chief": 3, spider: 5, "spider-queen": 3,
  orc: 3, "orc-chief": 3, golem: 2, "golem-big": 2, folk: 4, "folk-big": 3, mythic: 4, "mythic-big": 4,
};
const paceOf = (id) => (Object.prototype.hasOwnProperty.call(BEAST_MOVE, id) ? BEAST_MOVE[id] : 0);
const kin = (foe) => (foe.creatures ? [foe.creatures.many.id, foe.creatures.big.id] : FAMILY[foe.family] || FAMILY.wolves);
// A creature's numbers as land sends them (CREATURES there), clamped so that no entry can break the fight:
// `hp` and `atk` multiply its share (land works them out from Endurance and Might), `attrs` give its Agility and Will
// points over 3, `armour` is a tier of RULES.armour and `resist` levels on DAMAGE_KINDS (-1 to 2). A meeting without
// them (a save from before, a test) is the plain creature of before.
const profileOf = (foe, which) => {
  const c = (foe.creatures && foe.creatures[which]) || {};
  const at = (a) => {
    const v = Number(c.attrs && c.attrs[a]);
    return Number.isFinite(v) ? clamp(Math.round(v), 1, 10) - RULES.sheet.start : 0;
  };
  const res = {};
  if (c.resist && typeof c.resist === "object") for (const k of DAMAGE_KINDS) {
    const v = Math.round(num(c.resist[k]));
    if (v) res[k] = clamp(v, -1, 2);
  }
  const cost = Object.keys(creatureActives(c.skills)).reduce((n, id) => n + (num(activeOf(id).cost) || 0), 0);
  return { hp: clamp((num(c.hp) || 1) * (1 - Math.min(0.3, cost)), 0.6, 1.6), atk: clamp(num(c.atk) || 1, 0.6, 1.6), agi: at("agi"), wil: at("wil"), armour: clamp(Math.round(num(c.armour)), 0, RULES.armour.cut.length - 1), res, skills: creatureActives(c.skills) };
};
// What a profile adds to a figure: Agility moves the hit chance both ways and the initiative, Will the morale (as a
// sheet's do, `unitFromSheet`) and the magic resistance.
const profileExtra = (p) => ({ agi: p.agi, init: p.agi * RULES.sheet.initAgi, wil: p.wil, morale: p.wil * RULES.sheet.moraleWil, ...(p.armour ? { armour: p.armour } : {}), res: p.res, ...(p.skills && Object.keys(p.skills).length ? { skills: { ...p.skills } } : {}) });
// A band's men: the armour tier their band's strength buys, a step up for the line and down for archers and
// skirmishers (the leader's own step, `armourLeader`, is none for now: more made strong bands too hard), and a little
// Agility and Will by type.
export function bandArmour(strength, type, leader) {
  const F = RULES.foe;
  const base = F.armourAt.filter((n) => clamp(strength, 1, 12) >= n).length;
  return clamp(base + (F.armourType[type] || 0) + (leader ? F.armourLeader : 0), 0, RULES.armour.cut.length - 1);
}
// The active a band's squad or leader uses from its strength (`RULES.foe.skills`), as id -> uses, or none.
export function bandActives(strength, type, leader) {
  const row = RULES.foe.skills[leader ? "leader" : type];
  return row && clamp(strength, 1, 12) >= row[1] ? creatureActives([row[0]]) : {};
}
function manExtra(strength, type, leader, skilled) {
  const F = RULES.foe;
  const agi = F.agi[type] || 0;
  const wil = (F.wil[type] || 0) + (leader ? F.leaderWil : 0);
  const armour = bandArmour(strength, type, leader);
  const skills = skilled ? bandActives(strength, type, leader) : {};
  return { agi, init: agi * RULES.sheet.initAgi, ...(wil ? { wil, morale: wil * RULES.sheet.moraleWil } : {}), ...(armour ? { armour } : {}), ...(Object.keys(skills).length ? { skills } : {}) };
}
// The animals that the Beast lore perk knows; people, spirits, constructs and legends are not among them.
const ANIMAL_BEASTS = ["wolf", "bear", "boar", "vermin", "spider", "spider-queen"];
function smallFigures(foe) {
  const beast = foe.kind === "beasts";
  const type = beast ? "skirm" : "line";
  const stats = RULES.smallFoe[beast ? "beasts" : "band"];
  const k = 1 + RULES.smallFoe.strStep * (clamp(foe.strength || 4, 1, 12) - 4);
  const count = Math.round(clamp(foe.count, 1, 3));
  const m = beast ? profileOf(foe, "many") : { hp: 1, atk: 1 };
  const strength = clamp(foe.strength || 4, 1, 12);
  return Array.from({ length: count }, (_, i) => figure(`foe${i + 1}`, "them", type, 1, {
    hpMul: stats.hp * k * m.hp / RULES.types[type].hp,
    pw: stats.atk * k * m.atk / RULES.types[type].atk,
    ...(beast ? { beast: kin(foe)[0], mv: paceOf(kin(foe)[0]), ...profileExtra(m) } : manExtra(strength, type, false)),
  }));
}

// The band's men as figures: a leader (five men and more) and up to three squads.
function bandFigures(foe, r) {
  const F = RULES.foe;
  const size = Math.max(2, Math.min(60, round(num(foe.size) || 6)));
  const k = (1 + F.strStep * (clamp(foe.strength || 6, 1, 12) - 6)) * Math.pow(size / F.sizeBase, F.sizePow);
  const hp = F.hp * k;
  const atk = F.atk * k;
  const led = size >= 5;
  const men = led ? size - 1 : size;
  const squads = Math.min(men, 3);
  const rest = led ? 1 - F.leader : 1;
  const units = [];
  const strength = clamp(foe.strength || 6, 1, 12);
  if (led) units.push(shareOf("foe0", "them", "line", 1, hp * F.leader, atk * F.leader, { cmd: true, name: foe.leaderName || null, titles: foe.titles, ...manExtra(strength, "line", true, true) }));
  const order = r() < 0.5 ? ["line", "arch", "skirm", "spear"] : ["spear", "skirm", "arch", "line"];
  for (let i = 0; i < squads; i++) {
    const n = Math.floor(men / squads) + (i < men % squads ? 1 : 0);
    units.push(shareOf(`foe${i + 1}`, "them", order[i], n, (hp * rest * n) / men, (atk * rest * n) / men, manExtra(strength, order[i], false, true)));
  }
  return units;
}
function beastFigures(foe) {
  const B = RULES.beast;
  const str = clamp(foe.strength || 4, 1, 12);
  const k = 1 + B.strStep * (str - 6);
  const [many, big] = kin(foe);
  const led = str >= 6;
  const pack = str <= 4 ? 3 : led ? 3 : 4;
  const rest = led ? 1 - B.bear : 1;
  const units = [];
  const mb = profileOf(foe, "big"), mm = profileOf(foe, "many");
  if (led) units.push(shareOf("foe0", "them", "line", 1, B.hp * k * B.bear * mb.hp, B.atk * k * B.bear * mb.atk, { beast: big, mv: paceOf(big), titles: foe.titles, ...(foe.leaderName ? { name: foe.leaderName } : {}), ...profileExtra(mb) }));
  for (let i = 0; i < pack; i++) units.push(shareOf(`foe${i + 1}`, "them", "skirm", 1, (B.hp * k * rest * mm.hp) / pack, (B.atk * k * rest * mm.atk) / pack, { beast: many, mv: paceOf(many), ...profileExtra(mm) }));
  return units;
}

// A foe figure's level and its own roll: `RULES.level`. The roll is seeded by the
// battle and the figure, so the same fight after a reload has the same foes; 2d6 - 7 over 5 is -1 to 1, mostly near 0.
function tuneFoes(units, foe, seed) {
  const V = RULES.level;
  const lv = clamp(Math.round(num(foe.level) || 1), 1, V.max) - 1;
  for (const u of units) {
    if (u.side !== "them") continue;
    const r = rng(seed, "vary", u.id);
    const die = () => 1 + Math.floor(r() * 6);
    const roll = () => (die() + die() - 7) / 5;
    const hp = 1 + V.vary.hp * roll();
    const atk = 1 + V.vary.rest * roll();
    // the roll first, then the level on top of it, rounded up
    const rolled = Math.max(1, round(u.per * hp));
    const per = rolled + (lv ? Math.ceil(rolled * V.hp * lv) : 0);
    u.pool = Math.max(1, round((u.pool * per) / u.per));
    u.per = per;
    u.pw = u.pw * atk * (1 + V.rest * lv);
    if (lv) {
      u.morale = clamp(u.morale + Math.ceil(u.morale * V.rest * lv), 1, 100);
      u.level = lv + 1;
    }
  }
}

function patch(r, n, lo, hi) {
  const out = [key(lo + Math.floor(r() * (hi - lo + 1)), Math.floor(r() * RULES.rows))];
  for (let i = 0; i < 40 && out.length < n; i++) {
    const [c, row] = unkey(out[Math.floor(r() * out.length)]);
    const [nc, nr] = neighbours(c, row)[Math.floor(r() * 6)];
    if (inBoard(nc, nr) && !out.includes(key(nc, nr))) out.push(key(nc, nr));
  }
  return out;
}
// The ground of the map cell the encounter is on. `ground` is land's terrain letter.
function board(ground, opts, r) {
  const rows = Array.from({ length: RULES.rows }, () => Array.from({ length: RULES.cols }, () => "p"));
  const paint = (ch, cells) => {
    for (const k of cells) {
      const [c, row] = unkey(k);
      rows[row][c] = ch;
    }
  };
  // A room of a dungeon: bare stone floor with pillars and rubble where the sides meet, mud in a sewer, a brazier
  // lit in a boss room. No trees and no hills: the walls of the room are the edge of the board.
  if (opts.dungeon) {
    const theme = String(opts.dungeon.theme || "ruin");
    const blockers = {};
    const put = (kind, n, lo, hi) => {
      for (let i = 0, done = 0; i < 40 && done < n; i++) {
        const c = lo + Math.floor(r() * (hi - lo + 1));
        const row = Math.floor(r() * RULES.rows);
        if (blockers[key(c, row)]) continue;
        blockers[key(c, row)] = kind;
        done++;
      }
    };
    put("wall", opts.dungeon.boss ? 4 : 2 + Math.floor(r() * 2), 3, 5); // pillars
    put("rock", theme === "cave" ? 3 : 1 + Math.floor(r() * 2), 3, 5); // rubble
    if (opts.dungeon.boss) put("fire", 1, 4, 5);
    const mud = theme === "sewer" ? patch(r, 7, 3, 5).filter((k) => !blockers[k]) : [];
    return { terrain: rows.map((row) => row.join("")), blockers, mud, holy: [] };
  }
  const forest = ground === "f" ? 4 : ground === "." || ground === "s" ? 1 : 1;
  const hills = ground === "h" || ground === "m" ? 3 : ground === "f" ? 0 : 1;
  for (let i = 0; i < forest; i++) paint("f", patch(r, ground === "f" ? 6 : 4, 1, 7));
  for (let i = 0; i < hills; i++) paint("h", patch(r, 5, 2, 8));
  const blockers = {};
  const place = (kind, n, lo, hi) => {
    for (let i = 0, put = 0; i < 40 && put < n; i++) {
      const c = lo + Math.floor(r() * (hi - lo + 1));
      const row = Math.floor(r() * RULES.rows);
      if (blockers[key(c, row)]) continue;
      blockers[key(c, row)] = kind;
      put++;
    }
  };
  if (opts.raid) {
    place("fire", 2, 3, 5);
    place("wall", 2, 3, 4);
  } else if (opts.town) place("house", 4 + Math.floor(r() * 2), 3, 6); // a fight in a settlement: its houses
  else place("rock", ground === "m" ? 4 : 1 + Math.floor(r() * 3), 3, 5);
  const wet = ground === "s" || opts.river || r() < 0.3;
  const mud = wet ? patch(r, ground === "s" ? 8 : 4, 3, 5).filter((k) => !blockers[k]) : [];
  const holy = r() < 0.15 ? patch(r, 3, 1, 3).filter((k) => !blockers[k] && !mud.includes(k)) : [];
  return { terrain: rows.map((row) => row.join("")), blockers, mud, holy };
}

const OWN_SPOTS = [[2, 3], [1, 4], [1, 2], [2, 2], [2, 4], [1, 3], [0, 3], [0, 2], [0, 4], [2, 1], [1, 1], [2, 5]];
const FOE_SPOTS = {
  line: [[6, 3], [6, 2], [6, 4], [7, 3]],
  spear: [[6, 2], [6, 4], [6, 3], [7, 2]],
  arch: [[7, 4], [7, 1], [8, 3], [7, 3]],
  mage: [[8, 3], [7, 3], [8, 2], [8, 4]],
  skirm: [[6, 5], [6, 1], [6, 0], [7, 5], [6, 6], [7, 0]],
};
const freeSpot = (b, spots) => spots.find(([c, r]) => !b.blockers[key(c, r)] && !unitAt(b, c, r));
const anywhere = (from, to) => {
  const out = [];
  for (let c = from; c <= to; c++) for (let r = 0; r < RULES.rows; r++) out.push([c, r]);
  return out;
};

// A foe's leader may wear a title: drawn by the battle's seed, only where there is a leader and from the
// strength `RULES.title.foe.from`, so a low fight is never a surprise. A small group (`count`) has no leader.
function foeTitles(seed, foe) {
  const F = RULES.title.foe;
  const strength = clamp(foe.strength || (foe.kind === "beasts" ? 4 : 6), 1, 12);
  const led = foe.kind === "beasts" ? strength >= 6 : num(foe.size || 6) >= 5;
  if (foe.count > 0 || !led) return [];
  const r = rng(seed, "title");
  if (foe.kind === "beasts" && foe.named) return ["named", F.named[Math.floor(r() * F.named.length)]];
  if (strength < F.from) return [];
  if (r() >= F.chance) return [];
  const list = F[foe.kind === "beasts" ? "beasts" : "band"];
  return [list[Math.floor(r() * list.length)]];
}
// opts: { seed, ground, river, raid, town (houses in the way), dungeon: { theme, boss }, foe: { kind: "band" | "beasts", size, count, strength, leaderName, sheets? },
//         party: { mod, hpShare, hpMax (map health, adds to the hero's), heroName, sheet, gear: { skill, atk, armour, attr }, companions: [{ who, name, sex, type, sheet }] }, deploy }
export function createBattle(opts) {
  const seed = String(opts.seed || "battle");
  const r = rng(seed, "setup");
  const ground = board(opts.ground || ".", opts, r);
  const foe = { ...(opts.foe || { kind: "band", size: 6, strength: 6 }) };
  foe.titles = foeTitles(seed, foe);
  const b = {
    v: 1,
    seed,
    rngN: 0,
    phase: "deploy",
    ...ground,
    dungeon: opts.dungeon ? { theme: String(opts.dungeon.theme || "ruin").slice(0, 12), boss: !!opts.dungeon.boss } : null, // a room of a dungeon: the screen tints the ground till the stone atlas is cut
    // what each of ours can drink in this fight (`who`: a companion's, none: the hero's), and what was drunk (land takes
    // it off the belt afterwards)
    belt: [...(opts.party?.belt || []).slice(0, 3), ...(opts.party?.companions || []).slice(0, 3).flatMap((c) => (c?.belt || []).slice(0, 3))]
      .filter((x) => x && x.heal > 0).map((x) => ({ id: String(x.id), base: String(x.base), heal: clamp(x.heal, 0, 1), ...(x.who ? { who: String(x.who) } : {}) })),
    drunk: [],
    // the creatures the party knows in full (land's field book): its blows at them hit harder
    known: (Array.isArray(opts.party?.known) ? opts.party.known : []).slice(0, 60).filter((x) => typeof x === "string" && /^[a-z][a-z-]{0,23}$/.test(x)),
    units: [...partyFigures(opts.party || {}), ...(foe.count > 0 ? smallFigures(foe) : foe.kind === "beasts" ? beastFigures(foe) : bandFigures(foe, r))],
    order: [],
    turn: 0,
    round: 1,
    winner: null,
    fled: false,
    // land: a fight at night, a fight the party starts unseen (stepping in against prowlers), the purse for Buy them off
    ...(opts.night ? { night: true } : {}),
    ...(opts.ambush ? { ambush: "us" } : {}),
    ...(num(opts.party?.purse) > 0 ? { purse: Math.floor(num(opts.party.purse)) } : {}),
  };
  tuneFoes(b.units, foe, seed);
  // Named foe sheets are optional; without them the generated foes keep their existing numbers.
  if (foe.sheets && typeof foe.sheets === "object") {
    for (const u of b.units.filter((x) => x.side === "them")) {
      const perks = sheetPerks(foe.sheets[u.id], u.type, u.cmd);
      if (perks.length) u.perks = perks;
      // and its learned actives, which the code uses as it does ours
      const skills = sheetActives(foe.sheets[u.id], u.type, perks);
      if (Object.keys(skills).length) u.skills = { ...(u.skills || {}), ...skills };
      const own = unitFromSheet(foe.sheets[u.id], u.type);
      u.agi = own.agi; // a named foe's Agility counts for the hit chance too, and its Will against spells
      if (own.wil) u.wil = own.wil;
      else delete u.wil;
      if (perks.includes("quick_draw")) u.init += RULES.perk.quickDraw;
    }
    if (b.units.some((x) => x.side === "them" && x.cmd && hasPerk(x, "drill"))) {
      for (const u of b.units.filter((x) => x.side === "them" && !x.cmd)) u.init += RULES.perk.drill;
    }
  }
  // whom a slayer's title knows: a pack by its family, a band as men
  for (const u of b.units.filter((x) => x.side === "them")) u.fam = foe.kind === "beasts" ? (/^[a-z]{2,12}$/.test(String(foe.family)) ? String(foe.family) : "wolves") : "men";
  // the own zone is kept clear of blockers where the code stands people
  for (const [c, row] of OWN_SPOTS) delete b.blockers[key(c, row)];
  for (const u of b.units.filter((x) => x.side === "them")) {
    const spot = freeSpot(b, FOE_SPOTS[u.type]) || freeSpot(b, anywhere(6, 8));
    delete b.blockers[key(spot[0], spot[1])];
    u.c = spot[0];
    u.r = spot[1];
  }
  if (opts.deploy === false) {
    autoDeploy(b);
    startBattle(b);
  }
  return b;
}

export const inZone = (b, c, r) => c >= 0 && c < RULES.zone && r >= 0 && r < RULES.rows && !b.blockers[key(c, r)];
export function deploy(b, id, c, r) {
  const u = unitById(b, id);
  if (b.phase !== "deploy" || !u || u.side !== "us" || !inZone(b, c, r)) return false;
  const other = unitAt(b, c, r);
  if (other && other.id !== id) {
    // two own figures swap their places
    other.c = u.c;
    other.r = u.r;
  }
  u.c = c;
  u.r = r;
  return true;
}
export function autoDeploy(b) {
  const spots = { line: OWN_SPOTS, spear: OWN_SPOTS, skirm: [[2, 5], [2, 1], ...OWN_SPOTS], arch: [[1, 4], [1, 2], [0, 3], ...OWN_SPOTS], mage: [[1, 2], [0, 3], [1, 4], ...OWN_SPOTS] };
  for (const u of b.units) {
    if (u.side !== "us" || u.c >= 0) continue;
    const spot = freeSpot(b, spots[u.type]) || freeSpot(b, anywhere(0, RULES.zone - 1));
    u.c = spot[0];
    u.r = spot[1];
  }
}
export function startBattle(b) {
  if (b.phase !== "deploy" || b.units.some((u) => u.c < 0)) return false;
  const tie = {};
  for (const u of b.units) tie[u.id] = rng(b.seed, "init", u.id)();
  b.order = b.units.slice().sort((x, y) => y.init - x.init || tie[x.id] - tie[y.id]).map((u) => u.id);
  b.phase = "fight";
  b.turn = 0;
  b.round = 1;
  // Ambusher: a foe caught unseen loses its first turn
  if (b.ambush === "us" && standing(b, "us").some((u) => hasPerk(u, "ambusher"))) for (const u of standing(b, "them")) u.surprised = true;
  const first = b.order.findIndex((id) => !unitById(b, id).surprised);
  for (let i = 0; i < first; i++) delete unitById(b, b.order[i]).surprised;
  b.turn = Math.max(0, first);
  startTurn(b, unitById(b, b.order[b.turn]), []);
  return true;
}

// What the world takes from a finished battle: land's four outcomes and what is left of the hero.
export function outcomeOf(b) {
  const hero = unitById(b, "hero");
  const left = hero.gone === "fell" ? 0 : clamp(hero.pool / hero.per, 0, 1);
  const drunk = b.drunk && b.drunk.length ? { drunk: [...b.drunk] } : {};
  const paid = b.paid ? { paid: b.paid } : {}; // coins Buy them off gave away
  // the share of health each companion has left, for the world to keep their wounds
  const mates = b.units.filter((u) => u.side === "us" && u.who && u.who !== "hero");
  const allies = mates.length ? { allies: Object.fromEntries(mates.map((u) => [u.who, u.gone === "fell" ? 0 : clamp(u.pool / (u.per * u.max), 0, 1)])) } : {};
  // the named figures of ours that fell, for land's injury rolls: `cover` a shield was beside them, `pulled` they stood
  // up again (Pull them back)
  const fell = b.units.filter((u) => u.side === "us" && u.who && u.fell);
  const fallen = fell.length ? { fallen: Object.fromEntries(fell.map((u) => [u.who, { ...(u.covered ? { cover: true } : {}), ...(u.pulled ? { pulled: true } : {}) }])) } : {};
  // the creatures' actives the party saw used, for the field book
  const seen = b.seen && Object.keys(b.seen).length ? { seen: Object.fromEntries(Object.entries(b.seen).map(([id, list]) => [id, [...list]])) } : {};
  // the weapons of ours that struck besides the one held at the start (to 436), for land's training marks
  const users = b.units.filter((u) => u.side === "us" && u.who && u.used && u.used.length);
  const used = users.length ? { used: Object.fromEntries(users.map((u) => [u.who, [...u.used]])) } : {};
  if (b.winner === "us") {
    const clean = left > 0.6 && b.units.every((u) => u.side !== "us" || (u.gone !== "fell" && !u.fell));
    return { band: clean ? "full" : "yesbut", hero: left, fled: false, ...allies, ...fallen, ...drunk, ...paid, ...seen, ...used };
  }
  return { band: b.fled ? "nobut" : "miss", hero: left, fled: !!b.fled, ...allies, ...fallen, ...drunk, ...paid, ...seen, ...used };
}

// ---------- the routes: pictures of the party's figures ----------
// An avatar is a picture. A miniature is a picture, or the name of a figurine of the app's own ("us-arch:2").
const MINI = /^us-(hero|line|spear|arch|mage|skirm|folk):\d{1,2}$/;
const SAVE_ID = /^[a-z][a-z0-9]{0,19}$/;
const WHO = /^[a-z][a-z0-9]{0,15}$/;
export const PICTURE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const PICTURE_MAX = 60000; // characters: a 168x246 JPEG is about 15,000
const PICTURES_MAX = 24;
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const bad = (status, error) => ({ status, json: { error } });

// GET /battle/<save>/portraits -> { portraits: { <who>: "data:image/..." | "" }, minis: { <who>: "data:..." |
// "us-arch:2" } }. PUT { who, data: "data:..." | "" | null } sets the avatar, PUT { who, mini: "data:..." | "us-..." |
// null } the miniature; null (and "" for an avatar) goes back to the app's own.
export function handleRoute(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  const m = /^\/battle\/([^/]+)\/portraits$/.exec(path);
  if (!m) return null;
  const id = m[1];
  if (!SAVE_ID.test(id)) return bad(400, "bad save id");
  if (!readJson(host, `saves/${id}/state.json`)) return bad(404, "no such world");
  const file = `saves/${id}/portraits.json`;
  const miniFile = `saves/${id}/minis.json`;
  const portraits = readJson(host, file) || {};
  const minis = readJson(host, miniFile) || {};
  if (req.method === "GET") return { status: 200, json: { portraits, minis } };
  if (req.method !== "PUT") return bad(405, "method not allowed");
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const who = body.who;
  if (typeof who !== "string" || !WHO.test(who)) return bad(400, "bad figure");
  const mini = body.mini !== undefined;
  const store = mini ? minis : portraits;
  const data = mini ? body.mini : body.data;
  if (data === null) delete store[who];
  else {
    const picture = typeof data === "string" && data.length <= PICTURE_MAX && PICTURE.test(data);
    if (!(picture || (typeof data === "string" && (mini ? MINI.test(data) : data === "")))) return bad(400, "bad picture");
    if (!(who in store) && Object.keys(store).length >= PICTURES_MAX) return bad(409, "too many pictures");
    store[who] = data;
  }
  host.fs.write(mini ? miniFile : file, JSON.stringify(store));
  return { status: 200, json: { portraits, minis } };
}
