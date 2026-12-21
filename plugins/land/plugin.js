// Freemarch, the land plugin: the world of the first slice (direction 2, task 001) as code.
// One province on a hidden terrain grid, a party that walks it, one NPC band that lives on its own, a guild
// board, people as records. No prose from a model and no model call: every name and sentence here is a plain
// fallback made by code, and the `voice` plugin may overlay better words (it never changes a number).
//
// Everything that decides something is a pure function of the state, the grid and a seed, so the page can run
// `advance` itself (the clock lives in the page, see the design notes section 2) and the headless run, the tests
// and the sandbox all play the same world. `advance` moves the world in fixed 5-minute substeps, so one call of
// 600 minutes equals 120 calls of 5 (a test).
//
// Sandbox rules (the engine's QuickJS worker): no imports, no Unicode property escapes, no clock and no random
// calls in the rules: randomness is `rng(seed, ...keys)`. This file is also imported by the page's bundle.
//
// Copied shapes (plugins cannot import each other, so reused functions are copies):
// - the soul's shape, the event vocabulary (`EVENTS`, a part of `EVENT_ROWS`) and the physics of one event (`band`,
//   `tilt`, `stageOf`, `stageFactor`, `roundStep`, the shyness brake and the step caps of `settleDisposition`):
//   Molfar.Vertep-Roleplay `plugins/relations/plugin.js` at 1e6a941a; the profile's section names and limits:
//   `src/lib/profile.ts` and `plugins/profile/plugin.js` (`SHAPE`, `TEXT_MAX`, `LIST_MAX`, `ITEM_MAX`) at 1e6a941a.
// - seeded hash and `rng`, the 2d6 four bands (`bandOf`): this repository, `plugins/realm/plugin.js`
//   (itself from Roleplay `plugins/world/plugin.js`, `rollFate` and `diceOutcome`).

export const BANDS = ["miss", "nobut", "yesbut", "full"];
export const KINDS = ["town", "village", "castle", "fortress", "ruins", "dungeon", "camp"];
export const TRAITS = ["greedy", "honest", "proud", "fearful", "cunning", "kind", "stubborn", "bitter", "jovial", "devout", "curious", "cold"];

// Every number that shapes the world sits here.
export const RULES = {
  w: 64,
  h: 40,
  cellKm: 5,
  substep: 5, // world minutes; `advance` only ever moves whole substeps
  // World minutes per real second at speed 0 (pause), 1, 2, 3. 30 days passed in 10 real minutes and
  // no day felt like one; the normal speed is now about a real minute a day (a median leg between settlements is one
  // day), the other two are the speed-ups, and a rest runs at the pace the player chose. Still too
  // fast; 1x went from 24 to 16 (a day in 1.5 real minutes, a median leg in about 1.6) and the clock on the screen
  // moves in `clockStep` minutes, so its digits no longer race (15 then; 5 since then).
  speeds: [0, 16, 96, 360],
  clockStep: 5, // minutes: the clock shown on the screen moves in these steps (the world still runs in substeps)
  clockSteps: [5, 5, 10, 15], // the same by speed: 2x shows 10 minutes, 3x 15, so the digits do not race
  maxAdvance: 1440, // minutes one call may move
  nightStart: 21,
  nightEnd: 5,
  nightMul: 1.4,
  nightDanger: 2,
  restHours: { inn: 8, camp: 16 },
  restUnitScale: 32,
  livingPrices: { rough: 3, modest: 15, comfortable: 45 },
  livingRestMul: { rough: 2, modest: 1, comfortable: 0.5 },
  livingWeekDays: 7,
  livingWarnDays: 2, // hours of that rest that heal a full health bar (a full inn night heals fully, a camp half)
  raidLoot: 10, // coins the village pays a party that beats the raiders
  raidHide: { chance: 0.5, frac: 0.2 }, // hiding from a raid: the chance to lose this share of the purse
  campDanger: 0.5,
  // Travel stamina and the evening meal. Every number is a first guess, to be tuned in play.
  // Stamina drains by the world minutes walked (so every playback speed costs the same), 7 an hour: empty after about
  // 14 hours of march, which a day's leg between two settlements (median 1.04 days) reaches once. At `warn` the page
  // says so; at zero the march is slower and the road more dangerous, but never stopped. Rest restores it by the hour:
  // `restHours` is the hours a full bar takes. Hunger (no supper, or a failed hunt) halves the recovery of both bars
  // and drains stamina faster, until the next meal; a settlement table (the weekly living) always feeds.
  stamina: { max: 100, walkHour: 6, nightMul: 1.2, hungryMul: 1.3, warn: 30, spentMarch: 0.7, spentDanger: 1.5, restHours: { inn: 6, camp: 9 }, idleHours: 30,
    // A fed night that filled the bar to `restedAt` makes the next march cost `restedMul`. Walking on
    // past zero runs the bar down to -max; every `overStep` of that takes `overTrust` from each companion's trust, and at
    // -max the party stops and cannot march until its strength is back above zero.
    restedMul: 0.75, restedAt: 0.9, overStep: 20, overTrust: 2 },
  // The camp scene (reworked): every person of the party (the hero and the companions) does at most
  // one job at the camp, and a person does one job only; a hero alone picks one of the four. `watch`: guard duty, the camp
  // is met less often but the party sleeps less; `tent`: bedding, both bars come back faster; `pot`: a cook turns a fed
  // supper into a hot stew, for a little stamina; `hunt`: that person goes after supper (their survival skill and the ground
  // decide). The fire is where the party sits and talks. Items are not laid out any more. `whetstone`:
  // the party's own grinding wheel, bought once from a smith for `price`; the person at it sharpens the most worn weapon
  // the party wears by `perHour` every hour of the camp, up to `cap` of its condition. A broken one (0) needs a smith.
  camp: {
    jobs: { watch: { danger: 0.6, sta: 0.9 }, tent: { hp: 1.15, sta: 1.15 }, pot: { stew: 10 }, hunt: {}, whetstone: { perHour: 5, cap: 75, price: 12, trades: ["smith"] } },
  },
  food: {
    starveHours: 30, // hours on the road since the last meal before hunger comes by itself
    hungryRest: 0.5, // share of the rest's recovery while hungry
    // `game`: the chance that a good hunt brings down more than the party can eat, and a ration is left in the bag
    hunt: { base: 0.4, perRank: 0.1, wild: 0.05, forager: 0.1, min: 0.1, max: 0.9, cost: 6, game: 0.3, terrain: { ".": 0.05, f: 0.15, h: 0, s: -0.1, m: -0.15, "^": -0.2 } },
  },
  // Party rations: bought at an inn or a tavern of a town or a village for `price` coins each, the
  // same everywhere. Each person of the party (the hero and every companion travelling along) eats one a day: a camp
  // supper eats the party's day of rations, and on the road a day comes due `every` hours after the last meal. A day at a
  // settlement's table eats none (the weekly living pays it), and neither does a supper the hunter brought in. The party
  // carries `perHead` rations a person and a cart `cart` more. Short of rations, a Provisions item of the bag counts as
  // one; what is left is eaten and the party goes hungry. The page warns when what is left covers fewer than `low` days.
  // A new hero starts with `start`. First guesses, to be tuned in play.
  rations: { price: 2, every: 24, perHead: 10, cart: 60, start: 3, low: 2 },
  // Odd jobs in a settlement: once a world day the party works a stint for a smith, a merchant, an
  // innkeeper, a priest or a porter, `hours` long, started between `open[0]` and `open[1]` o'clock. 2d6 + the job's skill
  // rank picks the band: a miss pays nothing, the others pay coins from `pay`. Asking for more adds `ask.mod` and the
  // Haggling rank to the roll and multiplies the pay by `ask.times`. The job's skill gets a mark either way (Haggling
  // too when asking). The skills: Smithing has no rule yet, so the smith's hammer trains Maces and hammers.
  work: { hours: 6, open: [6, 14], pay: { nobut: [4, 5], yesbut: [6, 8], full: [9, 10] }, ask: { mod: -1, times: 1.5 }, jobs: { smith: "maces", merchant: "haggling", innkeeper: "oratory", priest: "healing", porter: "survival" } },
  // which wild things a "beasts" meeting is. The families differ in figures and words only: the fight's numbers are one.
  // `dead` is the chance of the walking dead at night; `packs` is [lowest strength, highest, weight] of every other pack.
  // The field book's creatures (the design notes section 4): the wins a level needs, by the creature's
  // rank (F and E / D and C / B and up), for Known, Studied and Full; the Bestiary skill takes `skillCut` off each per
  // `skillStep` ranks, never below one. First guesses, not measured.
  book: { wins: { low: [2, 5, 10], mid: [2, 4, 7], high: [1, 2, 3] }, skillStep: 2, skillCut: 1, groundMax: 7 },
  // Titles (the design notes): the counts a title needs, how many one figure wears at once, and what the
  // first ones do outside a battle (the battle's own numbers sit in the battle plugin's `RULES.title`). First guesses.
  // `coward`: fled at least that often, and more than half as often as won; `unbroken`: won that often, never fled.
  // titles from deeds (the design notes; the table of titles is by the titles section): a kind's slayer
  // and dread from these wins against it; `close` a win at this health share or less; `big` and `small` a win against
  // this strength or more or less; `cap` what all the hero's titles may add to a world number either way; `eventRoom`
  // how far a snapshot may raise counts that take no clock time; `named` the chance and least strength of a named
  // monster; `kind` a kind title's battle effects (a copy of the battle plugin's `RULES.title.kind`)
  titles: {
    // `scale`: every count a title row asks for (">=" and ">" terms above 1) is multiplied by it, so the first titles come
    // later (at rank E the hero already wore a heap); `slayer` and `dread` are already scaled (12 and 40 before)
    scale: 5, slayer: 60, dread: 200, close: 0.25, big: 8, small: 2, eventRoom: 40,
    cap: { vibe: 1, flee: 3, persuade: 2, loot: 0.25, buy: 0.15, sell: 0.15 },
    named: { from: 8, chance: 0.35 },
    kind: { slayer: { hit: 5, dmg: 1.1 }, dread: { hit: 5, dmg: 1.15, fear: 2 } },
  },
  // a creature's hp and attack multipliers per point of Endurance and Might over or under 3 (CREATURES)
  beastAttr: 0.075,
  family: { dead: 0.3, packs: { wolves: [1, 12, 40], boars: [1, 12, 14], vermin: [1, 8, 14], goblins: [2, 8, 14], spiders: [4, 12, 8], folk: [4, 12, 6], orcs: [6, 12, 10], monsters: [6, 12, 8], golems: [8, 12, 5], mythic: [8, 12, 5] } },
  campMaxHours: 24,
  inn: { town: 5, village: 3 },
  bath: { cost: 2, hours: 2 }, // a bathhouse: a short rest at the inn's rate of healing, for a few coins (a first guess, tuned in play)
  fordStep: 150, // minutes to cross a river by ford
  unknownStep: 100, // estimated minutes for an unseen cell
  step: { ".": 75, f: 120, h: 135, s: 190, m: 260, road: 45 }, // minutes to cross one cell on foot (a cell is 5 km)
  sight: 4, // cells the party sees (fog)
  losForest: 2, // forest cells between the party and somebody that hide them (line of sight)
  pathfinderSpeed: 1.15, // off-road movement multiplier for the Pathfinder passive
  perk: { hunterCoins: 5, dressingShare: 0.1, herbalistSpeed: 1.2, tollShare: 0.75, silverShare: 0.75, cutpurseShare: 1.25, quietChance: 0.2, quietMinutes: 120, bargainShare: 0.9, fenceShare: 1.3 },
  // World actives: the wait between two uses of one, in world minutes (a day, a week); which wait the weekly
  // ones take; and what each does. `march`: Forced march's speed, for `marchHours`, then the party is tired (stamina down
  // to `stamina.warn`). `campShare`: what is left of the chance that anything finds a Hidden camp until the night ends.
  // `livingDays`: Live off the land waives the living bill that falls due within these days. `priceShare`: Name your
  // price's pay, for one contract taken or paid within `priceHours`. `vanishHours`: the band cannot meet the party.
  // `readHours`: how far ahead Read the land looks; `bandReach` the cells an hour the band is taken to cover in it.
  // `recallRadius`: how far Recall reaches for a lair, a place or a spot not found yet. All are first guesses.
  perkCooldown: { daily: 1440, weekly: 10080 },
  worldActive: { weekly: ["live_off_the_land"], march: 1.5, marchHours: 24, campShare: 0.5, livingDays: 7, priceShare: 1.2, priceHours: 24, vanishHours: 24, readHours: 24, bandReach: 0.75, recallRadius: 10 },
  radius: { town: 4, castle: 4, fortress: 3, village: 3, ruins: 2, dungeon: 1, camp: 1 }, // a place is found within this
  bandSpeed: 0.9,
  hpMax: 6,
  purse: 20,
  danger: [0, 0.01, 0.025, 0.05], // chance per walked hour of a roadside event, by danger 0..3
  quickCountStep: 2, // one-roll fight modifier per ratio of foes to party members
  // Against a large gang (quickGangFrom foes or more) a party of two or three uses its own step (the design notes); a lone hero and every party of four or more keep quickCountStep.
  quickGangFrom: 5,
  quickGangStep: { 2: 4, 3: 1 },
  // The quick fight's perk modifier (`perkFightParts`): `gain` is what each battle perk or active a figure of
  // the party brings adds to the grid battle's win chance, in points, from the grid matrix (`bun scripts/simulate-battle.ts
  // 2000 --perks-only --actives`, the same sheet and seeds a rank below and at the perk's rank, band of
  // strength 6, hero + two companions; an active used by the script's simple player). Kept when the grid gave 2 points
  // or more (one standard error is about 1.5); the rest count 0, Drill too (it cost the grid 8 points: a battle issue,
  // not a quick fight one). Not measured yet: perks that only work at night, on fire, from an ambush or against mages,
  // and the spells (fire_bolt to hearth_glow), which count 0 until the grid is run for them.
  // `beasts`: counts only against beasts. Every `perMod` points are +1 to the roll (one point of the roll moves the quick
  // win chance by 12 to 17 points), up to `cap`.
  quickPerks: {
    gain: { duellist: 6, butcher: 3, long_guard: 8, hook: 2, steady_aim: 2, quick_draw: 4, skirmisher_s_eye: 4, warm_hearth: 4, iron_discipline: 2, pin: 3, flame_wall: 6, orders: 7 },
    beasts: { beast_lore: 8 },
    perMod: 15,
    cap: 2,
  },
  // The quick fight against beasts (after): what the grid battle gives a pack by its creatures'
  // numbers and skills, and by the kind of damage each figure of the party deals against the pack's weak spots and
  // resistances, in points of the grid's win chance (`foeFightParts`). `family`: a pack against the plain party, apart from
  // damage kinds, next to wolves (0), the mean over strengths 5, 6 and 7 where neither side won 95% or more (mythic's is a
  // floor: the grid gives it 1 to 5% at 6 and 7); `kind`: one figure whose blows meet a weak spot (`weak`, resist -1), a
  // resistance (`resist`, 1) or a strong one (`much`, 2), each creature by its share of the pack; `lead` the hero, `mates`
  // a companion (an archer's or a mage's blows weigh less than the line's). Measured 2026-12-19 with `bun
  // scripts/simulate-battle.ts 300 --foes` and the same rows at strengths 5 and 6 (mod 1, hero + archer + mage, sword,
  // mace or spear, a fire or curses witch); the numbers are rounded means and the spread between families is a few points
  // either way. Every `perMod` points are 1 on the roll, rounded, within `cap` either way. Bands of men keep 0: their
  // armour and actives left the grid's odds where they were (85/59/29 at strengths 4/6/8).
  quickFoes: {
    family: { wolves: 0, boars: -9, vermin: -7, dead: 28, monsters: -2, goblins: 16, spiders: -6, orcs: -18, golems: 16, folk: -8, mythic: -38 },
    kind: { lead: { weak: 15, resist: -18, much: -30 }, mates: { weak: 6, resist: -3, much: -12 } },
    perMod: 15,
    cap: 3,
  },
  smallHumanShare: 0.3, // share of local road and camp fights against robbers
  // Who waits on the road or by the fire, by how far the cell is from a road: beside it, off it,
  // deep country. Mostly a small group of one to three; now and then a full gang or a pack with its big one.
  group: {
    off: 1, deep: 4, // cells from a road: up to `off` is beside it, past `deep` is deep country
    counts: [[75, 25, 0], [35, 50, 15], [10, 45, 45]], // weights of one, two, three
    big: [0.07, 0.15, 0.3], // chance of the full gang or pack
    strength: 6, // the least strength of a full one: from 6 a pack has its big one
    gang: [5, 8], // men in a full gang
  },
  ranks: ["F", "E", "D", "C", "B", "A", "S"],
  levelsPerRank: 20,
  xpBase: 40,
  xpLevel: 2,
  // A and S are a first guess on the old pace of F to B: rank A takes about twice the XP of rank B, S about
  // twice that of A. The pace stays; new ways to earn XP come later.
  xpRankSteps: [0, 210, 760, 2500, 5400, 10900, 19900],
  xpContract: { carry: 25, scout: 30, clear: 40, remove: 40, quest: 10, hunt: 20, survey: 30, delve: 40, haul: 25, tax: 20 }, // a board quest also pays the quest's own XP (`questXp`)
  // contracts' XP by the contract's rank, F to S: scaled down at F, where the sources that one province
  // runs out of (the map, the places) pay out, so the first ranks do not speed up; later ranks keep the old pace
  // (measured, STATE.md). A growing map changes this.
  xpContractShare: [0.85, 1, 1, 1, 1, 1, 1],
  xpFight: 25,
  xpFound: 5, // a place found; ruins, a dungeon, a fortress or a camp give `xpFoundRare`
  xpFoundRare: 15,
  xpMet: 5,
  xpSeen: { cells: 100, xp: 10 }, // every `cells` cells newly seen on the map
  xpEnter: 25, // the first time the party stands in ruins or a dungeon
  xpClear: 80, // the boss of a dungeon falls
  xpFloor: 20, // the party goes down to a floor it has not seen
  xpLead: 25, // reaching a place that a rumour or a talk pointed to
  xpDefend: 40, // a raid on a village beaten off
  xpQuest: { trifle: 30, adventure: 80, matter: 200 }, // a quest finished, by size, unless it was walked away from
  questFailShare: 0.34, // a quest that ended in plain failure pays this share of the usual XP, so a good roll is worth more
  // Text quests on the road (the design notes section 6): at most one invitation per rolling world
  // day, in place of a traveller. The quest itself (frames, graph, runner) is the quest plugin's; land keeps the pause,
  // the frozen entry snapshot, and settles the result under its own bounds.
  questGap: 1440,
  questReserve: 5, // coins a quest never counts as spendable: what is kept for retreat and recovery
  questBench: 12, // a routine contract's pay at rank F, times the rank's step: the base of the reward reference M
  questMinutesMax: 1440, // most world time one quest can take
  questSizes: ["trifle", "adventure"], // the sizes with a plain quest (matter has none yet)
  questGenSizes: ["trifle", "adventure", "matter"], // the sizes of a quest assembled from blocks (frame "gen")
  // What an assembled quest may move beyond coins, health and XP, per size: the limits of the quest
  // plugin's QUEST_RULES.sizes (plugins/quest/plugin.js), held again here whatever the page sends. A companion's
  // health is a share of their whole; trust is in deeds, one per step; gratitude in points; items one each way.
  questMoves: {
    trifle: { mateHp: 0.15, bond: 1, giver: 1, standing: 3, itemIn: 0, marks: 3 },
    adventure: { mateHp: 0.3, bond: 2, giver: 2, standing: 6, itemIn: 1, marks: 3 },
    matter: { mateHp: 0.5, bond: 3, giver: 3, standing: 12, itemIn: 1, marks: 3 },
  },
  questMateScale: 100, // a companion's health in a quest's entry, in hundredths of their whole
  xpLegacyPerContract: 35,
  hpLevels: 4,
  fightLevels: 10,
  fightRanks: 2,
  rankDistance: 2,
  rankDays: 1,
  payShares: { coins: 40, item: 10, stay: 20, rumour: 15, debt: 15 },
  payCoinFraction: 0.4,
  // a guild contract's coins over its value (a little more pay); the value itself still sets the XP,
  // the IOU, a stay and the refusal's half, so only the coins rise
  payCoinRaise: 1.25,
  payKindCap: 40,
  stayDays: 7,
  debtsMax: 50,
  staysMax: 50,
  debtDays: 14,
  debtFactor: 1.2,
  debtChance: 0.6,
  refusalChance: 0.05,
  disputeDays: 10,
  disputeFactor: 1.5,
  disputeChance: 0.35,
  pressTarget: 7,
  boardMaxSaved: 1000,
  boardSize: 3,
  // The kinds the guild posts besides a village's raid. `weights` is the share of a try going to each kind; the
  // board's size and the post days' allowance stay as they are, so a new kind takes a place from the old ones.
  board: {
    weights: { carry: 50, scout: 25, remove: 20, quest: 8, hunt: 12, survey: 7, delve: 7 },
    surveyShare: 2 / 3, // of the rooms of a dungeon's first floor a `survey` asks to have been seen (the boss room not needed)
    scoutExactRank: 2, // from this contract rank (D) the guild marks a scout's place on the map; below it gives a circle
    scoutRadius: [6, 4], // cells, the circle by contract rank index (F, E)
    lairNear: [3, 6], // cells from the settlement that asks, where a lair sits
    lairGap: 360, // minutes before the same lair stops the party again (a fled fight, a pass)
    lairBase: 4, // a lair's foe strength at rank F; one more for each rank
    lairMen: [3, 4], // robbers in a lair at rank F: from, to; one more for each rank
    lairHumanShare: 0.5, // a lair holds robbers this often, else a pack
    huntNear: [4, 8], // cells from the settlement that asks, where a hunting circle is centred
    huntRadius: 4, // cells
    huntNeed: [4, 6], // foes to bring down at rank F; one more for each rank
    huntBase: 3, // the foes' strength at rank F; one more for each rank
    huntChance: 0.4, // of a meeting in an hour of walking inside the circle
    huntCounts: [50, 35, 15], // weights of one, two, three foes in a meeting
    reward: { carry: [8, 15], scout: [10, 20], remove: [22, 32], quest: [6, 12], hunt: [14, 22], survey: [10, 20], delve: [18, 26] },
  },
  // Lairs that stand on the map whether or not a contract names them: robbers' hideouts and the
  // dens of packs, put out when the world is made and grown back, one at a time, as they are cleared. A lair is hidden until
  // the party comes within `sight` cells, and meets the party that comes within a cell of it. Its rank rises with the
  // distance from the guild's town, so the safe ground is near home. A cleared lair pays a stash and XP of its own on top of
  // the fight's loot, and leaves the map. Every number here is a first guess, to be tuned in play.
  // The life of the roads. Peaceful folk walk by day and are not stored; prowlers are.
  traffic: { day: 900, caravanPace: 0.75, pilgrims: 4, companies: 3, patrolPace: 0.9, reach: 1, trade: 120 }, // reach, trade: talking on the road
  // A province's danger, 1 to 10: set in its world record from its wealth, order,
  // archetype and climate with a small roll, and read by the drawn province. At `plain` a province is as dangerous as one
  // made before danger; a province with no danger (a world of one province) keeps today's numbers. First guesses.
  provDanger: {
    base: 4, wealth: 10, order: 12, // points of wealth (order) below 50 for one step more, above 50 for one less
    arche: { wild: 2, border: 1, mining: 0.5, trade_crossing: -0.5, breadbasket: -1 },
    climate: { lava: 2, ash: 1.5, jungle: 1, desert: 1, snow: 1, taiga: 0.5, steppe: 0, temperate: 0 },
    roll: 1, // up to this many steps either way, seeded by the province
    plain: 4,
    lairs: [4, 0.75], // lairs standing on the map: a + b x danger (7 at `plain`), within `lairsMin`..`lairsMax`
    lairsMin: 4,
    lairsMax: 12,
    rankEvery: 3, // every lair and prowler one rank harder per this many steps above `plain`, one easier below
    cap: [2, 3], // the highest lair rank: a + floor(danger / b) (C at `plain`, B from 6, A from 9), never above `capMax`
    capMax: 5,
    prowlers: [5, 0.75], // most prowlers at once: a + b x danger (8 at `plain`)
    band: 2, // steps from `plain` for one strength more (or less) of the band
    // Danger moves. `heat`: what was done in the province since it was drawn, in steps; an attack on a
    // settlement, a caravan or a party adds, a clear-out takes away, and each day it fades by `fade` of itself. The
    // economy counts too: every `econ` points the province's mean prosperity (order) sits below both where it stood at
    // the first day and the economy's resting point (`econ.drift` bases) add a step, and above both take one away; between
    // the two nothing, so the economy's own walk back to its rest does not move danger, while hunger, raids and taxes do.
    // danger = the record's danger + the economy's steps + heat, rounded, 1..10. First guesses.
    heat: {
      lairraid: 0.05, // a lair's raiding party reaches a village
      raid: 0.15, // the band raids a village
      burn: 0.3, // a lord's men burn a village (a feud)
      waylaid: 0.02, // a caravan, villagers, pilgrims or a company set upon on the road (about two a day)
      lairdone: -0.4, // the party clears a lair
      swept: -0.3, // a lord's guard sweeps a lair near the seat
      won: -0.1, // the party beats a prowler or a raiding party
      bandwon: -0.3, // the party beats the band
      hunted: -0.3, // a lord's hunt beats the band back
      guarded: -0.02, // a patrol, a warband or a company beats a prowler (about half a day)
      max: 3, // heat stays within -max..max
      fade: 0.05, // of itself a day
    },
    econ: { prosper: 8, order: 8 },
    // spawn follows danger: lairs grow back sooner, prowlers come more often and lairs send raids more often, by
    // `1 + (danger - plain) x per`, within `lo`..`hi` (at `plain`, and with no danger, as before)
    spawn: { per: 0.15, lo: 0.4, hi: 2 },
    // A lord's guard sweeps a lair within `range` cells of a castle or fortress (not one a taken contract names): each
    // dawn a chance of `chance` x (danger / plain), one lair a day at most in the province.
    sweep: { range: 8, chance: 0.06 },
  },
  prowlers: { max: 8, perDay: 2, pace: 0.7, sense: 2, range: 6, idle: [60, 240], life: [4, 8], gap: 240, fromSettled: 4, fromParty: 8, letBe: 1440 },
  // Places of interest and attacks on the road. First guesses, to be tuned in play.
  sites: { count: 16, finds: 6, away: 8, spacing: 5, fromPlace: 3, sight: 2, occupy: 0.03, dens: 4, settle: 8, kept: 60, cd: 240, items: 0.2, deepItems: 0.4, wrecks: 3, wreckDays: 5 },
  waylay: { help: 3, heard: 6, gone: 2880, rest: 1440, reward: 8 },
  // Levels of roaming parties, 1 to 10 (first guesses): a prowler or a lair's
  // raiding party is level 1 when it turns up and gains one every `days` days on the map, the band one every `bandDays`;
  // each attack that takes somebody (a traveller, a village) adds one. The battle plugin adds the health and attack of a
  // level (its `RULES.level`); the one-roll fight takes `quick` strength a level. On the road a patrol, a lord's men or
  // a company holds off a prowler or the band with the chance `0.5 + slope x (guard - foe)`, the foe being its strength
  // plus `quick` a level, within `odds`; the one that loses is lost (a traveller) or gone (a prowler).
  // Dungeons grow back (first guesses): a dungeon not cleared sends a prowler out near its entrance
  // with the chance `spawn` a dawn (times the province's spawn rate, `near` cells about it, within the prowlers' count);
  // a room the party cleared fills again once the party has been away `regrow` days or more, each room with the chance
  // (days away) / `full`.
  dungeonLife: { spawn: 0.15, near: [2, 5], regrow: 3, full: 8 },
  roam: { days: 3, bandDays: 10, companyDays: 20, houseDays: 20, storedWins: 3, max: 10, quick: 0.3, guard: { patrol: 7, warband: 9, company: 6 }, slope: 0.12, odds: [0.1, 0.95] },
  // Stored road companies and lords' households (first guesses, `scripts/company-pace.ts`). A company starts 0
  // to `start` levels up (its `born` set back), grows a level every `roam.companyDays` days on the road and one for every
  // `roam.storedWins` wins (a prowler or the band held off, a lair taken, a dungeon delved); a loss costs a level, and a company at level 1 that loses is broken and a new one
  // forms `reform` days later. Standing at its delve (a dungeon or ruin on its round) it delves once in `delveGap` minutes:
  // it wins with `delve[0] + delve[1] x level` (at most `delve[2]`); a dungeon it delved sends nobody out for `quiet` days
  // and the rooms the party cleared there stay clear. Passing within `lairReach` of a lair it attacks it once a day with the
  // chance `lair`, a roll like the road's (its guard strength and level against the lair's). A patrol and a lord's men
  // share their lord's household's level (one every `houseDays`), and its wins and losses. `log` deeds are kept.
  companies: { start: 2, reform: 10, delveGap: 720, delve: [0.35, 0.05, 0.85], quiet: 4, lair: 0.35, lairReach: 1, size: [3, 5], log: 8 },
  // A province the party left lives its missed days when the party comes back: the same world steps
  // as the clock's, without the party, for at most `capDays` world days (the economy's own catch-up is 30); a longer gap
  // skips its start. `told`: what of those days reaches the party's log, stamped at the return; the rest is the
  // province's own news, heard through the DM's facts as always.
  away: { capDays: 30, told: ["expired", "jobexpired", "fame", "repute", "title", "titlelost", "nick"] },
  lairs: {
    count: 7, // lairs standing on a map of 64 by 40 cells
    spacing: 8, // cells between two lairs
    fromPlace: 3, // cells from any place
    fromTown: 5, // cells from the guild's town: nothing lives at the gate
    rankStep: 8, // cells of distance from the town for one more rank (F, E, D, C; never above `maxRank`)
    maxRank: 3,
    sight: 2, // cells: the party finds the lair
    spawnAway: 8, // a lair never grows up within this many cells of the party
    growDays: [4, 8], // days after a lair falls before another one grows somewhere
    stash: [6, 10], // coins in the stash at rank F, times the rank number (F is 1)
    xp: 20, // XP of a cleared lair at rank F, times the rank number
    itemChance: 0.3, // that a cleared lair has an item in the stash
    savedMax: 40, // most lairs a saved state may carry
    roamRadius: 3, // cells: a party walking this near a lair may meet what the lair sends out
    roamChance: 0.2, // of a meeting in an hour of walking within the radius, in place of the road's roll
    raidChance: 0.06, // a day, for each lair with no party out: a raid sets out for the nearest village
    raidRange: 18, // cells: the farthest village a raid goes to
    raidSize: [2, 3], // foes in a raiding party
    raidThanks: 3, // points of a village's standing with the party that a beaten raid gives
    raidStay: 180, // minutes a raid stays at the village before it goes home
    raidsMax: 3, // raids out at one time
    sortieGap: 240, // minutes before a raiding party that was fled from stops the party again
  },
  postGapMin: 2,
  postGapMax: 4,
  postMin: 1,
  postMax: 2,
  postWeekDays: 7,
  postEmptyChance: 0.25,
  quietWeekChance: 0.2,
  maxActive: 2,
  logMax: 100,
  pathMax: 400,
  // the character sheet (the design notes sections 1, 2 and 4): attributes 1 to 10 from 3, a point every
  // `pointLevels` levels counted across ranks, skills 0 to 5; `sightWit` and `restEnd` are derived numbers of section 1
  // `startPoints`: attribute points the start screen gives a new hero on top of its calling, none past `startAttrMax`
  // Calling quirks (CHARACTER-SHEET section 4, first guesses). They work only for a hero whose calling was
  // chosen on the start screen or after a fall (`party.calling`): a world made without one keeps today's sellsword, byte
  // for byte. `farmhandDays`: the week's living is priced one level lower for the first world days (a season).
  // `peddlerCoins`: more in the purse at the start. `sellswordWage`: a companion's weekly wage, as a share. `deserter`:
  // the share of lords and of the folk of castles and fortresses who know the hero's face; a talk with them opens `vibe`
  // lower. `witch`: the share of villages that fear the hero; their inn costs `inn` per cent and their people's talk opens
  // `vibe` lower. `novice`: a shrine or a chapel nobody lives in tends the party once in `days` world days (health to
  // full). The lord's bastard: a castle whose lord is not cold (above `standing.lordCold`) gives a night's bed for nothing.
  calling: { farmhandDays: 90, peddlerCoins: 15, sellswordWage: 0.9, deserter: { know: 0.5, vibe: -1 }, witch: { fear: 0.5, inn: 150, vibe: -1 }, novice: { days: 7 } },
  sheet: { attrStart: 3, attrMin: 1, attrMax: 10, startPoints: 2, startAttrMax: 6, pointLevels: 4, skillMax: 5, marksMax: 10000, sightWit: 4, restEnd: 0.04, skillThresholds: [3, 10, 30, 90, 220], skillCaps: { F: 2, E: 3, D: 4, C: 5, B: 5, A: 5, S: 5 }, trainMax: 2, trainCoins: 20, trainDays: 2 },
  // Injuries (CHARACTER-SHEET section 4; the RPG app's model, MolfarWav/Molfar.Vertep-RPG src/rules/injuries.ts at
  // 4a61532, adapted: an injury takes points off one attribute instead of a body zone's effect). A fall rolls
  // 2d6 + floor((Endurance - 3) / 2): `grave` or less is grave, `light` or more is light, serious between. `loss`: the
  // attribute points it takes; `days`: the days time alone heals it in (a grave one heals only once treated, and then as
  // a serious one); `care`: the hours of a healer's work that treat it; `careDay`: the hours a healer gives a day per
  // Healing rank. A treated injury has half its time left; a day in a settlement counts `town` days. `scar`: the chance a
  // grave injury leaves a point off for good when it heals, at most `scars` of them; `max`: the injuries one sheet keeps.
  // First guesses: measure with `bun scripts/simulate.ts 600 60`.
  injury: { grave: 4, light: 9, loss: { light: 1, serious: 2, grave: 2 }, days: { light: 3, serious: 10 }, care: { light: 2, serious: 6, grave: 12 }, careDay: 4, town: 1.5, scar: 0.3, scars: 3, max: 6 },
  // The inventory. Quality, by tier 0 to 3: `mul` scales a multiplier or a share (attack, healing, coin
  // value), `add` shifts points (armour, an attribute); `plain` changes nothing. The load cap is `loadBase` plus
  // `loadMight` per point of Might. `sellShare` is what an item with no room fetches; `rankQuality` weighs the four
  // tiers of an item paid by a contract of rank F to S.
  items: {
    quality: { mul: [0.85, 1, 1.15, 1.3], add: [-1, 0, 1, 2] },
    loadBase: 20,
    loadMight: 4,
    bagMax: 20,
    beltSize: 3,
    sellShare: 0.5,
    // What a won fight with wild things can leave: a chance per fight, then a base from the creature's own
    // list (CREATURES), with its own dice.
    trophyChance: 0.5,
    trophyBig: 0.35, // the share of drops that come from the pack's big one
    trophyQuality: [30, 50, 16, 4],
    rankQuality: [[40, 50, 10, 0], [25, 55, 18, 2], [15, 55, 25, 5], [8, 50, 32, 10], [5, 40, 40, 15], [3, 32, 45, 20], [2, 25, 48, 25]],
    // Wear and repair (every number is a first guess, tuned with `bun scripts/economy.ts`). A worn
    // piece in one of `slots` has a condition `hp`, 0 to 100 (no field: whole). Each fight takes `fight[band]` (`fled`
    // when the party slipped away) times its slot's exposure times its quality's factor (a better piece holds longer).
    // At `warn` or less the log warns once; at 0 it is broken: it gives no attack, armour or attribute until mended, and
    // is worth `value` of its price at 0, rising with its condition. A smith (`trades`) mends it for `repair` of its
    // worth when it is wholly worn, by the share missing.
    wear: { slots: { weapon: 1, offhand: 0.8, armour: 1, helmet: 0.6, gloves: 0.5, boots: 0.4 }, fight: { full: 2, yesbut: 3, nobut: 4, miss: 5 }, fled: 1, quality: [1.4, 1, 0.75, 0.55], warn: 25, value: 0.4, repair: 0.5, trades: ["smith"] },
  },
  // A paid healer: a priest or a herbalist treats the party's untreated injuries for `price` coins each, as a
  // day of the party's own healer would (a grave one becomes serious). First guesses.
  healer: { trades: ["priest", "herbalist"], price: { light: 3, serious: 8, grave: 20 } },
  // Traders (every number is a first guess). A townsman whose trade is in `SHOPS` buys and sells. `markup` is
  // what an item costs against its worth (a sale to them pays `items.sellShare`); each tier of the trader's standing
  // moves both by `tierStep`; at standing `refuse` or colder they will not deal. The stock is drawn again each world
  // week: `count` offers (`town` more in a town), of what `cap` (a rank's place in `ranks`) pays at that settlement,
  // in the weights of `quality`. A haggle is 2d6 + haggling against `haggle`; it stands for `haggleDays` and moves
  // prices by `win` or `lose`.
  // `cash` is a trader's purse by settlement; each week it is back to that at least, and what the hero pays him stays up
  // to `cashMax` times it. What he buys from the hero (`resaleMax` things) stays on his shelf at the usual price.
  shop: { cash: { village: 40, town: 150 }, cashMax: 2, resaleMax: 6, markup: 1.3, tierStep: 0.02, refuse: -2, count: 4, town: 2, cap: { village: 1, town: 2 }, quality: [8, 62, 24, 6], haggle: 8, haggleDays: 3, win: { buy: 0.9, sell: 1.1 }, lose: { buy: 1.05, sell: 0.95 } },
  // People and the hero. The soul's `start` (the card's seed) is -20 to 20 as in Roleplay; the live attitude, `bond`,
  // is Roleplay's play scale, -100 to 100 (hostility 0 to 100 for a hostile class). A deed of a kind toward a person
  // counts once per `deedEvery` minutes. A gain stops at `cap` by the deed's weight: everyday work makes a friend, not
  // a sworn one. Standing has `tiers` sections of `tierStep` points of (trust + respect + affection) / 3 each way.
  // `jitter` is the seeded spread of the temperament numbers around what role and traits give.
  soul: { startMin: -20, startMax: 20, bondMin: -100, bondMax: 100, deedEvery: 1440, cap: { routine: 40, significant: 70, pivotal: 100 }, tiers: 5, tierStep: 20, jitter: 10 },
  // Townsfolk (every number is a first guess). A passer-by becomes a person on the first talk.
  // `trust` (warmth of the bond) opens "help"; a help is a short quest, offered again after `helpEvery` minutes; after
  // one help and `joinWarmth` the hero may ask them to come (2d6 + helps + standing tier, `joinTarget`).
  folk: { trust: 1, helpEvery: 2880, joinWarmth: 6, joinTarget: 8, max: 40 },
  // A job asked for in a talk (every number is a first guess). The giver's model names the
  // trouble; code picks the village from `places` nearest villages (`near` cells away, at least), the size from the task,
  // the pay (`reward` per size, times the rank's step: owner "5 to 10 coins or more, by the quest's length") and the days
  // (`days` per size and one more for every `perDay` cells). One job at a time, and `gap` minutes of quiet after one ends.
  // `rich`: the pay of a job a fond or charmed giver offered (the talk's vibe at `talk.vibe.richFrom`) is multiplied by it.
  job: { trust: 1, gap: 1440, near: [3, 22], places: 5, reward: { trifle: [5, 10], adventure: [10, 20] }, days: { trifle: 4, adventure: 6 }, perDay: 4, rich: 1.5, part: 0.5 },
  // A settled person's patience (idea B1 "Patience"): lines they will talk in one world day.
  // `base`, plus `tier` per section of standing (a good acquaintance talks longer, a disliked one less), plus `trait`
  // for a talker (or minus it for a reserved one, `lean` points off the middle), never under `min`. A line that lands
  // well gives `refund` back, at most `refundShare` of the whole a day. At `low` lines left they show it.
  patience: { base: 12, tier: 2, trait: 2, lean: 15, min: 6, refund: 1, refundShare: 0.5, low: 2, mate: { lines: 15, recover: 720 } },
  // A companion talks `mate.lines` lines, then no more until `mate.recover` minutes (half a day) after their first line
  // of the window (a long chat to know the party better); standing and temperament do not change it.
  // A social check in talk: 2d6 + Oratory - `persuade`, plus `tierStep` per section of standing (held to
  // `tierMax` either way), plus the talk's vibe (`vibe.mod`), read in the four bands. One try per person per world day.
  // The vibe (every number is a first guess) is one talk's mood, `min` to `max`, read in whole levels and
  // words: -5 offended (the person ends the talk, and the offence is a deed), cold, cool, 0 neutral, warm, fond, 5 charmed.
  // It opens at `start` per standing tier (held to `startMax`). Each exchange moves it by the tone of the player's line
  // (`tone`, the model's closed-list word) times this person's taste for it: 1 + the `lean` weights times how far each
  // temperament number sits from 50, times the card's cue on that deed, held to `taste` (below 0 a kind tone backfires;
  // a harsh one always hurts, at least `harsh` of its weight).
  // A kind tone said again in one talk counts `fade` times less each time. The model's `land` (well, flat, badly: how
  // the line landed on this person, by their card and memories) is a multiplier and an addition; the topic chip counts
  // once a talk; a check's band adds. One exchange moves it `rise` up and `fall` down at most, so the top takes about
  // seven good, varied lines. Below `jobFrom` (warm, no errand trusted to a stranger after the third
  // line) no job is offered, nor before `jobAfter` exchanges of this talk; from `richFrom` a job pays `job.rich` times more.
  // `mod` is the check's modifier per word.
  talk: {
    persuade: 0, tierStep: 1, tierMax: 2,
    vibe: {
      min: -5, max: 5, start: 0.5, startMax: 2, rise: 0.75, fall: 2, fade: 0.5, taste: [-1, 2], harsh: 0.25, jobFrom: 2, jobAfter: 4, richFrom: 4,
      tone: { warm: 0.5, honest: 0.25, interest: 0.5, rude: -0.75, threat: -1.5, flirt: 0.5 },
      lean: {
        warm: { reserved_emotional: 1.5, suspicious_trusting: 1.5 },
        honest: { lawful_rebellious: -1.25, confidence: 0.75 },
        interest: { curiosity: 1.25, introvert_extrovert: 0.75, shyness: -1 },
        rude: { confidence: -0.75, pessimist_optimist: -0.5 },
        threat: { confidence: -1, dominance: -0.5 },
        flirt: { cautious_reckless: 1, reserved_emotional: 0.75, shyness: -1 },
      },
      land: { well: [1.25, 0.1], flat: [0.5, 0], badly: [0.5, -0.75] },
      topic: { work: 0.25, road: 0.25 }, band: { full: 0.75, yesbut: 0.25, nobut: -0.25, miss: -0.75 },
      mod: { offended: -2, cold: -2, cool: -1, neutral: 0, warm: 1, fond: 1, charmed: 2 },
    },
  },
  // The heart (first guesses). A flirt rolls 2d6 + Presence - `flirt` + the standing tier (`tierStep`, held to
  // `tierMax`) + a point per `pullStep` of attraction (held to `pullMax` either way) + `stranger` at a first talk +
  // `lover` with a lover + the vibe's modifier. Asking to be together is a yes on a yesbut or better: 2d6 + tier + a
  // point per `pullStep` of attraction past 40 + Presence - `ask`; a no may be asked again after `askRetryDays`.
  heart: { flirt: 0, tierStep: 1, tierMax: 2, pullStep: 20, pullMax: 2, stranger: -1, lover: 2, ask: 1, askRetryDays: 3, giftDays: 7, giftCheap: 5, giftRich: 40 },
  // A gift: a taste from the card traits picks liked and disliked kinds; a gift worth less than `giftCheap`
  // coins is a trifle to the greedy and the proud, one worth `giftRich` or more pleases the greedy whatever it is. A
  // second gift to the same person within `giftDays` counts as a plain gift.
  // Companions (every number is a first guess). `slots` by the hero's rank; `fee` and `wage` (a week) by the
  // companion's rank. A partner on a share takes weight `w` of a job's coins against the hero's 1: 1 is equal, `ask`
  // is what they hold out for when the haggle (2d6 + haggling) misses `haggle`; no new haggle for `retryDays`.
  // A trial partner away from any settlement warns on day `awayWarn` and leaves on `awayLeave`. After `joinJobs` jobs
  // and a friendly bond the hero may ask them to stay (2d6 + standing tier + a point per two more jobs, `joinTarget`);
  // after `askJobs` they ask themselves. `hurt` is the health a one-roll fight takes from each companion.
  mates: {
    slots: { F: 1, E: 1, D: 2, C: 2, B: 3, A: 3, S: 3 },
    fee: [15, 40, 90, 180, 320, 520, 800],
    wage: [6, 15, 35, 70, 120, 190, 290],
    wageGrace: 2,
    ask: 1.5,
    haggle: 8,
    retryDays: 3,
    awayWarn: 5,
    awayLeave: 7,
    joinJobs: 3,
    joinTarget: 8,
    askJobs: 6,
    candidates: 3,
    knownMax: 6,
    waitDays: 6, // how long a stranger waits at the guild
    healDay: 0.2,
    hurt: { miss: 0.34, nobut: 0.17, yesbut: 0.17, full: 0 },
    minHp: 0.15,
  },
  // The DM's fronts, facts and rumours (the design notes). A front's clock rolls a d6 once a world day; `rest` is
  // the days an owner waits between fronts. A fact reaches a settlement `cellMinutes` per cell of distance and is
  // talked about there `talkDays`; a local fact goes no further than `localCells`. The chance that it arrives twisted
  // is `twistPerCell` per cell, at most `twistMax`. The band's strength moves within its base - 1 .. + 2, its size up
  // to its base size + `sizeUp` (fights and hunts bring it down; the toll is twice the size).
  dm: {
    size: { swell: 8, hunt: 6, feud: 8, prospect: 6, protect: 4, tax: 4, extort: 6, trade_pact: 6 },
    rest: 4,
    cellMinutes: 180,
    localCells: 20,
    talkDays: 6,
    twistPerCell: 0.015,
    twistMax: 0.3,
    factsMax: 60,
    doneMax: 20,
    huntDays: 7,
    burntDays: 2, // a village a lord's men burned: its inn costs `burntInn` times as much (bread and beds are short)
    burntInn: 2,
    lieLowDays: 3,
    sizeUp: 4,
    bandGrow: 2,
    huntCut: 2,
    strengthUp: 2,
    strengthDown: 1,
  },
  // Standing toward the party (the design notes): a faction (the band, the guild, each lord) holds a number
  // `min`..`max`, hostile to allied; a place holds a small gratitude `gMin`..`gMax`. A closed list of deeds moves them
  // by the deltas below (the same log entries the memory files as deeds); every `driftDays` days each number steps one
  // point toward 0. `words` are the section edges: below the first hostile, then unfriendly, neutral, friendly, allied.
  standing: {
    min: -100,
    max: 100,
    gMin: -30,
    gMax: 60,
    drift: 1,
    driftDays: 3,
    words: [-60, -25, 25, 60],
    band: { won: -10, lost: -3, paid: 6, fled: -3, defended: -12 },
    guild: { done: 4, refused: -3, expired: -4, debtdefault: -12, rank: 6 },
    lord: { defended: 8, hid: -4, cleared: 5 },
    place: { defended: 20, hid: -12, done: 4 },
    // What the numbers do (switched on by the pass P06; every number is a first guess).
    // `toll`: the band's toll in per cent of the plain one by its section, hostile .. friendly; an allied band
    // (`passTier`) waves the party through without a meeting for `wavedHours`. `waved`: what that costs the band's liking
    // (nothing is paid, so only a small step). `guild`: per cent of a guild fee per section (friendly guild, cheaper).
    // `inn`: the inn's price by how a place regards the party (cold .. warm .. grateful), in per cent; 0 is a free bed.
    tollPct: [40, 20, 0, -20],
    passTier: 2,
    wavedHours: 12,
    wavedStep: 1,
    guildFeePct: 10,
    innPct: [150, 125, 100, 75, 0],
    // A lord who has fallen out with the party (this section or lower) does not take up its fight against the band.
    lordCold: -1,
    // A person tells what their place has lately seen of the party (a deed within `heardDays` world days), else only how it
    // is regarded (pass P06,  idea 24).
    heardDays: 20,
  },
  // Fame (pass P31, sheet ideas A11 + B60): how far word of the hero has gone. Read from the state, never stored as a
  // number: `deed` points for every point of standing either way (`st.standing`, hostile or allied alike: infamy is fame
  // too) plus `title` points for each title the hero wears, cut into five tiers by `edges`: unknown, heard of,
  // known, famous, legend. Fame grows slower than it first did ("you would be a legend at rank E"), and the
  // guild rank caps the tier (`rankCap`, one tier per rank F..S), so word of a beginner does not outrun their deeds.
  // Fame says how far word has gone; the repute says whether it is a good or an ill name: the signed sum of the places'
  // gratitude, the lords' and the guild's standing (the band is left out: its hatred is no ill name among folk). At `bad`
  // or lower the name is an ill one: the tier's discounts turn into surcharges of the same size, no stranger greets the
  // hero by name, nobody comes looking for them and the road brings no more travellers than to an unknown.
  // Per tier: `innPct` and `buyPct` move an inn bed and a shop's prices (a famous guest draws custom); `foeLess`
  // takes that share off the road's foe roll, so more people come instead; `sought` is the chance that a traveller came
  // looking for the hero, and such a one opens the talk `soughtVibe` warmer. From "heard of" the hero has a nickname:
  // the most telling title (A11). A feared one (`dreadNick`) or a laughing one (`laughNick`) moves a band's toll by that
  // many per cent. Every number is a first guess.
  fame: {
    deed: 0.5,
    title: 4,
    edges: [40, 120, 280, 560],
    rankCap: [1, 1, 2, 2, 3, 4, 4],
    bad: -30,
    innPct: [0, 0, -10, -20, -30],
    buyPct: [0, 0, -2, -4, -6],
    foeLess: [0, 0, 0.05, 0.1, 0.15],
    sought: [0, 0, 0.35, 0.55, 0.75],
    soughtVibe: 1,
    dreadNick: -15,
    laughNick: 15,
    // the share of the standing earned in another province that still counts here, by steps over the world's graph (1, 2, 3,
    // ...); none further (word reaches the next provinces, weaker the farther, a steep drop)
    away: [0.35, 0.15, 0.05],
  },
  // Generated provinces (concept "Generation from the skeleton"). A spec `{ id, seed, archetype,
  // towns, castles, villages, fortresses, pop, wealth, name, warm }` builds a province with the same code as today's:
  // counts are clamped to `min`..`max` (what a 64 x 40 grid places) and to `feed` villages a seat and `feedTown` a town past the first, and what a spec leaves out comes from its
  // archetype's weights (`counts`, ranges, not lists). The archetype also sets the land's look (`shape`, unless the spec
  // gives one), its lean in the economy and the band (`lean`: households x pop, prosperity and order +, a lord's coin and
  // garrison x, the land's yield of a good x, the band's strength and size +), and how the lords are tied (`ties`: the
  // weights of rival, pact and kin between a lord and the nearest earlier one). `wealth` 0..100 (50 is plain) moves
  // prosperity by (wealth - 50) / `wealthProsper` and a lord's coin by `wealthCoin` at its ends; `pop` is the households
  // of all nodes, met within rounding. `warm` days of the economy and the DM run before play (`warmDays` by default), so a
  // province starts with uneven prices, debts, fronts under way and rumours of them. A world with no spec is today's
  // province, unchanged. Every number is a first guess.
  // A world of many provinces (the design notes): the skeleton made at the start, a
  // record for every province. Code lays it all; the model only names it (voice's realm step). Every number is a first guess.
  world: {
    provinces: { def: 12, min: 1, max: 400 },
    kingdoms: { def: 3, min: 1, max: 8 },
    // the coarse world map: cells a province gets (many for a small world, fewer for a large one), the land's share of
    // the map, its width over its height, and how far a border wanders (a share of a province's radius)
    cellsPer: [150, 40],
    landShare: 0.62,
    aspect: 1.6,
    warp: 0.45,
    // a border this many cells long or longer gets a second and a third crossing
    crossings: [10, 24],
    // where the climate bands meet, north to south (snow, taiga, temperate, steppe, desert), as a share of the map's
    // height, and how far a province's latitude is shaken
    bands: [0.12, 0.3, 0.6, 0.82],
    bandNoise: 0.05,
    jungle: 0.5, // the share of warm coastal provinces that are jungle
    lavaPer: 60, // one patch of lava (with ash around it) for so many provinces, at least one
    // what a climate does to a province drawn today: the terrain card it bends and the weights of the
    // economy's archetypes; `yield` scales the households a record expects. Its own tiles are not drawn yet.
    climate: {
      snow: { shape: { mountains: "many", forest: "sparse", hills: "many" }, arche: { mining: 3, wild: 2, border: 1 }, yield: 0.6 },
      taiga: { shape: { forest: "dense", wetness: "wet" }, arche: { wild: 3, mining: 1, border: 1 }, yield: 0.75 },
      temperate: { shape: {}, arche: { breadbasket: 3, trade_crossing: 2, border: 1, mining: 1 }, yield: 1 },
      steppe: { shape: { mountains: "few", forest: "sparse", hills: "few", wetness: "dry" }, arche: { breadbasket: 2, border: 2, trade_crossing: 1 }, yield: 0.9 },
      desert: { shape: { forest: "sparse", wetness: "dry", water: "none" }, arche: { trade_crossing: 2, wild: 1, mining: 1 }, yield: 0.6 },
      jungle: { shape: { forest: "dense", wetness: "wet" }, arche: { wild: 3, trade_crossing: 1 }, yield: 0.8 },
      ash: { shape: { mountains: "some", forest: "sparse", wetness: "dry" }, arche: { wild: 2, mining: 2 }, yield: 0.6 },
      lava: { shape: { mountains: "many", forest: "sparse", wetness: "dry" }, arche: { mining: 2, wild: 2 }, yield: 0.5 },
    },
    border: 2, // the archetype weight a province bordering another kingdom adds to "border"
    coast: 2, // and a coastal one adds to "trade_crossing"
    towns: { few: -1, normal: 0, many: 1 }, // the setup's word for towns: settlements a province gets over its archetype's draw
    // which peoples like which climate (a weight on the kingdom's people and on a province's minority)
    affinity: { elf: { taiga: 2, temperate: 1.5, jungle: 2 }, dwarf: { snow: 2.5, taiga: 1.5, ash: 1.5 }, demon: { lava: 5, ash: 3, desert: 1.5 }, beastfolk: { steppe: 2, jungle: 2, taiga: 1.5 } },
    minority: [0.15, 0.35], // the share of a province's second people, when it has one
    pure: 0.3, // the chance a province of a world with several peoples has only its kingdom's
    relation: { near: [-60, 30], far: [-20, 40], kin: 15 }, // kingdoms' start relations, -100..100 (the scale of standing)
    wealth: [35, 65],
    order: [45, 65],
    capital: { wealth: 15, order: 10, towns: 1 },
    borderOrder: -8,
    levyShare: 0.06, // fighters a lord can raise per household
    garrison: { castle: 12, fortress: 18 }, // a seat's men at arms, before the archetype's lean
    heroes: 2, // famous figures outside the courts (a hero and a villain), from 3 provinces up
    textMax: 1500, // the player's backgrounds and figures, each
  },
  prov: {
    min: { towns: 1, castles: 0, villages: 2, fortresses: 0 }, // and at least one lord's seat
    max: { towns: 3, castles: 3, villages: 10, fortresses: 2 },
    feed: 3, // villages a lord's seat needs to feed its garrison
    feedTown: 2, // and a town past the first one
    fieldsSlack: 1.25, // the grain a province makes over what it eats, at least (its fields yield more if not)
    fieldsMax: 3, // the most they yield more
    counts: {
      breadbasket: { towns: [1, 2], castles: [1, 2], villages: [6, 9], fortresses: [0, 1] },
      mining: { towns: [1, 1], castles: [1, 2], villages: [3, 5], fortresses: [1, 1] },
      border: { towns: [1, 1], castles: [1, 1], villages: [3, 5], fortresses: [1, 2] },
      trade_crossing: { towns: [2, 3], castles: [1, 2], villages: [4, 7], fortresses: [0, 1] },
      wild: { towns: [1, 1], castles: [0, 1], villages: [2, 4], fortresses: [1, 1] },
    },
    shape: {
      breadbasket: { mountains: "few", forest: "sparse", hills: "few", wetness: "normal", water: "lake" },
      mining: { mountains: "many", hills: "many", forest: "normal", water: "lake" },
      border: { mountains: "some", hills: "normal", forest: "normal", water: "lake" },
      trade_crossing: { mountains: "few", water: "sea", wetness: "wet", forest: "normal", hills: "few" },
      wild: { mountains: "some", forest: "dense", wetness: "wet", hills: "normal", water: "lake" },
    },
    lean: {
      breadbasket: { pop: 1.1, prosper: 5, order: 5, yield: { grain: 1.2, stock: 1.1 } },
      mining: { yield: { ore: 1.6, timber: 1.1 }, coin: 1.2 },
      border: { order: -5, garrison: 1.4, coin: 1.1 },
      trade_crossing: { prosper: 5, coin: 1.2 },
      wild: { pop: 0.85, prosper: -5, order: -10, yield: { hides: 1.4, timber: 1.2 }, band: [1, 2] },
    },
    ties: {
      breadbasket: { rival: 1, pact: 1, kin: 2 },
      mining: { rival: 2, pact: 2, kin: 1 },
      border: { rival: 4, pact: 1, kin: 1 },
      trade_crossing: { rival: 1, pact: 3, kin: 1 },
      wild: { rival: 2, pact: 1, kin: 1 },
    },
    // a trade crossing also lays a road from each village to its nearest other village within `crossCells`
    crossCells: 14,
    // seeded debts: the poorest village (by prosperity) of each lord with `debtLords` or more villages owes him
    // `debtWeeks` weeks of its tax, worth at least `debtMin` coins (a `debt` tie, the village's `owes`)
    debtLords: 2,
    debtWeeks: 3,
    debtMin: 2,
    wealthProsper: 5,
    wealthCoin: [0.6, 1.4],
    seedTie: { kin: 30, debt: -10 }, // the seed score of the tie kinds `econ.seedTie` has none for
    warmDays: 14,
  },
  // The province economy and its web of relations (concept "Freemarch: економіка й відносини провінції",
  // decisions of). Goods are abstract stock of a place (a node), not items of the bag; the player sees words
  // and shop prices, never these tables. Units are loads a day; a household is the unit of `pop`. Every number is a
  // first guess, to be measured with `scripts/economy.ts`.
  econ: {
    // What one household of a node makes a day if every cell around it were of this terrain (`w` is a shore cell, the
    // river cells add `river`); the node's rate is the mean over the cells within `radius` of it, times `landShare`.
    land: {
      ".": { grain: 2, stock: 0.4, timber: 0.05, hides: 0.02 },
      f: { timber: 0.5, hides: 0.15, grain: 0.5 },
      h: { stock: 0.8, grain: 0.7, ore: 0.15, timber: 0.1, hides: 0.05 },
      s: { hides: 0.1, grain: 0.2 },
      m: { ore: 0.5, stock: 0.1 },
      "^": { ore: 0.2 },
      w: { salt: 0.2, grain: 0.2 },
    },
    river: { grain: 0.6 },
    radius: { town: 3, village: 3, castle: 2, fortress: 2 },
    landShare: { town: 0.5, village: 1, castle: 0.3, fortress: 0.3 },
    minRate: 0.01, // a land rate below this is not made at all
    // What one household uses a day; a town that lives well also wants luxury (phase 2).
    needs: { grain: 1, stock: 0.2, timber: 0.08, salt: 0.03, cloth: 0.01, tools: 0.005, hides: 0.015 },
    // Households: a village by its size (1, 2), a town, a stronghold's servants (the garrison is the lord's, apart).
    pop: { village: [[25, 45], [40, 70]], town: [100, 180], castle: [8, 16], fortress: [8, 16] },
    startDays: 10, // a node starts with this many days of what it needs in its stores
    madeDays: 5, // and this many days of what it makes but does not need
    // Price multiplier per good: what `targetDays` of need would ask over what lies in store, within `min`..`max`.
    price: { targetDays: 10, min: 0.5, max: 3 },
    prosper: [40, 60], // start range, 0..100
    order: [40, 60],
    // A village's tax share to its liege by the lord's policy; a town pays `townTax`, a stronghold none.
    tax: { fair: 0.1, greedy: 0.2, generous: 0.05, warlike: 0.15 },
    taxMax: 0.4,
    townTax: 0.05,
    // A lord's purse at the start: coin, the garrison at a castle or a fortress, the share of vassal households a levy
    // raises.
    coin: { castle: [80, 160], fortress: [60, 120] },
    garrison: { castle: [10, 14], fortress: [14, 20] },
    levyShare: 0.15,
    // A lord's way with tax and fronts, from the first of their traits found here (else fair).
    policyOf: { greedy: "greedy", cunning: "greedy", kind: "generous", devout: "generous", jovial: "generous", proud: "warlike", cold: "warlike", bitter: "warlike", stubborn: "warlike" },
    // The seed ties of a province, -100..100 on the standing's scale.
    seedTie: { liege: 20, rival: -40, pact: 20, trade: 10 },
    // How a change of the party's standing spreads one step along ties (phase 5): the place itself full, its liege
    // half, its trade partners a quarter, the liege's rival a small minus.
    spread: { self: 1, liege: 0.5, trade: 0.25, rival: -0.1 },
    tiesMax: 200,
    factsMax: 30,
    // The daily step (phase 2). A work raises what the land gives (`workBoost`, a multiplier per good); a craft work turns
    // goods into goods, up to `craftRate` loads a household a day, the share of that capacity in `share`. Prosper scales
    // all making between the two `prosperMul` ends; a node short of tools makes `noTools` of its land's yield. A garrison
    // man eats `garrisonNeeds` at the lord's seat; a town at `luxuryProsper` or above also wants `luxury` a household.
    // Stores hold at most `storeDays` of the larger of need and daily making; a gap of more than `catchUpDays` world days
    // (a long quest, being carried off downed) is lived only for its last days. The price moves `smooth` of the way to
    // its new value a day.
    workBoost: { mill: { grain: 1.2 }, sawmill: { timber: 1.3 }, mine: { ore: 1.5 }, saltpan: { salt: 1.5 }, fishery: { grain: 1.1 } },
    crafts: {
      smithy: [{ out: "tools", share: 0.5, in: { ore: 1, timber: 0.5 } }, { out: "arms", share: 0.5, in: { ore: 1, timber: 1 } }],
      weaver: [{ out: "cloth", share: 1, in: { hides: 0.5, stock: 0.5 } }],
    },
    craftRate: { town: 0.03, village: 0.01, castle: 0.05, fortress: 0.05 },
    prosperMul: [0.75, 1.25],
    noTools: 0.8,
    garrisonNeeds: { grain: 1, arms: 0.02 },
    luxuryProsper: 60,
    luxury: 0.01,
    storeDays: 60,
    catchUpDays: 30,
    smooth: 0.3,
    // Trade: the caravan of each road (`cv<i>` of the life of the roads) buys up to `haul` loads a day between its two
    // nodes, the goods with the widest price gap first, only where the gap is over `margin`; the seller keeps `keepDays`
    // of its own need and the buyer fills up to `price.targetDays` (so a market passes goods on). What it buys rides in
    // the caravan through that day and reaches the other end at the next day of the economy (phase 3); a caravan set
    // upon loses `lost` of each good, and a load for an end raided or burned meanwhile goes back where it was bought.
    // A caravan that is lost, or a road end that is raided or burned, buys nothing that day. The town's market draws
    // `imports` a household a day from beyond the province (salt, iron and luxury).
    haul: 120,
    lost: 1,
    margin: 0.15,
    keepDays: 5,
    imports: { salt: 0.08, ore: 0.02, luxury: 0.01 },
    // Money (phase 3). A load is worth `worth[g]` coins times the price where it is bought: that is the selling node's
    // sales (`sold`). The households of a node (a seat's servants too) pay out of no purse kept here; only the lords'
    // coin is kept. Every `week` days a village or the town pays its liege `tax` of what it sold that week; a village
    // whose bread costs `hungry` or more pays half of what it owes and owes the rest. A fortress is a border post: its
    // lord draws `stipend` a week from beyond the province (the realm's to take over). Then each lord pays `wage` a man
    // of the garrison (his food is bought by the seat): men who are not paid leave (never below `garrisonMin`), and the
    // seat and its villages lose `unpaidOrder` of order. Nobody hires yet: that is the lords' decisions (a later phase).
    worth: { grain: 0.04, stock: 0.3, timber: 0.15, ore: 0.4, salt: 0.5, cloth: 1, tools: 1.5, arms: 2, hides: 0.4, luxury: 3 },
    week: 7,
    hungry: 1.5,
    wage: 0.5,
    garrisonMin: 4,
    unpaidOrder: 5,
    stipend: { castle: 0, fortress: 10 },
    // What the party meets (phase 4). A good's price where the party stands reaches what it pays and is paid: `damp` of
    // the way from 1 (a sack of grain is mostly grain, a sword mostly the smith's work), held to `mulMin`..`mulMax`. The
    // twelve trade goods of the bag follow a province good each (`item`); food of the belt, gear and clothes follow
    // grain, arms and cloth. An inn's bed and the weekly living follow bread.
    item: { hide: "hides", fur: "hides", fang: "luxury", ore: "ore", wool: "cloth", cloth: "cloth", sack: "grain", honey: "luxury", feathers: "arms", tableware: "luxury", jewellery: "luxury", gems: "luxury", provisions: "grain", drink: "grain" },
    damp: { goods: 1, belt: 0.6, gear: 0.3 },
    mulMin: 0.5,
    mulMax: 2.5,
    innDamp: 0.5,
    livingDamp: 0.5,
    // Trade in lots (phase 4, "партії", a cart worth more, about 20 lots to a cart). A lot is `size`
    // loads of a good and is worth `coin` coins at a price of 1: the party's scale of money, not the province's (`worth`
    // is what the province's tax counts). A place sells only what it can spare (what it holds over `keepDays` of its
    // own need) at its price times `buy`, and takes lots at its price times `sell` while its stores have room; every lot
    // moves the price `pull` of the way to where the new stock puts it, so a market fills up as the party sells. A person
    // carries `hands` lots; a cart (bought in the town for `cart.cost`, sold back for `cart.back` of it) holds `cart.cap`.
    // A loaded cart walks `cart.slow` times slower and draws prowlers `sense` cells farther; a lost fight takes the
    // fight's share of the purse from every load too. A place `cold` or colder to the party does not deal with it.
    // Bread sold where it is short (`hungry`) is a deed: `fed` gratitude for every `fedLots` lots, at most `fedMax` a deal.
    lot: {
      size: { grain: 8, stock: 2, timber: 4, ore: 2, salt: 1, cloth: 1, tools: 1, arms: 1, hides: 2, luxury: 1 },
      coin: { grain: 2, stock: 3, timber: 2, ore: 4, salt: 5, cloth: 6, tools: 8, arms: 10, hides: 4, luxury: 14 },
      buy: 1.15,
      sell: 0.85,
      pull: 0.5,
      hands: 1,
      cart: { cap: 20, cost: 40, back: 0.5, slow: 1.25 },
      sense: 2,
      cold: -2,
      fed: 2,
      fedLots: 2,
      fedMax: 8,
    },
    // Ties move (phase 5). Every day a liege tie walks `tieStep` toward what the place makes of its lord: `liegeBase`, plus
    // `liegeProsper` a point of prosper over 50, less `liegeHungry` while bread is dear, `liegeOwes` while it owes tax
    // and `liegeTax` for each tenth of tax over the fair one. A trade tie gains `tradeGain` a day its caravan carries and
    // loses `tradeLost` when the caravan is set upon; with neither it drifts back to its seed. A pact fades `pactFade` a
    // day and is gone at 0; while it stands the roads between the town and the lord's villages trade at `pactMargin` of
    // the margin and `pactHaul` times the haul. A burned village costs the rivals' tie `feudCut`.
    tieStep: 2,
    liegeBase: 20,
    liegeProsper: 0.4,
    liegeHungry: 25,
    liegeOwes: 10,
    liegeTax: 10,
    tradeGain: 1,
    tradeLost: 8,
    tradeMax: 60,
    pactFade: 1,
    pactMargin: 0.5,
    pactHaul: 1.5,
    feudCut: 10,
    // The lords' new plans (phase 5, fronts of the DM). `protect`: a lord with `reliefCoin` coins feeds a vassal village
    // whose bread is dear, with `reliefDays` days of its grain (from the town's spare stock first). `tax`: a lord whose
    // purse holds less than `taxWeeks` weeks of wages raises his villages' tax by `taxStep`. `extort`: a hard lord short
    // of coin squeezes his rival's best-off village for `extortShare` of its spare grain and stock. `trade_pact`: a lord
    // whose village has a good cheap (`pactCheap` or less) that the town lacks (`pactDear` or more) binds a pact with the
    // town (`pactScore`). What each does to order, prosper and ties is in `plan`.
    reliefCoin: 12,
    reliefDays: 10,
    taxWeeks: 3,
    taxStep: 0.05,
    extortShare: 0.3,
    pactCheap: 0.7,
    pactDear: 1.4,
    pactScore: 40,
    plan: {
      protect: { order: 5, prosper: 3, liege: 15 },
      tax: { order: -5, liege: -10 },
      extort: { order: -10, prosper: -5, rival: -10, ownLiege: -5 },
    },
    factDays: 7, // how long the province layer and a place's plate show a fact
    // How a place lives moves (phase 6). Every day a village's or the town's prosperity walks `step` toward
    // `base`, less `hungry` while bread is dear, plus `cheap` while it is cheap (at most `cheapPrice`), less `raided`
    // while the place is raided or burnt; order walks toward `base`, less `hungry`, `raided`, and `tax` for each tenth of
    // tax over the fair one. Crossing `rich` up is a `prosper` fact; a good falling to `glut` or under is a `glut` fact.
    drift: {
      step: 0.5,
      prosper: { base: 50, hungry: 25, cheap: 10, cheapPrice: 0.8, raided: 30 },
      order: { base: 55, hungry: 20, raided: 25, tax: 10 },
      rich: 75,
      glut: 0.55,
    },
    // The economy's facts that travel as the DM's (phase 6): their visibility (local within the DM's `localCells`,
    // public to every settlement), and how many days the same kind is not told again of the same place.
    rumour: { shortage: "local", glut: "local", tax_raise: "public", caravan_lost: "public", prosper: "local", relief: "public", extort: "public", pact: "public" },
    rumourGap: 5,
    // What weighs on a townsman follows how their place lives (phase 6): a trouble of the catalogue tagged for a state
    // of the place weighs `w` times more there while it holds. `hungry`: bread is dear; `debt`: the place owes tax or pays
    // more than the fair one; `unrest`: order under `unrest`; `road`: a caravan of the place was lost in the last
    // `factDays` days.
    trouble: { w: { hungry: 4, debt: 3, unrest: 3, road: 3 }, unrest: 35 },
    // A talk opens a little cooler where bread is dear and a little warmer where the place lives well (phase 6).
    mood: { hungry: -0.5, rich: 0.25, unrest: -0.25 },
    // Errands from the flows (phase 6, the guild's board). `haul`: a found place whose bread is dear, or whose dearest
    // good costs `dear` or more and is cheaper in the town, asks for `need` lots of it (plus one a rank); the pay is
    // `reward` times the rank step times the price there (`urgency` caps it), on top of what the lots fetch. A haul let
    // run out costs the place `failOrder` of order and lifts that good's price by `failPrice` (failing forward). `tax`:
    // a lord whose village owes `min` coins or more asks the guild to collect it; at the village the debt goes to his
    // purse (a hungry village pays half), the village thinks `grudge` worse of the party and the lord counts it a kept
    // promise.
    errand: {
      haul: { dear: 1.8, need: [2, 3], reward: [8, 12], urgency: 2.5, days: [5, 8], failOrder: 5, failPrice: 0.3 },
      tax: { min: 4, reward: [6, 10], days: [5, 8], grudge: -2 },
    },
    // The party's money (phase 7). `work`: funding a work a node lacks (where its land suits it: `fits`) costs `cost`
    // coins, raises the place's prosperity `prosper` and its regard `thanks`, and the party keeps a stake of what it paid.
    // A stake in a work pays `yield` of its coins every week, times the place's prosperity over 50 (`prosperMul` ends),
    // half while bread is dear, nothing while the place is raided or burnt. `share`: a share in a road's caravan, in
    // steps of `step` coins up to `max` a road, from fame tier `fame` (decision 4: a share only after a fame tier); it
    // pays `yield` a week times the share of the week's days the caravan carried, and loses `loss` of its coins when
    // the caravan is set upon. `plot`: a plot in the town costs `cost` times the town's prosperity (`prosperMul` ends),
    // sold back for `back`; the bare plot earns nothing. What may stand on it, each once, for `build` coins:
    // a `workshop` that pays `yield` of its cost a week like a work (by the town's prosperity, half while bread is dear,
    // nothing while the town is in trouble), a `store` that keeps up to `storeCap` lots of the party's goods apart from
    // the cart, a `house` where the party sleeps for nothing in that town. They are sold with the plot, for `back` too.
    // `debt`: paying what a village owes its lord goes to his purse,
    // and the village thinks `thanks` a coin better of the party (at most `thanksMax`), its tie to the lord warms
    // `liege`. `stakesMax` holdings at most.
    invest: {
      work: {
        cost: { mill: 40, smithy: 60, tannery: 35, mine: 70, fishery: 30, market: 50, weaver: 45, sawmill: 40, saltpan: 50, palisade: 45 },
        // a village takes only these works, where it makes at least this much of the good a day (its land suits it);
        // the town takes any work it lacks
        fits: { mill: { grain: 0.4 }, sawmill: { timber: 0.1 }, mine: { ore: 0.07 }, saltpan: { salt: 0.03 }, fishery: { grain: 0.3 } },
        kinds: ["village", "town"],
        prosper: 4,
        thanks: 3,
      },
      yield: 0.04,
      prosperMul: [0.5, 1.5],
      share: { step: 20, max: 100, fame: 1, yield: 0.07, loss: 0.25 },
      plot: { cost: 150, prosperMul: [0.8, 1.3], back: 0.7, build: { workshop: 120, store: 80, house: 100 }, storeCap: 30 },
      debt: { thanks: 0.5, thanksMax: 6, liege: 5 },
      stakesMax: 12,
    },
    // Opening a road: the party pays to clear and mark a road from where it stands to a found settlement
    // that has no road to it, `base` plus `perKm` a km of the walk (at most `maxKm`); the road stands after `daysPerKm`
    // days a km (at least `minDays`). Then it is a road like the others: it is walked faster, a caravan walks it, it
    // trades with a trade tie from the seed, and both ends think `thanks` better of the party. `max` roads a world.
    road: { base: 30, perKm: 3, maxKm: 60, daysPerKm: 0.1, minDays: 2, thanks: 3, max: 6 },
    // Fairs: a town holds a fair `days` days of every `every` (its own day of the cycle, from the seed).
    // While it lasts the town's prices go `pull` of the way toward 1 each day, the caravans of its roads carry `haul`
    // times as much on a margin `margin` times as thin, and the guild's board there posts up to `hauls` haul errands
    // at once, without waiting for a posting day. The plate tells of a fair `soon` days ahead.
    fair: { every: 28, days: 3, pull: 0.25, haul: 2, margin: 0.5, hauls: 3, soon: 5 },
  },
};

const num = (n) => (Number.isFinite(Number(n)) ? Number(n) : 0);
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(num(n))));
const text = (s, max) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const ID = /^[a-z][a-z0-9]{0,15}$/;

// ---------- seeded randomness ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // a finaliser (murmur3's), which the realm plugin's copy lacks: strings that differ only in their last
  // characters must not give related numbers, or the noise below shows stripes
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
const between = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const pick = (r, list) => list[Math.floor(r() * list.length)];
export function bandOf(total) {
  return total <= 5 ? "miss" : total <= 7 ? "nobut" : total <= 10 ? "yesbut" : "full";
}
export function bandOdds(mod) {
  const odds = { miss: 0, nobut: 0, yesbut: 0, full: 0 };
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) odds[bandOf(a + b + mod)] += 1 / 36;
  return odds;
}
// a roll that depends on the order of play: the state's counter makes it repeatable
// `faces`, when given, receives the two dice: a roll the player is shown carries them (`rollOf`).
function roll2d6(st, tag, faces) {
  const r = rng(st.seed, tag, st.rngN);
  st.rngN += 1;
  const a = 1 + Math.floor(r() * 6);
  const b = 1 + Math.floor(r() * 6);
  if (faces) faces.push(a, b);
  return a + b;
}
/** What the page needs to show a roll: the dice as they fell, the modifier, the sum and what it had to reach. */
const rollOf = (what, dice, total, need) => ({ what, dice, mod: total - dice[0] - dice[1], total, ...(need ? { need } : {}) });

// ---------- time ----------
// t = 0 is day 1 at 06:00; the date changes at midnight, and the board is refilled each 06:00.
// `step` rounds the minutes down to whole steps (the screen's clock passes RULES.clockStep); none gives the exact minute.
export function clockOf(t, step) {
  const m = Math.max(0, Math.floor(num(t)));
  const s = Math.max(1, Math.floor(num(step) || 1));
  return { day: Math.floor((m + 360) / 1440) + 1, hour: (6 + Math.floor((m % 1440) / 60)) % 24, minute: m % 60 - (m % 60) % s };
}
export function durationWords(minutes, lang) {
  const m = Math.max(0, Math.round(num(minutes)));
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const mm = m % 60;
  const u = lang === "uk" ? { d: "д", h: "г", m: "хв" } : { d: "d", h: "h", m: "min" };
  if (d) return `${d} ${u.d}${h ? ` ${h} ${u.h}` : ""}`;
  if (h) return `${h} ${u.h}${mm >= 15 ? ` ${Math.round(mm / 5) * 5} ${u.m}` : ""}`;
  return `${Math.max(5, Math.round(mm / 5) * 5)} ${u.m}`;
}

// ---------- the grid ----------
const BLOCKED = "w^";
export const TERRAIN = { ".": "plain", f: "forest", h: "hills", s: "swamp", m: "mountain", "^": "peak", w: "water" };
const roadCache = new WeakMap();
function roadSet(grid) {
  let s = roadCache.get(grid);
  if (!s) {
    s = new Set();
    for (const road of grid.roads || []) for (const i of road) s.add(i);
    roadCache.set(grid, s);
  }
  return s;
}
const riverCache = new WeakMap();
function riverData(grid) {
  let data = riverCache.get(grid);
  if (!data) {
    const cells = new Set();
    for (const river of grid.rivers || []) for (const [x, y] of river) cells.add(y * grid.w + x);
    const crossings = new Map((grid.crossings || []).map((c) => [c.y * grid.w + c.x, c.kind]));
    data = { cells, crossings };
    riverCache.set(grid, data);
  }
  return data;
}
const isRiver = (grid, x, y) => riverData(grid).cells.has(y * grid.w + x);
const inGrid = (grid, x, y) => x >= 0 && y >= 0 && x < grid.w && y < grid.h;
export const terrainAt = (grid, x, y) => (inGrid(grid, x, y) ? grid.rows[y][x] : "w");
export const isRoad = (grid, x, y) => roadSet(grid).has(y * grid.w + x);
export const passable = (grid, x, y) => inGrid(grid, x, y) && !BLOCKED.includes(grid.rows[y][x]) && (!isRiver(grid, x, y) || riverData(grid).crossings.has(y * grid.w + x));
function cellMinutes(grid, x, y) {
  if (!passable(grid, x, y)) return Infinity;
  const crossing = riverData(grid).crossings.get(y * grid.w + x);
  if (crossing) return crossing === "bridge" ? RULES.step.road : RULES.fordStep;
  return isRoad(grid, x, y) ? RULES.step.road : RULES.step[grid.rows[y][x]];
}
// minutes to step from cell a into the neighbouring cell b
export function stepCost(grid, a, b) {
  const diag = a[0] !== b[0] && a[1] !== b[1];
  return Math.max(1, Math.round(cellMinutes(grid, b[0], b[1]) * (diag ? 1.4142 : 1)));
}
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function neighbours(grid, x, y, known) {
  const open = (a, b) => inGrid(grid, a, b) && (known && !known(a, b) || passable(grid, a, b));
  const out = [];
  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (!open(nx, ny)) continue;
    // no cutting a corner between two blocked cells
    if (dx && dy && (!open(x + dx, y) || !open(x, y + dy))) continue;
    out.push([nx, ny]);
  }
  return out;
}
const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

// A*: the cheapest walk from one cell to another (8 neighbours, terrain costs, roads). Null when blocked.
export function findPath(grid, from, to, known, stepForParty) {
  const open = (x, y) => inGrid(grid, x, y) && (known && !known(x, y) || passable(grid, x, y));
  if (!open(to[0], to[1]) || !open(from[0], from[1])) return null;
  const W = grid.w;
  const start = from[1] * W + from[0];
  const goal = to[1] * W + to[0];
  if (start === goal) return { path: [], minutes: 0 };
  const N = W * grid.h;
  const g = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const heap = []; // [f, idx]
  const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const push = (f, i) => {
    heap.push([f, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (!less(heap[k], heap[p])) break;
      [heap[k], heap[p]] = [heap[p], heap[k]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === k) break;
        [heap[k], heap[m]] = [heap[m], heap[k]];
        k = m;
      }
    }
    return top;
  };
  const hcost = (x, y) => {
    const dx = Math.abs(x - to[0]);
    const dy = Math.abs(y - to[1]);
    return 17 * (Math.max(dx, dy) + 0.41 * Math.min(dx, dy));
  };
  g[start] = 0;
  push(hcost(from[0], from[1]), start);
  while (heap.length) {
    const [, cur] = pop();
    if (done[cur]) continue;
    done[cur] = 1;
    if (cur === goal) break;
    const cx = cur % W;
    const cy = (cur - cx) / W;
    for (const nb of neighbours(grid, cx, cy, known)) {
      const ni = nb[1] * W + nb[0];
      if (done[ni]) continue;
      const estimated = known && !known(nb[0], nb[1]);
      const cost = g[cur] + (estimated ? Math.round(RULES.unknownStep * (cx !== nb[0] && cy !== nb[1] ? 1.4142 : 1)) : stepForParty ? stepForParty([cx, cy], nb) : stepCost(grid, [cx, cy], nb));
      if (cost < g[ni]) {
        g[ni] = cost;
        prev[ni] = cur;
        push(cost + hcost(nb[0], nb[1]), ni);
      }
    }
  }
  if (prev[goal] < 0) return null;
  const path = [];
  for (let i = goal; i !== start; i = prev[i]) path.push([i % W, (i - (i % W)) / W]);
  path.reverse();
  return { path, minutes: Math.round(g[goal]) };
}
export function pathMinutes(grid, from, path) {
  let at = from;
  let sum = 0;
  for (const c of path) {
    sum += stepCost(grid, at, c);
    at = c;
  }
  return sum;
}

// ---------- terrain generation ----------
function vnoise(seed, tag, x, y, scale) {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const sm = (t) => t * t * (3 - 2 * t);
  const u = sm(fx - x0);
  const w = sm(fy - y0);
  const v = (ix, iy) => hash(`${seed}|${tag}|${ix}|${iy}`) / 4294967296;
  return (v(x0, y0) * (1 - u) + v(x0 + 1, y0) * u) * (1 - w) + (v(x0, y0 + 1) * (1 - u) + v(x0 + 1, y0 + 1) * u) * w;
}
const fbm = (seed, tag, x, y) => 0.5 * vnoise(seed, tag, x, y, 10) + 0.32 * vnoise(seed, tag, x, y, 5) + 0.18 * vnoise(seed, tag, x, y, 2.5);
// Terrain by percentile, so every seed has the same mix: water 6%, peak 1.5%, mountain 4.5%, hills 13%, the
// rest by wetness: swamp low and wet, forest wet, plain. Rivers are separate descending runs of the same
// height field, ending at water, the edge, or a local low; each has a ford and roads turn fords into bridges.
// A world shape (experimental) bends the same field: a model picks each field from a closed list, code
// clamps it with cleanShape, and without a shape the terrain is exactly what it was.
export const SHAPE = {
  side: ["n", "s", "e", "w", "ne", "nw", "se", "sw", "center"],
  mountains: ["none", "few", "some", "many"],
  water: ["none", "lake", "sea"],
  forest: ["sparse", "normal", "dense"],
  wetness: ["dry", "normal", "wet"],
  hills: ["few", "normal", "many"],
};
export function cleanShape(raw) {
  if (!raw || typeof raw !== "object") return null;
  const pick = (k, list, d) => (list.includes(raw[k]) ? raw[k] : d);
  const out = {
    mountains: pick("mountains", SHAPE.mountains, "some"),
    mountainSide: pick("mountainSide", SHAPE.side, "center"),
    water: pick("water", SHAPE.water, "lake"),
    waterSide: pick("waterSide", SHAPE.side, "center"),
    forest: pick("forest", SHAPE.forest, "normal"),
    wetness: pick("wetness", SHAPE.wetness, "normal"),
    hills: pick("hills", SHAPE.hills, "normal"),
  };
  // the sea lies at an edge; a lake never sits in the range (a range on the sea's side stands back from the coast)
  if (out.water === "sea" && out.waterSide === "center") out.waterSide = "s";
  if (out.mountains !== "none" && out.water === "lake" && out.waterSide === out.mountainSide) out.waterSide = OPPOSITE[out.waterSide] || "s";
  return out;
}
const OPPOSITE = { n: "s", s: "n", e: "w", w: "e", ne: "sw", sw: "ne", nw: "se", se: "nw", center: "s" };
const SIDE_AT = { n: [0.5, 0.1], s: [0.5, 0.9], e: [0.9, 0.5], w: [0.1, 0.5], ne: [0.85, 0.15], nw: [0.15, 0.15], se: [0.85, 0.85], sw: [0.15, 0.85], center: [0.5, 0.5] };
function shapeBias(shape, seed, x, y, W, H) {
  const u = (x + 0.5) / W;
  const v = (y + 0.5) / H;
  const b = { m: 0, w: 0 };
  if (shape.mountains !== "none") {
    let [ax, ay] = SIDE_AT[shape.mountainSide];
    if (shape.water === "sea" && shape.waterSide === shape.mountainSide) [ax, ay] = [ax === 0.5 ? 0.5 : ax < 0.5 ? 0.36 : 0.64, ay === 0.5 ? 0.5 : ay < 0.5 ? 0.36 : 0.64];
    // a ridge along the side it stands on (a centre ridge takes a seeded direction)
    const turn = shape.mountainSide === "center" ? (hash(`${seed}|ridge`) % 180) * Math.PI / 180 : ["n", "s"].includes(shape.mountainSide) ? 0 : ["e", "w"].includes(shape.mountainSide) ? Math.PI / 2 : ["ne", "sw"].includes(shape.mountainSide) ? -Math.PI / 4 : Math.PI / 4;
    const dx = (u - ax) * (W / H);
    const dy = v - ay;
    const along = dx * Math.cos(turn) + dy * Math.sin(turn);
    const across = -dx * Math.sin(turn) + dy * Math.cos(turn);
    const amp = { few: 0.26, some: 0.36, many: 0.46 }[shape.mountains];
    b.m = amp * Math.exp(-(along * along) / (2 * 0.32 * 0.32) - (across * across) / (2 * 0.11 * 0.11));
  }
  if (shape.water === "sea") {
    const [ax, ay] = SIDE_AT[shape.waterSide];
    const d = Math.max(ax === 0.5 ? 0 : Math.abs(u - ax), ay === 0.5 ? 0 : Math.abs(v - ay));
    b.w = -0.45 * Math.max(0, 1 - d / 0.24);
  } else if (shape.water === "lake") {
    const [ax, ay] = SIDE_AT[shape.waterSide];
    const dx = (u - (ax * 0.7 + 0.15)) * (W / H);
    const dy = v - (ay * 0.7 + 0.15);
    b.w = -0.45 * Math.exp(-(dx * dx + dy * dy) / (2 * 0.13 * 0.13));
  }
  return b;
}
export function genTerrain(seed, W, H, heights, rawShape) {
  const shape = cleanShape(rawShape);
  const hs = heights || [];
  const ws = [];
  const raw = [];
  const bias = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const h0 = fbm(seed, "h", x, y);
      const b = shape ? shapeBias(shape, seed, x, y, W, H) : null;
      raw.push(h0);
      bias.push(b);
      hs.push(h0 + (b ? b.m + b.w : 0));
      ws.push(fbm(seed, "w", x, y));
    }
  const quant = (arr, q) => arr.slice().sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor(arr.length * q))];
  const share = shape
    ? {
        water: { none: 0.02, lake: 0.05, sea: 0.12 }[shape.water],
        hills: { few: 0.86, normal: 0.8, many: 0.72 }[shape.hills] - (shape.mountains === "many" ? 0.03 : 0),
        mount: { none: 0.995, few: 0.965, some: 0.945, many: 0.915 }[shape.mountains],
        peak: { none: 1.01, few: 0.99, some: 0.985, many: 0.975 }[shape.mountains],
        forest: { sparse: 0.82, normal: 0.7, dense: 0.56 }[shape.forest],
        swamp: { dry: 0.97, normal: 0.93, wet: 0.86 }[shape.wetness],
      }
    : { water: 0.06, hills: 0.8, mount: 0.945, peak: 0.985, forest: 0.7, swamp: 0.93 };
  const tWater = quant(hs, share.water);
  const tHills = quant(hs, share.hills);
  const tMount = quant(hs, Math.min(share.mount, 0.999));
  const tPeak = share.peak > 1 ? Infinity : quant(hs, share.peak);
  const tForest = quant(ws, share.forest);
  const tSwamp = quant(ws, share.swamp);
  const tLow = quant(hs, 0.6);
  // with a shape, big water and mountains stand only where the shape put them; elsewhere a pond or a hill at most
  const tPond = quant(raw, 0.012);
  const rows = [];
  for (let y = 0; y < H; y++) {
    let row = "";
    for (let x = 0; x < W; x++) {
      const hh = hs[y * W + x];
      const ww = ws[y * W + x];
      const b = bias[y * W + x];
      let c = ".";
      if (hh < tWater && (!b || b.w < -0.06 || raw[y * W + x] < tPond)) c = "w";
      else if (hh >= tPeak && (!b || b.m > 0.08)) c = "^";
      else if (hh >= tMount && (!b || b.m > 0.05)) c = "m";
      else if (hh >= tHills) c = "h";
      else if (ww >= tSwamp && hh < tLow) c = "s";
      else if (ww >= tForest) c = "f";
      row += c;
    }
    rows.push(row);
  }
  return rows;
}
// Strictly descending runs cannot loop; local lows end a run rather than inventing an uphill flow.
function makeRivers(grid, seed, heights) {
  const sources = heights.map((h, i) => [h, i]).filter(([, i]) => "hm".includes(grid.rows[Math.floor(i / grid.w)][i % grid.w]));
  sources.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const rivers = [];
  const crossings = [];
  const used = new Set();
  const count = 2 + Math.floor(rng(seed, "river-count")() * 3);
  for (const [, start] of sources) {
    if (rivers.length >= count) break;
    if (used.has(start)) continue;
    const run = [];
    let i = start;
    while (!used.has(i)) {
      const x = i % grid.w;
      const y = Math.floor(i / grid.w);
      if (BLOCKED.includes(grid.rows[y][x])) break;
      run.push([x, y]);
      if (!x || !y || x === grid.w - 1 || y === grid.h - 1) break;
      let next = i;
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (!inGrid(grid, nx, ny)) continue;
        const n = ny * grid.w + nx;
        if (heights[n] < heights[next]) next = n;
      }
      if (next === i) break;
      i = next;
    }
    if (run.length < 4) continue;
    for (const [x, y] of run) used.add(y * grid.w + x);
    const [x, y] = run[Math.floor(run.length / 2)];
    rivers.push(run);
    crossings.push({ x, y, kind: "ford" });
  }
  return { rivers, crossings };
}
// the largest group of cells the party can walk between (the world's places go there)
function mainLand(grid) {
  const W = grid.w;
  const comp = new Int32Array(W * grid.h).fill(-1);
  let best = -1;
  let bestSize = 0;
  let id = 0;
  for (let s = 0; s < comp.length; s++) {
    if (comp[s] >= 0 || !passable(grid, s % W, Math.floor(s / W))) continue;
    const stack = [s];
    comp[s] = id;
    let size = 0;
    while (stack.length) {
      const c = stack.pop();
      size++;
      const cx = c % W;
      const cy = (c - cx) / W;
      for (const nb of neighbours(grid, cx, cy)) {
        const ni = nb[1] * W + nb[0];
        if (comp[ni] < 0) {
          comp[ni] = id;
          stack.push(ni);
        }
      }
    }
    if (size > bestSize) {
      best = id;
      bestSize = size;
    }
    id++;
  }
  return (x, y) => comp[y * W + x] === best;
}

// ---------- plain names and words ----------
const NAMES = {
  en: {
    province: ["The Ashen March", "Greywater Vale", "The Hollow Reach", "Thornfield", "The Low Marches", "Stonebarrow"],
    town: ["Marketford", "Brightwell", "Oldgate", "Harrowmere"],
    village: ["Dunmere", "Willowby", "Ravenshollow", "Eastcombe", "Pellfield", "Ashby", "Coldbrook", "Stagwick", "Mossley", "Larkton", "Fenwick", "Oakridge"],
    castle: ["Highcrow Keep", "Greyhall", "Stonewatch", "Redcliff Hold"],
    fortress: ["Border Tower", "Wolfscar Fort", "Ironmarch Fort", "Northgate Fort"],
    ruins: ["the Sunken Chapel", "Old Hallow Ruins", "the Broken Abbey", "the Forgotten Hall"],
    dungeon: ["the Hollow Mine", "Deepwell Cave", "the Black Cellar", "Cairn of Echoes"],
    camp: ["Ashfall Camp", "the Brigands' Hide", "Rook's Rest", "the Wolf Den"],
    people: ["Aldric Thorne", "Mara Veld", "Joren Ashby", "Edda Marsh", "Corin Faulk", "Wynne Hartley", "Bram Oakes", "Isolde Crane", "Tobias Reeve", "Hilda Stroud", "Garrick Moss", "Nell Fairweather", "Osric Dale", "Petra Lorne", "Silas Wick", "Brenna Tull", "Hugh Penrose", "Maud Kettle", "Rafe Holloway", "Agnes Thatcher"],
    band: ["the Ashen Company", "Wolfshead Riders", "the Grey Knives", "the Rookery Gang"],
    // other adventuring companies on the roads; the first three are the names the page used before
    company: ["the Iron Foxes", "the Grey Lanterns", "the Seven Nails", "the Crooked Pikes", "the Lantern Wardens", "the Hollow Oaks", "the Salt Hounds", "the Bright Spurs"],
  },
  uk: {
    province: ["Попелясте Порубіжжя", "Сіра Долина", "Глухий Край", "Тернове Поле", "Низинне Прикордоння", "Кам'яні Могили"],
    town: ["Торгове", "Яснів", "Старі Ворота", "Гарнів"],
    village: ["Дубрівка", "Вербичі", "Вороняче", "Ліски", "Пшеничне", "Яблунів", "Холодний Брід", "Оленівка", "Мохівці", "Жайворонки", "Болотне", "Дубовий Гай"],
    castle: ["Замок Круків", "Сірий Двір", "Кам'яна Варта", "Червона Скеля"],
    fortress: ["Прикордонна Вежа", "Вовчий Форт", "Залізний Рубіж", "Північна Брама"],
    ruins: ["Затоплена Каплиця", "Давні Руїни", "Зруйноване Абатство", "Забутий Палац"],
    dungeon: ["Порожня Копальня", "Печера Глибини", "Чорний Льох", "Курган Відлуння"],
    camp: ["Табір на Попелищі", "Схованка Розбійників", "Воронячий Спочинок", "Вовче Лігво"],
    people: ["Олександр Терен", "Мирослава Вельд", "Ярема Ясень", "Едда Болотяна", "Орест Соколенко", "Віра Гартлей", "Богдан Дубенко", "Ізольда Журавель", "Тарас Возний", "Ольга Стрільчук", "Гордій Мох", "Неля Погожа", "Остап Долинський", "Петра Лорн", "Сілас Гнатюк", "Бронислава Тулько", "Гнат Пенрозенко", "Мавка Чайник", "Рафал Голобородько", "Агнеса Покрівля"],
    band: ["Попеляста Дружина", "Вовчоголові", "Сірі Ножі", "Зграя з Воронячого Гнізда"],
    company: ["Залізні Лиси", "Сірі Ліхтарі", "Сім Цвяхів", "Криві Списи", "Ліхтарна Варта", "Дуплисті Дуби", "Солоні Пси", "Ясні Остроги"],
  },
};
const names = (lang) => NAMES[lang === "uk" ? "uk" : "en"];
export const langOf = (lang) => (lang === "uk" ? "uk" : "en");

// ---------- peoples ----------
// A town or village belongs to a people. The province of today is all human; the DM hands out
// the other peoples later, with the world generation that brings more provinces. A settlement of another people takes
// its own names and its residents' names from these tables; NAMES above are the human ones.
export const RACES = ["human", "elf", "dwarf", "demon", "beastfolk"];
export const SETTLED = ["town", "village"]; // the kinds of place that belong to a people
export const raceOf = (v) => (RACES.includes(v) ? v : "human");
const PEOPLE_NAMES = {
  elf: {
    en: {
      town: ["Silverbough", "Aelmere", "Lissandor", "Starhollow"],
      village: ["Fernwhisper", "Moonbrook", "Alderglade", "Sillowen", "Dewmantle", "Ashenleaf", "Lirrin", "Cedarsong", "Willow Rest", "Nimbrae", "Thornlace", "Evenmist"],
      people: ["Aerin Velloth", "Sylvae Morrow", "Thaelis Fen", "Ilyra Dawnleaf", "Caelan Ashveil", "Neriel Sorn", "Faelis Wren", "Liriel Vane", "Elowen Marr", "Taerin Holt", "Ysolde Quill", "Vaelin Brook"],
    },
    uk: {
      town: ["Срібногілля", "Елмер", "Ліссандор", "Зоряна Улоговина"],
      village: ["Шепіт Папороті", "Місячний Струмок", "Вільхова Галява", "Сіллавен", "Росяний Плащ", "Попелистий Лист", "Ліррін", "Кедрова Пісня", "Вербовий Спочинок", "Німбре", "Тернове Мереживо", "Вечірня Імла"],
      people: ["Аерін Веллот", "Сільвея Морроу", "Таеліс Фен", "Іліра Росолист", "Келан Ешвейл", "Неріель Сорн", "Фаеліс Рен", "Ліріель Вейн", "Еловен Марр", "Таерін Голт", "Ізольда Квілл", "Ваелін Брук"],
    },
  },
  dwarf: {
    en: {
      town: ["Ironhearth", "Deepforge", "Stonemantle", "Anvilgate"],
      village: ["Copperdelve", "Grimshaft", "Bellowmoor", "Slagby", "Tinkers' Hollow", "Coalbottom", "Hammerfall", "Orebrook", "Granitewick", "Ashkettle", "Barrowdeep", "Flintholm"],
      people: ["Durgan Stonebeard", "Hilde Copperhand", "Gromm Ashanvil", "Ketta Deepdelver", "Ulfar Brassjaw", "Runa Flintmane", "Torvald Kegward", "Sigra Coalbrow", "Harnek Ironbell", "Dagna Steelvein", "Olgrim Tallowhand", "Varn Grimstone"],
    },
    uk: {
      town: ["Залізне Вогнище", "Глибока Кузня", "Кам'яна Мантія", "Ковадлова Брама"],
      village: ["Мідяна Штольня", "Похмура Шахта", "Ковальські Міхи", "Шлакове", "Лудильникова Улоговина", "Вугільне Дно", "Молотопад", "Рудний Струмок", "Гранітне", "Попелястий Казан", "Глибокий Курган", "Кременище"],
      people: ["Дурган Каменебород", "Гільде Міднорука", "Громм Ковадло", "Кетта Глибокоп", "Ульфар Латунник", "Руна Кремінна", "Торвальд Бочар", "Сігра Вугільна", "Гарнек Дзвонар", "Дагна Сталева", "Ольгрім Свічкар", "Варн Сірокамінь"],
    },
  },
  demon: {
    en: {
      town: ["Cinderhold", "Brimvault", "Ashenmaw", "Sulfurgate"],
      village: ["Emberhollow", "Smokewell", "Charrow", "Gloomvent", "Hellebore Rise", "Cindermoss", "Blackbrand", "Scorchmere", "Vexwick", "Duskember", "Pyrefold", "Ashgrin"],
      people: ["Malzra Vey", "Kethrix Sorrow", "Azzurel Thane", "Vexa Morn", "Zorvath Kell", "Ishara Blight", "Draxen Coil", "Nyxa Varr", "Belrath Hune", "Sezra Quell", "Orthak Vile", "Yvra Cinder"],
    },
    uk: {
      town: ["Жаровня", "Сірчаний Склеп", "Попеляста Паща", "Сірчана Брама"],
      village: ["Жарова Улоговина", "Димова Криниця", "Обвуглене", "Морокова Щілина", "Чемерицевий Пагорб", "Жаромох", "Чорне Тавро", "Палюче Озеро", "Векслиця", "Сутінковий Жар", "Багаттяне", "Попеляста Усмішка"],
      people: ["Мальзра Вей", "Кетрікс Сорроу", "Аззурель Тейн", "Векса Морн", "Зорват Келл", "Ішара Блайт", "Драксен Койл", "Нікса Варр", "Белрат Гюн", "Сезра Квелл", "Ортак Вайл", "Іввра Сіндер"],
    },
  },
  beastfolk: {
    en: {
      town: ["Thornden", "Hollowfang", "Brindlehold", "Mosshorn"],
      village: ["Burrowmere", "Fox Hollow", "Tusk Ford", "Pawprint", "Wolfsrun", "Bramblesett", "Antler Rest", "Hareby", "Badger's Bank", "Owlcrest", "Lynxwater", "Boar Thicket"],
      people: ["Grenn Ashpelt", "Vessa Quickpaw", "Borka Tusk", "Rill Brightear", "Haskar Greymane", "Mira Softstep", "Tobb Burrowell", "Yrsa Longclaw", "Kael Thornhide", "Nessa Fernwhisker", "Ruk Stonehoof", "Lisska Redbrush"],
    },
    uk: {
      town: ["Терновий Барліг", "Порожнє Ікло", "Строката Твердь", "Мохоріг"],
      village: ["Норове Озеро", "Лисяча Балка", "Іклів Брід", "Слід Лапи", "Вовчий Біг", "Ожинне", "Рогатий Спочинок", "Зайцеве", "Борсуків Берег", "Совиний Гребінь", "Рисяча Вода", "Кабанячі Хащі"],
      people: ["Гренн Попелошерсть", "Весса Прудколапа", "Борка Ікло", "Рілл Ясновуха", "Гаскар Сивогривий", "Міра Тихокрок", "Тобб Норик", "Ірса Довгокіготь", "Кел Терношкур", "Несса Вусата", "Рук Кам'янокопит", "Ліска Рудохвоста"],
    },
  },
};
// the names of a people in a language: the human ones are NAMES
export const namesOf = (race, lang) => (raceOf(race) === "human" ? names(lang) : PEOPLE_NAMES[race][langOf(lang)]);
// Which of the people names above are women's, by their place in the list (the same place in both languages).
const EVERY_SECOND = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19];
const WOMEN_AT = { human: EVERY_SECOND, elf: [1, 3, 5, 7, 8, 10], dwarf: [1, 3, 5, 7, 9], demon: [0, 3, 5, 7, 9, 11], beastfolk: EVERY_SECOND };
/** The names of one sex of a people. */
export const namesBySex = (race, lang, sex) => namesOf(race, lang).people.filter((_, i) => WOMEN_AT[raceOf(race)].includes(i) === (sex === "f"));
/** "f" or "m" for a name of the tables above (with or without the number a second bearer gets), else null. */
export function sexOfName(name) {
  const bare = String(name || "").replace(/ \d+$/, "");
  for (const race of RACES) for (const lang of ["en", "uk"]) {
    // the first name alone tells: `freeName` may put it with another surname of the same sex
    const i = namesOf(race, lang).people.findIndex((n) => firstOf(n) === firstOf(bare));
    if (i >= 0) return WOMEN_AT[race].includes(i) ? "f" : "m";
  }
  return null;
}
const firstOf = (name) => String(name).split(" ")[0];
const surnameOf = (name) => String(name).slice(firstOf(name).length + 1);
/** A name no one in `taken` carries: one of the table's, else a first name with another surname of the same sex (the
 *  Ukrainian surnames are gendered); a number only when even those are spent. `sex` is "f", "m" or "" for either. */
export function freeName(r, race, lang, sex, taken, n = 2) {
  const list = sex ? namesBySex(race, lang, sex) : namesOf(race, lang).people;
  const free = list.filter((x) => !taken.has(x));
  if (free.length) return pick(r, free);
  const mixed = [];
  for (const s of sex ? [sex] : ["f", "m"]) {
    const own = namesBySex(race, lang, s);
    for (const a of own) for (const b of own) {
      const name = `${firstOf(a)} ${surnameOf(b)}`;
      if (!taken.has(name)) mixed.push(name);
    }
  }
  return mixed.length ? pick(r, mixed) : `${pick(r, list)} ${n}`;
}
const everyName = (st) => new Set([...(st.people || []), ...(st.fighters || []), ...(st.folk || [])].map((x) => x.name));
/** The sex a person has: the saved one; else the one of the face the player has already seen on them (`look.sex`); else a
 *  townsman's trade word; else the table name's; else the seed's. Code keeps it: the model's names and the
 *  page's guesses from a name never decide it, so the figurine and the portrait of a person always agree. */
export function sexFor(st, p) {
  if (p.sex === "f" || p.sex === "m") return p.sex;
  if (p.look && p.look.face && (p.look.sex === "f" || p.look.sex === "m")) return p.look.sex;
  if (p.folk && p.folk.kind === "woman") return "f";
  if (p.folk && p.folk.kind === "man") return "m";
  return sexOfName(p.name) || pick(rng(st.seed, "sex", String(p.id)), ["f", "m"]);
}
/** A save from before this was added: everyone of the world has a saved sex (lords, heads, travellers, fighters, townsmen). */
export function ensureSexes(st) {
  for (const p of [...(st.people || []), ...(st.fighters || []), ...(st.folk || [])]) if (p && p.sex !== "f" && p.sex !== "m") p.sex = sexFor(st, p);
  return st;
}
/** A save from before `freeName`: a townsman or fighter with a numbered or a twin name gets a name of their own. */
export function ensureNames(st) {
  const lang = langOf(st.lang);
  const taken = everyName(st);
  const seen = new Set((st.people || []).map((x) => x.name));
  for (const p of [...(st.fighters || []), ...(st.folk || [])]) {
    if (!/ \d+$/.test(p.name) && !seen.has(p.name)) {
      seen.add(p.name);
      continue;
    }
    const race = raceOf((st.places || []).find((x) => x.id === (p.folk?.home || p.place))?.race);
    p.name = freeName(rng(st.seed, "rename", p.id), race, lang, p.sex || sexOfName(p.name) || "", taken, p.id.slice(1));
    taken.add(p.name);
    seen.add(p.name);
  }
  return st;
}
function drawNames(r, list, n) {
  const pool = list.slice();
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!pool.length) {
      out.push(`${list[i % list.length]} ${Math.floor(i / list.length) + 2}`);
      continue;
    }
    out.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
  }
  return out;
}
const T = {
  en: {
    kind: { town: "town", village: "village", castle: "castle", fortress: "border fort", ruins: "ruins", dungeon: "dungeon entrance", camp: "camp" },
    role: { lord: "lord", guildmaster: "guild master", head: "village head", bandit: "band leader", traveller: "traveller", fighter: "fighter", townsfolk: "townsfolk" },
    trait: { greedy: "greedy", honest: "honest", proud: "proud", fearful: "fearful", cunning: "cunning", kind: "kind", stubborn: "stubborn", bitter: "bitter", jovial: "jovial", devout: "devout", curious: "curious", cold: "cold" },
    land: { ".": "open fields", f: "forest", h: "hills", s: "marsh", m: "mountains", "^": "rock", w: "water" },
  },
  uk: {
    kind: { town: "містечко", village: "село", castle: "замок", fortress: "прикордонний форт", ruins: "руїни", dungeon: "вхід до підземелля", camp: "табір" },
    role: { lord: "лорд", guildmaster: "голова гільдії", head: "староста", bandit: "ватажок", traveller: "мандрівник", fighter: "боєць", townsfolk: "містянин" },
    trait: { greedy: "жадібний", honest: "чесний", proud: "гордий", fearful: "боязкий", cunning: "хитрий", kind: "добрий", stubborn: "впертий", bitter: "озлоблений", jovial: "життєрадісний", devout: "побожний", curious: "допитливий", cold: "холодний" },
    land: { ".": "поля", f: "ліс", h: "пагорби", s: "болота", m: "гори", "^": "скелі", w: "вода" },
  },
};
// The words of a world (the design notes): a world may carry its own, `st.terms`, which win over the built-in
// tables above, group by group and key by key; what it leaves out stays as built in. Shape, per language:
// `{ kind, role, trait, place, group, ui }`, each a map of short strings. `kind`, `role` and `trait` are labels, `place` is
// the phrase for a kind of place inside a prompt or the book ("lord's castle"), `group` the phrase for the band and the guild
// (`band`: "raiders", `guild`: "guild of sellswords and seekers"), `ui` replaces whole strings of the page by key.
// They are chosen when a world is made and the stored world decides: a page's snapshot cannot change them.
export const TERMS_LIMITS = { word: 80, ui: 240, uiKeys: 600, id: 40 };
export function cleanTerms(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = { v: 1, id: text(raw.id, TERMS_LIMITS.id) || "custom" };
  let any = false;
  for (const lng of ["en", "uk"]) {
    const src = raw[lng];
    if (!src || typeof src !== "object" || Array.isArray(src)) continue;
    const one = {};
    for (const group of ["kind", "role", "trait", "place", "group", "ui"]) {
      const g = src[group];
      if (!g || typeof g !== "object" || Array.isArray(g)) continue;
      const max = group === "ui" ? TERMS_LIMITS.ui : TERMS_LIMITS.word;
      const keys = Object.keys(g).filter((k) => /^[A-Za-z0-9_.:-]{1,60}$/.test(k) && typeof g[k] === "string" && g[k].trim()).slice(0, group === "ui" ? TERMS_LIMITS.uiKeys : 40);
      if (!keys.length) continue;
      one[group] = Object.fromEntries(keys.map((k) => [k, text(g[k], max)]));
      any = true;
    }
    if (Object.keys(one).length) out[lng] = one;
  }
  return any ? out : null;
}
/** One word of a world's own, or null: `terms` is `st.terms`. */
export function termOf(terms, lang, group, key) {
  const t = terms && terms[langOf(lang)];
  const v = t && t[group] && t[group][key];
  return typeof v === "string" && v ? v : null;
}
// The page tells the module the terms of the world on screen once (`useTerms`), so its many `kindName` calls need no new
// argument; the server never sets it and passes `terms` where it has a state.
let ACTIVE_TERMS = null;
export function useTerms(terms) {
  ACTIVE_TERMS = terms && typeof terms === "object" ? terms : null;
}
export const kindName = (kind, lang, terms = ACTIVE_TERMS) => termOf(terms, lang, "kind", kind) || T[langOf(lang)].kind[kind] || kind;
export const roleName = (role, lang, terms = ACTIVE_TERMS) => termOf(terms, lang, "role", role) || T[langOf(lang)].role[role] || role;
export const traitName = (trait, lang, terms = ACTIVE_TERMS) => termOf(terms, lang, "trait", trait) || T[langOf(lang)].trait[trait] || trait;

// ---------- the world ----------
function cellsWhere(grid, ok, pred) {
  const out = [];
  for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) if (ok(x, y) && !isRiver(grid, x, y) && pred(x, y, grid.rows[y][x])) out.push([x, y]);
  return out;
}
const nearest = (places, cell) => places.reduce((b, p) => (b == null || cheb([p.x, p.y], cell) < cheb([b.x, b.y], cell) ? p : b), null);

// One try at placing every place. Returns null when a place found no room, and the caller tries another sub-seed.
// `n` is how many towns, castles, villages and fortresses (a province spec's counts, phase 8); without it
// today's province: one town, one castle, four villages, one fortress. Places are found in the same order and with the
// same draws as before for today's counts, so an old seed gives the old province.
const LEGACY_COUNTS = { towns: 1, castles: 1, villages: 4, fortresses: 1 };
function placeAll(grid, seed, attempt, n) {
  const want = n || LEGACY_COUNTS;
  const r = rng(seed, "places", attempt);
  const ok = mainLand(grid);
  const placed = [];
  const find = (pred, relaxSteps) => {
    for (const k of relaxSteps) {
      const c = cellsWhere(grid, ok, (x, y, ch) => pred(x, y, ch, k));
      if (c.length) return pick(r, c);
    }
    return null;
  };
  const far = (x, y, min) => placed.every((p) => cheb([p.x, p.y], [x, y]) >= min);
  const add = (kind, cell) => {
    if (!cell) return null;
    const p = { kind, x: cell[0], y: cell[1] };
    placed.push(p);
    return p;
  };
  const relax = [1, 0.8, 0.6, 0.4];
  const dist = (x, y, p) => cheb([x, y], [p.x, p.y]);
  const distTo = (x, y, list) => list.reduce((m, p) => Math.min(m, dist(x, y, p)), Infinity);
  const town = add("town", find((x, y, ch) => ch === "." && x >= 20 && x <= 44 && y >= 12 && y <= 28, [1]));
  if (!town) return null;
  const towns = [town];
  for (let i = 1; i < want.towns; i++) {
    const t = add("town", find((x, y, ch, k) => ch === "." && x >= 6 && x <= grid.w - 7 && y >= 5 && y <= grid.h - 6 && far(x, y, 16 * k), relax));
    if (!t) return null;
    towns.push(t);
  }
  const castles = [];
  for (let i = 0; i < want.castles; i++) {
    const c = add("castle", find((x, y, ch, k) => (ch === "h" || ch === ".") && distTo(x, y, towns) >= 9 * k && distTo(x, y, towns) <= 20 / k && (i === 0 || far(x, y, 10 * k)), relax));
    if (!c) return null;
    castles.push(c);
  }
  for (let i = 0; i < want.villages; i++) {
    const v = add("village", find((x, y, ch, k) => (ch === "." || ch === "f") && distTo(x, y, towns) >= 6 * k && distTo(x, y, towns) <= 26 / k && far(x, y, 8 * k), relax));
    if (!v) return null;
  }
  const forts = [];
  for (let i = 0; i < want.fortresses; i++) {
    const f = add("fortress", find((x, y, ch, k) => (ch === "h" || ch === ".") && distTo(x, y, towns) >= (i === 0 ? 24 : 20) * k && (!castles.length || distTo(x, y, castles) >= 16 * k) && (i === 0 || distTo(x, y, forts) >= 14 * k) && far(x, y, 8 * k), relax));
    if (!f) return null;
    forts.push(f);
  }
  const ruins = add("ruins", find((x, y, ch, k) => (ch === "f" || ch === "h" || ch === ".") && far(x, y, 9 * k), relax));
  if (!ruins) return null;
  const nearMount = (x, y) => DIRS.some(([dx, dy]) => "m^".includes(terrainAt(grid, x + dx, y + dy)));
  const dungeon = add("dungeon", find((x, y, ch, k) => (ch === "h" || ch === "m" || ch === "f") && far(x, y, 10 * k) && (k < 0.8 || nearMount(x, y)), relax));
  if (!dungeon) return null;
  const den = forts[0] || castles[0] || town; // the band camps toward the border
  const camp = add("camp", find((x, y, ch, k) => (ch === "f" || ch === "h") && far(x, y, 8 * k) && dist(x, y, den) <= 16 / k, relax));
  if (!camp) return null;
  return placed;
}
/**
 * The pairs of places a road joins, in the caravans' order (the road's caravan is `cv<i>` for the i-th pair): each castle
 * to its nearest town, each village to its nearest town, each fortress to its nearest castle (a town when there is
 * none), each later town to the nearest earlier one, and in a trade crossing each village to its nearest other village
 * within `RULES.prov.crossCells`. Today's province gives [town, castle], [town, village] x 4, [castle, fortress], as before.
 * `places` need `kind`, `x`, `y` (and `id` for the crossings' order); `spec` is the province spec, or null.
 */
export function settleLinks(places, spec) {
  const of = (k) => places.filter((p) => p.kind === k);
  const towns = of("town"), castles = of("castle"), villages = of("village"), forts = of("fortress");
  const d = (a, b) => cheb([a.x, a.y], [b.x, b.y]);
  const near = (p, list) => list.reduce((b, q) => (q !== p && (b == null || d(q, p) < d(b, p)) ? q : b), null);
  const out = [];
  const push = (a, b) => {
    if (a && b && a !== b && !out.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) out.push([a, b]);
  };
  for (const c of castles) push(near(c, towns), c);
  for (const v of villages) push(near(v, towns), v);
  // a fortress is fed from the nearest castle that feeds no other fortress yet, or else from the nearest town
  const fed = new Set();
  for (const f of forts) {
    const free = castles.filter((c) => !fed.has(c));
    const from = free.length ? near(f, free) : near(f, towns);
    fed.add(from);
    push(from, f);
    if (spec) push(near(f, towns), f); // a generated province also feeds it from the market, past the castle's own needs
  }
  towns.forEach((t, i) => { if (i > 0) push(near(t, towns.slice(0, i)), t); });
  if (spec && spec.archetype === "trade_crossing") {
    for (const v of villages) {
      const w = near(v, villages);
      if (w && d(v, w) <= RULES.prov.crossCells) push(places.indexOf(v) < places.indexOf(w) ? v : w, places.indexOf(v) < places.indexOf(w) ? w : v);
    }
  }
  return out;
}
function laySettlementRoads(grid, places, spec) {
  // roads are laid nearest first among the villages (later roads walk cheaper along the earlier ones), as before
  const all = settleLinks(places, spec);
  const villageRoad = ([a, b]) => b.kind === "village" && a.kind === "town";
  const vill = all.filter(villageRoad).sort((x, y) => cheb([x[1].x, x[1].y], [x[0].x, x[0].y]) - cheb([y[1].x, y[1].y], [y[0].x, y[0].y]));
  const castleRoads = all.filter(([, b]) => b.kind === "castle");
  const links = [...castleRoads, ...vill, ...all.filter((l) => !villageRoad(l) && !castleRoads.includes(l))];
  const roads = [];
  for (const [a, b] of links) {
    const f = findPath(grid, [a.x, a.y], [b.x, b.y]);
    if (!f) continue;
    const cells = [a.y * grid.w + a.x].concat(f.path.map((c) => c[1] * grid.w + c[0]));
    for (const i of cells) {
      const crossing = (grid.crossings || []).find((c) => c.y * grid.w + c.x === i);
      if (crossing) crossing.kind = "bridge";
    }
    riverCache.delete(grid);
    roads.push(cells);
    roadCache.delete(grid); // later roads are walked cheaper along the earlier ones
    grid.roads = roads;
  }
  roadCache.delete(grid);
  return roads;
}

/**
 * A province spec as a caller may send it, cleaned: `{ id, seed, archetype, counts, pop, wealth,
 * name, warm, shape }`, or null when none was sent. Counts the spec leaves out come from its archetype's ranges, drawn
 * from the province's seed; with no archetype, today's counts. The seed is the spec's, else `<world seed>|<id>`, else
 * the world's.
 */
export function cleanProvSpec(raw, worldSeed) {
  if (!raw || typeof raw !== "object") return null;
  const P = RULES.prov;
  const id = typeof raw.id === "string" && ID.test(raw.id) ? raw.id : null;
  const seed = text(raw.seed, 60) || (id ? `${text(worldSeed, 60) || "kingmaker"}|${id}` : text(worldSeed, 60) || "kingmaker");
  const archetype = ECON_ARCHETYPES.includes(raw.archetype) ? raw.archetype : null;
  const r = rng(seed, "prov", "counts");
  const counts = {};
  for (const k of ["towns", "castles", "villages", "fortresses"]) {
    const given = Number.isFinite(Number(raw[k])) && raw[k] !== null && raw[k] !== "" ? Number(raw[k]) : null;
    const drawn = archetype ? between(r, P.counts[archetype][k][0], P.counts[archetype][k][1]) : LEGACY_COUNTS[k];
    counts[k] = clamp(given == null ? drawn : given, P.min[k], P.max[k]);
  }
  if (counts.castles + counts.fortresses < 1) counts.castles = 1; // a province has a lord
  // the land feeds its garrisons: `feed` villages a seat, more villages first, then fewer strongholds
  const seats = () => counts.castles + counts.fortresses;
  const fields = () => P.feed * seats() + P.feedTown * (counts.towns - 1);
  counts.villages = Math.max(counts.villages, Math.min(P.max.villages, fields()));
  while (counts.villages < fields() && (seats() > 1 || counts.towns > 1)) {
    if (counts.towns > 1) counts.towns--;
    else if (counts.fortresses > 0) counts.fortresses--;
    else counts.castles--;
  }
  const out = { seed, archetype, counts, warm: clamp(raw.warm == null ? P.warmDays : raw.warm, 0, 60) };
  if (id) out.id = id;
  if (Number.isFinite(Number(raw.pop)) && Number(raw.pop) > 0) out.pop = clamp(raw.pop, 20, 20000);
  if (Number.isFinite(Number(raw.wealth)) && raw.wealth !== null && raw.wealth !== "") out.wealth = clamp(raw.wealth, 0, 100);
  if (text(raw.name, 60)) out.name = text(raw.name, 60);
  const shape = cleanShape(raw.shape);
  if (shape) out.shape = shape;
  return out;
}

/** What a province keeps of its spec in `st.province.spec`: the archetype, the counts and the record's numbers. */
function provSpecOf(spec) {
  return { archetype: spec.archetype, counts: { ...spec.counts }, ...(spec.pop != null ? { pop: spec.pop } : {}), ...(spec.wealth != null ? { wealth: spec.wealth } : {}), warm: spec.warm };
}
/**
 * The ties between the lords of a province: each lord after the first is tied to the nearest earlier one (by seat). Today's
 * province (no spec) gives its two lords a rivalry, as before; a spec draws rival, pact or kin by its archetype's
 * `RULES.prov.ties` weights from the province's seed. Both lords carry the tie.
 */
function tieLords(lords, seatOf, spec, seed) {
  const d = (a, b) => cheb([seatOf(a).x, seatOf(a).y], [seatOf(b).x, seatOf(b).y]);
  for (let i = 1; i < lords.length; i++) {
    const l = lords[i];
    const other = lords.slice(0, i).reduce((b, x) => (b == null || d(x, l) < d(b, l) ? x : b), null);
    let kind = "rival";
    if (spec) {
      const w = RULES.prov.ties[spec.archetype] || RULES.prov.ties.border;
      const total = w.rival + w.pact + w.kin;
      const roll = rng(seed, "prov", "tie", l.id)() * total;
      kind = roll < w.rival ? "rival" : roll < w.rival + w.pact ? "pact" : "kin";
    }
    other.ties.push({ to: l.id, kind });
    l.ties.push({ to: other.id, kind });
  }
}
/**
 * A generated province starts lived in: `days` world days of the economy and the DM run before
 * the first one, with no party in them, so prices and stores grow uneven, a debt or a pact moves, lords take up fronts
 * and the facts of those days travel as rumours. The clock is put back where it was; what the days left (facts, fronts,
 * ties) is then kept as a page snapshot would keep it, times before the start included as the start.
 */
export function warmProvince(st, grid, days) {
  const n = clamp(days, 0, 60);
  if (!n || !st.econ) return st;
  const t0 = st.clock.t;
  const dm = ensureDm(st);
  // These days lie before the start, and the rules read a missing time (a rest, trouble, a burnt place, a lost caravan) as
  // 0, which lies after them: a time that has run out by the start is set long past for the warm-up and put back after it.
  const PAST = -1e9;
  const kept = [];
  const past = (obj, k) => {
    if (obj[k] != null && obj[k] > t0) return;
    kept.push([obj, k, k in obj, obj[k]]);
    obj[k] = PAST;
  };
  for (const id of dmOwners(st)) past(dm.rest, id);
  for (const p of st.places) for (const k of ["trouble", "burnt"]) past(p, k);
  const hadLost = !!st.lost;
  st.lost = st.lost || {};
  for (const l of st.econ.links) {
    const cv = econCaravan(st, l.a, l.b);
    if (cv) past(st.lost, cv);
  }
  st.econ.day = Math.floor(t0 / 1440) - 1 - n;
  for (let d = n; d >= 1; d--) {
    st.clock.t = t0 - d * 1440;
    econDay(st, grid);
    dmDay(st, grid);
  }
  st.clock.t = t0;
  // what the warm-up did not set again is as it was
  for (const [obj, k, had, v] of kept) {
    if (obj[k] !== PAST) continue;
    if (had) obj[k] = v;
    else delete obj[k];
  }
  if (!hadLost && !Object.keys(st.lost).length) delete st.lost;
  st.dm = cleanDm(st.dm, st.dm, st);
  st.econ = cleanEcon(st.econ, st.econ, st, grid);
  return st;
}

// A new world: the grid and the state. `plain` names only; no model is involved.
export function newWorld(opts) {
  const o = opts || {};
  // a province spec builds a generated province from the same code; none is today's province
  const spec = cleanProvSpec(o.province, text(o.seed, 60) || "kingmaker");
  const seed = spec ? spec.seed : text(o.seed, 60) || "kingmaker";
  const shapeCard = o.shape || (spec && spec.shape) || (spec && spec.archetype ? cleanShape(RULES.prov.shape[spec.archetype]) : null);
  const lang = langOf(o.lang);
  // a province drawn on a crossing numbers its places and people from its own range
  const base = Math.max(0, Math.min(1e6, Math.floor(num(o.idBase))));
  // the province's danger from its world record; none keeps today's numbers
  const danger = o.danger != null && Number.isFinite(Number(o.danger)) ? Math.max(1, Math.min(10, Math.round(Number(o.danger)))) : null;
  const W = RULES.w;
  const H = RULES.h;
  const nm = names(lang);
  let grid = null;
  let placed = null;
  const fallback = [];
  let usedAttempt = 0;
  for (let attempt = 0; attempt < 12 && !placed; attempt++) {
    const heights = [];
    grid = { v: 1, seed, w: W, h: H, cellKm: RULES.cellKm, rows: genTerrain(`${seed}#${attempt}`, W, H, heights, attempt < 8 ? shapeCard : null), roads: [] };
    Object.assign(grid, makeRivers(grid, `${seed}#${attempt}`, heights));
    if (grid.rivers.length < 2) {
      fallback.push({ grid, attempt });
      continue;
    }
    placed = placeAll(grid, seed, attempt, spec && spec.counts);
    if (placed) usedAttempt = attempt;
  }
  if (!placed) {
    fallback.sort((a, b) => b.grid.rivers.length - a.grid.rivers.length || a.attempt - b.attempt);
    for (const candidate of fallback) {
      grid = candidate.grid;
      placed = placeAll(grid, seed, candidate.attempt, spec && spec.counts);
      if (placed) { usedAttempt = candidate.attempt; break; }
    }
  }
  if (!placed) throw new Error("the generator could not place the province");
  if (o.diagnostics) grid.attempt = usedAttempt;
  if (spec && !spec.archetype) spec.archetype = archetypeOf(grid); // a spec with no archetype reads it from its land
  grid.roads = laySettlementRoads(grid, placed, spec);
  // the people of each settlement: `o.races[i]` for the i-th town or village in the order placed (the town first),
  // human when not given. Today nothing passes it; the DM's world generation will.
  let settled = 0;
  for (const p of placed) if (SETTLED.includes(p.kind)) p.race = raceOf(Array.isArray(o.races) ? o.races[settled++] : null);
  const human = (p) => !p.race || p.race === "human";
  // human names come from one stream in the order of KINDS, as before peoples, so an all-human world keeps its names
  const r = rng(seed, "names");
  const pool = {};
  for (const k of KINDS) pool[k] = drawNames(r, nm[k], placed.filter((p) => p.kind === k && human(p)).length);
  for (const race of RACES.slice(1)) {
    const rr = rng(seed, "names", race);
    for (const k of SETTLED) pool[`${race}:${k}`] = drawNames(rr, namesOf(race, lang)[k], placed.filter((p) => p.kind === k && p.race === race).length);
  }
  const places = placed.map((p, i) => ({
    id: `p${base + i + 1}`,
    kind: p.kind,
    name: pool[human(p) ? p.kind : `${p.race}:${p.kind}`].shift(),
    ...(p.race ? { race: p.race } : {}),
    x: p.x,
    y: p.y,
    size: p.kind === "town" ? 3 : p.kind === "village" ? 1 + (i % 2) : p.kind === "castle" || p.kind === "fortress" ? 2 : 1,
    found: p.kind === "town",
    hidden: p.kind === "dungeon" || p.kind === "ruins" || p.kind === "camp",
    trouble: 0,
    residents: [],
  }));
  const town = places.find((p) => p.kind === "town");
  if (o.capital === true) town.capital = true; // a kingdom's capital: the town plugin draws it larger
  const villages = places.filter((p) => p.kind === "village");
  villages.sort((a, b) => cheb([a.x, a.y], [town.x, town.y]) - cheb([b.x, b.y], [town.x, town.y]));
  villages[0].found = true; // the start village is known
  const castles = places.filter((p) => p.kind === "castle");
  const forts = places.filter((p) => p.kind === "fortress");
  const camp = places.find((p) => p.kind === "camp");
  // people: a lord for each castle and fortress, the guild master, a head for each village, the band's leader (today's
  // province: two lords, four heads)
  const pn = drawNames(rng(seed, "people"), nm.people, castles.length + forts.length + villages.length + 2);
  // a resident of another people's settlement takes a name of that people
  const kin = {};
  const nameAt = (place) => {
    if (!place || !place.race || place.race === "human") return pn.shift();
    kin[place.race] = kin[place.race] || drawNames(rng(seed, "people", place.race), namesOf(place.race, lang).people, 8);
    return kin[place.race].shift();
  };
  const tr = rng(seed, "traits");
  const traits = () => {
    const a = pick(tr, TRAITS);
    let b = pick(tr, TRAITS);
    while (b === a) b = pick(tr, TRAITS);
    return [a, b];
  };
  const people = [];
  const person = (role, place, faction) => {
    const p = { id: `n${base + people.length + 1}`, name: nameAt(place), role, place: place ? place.id : null, faction, traits: traits(), ties: [], level: "stub", met: false };
    // the table name says the sex; it is saved, so what the model later calls them cannot change it
    p.sex = sexFor({ seed }, p);
    people.push(p);
    if (place) place.residents.push(p.id);
    return p;
  };
  const lords = [...castles.map((c) => person("lord", c, "home")), ...forts.map((f) => person("lord", f, "border"))];
  const gm = person("guildmaster", town, "guild");
  const seatOf = (l) => placeById({ places }, l.place);
  const seatDist = (l, at) => cheb([at.x, at.y], [seatOf(l).x, seatOf(l).y]);
  tieLords(lords, seatOf, spec, seed);
  // the guild's patron is the castle lord nearest the town (any lord when there is no castle)
  const patrons = lords.filter((l) => seatOf(l).kind === "castle");
  const patron = (patrons.length ? patrons : lords).reduce((b, l) => (b == null || seatDist(l, town) < seatDist(b, town) ? l : b), null);
  gm.ties.push({ to: patron.id, kind: "patron" });
  for (const v of villages) {
    const h = person("head", v, "folk");
    // the nearest seat; a tie goes to the earlier lord (castles first), as the castle did before
    const lord = lords.reduce((b, l) => (b == null || seatDist(l, v) < seatDist(b, v) ? l : b), null);
    h.ties.push({ to: lord.id, kind: "vassal" });
  }
  const leader = person("bandit", null, "band");
  // a province drawn from a world's record seats the record's lord, not a new roll: the first lord takes the
  // record's name and sex, and a drawn person who happened to carry that name takes another
  const seat = o.seat && typeof o.seat === "object" && text(o.seat.name, 60) ? o.seat : null;
  if (seat && lords.length) {
    const l = lords[0];
    const name = text(seat.name, 60);
    const twin = people.find((x) => x !== l && x.name === name);
    if (twin) twin.name = freeName(rng(seed, "seat", twin.id), raceOf(placeById({ places }, twin.place)?.race), lang, twin.sex, new Set(people.map((x) => x.name)));
    l.name = name;
    if (seat.sex === "f" || seat.sex === "m") l.sex = seat.sex;
  }
  for (const x of people) {
    x.soul = rollSoul(seed, x);
    x.bond = bondFrom(x.soul);
  }
  const rb = rng(seed, "band");
  const band = {
    id: "b1",
    name: pick(rb, nm.band),
    size: between(rb, 6, 10),
    strength: between(rb, 5, 7),
    at: [camp.x, camp.y],
    path: [],
    leg: 0,
    goal: { kind: "rest", place: camp.id, phase: "stay" },
    until: 360,
    cooldown: 0,
    mood: 0,
    leader: leader.id,
  };
  const lean = spec && RULES.prov.lean[spec.archetype || ""];
  if (lean && lean.band) {
    band.strength += lean.band[0];
    band.size += lean.band[1];
  }
  if (danger != null) band.strength = clamp(band.strength + Math.trunc((danger - RULES.provDanger.plain) / RULES.provDanger.band), 1, 12);
  band.base = band.strength;
  band.baseSize = band.size;
  band.born = 0; // its levels count from the world's first day
  band.wins = 0;
  const st = {
    v: 1,
    id: "w1",
    seed,
    lang,
    looksV: 2,
    ...(cleanTerms(o.terms) ? { terms: cleanTerms(o.terms) } : {}),
    rngN: 0,
    seq: 0,
    province: { name: (spec && spec.name) || pick(rng(seed, "province"), nm.province), ...(spec ? { ...(spec.id ? { id: spec.id } : {}), spec: provSpecOf(spec) } : {}), ...(base ? { base } : {}), ...(danger != null ? { danger } : {}) },
    clock: { t: 0 },
    speed: 0,
    pause: null,
    questAt: null, // when the last road quest was offered
    ledger: emptyLedger(RULES.purse),
    debts: [],
    stays: [],
    dead: null, // set when the party has died (only after a fight fought to the end): { t, by, at }
    picture: { kind: "drawn" },
    party: { name: "", sex: "", rank: "F", level: 1, xp: 0, sheet: heroSheet("F", 1), kit: startKit("sellsword"), at: [town.x, town.y], dest: null, path: [], leg: 0, walked: 0, rest: null, stamina: RULES.stamina.max, tired: 0, over: 0, collapsed: false, rested: false, hungry: false, ate: 0, rations: RULES.rations.start, living: initialLiving(0), hp: RULES.hpMax, hpMax: RULES.hpMax, purse: RULES.purse, active: [], pts: 0, leads: [] },
    seen: Array.from({ length: H }, () => "0".repeat(W)),
    places,
    people,
    band,
    guild: { place: town.id, board: [], nextPostDay: 0, quietReason: null },
    dm: emptyDm(),
    standing: emptyStanding(),
    log: [],
  };
  // the world's counters as the start of this province's own, so nothing it makes takes an id another province holds
  const seqs = o.seqs && typeof o.seqs === "object" ? o.seqs : null;
  if (seqs) {
    for (const k of ["seq", "lairSeq", "siteSeq", "raidSeq", "prowlerSeq"]) if (num(seqs[k]) > 0) st[k] = Math.floor(num(seqs[k]));
    if (num(seqs.dm) > 0) st.dm.seq = Math.floor(num(seqs.dm));
  }
  ensureCompanies(st); // after the counters: a company's id is a world-wide one
  startPair(st);
  refreshFighters(st);
  reveal(st, grid, town.x, town.y);
  st.party.seenPaid = seenCount(st);
  ensureLairs(st, grid);
  discover(st, grid, []);
  refillBoard(st, grid);
  st.econ = buildEcon(st, grid); // the province economy, after the places and people it names
  if (spec && spec.warm) warmProvince(st, grid, spec.warm); // a generated province starts lived in (phase 8)
  emit(st, [], { k: "start", a: town.id });
  return { grid, state: st };
}

// ---------- the world: many provinces and their kingdoms (the design notes) ----------
// A world is a skeleton made at the start (`saves/<id>/world.json`): a coarse map split into provinces with borders and
// crossings, kingdoms with rulers, capitals, peoples and relations, the main figures, and a cheap record for every
// province. Phase 1 draws only the start province, from its record, with today's code (`newWorld`); the others wait for
// phase 2. Everything here is code and seeded: the same seed and setup give the same world, on the server and in the
// page's preview. The model only names things later (voice's realm step); the record's numbers are first guesses.
export const CLIMATES = ["snow", "taiga", "temperate", "steppe", "desert", "jungle", "ash", "lava"];
const CLIMATE_BANDS = ["snow", "taiga", "temperate", "steppe", "desert"]; // north to south
export const TOWNS_WORDS = ["few", "normal", "many"];
const SIDES8 = ["e", "se", "s", "sw", "w", "nw", "n", "ne"];
const WORLD_NAMES = {
  en: {
    adj: ["Ashen", "Grey", "Hollow", "Thorn", "Low", "Stone", "Red", "Iron", "Wolf", "Raven", "Silver", "Black", "Green", "High", "Cold", "Amber", "Golden", "Misty", "Bitter", "Old", "White", "Salt", "Oak", "Elder", "Dusk", "Bright", "Storm", "Frost", "Sun", "Deep"],
    noun: ["March", "Vale", "Reach", "Field", "Moor", "Downs", "Fells", "Hollow", "Wold", "Weald", "Coast", "Heath", "Shire", "Barrow", "Mark", "Dale", "Ridge", "Fen", "Plain", "Glen"],
    land: ["Valdora", "Estmark", "Carrow", "Aldmere", "Brennoch", "Sarn", "Tirvale", "Ostra", "Kaelmark", "Mirhold", "Dunmarch", "Halvard", "Ysmere", "Corvain", "Rhosk", "Velmora"],
    kingdom: (x) => `Kingdom of ${x}`,
  },
  uk: {
    // a Ukrainian adjective agrees with its noun: the masculine form is given and ends in -ий (-а, -е for the others)
    adj: ["Сірий", "Попелястий", "Глухий", "Терновий", "Низинний", "Кам'яний", "Червоний", "Залізний", "Вовчий", "Воронячий", "Срібний", "Чорний", "Зелений", "Високий", "Холодний", "Бурштиновий", "Золотий", "Туманний", "Гіркий", "Старий", "Білий", "Соляний", "Дубовий", "Сутінковий", "Ясний", "Грозовий", "Морозний", "Сонячний", "Глибокий", "Вітряний"],
    noun: [["Край", "m"], ["Долина", "f"], ["Поле", "n"], ["Порубіжжя", "n"], ["Нагір'я", "n"], ["Пуща", "f"], ["Степ", "m"], ["Берег", "m"], ["Рівнина", "f"], ["Узгір'я", "n"], ["Луг", "m"], ["Ліс", "m"], ["Гай", "m"], ["Яр", "m"], ["Кряж", "m"], ["Плесо", "n"], ["Земля", "f"], ["Пустка", "f"], ["Межа", "f"], ["Діл", "m"]],
    land: ["Вальдора", "Естмарк", "Карров", "Альдмер", "Бреннох", "Сарн", "Тірвейл", "Остра", "Кейлмарк", "Мірголд", "Дунмарш", "Гальвард", "Ізмер", "Корвейн", "Роск", "Вельмора"],
    kingdom: (x) => `Королівство ${x}`,
  },
};
const ukAgree = (adj, g) => (g === "m" ? adj : adj.replace(/ий$/, g === "f" ? "а" : "е"));
/** `n` province names of a language, all different, drawn from the seed. */
function provinceNames(r, lang, n) {
  const T = WORLD_NAMES[langOf(lang)];
  const all = [];
  for (const a of T.adj) for (const b of T.noun) all.push(Array.isArray(b) ? `${ukAgree(a, b[1])} ${b[0]}` : `${a} ${b}`);
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!all.length) { out.push(`${out[i % Math.max(1, out.length)]} ${Math.floor(i / 600) + 2}`); continue; }
    out.push(all.splice(Math.floor(r() * all.length), 1)[0]);
  }
  return out;
}

/** The setup a caller sends, cleaned: counts within bounds, climates and peoples of the closed lists, texts cut. */
export function cleanWorldSpec(raw) {
  if (!raw || typeof raw !== "object") return null;
  const W = RULES.world;
  const given = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
  const provinces = clamp(given(raw.provinces) ? raw.provinces : W.provinces.def, W.provinces.min, W.provinces.max);
  // kingdoms: a number, or a list of kingdom sketches (a name, a line, a people, a share of the land) that a model or the
  // player wrote; code keeps the closed fields and clamps the rest (fills this list from a file)
  const list = Array.isArray(raw.kingdoms) ? raw.kingdoms.filter((k) => k && typeof k === "object").slice(0, W.kingdoms.max) : null;
  const kingdoms = Math.min(provinces, clamp(list && list.length ? list.length : given(raw.kingdoms) ? raw.kingdoms : W.kingdoms.def, W.kingdoms.min, W.kingdoms.max));
  const sketches = list && list.length ? list.slice(0, kingdoms).map((k) => ({
    ...(text(k.name, 60) ? { name: text(k.name, 60) } : {}),
    ...(text(k.line, 200) ? { line: text(k.line, 200) } : {}),
    ...(RACES.includes(k.people) ? { people: k.people } : {}),
    size: given(k.size) ? Math.max(0.25, Math.min(4, Number(k.size))) : 1,
  })) : null;
  const climates = Array.isArray(raw.climates) ? CLIMATES.filter((c) => raw.climates.includes(c)) : [];
  const peoples = {};
  const rp = raw.peoples;
  if (Array.isArray(rp)) for (const x of rp) if (RACES.includes(x)) peoples[x] = 1;
  if (rp && typeof rp === "object" && !Array.isArray(rp)) for (const x of RACES) if (given(rp[x]) && Number(rp[x]) > 0) peoples[x] = Math.min(10, Number(rp[x]));
  if (!Object.keys(peoples).length) peoples.human = 1;
  const out = {
    provinces,
    kingdoms,
    climates: climates.length ? climates : CLIMATES.slice(),
    peoples,
    towns: TOWNS_WORDS.includes(raw.towns) ? raw.towns : "normal",
    premise: text(raw.premise, W.textMax),
    figures: text(raw.figures, W.textMax),
  };
  if (sketches) out.sketches = sketches;
  if (typeof raw.start === "string" && ID.test(raw.start)) out.start = raw.start;
  return out;
}

// value noise on a lattice of `step` cells, seeded; 0..1
function latticeNoise(seed, key, w, h, step) {
  const gw = Math.ceil(w / step) + 2, gh = Math.ceil(h / step) + 2;
  const r = rng(seed, "wmap", key);
  const v = Array.from({ length: gw * gh }, () => r());
  return (x, y) => {
    const fx = x / step, fy = y / step;
    const i = Math.floor(fx), j = Math.floor(fy);
    const tx = fx - i, ty = fy - j;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const at = (a, b) => v[b * gw + a];
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
    const bot = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return top + (bot - top) * sy;
  };
}
/** The size of the coarse world map for `n` provinces. */
export function worldMapSize(n) {
  const W = RULES.world;
  const t = Math.min(1, Math.max(0, (n - 1) / 199));
  const per = W.cellsPer[0] + (W.cellsPer[1] - W.cellsPer[0]) * t;
  const cells = (Math.max(1, n) * per) / W.landShare;
  const h = Math.max(10, Math.round(Math.sqrt(cells / W.aspect)));
  return { w: Math.max(16, Math.round(h * W.aspect)), h };
}
/** The land of the world map: one landmass, `landShare` of the cells; a byte per cell, 1 for land. */
export function worldLand(seed, w, h) {
  const n1 = latticeNoise(seed, "land1", w, h, Math.max(4, Math.round(h / 4)));
  const n2 = latticeNoise(seed, "land2", w, h, Math.max(2, Math.round(h / 10)));
  const val = new Float64Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x + 0.5 - w / 2) / (w / 2), dy = (y + 0.5 - h / 2) / (h / 2);
    val[y * w + x] = (1 - Math.sqrt(dx * dx + dy * dy)) * 0.9 + (n1(x, y) - 0.5) * 0.6 + (n2(x, y) - 0.5) * 0.25;
  }
  const sorted = Array.from(val).sort((a, b) => a - b);
  const cut = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * (1 - RULES.world.landShare)))];
  const land = new Uint8Array(w * h);
  for (let i = 0; i < land.length; i++) land[i] = val[i] >= cut ? 1 : 0;
  // keep the largest landmass only, so every province can be walked to
  const comp = new Int32Array(w * h).fill(-1);
  let best = -1, bestSize = 0, id = 0;
  for (let i = 0; i < land.length; i++) {
    if (!land[i] || comp[i] >= 0) continue;
    let size = 0;
    const stack = [i];
    comp[i] = id;
    while (stack.length) {
      const c = stack.pop();
      size++;
      const x = c % w, y = (c - x) / w;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (land[ni] && comp[ni] < 0) { comp[ni] = id; stack.push(ni); }
      }
    }
    if (size > bestSize) { best = id; bestSize = size; }
    id++;
  }
  for (let i = 0; i < land.length; i++) land[i] = comp[i] === best ? 1 : 0;
  return land;
}
/**
 * Which province owns each cell of the world map (-1 for the sea): the nearest centre, measured from a point shaken by
 * noise, so borders wander; then each province keeps only the piece that holds its centre, and cut-off pieces go to the
 * neighbour they touch most. Pure: the page draws the same map from the saved centres.
 */
export function worldOwners(seed, w, h, land, centres) {
  const n = centres.length;
  const owner = new Int16Array(w * h).fill(-1);
  const landCells = land.reduce((a, b) => a + b, 0);
  const radius = Math.sqrt(landCells / Math.max(1, n) / Math.PI);
  const warp = RULES.world.warp * radius;
  const nx = latticeNoise(seed, "warpx", w, h, Math.max(3, Math.round(radius)));
  const ny = latticeNoise(seed, "warpy", w, h, Math.max(3, Math.round(radius)));
  // buckets of centres, so a cell looks at the few near it
  const B = Math.max(2, Math.ceil(radius * 2));
  const bw = Math.ceil(w / B) + 1, bh = Math.ceil(h / B) + 1;
  const buckets = Array.from({ length: bw * bh }, () => []);
  centres.forEach((c, i) => buckets[Math.floor(c.y / B) * bw + Math.floor(c.x / B)].push(i));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!land[y * w + x]) continue;
    const px = x + (nx(x, y) - 0.5) * 2 * warp, py = y + (ny(x, y) - 0.5) * 2 * warp;
    let best = -1, bd = Infinity;
    const bx = Math.floor(Math.min(w - 1, Math.max(0, px)) / B), by = Math.floor(Math.min(h - 1, Math.max(0, py)) / B);
    for (let ring = 0; ring <= Math.max(bw, bh) && (best < 0 || (ring - 1) * B <= Math.sqrt(bd)); ring++) {
      for (let j = by - ring; j <= by + ring; j++) for (let i = bx - ring; i <= bx + ring; i++) {
        if (i < 0 || j < 0 || i >= bw || j >= bh) continue;
        if (Math.max(Math.abs(i - bx), Math.abs(j - by)) !== ring) continue;
        for (const k of buckets[j * bw + i]) {
          const d = (centres[k].x - px) ** 2 + (centres[k].y - py) ** 2;
          if (d < bd || (d === bd && k < best)) { bd = d; best = k; }
        }
      }
    }
    owner[y * w + x] = best;
  }
  centres.forEach((c, i) => { owner[c.y * w + c.x] = i; });
  // one piece each: what cannot be reached from its own centre goes to the neighbour it touches most
  for (let pass = 0; pass < 6; pass++) {
    const reached = new Uint8Array(w * h);
    centres.forEach((c, i) => {
      const stack = [c.y * w + c.x];
      reached[stack[0]] = 1;
      while (stack.length) {
        const cell = stack.pop();
        const x = cell % w, y = (cell - x) / w;
        for (const [ax, ay] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (ax < 0 || ay < 0 || ax >= w || ay >= h) continue;
          const ni = ay * w + ax;
          if (!reached[ni] && owner[ni] === i) { reached[ni] = 1; stack.push(ni); }
        }
      }
    });
    let moved = 0;
    for (let cell = 0; cell < owner.length; cell++) {
      if (owner[cell] < 0 || reached[cell]) continue;
      const x = cell % w, y = (cell - x) / w;
      const votes = {};
      for (const [ax, ay] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (ax < 0 || ay < 0 || ax >= w || ay >= h) continue;
        const o = owner[ay * w + ax];
        if (o >= 0 && o !== owner[cell] && reached[ay * w + ax]) votes[o] = (votes[o] || 0) + 1;
      }
      const keys = Object.keys(votes).map(Number).sort((a, b) => votes[b] - votes[a] || a - b);
      if (keys.length) { owner[cell] = keys[0]; moved++; }
    }
    if (!moved) break;
  }
  return owner;
}
/** The owner map of a saved world (the page draws it): the same land and owners `makeWorld` made. */
export function worldRaster(world) {
  const { w, h } = world.map;
  const land = worldLand(world.seed, w, h);
  return { w, h, owner: worldOwners(world.seed, w, h, land, world.provinces.map((p) => ({ x: p.x, y: p.y }))) };
}

const weighted = (r, weights) => {
  const keys = Object.keys(weights).filter((k) => weights[k] > 0);
  const total = keys.reduce((a, k) => a + weights[k], 0);
  let roll = r() * total;
  for (const k of keys) { roll -= weights[k]; if (roll < 0) return k; }
  return keys[keys.length - 1];
};
/** The nearest climate the setup allows: a band moves to the nearest allowed band, the odd kinds to their band's. */
function allowedClimate(c, band, allowed) {
  if (allowed.includes(c)) return c;
  const dist = (x) => {
    const bi = CLIMATE_BANDS.indexOf(x);
    if (bi >= 0) return Math.abs(bi - band);
    return x === "jungle" ? Math.abs(3 - band) + 0.5 : 4;
  };
  return allowed.slice().sort((a, b) => dist(a) - dist(b) || CLIMATES.indexOf(a) - CLIMATES.indexOf(b))[0];
}

/**
 * The skeleton of a new world from a seed and a setup (`cleanWorldSpec`): the map, the provinces' records, borders and
 * crossings, kingdoms, the main figures and a plain premise. Pure and seeded.
 */
export function makeWorld(seed, rawSpec, lang) {
  const spec = cleanWorldSpec(rawSpec || {});
  const W = RULES.world;
  const L = langOf(lang);
  const s = `${text(seed, 60) || "kingmaker"}`;
  const N = spec.provinces;
  const { w, h } = worldMapSize(N);
  const land = worldLand(s, w, h);
  const landCells = [];
  for (let i = 0; i < land.length; i++) if (land[i]) landCells.push(i);
  // centres: Mitchell's best candidate, so provinces are spread evenly
  const rc = rng(s, "world", "centres");
  const centres = [];
  for (let i = 0; i < N; i++) {
    let best = null, bd = -1;
    for (let k = 0; k < 14; k++) {
      const cell = landCells[Math.floor(rc() * landCells.length)];
      const x = cell % w, y = (cell - x) / w;
      if (centres.some((c) => c.x === x && c.y === y)) continue;
      const d = centres.length ? Math.min(...centres.map((c) => (c.x - x) ** 2 + (c.y - y) ** 2)) : 1;
      if (d > bd) { bd = d; best = { x, y }; }
    }
    if (!best) best = (() => { for (const cell of landCells) { const x = cell % w, y = (cell - x) / w; if (!centres.some((c) => c.x === x && c.y === y)) return { x, y }; } return null; })();
    if (!best) break;
    centres.push(best);
  }
  const owner = worldOwners(s, w, h, land, centres);
  const n = centres.length;
  const pad = n >= 100 ? 3 : 2;
  const pid = (i) => `v${String(i + 1).padStart(pad, "0")}`;
  // borders (length in touching cell edges), coasts and the side the sea lies on
  const borderLen = new Map();
  const coastVec = Array.from({ length: n }, () => ({ x: 0, y: 0, c: 0 }));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = owner[y * w + x];
    if (o < 0) continue;
    for (const [ax, ay] of [[x + 1, y], [x, y + 1], [x - 1, y], [x, y - 1]]) {
      const out = ax < 0 || ay < 0 || ax >= w || ay >= h;
      const q = out ? -1 : owner[ay * w + ax];
      if (q < 0) { coastVec[o].x += ax - centres[o].x; coastVec[o].y += ay - centres[o].y; coastVec[o].c++; continue; }
      if (q > o && (ax > x || ay > y)) borderLen.set(`${o}|${q}`, (borderLen.get(`${o}|${q}`) || 0) + 1);
      else if (q < o && (ax > x || ay > y)) borderLen.set(`${q}|${o}`, (borderLen.get(`${q}|${o}`) || 0) + 1);
    }
  }
  const nb = Array.from({ length: n }, () => []);
  const borders = [];
  for (const [key, len] of [...borderLen.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const [a, b] = key.split("|").map(Number);
    nb[a].push(b);
    nb[b].push(a);
    borders.push({ a, b, len });
  }
  // graph distances (BFS), for capitals and the start
  const hops = (from) => {
    const d = new Array(n).fill(Infinity);
    d[from] = 0;
    const q = [from];
    for (let qi = 0; qi < q.length; qi++) for (const m of nb[q[qi]]) if (d[m] === Infinity) { d[m] = d[q[qi]] + 1; q.push(m); }
    return d;
  };
  // climate by latitude, shaken; jungle on a warm coast; lava patches with ash around them; then what the setup allows
  const climate = new Array(n);
  const band = new Array(n);
  const rcl = rng(s, "world", "climate");
  for (let i = 0; i < n; i++) {
    const lat = (centres[i].y + 0.5) / h + (rcl() - 0.5) * 2 * W.bandNoise;
    const b = W.bands.findIndex((edge) => lat < edge);
    band[i] = b < 0 ? CLIMATE_BANDS.length - 1 : b;
    climate[i] = CLIMATE_BANDS[band[i]];
  }
  for (let i = 0; i < n; i++) for (const m of nb[i]) if (Math.abs(band[i] - band[m]) > 1) { band[i] = Math.round((band[i] + band[m]) / 2); climate[i] = CLIMATE_BANDS[band[i]]; }
  const coast = coastVec.map((v) => v.c >= 2);
  for (let i = 0; i < n; i++) if (band[i] >= 3 && coast[i] && rcl() < W.jungle) climate[i] = "jungle";
  if (n >= 4 && (spec.climates.includes("lava") || spec.climates.includes("ash"))) {
    const patches = Math.max(1, Math.round(n / W.lavaPer));
    for (let k = 0; k < patches; k++) {
      const open = [];
      for (let i = 0; i < n; i++) if (climate[i] !== "lava" && climate[i] !== "ash") open.push(i);
      if (!open.length) break;
      const at = open[Math.floor(rcl() * open.length)];
      climate[at] = spec.climates.includes("lava") ? "lava" : "ash";
      if (spec.climates.includes("ash")) for (const m of nb[at]) if (climate[m] !== "lava" && rcl() < 0.6) climate[m] = "ash";
    }
  }
  for (let i = 0; i < n; i++) climate[i] = allowedClimate(climate[i], band[i], spec.climates);
  // kingdoms: capitals far apart on the graph, then each grows over its cheapest neighbours (a share of land by sketch)
  const K = Math.min(spec.kingdoms, n);
  const rk = rng(s, "world", "kingdoms");
  const capitals = [Math.floor(rk() * n)];
  const near = hops(capitals[0]);
  while (capitals.length < K) {
    let best = -1, bd = -1;
    for (let i = 0; i < n; i++) {
      if (capitals.includes(i)) continue;
      const d = near[i] + rk() * 0.5;
      if (d > bd) { bd = d; best = i; }
    }
    capitals.push(best);
    const d2 = hops(best);
    for (let i = 0; i < n; i++) near[i] = Math.min(near[i], d2[i]);
  }
  const size = (k) => (spec.sketches && spec.sketches[k] ? spec.sketches[k].size : 1);
  const holder = new Array(n).fill(-1);
  const cost = new Array(n).fill(Infinity);
  const edgeCost = new Map();
  const costOf = (a, b) => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (!edgeCost.has(key)) edgeCost.set(key, 1 + rng(s, "world", "edge", key)() * 0.9);
    return edgeCost.get(key);
  };
  const open = [];
  // a kingdom grows dearer as it grows, so one crown does not swallow the map
  const held = new Array(K).fill(0);
  const fair = n / K;
  capitals.forEach((c, k) => { holder[c] = k; cost[c] = 0; open.push([0, c, k]); });
  while (open.length) {
    open.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const [c0, at, k] = open.shift();
    if (c0 > cost[at] || holder[at] !== k) continue;
    held[k]++;
    for (const m of nb[at]) {
      const c = c0 + (costOf(at, m) / size(k)) * (1 + held[k] / (fair * size(k)));
      if (c < cost[m]) { cost[m] = c; holder[m] = k; open.push([c, m, k]); }
    }
  }
  for (let i = 0; i < n; i++) if (holder[i] < 0) holder[i] = 0;
  // peoples: each kingdom a main people (by the setup's weights and its capital's climate), each province a minority or none
  const rp = rng(s, "world", "peoples");
  const affinity = (race, c) => ((W.affinity[race] || {})[c] || 1);
  const main = [];
  let pool = { ...spec.peoples };
  for (let k = 0; k < K; k++) {
    if (spec.sketches && spec.sketches[k] && spec.sketches[k].people && spec.peoples[spec.sketches[k].people]) { main.push(spec.sketches[k].people); continue; }
    if (!Object.keys(pool).length) pool = { ...spec.peoples };
    const weights = {};
    for (const race of Object.keys(pool)) weights[race] = pool[race] * affinity(race, climate[capitals[k]]);
    const race = weighted(rp, weights);
    main.push(race);
    delete pool[race];
  }
  const kinds = Object.keys(spec.peoples);
  const peoplesOf = new Array(n);
  for (let i = 0; i < n; i++) {
    const own = main[holder[i]];
    if (kinds.length < 2 || rp() < W.pure) { peoplesOf[i] = { [own]: 1 }; continue; }
    const across = nb[i].map((m) => main[holder[m]]).filter((x) => x !== own);
    let second;
    if (across.length) second = across[Math.floor(rp() * across.length)];
    else {
      const weights = {};
      for (const race of kinds) if (race !== own) weights[race] = spec.peoples[race] * affinity(race, climate[i]);
      second = weighted(rp, weights);
    }
    const share = Math.round((W.minority[0] + rp() * (W.minority[1] - W.minority[0])) * 100) / 100;
    peoplesOf[i] = { [own]: Math.round((1 - share) * 100) / 100, [second]: share };
  }
  // figures: a ruler and an heir for each kingdom, a lord for every province that is not a capital, a hero and a villain
  const taken = new Set();
  const people = [];
  const rf = rng(s, "world", "figures");
  const tr = rng(s, "world", "traits");
  const figure = (role, race, kingdom, province, main_) => {
    const sex = rf() < 0.5 ? "f" : "m";
    const name = freeName(rf, race, L, sex, taken, people.length + 2);
    taken.add(name);
    const a = pick(tr, TRAITS);
    let b = pick(tr, TRAITS);
    while (b === a) b = pick(tr, TRAITS);
    const f = { id: `f${people.length + 1}`, name, sex, race, role, ...(kingdom != null ? { kingdom: `k${kingdom + 1}` } : {}), ...(province != null ? { province: pid(province) } : {}), traits: [a, b], ...(main_ ? { main: true } : {}) };
    people.push(f);
    return f;
  };
  const rulers = capitals.map((c, k) => figure("ruler", main[k], k, c, true));
  capitals.forEach((c, k) => figure("heir", main[k], k, c, true));
  const lordOf = new Array(n);
  capitals.forEach((c, k) => { lordOf[c] = rulers[k].id; });
  for (let i = 0; i < n; i++) if (lordOf[i] == null) lordOf[i] = figure("lord", Object.keys(peoplesOf[i])[0], holder[i], i, false).id;
  if (n >= 3) for (const role of ["hero", "villain"].slice(0, W.heroes)) figure(role, weighted(rf, spec.peoples), null, Math.floor(rf() * n), true);
  // relations between kingdoms: neighbours lean colder, the same people warmer
  const touching = new Set();
  for (const b of borders) if (holder[b.a] !== holder[b.b]) touching.add(`${Math.min(holder[b.a], holder[b.b])}|${Math.max(holder[b.a], holder[b.b])}`);
  const rr = rng(s, "world", "relations");
  const rel = Array.from({ length: K }, () => ({}));
  for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) {
    const [lo, hi] = touching.has(`${a}|${b}`) ? W.relation.near : W.relation.far;
    const v = Math.max(-100, Math.min(100, Math.round(lo + rr() * (hi - lo)) + (main[a] === main[b] ? W.relation.kin : 0)));
    rel[a][`k${b + 1}`] = v;
    rel[b][`k${a + 1}`] = v;
  }
  const kNames = (() => {
    const T = WORLD_NAMES[L];
    const lands = drawNames(rng(s, "world", "kingdom names"), T.land, K);
    return lands.map((x, k) => (spec.sketches && spec.sketches[k] && spec.sketches[k].name) || T.kingdom(x));
  })();
  const kingdoms = capitals.map((c, k) => ({
    id: `k${k + 1}`,
    name: kNames[k],
    ...(spec.sketches && spec.sketches[k] && spec.sketches[k].line ? { line: spec.sketches[k].line } : {}),
    ruler: rulers[k].id,
    heir: people.find((f) => f.role === "heir" && f.kingdom === `k${k + 1}`).id,
    capital: pid(c),
    peoples: [main[k]],
    relations: rel[k],
  }));
  // records
  const pnames = provinceNames(rng(s, "world", "province names"), L, n);
  const ra = rng(s, "world", "records");
  const provinces = [];
  for (let i = 0; i < n; i++) {
    const c = climate[i];
    const C = W.climate[c];
    const arche = { ...C.arche };
    if (nb[i].some((m) => holder[m] !== holder[i])) arche.border = (arche.border || 0) + W.border;
    if (coast[i]) arche.trade_crossing = (arche.trade_crossing || 0) + W.coast;
    const archetype = weighted(ra, arche);
    const isCapital = capitals.includes(i);
    const v = coastVec[i];
    const side = coast[i] && (v.x || v.y) ? SIDES8[((Math.round(Math.atan2(v.y, v.x) / (Math.PI / 4)) % 8) + 8) % 8] : null;
    // the terrain card: the archetype's, bent by the climate; a sea only on a coast, on the side the sea lies
    const card = { ...RULES.prov.shape[archetype], ...C.shape };
    if (side) Object.assign(card, { water: "sea", waterSide: side });
    else if (card.water === "sea") card.water = "lake";
    const shape = cleanShape(card);
    // the counts: the archetype's draw, moved by the setup's word for towns and a capital's extra town
    const shift = W.towns[spec.towns] + 0;
    const P = RULES.prov;
    const draw = (k) => between(ra, P.counts[archetype][k][0], P.counts[archetype][k][1]);
    const raw = { towns: draw("towns") + (isCapital ? W.capital.towns : 0) + Math.max(0, shift), castles: Math.max(isCapital ? 1 : 0, draw("castles")), villages: draw("villages") + shift * 2, fortresses: draw("fortresses") };
    if (shift < 0) raw.towns = Math.max(1, raw.towns + shift);
    const counts = cleanProvSpec({ archetype, ...raw }, s).counts;
    const E = RULES.econ.pop;
    const mid = (r2) => (r2[0] + r2[1]) / 2;
    const households = Math.round((counts.villages * mid(E.village[1]) * 0.8 + counts.towns * mid(E.town) + (counts.castles + counts.fortresses) * mid(E.castle)) * C.yield);
    const lean = RULES.prov.lean[archetype] || {};
    const border = nb[i].some((m) => holder[m] !== holder[i]);
    provinces.push({
      id: pid(i),
      name: pnames[i],
      x: centres[i].x,
      y: centres[i].y,
      kingdom: `k${holder[i] + 1}`,
      lord: lordOf[i],
      capital: isCapital,
      climate: c,
      coast: coast[i],
      archetype,
      shape,
      peoples: peoplesOf[i],
      counts,
      pop: Math.max(20, households),
      wealth: clamp(between(ra, W.wealth[0], W.wealth[1]) + (lean.prosper || 0) + (isCapital ? W.capital.wealth : 0), 0, 100),
      levy: Math.round(households * W.levyShare),
      garrison: Math.round((counts.castles * W.garrison.castle + counts.fortresses * W.garrison.fortress) * (lean.garrison || 1)),
      order: clamp(between(ra, W.order[0], W.order[1]) + (lean.order || 0) + (isCapital ? W.capital.order : 0) + (border ? W.borderOrder : 0), 0, 100),
      neighbours: nb[i].slice().sort((a, b) => a - b).map(pid),
      drawn: false,
      pending: [],
      seen: false,
    });
  }
  for (const p of provinces) p.danger = provinceDanger(s, p);
  // crossings: one to three on every border, a pass where either side is high, a ford now and then, else a road
  const rx = rng(s, "world", "crossings");
  const high = (i) => ["snow", "lava"].includes(climate[i]) || provinces[i].archetype === "mining";
  const worldBorders = borders.map((b) => {
    const count = 1 + (b.len >= W.crossings[0] ? 1 : 0) + (b.len >= W.crossings[1] ? 1 : 0);
    const crossings = [];
    for (let k = 0; k < count; k++) {
      const roll = rx();
      crossings.push({ kind: (high(b.a) || high(b.b)) && roll < 0.6 ? "pass" : roll > 0.75 ? "ford" : "road" });
    }
    return { a: pid(b.a), b: pid(b.b), len: b.len, crossings };
  });
  // the start: the one the setup names, else a province that is not a capital nor lava or ash, with the most neighbours
  let start = spec.start && provinces.some((p) => p.id === spec.start) ? spec.start : null;
  if (!start) {
    const mild = provinces.filter((p) => !p.capital && p.climate !== "lava" && p.climate !== "ash");
    const cands = mild.length ? mild : provinces.filter((p) => !p.capital);
    const list = cands.length ? cands : provinces;
    start = list.slice().sort((a, b) => b.neighbours.length - a.neighbours.length || (a.id < b.id ? -1 : 1))[0].id;
    // a start code picks is no harder than a province before danger, so a new hero starts as before
    const sp = provinces.find((p) => p.id === start);
    sp.danger = Math.min(sp.danger, RULES.provDanger.plain);
  }
  const world = { v: 1, seed: s, lang: L, map: { w, h }, start, setup: spec, kingdoms, people, provinces, borders: worldBorders, premise: "", told: false };
  world.premise = plainPremise(world);
  return world;
}
const PREMISE = {
  en: {
    one: (n, k) => `${n} ${n === 1 ? "province lies" : "provinces lie"} under one crown, ${k}.`,
    many: (n, c) => `${n} provinces are split between ${c} crowns.`,
    cold: (a, b) => `${a} and ${b} distrust each other across their border.`,
    warm: (a, b) => `${a} and ${b} keep an old friendship.`,
  },
  uk: {
    one: (n, k) => `${n} ${pluralForm(n, ["провінція", "провінції", "провінцій"])} під однією короною: ${k}.`,
    many: (n, c) => `${n} ${pluralForm(n, ["провінцію", "провінції", "провінцій"])} поділили між собою ${c} ${pluralForm(c, ["корона", "корони", "корон"])}.`,
    cold: (a, b) => `${a} і ${b} не довіряють одне одному через спільний кордон.`,
    warm: (a, b) => `${a} і ${b} тримаються давньої дружби.`,
  },
};
/** A premise in code's words, the fallback when no model wrote one: the size of the world and its coldest and warmest ties. */
export function plainPremise(world) {
  const T = PREMISE[langOf(world.lang)];
  const ks = world.kingdoms;
  const n = world.provinces.length;
  if (ks.length === 1) return T.one(n, ks[0].name);
  const pairs = [];
  for (const a of ks) for (const b of ks) if (a.id < b.id) pairs.push([a, b, a.relations[b.id] || 0]);
  pairs.sort((x, y) => x[2] - y[2] || (x[0].id + x[1].id < y[0].id + y[1].id ? -1 : 1));
  const out = [T.many(n, ks.length)];
  const cold = pairs[0];
  if (cold && cold[2] < 0) out.push(T.cold(cold[0].name, cold[1].name));
  const warm = pairs[pairs.length - 1];
  if (warm && warm !== cold && warm[2] > 20) out.push(T.warm(warm[0].name, warm[1].name));
  return out.join(" ");
}
/** The province records' look: which kingdom holds a province, read from the world. */
export const kingdomOf = (world, kid) => (world && world.kingdoms.find((k) => k.id === kid)) || null;
export const figureOf = (world, fid) => (world && world.people.find((f) => f.id === fid)) || null;
export const provinceOf = (world, pid) => (world && world.provinces.find((p) => p.id === pid)) || null;

/**
 * What `newWorld` needs to draw a province from its record: a province spec (the record's archetype, counts, households,
 * wealth, name and terrain card, with the province's own seed), the peoples of its settlements, the lord it seats and
 * whether its town is a capital. `over` is what the player changed on the start screen for the start province (a kind,
 * counts, households, wealth, the days of history, a name); "classic" for the kind keeps today's counts and land.
 */
export function drawSpecOf(world, pid, over) {
  const rec = provinceOf(world, pid);
  if (!rec) return null;
  const o = over && typeof over === "object" ? over : {};
  const classic = o.archetype === "classic";
  const archetype = classic ? null : ECON_ARCHETYPES.includes(o.archetype) ? o.archetype : rec.archetype;
  const own = !classic && archetype === rec.archetype;
  const given = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
  const province = { id: rec.id, seed: `${world.seed}|${rec.id}`, warm: given(o.warm) ? o.warm : RULES.prov.warmDays };
  if (archetype) province.archetype = archetype;
  for (const k of ["towns", "castles", "villages", "fortresses"]) {
    if (given(o[k])) province[k] = Number(o[k]);
    else if (own) province[k] = rec.counts[k];
  }
  if (!classic) province.shape = rec.shape;
  province.pop = given(o.pop) ? Number(o.pop) : own && !["towns", "castles", "villages", "fortresses"].some((k) => given(o[k])) ? rec.pop : undefined;
  if (province.pop === undefined) delete province.pop;
  province.wealth = given(o.wealth) ? Number(o.wealth) : rec.wealth;
  province.name = text(o.name, 60) || rec.name;
  // the peoples of the settlements in the order placed (the town first, which is always the main people's)
  const r = rng(world.seed, "world", "settled", rec.id);
  const kinds = Object.keys(rec.peoples);
  const races = [];
  for (let i = 0; i < 24; i++) races.push(i === 0 ? kinds[0] : weighted(r, rec.peoples));
  const lord = figureOf(world, rec.lord);
  return { province, races, seat: lord ? { name: lord.name, sex: lord.sex } : null, capital: !!rec.capital, ...(Number.isFinite(rec.danger) ? { danger: rec.danger } : {}) };
}
/**
 * After a province is drawn, its record says what the drawn province really is: the name, archetype, counts, households
 * and the drawn lord's id (`seat`, local to the province's file: qualified ids are phase 2). The world is changed in place.
 */
export function noteDrawn(world, pid, st) {
  const rec = provinceOf(world, pid);
  if (!rec) return world;
  const spec = st.province && st.province.spec;
  rec.name = st.province.name;
  if (spec) {
    if (spec.archetype) rec.archetype = spec.archetype;
    rec.counts = { ...spec.counts };
  }
  if (st.econ && st.econ.nodes) {
    const pop = Object.values(st.econ.nodes).reduce((a, x) => a + (Number(x && x.pop) || 0), 0);
    if (pop > 0) rec.pop = Math.round(pop);
  }
  const lord = figureOf(world, rec.lord);
  const seat = lord && st.people.find((p) => p.role === "lord" && p.name === lord.name);
  if (seat) rec.seat = seat.id;
  rec.drawn = { t: st.clock.t };
  rec.seen = true;
  return world;
}

// ---------- crossing into another province (the design notes sections 3 and 4) ----------
// Only one province is ever in `state.json`: the one the party is in, in the shape the code has always read. The others
// wait in `saves/<id>/provinces/<pid>/` (their part of the state and their grid). A province is drawn by code the first
// time the party crosses into it, from its record, and kept; it does not live while the party is away yet (phase 5).
// Ids never clash between provinces: every province but the start draws its places and people from its own number range
// (`idBaseOf`), and the world's counters (the `seq`s below) are never reset, so a lair, site, fact or passer-by made in one
// province never takes an id another holds. World-level files (words, book, memory, talks, towns) keep bare ids.
/** The parts of the state that belong to the province the party is in: saved with it on a crossing, loaded with the next. */
export const PROVINCE_KEYS = ["province", "places", "people", "band", "guild", "seen", "dm", "lairs", "lairNext", "raids", "prowlers", "sites", "econ", "folk", "shops", "lost", "job", "jobAt", "jobFrom", "debts", "stays", "persuaded", "flirted", "askedOut", "gifted", "patience", "standing", "dungeons", "companies", "houses"];
/** The party's own records that point at one province's places and goods. */
export const PARTY_LOCAL = ["leads", "visited", "holdings", "seenPaid"];
/** The counters that name new things; they stay with the world and only grow. */
export const WORLD_SEQS = ["seq", "lairSeq", "siteSeq", "raidSeq", "prowlerSeq", "folkSeq", "shopSeq", "mateSeq", "whoSeq"];
/** The first number of a province's place and person ids: 0 for the start (drawn in phase 1 with bare `p1`, `n1`), else
 *  1000 per position in the world's list, so `v05` draws `p5001`, `n5001`. */
export function idBaseOf(world, pid) {
  if (!world || pid === world.start) return 0;
  const i = world.provinces.findIndex((p) => p.id === pid);
  return i < 0 ? 0 : (i + 1) * 1000;
}
/** A new person's id in the province the party is in: within its range, never one already taken. */
export function freePersonId(st) {
  const base = num(st.province && st.province.base);
  let n = base + st.people.length + 1;
  while (st.people.some((p) => p.id === `n${n}`)) n++;
  return `n${n}`;
}
/** A province record's danger, 1..10: its wealth and order against 50, its archetype and climate, and a roll
 *  of its own (its own stream, so nothing else in the world moves). */
export function provinceDanger(seed, rec) {
  const D = RULES.provDanger;
  const roll = (rng(seed, "world", "danger", rec.id)() * 2 - 1) * D.roll;
  const v = D.base + (50 - num(rec.wealth)) / D.wealth + (50 - num(rec.order)) / D.order + num(D.arche[rec.archetype]) + num(D.climate[rec.climate]) + roll;
  return Math.max(1, Math.min(10, Math.round(v)));
}
/** The id of the province the party is in: its own id, else the world's start (a save from before phase 2). */
export const hereOf = (st, world) => (st && st.province && st.province.id) || (world && world.start) || null;
/**
 * The border crossings of a drawn province: one cell on the grid's edge toward each neighbour on the world map, passable
 * and reachable from the town, at least 4 cells from another crossing. The kind is the border's first crossing (road,
 * ford, pass). Pure: the same grid and world give the same cells.
 */
export function provinceExits(world, pid, grid, places) {
  const rec = provinceOf(world, pid);
  if (!rec || !grid) return [];
  const W = grid.w;
  const H = grid.h;
  const town = (places || []).find((p) => p.kind === "town");
  const from = town ? [town.x, town.y] : [W >> 1, H >> 1];
  const out = [];
  const nbs = (rec.neighbours || []).map((id) => provinceOf(world, id)).filter(Boolean);
  // the neighbours in order of angle, so the crossings go round the edge and none takes another's side
  nbs.sort((a, b) => Math.atan2(a.y - rec.y, a.x - rec.x) - Math.atan2(b.y - rec.y, b.x - rec.x));
  for (const nb of nbs) {
    const dx = nb.x - rec.x;
    const dy = nb.y - rec.y;
    const k = Math.min(dx ? (W / 2 - 1) / Math.abs(dx) : Infinity, dy ? (H / 2 - 1) / Math.abs(dy) : Infinity);
    const aim = [Math.round(Math.max(0, Math.min(W - 1, (W - 1) / 2 + dx * (Number.isFinite(k) ? k : 0)))), Math.round(Math.max(0, Math.min(H - 1, (H - 1) / 2 + dy * (Number.isFinite(k) ? k : 0))))];
    const cand = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (x > 1 && x < W - 2 && y > 1 && y < H - 2) continue;
      if (!passable(grid, x, y)) continue;
      if (out.some((e) => cheb([e.x, e.y], [x, y]) < 4)) continue;
      if ((places || []).some((p) => p.x === x && p.y === y)) continue;
      cand.push([x, y, Math.hypot(x - aim[0], y - aim[1])]);
    }
    cand.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);
    let at = null;
    for (const c of cand.slice(0, 40)) if (findPath(grid, from, [c[0], c[1]], null, null)) { at = c; break; }
    if (!at) continue;
    const border = (world.borders || []).find((b) => (b.a === pid && b.b === nb.id) || (b.b === pid && b.a === nb.id));
    const kind = border && border.crossings && border.crossings[0] ? border.crossings[0].kind : "road";
    out.push({ to: nb.id, x: at[0], y: at[1], kind });
  }
  return out;
}
/** A province of a world made before phase 2 gets its crossings when it is next opened. True when it changed. */
export function ensureExits(st, grid, world) {
  if (!world || !st || !st.province || Array.isArray(st.province.exits)) return false;
  const pid = hereOf(st, world);
  if (!provinceOf(world, pid)) return false;
  st.province.exits = provinceExits(world, pid, grid, st.places);
  st.province.world = { ...(st.province.world || {}), start: world.start };
  return true;
}
/** The crossing the party stands on (within a cell), or null. */
export function exitAt(st) {
  const ex = (st && st.province && st.province.exits) || [];
  const at = st && st.party && st.party.at;
  return (at && ex.find((e) => cheb([e.x, e.y], at) <= 1)) || null;
}
const pickKeys = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const seqsOf = (st) => ({ ...Object.fromEntries(WORLD_SEQS.map((k) => [k, num(st[k])])), dm: num(st.dm && st.dm.seq) });
/**
 * Draws a province from its record: the same `newWorld` the start used, with its own seed and id range, the world's
 * counters as the start of its own, and its crossings. Returns its grid and its part of the state. The world record is
 * noted as drawn (in place).
 */
export function drawProvince(world, pid, st) {
  const draw = drawSpecOf(world, pid, null);
  if (!draw) return null;
  const rec = provinceOf(world, pid);
  const w = newWorld({ seed: draw.province.seed, lang: st.lang, terms: st.terms, province: draw.province, races: draw.races, seat: draw.seat, capital: draw.capital, danger: draw.danger, idBase: idBaseOf(world, pid), seqs: seqsOf(st) });
  const ps = w.state;
  ps.province.world = { size: world.provinces.length, kingdoms: world.kingdoms.length, kingdom: rec.kingdom, start: world.start, ...(rec.capital ? { capital: true } : {}) };
  ps.province.exits = provinceExits(world, pid, w.grid, ps.places);
  // the warm-up's clock is the province's own; the world's clock goes on
  noteDrawn(world, pid, { ...ps, clock: st.clock });
  return { grid: w.grid, part: pickKeys(ps, PROVINCE_KEYS), party: { leads: [], visited: [] }, seqs: seqsOf(ps) };
}
/**
 * The party crosses into a neighbour: the province it leaves goes to its own file (`out`), the next one is loaded or drawn
 * (`load(pid)` returns a kept `{ grid, part, party }` or null), and the party stands at the crossing back. Changes `st` and
 * `world` in place and returns `{ grid, out }`, or `{ error }`: no world, not a neighbour, a pause, death, a fight in a
 * dungeon, or not at that crossing.
 */
export function crossInto(st, grid, world, to, load) {
  if (!world) return { error: "no_world" };
  const here = hereOf(st, world);
  const rec = provinceOf(world, here);
  if (!rec || !provinceOf(world, to) || !(rec.neighbours || []).includes(to)) return { error: "not_a_neighbour" };
  if (st.dead) return { error: "dead" };
  if (st.pause) return { error: "paused_by_event" };
  ensureExits(st, grid, world);
  const exit = (st.province.exits || []).find((e) => e.to === to);
  if (!exit || cheb([exit.x, exit.y], st.party.at) > 1) return { error: "not_at_the_border" };
  // what the party leaves behind: the province's part, its grid and the party's records of it
  // the world record keeps the danger the province had when the party left it
  if (dangerOf(st) != null) rec.danger = dangerOf(st);
  const out = { v: 1, t: st.clock.t, part: pickKeys(st, PROVINCE_KEYS), party: pickKeys(st.party, PARTY_LOCAL) };
  out.part.province = { ...out.part.province, id: here };
  const outGrid = grid;
  // word of the party's deeds reaches the provinces near the one it earned them in, weaker the farther
  const away = fameAwayAfter(st, world, here, to);
  const kept = load(to);
  const next = kept || drawProvince(world, to, st);
  if (!next) return { error: "not_a_neighbour" };
  const seqs = seqsOf(st);
  for (const k of PROVINCE_KEYS) {
    if (next.part[k] !== undefined) st[k] = next.part[k];
    else delete st[k];
  }
  for (const k of PARTY_LOCAL) {
    if (next.party && next.party[k] !== undefined) st.party[k] = next.party[k];
    else delete st.party[k];
  }
  // the world's counters only grow: a drawn province started from them, a kept one may hold lower ones
  const nseq = next.seqs || {};
  for (const k of WORLD_SEQS) st[k] = Math.max(seqs[k], num(nseq[k]));
  st.dm = st.dm && typeof st.dm === "object" ? st.dm : emptyDm();
  st.dm.seq = Math.max(seqs.dm, num(nseq.dm), num(st.dm.seq));
  st.province.world = { ...(st.province.world || {}), start: world.start };
  if (away.length) st.fameAway = away;
  else delete st.fameAway;
  if (!Array.isArray(st.province.exits)) st.province.exits = provinceExits(world, to, next.grid, st.places);
  const back = st.province.exits.find((e) => e.to === here) || st.province.exits[0];
  const town = st.places.find((p) => p.kind === "town");
  const at = back ? [back.x, back.y] : [town.x, town.y];
  const p = st.party;
  p.at = at;
  p.path = [];
  p.dest = null;
  p.leg = 0;
  p.rest = null;
  if (!Array.isArray(p.leads)) p.leads = [];
  if (!Array.isArray(p.visited)) p.visited = [];
  reveal(st, next.grid, at[0], at[1]);
  if (!Number.isFinite(p.seenPaid)) p.seenPaid = seenCount(st);
  // a province kept in its file lives the days it missed (phase 5a); one drawn now has only just begun
  const lived = kept ? liveAway(st, next.grid, Number.isFinite(kept.t) ? kept.t : st.clock.t) : { days: 0 };
  p.active = ((st.guild && st.guild.board) || []).filter((c) => c.taken).map((c) => c.id).slice(0, RULES.maxActive);
  const nrec = provinceOf(world, to);
  nrec.seen = true;
  if (lived.days && dangerOf(st) != null) nrec.danger = dangerOf(st);
  return { grid: next.grid, out, outGrid, from: here, lived: lived.days };
}

// XP is cumulative; thresholds rise by level and rank. B20 has no next level.
export const xpToNext = (rank, level) => RULES.xpBase + RULES.xpLevel * (clamp(level, 1, RULES.levelsPerRank) - 1) + RULES.xpRankSteps[Math.max(0, RULES.ranks.indexOf(rank))];
export function progressOf(xp) {
  let remaining = clamp(xp, 0, 1e9), rank = 0, level = 1;
  while (rank < RULES.ranks.length - 1 || level < RULES.levelsPerRank) {
    const need = xpToNext(RULES.ranks[rank], level);
    if (remaining < need) break;
    remaining -= need;
    if (level === RULES.levelsPerRank) { rank++; level = 1; } else level++;
  }
  return { rank: RULES.ranks[rank], level, remaining };
}
function updateProgress(st) {
  const p = st.party, progress = progressOf(p.xp);
  const rank = RULES.ranks.indexOf(progress.rank);
  p.rank = progress.rank;
  p.level = progress.level;
  p.hpMax = RULES.hpMax + Math.floor((rank * RULES.levelsPerRank + p.level - 1) / RULES.hpLevels);
}
// ---------- the character sheet (the design notes, section 9 step 2: data, migration, derived numbers) ----------
// Closed lists in code; growth, rank caps and training numbers are in `RULES.sheet`.
export const ATTRS = ["mig", "agi", "end", "wit", "pre", "wil"];
export const SKILLS = ["blades", "axes", "maces", "twohanded", "polearms", "knives", "brawl", "bows", "crossbows", "thrown", "shields", "armour", "evasion", "fire", "water", "earth", "air", "arcana", "curses", "leadership", "tactics", "scouting", "survival", "hunting", "cooking", "taming", "healing", "herbalism", "alchemy", "smithing", "tailoring", "haggling", "oratory", "intimidation", "deceit", "music", "stealth", "thievery", "lore", "bestiary", "rites"];
export const SKILL_ATTR = {"blades": "mig", "axes": "mig", "maces": "mig", "twohanded": "mig", "polearms": "mig", "knives": "agi", "brawl": "mig", "bows": "agi", "crossbows": "agi", "thrown": "agi", "shields": "end", "armour": "end", "evasion": "agi", "fire": "wil", "water": "wil", "earth": "wil", "air": "wil", "arcana": "wil", "curses": "wil", "leadership": "pre", "tactics": "wit", "scouting": "wit", "survival": "end", "hunting": "agi", "cooking": "wit", "taming": "pre", "healing": "wit", "herbalism": "wit", "alchemy": "wit", "smithing": "mig", "tailoring": "agi", "haggling": "pre", "oratory": "pre", "intimidation": "pre", "deceit": "pre", "music": "pre", "stealth": "agi", "thievery": "agi", "lore": "wit", "bestiary": "wit", "rites": "wil"};
export const SKILL_KIND = {"blades": "combat", "axes": "combat", "maces": "combat", "twohanded": "combat", "polearms": "combat", "knives": "combat", "brawl": "combat", "bows": "combat", "crossbows": "combat", "thrown": "combat", "shields": "combat", "armour": "combat", "evasion": "combat", "fire": "combat", "water": "combat", "earth": "combat", "air": "combat", "arcana": "combat", "curses": "combat", "leadership": "combat", "tactics": "combat", "scouting": "world", "survival": "world", "hunting": "world", "cooking": "world", "taming": "world", "healing": "world", "herbalism": "world", "alchemy": "world", "smithing": "world", "tailoring": "world", "haggling": "world", "oratory": "world", "intimidation": "world", "deceit": "world", "music": "world", "stealth": "world", "thievery": "world", "lore": "world", "bestiary": "world", "rites": "world"};
export const SKILL_READY = {"blades": true, "axes": true, "maces": true, "twohanded": true, "polearms": true, "knives": true, "brawl": true, "bows": true, "crossbows": true, "thrown": true, "shields": true, "armour": false, "evasion": false, "fire": true, "water": true, "earth": true, "air": true, "arcana": true, "curses": true, "leadership": true, "tactics": true, "scouting": true, "survival": true, "hunting": true, "cooking": false, "taming": false, "healing": true, "herbalism": false, "alchemy": false, "smithing": false, "tailoring": false, "haggling": true, "oratory": true, "intimidation": false, "deceit": false, "music": false, "stealth": true, "thievery": false, "lore": true, "bestiary": true, "rites": false};
export const SKILL_NAMES = {"blades": {"en": "Swords", "uk": "Мечі"}, "axes": {"en": "Axes", "uk": "Сокири"}, "maces": {"en": "Maces and hammers", "uk": "Булави й молоти"}, "twohanded": {"en": "Two-handed weapons", "uk": "Дворучна зброя"}, "polearms": {"en": "Polearms", "uk": "Древкова зброя"}, "knives": {"en": "Knives", "uk": "Ножі"}, "brawl": {"en": "Brawling", "uk": "Кулачний бій і боротьба"}, "bows": {"en": "Bows", "uk": "Луки"}, "crossbows": {"en": "Crossbows", "uk": "Арбалети"}, "thrown": {"en": "Thrown weapons", "uk": "Метальна зброя"}, "shields": {"en": "Shields", "uk": "Щити"}, "armour": {"en": "Heavy armour", "uk": "Важка броня"}, "evasion": {"en": "Evasion", "uk": "Ухиляння"}, "fire": {"en": "Fire", "uk": "Вогонь"}, "water": {"en": "Water and frost", "uk": "Вода й холод"}, "earth": {"en": "Earth", "uk": "Земля"}, "air": {"en": "Air and storm", "uk": "Повітря й буря"}, "arcana": {"en": "Wards", "uk": "Обереги"}, "curses": {"en": "Curses", "uk": "Прокляття"}, "leadership": {"en": "Leadership", "uk": "Проводир"}, "tactics": {"en": "Tactics", "uk": "Тактика"}, "scouting": {"en": "Scouting", "uk": "Розвідка"}, "survival": {"en": "Survival", "uk": "Виживання"}, "hunting": {"en": "Hunting", "uk": "Полювання"}, "cooking": {"en": "Cooking", "uk": "Куховарство"}, "taming": {"en": "Animal handling", "uk": "Дресирування"}, "healing": {"en": "Healing", "uk": "Лікування"}, "herbalism": {"en": "Herbalism", "uk": "Травництво"}, "alchemy": {"en": "Alchemy", "uk": "Алхімія"}, "smithing": {"en": "Smithing", "uk": "Ковальство"}, "tailoring": {"en": "Leather and cloth", "uk": "Чинбарство й шиття"}, "haggling": {"en": "Haggling", "uk": "Торг"}, "oratory": {"en": "Oratory", "uk": "Красномовство"}, "intimidation": {"en": "Intimidation", "uk": "Залякування"}, "deceit": {"en": "Deceit", "uk": "Обман"}, "music": {"en": "Music and tales", "uk": "Музика й оповідь"}, "stealth": {"en": "Stealth", "uk": "Скрадання"}, "thievery": {"en": "Thievery", "uk": "Злодійство"}, "lore": {"en": "Antiquity", "uk": "Старовина"}, "bestiary": {"en": "Bestiary", "uk": "Бестіарій"}, "rites": {"en": "Rites", "uk": "Обряди"}};
// The magic schools: an item of one of them in hand makes a mage figure, which keeps every school's spells.
export const MAGIC_SCHOOLS = ["fire", "water", "earth", "air", "arcana", "curses"];
const WEAPON_SKILLS = ["blades", "axes", "maces", "twohanded", "polearms", "knives", "brawl", "bows", "crossbows", "thrown"];
// The closed catalogue (CHARACTER-SHEET section 3). Hooks are enabled only when implemented.
export const PERKS = [
  {"id": "twin_blades", "skill": "knives", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Twin blades", "uk": "Обоєруч"}, "line": {"en": "the off-hand strike's hit penalty is 15 smaller", "uk": "Удар другою рукою: штраф до влучання на 15 менший."}},
  {"id": "riposte", "skill": "blades", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Riposte", "uk": "Відповідь"}, "line": {"en": "when struck in melee, 20% to strike back at half damage", "uk": "Після удару зблизька: 20% відповісти ударом із половиною шкоди."}},
  {"id": "cleave", "skill": "blades", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Cleave", "uk": "Розсічення"}, "line": {"en": "a kill lets you strike a neighbour at half damage", "uk": "Вбивство дозволяє вдарити сусіднього ворога з половиною шкоди."}},
  {"id": "lunge", "skill": "blades", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Lunge", "uk": "Випад"}, "line": {"en": "move 1 and strike in one action, uses 2", "uk": "Рух на клітинку й удар; два використання."}},
  {"id": "duellist", "skill": "blades", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Duellist", "uk": "Дуелянт"}, "line": {"en": "+15% damage against a lone foe (no ally of theirs adjacent)", "uk": "На 15% більше шкоди самотньому ворогу."}},
  {"id": "butcher", "skill": "blades", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Butcher", "uk": "М’ясник"}, "line": {"en": "struck foes lose 4 extra morale", "uk": "Уражені вороги втрачають ще 4 моралі."}},
  {"id": "whirlwind", "skill": "blades", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Whirlwind", "uk": "Вихор"}, "line": {"en": "strike every adjacent foe at 70%, uses 1", "uk": "Удар по всіх сусідніх ворогах із 70% шкоди; одне використання."}},
  {"id": "long_guard", "skill": "polearms", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Long guard", "uk": "Довга варта"}, "line": {"en": "foes entering your reach take a free strike at 50%", "uk": "Ворог, що входить у досяжність, отримує безкоштовний удар із 50% шкоди."}},
  {"id": "phalanx", "skill": "polearms", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Phalanx", "uk": "Фаланга"}, "line": {"en": "+10% damage cut beside an ally with a polearm", "uk": "На 10% менше шкоди поруч із союзником із древковою зброєю."}},
  {"id": "pin", "skill": "polearms", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Pin", "uk": "Пришпилити"}, "line": {"en": "target cannot move next turn, uses 2", "uk": "Ціль не рухається наступного ходу; два використання."}},
  {"id": "set_for_charge", "skill": "polearms", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Set for charge", "uk": "Зустрічний стрій"}, "line": {"en": "brace also halves flank bonus against you", "uk": "Стійка вдвічі зменшує бонус флангу проти вас."}},
  {"id": "hook", "skill": "polearms", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Hook", "uk": "Гак"}, "line": {"en": "strikes pull a foe one cell", "uk": "Удар притягує ворога на клітинку."}},
  {"id": "hedge_of_points", "skill": "polearms", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Hedge of points", "uk": "Частокіл"}, "line": {"en": "all allies in line gain long guard this round, uses 1", "uk": "Союзники в лінії отримують довгу варту на раунд; одне використання."}},
  {"id": "steady_aim", "skill": "bows", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Steady aim", "uk": "Певне прицілювання"}, "line": {"en": "+15% to hit at range 3 or more if you did not move", "uk": "Шанс влучити на 15% вищий з трьох клітинок і далі без руху."}},
  {"id": "quick_draw", "skill": "bows", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Quick draw", "uk": "Швидке вихоплення"}, "line": {"en": "initiative +3", "uk": "Ініціатива +3."}},
  {"id": "aimed_shot", "skill": "bows", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Aimed shot", "uk": "Прицільний постріл"}, "line": {"en": "ignore cover and armour tier 1, uses 2", "uk": "Ігнорує укриття та перший рівень броні; два використання."}},
  {"id": "fire_arrows", "skill": "bows", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Fire arrows", "uk": "Вогняні стріли"}, "line": {"en": "hits on wood or straw can set it burning", "uk": "Влучання в дерево чи солому може спричинити пожежу."}},
  {"id": "skirmisher_s_eye", "skill": "bows", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Skirmisher's eye", "uk": "Око стрільця"}, "line": {"en": "no penalty for moving and shooting", "uk": "Немає штрафу за стрільбу після руху."}},
  {"id": "rain_of_arrows", "skill": "bows", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Rain of arrows", "uk": "Дощ стріл"}, "line": {"en": "hit a 7-cell area at 50%, uses 1", "uk": "Удар по семи клітинках із половиною шкоди; одне використання."}},
  {"id": "shield_bearer", "skill": "shields", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Shield bearer", "uk": "Щитоносець"}, "line": {"en": "+1 armour tier against ranged", "uk": "Рівень броні проти стріл +1."}},
  {"id": "bulwark", "skill": "shields", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Bulwark", "uk": "Опора"}, "line": {"en": "guard also covers one adjacent ally", "uk": "Захист також прикриває сусіднього союзника."}},
  {"id": "shield_bash", "skill": "shields", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Shield bash", "uk": "Удар щитом"}, "line": {"en": "push a foe 1 cell and cost 6 morale, uses 2", "uk": "Штовхає на клітинку і забирає 6 моралі; два використання."}},
  {"id": "unbreakable", "skill": "shields", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Unbreakable", "uk": "Незламний"}, "line": {"en": "shield wall gives +5 morale per round", "uk": "Стіна щитів дає 5 моралі за раунд."}},
  {"id": "cover_the_fallen", "skill": "shields", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Cover the fallen", "uk": "Прикрити полеглого"}, "line": {"en": "an ally who falls next to you is not finished: their injury is a step lighter", "uk": "Сусіднього поваленого союзника не добивають: його травма на ступінь легша."}},
  {"id": "last_stand", "skill": "shields", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Last stand", "uk": "Останній рубіж"}, "line": {"en": "cannot fall below 1 health this round, uses 1", "uk": "Здоров’я не падає нижче 1 цього раунду; одне використання."}},
  {"id": "arcane_bolt", "skill": "arcana", "rank": 1, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Arcane bolt", "uk": "Згусток аркани"}, "line": {"en": "an arcana blow at up to 3 cells, ×1.2, uses 2", "uk": "Удар арканою до трьох клітинок, ×1,2; два використання."}},
  {"id": "warm_hearth", "skill": "arcana", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Warm hearth", "uk": "Тепле вогнище"}, "line": {"en": "support heals 2 more", "uk": "Підтримка лікує на 2 більше."}},
  {"id": "kindle", "skill": "arcana", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Kindle", "uk": "Іскра"}, "line": {"en": "support also gives +5 morale", "uk": "Підтримка також додає 5 моралі."}},
  {"id": "hearth_glow", "skill": "arcana", "rank": 2, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Hearth glow", "uk": "Відблиск вогнища"}, "line": {"en": "an ally within 3 heals 20% of one man's health and +15 morale, uses 2", "uk": "Союзник у трьох клітинках лікує 20% здоров’я одного бійця й отримує +15 моралі; два використання."}},
  {"id": "ward", "skill": "arcana", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Ward", "uk": "Оберіг"}, "line": {"en": "an ally takes half damage until your next turn, uses 2", "uk": "Союзник отримує половину шкоди до наступного ходу; два використання."}},
  {"id": "deep_well", "skill": "arcana", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Deep well", "uk": "Глибоке джерело"}, "line": {"en": "+1 use of every Arcana active", "uk": "Ще одне використання кожної активної навички оберегів."}},
  {"id": "ember_sight", "skill": "arcana", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Ember sight", "uk": "Зір жарин"}, "line": {"en": "night and fog do not hide foes within 3", "uk": "Ніч і туман не ховають ворогів у трьох клітинках."}},
  {"id": "flame_wall", "skill": "arcana", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Flame wall", "uk": "Стіна полум’я"}, "line": {"en": "a line of 3 burning cells for 2 rounds, uses 1", "uk": "Три палаючі клітинки на два раунди; одне використання."}},
  // Spells: learned by school rank alone, battle actives of the mage figure only.
  {"id": "fire_bolt", "skill": "fire", "rank": 1, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Fire bolt", "uk": "Вогняна стріла"}, "line": {"en": "a fire blow at up to 3 cells, damage ×1.2, uses 2", "uk": "Удар вогнем до трьох клітинок, шкода ×1,2; два використання."}},
  {"id": "fireball", "skill": "fire", "rank": 2, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Fireball", "uk": "Вогняна куля"}, "line": {"en": "fire at up to 3 cells, ×0.9, half to foes beside the target, the cell burns, uses 1", "uk": "Вогонь до трьох клітинок, ×0,9, половина шкоди сусідам цілі, клітинка горить; одне використання."}},
  {"id": "immolate", "skill": "fire", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Immolation", "uk": "Спопеління"}, "line": {"en": "fire at up to 3 cells, ×1.5, −6 morale, the cell burns, uses 1", "uk": "Вогонь до трьох клітинок, ×1,5, −6 моралі, клітинка горить; одне використання."}},
  {"id": "frost_shard", "skill": "water", "rank": 1, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Frost shard", "uk": "Крижаний уламок"}, "line": {"en": "a frost blow at up to 3 cells, ×1.1, uses 2", "uk": "Удар холодом до трьох клітинок, ×1,1; два використання."}},
  {"id": "frost_bind", "skill": "water", "rank": 2, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Frost bind", "uk": "Крижані пута"}, "line": {"en": "frost at up to 3 cells, ×0.7, the target cannot move next turn, uses 2", "uk": "Холод до трьох клітинок, ×0,7, ціль не рухається наступного ходу; два використання."}},
  {"id": "healing_tide", "skill": "water", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Healing tide", "uk": "Цілюща хвиля"}, "line": {"en": "an ally within 3 heals 35% of one man's health and +5 morale, uses 2", "uk": "Союзник у трьох клітинках лікує 35% здоров’я одного бійця й отримує +5 моралі; два використання."}},
  {"id": "stone_shot", "skill": "earth", "rank": 1, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Stone shot", "uk": "Кам’яний снаряд"}, "line": {"en": "an earth blow at up to 3 cells, ×1.0, pushes the target a cell back, uses 2", "uk": "Удар землею до трьох клітинок, ×1,0, відкидає ціль на клітинку; два використання."}},
  {"id": "shatter", "skill": "earth", "rank": 2, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Shatter", "uk": "Розкол"}, "line": {"en": "earth at up to 3 cells, ×0.8, takes a tier off the target's armour, uses 2", "uk": "Земля до трьох клітинок, ×0,8, знімає один ступінь броні цілі; два використання."}},
  {"id": "rockfall", "skill": "earth", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Rockfall", "uk": "Каменепад"}, "line": {"en": "earth at up to 3 cells, ×1.0, 60% to foes beside the target, −4 morale, uses 1", "uk": "Земля до трьох клітинок, ×1,0, 60% шкоди сусідам цілі, −4 моралі; одне використання."}},
  {"id": "gust", "skill": "air", "rank": 1, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Gust", "uk": "Порив вітру"}, "line": {"en": "an air blow at up to 3 cells, ×0.8, pushes the target back, −4 morale, uses 2", "uk": "Удар повітрям до трьох клітинок, ×0,8, відкидає ціль, −4 моралі; два використання."}},
  {"id": "lightning", "skill": "air", "rank": 2, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Lightning", "uk": "Блискавка"}, "line": {"en": "air at up to 3 cells, ×1.3, uses 2", "uk": "Повітря до трьох клітинок, ×1,3; два використання."}},
  {"id": "chain_lightning", "skill": "air", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Chain lightning", "uk": "Ланцюгова блискавка"}, "line": {"en": "air at up to 3 cells, ×1.1, 60% to foes beside the target, uses 1", "uk": "Повітря до трьох клітинок, ×1,1, 60% шкоди сусідам цілі; одне використання."}},
  {"id": "evil_eye", "skill": "curses", "rank": 1, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Evil eye", "uk": "Вроки"}, "line": {"en": "a curse at up to 3 cells, ×0.9, −8 morale, uses 2", "uk": "Прокляття до трьох клітинок, ×0,9, −8 моралі; два використання."}},
  {"id": "wither", "skill": "curses", "rank": 2, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Wither", "uk": "Гниль"}, "line": {"en": "a curse at up to 3 cells, ×0.7, poisons for 3 rounds, uses 1", "uk": "Прокляття до трьох клітинок, ×0,7, отруює на три раунди; одне використання."}},
  {"id": "dread", "skill": "curses", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Dread", "uk": "Жах"}, "line": {"en": "every foe within 3 loses morale (less with Will), uses 1", "uk": "Кожен ворог у трьох клітинках втрачає мораль (менше з Волею); одне використання."}},
  {"id": "rally", "skill": "leadership", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Rally", "uk": "Збір"}, "line": {"en": "routed allies within 3 return at the start of your turn with 30% chance", "uk": "Союзники, що тікають, у радіусі трьох повертаються з шансом 30%."}},
  {"id": "drill", "skill": "leadership", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Drill", "uk": "Вишкіл"}, "line": {"en": "companions' initiative +2", "uk": "Ініціатива супутників +2."}},
  {"id": "hold_the_line", "skill": "leadership", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Hold the line!", "uk": "Тримати стрій!"}, "line": {"en": "all allies +10 morale, uses 1", "uk": "Усі союзники отримують 10 моралі; одне використання."}},
  {"id": "inspiring", "skill": "leadership", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Inspiring", "uk": "Натхнення"}, "line": {"en": "aura radius 2", "uk": "Радіус аури — дві клітинки."}},
  {"id": "iron_discipline", "skill": "leadership", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Iron discipline", "uk": "Залізна дисципліна"}, "line": {"en": "flanks cost allies half the morale", "uk": "Флангові удари забирають у союзників удвічі менше моралі."}},
  {"id": "orders", "skill": "leadership", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Orders", "uk": "Накази"}, "line": {"en": "give one companion an extra action, uses 1", "uk": "Дає супутнику додаткову дію; одне використання."}},
  {"id": "pathfinder", "skill": "scouting", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Pathfinder", "uk": "Слідопит"}, "line": {"en": "off-road march 15% faster", "uk": "Рух бездоріжжям на 15% швидший."}},
  {"id": "keen_eye", "skill": "scouting", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Keen eye", "uk": "Пильне око"}, "line": {"en": "map sight +1", "uk": "Огляд карти +1."}},
  {"id": "read_the_land", "skill": "scouting", "rank": 3, "where": "world", "kind": "active", "ready": true, "name": {"en": "Read the land", "uk": "Читати місцевість"}, "line": {"en": "show the danger of the next day's route, daily", "uk": "Показує небезпеку маршруту на наступний день; щодня."}},
  {"id": "ambusher", "skill": "scouting", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Ambusher", "uk": "Засідка"}, "line": {"en": "start a battle with the first round if the foe did not see you", "uk": "Перший раунд за вами, якщо ворог не помітив загін."}},
  {"id": "tracker", "skill": "scouting", "rank": 4, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Tracker", "uk": "Вистежувач"}, "line": {"en": "always know where the band was last seen", "uk": "Показує місце, де розбійників бачили востаннє."}},
  {"id": "forced_march", "skill": "scouting", "rank": 5, "where": "world", "kind": "active", "ready": true, "name": {"en": "Forced march", "uk": "Форсований марш"}, "line": {"en": "one day at 1.5 speed, then tired, daily", "uk": "День руху в 1,5 раза швидше, потім втома; щодня."}},
  {"id": "forager", "skill": "survival", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Forager", "uk": "Збирач"}, "line": {"en": "living cost −1 level price while on the road", "uk": "Витрати на життя в дорозі нижчі на один рівень."}},
  {"id": "hardy", "skill": "survival", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Hardy", "uk": "Витривалий"}, "line": {"en": "camp heals like a cheap inn", "uk": "Табір лікує як дешевий заїзд."}},
  {"id": "hidden_camp", "skill": "survival", "rank": 3, "where": "world", "kind": "active", "ready": true, "name": {"en": "Hidden camp", "uk": "Прихований табір"}, "line": {"en": "night raid chance halved tonight, daily", "uk": "Імовірність нічного нападу вдвічі менша; щодня."}},
  {"id": "weatherwise", "skill": "survival", "rank": 4, "where": "world", "kind": "passive", "ready": false, "name": {"en": "Weatherwise", "uk": "Знавець погоди"}, "line": {"en": "storms and fords never cost health", "uk": "Бурі й броди не забирають здоров’я."}},
  {"id": "hunter", "skill": "survival", "rank": 4, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Hunter", "uk": "Мисливець"}, "line": {"en": "beasts give meat worth coins", "uk": "Звірі дають м’ясо, варте монет."}},
  {"id": "live_off_the_land", "skill": "survival", "rank": 5, "where": "world", "kind": "active", "ready": true, "name": {"en": "Live off the land", "uk": "Жити з землі"}, "line": {"en": "no living cost this week, weekly", "uk": "Немає витрат на життя цього тижня; щотижня."}},
  {"id": "field_dressing", "skill": "healing", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Field dressing", "uk": "Польова перев’язка"}, "line": {"en": "after a battle restore 10% health to each ally", "uk": "Після бою відновлює 10% здоров’я союзників."}},
  {"id": "steady_hands", "skill": "healing", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Steady hands", "uk": "Тверда рука"}, "line": {"en": "treating an injury takes half the time", "uk": "Лікування травм удвічі швидше."}},
  {"id": "bind_wounds", "skill": "healing", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Bind wounds", "uk": "Перев’язати рани"}, "line": {"en": "heal an adjacent ally 6, uses 2", "uk": "Лікує сусіднього союзника на 6; два використання."}},
  {"id": "surgeon", "skill": "healing", "rank": 4, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Surgeon", "uk": "Хірург"}, "line": {"en": "a serious injury becomes light when treated", "uk": "Після лікування тяжка травма стає легкою."}},
  {"id": "herbalist", "skill": "healing", "rank": 4, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Herbalist", "uk": "Травник"}, "line": {"en": "rest heals 20% faster for the party", "uk": "Відпочинок лікує загін на 20% швидше."}},
  {"id": "pull_them_back", "skill": "healing", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Pull them back", "uk": "Повернути з краю"}, "line": {"en": "an ally who fell this battle stands up beside you, injured, uses 1", "uk": "Союзник, що впав у цьому бою, встає поруч із вами, але з травмою; одне використання."}},
  {"id": "hard_bargain", "skill": "haggling", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Hard bargain", "uk": "Вигідна угода"}, "line": {"en": "shop prices −10%", "uk": "Ціни в крамницях нижчі на 10%."}},
  {"id": "toll_talker", "skill": "haggling", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Toll talker", "uk": "Перемовник"}, "line": {"en": "tolls −25%", "uk": "Мито нижче на 25%."}},
  {"id": "name_your_price", "skill": "haggling", "rank": 3, "where": "world", "kind": "active", "ready": true, "name": {"en": "Name your price", "uk": "Назвати ціну"}, "line": {"en": "one contract's pay +20%, daily", "uk": "Оплата одного контракту на 20% більша; щодня."}},
  {"id": "silver_tongue", "skill": "haggling", "rank": 4, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Silver tongue", "uk": "Срібний язик"}, "line": {"en": "refused pay can always be settled at three quarters", "uk": "Відмовлену плату завжди можна владнати за три чверті."}},
  {"id": "fence", "skill": "haggling", "rank": 4, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Fence", "uk": "Скупник"}, "line": {"en": "loot sells for 30% more", "uk": "Здобич продається на 30% дорожче."}},
  {"id": "buy_them_off", "skill": "haggling", "rank": 5, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Buy them off", "uk": "Відкупитися"}, "line": {"en": "pay coins to make one foe unit leave, uses 1", "uk": "Заплатити, щоб один ворожий підрозділ пішов; одне використання."}},
  {"id": "quiet_feet", "skill": "stealth", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Quiet feet", "uk": "Тихі кроки"}, "line": {"en": "band encounter chance −20% at night", "uk": "Шанс зустріти розбійників уночі менший на 20%."}},
  {"id": "shadow", "skill": "stealth", "rank": 2, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Shadow", "uk": "Тінь"}, "line": {"en": "hiding from a raid costs no coins", "uk": "Ховання від нападу не коштує монет."}},
  {"id": "slip_away", "skill": "stealth", "rank": 3, "where": "battle", "kind": "active", "ready": true, "name": {"en": "Slip away", "uk": "Вислизнути"}, "line": {"en": "leave the board from any edge cell, uses 1", "uk": "Можна залишити поле через будь-який край; одне використання."}},
  {"id": "cutpurse", "skill": "stealth", "rank": 4, "where": "world", "kind": "passive", "ready": true, "name": {"en": "Cutpurse", "uk": "Кишенькар"}, "line": {"en": "robbing a band you beat gives 25% more", "uk": "Переможені розбійники дають на 25% більше здобичі."}},
  {"id": "unseen", "skill": "stealth", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Unseen", "uk": "Невидимий"}, "line": {"en": "first strike from hiding +50%", "uk": "Перший удар із засідки завдає на 50% більше шкоди."}},
  {"id": "vanish", "skill": "stealth", "rank": 5, "where": "world", "kind": "active", "ready": true, "name": {"en": "Vanish", "uk": "Зникнути"}, "line": {"en": "the band loses your track for a day, daily", "uk": "Розбійники втрачають слід на день; щодня."}},
  {"id": "old_tongues", "skill": "lore", "rank": 2, "where": "world", "kind": "passive", "ready": false, "name": {"en": "Old tongues", "uk": "Давні мови"}, "line": {"en": "read inscriptions in ruins and quests", "uk": "Читання написів у руїнах і завданнях."}},
  {"id": "beast_lore", "skill": "lore", "rank": 2, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Beast lore", "uk": "Знання звірів"}, "line": {"en": "+15% damage to beasts", "uk": "На 15% більше шкоди звірам."}},
  {"id": "recall", "skill": "lore", "rank": 3, "where": "world", "kind": "active", "ready": true, "name": {"en": "Recall", "uk": "Пригадати"}, "line": {"en": "learn one fact about a place or person (a closed list), daily", "uk": "Дізнатися один факт про місце чи людину; щодня."}},
  {"id": "sage", "skill": "lore", "rank": 4, "where": "world", "kind": "passive", "ready": false, "name": {"en": "Sage", "uk": "Мудрець"}, "line": {"en": "lore checks roll 3d6 keep 2 best", "uk": "Перевірки знань: 3d6, два найкращі."}},
  {"id": "warded", "skill": "lore", "rank": 4, "where": "battle", "kind": "passive", "ready": true, "name": {"en": "Warded", "uk": "Захищений"}, "line": {"en": "−30% damage from magic and curses", "uk": "На 30% менше шкоди від магії та проклять."}},
  {"id": "seal", "skill": "lore", "rank": 5, "where": "world", "kind": "active", "ready": false, "name": {"en": "Seal", "uk": "Запечатати"}, "line": {"en": "close a strange place for good (a quest ending), uses 1", "uk": "Назавжди закрити дивне місце як завершення завдання; одне використання."}},
];
// Callings (section 4): what each adds to the attributes and the skills it starts with. Their quirks are in
// `RULES.calling` and work only for a hero whose calling was chosen (`heroCalling`).
export const CALLINGS = {
  farmhand: { attrs: { end: 2, mig: 1, pre: -1 }, skills: { survival: 1 } },
  hunter: { attrs: { agi: 2, wit: 1, pre: -1 }, skills: { bows: 1, scouting: 1 } },
  deserter: { attrs: { mig: 2, end: 1, wil: -1 }, skills: { polearms: 1, stealth: 1 } },
  novice: { attrs: { wil: 2, wit: 1, mig: -1 }, skills: { healing: 1, lore: 1 } },
  peddler: { attrs: { pre: 2, wit: 1, mig: -1 }, skills: { haggling: 1 } },
  sellsword: { attrs: { mig: 2, agi: 1, pre: -1 }, skills: { blades: 1, shields: 1 } },
  bastard: { attrs: { pre: 2, wil: 1, end: -1 }, skills: { leadership: 1 } },
  witch: { attrs: { wil: 2, wit: 1, end: -1 }, skills: { arcana: 1 } },
};
// The calling chosen for the hero on the start screen or after a fall, or null for a world made without one (its hero is
// today's sellsword and has no quirks).
export const heroCalling = (st) => (st && st.party && has(CALLINGS, st.party.calling) ? st.party.calling : null);
// The calling's start weapon and the rank of its skill: a calling without a weapon skill fights with a knife at rank 0
// (a peddler with +3 Presence won 34% against a strength-6 band, CHARACTER-SHEET section 1).
export function callingFight(calling) {
  const c = CALLINGS[calling] ? calling : "sellsword";
  const weapon = startKit(c).worn.weapon.base;
  const skill = itemOf(weapon).skill;
  return { weapon, skill, rank: CALLINGS[c].skills[skill] || 0 };
}
/** The witch: does this village fear the hero (seeded per village)? */
export function fearsHero(st, placeId) {
  const place = placeId ? placeById(st, placeId) : null;
  return heroCalling(st) === "witch" && !!place && place.kind === "village" && rng(st.seed, "fears-witch", place.id)() < RULES.calling.witch.fear;
}
/** The deserter: does this lord, or one of a castle's or a fortress's folk, know the hero's face (seeded per person)? */
export function knowsHeroFace(st, person) {
  if (heroCalling(st) !== "deserter" || !person) return false;
  const place = person.place ? placeById(st, person.place) : null;
  const lordSide = person.role === "lord" || (!!place && (place.kind === "castle" || place.kind === "fortress"));
  return lordSide && rng(st.seed, "knows-face", person.id)() < RULES.calling.deserter.know;
}
// Attribute points earned by a rank and level: one every `pointLevels` levels counted across ranks (25 by B20).
export const pointsAt = (rank, level) => Math.floor((Math.max(0, RULES.ranks.indexOf(rank)) * RULES.levelsPerRank + clamp(level, 1, RULES.levelsPerRank)) / RULES.sheet.pointLevels);
// A sheet of a calling. `attrs: false` keeps every attribute at the start value and takes only the calling's skills:
// the hero's sheet until the start screen lets the player pick a calling and spend the free points (step 6), so a
// world plays as it did before the sheet existed.
export function newSheet(calling, opts) {
  const o = opts || {};
  const c = CALLINGS[calling] ? calling : "sellsword";
  const attrs = Object.fromEntries(ATTRS.map((a) => [a, RULES.sheet.attrStart + (o.attrs === false ? 0 : CALLINGS[c].attrs[a] || 0)]));
  const skills = {};
  for (const [k, rank] of Object.entries(CALLINGS[c].skills)) skills[k] = { rank, marks: 0 };
  return { v: 1, calling: c, attrs, free: clamp(o.free, 0, 100), skills };
}
const heroSheet = (rank, level) => newSheet("sellsword", { attrs: false, free: pointsAt(rank, level) });
// The hero the start screen made (CHARACTER-SHEET.md section 9 step 6): `{ name, sex, calling, points: { <attr>: n },
// profile }`, cleaned; null when none was sent, and a world then starts with today's hero. Points beyond
// `RULES.sheet.startPoints` are dropped in the order of `ATTRS`, and none lifts an attribute past `startAttrMax`.
export function cleanHeroSpec(raw) {
  if (!raw || typeof raw !== "object") return null;
  const S = RULES.sheet;
  const calling = CALLINGS[raw.calling] ? raw.calling : null;
  const base = newSheet(calling || "sellsword", { attrs: !!calling });
  const points = {};
  let left = S.startPoints;
  for (const a of ATTRS) {
    const want = Math.floor(clamp(raw.points && raw.points[a], 0, S.startPoints));
    const n = Math.max(0, Math.min(want, left, S.startAttrMax - base.attrs[a]));
    if (n) points[a] = n;
    left -= n;
  }
  const out = { name: text(raw.name, 40), sex: raw.sex === "f" || raw.sex === "m" ? raw.sex : "", calling, points };
  const profile = cleanHeroProfile(raw.profile);
  if (profile) out.profile = profile;
  return out;
}
/** Puts a cleaned hero spec on a new world's party: its calling's sheet and kit, its points, name, sex and profile. */
export function applyHero(st, spec) {
  if (!spec) return st;
  const p = st.party;
  p.name = spec.name;
  p.sex = spec.sex;
  if (spec.calling) {
    p.sheet = newSheet(spec.calling, { free: pointsAt(p.rank, p.level) });
    p.kit = startKit(spec.calling);
    p.calling = spec.calling; // its quirks (RULES.calling) work from now on
    p.calledAt = st.clock.t;
    if (spec.calling === "peddler") {
      p.purse += RULES.calling.peddlerCoins;
      if (st.ledger) st.ledger.opening += RULES.calling.peddlerCoins;
    }
  }
  for (const [a, n] of Object.entries(spec.points || {})) p.sheet.attrs[a] = clamp(p.sheet.attrs[a] + n, RULES.sheet.attrMin, RULES.sheet.attrMax);
  if (spec.profile) p.profile = spec.profile;
  return st;
}
// Every field against the closed lists and ranges; null when the input is not a sheet at all.
export function cleanSheet(raw) {
  if (!raw || typeof raw !== "object") return null;
  const S = RULES.sheet;
  const ra = raw.attrs && typeof raw.attrs === "object" ? raw.attrs : {};
  const skills = {};
  for (const k of SKILLS) {
    const x = raw.skills && raw.skills[k];
    if (!x || typeof x !== "object") continue;
    const rank = clamp(x.rank, 0, S.skillMax), marks = clamp(x.marks, 0, S.marksMax);
    if (rank || marks) skills[k] = { rank, marks };
  }
  const picks = [];
  for (const id of Array.isArray(raw.perks) ? raw.perks : []) {
    const perk = PERKS.find((p) => p.id === id && p.kind === "passive");
    if (!perk || (skills[perk.skill]?.rank || 0) < perk.rank || picks.some((v) => v.skill === perk.skill && v.rank === perk.rank)) continue;
    picks.push(perk);
  }
  return {
    v: 1,
    calling: CALLINGS[raw.calling] ? raw.calling : "sellsword",
    attrs: Object.fromEntries(ATTRS.map((a) => [a, ra[a] == null ? S.attrStart : clamp(ra[a], S.attrMin, S.attrMax)])),
    free: clamp(raw.free, 0, 100),
    skills,
    ...(Array.isArray(raw.perks) ? { perks: picks.map((p) => p.id) } : {}),
    ...(Array.isArray(raw.injuries) ? { injuries: cleanInjuries(raw.injuries) } : {}),
    ...(Array.isArray(raw.scars) ? { scars: cleanScars(raw.scars) } : {}),
    ...(raw.skillUses && typeof raw.skillUses === "object" ? { skillUses: Object.fromEntries(SKILLS.filter((k) => raw.skillUses[k] && typeof raw.skillUses[k] === "object").map((k) => [k, { hour: clamp(raw.skillUses[k].hour, -1, 1e8), encounter: clamp(raw.skillUses[k].encounter, -1, 1e8) }])) } : {}),
  };
}
export const attrOf = (sheet, a) => (sheet && sheet.attrs && Number.isFinite(sheet.attrs[a]) ? sheet.attrs[a] : RULES.sheet.attrStart);
// ---------- injuries (CHARACTER-SHEET section 4,  step 6) ----------
// An injury on a sheet: { id, sev, attr, n, left, care, treated, scar }. `n` points off `attr` while it lasts; `left` the
// days until time heals it, null for a grave one nobody has treated yet; `care` the hours of a healer's work it has had.
// `sheet.scars`: [{ attr }], a point off for good each. Both stay off the stored attributes, so points and training
// never see them: `attrNow` is the attribute as the injuries leave it.
export const INJURY_SEVS = ["light", "serious", "grave"];
export function woundLoss(sheet) {
  const out = {};
  for (const x of Array.isArray(sheet?.injuries) ? sheet.injuries : []) if (x && ATTRS.includes(x.attr)) out[x.attr] = (out[x.attr] || 0) + num(x.n);
  for (const x of Array.isArray(sheet?.scars) ? sheet.scars : []) if (x && ATTRS.includes(x.attr)) out[x.attr] = (out[x.attr] || 0) + 1;
  return out;
}
export const attrNow = (sheet, a) => {
  const base = attrOf(sheet, a);
  return Math.max(Math.min(RULES.sheet.attrMin, base), base - (woundLoss(sheet)[a] || 0));
};
// A page's injuries, clamped against the lists: the points and the times are code's, by the severity.
function cleanInjuries(raw) {
  const I = RULES.injury, seen = new Set();
  return raw.filter((x) => x && typeof x.id === "string" && /^w\d{1,9}$/.test(x.id) && !seen.has(x.id) && seen.add(x.id) && INJURY_SEVS.includes(x.sev) && ATTRS.includes(x.attr)).slice(0, I.max).map((x) => {
    const treated = !!x.treated;
    const left = x.sev === "grave" ? null : clamp(x.left, 0, I.days[x.sev]);
    return { id: x.id, sev: x.sev, attr: x.attr, n: I.loss[x.sev], left, care: clamp(x.care, 0, I.care[x.sev]), treated, scar: !!x.scar };
  });
}
const cleanScars = (raw) => raw.filter((x) => x && ATTRS.includes(x.attr)).slice(0, RULES.injury.scars).map((x) => ({ attr: x.attr }));
// A page that sends no injuries (one from before them) keeps the stored ones, and a page never takes a scar away.
function keepWounds(next, raw, stored) {
  if (!next) return next;
  const out = { ...next };
  if (!Array.isArray(raw?.injuries) && Array.isArray(stored?.injuries)) out.injuries = stored.injuries;
  if ((stored?.scars || []).length > (out.scars || []).length) out.scars = stored.scars;
  return out;
}
export const skillRank = (sheet, k) => (sheet && sheet.skills && sheet.skills[k] ? num(sheet.skills[k].rank) : 0);
// A choice needs both passives of a pair. A passive whose pair is not built yet is not chosen: it works as soon as the
// rank allows it.
export const pairReady = (perk) => PERKS.filter((p) => p.kind === "passive" && p.skill === perk.skill && p.rank === perk.rank && p.ready).length === 2;
export const hasPerk = (sheet, id) => {
  const perk = PERKS.find((p) => p.id === id && p.ready && p.kind === "passive");
  if (!perk || !SKILL_READY[perk.skill] || skillRank(sheet, perk.skill) < perk.rank) return false;
  return !pairReady(perk) || (Array.isArray(sheet?.perks) && sheet.perks.includes(id));
};
// A world passive works for the whole party: the hero's, or a companion's who travels with them (not away). A
// companion's sheet showed such a perk as working while only the hero's was read.
export function partyHasPerk(st, id) {
  const p = st && st.party;
  if (!p) return false;
  if (hasPerk(p.sheet, id)) return true;
  for (const m of p.mates || []) {
    if (m.away != null) continue;
    const f = fighterById(st, m.id);
    if (f?.fighter && hasPerk(f.fighter.sheet || startSheet(f), id)) return true;
  }
  return false;
}
// Total deed marks and the guild cap. A calling or training can grant a rank before its mark threshold.
export const SKILL_THRESHOLDS = RULES.sheet.skillThresholds;
export const skillCap = (rank) => (RULES.sheet.skillCaps[rank] || RULES.sheet.skillCaps.F);
// The ranks the marks of one sheet now earn under this guild rank; the skills that rose, as [skill, rank].
function raiseSkills(sheet, rank) {
  const up = [];
  for (const k of SKILLS) {
    const x = sheet.skills[k];
    if (!x || !SKILL_READY[k]) continue;
    const earned = SKILL_THRESHOLDS.filter((n) => x.marks >= n).length;
    const next = Math.min(skillCap(rank), Math.max(x.rank, earned));
    const old = x.rank;
    x.rank = next;
    if (next > old) up.push([k, next]);
  }
  return up;
}
export function refreshSkills(st, events) {
  const sh = st.party.sheet;
  if (!sh) return;
  for (const [k, n] of raiseSkills(sh, st.party.rank)) emit(st, events, { k: "skillup", a: k, n });
}
// One mark on a sheet, once for this game hour or this encounter; false when it already counted.
function markSheet(sheet, k, type, key) {
  const uses = sheet.skillUses || (sheet.skillUses = {});
  const last = uses[k] || (uses[k] = { hour: -1, encounter: -1 });
  if (last[type] === key) return false;
  last[type] = key;
  const x = sheet.skills[k] || (sheet.skills[k] = { rank: 0, marks: 0 });
  x.marks = clamp(x.marks + 1, 0, RULES.sheet.marksMax);
  return true;
}
// One night out, noon to noon: the supper's hunt and the camp's night count once for Survival, not twice.
const nightKey = (t) => Math.max(0, Math.floor((num(t) - 360) / 1440) * 1440 + 360);
export function markSkill(st, events, k, encounter) {
  if (!SKILL_READY[k]) return false;
  const type = encounter == null ? "hour" : "encounter";
  const key = encounter == null ? Math.floor(st.clock.t / 60) : clamp(encounter, 0, 1e8);
  // a companion whose calling has this trade practises it beside the hero; what they fight with is theirs (settleFight)
  if (!WEAPON_SKILLS.includes(k) && k !== "shields" && !MAGIC_SCHOOLS.includes(k)) {
    for (const m of st.party.mates || []) {
      const p = fighterById(st, m.id);
      if (p?.fighter && CALLINGS[FIGHTER_CALLINGS[p.fighter.type]].skills[k]) markMate(st, events, p, k, type, key);
    }
  }
  const sh = st.party.sheet;
  if (!sh || !markSheet(sh, k, type, key)) return false;
  refreshSkills(st, events);
  return true;
}
// A mage fights with every school they know: with a magic school's item in hand, a fight also marks the
// sheet's highest-ranked other school of rank 1 or more (ties: the first in SKILLS), so a school learned at a trainer
// grows though the staff in hand is Arcana's. Null for a weapon in hand or no other school.
export function otherSchool(sheet, held) {
  if (!MAGIC_SCHOOLS.includes(held)) return null;
  let best = null, top = 0;
  for (const k of SKILLS) {
    if (k === held || !MAGIC_SCHOOLS.includes(k) || !SKILL_READY[k]) continue;
    const r = skillRank(sheet, k);
    if (r > top) { best = k; top = r; }
  }
  return best;
}
// Actives are earned by rank; a passive choice is permanent for that skill and rank.
export const learnedPerks = (sheet) => PERKS.filter((p) => p.kind === "active" && skillRank(sheet, p.skill) >= p.rank).map((p) => p.id);
// Whose sheet a point or a perk goes to: the hero's, or a companion's by `who`; with the guild rank that caps it.
function ownSheet(st, who) {
  if (!who || who === "hero") return { sheet: st.party.sheet, rank: st.party.rank };
  const p = mateRecord(st, who);
  if (!p) return { sheet: null, rank: null };
  const f = ensureGrowth(p);
  return { sheet: f.sheet, rank: progressOf(f.xp).rank };
}
export function choosePerk(st, id, who) {
  if (st.dead) return { ok: false, error: "dead" };
  const perk = PERKS.find((p) => p.id === id);
  if (!perk || !perk.ready || perk.kind !== "passive" || !SKILL_READY[perk.skill]) return { ok: false, error: "bad perk" };
  const { sheet: sh, rank } = ownSheet(st, who);
  if (!sh) return { ok: false, error: "no_one" };
  const pair = PERKS.filter((p) => p.skill === perk.skill && p.rank === perk.rank && p.kind === "passive");
  if (pair.length !== 2 || pair.some((p) => !p.ready)) return { ok: false, error: "pair unavailable" };
  if (skillRank(sh, perk.skill) < perk.rank || skillCap(rank) < perk.rank) return { ok: false, error: "rank" };
  const picks = sh.perks || (sh.perks = []);
  if (picks.some((id) => PERKS.some((p) => p.id === id && p.skill === perk.skill && p.rank === perk.rank))) return { ok: false, error: "already chosen" };
  picks.push(perk.id);
  return { ok: true };
}
// Section 1's check modifier: a skill's rank and its attribute's half step.
export const checkMod = (sheet, k) => skillRank(sheet, k) + Math.floor((attrNow(sheet, SKILL_ATTR[k]) - 3) / 2);
// The fight modifier of the one-roll fight: the best weapon skill with its attribute, then rank and level as before.
// The hero's start sheet (Blades 1, attributes 3) gives the old `fight: 1`.
const rankLevelMod = (rank, level) => Math.floor(Math.max(0, RULES.ranks.indexOf(rank)) / RULES.fightRanks) + Math.floor((clamp(level, 1, RULES.levelsPerRank) - 1) / RULES.fightLevels);
export function sheetMod(sheet, rank, level) {
  return Math.max(...WEAPON_SKILLS.map((k) => checkMod(sheet, k))) + rankLevelMod(rank, level);
}
// The same for the commander of the grid battle, without the attributes: there they act on the figure itself
// (the battle's `unitFromSheet`), and counting them in both places made a calling's +2 Might worth about twice as
// much on the field as in the one-roll fight (measured with scripts/simulate-battle.ts). `held` is the skill
// of the weapon in hand; an empty hand uses brawling.
export function battleMod(sheet, rank, level, held) {
  const skill = held === undefined ? Math.max(...WEAPON_SKILLS.map((k) => skillRank(sheet, k))) : skillRank(sheet, SKILLS.includes(held) ? held : "brawl");
  return skill + rankLevelMod(rank, level);
}
// Map sight (section 1): `RULES.sight` at the start Wits, a cell more per `sightWit` of Wits (4 to 7: +1, 8 to 10: +2),
// and Scouting's rank.
export const sightOf = (st) => {
  const sh = st.party && st.party.sheet;
  return RULES.sight + Math.floor(attrNow(sh, "wit") / RULES.sheet.sightWit) - Math.floor(RULES.sheet.attrStart / RULES.sheet.sightWit) + skillRank(sh, "scouting") + (partyHasPerk(st, "keen_eye") ? 1 : 0);
};
// A free point into an attribute (the level-up choice). The screen for it comes with the card (CHARACTER-SHEET 0).
export function spendPoint(st, attr, who) {
  const sh = ownSheet(st, who).sheet;
  if (!ATTRS.includes(attr)) return { ok: false, error: "bad attr" };
  if (!sh || sh.free < 1) return { ok: false, error: "no points" };
  if (sh.attrs[attr] >= RULES.sheet.attrMax) return { ok: false, error: "at max" };
  sh.attrs[attr] += 1;
  sh.free -= 1;
  return { ok: true };
}

// ---------- the inventory (slice A) ----------
// A kit is what one figure carries: the worn slots, a belt of consumables and a bag, all under one load cap. The helpers
// take any kit (companions get one later). The catalogue is code; an item is { id, base, q, known }, and it is
// not `known` until it is first equipped.
export const SLOTS = ["weapon", "offhand", "armour", "clothes", "trinket", "helmet", "gloves", "boots", "cloak"];
// Weapon sets: up to three per figure. The first is the weapon and off hand above; the second and third sit
// in slots of their own in `worn` ("weapon2", "offhand2", "weapon3", "offhand3"), so an old kit reads as one set. Only
// the first counts on the map and at the start of a battle; in a battle a figure switches to another (the battle's
// `swap`), and `swapSet` makes another set the first between fights. Their weight counts like anything carried.
export const WEAPON_SETS = 3;
export const SET_SLOTS = ["weapon2", "offhand2", "weapon3", "offhand3"];
export const WORN_SLOTS = [...SLOTS, ...SET_SLOTS];
// A worn slot's own kind ("weapon2" -> "weapon") and the set it belongs to (1 for every slot but the sets').
export const slotKind = (slot) => (SET_SLOTS.includes(slot) ? slot.slice(0, -1) : slot);
export const slotSet = (slot) => (SET_SLOTS.includes(slot) ? Number(slot.slice(-1)) : 1);
export const setSlot = (kind, n) => (n > 1 ? `${kind}${n}` : kind);
export const QUALITY = ["poor", "plain", "good", "masterwork"];
// The closed list of what an item may do. No base uses `active` or `perk` until their hooks exist.
export const ITEM_EFFECTS = ["atk", "armour", "attr", "heal", "active", "perk"];
// `slot` is a worn slot, "belt" (a consumable) or "goods" (kept to sell); `rank` is the lowest contract rank that pays the item (null: never); `value` is in coins.
const gear = (slot, rank, weight, value, effects, more) => ({ slot, rank, weight, value, effects, ...(more || {}) });
const arm = (skill, rank, weight, value, atk, hands) => gear("weapon", rank, weight, value, { atk }, { skill, hands: hands || 1 });
// Torso armour comes in the classes the skill list has: light (Evasion) and heavy (Heavy armour). The class names the
// item today; no rule reads it yet.
export const ARMOUR_CLASS = {
  light: { skill: "evasion", en: "Light armour", uk: "Легка броня" },
  heavy: { skill: "armour", en: "Heavy armour", uk: "Важка броня" },
};
// Trophies and trade goods do nothing but sell; no contract pays them (rank null).
const goods = (weight, value) => gear("goods", null, weight, value, {});
const torso = (cls, rank, weight, value, armour) => gear("armour", rank, weight, value, { armour }, { cls });
export const ITEMS = {
  knife: arm("knives", "F", 1, 6, 1),
  sword: arm("blades", "F", 3, 20, 1),
  axe: arm("axes", "F", 4, 14, 1.05),
  club: arm("maces", "F", 3, 4, 0.9),
  mace: arm("maces", "E", 5, 18, 1.05),
  greatsword: arm("twohanded", "D", 7, 45, 1.2, 2),
  spear: arm("polearms", "F", 4, 10, 1),
  halberd: arm("polearms", "D", 8, 35, 1.15, 2),
  bow: arm("bows", "F", 3, 16, 1, 2),
  crossbow: arm("crossbows", "D", 7, 40, 1.15, 2),
  javelins: arm("thrown", "F", 3, 8, 1),
  staff: arm("arcana", "F", 3, 10, 1, 2),
  knuckles: arm("brawl", "F", 1, 5, 0.9),
  shield: gear("offhand", "F", 5, 12, { armour: 1 }),
  gambeson: torso("light", "F", 6, 14, 2),
  lamellar: torso("light", "E", 9, 28, 3),
  scale: torso("heavy", "E", 14, 45, 4),
  mail: torso("heavy", "D", 12, 60, 5),
  brigandine: torso("heavy", "D", 11, 80, 6),
  plate: torso("heavy", "C", 18, 140, 8),
  helmet: gear("helmet", "E", 3, 18, { armour: 1 }),
  gloves: gear("gloves", "F", 1, 6, { armour: 1 }),
  boots: gear("boots", "F", 2, 8, { attr: { attr: "agi", n: 1 } }),
  cloak: gear("cloak", "F", 2, 8, { attr: { attr: "end", n: 1 } }),
  clothes: gear("clothes", null, 2, 4, {}),
  talisman: gear("trinket", "E", 1, 25, { attr: { attr: "wil", n: 1 } }),
  draught: gear("belt", "F", 1, 8, { heal: 0.5 }),
  bandage: gear("belt", "F", 1, 3, { heal: 0.25 }),
  // Consumables and goods from the pictures already drawn. Nobody pays them by contract yet (rank null).
  provisions: gear("belt", null, 1, 3, { heal: 0.15 }),
  drink: gear("belt", null, 1, 3, { heal: 0.1 }),
  salve: gear("belt", null, 1, 10, { heal: 0.35 }),
  herbs: gear("belt", null, 1, 5, { heal: 0.2 }),
  hide: goods(3, 14),
  fang: goods(2, 10),
  ore: goods(5, 16),
  wool: goods(2, 6),
  honey: goods(1, 7),
  feathers: goods(1, 4),
  sack: goods(6, 14),
  cloth: goods(4, 18),
  fur: goods(3, 26),
  tableware: goods(3, 20),
  jewellery: goods(1, 45),
  gems: goods(1, 70),
};
for (const [id, it] of Object.entries(ITEMS)) it.icon = id; // the picture key (a later art task)
export const ITEM_NAMES = {
  en: { knife: "Knife", sword: "Sword", axe: "Axe", club: "Club", mace: "Mace", greatsword: "Greatsword", spear: "Spear", halberd: "Halberd", bow: "Bow", crossbow: "Crossbow", javelins: "Javelins", staff: "Staff", knuckles: "Knuckle-duster", shield: "Shield", gambeson: "Padded coat", lamellar: "Lamellar", scale: "Scale armour", mail: "Mail shirt", brigandine: "Brigandine", plate: "Plate armour", helmet: "Helmet", gloves: "Gloves", boots: "Boots", cloak: "Cloak", clothes: "Clothes", talisman: "Talisman", draught: "Healing draught", bandage: "Bandages", provisions: "Provisions", drink: "Drink", salve: "Salve", herbs: "Herbs", hide: "Hide", fang: "Fangs, claws and horns", ore: "Ore and ingots", wool: "Wool", honey: "Honeycomb", feathers: "Feathers", sack: "Sacks and barrels", cloth: "Cloth", fur: "Furs", tableware: "Tableware", jewellery: "Jewellery", gems: "Gems" },
  uk: { knife: "Ніж", sword: "Меч", axe: "Сокира", club: "Кийок", mace: "Булава", greatsword: "Дворучний меч", spear: "Спис", halberd: "Алебарда", bow: "Лук", crossbow: "Арбалет", javelins: "Дротики", staff: "Посох", knuckles: "Кастет", shield: "Щит", gambeson: "Стьобанка", lamellar: "Ламеляр", scale: "Луска", mail: "Кольчуга", brigandine: "Бригандина", plate: "Лати", helmet: "Шолом", gloves: "Рукавиці", boots: "Чоботи", cloak: "Плащ", clothes: "Одежа", talisman: "Оберіг", draught: "Цілющий відвар", bandage: "Бинти", provisions: "Харч", drink: "Питво", salve: "Мазь", herbs: "Трави", hide: "Шкура", fang: "Ікла, кігті й роги", ore: "Руда й злитки", wool: "Шерсть", honey: "Стільники", feathers: "Пір'я", sack: "Мішки й бочки", cloth: "Сукно", fur: "Хутро", tableware: "Посуд", jewellery: "Прикраси", gems: "Самоцвіти" },
};
// The pictures of torso armour (the art notes): sheets of 4 by 4. A row is one quality tier: from poor to
// masterwork, unless SHEET_QUALITY says otherwise. A cell is the base it stands for, [base, English, Ukrainian] when the picture has a name of its own, or
// null when it is not used. A look's id is sheet, row and column ("a3r4c1").
export const ARMOUR_SHEETS = {
  a1: [
    [["lamellar", "Looter's harness", "Збруя мародера"], "scale", ["mail", "Hand-me-down mail", "Кольчуга з чужого плеча"], ["gambeson", "Patched coat", "Латана стьобанка"]],
    [["plate", "Militia breastplate", "Нагрудник ополченця"], "brigandine", "mail", ["lamellar", "Splint cuirass", "Смугастий панцир"]],
    ["plate", ["scale", "Silver scale", "Срібна луска"], ["brigandine", "Forester's brigandine", "Бригандина єгеря"], ["plate", "Captain's cuirass", "Капітанський панцир"]],
    ["plate", ["scale", "Gilded scale", "Золочена луска"], ["brigandine", "Court brigandine", "Придворна бригандина"], ["plate", "Parade armour", "Парадні лати"]],
  ],
  a2: [
    ["gambeson", ["mail", "Patchwork mail", "Клаптикова кольчуга"], ["lamellar", "Plates on ropes", "Бляхи на мотузках"], null],
    ["plate", ["mail", "Mail under leather", "Кольчуга під шкірянкою"], "brigandine", "scale"],
    [null, "lamellar", null, ["brigandine", "City watch brigandine", "Бригандина міської варти"]],
    [null, ["scale", "Black and gold scale", "Чорна луска з золотом"], null, null],
  ],
  a3: [
    ["plate", ["lamellar", "Strap harness", "Залізна збруя"], "scale", ["brigandine", "Wired scraps", "Латки на дроті"]],
    ["mail", ["plate", "Battered breastplate", "Битий нагрудник"], "brigandine", ["lamellar", "Plank cuirass", "Дощатий панцир"]],
    ["plate", "scale", "brigandine", ["lamellar", "Corded lamellar", "Шнурований ламеляр"]],
    [["plate", "Lion cuirass", "Левовий нагрудник"], "plate", ["scale", "Prince's scale", "Княжа луска"], ["brigandine", "Armorial brigandine", "Гербова бригандина"]],
  ],
  a4: [
    ["lamellar", ["gambeson", "Hooped coat", "Стьобанка в обручах"], ["scale", "Deserter's scale", "Луска дезертира"], "brigandine"],
    [["mail", "Sentry's mail", "Кольчуга вартового"], ["brigandine", "Coat of plates", "Корацина"], "plate", ["lamellar", "Scale-yoked jerkin", "Лускатий каптан"]],
    ["plate", ["plate", "Gilt-edged armour", "Облямовані золотом лати"], "scale", ["brigandine", "Black brigandine", "Чорна бригандина"]],
    ["plate", ["brigandine", "Lifeguard's brigandine", "Бригандина лейбгвардії"], ["plate", "Two Lions armour", "Лати двох левів"], ["plate", "Prince's armour", "Княжі лати"]],
  ],
  g1: [
    ["gambeson", ["gambeson", "Laced coat", "Шнурована стьобанка"], ["gambeson", "Grey coat", "Сіра стьобанка"], ["gambeson", "Remade coat", "Перешита стьобанка"]],
    ["gambeson", ["gambeson", "Herringbone coat", "Стьобанка ялинкою"], ["gambeson", "Guard's coat", "Каптан вартового"], "gambeson"],
    [["gambeson", "Huntmaster's coat", "Каптан ловчого"], ["gambeson", "Azure coat", "Лазуровий каптан"], "gambeson", ["gambeson", "Knotwork coat", "Каптан із плетінкою"]],
    [["lamellar", "Crimson-laced lamellar", "Ламеляр на червоних шнурах"], "lamellar", ["scale", "Copper scale", "Мідна луска"], "lamellar"],
  ],
  g2: [
    ["gambeson", "gambeson", ["gambeson", "Rope-belted coat", "Підперезана стьобанка"], ["gambeson", "Sleeveless coat", "Стьобана безрукавка"]],
    ["gambeson", ["gambeson", "Ranger's coat", "Куртка стрільця"], "gambeson", ["gambeson", "Cream coat", "Світлий каптан"]],
    [["gambeson", "Boyar's coat", "Боярський каптан"], "gambeson", ["gambeson", "Spiral coat", "Каптан зі спіралями"], "gambeson"],
    ["lamellar", ["lamellar", "Red-belted lamellar", "Ламеляр з червоним поясом"], ["lamellar", "Bronze lattice", "Бронзові ґрати"], "lamellar"],
  ],
  g3: [
    [["gambeson", "Linen coat", "Полотняна стьобанка"], "gambeson", "gambeson", ["gambeson", "Marsh coat", "Болотна стьобанка"]],
    ["gambeson", "gambeson", ["gambeson", "Hunter's coat", "Мисливська куртка"], ["gambeson", "Sellsword's coat", "Куртка найманця"]],
    [["gambeson", "Envoy's coat", "Посольський каптан"], ["gambeson", "Scalloped coat", "Фестончастий каптан"], ["gambeson", "Amber coat", "Бурштиновий каптан"], ["gambeson", "Black damask coat", "Чорний візерунчастий каптан"]],
    ["lamellar", "lamellar", ["scale", "Leaf scale", "Листяна луска"], "lamellar"],
  ],
  g4: [
    ["gambeson", ["gambeson", "Winter coat", "Тепла стьобанка"], "gambeson", "gambeson"],
    ["gambeson", ["gambeson", "File-leader's coat", "Куртка десятника"], ["gambeson", "Ochre coat", "Вохряний каптан"], "gambeson"],
    [["gambeson", "Blue brocade coat", "Синій гаптований каптан"], ["gambeson", "Emerald coat", "Смарагдовий каптан"], ["gambeson", "Crimson coat", "Малиновий жупан"], "gambeson"],
    ["lamellar", "lamellar", ["lamellar", "Gilded lamellar", "Золочений ламеляр"], ["scale", "Pearl scale", "Перлинна луска"]],
  ],
};
// The quality of each row, for the sheets whose rows are not the four tiers.
export const SHEET_QUALITY = { g1: [1, 2, 3, 3], g2: [1, 2, 3, 3], g3: [1, 2, 3, 3], g4: [1, 2, 3, 3] };
export const LOOKS = Object.fromEntries(Object.entries(ARMOUR_SHEETS).flatMap(([sheet, rows]) => rows.flatMap((row, r) => row.flatMap((cell, c) => {
  if (!cell) return [];
  const [base, en, uk] = Array.isArray(cell) ? cell : [cell];
  return [[`${sheet}r${r + 1}c${c + 1}`, { base, q: SHEET_QUALITY[sheet]?.[r] ?? r, name: en ? { en, uk } : null }]];
}))));
// ---------- variants: names with their own numbers ----------
// A look is the one field of an item that names it: an armour picture's name (LOOKS) or, for every base, one of the
// variants below. A variant is a name for the same kind of thing with its own small numbers (`mods`), so a "Hunting knife"
// and a "Butcher's knife" are different knives that may share a picture. Each variant fits the quality tiers in `tiers`
// (digits 0 to 3), is drawn with the item's id (`giveLook`), is shown by name once the item is known and is a sidegrade,
// not a step up: what it gains it pays for in weight, coins or another number. The profiles come first; a row of
// VARIANT_DATA is [tiers, English, Ukrainian, profile], and a profile of "" changes nothing. Every number is a first guess.
// `atk` adds to the attack multiplier, `armour` to armour points, `weight` to the weight, `value` multiplies the worth,
// `heal` adds a share of health, `attr` adds points of an attribute (it may take away from another).
export const VARIANT_MODS = {
  // weapons
  keen: { atk: 0.06, value: 1.15 },
  dull: { atk: -0.05, value: 0.85 },
  heavy: { atk: 0.08, weight: 2 },
  light: { atk: -0.03, weight: -1, attr: { agi: 1 } },
  sturdy: { atk: 0.03, weight: 1, value: 1.1 },
  fine: { atk: 0.04, weight: -1, value: 1.3 },
  showy: { atk: -0.02, value: 1.5 },
  crude: { atk: -0.03, weight: 1, value: 0.8 },
  mighty: { atk: 0.02, weight: 1, attr: { mig: 1 } },
  keeneye: { atk: -0.02, attr: { wit: 1 } },
  steady: { atk: -0.02, attr: { wil: 1 } },
  balanced: { atk: -0.02, value: 1.1, attr: { agi: 1 } },
  // worn: armour, shields, helmets, gloves, boots, cloaks, clothes
  thick: { armour: 1, weight: 1, value: 1.1 },
  thin: { armour: -1, weight: -1, value: 0.85 },
  plated: { armour: 1, weight: 2, value: 1.2 },
  supple: { armour: -1, weight: -1, value: 1.1, attr: { agi: 1 } },
  warm: { weight: 2, value: 1.15, attr: { wil: 1 } },
  worn: { armour: -1, value: 0.7 },
  hardy: { armour: -1, weight: 1, attr: { wil: 1 } },
  gilded: { weight: 1, value: 1.4, attr: { pre: 1 } },
  // trinkets: the point of Will moves to another attribute, or one more comes for a price
  luck: { value: 1.1, attr: { pre: 1, wil: -1 } },
  focus: { attr: { wit: 1, wil: -1 } },
  vigour: { value: 1.5, attr: { end: 1, wil: -1 } },
  nimble: { attr: { agi: 1, wil: -1 } },
  stout: { attr: { mig: 1, wil: -1 } },
  calm: { value: 1.3, weight: 1, attr: { wil: 1 } },
  // consumables and goods
  strong: { heal: 0.05, value: 1.2 },
  weak: { heal: -0.05, value: 0.8 },
  // food and drink heal little (a tenth to a seventh), so their steps are smaller than those of a draught or a salve
  tasty: { heal: 0.02, value: 1.2 },
  feast: { heal: 0.03, weight: 1, value: 1.3 },
  stale: { heal: -0.03, value: 0.8 },
  potent: { heal: 0.08, weight: 1, value: 1.3 },
  prime: { value: 1.3 },
  cheap: { value: 0.75 },
  bulky: { weight: 1, value: 1.1 },
  compact: { weight: -1, value: 1.15 },
};
const VARIANT_DATA = {
  knife: [
    ["0", "Rusty skinner", "Іржавий шкуродер", "dull"], ["0", "Notched blade", "Щербатий ніж", "crude"],
    ["01", "Bone-handled knife", "Ніж із кістяним руків’ям", "light"], ["01", "Butcher's knife", "Різницький ніж", "heavy"],
    ["1", "Belt knife", "Ніж за пояс", "sturdy"], ["12", "Hunting knife", "Мисливський ніж", "keen"],
    ["12", "Boot dagger", "Кинджал за халяву", "light"], ["2", "Skinning blade", "Свіжувальний ніж", "balanced"],
    ["23", "Stiletto", "Стилет", "keen"], ["23", "Steppe dirk", "Степовий кинджал", "fine"],
    ["3", "Duellist's dagger", "Дуельний кинджал", "fine"], ["3", "Jewelled poniard", "Прикрашений ніж", "showy"],
  ],
  sword: [
    ["0", "Notched shortsword", "Щербатий короткий меч", "dull"], ["0", "Gravedigger's sword", "Меч могильника", "crude"],
    ["01", "Militia sword", "Меч ополченця", "sturdy"], ["01", "Foot soldier's blade", "Піший клинок", "heavy"],
    ["1", "Farmer's blade", "Селянський меч", "sturdy"], ["12", "Guardsman's sword", "Меч вартового", "balanced"],
    ["12", "Traveller's sword", "Дорожній меч", "light"], ["2", "Knight's arming sword", "Лицарський меч", "keen"],
    ["23", "Sellsword's blade", "Меч найманця", "mighty"], ["23", "Wolf-guard blade", "Клинок вовчої варти", "fine"],
    ["3", "Duelling sword", "Дуельний меч", "fine"], ["3", "Gilt-hilted sword", "Меч із позолоченим руків’ям", "showy"],
  ],
  axe: [
    ["0", "Chipped hatchet", "Щербата сокирка", "dull"], ["0", "Woodcutter's axe", "Дроворубна сокира", "heavy"],
    ["01", "Splitting axe", "Колун", "heavy"], ["01", "Hand axe", "Ручна сокирка", "light"],
    ["1", "Carpenter's axe", "Теслярська сокира", "sturdy"], ["12", "Bearded axe", "Бородата сокира", "keen"],
    ["12", "Raider's axe", "Сокира нападника", "mighty"], ["2", "Broad axe", "Широка сокира", "heavy"],
    ["2", "Balanced throwing axe", "Збалансована метальна сокира", "balanced"], ["23", "Pattern-welded axe", "Булатна сокира", "fine"],
    ["3", "Jarl's battle axe", "Бойова сокира ярла", "mighty"], ["3", "Gilded parade axe", "Позолочена парадна сокира", "showy"],
  ],
  club: [
    ["0", "Knotted cudgel", "Сучкуватий кийок", "crude"], ["0", "Table leg", "Ніжка від столу", "dull"],
    ["01", "Oak club", "Дубовий кийок", "heavy"], ["01", "Nail-studded club", "Кийок із цвяхами", "keen"],
    ["1", "Watchman's baton", "Кийка вартового", "balanced"], ["1", "Haft stub", "Обрубок держака", "light"],
    ["12", "Ironbound club", "Кийок у залізі", "sturdy"], ["12", "Thornwood club", "Кийок із терену", "keen"],
    ["2", "Heavy bludgeon", "Важка дубина", "heavy"], ["23", "Carved cudgel", "Різьблений кийок", "fine"],
    ["3", "Ceremonial club", "Обрядовий кийок", "showy"], ["3", "Warden's truncheon", "Кийка наглядача", "mighty"],
  ],
  mace: [
    ["0", "Rusty flanged mace", "Іржава перната булава", "dull"], ["0", "Smith's hammer", "Ковальський молот", "crude"],
    ["01", "Spiked mace", "Шипаста булава", "keen"], ["01", "Hand mace", "Ручна булава", "light"],
    ["1", "Priest's mace", "Булава священика", "steady"], ["1", "Footman's mace", "Булава піхотинця", "sturdy"],
    ["12", "Flanged mace", "Перната булава", "balanced"], ["12", "War hammer", "Бойовий молот", "heavy"],
    ["2", "Steel mace", "Сталева булава", "mighty"], ["23", "Knight's mace", "Лицарська булава", "fine"],
    ["3", "Hetman's mace", "Гетьманська булава", "showy"], ["3", "Gilded warhammer", "Позолочений бойовий молот", "heavy"],
  ],
  greatsword: [
    ["0", "Hacked cleaver-sword", "Поламаний тесак-меч", "crude"], ["0", "Salvaged greatblade", "Підібраний дворучний клинок", "dull"],
    ["01", "Executioner's sword", "Меч ката", "heavy"], ["01", "Long bastard sword", "Довгий напівтораручний меч", "balanced"],
    ["1", "Mercenary's two-hander", "Дворучник найманця", "sturdy"], ["12", "Zweihander", "Цвайгендер", "mighty"],
    ["12", "Border greatsword", "Прикордонний дворучний меч", "keen"], ["2", "Flamberge", "Фламберг", "keen"],
    ["2", "Guard's greatsword", "Дворучний меч гвардійця", "steady"], ["23", "Crusader's greatsword", "Дворучний меч хрестоносця", "heavy"],
    ["3", "Master's two-hander", "Дворучник майстра", "fine"], ["3", "Royal parade greatsword", "Королівський парадний дворучник", "showy"],
  ],
  spear: [
    ["0", "Sharpened stake", "Загострений кіл", "crude"], ["0", "Fire-hardened spear", "Обпалений спис", "dull"],
    ["01", "Hunting spear", "Мисливський спис", "keen"], ["01", "Pitchfork spear", "Спис-вила", "light"],
    ["1", "Militia spear", "Спис ополченця", "sturdy"], ["12", "Boar spear", "Рогатина", "heavy"],
    ["12", "Ash spear", "Ясеневий спис", "balanced"], ["2", "Leaf-bladed spear", "Спис із листоподібним вістрям", "keen"],
    ["2", "Cavalry pike", "Кавалерійська піка", "mighty"], ["23", "Winged spear", "Спис із крилами", "fine"],
    ["3", "Honour-guard spear", "Спис почесної варти", "showy"], ["3", "Silver-tipped spear", "Спис зі срібним вістрям", "keen"],
  ],
  halberd: [
    ["0", "Billhook on a pole", "Серп на жердині", "crude"], ["0", "Scythe-pole", "Коса на держаку", "dull"],
    ["01", "Watchman's bill", "Бойовий серп вартового", "sturdy"], ["01", "Glaive", "Глевія", "balanced"],
    ["1", "Militia halberd", "Алебарда ополчення", "heavy"], ["12", "Guisarme", "Гвізарма", "keen"],
    ["12", "Voulge", "Вулж", "heavy"], ["2", "Bardiche", "Бердиш", "mighty"],
    ["2", "Hooked halberd", "Алебарда з гаком", "balanced"], ["23", "Poleaxe", "Поллекс", "fine"],
    ["3", "Captain's halberd", "Алебарда капітана", "fine"], ["3", "Ceremonial halberd", "Парадна алебарда", "showy"],
  ],
  bow: [
    ["0", "Warped hunting bow", "Покручений мисливський лук", "dull"], ["0", "Hazel bow", "Ліщиновий лук", "crude"],
    ["01", "Short bow", "Короткий лук", "light"], ["01", "Ash bow", "Ясеневий лук", "sturdy"],
    ["1", "Yew longbow", "Тисовий довгий лук", "keen"], ["12", "Hunter's bow", "Мисливський лук", "keeneye"],
    ["12", "Horseman's bow", "Кінний лук", "balanced"], ["2", "Composite bow", "Складний лук", "fine"],
    ["2", "War bow", "Бойовий лук", "heavy"], ["23", "Horn-and-sinew bow", "Рогово-жильний лук", "fine"],
    ["3", "Elf-style bow", "Лук ельфійської роботи", "keeneye"], ["3", "Gilded bow", "Позолочений лук", "showy"],
  ],
  crossbow: [
    ["0", "Peasant's crossbow", "Селянський арбалет", "crude"], ["0", "Jammed crossbow", "Арбалет, що заїдає", "dull"],
    ["01", "Hunting crossbow", "Мисливський арбалет", "keeneye"], ["01", "Hand crossbow", "Ручний арбалет", "light"],
    ["1", "Militia crossbow", "Арбалет ополчення", "sturdy"], ["12", "Stirrup crossbow", "Арбалет зі стременом", "heavy"],
    ["12", "Windlass crossbow", "Арбалет із коловоротом", "mighty"], ["2", "Guard's crossbow", "Арбалет вартового", "balanced"],
    ["2", "Steel-bowed crossbow", "Арбалет зі сталевим луком", "keen"], ["23", "Siege crossbow", "Облоговий арбалет", "heavy"],
    ["3", "Marksman's arbalest", "Арбалет стрільця", "fine"], ["3", "Inlaid arbalest", "Арбалет із інкрустацією", "showy"],
  ],
  javelins: [
    ["0", "Fire-hardened darts", "Обпалені дротики", "dull"], ["0", "Sharpened stakes", "Заточені кілки", "crude"],
    ["01", "Hunting darts", "Мисливські дротики", "light"], ["01", "Iron-tipped javelins", "Дротики із залізними вістрями", "keen"],
    ["1", "Skirmisher's javelins", "Дротики застрільника", "balanced"], ["12", "Weighted javelins", "Обтяжені дротики", "heavy"],
    ["12", "Ash javelins", "Ясеневі дротики", "sturdy"], ["2", "Barbed javelins", "Дротики із зазубринами", "keen"],
    ["2", "Slim throwing spears", "Тонкі метальні списи", "keeneye"], ["23", "Forged javelins", "Кувані дротики", "fine"],
    ["3", "Hawk-feathered javelins", "Дротики з яструбиним пір’ям", "balanced"], ["3", "Gilded javelins", "Позолочені дротики", "showy"],
  ],
  staff: [
    ["0", "Gnarled branch", "Покручена гілка", "crude"], ["0", "Cracked walking staff", "Тріснутий дорожній посох", "dull"],
    ["01", "Hedge-witch's staff", "Посох знахарки", "steady"], ["01", "Pilgrim's staff", "Посох прочанина", "sturdy"],
    ["1", "Herb-gatherer's staff", "Посох збирача трав", "light"], ["12", "Oak staff", "Дубовий посох", "heavy"],
    ["12", "Rune-scratched staff", "Посох із рунами", "keeneye"], ["2", "Healer's staff", "Посох цілителя", "steady"],
    ["2", "Crow-topped staff", "Посох із вороном", "balanced"], ["23", "Silver-capped staff", "Посох зі срібним навершям", "fine"],
    ["3", "Archmage's staff", "Посох архімага", "fine"], ["3", "Crystal-crowned staff", "Посох із кришталем", "showy"],
  ],
  knuckles: [
    ["0", "Barbed knuckles", "Колючий кастет", "crude"], ["0", "Wrapped knuckles", "Обмотаний кастет", "dull"],
    ["01", "Iron knuckles", "Залізний кастет", "sturdy"], ["01", "Alley knuckles", "Завулковий кастет", "light"],
    ["1", "Brawler's knuckles", "Кастет бійця", "keen"], ["12", "Studded knuckles", "Кастет із шипами", "keen"],
    ["12", "Heavy knuckles", "Важкий кастет", "heavy"], ["2", "Steel knuckles", "Сталевий кастет", "mighty"],
    ["2", "Balanced knuckles", "Збалансований кастет", "balanced"], ["23", "Brass knuckles", "Мідний кастет", "fine"],
    ["3", "Gilded knuckles", "Позолочений кастет", "showy"], ["3", "Duellist's knuckles", "Кастет дуеліста", "fine"],
  ],
  shield: [
    ["0", "Plank shield", "Дощатий щит", "worn"], ["0", "Cracked buckler", "Тріснутий баклер", "thin"],
    ["01", "Round shield", "Круглий щит", "thick"], ["01", "Wicker shield", "Плетений щит", "thin"],
    ["1", "Militia heater", "Щит ополченця", "thick"], ["12", "Kite shield", "Мигдалеподібний щит", "plated"],
    ["12", "Buckler", "Баклер", "supple"], ["2", "Painted shield", "Розписаний щит", "gilded"],
    ["2", "Iron-rimmed shield", "Щит в залізному обідку", "plated"], ["23", "Tower shield", "Великий щит", "plated"],
    ["3", "Heraldic shield", "Гербовий щит", "gilded"], ["3", "Knight's shield", "Лицарський щит", "thick"],
  ],
  // torso armour: its pictures already carry names (LOOKS); these are the names without a picture of their own
  gambeson: [
    ["0", "Straw-stuffed coat", "Каптан із соломою", "worn"], ["0", "Moth-eaten gambeson", "Стьобанка, поїдена міллю", "thin"],
    ["0", "Rag coat", "Ганчірковий каптан", "worn"], ["01", "Quilted vest", "Стьобана жилетка", "supple"],
  ],
  lamellar: [
    ["2", "Lacquered lamellar", "Лакований ламеляр", "thick"], ["2", "Steppe lamellar", "Степовий ламеляр", "supple"],
    ["23", "Bone-plate lamellar", "Ламеляр із кістяних пластин", "hardy"],
  ],
  scale: [
    ["0", "Fish-scale jerkin", "Каптан із риб’ячою лускою", "thin"], ["01", "Horn-scale vest", "Жилет із рогової луски", "hardy"],
    ["1", "Hide-scale coat", "Каптан зі шкіряною лускою", "thick"], ["12", "Bronze scale", "Бронзова луска", "plated"],
    ["2", "Iron scale", "Залізна луска", "thick"],
  ],
  mail: [
    ["0", "Rotten ring shirt", "Прогнила кольчужка", "worn"], ["1", "Riveted mail", "Клепана кольчуга", "thick"],
    ["12", "Hauberk", "Гаубер", "plated"], ["12", "Short mail shirt", "Коротка кольчужка", "supple"],
    ["2", "Double mail", "Подвійна кольчуга", "plated"], ["2", "Coif and mail", "Кольчуга з каптуром", "warm"],
    ["23", "Fine-ringed mail", "Дрібнокільчаста кольчуга", "supple"], ["3", "Master-forged hauberk", "Гаубер із рук майстра", "thick"],
    ["3", "Silvered mail", "Посріблена кольчуга", "gilded"],
  ],
  brigandine: [
    ["0", "Rivet-studded jerkin", "Куртка із заклепками", "worn"], ["01", "Cloth-covered plates", "Пластини під сукном", "thin"],
    ["1", "Sergeant's brigandine", "Бригандина сержанта", "thick"], ["12", "Velvet brigandine", "Оксамитова бригандина", "gilded"],
    ["23", "Guard brigandine", "Бригандина гвардії", "plated"],
  ],
  plate: [
    ["0", "Beaten breastplate", "Пом’ятий нагрудник", "worn"], ["0", "Scrap plates", "Збірні пластини", "thin"],
    ["01", "Half-plate", "Напівлати", "thick"], ["1", "Footman's cuirass", "Кіраса піхотинця", "thick"],
    ["2", "Fluted plate", "Рифлені лати", "plated"], ["23", "Milanese plate", "Міланські лати", "plated"],
  ],
  helmet: [
    ["0", "Dented pot", "Пом’ятий казанок", "worn"], ["0", "Leather cap", "Шкіряний ковпак", "thin"],
    ["01", "Kettle hat", "Шолом-капелюх", "thick"], ["01", "Iron cap", "Залізна шапка", "thick"],
    ["1", "Nasal helm", "Шолом із наносником", "thick"], ["12", "Spangenhelm", "Шпангенгельм", "plated"],
    ["12", "Open sallet", "Відкритий салад", "supple"], ["2", "Barbute", "Барбют", "plated"],
    ["2", "Painted helm", "Розписаний шолом", "gilded"], ["23", "Great helm", "Великий шолом", "plated"],
    ["3", "Plumed helm", "Шолом із султаном", "gilded"], ["3", "Winged helm", "Крилатий шолом", "gilded"],
  ],
  gloves: [
    ["0", "Rag mittens", "Ганчіркові рукавиці", "worn"], ["0", "Patched mitts", "Латані рукавиці", "thin"],
    ["01", "Work gloves", "Робочі рукавиці", "thick"], ["01", "Hide gloves", "Шкіряні рукавиці", "warm"],
    ["1", "Riding gloves", "Верхові рукавиці", "supple"], ["12", "Studded gloves", "Рукавиці із заклепками", "thick"],
    ["12", "Archer's gloves", "Рукавиці лучника", "supple"], ["2", "Mail gauntlets", "Кольчужні рукавиці", "plated"],
    ["2", "Hunter's gloves", "Мисливські рукавиці", "supple"], ["23", "Plated gauntlets", "Латні рукавиці", "plated"],
    ["3", "Gilded gauntlets", "Позолочені рукавиці", "gilded"], ["3", "Knight's gauntlets", "Лицарські рукавиці", "thick"],
  ],
  boots: [
    ["0", "Wrapped boots", "Обмотані чоботи", "worn"], ["0", "Worn-out shoes", "Стоптані черевики", "thin"],
    ["01", "Hide boots", "Чоботи зі шкури", "warm"], ["01", "Short boots", "Короткі чоботи", "supple"],
    ["1", "Travelling boots", "Дорожні чоботи", "hardy"], ["12", "Riding boots", "Верхові чоботи", "supple"],
    ["12", "Hobnailed boots", "Чоботи з підківками", "thick"], ["2", "Laced boots", "Шнуровані чоботи", "supple"],
    ["2", "Marching boots", "Похідні чоботи", "hardy"], ["23", "Tall boots", "Високі чоботи", "thick"],
    ["3", "Courtier's boots", "Придворні чоботи", "gilded"], ["3", "Gilt-trimmed boots", "Чоботи із золотим обшиттям", "gilded"],
  ],
  cloak: [
    ["0", "Ragged cloak", "Подертий плащ", "worn"], ["0", "Patched cape", "Латана накидка", "thin"],
    ["01", "Hooded cloak", "Плащ із каптуром", "warm"], ["01", "Wool cloak", "Вовняний плащ", "warm"],
    ["1", "Travelling cloak", "Дорожній плащ", "hardy"], ["12", "Oilcloth cloak", "Просмолений плащ", "thick"],
    ["12", "Grey cloak", "Сірий плащ", "supple"], ["2", "Fur-collared cloak", "Плащ із хутряним коміром", "warm"],
    ["2", "Ranger's cloak", "Плащ єгеря", "supple"], ["23", "Heavy fur cloak", "Важкий хутряний плащ", "hardy"],
    ["3", "Embroidered cloak", "Гаптований плащ", "gilded"], ["3", "Noble's mantle", "Мантія вельможі", "gilded"],
  ],
  clothes: [
    ["0", "Rags", "Лахміття", "worn"], ["0", "Patched tunic", "Латана туніка", "thin"],
    ["01", "Peasant's smock", "Селянська сорочка", "warm"], ["01", "Work clothes", "Робочий одяг", "hardy"],
    ["1", "Plain tunic", "Проста туніка", ""], ["12", "Travelling clothes", "Дорожній одяг", "warm"],
    ["12", "Merchant's coat", "Купецький каптан", "gilded"], ["2", "Fine linen", "Тонке полотно", "gilded"],
    ["2", "Fur-trimmed jacket", "Куртка з хутряною облямівкою", "warm"], ["23", "Courtier's doublet", "Придворний дублет", "gilded"],
    ["3", "Silk robes", "Шовкові шати", "gilded"], ["3", "Embroidered coat", "Гаптований кафтан", "gilded"],
  ],
  talisman: [
    ["0", "Knucklebone charm", "Оберіг із кісточки", "stout"], ["0", "Tooth on a string", "Зуб на шнурку", "nimble"],
    ["01", "Carved wooden charm", "Різьблений дерев’яний оберіг", "focus"], ["01", "Holed stone", "Камінь із діркою", "luck"],
    ["1", "Wolf-fang pendant", "Підвіска з вовчого ікла", "nimble"], ["12", "Bone amulet", "Кістяний амулет", "stout"],
    ["12", "Bronze medallion", "Бронзовий медальйон", "focus"], ["2", "Feathered fetish", "Фетиш із пір’ям", "nimble"],
    ["2", "Knotwork amulet", "Амулет із плетінкою", "vigour"], ["23", "Silver pendant", "Срібна підвіска", "luck"],
    ["3", "Dragon pendant", "Підвіска з драконом", "calm"], ["3", "Amber talisman", "Бурштиновий оберіг", "calm"],
  ],
  // belt: what is drunk, eaten or wound on
  draught: [
    ["0", "Cloudy tonic", "Каламутна настоянка", "weak"], ["0", "Bitter gourd brew", "Гіркий відвар у гарбузі", "weak"],
    ["01", "Field tonic", "Польова настоянка", "cheap"], ["01", "Honeyed draught", "Медовий відвар", "strong"],
    ["1", "Healer's draught", "Відвар цілителя", "strong"], ["12", "Amber draught", "Бурштиновий відвар", "strong"],
    ["12", "Blue vial", "Блакитна колба", "strong"], ["2", "Green elixir", "Зелений еліксир", "potent"],
    ["2", "Wicker-bottle brew", "Відвар у плетеній пляшці", "strong"], ["23", "Ruby elixir", "Рубіновий еліксир", "potent"],
    ["3", "Gilded flask", "Позолочена фляга", "potent"], ["3", "Master's elixir", "Еліксир майстра", "potent"],
  ],
  bandage: [
    ["0", "Rag strips", "Смуги ганчір’я", "weak"], ["0", "Dirty wraps", "Брудні пов’язки", "weak"],
    ["01", "Linen bandage", "Лляний бинт", "cheap"], ["01", "Boiled cloth", "Проварена тканина", "strong"],
    ["1", "Field dressing", "Польова пов’язка", ""], ["12", "Herb-soaked bandages", "Бинти з травами", "strong"],
    ["12", "Clean linen roll", "Чистий рулон полотна", "compact"], ["2", "Healer's wraps", "Пов’язки цілителя", "strong"],
    ["2", "Salve-lined bandages", "Бинти з маззю", "potent"], ["23", "Silk bandages", "Шовкові бинти", "compact"],
    ["3", "Gilt-edged bandages", "Бинти із золотим краєм", "potent"], ["3", "Physician's wraps", "Лікарські пов’язки", "potent"],
  ],
  provisions: [
    ["0", "Stale crusts", "Черстві окрайці", "stale"], ["0", "Hardtack", "Сухарі", "cheap"],
    ["01", "Dried fruit", "Сухофрукти", "compact"], ["01", "Cheese rind", "Сирна скоринка", "cheap"],
    ["1", "Travel bread", "Дорожній хліб", ""], ["12", "Smoked sausage", "Копчена ковбаса", "tasty"],
    ["12", "Salted fish", "Солона риба", "bulky"], ["2", "Cured ham", "В’ялений окіст", "tasty"],
    ["2", "Honey cakes", "Медові коржі", "compact"], ["23", "Hot meal in a pot", "Гарячий обід у горщику", "feast"],
    ["3", "Feast basket", "Кошик зі свята", "feast"], ["3", "Roast fowl", "Печена птиця", "tasty"],
  ],
  drink: [
    ["0", "Sour small beer", "Кисле слабке пиво", "stale"], ["0", "Muddy water", "Каламутна вода", "cheap"],
    ["01", "Watered wine", "Розбавлене вино", "cheap"], ["01", "Plain ale", "Просте пиво", ""],
    ["1", "Barley beer", "Ячмінне пиво", ""], ["12", "Spiced mead", "Медовуха зі спеціями", "tasty"],
    ["12", "Apple cider", "Яблучний сидр", "tasty"], ["2", "Red wine", "Червоне вино", "tasty"],
    ["2", "Herb tea", "Трав’яний чай", "compact"], ["23", "Aged mead", "Витримана медовуха", "feast"],
    ["3", "Noble vintage", "Шляхетний витриманий напій", "feast"], ["3", "Cordial", "Наливка", "tasty"],
  ],
  salve: [
    ["0", "Rancid grease", "Згірклий жир", "weak"], ["0", "Thin ointment", "Рідка мазь", "weak"],
    ["01", "Pine-tar salve", "Мазь із живиці", "cheap"], ["01", "Goose-fat balm", "Гусячий жир", "cheap"],
    ["1", "Healer's salve", "Мазь цілителя", ""], ["12", "Comfrey ointment", "Мазь із живокосту", "strong"],
    ["12", "Beeswax balm", "Бальзам із воску", "strong"], ["2", "Honey-herb salve", "Мазь із медом і травами", "strong"],
    ["2", "Monastery ointment", "Монастирська мазь", "potent"], ["23", "Silver-lily salve", "Мазь зі срібної лілії", "potent"],
    ["3", "Royal balm", "Королівський бальзам", "potent"], ["3", "Master's unguent", "Мазь майстра", "potent"],
  ],
  herbs: [
    ["0", "Withered bunch", "В’яла жмень", "weak"], ["0", "Wild weeds", "Дикі бур’яни", "cheap"],
    ["01", "Yarrow", "Деревій", "cheap"], ["01", "Plantain leaves", "Листя подорожника", "cheap"],
    ["1", "Mixed herbs", "Суміш трав", ""], ["12", "Willow bark", "Кора верби", "strong"],
    ["12", "Chamomile", "Ромашка", "compact"], ["2", "Sage and thyme", "Шавлія й чебрець", "strong"],
    ["2", "Garlic and bark", "Часник і кора", "strong"], ["23", "Moon-lily", "Місячна лілія", "potent"],
    ["3", "Mountain gentian", "Гірський тирлич", "potent"], ["3", "Golden root", "Золотий корінь", "potent"],
  ],
  // goods: only sold; the name tells the worth
  hide: [
    ["0", "Scraped hide", "Здерта шкура", "cheap"], ["0", "Moth-eaten hide", "Шкура, поїдена міллю", "cheap"],
    ["01", "Rough hide", "Груба шкура", ""], ["1", "Tanned hide", "Вичинена шкура", ""],
    ["12", "Thick hide", "Товста шкура", "bulky"], ["12", "Supple hide", "Гнучка шкура", "compact"],
    ["2", "Oiled hide", "Промаслена шкура", "prime"], ["23", "Spotted hide", "Плямиста шкура", "prime"],
    ["23", "Winter hide", "Зимова шкура", "prime"], ["3", "Flawless hide", "Бездоганна шкура", "prime"],
  ],
  fang: [
    ["0", "Chipped fangs", "Щербаті ікла", "cheap"], ["0", "Broken claws", "Поламані кігті", "cheap"],
    ["01", "Wolf fangs", "Вовчі ікла", ""], ["1", "Boar tusks", "Кабанячі ікла", "bulky"],
    ["12", "Curved claws", "Вигнуті кігті", ""], ["12", "Stag antlers", "Оленячі роги", "bulky"],
    ["2", "Ram horns", "Баранячі роги", "prime"], ["23", "Long fangs", "Довгі ікла", "prime"],
    ["23", "Bear claws", "Ведмежі кігті", "prime"], ["3", "Matched tusks", "Підібрана пара бивнів", "prime"],
  ],
  ore: [
    ["0", "Slag-heavy ore", "Руда з шлаком", "cheap"], ["0", "Crumbly ore", "Крихка руда", "cheap"],
    ["01", "Raw iron ore", "Сира залізна руда", ""], ["1", "Bog iron", "Болотна руда", "bulky"],
    ["12", "Iron ingots", "Залізні злитки", "bulky"], ["12", "Copper nuggets", "Мідні самородки", "compact"],
    ["2", "Tin ingots", "Олов’яні злитки", "prime"], ["23", "Silver-streaked ore", "Руда із срібною жилою", "prime"],
    ["23", "Steel bars", "Сталеві смуги", "prime"], ["3", "Pure silver ingot", "Злиток чистого срібла", "prime"],
  ],
  wool: [
    ["0", "Matted wool", "Збита вовна", "cheap"], ["0", "Dirty fleece", "Брудне руно", "cheap"],
    ["01", "Raw wool", "Сира вовна", ""], ["1", "Washed fleece", "Вимите руно", ""],
    ["12", "Carded wool", "Начесана вовна", "compact"], ["12", "Grey wool", "Сіра вовна", ""],
    ["2", "Soft wool", "М’яка вовна", "prime"], ["23", "Dyed wool", "Фарбована вовна", "prime"],
    ["23", "Mountain wool", "Гірська вовна", "prime"], ["3", "Lamb's wool", "Ягняча вовна", "prime"],
  ],
  honey: [
    ["0", "Crystallised honey", "Зацукрований мед", "cheap"], ["0", "Smoky comb", "Закопчені соти", "cheap"],
    ["01", "Wild honeycomb", "Дикі соти", ""], ["1", "Pot of honey", "Горщик меду", "bulky"],
    ["12", "Clover honey", "Конюшинний мед", ""], ["12", "Forest honey", "Лісовий мед", ""],
    ["2", "Linden honey", "Липовий мед", "prime"], ["23", "Heather honey", "Вересовий мед", "prime"],
    ["23", "Golden comb", "Золоті соти", "prime"], ["3", "Royal honey", "Королівський мед", "prime"],
  ],
  feathers: [
    ["0", "Moulted feathers", "Линяле пір’я", "cheap"], ["0", "Ragged plumes", "Скуйовджене пір’я", "cheap"],
    ["01", "Goose feathers", "Гусяче пір’я", ""], ["1", "Fletching feathers", "Пір’я для стріл", ""],
    ["12", "Crow feathers", "Вороняче пір’я", "compact"], ["12", "Hawk feathers", "Яструбине пір’я", ""],
    ["2", "Eagle feathers", "Орлине пір’я", "prime"], ["23", "Peacock feathers", "Павичеве пір’я", "prime"],
    ["23", "Swan down", "Лебединий пух", "prime"], ["3", "Firebird plume", "Перо жар-птиці", "prime"],
  ],
  sack: [
    ["0", "Torn sack", "Дірявий мішок", "cheap"], ["0", "Leaking barrel", "Дірява діжка", "cheap"],
    ["01", "Sack of grain", "Мішок зерна", "bulky"], ["1", "Sack of flour", "Мішок борошна", ""],
    ["12", "Barrel of salt", "Бочка солі", "bulky"], ["12", "Sack of beans", "Мішок квасолі", ""],
    ["2", "Barrel of pickles", "Бочка солінь", "prime"], ["23", "Sack of spice", "Мішок прянощів", "prime"],
    ["23", "Barrel of wine", "Бочка вина", "prime"], ["3", "Cask of mead", "Барильце медовухи", "prime"],
  ],
  cloth: [
    ["0", "Frayed cloth", "Потріпане сукно", "cheap"], ["0", "Stained linen", "Заляпане полотно", "cheap"],
    ["01", "Coarse cloth", "Грубе сукно", ""], ["1", "Linen roll", "Рулон полотна", ""],
    ["12", "Wool cloth", "Вовняне сукно", "bulky"], ["12", "Dyed cloth", "Фарбоване сукно", ""],
    ["2", "Fine broadcloth", "Тонке сукно", "prime"], ["23", "Patterned cloth", "Візерункове сукно", "prime"],
    ["23", "Brocade", "Парча", "prime"], ["3", "Silk bolt", "Рулон шовку", "prime"],
  ],
  fur: [
    ["0", "Mangy fur", "Облізле хутро", "cheap"], ["0", "Patchy pelt", "Хутро з проплішинами", "cheap"],
    ["01", "Rabbit fur", "Заяче хутро", ""], ["1", "Fox fur", "Лисяче хутро", ""],
    ["12", "Wolf fur", "Вовче хутро", "bulky"], ["12", "Marten fur", "Куняче хутро", "compact"],
    ["2", "Sable fur", "Соболине хутро", "prime"], ["23", "Beaver fur", "Боброве хутро", "prime"],
    ["23", "Ermine fur", "Горностаєве хутро", "prime"], ["3", "Silver fox fur", "Хутро чорнобурки", "prime"],
  ],
  tableware: [
    ["0", "Cracked bowl", "Тріснута миска", "cheap"], ["0", "Dented tankard", "Пом’ята кружка", "cheap"],
    ["01", "Clay jug", "Глиняний глек", ""], ["1", "Wooden plates", "Дерев’яні тарілки", ""],
    ["12", "Pewter cups", "Олов’яні кубки", ""], ["12", "Brass candlestick", "Мідний свічник", "bulky"],
    ["2", "Glass goblet", "Скляний келих", "prime"], ["23", "Silvered dishes", "Посріблений посуд", "prime"],
    ["23", "Silver tableware", "Срібний посуд", "prime"], ["3", "Gold cup", "Золотий кубок", "prime"],
  ],
  jewellery: [
    ["0", "Tin ring", "Олов’яний перстень", "cheap"], ["0", "Glass beads", "Скляне намисто", "cheap"],
    ["01", "Copper brooch", "Мідна фібула", ""], ["1", "Bronze ring", "Бронзовий перстень", ""],
    ["12", "Amber beads", "Бурштинове намисто", ""], ["12", "Silver brooch", "Срібна фібула", "compact"],
    ["2", "Silver ring", "Срібний перстень", "prime"], ["23", "Pearl necklace", "Перлове намисто", "prime"],
    ["23", "Gold ring", "Золотий перстень", "prime"], ["3", "Jewelled brooch", "Фібула з самоцвітами", "prime"],
  ],
  gems: [
    ["0", "Cloudy quartz", "Каламутний кварц", "cheap"], ["0", "Flawed garnet", "Надщерблений гранат", "cheap"],
    ["01", "River agate", "Річковий агат", ""], ["1", "Polished jasper", "Шліфований яшм", ""],
    ["12", "Amber stone", "Бурштиновий камінь", ""], ["12", "Rough turquoise", "Необроблена бірюза", "compact"],
    ["2", "Cut garnet", "Огранований гранат", "prime"], ["23", "Blue sapphire", "Синій сапфір", "prime"],
    ["23", "Ruby", "Рубін", "prime"], ["3", "Flawless emerald", "Бездоганний смарагд", "prime"],
  ],
};
// The names carved on armour pictures (LOOKS) get their numbers from the same profiles.
const LOOK_MODS = {
  a1r1c1: "worn", a1r1c3: "worn", a1r1c4: "worn", a1r2c1: "thick", a1r2c4: "plated", a1r3c2: "gilded", a1r3c3: "supple", a1r3c4: "thick",
  a1r4c2: "gilded", a1r4c3: "gilded", a1r4c4: "gilded", a2r1c2: "worn", a2r1c3: "worn", a2r2c2: "thick", a2r3c4: "thick", a2r4c2: "gilded",
  a3r1c2: "thin", a3r1c4: "worn", a3r2c2: "worn", a3r2c4: "plated", a3r3c4: "supple", a3r4c1: "plated", a3r4c3: "gilded", a3r4c4: "gilded",
  a4r1c2: "hardy", a4r1c3: "thin", a4r2c1: "warm", a4r2c2: "plated", a4r2c4: "supple", a4r3c2: "gilded", a4r3c4: "thick", a4r4c2: "plated",
  a4r4c3: "thick", a4r4c4: "gilded", g1r1c2: "supple", g1r1c3: "thin", g1r1c4: "worn", g1r2c2: "thick", g1r2c3: "thick", g1r3c1: "supple",
  g1r3c2: "gilded", g1r3c4: "warm", g1r4c1: "gilded", g1r4c3: "thick", g2r1c3: "supple", g2r1c4: "thin", g2r2c2: "supple", g2r2c4: "thin",
  g2r3c1: "gilded", g2r3c3: "warm", g2r4c2: "thick", g2r4c3: "plated", g3r1c1: "thin", g3r1c4: "hardy", g3r2c3: "supple", g3r2c4: "thick",
  g3r3c1: "gilded", g3r3c2: "gilded", g3r3c3: "gilded", g3r3c4: "gilded", g3r4c3: "supple", g4r1c2: "warm", g4r2c2: "thick", g4r2c3: "thin",
  g4r3c1: "gilded", g4r3c2: "gilded", g4r3c3: "gilded", g4r4c3: "gilded", g4r4c4: "gilded",
};
for (const [id, profile] of Object.entries(LOOK_MODS)) LOOKS[id].mods = VARIANT_MODS[profile];
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** Every variant by id (`<base>:<slug of the English name>`): { base, qs: the tiers it fits, name: {en, uk}, mods }. */
export const VARIANTS = Object.fromEntries(Object.entries(VARIANT_DATA).flatMap(([base, rows]) => rows.map(([tiers, en, uk, profile]) => [
  `${base}:${slug(en)}`,
  { base, qs: [...tiers].map(Number), name: { en, uk }, mods: profile ? VARIANT_MODS[profile] : null },
])));
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** A look by id: an armour picture (LOOKS) or a variant (VARIANTS), or null. */
export const lookEntry = (id) => (typeof id !== "string" ? null : hasOwn(LOOKS, id) ? LOOKS[id] : hasOwn(VARIANTS, id) ? VARIANTS[id] : null);
// A look fits an item of the same base and quality: a picture's look has one tier, a variant has a few.
const lookOf = (id, base, q) => {
  const l = lookEntry(id);
  return l && l.base === base && (l.qs ? l.qs.includes(q) : l.q === q) ? l : null;
};
const lookPool = {};
// The looks an item of this base and quality may get, the named ones first: a picture without a name has no numbers.
function looksFor(base, q) {
  const key = `${base}:${q}`;
  if (!lookPool[key]) {
    const all = [...Object.keys(LOOKS), ...Object.keys(VARIANTS)].filter((id) => lookOf(id, base, q));
    const named = all.filter((id) => lookEntry(id).name);
    lookPool[key] = named.length ? named : all;
  }
  return lookPool[key];
}
const pickLook = (h, base, q) => {
  const list = looksFor(base, q);
  return list.length ? list[h % list.length] : undefined;
};
// The numbers a look gives an item (none for a plain one), and what an item is with them: the single place that says
// what a thing does, weighs and is worth, so a battle, a trader and the page cannot disagree.
const modsOf = (item) => (item && item.look && lookOf(item.look, item.base, item.q)?.mods) || null;
export function itemStats(item) {
  const it = itemOf(item.base);
  const Q = RULES.items.quality;
  const q = clamp(item.q, 0, QUALITY.length - 1);
  const e = it.effects, m = modsOf(item) || {};
  const attr = {};
  if (e.attr) attr[e.attr.attr] = e.attr.n + Q.add[q];
  for (const [a, n] of Object.entries(m.attr || {})) attr[a] = (attr[a] || 0) + n;
  for (const a of Object.keys(attr)) attr[a] = Math.max(0, attr[a]);
  // a broken piece gives nothing until mended; a worn one is worth less
  const cond = conditionOf(item), broken = cond <= 0;
  const W = RULES.items.wear;
  return {
    atk: e.atk && !broken ? e.atk * Q.mul[q] * Math.max(0.7, 1 + (m.atk || 0)) : null,
    armour: e.armour && !broken ? Math.max(0, e.armour + Q.add[q] + (m.armour || 0)) : null,
    attr: broken ? {} : Object.fromEntries(Object.entries(attr).filter(([, n]) => n > 0)),
    heal: e.heal ? Math.max(0.02, e.heal * Q.mul[q] + (m.heal || 0)) : null,
    weight: Math.max(it.weight ? 0.5 : 0, it.weight + (m.weight || 0)),
    value: it.value * Q.mul[q] * (m.value || 1) * (W.value + (1 - W.value) * cond / 100),
    cond,
    broken,
  };
}
// The condition of a piece, 0 to 100: one that has no `hp` (a new one, an old save's, one that never wears) is
// whole.
export const conditionOf = (item) => (item && Number.isFinite(item.hp) ? Math.max(0, Math.min(100, item.hp)) : 100);
/** Whether a base wears in fights: a weapon, a shield or a piece of armour. */
export const wears = (base) => !!itemOf(base) && Object.prototype.hasOwnProperty.call(RULES.items.wear.slots, ITEMS[base].slot === "weapon" ? "weapon" : ITEMS[base].slot);
export const weightOf = (item) => (itemOf(item.base) ? itemStats(item).weight : 0);
/** The worth of an item in coins before any trader's say, from its base, quality and look. */
export const valueOf = (base, q, look) => itemStats({ base, q, look }).value;
// The grammatical gender of each Ukrainian name (m, f, p for plural), for the words of quality that agree with it.
const ITEM_GENDER = { knife: "m", sword: "m", axe: "f", club: "m", mace: "f", greatsword: "m", spear: "m", halberd: "f", bow: "m", crossbow: "m", javelins: "p", staff: "m", knuckles: "m", shield: "m", gambeson: "f", lamellar: "m", scale: "f", mail: "f", brigandine: "f", plate: "p", helmet: "m", gloves: "p", boots: "p", cloak: "m", clothes: "f", talisman: "m", draught: "m", bandage: "p" };
const FINE_UK = { m: "Добрий", f: "Добра", p: "Добрі" };
const MASTER_UK = { m: "Майстерний", f: "Майстерна", p: "Майстерні" };
const itemOf = (base) => (Object.prototype.hasOwnProperty.call(ITEMS, base) ? ITEMS[base] : null);
export const itemName = (base, lang) => (itemOf(base) ? ITEM_NAMES[langOf(lang)][base] : "?");
// The full name of a known item: the name of its picture if it has one, else its name and a word for its quality (plain
// has none); torso armour adds its class.
export function itemTitle(base, q, lang, look) {
  const it = itemOf(base);
  if (!it) return "?";
  const l = langOf(lang), name = ITEM_NAMES[l][base], tier = q == null ? 1 : clamp(q, 0, QUALITY.length - 1);
  const own = lookOf(look, base, tier)?.name?.[l];
  const words = own ? [own] : l === "uk"
    ? [name, ["Розбійника", "", FINE_UK[ITEM_GENDER[base]], MASTER_UK[ITEM_GENDER[base]]][tier]]
    : [["Brigand's", "", "Fine", "Masterwork"][tier], name];
  const cls = it.cls ? `[${ARMOUR_CLASS[it.cls][l]}]` : "";
  return [...words, cls].filter(Boolean).join(" ");
}
const twoHanded = (item) => !!item && itemOf(item.base)?.hands === 2;
// The worn slots a base may go into: a one-handed weapon also goes into the off hand.
export function slotsOf(base) {
  const it = itemOf(base);
  if (!it || it.slot === "belt" || it.slot === "goods") return [];
  return it.slot === "weapon" && it.hands !== 2 ? ["weapon", "offhand"] : [it.slot];
}
export const emptyKit = () => ({ v: 1, worn: Object.fromEntries(WORN_SLOTS.map((s) => [s, null])), belt: Array.from({ length: RULES.items.beltSize }, () => null), bag: [] });
// The weapon of the calling's weapon skill (a knife when it has none) and plain clothes. Its ids are fixed, not drawn
// from `st.seq`: contract ids seed their pay rolls, so taking two numbers here would reshuffle every world.
export function startKit(calling) {
  const skills = Object.keys((CALLINGS[calling] || CALLINGS.sellsword).skills);
  const kit = emptyKit();
  const weapon = Object.keys(ITEMS).find((id) => ITEMS[id].slot === "weapon" && skills.includes(ITEMS[id].skill)) || "knife";
  kit.worn.weapon = { id: "it0w", base: weapon, q: 1, known: true };
  kit.worn.clothes = { id: "it0c", base: "clothes", q: 1, known: true };
  return kit;
}
export const carried = (kit) => [...WORN_SLOTS.map((s) => kit.worn[s]), ...kit.belt, ...kit.bag].filter(Boolean);
export const kitLoad = (kit) => carried(kit).reduce((n, i) => n + weightOf(i), 0);
export const loadCap = (sheet) => RULES.items.loadBase + RULES.items.loadMight * attrOf(sheet, "mig");

// What a kit gives a figure in a battle: the skill of the weapon in hand, the attack multiplier, the armour points and
// the attribute points. `set`: which weapon set is in hand, the first by default; the rest of the kit is the
// same for every set. A one-handed weapon in the off hand beside a one-handed weapon is `off`: the battle
// gives it a second, weaker strike; it adds nothing else.
export function gearOf(kit, set = 1) {
  const n = clamp(Math.round(num(set)) || 1, 1, WEAPON_SETS);
  const worn = { ...(kit?.worn || {}), weapon: kit?.worn?.[setSlot("weapon", n)] || null, offhand: kit?.worn?.[setSlot("offhand", n)] || null };
  const held = worn.weapon;
  let atk = 1, armour = 0;
  const attr = {};
  for (const slot of SLOTS) {
    const x = worn[slot];
    const it = x && itemOf(x.base);
    if (!it || (slot === "offhand" && it.slot === "weapon")) continue;
    const s = itemStats(x);
    if (s.atk) atk *= s.atk;
    if (s.armour) armour += s.armour;
    for (const [a, n] of Object.entries(s.attr)) attr[a] = (attr[a] || 0) + n;
  }
  const hi = held && itemOf(held.base), oi = worn.offhand && itemOf(worn.offhand.base);
  const off = hi && oi && oi.slot === "weapon" && hi.hands !== 2 && oi.hands !== 2 ? { skill: oi.skill, atk: itemStats(worn.offhand).atk || 1 } : null;
  return { skill: (hi && hi.skill) || null, atk, armour, attr, ...(off ? { off } : {}) };
}
// The other weapon sets of a kit: `gearOf` for each set past the first that holds a weapon or an off-hand
// piece, with its number.
export function setsOf(kit) {
  const out = [];
  for (let n = 2; n <= WEAPON_SETS; n++) if (kit?.worn?.[setSlot("weapon", n)] || kit?.worn?.[setSlot("offhand", n)]) out.push({ ...gearOf(kit, n), set: n });
  return out;
}

// A kit against the closed lists, for a page snapshot: known bases, quality 0 to 3, unique ids, each item where its base
// allows (a misplaced one goes to the bag), nothing beside a two-handed weapon, the belt and the bag capped, the load cap
// held by dropping from the end of the bag first. Null when the input is not a kit at all.
export function cleanKit(raw, sheet) {
  if (!raw || typeof raw !== "object" || raw.v !== 1) return null;
  const seen = new Set();
  const one = (x) => {
    if (!x || typeof x !== "object" || !itemOf(x.base) || typeof x.id !== "string" || !ID.test(x.id) || seen.has(x.id)) return null;
    seen.add(x.id);
    const q = Number.isFinite(x.q) ? clamp(x.q, 0, QUALITY.length - 1) : 1;
    return { id: x.id, base: x.base, q, known: !!x.known, ...(lookOf(x.look, x.base, q) ? { look: x.look } : {}), ...(typeof x.quest === "string" && JOB_ID.test(x.quest) ? { quest: x.quest } : {}), ...(wears(x.base) && Number.isFinite(x.hp) && x.hp < 100 ? { hp: Math.round(Math.max(0, x.hp) * 10) / 10 } : {}) };
  };
  const kit = emptyKit(), loose = [];
  for (const slot of WORN_SLOTS) {
    const it = one(raw.worn?.[slot]);
    if (!it) continue;
    if (slotsOf(it.base).includes(slotKind(slot))) kit.worn[slot] = it;
    else loose.push(it);
  }
  for (let n = 1; n <= WEAPON_SETS; n++) {
    const off = setSlot("offhand", n);
    if (kit.worn[off] && twoHanded(kit.worn[setSlot("weapon", n)])) {
      loose.push(kit.worn[off]);
      kit.worn[off] = null;
    }
  }
  (Array.isArray(raw.belt) ? raw.belt.slice(0, RULES.items.beltSize) : []).forEach((x, i) => {
    const it = one(x);
    if (!it) return;
    if (ITEMS[it.base].slot === "belt") kit.belt[i] = it;
    else loose.push(it);
  });
  const bag = (Array.isArray(raw.bag) ? raw.bag.slice(0, RULES.items.bagMax * 3) : []).map(one).filter(Boolean);
  // a job's item may ride over a full bag by one, so it goes first
  const all = bag.concat(loose);
  const held = all.filter((i) => i.quest).slice(0, 1);
  kit.bag = held.concat(all.filter((i) => !i.quest)).slice(0, RULES.items.bagMax + held.length);
  const cap = loadCap(sheet);
  while (kit.bag.length && kitLoad(kit) > cap) kit.bag.pop();
  for (let i = kit.belt.length - 1; i >= 0 && kitLoad(kit) > cap; i--) kit.belt[i] = null;
  for (let i = WORN_SLOTS.length - 1; i >= 0 && kitLoad(kit) > cap; i--) kit.worn[WORN_SLOTS[i]] = null;
  return kit;
}

function findItem(kit, id) {
  for (const slot of WORN_SLOTS) if (kit.worn[slot]?.id === id) return { where: "worn", at: slot, item: kit.worn[slot] };
  const b = kit.belt.findIndex((i) => i && i.id === id);
  if (b >= 0) return { where: "belt", at: b, item: kit.belt[b] };
  const g = kit.bag.findIndex((i) => i.id === id);
  return g >= 0 ? { where: "bag", at: g, item: kit.bag[g] } : null;
}
function takeOut(kit, f) {
  if (f.where === "worn") kit.worn[f.at] = null;
  else if (f.where === "belt") kit.belt[f.at] = null;
  else kit.bag.splice(f.at, 1);
}
// An event about an item names its base only when the party knows what it is.
const about = (k, item) => ({ k, ...(item.known ? { a: item.base, b: String(item.q), ...(item.look ? { c: item.look } : {}) } : {}) });
// One move on a copy of the party's kit: `change` answers an error word or the event; a refused move changes nothing.
function kitMove(st, change) {
  if (st.dead) return { ok: false, error: "dead" };
  const kit = JSON.parse(JSON.stringify(st.party.kit));
  const out = change(kit);
  if (out.error) return { ok: false, error: out.error };
  if (kit.bag.length > RULES.items.bagMax) return { ok: false, error: "bag_full" };
  st.party.kit = kit;
  const events = [];
  emit(st, events, out.ev);
  return { ok: true, events };
}
// From the bag (or the belt) into its slot; what was there goes to the bag. A consumable takes a free belt place.
export function equipItem(st, id, slot) {
  return kitMove(st, (kit) => {
    const f = findItem(kit, id);
    if (!f) return { error: "no_item" };
    if (f.where === "worn") return { error: "already_worn" };
    const it = ITEMS[f.item.base];
    if (it.slot === "belt") {
      if (f.where === "belt") return { error: "already_worn" };
      const free = kit.belt.indexOf(null);
      if (free < 0) return { error: "belt_full" };
      takeOut(kit, f);
      kit.belt[free] = f.item;
      f.item.known = true;
      return { ev: about("belted", f.item) };
    }
    const to = slot || it.slot;
    if (!WORN_SLOTS.includes(to) || !slotsOf(f.item.base).includes(slotKind(to))) return { error: "wrong_slot" };
    const off = setSlot("offhand", slotSet(to));
    if (to === off && twoHanded(kit.worn[setSlot("weapon", slotSet(to))])) return { error: "two_handed" };
    takeOut(kit, f);
    if (kit.worn[to]) kit.bag.push(kit.worn[to]);
    if (it.hands === 2 && kit.worn[off]) {
      kit.bag.push(kit.worn[off]);
      kit.worn[off] = null;
    }
    kit.worn[to] = f.item;
    f.item.known = true;
    return { ev: about("equip", f.item) };
  });
}
export function unequipSlot(st, slot) {
  return kitMove(st, (kit) => {
    if (!WORN_SLOTS.includes(slot)) return { error: "wrong_slot" };
    const item = kit.worn[slot];
    if (!item) return { error: "no_item" };
    kit.worn[slot] = null;
    kit.bag.push(item);
    return { ev: about("unequip", item) };
  });
}
// A consumable into belt place `at` (what was there goes to the bag, or the two swap); `at: null` takes it off the belt.
export function beltItem(st, id, at, who = "hero") {
  if (who !== "hero") return beltMate(st, who, id, at);
  return kitMove(st, (kit) => {
    const f = findItem(kit, id);
    if (!f) return { error: "no_item" };
    if (ITEMS[f.item.base].slot !== "belt") return { error: "wrong_slot" };
    if (at === null) {
      if (f.where !== "belt") return { error: "no_item" };
      takeOut(kit, f);
      kit.bag.push(f.item);
      return { ev: about("unequip", f.item) };
    }
    if (!Number.isInteger(at) || at < 0 || at >= RULES.items.beltSize) return { error: "wrong_slot" };
    const old = kit.belt[at];
    if (f.where === "belt") kit.belt[f.at] = old;
    else {
      takeOut(kit, f);
      if (old) kit.bag.push(old);
    }
    kit.belt[at] = f.item;
    f.item.known = true;
    return { ev: about("belted", f.item) };
  });
}
export function discardItem(st, id) {
  return kitMove(st, (kit) => {
    const f = findItem(kit, id);
    if (!f) return { error: "no_item" };
    if (jobHeld(st, f.item)) return { error: "quest_item" };
    takeOut(kit, f);
    return { ev: about("discard", f.item) };
  });
}
// A consumable from the belt or the bag, outside a fight.
export function useItem(st, id, who = "hero") {
  if (who !== "hero") return useMate(st, who, id);
  const p = st.party;
  let healed = 0, ate = false;
  const out = kitMove(st, (kit) => {
    const f = findItem(kit, id);
    if (!f) return { error: "no_item" };
    const share = itemStats(f.item).heal;
    if (!share) return { error: "not_usable" };
    if (st.pause && ["band", "beasts", "raid", "robbers"].includes(st.pause.kind)) return { error: "in_battle" };
    if (p.hp >= p.hpMax && !(f.item.base === "provisions" && p.hungry)) return { error: "full_health" };
    healed = Math.min(p.hpMax - p.hp, Math.max(1, Math.round(p.hpMax * share)));
    ate = f.item.base === "provisions";
    takeOut(kit, f);
    return { ev: { k: "used", a: f.item.base, b: String(f.item.q), ...(f.item.look ? { c: f.item.look } : {}), n: healed } };
  });
  if (out.ok) {
    p.hp += healed;
    if (ate) fed(st);
  }
  return out;
}
// ---------- traders ----------
// A townsman whose trade is in `SHOPS` buys and sells. What he sells is drawn each world week from his own stream
// (`shopStock`), plus what he bought from the hero and kept (`resale`); what he buys is whatever of his list the bag holds
// (`shopSells`), for as many coins as he has (`cash`). The prices are code (`shopMul`; the haggling perks move them), one
// haggle can move them for a few days, and a deal is a small deed toward him. His own state is `st.shops[id]`. The words
// are the page's: every deal has plain lines in code.
const GOODS = Object.keys(ITEMS).filter((id) => ITEMS[id].slot === "goods");
const SMITH_SELLS = ["knife", "sword", "axe", "club", "mace", "spear", "halberd", "bow", "crossbow", "javelins", "shield", "gambeson", "lamellar", "scale", "mail", "brigandine", "plate", "helmet", "gloves", "boots"];
const MERCHANT_SELLS = ["bandage", "draught", "provisions", "drink", "cloak", "clothes", "boots", "gloves", "gambeson", "talisman"];
export const SHOPS = {
  smith: { sells: SMITH_SELLS, buys: [...SMITH_SELLS, "ore", "tableware"] },
  merchant: { sells: MERCHANT_SELLS, buys: [...GOODS, "cloak", "clothes", "boots", "gloves", "gambeson", "talisman"] },
  innkeeper: { sells: ["provisions", "drink", "bandage"], buys: ["honey", "tableware", "sack", "wool", "provisions", "drink"] },
  priest: { sells: ["bandage", "draught", "salve", "herbs", "talisman"], buys: ["herbs", "honey", "feathers", "cloth", "salve"] },
  // the crafts' buildings (the bakery, the herbalist, the dyer): what each trade makes and what it wants; a trade sells no
  // trade goods (a trophy or a ware is bought from the hero, never sold), so the potter and the scribe only talk
  baker: { sells: ["provisions", "drink"], buys: ["honey", "sack", "provisions", "drink"] },
  herbalist: { sells: ["bandage", "draught", "salve", "herbs"], buys: ["herbs", "honey", "feathers", "fang", "salve"] },
  dyer: { sells: ["cloak", "clothes"], buys: ["wool", "cloth", "fur", "hide", "cloak", "clothes"] },
};
export const hasShop = (p) => !!(p && p.role === "townsfolk" && p.folk && Object.prototype.hasOwnProperty.call(SHOPS, p.folk.kind));
const shopWeek = (t) => Math.floor((clockOf(t).day - 1) / 7);
const folkOf = (st, id) => (st.folk || []).find((x) => x.id === id) || null;
// What a trader's purse is back to each week: by the settlement's size.
function shopBase(st, id) {
  const p = folkOf(st, id);
  const place = p && placeById(st, p.folk.home);
  return RULES.shop.cash[place && place.kind] ?? RULES.shop.cash.village;
}
// The trader's state this week, not stored: the page reads it while drawing. A new week brings his purse back to its
// base at least; what he bought from the hero stays on his shelf.
function shopPeek(st, id) {
  const s = st.shops && st.shops[id];
  const wk = shopWeek(st.clock.t);
  const base = shopBase(st, id);
  if (!s) return { wk, bought: [], haggle: null, cash: base, resale: [], rs: 0 };
  if (s.wk === wk) return s.cash == null || !s.resale ? { ...s, cash: s.cash == null ? base : s.cash, resale: s.resale || [], rs: s.rs || 0 } : s;
  return { wk, bought: [], haggle: s.haggle || null, cash: Math.min(base * RULES.shop.cashMax, Math.max(num(s.cash), base)), resale: s.resale || [], rs: s.rs || 0 };
}
function shopState(st, id) {
  if (!st.shops || typeof st.shops !== "object" || Array.isArray(st.shops)) st.shops = {};
  const s = shopPeek(st, id);
  st.shops[id] = s;
  return s;
}
export const shopCash = (st, id) => shopPeek(st, id).cash;
// The reason this trader cannot deal now, or null.
export function shopBlock(st, id) {
  const p = folkOf(st, id);
  if (!hasShop(p)) return "no_shop";
  if (st.dead) return "dead";
  if (mateOf(st, id)) return "away";
  if (p.folk.road ? !roadWith(st, p) : !inPlace(st, p.folk.home)) return "not_here";
  if (st.pause) return "busy";
  if (standingOf(p.bond).tier <= RULES.shop.refuse) return "cold";
  return null;
}
// The week's offers of one trader: [{ i, base, q }]. They do not depend on the hero, so a rank-up or a purchase never
// reshuffles them; `st.shops[id].bought` lists the indices already taken.
export function shopStock(st, id) {
  const p = folkOf(st, id);
  if (!hasShop(p)) return [];
  const place = placeById(st, p.folk.home);
  const cap = RULES.shop.cap[place && place.kind] ?? 0;
  const pool = SHOPS[p.folk.kind].sells.filter((b) => ITEMS[b].rank === null || RULES.ranks.indexOf(ITEMS[b].rank) <= cap);
  if (!pool.length) return [];
  const r = rng(st.seed, "shop", p.folk.home, p.folk.key, shopWeek(st.clock.t));
  const w = RULES.shop.quality;
  const total = w.reduce((a, b) => a + b, 0);
  const n = RULES.shop.count + (place && place.kind === "town" ? RULES.shop.town : 0);
  return Array.from({ length: n }, (_, i) => {
    const base = pick(r, pool);
    let left = r() * total, q = 0;
    while (q < QUALITY.length - 1 && left >= w[q]) left -= w[q++];
    // the look is drawn from the offer's own place, not from the stream, so the week's stock is the same as before
    const look = pickLook(hash(`${st.seed}:shoplook:${p.folk.home}:${p.folk.key}:${shopWeek(st.clock.t)}:${i}`), base, q);
    return { i, base, q, ...(look ? { look } : {}) };
  });
}
// How much of an item's worth the trader asks (`buy`) or pays (`sell`): his standing and a live haggle move both.
export function shopMul(st, id) {
  const p = folkOf(st, id);
  const S = RULES.shop;
  const tier = p ? standingOf(p.bond).tier : 0;
  const h = shopPeek(st, id).haggle;
  const live = h && st.clock.t - h.t < S.haggleDays * 1440;
  const m = live ? (h.won ? S.win : S.lose) : { buy: 1, sell: 1 };
  return { buy: S.markup * (1 - S.tierStep * tier) * m.buy, sell: RULES.items.sellShare * (1 + S.tierStep * tier) * m.sell, haggled: !!live, won: !!(live && h.won) };
}
// Hard bargain cheapens everything he sells; Fence lifts what he pays for goods and trophies (not for gear).
// The place's market moves both: `shopEcon`.
const shopEcon = (st, id, base) => {
  const p = folkOf(st, id);
  return p && p.folk ? itemPriceMul(st, p.folk.home, base) : 1;
};
export const shopBuyPrice = (st, id, base, q, look) =>
  Math.max(1, Math.ceil(valueOf(base, q, look) * shopMul(st, id).buy * shopEcon(st, id, base) * (partyHasPerk(st, "hard_bargain") ? RULES.perk.bargainShare : 1) * (1 + titleWorld(st, "buy")) * (1 + fameFx(st).buy / 100)));
export const shopSellPrice = (st, id, base, q, look, cond = 100) =>
  Math.max(1, Math.floor(itemStats({ base, q, look, hp: cond }).value * shopMul(st, id).sell * shopEcon(st, id, base) * (ITEMS[base].slot === "goods" && partyHasPerk(st, "fence") ? RULES.perk.fenceShare : 1) * (1 + titleWorld(st, "sell"))));
// The shelf: the week's offers (index `i`), then what he kept from the hero (`r<n>`), each with its price.
export function shopOffers(st, id) {
  const s = shopPeek(st, id);
  const gone = new Set(s.bought);
  return [
    ...shopStock(st, id).map((o) => ({ ...o, price: shopBuyPrice(st, id, o.base, o.q, o.look), gone: gone.has(o.i) })),
    ...(hasShop(folkOf(st, id)) ? s.resale : []).map((r) => ({ i: `r${r.n}`, base: r.base, q: r.q, ...(r.look ? { look: r.look } : {}), price: shopBuyPrice(st, id, r.base, r.q, r.look), gone: false, resale: true })),
  ];
}
// The bag's items the trader would take, with what he pays; one he cannot afford has `afford: false`.
export function shopSells(st, id) {
  const p = folkOf(st, id);
  if (!hasShop(p)) return [];
  const cash = shopCash(st, id);
  return st.party.kit.bag
    .filter((i) => i.known && SHOPS[p.folk.kind].buys.includes(i.base))
    .map((i) => {
      const price = shopSellPrice(st, id, i.base, i.q, i.look, conditionOf(i));
      return { id: i.id, base: i.base, q: i.q, ...(i.look ? { look: i.look } : {}), ...(i.hp != null ? { hp: i.hp } : {}), price, afford: price <= cash };
    });
}
// Bargain once; the roll stands for `haggleDays`. A win cheapens what the hero buys and lifts what they sell, a miss does
// the opposite by less. Standing one's ground is a deed.
export function haggleShop(st, id) {
  const block = shopBlock(st, id);
  if (block) return { ok: false, error: block };
  if (shopMul(st, id).haggled) return { ok: false, error: "haggled" };
  const events = [];
  const dice = [];
  const total = roll2d6(st, "haggle", dice) + checkMod(st.party.sheet, "haggling");
  markSkill(st, events, "haggling");
  const won = total >= RULES.shop.haggle;
  shopState(st, id).haggle = { t: st.clock.t, won };
  if (won) deed(st, id, "stood_ground");
  return { ok: true, events, won, roll: rollOf("haggle", dice, total, RULES.shop.haggle) };
}
// Buy an offer: the week's number `offer`, or `"r<n>"` for a thing he kept from the hero. Nothing changes unless the
// coins, the bag and the load all allow it. His purse takes the coins.
export function buyOffer(st, id, offer) {
  const block = shopBlock(st, id);
  if (block) return { ok: false, error: block };
  const s0 = shopPeek(st, id);
  let o, kept = null;
  if (typeof offer === "string") {
    kept = /^r\d{1,7}$/.test(offer) ? s0.resale.find((r) => `r${r.n}` === offer) || null : null;
    if (!kept) return { ok: false, error: "no_offer" };
    o = kept;
  } else {
    o = shopStock(st, id)[Number.isInteger(offer) ? offer : -1];
    if (!o) return { ok: false, error: "no_offer" };
    if (s0.bought.includes(o.i)) return { ok: false, error: "gone" };
  }
  const price = shopBuyPrice(st, id, o.base, o.q, o.look);
  const kit = st.party.kit;
  if (st.party.purse < price) return { ok: false, error: "no_coins" };
  if (kit.bag.length >= RULES.items.bagMax) return { ok: false, error: "bag_full" };
  if (kitLoad(kit) + weightOf({ base: o.base, q: o.q, look: o.look }) > loadCap(st.party.sheet)) return { ok: false, error: "too_heavy" };
  const mine = new Set(carried(kit).map((i) => i.id));
  let itemId;
  do itemId = `sh${(st.shopSeq = (st.shopSeq || 0) + 1).toString(36)}`;
  while (mine.has(itemId));
  const item = { id: itemId, base: o.base, q: o.q, known: true, ...(o.look ? { look: o.look } : {}) };
  giveLook(st, item);
  kit.bag.push(item);
  const s = shopState(st, id);
  if (kept) s.resale = s.resale.filter((r) => r.n !== kept.n);
  else s.bought.push(o.i);
  s.cash = Math.min(shopBase(st, id) * RULES.shop.cashMax, s.cash + price);
  money(st, "out", "shop", price);
  const events = [];
  emit(st, events, { k: "bought", a: item.base, b: String(item.q), ...(item.look ? { c: item.look } : {}), n: price });
  deed(st, id, "kept_promise");
  return { ok: true, events, price, item: item.id };
}
// An item from the bag, sold to a trader whose list has it, at his price and out of his purse. He keeps it for sale. The
// worn and the belt are not for sale.
export function sellItem(st, id, traderId) {
  const block = shopBlock(st, traderId);
  if (block) return { ok: false, error: block };
  const p = folkOf(st, traderId);
  let coins = 0, sold = null;
  const out = kitMove(st, (kit) => {
    const f = findItem(kit, id);
    if (!f || f.where !== "bag") return { error: "no_item" };
    if (jobHeld(st, f.item)) return { error: "quest_item" };
    if (!f.item.known) return { error: "unknown" };
    if (!SHOPS[p.folk.kind].buys.includes(f.item.base)) return { error: "not_bought" };
    coins = shopSellPrice(st, traderId, f.item.base, f.item.q, f.item.look, conditionOf(f.item));
    if (coins > shopCash(st, traderId)) return { error: "no_cash" };
    sold = { base: f.item.base, q: f.item.q, ...(f.item.look ? { look: f.item.look } : {}) };
    takeOut(kit, f);
    return { ev: { k: "sold", a: f.item.base, b: String(f.item.q), ...(f.item.look ? { c: f.item.look } : {}), n: coins } };
  });
  if (!out.ok) return out;
  money(st, "in", "sale", coins);
  const s = shopState(st, traderId);
  s.cash -= coins;
  s.resale.push({ n: (s.rs = (s.rs || 0) + 1), ...sold });
  while (s.resale.length > RULES.shop.resaleMax) s.resale.shift();
  deed(st, traderId, "kept_promise");
  return out;
}
// The picture of an item is saved on it, so pictures added later never rename what the party already has; it is taken
// from the item's id and not from a stream, so it moves no other roll.
function giveLook(st, item) {
  if (item.look) return;
  const look = pickLook(hash(`${st.seed}:look:${item.id}`), item.base, item.q);
  if (look) item.look = look;
}
// The page's traders against the closed lists, for a snapshot: only townsfolk who exist, a week, the offer numbers and the
// last haggle. Clamped against bugs and stale pages only.
function cleanShops(raw, st, prev) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return prev || {};
  const out = {};
  for (const [id, s] of Object.entries(raw).slice(0, 80)) {
    if (!ID.test(id) || !folkOf(st, id) || !s || typeof s !== "object") continue;
    const h = s.haggle && typeof s.haggle === "object" ? { t: clamp(s.haggle.t, 0, st.clock.t), won: !!s.haggle.won } : null;
    const resale = (Array.isArray(s.resale) ? s.resale : []).slice(0, RULES.shop.resaleMax)
      .filter((r) => r && ITEMS[r.base] && Number.isFinite(r.n))
      .map((r) => {
        const q = clamp(r.q, 0, QUALITY.length - 1);
        return { n: clamp(r.n, 1, 1e7), base: r.base, q, ...(lookOf(r.look, r.base, q) ? { look: r.look } : {}) };
      });
    out[id] = {
      wk: clamp(s.wk, 0, 1e5),
      bought: (Array.isArray(s.bought) ? s.bought : []).slice(0, 20).map((n) => clamp(n, 0, 40)),
      haggle: h,
      cash: s.cash == null ? shopBase(st, id) : clamp(s.cash, 0, 1e5),
      rs: clamp(s.rs, 0, 1e7),
      resale,
    };
  }
  return out;
}
// A new item lands in the bag; with no room (the bag or the load) it is sold where it lands, through the ledger.
export function grantItem(st, events, item) {
  const kit = st.party.kit;
  giveLook(st, item);
  if (kit.bag.length < RULES.items.bagMax && kitLoad(kit) + weightOf(item) <= loadCap(st.party.sheet)) {
    kit.bag.push(item);
    emit(st, events, about("itemgot", item));
    return;
  }
  const coins = Math.max(1, Math.floor(valueOf(item.base, item.q, item.look) * RULES.items.sellShare));
  money(st, "in", "sale", coins);
  emit(st, events, { k: "itemsold", a: item.base, b: String(item.q), ...(item.look ? { c: item.look } : {}), n: coins });
}
// What a won fight with animals can leave: a chance, a base from the family's list and a quality, all from the
// fight's own stream, so no other roll moves. It is named at once: a hide is a hide.
function dropTrophy(st, events, family) {
  const [many, big] = PACKS[family] || PACKS.wolves;
  const r = rng(st.seed, "trophy", st.rngN);
  if (r() >= RULES.items.trophyChance) return;
  const list = CREATURES[many !== big && r() < RULES.items.trophyBig ? big : many].trophy;
  if (!list.length) return;
  const base = pick(r, list);
  const w = RULES.items.trophyQuality;
  let left = r() * w.reduce((a, b) => a + b, 0), q = 0;
  while (q < QUALITY.length - 1 && left >= w[q]) left -= w[q++];
  const mine = new Set(carried(st.party.kit).map((i) => i.id));
  const stem = `tr${Math.floor(st.clock.t).toString(36)}`;
  let id = stem;
  for (let n = 0; mine.has(id); n++) id = `${stem}${n}`;
  grantItem(st, events, { id, base, q, known: true });
}
// The item a contract pays: base and quality by its rank, from the contract's own stream.
function rollItem(st, c) {
  const r = rng(st.seed, "item-pay", c.id);
  const rank = Math.max(0, RULES.ranks.indexOf(c.rank || "F"));
  const base = pick(r, Object.keys(ITEMS).filter((id) => ITEMS[id].rank && RULES.ranks.indexOf(ITEMS[id].rank) <= rank));
  const weights = RULES.items.rankQuality[rank];
  let left = r() * weights.reduce((a, b) => a + b, 0), q = 0;
  while (q < QUALITY.length - 1 && left >= weights[q]) left -= weights[q++];
  st.seq += 1;
  return { id: `it${st.seq}`, base, q, known: false };
}

// ---------- people: the soul and the profile (CHARACTER-SHEET section 0, step 3) ----------
// The soul is Roleplay's soul v1 as it is, so an export copies it, and as in Roleplay it never changes in play: code
// rolls it from the role and the card traits (seeded by the person, so a reload rolls the same). What happens lives
// in `person.bond`, the five numbers of Roleplay's chat state toward the hero (-100 to 100), seeded from `soul.start`
// and moved by deeds through Roleplay's own event vocabulary and physics. `standingOf` cuts the bond into sections
// each way, `bondOf` names the mix as the Dashboard's constellations do. The profile is not stored yet: `profileOf`
// builds the fields code owns from the world each time (the model's fields come with the voice card, the hand's with
// the card screen).
export const DISPOSITION = ["trust", "comfort", "attraction", "respect", "affection"];
const SOUL_TRAITS = ["dominance", "confidence", "shyness", "patience", "curiosity"];
const SPECTRA = ["introvert_extrovert", "cautious_reckless", "reserved_emotional", "lawful_rebellious", "suspicious_trusting", "pessimist_optimist"];
// [deltas, level]: the rows of Roleplay's EVENT_ROWS this game's deeds use, unchanged; `level` is how close two people
// usually are when the act is ordinary (0 anyone ... 3 intimate)
export const EVENTS = {
  kept_promise: [{ trust: 1, respect: 1 }, 0],
  broke_promise: [{ trust: -3, respect: -1 }, 0],
  told_truth: [{ trust: 1, respect: 1 }, 0],
  caught_lying: [{ trust: -3, respect: -2 }, 0],
  manipulated_her: [{ trust: -3, comfort: -1, hostility: 2 }, 0],
  abandoned_her: [{ trust: -3, comfort: -2, affection: -1, hostility: 2 }, 0],
  introduced_self: [{ trust: 1 }, 0],
  owned_mistake: [{ trust: 1, respect: 1 }, 0],
  gift: [{ affection: 1, comfort: 1 }, 1],
  gift_liked: [{ affection: 3, comfort: 2, trust: 1 }, 2],
  gift_disliked: [{ comfort: -2, respect: -1 }, 0],
  cold_shoulder: [{ affection: -2, comfort: -1 }, 0],
  shared_meal: [{ comfort: 1, affection: 1 }, 1],
  went_hungry: [{ comfort: -2 }, 0], // A camp with no supper
  shared_victory: [{ affection: 1, trust: 1 }, 1],
  thanked_her: [{ affection: 1, respect: 1 }, 0],
  asked_her_advice: [{ respect: 1, trust: 1 }, 1],
  deferred_to_her: [{ respect: 1, comfort: 1 }, 1],
  overruled_her: [{ comfort: -1, respect: -1 }, 0],
  humiliated_her: [{ respect: -2, comfort: -3, hostility: 3 }, 0],
  impressed_her: [{ respect: 2, attraction: 1 }, 0],
  taught_her: [{ respect: 1, trust: 1 }, 1],
  acted_cowardly: [{ respect: -3, trust: -1 }, 0],
  stood_ground: [{ respect: 2 }, 0],
  threat: [{ comfort: -4, trust: -3, hostility: 4 }, 0],
  attacked_her: [{ comfort: -5, trust: -3, hostility: 5 }, 0],
  protected_her: [{ trust: 2, affection: 1, comfort: 1 }, 1],
  cared_for_kin: [{ affection: 2, trust: 1 }, 2],
  ignored_her_need: [{ affection: -2, trust: -1 }, 0],
  // the heart: a flirt that lands, one turned aside, a lover who sees the hero flirt or take another,
  // becoming lovers, being left
  flirted: [{ attraction: 3, comfort: 1 }, 3],
  flirt_rebuffed: [{ comfort: -2, attraction: -1 }, 0],
  jealous: [{ affection: -3, comfort: -2, trust: -1 }, 0],
  became_lovers: [{ trust: 3, affection: 3, comfort: 2 }, 3],
  left_her: [{ affection: -4, trust: -3, comfort: -3 }, 0],
};
const WEIGHTS = { routine: 1, significant: 2, pivotal: 4 };
const GAIN_SPECTRUM = { trust: ["suspicious_trusting", false], comfort: ["introvert_extrovert", false], attraction: ["cautious_reckless", false], respect: ["lawful_rebellious", true], affection: ["reserved_emotional", false] };
const HARM_SPECTRUM = ["pessimist_optimist", true];
const spectrumBand = (v) => (v < 25 ? 0.75 : v < 50 ? 0.9 : v === 50 ? 1 : v <= 75 ? 1.1 : 1.25);
const tiltOf = (soul, [k, inverted]) => {
  const v = soul.spectra && Number.isFinite(soul.spectra[k]) ? soul.spectra[k] : null;
  return v == null ? 1 : spectrumBand(inverted ? 100 - v : v);
};
function stageOf(stats) {
  const { affection = 0, trust = 0, comfort = 0, attraction = 0 } = stats || {};
  if (affection < -15 || trust < -15) return -1;
  if (attraction >= 40 && affection >= 40 && trust >= 20) return 3;
  const closeness = (Math.max(0, affection) + Math.max(0, trust) + Math.max(0, comfort)) / 3;
  return closeness < 15 ? 0 : closeness < 30 ? 1 : closeness < 55 ? 2 : 3;
}
const stageFactor = (level, stage) => (!Number.isInteger(level) || level < 1 || stage < 0 ? 1 : level - stage >= 1 ? 1.5 : level === stage ? 1 : 0.5);
const roundStep = (sum) => {
  const x = Math.round(sum * 1e6) / 1e6;
  const t = Math.trunc(x);
  return t === 0 && x !== 0 ? (x > 0 ? 1 : -1) : t;
};

// What a role and a card trait lean a soul toward: offsets from 50 for traits and spectra, the attitude a stranger
// starts with, and the deeds that hit harder (`triggers`) or are prized (`values`), as Roleplay's `{ cue, event, stat, x }`.
const ROLE_SOUL = {
  lord: { class: "neutral", traits: { dominance: 20, confidence: 15 }, spectra: { lawful_rebellious: -15 }, start: { respect: -2 } },
  guildmaster: { class: "neutral", traits: { patience: 10 }, spectra: { lawful_rebellious: -10 }, start: { trust: 1 } },
  head: { class: "neutral", traits: { patience: 10 }, spectra: { cautious_reckless: -10 }, start: {} },
  bandit: { class: "hostile", traits: { dominance: 15 }, spectra: { lawful_rebellious: 30, cautious_reckless: 15 }, start: { trust: -4, hostility: 10 } },
  traveller: { class: "neutral", traits: { curiosity: 10 }, spectra: { introvert_extrovert: 10 }, start: {} },
  fighter: { class: "neutral", traits: { confidence: 5 }, spectra: { cautious_reckless: 10 }, start: {} },
  townsfolk: { class: "neutral", traits: {}, spectra: {}, start: {} },
};
const TRAIT_SOUL = {
  greedy: { spectra: { lawful_rebellious: 10 }, values: [["paid in full", "kept_promise", "trust", 1.5]] },
  honest: { spectra: { lawful_rebellious: -15 }, triggers: [["a lie", "caught_lying", "trust", 2]], values: [["a hard truth", "told_truth", "trust", 1.5]] },
  proud: { traits: { dominance: 20, confidence: 15 }, triggers: [["being shamed", "humiliated_her", "respect", 2]] },
  fearful: { traits: { shyness: 20, confidence: -15 }, spectra: { cautious_reckless: -20 }, triggers: [["threats", "threat", "comfort", 1.5]] },
  cunning: { traits: { curiosity: 10 }, spectra: { suspicious_trusting: -20 }, values: [["skill", "impressed_her", "respect", 1.5]] },
  kind: { spectra: { reserved_emotional: 15, pessimist_optimist: 10 }, values: [["help for their people", "cared_for_kin", "affection", 1.5]] },
  stubborn: { traits: { patience: -10, dominance: 10 }, triggers: [["being overruled", "overruled_her", "comfort", 1.5]] },
  bitter: { spectra: { pessimist_optimist: -25 }, triggers: [["being ignored", "cold_shoulder", "affection", 1.5]] },
  jovial: { spectra: { introvert_extrovert: 25, pessimist_optimist: 15 }, values: [["a meal together", "shared_meal", "comfort", 1.5]] },
  devout: { spectra: { lawful_rebellious: -20 }, values: [["a kept word", "kept_promise", "trust", 1.5]] },
  curious: { traits: { curiosity: 25 }, values: [["being asked", "asked_her_advice", "respect", 1.5]] },
  cold: { spectra: { reserved_emotional: -25, introvert_extrovert: -15 } },
};
// A person's soul, rolled from the role and the card traits. Pronouns stay "they" until people carry a gender.
export function rollSoul(seed, person) {
  const role = ROLE_SOUL[person.role] || ROLE_SOUL.traveller;
  const r = rng(seed, "soul", person.id);
  const lean = (keys, part) => Object.fromEntries(keys.map((k) => {
    let v = 50 + ((role[part] || {})[k] || 0);
    for (const t of person.traits || []) v += ((TRAIT_SOUL[t] || {})[part] || {})[k] || 0;
    return [k, clamp(v + between(r, -RULES.soul.jitter, RULES.soul.jitter), 0, 100)];
  }));
  const cues = (part) => (person.traits || []).flatMap((t) => (TRAIT_SOUL[t] || {})[part] || []).slice(0, 12).map(([cue, event, stat, x]) => ({ cue, event, stat, x }));
  const start = Object.fromEntries(DISPOSITION.map((k) => [k, clamp(role.start[k] || 0, RULES.soul.startMin, RULES.soul.startMax)]));
  if (role.class === "hostile") start.hostility = clamp(role.start.hostility || 0, 0, 100);
  return { v: 1, class: role.class, pronouns: "they", aliases: [person.name].filter(Boolean), start, traits: lean(SOUL_TRAITS, "traits"), spectra: lean(SPECTRA, "spectra"), triggers: cues("triggers"), values: cues("values"), ratedBy: "auto" };
}
// The bond a person starts with: the soul's seed, as Roleplay's `startChar` makes the first chat state.
export function bondFrom(soul) {
  const s = (soul && soul.start) || {};
  const out = Object.fromEntries(DISPOSITION.map((k) => [k, clamp(s[k] || 0, RULES.soul.startMin, RULES.soul.startMax)]));
  if (soul && soul.class === "hostile") out.hostility = clamp(s.hostility || 0, 0, 100);
  return out;
}
// A bond from a snapshot, clamped to the play scale; a missing number keeps the stored one.
function cleanBond(raw, person) {
  const s = raw && typeof raw === "object" ? raw : {};
  const prev = person.bond || bondFrom(person.soul);
  const out = Object.fromEntries(DISPOSITION.map((k) => [k, clamp(s[k] == null ? prev[k] : s[k], RULES.soul.bondMin, RULES.soul.bondMax)]));
  if (person.soul.class === "hostile") out.hostility = clamp(s.hostility == null ? prev.hostility : s.hostility, 0, 100);
  return out;
}
// When each kind of deed last counted for a person: known events only, times not after the clock.
function cleanDeeds(raw, t) {
  const out = {};
  if (raw && typeof raw === "object") for (const k of Object.keys(EVENTS)) if (raw[k] != null) out[k] = clamp(raw[k], 0, t);
  return out;
}
// A person's talk counter from a snapshot (`greet`), times not after the clock; the stored one when the page sent none.
function cleanSeen(raw, t, prev) {
  if (!raw || typeof raw !== "object") return prev && prev.n ? prev : undefined;
  const n = clamp(raw.n, 0, 1e6);
  if (!n) return undefined;
  const first = clamp(raw.first, 0, t);
  const last = clamp(raw.last, first, t);
  const out = { first, last, n };
  if (raw.prev != null && n > 1) out.prev = clamp(raw.prev, first, last);
  return out;
}
const warmth = (bond) => (num(bond && bond.trust) + num(bond && bond.respect) + num(bond && bond.affection)) / 3;
// Draft 1's single loyalty, derived for the rules that read one (CHARACTER-SHEET section 0): -10 to 10.
export const loyaltyOf = (bond) => Math.round(warmth(bond) / 10);
// Standing toward the hero in sections (from Social's levels): `tier` -5 to 5, 0 neutral, and how
// far into it, 0 to 100, as a bar that fills before the next section.
export function standingOf(bond) {
  const S = RULES.soul;
  const w = warmth(bond);
  const a = Math.min(Math.abs(w), S.tiers * S.tierStep);
  const tier = Math.min(S.tiers, Math.floor(a / S.tierStep));
  return { tier: w < 0 ? -tier : tier, progress: tier === S.tiers ? 100 : Math.floor(((a - tier * S.tierStep) / S.tierStep) * 100) };
}
const TIER_WORDS = {
  en: ["sworn enemy", "hostile", "unfriendly", "cold", "wary", "neutral", "friendly", "warm", "trusted", "devoted", "sworn friend"],
  uk: ["заклятий ворог", "ворожий", "неприязний", "холодний", "насторожений", "нейтральний", "приязний", "теплий", "довірений", "відданий", "побратим"],
};
export const tierName = (tier, lang) => TIER_WORDS[langOf(lang)][clamp(tier, -RULES.soul.tiers, RULES.soul.tiers) + RULES.soul.tiers];
// The mix of the five numbers, as the Dashboard names it (Roleplay `CONSTELLATIONS`; names from its i18n,
// `dash.const.*`): first match wins, the specific ones first.
const within = (v, n) => Math.abs(v) <= n;
const CONSTELLATIONS = [
  ["contempt", (s) => s.respect < -50],
  ["hatred", (s) => s.affection < -50 && s.trust < -20],
  ["grudging_respect", (s, cls) => cls === "hostile" && s.respect > 30],
  ["fear", (s) => s.comfort < -50 && s.respect > 0],
  ["betrayed", (s) => s.trust < -40 && s.affection > 15],
  ["love_hate", (s) => s.attraction > 35 && s.affection < -15],
  ["not_that_way", (s) => s.attraction < -30 && s.affection > 20],
  ["passion", (s) => s.attraction > 60 && s.affection > 50 && s.trust > 40 && s.comfort > 40],
  ["romance", (s) => s.attraction > 40 && s.affection > 40 && s.trust > 20],
  ["dangerous_pull", (s) => s.attraction > 50 && s.trust < 0],
  ["honor_without_trust", (s) => s.respect > 50 && s.trust < 0],
  ["infatuation", (s) => s.attraction > 35 && s.trust < 30],
  ["resentment", (s) => s.affection < -30],
  ["uneasy_respect", (s) => s.comfort < -25 && s.respect > 25],
  ["devoted", (s) => s.trust > 60 && s.affection > 60 && s.comfort > 40],
  ["admiration", (s) => s.respect > 50 && s.affection > 25 && s.trust <= 50],
  ["loyal", (s) => s.trust > 50 && s.respect > 40 && s.attraction < 20],
  ["family", (s) => s.comfort > 45 && s.affection > 40 && s.attraction < 10],
  ["friendship", (s) => s.trust > 30 && s.comfort > 30 && s.affection > 30],
  ["outsider", (s) => s.trust < -30 && s.comfort < -20],
  ["wary", (s) => s.trust < -15 && s.comfort < 0],
  ["distant", (s) => s.affection < -15 && s.trust < 10],
  ["cautious_warmth", (s) => s.affection > 20 && s.trust < 10 && s.trust > -15],
  ["ease", (s) => s.comfort > 30 && s.trust >= 0],
  ["friendly", (s) => s.trust > 15 && s.comfort > 15 && s.affection > 15],
  ["strangers", (s) => DISPOSITION.every((k) => within(s[k], 15))],
  ["unsettled", () => true],
];
const BOND_NAMES = {
  en: { contempt: "Contempt", grudging_respect: "Grudging respect", fear: "Fear", romance: "Romance", dangerous_pull: "Dangerous pull", honor_without_trust: "Honor without trust", loyal: "Loyal", friendship: "Friendship", outsider: "Outsider", strangers: "Strangers", unsettled: "Unsettled", hatred: "Hatred", betrayed: "Broken trust", love_hate: "Love and anger", not_that_way: "Not that way", passion: "Passion", infatuation: "Infatuation", resentment: "Resentment", uneasy_respect: "Uneasy respect", devoted: "Devotion", admiration: "Admiration", family: "Like family", wary: "Wary", distant: "Distant", cautious_warmth: "Cautious warmth", ease: "At ease", friendly: "Friendly" },
  uk: { contempt: "Зневага", grudging_respect: "Ворожа шана", fear: "Страх", romance: "Романтика", dangerous_pull: "Небезпечна тяга", honor_without_trust: "Шана без довіри", loyal: "Вірність", friendship: "Дружба", outsider: "Чужі", strangers: "Незнайомці", unsettled: "Невизначеність", hatred: "Ненависть", betrayed: "Зламана довіра", love_hate: "Тяга й образа", not_that_way: "Лише як людина", passion: "Пристрасть", infatuation: "Захопленість", resentment: "Образа", uneasy_respect: "Насторожена повага", devoted: "Відданість", admiration: "Шанування", family: "Як рідні", wary: "Насторога", distant: "Відстороненість", cautious_warmth: "Обережне тепло", ease: "Невимушеність", friendly: "Привітність" },
};
export function bondOf(bond, cls) {
  const s = Object.fromEntries(DISPOSITION.map((k) => [k, num(bond && bond[k])]));
  return CONSTELLATIONS.find(([, test]) => test(s, cls))[0];
}
export const bondName = (id, lang) => BOND_NAMES[langOf(lang)][id] || id;

// One deed of the hero toward a person, as a Roleplay event: the row's deltas, weighed, stage-scaled for good acts,
// multiplied by the person's strongest trigger or value for that event and stat, tilted by the spectra, halved past
// 50, then each stat's step held to +6 / -12 (+1 for trust and comfort when shyness is above 60) and rounded as
// Roleplay does (a half point still moves one). A gain never lifts a number past the cap of the deed's weight, and
// one already past it does not grow; harm is never capped. Hostility moves only for a hostile class. Once per person,
// event and `RULES.soul.deedEvery`. Returns the steps, or null when the deed did not count.
export function deed(st, personId, event, weight) {
  const person = personById(st, personId);
  const row = EVENTS[event];
  if (!person || !person.soul || !row) return null;
  const t = st.clock.t;
  person.deeds = person.deeds && typeof person.deeds === "object" ? person.deeds : {};
  if (person.deeds[event] != null && t - person.deeds[event] < RULES.soul.deedEvery) return null;
  person.deeds[event] = t;
  const soul = person.soul;
  const bond = person.bond || (person.bond = bondFrom(soul));
  const w = WEIGHTS[weight] || 1;
  const cap = RULES.soul.cap[WEIGHTS[weight] ? weight : "routine"];
  const stage = stageOf(bond);
  const steps = {};
  for (const [stat, base] of Object.entries(row[0])) {
    if (stat === "hostility" && soul.class !== "hostile") continue;
    let x = base * w;
    if (base > 0 && stat !== "hostility") x *= stageFactor(row[1], stage);
    let best = 1;
    for (const c of [...(soul.triggers || []), ...(soul.values || [])]) if (c.event === event && c.stat === stat && num(c.x) > best) best = num(c.x);
    x *= best;
    if (stat === "hostility") {
      steps.hostility = roundStep(x);
      continue;
    }
    x *= tiltOf(soul, x > 0 ? GAIN_SPECTRUM[stat] : HARM_SPECTRUM);
    if (x > 0 && bond[stat] > 50) x /= 2; // Roleplay: halved near the pole
    if ((stat === "trust" || stat === "comfort") && num(soul.traits && soul.traits.shyness) > 60 && x > 1) x = 1;
    let n = roundStep(Math.max(-12, Math.min(6, x)));
    if (n > 0) n = Math.max(0, Math.min(n, cap - bond[stat]));
    steps[stat] = n;
  }
  for (const [stat, n] of Object.entries(steps)) {
    bond[stat] = stat === "hostility" ? clamp(bond[stat] + n, 0, 100) : clamp(bond[stat] + n, RULES.soul.bondMin, RULES.soul.bondMax);
  }
  return steps;
}
const headOf = (st, placeId) => st.people.find((x) => x.role === "head" && x.place === placeId) || null;
const roleHolder = (st, role) => st.people.find((x) => x.role === role) || null;
function deedTo(st, person, event, weight) {
  return person ? deed(st, person.id, event, weight) : null;
}

// The profile fields code owns (CHARACTER-SHEET section 0), in Roleplay's `molfar_profile` v1 shape: the name, the
// occupation from the role, where they live, their groups and their ties, the card traits as words. `nameOf(id)` may
// give the worded names the page shows; by default the world's plain names. Texts and list items keep Roleplay's
// limits (1500 / 12 x 120).
const TIE_WORDS = {
  en: { rival: "rival", pact: "ally", kin: "kin", patron: "patron", client: "protégé", vassal: "liege lord", liege: "vassal", guild: "the Adventurers' Guild", household: "the household of {name}", band: "{name}", rank: "the Adventurers' Guild, rank {rank}" },
  uk: { rival: "суперник", pact: "союзник", kin: "родич", patron: "покровитель", client: "підопічний", vassal: "сюзерен", liege: "васал", guild: "Гільдія шукачів пригод", household: "двір {name}", band: "{name}", rank: "Гільдія шукачів пригод, ранг {rank}" },
};
const item = (v) => text(v, 120);
export function profileOf(st, person, lang, nameOf) {
  const W = TIE_WORDS[langOf(lang || st.lang)];
  const nm = (id) => text((nameOf && nameOf(id)) || (placeById(st, id) || personById(st, id) || {}).name || "", 120);
  const fill = (tpl, v) => tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] || "");
  const out = { v: 1, identity: { first: item(nm(person.id)), occupation: item(roleName(person.role, lang || st.lang)) } };
  const background = {};
  if (person.place) background.location = item(nm(person.place));
  if (person.place && person.role !== "traveller") background.birthplace = background.location;
  const groups = [];
  if (person.faction === "guild") groups.push(W.guild);
  if (person.faction === "band") groups.push(fill(W.band, { name: st.band.name }));
  const liege = (person.ties || []).find((t) => t.kind === "vassal");
  if (person.role === "lord" && person.place) groups.push(fill(W.household, { name: nm(person.id) }));
  if (liege) groups.push(fill(W.household, { name: nm(liege.to) }));
  if (groups.length) background.affiliations = groups.map(item).slice(0, 12);
  if (Object.keys(background).length) out.background = background;
  const rows = (person.ties || []).map((t) => ({ name: nm(t.to), relation: W[t.kind] || t.kind }));
  for (const o of st.people) for (const t of o.ties || []) if (t.to === person.id && !["rival", "pact", "kin"].includes(t.kind)) rows.push({ name: nm(o.id), relation: t.kind === "patron" ? W.client : t.kind === "vassal" ? W.liege : t.kind });
  if (rows.length) out.relationships = rows.slice(0, 12).map((r) => ({ name: item(r.name), relation: item(r.relation), notes: "" }));
  if ((person.traits || []).length) out.lists = { traits: person.traits.map((t) => item(traitName(t, lang || st.lang))) };
  return out;
}
// The hero as a Roleplay persona: the same shape, no relationship numbers (a persona's rows carry none).
export function heroProfile(st, lang) {
  const W = TIE_WORDS[langOf(lang || st.lang)];
  const p = st.party;
  const out = { v: 1, background: { affiliations: [item(W.rank.replace("{rank}", p.rank))] } };
  if (p.name) out.identity = { first: item(p.name) };
  return out;
}

const LIVING_LEVELS = ["rough", "modest", "comfortable"];
function initialLiving(t) {
  return { level: "modest", next: "modest", due: (Math.floor(t / 1440) + RULES.livingWeekDays) * 1440, warned: false };
}
function cleanLiving(raw, t) {
  if (!raw || typeof raw !== "object" || !Number.isFinite(Number(raw.due))) return initialLiving(t);
  return { level: LIVING_LEVELS.includes(raw.level) ? raw.level : "modest", next: LIVING_LEVELS.includes(raw.next) ? raw.next : "modest", due: clamp(raw.due, 0, 1e8 + RULES.livingWeekDays * 1440), warned: !!raw.warned };
}
export function setLiving(st, level) {
  if (st.dead) return { ok: false, error: "dead" };
  if (!LIVING_LEVELS.includes(level)) return { ok: false, error: "bad_level" };
  if (!st.party.living) st.party.living = initialLiving(st.clock.t);
  st.party.living.next = level;
  return { ok: true };
}
function livingCost(st, level, when) {
  // Live off the land: the bill that falls due while it lasts is waived
  if (when != null && perkFxUntil(st, "live_off_the_land") >= when && num(st.party.perkUsed && st.party.perkUsed.live_off_the_land) <= when) return 0;
  const discount = (st.stays || []).some((x) => x.discount) ? RULES.livingPrices.modest : 0;
  const here = placeAtCell(st, st.party.at[0], st.party.at[1]);
  const onRoad = !here || !["town", "village", "castle", "fortress"].includes(here.kind);
  const levelIndex = LIVING_LEVELS.indexOf(level);
  // Forager on the road and a farmhand's first season each price it a level lower
  const lower = (onRoad && partyHasPerk(st, "forager") ? 1 : 0) + (heroCalling(st) === "farmhand" && num(when == null ? st.clock.t : when) < num(st.party.calledAt) + RULES.calling.farmhandDays * 1440 ? 1 : 0);
  const priced = LIVING_LEVELS[Math.max(0, levelIndex - lower)];
  // a week in a settlement costs what its bread costs (decision 5); on the road the plain price
  const bread = onRoad ? 1 : breadMul(st, here.id, RULES.econ.livingDamp);
  return Math.max(0, Math.round(RULES.livingPrices[priced] * bread) - discount);
}
function processLiving(st, events) {
  const living = st.party.living || (st.party.living = initialLiving(st.clock.t));
  const week = RULES.livingWeekDays * 1440;
  const now = st.clock.t;
  for (;;) {
    const warnAt = living.due - RULES.livingWarnDays * 1440;
    if (!living.warned && now >= warnAt) {
      living.warned = true;
      const cost = livingCost(st, living.next, living.due);
      if (st.party.purse < cost) emit(st, events, { t: warnAt, k: "livingwarn", n: cost });
    }
    if (now < living.due) break;
    const requested = living.next, previous = living.level;
    let i = LIVING_LEVELS.indexOf(requested);
    while (i > 0 && st.party.purse < livingCost(st, LIVING_LEVELS[i], living.due)) i--;
    living.level = LIVING_LEVELS[i];
    const cost = Math.min(st.party.purse, livingCost(st, living.level, living.due));
    // If even rough is unaffordable, it applies for free rather than taking the last coins.
    const charge = st.party.purse >= livingCost(st, living.level, living.due) ? cost : 0;
    const stay = (st.stays || []).find((x) => x.discount);
    // A discount always lowers the cost (it makes rough free), so the charge is never waived while one exists: use it.
    if (stay) stay.discount = false;
    st.stays = (st.stays || []).filter((x) => x.discount || x.until > living.due);
    money(st, "out", "living", charge);
    emit(st, events, { t: living.due, k: "livingpaid", a: living.level, n: charge });
    if (LIVING_LEVELS.indexOf(living.level) < LIVING_LEVELS.indexOf(previous)) emit(st, events, { t: living.due, k: "livingdrop", a: living.level });
    living.due += week;
    living.warned = false;
  }
}
// Old saves start their ledger at the purse they already have; historical transactions are unknown.
const LEDGER_IN = ["contract", "loot", "thanks", "debt", "quest", "sale", "job", "trade", "invest", "work"]; // "job": an errand's reward; without it the sum went NaN and the ledger reset at the next load; "work": an odd job's pay
const LEDGER_OUT = ["toll", "inn", "living", "hide", "robbed", "downed", "quest", "training", "wages", "shop", "trade", "invest", "dues", "bribe", "food", "repair", "healer"]; // "bribe": Buy them off in a grid battle; "food": party rations; "repair" and "healer"
const emptyLedger = (opening) => ({ opening, in: Object.fromEntries(LEDGER_IN.map((k) => [k, 0])), out: Object.fromEntries(LEDGER_OUT.map((k) => [k, 0])) });
function cleanLedger(raw, purse) {
  if (!raw || typeof raw !== "object") return emptyLedger(purse);
  const out = emptyLedger(clamp(raw.opening, 0, 1e9));
  for (const k of LEDGER_IN) out.in[k] = clamp(raw.in && raw.in[k], 0, 1e9);
  for (const k of LEDGER_OUT) out.out[k] = clamp(raw.out && raw.out[k], 0, 1e9);
  const balance = out.opening + Object.values(out.in).reduce((a, n) => a + n, 0) - Object.values(out.out).reduce((a, n) => a + n, 0);
  return balance === purse ? out : emptyLedger(purse);
}
function money(st, direction, category, amount) {
  if (!st.ledger) st.ledger = emptyLedger(st.party.purse);
  const n = Math.max(0, Math.round(num(amount)));
  st.ledger[direction][category] += n;
  st.party.purse += direction === "in" ? n : -n;
}
// Old worlds are played immediately after GET, before any snapshot is posted back.
function migrateProgress(st) {
  if (!st || !st.party) return st;
  ensureLooks(st);
  const p = st.party;
  st.ledger = cleanLedger(st.ledger, p.purse);
  if (!Array.isArray(st.debts)) st.debts = [];
  if (!Array.isArray(st.stays)) st.stays = [];
  p.living = cleanLiving(p.living, st.clock.t);
  // the world actives' record: an old save has none, which reads as never used
  if (p.perkUsed !== undefined) p.perkUsed = cleanPerkUsed(p.perkUsed, st.clock.t);
  if (p.perkFx !== undefined) p.perkFx = cleanPerkFx(p.perkFx, p.perkUsed || {}, st.clock.t);
  if (st.guild) {
    const day = Math.floor(st.clock.t / 1440);
    st.guild.nextPostDay = st.guild.nextPostDay == null ? day : Math.round(clamp(st.guild.nextPostDay, day, day + RULES.postGapMax));
    if (!QUIET_REASONS.includes(st.guild.quietReason)) st.guild.quietReason = null;
  }
  for (const c of st.guild?.board || []) if (!c.pay) c.pay = { kind: "coins", coins: c.reward };
  const legacy = p.xp == null;
  p.xp = legacy ? clamp(p.pts, 0, 1e6) * RULES.xpLegacyPerContract : clamp(p.xp, 0, 1e9);
  updateProgress(st);
  // a world from before this was added: what is seen now is already paid, and no rumour is pending
  if (!Number.isFinite(p.seenPaid) && Array.isArray(st.seen)) p.seenPaid = seenCount(st);
  if (!Array.isArray(p.leads)) p.leads = [];
  if (!Number.isFinite(st.questAt)) st.questAt = null; // a world from before road quests: none offered yet
  ensureDm(st); // a world from before the DM: no fronts yet; the first world day opens them
  ensureStanding(st); // a world from before standing: everyone is neutral
  ensureLooks(st); // faces of the sets now gone are dropped: the next talk binds one of the pool
  ensureSexes(st); // a world from before this was added: everyone gets a saved sex (before the names, so a new name fits it)
  ensureNames(st); // a numbered or twin name from before `freeName` is replaced
  ensureCompanies(st); // a save from before this was added gets its companies and households
  ensureTroubles(st); // a townsman of the two old troubles (a lender, a goat) gets a premise of the catalogue
  // a world from before peoples: every town and village is human; an unknown people is human; only settlements have one
  for (const pl of st.places || []) {
    if (SETTLED.includes(pl.kind)) pl.race = raceOf(pl.race);
    else delete pl.race;
  }
  p.hp = clamp(p.hp, 0, p.hpMax);
  // a world from before the sheet: the start sheet, the points its levels have earned (CHARACTER-SHEET section 7)
  if (!p.sheet || p.sheet.v !== 1) p.sheet = heroSheet(p.rank, p.level);
  // a world from before the inventory: the start kit of the calling
  if (!p.kit || p.kit.v !== 1) p.kit = startKit(p.sheet.calling);
  // a world from before this was added: the two who walked along become people; a fight already fought opens the parting
  if (!Array.isArray(p.mates) && st.guild && st.people) {
    startPair(st);
    if ((st.log || []).some((e) => e.k === "fight")) offerParting(st);
    refreshFighters(st);
  }
  refreshSkills(st, []);
  // people from before the soul: one rolled from their role and traits, a stranger's attitude
  for (const person of st.people || []) {
    if (!person.soul || person.soul.v !== 1) person.soul = rollSoul(st.seed, person);
    if (!person.bond || typeof person.bond !== "object") person.bond = bondFrom(person.soul);
  }
  delete p.skills;
  delete p.fight;
  if (legacy) for (const person of st.people || []) person.xpMet = !!person.met;
  return st;
}
// `src` names where the XP came from; `st.xpBy`, when a script or a test sets it, counts XP by source (it is not saved).
export function awardXp(st, events, amount, src = "other") {
  const p = st.party;
  const previous = progressOf(p.xp);
  const nextXp = clamp(p.xp + Math.max(0, num(amount)), 0, 1e9);
  if (st.xpBy && typeof st.xpBy === "object") st.xpBy[src] = (st.xpBy[src] || 0) + (nextXp - p.xp);
  let delta = nextXp - p.xp, remaining = previous.remaining;
  let rank = RULES.ranks.indexOf(previous.rank), level = previous.level;
  while (rank < RULES.ranks.length - 1 || level < RULES.levelsPerRank) {
    const need = xpToNext(RULES.ranks[rank], level) - remaining;
    if (delta < need) break;
    delta -= need;
    remaining = 0;
    if (level === RULES.levelsPerRank) {
      rank++;
      level = 1;
      emit(st, events, { k: "rank", a: RULES.ranks[rank] });
    } else level++;
    emit(st, events, { k: "level", a: String(level) });
  }
  const gained = nextXp - p.xp;
  p.xp = nextXp;
  updateProgress(st);
  refreshSkills(st, events);
  const points = pointsAt(p.rank, p.level) - pointsAt(previous.rank, previous.level);
  if (points > 0 && p.sheet) p.sheet.free = clamp(p.sheet.free + points, 0, 100);
  matesXp(st, events, gained);
}
// The screen marks a person met; the next rules step accounts for that fact exactly once.
function accountMeetings(st, events) {
  for (const person of st.people) if (person.met && !person.xpMet) {
    person.xpMet = true;
    deed(st, person.id, "introduced_self");
    awardXp(st, events, RULES.xpMet, "met");
  }
}
// The XP of the sources, beside contracts and fights.
const RARE_PLACES = ["ruins", "dungeon", "fortress", "camp"];
export const foundXp = (place) => (place && RARE_PLACES.includes(place.kind) ? RULES.xpFoundRare : RULES.xpFound);
export const contractXp = (c) => Math.round(((RULES.xpContract[c.kind] || 0) * (Math.max(0, RULES.ranks.indexOf(c.rank || "F")) + 1) + num(c.reward)) * (RULES.xpContractShare[Math.max(0, RULES.ranks.indexOf(c.rank || "F"))] ?? 1));
// a finished quest by its size; nothing calls it until a quest run is settled under land's rules
export const questXp = (size) => RULES.xpQuest[size] || 0;
// Endings (their `finish` word) where the party tried and lost: the goat not found, the tools carried off.
export const QUEST_FAILED = ["failed", "lost"];
// The endings of a quest assembled from blocks (the quest plugin's GEN_ENDINGS, plugins/quest/plugin.js).
export const GEN_FINISHES = ["win", "part", "fail", "refused", "dark"];
// What a quest sees of the party, frozen when the invitation is made (review section 6): the purse and what is kept
// back, health, the reward reference M (a routine contract's pay at this rank, or the spendable coins, at most twice
// that) and the XP of a usual contract at this rank. The quest plugin takes it as its `entry`. For an assembled quest
// it also names the first companion and their health (hundredths), the townsman it is for (`giver`), the
// place whose gratitude it moves (the townsman's home, else the nearest town or village), the bag's count and the
// skill ranks; hand-written quests read none of these.
export function questEntry(st, id, forId, own) {
  const p = st.party;
  const ri = Math.max(0, RULES.ranks.indexOf(p.rank || "F"));
  const bench = RULES.questBench * (ri + 1);
  const spendable = Math.max(0, p.purse - RULES.questReserve);
  const mate = (p.mates || [])[0];
  // a job from a talk names its giver (anyone) and its village (`own`); a townsman's help names theirs
  const given = own && own.giver && personById(st, own.giver) ? own.giver : null;
  const giver = forId && folkById(st, forId) ? forId : given;
  const ownHome = own && own.place && placeById(st, own.place) ? own.place : null;
  const home = ownHome || (forId && folkById(st, forId) ? folkById(st, forId).folk.home : nearest(st.places.filter((x) => SETTLED.includes(x.kind)), p.at)?.id);
  const skills = {};
  for (const [k, x] of Object.entries((p.sheet && p.sheet.skills) || {})) if (SKILLS.includes(k) && num(x && x.rank) > 0) skills[k] = clamp(x.rank, 0, 5);
  const S = RULES.questMateScale;
  return {
    seed: st.seed, id, lang: langOf(st.lang), purse: p.purse, reserve: RULES.questReserve, hp: Math.max(1, p.hp), hpMax: p.hpMax,
    M: clamp(spendable, bench, bench * 2), xpRef: Math.round(RULES.xpContract.scout * (ri + 1) * (RULES.xpContractShare[ri] ?? 1)), caps: [],
    ...(mate ? { mate: { who: mate.who, hp: Math.max(1, Math.round(clampHp(mate.hp) * S)), hpMax: S } } : {}),
    ...(giver ? { giver } : {}),
    place: home || "",
    bag: p.kit && Array.isArray(p.kit.bag) ? p.kit.bag.length : 0,
    skills,
  };
}
// One deed per step of trust a quest moved: distinct deeds, so the once-a-day rule of `deed` lets each count.
const QUEST_TRUST = {
  mate: { up: ["deferred_to_her", "shared_victory", "thanked_her"], down: ["overruled_her", "cold_shoulder", "ignored_her_need"] },
  giver: { up: ["thanked_her", "impressed_her", "told_truth"], down: ["cold_shoulder", "ignored_her_need", "overruled_her"] },
};
function questTrust(st, personId, n, kind) {
  const list = n > 0 ? QUEST_TRUST[kind].up : QUEST_TRUST[kind].down;
  let moved = 0;
  for (let i = 0; i < Math.min(Math.abs(n), list.length); i++) if (deed(st, personId, list[i])) moved += Math.sign(n);
  return moved;
}
// The new currencies of an assembled quest, each held to its size's limit: a companion's wound, a
// companion's and the giver's trust, a place's gratitude, an item gained (rolled as a contract's item pay) or lost
// (one from the bag, never what is worn or belted), and a mark for each skill rolled (once per quest).
function settleQuestMoves(st, events, ps, e, d) {
  const p = st.party;
  const mv = RULES.questMoves[ps.size] || RULES.questMoves.trifle;
  const steps = (v, cap) => clamp(Math.round(num(v)), -cap, cap);
  const out = { mateHp: 0, bond: 0, giver: 0, standing: 0, items: { in: 0, out: 0 }, marks: [] };
  const mate = e.mate ? (p.mates || []).find((m) => m.who === e.mate.who) : null;
  if (mate) {
    const S = RULES.questMateScale;
    const before = mate.hp;
    mate.hp = clampHp(mate.hp + steps(d.mateHp, Math.round(mv.mateHp * S)) / S);
    out.mate = mate.id;
    out.mateHp = Math.round((mate.hp - before) * S);
    out.bond = questTrust(st, mate.id, steps(d.bond, mv.bond), "mate");
  }
  const giver = ps.for || e.giver;
  if (giver && personById(st, giver)) {
    out.giver = questTrust(st, giver, steps(d.giver, mv.giver), "giver");
    out.asker = giver;
  }
  if (e.place && placeById(st, e.place)) {
    out.place = e.place;
    out.standing = steps(d.standing, mv.standing);
    if (out.standing) shiftPlace(st, e.place, out.standing);
  }
  const items = d.items && typeof d.items === "object" ? d.items : {};
  if (num(items.in) >= 1 && mv.itemIn > 0) {
    grantItem(st, events, rollItem(st, { id: ps.id, rank: p.rank }));
    out.items.in = 1;
  }
  const bag = p.kit && Array.isArray(p.kit.bag) ? p.kit.bag : [];
  if (num(items.out) >= 1 && bag.length) {
    const [lost] = bag.splice(Math.floor(rng(st.seed, "quest-loss", ps.id)() * bag.length), 1);
    emit(st, events, about("itemlost", lost));
    out.items.out = 1;
  }
  const marks = Array.isArray(d.marks) ? [...new Set(d.marks.filter((k) => SKILLS.includes(k)))].slice(0, mv.marks) : [];
  for (const k of marks) if (markSkill(st, events, k, ps.t)) out.marks.push(k);
  return out;
}
// The end of an accepted quest: the quest plugin's run summary (`run.done`), applied under land's own bounds whatever
// the page sends: coins from minus the purse to M, health never below 1, the quest's XP at most a usual contract's, time
// at most RULES.questMinutesMax. A finished quest earns `questXp(size)` too, unless it was walked away from (`optOut`); a plain failure (`opts.finish` in QUEST_FAILED) earns a third of it.
// A clue becomes a rumour of a hidden ruin or dungeon, as a contract's rumour pay does. An assembled quest's other
// currencies go through `settleQuestMoves` (a hand-written quest sends none, so nothing moves). Clears the pause.
export function settleQuest(st, grid, done, opts) {
  const ps = st.pause;
  if (!ps || ps.kind !== "quest" || !ps.size) return { ok: false, error: "no quest" };
  const d = done && typeof done === "object" ? done : {};
  const p = st.party;
  const e = ps.entry || questEntry(st, ps.id);
  const events = [];
  const coins = clamp(Math.round(num(d.coins)), -p.purse, e.M);
  if (coins > 0) money(st, "in", "quest", coins);
  else if (coins < 0) money(st, "out", "quest", -coins);
  const dHp = clamp(Math.round(num(d.hp)), 1 - p.hp, p.hpMax - p.hp);
  p.hp += dHp;
  const walked = !!(opts && opts.optOut);
  // an assembled quest's "fail" is a plain failure too (it paid the full XP before)
  const failed = !walked && !!(opts && (QUEST_FAILED.includes(opts.finish) || (ps.frame === "gen" && opts.finish === "fail")));
  const xp = clamp(Math.round(num(d.xp)), 0, e.xpRef) + (walked ? 0 : Math.round(questXp(ps.size) * (failed ? RULES.questFailShare : 1)));
  const minutes = clamp(Math.round(num(d.minutes)), 0, RULES.questMinutesMax);
  const days = Math.floor((st.clock.t + minutes) / 1440) - Math.floor(st.clock.t / 1440);
  st.clock.t += minutes;
  for (let i = 0; i < days; i++) dayStart(st, grid, events);
  let clue = null;
  if (Array.isArray(d.records) && d.records.includes("clue")) {
    const hidden = st.places.filter((x) => !x.found && ["ruins", "dungeon"].includes(x.kind));
    if (hidden.length) {
      const place = hidden[Math.floor(rng(st.seed, "quest-clue", ps.id)() * hidden.length)];
      foundByWord(st, events, place, "rumour");
      clue = place.id;
    }
  }
  const moves = settleQuestMoves(st, events, ps, e, d);
  // an assembled quest's ending, and the person who asked when there is one: the memory plugin files it as a
  // deed of that person, so they keep how the party answered them (the ending's card line)
  const end = ps.frame === "gen" && opts && GEN_FINISHES.includes(opts.finish) ? opts.finish : null;
  const asker = end && (ps.for || e.giver) && personById(st, ps.for || e.giver) ? ps.for || e.giver : null;
  emit(st, events, { k: "questdone", a: ps.size, n: coins, ...(end ? { b: end } : {}), ...(asker ? { c: asker } : {}) });
  // a quest from the board: played to an end it settles the contract; a plain failure or a dark ending voids it (the
  // guild takes it back and counts it as unkept); walked away from, it waits for the party to come back
  const posted = ps.board ? st.guild.board.find((x) => x.id === ps.board && x.kind === "quest" && x.taken && !x.done) : null;
  if (posted && !walked) {
    // a dark ending took the gain at the asker's cost: the guild does not pay for that, as for a failure
    if (failed || end === "dark") {
      st.guild.board = st.guild.board.filter((x) => x.id !== posted.id);
      st.party.active = st.party.active.filter((x) => x !== posted.id);
      emit(st, events, { k: "expired", a: posted.id });
    } else finishContract(st, events, posted);
  }
  const helped = ps.for ? settleHelp(st, events, ps.for, Array.isArray(d.records) && d.records.includes("helped"), walked) : false;
  const paid = ps.job ? settleJob(st, events, ps.job, failed, walked, opts && opts.finish) : 0;
  if (xp) awardXp(st, events, xp, "quest");
  st.pause = null;
  return { ok: true, result: { kind: "quest", coins, dHp, xp, minutes, clue, walked, failed, ...moves, ...(ps.for ? { for: ps.for, helped } : {}), ...(ps.job ? { job: ps.job, giver: ps.giver, jobPaid: paid, ...(st.job && st.job.stage === "back" ? { jobBack: true } : {}) } : {}) }, events };
}
export const seenCount = (st) => st.seen.reduce((n, row) => n + row.split("1").length - 1, 0);
// a place found from what someone said: found now, and worth `xpLead` more once the party gets there
function foundByWord(st, events, place, src) {
  place.found = true;
  emit(st, events, { k: "found", a: place.id });
  awardXp(st, events, foundXp(place), src);
  const p = st.party;
  if (!(p.visited || []).includes(place.id) && !(p.leads || (p.leads = [])).includes(place.id)) p.leads.push(place.id);
}
// every `xpSeen.cells` cells newly seen pay once; `seenPaid` is the count already paid for
function paySeen(st, events) {
  const p = st.party, n = seenCount(st), step = RULES.xpSeen.cells;
  if (!Number.isFinite(p.seenPaid)) p.seenPaid = n;
  const gained = Math.floor(n / step) - Math.floor(p.seenPaid / step);
  if (gained > 0) awardXp(st, events, gained * RULES.xpSeen.xp, "seen");
  p.seenPaid = Math.max(p.seenPaid, n);
}
// ---------- fog, discovery, the log ----------
export function reveal(st, grid, x, y) {
  const R = sightOf(st);
  for (let dy = -R; dy <= R; dy++) {
    const yy = y + dy;
    if (yy < 0 || yy >= grid.h) continue;
    const half = Math.floor(Math.sqrt(R * R + R - dy * dy + 1));
    const a = Math.max(0, x - half);
    const b = Math.min(grid.w - 1, x + half);
    if (b < a) continue;
    st.seen[yy] = st.seen[yy].slice(0, a) + "1".repeat(b - a + 1) + st.seen[yy].slice(b + 1);
  }
}
export const isSeen = (st, x, y) => st.seen[y] != null && st.seen[y][x] === "1";
// Routine moves the player sees on the spot (gear changed, a potion drunk, a trap or a box inside a dungeon, whose own
// log shows it). They still reach the screens as events but stay out of the Journal, so 100 lines are not spent on them.
// "overmarch" is one every 20% of strength spent past zero: the screen says it, the Journal does not.
export const QUIET_KINDS = ["equip", "unequip", "belted", "discard", "used", "mateused", "trapped", "dungloot", "overmarch"];
function emit(st, events, ev) {
  const e = { t: st.clock.t, ...ev };
  events.push(e);
  if (!QUIET_KINDS.includes(e.k)) st.log.push(e);
  if (st.log.length > RULES.logMax) st.log.splice(0, st.log.length - RULES.logMax);
  standingFromEvent(st, e);
  if (TITLE_EVENTS.has(e.k)) heroFeat(st, events, ["ev", e.k]); // the journal's deeds titles are read from
  if (e.k !== "fame" && e.k !== "nick") updateFame(st, events); // a deed may spread the hero's name (pass P31)
}
function discover(st, grid, events) {
  for (const p of st.places) {
    if (p.found) continue;
    if (cheb(st.party.at, [p.x, p.y]) <= RULES.radius[p.kind]) {
      p.found = true;
      emit(st, events, { k: "found", a: p.id });
      awardXp(st, events, foundXp(p), "found");
      if (RARE_PLACES.includes(p.kind)) markSkill(st, events, "scouting");
    }
  }
  // a lair is seen from a little way off
  for (const l of st.lairs || []) {
    if (!l.found && cheb(st.party.at, [l.x, l.y]) <= RULES.lairs.sight) {
      l.found = true;
      emit(st, events, { k: "lairfound", a: l.id });
      markSkill(st, events, "scouting");
    }
  }
}
export const placeById = (st, id) => st.places.find((p) => p.id === id) || null;
// The world's people, then the fighters who can walk with the hero (kept apart: they are not part of the province).
export const personById = (st, id) => st.people.find((p) => p.id === id) || (st.fighters || []).find((p) => p.id === id) || (st.folk || []).find((p) => p.id === id) || null;
export const placeAtCell = (st, x, y) => st.places.find((p) => p.x === x && p.y === y) || null;
export const bandVisible = (st, grid) => inSight(st, grid, st.band.at);
// Where a tracker last saw the band, while it is out of sight.
export const bandLastSeen = (st, grid) => (partyHasPerk(st, "tracker") && !bandVisible(st, grid) && st.band.seen) || null;
// ---------- line of sight ----------
// Who walks the land (peaceful folk, prowlers, raiding parties, the band) is on the party's map only while the party can
// see them: within its sight (`sightOf`, the same round the fog is lifted by) and with nothing high or thick between.
// A mountain or a peak between hides what is behind it; so do `RULES.losForest` forest cells or more. From hills or a
// mountain the party looks over the trees; from a peak nothing hides. Without a grid only the distance counts.
const HIGH = "hm^";
function lineClear(grid, from, to) {
  const seat = terrainAt(grid, from[0], from[1]);
  if (seat === "^") return true;
  const overTrees = HIGH.includes(seat);
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  let trees = 0;
  for (let i = 1; i < n; i++) {
    const x = Math.round(from[0] + (dx * i) / n), y = Math.round(from[1] + (dy * i) / n);
    const c = terrainAt(grid, x, y);
    if (c === "m" || c === "^") return false;
    if (c === "f" && !overTrees && ++trees >= RULES.losForest) return false;
  }
  return true;
}
/** Whether the party sees the cell `at` (a fractional place is rounded): within its sight, and the line clear. */
export function inSight(st, grid, at) {
  const p = st.party.at, x = Math.round(at[0]), y = Math.round(at[1]);
  const dx = x - p[0], dy = y - p[1], R = sightOf(st);
  if (dx * dx + dy * dy > R * R + R + 1) return false; // the round `reveal` lifts the fog in
  return !grid || lineClear(grid, p, [x, y]);
}

// danger of a cell, 0..3: hard ground and distance from any settlement raise it, roads lower it
export function dangerAt(st, grid, x, y) {
  const ch = terrainAt(grid, x, y);
  let d = ch === "." ? 0 : ch === "s" || ch === "m" ? 2 : 1;
  let near = 99;
  for (const p of st.places) if (p.kind === "town" || p.kind === "village" || p.kind === "castle" || p.kind === "fortress") near = Math.min(near, cheb([x, y], [p.x, p.y]));
  if (near > 8) d += 1;
  if (near <= 2) d = 0;
  if (isRoad(grid, x, y)) d -= 1;
  return clamp(d, 0, 3);
}

// How far a cell is from the nearest road: 0 beside it, 1 off it, 2 deep country.
export function wildness(grid, x, y) {
  const G = RULES.group;
  for (let d = 0; d <= G.deep; d++)
    for (let dy = -d; dy <= d; dy++)
      for (let dx = -d; dx <= d; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === d && inGrid(grid, x + dx, y + dy) && isRoad(grid, x + dx, y + dy)) return d <= G.off ? 0 : 1;
  return 2;
}
// The foes of a road or camp fight, as the pause keeps them. A small group has `count`; a full gang has `size`; a full
// pack has neither, so the battle builds it with its big one.
export function roadFoe(st, grid, t, from, strength) {
  const G = RULES.group;
  const [x, y] = st.party.at;
  const w = wildness(grid, x, y);
  const r = rng(st.seed, `${from}-group`, t);
  const big = r() < G.big[w];
  const kind = rng(st.seed, `${from}-foe`, t)() < RULES.smallHumanShare ? "robbers" : "beasts";
  const str = big ? Math.max(G.strength, strength) : strength;
  const pause = { kind, t, strength: str, terrain: terrainAt(grid, x, y), ...(kind === "beasts" ? { family: foeFamily(st.seed, t, str) } : {}) };
  if (!big) {
    let roll = r() * (G.counts[w][0] + G.counts[w][1] + G.counts[w][2]);
    pause.count = 1 + G.counts[w].findIndex((n) => (roll -= n) < 0);
  } else if (kind === "robbers") pause.size = between(r, G.gang[0], G.gang[1]);
  return pause;
}

// ---------- the guild board ----------
const CONTRACT_WORDS = {
  en: {
    carry: (t) => `Carry a sealed letter to ${t}.`,
    scout: (t) => `Find and visit ${t}.`,
    clear: (t) => `Raiders trouble ${t}: drive them off.`,
    remove: (t, c) => `${c.foe && c.foe.kind === "robbers" ? "A gang of robbers hides" : `${LAIR_FOES.en[c.foe && c.foe.family] || "Beasts"} have a lair`} near ${t}, at the spot marked on the map. Drive them out.`,
    quest: (t) => `A matter awaits in ${t}: someone there asks the guild for a hand. Go and hear them out.`,
    survey: (t) => `Map ${t}: walk through two thirds of its rooms. The boss may be left alone.`,
    delve: (t) => `Clear ${t}: bring down whatever rules it. The guild adds its pay to what the place gives.`,
    hunt: (t, c) => `${LAIR_FOES.en[c.foe && c.foe.family] || "Beasts"} trouble the land near ${t}. Hunt ${c.need} of them inside the circle on the map (${c.got || 0} so far).`,
    haul: (t, c) => `${t} is short of ${econGoodName(c.good, "en")}: bring ${c.need} lots of it and sell them there. The guild pays on top of the market.`,
    tax: (t) => `The lord of ${t} wants the dues it owes collected. Go there; the coins go to the lord.`,
  },
  uk: {
    carry: (t) => `Віднести запечатаного листа: ${t}.`,
    scout: (t) => `Знайти й оглянути: ${t}.`,
    clear: (t) => `Розбійники турбують: ${t}. Прожени їх.`,
    remove: (t, c) => `Поблизу: ${t}. На місці, позначеному на мапі, лігво: ${c.foe && c.foe.kind === "robbers" ? "зграя розбійників" : LAIR_FOES.uk[c.foe && c.foe.family] || "звірі"}. Виженіть їх.`,
    quest: (t) => `Справа чекає: ${t}. Хтось там просить гільдію про допомогу. Піди й вислухай.`,
    survey: (t) => `Скласти мапу: ${t}. Пройти дві третини кімнат; з господарем не обов'язково битись.`,
    delve: (t) => `Зачистити: ${t}. Здолати того, хто там править. До нагороди самого місця гільдія додає свою.`,
    hunt: (t, c) => `Поблизу: ${t}. У колі на мапі треба вполювати: ${LAIR_FOES.uk[c.foe && c.foe.family] || "звірі"}, ${c.need}. Здобуто: ${c.got || 0}.`,
    haul: (t, c) => `Бракує товару (${econGoodName(c.good, "uk")}): ${t}. Привези партій: ${c.need}, і продай їх там. Гільдія доплатить понад ринок.`,
    tax: (t) => `Пан хоче зібрати данину, яку винне поселення: ${t}. Піди туди; монети підуть панові.`,
  },
};
// The foes of a lair, in the subject's case, for the words of a contract.
const LAIR_FOES = {
  en: { wolves: "Wolves", boars: "Boars", vermin: "Vermin", dead: "The dead", monsters: "Monsters", goblins: "Goblins", spiders: "Giant spiders", orcs: "Orcs", golems: "Golems", folk: "Spirits of the wild", mythic: "Beasts of legend" },
  uk: { wolves: "Вовки", boars: "Кабани", vermin: "Гаддя", dead: "Мерці", monsters: "Чудовиська", goblins: "Гобліни", spiders: "Велетенські павуки", orcs: "Орки", golems: "Ґолеми", folk: "Нечисть", mythic: "Звірі з легенд" },
};
const WIND = { en: ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"], uk: ["північ", "північний схід", "схід", "південний схід", "південь", "південний захід", "захід", "північний захід"] };
// The wind a point lies in from another, by the map's own axes (y grows south).
function windOf(from, to, lang) {
  const a = Math.atan2(to[0] - from[0], -(to[1] - from[1])); // 0 north, clockwise
  return WIND[langOf(lang)][Math.round(((a + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) % 8];
}
// A scout's hint in words: the circle to search (low ranks), or nothing more to say where the guild has marked the place.
function scoutHintText(st, c, lang) {
  const town = placeById(st, st.guild.place);
  const h = c.hint;
  if (!h || !town) return "";
  const l = langOf(lang);
  if (h.k === "area") return l === "uk" ? ` Кажуть, воно лежить на ${windOf([town.x, town.y], [h.x, h.y], l)} від гільдії, десь усередині кола на мапі.` : ` It is said to lie to the ${windOf([town.x, town.y], [h.x, h.y], l)} of the guild, somewhere inside the circle on the map.`;
  return l === "uk" ? " Розвідники гільдії вже позначили це місце на вашій мапі." : " The guild's scouts have marked the place on your map.";
}
export function contractText(st, c, lang) {
  const p = placeById(st, c.target);
  const w = CONTRACT_WORDS[langOf(lang)][c.kind];
  return w ? w(p ? p.name : "?", c) + (c.kind === "scout" ? scoutHintText(st, c, lang) : "") : c.kind;
}
// Each kind owns its eligibility and shares; the pay roll is separate from the board's random stream.
const PAY_KINDS = [
  { kind: "coins", en: "coins", uk: "монетами", weight: () => RULES.payShares.coins, eligible: () => true, grant: () => true },
  { kind: "item", en: "coins and an item", uk: "монети та річ", weight: () => RULES.payShares.item, eligible: () => true,
    grant: (st, events, c) => {
      grantItem(st, events, rollItem(st, c));
      return true;
    } },
  { kind: "stay", en: "coins and lodging", uk: "монети та проживання", weight: () => RULES.payShares.stay,
    eligible: (st, c) => ["carry", "clear", "remove", "hunt"].includes(c.kind) && placeById(st, c.target)?.kind === "village" && c.reward <= RULES.payKindCap,
    grant: (st, events, c) => {
      if (st.stays.length >= RULES.staysMax) return false;
      st.stays.push({ id: c.id, place: c.target, until: st.clock.t + RULES.stayDays * 1440, discount: true });
      return true;
    } },
  { kind: "rumour", en: "coins and a rumour", uk: "монети та чутка", weight: () => RULES.payShares.rumour,
    eligible: (st, c) => c.reward <= RULES.payKindCap && st.places.some((p) => !p.found && ["ruins", "dungeon"].includes(p.kind)),
    grant: (st, events, c) => {
      const hidden = st.places.filter((p) => !p.found && ["ruins", "dungeon"].includes(p.kind));
      if (!hidden.length) return false;
      const p = hidden[Math.floor(rng(st.seed, "pay-rumour", c.id)() * hidden.length)];
      foundByWord(st, events, p, "rumour");
      return true;
    } },
  { kind: "debt", en: "coins and an IOU", uk: "монети та боргова розписка", weight: () => RULES.payShares.debt, eligible: () => true,
    grant: (st, events, c) => addDebt(st, c, Math.round((c.reward - Math.ceil(c.reward * RULES.payCoinFraction)) * RULES.debtFactor), RULES.debtDays, RULES.debtChance) },
];
function contractPay(st, c) {
  const r = rng(st.seed, "pay", c.id)() * PAY_KINDS.reduce((n, k) => n + k.weight(), 0);
  let sum = 0, picked = PAY_KINDS[0];
  for (const k of PAY_KINDS) { sum += k.weight(); if (r < sum) { picked = k; break; } }
  const kind = picked.eligible(st, c) ? picked.kind : "coins";
  return { kind, coins: contractCoins(kind, c.reward) };
}
/** The coins a guild contract of this value pays: all of it, or the cash share of a pay with a benefit, raised a little. */
export const contractCoins = (kind, reward) => kind === "coins" ? Math.round(num(reward) * RULES.payCoinRaise) : Math.ceil(num(reward) * RULES.payCoinFraction * RULES.payCoinRaise);
export function contractPayText(c, lang) {
  const pay = c.pay || { kind: "coins", coins: contractCoins("coins", c.reward) };
  const spec = PAY_KINDS.find((k) => k.kind === pay.kind) || PAY_KINDS[0];
  return `${pay.coins}: ${spec[langOf(lang)]}`;
}
const QUIET_REASONS = ["caravans", "guildmaster", "roads", "company"];
const BOARD_WORDS = {
  en: { caravans: "The caravans have stopped.", guildmaster: "The guildmaster is away.", roads: "The roads are quiet.", company: "Another company took the work.", none: "No new contracts today.", village: "People in the villages may have work." },
  uk: { caravans: "Каравани зупинилися.", guildmaster: "Голова гільдії у від'їзді.", roads: "На шляхах спокійно.", company: "Інший загін забрав роботу.", none: "Сьогодні нових контрактів немає.", village: "Люди в селах можуть мати роботу." },
};
export function emptyBoardText(st, lang) {
  const words = BOARD_WORDS[langOf(lang)];
  return `${words[st.guild.quietReason] || words.none} ${words.village}`;
}
// The ranks the board posts for: the party's own and the one below. Dungeons stop at B (`DUNGEON_RANKS`), so a party of A
// or S is offered the two highest dungeon ranks, B and C.
const boardReach = (c, rankIndex) => (["survey", "delve"].includes(c.kind) ? Math.min(rankIndex, DUNGEON_RANKS.length - 1) : rankIndex);
const boardFits = (c, rankIndex) => {
  const ri = RULES.ranks.indexOf(c.rank || "F"), top = boardReach(c, rankIndex);
  return ri >= Math.max(0, top - 1) && ri <= top;
};
export function refillBoard(st, grid) {
  ensureLairs(st, grid);
  const t = st.clock.t;
  const g = st.guild;
  const currentRank = Math.max(0, RULES.ranks.indexOf(st.party.rank));
  g.board = g.board.filter((c) => c.done || c.taken || (c.due > t && boardFits(c, currentRank)));
  // a dungeon cleared by any means leaves the map: the contracts that aimed at it drop off without a mark
  g.board = g.board.filter((c) => c.done || !["survey", "delve"].includes(c.kind) || !placeById(st, c.target)?.cleared);
  st.party.active = st.party.active.filter((id) => g.board.some((c) => c.id === id));
  const town = placeById(st, g.place);
  const trouble = st.places.filter((p) => p.trouble > t && p.kind === "village");
  const day = Math.floor(t / 1440);
  const week = Math.floor(day / RULES.postWeekDays);
  const quiet = rng(st.seed, "guild-quiet", week);
  g.quietReason = quiet() < RULES.quietWeekChance ? pick(quiet, QUIET_REASONS) : null;
  const post = day >= g.nextPostDay;
  let allowance = 0;
  if (post) {
    const postRng = rng(st.seed, "guild-post", day);
    g.nextPostDay = day + between(postRng, RULES.postGapMin, RULES.postGapMax);
    if (!g.quietReason && postRng() >= RULES.postEmptyChance) allowance = between(postRng, RULES.postMin, RULES.postMax);
  }
  const r = rng(st.seed, "board", day);
  const have = (kind, target) => g.board.some((c) => c.kind === kind && c.target === target);
  const open = (kind) => g.board.some((c) => c.kind === kind && !c.done);
  const tries = [];
  for (const v of trouble) if (!have("clear", v.id)) tries.push({ kind: "clear", target: v.id, reward: between(r, 20, 30), days: 5 });
  if (st.econ) tries.push(...econErrands(st, town, r)); // errands from the province's flows
  const found = st.places.filter((p) => p.found);
  const rankIndex = Math.max(0, RULES.ranks.indexOf(st.party.rank));
  const distance = 5 + rankIndex * RULES.rankDistance;
  const candidates = found.filter((p) => p.kind === "village" && cheb([p.x, p.y], [town.x, town.y]) >= 5);
  const distant = candidates.filter((p) => cheb([p.x, p.y], [town.x, town.y]) >= distance);
  const villages = distant.length ? distant : candidates;
  const hid = st.places.filter((p) => (p.kind === "ruins" || p.kind === "dungeon") && !(st.party.visited || []).includes(p.id));
  const settled = found.filter((p) => SETTLED.includes(p.kind));
  const asks = settled.filter((p) => p.id !== g.place && cheb([p.x, p.y], [town.x, town.y]) >= 3);
  const W = RULES.board.weights, R = RULES.board.reward;
  // dungeons the party has found and not cleared, of a rank the board posts for (the contract takes the dungeon's rank)
  const delves = found
    .filter((p) => p.kind === "dungeon" && !p.cleared)
    .map((p) => ({ p, ri: DUNGEON_RANKS.indexOf(dungeonRank(st, grid, p)) }))
    .filter((d) => boardFits({ kind: "delve", rank: DUNGEON_RANKS[d.ri] }, rankIndex));
  for (let i = 0; i < 6; i++) {
    // one kind of work per try, by the board's weights; a kind with no one to ask for it (or already on the board, for the
    // two that stay rare) is left out
    const kinds = [["carry", villages.length ? W.carry : 0], ["scout", hid.length ? W.scout : 0], ["remove", settled.length && !open("remove") ? W.remove : 0], ["quest", asks.length && !open("quest") ? W.quest : 0], ["hunt", settled.length && !open("hunt") ? W.hunt : 0], ["survey", delves.length && !open("survey") ? W.survey : 0], ["delve", delves.length && !open("delve") ? W.delve : 0]];
    let roll = r() * kinds.reduce((n, k) => n + k[1], 0);
    const kind = (kinds.find((k) => (roll -= k[1]) < 0) || [null])[0];
    if (kind === "carry") tries.push({ kind, target: pick(r, villages).id, reward: between(r, ...R.carry), days: between(r, 4, 8) });
    else if (kind === "scout") tries.push({ kind, target: pick(r, hid).id, reward: between(r, ...R.scout), days: between(r, 6, 10) });
    else if (kind === "remove") {
      const client = pick(r, settled);
      // a lair that already stands near the one who asks, of a rank the board posts for and not on another contract; else a
      // new one is put out near them (a few more than the map's own count at most)
      const claimed = new Set(g.board.filter((c) => c.kind === "remove" && !c.done).map((c) => c.lairId));
      const known = (st.lairs || []).filter((l) => !claimed.has(l.id) && l.ri <= rankIndex && l.ri >= Math.max(0, rankIndex - 1) && cheb([l.x, l.y], [client.x, client.y]) <= RULES.board.lairNear[1] + 6);
      if (known.length) {
        const l = pick(r, known);
        tries.push({ kind, target: client.id, at: [l.x, l.y], lair: l.id, rankIndex: l.ri, reward: between(r, ...R.remove), days: between(r, 6, 10) });
      } else if ((st.lairs || []).length < lairCount(st) + 2) {
        const at = lairSpot(st, grid, r, client);
        if (at) tries.push({ kind, target: client.id, at, reward: between(r, ...R.remove), days: between(r, 6, 10) });
      }
    } else if (kind === "survey" || kind === "delve") {
      const d = pick(r, delves);
      tries.push({ kind, target: d.p.id, rankIndex: d.ri, reward: between(r, ...R[kind]), days: between(r, 8, 12) });
    } else if (kind === "hunt") {
      const client = pick(r, settled);
      const at = lairSpot(st, grid, r, client, RULES.board.huntNear);
      if (at) tries.push({ kind, target: client.id, at, reward: between(r, ...R.hunt), days: between(r, 8, 12) });
    } else if (kind === "quest") tries.push({ kind, target: pick(r, asks).id, reward: between(r, ...R.quest), days: between(r, 6, 10) });
  }
  for (const c of tries) {
    if (g.board.length >= RULES.boardMaxSaved || g.board.filter((x) => !x.done).length >= RULES.boardSize) break;
    // a fair's hauls come up to `fair.hauls` at once and need no posting day
    const fairRoom = c.fair && g.board.filter((x) => x.kind === "haul" && !x.done).length < RULES.econ.fair.hauls;
    if (have(c.kind, c.target) || (["remove", "quest", "hunt", "survey", "delve", "haul", "tax"].includes(c.kind) && open(c.kind) && !fairRoom)) continue;
    if (c.kind !== "clear" && !c.fair && allowance <= 0) continue;
    if (c.kind !== "clear" && !c.fair) allowance--;
    st.seq += 1;
    const contractRank = c.rankIndex != null ? c.rankIndex : Math.max(0, rankIndex - (g.board.filter((x) => !x.done).length % 2));
    const contract = { id: `c${st.seq}`, kind: c.kind, target: c.target, rank: RULES.ranks[contractRank], reward: c.reward * (contractRank + 1), due: t + (c.days + contractRank * RULES.rankDays) * 1440, taken: false, done: false };
    if (c.kind === "scout") contract.hint = scoutHint(st, grid, placeById(st, c.target), contractRank);
    if (c.kind === "remove") {
      // the contract names a lair of the map: the same cell and foe, copied so a snapshot can be checked on its own
      const l = c.lair ? lairById(st, c.lair) : addLair(st, c.at, contractRank, false);
      if (l) Object.assign(contract, { at: [l.x, l.y], foe: { ...l.foe }, cd: 0, lairId: l.id });
      else continue;
    }
    if (c.kind === "hunt") {
      const B = RULES.board;
      const need = between(rng(st.seed, "hunt-need", st.seq), B.huntNeed[0], B.huntNeed[1]) + contractRank;
      const strength = clamp(B.huntBase + contractRank, 1, 12);
      contract.area = { x: c.at[0], y: c.at[1], r: B.huntRadius };
      contract.foe = { kind: "beasts", strength, family: foeFamily(st.seed, Math.floor(t / 1440) * 1440 + 720 + st.seq, strength) };
      contract.need = need;
      contract.got = 0;
      contract.reward = Math.round(c.reward * (contractRank + 1) * need / (B.huntNeed[0] + 1));
    }
    if (c.kind === "haul") Object.assign(contract, { good: c.good, need: c.need + contractRank });
    if (c.kind === "tax") contract.lord = c.lord;
    contract.pay = contractPay(st, contract);
    g.board.push(contract);
  }
}
// The errands the province's flows ask of the guild: a haul of the good a found settlement lacks
// most (bread where it is hungry, else its dearest good at `dear` or more), when the guild's town sells it cheaper; and
// the dues a village owes its lord. One of each at most, the most pressing.
function econErrands(st, town, r) {
  const H = RULES.econ.errand.haul, X = RULES.econ.errand.tax;
  const home = town && econNode(st, town.id);
  if (!home) return [];
  const out = [];
  const wants = [];
  for (const node of st.econ.nodes) {
    const place = placeById(st, node.place);
    if (!place || !place.found || place.id === town.id || !SETTLED.includes(place.kind)) continue;
    const dear = Object.entries(node.price || {}).filter(([g, v]) => ECON_GOODS.includes(g) && v >= H.dear).sort((a, b) => b[1] - a[1])[0];
    const want = node.hungry ? ["grain", node.price.grain || 1] : dear;
    if (!want || (home.price[want[0]] || 1) >= want[1]) continue;
    wants.push({ place, good: want[0], price: want[1] });
  }
  wants.sort((a, b) => b.price - a.price || (a.place.id < b.place.id ? -1 : 1));
  // the town's fair brings carters and buyers: the board posts several hauls at once, not only the worst
  const fair = fairOn(st, town.id);
  for (const best of wants.slice(0, fair ? RULES.econ.fair.hauls : 1)) {
    out.push({ kind: "haul", target: best.place.id, good: best.good, need: between(r, ...H.need), reward: Math.round(between(r, ...H.reward) * Math.min(H.urgency, best.price)), days: between(r, ...H.days), ...(fair ? { fair: true } : {}) });
  }
  const owing = st.econ.nodes
    .filter((n) => n.liege && st.econ.lords[n.liege] && (n.owes || 0) >= X.min && placeById(st, n.place)?.kind === "village" && placeById(st, n.place).found)
    .sort((a, b) => b.owes - a.owes)[0];
  if (owing) out.push({ kind: "tax", target: owing.place, lord: owing.liege, reward: between(r, ...X.reward), days: between(r, ...X.days) });
  return out;
}
/** The party at the place of a haul or a tax errand: the lots are sold there and the dues go to the lord. A haul whose
 *  lots are not in the cargo waits. */
export function econErrandAt(st, events, c, at) {
  if (c.kind === "haul") {
    // the lots still owed are sold on arrival when the cargo holds them all; `tradeLots` counts them and closes it
    const left = c.need - num(c.got);
    if (num(cargoOf(st).lots[c.good]) < left) return;
    const sold = tradeLots(st, at.id, c.good, left, "sell");
    if (sold.ok) events.push(...sold.events);
    return;
  } else {
    const node = econNode(st, at.id);
    const purse = st.econ && st.econ.lords[c.lord];
    if (node && purse) {
      const pay = Math.floor(node.hungry ? num(node.owes) / 2 : num(node.owes));
      purse.coin = round2(purse.coin + pay);
      node.owes = Math.max(0, Math.round(num(node.owes) - pay));
      shiftPlace(st, at.id, RULES.econ.errand.tax.grudge, true);
      deedTo(st, personById(st, c.lord), "kept_promise");
      emit(st, events, { k: "taxcollected", a: at.id, n: pay });
    }
  }
  finishContract(st, events, c);
}
// A haul let run out: the place goes without (failing forward), less orderly and dearer for that good.
function econHaulFailed(st, c) {
  const node = c.kind === "haul" ? econNode(st, c.target) : null;
  if (!node || !ECON_GOODS.includes(c.good)) return;
  const H = RULES.econ.errand.haul;
  node.order = clampF(num(node.order) - H.failOrder, 0, 100);
  node.price[c.good] = clampF((node.price[c.good] || 1) + H.failPrice, RULES.econ.price.min, RULES.econ.price.max);
}
// What the guild tells of a hidden place: from `scoutExactRank` it marks the place itself; below that it gives
// a circle with the place somewhere inside it, tighter for the higher rank. Seeded, so a reload gives the same circle.
function scoutHint(st, grid, place, rankIndex) {
  const B = RULES.board;
  if (rankIndex >= B.scoutExactRank) return { k: "exact" };
  const R = B.scoutRadius[Math.min(rankIndex, B.scoutRadius.length - 1)];
  const r = rng(st.seed, "scout-hint", place.id, st.seq);
  const x = clamp(place.x + between(r, -(R - 2), R - 2), 0, grid.w - 1);
  const y = clamp(place.y + between(r, -(R - 2), R - 2), 0, grid.h - 1);
  // a centre pushed in by the map's edge must still hold the place
  return Math.hypot(place.x - x, place.y - y) <= R - 0.5 ? { k: "area", x, y, r: R } : { k: "area", x: place.x, y: place.y, r: R };
}
// A spot for a lair near a settlement that asks: open ground off the roads, a few cells out, clear of any other place.
function lairSpot(st, grid, r, client, range = RULES.board.lairNear) {
  const [lo, hi] = range;
  for (let i = 0; i < 16; i++) {
    const x = client.x + between(r, -hi, hi), y = client.y + between(r, -hi, hi);
    if (!inGrid(grid, x, y) || cheb([x, y], [client.x, client.y]) < lo || !passable(grid, x, y) || isRoad(grid, x, y)) continue;
    if (st.places.some((p) => cheb([x, y], [p.x, p.y]) <= 1)) continue;
    return [x, y];
  }
  return null;
}
// The foe that sits in a lair, fixed when the contract is posted: robbers (a gang of `size`) or a pack of a family that the
// strength allows. Strength and numbers rise with the contract's rank.
function lairFoe(st, rankIndex, salt = st.seq) {
  const B = RULES.board;
  const strength = clamp(B.lairBase + rankIndex, 1, 12);
  const r = rng(st.seed, "lair-foe", salt);
  if (r() < B.lairHumanShare) return { kind: "robbers", strength, size: between(r, B.lairMen[0] + rankIndex, B.lairMen[1] + rankIndex) };
  return { kind: "beasts", strength, family: foeFamily(st.seed, Math.floor(st.clock.t / 1440) * 1440 + 720 + salt, strength) };
}


// What a lair sends out. Roaming: a party that walks within `roamRadius` of a lair may meet its
// monsters, one to three, in place of the road's roll; nothing marks the lair as found. Raids: now and then a lair sends a
// party (`st.raids`, `{ id, lair, foe, count, at, home, path, leg, place, phase, until, cd }`) to the nearest village; it walks
// there, arrives, stays a while (no penalty yet: to be invented), and goes back.
// A party that comes within a cell of a raiding party meets it; a won fight ends the raid, a flight leaves it going.
export function roamMeet(st, grid, events, t) {
  const L = RULES.lairs, p = st.party;
  let near = null;
  for (const l of st.lairs || []) {
    const d = cheb(p.at, [l.x, l.y]);
    if (d <= L.roamRadius && (!near || d < near.d)) near = { l, d };
  }
  if (!near || rng(st.seed, "roam", t)() >= L.roamChance) return false;
  const f = near.l.foe;
  const count = between(rng(st.seed, "roam-group", t), 1, 3);
  st.pause = { kind: f.kind, t, strength: f.strength, terrain: terrainAt(grid, p.at[0], p.at[1]), count, ...(f.kind === "beasts" ? { family: f.family } : {}) };
  emit(st, events, { k: f.kind });
  return true;
}
const villageNear = (st, l) => st.places.filter((p) => p.kind === "village").sort((a, b) => cheb([a.x, a.y], [l.x, l.y]) - cheb([b.x, b.y], [l.x, l.y]))[0] || null;
// Each dawn: a lair with no party out may send one to the nearest village in range.
export function raidSpawn(st, grid) {
  const L = RULES.lairs;
  const day = Math.floor(st.clock.t / 1440);
  if (!Array.isArray(st.raids)) st.raids = [];
  for (const l of st.lairs || []) {
    if (st.raids.length >= L.raidsMax) break;
    if (st.raids.some((x) => x.lair === l.id) || rng(st.seed, "raid-day", l.id, day)() >= L.raidChance * spawnRate(st)) continue;
    const v = villageNear(st, l);
    if (!v || cheb([l.x, l.y], [v.x, v.y]) > L.raidRange) continue;
    const f = findPath(grid, [l.x, l.y], [v.x, v.y]);
    if (!f || !f.path.length) continue;
    st.raidSeq = (st.raidSeq || 0) + 1;
    st.raids.push({ id: `r${st.raidSeq}`, lair: l.id, foe: { ...l.foe }, count: between(rng(st.seed, "raid-size", st.raidSeq), L.raidSize[0], L.raidSize[1]), at: [l.x, l.y], home: [l.x, l.y], path: f.path.slice(0, RULES.pathMax), leg: 0, place: v.id, phase: "go", until: 0, cd: 0, born: st.clock.t, wins: 0 });
  }
}
// One substep of every raiding party: it walks, troubles the village when it arrives, waits, walks home and is gone.
export function raidsStep(st, grid, events, away) {
  const t = st.clock.t;
  for (const r of st.raids || []) {
    if (r.path.length) {
      r.leg += RULES.substep * RULES.bandSpeed;
      while (r.path.length) {
        const cost = stepCost(grid, r.at, r.path[0]);
        if (r.leg < cost) break;
        r.leg -= cost;
        r.at = r.path.shift();
      }
      if (r.path.length) continue;
      r.leg = 0;
    }
    if (r.phase === "go") {
      r.phase = "stay";
      // A raid costs the village nothing yet (a penalty that follows the party would send it chasing lairs).
      // TODO: the penalties of a raid are still to be invented; not `trouble`, which is the band's and makes a
      // `clear` contract that only beating the band wins.
      r.until = t + RULES.lairs.raidStay;
      emit(st, events, { k: "lairraid", a: r.place });
      roamWon(r);
      stirDanger(st, "lairraid"); // Stage 2
    } else if (r.phase === "stay" && t >= r.until) {
      const f = findPath(grid, r.at, r.home);
      r.phase = "back";
      r.path = f ? f.path.slice(0, RULES.pathMax) : [];
      r.leg = 0;
      if (!r.path.length) r.phase = "gone";
    } else if (r.phase === "back") r.phase = "gone";
  }
  if (Array.isArray(st.raids)) st.raids = st.raids.filter((r) => r.phase !== "gone");
  // a party that comes within a cell of a raiding party meets it (not one asleep at an inn); none while it is away
  if (!away && !st.pause && !(st.party.rest && st.party.rest.kind === "inn")) {
    const r = (st.raids || []).find((x) => (x.cd || 0) <= t && cheb(st.party.at, x.at) <= 1);
    if (r) {
      r.cd = t + RULES.lairs.sortieGap;
      st.party.rest = null;
      st.pause = { kind: r.foe.kind, t, strength: r.foe.strength, level: roamLevel(st, r), terrain: terrainAt(grid, st.party.at[0], st.party.at[1]), count: r.count, sortie: r.id, ...(r.foe.kind === "beasts" ? { family: r.foe.family } : {}) };
      emit(st, events, { k: r.foe.kind });
    }
  }
}
// Whether the party can see a raiding party (the same sight as for the band).
export const raidVisible = (st, r, grid) => inSight(st, grid, r.at);

// ---------- places of interest ----------
// `st.sites`: { id, x, y, kind, name, found, used, gone, foe, cd, log: [{ t, k }] }. A one-off find is gone once searched
// (it stays in the list, for the world book); a lasting spot stays on the map and can be lived in again by foes.
export const SITE_KINDS = {
  cache: { coins: [6, 18], guard: 0.1 },
  wreck: { coins: [4, 14], guard: 0.15 },
  fire: { coins: [1, 8], guard: 0.25 },
  grave: { coins: [3, 12], guard: 0.2 },
  tower: { lasting: true, coins: [6, 20], guard: 0.4 },
  shrine: { lasting: true, coins: [2, 10], guard: 0.1 },
  stones: { lasting: true, coins: [2, 10], guard: 0.2 },
  chapel: { lasting: true, coins: [5, 16], guard: 0.3 },
  cave: { lasting: true, deep: true, coins: [10, 30], guard: 0.7 },
  mine: { lasting: true, deep: true, coins: [10, 30], guard: 0.7 },
  barrow: { lasting: true, deep: true, coins: [12, 34], guard: 0.7 },
};
const SITE_NAMES = {
  en: {
    kind: { cache: "A hidden cache", wreck: "A broken cart", fire: "A cold campfire", grave: "A lone grave", tower: "tower", shrine: "shrine", stones: "stones", chapel: "chapel", cave: "cave", mine: "mine", barrow: "barrow" },
    of: ["Crow's Eye", "Widow's", "Seven Sisters", "Black Tooth", "Silent Man's", "Greyhead", "Shepherd's", "Wolf's Maw", "Three Roads", "Fox Run"],
  },
  uk: {
    kind: { cache: "Схованка", wreck: "Розбитий віз", fire: "Покинуте багаття", grave: "Самотня могила", tower: "Вежа", shrine: "Святилище", stones: "Камені", chapel: "Каплиця", cave: "Печера", mine: "Шахта", barrow: "Курган" },
    of: ["Воронячого Ока", "Старої Вдови", "Семи Сестер", "Чорного Зуба", "Мовчуна", "Сивої Голови", "Пастуха", "Вовчої Пащі", "Трьох Доріг", "Лисячої Нори"],
  },
};
export const siteById = (st, id) => (st.sites || []).find((x) => x.id === id) || null;
const siteNote = (st, s, k) => {
  s.log.push({ t: st.clock.t, k });
  if (s.log.length > 6) s.log.splice(0, s.log.length - 6);
};
function addSite(st, at, kind, found) {
  st.siteSeq = (st.siteSeq || 0) + 1;
  const W = SITE_NAMES[langOf(st.lang)];
  let name = W.kind[kind];
  if (SITE_KINDS[kind].lasting) {
    const of = W.of[Math.floor(rng(st.seed, "site-name", st.siteSeq)() * W.of.length)];
    name = langOf(st.lang) === "uk" ? `${name} ${of}` : `${of} ${name}`;
  }
  const site = { id: `x${st.siteSeq}`, x: at[0], y: at[1], kind, name, found: !!found, used: false, gone: false, foe: null, cd: 0, log: [] };
  st.sites.push(site);
  // the oldest finds that are gone make room
  for (let i = 0; st.sites.length > RULES.sites.kept && i < st.sites.length; ) {
    if (st.sites[i].gone) st.sites.splice(i, 1);
    else i++;
  }
  return site;
}
function siteCell(st, grid, r, away) {
  const S = RULES.sites, land = landOf(grid);
  for (let i = 0; i < 80; i++) {
    const x = between(r, 1, grid.w - 2), y = between(r, 1, grid.h - 2);
    if (!land(x, y) || !passable(grid, x, y) || isRiver(grid, x, y) || isRoad(grid, x, y)) continue;
    if (st.places.some((p) => cheb([x, y], [p.x, p.y]) < S.fromPlace)) continue;
    if (st.sites.some((q) => !q.gone && cheb([x, y], [q.x, q.y]) < S.spacing)) continue;
    if ((st.lairs || []).some((l) => cheb([x, y], [l.x, l.y]) < 3)) continue;
    if (cheb(st.party.at, [x, y]) <= away) continue;
    return [x, y];
  }
  return null;
}
function growSite(st, grid, away) {
  const r = rng(st.seed, "site", (st.siteSeq || 0) + 1);
  const at = siteCell(st, grid, r, away);
  if (!at) {
    st.siteSeq = (st.siteSeq || 0) + 1;
    return false;
  }
  // a province keeps its share of one-off finds, the rest are spots that last
  const short = st.sites.filter((s) => !s.gone && !s.until && !SITE_KINDS[s.kind].lasting).length < RULES.sites.finds;
  addSite(st, at, pick(r, Object.keys(SITE_KINDS).filter((k) => !SITE_KINDS[k].lasting === short)), false);
  return true;
}
// There are always as many places as a province keeps: whatever is gone is made up somewhere else at once. A cart left
// on the road comes on top of them.
function fillSites(st, grid, away) {
  let missing = RULES.sites.count - st.sites.filter((s) => !s.gone && !s.until).length;
  for (let tries = 0; missing > 0 && tries < 4; tries++) if (growSite(st, grid, away)) missing--;
}
// The sites of a new world, and of an old one that has none yet.
export function ensureSites(st, grid) {
  if (Array.isArray(st.sites)) return;
  st.sites = [];
  st.siteSeq = st.siteSeq || 0; // a province drawn on a crossing goes on from the world's count
  for (let i = 0; i < RULES.sites.count * 2; i++) fillSites(st, grid, RULES.sites.sight);
}
const siteFoe = (st, s) => lairFoe(st, lairRank(st, [s.x, s.y]), 3000 + Number(s.id.slice(1)));
// Somebody makes a lasting spot their home: the party that comes next meets them.
function settleSite(st, s, foe) {
  s.foe = foe;
  s.cd = 0;
  siteNote(st, s, "den");
}
const sitesFree = (st) => (st.sites || []).filter((s) => !s.gone && SITE_KINDS[s.kind].lasting && s.used && !s.foe && cheb(st.party.at, [s.x, s.y]) > RULES.sites.sight);
const dens = (st) => (st.sites || []).filter((s) => !s.gone && s.foe).length;
function sitesDay(st, grid) {
  ensureSites(st, grid);
  const S = RULES.sites, t = st.clock.t, day = Math.floor(t / 1440);
  for (const s of sitesFree(st)) if (dens(st) < S.dens && rng(st.seed, "den", s.id, day)() < S.occupy) settleSite(st, s, siteFoe(st, s));
  for (const s of st.sites) if (s.until && s.until <= t && !(st.pause && st.pause.site === s.id)) s.gone = true;
}
function seeSites(st, events) {
  for (const s of st.sites || []) {
    if (s.found || s.gone || cheb(st.party.at, [s.x, s.y]) > RULES.sites.sight) continue;
    s.found = true;
    siteNote(st, s, "found");
    emit(st, events, { k: "sitefound", a: s.id });
    markSkill(st, events, "scouting");
  }
}
const siteFight = (st, grid, s) => ({ kind: s.foe.kind, t: st.clock.t, strength: s.foe.strength, terrain: terrainAt(grid, st.party.at[0], st.party.at[1]), site: s.id, ...(s.foe.kind === "beasts" ? { family: s.foe.family } : { size: s.foe.size }) });
// The party has stepped onto a site: whoever lives there, or the offer to search it.
function enterSite(st, grid, events) {
  if (st.pause) return;
  const s = (st.sites || []).find((x) => !x.gone && x.x === st.party.at[0] && x.y === st.party.at[1]);
  if (!s) return;
  if (s.foe) {
    if ((s.cd || 0) > st.clock.t) return;
    s.cd = st.clock.t + RULES.sites.cd;
    st.party.rest = null;
    st.pause = siteFight(st, grid, s);
    emit(st, events, { k: s.foe.kind });
    return;
  }
  tendAtShrine(st, events, s);
  if (!s.used) {
    st.party.rest = null;
    st.pause = { kind: "site", t: st.clock.t, site: s.id };
  }
}
// A novice of a shrine: the keepers of a shrine or a chapel tend the party, once in `RULES.calling.novice.days`
// world days and only when somebody is hurt: the hero's and the companions' health back to full.
function tendAtShrine(st, events, s) {
  const p = st.party, t = st.clock.t;
  if (heroCalling(st) !== "novice" || (s.kind !== "shrine" && s.kind !== "chapel")) return;
  if (p.tendedAt != null && t - p.tendedAt < RULES.calling.novice.days * 1440) return;
  const hurt = p.hp < p.hpMax || (p.mates || []).some((m) => m.away == null && m.hp < 1);
  if (!hurt) return;
  p.hp = p.hpMax;
  for (const m of p.mates || []) if (m.away == null) m.hp = clampHp(1);
  p.tendedAt = t;
  emit(st, events, { k: "tended", a: s.id });
}
// What searching a site gives: coins, a thing, a matter to look into, or nothing but the place itself.
function searchSite(st, events, s) {
  const K = SITE_KINDS[s.kind], S = RULES.sites;
  const r = rng(st.seed, "search-site", s.id, st.clock.t);
  s.used = true;
  if (!K.lasting) s.gone = true;
  siteNote(st, s, "searched");
  awardXp(st, events, RULES.xpEnter, "enter");
  markSkill(st, events, "lore");
  emit(st, events, { k: "sitedone", a: s.id });
  const roll = r(), items = K.deep ? S.deepItems : S.items;
  if (roll < items) {
    const rank = RULES.ranks[Math.min(lairRank(st, [s.x, s.y]), RULES.ranks.length - 1)];
    grantItem(st, events, rollItem(st, { id: `${s.id}-${st.seq}`, rank }));
    return { found: "item" };
  }
  if (roll < items + 0.2 && !st.dead) return { found: "quest" };
  if (roll < 0.85) {
    const n = between(r, K.coins[0], K.coins[1]);
    money(st, "in", "loot", n);
    return { found: "coins", n };
  }
  return { found: "nothing" };
}
const siteQuest = (st, events) => {
  const t = st.clock.t;
  st.questAt = t;
  // assembled from blocks, like a quest met on the road
  st.pause = { kind: "quest", t, id: `q${t}`, frame: "gen", entry: questEntry(st, `q${t}`) };
  emit(st, events, { k: "questoffer" });
};

// ---------- attacks on the road ----------
// who travels the roads, as a snapshot may name them
const TRAVELLERS = ["caravan", "villagers", "pilgrim", "company", "patrol", "warband"];
// Every half hour a prowler or the band that stands by somebody peaceful falls on them. A party close enough is asked to
// step in against prowlers; otherwise they are lost for a while and leave a broken cart behind.
function loseTraveller(st, grid, events, id) {
  const v = travellers(st, grid).find((m) => m.id === id);
  if (!v) return;
  if (v.kind === "caravan") econCartLost(st, id); // what it carried is gone
  const rec = guardRec(st, v); // a company or a lord's household loses a level, a weak company breaks
  if (rec) guardLost(st, rec);
  (st.lost || (st.lost = {}))[id] = st.clock.t + RULES.waylay.gone;
  stirDanger(st, "waylaid");
  const at = [Math.round(v.at[0]), Math.round(v.at[1])];
  if (v.kind === "caravan" && passable(grid, at[0], at[1]) && !placeAtCell(st, at[0], at[1]) && !(st.sites || []).some((s) => !s.gone && cheb(at, [s.x, s.y]) < 2)) {
    ensureSites(st, grid);
    // a cart left on the road does not lie there for ever
    if (st.sites.filter((s) => !s.gone && s.until).length < RULES.sites.wrecks) addSite(st, at, "wreck", false).until = st.clock.t + RULES.sites.wreckDays * 1440;
  }
  // only what happens close by is heard of: far attacks would crowd the party's own story out of the log
  if (cheb(st.party.at, at) <= RULES.waylay.heard) emit(st, events, { k: "waylaid", a: v.kind });
}
function waylay(st, grid, events, away) {
  const t = st.clock.t, W = RULES.waylay, b = st.band;
  for (const [k, until] of Object.entries(st.lost || {})) if (until <= t) delete st.lost[k];
  const foes = (st.prowlers || []).filter((w) => (w.fed || 0) <= t);
  if (b && (b.fed || 0) <= t && t >= b.cooldown) foes.push(b);
  if (!foes.length) return;
  const folk = travellers(st, grid);
  for (const f of foes) {
    const v = folk.find((m) => !(st.lost || {})[m.id] && cheb([Math.round(m.at[0]), Math.round(m.at[1])], f.at) <= 1);
    if (!v) continue;
    const prowler = f !== b;
    // a patrol, a lord's men or a company stand and fight; who wins is a roll on both sides' strength
    const beaten = guardHolds(st, v, f, t);
    if (beaten) {
      const rec = guardRec(st, v); // the win is the company's or the household's
      if (rec) {
        roamWon(rec);
        logDeed(rec, prowler ? "won" : "band", t);
      }
      if (prowler && !(st.pause && st.pause.prowler === f.id)) {
        st.prowlers = st.prowlers.filter((w) => w.id !== f.id);
        stirDanger(st, "guarded");
      }
      continue;
    }
    f.fed = t + W.rest;
    if (prowler && !away && !st.pause && !st.dead && cheb(st.party.at, f.at) <= W.help && !(st.party.rest && st.party.rest.kind === "inn")) {
      st.party.rest = null;
      f.cd = t + RULES.prowlers.gap;
      st.pause = { kind: f.foe.kind, t, strength: f.foe.strength, level: roamLevel(st, f), terrain: terrainAt(grid, st.party.at[0], st.party.at[1]), count: f.count, prowler: f.id, rescue: v.id, victim: v.kind, ...(f.foe.kind === "beasts" ? { family: f.foe.family } : {}) };
      emit(st, events, { k: f.foe.kind });
      return;
    }
    roamWon(f);
    loseTraveller(st, grid, events, v.id);
  }
}

// ---------- the life of the roads ----------
// Caravans, villagers, pilgrims, patrols, other companies and a lord's men are not stored: where each one is follows from
// the world's seed, its places, the DM's fronts and the clock. A save does not grow and no other die moves.
// Prowlers (monsters and lone robbers on the loose) are stored in `st.prowlers`, since they can be fought.
const routeCache = new WeakMap();
function route(grid, a, b) {
  let m = routeCache.get(grid);
  if (!m) routeCache.set(grid, (m = new Map()));
  const key = `${a[0]},${a[1]}>${b[0]},${b[1]}`;
  let r = m.get(key);
  if (r === undefined) {
    const f = findPath(grid, a, b);
    if (!f || !f.path.length) r = null;
    else {
      const cells = [a, ...f.path], at = [0];
      for (let i = 1; i < cells.length; i++) at.push(at[i - 1] + stepCost(grid, cells[i - 1], cells[i]));
      r = { cells, at, total: at[at.length - 1] };
    }
    if (m.size > 800) m.clear();
    m.set(key, r);
  }
  return r;
}
// Where a walker is `minutes` into a route: a point between two cells, the last cell reached and the one ahead.
function along(r, minutes) {
  let i = 1;
  while (i < r.cells.length - 1 && r.at[i] < minutes) i++;
  const a = r.cells[i - 1], b = r.cells[i];
  // `clamp` rounds to a whole number, which made f 0 or 1 and a walker jump a whole cell at a time
  const f = Math.max(0, Math.min(1, (minutes - r.at[i - 1]) / Math.max(1, r.at[i] - r.at[i - 1])));
  return { at: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], cell: f >= 1 ? b : a, next: b };
}
// A walk round a list of stops: wait at each, then on to the next, for ever. Null when a leg cannot be walked.
function tour(grid, stops, pace) {
  const legs = [];
  let length = 0;
  for (let i = 0; i < stops.length; i++) {
    const r = route(grid, stops[i].at, stops[(i + 1) % stops.length].at);
    if (!r) return null;
    const walk = r.total / pace;
    legs.push({ i, start: length, wait: stops[i].wait, walk, r });
    length += stops[i].wait + walk;
  }
  return length > 0 ? { legs, length, pace, stops } : null;
}
function onTour(t, clock) {
  const phase = ((clock % t.length) + t.length) % t.length;
  const leg = t.legs.find((l) => phase < l.start + l.wait + l.walk) || t.legs[t.legs.length - 1];
  const n = t.stops.length;
  if (phase < leg.start + leg.wait) {
    const at = t.stops[leg.i].at;
    return { moving: false, stop: leg.i, at, cell: at, next: at };
  }
  return { moving: true, stop: leg.i, to: (leg.i + 1) % n, ...along(leg.r, (phase - leg.start - leg.wait) * t.pace) };
}
// Peaceful folk walk from 06:00 to 21:00 (t = 0 is 06:00) and stop where they are for the night.
const dayClock = (t) => Math.floor(t / 1440) * RULES.traffic.day + Math.min(t % 1440, RULES.traffic.day);
const troubled = (p, t) => (p.trouble || 0) > t || (p.burnt || 0) > t;
const cellOfPlace = (p) => [p.x, p.y];

// The rounds of a world never change, so they are laid once for a grid.
const roundCache = new WeakMap();
function rounds(st, grid) {
  let out = roundCache.get(grid);
  if (out) return out;
  out = [];
  const T = RULES.traffic;
  const of = (kind) => st.places.filter((p) => p.kind === kind);
  const town = of("town")[0], villages = of("village");
  const seats = [...of("castle"), ...of("fortress")];
  const settled = st.places.filter((p) => SETTLED.includes(p.kind));
  const stop = (p, wait) => ({ at: cellOfPlace(p), wait, place: p.id });
  const add = (id, kind, stops, pace, extra) => {
    const t = stops.length > 1 ? tour(grid, stops, pace) : null;
    if (t) out.push({ id, kind, tour: t, offset: Math.floor(rng(st.seed, "traffic", id)() * t.length), ...extra });
  };
  const links = roadPairs(st); // the province's roads, then the ones the party opened
  links.forEach(([a, b], i) => {
    const r = rng(st.seed, "caravan", i);
    add(`cv${i}`, "caravan", [stop(a, between(r, 300, 1500)), stop(b, 300)], T.caravanPace, {});
  });
  const land = landOf(grid);
  villages.forEach((v, i) => {
    const r = rng(st.seed, "fields", v.id);
    for (let tries = 0; tries < 40; tries++) {
      const x = v.x + between(r, -4, 4), y = v.y + between(r, -4, 4);
      if (cheb([x, y], [v.x, v.y]) < 2 || !inGrid(grid, x, y) || !land(x, y) || !passable(grid, x, y) || placeAtCell(st, x, y)) continue;
      const way = route(grid, cellOfPlace(v), [x, y]);
      if (!way || way.total > 400) continue;
      // one outing a day: whatever the walk and the work leave is spent at home
      add(`vg${i}`, "villagers", [stop(v, Math.max(60, T.day - 2 * way.total - 240)), { at: [x, y], wait: 240 }], 1, { home: v.id });
      break;
    }
  });
  for (let i = 0; i < T.pilgrims; i++) {
    const r = rng(st.seed, "pilgrim", i);
    const order = settled.map((p) => [r(), p]).sort((a, b) => a[0] - b[0]).map((x) => x[1]).slice(0, 4);
    add(`pg${i}`, "pilgrim", order.map((p) => stop(p, between(r, 200, 700))), 1, {});
  }
  out.push(...companyRounds(st, grid));
  seats.forEach((seat, i) => {
    const near = villages.slice().sort((a, b) => cheb(cellOfPlace(a), cellOfPlace(seat)) - cheb(cellOfPlace(b), cellOfPlace(seat)) || (a.id < b.id ? -1 : 1)).slice(0, 2);
    add(`pt${i}`, "patrol", [stop(seat, 360), ...near.map((v) => stop(v, 60))], T.patrolPace, { home: seat.id, allHours: true });
  });
  roundCache.set(grid, out);
  return out;
}

// The other companies' rounds alone (the same as in `rounds`): their half-hourly deeds need only these, and
// laying every round of a world for them would cost a headless world far more.
const companyRoundCache = new WeakMap();
function companyRounds(st, grid) {
  let out = companyRoundCache.get(grid);
  if (out) return out;
  out = [];
  const town = st.places.find((p) => p.kind === "town"), villages = st.places.filter((p) => p.kind === "village");
  const wilds = st.places.filter((p) => p.kind === "ruins" || p.kind === "dungeon" || p.kind === "camp");
  const stop = (p, wait) => ({ at: cellOfPlace(p), wait, place: p.id });
  for (let i = 0; i < RULES.traffic.companies && town && villages.length && wilds.length; i++) {
    const r = rng(st.seed, "company", i);
    const delve = wilds[i % wilds.length], via = villages[between(r, 0, villages.length - 1)];
    const t = tour(grid, [stop(town, between(r, 600, 1500)), stop(via, 200), stop(delve, 300)], 1);
    if (t) out.push({ id: `co${i}`, kind: "company", tour: t, offset: Math.floor(rng(st.seed, "traffic", `co${i}`)() * t.length), n: i });
  }
  companyRoundCache.set(grid, out);
  return out;
}

// A lord's men (the DM's `hunt` and `feud` fronts, from the day they are mustered): out from the seat, then about the
// place they came for until the front ends, then home.
function warbandAt(st, grid, f, t) {
  const owner = personById(st, f.owner);
  const seat = owner && placeById(st, owner.place);
  const goal = f.goal === "hunt" ? st.places.find((p) => p.kind === "camp") : placeById(st, f.place);
  if (!seat || !goal) return null;
  const out = route(grid, cellOfPlace(seat), cellOfPlace(goal));
  if (!out) return null;
  const t0 = f.mustered != null ? f.mustered : f.since;
  const there = (at) => {
    const walked = at - t0;
    if (walked <= out.total) return { moving: true, ...along(out, Math.max(0, walked)) };
    const land = landOf(grid), r = rng(st.seed, "search", f.id);
    const spots = [{ at: cellOfPlace(goal), wait: 60 }];
    for (let i = 0; i < 40 && spots.length < 4; i++) {
      const x = goal.x + between(r, -4, 4), y = goal.y + between(r, -4, 4);
      if (inGrid(grid, x, y) && land(x, y) && passable(grid, x, y)) spots.push({ at: [x, y], wait: 60 });
    }
    const about = spots.length > 1 ? tour(grid, spots, 1) : null;
    return about ? onTour(about, walked - out.total) : { moving: false, at: cellOfPlace(goal), cell: cellOfPlace(goal), next: cellOfPlace(goal) };
  };
  if (f.end == null || t < f.end) return { ...there(t), phase: "out", seat: seat.id, goal: goal.id };
  const from = there(f.end).cell;
  const home = route(grid, from, cellOfPlace(seat));
  if (!home || t - f.end >= home.total) return null;
  return { moving: true, ...along(home, t - f.end), phase: "home", seat: seat.id, goal: goal.id };
}

/** Everyone peaceful on the roads at this minute: `{ id, kind, at: [x, y], next, moving, ... }`. Pure: nothing is changed.
 *  Whoever is inside a settlement is not listed. */
export function travellers(st, grid) {
  const t = st.clock.t;
  const out = [];
  for (const r of rounds(st, grid)) {
    const stops = r.tour.stops;
    if (r.home && troubled(placeById(st, r.home) || {}, t)) continue;
    if (((st.lost || {})[r.id] || 0) > t) continue;
    // a broken company leaves its round empty until a new one forms
    const rec = r.kind === "company" ? companyRec(st, r.n || 0) : null;
    if (r.kind === "company" && !rec && (st.companies || []).some((c) => c.slot === (r.n || 0))) continue;
    // a caravan does not set out for, or from, a village that has just been raided or burned
    if (r.kind === "caravan" && stops.some((s) => troubled(placeById(st, s.place) || {}, t))) continue;
    const at = onTour(r.tour, (r.allHours ? t : dayClock(t)) + r.offset);
    const place = !at.moving && stops[at.stop].place ? placeById(st, stops[at.stop].place) : null;
    if (place && (SETTLED.includes(place.kind) || r.kind !== "company")) continue; // indoors
    const to = at.moving ? stops[at.to].place || null : null;
    // what a caravan carries today
    const cargo = r.kind === "caravan" ? econCargo(st, r.id, t) : null;
    // a company carries its record's name and level, a patrol its lord's household's level
    const lord = r.kind === "patrol" ? seatLord(st, r.home) : null;
    const own = rec ? { name: rec.name, rec: rec.id, level: roamLevel(st, rec), size: rec.size, figs: rec.figs } : r.kind === "patrol" ? { lord: lord ? lord.id : null, level: roamLevel(st, lord && houseOf(st, lord.id)) } : {};
    out.push({ id: r.id, kind: r.kind, at: at.at, next: at.next, moving: at.moving, to, home: r.home || null, n: r.n || 0, ...own, ...(cargo ? { cargo } : {}) });
  }
  const dm = st.dm;
  if (dm) {
    for (const f of [...dm.fronts, ...dm.done]) {
      if ((f.goal !== "hunt" && f.goal !== "feud") || !f.half) continue;
      const at = warbandAt(st, grid, f, t);
      if (at) out.push({ id: `wb-${f.id}`, kind: "warband", at: at.at, next: at.next, moving: at.moving, to: at.phase === "out" ? at.goal : at.seat, home: at.seat, lord: f.owner, goal: f.goal, phase: at.phase, level: roamLevel(st, houseOf(st, f.owner)) });
    }
  }
  return out;
}
// Peaceful folk are on the party's map only while it can see them (every caravan and walker on the
// explored land was shown).
export const travellerSeen = (st, m, grid) => inSight(st, grid, m.at);

// ---------- prowlers ----------
// `st.prowlers`: { id, foe, count, at, home, path, leg, wait, cd, until }. They roam round where they came from, turn on a
// party that comes close, and are slower than it, so it can walk away.
const prowlerCell = (st, grid, r) => {
  const P = RULES.prowlers, land = landOf(grid);
  for (let i = 0; i < 60; i++) {
    const x = between(r, 1, grid.w - 2), y = between(r, 1, grid.h - 2);
    if (!land(x, y) || !passable(grid, x, y) || isRiver(grid, x, y)) continue;
    if (st.places.some((p) => cheb([x, y], [p.x, p.y]) < P.fromSettled)) continue;
    if (cheb(st.party.at, [x, y]) <= P.fromParty) continue;
    return [x, y];
  }
  return null;
};
// Each dawn: the old ones move on and new ones turn up.
export function prowlersDay(st, grid) {
  const P = RULES.prowlers;
  const t = st.clock.t;
  st.prowlers = (st.prowlers || []).filter((p) => {
    if (p.until > t || (st.pause && st.pause.prowler === p.id)) return true;
    const home = dens(st) < RULES.sites.dens ? sitesFree(st).find((s) => cheb(p.at, [s.x, s.y]) <= RULES.sites.settle) : null;
    if (home) settleSite(st, home, p.foe);
    return false;
  });
  // a dangerous province sends more of them a day: the fraction is a seeded roll
  const want = P.perDay * spawnRate(st);
  const perDay = Math.floor(want) + (rng(st.seed, "prowler-day", Math.floor(t / 1440))() < want - Math.floor(want) ? 1 : 0);
  for (let i = 0; i < perDay && st.prowlers.length < prowlerMax(st); i++) {
    st.prowlerSeq = (st.prowlerSeq || 0) + 1;
    const r = rng(st.seed, "prowler", st.prowlerSeq);
    const at = prowlerCell(st, grid, r);
    if (!at) continue;
    const rank = lairRank(st, at);
    st.prowlers.push({ id: `w${st.prowlerSeq}`, foe: lairFoe(st, rank, 2000 + st.prowlerSeq), count: between(r, 1, 3), at, home: at.slice(), path: [], leg: 0, wait: t, cd: 0, until: t + between(r, P.life[0], P.life[1]) * 1440, born: t, wins: 0 });
  }
  // a dungeon not cleared sends its own out
  const D = RULES.dungeonLife, day = Math.floor(t / 1440);
  for (const d of st.places.filter((x) => x.kind === "dungeon" && !x.cleared)) {
    if (st.prowlers.length >= prowlerMax(st) || delveQuiet(st, d.id, t) || rng(st.seed, "dungeon-out", d.id, day)() >= D.spawn * spawnRate(st)) continue;
    st.prowlerSeq = (st.prowlerSeq || 0) + 1;
    const r = rng(st.seed, "dungeon-prowler", st.prowlerSeq);
    const at = dungeonOutCell(st, grid, d, r);
    if (!at) continue;
    st.prowlers.push({ id: `w${st.prowlerSeq}`, foe: lairFoe(st, lairRank(st, at), 2000 + st.prowlerSeq), count: between(r, 1, 3), at, home: at.slice(), path: [], leg: 0, wait: t, cd: 0, until: t + between(r, P.life[0], P.life[1]) * 1440, born: t, wins: 0 });
  }
}
// A cell near a dungeon's entrance for what comes out of it: land, open, off the places, not on the party's heels.
function dungeonOutCell(st, grid, d, r) {
  const [lo, hi] = RULES.dungeonLife.near, land = landOf(grid);
  for (let i = 0; i < 40; i++) {
    const x = d.x + between(r, -hi, hi), y = d.y + between(r, -hi, hi);
    if (cheb([x, y], [d.x, d.y]) < lo || !inGrid(grid, x, y) || !land(x, y) || !passable(grid, x, y) || isRiver(grid, x, y) || placeAtCell(st, x, y)) continue;
    if (cheb(st.party.at, [x, y]) <= RULES.prowlers.fromParty) continue;
    return [x, y];
  }
  return null;
}
// A short wander: straight at the goal, a step at a time, round nothing. A* is kept for the hunt.
function stroll(grid, from, to) {
  const path = [];
  let [x, y] = from;
  while (x !== to[0] || y !== to[1]) {
    const nx = x + Math.sign(to[0] - x), ny = y + Math.sign(to[1] - y);
    if (!passable(grid, nx, ny) || (nx !== x && ny !== y && (!passable(grid, nx, y) || !passable(grid, x, ny)))) break;
    path.push([(x = nx), (y = ny)]);
  }
  return { path };
}
// One substep of every prowler: walk, pick somewhere else to go, turn on a party within reach.
export function prowlersStep(st, grid, events, away) {
  const P = RULES.prowlers;
  const t = st.clock.t;
  const party = st.party;
  // a party away in another province is hunted by nobody here
  const open = !away && !placeAtCell(st, party.at[0], party.at[1]) && safeCellFor(st, party.at, 1);
  for (const w of st.prowlers || []) {
    const hunts = open && w.cd <= t && cheb(w.at, party.at) <= P.sense + (cartLoaded(st) ? RULES.econ.lot.sense : 0);
    if (hunts && t % 30 === 0) {
      const f = findPath(grid, w.at, party.at);
      w.path = f ? f.path.slice(0, P.range) : [];
    }
    if (w.path.length) {
      w.leg += RULES.substep * P.pace;
      while (w.path.length) {
        const cost = stepCost(grid, w.at, w.path[0]);
        if (w.leg < cost) break;
        w.leg -= cost;
        w.at = w.path.shift();
      }
      if (!w.path.length) {
        w.leg = 0;
        w.wait = t + between(rng(st.seed, "prowl-idle", w.id, t), P.idle[0], P.idle[1]);
      }
    } else if (t >= w.wait) {
      const r = rng(st.seed, "prowl", w.id, t);
      const to = [w.home[0] + between(r, -P.range, P.range), w.home[1] + between(r, -P.range, P.range)];
      // only the connected main land: a search for a cell nobody can reach would walk the whole map
      const f = inGrid(grid, to[0], to[1]) && landOf(grid)(to[0], to[1]) && passable(grid, to[0], to[1]) && !placeAtCell(st, to[0], to[1]) ? stroll(grid, w.at, to) : null;
      w.path = f ? f.path.slice(0, P.range * 3) : [];
      if (!w.path.length) w.wait = t + P.idle[0];
    }
  }
  if (st.pause || !open || (party.rest && party.rest.kind === "inn")) return;
  const w = (st.prowlers || []).find((x) => x.cd <= t && cheb(party.at, x.at) <= 1);
  if (!w) return;
  w.cd = t + P.gap;
  // a Hidden camp is found half as often: the prowler goes by and does not come back before its gap is over
  if (party.rest && party.rest.kind === "camp" && fxOn(st, "hidden_camp") && rng(st.seed, "hidden-prowl", w.id, t)() >= RULES.worldActive.campShare) return;
  party.rest = null;
  st.pause = { kind: w.foe.kind, t, strength: w.foe.strength, level: roamLevel(st, w), terrain: terrainAt(grid, party.at[0], party.at[1]), count: w.count, prowler: w.id, ...(w.foe.kind === "beasts" ? { family: w.foe.family } : {}) };
  emit(st, events, { k: w.foe.kind });
}
// ---------- levels of roaming parties ----------
// `born`: when it turned up (the band: when it was last broken), `wins`: the attacks that took somebody. A party of an
// old save with no `born` counts from now.
// A stored company or a lord's household has its own pace, a level for `storedWins` wins, and its losses
// (`storedWins` taken off each, so wins go below zero) take levels off.
export function roamLevel(st, x) {
  if (!x) return 1;
  const R = RULES.roam;
  const stored = x.kind === "company" || x.kind === "house";
  const days = x === st.band ? R.bandDays : x.kind === "company" ? R.companyDays : x.kind === "house" ? R.houseDays : R.days;
  const age = Number.isFinite(x.born) ? Math.max(0, st.clock.t - x.born) : 0;
  const wins = Math.round(num(x.wins));
  return Math.max(1, Math.min(R.max, 1 + Math.floor(age / (days * 1440)) + (stored ? Math.floor(wins / R.storedWins) : Math.max(0, wins))));
}
const roamWon = (x) => {
  const w = Math.round(num(x.wins));
  // a stored record that lost levels wins them back one by one; nothing goes past the top level
  x.wins = x.kind === "company" || x.kind === "house" ? Math.min(RULES.roam.max * RULES.roam.storedWins, w + 1) : Math.min(RULES.roam.max, Math.max(0, w) + 1);
};
/** The one-roll fight's step for a level: `RULES.roam.quick` strength a level over the first. */
export const levelFightMod = (level) => RULES.roam.quick * (Math.max(1, Math.min(RULES.roam.max, Math.round(num(level) || 1))) - 1);
/** The chance that a patrol, a lord's men or a company (`kind`) holds off `f` (a prowler or the band) on the road. */
// `level`: the guard's own level (a stored company's, or its lord's household's for a patrol and a lord's men).
export function guardOdds(st, kind, f, level) {
  const R = RULES.roam;
  const guard = R.guard[kind];
  if (guard == null) return 0;
  const strength = f === st.band ? f.strength : f.foe.strength;
  return Math.max(R.odds[0], Math.min(R.odds[1], 0.5 + R.slope * (guard + levelFightMod(level || 1) - strength - levelFightMod(roamLevel(st, f)))));
}
const guardHolds = (st, v, f, t) => rng(st.seed, "guard-fight", v.id, f.id || "band", t)() < guardOdds(st, v.kind, f, v.level);
// Prowlers are seen as far as the band and a raiding party are.
export const prowlerVisible = (st, w, grid) => inSight(st, grid, w.at);

// ---------- stored road companies and lords' households ----------
// `st.companies`: { id (a world-wide id from `st.seq`: the world book's record), kind: "company", slot (it walks the round
// `co<slot>`), gen (how many broke before it on that round), name, home (the town), size, figs (battle art kinds, one a
// member), born, wins (a loss takes one off), log: [{ t, k, p? }], broken? (when; a new one forms later), delved?,
// lairDay?, quiet? { p, u } (a dungeon it delved sends nobody out until u) }.
// `st.houses[lordId]`: { kind: "house", born, wins, log }: a lord's household, whose patrols and men share its level.
// Their rounds stay derived from the seed (`rounds`): the save grows only by these records.
export const COMPANY_DEEDS = ["formed", "won", "band", "lost", "delve", "lair", "broken"];
const COMPANY_FIGS = ["line", "arch", "mage"];
const companyNames = (st) => {
  const list = names(st.lang).company.slice();
  const r = rng(st.seed, "company-names");
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
};
function newCompany(st, slot, gen, start) {
  const C = RULES.companies, t = st.clock.t;
  const r = rng(st.seed, "company-rec", slot, gen);
  const list = companyNames(st);
  const taken = new Set((st.companies || []).map((c) => c.name));
  let k = slot + gen * RULES.traffic.companies;
  for (let i = 0; i < list.length && taken.has(list[k % list.length]); i++) k++;
  st.seq = (Math.round(num(st.seq)) || 0) + 1;
  const size = between(r, C.size[0], C.size[1]);
  const town = st.places.find((p) => p.kind === "town");
  const figs = Array.from({ length: size }, (_, i) => (i < COMPANY_FIGS.length ? COMPANY_FIGS[i] : COMPANY_FIGS[between(r, 0, COMPANY_FIGS.length - 1)]));
  const head = start ? between(r, 0, C.start) * RULES.roam.companyDays * 1440 : 0; // the first ones have been on the roads a while
  return { id: `co${st.seq}`, kind: "company", slot, gen, name: list[k % list.length], home: town ? town.id : null, size, figs, born: t - head, wins: 0, log: [{ t, k: "formed" }] };
}
/** The province's companies and its lords' households, for a new world or an old save. */
export function ensureCompanies(st) {
  if (!st || !Array.isArray(st.places)) return st;
  if (!Array.isArray(st.companies)) st.companies = [];
  if (!st.houses || typeof st.houses !== "object" || Array.isArray(st.houses)) st.houses = {};
  for (const p of st.people || []) if (p.role === "lord" && !st.houses[p.id]) st.houses[p.id] = { kind: "house", born: st.clock.t, wins: 0, log: [] };
  // the same places a company's round needs (`rounds`)
  const ok = st.places.some((p) => p.kind === "town") && st.places.some((p) => p.kind === "village") && st.places.some((p) => p.kind === "ruins" || p.kind === "dungeon" || p.kind === "camp");
  if (!ok) return st;
  for (let i = 0; i < RULES.traffic.companies; i++) if (!st.companies.some((c) => c.slot === i)) st.companies.push(newCompany(st, i, 0, true));
  return st;
}
const companyRec = (st, slot) => (st.companies || []).find((c) => c.slot === slot && c.broken == null) || null;
/** The lord whose seat a patrol walks from. */
export const seatLord = (st, seatId) => (st.people || []).find((p) => p.role === "lord" && p.place === seatId) || null;
const houseOf = (st, lordId) => (lordId && st.houses && st.houses[lordId]) || null;
/** The stored record that fights for traveller `v` (a company's own, or its lord's household), or null. */
export function guardRec(st, v) {
  if (!v) return null;
  if (v.kind === "company") return companyRec(st, v.n || 0);
  if (v.kind === "patrol") { const l = seatLord(st, v.home); return l ? houseOf(st, l.id) : null; }
  if (v.kind === "warband") return houseOf(st, v.lord);
  return null;
}
function logDeed(rec, k, t, p) {
  rec.log = [...(Array.isArray(rec.log) ? rec.log : []), { t, k, ...(p ? { p } : {}) }].slice(-RULES.companies.log);
}
// A loss costs a level; a company already at the first is broken, and its round is empty until a new one forms.
export function guardLost(st, rec) {
  const t = st.clock.t;
  if (rec.kind === "company" && roamLevel(st, rec) <= 1) {
    rec.broken = t;
    logDeed(rec, "broken", t);
    return;
  }
  rec.wins = Math.max(-RULES.roam.max * 3 * RULES.roam.storedWins, Math.round(num(rec.wins)) - RULES.roam.storedWins);
  logDeed(rec, "lost", t);
}
/** A dawn: a broken company's round gets a new company after `RULES.companies.reform` days. */
export function companiesDay(st) {
  if (!Array.isArray(st.companies)) return;
  const t = st.clock.t;
  st.companies = st.companies.map((c) => (c.broken != null && t - c.broken >= RULES.companies.reform * 1440 ? newCompany(st, c.slot, (c.gen || 0) + 1, false) : c));
}
const delveQuiet = (st, placeId, t) => (st.companies || []).some((c) => c.quiet && c.quiet.p === placeId && c.quiet.u > t);
// A company stands at a dungeon of its round: it goes down and, winning, keeps the dungeon quiet for a while; the rooms
// the party cleared there stay clear (their regrowth counts from now).
function companyDelve(st, rec, place) {
  const C = RULES.companies, t = st.clock.t;
  rec.delved = t;
  if (place.cleared) return;
  if (rng(st.seed, "co-delve", rec.id, place.id, t)() >= Math.min(C.delve[2], C.delve[0] + C.delve[1] * roamLevel(st, rec))) return; // came back empty-handed
  roamWon(rec);
  logDeed(rec, "delve", t, place.id);
  rec.quiet = { p: place.id, u: t + C.quiet * 1440 };
  const slot = st.dungeons && st.dungeons[place.id];
  if (slot && Number.isFinite(slot.out)) slot.out = Math.max(slot.out, t);
  if (st.dm) addFact(st, { k: "delve", co: rec.id, where: place.id, vis: "local" });
}
// A company falls on a lair by its way: a roll like the road's, its strength and level against the lair's.
function companyLair(st, events, rec, l) {
  const R = RULES.roam, t = st.clock.t;
  const odds = Math.max(R.odds[0], Math.min(R.odds[1], 0.5 + R.slope * (R.guard.company + levelFightMod(roamLevel(st, rec)) - num(l.foe && l.foe.strength))));
  if (rng(st.seed, "co-lair-fight", rec.id, l.id, t)() >= odds) return guardLost(st, rec);
  const near = nearest(st.places.filter((x) => SETTLED.includes(x.kind)), [l.x, l.y]);
  roamWon(rec);
  logDeed(rec, "lair", t, near ? near.id : null);
  st.lairs = st.lairs.filter((x) => x.id !== l.id);
  st.raids = (st.raids || []).filter((r) => r.lair !== l.id);
  st.guild.board = st.guild.board.filter((c) => !(c.kind === "remove" && c.lairId === l.id && !c.taken));
  stirDanger(st, "swept");
  if (l.found) emit(st, events, { k: "lairtaken", a: rec.id });
  if (st.dm && near) addFact(st, { k: "lairtaken", co: rec.id, where: near.id, vis: "local" });
}
// Every half hour, with the road's attacks: a company at the dungeon of its round delves it, one by a lair attacks it.
export function companiesStep(st, grid, events) {
  if (!(st.companies || []).length) return;
  const C = RULES.companies, t = st.clock.t, day = Math.floor(t / 1440);
  for (const r of companyRounds(st, grid)) {
    const rec = companyRec(st, r.n);
    if (!rec || ((st.lost || {})[r.id] || 0) > t) continue;
    const m = onTour(r.tour, dayClock(t) + r.offset); // where `travellers` has it
    const cell = [Math.round(m.at[0]), Math.round(m.at[1])];
    const place = m.moving ? null : placeById(st, r.tour.stops[m.stop].place);
    if (place && place.kind === "dungeon" && !(rec.delved != null && t - rec.delved < C.delveGap)) companyDelve(st, rec, place);
    if (rec.broken != null || rec.lairDay === day) continue;
    const l = (st.lairs || []).find((x) => cheb(cell, [x.x, x.y]) <= C.lairReach && !(st.pause && st.pause.lair === x.id) && !st.guild.board.some((c) => c.kind === "remove" && c.lairId === x.id && c.taken && !c.done));
    if (!l) continue;
    rec.lairDay = day;
    if (rng(st.seed, "co-lair", rec.id, l.id, day)() < C.lair) companyLair(st, events, rec, l);
  }
}
// The world book's and the page's words for a company record (`id`), or null.
export const companyById = (st, id) => (st.companies || []).find((c) => c.id === id) || null;

// ---------- lairs on the map ----------
// `st.lairs`: { id, x, y, ri (rank index), foe (as a contract's: robbers or a pack), found, cd (minutes until it stops the
// party again) }. `st.lairSeq` numbers them and `st.lairNext` is when the next one grows. A world made before lairs existed gets
// its lairs the first time the page asks the plugin to move it (`ensureLairs`).
export const lairById = (st, id) => (st.lairs || []).find((l) => l.id === id) || null;
// The foe of a lair as the pause and the encounter screens keep it.
const lairPause = (st, grid, l, t) => ({ kind: l.foe.kind, t, strength: l.foe.strength, terrain: terrainAt(grid, st.party.at[0], st.party.at[1]), lair: l.id, ...(l.foe.kind === "beasts" ? { family: l.foe.family } : { size: l.foe.size }) });
// The connected main land of a finished province, found once per grid (the terrain no longer changes once the world is made).
const landCache = new WeakMap();
const landOf = (grid) => landCache.get(grid) || (landCache.set(grid, mainLand(grid)), landCache.get(grid));
// Open ground for a new lair: reachable, off the roads, clear of places and of other lairs, away from the town and from
// the party's own feet.
function lairCell(st, grid, r) {
  const L = RULES.lairs;
  const town = placeById(st, st.guild.place) || st.places.find((p) => p.kind === "town");
  const land = landOf(grid);
  for (let i = 0; i < 80; i++) {
    const x = between(r, 1, grid.w - 2), y = between(r, 1, grid.h - 2);
    if (!land(x, y) || !passable(grid, x, y) || isRiver(grid, x, y)) continue;
    // not beside a road: a party on the road passes it, and only one that goes looking meets it
    if (DIRS.concat([[0, 0]]).some(([dx, dy]) => isRoad(grid, x + dx, y + dy))) continue;
    if (town && cheb([x, y], [town.x, town.y]) < L.fromTown) continue;
    if (st.places.some((p) => cheb([x, y], [p.x, p.y]) < L.fromPlace)) continue;
    if ((st.lairs || []).some((l) => cheb([x, y], [l.x, l.y]) < L.spacing)) continue;
    if (cheb(st.party.at, [x, y]) <= L.spawnAway) continue;
    return [x, y];
  }
  return null;
}
// The province's danger: a whole number 1..10, or null for a province made without one.
export const dangerOf = (st) => {
  const d = st && st.province && st.province.danger;
  return Number.isFinite(d) ? Math.max(1, Math.min(10, Math.round(d))) : null;
};
/** How many lairs stand on the map at once: by danger, else `RULES.lairs.count`. */
export function lairCount(st) {
  const d = dangerOf(st);
  const D = RULES.provDanger;
  return d == null ? RULES.lairs.count : Math.max(D.lairsMin, Math.min(D.lairsMax, Math.round(D.lairs[0] + D.lairs[1] * d)));
}
/** The highest rank a lair or prowler may have: by danger, else `RULES.lairs.maxRank`. */
export function lairRankCap(st) {
  const d = dangerOf(st);
  const D = RULES.provDanger;
  return d == null ? RULES.lairs.maxRank : Math.min(D.capMax, D.cap[0] + Math.floor(d / D.cap[1]));
}
/** The ranks danger adds to every lair and prowler (negative below `plain`). */
const dangerRanks = (st) => {
  const d = dangerOf(st);
  return d == null ? 0 : Math.floor((d - RULES.provDanger.plain) / RULES.provDanger.rankEvery);
};
/** Most prowlers at once: by danger, else `RULES.prowlers.max`. */
export function prowlerMax(st) {
  const d = dangerOf(st);
  return d == null ? RULES.prowlers.max : Math.round(RULES.provDanger.prowlers[0] + RULES.provDanger.prowlers[1] * d);
}
/** How much faster things spawn at this danger: 1 at `plain` and with no danger. */
export function spawnRate(st) {
  const d = dangerOf(st);
  const S = RULES.provDanger.spawn;
  return d == null ? 1 : Math.max(S.lo, Math.min(S.hi, 1 + (d - RULES.provDanger.plain) * S.per));
}
/** The province economy's mean prosperity and order (villages and the town), or null without an economy. */
export function econMeans(st) {
  const nodes = st && st.econ && Array.isArray(st.econ.nodes) ? st.econ.nodes : [];
  if (!nodes.length) return null;
  let p = 0, o = 0;
  for (const n of nodes) {
    p += num(n.prosper);
    o += num(n.order);
  }
  return { p: p / nodes.length, o: o / nodes.length };
}
const round3d = (n) => Math.round(num(n) * 1000) / 1000;
/**
 * The province's danger now: the danger it was drawn with (`danger0`), the economy's steps since
 * the first day (`econ0` holds the means then) and the heat of what was done in it. Sets `st.province.danger`. A
 * province with no danger is left alone.
 */
export function settleDanger(st) {
  const pv = st && st.province;
  if (!pv || !Number.isFinite(pv.danger)) return null;
  const D = RULES.provDanger;
  if (!Number.isFinite(pv.danger0)) pv.danger0 = Math.max(1, Math.min(10, Math.round(pv.danger)));
  const now = econMeans(st);
  if (now && !(pv.econ0 && Number.isFinite(pv.econ0.p) && Number.isFinite(pv.econ0.o))) pv.econ0 = { p: round3d(now.p), o: round3d(now.o) };
  const R = RULES.econ.drift;
  // past both the first day's mean and the economy's rest point, else nothing
  const past = (start, rest, v) => (v < Math.min(start, rest) ? Math.min(start, rest) - v : v > Math.max(start, rest) ? Math.max(start, rest) - v : 0);
  const econ = now && pv.econ0 ? past(pv.econ0.p, R.prosper.base, now.p) / D.econ.prosper + past(pv.econ0.o, R.order.base, now.o) / D.econ.order : 0;
  pv.danger = Math.max(1, Math.min(10, Math.round(pv.danger0 + econ + num(pv.heat))));
  return pv.danger;
}
/** Something happened that makes the province more (or less) dangerous: `k` is a key of `RULES.provDanger.heat`. */
export function stirDanger(st, k) {
  const pv = st && st.province;
  if (!pv || !Number.isFinite(pv.danger)) return;
  const H = RULES.provDanger.heat;
  pv.heat = round3d(Math.max(-H.max, Math.min(H.max, num(pv.heat) + num(H[k]))));
  settleDanger(st);
}
/** Once a day: the heat fades and danger is read again from the economy and the heat. */
export function dangerDay(st) {
  const pv = st && st.province;
  if (!pv || !Number.isFinite(pv.danger)) return;
  if (pv.heat) {
    pv.heat = round3d(num(pv.heat) * (1 - RULES.provDanger.heat.fade));
    if (Math.abs(pv.heat) < 0.01) delete pv.heat;
  }
  settleDanger(st);
}
/** A lord's guard may sweep a lair near a castle or fortress; one a day at most. */
export function sweepDay(st, events) {
  if (dangerOf(st) == null || !(st.lairs || []).length) return;
  const W = RULES.provDanger.sweep;
  const day = Math.floor(st.clock.t / 1440);
  if (rng(st.seed, "sweep", day)() >= W.chance * (dangerOf(st) / RULES.provDanger.plain)) return;
  const seats = st.places.filter((p) => p.kind === "castle" || p.kind === "fortress");
  const near = st.lairs.filter((l) => !(st.pause && st.pause.lair === l.id) && seats.some((p) => cheb([p.x, p.y], [l.x, l.y]) <= W.range) && !st.guild.board.some((c) => c.kind === "remove" && c.lairId === l.id && c.taken && !c.done));
  if (!near.length) return;
  const l = near[Math.floor(rng(st.seed, "sweep-pick", day)() * near.length)];
  st.lairs = st.lairs.filter((x) => x.id !== l.id);
  st.raids = (st.raids || []).filter((r) => r.lair !== l.id);
  st.guild.board = st.guild.board.filter((c) => !(c.kind === "remove" && c.lairId === l.id && !c.taken));
  stirDanger(st, "swept");
  if (l.found) emit(st, events, { k: "lairswept", a: l.id });
}
// The rank of a lair at a cell: the farther from the guild's town, the harder; a dangerous province is harder everywhere.
function lairRank(st, at) {
  const L = RULES.lairs;
  const town = placeById(st, st.guild.place) || st.places.find((p) => p.kind === "town");
  const d = town ? cheb(at, [town.x, town.y]) : 0;
  return clamp(Math.floor((d - L.fromTown) / L.rankStep) + dangerRanks(st), 0, lairRankCap(st));
}
// Puts a lair at a cell (the rank by distance unless given) and returns it.
function addLair(st, at, ri, found) {
  st.lairSeq = (st.lairSeq || 0) + 1;
  const rank = ri == null ? lairRank(st, at) : ri;
  const lair = { id: `l${st.lairSeq}`, x: at[0], y: at[1], ri: rank, foe: lairFoe(st, rank, 1000 + st.lairSeq), found: !!found, cd: 0 };
  if (!Array.isArray(st.lairs)) st.lairs = [];
  st.lairs.push(lair);
  return lair;
}
// A new lair grows somewhere, or none when the map has no room.
function growLair(st, grid) {
  const at = lairCell(st, grid, rng(st.seed, "lair-cell", (st.lairSeq || 0) + 1));
  return at ? addLair(st, at, null, false) : null;
}
// The lairs of a new world, and of an old one that has none yet. Seeded by the world's own seed, so a reload puts them in the
// same places; nothing else's dice move.
export function ensureLairs(st, grid) {
  if (Array.isArray(st.lairs)) return;
  st.lairs = [];
  st.lairSeq = st.lairSeq || 0; // a province drawn on a crossing goes on from the world's count
  st.lairNext = null;
  for (let i = 0; i < lairCount(st); i++) growLair(st, grid);
}
// One lair a day at most, once a lair has fallen and its days have passed.
function lairsDay(st, grid) {
  ensureLairs(st, grid);
  const L = RULES.lairs;
  if (st.lairs.length >= lairCount(st)) {
    st.lairNext = null;
    return;
  }
  const t = st.clock.t;
  // a dangerous province grows its lairs back sooner
  if (st.lairNext == null) st.lairNext = t + Math.round((between(rng(st.seed, "lair-grow", st.lairSeq || 0), L.growDays[0], L.growDays[1]) * 1440) / spawnRate(st));
  if (t >= st.lairNext) {
    growLair(st, grid);
    st.lairNext = null;
  }
}
// What a lair's stash holds, for the rank: coins, XP and perhaps an item. Seeded by the lair, so a reload pays the same.
function lairSpoils(st, l) {
  const L = RULES.lairs;
  const r = rng(st.seed, "lair-stash", l.id);
  const n = l.ri + 1;
  return { coins: between(r, L.stash[0], L.stash[1]) * n, xp: L.xp * n, item: r() < L.itemChance };
}
// The party has beaten a lair: the stash is paid, the lair leaves the map and its days start. The contracts that named it
// are done when taken, and drop off the board when not.
function clearLair(st, events, l, spoils) {
  st.lairs = st.lairs.filter((x) => x.id !== l.id);
  stirDanger(st, "lairdone");
  awardXp(st, events, spoils.xp, "lair");
  if (spoils.item) grantItem(st, events, rollItem(st, { id: l.id, rank: RULES.ranks[Math.min(l.ri, RULES.ranks.length - 1)] }));
  emit(st, events, { k: "lairdone", a: l.id, n: spoils.coins });
  for (const c of st.guild.board.filter((x) => x.kind === "remove" && x.lairId === l.id && !x.done)) {
    if (c.taken) finishContract(st, events, c);
    else st.guild.board = st.guild.board.filter((x) => x.id !== c.id);
  }
}
export function takeContract(st, id) {
  if (st.dead) return { ok: false, error: "dead" };
  const c = st.guild.board.find((x) => x.id === id);
  if (!c) return { ok: false, error: "no such contract" };
  const town = placeById(st, st.guild.place);
  if (cheb(st.party.at, [town.x, town.y]) > 0) return { ok: false, error: "not_here" };
  if (c.done) return { ok: false, error: "done" };
  if (c.taken) return { ok: false, error: "taken" };
  if (st.party.active.length >= RULES.maxActive) return { ok: false, error: "too_many" };
  c.taken = true;
  st.party.active.push(c.id);
  // Name your price: the first contract taken while it lasts pays more, and the word is spent on it
  if (fxOn(st, "name_your_price")) {
    c.priced = 1;
    delete st.party.perkFx.name_your_price;
  }
  const events = [];
  // the lair a contract names is marked on the map from now on
  const named = c.kind === "remove" && c.lairId ? lairById(st, c.lairId) : null;
  if (named) named.found = true;
  // a scout's place that the guild has marked: it is on the map from now on, and found as it would be on the road
  const place = c.kind === "scout" && c.hint && c.hint.k === "exact" ? placeById(st, c.target) : null;
  if (place && !place.found) {
    place.found = true;
    emit(st, events, { k: "found", a: place.id });
    awardXp(st, events, foundXp(place), "found");
  }
  return { ok: true, events };
}
export function dropContract(st, id) {
  const c = st.guild.board.find((x) => x.id === id);
  if (!c || !c.taken) return { ok: false, error: "not taken" };
  c.taken = false;
  st.party.active = st.party.active.filter((x) => x !== id);
  deedTo(st, roleHolder(st, "guildmaster"), "broke_promise");
  return { ok: true };
}
function finishContract(st, events, c) {
  if (c.done) return;
  c.done = true;
  c.taken = false;
  st.party.pts += 1;
  st.party.active = st.party.active.filter((x) => x !== c.id);
  emit(st, events, { k: "done", a: c.id, n: c.reward });
  jobWithMates(st, events);
  deedTo(st, roleHolder(st, "guildmaster"), "kept_promise");
  if (c.kind === "clear" || c.kind === "remove" || c.kind === "hunt") deedTo(st, headOf(st, c.target), "cared_for_kin");
  awardXp(st, events, contractXp(c), "contract");
}
function addDebt(st, c, amount, days, chance) {
  if (st.debts.length >= RULES.debtsMax) return false;
  const target = c.kind === "scout" ? st.guild.place : c.target;
  st.debts.push({ id: c.id, place: target, amount, due: st.clock.t + days * 1440, chance, defaulted: false });
  return true;
}
function payContract(st, events, c) {
  let pay = c.pay || { kind: "coins", coins: contractCoins("coins", c.reward) };
  const spec = PAY_KINDS.find((k) => k.kind === pay.kind) || PAY_KINDS[0];
  if (!spec.grant(st, events, c)) pay = { kind: "coins", coins: contractCoins("coins", c.reward) };
  // Name your price: a contract priced when taken, or the first one paid while the word lasts, pays `priceShare`
  if (!c.priced && fxOn(st, "name_your_price")) {
    c.priced = 1;
    delete st.party.perkFx.name_your_price;
  }
  if (c.priced) pay = { ...pay, coins: Math.round(pay.coins * RULES.worldActive.priceShare) };
  money(st, "in", "contract", pay.coins);
  emit(st, events, { k: "contractpay", a: c.id, n: pay.coins });
  shareOut(st, events, pay.coins);
  st.guild.board = st.guild.board.filter((x) => x.id !== c.id);
}
function collectDebts(st, place, events) {
  for (const debt of st.debts) if (debt.place === place && !debt.defaulted && debt.due <= st.clock.t) {
    if (rng(st.seed, "debt", debt.id)() < debt.chance) {
      money(st, "in", "debt", debt.amount);
      emit(st, events, { k: "debtpaid", a: debt.id, n: debt.amount });
      debt.paid = true;
    } else { debt.defaulted = true; emit(st, events, { k: "debtdefault", a: debt.id }); }
  }
  st.debts = st.debts.filter((d) => !d.paid);
}
function turnIn(st, events) {
  for (const c of st.guild.board.filter((x) => x.done && !x.refused)) {
    markSkill(st, events, "haggling");
    if (rng(st.seed, "refusal", c.id)() < RULES.refusalChance) {
      c.refused = pick(rng(st.seed, "refusal-reason", c.id), ["gone", "broke", "dispute"]);
      emit(st, events, { k: "refused", a: c.id });
    } else payContract(st, events, c);
  }
  endTrials(st, events);
}
// What the three answers to a refused payment would give: the page shows these, `settleContract` pays them. `press` is
// the chance that the dice carry it; `place` is where an IOU is collected, once `days` have passed.
export function settleTerms(st, c) {
  const mod = checkMod(st.party.sheet, "haggling");
  let wins = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b + mod >= RULES.pressTarget) wins++;
  return {
    half: Math.ceil(c.reward * (partyHasPerk(st, "silver_tongue") ? RULES.perk.silverShare : 0.5)),
    press: wins / 36,
    iou: Math.round(c.reward * RULES.disputeFactor),
    days: RULES.disputeDays,
    place: c.kind === "scout" ? st.guild.place : c.target,
    room: st.debts.length < RULES.debtsMax,
  };
}
export function settleContract(st, id, choice) {
  if (st.dead) return { ok: false, error: "dead" };
  const town = placeById(st, st.guild.place);
  if (cheb(st.party.at, [town.x, town.y]) !== 0) return { ok: false, error: "not_here" };
  const c = st.guild.board.find((x) => x.id === id && x.done && x.refused);
  if (!c) return { ok: false, error: "no_refusal" };
  if (!["half", "press", "leave"].includes(choice)) return { ok: false, error: "bad choice" };
  const events = [];
  let roll = null;
  if (choice === "leave") {
    if (!addDebt(st, c, settleTerms(st, c).iou, RULES.disputeDays, RULES.disputeChance)) return { ok: false, error: "debt_full" };
    st.guild.board = st.guild.board.filter((x) => x.id !== c.id);
    emit(st, events, { k: "debtleft", a: c.id });
  } else if (choice === "half") {
    const amount = settleTerms(st, c).half;
    money(st, "in", "contract", amount);
    st.guild.board = st.guild.board.filter((x) => x.id !== c.id);
    emit(st, events, { k: "contractpay", a: c.id, n: amount });
    shareOut(st, events, amount);
  } else {
    const dice = [];
    const total = roll2d6(st, "settle", dice) + checkMod(st.party.sheet, "haggling");
    roll = rollOf("press", dice, total, RULES.pressTarget);
    markSkill(st, events, "haggling");
    if (total >= RULES.pressTarget) payContract(st, events, c);
    else { st.guild.board = st.guild.board.filter((x) => x.id !== c.id); emit(st, events, { k: "presslost", a: c.id }); }
  }
  return { ok: true, events, ...(roll ? { roll } : {}) };
}

// ---------- travel ----------
function pathfinderStepCost(grid, from, to) {
  const cost = stepCost(grid, from, to);
  const road = isRoad(grid, to[0], to[1]) || riverData(grid).crossings.get(to[1] * grid.w + to[0]) === "bridge";
  return road ? cost : Math.max(1, Math.round(cost / RULES.pathfinderSpeed));
}
export function partyStepCost(st, grid, from, to) {
  const cost = partyHasPerk(st, "pathfinder") ? pathfinderStepCost(grid, from, to) : stepCost(grid, from, to);
  return cartLoaded(st) ? Math.round(cost * RULES.econ.lot.cart.slow) : cost; // a loaded cart
}
export const planPath = (st, grid, to) => findPath(grid, st.party.at, to, (x, y) => isSeen(st, x, y), partyHasPerk(st, "pathfinder") || cartLoaded(st) ? (a, b) => partyStepCost(st, grid, a, b) : null);
// Set the party walking to a cell. Minutes are a daytime estimate; keep progress when the first step is the same.
export function travelTo(st, grid, x, y) {
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  if (st.party.collapsed) return { ok: false, error: "collapsed" };
  const f = planPath(st, grid, [x, y]);
  if (!f) return { ok: false, error: "unreachable" };
  const p = st.party;
  endRest(st);
  const same = p.path.length && f.path.length && p.path[0][0] === f.path[0][0] && p.path[0][1] === f.path[0][1];
  if (!same) p.leg = 0;
  p.path = f.path.slice(0, RULES.pathMax);
  const at = placeAtCell(st, x, y);
  p.dest = f.path.length ? { x, y, place: at && at.found ? at.id : null } : null;
  return { ok: true, minutes: f.minutes, steps: f.path.length };
}
export function stopParty(st) {
  st.party.path = [];
  st.party.dest = null;
  st.party.leg = 0;
}
// One hour of rest heals hpMax / RULES.restHours[kind] of the bar. `units` carries the part of a point that is not whole
// yet (in 1/restHours points), so the sum is exact and does not depend on how the clock is chunked.
function healHour(p, rest, st) {
  const has = (id) => (st ? partyHasPerk(st, id) : hasPerk(p.sheet, id));
  const kind = rest.kind === "camp" && has("hardy") ? "inn" : rest.kind;
  const base = RULES.restHours[kind] || RULES.restHours.camp;
  // Endurance shortens the hours a full bar takes (section 1), 4% a point from the start value
  const end = 1 - RULES.sheet.restEnd * (attrNow(p.sheet, "end") - RULES.sheet.attrStart);
  const per = base * RULES.livingRestMul[p.living?.level || "modest"] * end / (has("herbalist") ? RULES.perk.herbalistSpeed : 1) / (p.hungry ? RULES.food.hungryRest : 1) / (rest.kind === "camp" ? campFx(p).hp : 1);
  // Preserve the fraction from an old save, then use a shared denominator when living level changes.
  if (rest.unitScale !== RULES.restUnitScale) {
    rest.units *= RULES.restUnitScale / (RULES.restHours[rest.kind] || RULES.restHours.camp);
    rest.unitScale = RULES.restUnitScale;
  }
  rest.units += p.hpMax * RULES.restUnitScale / per;
  const whole = Math.floor(rest.units / RULES.restUnitScale);
  rest.units -= whole * RULES.restUnitScale;
  p.hp = Math.min(p.hpMax, p.hp + whole);
}
const staminaOf = (p) => (Number.isFinite(p.stamina) ? p.stamina : RULES.stamina.max);
// An hour of rest brings back RULES.stamina.max / restHours of the bar (the Hardy perk makes a camp as good as an inn);
// hunger halves it. Waking early keeps what was earned, since nothing is paid back.
function restStamina(p, rest, st) {
  const K = RULES.stamina;
  const kind = rest.kind === "camp" && (st ? partyHasPerk(st, "hardy") : hasPerk(p.sheet, "hardy")) ? "inn" : rest.kind;
  p.stamina = Math.min(K.max, staminaOf(p) + K.max / (K.restHours[kind] || K.restHours.camp) * (p.hungry ? RULES.food.hungryRest : 1) * (rest.kind === "camp" ? campFx(p).sta : 1));
  recovered(p);
}
// Strength coming back, by a rest, a stew or standing about: the warnings and the collapse are over once it is.
function recovered(p) {
  if (p.stamina > RULES.stamina.warn) p.tired = 0;
  if (p.stamina >= 0) p.over = 0;
  if (p.stamina > 0) p.collapsed = false;
}
// The rest is over (its end, waking early, or setting out): a fed one that filled the bar leaves the party well rested.
function endRest(st) {
  const p = st.party, rest = p.rest;
  if (!rest) return;
  const fedWell = rest.kind === "camp" ? !!rest.supper?.ok : !p.hungry;
  p.rested = fedWell && staminaOf(p) >= RULES.stamina.restedAt * RULES.stamina.max;
  p.rest = null;
}
// One substep of marching: stamina drains by the world minutes walked, the same at every playback speed. Night and
// hunger cost more, a good night less. The warning comes once at `warn`, the spent line once at zero; neither stops the
// party. Past zero the companions lose trust step by step, and at -max the party can go no further.
function wearOut(st, at, events) {
  const p = st.party, K = RULES.stamina;
  p.stamina = Math.max(-K.max, staminaOf(p) - K.walkHour * RULES.substep / 60 * (nightAt(at) ? K.nightMul : 1) * (p.hungry ? K.hungryMul : p.rested ? K.restedMul : 1));
  if (p.stamina <= 0) p.rested = false;
  if (p.stamina <= 0 && (p.tired || 0) < 2) {
    p.tired = 2;
    events.push({ t: st.clock.t, k: "spent" }); // a sign for the screen only: the journal keeps what happened, not each warning
  } else if (p.stamina <= K.warn && !p.tired) {
    p.tired = 1;
    events.push({ t: st.clock.t, k: "tired", n: Math.round(p.stamina) });
  }
  // the sum of many substeps may fall a hair short of a step
  const step = Math.floor((-p.stamina + 1e-6) / K.overStep);
  while ((p.over || 0) < step) {
    p.over = (p.over || 0) + 1;
    const along = (p.mates || []).filter((m) => m.away == null).map((m) => personById(st, m.id)).filter((x) => x && x.soul);
    for (const x of along) {
      const bond = x.bond || (x.bond = bondFrom(x.soul));
      bond.trust = clamp(bond.trust - K.overTrust, RULES.soul.bondMin, RULES.soul.bondMax);
    }
    if (along.length) emit(st, events, { k: "overmarch", n: p.over * K.overStep });
  }
  if (p.stamina <= -K.max + 1e-6 && !p.collapsed) {
    p.stamina = -K.max;
    p.collapsed = true;
    stopParty(st);
    emit(st, events, { k: "collapsed" });
  }
}
// A meal at a settlement's table (the weekly living pays it) clears hunger; on the road hunger comes by itself after
// `food.starveHours` without one.
// On the road the party eats a day of rations `rations.every` hours after its last meal (see `eatDay`).
function mealClock(st, events) {
  const p = st.party;
  if (!Number.isFinite(p.ate)) p.ate = st.clock.t;
  const here = placeAtCell(st, p.at[0], p.at[1]);
  if (here && here.kind in RULES.inn) {
    p.ate = st.clock.t;
    p.hungry = false;
  } else if (st.clock.t - p.ate >= RULES.rations.every * 60) {
    eatDay(st, events);
  } else if (!p.hungry && st.clock.t - p.ate > RULES.food.starveHours * 60) {
    p.hungry = true;
    emit(st, events, { k: "hungry" });
  }
}
// ---------- party rations (`RULES.rations`) ----------
/** The mouths the rations feed: the hero and every companion travelling with the party. */
export const partyHeads = (st) => 1 + (st.party.mates || []).filter((m) => m.away == null).length;
/** Rations the party carries now (an old save has none). */
export const rationsOf = (st) => Math.max(0, Math.floor(num(st.party.rations)));
/** How many rations the party can carry: so many a person, more with a cart. */
export const rationCap = (st) => RULES.rations.perHead * partyHeads(st) + (st.party.cargo && st.party.cargo.cart ? RULES.rations.cart : 0);
/** Whole days of food the party carries: its rations and the Provisions items of the bag, per person. */
export const rationDays = (st) => Math.floor((rationsOf(st) + carried(st.party.kit).filter((i) => i.base === "provisions").length) / partyHeads(st));
// Eat `n` meals: rations first, then Provisions items of the bag (one each). Returns how many were eaten.
function drawRations(st, n) {
  const p = st.party;
  const fromStock = Math.min(n, rationsOf(st));
  p.rations = rationsOf(st) - fromStock;
  let got = fromStock;
  while (got < n) {
    const it = carried(p.kit).find((i) => i.base === "provisions");
    const f = it && findItem(p.kit, it.id);
    if (!f) break;
    takeOut(p.kit, f);
    got++;
  }
  return got;
}
// A day's food for the whole party, on the road or at a camp supper. All fed: the party is fed. Short: what is left is
// eaten, the party goes hungry and the companions grumble. Either way the meal clock starts again, so a short day is
// tried once, not every hour.
function eatDay(st, events) {
  const p = st.party, heads = partyHeads(st);
  const got = drawRations(st, heads);
  p.ate = st.clock.t;
  if (got >= heads) {
    p.hungry = false;
    if (rationDays(st) < RULES.rations.low) emit(st, events, { k: "rationslow", n: rationDays(st) });
    return true;
  }
  if (!p.hungry) emit(st, events, { k: "hungry", b: "rations" });
  p.hungry = true;
  for (const m of p.mates || []) if (m.away == null) deed(st, m.id, "went_hungry");
  return false;
}
/** Buy rations at the inn or tavern of the settlement the party stands in, at `RULES.rations.price` each, up to what the
 *  party can carry. `n` is clamped to that room and to the purse. */
export function buyRations(st, n) {
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  const at = placeAtCell(st, st.party.at[0], st.party.at[1]);
  if (!at || !(at.kind in RULES.inn)) return { ok: false, error: "not_here" };
  const want = Math.max(0, Math.floor(num(n)));
  if (!want) return { ok: false, error: "bad_count" };
  const room = rationCap(st) - rationsOf(st);
  if (room <= 0) return { ok: false, error: "rations_full" };
  const price = RULES.rations.price;
  const count = Math.min(want, room, Math.floor(st.party.purse / price));
  if (count <= 0) return { ok: false, error: "no_coins" };
  money(st, "out", "food", count * price);
  st.party.rations = rationsOf(st) + count;
  const events = [];
  emit(st, events, { k: "rations", b: String(count), n: count * price }); // a log line keeps `a`-`c` and `n` only
  return { ok: true, events, bought: count };
}
// ---------- odd jobs in a settlement (`RULES.work`) ----------
export const WORK_JOBS = Object.keys(RULES.work.jobs);
const workMod = (st, job, ask) => skillRank(st.party.sheet, RULES.work.jobs[job]) + (ask ? RULES.work.ask.mod + skillRank(st.party.sheet, "haggling") : 0);
const workPay = (band, ask) => (RULES.work.pay[band] || [0, 0]).map((n) => Math.round(n * (ask ? RULES.work.ask.times : 1)));
/** What a stint of `job` offers here and now: the skill it trains, the hours, the pay of each band and the odds of each,
 *  plain and when asking for more; `ready` false with `why` (the error `work` would give) when it cannot be taken. */
export function workOffer(st, job) {
  if (!WORK_JOBS.includes(job)) return null;
  const skill = RULES.work.jobs[job];
  const side = (ask) => ({ mod: workMod(st, job, ask), odds: bandOdds(workMod(st, job, ask)), pay: Object.fromEntries(Object.keys(RULES.work.pay).map((b) => [b, workPay(b, ask)])) });
  const why = workBlock(st);
  return { job, skill, hours: RULES.work.hours, plain: side(false), ask: side(true), ready: !why, ...(why ? { why } : {}) };
}
// Why no stint can start now, or null.
function workBlock(st) {
  if (st.dead) return "dead";
  if (st.pause) return "paused_by_event";
  const p = st.party;
  if (p.path.length || p.dest || p.rest) return "busy";
  const at = placeAtCell(st, p.at[0], p.at[1]);
  if (!at || !(at.kind in RULES.inn)) return "not_here";
  const now = clockOf(st.clock.t);
  if (p.worked != null && num(p.worked) === now.day) return "worked_today";
  if (now.hour < RULES.work.open[0] || now.hour > RULES.work.open[1]) return "closed";
  return null;
}
/** Work a stint of `job` in the town or village where the party stands; `ask`: ask for more pay. The hours pass on a
 *  copy, as a lesson does: an encounter on the way pays nothing and keeps the day free. */
export function work(st, grid, job, ask) {
  if (!WORK_JOBS.includes(job)) return { ok: false, error: "bad_job" };
  const why = workBlock(st);
  if (why) return { ok: false, error: why };
  const day = clockOf(st.clock.t).day, start = st.clock.t;
  const copy = JSON.parse(JSON.stringify(st));
  const events = [];
  let left = RULES.work.hours * 60;
  while (left > 0) {
    const out = advance(copy, grid, Math.min(left, RULES.maxAdvance));
    events.push(...out.events);
    left -= out.used;
    if (out.pause || out.used === 0) return { ok: false, error: "work_interrupted" };
  }
  const dice = [];
  const total = roll2d6(copy, "work", dice) + workMod(st, job, !!ask);
  const band = bandOf(total);
  const [lo, hi] = workPay(band, !!ask);
  const coins = band === "miss" ? 0 : between(rng(copy.seed, "work-pay", start), lo, hi);
  if (coins) money(copy, "in", "work", coins);
  copy.party.worked = day;
  markSkill(copy, events, RULES.work.jobs[job]);
  if (ask) markSkill(copy, events, "haggling");
  emit(copy, events, { k: "work", a: job, b: band, c: ask ? "ask" : "", n: coins });
  for (const k of Object.keys(st)) delete st[k];
  Object.assign(st, copy);
  return { ok: true, events, band, coins, roll: rollOf("work", dice, total, 6) };
}
function fed(st) {
  st.party.hungry = false;
  st.party.ate = st.clock.t;
}
// ---------- the camp jobs (reworked them from laid-out items to people) ----------
export const CAMP_JOBS = Object.keys(RULES.camp.jobs);
// Who is at the camp: the hero ("hero") and the companions (their `who`).
export const campPeople = (p) => ["hero", ...(p.mates || []).map((m) => m.who)];
// The jobs as `{ job: who }`, kept honest: a person who is not in the party is dropped, and a person keeps one job only.
export function campJobs(p) {
  const raw = (p.camp && p.camp.jobs) || {};
  const people = new Set(campPeople(p));
  const out = {}, used = new Set();
  for (const job of CAMP_JOBS) {
    if (job === "whetstone" && !p.whetstone) continue; // the wheel is a job only once the party owns one
    const who = raw[job];
    if (typeof who === "string" && people.has(who) && !used.has(who)) {
      out[job] = who;
      used.add(who);
    }
  }
  return out;
}
// Give a job to a person (or free it with `who` = null). A person who had another job leaves it.
export function assignJob(st, job, who) {
  if (st.dead) return { ok: false, error: "dead" };
  if (!CAMP_JOBS.includes(job)) return { ok: false, error: "bad_job" };
  if (job === "whetstone" && who != null && !st.party.whetstone) return { ok: false, error: "no_whetstone" };
  const jobs = campJobs(st.party);
  if (who == null) delete jobs[job];
  else {
    if (!campPeople(st.party).includes(who)) return { ok: false, error: "no_person" };
    for (const other of CAMP_JOBS) if (jobs[other] === who) delete jobs[other];
    jobs[job] = who;
  }
  st.party.camp = { jobs };
  return { ok: true, jobs };
}
// One hour at the whetstone: the most worn weapon worn by the hero or a companion at hand, between 0
// and the cap, gets `perHour` of its condition back, never above the cap. A broken one waits for a smith. Returns the
// points given back (0 when nothing needed it); the rest keeps the sum for the morning's line.
export function sharpenHour(st, rest) {
  const S = RULES.camp.jobs.whetstone;
  if (!st.party.whetstone || !campJobs(st.party).whetstone) return 0;
  const kits = [st.party.kit];
  for (const m of st.party.mates || []) {
    if (m.away != null) continue;
    const p = fighterById(st, m.id);
    if (p && p.fighter && p.fighter.kit) kits.push(p.fighter.kit);
  }
  let best = null;
  for (const kit of kits) {
    for (const item of Object.values((kit && kit.worn) || {})) {
      if (!item || !itemOf(item.base) || ITEMS[item.base].slot !== "weapon") continue;
      const c = conditionOf(item);
      if (c <= 0 || c >= S.cap) continue;
      if (!best || c < conditionOf(best)) best = item;
    }
  }
  if (!best) return 0;
  const before = conditionOf(best);
  const after = Math.min(S.cap, Math.round((before + S.perHour) * 10) / 10);
  best.hp = after;
  const gained = Math.round((after - before) * 10) / 10;
  if (rest) rest.whet = Math.round((num(rest.whet) + gained) * 10) / 10;
  return gained;
}
// Buy the party's whetstone from a smith: once, for `camp.jobs.whetstone.price`, through the ledger's
// `shop`; the coins go to his purse. Errors: the trader's `shopBlock`, `no_whetstone_here`, `have_whetstone`, `no_coins`.
export function buyWhetstone(st, traderId) {
  const block = shopBlock(st, traderId);
  if (block) return { ok: false, error: block };
  const S = RULES.camp.jobs.whetstone;
  const p = folkOf(st, traderId);
  if (!S.trades.includes(p.folk.kind)) return { ok: false, error: "no_whetstone_here" };
  if (st.party.whetstone) return { ok: false, error: "have_whetstone" };
  if (st.party.purse < S.price) return { ok: false, error: "no_coins" };
  money(st, "out", "shop", S.price);
  const s = shopState(st, traderId);
  s.cash = Math.min(shopBase(st, traderId) * RULES.shop.cashMax, s.cash + S.price);
  st.party.whetstone = true;
  const events = [];
  emit(st, events, { k: "whetbought", n: S.price });
  return { ok: true, events, price: S.price };
}
// The numbers the jobs give the camp: the share of the roadside chance, and the multipliers of the two bars' recovery.
export function campFx(p) {
  const J = campJobs(p), S = RULES.camp.jobs;
  const fx = { danger: 1, hp: 1, sta: 1 };
  if (J.watch) { fx.danger *= S.watch.danger; fx.sta *= S.watch.sta; }
  if (J.tent) { fx.hp *= S.tent.hp; fx.sta *= S.tent.sta; }
  return fx;
}
const nightAt = (t) => { const hour = clockOf(t).hour; return hour >= RULES.nightStart || hour < RULES.nightEnd; };
// The creature catalogue (its numbers), built in. A creature: its `rank` (F to B, where the
// pack's strength band puts it); `attrs` like a sheet's (the design notes section 1: Might, Agility, Endurance,
// Wits, Presence, Will, 3 the usual man); `armour`, a tier of the party's armour scale (the battle's `RULES.armour`: 1
// cuts 5% of a blow, 3 cuts 15%); `resist`, levels on the battle's damage kinds (`DAMAGE_KINDS` there: cut, pierce, crush
// and the six schools), -1 a weak spot, 1 resists, 2 resists much; and what its body can leave behind
// (`trophy`, bases of ITEMS). `hp` and `atk`, the multipliers on the share of its place in the pack (the battle clamps
// them), come from Endurance and Might (`RULES.beastAttr` a point over or under 3). Every number is a first guess
// measured with `bun scripts/simulate-battle.ts 300 --foes`. The picture of a creature is the atlas pool `beast-<id>`;
// its name is `battle.beast.<id>`. `skills`: what it does in a fight by its nature (the battle's
// `CREATURE_ACTIVES`, or a learned active of BATTLE_ACTIVES), worded in `CREATURE_SKILLS`.
const beast = (rank, [mig, agi, end, wit, pre, wil], armour, resist, trophy, skills = []) => ({
  rank, attrs: { mig, agi, end, wit, pre, wil }, armour, resist, skills,
  hp: Math.round((1 + RULES.beastAttr * (end - 3)) * 1000) / 1000, atk: Math.round((1 + RULES.beastAttr * (mig - 3)) * 1000) / 1000, trophy,
});
export const CREATURES = {
  //                         mig agi end wit pre wil
  wolf: beast("F", [3, 3, 3, 3, 2, 3], 0, { fire: -1 }, ["hide", "fang"], ["pounce"]),
  bear: beast("E", [3, 2, 3, 2, 3, 4], 1, { pierce: 1 }, ["hide", "fang"], ["maul"]),
  boar: beast("F", [3, 3, 3, 1, 2, 4], 0, { pierce: -1 }, ["hide", "fang"], ["gore"]),
  vermin: beast("F", [3, 4, 3, 2, 1, 2], 0, { curses: 1, fire: -1 }, ["fur", "fang"], ["gnaw"]), // Rats and the like leave pelts and teeth
  dead: beast("E", [3, 1, 2, 1, 1, 6], 0, { pierce: 2, crush: -1, fire: -1, curses: 2 }, ["cloth", "fang"], ["grave_touch", "raise"]), // Grave rags and bones
  monster: beast("D", [3, 3, 3, 2, 2, 3], 1, {}, ["fang", "hide", "feathers"], ["maul", "roar"]),
  goblin: beast("F", [2, 5, 1, 4, 2, 1], 0, {}, ["sack", "tableware"], ["stab_and_run"]),
  "goblin-chief": beast("E", [3, 4, 3, 4, 5, 3], 1, {}, ["sack", "jewellery"], ["hold_the_line"]),
  spider: beast("E", [4, 3, 2, 2, 1, 3], 0, { crush: -1, fire: -1, curses: 1 }, ["cloth", "fang"], ["web"]),
  "spider-queen": beast("D", [3, 3, 3, 4, 3, 4], 1, { crush: -1, fire: -1, curses: 1 }, ["cloth", "fang"], ["venom", "web"]),
  orc: beast("D", [5, 3, 4, 2, 3, 3], 1, {}, ["hide", "ore", "fang"], ["whirlwind"]),
  "orc-chief": beast("D", [4, 3, 3, 3, 6, 4], 1, {}, ["ore", "jewellery", "hide"], ["roar", "hold_the_line"]),
  golem: beast("C", [2, 1, 4, 1, 1, 6], 2, { cut: 1, pierce: 1, crush: -1, water: -1, earth: 2, curses: 2 }, ["ore", "gems"], ["slam"]),
  "golem-big": beast("C", [3, 1, 5, 1, 1, 6], 2, { cut: 1, pierce: 1, crush: -1, water: -1, earth: 2, curses: 2 }, ["ore", "gems"], ["slam", "quake"]),
  folk: beast("E", [3, 4, 3, 5, 4, 4], 0, { arcana: 1, curses: 1, fire: -1 }, ["honey", "wool", "feathers"], ["wisp"]),
  "folk-big": beast("D", [4, 3, 5, 6, 6, 5], 0, { arcana: 2, curses: 1, earth: 1, cut: -1 }, ["honey", "wool", "feathers"], ["hex"]),
  mythic: beast("C", [5, 3, 3, 3, 4, 4], 0, { fire: 1, arcana: 1, curses: -1 }, ["fang", "feathers", "hide"], ["maul"]),
  "mythic-big": beast("C", [6, 3, 5, 4, 6, 5], 1, { fire: 1, arcana: 1, curses: -1 }, ["fang", "gems", "hide"], ["fire_breath", "roar"]),
};
// The words of the creatures' skills, for the battle's log and the field book: [en name, uk name, en line, uk line]. An id
// of a learned active (Whirlwind, Hold the line) is worded by `PERKS` instead. test/enemy-skills.test.ts keeps every id
// a creature lists worded and known to the battle.
export const CREATURE_SKILLS = Object.fromEntries(Object.entries({
  pounce: ["Pounce", "Стрибок", "Leaps a cell and bites harder.", "Перестрибує клітинку й кусає сильніше."],
  maul: ["Maul", "Шматування", "A heavy blow that shakes the one it lands on.", "Важкий удар, що лякає того, кого зачепить."],
  gore: ["Gore", "Ікла", "Charges a cell, tusks first, and knocks the target back.", "Кидається на клітинку вперед іклами й відкидає ціль."],
  gnaw: ["Gnaw", "Гризіння", "Chews through armour: a tier less for the rest of the fight.", "Прогризає обладунок: на ступінь менше до кінця бою."],
  grave_touch: ["Grave touch", "Дотик могили", "A cold touch that is a curse, and frightens.", "Холодний дотик — це прокляття, і він лякає."],
  raise: ["Rise again", "Знову встати", "Once a fight, stands a fallen one of its kind up again.", "Раз за бій підводить полеглого свого роду."],
  roar: ["Roar", "Рев", "Everyone within three cells loses heart; a strong Will holds better.", "Усі за три клітинки падають духом; сильна Воля тримає краще."],
  stab_and_run: ["Stab and run", "Вдарити й утекти", "Stabs and darts away out of reach.", "Штрикає й відскакує з-під удару."],
  web: ["Web", "Павутина", "Spits a web up to three cells: the target cannot step on its next turn.", "Плюється павутиною до трьох клітинок: ціль не зрушить наступного ходу."],
  venom: ["Venom", "Отрута", "A poisoned bite: the target loses health for three of its turns.", "Отруйний укус: ціль втрачає здоров'я три свої ходи."],
  slam: ["Slam", "Гуп", "A crushing blow that knocks the target back.", "Дробильний удар, що відкидає ціль."],
  quake: ["Quake", "Струс", "Strikes the ground: everyone beside it takes an earth blow.", "Б'є в землю: усі поруч отримують удар землі."],
  wisp: ["Wisp", "Блукаючий вогник", "A bolt of arcana up to three cells.", "Згусток аркани до трьох клітинок."],
  hex: ["Hex", "Пристріт", "A curse up to three cells that also frightens.", "Прокляття до трьох клітинок, що ще й лякає."],
  fire_breath: ["Fire breath", "Вогняний подих", "Fire on a foe up to two cells away and those beside it; the ground burns.", "Вогонь по ворогу до двох клітинок і тих, хто поруч; земля горить."],
}).map(([id, [en, uk, len, luk]]) => [id, { name: { en, uk }, line: { en: len, uk: luk } }]));
// A pack, the kind of a "beasts" meeting: the many, and the big one that leads them from strength 6.
export const PACKS = {
  wolves: ["wolf", "bear"], boars: ["boar", "boar"], vermin: ["vermin", "vermin"], dead: ["dead", "dead"], monsters: ["monster", "monster"],
  goblins: ["goblin", "goblin-chief"], spiders: ["spider", "spider-queen"], orcs: ["orc", "orc-chief"], golems: ["golem", "golem-big"],
  folk: ["folk", "folk-big"], mythic: ["mythic", "mythic-big"],
};
export const FAMILIES = Object.keys(PACKS);
// What the battle is told about a pack: the two creatures, with the numbers it needs.
export const creaturesOf = (family) => {
  const [many, big] = PACKS[family] || PACKS.wolves;
  const of = (id) => {
    const c = CREATURES[id];
    return { id, hp: c.hp, atk: c.atk, attrs: { ...c.attrs }, armour: c.armour, resist: { ...c.resist }, skills: c.skills.slice() };
  };
  return { many: of(many), big: of(big) };
};
// Its own dice, so adding a family moves nothing else the world rolls.
export function foeFamily(seed, t, strength) {
  const F = RULES.family;
  const r = rng(seed, "family", t);
  if (nightAt(t) && r() < F.dead) return "dead";
  const open = Object.entries(F.packs).filter(([, [from, to]]) => strength >= from && strength <= to);
  let x = r() * open.reduce((n, [, p]) => n + p[2], 0);
  for (const [id, p] of open) if ((x -= p[2]) < 0) return id;
  return "wolves";
}
// the families that are animals: meat for a hunter, and the beast lore perk
const ANIMALS = ["wolves", "boars", "vermin"];
// ---------- the field book: creatures ----------
// The player's book of what the party has learned; this is its Creatures section (holds the whole book). Code
// alone writes it, from fights: an entry opens when the party first meets a creature, and more of it opens with wins.
// Kept in `st.field.creatures`, one record per creature id: `met` (the time of the first meeting), `fights`, `wins`,
// `ground` (terrain letters it was met on; "d" for a dungeon), `day` and `night` (meetings by the clock), `lo` and `hi`
// (the fewest and the most of it seen at once). Nothing from it goes into a prompt.
export const BOOK_LEVELS = ["met", "known", "studied", "full"];
const bookTier = (rank) => (["F", "E"].includes(rank) ? "low" : ["D", "C"].includes(rank) ? "mid" : "high");
// The wins each level needs for this creature and this sheet: [0, known, studied, full].
export function bookNeeds(id, sheet) {
  const B = RULES.book;
  const c = CREATURES[id];
  const cut = Math.floor(skillRank(sheet, "bestiary") / B.skillStep) * B.skillCut;
  return [0, ...B.wins[bookTier(c ? c.rank : "F")].map((n) => Math.max(1, n - cut))];
}
// The level of a creature in the book: -1 not met, then the index in BOOK_LEVELS.
export function bookLevel(st, id) {
  const e = st.field && st.field.creatures && st.field.creatures[id];
  if (!e || e.met == null) return -1;
  const need = bookNeeds(id, st.party.sheet);
  let lv = 0;
  for (let i = 1; i < need.length; i++) if (e.wins >= need[i]) lv = i;
  return lv;
}
// The creatures whose entry is full: the party deals them more damage on the board (the battle's `party.known`).
export const bookFull = (st) => Object.keys(CREATURES).filter((id) => bookLevel(st, id) === BOOK_LEVELS.length - 1);
// Who is in a fight with a pack, and how many of each, as the battle builds it (plugins/battle, `smallFigures` and
// `beastFigures`): a small group (`count`) is the many alone; a full pack is three or four of the many and, from strength
// 6, its big one. The quick fight counts the same.
export function packIn(family, strength, count) {
  const [many, big] = PACKS[family] || PACKS.wolves;
  if (count) return [[many, Math.round(clamp(count, 1, 3))]];
  const str = clamp(strength || 4, 1, 12);
  if (str < 6) return [[many, str <= 4 ? 3 : 4]];
  return many === big ? [[many, 4]] : [[many, 3], [big, 1]];
}
function bookOf(st) {
  if (!st.field || typeof st.field !== "object") st.field = {};
  if (!st.field.creatures || typeof st.field.creatures !== "object") st.field.creatures = {};
  return st.field.creatures;
}
// A meeting with a pack, written into the book. `m`: { family, strength, count, t, ground (a terrain letter, "d" for a
// dungeon), won, seen (the battle's `outcomeOf`: creature id -> the skills it was seen using) }. The skills seen are kept
// in the entry (`skills`), only those the creature has. A fled meeting still opens the entry; only a won fight counts toward the levels. Returns the
// creatures whose level rose, with the new level, for the screen.
export function noteMeeting(st, m) {
  const book = bookOf(st);
  const t = clamp(m.t, 0, 1e8);
  const ground = typeof m.ground === "string" && /^[.fhsm^wd]$/.test(m.ground) ? m.ground : null;
  const rose = [];
  for (const [id, n] of packIn(FAMILIES.includes(m.family) ? m.family : "wolves", m.strength, m.count)) {
    const before = bookLevel(st, id);
    const e = book[id] || (book[id] = { met: t, fights: 0, wins: 0, ground: [], day: 0, night: 0, lo: n, hi: n });
    e.fights += 1;
    if (m.won) e.wins += 1;
    if (ground && !e.ground.includes(ground) && e.ground.length < RULES.book.groundMax) e.ground.push(ground);
    if (ground !== "d") e[nightAt(t) ? "night" : "day"] += 1;
    e.lo = Math.min(e.lo, n);
    e.hi = Math.max(e.hi, n);
    const saw = m.seen && typeof m.seen === "object" && Array.isArray(m.seen[id]) ? m.seen[id] : [];
    for (const s of saw) if (CREATURES[id].skills.includes(s) && !(e.skills || []).includes(s)) e.skills = [...(e.skills || []), s];
    const after = bookLevel(st, id);
    if (after > before) rose.push({ id, level: BOOK_LEVELS[after] });
  }
  return rose;
}
// ---------- titles ----------
// A figure earns titles from what it has done (the design notes). Code counts the deeds and reads the titles from
// the counts alone: no title is stored, so a page cannot forge one, and a title ends by itself once its deed no longer
// holds. The counts (`feats`) live on the party for the hero and on a guild fighter's record (`fighter.feats`) for a
// companion: the fights (won, lost, fled and what kind of win), the kinds beaten (`slain`), the foes met (`met`), and
// for the hero alone the talks (talks, persuaded, rebuffed, charmed, `tone`) and a closed list of journal events (`ev`).
// One row a title: [id, group, who, earn, world effects, battle effects, en, uk]. `who`: h the hero, c a companion, f a
// band's leader, b a beast leader, n a named monster. `earn`: terms that must all hold, "counter op value" (op >=, <=,
// > or <; value a number or "counter*k"), a counter being a path in the counts (won, ev.hungry, tone.warm). A foe's
// title has no terms: a battle draws it. World effects: `vibe` (a talk's opening), `flee` (a flight's roll), `persuade`
// (a check), `loot` (a share more of a won purse), `buy` and `sell` (shop price shares). The battle effects are a copy
// in the battle plugin (`TITLE_EFFECTS`; test/titles.test.ts keeps them equal).
const TITLE_ROWS = [
  ["blooded", "arms", "hc", "won>=1", {}, {morale: 2}, "the Blooded", "Обстріляний"],
  ["seasoned", "arms", "hc", "won>=10", {}, {hit: 2}, "the Seasoned", "Бувалець"],
  ["unbroken", "arms", "hc", "won>=10 fled<=0", {flee: -1}, {morale: 10}, "the Unbroken", "Незламний"],
  ["veteran", "arms", "hc", "won>=30", {}, {morale: 5, init: -1}, "the Veteran", "Ветеран"],
  ["warhorse", "arms", "hc", "won>=60", {}, {hit: 3, morale: 5, init: -1}, "the Old Warhorse", "Бойовий кінь"],
  ["old_wolf", "arms", "hc", "won>=100", {vibe: 0.25}, {hit: 5, morale: 5, init: -2}, "the Old Wolf", "Старий вовк"],
  ["scarred", "arms", "hcfb", "lost>=5", {vibe: -0.25}, {hp: 1.1}, "the Scarred", "Порубаний"],
  ["coward", "arms", "hc", "fled>=5 fled>won*0.5", {flee: 1, vibe: -0.5}, {morale: -10}, "the Coward", "Боягуз"],
  ["fast_legs", "arms", "hc", "fled>=15", {flee: 2}, {morale: -5, init: 1}, "Fast-legs", "Прудконогий"],
  ["flawless", "arms", "hc", "clean>=10", {}, {morale: 5}, "the Unscratched", "Без подряпини"],
  ["by_a_hair", "arms", "h", "close>=5", {}, {morale: 5, hp: 0.95}, "By-a-Hair", "На волосинці"],
  ["survivor", "arms", "h", "close>=15", {}, {hp: 1.05}, "the Survivor", "Живучий"],
  ["deathless", "arms", "h", "ev.downed>=3", {vibe: -0.1}, {hp: 1.1, morale: -5}, "the Death-cheater", "Заговорений"],
  ["night_hunter", "arms", "hc", "night>=10", {}, {init: 1}, "the Night-hunter", "Нічний ловець"],
  ["owl", "arms", "hc", "night>=30", {}, {hit: 2, init: 1}, "the Owl", "Сова"],
  ["giant_feller", "arms", "hc", "big>=5", {}, {hit: 3, dmg: 1.05}, "the Giant-feller", "Велетнебій"],
  ["kingbreaker", "arms", "hc", "big>=20", {vibe: 0.25}, {dmg: 1.05, fear: 2}, "the Breaker of Chiefs", "Ламач ватажків"],
  ["bully", "arms", "hc", "small>=20", {vibe: -0.25}, {fear: 2}, "the Bully", "Задирака"],
  ["on_a_roll", "arms", "hc", "best>=5", {}, {morale: 5}, "On-a-Roll", "На хвилі"],
  ["unstoppable", "arms", "hc", "best>=15", {vibe: 0.1}, {morale: 5, init: 1}, "the Unstoppable", "Невпинний"],
  ["born_loser", "arms", "hc", "lost>=15 lost>won", {flee: 1}, {morale: -5}, "the Born Loser", "Вічний невдаха"],
  ["iron_hide", "arms", "hc", "lost>=25 won>=25", {}, {hp: 1.1, init: -1}, "Iron-hide", "Залізна шкура"],
  ["raid_shield", "arms", "hc", "raids>=3", {vibe: 0.5}, {morale: 5}, "Shield of the Villages", "Щит сіл"],
  ["march_wall", "arms", "hc", "raids>=10", {vibe: 0.5}, {morale: 5, hp: 1.05}, "the Wall of the March", "Стіна Марки"],
  ["lairbreaker", "arms", "hc", "lairs>=3", {}, {dmg: 1.05}, "the Lair-breaker", "Лігволам"],
  ["nest_burner", "arms", "hc", "lairs>=10", {vibe: 0.25}, {dmg: 1.05, fear: 2}, "the Nest-burner", "Палій гнізд"],
  ["bloody_hands", "arms", "hc", "won>=50 clean<=won*0.1", {vibe: -0.25}, {dmg: 1.05, morale: -3}, "Bloody-hands", "Кривавобрук"],
  ["cold_blade", "arms", "hc", "clean>=40", {}, {hit: 3, init: 1}, "the Cold Blade", "Холодне лезо"],
  ["lucky_fool", "arms", "h", "close>=10 lost<=2", {loot: 0.05}, {}, "the Lucky Fool", "Дурню щастить"],
  ["mouse", "arms", "hc", "fled>=10 won<=2", {flee: 2, vibe: -0.25}, {morale: -10}, "the Mouse", "Мишка"],
  ["no_quarter", "arms", "hc", "won>=20 fled<=0 clean>=10", {}, {fear: 3}, "No-Quarter", "Без пощади"],
  ["monster_hunter", "arms", "hc", "named>=1", {vibe: 0.25}, {morale: 3}, "the Monster-hunter", "Мисливець на чудовиськ"],
  ["beast_lord_bane", "arms", "hc", "named>=5", {vibe: 0.5}, {morale: 5, fear: 2}, "the Bane of Beast-lords", "Гроза звірячих владик"],
  ["delver", "deep", "hc", "deep>=10", {}, {init: 1}, "the Delver", "Підземник"],
  ["deep_walker", "deep", "h", "ev.dungdown>=10", {}, {morale: 3}, "the Deep-walker", "Глибинний ходак"],
  ["dungeon_breaker", "deep", "h", "ev.dungclear>=3", {vibe: 0.25}, {hit: 2}, "the Dungeon-breaker", "Підземелля-лам"],
  ["tomb_robber", "deep", "h", "ev.dungloot>=10", {sell: 0.05, vibe: -0.25}, {}, "the Tomb-robber", "Гробокоп"],
  ["trap_foot", "deep", "h", "ev.trapped>=5", {}, {hp: 1.05, init: -1}, "Trap-foot", "Пасткоступ"],
  ["trap_magnet", "deep", "h", "ev.trapped>=15", {vibe: 0.1}, {hp: 1.05, agi: -1}, "the Trap Magnet", "Магніт для пасток"],
  ["spring_sipper", "deep", "h", "ev.springed>=5", {}, {hp: 1.03}, "the Spring-sipper", "Джерельник"],
  ["lair_finder", "deep", "h", "ev.lairfound>=5", {}, {init: 1}, "the Lair-finder", "Нюхач лігв"],
  ["lair_bane", "deep", "h", "ev.lairdone>=5", {vibe: 0.25}, {fear: 2}, "the Bane of Lairs", "Гроза лігв"],
  ["pathfinder", "road", "h", "ev.found>=30", {}, {init: 1}, "the Pathfinder", "Шукач стежок"],
  ["wanderer", "road", "h", "ev.arrive>=100", {vibe: 0.1}, {}, "the Wanderer", "Мандрівник"],
  ["everywhere", "road", "h", "ev.arrive>=300", {vibe: 0.25}, {}, "Seen-Everywhere", "Скрізь бував"],
  ["wildwalker", "road", "h", "ev.camped>=30", {buy: 0.05}, {hp: 1.03}, "the Wildwalker", "Лісовик"],
  ["moss_bed", "road", "h", "ev.camped>=100", {vibe: -0.1}, {hp: 1.05}, "Moss-bed", "Мохова постіль"],
  ["inn_hound", "road", "h", "ev.lodged>=40", {vibe: 0.1}, {init: -1}, "the Inn-hound", "Корчемний пес"],
  ["iron_heels", "road", "h", "ev.overmarch>=10", {vibe: -0.1}, {init: 1}, "Iron-heels", "Залізні п'яти"],
  ["hollow_belly", "road", "h", "ev.hungry>=10", {vibe: -0.1}, {morale: -2, hp: 1.02}, "Hollow-belly", "Пустобрюх"],
  ["wolfs_belly", "road", "h", "ev.hungry>=30", {}, {hp: 1.05, morale: -3}, "Wolf's-belly", "Вовче черево"],
  ["stew_lord", "road", "h", "ev.stew>=20", {vibe: 0.1}, {morale: 2}, "the Stew-lord", "Пан Юшка"],
  ["supper_saint", "road", "h", "ev.supper>=60", {vibe: 0.1}, {morale: 2}, "the Supper-saint", "Святий вечері"],
  ["light_sleeper", "road", "h", "ev.raidnight>=5", {}, {init: 2}, "the Light Sleeper", "Чуйний сон"],
  ["watchman", "road", "h", "ev.watchsaw>=5", {}, {init: 1}, "the Watchman", "Вартовий"],
  ["fell_over", "road", "h", "ev.collapsed>=3", {vibe: -0.1}, {hp: 1.03}, "Fell-over", "Перечапа"],
  ["bog_eater", "road", "h", "ev.stuck>=5", {vibe: -0.1}, {}, "the Bog-eater", "Болотоїд"],
  ["road_friend", "road", "h", "ev.traveller>=20", {vibe: 0.25}, {}, "the Road-friend", "Друг шляху"],
  ["bush_sitter", "road", "h", "ev.hid>=5", {flee: 1}, {morale: -3}, "the Bush-sitter", "Кущосид"],
  ["eel", "road", "h", "ev.slipped>=5", {flee: 1}, {agi: 1, morale: -2}, "the Eel", "Вугор"],
  ["waved_through", "road", "h", "ev.waved>=5", {vibe: 0.1}, {}, "Waved-through", "Свій хлопець"],
  ["thanked", "road", "h", "ev.thanks>=5", {vibe: 0.25}, {}, "the Thanked", "Вдячно згадуваний"],
  ["band_bait", "road", "h", "ev.band>=20", {}, {morale: 3}, "the Band-bait", "Принада для ватаги"],
  ["beast_bait", "road", "h", "ev.beasts>=30", {}, {init: 1}, "Beast-bait", "Звірина принада"],
  ["robber_magnet", "road", "h", "met.robbers>=15", {}, {fear: 1}, "the Robbers' Magnet", "Розбійницький магніт"],
  ["chatterbox", "word", "h", "talks>=100", {persuade: 1, vibe: -0.1}, {}, "the Chatterbox", "Балакун"],
  ["gossip", "word", "h", "talks>=300", {persuade: 1}, {init: -1}, "the Gossip", "Плітка"],
  ["tongue_waggler", "word", "h", "talks>=50 won<=3", {vibe: 0.1}, {morale: -3}, "the Tongue-waggler", "Язиком мелє"],
  ["honey_mouth", "word", "h", "tone.warm>=50", {vibe: 0.25}, {}, "Honey-mouth", "Медоуст"],
  ["sugar_lips", "word", "h", "tone.warm>=150", {vibe: 0.25, persuade: -1}, {}, "Sugar-lips", "Цукрові вуста"],
  ["blunt_log", "word", "h", "tone.honest>=50", {persuade: 1, vibe: -0.1}, {}, "Blunt-as-a-Log", "Прямий як колода"],
  ["truth_teller", "word", "h", "tone.honest>=150", {persuade: 1}, {}, "the Truth-teller", "Правдоруб"],
  ["nosy", "word", "h", "tone.interest>=50", {vibe: 0.1}, {}, "the Nosy", "Цікава Варвара"],
  ["listener", "word", "h", "tone.interest>=150", {vibe: 0.25}, {}, "the Good Listener", "Вдячний слухач"],
  ["boor", "word", "h", "tone.rude>=20", {vibe: -0.5}, {fear: 1}, "the Boor", "Хам"],
  ["thug", "word", "h", "tone.threat>=20", {vibe: -0.5, persuade: 1}, {fear: 3}, "the Thug", "Бандюга"],
  ["dread_voice", "word", "h", "tone.threat>=60", {vibe: -0.5}, {fear: 3}, "Dread-voice", "Страшний голос"],
  ["charmer", "word", "h", "charmed>=10", {persuade: 1}, {}, "the Charmer", "Звабник"],
  ["heart_thief", "word", "h", "charmed>=30", {vibe: 0.25, persuade: 1}, {init: -1}, "the Heart-thief", "Крадій сердець"],
  ["silver_tongue", "word", "h", "persuaded>=15", {persuade: 1}, {}, "Silver-tongue", "Срібний язик"],
  ["golden_tongue", "word", "h", "persuaded>=40", {persuade: 1, vibe: 0.1}, {}, "Golden-tongue", "Золотий язик"],
  ["brick_wall", "word", "h", "rebuffed>=15", {persuade: -1, vibe: 0.25}, {}, "the Brick Wall", "Глуха стіна"],
  ["walking_insult", "word", "h", "ev.offended>=5", {vibe: -0.5}, {fear: 1}, "the Walking Insult", "Ходяча образа"],
  ["sour_face", "word", "h", "ev.offended>=15", {vibe: -0.5}, {}, "Sour-face", "Кислопикий"],
  ["peacemaker", "word", "h", "persuaded>=10 tone.threat<=0", {vibe: 0.25}, {morale: -2}, "the Peacemaker", "Миротворець"],
  ["two_faced", "word", "h", "tone.warm>=30 tone.threat>=10", {persuade: 1, vibe: -0.25}, {}, "the Two-faced", "Дволикий"],
  ["market_magpie", "coin", "h", "ev.bought>=50", {buy: -0.03}, {}, "the Market Magpie", "Базарна сорока"],
  ["spendthrift", "coin", "h", "ev.bought>=150", {buy: -0.05, vibe: 0.1}, {}, "the Spendthrift", "Марнотрат"],
  ["packrat", "coin", "h", "ev.itemgot>=100", {sell: 0.05}, {}, "the Packrat", "Барахольник"],
  ["haggler", "coin", "h", "ev.itemsold>=50", {sell: 0.03}, {}, "the Haggler", "Торгаш"],
  ["easy_purse", "coin", "h", "ev.paid>=5", {buy: 0.05, flee: 1}, {}, "the Easy Purse", "Дійна корова"],
  ["tollpayer", "coin", "h", "ev.paid>=20", {flee: 1, vibe: -0.25}, {morale: -3}, "the Toll-payer", "Митник на ногах"],
  ["debtor", "coin", "h", "ev.debtdefault>=1", {vibe: -0.5, buy: 0.1}, {}, "the Debtor", "Боржник"],
  ["pays_on_time", "coin", "h", "ev.debtpaid>=3", {buy: -0.03}, {}, "Pays-on-Time", "Сумлінний платник"],
  ["potion_sot", "coin", "h", "ev.used>=20", {vibe: -0.1}, {hp: 1.05}, "the Potion-sot", "Зіллєпий"],
  ["dandy", "coin", "h", "ev.equip>=60", {vibe: 0.1}, {init: -1}, "the Dandy", "Чепурун"],
  ["litterbug", "coin", "h", "ev.discard>=40", {vibe: -0.1}, {}, "the Litterbug", "Смітій"],
  ["robbed_blind", "coin", "h", "ev.presslost>=3", {vibe: 0.1}, {}, "Robbed-Blind", "Обібраний до нитки"],
  ["fat_purse", "coin", "h", "ev.livingpaid>=20", {buy: 0.03}, {}, "the Fat Purse", "Тугий гаманець"],
  ["beggar_lord", "coin", "h", "ev.livingdrop>=3", {vibe: 0.1, buy: -0.03}, {}, "the Beggar-lord", "Жебрацький пан"],
  ["loot_hound", "coin", "hc", "won>=40 ev.itemgot>=60", {loot: 0.05}, {}, "the Loot-hound", "Здобичник"],
  ["guild_hand", "guild", "h", "ev.done>=10", {vibe: 0.1}, {}, "the Guild-hand", "Гільдійський роботяга"],
  ["guildsworn", "guild", "h", "ev.done>=30", {buy: -0.03}, {morale: 3}, "the Guildsworn", "Гільдієць"],
  ["guild_legend", "guild", "h", "ev.done>=80", {vibe: 0.25}, {morale: 3}, "the Guild Legend", "Гільдійська легенда"],
  ["cheated", "guild", "h", "ev.refused>=3", {persuade: 1}, {}, "the Cheated", "Обдурений"],
  ["errand_runner", "guild", "h", "ev.jobdone>=10", {vibe: 0.1}, {}, "the Errand-runner", "На побігеньках"],
  ["fixer", "guild", "h", "ev.jobdone>=30", {vibe: 0.25, persuade: 1}, {}, "the Fixer", "Вирішувач"],
  ["oathbreaker", "guild", "h", "ev.jobbetrayed>=1", {vibe: -0.5, persuade: 1}, {}, "the Oathbreaker", "Клятвопорушник"],
  ["quitter", "guild", "h", "ev.jobdropped>=3", {vibe: -0.25}, {}, "the Quitter", "Кидайло"],
  ["always_late", "guild", "h", "ev.jobexpired>=3", {vibe: -0.25}, {}, "Always-Late", "Вічно спізнюється"],
  ["job_loser", "guild", "h", "ev.joblost>=3", {vibe: -0.25}, {}, "the Butterfingers", "Розтелепа"],
  ["good_neighbour", "guild", "h", "ev.folkhelped>=10", {vibe: 0.25}, {}, "the Good Neighbour", "Добрий сусід"],
  ["folk_hero", "guild", "h", "ev.folkhelped>=30", {vibe: 0.5}, {morale: 3}, "the Folk Hero", "Народний заступник"],
  ["fair_weather", "guild", "h", "ev.folklet>=5", {vibe: -0.25}, {}, "the Fair-weather Friend", "Друг до першого дощу"],
  ["questor", "guild", "h", "ev.questdone>=5", {}, {morale: 2}, "the Questor", "Шукач пригод"],
  ["tale_maker", "guild", "h", "ev.questdone>=20", {vibe: 0.25}, {morale: 3}, "the Tale-maker", "Герой казок"],
  ["climber", "guild", "h", "ev.rank>=2", {vibe: 0.1}, {}, "the Climber", "Вискочка"],
  ["high_rank", "guild", "h", "ev.rank>=4", {vibe: 0.25}, {morale: 3}, "the High-ranked", "Знатний найманець"],
  ["quick_study", "guild", "h", "ev.skillup>=10", {}, {init: 1}, "the Quick Study", "Швидко вчиться"],
  ["jack_of_all", "guild", "h", "ev.skillup>=30", {persuade: 1}, {hit: 1}, "the Jack-of-all-trades", "Майстер на всі руки"],
  ["grown_up", "guild", "h", "ev.level>=10", {}, {morale: 2}, "the Grown", "Виріс"],
  ["thrice_named", "guild", "h", "ev.title>=10", {vibe: 0.1}, {}, "the Many-named", "Багатоіменний"],
  ["gatherer", "band", "h", "ev.mategot>=5", {vibe: 0.1}, {}, "the Band-gatherer", "Збирач ватаги"],
  ["captain", "band", "h", "ev.matejoined>=3", {}, {morale: 3}, "the Captain", "Отаман"],
  ["good_boss", "band", "h", "ev.matepaid>=20", {vibe: 0.1}, {morale: 3}, "the Good Boss", "Добрий хазяїн"],
  ["skinflint", "band", "h", "ev.mateowed>=3", {vibe: -0.25, buy: -0.03}, {morale: -3}, "the Skinflint", "Скнара"],
  ["heartbreaker", "band", "h", "ev.mateleft>=5", {vibe: 0.1}, {morale: -2}, "the Heartbreaker", "Розбивач сердець"],
  ["lonely_wolf", "band", "h", "ev.mateleft>=10 ev.matejoined<=0", {flee: 1}, {morale: 3}, "the Lone Wolf", "Вовк-одинак"],
  ["generous", "band", "h", "ev.mateshare>=20", {vibe: 0.25}, {morale: 2}, "the Open-handed", "Щедрий"],
  ["loyal_hand", "band", "c", "won>=15 fled<=2", {}, {morale: 5}, "the Loyal", "Вірний"],
  ["shadow", "band", "c", "won>=40", {}, {hit: 2, init: 1}, "the Hero's Shadow", "Тінь героя"],
  ["pillow_general", "fun", "h", "ev.lodged>=60 won<=5", {vibe: 0.1}, {morale: -3}, "the Pillow General", "Подушковий генерал"],
  ["sleepyhead", "fun", "h", "ev.woke>=100", {vibe: 0.1}, {init: -1}, "the Sleepyhead", "Соня"],
  ["walking_pantry", "fun", "h", "ev.supper>=150", {vibe: 0.1}, {hp: 1.03, init: -1}, "the Walking Pantry", "Ходяча комора"],
  ["goose_herder", "fun", "h", "ev.beasts>=10 won<=1", {flee: 1}, {}, "the Goose-herder", "Гусопас"],
  ["professional_victim", "fun", "h", "met.robbers>=10 lost>=8", {vibe: 0.25}, {}, "the Professional Victim", "Професійна жертва"],
  ["owes_everyone", "fun", "h", "ev.debtdefault>=2 ev.mateowed>=2", {vibe: -0.25}, {}, "Owes-Everyone", "Всім винен"],
  ["mushroom_king", "fun", "h", "ev.camped>=50 ev.lodged<=3", {vibe: -0.1}, {hp: 1.02}, "the Mushroom King", "Грибний король"],
  ["lost_in_three_pines", "fun", "h", "ev.stuck>=15", {vibe: 0.1}, {}, "Lost-in-Three-Pines", "Заблукав у трьох соснах"],
  ["nobody", "fun", "h", "talks>=30 persuaded<=0 won<=0", {vibe: 0.1}, {}, "Nobody-in-Particular", "Ніхто й ніщо"],
  ["kettle", "fun", "h", "ev.stew>=10 ev.supper>=10 won<=2", {vibe: 0.1}, {}, "the Kettle", "Казанок"],
  ["swamp_duck", "fun", "h", "ev.stuck>=5 ev.fled>=5", {}, {}, "the Swamp Duck", "Болотяна качка"],
  ["chicken", "fun", "hc", "fled>=25", {flee: 2}, {morale: -5}, "the Chicken", "Курча"],
  ["lucky_shirt", "fun", "h", "close>=20 lost<=3", {}, {hp: 1.02}, "Born-in-a-Shirt", "Народжений у сорочці"],
  ["pot_licker", "fun", "h", "ev.used>=50", {vibe: -0.1}, {}, "the Pot-licker", "Пляшколиз"],
  ["shop_ghost", "fun", "h", "ev.bought>=30 ev.itemsold>=30 ev.done<=2", {buy: -0.02}, {}, "the Shop Ghost", "Привид ятки"],
  ["babbler", "fun", "h", "talks>=60 rebuffed>=10 persuaded<=2", {vibe: 0.1}, {}, "the Babbler", "Пустомеля"],
  ["honest_thief", "fun", "h", "ev.dungloot>=5 tone.honest>=20", {vibe: 0.1}, {}, "the Honest Thief", "Чесний злодюжка"],
  ["mama_bear", "fun", "h", "ev.matepaid>=10 ev.folkhelped>=10", {vibe: 0.25}, {}, "the Mother Hen", "Квочка"],
  ["unkillable_cockroach", "fun", "h", "ev.downed>=6", {vibe: 0.1}, {hp: 1.05}, "the Unkillable Cockroach", "Невбивний тарган"],
  ["lord_of_nothing", "fun", "h", "ev.rank>=3 ev.livingdrop>=2", {vibe: 0.1}, {}, "the Lord of Nothing", "Пан без штанів"],
  ["rat_whisperer", "fun", "hc", "slain.vermin>=5 won<=8", {}, {}, "the Rat-whisperer", "Щурячий шептун"],
  ["spider_bitten", "fun", "hc", "slain.spiders>=3 lost>=5", {}, {morale: -2, hp: 1.03}, "the Spider-bitten", "Павуком куснутий"],
  ["goblin_pal", "fun", "h", "ev.beasts>=15 slain.goblins<=0", {}, {}, "the Goblins' Pal", "Кум гоблінів"],
  ["sorry_sir", "fun", "h", "tone.warm>=30 tone.rude>=30", {vibe: -0.1}, {}, "Sorry-Sir", "Перепрошую-пане"],
  ["walking_disaster", "fun", "h", "ev.trapped>=5 ev.collapsed>=2 lost>=5", {vibe: 0.1}, {hp: 1.03}, "the Walking Disaster", "Ходяче лихо"],
  ["bread_and_onion", "fun", "h", "ev.hungry>=5 ev.lodged<=5", {vibe: 0.1}, {}, "Bread-and-Onion", "Хліб із цибулею"],
  ["cruel", "foe", "f", "", {}, {fear: 4}, "the Cruel", "Лютий"],
  ["swift", "foe", "fb", "", {}, {init: 3, agi: 1}, "the Swift", "Прудкий"],
  ["grizzled", "foe", "fb", "", {}, {hit: 5}, "the Grizzled", "Бувалий"],
  ["savage", "foe", "b", "", {}, {dmg: 1.1, morale: -10}, "the Savage", "Скажений"],
  ["bloodthirsty", "foe", "fb", "", {}, {dmg: 1.1, morale: 5, hp: 0.95}, "the Bloodthirsty", "Кровожерний"],
  ["cunning", "foe", "f", "", {}, {hit: 5, init: 1, hp: 0.9}, "the Cunning", "Хитрий"],
  ["huge", "foe", "b", "", {}, {hp: 1.2, init: -2}, "the Huge", "Велетенський"],
  ["mangy", "foe", "b", "", {}, {hp: 0.9, fear: 2}, "the Mangy", "Шолудивий"],
  ["one_eyed", "foe", "fb", "", {}, {hit: -5, dmg: 1.15}, "the One-eyed", "Одноокий"],
  ["hungry_foe", "foe", "b", "", {}, {dmg: 1.05, morale: -5}, "the Starving", "Голодний"],
  ["drunk", "foe", "f", "", {}, {hit: -5, morale: 10}, "the Drunk", "П'яничка"],
  ["old", "foe", "fbn", "", {}, {hit: 5, hp: 1.1, init: -2}, "the Old", "Старий"],
  ["maneater", "foe", "bn", "", {}, {dmg: 1.15, morale: -5}, "the Maneater", "Людоїд"],
  ["named", "foe", "n", "", {}, {hp: 1.2, dmg: 1.1, morale: 10, fear: 2}, "", ""],
];
// A kind's titles, earned by wins against it: "slayer:<kind>" from `RULES.titles.slayer` wins, "dread:<kind>" from
// `dread`. Names: [slayer en, slayer uk, dread en, dread uk].
const KIND_NAMES = {
  wolves: ["Wolf-slayer","Вовкобій","Terror of Wolves","Жах вовків"],
  boars: ["Boar-sticker","Іклобій","Terror of Boars","Жах вепрів"],
  vermin: ["Rat-catcher","Щуролов","Rat-king's Bane","Погибель щурячого короля"],
  dead: ["Grave-warden","Упиробій","Terror of the Dead","Жах мерців"],
  monsters: ["Monster-bane","Страхобій","Terror of Monsters","Жах чудовиськ"],
  goblins: ["Goblin-bane","Гоблінобій","Terror of Goblins","Жах гоблінів"],
  spiders: ["Web-cutter","Павукобій","Terror of Spiders","Жах павуків"],
  orcs: ["Orc-bane","Оркобій","Terror of Orcs","Жах орків"],
  golems: ["Stone-breaker","Каменелом","Terror of Golems","Жах големів"],
  folk: ["Spirit-chaser","Духогон","Terror of Spirits","Жах духів"],
  mythic: ["Legend-slayer","Дивобій","Terror of Legends","Жах легенд"],
  men: ["Outlaw-bane","Гроза розбійників","Hangman of the Roads","Шибениця доріг"],
};
// Of a ladder only the highest title held is shown and counts.
const TITLE_LADDERS = [
  ["blooded", "seasoned", "veteran", "warhorse", "old_wolf"], ["night_hunter", "owl"], ["giant_feller", "kingbreaker"], ["on_a_roll", "unstoppable"],
  ["raid_shield", "march_wall"], ["lairbreaker", "nest_burner"], ["by_a_hair", "survivor"], ["coward", "mouse"], ["fast_legs", "chicken"],
  ["monster_hunter", "beast_lord_bane"], ["trap_foot", "trap_magnet"], ["deathless", "unkillable_cockroach"], ["wanderer", "everywhere"],
  ["wildwalker", "moss_bed"], ["hollow_belly", "wolfs_belly"], ["stew_lord", "walking_pantry"], ["chatterbox", "gossip"], ["honey_mouth", "sugar_lips"],
  ["blunt_log", "truth_teller"], ["nosy", "listener"], ["thug", "dread_voice"], ["charmer", "heart_thief"], ["silver_tongue", "golden_tongue"],
  ["walking_insult", "sour_face"], ["market_magpie", "spendthrift"], ["easy_purse", "tollpayer"], ["guild_hand", "guildsworn", "guild_legend"],
  ["errand_runner", "fixer"], ["good_neighbour", "folk_hero"], ["questor", "tale_maker"], ["climber", "high_rank"], ["quick_study", "jack_of_all"],
  ["loyal_hand", "shadow"], ["potion_sot", "pot_licker"], ["lucky_fool", "lucky_shirt"],
];
const TERM = /^([a-z_.]+)(>=|<=|>|<)(?:([0-9.]+)|([a-z_.]+)(?:\*([0-9.]+))?)$/;
const parseEarn = (s) => String(s).split(" ").filter(Boolean).map((t) => {
  const m = TERM.exec(t);
  if (!m) throw new Error(`bad title term ${t}`);
  // a count to reach is scaled (one win stays one win); a "<=" or "<" bound, such as never fled, is not
  const n = m[3] != null ? Number(m[3]) : null;
  const reach = n != null && n > 1 && m[2][0] === ">" ? Math.ceil(n * RULES.titles.scale) : n;
  return { path: m[1].split("."), op: m[2], n: reach, by: m[4] ? m[4].split(".") : null, k: m[5] != null ? Number(m[5]) : 1 };
});
/** Every title by id: { id, group, who, earn, w (world effects), b (battle effects), en, uk, weight, order }. */
export const TITLES = {};
TITLE_ROWS.forEach(([id, group, who, earn, w, b, en, uk], order) => {
  const terms = parseEarn(earn);
  const weight = Math.max(0, ...terms.filter((x) => x.op[0] === ">" && x.n != null).map((x) => x.n));
  TITLES[id] = { id, group, who, earn: terms, w, b, en, uk, weight, order };
});
// The journal events counted for titles: those some title reads.
const TITLE_EVENTS = new Set(Object.values(TITLES).flatMap((t) => t.earn.flatMap((x) => [x.path, x.by || []]).filter((p) => p[0] === "ev").map((p) => p[1])));
export const SLAIN_KEYS = [...FAMILIES, "men"];
const MET_KEYS = ["band", "beasts", "robbers", "raid"];
// The plain counts; `streak` (wins in a row) is the one that can fall, and `best` keeps its top.
const FEAT_COUNTS = ["won", "lost", "fled", "clean", "close", "night", "raids", "deep", "lairs", "big", "small", "named", "best", "talks", "persuaded", "rebuffed", "charmed"];
const WIN_KINDS = ["clean", "close", "night", "raids", "deep", "lairs", "big", "small", "named", "best"];
const FEAT_MAPS = { slain: () => SLAIN_KEYS, met: () => MET_KEYS, tone: () => Object.keys(TONES), ev: () => [...TITLE_EVENTS] };
const featAt = (f, path) => {
  let v = f;
  for (const k of path) v = v && typeof v === "object" ? v[k] : undefined;
  return num(v);
};
const kindTitle = (id) => /^(slayer|dread):([a-z]+)$/.exec(String(id));
const titleWeight = (id) => {
  const m = kindTitle(id);
  return m ? RULES.titles[m[1]] * 2 : TITLES[id] ? TITLES[id].weight : 0;
};
/** The titles the counts earn for a hero ("h") or a companion ("c"), most telling first (all of them: the effects are
 *  capped by number, not by count). */
export function titlesOf(feats, who = "h") {
  const f = feats && typeof feats === "object" ? feats : {};
  const T = RULES.titles;
  const out = [];
  for (const k of SLAIN_KEYS) {
    const n = featAt(f, ["slain", k]);
    if (n >= T.dread) out.push(`dread:${k}`);
    else if (n >= T.slayer) out.push(`slayer:${k}`);
  }
  const holds = (x) => {
    const a = featAt(f, x.path);
    const b = x.n != null ? x.n : featAt(f, x.by) * x.k;
    return x.op === ">=" ? a >= b : x.op === "<=" ? a <= b : x.op === ">" ? a > b : a < b;
  };
  for (const t of Object.values(TITLES)) if (t.earn.length && t.who.includes(who) && t.earn.every(holds)) out.push(t.id);
  const held = new Set(out);
  for (const lad of TITLE_LADDERS) {
    const top = lad.reduce((n, id, i) => (held.has(id) ? i : n), -1);
    lad.forEach((id, i) => { if (i < top) held.delete(id); });
  }
  return out.filter((id) => held.has(id)).sort((a, b) => titleWeight(b) - titleWeight(a));
}
export const heroTitles = (st) => titlesOf(st.party && st.party.feats, "h");
/** What the hero's titles add up to on one world number, held to `RULES.titles.cap`. */
export function titleWorld(st, key) {
  if (!st.party) return 0;
  const cap = RULES.titles.cap[key] || 0;
  const sum = heroTitles(st).reduce((n, id) => n + num(TITLES[id] && TITLES[id].w[key]), 0);
  return round2(Math.max(-cap, Math.min(cap, sum)));
}
/** A title's effects, for a sheet: { w, b }; a kind's battle effects count only against that kind. */
export function titleEffects(id) {
  const m = kindTitle(id);
  if (m) return { w: {}, b: { ...RULES.titles.kind[m[1]] }, against: m[2] };
  return TITLES[id] ? { w: { ...TITLES[id].w }, b: { ...TITLES[id].b } } : { w: {}, b: {} };
}
// Change one holder's counts and say in the journal what titles that earned or lost. `who`: "hero" or a fighter's id.
function countFeat(st, events, who, holder, change) {
  const kind = who === "hero" ? "h" : "c";
  const before = titlesOf(holder.feats, kind);
  const f = holder.feats && typeof holder.feats === "object" ? holder.feats : (holder.feats = {});
  change(f);
  const after = titlesOf(f, kind);
  for (const id of after) if (!before.includes(id)) emit(st, events, { k: "title", a: who, b: id });
  for (const id of before) if (!after.includes(id)) emit(st, events, { k: "titlelost", a: who, b: id });
}
const addFeat = (f, path, n = 1) => {
  let o = f;
  for (const k of path.slice(0, -1)) o = o[k] && typeof o[k] === "object" ? o[k] : (o[k] = {});
  const last = path[path.length - 1];
  o[last] = num(o[last]) + n;
};
// One count of the hero's (a talk, a tone, a counted journal event).
const heroFeat = (st, events, path) => { if (st.party) countFeat(st, events, "hero", st.party, (f) => addFeat(f, path)); };
// A named monster: a beast leader from `RULES.titles.named.from` strength, by the encounter's own seed, so
// the board, the card and the count agree. Its id "<family>:<n>" names it (`monsterName`).
export function namedMonster(st, ps = st.pause) {
  const N = RULES.titles.named;
  if (!ps || ps.kind !== "beasts" || ps.count || num(ps.strength) < N.from) return null;
  const family = FAMILIES.includes(ps.family) ? ps.family : "wolves";
  const r = rng(st.seed, "named", num(ps.t));
  if (r() >= N.chance) return null;
  return `${family}:${Math.floor(r() * MONSTER_NAMES[family].length)}`;
}
// One fight, counted for the hero and for every companion in it. `how`: "won", "lost" or "fled"; `ctx.kind` and
// `ctx.family` say whom it was against; `more`: { band, strength } of a fight that was fought.
function tallyFight(st, events, ctx, how, more = {}) {
  const key = ctx.kind === "beasts" ? (FAMILIES.includes(ctx.family) ? ctx.family : "wolves") : "men";
  const raid = !!(st.pause && st.pause.kind === "raid");
  const met = raid ? "raid" : ctx.kind === "beasts" ? "beasts" : ctx.kind === "robbers" ? "robbers" : "band";
  const strength = num(more.strength);
  const named = how === "won" && !ctx.dungeon && ctx.kind === "beasts" && !!namedMonster(st);
  const T = RULES.titles;
  const change = (hero) => (f) => {
    addFeat(f, [how]);
    addFeat(f, ["met", met]);
    if (how !== "won") { f.streak = 0; return; }
    addFeat(f, ["slain", key]);
    if (more.band === "full") addFeat(f, ["clean"]);
    if (hero && st.party.hpMax && st.party.hp / st.party.hpMax <= T.close) addFeat(f, ["close"]);
    if (nightAt(st.clock.t)) addFeat(f, ["night"]);
    if (raid) addFeat(f, ["raids"]);
    if (ctx.dungeon) addFeat(f, ["deep"]);
    if (ctx.lair) addFeat(f, ["lairs"]);
    if (strength >= T.big) addFeat(f, ["big"]);
    if (strength && strength <= T.small) addFeat(f, ["small"]);
    if (named) addFeat(f, ["named"]);
    f.streak = num(f.streak) + 1;
    f.best = Math.max(num(f.best), f.streak);
  };
  countFeat(st, events, "hero", st.party, change(true));
  for (const m of st.party.mates || []) {
    const p = fighterById(st, m.id);
    if (p) countFeat(st, events, p.id, p.fighter, change(false));
  }
}
// A page's counts, clamped against bugs and stale pages only, as the field book's are: they only grow, by no more than
// `room` in a snapshot (talks and journal events, which take no clock time, by `RULES.titles.eventRoom` more); a kind of
// win never outnumbers the wins. Null when nothing was ever counted.
function cleanFeats(raw, stored, room) {
  const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
  const s = obj(stored), r = obj(raw);
  const grow = (a, b, n) => clamp(b == null ? num(a) : b, num(a), num(a) + n);
  const loose = room + RULES.titles.eventRoom;
  const out = {};
  for (const k of FEAT_COUNTS) {
    const n = grow(s[k], r[k], ["talks", "persuaded", "rebuffed", "charmed"].includes(k) ? loose : room);
    if (n) out[k] = n;
  }
  for (const k of WIN_KINDS) if (out[k] > num(out.won)) out[k] = num(out.won);
  const streak = clamp(r.streak == null ? num(s.streak) : r.streak, 0, Math.min(num(out.best), num(s.streak) + room));
  if (streak) out.streak = streak;
  for (const [m, keys] of Object.entries(FEAT_MAPS)) {
    const sm = obj(s[m]), rm = obj(r[m]), o = {};
    for (const k of keys()) {
      let n = grow(sm[k], rm[k], m === "tone" || m === "ev" ? loose : room);
      if (m === "slain") n = Math.min(num(out.won), n);
      if (n) o[k] = n;
    }
    if (Object.keys(o).length) out[m] = o;
  }
  return Object.keys(out).length ? out : null;
}
// The page's book, clamped against bugs and stale pages only: known ids, counts that only grow and by no
// more than one a fight could add in the time that passed, a first meeting that never moves once stored.
function cleanField(raw, stored, oldT, newT) {
  const was = (stored && stored.creatures) || {};
  const sent = raw && typeof raw === "object" && raw.creatures && typeof raw.creatures === "object" ? raw.creatures : {};
  const room = 2 + Math.max(0, Math.ceil((newT - oldT) / 30)); // a fight takes more than half an hour of the clock, at most
  const creatures = {};
  for (const id of Object.keys(CREATURES)) {
    const s = was[id], r = sent[id];
    if (!s && !(r && typeof r === "object" && r.met != null)) continue;
    const base = s || { met: clamp(r.met, Math.max(0, oldT - 1440), newT), fights: 0, wins: 0, ground: [], day: 0, night: 0, lo: 4, hi: 0 };
    const grow = (k) => clamp(r ? r[k] : base[k], base[k], base[k] + room);
    const fights = grow("fights");
    const e = { met: base.met, fights, wins: Math.min(fights, grow("wins")), ground: base.ground.slice(), day: grow("day"), night: grow("night") };
    for (const g of Array.isArray(r && r.ground) ? r.ground : []) if (typeof g === "string" && /^[.fhsm^wd]$/.test(g) && !e.ground.includes(g) && e.ground.length < RULES.book.groundMax) e.ground.push(g);
    e.lo = Math.min(base.lo || 4, clamp(r && r.lo != null ? r.lo : base.lo, 1, 4));
    e.hi = Math.max(base.hi || 0, clamp(r && r.hi != null ? r.hi : base.hi, 1, 4));
    if (e.lo > e.hi) e.lo = e.hi;
    // the skills seen in a fight: what was stored stays, a sent one counts if the creature has it
    const skills = [...new Set([...(Array.isArray(base.skills) ? base.skills : []), ...(Array.isArray(r && r.skills) ? r.skills : [])])].filter((x) => CREATURES[id].skills.includes(x));
    if (skills.length) e.skills = skills;
    creatures[id] = e;
  }
  return { creatures };
}
export const roadChance = (st, grid, t) => RULES.danger[dangerAt(st, grid, st.party.at[0], st.party.at[1])] * (nightAt(t) ? RULES.nightDanger : 1) * (staminaOf(st.party) <= 0 ? RULES.stamina.spentDanger : 1);
function nextDawn(t) { return (Math.floor(t / 1440) + 1) * 1440; }
export function campParty(st, hours) {
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  if (st.party.rest) return { ok: false, error: "resting" };
  const duration = hours == null ? nextDawn(st.clock.t) - st.clock.t : clamp(hours, 1, RULES.campMaxHours) * 60;
  stopParty(st);
  st.party.rested = false;
  st.party.rest = { kind: "camp", started: st.clock.t, until: st.clock.t + duration, units: 0 };
  const events = [];
  emit(st, events, { k: "camped" });
  return { ok: true, events };
}
// The chance that a hunt at the party's cell brings supper (the page shows it before the choice). `who` is the hunter
// (the hero by default): their survival skill counts.
export function huntChance(st, grid, who) {
  const H = RULES.food.hunt, p = st.party;
  const [x, y] = p.at;
  const sheet = !who || who === "hero" ? p.sheet : (companionsOf(st).find((c) => c.who === who) || {}).sheet || p.sheet;
  // not `clamp`: that one rounds to whole numbers
  return Math.max(H.min, Math.min(H.max, H.base + H.perRank * skillRank(sheet, "survival") + (H.terrain[terrainAt(grid, x, y)] || 0) + H.wild * wildness(grid, x, y) + (hasPerk(sheet, "forager") ? H.forager : 0)));
}
// The evening meal of a camp: the party eats a day of rations (one a person, `eatDay`), or the hunter tries to
// bring something down (a roll against `food.hunt`: the hunter's survival skill, the ground, the wild around, the Forager
// perk), or nobody eats. Once per camp. "auto" is what the camp scene asks for: a person with the hunt job goes hunting
// (and a miss falls back on rations if the party carries any), else the rations are eaten if there are any, else nobody
// eats tonight (not hungry yet: see `mealClock`). "provisions" (the rations, with Provisions items of the bag counting one
// each), "hunt" (the hunter is the one with the job, else the hero) and "skip" are the plain forms. Too few rations feed
// nobody fully: what is left is eaten and the party goes hungry. A miss with nothing to fall back on makes the party
// hungry at once and the companions grumble. A cook (the pot job) turns any fed supper into a hot stew. The hunt costs a
// little stamina; the rations are what the party bought (`buyRations`).
export function supper(st, grid, how) {
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  const p = st.party, rest = p.rest;
  if (!rest || rest.kind !== "camp") return { ok: false, error: "not_camping" };
  if (rest.supper) return { ok: false, error: "supper_done" };
  const mode = how || "auto";
  if (!["auto", "provisions", "hunt", "skip"].includes(mode)) return { ok: false, error: "bad_meal" };
  const events = [];
  const jobs = campJobs(p);
  const ration = () => rationsOf(st) > 0 || carried(p.kit).some((i) => i.base === "provisions");
  const route = mode === "auto" ? (jobs.hunt ? "hunt" : ration() ? "provisions" : "skip") : mode;
  const mates = () => p.mates || [];
  const stew = () => {
    if (!jobs.pot) return;
    p.stamina = Math.min(RULES.stamina.max, staminaOf(p) + RULES.camp.jobs.pot.stew);
    recovered(p);
    emit(st, events, { k: "stew" });
  };
  const eat = () => {
    if (st.dead) return { ok: false, error: "dead" };
    if (!ration()) return { ok: false, error: "no_provisions" };
    emit(st, events, { k: "supper", a: "provisions", b: "1" });
    const full = eatDay(st, events); // a short supper grumbles inside `eatDay`
    rest.supper = { how: "provisions", ok: full };
    if (!full) return { ok: true, events, meal: rest.supper };
    for (const m of mates()) deed(st, m.id, "shared_meal");
    stew();
    return { ok: true, events, meal: rest.supper };
  };
  if (route === "skip") {
    rest.supper = { how: "skip", ok: false };
    emit(st, events, { k: "supper", a: "skip", b: "0" });
    return { ok: true, events, meal: rest.supper };
  }
  if (route === "provisions") return eat();
  const H = RULES.food.hunt;
  const hunter = jobs.hunt || "hero";
  const chance = huntChance(st, grid, hunter);
  const roll = rng(st.seed, "hunt", st.clock.t)();
  const ok = roll < chance;
  p.stamina = Math.max(Math.min(0, staminaOf(p)), staminaOf(p) - H.cost); // the hunt alone never takes the party past zero
  if (hunter === "hero") markSkill(st, events, "survival", nightKey(st.clock.t));
  emit(st, events, { k: "supper", a: "hunt", b: ok ? "1" : "0" });
  let game = false;
  if (ok) {
    fed(st);
    stew();
    // a good hunt can leave a ration: its own stream, so the roll above never moves
    if (rng(st.seed, "game", st.clock.t)() < H.game) {
      const mine = new Set(carried(p.kit).map((i) => i.id));
      let id = `gm${Math.floor(st.clock.t).toString(36)}`;
      for (let n = 0; mine.has(id); n++) id = `gm${Math.floor(st.clock.t).toString(36)}${n}`;
      grantItem(st, events, { id, base: "provisions", q: 1, known: true });
      game = true;
    }
  } else if (mode === "auto" && ration()) {
    // the hunter came back empty-handed: the party eats a ration, as an evening without a hunt would
    const out = eat();
    if (!out.ok) return out;
    return { ok: true, events, meal: { how: "hunt", ok: false, fallback: true, fed: out.meal.ok, roll, chance, game } };
  } else p.hungry = true;
  for (const m of mates()) deed(st, m.id, ok ? "shared_meal" : "went_hungry");
  rest.supper = { how: "hunt", ok };
  return { ok: true, events, meal: { ...rest.supper, roll, chance, game } };
}
// Get up before the rest's end: the same "woke" line as a rest that runs out. Travel still cancels a rest silently.
export function wakeParty(st) {
  if (!st.party.rest) return { ok: false, error: "not_resting" };
  const events = [];
  sharpened(st, st.party.rest, events);
  endRest(st);
  emit(st, events, { k: "woke" });
  return { ok: true, events };
}
// The morning's line of the whetstone: how much the night's sharpening gave back, once, when the camp ends.
function sharpened(st, rest, events) {
  if (rest && rest.kind === "camp" && num(rest.whet) > 0) emit(st, events, { k: "sharpened", n: Math.round(num(rest.whet)) });
}
// The inn's price at a place, or null where there is none: dearer in a village the DM's `burn` left short.
// A place that is grateful asks less (the warmest gives the bed for nothing), a cold one asks more (pass P06).
export function innPrice(st, place) {
  if (place && place.kind === "castle" && castleReceives(st, place)) return 0; // the lord's bastard is a guest
  if (!place || !(place.kind in RULES.inn)) return null;
  if (plotHouseAt(st, place.id)) return 0; // the party's own house on its plot
  // dearer where bread is dear
  const plain = RULES.inn[place.kind] * ((place.burnt || 0) > st.clock.t ? RULES.dm.burntInn : 1) * breadMul(st, place.id, RULES.econ.innDamp);
  const pct = RULES.standing.innPct[placeAttitude(st, place.id) + 2];
  if (pct === 0) return 0;
  // a known guest draws custom: the innkeeper takes less from them (pass P31), never where the place is cold to the party
  const fx = fameFx(st);
  const fame = fx.inn > 0 || placeAttitude(st, place.id) >= 0 ? fx.inn : 0; // a surcharge for an ill name holds anywhere
  const fear = fearsHero(st, place.id) ? RULES.calling.witch.inn / 100 : 1; // a village that fears the witch
  return Math.max(1, Math.round((plain * pct * (100 + fame) * fear) / 10000));
}
/** The lord's bastard: a castle whose lord is not cold to the party takes them in for the night. */
export function castleReceives(st, place) {
  if (heroCalling(st) !== "bastard" || !place || place.kind !== "castle") return false;
  const lord = (st.people || []).find((p) => p.role === "lord" && p.place === place.id);
  return !lord || standingTier(factionStanding(st, lord.id)) > RULES.standing.lordCold;
}
export function lodge(st) {
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  if (st.party.rest) return { ok: false, error: "resting" };
  const at = placeAtCell(st, st.party.at[0], st.party.at[1]);
  if (!at || innPrice(st, at) == null) return { ok: false, error: "not_here" }; // a castle too, for the lord's bastard
  const stay = (st.stays || []).some((x) => x.place === at.id && x.until > st.clock.t);
  const cost = stay ? 0 : innPrice(st, at);
  if (st.party.purse < cost) return { ok: false, error: "no_coins" };
  stopParty(st);
  money(st, "out", "inn", cost);
  fed(st);
  st.party.rested = false;
  st.party.rest = { kind: "inn", started: st.clock.t, until: nextDawn(st.clock.t), units: 0 };
  const events = [];
  emit(st, events, plotHouseAt(st, at.id) ? { k: "slepthome", a: at.id } : { k: "lodged", n: cost });
  for (const m of st.party.mates || []) deed(st, m.id, "shared_meal");
  return { ok: true, events };
}
/** A wash at a bathhouse (`RULES.bath`): a few coins for a short rest of the inn's kind, so a bath heals at the inn's rate for
 *  its hours. Like `lodge` it stops the party; unlike it, it asks for no supper and ends within the day. */
export function bathe(st) {
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  if (st.party.rest) return { ok: false, error: "resting" };
  const at = placeAtCell(st, st.party.at[0], st.party.at[1]);
  if (!at || !(at.kind in RULES.inn)) return { ok: false, error: "not_here" };
  const B = RULES.bath;
  if (st.party.purse < B.cost) return { ok: false, error: "no_coins" };
  stopParty(st);
  money(st, "out", "inn", B.cost);
  st.party.rest = { kind: "inn", started: st.clock.t, until: st.clock.t + B.hours * 60, units: 0 };
  const events = [];
  emit(st, events, { k: "bathed", n: B.cost });
  return { ok: true, events };
}
export function setSpeed(st, s) {
  st.speed = clamp(s, 0, RULES.speeds.length - 1);
}

// ---------- the band ----------
// true when no town, castle or fort is within d cells of the cell
function safeCellFor(st, c, d) {
  return st.places.every((p) => !(p.kind === "town" || p.kind === "castle" || p.kind === "fortress") || cheb(c, [p.x, p.y]) > d);
}
function pickGoal(st, grid) {
  const b = st.band;
  const t = st.clock.t;
  // driven home by a lord's hunt (the DM's `hunt` front): the band stays in its camp until `lie`
  if (b.lie && t < b.lie) {
    const camp = st.places.find((p) => p.kind === "camp");
    b.goal = { kind: "rest", place: camp.id, phase: "stay" };
    b.until = b.lie;
    return;
  }
  const r = rng(st.seed, "bandgoal", t);
  const roll = r();
  const camp = st.places.find((p) => p.kind === "camp");
  const villages = st.places.filter((p) => p.kind === "village");
  let goal = { kind: "rest", place: camp.id, phase: "go" };
  let target = [camp.x, camp.y];
  if (roll < 0.45 && villages.length) {
    // a raid: villages not hit lately and near the camp weigh more
    const w = villages.map((v) => (v.trouble > t ? 0.2 : 1) * (1 / (3 + cheb([v.x, v.y], b.at))));
    let x = r() * w.reduce((a, c) => a + c, 0);
    let v = villages[villages.length - 1];
    for (let i = 0; i < villages.length; i++) {
      x -= w[i];
      if (x <= 0) {
        v = villages[i];
        break;
      }
    }
    goal = { kind: "raid", place: v.id, phase: "go" };
    target = [v.x, v.y];
  } else if (roll < 0.8) {
    // lie in wait on a road
    const roads = (grid.roads || []).filter((rd) => rd.length > 6);
    if (roads.length) {
      const rd = pick(r, roads);
      // a stretch of road away from the seats of power
      const open = rd.filter((i) => safeCellFor(st, [i % grid.w, Math.floor(i / grid.w)], 5));
      if (open.length) {
        const i = pick(r, open);
        goal = { kind: "prowl", place: null, phase: "go" };
        target = [i % grid.w, Math.floor(i / grid.w)];
      }
    }
  }
  const f = findPath(grid, b.at, target);
  if (!f) {
    b.goal = { kind: "rest", place: camp.id, phase: "stay" };
    b.until = t + 360;
    return;
  }
  b.goal = goal;
  b.path = f.path.slice(0, RULES.pathMax);
  b.leg = 0;
  if (!f.path.length) b.goal.phase = "go"; // already there: the arrival runs next step
}
function bandStep(st, grid, events) {
  const b = st.band;
  const t = st.clock.t;
  if (b.path.length) {
    b.leg += RULES.substep * RULES.bandSpeed;
    while (b.path.length) {
      const cost = stepCost(grid, b.at, b.path[0]);
      if (b.leg < cost) break;
      b.leg -= cost;
      b.at = b.path.shift();
    }
    if (b.path.length) return;
    b.leg = 0;
  }
  if (b.goal.phase === "go") {
    b.goal.phase = "stay";
    if (b.goal.kind === "raid") {
      const v = placeById(st, b.goal.place);
      v.trouble = t + 2 * 1440;
      b.until = t + 180;
      emit(st, events, { k: "raid", a: v.id });
      roamWon(b);
      dmRaid(st, v);
      stirDanger(st, "raid");
    } else if (b.goal.kind === "prowl") b.until = t + 240;
    else b.until = t + 360 + (hash(`${st.seed}|rest|${t}`) % 720);
    return;
  }
  if (t >= b.until) {
    // after a raid or a stint on the road the band goes home before it picks anything new
    if (b.goal.kind !== "rest") {
      const camp = st.places.find((p) => p.kind === "camp");
      const f = findPath(grid, b.at, [camp.x, camp.y]);
      b.goal = { kind: "rest", place: camp.id, phase: f && f.path.length ? "go" : "stay" };
      b.path = f ? f.path.slice(0, RULES.pathMax) : [];
      b.leg = 0;
      b.until = t + 360;
    } else pickGoal(st, grid);
  }
}

// ---------- the DM: fronts, facts, rumours (the design notes) ----------
// The powers of the province act on their own, by code. Each has at most one front: a goal and a clock that rolls a
// d6 once a world day. A full clock does its effect on the world and makes a fact. A fact is never put in the
// player's log: it reaches each town and village at travel speed (`reach`), maybe twisted, and the player hears of it
// only there. The model never picks a front and never makes a fact; the `dm` plugin only words facts for its book.
// Copied from Molfar.Vertep-Roleplay 1f91f1fc: `clockStep` (plugins/world/plugin.js, verbatim) and the visibility
// list and its meaning (plugins/meanwhile/plugin.js, VISIBILITY); the reach and twist rules are new.
export const FRONT_GOALS = ["swell", "hunt", "feud", "prospect", "protect", "tax", "extort", "trade_pact"];
export const FACT_KINDS = ["raid", "recruit", "swell", "muster", "hunt", "burn", "clue", "shortage", "glut", "tax_raise", "caravan_lost", "prosper", "relief", "extort", "pact", "delve", "lairtaken"]; // eight from "shortage": the economy's; the last two: another company's deeds (`co` names it)
export const FACT_VIS = ["secret", "local", "public"];
export const clockStep = (d) => (d <= 2 ? { by: 0, stirred: false } : d <= 4 ? { by: 1, stirred: false } : { by: 1, stirred: true });
const FACT_ID = /^d\d{1,7}$/;
const FRONT_ID = /^f\d{1,7}$/;

export function emptyDm() {
  return { v: 1, seq: 0, fronts: [], done: [], facts: [], rest: {} };
}
// A world from before the DM gets one; the band's base strength is what it has now.
export function ensureDm(st) {
  if (!st.dm || st.dm.v !== 1) st.dm = emptyDm();
  if (st.band && !Number.isFinite(st.band.base)) st.band.base = st.band.strength;
  if (st.band && !Number.isFinite(st.band.born)) st.band.born = st.clock.t; // a save from before levels
  if (st.band && !Number.isFinite(st.band.baseSize)) st.band.baseSize = st.band.size;
  return st.dm;
}
const lordsOf = (st) => st.people.filter((p) => p.role === "lord");
const vassalVillages = (st, lordId) => st.people.filter((h) => h.role === "head" && h.ties.some((t) => t.kind === "vassal" && t.to === lordId)).map((h) => h.place).filter(Boolean);
const rivalOf = (st, lord) => {
  const t = lord.ties.find((x) => x.kind === "rival");
  return t ? personById(st, t.to) : null;
};
// The owners in a fixed order, so the days are replayed the same.
function dmOwners(st) {
  const out = [];
  if (st.band && st.band.leader && personById(st, st.band.leader)) out.push(st.band.leader);
  for (const l of lordsOf(st)) out.push(l.id);
  const gm = roleHolder(st, "guildmaster");
  if (gm) out.push(gm.id);
  return out;
}
const villageLord = (st, villageId) => {
  const head = st.people.find((h) => h.role === "head" && h.place === villageId);
  const tie = head && head.ties.find((t) => t.kind === "vassal");
  return tie ? personById(st, tie.to) : null;
};

// What an owner sets out to do next, from the state, or null (nothing to do).
export function pickFront(st, owner) {
  const t = st.clock.t;
  const D = RULES.dm;
  const b = st.band;
  if (owner.id === b.leader) {
    if (b.size >= b.baseSize + D.sizeUp && b.strength >= b.base + D.strengthUp) return null;
    const camp = st.places.find((p) => p.kind === "camp");
    return { goal: "swell", target: b.id, place: camp ? camp.id : null };
  }
  if (owner.role === "lord") {
    const mine = vassalVillages(st, owner.id);
    const raided = st.dm.facts.some((f) => f.k === "raid" && mine.includes(f.where) && f.t >= t - D.huntDays * 1440);
    // a lord hunts the band when it raided his villages lately, or when it grew past its base and no other lord does
    const grown = b.strength > b.base && !st.dm.fronts.some((f) => f.goal === "hunt");
    // a lord who has fallen out with the party does not take up its fight: he hunts the band only for his own villages
    const cold = standingTier(factionStanding(st, owner.id)) <= RULES.standing.lordCold;
    if (raided) return { goal: "hunt", target: b.id, place: owner.place };
    // the province's shortage and plenty come next: a hungry village, an empty purse, a pact
    const plan = lordPlan(st, owner);
    if (plan) return plan;
    if (grown && !cold) return { goal: "hunt", target: b.id, place: owner.place };
    const rival = rivalOf(st, owner);
    const theirs = rival ? vassalVillages(st, rival.id) : [];
    if (!theirs.length) return null;
    return { goal: "feud", target: rival.id, place: pick(rng(st.seed, "feud", owner.id, t), theirs) };
  }
  if (owner.role === "guildmaster") {
    const clued = new Set(st.dm.facts.filter((f) => f.k === "clue").map((f) => f.clue).concat(st.dm.fronts.filter((f) => f.goal === "prospect").map((f) => f.target)));
    const hidden = st.places.filter((p) => (p.kind === "ruins" || p.kind === "dungeon") && !p.found && !clued.has(p.id));
    if (!hidden.length) return null;
    return { goal: "prospect", target: pick(rng(st.seed, "prospect", t), hidden).id, place: st.guild.place };
  }
  return null;
}

// A new fact and where it travels. `reach[place] = { t, u, w?, g? }`: it arrives at t, is talked of until u; w names
// the other village a twisted raid or burning is told of; g marks a clue that arrived garbled.
function addFact(st, f) {
  const dm = st.dm;
  const D = RULES.dm;
  dm.seq += 1;
  const at0 = Number.isFinite(f.t) ? Math.min(f.t, st.clock.t) : st.clock.t; // an economy day lived in a catch-up keeps its own day
  const fact = { id: `d${dm.seq}`, t: at0, k: f.k, who: f.who || null, where: f.where || null, vis: f.vis, ...(f.clue ? { clue: f.clue } : {}), ...(f.good ? { good: f.good } : {}), ...(f.co ? { co: f.co } : {}), reach: {} };
  const from = placeById(st, fact.where);
  if (from && fact.vis !== "secret") {
    const villages = st.places.filter((p) => p.kind === "village");
    for (const p of st.places.filter((x) => SETTLED.includes(x.kind))) {
      const d = cheb([from.x, from.y], [p.x, p.y]);
      if (fact.vis === "local" && d > D.localCells) continue;
      const at = fact.t + d * D.cellMinutes;
      const r = { t: at, u: at + D.talkDays * 1440 };
      if (d > 0 && rng(st.seed, "twist", fact.id, p.id)() < Math.min(D.twistMax, d * D.twistPerCell)) {
        if (fact.k === "clue") r.g = 1;
        else if ((fact.k === "raid" || fact.k === "burn" || ECON_FACT_KINDS.includes(fact.k)) && from.kind === "village") {
          // told of the nearest other village: the name got mixed on the way
          const other = villages.filter((v) => v.id !== from.id).sort((a, c) => cheb([a.x, a.y], [from.x, from.y]) - cheb([c.x, c.y], [from.x, from.y]) || (a.id < c.id ? -1 : 1))[0];
          if (other) r.w = other.id;
        }
      }
      fact.reach[p.id] = r;
    }
  }
  dm.facts.push(fact);
  // over the cap the economy's talk goes first (phase 6): the band's raids and the guild's clues are what fronts read
  while (dm.facts.length > D.factsMax) {
    const i = dm.facts.findIndex((x) => ECON_FACT_KINDS.includes(x.k));
    dm.facts.splice(i >= 0 && i < dm.facts.length - 1 ? i : 0, 1);
  }
  return fact;
}

// A raid of the band is a public fact, and it moves the hunt of the lord whose village it was.
function dmRaid(st, village) {
  ensureDm(st);
  addFact(st, { k: "raid", who: st.band.leader, where: village.id, vis: "public" });
  const lord = villageLord(st, village.id);
  const f = lord && st.dm.fronts.find((x) => x.owner === lord.id && x.goal === "hunt");
  if (f) f.clock = Math.min(f.size, f.clock + 1);
}

function endFront(st, grid, f, ok) {
  const t = st.clock.t;
  const D = RULES.dm;
  const b = st.band;
  const owner = personById(st, f.owner);
  if (ok && f.goal === "swell") {
    b.size = Math.max(b.size, Math.min(b.baseSize + D.sizeUp, b.size + D.bandGrow));
    b.strength = Math.min(b.base + D.strengthUp, b.strength + 1);
    addFact(st, { k: "swell", who: f.owner, where: f.place, vis: "local" });
  } else if (ok && f.goal === "hunt") {
    b.strength = Math.max(1, b.base - D.strengthDown, b.strength - 1);
    b.size = Math.max(2, b.size - D.huntCut);
    b.lie = t + D.lieLowDays * 1440;
    const camp = st.places.find((p) => p.kind === "camp");
    const path = camp ? findPath(grid, b.at, [camp.x, camp.y]) : null;
    b.goal = { kind: "rest", place: camp ? camp.id : null, phase: path && path.path.length ? "go" : "stay" };
    b.path = path ? path.path.slice(0, RULES.pathMax) : [];
    b.leg = 0;
    b.until = b.lie;
    addFact(st, { k: "hunt", who: f.owner, where: owner ? owner.place : null, vis: "public" });
    stirDanger(st, "hunted");
  } else if (ok && f.goal === "feud") {
    const v = placeById(st, f.place);
    if (v && v.kind === "village") {
      // not `trouble`: that is the band's, and the guild's "clear" contract is won only by beating the band
      v.burnt = Math.max(v.burnt || 0, t + D.burntDays * 1440);
      addFact(st, { k: "burn", who: f.owner, where: v.id, vis: "public" });
      stirDanger(st, "burn");
      if (st.econ) tieMove(tieFind(st.econ, `lord:${f.owner}`, `lord:${f.target}`, "rival"), -RULES.econ.feudCut);
    }
  } else if (ok && f.goal === "prospect") {
    const h = placeById(st, f.target);
    if (h && !h.found) addFact(st, { k: "clue", who: f.owner, where: f.place, vis: "public", clue: h.id });
  } else if (ok) endLordPlan(st, f); // protect, tax, extort, trade_pact
  f.status = ok ? "done" : "dropped";
  f.end = t;
  st.dm.fronts = st.dm.fronts.filter((x) => x !== f);
  st.dm.done.push(f);
  if (st.dm.done.length > D.doneMax) st.dm.done.splice(0, st.dm.done.length - D.doneMax);
  st.dm.rest[f.owner] = t + D.rest * 1440;
}

// Once a world day: owners with nothing to do and rested take a front; every front rolls its clock.
export function dmDay(st, grid) {
  const dm = ensureDm(st);
  const t = st.clock.t;
  const day = Math.floor(t / 1440);
  for (const id of dmOwners(st)) {
    if (dm.fronts.some((f) => f.owner === id) || (dm.rest[id] || 0) > t) continue;
    const owner = personById(st, id);
    const next = owner && pickFront(st, owner);
    if (!next) continue;
    dm.seq += 1;
    dm.fronts.push({ id: `f${dm.seq}`, owner: id, goal: next.goal, target: next.target, place: next.place || null, size: RULES.dm.size[next.goal], clock: 0, since: t, half: false, status: "active" });
  }
  for (const f of dm.fronts.slice()) {
    // a goal the world took away ends the front with no effect: a hunted band that lies low, a clued or found place
    if (f.goal === "prospect" && (placeById(st, f.target) || {}).found) { endFront(st, grid, f, false); continue; }
    const step = clockStep(1 + Math.floor(rng(st.seed, "front", f.id, day)() * 6));
    f.clock = Math.min(f.size, f.clock + step.by);
    if (!f.half && f.clock * 2 >= f.size) {
      f.half = true;
      f.mustered = t;
      const owner = personById(st, f.owner);
      if (f.goal === "swell") addFact(st, { k: "recruit", who: f.owner, where: f.place, vis: "local" });
      else if ((f.goal === "hunt" || f.goal === "feud") && owner) addFact(st, { k: "muster", who: f.owner, where: owner.place, vis: "local" });
    }
    if (f.clock >= f.size) endFront(st, grid, f, true);
  }
}

// Entering a town or village: a clue that has reached it, ungarbled and still talked of, makes its place known.
function hearClues(st, at, events) {
  if (!st.dm || !SETTLED.includes(at.kind)) return;
  const t = st.clock.t;
  for (const f of st.dm.facts) {
    if (f.k !== "clue") continue;
    const r = f.reach[at.id];
    const place = r && !r.g && r.t <= t && t <= r.u ? placeById(st, f.clue) : null;
    if (place && !place.found) foundByWord(st, events, place, "rumour");
  }
}

// What a page snapshot may say of the DM: only known shapes, ids that exist, numbers within their bounds.
function cleanDm(raw, prev, st) {
  const D = RULES.dm;
  const base = prev && prev.v === 1 ? prev : emptyDm();
  if (!raw || typeof raw !== "object" || raw.v !== 1) return JSON.parse(JSON.stringify(base));
  const placeOk = (id) => typeof id === "string" && st.places.some((p) => p.id === id);
  const personOk = (id) => typeof id === "string" && st.people.some((p) => p.id === id);
  const t = st.clock.t;
  const front = (f) => {
    if (!f || !FRONT_ID.test(f.id) || !personOk(f.owner) || !FRONT_GOALS.includes(f.goal)) return null;
    const size = D.size[f.goal];
    return { id: f.id, owner: f.owner, goal: f.goal, target: typeof f.target === "string" ? text(f.target, 20) : null, place: placeOk(f.place) ? f.place : null, size, clock: clamp(f.clock, 0, size), since: clamp(f.since, 0, t), half: !!f.half, ...(f.mustered != null ? { mustered: clamp(f.mustered, 0, t) } : {}), status: ["active", "done", "dropped"].includes(f.status) ? f.status : "active", ...(f.end != null ? { end: clamp(f.end, 0, t) } : {}) };
  };
  const reach = (r) => {
    const out = {};
    for (const [pid, x] of Object.entries(r && typeof r === "object" ? r : {})) {
      if (!placeOk(pid) || !x || typeof x !== "object") continue;
      const at = clamp(x.t, 0, 1e8);
      out[pid] = { t: at, u: clamp(x.u, at, 1e8), ...(placeOk(x.w) ? { w: x.w } : {}), ...(x.g ? { g: 1 } : {}) };
    }
    return out;
  };
  const fact = (f) => {
    if (!f || !FACT_ID.test(f.id) || !FACT_KINDS.includes(f.k) || !FACT_VIS.includes(f.vis)) return null;
    return { id: f.id, t: clamp(f.t, 0, t), k: f.k, who: personOk(f.who) ? f.who : null, where: placeOk(f.where) ? f.where : null, vis: f.vis, ...(placeOk(f.clue) ? { clue: f.clue } : {}), ...(ECON_GOODS.includes(f.good) ? { good: f.good } : {}), ...(typeof f.co === "string" && ID.test(f.co) ? { co: f.co } : {}), reach: reach(f.reach) };
  };
  const list = (v, max, fn) => (Array.isArray(v) ? v.slice(-max) : []).map(fn).filter(Boolean);
  const fronts = list(raw.fronts, 12, front).filter((f, i, all) => all.findIndex((x) => x.owner === f.owner) === i);
  const facts = list(raw.facts, D.factsMax, fact);
  const ids = [...fronts, ...facts].map((x) => Number(x.id.slice(1)));
  const rest = {};
  for (const [k, v] of Object.entries(raw.rest && typeof raw.rest === "object" ? raw.rest : {})) if (personOk(k)) rest[k] = clamp(v, 0, 1e8);
  return { v: 1, seq: Math.max(clamp(raw.seq, 0, 1e7), base.seq || 0, ...ids, 0), fronts, done: list(raw.done, D.doneMax, front), facts, rest };
}

// ---------- the province economy and its ties ----------
// `st.econ` is the economy of the province, under the places and people it names by id: a node for every settlement
// and stronghold (stock, what it makes and needs, a price multiplier per good, its liege and tax), a purse for every
// lord, the roads that carry goods, the ties between the parties of the province, and the economy's facts. Phase 1
// (this) only builds and keeps it: nothing moves yet. Every number is code's (`RULES.econ`); a model never sees the
// tables, only words made from them (later phases).
export const ECON_GOODS = ["grain", "stock", "timber", "ore", "salt", "cloth", "tools", "arms", "hides", "luxury"];
export const ECON_KINDS = ["town", "village", "castle", "fortress"]; // the places that are nodes
export const ECON_WORKS = ["mill", "smithy", "tannery", "mine", "fishery", "market", "weaver", "sawmill", "saltpan", "palisade"];
export const ECON_POLICIES = ["fair", "greedy", "generous", "warlike"];
export const ECON_TIES = ["trade", "liege", "rival", "kin", "debt", "feud", "pact"];
export const ECON_ARCHETYPES = ["breadbasket", "mining", "border", "trade_crossing", "wild"];
const ECON_FACT_KINDS = ["shortage", "glut", "tax_raise", "caravan_lost", "prosper", "relief", "extort", "pact"];
const PARTY_REF = /^(place:p\d{1,4}|lord:n\d{1,5}|guild|band|player)$/;
const round3 = (n) => Math.round(num(n) * 1000) / 1000;
const clampF = (n, lo, hi) => Math.max(lo, Math.min(hi, round3(n)));
const econRange = (r, [lo, hi]) => between(r, lo, hi);

/** The policy of a lord: the first of their traits that names one, else fair. */
export function lordPolicy(person) {
  for (const t of (person && person.traits) || []) if (RULES.econ.policyOf[t]) return RULES.econ.policyOf[t];
  return "fair";
}
/** What a node's land gives a household a day, per good: the mean of the terrain around it, times its land share. */
export function landRates(grid, place) {
  const E = RULES.econ;
  const R = E.radius[place.kind] || 2;
  const sum = {};
  let cells = 0;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const x = place.x + dx;
      const y = place.y + dy;
      if (!inGrid(grid, x, y)) continue;
      cells += 1;
      const yieldOf = E.land[grid.rows[y][x]] || {};
      for (const [g, v] of Object.entries(yieldOf)) sum[g] = (sum[g] || 0) + v;
      if (isRiver(grid, x, y)) for (const [g, v] of Object.entries(E.river)) sum[g] = (sum[g] || 0) + v;
    }
  }
  const share = E.landShare[place.kind] == null ? 1 : E.landShare[place.kind];
  const out = {};
  for (const g of ECON_GOODS) {
    const rate = cells ? round3(((sum[g] || 0) / cells) * share) : 0;
    if (rate >= E.minRate) out[g] = rate;
  }
  return out;
}
/** The works a node starts with, from its kind and what its land gives (a closed list). */
function startWorks(place, rates) {
  if (place.kind === "town") return ["market", "smithy", "weaver", "tannery"];
  if (place.kind === "castle" || place.kind === "fortress") return ["smithy", "palisade"];
  const w = [];
  if ((rates.grain || 0) >= 0.8) w.push("mill");
  if ((rates.timber || 0) >= 0.2) w.push("sawmill");
  if ((rates.ore || 0) >= 0.15) w.push("mine");
  if ((rates.salt || 0) >= 0.05) w.push("saltpan");
  return w;
}
/** A node's daily use per good, from its households. */
export function nodeNeeds(node) {
  const out = {};
  for (const [g, v] of Object.entries(RULES.econ.needs)) out[g] = round3(v * node.pop);
  return out;
}
/** The price multiplier of one good at a node: what `targetDays` of need would ask over what is in store. */
export function priceOf(need, stock) {
  const P = RULES.econ.price;
  if (!(need > 0)) return stock > 0 ? P.min : 1; // made here and wanted by no one here: cheap
  if (!(stock > 0)) return P.max;
  return clampF((need * P.targetDays) / stock, P.min, P.max);
}
/** The archetype of a province read from its land, when its record names none (phase 8 lets the record name one). */
export function archetypeOf(grid) {
  const count = {};
  let land = 0;
  for (const row of grid.rows) for (const c of row) {
    if (c === "w") continue;
    land += 1;
    count[c] = (count[c] || 0) + 1;
  }
  const share = (...cs) => (land ? cs.reduce((s, c) => s + (count[c] || 0), 0) / land : 0);
  // today's land is much alike from seed to seed (plain about 0.55, forest and swamp 0.24, hills 0.15, mountains 0.06 on
  // twelve seeds), so the edges sit just past those shares: most worlds read as border or trade_crossing
  if (share("m", "^") >= 0.1 || share("h", "m", "^") >= 0.28) return "mining";
  if (share("f", "s") >= 0.3) return "wild";
  if (share(".") >= 0.6) return "breadbasket";
  if ((grid.rivers || []).length >= 4) return "trade_crossing";
  return "border";
}
/** The roads between nodes that carry goods: a road of `grid.roads` whose two ends are nodes. */
export function econLinks(st, grid) {
  const at = new Map();
  for (const p of st.places) if (ECON_KINDS.includes(p.kind)) at.set(p.y * grid.w + p.x, p.id);
  const out = [];
  for (const road of grid.roads || []) {
    if (!Array.isArray(road) || road.length < 2) continue;
    const a = at.get(road[0]);
    const b = at.get(road[road.length - 1]);
    if (!a || !b || a === b || out.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a))) continue;
    out.push({ a, b, km: (road.length - 1) * (grid.cellKm || RULES.cellKm) });
  }
  return out;
}
/** Build the economy of a world from its places, people and land: a pure function of the seed (phase 1). */
export function buildEcon(st, grid) {
  const E = RULES.econ;
  const P = RULES.prov;
  // a generated province (phase 8) leans by its archetype and meets its record's households and wealth; today's has no spec
  const spec = st.province && st.province.spec && typeof st.province.spec === "object" ? st.province.spec : null;
  const lean = (spec && P.lean[spec.archetype]) || {};
  const wealth = spec && Number.isFinite(spec.wealth) ? spec.wealth : 50;
  const wealthCoin = P.wealthCoin[0] + ((P.wealthCoin[1] - P.wealthCoin[0]) * wealth) / 100;
  const lords = st.people.filter((p) => p.role === "lord");
  const nearestLord = (place) => {
    let best = null;
    for (const l of lords) {
      const seat = placeById(st, l.place);
      if (seat && (!best || cheb([place.x, place.y], [seat.x, seat.y]) < best.d)) best = { id: l.id, d: cheb([place.x, place.y], [seat.x, seat.y]) };
    }
    return best ? best.id : null;
  };
  const lordOfVillage = (place) => {
    const head = st.people.find((p) => p.role === "head" && p.place === place.id);
    const tie = head && head.ties.find((t) => t.kind === "vassal" && lords.some((l) => l.id === t.to));
    if (tie) return tie.to;
    return nearestLord(place);
  };
  const gm = st.people.find((p) => p.role === "guildmaster");
  const patron = gm && gm.ties.find((t) => t.kind === "patron" && lords.some((l) => l.id === t.to));
  const purses = {};
  for (const l of lords) {
    const seat = placeById(st, l.place);
    const kind = seat && seat.kind === "fortress" ? "fortress" : "castle";
    const r = rng(st.seed, "econ", "lord", l.id);
    purses[l.id] = { person: l.id, seat: seat ? seat.id : null, coin: econRange(r, E.coin[kind]), garrison: econRange(r, E.garrison[kind]), levy: 0, policy: lordPolicy(l) };
    if (spec) {
      purses[l.id].coin = Math.round(purses[l.id].coin * (lean.coin || 1) * wealthCoin);
      purses[l.id].garrison = clamp(Math.round(purses[l.id].garrison * (lean.garrison || 1)), E.garrisonMin || 1, E.garrison[kind][1]); // never past what a seat's road can feed
    }
  }
  const nodes = [];
  for (const place of st.places) {
    if (!ECON_KINDS.includes(place.kind)) continue;
    const r = rng(st.seed, "econ", place.id);
    const rates = landRates(grid, place);
    if (spec) for (const [g, k] of Object.entries(lean.yield || {})) if (rates[g]) rates[g] = round3(rates[g] * k);
    const popRange = place.kind === "village" ? E.pop.village[place.size >= 2 ? 1 : 0] : E.pop[place.kind];
    const node = { place: place.id, pop: econRange(r, popRange), prosper: econRange(r, E.prosper), order: econRange(r, E.order), stock: {}, makes: [], needs: {}, price: {}, liege: null, tax: 0, owes: 0, sold: 0, works: startWorks(place, rates) };
    if (spec) {
      node.pop = Math.max(1, Math.round(node.pop * (lean.pop || 1)));
      node.prosper = clamp(node.prosper + (lean.prosper || 0) + (wealth - 50) / P.wealthProsper, 0, 100);
      node.order = clamp(node.order + (lean.order || 0), 0, 100);
    }
    node.makes = Object.entries(rates).map(([good, rate]) => ({ good, rate, from: "land" }));
    econStartStock(node, rates);
    if (place.kind === "village") node.liege = lordOfVillage(place);
    else if (place.kind === "town" && (!st.guild || st.guild.place === place.id)) node.liege = patron ? patron.to : null;
    else if (place.kind === "town") node.liege = nearestLord(place); // a town that is not the guild's: its nearest lord
    else node.liege = (lords.find((l) => l.place === place.id) || {}).id || null;
    const policy = node.liege && purses[node.liege] ? purses[node.liege].policy : "fair";
    node.tax = place.kind === "village" ? E.tax[policy] : place.kind === "town" && node.liege ? E.townTax : 0;
    nodes.push(node);
  }
  // a record's households: every node's scaled to meet them (within rounding), stores and prices with them
  if (spec && spec.pop) {
    const total = nodes.reduce((sum, n) => sum + n.pop, 0);
    for (const n of nodes) {
      n.pop = Math.max(1, Math.round((n.pop * spec.pop) / total));
      econStartStock(n, Object.fromEntries(n.makes.map((m) => [m.good, m.rate])));
    }
  }
  // a generated province lives on its fields: where its land makes less grain than its people and garrisons eat (with
  // `fieldsSlack` to spare), every field yields more, up to `fieldsMax` x, so no stronghold starts at the end of a famine
  if (spec) {
    let make = 0, eat = 0;
    for (const n of nodes) {
      make += econMaking(n).grain || 0;
      eat += econUse(n, placeById(st, n.place), Object.values(purses).find((p) => p.seat === n.place) || null).grain || 0;
    }
    if (make > 0 && make < eat * P.fieldsSlack) {
      const k = Math.min(P.fieldsMax, (eat * P.fieldsSlack) / make);
      for (const n of nodes) {
        for (const m of n.makes) if (m.good === "grain") m.rate = round3(m.rate * k);
        econStartStock(n, Object.fromEntries(n.makes.map((m) => [m.good, m.rate])));
      }
    }
  }
  for (const n of nodes) {
    const place = placeById(st, n.place);
    if (place.kind === "village" && n.liege && purses[n.liege]) purses[n.liege].levy += Math.round(n.pop * E.levyShare);
  }
  const links = econLinks(st, grid);
  const ties = [];
  const tie = (a, b, kind) => ties.push({ a, b, kind, score: E.seedTie[kind], since: 0 });
  for (const n of nodes) {
    const kind = placeById(st, n.place).kind;
    if ((kind === "village" || kind === "town") && n.liege) tie(`place:${n.place}`, `lord:${n.liege}`, "liege");
  }
  const tieScore = (kind) => (E.seedTie[kind] != null ? E.seedTie[kind] : P.seedTie[kind] || 0);
  for (const l of lords) for (const t of l.ties) {
    // a generated province's lords may be allies or kin as well as rivals (phase 8); ids compare as numbers
    if (["rival", "pact", "kin"].includes(t.kind) && Number(l.id.slice(1)) < Number(t.to.slice(1)) && lords.some((x) => x.id === t.to)) ties.push({ a: `lord:${l.id}`, b: `lord:${t.to}`, kind: t.kind, score: tieScore(t.kind), since: 0 });
  }
  if (patron) tie("guild", `lord:${patron.to}`, "pact");
  for (const link of links) {
    const kinds = [placeById(st, link.a).kind, placeById(st, link.b).kind];
    if (kinds.includes("town") && kinds.includes("village")) tie(`place:${link.a}`, `place:${link.b}`, "trade");
  }
  // seeded debts (phase 8): the poorest village of a lord with several owes him a few weeks of tax
  if (spec) {
    for (const l of lords) {
      const mine = nodes.filter((n) => n.liege === l.id && placeById(st, n.place).kind === "village");
      if (mine.length < P.debtLords) continue;
      const poor = mine.reduce((b, n) => (n.prosper < b.prosper ? n : b), mine[0]);
      poor.owes = Math.max(P.debtMin, Math.round((P.debtWeeks * poor.tax * poor.pop) / 10));
      ties.push({ a: `place:${poor.place}`, b: `lord:${l.id}`, kind: "debt", score: tieScore("debt"), since: 0 });
    }
  }
  return { v: 1, spec: { seed: st.seed, archetype: spec ? spec.archetype : archetypeOf(grid) }, day: Math.floor(st.clock.t / 1440) - 1, nodes, lords: purses, links, ties, facts: [], carts: {} };
}
/** A node's needs, opening stores and prices from its households and what its land gives (`rates`, per good). */
function econStartStock(node, rates) {
  const E = RULES.econ;
  node.needs = nodeNeeds(node);
  node.stock = {};
  for (const g of ECON_GOODS) {
    const need = node.needs[g] || 0;
    const made = rates[g] ? rates[g] * node.pop : 0;
    const s = need > 0 ? need * E.startDays : made * E.madeDays;
    if (s > 0) node.stock[g] = Math.round(s);
  }
  for (const g of ECON_GOODS) node.price[g] = priceOf(node.needs[g] || 0, node.stock[g] || 0);
}
/** A world from before the economy (or one whose economy is not of this shape) gets one built from what it has. */
export function ensureEcon(st, grid) {
  if (st.econ && st.econ.v === 1 && Array.isArray(st.econ.nodes) && st.econ.nodes.length) return st.econ;
  if (!grid || !Array.isArray(grid.rows)) return null;
  st.econ = buildEcon(st, grid);
  return st.econ;
}
/** The node of a place, or null. */
export const econNode = (st, placeId) => (st.econ && Array.isArray(st.econ.nodes) ? st.econ.nodes.find((n) => n.place === placeId) || null : null);
/** A party of the province named in a tie, when it exists in this world. */
function partyRefOk(st, ref) {
  if (typeof ref !== "string" || !PARTY_REF.test(ref)) return false;
  if (ref.startsWith("place:")) return !!placeById(st, ref.slice(6));
  if (ref.startsWith("lord:")) return st.people.some((p) => p.id === ref.slice(5) && p.role === "lord");
  return true;
}
// What a page snapshot may say of the economy: only nodes of places that are nodes, lords that are lords, goods, works,
// policies and tie kinds of the closed lists, numbers within their bounds. The roads are the grid's, never the page's.
function cleanEcon(raw, prev, st, grid) {
  const E = RULES.econ;
  const base = prev && prev.v === 1 && Array.isArray(prev.nodes) ? prev : null;
  if (!raw || typeof raw !== "object" || raw.v !== 1 || !Array.isArray(raw.nodes)) {
    if (base) return JSON.parse(JSON.stringify(base));
    return grid ? buildEcon(st, grid) : null;
  }
  const t = st.clock.t;
  const lordOk = (id) => typeof id === "string" && st.people.some((p) => p.id === id && p.role === "lord");
  const goods = (o, max, lo, frac) => {
    const out = {};
    for (const g of ECON_GOODS) {
      const v = o && typeof o === "object" ? o[g] : undefined;
      if (v == null || !Number.isFinite(Number(v))) continue;
      out[g] = frac ? clampF(v, lo, max) : clamp(v, lo, max);
    }
    return out;
  };
  const seen = new Set();
  const nodes = [];
  for (const n of raw.nodes.slice(0, 64)) {
    const place = n && typeof n.place === "string" ? placeById(st, n.place) : null;
    if (!place || !ECON_KINDS.includes(place.kind) || seen.has(place.id)) continue;
    seen.add(place.id);
    const node = {
      place: place.id,
      pop: clamp(n.pop, 1, 5000),
      prosper: clampF(n.prosper, 0, 100), // a fraction: they walk half a point a day (phase 6)
      order: clampF(n.order, 0, 100),
      stock: goods(n.stock, 1e6, 0, true),
      makes: (Array.isArray(n.makes) ? n.makes.slice(0, 20) : [])
        .filter((m) => m && ECON_GOODS.includes(m.good) && (m.from === "land" || ECON_WORKS.includes(m.from)))
        .map((m) => ({ good: m.good, rate: clampF(m.rate, 0, 10), from: m.from })),
      needs: goods(n.needs, 1e5, 0, true),
      price: goods(n.price, E.price.max, E.price.min, true),
      liege: lordOk(n.liege) ? n.liege : null,
      tax: clampF(n.tax, 0, E.taxMax),
      owes: clamp(n.owes, 0, 1e6),
      sold: clampF(n.sold, 0, 1e6),
      works: (Array.isArray(n.works) ? n.works : []).filter((w, i, all) => ECON_WORKS.includes(w) && all.indexOf(w) === i),
      ...(n.hungry ? { hungry: 1 } : {}),
      ...(Array.isArray(n.glut) && n.glut.some((g) => ECON_GOODS.includes(g)) ? { glut: n.glut.filter((g, i, all) => ECON_GOODS.includes(g) && all.indexOf(g) === i) } : {}),
    };
    nodes.push(node);
  }
  // a node the snapshot dropped comes back from the stored economy: the places do not change under a page
  for (const n of (base && base.nodes) || []) if (!seen.has(n.place) && placeById(st, n.place)) nodes.push(JSON.parse(JSON.stringify(n)));
  const lords = {};
  const rawLords = raw.lords && typeof raw.lords === "object" ? raw.lords : {};
  for (const [id, l] of Object.entries(rawLords)) {
    if (!lordOk(id) || !l || typeof l !== "object") continue;
    const seat = typeof l.seat === "string" && placeById(st, l.seat) ? l.seat : null;
    lords[id] = { person: id, seat, coin: clampF(l.coin, 0, 1e6), garrison: clamp(l.garrison, 0, 500), levy: clamp(l.levy, 0, 5000), policy: ECON_POLICIES.includes(l.policy) ? l.policy : "fair" };
  }
  for (const [id, l] of Object.entries((base && base.lords) || {})) if (!lords[id] && lordOk(id)) lords[id] = JSON.parse(JSON.stringify(l));
  const ties = (Array.isArray(raw.ties) ? raw.ties.slice(-E.tiesMax) : [])
    .filter((x) => x && partyRefOk(st, x.a) && partyRefOk(st, x.b) && x.a !== x.b && ECON_TIES.includes(x.kind))
    .map((x) => ({ a: x.a, b: x.b, kind: x.kind, score: clamp(x.score, -100, 100), since: clamp(x.since, 0, t), ...(typeof x.note === "string" && text(x.note, 60) ? { note: text(x.note, 60) } : {}) }));
  const facts = (Array.isArray(raw.facts) ? raw.facts.slice(-E.factsMax) : [])
    .filter((f) => f && ECON_FACT_KINDS.includes(f.k) && typeof f.place === "string" && placeById(st, f.place))
    .map((f) => ({ t: clamp(f.t, 0, t), k: f.k, place: f.place, ...(ECON_GOODS.includes(f.good) ? { good: f.good } : {}) }));
  const spec = raw.spec && typeof raw.spec === "object" ? raw.spec : {};
  // the roads the party opened are laid onto the grid before its roads are read
  const built = cleanBuilt(raw.built, base && base.built, st, grid);
  if (grid) layRoads(grid, built, t);
  const links = grid ? econLinks(st, grid) : (base && base.links) || [];
  // what the caravans carry today: only caravans of the roads, between two nodes, goods of the list; a cart the page
  // dropped keeps the stored one
  const nodeOk = (id) => nodes.some((n) => n.place === id);
  const carts = {};
  const rawCarts = raw.carts && typeof raw.carts === "object" ? raw.carts : {};
  for (const [id, c] of Object.entries(rawCarts).slice(0, 40)) {
    if (!/^cv\d{1,3}$/.test(id) || !c || typeof c !== "object" || !nodeOk(c.a) || !nodeOk(c.b) || c.a === c.b) continue;
    carts[id] = { day: Math.round(num(c.day)), a: c.a, b: c.b, ab: goods(c.ab, 2 * E.haul, 0, true), ba: goods(c.ba, 2 * E.haul, 0, true) };
  }
  for (const [id, c] of Object.entries((base && base.carts) || {})) if (!carts[id] && nodeOk(c.a) && nodeOk(c.b)) carts[id] = JSON.parse(JSON.stringify(c));
  return {
    v: 1,
    spec: { seed: st.seed, archetype: ECON_ARCHETYPES.includes(spec.archetype) ? spec.archetype : (base && base.spec.archetype) || (grid ? archetypeOf(grid) : "border") },
    day: clamp(raw.day, -1, Math.floor(t / 1440)),
    nodes,
    lords,
    links,
    ties,
    facts,
    carts,
    ...(built.length ? { built } : {}),
  };
}

// ---------- the economy's day ----------
// Once a world day, before the DM's: every node makes what its land and works give, crafts what its works can, eats and
// wears what its people (and a lord's garrison at the seat) use, keeps no more than its stores hold, and moves its price
// toward need over stock. Then each road trades: its caravan carries the goods with the widest price gap from the cheap end
// to the dear one (phase 3 gives the loads a price, a toll and a risk). No model is asked. Stock is kept to a tenth of a load.
const round1 = (n) => Math.round(num(n) * 10) / 10;
const econPurseAt = (e, placeId) => Object.values(e.lords || {}).find((l) => l.seat === placeId) || null;
/** What a node uses a day: its households, a garrison at a lord's seat, luxury in a town that lives well. */
export function econUse(node, place, purse) {
  const E = RULES.econ;
  const out = nodeNeeds(node);
  if (purse) for (const [g, v] of Object.entries(E.garrisonNeeds)) out[g] = round3((out[g] || 0) + v * purse.garrison);
  if (place && place.kind === "town" && node.prosper >= E.luxuryProsper) out.luxury = round3((out.luxury || 0) + E.luxury * node.pop);
  return out;
}
/** What a node's crafts can turn a day, as loads of each input at full capacity. */
function craftInputs(node, place) {
  const E = RULES.econ;
  const cap = node.pop * (E.craftRate[place.kind] || 0);
  const out = {};
  for (const w of node.works) for (const c of E.crafts[w] || []) for (const [g, q] of Object.entries(c.in)) out[g] = (out[g] || 0) + cap * c.share * q;
  return out;
}
/** What a node makes from its land in a day, per good, before crafts. */
export function econMaking(node) {
  const E = RULES.econ;
  const prosperMul = E.prosperMul[0] + ((E.prosperMul[1] - E.prosperMul[0]) * clamp(node.prosper, 0, 100)) / 100;
  const tools = (node.stock.tools || 0) >= (node.needs.tools || 0) ? 1 : E.noTools;
  const out = {};
  for (const m of node.makes) {
    if (m.from !== "land") continue;
    let boost = 1;
    for (const w of node.works) boost *= (E.workBoost[w] || {})[m.good] || 1;
    out[m.good] = (out[m.good] || 0) + m.rate * node.pop * prosperMul * tools * boost;
  }
  return out;
}
function econNodeDay(e, node, place) {
  const E = RULES.econ;
  const purse = econPurseAt(e, node.place);
  const stock = node.stock;
  const add = (g, n) => { if (n > 0) stock[g] = (stock[g] || 0) + n; };
  const made = econMaking(node);
  for (const [g, n] of Object.entries(made)) add(g, n);
  const cap = node.pop * (E.craftRate[place.kind] || 0);
  for (const w of node.works) for (const c of E.crafts[w] || []) {
    let n = cap * c.share;
    for (const [g, q] of Object.entries(c.in)) n = Math.min(n, (stock[g] || 0) / q);
    if (!(n > 0)) continue;
    for (const [g, q] of Object.entries(c.in)) stock[g] -= n * q;
    add(c.out, n);
    made[c.out] = (made[c.out] || 0) + n;
  }
  const use = econUse(node, place, purse);
  for (const [g, n] of Object.entries(use)) stock[g] = Math.max(0, (stock[g] || 0) - n);
  // what the node asks of the market: its own use and what its crafts would turn at full capacity
  const inputs = craftInputs(node, place);
  const needs = {};
  for (const g of ECON_GOODS) {
    const need = (use[g] || 0) + (inputs[g] || 0);
    if (need > 0) needs[g] = round3(need);
    const room = E.storeDays * Math.max(need, made[g] || 0);
    if (stock[g] != null) stock[g] = round1(Math.min(stock[g], room));
    if (stock[g] === 0 && !need) delete stock[g];
    const target = priceOf(need, stock[g] || 0);
    const old = Number.isFinite(node.price[g]) ? node.price[g] : 1;
    node.price[g] = clampF(old + (target - old) * E.smooth, E.price.min, E.price.max);
  }
  node.needs = needs;
}
/** The caravan of the life of the roads that walks between two places (`cv<i>`), or null: the same order `rounds` lays. */
export function econCaravan(st, a, b) {
  const pairs = roadPairs(st);
  const i = pairs.findIndex(([x, y]) => (x.id === a && y.id === b) || (x.id === b && y.id === a));
  return i < 0 ? null : `cv${i}`;
}
// ---------- caravans, tax and the lords' purses ----------
// `e.carts[cv]` is what the caravan `cv<i>` of a road carries on economy day `day`: `ab` bought at `a` for `b`, `ba`
// bought at `b` for `a`. It reaches the other end at the next day of the economy. `node.sold` is what a node sold to
// caravans this week, in coins.
const econWorth = (g, n, price) => n * (RULES.econ.worth[g] || 0) * (Number.isFinite(price) ? price : 1);
const econEmpty = (load) => !Object.values(load || {}).some((n) => n > 0);
function econFact(e, fact, st) {
  e.facts.push(fact);
  if (e.facts.length > RULES.econ.factsMax) e.facts.splice(0, e.facts.length - RULES.econ.factsMax);
  if (st) econRumour(st, fact);
}
// The economy's fact also travels as the DM's (phase 6): it reaches the settlements as a rumour, with the DM's reach and
// twist. The same kind of the same place is not told again within `rumourGap` days, so a price that wavers over its
// line does not fill the DM's facts.
// ---------- the party's money in the province ----------
// `st.party.holdings`: stakes in works the party funded (`works`: place, work, coins), shares in the caravans of roads
// (`shares`: the road's two ends, coins, `days` the caravan carried this week), a plot in the town (`plot`: place,
// coins, `built` the coins each building on it cost, `store` the lots kept in its store), and what waits to be told: `due` coins earned, `hit` coins lost with a caravan. The week's earnings come in
// at the start of the next day (`holdingsPay`), so the log tells them.
const emptyHoldings = () => ({ works: [], shares: [], plot: null, due: 0, hit: 0 });
export const holdingsOf = (st) => {
  const h = st.party.holdings;
  if (!h || typeof h !== "object" || !Array.isArray(h.works) || !Array.isArray(h.shares)) st.party.holdings = emptyHoldings();
  return st.party.holdings;
};
const stakeCount = (h) => h.works.length + h.shares.length + (h.plot ? 1 : 0);
const prosperMul = (node, [lo, hi]) => clampF(lo + ((hi - lo) * num(node && node.prosper)) / 100, lo, hi);
const shareKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** A day of the holdings: a share counts the days its road traded; at the week's end the works and shares earn. */
function holdingsDay(st, e, traded, d) {
  const h = st.party && st.party.holdings;
  const shop = h && h.plot && h.plot.built ? num(h.plot.built.workshop) : 0;
  if (!h || (!h.works.length && !h.shares.length && !shop)) return;
  const I = RULES.econ.invest;
  const roads = new Set([...traded].map((l) => shareKey(l.a, l.b)));
  for (const sh of h.shares) if (roads.has(shareKey(sh.a, sh.b))) sh.days = Math.min(RULES.econ.week, num(sh.days) + 1);
  if (d % RULES.econ.week !== 0) return;
  let earned = 0;
  for (const w of h.works) {
    const node = e.nodes.find((n) => n.place === w.place);
    const place = placeById(st, w.place);
    if (!node || !place || troubled(place, d * 1440)) continue;
    earned += w.coins * I.yield * prosperMul(node, I.prosperMul) * (node.hungry ? 0.5 : 1);
  }
  for (const sh of h.shares) {
    earned += sh.coins * I.share.yield * (num(sh.days) / RULES.econ.week);
    sh.days = 0;
  }
  // a workshop on the plot pays as a work in the town does
  if (shop) {
    const node = e.nodes.find((n) => n.place === h.plot.place);
    const place = placeById(st, h.plot.place);
    if (node && place && !troubled(place, d * 1440)) earned += shop * I.yield * prosperMul(node, I.prosperMul) * (node.hungry ? 0.5 : 1);
  }
  h.due = round2(num(h.due) + earned);
}
// a caravan set upon: the shares in its road lose `loss` of their coins
function holdingsHit(st, a, b) {
  const h = st.party && st.party.holdings;
  if (!h) return;
  for (const sh of h.shares) if (shareKey(sh.a, sh.b) === shareKey(a, b)) {
    const gone = Math.round(sh.coins * RULES.econ.invest.share.loss);
    sh.coins -= gone;
    h.hit = num(h.hit) + gone;
  }
  h.shares = h.shares.filter((sh) => sh.coins > 0);
}
/** The holdings' news of the day: whole coins earned go to the purse, coins lost with a caravan are told. */
function holdingsPay(st, events) {
  const h = st.party.holdings;
  if (!h) return;
  const n = Math.floor(num(h.due));
  if (n >= 1) {
    money(st, "in", "invest", n);
    h.due = round2(h.due - n);
    emit(st, events, { k: "stakepaid", n });
  }
  if (num(h.hit) > 0) {
    emit(st, events, { k: "stakelost", n: h.hit });
    h.hit = 0;
  }
}
// The party may deal with a place's money only standing there, alive and free, at a place that trades with it.
function investBlock(st, placeId) {
  const block = lotBlock(st, placeId);
  return block === "no_market" ? "no_market" : block;
}
/** The works a place could get with the party's coins, and what each costs; empty where it takes none. */
export function investOptions(st, placeId) {
  const I = RULES.econ.invest.work;
  const place = placeById(st, placeId);
  const node = econNode(st, placeId);
  if (!place || !node || !I.kinds.includes(place.kind)) return [];
  const makes = (g) => node.makes.filter((m) => m.good === g).reduce((a, m) => a + num(m.rate), 0);
  return ECON_WORKS.filter((w) => !node.works.includes(w))
    .filter((w) => (I.fits[w] ? Object.entries(I.fits[w]).every(([g, k]) => makes(g) >= k) : place.kind === "town"))
    .map((w) => ({ work: w, cost: I.cost[w] }));
}
/** Fund a work a place lacks: it stands from today, the place lives better and remembers it, and the party keeps a stake
 *  that pays every week. */
export function investWork(st, placeId, work) {
  const block = investBlock(st, placeId);
  if (block) return fail(block);
  const opt = investOptions(st, placeId).find((o) => o.work === work);
  if (!opt) return fail("bad_work");
  const h = holdingsOf(st);
  if (stakeCount(h) >= RULES.econ.invest.stakesMax) return fail("too_many");
  if (st.party.purse < opt.cost) return fail("no_coins");
  const I = RULES.econ.invest.work;
  const node = econNode(st, placeId);
  money(st, "out", "invest", opt.cost);
  node.works.push(work);
  node.prosper = clampF(num(node.prosper) + I.prosper, 0, 100);
  shiftPlace(st, placeId, I.thanks);
  h.works.push({ place: placeId, work, coins: opt.cost });
  const events = [];
  emit(st, events, { k: "workfunded", a: placeId, b: work, n: opt.cost });
  return { ok: true, events };
}
/** The roads from where the party stands whose caravan it may take a share in, with the share it holds. */
export function shareOptions(st, placeId) {
  const e = st.econ;
  if (!e || !econNode(st, placeId)) return [];
  const h = st.party.holdings;
  return (e.links || [])
    .filter((l) => (l.a === placeId || l.b === placeId) && econCaravan(st, l.a, l.b))
    .map((l) => ({ a: l.a, b: l.b, to: l.a === placeId ? l.b : l.a, coins: (h && h.shares.find((x) => shareKey(x.a, x.b) === shareKey(l.a, l.b)) || {}).coins || 0 }));
}
/** Put `step` coins more into a road's caravan, or take the share out whole (`out`). A share needs a fame tier. */
export function tradeShare(st, placeId, to, side) {
  const block = investBlock(st, placeId);
  if (block) return fail(block);
  const S = RULES.econ.invest.share;
  const opt = shareOptions(st, placeId).find((o) => o.to === to);
  if (!opt) return fail("bad_road");
  const h = holdingsOf(st);
  const key = shareKey(placeId, to);
  const have = h.shares.find((x) => shareKey(x.a, x.b) === key);
  const events = [];
  if (side === "out") {
    if (!have) return fail("no_share");
    money(st, "in", "invest", have.coins);
    h.shares = h.shares.filter((x) => x !== have);
    emit(st, events, { k: "sharesold", a: placeId, b: to, n: have.coins });
    return { ok: true, events };
  }
  if (fameNow(st).tier < S.fame) return fail("no_fame");
  if ((have ? have.coins : 0) + S.step > S.max) return fail("share_full");
  if (!have && stakeCount(h) >= RULES.econ.invest.stakesMax) return fail("too_many");
  if (st.party.purse < S.step) return fail("no_coins");
  money(st, "out", "invest", S.step);
  if (have) have.coins += S.step;
  else h.shares.push({ a: opt.a, b: opt.b, coins: S.step, days: 0 });
  emit(st, events, { k: "sharebought", a: placeId, b: to, n: S.step });
  return { ok: true, events };
}
/** What a plot in the town costs today: dearer where the town lives better. */
export const plotPrice = (st, placeId) => Math.round(RULES.econ.invest.plot.cost * prosperMul(econNode(st, placeId), RULES.econ.invest.plot.prosperMul));
/** Buy a plot in the town (nothing stands on it yet), or sell it back for part of what it cost. */
export function tradePlot(st, placeId, side) {
  const block = investBlock(st, placeId);
  if (block) return fail(block);
  if (placeById(st, placeId).kind !== "town") return fail("not_town");
  const P = RULES.econ.invest.plot;
  const h = holdingsOf(st);
  const events = [];
  if (side === "sell") {
    if (!h.plot) return fail("no_plot");
    if (h.plot.place !== placeId) return fail("not_plot");
    if (cargoLots(h.plot) > 0) return fail("store_full");
    const back = Math.round(plotWorth(h.plot) * P.back);
    money(st, "in", "invest", back);
    h.plot = null;
    emit(st, events, { k: "plotsold", a: placeId, n: back });
    return { ok: true, events };
  }
  if (h.plot) return fail("has_plot");
  if (stakeCount(h) >= RULES.econ.invest.stakesMax) return fail("too_many");
  const cost = plotPrice(st, placeId);
  if (st.party.purse < cost) return fail("no_coins");
  money(st, "out", "invest", cost);
  h.plot = { place: placeId, coins: cost, built: {}, lots: {} };
  emit(st, events, { k: "plotbought", a: placeId, n: cost });
  return { ok: true, events };
}
// ---------- what stands on the plot ----------
/** What the plot and everything on it cost, which is what selling it starts from. */
export const plotWorth = (plot) => (plot ? num(plot.coins) + Object.values(plot.built || {}).reduce((a, n) => a + num(n), 0) : 0);
/** The party's plot when it stands in this town, else null. */
const plotIn = (st, placeId) => {
  const h = st.party && st.party.holdings;
  return h && h.plot && h.plot.place === placeId ? h.plot : null;
};
/** True when the party has a house on its plot in this town: its bed there is free. */
export const plotHouseAt = (st, placeId) => !!(plotIn(st, placeId) && plotIn(st, placeId).built && plotIn(st, placeId).built.house);
/** Lots kept in the plot's store, all goods together. */
export const plotStored = (st) => cargoLots(st.party && st.party.holdings && st.party.holdings.plot);
/** Put up a workshop, a store or a house on the party's plot, standing in its town. */
export function plotBuild(st, placeId, kind) {
  const block = investBlock(st, placeId);
  if (block) return fail(block);
  const P = RULES.econ.invest.plot;
  if (!(kind in P.build)) return fail("bad_build");
  const plot = plotIn(st, placeId);
  if (!plot) return fail("no_plot");
  if (!plot.built || typeof plot.built !== "object") plot.built = {};
  if (plot.built[kind]) return fail("has_build");
  const cost = P.build[kind];
  if (st.party.purse < cost) return fail("no_coins");
  money(st, "out", "invest", cost);
  plot.built[kind] = cost;
  const events = [];
  emit(st, events, { k: "plotbuilt", a: placeId, b: kind, n: cost });
  return { ok: true, events };
}
/** Move lots between the cart (or the party's hands) and the plot's store: `put` keeps them in the town, `take` loads
 *  them again. Only standing in the town, with a store built. */
export function plotStore(st, placeId, good, n, side) {
  const block = investBlock(st, placeId);
  if (block) return fail(block);
  const plot = plotIn(st, placeId);
  if (!plot || !plot.built || !plot.built.store) return fail("no_store");
  if (!ECON_GOODS.includes(good)) return fail("bad_good");
  const want = Math.round(num(n));
  if (want < 1) return fail("bad_count");
  if (!plot.lots || typeof plot.lots !== "object") plot.lots = {};
  const cargo = cargoOf(st);
  const have = num(plot.lots[good]), carried = num(cargo.lots[good]);
  const go = side === "take"
    ? Math.min(want, have, cargoCap(st) - cargoLots(cargo))
    : Math.min(want, carried, RULES.econ.invest.plot.storeCap - cargoLots(plot));
  if (go < 1) return fail(side === "take" ? (have < 1 ? "none_stored" : "no_room") : carried < 1 ? "none_carried" : "store_full");
  const [from, to] = side === "take" ? [plot.lots, cargo.lots] : [cargo.lots, plot.lots];
  from[good] = num(from[good]) - go;
  if (from[good] <= 0) delete from[good];
  to[good] = num(to[good]) + go;
  const events = [];
  emit(st, events, { k: side === "take" ? "storetaken" : "stored", a: placeId, b: good, n: go });
  return { ok: true, events };
}
// ---------- roads the party opens ----------
// `st.econ.built`: `{ a, b, cells, coins, ready, opened }`, a road from `a` to `b` along `cells` (grid indexes, from a's
// cell to b's) that stands from minute `ready`. The grid keeps the roads it was made with: a built road that stands is
// laid onto the grid in memory wherever a grid is at hand (`layBuiltRoads`: the save route, the snapshot, `advance`), so
// grid.json is never rewritten and the page's grid follows the same state. Its caravan is `cv<n>` after the province's
// own, in the order the roads were opened, so no caravan of before changes its name.
const builtRoads = (st) => (st.econ && Array.isArray(st.econ.built) ? st.econ.built : []);
const roadOf = (st, a, b) => builtRoads(st).find((r) => shareKey(r.a, r.b) === shareKey(a, b)) || null;
function layRoads(grid, list, t) {
  if (!grid || !Array.isArray(grid.roads)) return false;
  let laid = false;
  for (const r of list) {
    if (!(r.ready <= t) || !Array.isArray(r.cells) || r.cells.length < 2) continue;
    const first = r.cells[0], last = r.cells[r.cells.length - 1];
    if (grid.roads.some((rd) => rd.length === r.cells.length && rd[0] === first && rd[rd.length - 1] === last)) continue;
    for (const i of r.cells) {
      const crossing = (grid.crossings || []).find((c) => c.y * grid.w + c.x === i);
      if (crossing) crossing.kind = "bridge";
    }
    grid.roads.push(r.cells.slice());
    laid = true;
  }
  if (laid) for (const cache of [roadCache, riverCache, routeCache, roundCache]) cache.delete(grid);
  return laid;
}
/** Lay every road the party opened that stands now onto the grid, once. */
export const layBuiltRoads = (st, grid) => layRoads(grid, builtRoads(st), st.clock.t);
/** The pairs of places a road joins, in the caravans' order: the province's own, then the roads the party opened. */
function roadPairs(st) {
  const pairs = settleLinks(st.places, st.province && st.province.spec);
  for (const r of builtRoads(st)) {
    const a = placeById(st, r.a), b = placeById(st, r.b);
    if (r.ready <= st.clock.t && a && b) pairs.push([a, b]);
  }
  return pairs;
}
/** The found settlements the party could open a road to from where it stands: `{ to, km, cost, days, cells }`, nearest
 *  first. A settlement that has a road to this one already (or one being cleared) is left out. */
export function roadOptions(st, grid, placeId) {
  const R = RULES.econ.road;
  const e = st.econ;
  const from = placeById(st, placeId);
  if (!e || !grid || !Array.isArray(grid.rows) || !from || !econNode(st, placeId)) return [];
  const km = grid.cellKm || RULES.cellKm;
  const pairs = roadPairs(st);
  const linked = (id) => (e.links || []).some((l) => shareKey(l.a, l.b) === shareKey(placeId, id)) || roadOf(st, placeId, id) || pairs.some(([x, y]) => shareKey(x.id, y.id) === shareKey(placeId, id));
  // the walk a new road takes is found over the bare land, so it does not run along the roads there are
  const bare = { ...grid, roads: [] };
  const out = [];
  for (const n of e.nodes) {
    const to = placeById(st, n.place);
    if (!to || to.id === placeId || !to.found || linked(to.id) || cheb([from.x, from.y], [to.x, to.y]) * km > R.maxKm) continue;
    const f = findPath(bare, [from.x, from.y], [to.x, to.y]);
    if (!f || !f.path.length) continue;
    const len = f.path.length * km;
    if (len > R.maxKm) continue;
    out.push({ to: to.id, km: len, cost: Math.round(R.base + R.perKm * len), days: Math.max(R.minDays, Math.round(len * R.daysPerKm)), cells: [from.y * grid.w + from.x, ...f.path.map(([x, y]) => y * grid.w + x)] });
  }
  return out.sort((a, b) => a.km - b.km || (a.to < b.to ? -1 : 1));
}
/** Pay to clear and mark a road from where the party stands to a found settlement with no road to it: it stands after
 *  some days, then trades and carries a caravan like any other. */
export function openRoad(st, grid, placeId, to) {
  const block = investBlock(st, placeId);
  if (block) return fail(block);
  const R = RULES.econ.road;
  const opt = roadOptions(st, grid, placeId).find((o) => o.to === to);
  if (!opt) return fail("bad_road");
  if (builtRoads(st).length >= R.max) return fail("roads_full");
  if (st.party.purse < opt.cost) return fail("no_coins");
  money(st, "out", "invest", opt.cost);
  if (!Array.isArray(st.econ.built)) st.econ.built = [];
  st.econ.built.push({ a: placeId, b: to, cells: opt.cells, coins: opt.cost, ready: st.clock.t + opt.days * 1440 });
  const events = [];
  emit(st, events, { k: "roadbegun", a: placeId, b: to, n: opt.cost });
  return { ok: true, events };
}
// A road the party paid for stands: it is laid onto the grid, the economy trades along it from now, a trade tie is seeded
// between its ends, and both ends are thankful. Lays the roads that stood before too, for a grid fresh from its file.
function openBuiltRoads(st, grid, events) {
  const e = st.econ;
  const fresh = builtRoads(st).filter((r) => r.ready <= st.clock.t && !r.opened);
  layBuiltRoads(st, grid);
  if (!fresh.length || !e || !grid) return;
  e.links = econLinks(st, grid);
  const R = RULES.econ.road;
  for (const r of fresh) {
    r.opened = 1;
    if (!tieFind(e, `place:${r.a}`, `place:${r.b}`, "trade")) e.ties.push({ a: `place:${r.a}`, b: `place:${r.b}`, kind: "trade", score: RULES.econ.seedTie.trade, since: st.clock.t });
    shiftPlace(st, r.a, R.thanks, true);
    shiftPlace(st, r.b, R.thanks, true);
    emit(st, events, { k: "roadopened", a: r.a, b: r.b });
  }
}
// What a snapshot may say of the roads the party opened: two nodes, a walk of neighbouring cells from one to the other,
// a time; at most `road.max`. A road the page dropped comes back from the stored economy.
function cleanBuilt(raw, base, st, grid) {
  const R = RULES.econ.road;
  const t = st.clock.t;
  const node = (id) => typeof id === "string" && ECON_KINDS.includes(placeById(st, id)?.kind);
  const cellOk = (p, i) => grid && i === p.y * grid.w + p.x;
  const out = [];
  const take = (r) => {
    if (!r || !node(r.a) || !node(r.b) || r.a === r.b || out.some((x) => shareKey(x.a, x.b) === shareKey(r.a, r.b))) return;
    const cells = Array.isArray(r.cells) ? r.cells.slice(0, 1 + Math.ceil(R.maxKm / RULES.cellKm) * 3).map((i) => Math.round(num(i))) : [];
    if (cells.length < 2 || (grid && !cells.every((i) => i >= 0 && i < grid.w * grid.h))) return;
    if (grid) {
      if (!cellOk(placeById(st, r.a), cells[0]) || !cellOk(placeById(st, r.b), cells[cells.length - 1])) return;
      for (let i = 1; i < cells.length; i++) if (cheb([cells[i] % grid.w, Math.floor(cells[i] / grid.w)], [cells[i - 1] % grid.w, Math.floor(cells[i - 1] / grid.w)]) !== 1) return;
    }
    out.push({ a: r.a, b: r.b, cells, coins: clamp(r.coins, 0, 1e4), ready: clamp(r.ready, 0, t + 60 * 1440), ...(r.opened ? { opened: 1 } : {}) });
  };
  for (const r of Array.isArray(raw) ? raw : []) take(r);
  for (const r of Array.isArray(base) ? base : []) take(r);
  return out.slice(0, R.max);
}
/** Pay what a village owes its lord out of the party's purse: it goes to the lord, the village remembers it, and its
 *  tie to the lord warms. */
export function payDues(st, placeId) {
  const block = investBlock(st, placeId);
  if (block) return fail(block);
  const node = econNode(st, placeId);
  const owes = Math.round(num(node && node.owes));
  if (!node || owes < 1 || !node.liege || !st.econ.lords[node.liege]) return fail("no_dues");
  if (st.party.purse < owes) return fail("no_coins");
  const D = RULES.econ.invest.debt;
  money(st, "out", "dues", owes);
  st.econ.lords[node.liege].coin = round2(st.econ.lords[node.liege].coin + owes);
  node.owes = 0;
  shiftPlace(st, placeId, Math.min(D.thanksMax, Math.round(owes * D.thanks)));
  tieMove(tieFind(st.econ, `place:${placeId}`, `lord:${node.liege}`, "liege"), D.liege);
  const events = [];
  emit(st, events, { k: "duespaid", a: placeId, n: owes });
  return { ok: true, events };
}
/** The holdings, cleaned: stakes at nodes that still stand, shares on roads that still carry, a plot in the town. */
function cleanHoldings(raw, st) {
  if (!raw || typeof raw !== "object") return undefined;
  const node = (id) => typeof id === "string" && econNode(st, id);
  const max = RULES.econ.invest.stakesMax;
  const works = (Array.isArray(raw.works) ? raw.works : []).filter((w) => w && node(w.place) && ECON_WORKS.includes(w.work)).slice(0, max)
    .map((w) => ({ place: w.place, work: w.work, coins: clamp(w.coins, 1, 1000) }));
  const shares = (Array.isArray(raw.shares) ? raw.shares : []).filter((x) => x && node(x.a) && node(x.b) && x.a !== x.b).slice(0, max)
    .map((x) => ({ a: x.a, b: x.b, coins: clamp(x.coins, 1, RULES.econ.invest.share.max), days: clamp(x.days, 0, RULES.econ.week) }));
  const p = raw.plot;
  const P = RULES.econ.invest.plot;
  let plot = null;
  if (p && node(p.place) && placeById(st, p.place).kind === "town") {
    const built = {};
    for (const k of Object.keys(P.build)) if (p.built && num(p.built[k]) > 0) built[k] = clamp(p.built[k], 1, 1000);
    // what the store keeps: goods of the list, whole lots, no more than its room, and only with a store built
    const lots = {};
    let room = built.store ? P.storeCap : 0;
    for (const g of ECON_GOODS) {
      const n = Math.min(room, p.lots && typeof p.lots === "object" ? clamp(p.lots[g], 0, P.storeCap) : 0);
      if (n > 0) (lots[g] = n), (room -= n);
    }
    plot = { place: p.place, coins: clamp(p.coins, 1, 1000), built, lots };
  }
  return { works, shares, plot, due: clampF(raw.due, 0, 1e5), hit: clamp(raw.hit, 0, 1e5) };
}
export function econRumour(st, fact) {
  const E = RULES.econ;
  const vis = E.rumour[fact.k];
  if (!vis || !placeById(st, fact.place)) return null;
  const dm = ensureDm(st);
  const since = fact.t - E.rumourGap * 1440;
  if (dm.facts.some((f) => f.k === fact.k && f.where === fact.place && f.t > since)) return null;
  const node = econNode(st, fact.place);
  return addFact(st, { k: fact.k, where: fact.place, who: (node && node.liege) || null, vis, t: fact.t, ...(ECON_GOODS.includes(fact.good) ? { good: fact.good } : {}) });
}
/** One road's trade for a day: the goods with the widest price gap go from the cheap end into the caravan, bound for
 *  the dear one. */
function econTrade(st, e, link, nodes, t, d) {
  const E = RULES.econ;
  const A = nodes.get(link.a), B = nodes.get(link.b);
  if (!A || !B) return;
  const pa = placeById(st, link.a), pb = placeById(st, link.b);
  if (!pa || !pb || troubled(pa, t) || troubled(pb, t)) return;
  const cv = econCaravan(st, link.a, link.b);
  if (cv && ((st.lost || {})[cv] || 0) > t) return;
  // a lord's pact with the town (phase 5) opens the roads to his villages: a thinner margin, more carried
  const pact = roadPact(st, e, link);
  // a road to a town that holds its fair carries more on a thinner margin
  const fair = fairOn(st, link.a, d) || fairOn(st, link.b, d) ? E.fair : null;
  const margin = (pact ? E.margin * E.pactMargin : E.margin) * (fair ? fair.margin : 1);
  const gaps = [];
  for (const g of ECON_GOODS) {
    const dg = (B.price[g] ?? 1) - (A.price[g] ?? 1);
    if (Math.abs(dg) > margin) gaps.push([g, dg]);
  }
  gaps.sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]) || (x[0] < y[0] ? -1 : 1));
  const cart = cv ? (e.carts[cv] = { day: d, a: A.place, b: B.place, ab: {}, ba: {} }) : null;
  let room = (pact ? E.haul * E.pactHaul : E.haul) * (fair ? fair.haul : 1);
  let moved = false;
  for (const [g, dg] of gaps) {
    if (room <= 0) break;
    const [from, to] = dg > 0 ? [A, B] : [B, A];
    const spare = (from.stock[g] || 0) - E.keepDays * (from.needs[g] || 0);
    const want = E.price.targetDays * (to.needs[g] || 0) - (to.stock[g] || 0);
    const n = round1(Math.min(room, spare, want));
    if (!(n > 0)) continue;
    from.stock[g] = round1(from.stock[g] - n);
    if (from.stock[g] <= 0 && !from.needs[g]) delete from.stock[g];
    from.sold = round2((from.sold || 0) + econWorth(g, n, from.price[g]));
    if (cart) cart[from === A ? "ab" : "ba"][g] = n;
    else to.stock[g] = round1((to.stock[g] || 0) + n); // a road with no caravan of its own: carried within the day
    room -= n;
    moved = true;
  }
  return moved;
}
/** The caravans' loads of an earlier day reach their ends; a store raided or burned takes nothing in, and the load
 *  goes back where it was bought. */
function econArrive(st, e, nodes, t, d) {
  for (const [cv, cart] of Object.entries(e.carts)) {
    if (cart.day >= d) continue;
    for (const [key, from, to] of [["ab", cart.a, cart.b], ["ba", cart.b, cart.a]]) {
      const place = placeById(st, to);
      const into = place && !troubled(place, t) ? nodes.get(to) : nodes.get(from);
      if (!into) continue;
      for (const [g, n] of Object.entries(cart[key] || {})) into.stock[g] = round1((into.stock[g] || 0) + n);
    }
    delete e.carts[cv];
  }
}
/** What a caravan carries at world minute `t`, if the economy loaded it that day: `{ good: loads }`, or null. */
export function econCargo(st, id, t) {
  const cart = st.econ && st.econ.carts ? st.econ.carts[id] : null;
  if (!cart || cart.day !== Math.floor(t / 1440)) return null;
  const out = {};
  for (const load of [cart.ab, cart.ba]) for (const [g, n] of Object.entries(load || {})) out[g] = round1((out[g] || 0) + n);
  return econEmpty(out) ? null : out;
}
/** A caravan set upon on the road loses `lost` of each good it carries (the rest reaches its end); the place most of
 *  it was bound for hears of it as an economy fact. Returns what was lost, or null. */
export function econCartLost(st, id) {
  const e = st.econ;
  if (!econCargo(st, id, st.clock.t)) return null;
  const cart = e.carts[id], share = RULES.econ.lost;
  const lost = {};
  let best = null;
  for (const [key, to] of [["ab", cart.b], ["ba", cart.a]]) {
    for (const [g, n] of Object.entries(cart[key] || {})) {
      const gone = round1(n * share);
      if (!(gone > 0)) continue;
      lost[g] = round1((lost[g] || 0) + gone);
      cart[key][g] = round1(n - gone);
      if (!(cart[key][g] > 0)) delete cart[key][g];
      if (!best || gone > best[2] || (gone === best[2] && g < best[1])) best = [to, g, gone];
    }
  }
  if (!best) return null;
  holdingsHit(st, cart.a, cart.b); // a share in this road's caravan loses its part (phase 7)
  econFact(e, { t: st.clock.t, k: "caravan_lost", place: best[0], good: best[1] }, st);
  tieMove(tieFind(e, `place:${cart.a}`, `place:${cart.b}`, "trade"), -RULES.econ.tradeLost); // the road's trade tie suffers (phase 5)
  return lost;
}
/** The week's money: villages and the town pay their liege, lords pay their garrisons. */
function econWeek(st, e) {
  const E = RULES.econ;
  for (const node of e.nodes) {
    const place = placeById(st, node.place);
    const purse = node.liege && e.lords[node.liege];
    if (place && purse && (place.kind === "village" || place.kind === "town")) {
      const due = round2((node.sold || 0) * node.tax) + (node.owes || 0);
      const hungry = place.kind === "village" && (node.price.grain || 1) >= E.hungry;
      const pay = Math.floor(hungry ? due / 2 : due);
      purse.coin = round2(purse.coin + pay);
      node.owes = Math.round(Math.max(0, due - pay));
    }
    node.sold = 0;
  }
  for (const purse of Object.values(e.lords)) {
    const seat = purse.seat && placeById(st, purse.seat);
    const kind = seat && seat.kind === "fortress" ? "fortress" : "castle";
    purse.coin = round2(purse.coin + (E.stipend[kind] || 0));
    const cost = purse.garrison * E.wage;
    if (purse.coin >= cost) {
      purse.coin = round2(purse.coin - cost);
      continue;
    }
    const paid = Math.floor(purse.coin / E.wage);
    purse.coin = round2(purse.coin - paid * E.wage);
    purse.garrison = Math.max(E.garrisonMin, paid);
    for (const node of e.nodes) {
      if (node.place !== purse.seat && node.liege !== purse.person) continue;
      const place = placeById(st, node.place);
      if (!place || place.kind === "town") continue; // the town's watch is its own
      node.order = clamp(node.order - E.unpaidOrder, 0, 100);
    }
  }
}
// ---------- fairs ----------
// Every town holds a fair a few days of each cycle, on its own day of the cycle from the seed, so two towns rarely hold
// theirs together. Nothing is stored: the day says whether a fair is on.
const fairPhase = (st, placeId, day) => {
  const F = RULES.econ.fair;
  const off = Math.floor(rng(st.seed, "fair", placeId)() * F.every);
  return (((day + off) % F.every) + F.every) % F.every;
};
/** True when the town holds its fair on world day `day` (today when left out). */
export function fairOn(st, placeId, day) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "town") return false;
  return fairPhase(st, placeId, day == null ? Math.floor(st.clock.t / 1440) : day) < RULES.econ.fair.days;
}
/** Days until a town's next fair begins: 0 while one is on; null for a place that holds none. */
export function fairIn(st, placeId) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "town") return null;
  const F = RULES.econ.fair;
  const ph = fairPhase(st, placeId, Math.floor(st.clock.t / 1440));
  return ph < F.days ? 0 : F.every - ph;
}
// a fair day in the town: buyers and sellers from all round pull every price toward the plain one
function fairPrices(node) {
  const F = RULES.econ.fair;
  for (const g of Object.keys(node.price)) node.price[g] = clampF(node.price[g] + (1 - node.price[g]) * F.pull, RULES.econ.price.min, RULES.econ.price.max);
}
/** The economy's day: lived for every world day since the last one it saw (at most `catchUpDays` of them). */
export function econDay(st, grid) {
  const e = ensureEcon(st, grid);
  if (!e) return null;
  const E = RULES.econ;
  const today = Math.floor(st.clock.t / 1440);
  if (e.day >= today) return e;
  if (!e.carts || typeof e.carts !== "object") e.carts = {};
  const from = Math.max(e.day + 1, today - E.catchUpDays + 1);
  const nodes = new Map(e.nodes.map((n) => [n.place, n]));
  for (let d = from; d <= today; d++) {
    const t = d * 1440;
    econArrive(st, e, nodes, t, d);
    for (const node of e.nodes) {
      const place = placeById(st, node.place);
      if (!place) continue;
      if (place.kind === "town") for (const [g, k] of Object.entries(E.imports)) node.stock[g] = round1((node.stock[g] || 0) + k * node.pop);
      econNodeDay(e, node, place);
      if (place.kind === "town" && fairOn(st, place.id, d)) fairPrices(node);
    }
    const traded = new Set();
    for (const link of e.links) if (econTrade(st, e, link, nodes, t, d)) traded.add(link);
    econTiesDay(st, e, traded, d);
    econDriftDay(st, e, t);
    holdingsDay(st, e, traded, d);
    if (d % E.week === 0) econWeek(st, e);
  }
  e.day = today;
  return e;
}

// ---------- what the party meets: prices, lots and the cart ----------
// The province's prices reach the party: the shops of a place (through the good each item follows), its inn and the
// week's living follow what is dear or cheap there. A wandering trader buys lots (a sack of grain, a barrel of salt)
// from what a place can spare and sells them where they are wanted; every lot moves that place's stock and price, so a
// market fills up. Lots ride in the party's cargo (`st.party.cargo`: a cart or not, and lots per good), apart from the
// bag: goods are the province's, not items (decision 1 of the concept).
/** The price multiplier of a good at a place: 1 where the place is no node or the good has no price there. */
export function econPriceAt(st, placeId, good) {
  const n = placeId ? econNode(st, placeId) : null;
  const p = n && n.price ? n.price[good] : null;
  return Number.isFinite(p) ? p : 1;
}
const econDamped = (price, damp) => Math.max(RULES.econ.mulMin, Math.min(RULES.econ.mulMax, 1 + (num(price) - 1) * damp));
/** The province good an item follows and how far: `{ good, damp }`, or null for an item no good moves. */
export function itemEconGood(base) {
  const E = RULES.econ;
  const it = ITEMS[base];
  if (!it) return null;
  if (E.item[base]) return { good: E.item[base], damp: it.slot === "goods" ? E.damp.goods : E.damp.belt };
  if (["weapon", "offhand", "armour", "helmet"].includes(it.slot)) return { good: "arms", damp: E.damp.gear };
  if (["gloves", "boots"].includes(it.slot)) return { good: "hides", damp: E.damp.gear };
  if (["clothes", "cloak"].includes(it.slot)) return { good: "cloth", damp: E.damp.gear };
  return null;
}
/** What a place's market does to an item's price: 1 where nothing follows. */
export function itemPriceMul(st, placeId, base) {
  const f = itemEconGood(base);
  return f ? econDamped(econPriceAt(st, placeId, f.good), f.damp) : 1;
}
/** How dear bread makes a bed or a week's living at a place: 1 off the nodes. */
export const breadMul = (st, placeId, damp) => econDamped(econPriceAt(st, placeId, "grain"), damp);

export const emptyCargo = () => ({ cart: false, lots: {} });
/** The party's cargo, made when missing. */
export function cargoOf(st) {
  if (!st.party.cargo || typeof st.party.cargo !== "object") st.party.cargo = emptyCargo();
  if (!st.party.cargo.lots || typeof st.party.cargo.lots !== "object") st.party.cargo.lots = {};
  return st.party.cargo;
}
export const cargoLots = (c) => Object.values((c && c.lots) || {}).reduce((a, n) => a + num(n), 0);
/** How many lots the party can carry: a cart's hold, else a lot a person. */
export function cargoCap(st) {
  const L_ = RULES.econ.lot;
  return st.party.cargo && st.party.cargo.cart ? L_.cart.cap : L_.hands * (1 + (st.party.mates || []).length);
}
/** A cart with something in it: slower on the road and worth a robber's while. */
export const cartLoaded = (st) => !!(st.party.cargo && st.party.cargo.cart && cargoLots(st.party.cargo) > 0);
// What a page snapshot may say of the cargo: a cart or not, whole lots of the province's goods within a cart's hold.
function cleanCargo(raw) {
  if (!raw || typeof raw !== "object") return emptyCargo();
  const lots = {};
  for (const g of ECON_GOODS) {
    const n = raw.lots && typeof raw.lots === "object" ? clamp(raw.lots[g], 0, RULES.econ.lot.cart.cap) : 0;
    if (n > 0) lots[g] = n;
  }
  return { cart: !!raw.cart, lots };
}
/** The reason the party cannot trade lots at a place now, or null. */
export function lotBlock(st, placeId) {
  const place = placeById(st, placeId);
  if (!place || !econNode(st, placeId)) return "no_market";
  if (st.dead) return "dead";
  if (st.pause) return "busy";
  if (!inPlace(st, placeId)) return "not_here";
  if (troubled(place, st.clock.t)) return "troubled";
  if (placeAttitude(st, placeId) <= RULES.econ.lot.cold) return "cold";
  const lord = st.people.find((p) => p.role === "lord" && p.place === placeId);
  if (lord && standingTier(factionStanding(st, lord.id)) <= RULES.econ.lot.cold) return "cold";
  return null;
}
// Walk `n` lots of a good through a node, one at a time, without changing it: how many go, the coins, and the stock and
// price they leave.
function lotWalk(node, good, n, side) {
  const E = RULES.econ;
  const L_ = E.lot;
  const size = L_.size[good], coin = L_.coin[good];
  const need = num(node.needs[good]);
  let stock = num(node.stock[good]);
  let price = Number.isFinite(node.price[good]) ? node.price[good] : 1;
  let coins = 0, done = 0;
  for (; done < n; done++) {
    if (side === "buy") {
      if (stock - size < E.keepDays * need) break; // only what the place can spare
      coins += coin * price * L_.buy;
      stock -= size;
    } else {
      if (stock + size > E.storeDays * Math.max(need, size)) break; // its stores are full
      coins += coin * price * L_.sell;
      stock += size;
    }
    price = clampF(price + (priceOf(need, stock) - price) * L_.pull, E.price.min, E.price.max);
  }
  return { n: done, coins: side === "buy" ? Math.ceil(coins - 1e-9) : Math.round(coins), stock, price };
}
/** What `n` lots of a good would cost (`buy`) or bring (`sell`) at a place now: `{ n, coins }` (fewer lots where the
 *  place cannot spare or take them all). The page shows it before the deal. */
export function lotQuote(st, placeId, good, n, side) {
  const node = econNode(st, placeId);
  if (!node || !ECON_GOODS.includes(good)) return { n: 0, coins: 0 };
  const w = lotWalk(node, good, Math.max(0, Math.floor(num(n))), side);
  return { n: w.n, coins: w.coins };
}
/** The market of a place for the party: every good it holds or wants, with its price word, what one lot costs and
 *  brings, how many lots it can spare and how many the party carries. */
export function lotMarket(st, placeId) {
  const node = econNode(st, placeId);
  if (!node) return [];
  const c = st.party.cargo || emptyCargo();
  const out = [];
  for (const g of ECON_GOODS) {
    const have = num(c.lots && c.lots[g]);
    if (!have && !(node.stock[g] > 0) && !(node.needs[g] > 0)) continue;
    const spare = lotWalk(node, g, RULES.econ.lot.cart.cap, "buy").n;
    const room = lotWalk(node, g, Math.max(1, have), "sell").n;
    out.push({ good: g, word: priceWord(econPriceAt(st, placeId, g)), buy: lotWalk(node, g, 1, "buy").coins || Math.ceil(RULES.econ.lot.coin[g] * node.price[g] * RULES.econ.lot.buy), sell: lotWalk(node, g, 1, "sell").coins, spare, room, have });
  }
  return out;
}
/** A price multiplier as a word, from the closed list: scarce, dear, fair, cheap, glut. */
export function priceWord(p) {
  return p >= 2 ? "scarce" : p >= 1.3 ? "dear" : p > 0.75 ? "fair" : p > 0.55 ? "cheap" : "glut";
}
/** Buy or sell lots of a good where the party stands. Buying takes only what the place can spare and the cargo can
 *  hold; selling puts the goods in the place's stores. The coins go through the ledger as trade. */
export function tradeLots(st, placeId, good, n, side) {
  const block = lotBlock(st, placeId);
  if (block) return fail(block);
  if (!ECON_GOODS.includes(good) || (side !== "buy" && side !== "sell")) return fail("bad_good");
  let want = Math.floor(num(n));
  if (want < 1) return fail("bad_count");
  const E = RULES.econ;
  const c = cargoOf(st);
  const node = econNode(st, placeId);
  if (side === "buy") {
    const room = cargoCap(st) - cargoLots(c);
    if (room <= 0) return fail("no_room");
    want = Math.min(want, room);
  } else {
    want = Math.min(want, num(c.lots[good]));
    if (want < 1) return fail("none_carried");
  }
  const before = Number.isFinite(node.price[good]) ? node.price[good] : 1;
  const w = lotWalk(node, good, want, side);
  if (w.n < 1) return fail(side === "buy" ? "no_spare" : "full_there");
  if (side === "buy" && st.party.purse < w.coins) return fail("no_coins");
  node.stock[good] = round1(w.stock);
  node.price[good] = w.price;
  const events = [];
  if (side === "buy") {
    money(st, "out", "trade", w.coins);
    c.lots[good] = num(c.lots[good]) + w.n;
    node.sold = round2(num(node.sold) + econWorth(good, w.n * (E.lot.size[good] || 1), before)); // what the place sold, for its tax, at the province's scale
  } else {
    money(st, "in", "trade", w.coins);
    c.lots[good] = num(c.lots[good]) - w.n;
    if (!(c.lots[good] > 0)) delete c.lots[good];
  }
  emit(st, events, { k: side === "buy" ? "lotsbought" : "lotssold", a: good, b: placeId, c: String(w.n), n: w.coins });
  // lots sold where a haul of the guild asks for them count toward it (phase 6)
  if (side === "sell") {
    let left = w.n;
    for (const h of st.guild.board.filter((x) => x.kind === "haul" && x.taken && !x.done && x.target === placeId && x.good === good)) {
      const by = Math.min(left, h.need - num(h.got));
      h.got = num(h.got) + by;
      left -= by;
      if (h.got >= h.need) finishContract(st, events, h);
    }
  }
  // bread brought where bread is short is remembered there, and spreads along its ties (phase 5)
  if (side === "sell" && good === "grain" && before >= E.hungry) {
    const by = Math.min(E.lot.fedMax, Math.floor(w.n / E.lot.fedLots) * E.lot.fed);
    if (by > 0) {
      shiftPlace(st, placeId, by);
      emit(st, events, { k: "fedplace", a: placeId, n: by });
    }
  }
  return { ok: true, events, n: w.n, coins: w.coins };
}
/** The cart's price in the town: dearer where timber is dear. */
export const cartPrice = (st, placeId) => Math.round(RULES.econ.lot.cart.cost * econDamped(econPriceAt(st, placeId, "timber"), 0.5));
/** Buy a cart in the town, or sell it back there for part of its price (only an empty one). */
export function tradeCart(st, side) {
  const here = placeAtCell(st, st.party.at[0], st.party.at[1]);
  if (!here || here.kind !== "town") return fail("not_town");
  const block = lotBlock(st, here.id);
  if (block) return fail(block);
  const c = cargoOf(st);
  const events = [];
  const price = cartPrice(st, here.id);
  if (side === "buy") {
    if (c.cart) return fail("has_cart");
    if (st.party.purse < price) return fail("no_coins");
    money(st, "out", "trade", price);
    c.cart = true;
    emit(st, events, { k: "cartbought", a: here.id, n: price });
    return { ok: true, events, coins: price };
  }
  if (!c.cart) return fail("no_cart");
  if (cargoLots(c) > L_hands(st)) return fail("cart_loaded");
  const back = Math.floor(price * RULES.econ.lot.cart.back);
  money(st, "in", "trade", back);
  c.cart = false;
  emit(st, events, { k: "cartsold", a: here.id, n: back });
  return { ok: true, events, coins: back };
}
const L_hands = (st) => RULES.econ.lot.hands * (1 + (st.party.mates || []).length);
// A lost fight takes the same share of every load as of the purse; returns the lots lost.
function loseCargo(st, events, frac) {
  const c = st.party.cargo;
  if (!c || !c.lots) return 0;
  let gone = 0;
  for (const g of Object.keys(c.lots)) {
    const k = Math.min(c.lots[g], Math.ceil(c.lots[g] * frac));
    c.lots[g] -= k;
    gone += k;
    if (!(c.lots[g] > 0)) delete c.lots[g];
  }
  if (gone > 0) emit(st, events, { k: "cargolost", n: gone });
  return gone;
}
// The goods' names and the lots they come in, for the log and the page.
const GOOD_NAMES = {
  en: { grain: "grain", stock: "livestock", timber: "timber", ore: "ore", salt: "salt", cloth: "cloth", tools: "tools", arms: "arms", hides: "hides", luxury: "fine goods" },
  uk: { grain: "зерно", stock: "худоба", timber: "деревина", ore: "руда", salt: "сіль", cloth: "сукно", tools: "знаряддя", arms: "зброя", hides: "шкури", luxury: "дорогі товари" },
};
const LOT_NAMES = {
  en: { grain: ["sack of grain", "sacks of grain"], stock: ["small herd", "small herds"], timber: ["bundle of timber", "bundles of timber"], ore: ["basket of ore", "baskets of ore"], salt: ["barrel of salt", "barrels of salt"], cloth: ["bolt of cloth", "bolts of cloth"], tools: ["crate of tools", "crates of tools"], arms: ["crate of arms", "crates of arms"], hides: ["bale of hides", "bales of hides"], luxury: ["chest of fine goods", "chests of fine goods"] },
  uk: { grain: ["мішок зерна", "мішки зерна", "мішків зерна"], stock: ["гурт худоби", "гурти худоби", "гуртів худоби"], timber: ["в'язка колод", "в'язки колод", "в'язок колод"], ore: ["кошик руди", "кошики руди", "кошиків руди"], salt: ["бочка солі", "бочки солі", "бочок солі"], cloth: ["сувій сукна", "сувої сукна", "сувоїв сукна"], tools: ["скриня знарядь", "скрині знарядь", "скринь знарядь"], arms: ["скриня зброї", "скрині зброї", "скринь зброї"], hides: ["тюк шкір", "тюки шкір", "тюків шкір"], luxury: ["скринька дорогих товарів", "скриньки дорогих товарів", "скриньок дорогих товарів"] },
};
export const econGoodName = (g, lang) => GOOD_NAMES[langOf(lang)][g] || g;
// The works of a place in words (phase 7).
const WORK_NAMES = {
  en: { mill: "a mill", smithy: "a smithy", tannery: "a tannery", mine: "a mine", fishery: "a fishery", market: "a market", weaver: "a weaver's shop", sawmill: "a sawmill", saltpan: "salt pans", palisade: "a palisade" },
  uk: { mill: "млин", smithy: "кузня", tannery: "чинбарня", mine: "копальня", fishery: "рибальня", market: "торжище", weaver: "ткацька майстерня", sawmill: "тартак", saltpan: "солеварня", palisade: "частокіл" },
};
export const econWorkName = (w, lang) => WORK_NAMES[langOf(lang)][w] || w;
/** "3 sacks of grain": a count with its lot's noun. */
// what may stand on the party's plot in the town, as the journal says it
const PLOT_BUILD_NAMES = { en: { workshop: "a workshop", store: "a store", house: "a house" }, uk: { workshop: "майстерню", store: "склад", house: "дім" } };
export const plotBuildName = (k, lang) => PLOT_BUILD_NAMES[langOf(lang)][k] || k;
export const lotWords = (g, n, lang) => `${n} ${pluralForm(n, LOT_NAMES[langOf(lang)][g] || [g, g])}`;

// ---------- a place's plate: what the party can learn of a settlement at a glance (phase 4) ----------
// Bands and words of closed lists, never the tables (decision 2): how the place regards the party, how big it is, how
// well it lives and keeps order, whose it is and how that lord stands with the party, how heavy the tax, what is short
// and what is cheap, and what the province has lately done there.
const band5 = (n) => (n < 20 ? 0 : n < 40 ? 1 : n < 60 ? 2 : n < 80 ? 3 : 4);
export function placePlate(st, placeId) {
  const place = placeById(st, placeId);
  const node = econNode(st, placeId);
  if (!place || !node) return null;
  const E = RULES.econ;
  const e = st.econ;
  const liege = node.liege ? personById(st, node.liege) : place.kind === "castle" || place.kind === "fortress" ? st.people.find((p) => p.role === "lord" && p.place === placeId) || null : null;
  const tie = node.liege && (e.ties || []).find((x) => x.kind === "liege" && x.a === `place:${placeId}` && x.b === `lord:${node.liege}`);
  const purse = liege && e.lords ? e.lords[liege.id] : null;
  const priced = ECON_GOODS.map((g) => [g, Number.isFinite(node.price[g]) ? node.price[g] : 1]).filter(([g]) => node.stock[g] > 0 || node.needs[g] > 0);
  const since = st.clock.t - E.factDays * 1440;
  return {
    kind: place.kind,
    attitude: placeAttitude(st, placeId),
    size: node.pop < 30 ? 0 : node.pop < 60 ? 1 : node.pop < 120 ? 2 : 3,
    prosper: band5(node.prosper),
    order: band5(node.order),
    lord: liege ? liege.id : null,
    lordTier: liege ? standingTier(factionStanding(st, liege.id)) : null,
    policy: purse ? purse.policy : null,
    tax: place.kind === "village" ? (node.tax <= E.tax.generous ? 0 : node.tax <= E.tax.fair ? 1 : node.tax < E.tax.greedy ? 2 : 3) : null,
    loyal: tie ? standingTier(tie.score) : null,
    hungry: (node.price.grain || 1) >= E.hungry,
    owes: num(node.owes) > 0,
    short: priced.filter(([, p]) => p >= 1.3).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([g]) => g),
    cheap: priced.filter(([, p]) => p <= 0.75).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3).map(([g]) => g),
    facts: (e.facts || []).filter((f) => f.place === placeId && f.t >= since).map((f) => f.k).filter((k, i, all) => all.indexOf(k) === i),
    // a town's fair: 0 while it is on, the days to it when it is `fair.soon` days off or nearer, else null
    fair: (() => {
      const n = fairIn(st, placeId);
      return n != null && n <= E.fair.soon ? n : null;
    })(),
  };
}

// ---------- ties move and the lords plan ----------
// The ties under the standing are no longer still: a village's tie to its lord follows how it lives under him, a road's
// trade tie follows its caravan, a pact fades. Lords take new plans (fronts of the DM) from shortage and plenty:
// feeding a hungry village, raising tax, squeezing a rival's village, binding a pact with the town. All of it is code;
// no model is asked (a model may word a lord's plan later, with this as its fallback).
const tieFind = (e, a, b, kind) => (e.ties || []).find((x) => x.kind === kind && ((x.a === a && x.b === b) || (x.a === b && x.b === a))) || null;
function tieMove(tie, by) {
  if (tie) tie.score = clamp(tie.score + by, -100, 100);
}
function tieToward(tie, target, step) {
  if (!tie) return;
  const d = Math.round(target) - tie.score;
  tie.score = clamp(tie.score + Math.max(-step, Math.min(step, d)), -100, 100);
}
/** The pact between a lord and the town, while it stands. */
export function lordPact(st, lordId) {
  const e = st.econ;
  if (!e) return null;
  const town = st.places.find((p) => p.kind === "town");
  const t = town && tieFind(e, `place:${town.id}`, `lord:${lordId}`, "pact");
  return t && t.score > 0 ? t : null;
}
// A road between the town and a village of a lord who has a pact with the town: the pact's lord, or null.
function roadPact(st, e, link) {
  const pa = placeById(st, link.a), pb = placeById(st, link.b);
  if (!pa || !pb) return null;
  const village = pa.kind === "village" && pb.kind === "town" ? link.a : pb.kind === "village" && pa.kind === "town" ? link.b : null;
  const node = village && e.nodes.find((n) => n.place === village);
  return node && node.liege && lordPact(st, node.liege) ? node.liege : null;
}
function econTiesDay(st, e, traded, d) {
  const E = RULES.econ;
  for (const node of e.nodes) {
    const place = placeById(st, node.place);
    if (!place || !node.liege || (place.kind !== "village" && place.kind !== "town")) continue;
    const tie = tieFind(e, `place:${node.place}`, `lord:${node.liege}`, "liege");
    const hungry = (node.price.grain || 1) >= E.hungry;
    const heavy = place.kind === "village" ? Math.max(0, (node.tax - E.tax.fair) * 10) : 0;
    const target = E.liegeBase + (node.prosper - 50) * E.liegeProsper - (hungry ? E.liegeHungry : 0) - (num(node.owes) > 0 ? E.liegeOwes : 0) - heavy * E.liegeTax;
    tieToward(tie, target, E.tieStep);
    // bread gone dear is a fact of the place, once as it crosses
    if (hungry && !node.hungry) econFact(e, { t: d * 1440, k: "shortage", place: node.place, good: "grain" }, st);
    if (hungry) node.hungry = 1;
    else delete node.hungry;
  }
  for (const link of e.links) {
    const tie = tieFind(e, `place:${link.a}`, `place:${link.b}`, "trade");
    if (!tie) continue;
    if (traded.has(link)) tie.score = Math.min(E.tradeMax, tie.score + E.tradeGain);
    else tieToward(tie, E.seedTie.trade, E.tradeGain);
  }
  e.ties = e.ties.filter((x) => {
    if (x.kind !== "pact" || !String(x.a).startsWith("place:")) return true;
    x.score = clamp(x.score - E.pactFade, -100, 100);
    return x.score > 0;
  });
}
// How a place lives moves with what it eats, what it pays and what befalls it (phase 6): prosperity and order walk a
// small step a day toward their mark; crossing into plenty and a good falling to a glut are facts of the place.
function econDriftDay(st, e, t) {
  const E = RULES.econ, D = E.drift;
  for (const node of e.nodes) {
    const place = placeById(st, node.place);
    if (!place) continue;
    if (place.kind === "village" || place.kind === "town") {
      const bread = Number.isFinite(node.price.grain) ? node.price.grain : 1;
      const hungry = bread >= E.hungry, raided = troubled(place, t);
      const heavy = place.kind === "village" ? Math.max(0, (node.tax - E.tax.fair) * 10) : 0;
      const P = D.prosper, O = D.order;
      const pTarget = P.base - (hungry ? P.hungry : 0) + (bread <= P.cheapPrice ? P.cheap : 0) - (raided ? P.raided : 0);
      const oTarget = O.base - (hungry ? O.hungry : 0) - (raided ? O.raided : 0) - heavy * O.tax;
      const was = node.prosper;
      node.prosper = round1(Math.max(0, Math.min(100, node.prosper + Math.max(-D.step, Math.min(D.step, pTarget - node.prosper)))));
      node.order = round1(Math.max(0, Math.min(100, node.order + Math.max(-D.step, Math.min(D.step, oTarget - node.order)))));
      if (was < D.rich && node.prosper >= D.rich) econFact(e, { t, k: "prosper", place: node.place }, st);
    }
    // a good that falls to a glut, once as it crosses; the mark is kept on the node until the price rises again
    const glut = ECON_GOODS.filter((g) => (node.stock[g] || 0) > 0 && (node.price[g] ?? 1) <= D.glut);
    const before = Array.isArray(node.glut) ? node.glut : [];
    const fresh = glut.filter((g) => !before.includes(g));
    if (fresh.length) econFact(e, { t, k: "glut", place: node.place, good: fresh.sort((a, b) => (node.price[a] ?? 1) - (node.price[b] ?? 1) || (a < b ? -1 : 1))[0] }, st);
    if (glut.length) node.glut = glut;
    else delete node.glut;
  }
}
const econPlaceKind = (st, n) => (placeById(st, n.place) || {}).kind;
const lordShort = (purse) => purse.coin < purse.garrison * RULES.econ.wage * RULES.econ.taxWeeks;
/** A lord's plan from the economy, or null: feed a hungry village, raise tax, squeeze a rival's village, a pact. */
export function lordPlan(st, lord) {
  const e = st.econ;
  const E = RULES.econ;
  const purse = e && e.lords ? e.lords[lord.id] : null;
  if (!purse) return null;
  const mine = e.nodes.filter((n) => n.liege === lord.id && econPlaceKind(st, n) === "village");
  const hungry = mine.filter((n) => (n.price.grain || 1) >= E.hungry).sort((a, b) => b.price.grain - a.price.grain || (a.place < b.place ? -1 : 1))[0];
  if (hungry && purse.coin >= E.reliefCoin) return { goal: "protect", target: hungry.place, place: hungry.place };
  if (purse.policy !== "generous" && lordShort(purse) && mine.some((n) => n.tax < E.taxMax)) return { goal: "tax", target: lord.id, place: purse.seat };
  const rival = rivalOf(st, lord);
  if (rival && (purse.policy === "warlike" || purse.policy === "greedy") && lordShort(purse)) {
    const prey = e.nodes.filter((n) => n.liege === rival.id && econPlaceKind(st, n) === "village" && n.prosper >= 55).sort((a, b) => b.prosper - a.prosper || (a.place < b.place ? -1 : 1))[0];
    if (prey) return { goal: "extort", target: rival.id, place: prey.place };
  }
  const town = e.nodes.find((n) => econPlaceKind(st, n) === "town");
  if (town && !lordPact(st, lord.id)) {
    for (const g of ECON_GOODS) {
      if ((town.price[g] || 1) >= E.pactDear && mine.some((n) => (n.price[g] || 1) <= E.pactCheap)) return { goal: "trade_pact", target: town.place, place: town.place };
    }
  }
  return null;
}
// What a finished plan does to the province.
function endLordPlan(st, f) {
  const e = st.econ;
  const E = RULES.econ;
  if (!e || !e.lords || !e.lords[f.owner]) return;
  const purse = e.lords[f.owner];
  const t = st.clock.t;
  const node = (id) => e.nodes.find((n) => n.place === id) || null;
  const P = E.plan;
  if (f.goal === "protect") {
    const v = node(f.place);
    if (!v || purse.coin < E.reliefCoin) return;
    purse.coin = round2(purse.coin - E.reliefCoin);
    let want = E.reliefDays * (v.needs.grain || nodeNeeds(v).grain || 0);
    const town = e.nodes.find((n) => econPlaceKind(st, n) === "town");
    if (town) {
      const take = Math.max(0, Math.min(want, num(town.stock.grain) - E.keepDays * num(town.needs.grain)));
      town.stock.grain = round1(num(town.stock.grain) - take);
    }
    v.stock.grain = round1(num(v.stock.grain) + want); // what the town could not give, the lord bought beyond the province
    v.order = clamp(v.order + P.protect.order, 0, 100);
    v.prosper = clamp(v.prosper + P.protect.prosper, 0, 100);
    tieMove(tieFind(e, `place:${v.place}`, `lord:${f.owner}`, "liege"), P.protect.liege);
    econFact(e, { t, k: "relief", place: v.place, good: "grain" }, st);
  } else if (f.goal === "tax") {
    for (const v of e.nodes.filter((n) => n.liege === f.owner && econPlaceKind(st, n) === "village")) {
      v.tax = clampF(v.tax + E.taxStep, 0, E.taxMax);
      v.order = clamp(v.order + P.tax.order, 0, 100);
      tieMove(tieFind(e, `place:${v.place}`, `lord:${f.owner}`, "liege"), P.tax.liege);
      econFact(e, { t, k: "tax_raise", place: v.place }, st);
    }
  } else if (f.goal === "extort") {
    const v = node(f.place);
    const seat = purse.seat && node(purse.seat);
    if (!v || !seat) return;
    for (const g of ["grain", "stock"]) {
      const spare = Math.max(0, num(v.stock[g]) - E.keepDays * num(v.needs[g]));
      const take = round1(spare * E.extortShare);
      if (!(take > 0)) continue;
      v.stock[g] = round1(num(v.stock[g]) - take);
      seat.stock[g] = round1(num(seat.stock[g]) + take);
    }
    v.order = clamp(v.order + P.extort.order, 0, 100);
    v.prosper = clamp(v.prosper + P.extort.prosper, 0, 100);
    tieMove(tieFind(e, `lord:${f.owner}`, `lord:${f.target}`, "rival"), P.extort.rival);
    if (v.liege) tieMove(tieFind(e, `place:${v.place}`, `lord:${v.liege}`, "liege"), P.extort.ownLiege);
    econFact(e, { t, k: "extort", place: v.place }, st);
  } else if (f.goal === "trade_pact") {
    const a = `place:${f.place}`, b = `lord:${f.owner}`;
    const tie = tieFind(e, a, b, "pact");
    if (tie) tie.score = Math.max(tie.score, E.pactScore);
    else e.ties.push({ a, b, kind: "pact", score: E.pactScore, since: t });
    if (e.ties.length > E.tiesMax) e.ties.splice(0, e.ties.length - E.tiesMax);
    econFact(e, { t, k: "pact", place: f.place }, st);
  }
}
/** How a deed toward a place spreads one step along the province's ties: its trade partners take `spread.trade` of it,
 *  its liege's rival `spread.rival` (a small minus). The liege's own share is the standing's (`RULES.standing.lord`). */
function spreadPlace(st, placeId, by) {
  const e = st.econ;
  const S = RULES.econ.spread;
  if (!e || !by) return;
  const me = `place:${placeId}`;
  for (const x of e.ties || []) {
    if (x.kind !== "trade" || (x.a !== me && x.b !== me)) continue;
    const other = (x.a === me ? x.b : x.a).slice(6);
    if (placeById(st, other)) shiftPlace(st, other, by * S.trade, true);
  }
  const node = econNode(st, placeId);
  const liege = node && node.liege ? personById(st, node.liege) : null;
  const rival = liege ? rivalOf(st, liege) : null;
  if (rival) shiftFaction(st, rival.id, by * S.rival);
}

// ---------- standing: what factions and places make of the party ----------
// `f` holds a number per faction key: "band", "guild" or a lord's person id; `g` a gratitude per settlement id. Code moves
// them from the log's entries (the same ones the memory files as deeds) and the model only hears the word.
export function emptyStanding() {
  return { v: 1, f: {}, g: {} };
}
// ---------- how a person looks ----------
// `look` is what the page binds to a person at the first talk and saves: `{ face, sex, age }`. The face is the key of a
// painted set (`faceKey` of the page: the set's id without its finish), the sex `f` or `m`, the age a number. The first
// binding wins: nothing later (a bigger pool, a page's snapshot) changes it. The one exception (`looksV` 2): the sets of
// the first tries are gone, so a person who wore one, or waited to be picked the old way, is bound afresh, once.
const FACE_KEY = /^[a-z0-9._-]{1,40}$/;
const RETIRED_FACE = /^(human|elf)-f-[1-4]$/;
export function cleanLook(raw, prev) {
  if (prev && prev.face) return prev;
  if (raw && typeof raw === "object" && typeof raw.face === "string" && FACE_KEY.test(raw.face) && !RETIRED_FACE.test(raw.face)) {
    return { face: raw.face, sex: raw.sex === "m" ? "m" : "f", age: clamp(raw.age, 0, 120) };
  }
  return null;
}
export function ensureLooks(st) {
  if (st.looksV === 2) return st;
  for (const p of [...(st.people || []), ...(st.folk || [])]) if (p.look && (!p.look.face || RETIRED_FACE.test(p.look.face))) delete p.look;
  st.looksV = 2;
  return st;
}
/** The page binds a look: it counts only for a person who has none yet. */
export function bindLook(st, personId, look) {
  const p = personById(st, personId);
  if (!p) return fail("no_one");
  const next = cleanLook(look, null);
  if (!next || !next.face) return fail("bad_look");
  if (p.look && p.look.face) return { ok: true, events: [], look: p.look, kept: true };
  p.look = next;
  return { ok: true, events: [], look: p.look };
}
/** Another painted face for one who walks with the hero, picked by the player: the only rebinding there is, and only
 * through its route (a page's snapshot never changes a bound face). */
export function chooseLook(st, personId, face) {
  const p = (st.party.mates || []).some((m) => m.id === personId) ? personById(st, personId) : null;
  if (!p) return fail("no_one");
  const next = cleanLook({ face, sex: p.look?.sex || p.sex, age: p.look?.age ?? 30 }, null);
  if (!next) return fail("bad_look");
  p.look = next;
  return { ok: true, events: [], look: next };
}
export function ensureStanding(st) {
  if (!st.standing || st.standing.v !== 1 || typeof st.standing.f !== "object" || typeof st.standing.g !== "object") st.standing = emptyStanding();
  return st.standing;
}
/** The faction keys of a world, in a fixed order: the band, the guild, the lords. */
export const factionKeys = (st) => ["band", "guild", ...lordsOf(st).map((l) => l.id)];
export const factionStanding = (st, key) => num(st.standing && st.standing.f && st.standing.f[key]);
export const placeGratitude = (st, placeId) => num(st.standing && st.standing.g && st.standing.g[placeId]);
/** How a settlement regards the party, -2 cold .. 2 warm, from its gratitude. 0 is "hardly knows you": most deeds move nothing here. */
export const placeAttitude = (st, placeId) => {
  const g = placeGratitude(st, placeId);
  return g <= -15 ? -2 : g < 0 ? -1 : g < 5 ? 0 : g < 30 ? 1 : 2;
};
/** The section of a number, -2 hostile .. 2 allied. */
export const standingTier = (n) => {
  const w = RULES.standing.words;
  return n < w[0] ? -2 : n < w[1] ? -1 : n <= w[2] ? 0 : n <= w[3] ? 1 : 2;
};
const STANDING_WORDS = {
  en: ["hostile", "unfriendly", "neutral", "friendly", "allied"],
  uk: ["ворожі", "неприязні", "нейтральні", "приязні", "союзні"],
};
export const standingWord = (n, lang) => STANDING_WORDS[langOf(lang)][standingTier(num(n)) + 2];
// ---------- what a place has heard of the party (idea 24, pass P06) ----------
// Code gives the one fact a person may open with; the model only words it, and the plain talk uses the same one.
// `about`: defended | hid | worked (the party's latest deed in the person's place, newest first) or warm | cold (only how
// the place regards the party). Null: nothing is known there, so nothing is said.
export function heardOf(st, person) {
  if (!person || (st.band && person.id === st.band.leader)) return null; // the band's leader has the meeting and the band's stance
  const placeId = person.place || (person.folk && person.folk.home) || null;
  const place = placeId ? placeById(st, placeId) : null;
  // fame (pass P31): one who came looking for the hero says so; from "known" a stranger greets the hero by their name
  const f = fameNow(st);
  const tier = f.tier;
  const first = !(person.seen && num(person.seen.n) > 1); // an old acquaintance does not greet the hero as a stranger would
  // an ill name is not greeted by name; the place's own regard below still speaks
  const fame = person.sought && first ? { about: "sought", place: null } : tier >= 2 && first && !f.bad ? { about: tier >= 3 ? "famous" : "known", place: null } : null;
  if (!place) return fame;
  const since = st.clock.t - RULES.standing.heardDays * 1440;
  const log = st.log || [];
  for (let i = log.length - 1; i >= 0 && num(log[i].t) >= since; i--) {
    const e = log[i];
    if (e.k === "thanks" && e.a === place.id) return { about: "defended", place: place.id };
    if (e.k === "hid" && e.a === place.id) return { about: "hid", place: place.id };
    if (e.k === "done") {
      const c = ((st.guild && st.guild.board) || []).find((x) => x.id === e.a);
      if (c && c.target === place.id) return { about: "worked", place: place.id };
    }
  }
  if (fame) return fame;
  const at = placeAttitude(st, place.id);
  return at >= 1 ? { about: "warm", place: place.id } : at <= -1 ? { about: "cold", place: place.id } : null;
}
const HEARD = {
  en: {
    defended: (n) => `I hear you stood up for ${n}.`,
    hid: (n) => `I hear you hid while ${n} burned.`,
    worked: (n) => `I hear you did work for ${n}.`,
    warm: () => "People here speak well of your party.",
    cold: () => "People here do not speak kindly of your party.",
    sought: (n, who) => (who ? `So you are ${who}. I came a long way to find you.` : "So it is you. I came a long way to find you."),
    known: (n, who) => (who ? `You must be ${who}. Word of you has reached us.` : "I know your face. Word of you has reached us."),
    famous: (n, who) => (who ? `${who}, here? Your name walks ahead of you.` : "You, here? Your name walks ahead of you."),
  },
  uk: {
    defended: (n) => `Чув, ви заступилися за ${n}.`,
    hid: (n) => `Чув, ви сховалися, поки ${n} горіло.`,
    worked: (n) => `Чув, ви виконали роботу для ${n}.`,
    warm: () => "Тут про ваш загін говорять добре.",
    cold: () => "Тут про ваш загін говорять недобре.",
    sought: (n, who) => (who ? `То це ви, ${who}? Я вже давно вас шукаю.` : "То це ви? Я вже давно вас шукаю."),
    known: (n, who) => (who ? `Ви ж ${who}? Чутки про вас дійшли й до нас.` : "Знайоме обличчя. Чутки про вас дійшли й до нас."),
    famous: (n, who) => (who ? `${who}, тут? Ваше ім'я йде попереду вас.` : "Ви, тут? Ваше ім'я йде попереду вас."),
  },
};
/** The fact as one plain sentence, or "". */
export function heardLine(st, person, lang) {
  const h = heardOf(st, person);
  if (!h) return "";
  const l = langOf(lang || st.lang);
  const pl = h.place ? placeById(st, h.place) : null;
  return HEARD[l][h.about](pl ? pl.name : "?", nickPhrase(st, l));
}
function shiftFaction(st, key, by) {
  const S = RULES.standing;
  const so = ensureStanding(st);
  so.f[key] = clamp(num(so.f[key]) + by, S.min, S.max);
}
function shiftPlace(st, placeId, by, quiet) {
  const S = RULES.standing;
  const so = ensureStanding(st);
  so.g[placeId] = clamp(num(so.g[placeId]) + by, S.gMin, S.gMax);
  if (!quiet) spreadPlace(st, placeId, by); // one step along the province's ties
}
/** One log entry, as a deed that moves standing (nothing moves for a kind that is not in the list). */
export function standingFromEvent(st, e) {
  const S = RULES.standing;
  const village = typeof e.a === "string" && placeById(st, e.a) ? e.a : null;
  const lord = village ? villageLord(st, village) : null;
  switch (e.k) {
    case "fight":
      if (e.a === "band") shiftFaction(st, "band", e.b === "yesbut" || e.b === "full" ? S.band.won : S.band.lost);
      break;
    case "paid":
      if (e.a === "band") shiftFaction(st, "band", S.band.paid);
      break;
    case "fled":
      if (e.a === "band") shiftFaction(st, "band", S.band.fled);
      break;
    case "waved":
      shiftFaction(st, "band", RULES.standing.wavedStep);
      break;
    case "thanks":
      shiftFaction(st, "band", S.band.defended);
      if (village) shiftPlace(st, village, S.place.defended);
      if (lord) shiftFaction(st, lord.id, S.lord.defended);
      break;
    case "hid":
      if (village) shiftPlace(st, village, S.place.hid);
      if (lord) shiftFaction(st, lord.id, S.lord.hid);
      break;
    case "done": {
      shiftFaction(st, "guild", S.guild.done);
      const c = (st.guild.board || []).find((x) => x.id === e.a);
      if (c && placeById(st, c.target)) {
        shiftPlace(st, c.target, S.place.done);
        const owner = villageLord(st, c.target);
        if ((c.kind === "clear" || c.kind === "remove" || c.kind === "hunt") && owner) shiftFaction(st, owner.id, S.lord.cleared);
      }
      break;
    }
    case "refused":
    case "expired":
    case "debtdefault":
    case "rank":
      shiftFaction(st, "guild", S.guild[e.k]);
      break;
    default:
  }
}
/** Once in `driftDays` world days every number steps `drift` points toward 0. */
export function driftStanding(st) {
  const S = RULES.standing;
  const day = Math.floor(st.clock.t / 1440);
  if (!S.driftDays || day % S.driftDays !== 0) return;
  const so = ensureStanding(st);
  for (const m of [so.f, so.g]) {
    for (const k of Object.keys(m)) {
      const v = num(m[k]);
      m[k] = v > 0 ? Math.max(0, v - S.drift) : Math.min(0, v + S.drift);
      if (m[k] === 0) delete m[k];
    }
  }
}
// What a page snapshot may say of standing: known keys only, every number within its bounds.
function cleanStanding(raw, prev, st) {
  const S = RULES.standing;
  const out = emptyStanding();
  if (!raw || typeof raw !== "object" || raw.v !== 1) return prev && prev.v === 1 ? JSON.parse(JSON.stringify(prev)) : out;
  const keys = new Set(factionKeys(st));
  for (const [k, v] of Object.entries(raw.f && typeof raw.f === "object" ? raw.f : {})) if (keys.has(k)) out.f[k] = clamp(v, S.min, S.max);
  for (const [k, v] of Object.entries(raw.g && typeof raw.g === "object" ? raw.g : {})) if (placeById(st, k)) out.g[k] = clamp(v, S.gMin, S.gMax);
  return out;
}

// ---------- fame and the name the land gives (pass P31: sheet ideas A11 "A name earned" + B60 "Fame tiers") ----------
// Code decides, the model tells: fame is read from standing and titles, the nickname is the hero's most telling title
// once anyone has heard of them. `st.fame` is only the last word the journal gave ({ tier, nick, nn }), kept so
// a change is told once and so the voice plugin can put it in a prompt; every effect reads `fameNow`.
export const FAME_TIERS = ["unknown", "heard", "known", "famous", "legend"];
const FAME_WORDS = {
  en: ["unknown", "heard of", "known", "famous", "a legend"],
  uk: ["вас ніхто не знає", "про вас чули", "вас знають", "вас славлять", "легенда"], // no gender: the hero's is not known
};
export const fameWord = (tier, lang) => FAME_WORDS[langOf(lang)][clamp(tier, 0, 4)];
/** The fame points: `RULES.fame.deed` for every point of standing either way, and `RULES.fame.title` per title worn. */
export function famePoints(st) {
  const so = st.standing || {};
  let n = awayFame(st, "abs");
  for (const m of [so.f, so.g]) for (const v of Object.values(m && typeof m === "object" ? m : {})) n += Math.abs(num(v));
  return Math.round(RULES.fame.deed * n + RULES.fame.title * (st.party ? heroTitles(st).length : 0));
}
// What the standing of the other provinces adds here: `st.fameAway` keeps each province's standing as
// it was left (`abs`, the sign-blind sum; `rep`, the signed one) and its share by distance, set on each crossing.
const awayFame = (st, key) => (Array.isArray(st.fameAway) ? st.fameAway : []).reduce((n, a) => n + num(a && a[key]) * num(a && a.share), 0);
/** The standing sums of one province, as `fameAway` keeps them. */
export function standingSums(st) {
  const so = st.standing || {};
  let abs = 0;
  let rep = 0;
  for (const m of [so.f, so.g]) for (const v of Object.values(m && typeof m === "object" ? m : {})) abs += Math.abs(num(v));
  for (const [k, v] of Object.entries(so.f && typeof so.f === "object" ? so.f : {})) if (k !== "band") rep += num(v);
  for (const v of Object.values(so.g && typeof so.g === "object" ? so.g : {})) rep += num(v);
  return { abs, rep };
}
/** Steps over the world's province graph from `pid` to every province it reaches. */
export function provinceSteps(world, pid) {
  const d = { [pid]: 0 };
  const queue = [pid];
  while (queue.length) {
    const at = queue.shift();
    for (const nb of (provinceOf(world, at) || {}).neighbours || []) if (d[nb] === undefined) { d[nb] = d[at] + 1; queue.push(nb); }
  }
  return d;
}
/** The other provinces' standing after a crossing from `from` into `to`: the one left is kept as it is now, the one entered
 *  leaves the list (its own standing comes back with it), and every share is measured again from `to`. */
export function fameAwayAfter(st, world, from, to) {
  const list = (Array.isArray(st.fameAway) ? st.fameAway : []).filter((a) => a && a.pid !== from && a.pid !== to);
  const sums = standingSums(st);
  if (sums.abs > 0) list.push({ pid: from, abs: sums.abs, rep: sums.rep });
  const steps = provinceSteps(world, to);
  return list.map((a) => ({ pid: a.pid, abs: num(a.abs), rep: num(a.rep), share: num(RULES.fame.away[(steps[a.pid] ?? Infinity) - 1]) }));
}
export const fameTier = (pts) => RULES.fame.edges.filter((e) => num(pts) >= e).length;
/** The highest fame tier the party's guild rank allows. */
export function fameCap(st) {
  const i = RULES.ranks.indexOf(st.party && st.party.rank);
  return RULES.fame.rankCap[Math.max(0, i)];
}
/** The repute: good or ill name, the signed sum of the places' gratitude and the lords' and the guild's
 *  standing; the band's number is left out. */
export function fameRepute(st) {
  const so = st.standing || {};
  let n = awayFame(st, "rep");
  for (const [k, v] of Object.entries(so.f && typeof so.f === "object" ? so.f : {})) if (k !== "band") n += num(v);
  for (const v of Object.values(so.g && typeof so.g === "object" ? so.g : {})) n += num(v);
  return Math.round(n);
}
/** The first rank whose cap is above `tier`, or null. */
const fameRankFor = (tier) => RULES.ranks.find((_, i) => RULES.fame.rankCap[i] > tier) || null;
/** Fame as it is now: { pts, tier, nick (a title id, or null), next (the points of the next tier, or null), raw (the tier
 *  the points alone reach), held (the rank that would open the next tier when the rank holds it back, else null),
 *  repute, bad (an ill name) }. */
export function fameNow(st) {
  const pts = famePoints(st);
  const raw = fameTier(pts);
  const tier = Math.min(raw, fameCap(st));
  const top = st.party ? heroTitles(st)[0] : null;
  const repute = fameRepute(st);
  return {
    pts, tier, raw, nick: tier >= 1 && top ? top : null, next: tier < RULES.fame.edges.length ? RULES.fame.edges[tier] : null,
    held: raw > tier ? fameRankFor(tier) : null, repute, bad: repute <= RULES.fame.bad,
  };
}
/** What a tier does: { inn, buy } in per cent, `foeLess`, `sought`, `greet`. An ill name turns the discounts
 *  into surcharges and takes away the greeting, the seekers and the friendlier road. */
export function fameEffects(tier, bad) {
  const R = RULES.fame;
  const t = clamp(tier, 0, 4);
  return bad
    ? { inn: -R.innPct[t], buy: -R.buyPct[t], foeLess: 0, sought: 0, greet: false }
    : { inn: R.innPct[t], buy: R.buyPct[t], foeLess: R.foeLess[t], sought: R.sought[t], greet: t >= 2 };
}
const fameFx = (st) => { const f = fameNow(st); return fameEffects(f.tier, f.bad); };
/** How a nickname sounds to a band: "dread" (a kind title, one that frightens or hits hard), "laugh" (a joke or a runner),
 *  or "" (plain). */
export function nickTone(id) {
  if (!id) return "";
  if (kindTitle(id)) return "dread";
  const t = TITLES[id];
  if (!t) return "";
  if (t.group === "fun" || num(t.w.flee) > 0) return "laugh";
  return num(t.b.fear) > 0 || num(t.b.hit) >= 3 ? "dread" : "";
}
/** What the nickname does to a band's toll, in per cent (only once the band has heard of the hero). */
export function nickTollPct(st) {
  const f = fameNow(st);
  const tone = nickTone(f.nick);
  return tone === "dread" ? RULES.fame.dreadNick : tone === "laugh" ? RULES.fame.laughNick : 0;
}
/** The hero as the land calls them: "Mara the Open-handed" / "Мара Щедра"; without a name, the nickname alone; "" when none. */
export function nickPhrase(st, lang, id) {
  const nick = id === undefined ? fameNow(st).nick : id;
  if (!nick) return "";
  const l = langOf(lang || st.lang);
  const t = titleName(nick, l);
  const name = text(st.party && st.party.name, 40);
  if (l === "uk") return name ? `${name} ${t}` : t;
  const the = /^the /i.test(t) ? t : `the ${t}`;
  return name ? `${name} ${the}` : the.replace(/^t/, "T");
}
const fameNames = (id) => (id ? { en: titleName(id, "en"), uk: titleName(id, "uk") } : null);
// Compare fame with the last word the journal gave, and tell a change once: a new tier (`fame`, n 1 up or -1 down, with
// the nickname), a new nickname at the same tier (`nick`), or the name turning ill or clearing (`repute`, n -1 ill, 1 clear). A world without the last word, or with one from before this was added (no `v`), takes it silently.
const fameWordOf = (now) => ({ v: 2, tier: now.tier, nick: now.nick, nn: fameNames(now.nick), bad: now.bad ? 1 : 0 });
function updateFame(st, events) {
  if (!st.party) return;
  const now = fameNow(st);
  const was = st.fame && Number.isInteger(st.fame.tier) && st.fame.v === 2 ? st.fame : null;
  st.fame = fameWordOf(now);
  if (!was || !events) return;
  if (now.tier !== was.tier) emit(st, events, { k: "fame", a: FAME_TIERS[now.tier], ...(now.nick ? { b: now.nick } : {}), n: now.tier > was.tier ? 1 : -1 });
  else if (now.nick && now.nick !== was.nick) emit(st, events, { k: "nick", b: now.nick });
  if (!!now.bad !== !!was.bad) emit(st, events, { k: "repute", n: now.bad ? -1 : 1 });
}
// What a page snapshot may say of the last word: a tier within bounds; the nickname is read again from the counts. A word
// from before this was added is replaced by today's fame, so the new pace is not told as a fall.
function cleanFame(raw, prev, st) {
  const ok = (w) => w && typeof w === "object" && Number.isInteger(w.tier) && w.v === 2;
  const pick = ok(raw) ? raw : ok(prev) ? prev : null;
  const now = fameNow(st);
  if (!pick) return fameWordOf(now);
  const held = st.party ? heroTitles(st) : [];
  const nick = typeof pick.nick === "string" && held.includes(pick.nick) ? pick.nick : now.nick;
  return { v: 2, tier: clamp(pick.tier, 0, 4), nick, nn: fameNames(nick), bad: pick.bad ? 1 : 0 };
}

// ---------- meeting and fights ----------
function partyMod(st) {
  return sheetMod(st.party.sheet, st.party.rank, st.party.level);
}
// what each choice of an encounter would risk, for the screen (odds in words are made from these)
export function fightOdds(st, strength) {
  return bandOdds(quickFightMod(st, strength));
}
// A quick fight uses the same opponent count as the field battle. `company` permits solo balance checks until hiring exists.
export function quickCountAdjustment(foes, allies) {
  const party = Math.max(1, allies);
  const gang = foes >= RULES.quickGangFrom ? RULES.quickGangStep[party] : undefined;
  return -Math.round((gang ?? RULES.quickCountStep) * (foes / party - 1));
}
export function quickFightMod(st, strength, company) {
  const ps = st.pause;
  const base = partyMod(st) - (strength - 6) - levelFightMod(ps && (ps.kind === "band" || ps.kind === "raid") ? roamLevel(st, st.band) : ps && ps.level) + perkFightMod(st, company) + foeFightMod(st, company);
  if (!ps || !["band", "raid", "beasts", "robbers"].includes(ps.kind)) return base;
  const foes = ps.kind === "robbers" ? (ps.count || ps.size || 1) : ps.kind === "beasts" ? (ps.count || (strength >= 6 ? 4 : 3)) : st.band.size;
  const allies = 1 + (company == null ? companionsOf(st).length : Math.max(0, Math.floor(company)));
  return base + quickCountAdjustment(foes, allies);
}

// ---------- the quick fight's perk modifier ----------
// Which figure a battle perk or active reaches, and the figure type a weapon in hand makes: copies of
// plugins/battle/plugin.js in this repository at 16ed888 (`BATTLE_PERKS`; `BATTLE_ACTIVES` without uses and aim;
// `GEAR_TYPES`), as plugins cannot import each other; the spells appended in the same order. test/quick-fight-perks.test.ts
// keeps them equal.
export const QUICK_BATTLE_PERKS = {"twin_blades":{"skill":"knives","rank":2,"types":["line","skirm"]},"riposte":{"skill":"blades","rank":2,"types":["line","skirm"]},"cleave":{"skill":"blades","rank":2,"types":["line","skirm"]},"duellist":{"skill":"blades","rank":4,"types":["line","skirm"]},"butcher":{"skill":"blades","rank":4,"types":["line","skirm"]},"phalanx":{"skill":"polearms","rank":2,"types":["spear"]},"steady_aim":{"skill":"bows","rank":2,"types":["arch"]},"quick_draw":{"skill":"bows","rank":2,"types":["arch"]},"unbreakable":{"skill":"shields","rank":4,"types":["line"]},"cover_the_fallen":{"skill":"shields","rank":4,"types":["line"]},"drill":{"skill":"leadership","rank":2,"types":["line","spear","skirm","arch","mage"]},"inspiring":{"skill":"leadership","rank":4,"types":["line","spear","skirm","arch","mage"]},"iron_discipline":{"skill":"leadership","rank":4,"types":["line","spear","skirm","arch","mage"]},"beast_lore":{"skill":"lore","rank":2,"types":["line","spear","skirm","arch","mage"]},"rally":{"skill":"leadership","rank":2,"types":["line","spear","skirm","arch","mage"]},"long_guard":{"skill":"polearms","rank":2,"types":["spear"]},"set_for_charge":{"skill":"polearms","rank":4,"types":["spear"]},"bulwark":{"skill":"shields","rank":2,"types":["line"]},"warm_hearth":{"skill":"arcana","rank":2,"types":["mage"]},"kindle":{"skill":"arcana","rank":2,"types":["mage"]},"deep_well":{"skill":"arcana","rank":4,"types":["line","spear","skirm","arch","mage"]},"hook":{"skill":"polearms","rank":4,"types":["spear"]},"fire_arrows":{"skill":"bows","rank":4,"types":["arch"]},"skirmisher_s_eye":{"skill":"bows","rank":4,"types":["arch"]},"shield_bearer":{"skill":"shields","rank":2,"types":["line"]},"ember_sight":{"skill":"arcana","rank":4,"types":["line","spear","skirm","arch","mage"]},"ambusher":{"skill":"scouting","rank":4,"world":true,"types":["line","spear","skirm","arch","mage"]},"unseen":{"skill":"stealth","rank":4,"world":true,"types":["line","spear","skirm","arch","mage"]},"warded":{"skill":"lore","rank":4,"types":["line","spear","skirm","arch","mage"]}};
export const QUICK_BATTLE_ACTIVES = {"lunge":{"skill":"blades","rank":3,"types":["line","skirm"]},"whirlwind":{"skill":"blades","rank":5,"types":["line","skirm"]},"pin":{"skill":"polearms","rank":3,"types":["spear"]},"hedge_of_points":{"skill":"polearms","rank":5,"types":["spear"]},"aimed_shot":{"skill":"bows","rank":3,"types":["arch"]},"rain_of_arrows":{"skill":"bows","rank":5,"types":["arch"]},"shield_bash":{"skill":"shields","rank":3,"types":["line"]},"last_stand":{"skill":"shields","rank":5,"types":["line"]},"ward":{"skill":"arcana","rank":3,"types":["line","spear","skirm","arch","mage"]},"hold_the_line":{"skill":"leadership","rank":3,"types":["line","spear","skirm","arch","mage"]},"bind_wounds":{"skill":"healing","rank":3,"types":["line","spear","skirm","arch","mage"]},"flame_wall":{"skill":"arcana","rank":5,"types":["mage"]},"orders":{"skill":"leadership","rank":5,"types":["line","spear","skirm","arch","mage"]},"buy_them_off":{"skill":"haggling","rank":5,"types":["line","spear","skirm","arch","mage"]},"slip_away":{"skill":"stealth","rank":3,"types":["line","spear","skirm","arch","mage"]},"pull_them_back":{"skill":"healing","rank":5,"types":["line","spear","skirm","arch","mage"]},"fire_bolt":{"skill":"fire","rank":1,"types":["mage"]},"fireball":{"skill":"fire","rank":2,"types":["mage"]},"immolate":{"skill":"fire","rank":3,"types":["mage"]},"frost_shard":{"skill":"water","rank":1,"types":["mage"]},"frost_bind":{"skill":"water","rank":2,"types":["mage"]},"healing_tide":{"skill":"water","rank":3,"types":["mage"]},"stone_shot":{"skill":"earth","rank":1,"types":["mage"]},"shatter":{"skill":"earth","rank":2,"types":["mage"]},"rockfall":{"skill":"earth","rank":3,"types":["mage"]},"gust":{"skill":"air","rank":1,"types":["mage"]},"lightning":{"skill":"air","rank":2,"types":["mage"]},"chain_lightning":{"skill":"air","rank":3,"types":["mage"]},"evil_eye":{"skill":"curses","rank":1,"types":["mage"]},"wither":{"skill":"curses","rank":2,"types":["mage"]},"dread":{"skill":"curses","rank":3,"types":["mage"]},"arcane_bolt":{"skill":"arcana","rank":1,"types":["mage"]},"hearth_glow":{"skill":"arcana","rank":2,"types":["mage"]}};
export const QUICK_GEAR_TYPES = {"blades":"line","axes":"line","maces":"line","twohanded":"line","brawl":"line","polearms":"spear","bows":"arch","crossbows":"arch","knives":"skirm","thrown":"skirm","fire":"mage","water":"mage","earth":"mage","air":"mage","arcana":"mage","curses":"mage"};
const ownKey = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
// a battle perk with no partner at its skill and rank works without a pick (the battle's `LONE_PERKS`)
const QUICK_LONE = Object.keys(QUICK_BATTLE_PERKS).filter((id) => !QUICK_BATTLE_PERKS[id].world && !Object.entries(QUICK_BATTLE_PERKS).some(([other, p]) => other !== id && p.skill === QUICK_BATTLE_PERKS[id].skill && p.rank === QUICK_BATTLE_PERKS[id].rank));
// The battle perks and actives one figure brings onto the grid, as the battle plugin gives them (`sheetPerks`,
// `sheetActives`, `gearFigure`): picks first, then lone perks, by rank and for the figure's type, one per pair; a weapon's
// perks and actives only with that weapon in hand; a magic school's item in hand (the staff is Arcana's) keeps every school's
// spells and perks. `bare`: the type without a weapon (the hero's is "line"). Every figure
// of the party is a commander on the grid, so a companion's Leadership counts as the hero's does.
export function figureSkills(sheet, gear, bare) {
  const held = gear && ownKey(QUICK_GEAR_TYPES, gear.skill) ? gear.skill : null;
  const type = held ? QUICK_GEAR_TYPES[held] : bare || "line";
  const rank = (k) => num(sheet?.skills?.[k]?.rank);
  const inHand = (skill) => !held || !ownKey(QUICK_GEAR_TYPES, skill) || skill === held || (MAGIC_SCHOOLS.includes(held) && MAGIC_SCHOOLS.includes(skill));
  const pairs = new Set();
  const perks = [...(Array.isArray(sheet?.perks) ? sheet.perks : []), ...QUICK_LONE].filter((id) => {
    const p = ownKey(QUICK_BATTLE_PERKS, id) ? QUICK_BATTLE_PERKS[id] : null;
    if (!p || !p.types.includes(type) || rank(p.skill) < p.rank) return false;
    const pair = `${p.skill}:${p.rank}`;
    if (pairs.has(pair)) return false;
    pairs.add(pair);
    return true;
  }).filter((id) => inHand(QUICK_BATTLE_PERKS[id].skill));
  const actives = Object.keys(QUICK_BATTLE_ACTIVES).filter((id) => {
    const a = QUICK_BATTLE_ACTIVES[id];
    return a.types.includes(type) && rank(a.skill) >= a.rank && inHand(a.skill);
  });
  return { type, perks, actives };
}
// What the battle perks and actives of a party's figures add to the one-roll fight: each counts its grid gain
// (`RULES.quickPerks.gain`, points of win chance; `beasts` only against beasts), every `perMod` points of the sum are +1 to
// the roll, up to `cap`. `figures`: [{ sheet, gear, type }], the hero first. `items`: the perks and actives that counted.
export function perkFightParts(figures, against) {
  const Q = RULES.quickPerks;
  let gain = 0;
  const items = [];
  for (const f of figures || []) {
    const { perks, actives } = figureSkills(f.sheet, f.gear, f.type);
    for (const id of [...perks, ...actives]) {
      const w = num(Q.gain[id]) + (against === "beasts" ? num(Q.beasts[id]) : 0);
      if (w <= 0) continue;
      gain += w;
      items.push(id);
    }
  }
  return { gain, items, mod: Math.min(Q.cap, Math.floor(gain / Q.perMod)) };
}
// The party's figures as the grid would field them: the hero with what they hold, and the companions who travel along
// (`companionsOf`). `company`, as in `quickFightMod`: only that many companions count.
export function perkFightFigures(st, company) {
  const p = st.party;
  const mates = companionsOf(st);
  const along = company == null ? mates : mates.slice(0, Math.max(0, Math.floor(company)));
  return [{ sheet: p.sheet, gear: gearOf(p.kit), sets: setsOf(p.kit), type: "line" }, ...along.map((m) => ({ sheet: m.sheet, gear: m.gear, sets: m.sets || [], type: m.type }))];
}
export const perkFightMod = (st, company) => (st && st.party ? perkFightParts(perkFightFigures(st, company), st.pause?.kind).mod : 0);
// ---------- the quick fight's foe modifier ----------
// The kind of damage a blow deals: copies of plugins/battle/plugin.js in this repository at 7fc8b91 (`SKILL_DAMAGE`,
// `TYPE_DAMAGE`), as plugins cannot import each other. test/quick-fight-foes.test.ts keeps them equal.
export const QUICK_SKILL_DAMAGE = {"blades":"cut","axes":"cut","twohanded":"cut","maces":"crush","brawl":"crush","polearms":"pierce","bows":"pierce","crossbows":"pierce","knives":"pierce","thrown":"pierce","fire":"fire","water":"water","earth":"earth","air":"air","arcana":"arcana","curses":"curses"};
export const QUICK_TYPE_DAMAGE = {"line":"cut","spear":"pierce","arch":"pierce","skirm":"pierce","mage":"arcana"};
// The kind of damage one figure deals, as the battle's `gearFigure` gives it: the weapon or school in hand, or its type's.
export function figureDamage(gear, bare) {
  const held = gear && ownKey(QUICK_GEAR_TYPES, gear.skill) ? gear.skill : null;
  return held ? QUICK_SKILL_DAMAGE[held] : QUICK_TYPE_DAMAGE[bare] || QUICK_TYPE_DAMAGE.line;
}
// The big one's share of a led pack (the battle's `RULES.beast.bear`; test/quick-fight-foes.test.ts keeps them equal).
export const QUICK_BEAR = 0.4;
const KIND_STEP = { "-1": "weak", 1: "resist", 2: "much" };
// The creatures a pack fields as the battle builds it (`smallFigures`, `beastFigures`), with each one's share: a few
// (`count`) are all of the many kind; from strength 6 the big one leads with its share of the pack.
function packShares(foe) {
  const [many, big] = PACKS[ownKey(PACKS, foe.family) ? foe.family : "wolves"];
  return num(foe.count) > 0 || num(foe.strength || 4) < 6 ? [[many, 1]] : [[many, 1 - QUICK_BEAR], [big, QUICK_BEAR]];
}
// What a pack of beasts does to the one-roll fight, the party's figures given as `perkFightFigures` gives them (the hero
// first): the family's gain (`RULES.quickFoes.family`), and each figure's damage against the weak spots and resistances
// of the creatures it meets, each creature by its share of the pack. `foe`: { kind, family, strength, count } as a pause
// holds them. Not beasts: nothing. `kinds`: the damage kind of each figure and the gain it brought.
export function foeFightParts(figures, foe) {
  const F = RULES.quickFoes;
  if (!foe || foe.kind !== "beasts") return { gain: 0, kinds: [], mod: 0 };
  const family = ownKey(PACKS, foe.family) ? foe.family : "wolves";
  const shares = packShares({ ...foe, family });
  let gain = num(F.family[family]);
  const kinds = [];
  for (const [i, f] of (figures || []).entries()) {
    const w = F.kind[i === 0 ? "lead" : "mates"];
    // the best of the figure's weapon sets against this pack: the held one wins a tie
    let kind = null, g = -Infinity;
    for (const gear of [f.gear, ...(Array.isArray(f.sets) ? f.sets : [])]) {
      const k = figureDamage(gear, f.type);
      const v = shares.reduce((n, [id, share]) => n + share * num(w[KIND_STEP[num(CREATURES[id].resist?.[k])]]), 0);
      if (v > g) { kind = k; g = v; }
    }
    gain += g;
    kinds.push({ kind, gain: Math.round(g * 100) / 100 });
  }
  return { gain: Math.round(gain * 100) / 100, kinds, mod: clamp(gain / F.perMod, -F.cap, F.cap) || 0 };
}
// The foe modifier of the fight paused on: beasts of a family, against the party's figures (`company`, as in `quickFightMod`).
export function foeFightMod(st, company) {
  const ps = st && st.party ? st.pause : null;
  if (!ps || ps.kind !== "beasts") return 0;
  return foeFightParts(perkFightFigures(st, company), { kind: "beasts", family: ps.family || "wolves", strength: ps.strength, count: ps.count }).mod;
}
// ---------- injuries: who falls is hurt (CHARACTER-SHEET section 4) ----------
// The sheet of the hero ("hero") or of a companion by their `who`, with the id the log names them by.
function woundSheet(st, who) {
  if (who === "hero") return { sheet: st.party.sheet, name: "hero" };
  const p = mateRecord(st, who);
  return p ? { sheet: ensureGrowth(p).sheet, name: p.id } : null;
}
// The severity of one fall, as an index into INJURY_SEVS: 2d6 and half the Endurance over the start.
function injuryRoll(st, sheet, who) {
  const I = RULES.injury;
  const r = rng(st.seed, "injury", who, st.clock.t, st.rngN);
  const total = 2 + Math.floor(r() * 6) + Math.floor(r() * 6) + Math.floor((attrNow(sheet, "end") - RULES.sheet.attrStart) / 2);
  return { i: total <= I.grave ? 2 : total >= I.light ? 0 : 1, r };
}
// Those who fell in one fight: [{ who, lighter }], `lighter` steps off their own roll (Cover the fallen). `spare` steps
// more go to the worst rolls of the fight, one each (the quick fight's Cover the fallen and Pull them back).
export function woundFallen(st, events, falls, spare = 0) {
  const I = RULES.injury;
  const rolled = [];
  for (const f of falls || []) {
    const w = woundSheet(st, f.who);
    if (!w || !w.sheet || rolled.some((x) => x.who === f.who)) continue;
    const { i, r } = injuryRoll(st, w.sheet, f.who);
    rolled.push({ ...w, who: f.who, i: Math.max(0, i - Math.max(0, Math.round(num(f.lighter)))), r });
  }
  for (const x of rolled.slice().sort((a, b) => b.i - a.i)) if (spare > 0 && x.i > 0) { x.i -= 1; spare -= 1; }
  for (const x of rolled) {
    const sev = INJURY_SEVS[x.i];
    const attr = pick(x.r, ATTRS);
    st.seq += 1;
    const list = x.sheet.injuries || (x.sheet.injuries = []);
    list.push({ id: `w${st.seq}`, sev, attr, n: I.loss[sev], left: sev === "grave" ? null : I.days[sev], care: 0, treated: false, scar: sev === "grave" && x.r() < I.scar });
    // past the most a sheet keeps, the lightest and oldest goes
    while (list.length > I.max) list.splice(list.reduce((k, y, j) => (INJURY_SEVS.indexOf(y.sev) < INJURY_SEVS.indexOf(list[k].sev) ? j : k), 0), 1);
    emit(st, events, { k: "injured", a: x.name, b: sev, c: attr, n: I.loss[sev] });
  }
  return rolled.map((x) => ({ who: x.who, sev: INJURY_SEVS[x.i] }));
}
// Once a world day: the party's best healer tends the worst injuries first for `careDay` hours a Healing rank (Steady
// hands: half the hours an injury needs; Surgeon: a serious one treated becomes light), then time heals, faster in a
// settlement. A grave injury nobody has treated does not heal.
export function woundsDay(st, events) {
  const I = RULES.injury, p = st.party;
  const people = [{ who: "hero" }, ...(p.mates || []).map((m) => ({ who: m.who, away: m.away != null }))].map((x) => ({ ...x, ...(woundSheet(st, x.who) || {}) })).filter((x) => x.sheet);
  if (!people.some((x) => Array.isArray(x.sheet.injuries) && x.sheet.injuries.length)) return;
  const healer = people.filter((x) => !x.away).reduce((a, x) => (skillRank(x.sheet, "healing") > (a ? skillRank(a.sheet, "healing") : 0) ? x : a), null);
  let hours = healer ? skillRank(healer.sheet, "healing") * I.careDay : 0;
  const steady = partyHasPerk(st, "steady_hands") ? 0.5 : 1, surgeon = partyHasPerk(st, "surgeon");
  const open = people.flatMap((x) => (x.sheet.injuries || []).filter((i) => !i.treated).map((i) => ({ x, i }))).sort((a, b) => INJURY_SEVS.indexOf(b.i.sev) - INJURY_SEVS.indexOf(a.i.sev));
  let cared = false;
  for (const { x, i } of open) {
    if (hours <= 0) break;
    const need = I.care[i.sev] * steady;
    const give = Math.min(hours, Math.max(0, need - i.care));
    hours -= give;
    i.care = Math.round((i.care + give) * 100) / 100;
    cared = true;
    if (i.care + 1e-9 < need) continue;
    if (i.sev === "grave") Object.assign(i, { sev: "serious", left: I.days.serious });
    else if (i.sev === "serious" && surgeon) Object.assign(i, { sev: "light", left: Math.min(num(i.left), I.days.light) });
    Object.assign(i, { n: I.loss[i.sev], treated: true, left: Math.round(num(i.left) * 50) / 100 });
    emit(st, events, { k: "treated", a: x.name, b: i.sev, c: i.attr });
  }
  if (cared && healer.who === "hero") markSkill(st, events, "healing");
  const step = inSettlement(st) ? I.town : 1;
  for (const x of people) {
    if (!Array.isArray(x.sheet.injuries)) continue;
    x.sheet.injuries = x.sheet.injuries.filter((i) => {
      if (i.left == null) return true;
      i.left = Math.max(0, Math.round((i.left - step) * 100) / 100);
      if (i.left > 0) return true;
      if (i.scar && (x.sheet.scars || []).length < I.scars) {
        (x.sheet.scars || (x.sheet.scars = [])).push({ attr: i.attr });
        emit(st, events, { k: "scarred", a: x.name, c: i.attr });
      } else emit(st, events, { k: "healed", a: x.name, c: i.attr });
      return false;
    });
  }
}
// What a fight takes off the worn pieces of the hero and the companions who stood in it: the band's wear
// (`fled`: null) times the slot's exposure times the quality's factor. The log warns once when a piece falls to `warn`,
// and tells when it breaks. Old items with no `hp` start whole.
export function wearKits(st, events, band) {
  const W = RULES.items.wear;
  const blow = band == null ? W.fled : num(W.fight[band]);
  if (!(blow > 0)) return;
  const kits = [{ kit: st.party.kit, who: "hero" }];
  for (const m of st.party.mates || []) {
    if (m.away != null) continue;
    const p = fighterById(st, m.id);
    if (p && p.fighter && p.fighter.kit) kits.push({ kit: p.fighter.kit, who: p.id });
  }
  for (const { kit, who } of kits) {
    for (const [slot, share] of Object.entries(W.slots)) {
      const item = kit && kit.worn && kit.worn[slot];
      if (!item || !wears(item.base)) continue;
      const before = conditionOf(item);
      if (before <= 0) continue;
      const after = Math.max(0, Math.round((before - blow * share * W.quality[clamp(item.q, 0, QUALITY.length - 1)]) * 10) / 10);
      item.hp = after;
      const ev = { ...about(after <= 0 ? "broke" : "worn", item), d: who };
      if (after <= 0) emit(st, events, ev);
      else if (before > W.warn && after <= W.warn) emit(st, events, ev);
    }
  }
}
// What mending costs at a smith: each worn piece of the party (the hero's kit first, then the companions'), with the
// coins it takes. A broken or worn piece in the bag counts too.
export function repairList(st, traderId) {
  const W = RULES.items.wear;
  const mul = traderId ? shopMul(st, traderId).buy / RULES.shop.markup : 1; // his standing and a live haggle, no markup
  const out = [];
  const add = (kit, who) => {
    for (const item of carried(kit || emptyKit())) {
      if (!wears(item.base) || conditionOf(item) >= 100) continue;
      const whole = itemStats({ base: item.base, q: item.q, look: item.look }).value;
      const price = Math.max(1, Math.ceil(whole * W.repair * (100 - conditionOf(item)) / 100 * mul));
      out.push({ id: item.id, who, base: item.base, q: item.q, ...(item.look ? { look: item.look } : {}), known: !!item.known, hp: conditionOf(item), price });
    }
  };
  add(st.party.kit, "hero");
  for (const m of st.party.mates || []) {
    const p = fighterById(st, m.id);
    if (p && p.fighter) add(p.fighter.kit, m.who);
  }
  return out;
}
// A smith mends one piece (`item`) or, with none named, every piece the purse covers, in the order of `repairList`.
export function repairItems(st, traderId, item) {
  const block = shopBlock(st, traderId);
  if (block) return { ok: false, error: block };
  const p = folkOf(st, traderId);
  if (!RULES.items.wear.trades.includes(p.folk.kind)) return { ok: false, error: "no_repair" };
  const list = repairList(st, traderId).filter((x) => item == null || x.id === item);
  if (!list.length) return { ok: false, error: item == null ? "nothing_worn" : "no_item" };
  const events = [];
  let paid = 0, n = 0;
  for (const x of list) {
    if (st.party.purse < x.price) {
      if (item != null) return { ok: false, error: "no_coins" };
      continue;
    }
    const kit = x.who === "hero" ? st.party.kit : fighterById(st, mateRecord(st, x.who)?.id)?.fighter?.kit;
    const f = kit && findItem(kit, x.id);
    if (!f) continue;
    delete f.item.hp;
    money(st, "out", "repair", x.price);
    paid += x.price;
    n += 1;
  }
  if (!n) return { ok: false, error: "no_coins" };
  const s = shopState(st, traderId);
  s.cash = Math.min(shopBase(st, traderId) * RULES.shop.cashMax, s.cash + paid);
  emit(st, events, { k: "repaired", n: paid, b: String(n) });
  deed(st, traderId, "kept_promise");
  return { ok: true, events, price: paid, count: n };
}
// What a paid healer asks: each untreated injury of the hero and the companions at hand, by its severity.
export function healerList(st) {
  const H = RULES.healer;
  const p = st.party;
  return [{ who: "hero" }, ...(p.mates || []).filter((m) => m.away == null).map((m) => ({ who: m.who }))]
    .flatMap((x) => {
      const w = woundSheet(st, x.who);
      return w && Array.isArray(w.sheet.injuries) ? w.sheet.injuries.filter((i) => !i.treated).map((i) => ({ who: x.who, name: w.name, id: i.id, sev: i.sev, attr: i.attr, price: H.price[i.sev] || 0 })) : [];
    });
}
// A priest or a herbalist treats every untreated injury the purse covers, the worst first, as the party's own healer
// would: a grave one becomes serious, a treated one has half its time left.
export function payHealer(st, traderId) {
  const block = shopBlock(st, traderId);
  if (block) return { ok: false, error: block };
  const p = folkOf(st, traderId);
  if (!RULES.healer.trades.includes(p.folk.kind)) return { ok: false, error: "no_healer" };
  const I = RULES.injury;
  const list = healerList(st).sort((a, b) => INJURY_SEVS.indexOf(b.sev) - INJURY_SEVS.indexOf(a.sev));
  if (!list.length) return { ok: false, error: "no_injury" };
  const events = [];
  let paid = 0;
  for (const x of list) {
    if (st.party.purse < x.price) continue;
    const i = (woundSheet(st, x.who).sheet.injuries || []).find((y) => y.id === x.id);
    if (!i) continue;
    if (i.sev === "grave") Object.assign(i, { sev: "serious", left: I.days.serious });
    Object.assign(i, { n: I.loss[i.sev], treated: true, care: I.care[i.sev], left: Math.round(num(i.left) * 50) / 100 });
    money(st, "out", "healer", x.price);
    paid += x.price;
    emit(st, events, { k: "treated", a: x.name, b: i.sev, c: i.attr });
  }
  if (!paid) return { ok: false, error: "no_coins" };
  emit(st, events, { k: "healerpaid", n: paid });
  deed(st, traderId, "kept_promise");
  return { ok: true, events, price: paid };
}
// The quick fight's two injury perks: steps the worst rolls of a fight are spared, one for each that the party brings
// (Cover the fallen, a picked shield perk with the shield's figure; Pull them back, Healing's active), as `figureSkills`
// gives them for the grid.
function quickSpare(st) {
  const figs = perkFightFigures(st).map((f) => figureSkills(f.sheet, f.gear, f.type));
  return (figs.some((f) => f.perks.includes("cover_the_fallen")) ? 1 : 0) + (figs.some((f) => f.actives.includes("pull_them_back")) ? 1 : 0);
}
function downed(st, grid, events) {
  const p = st.party;
  const town = placeById(st, st.guild.place);
  p.at = [town.x, town.y];
  stopParty(st);
  p.rest = null;
  p.hp = Math.ceil(p.hpMax / 2);
  money(st, "out", "downed", p.purse - Math.floor(p.purse / 2));
  st.clock.t += 2 * 1440;
  dayStart(st, grid, events);
  emit(st, events, { k: "downed", a: town.id });
  reveal(st, grid, town.x, town.y);
  collectDebts(st, town.id, events);
  turnIn(st, events);
}
// The party dies: only from a fight the player chose to fight to the end. The world stays as it is.
function die(st, events, ctx) {
  const p = st.party;
  stopParty(st);
  p.rest = null;
  p.hp = 0;
  const at = nearest(st.places, p.at);
  st.dead = { t: st.clock.t, by: ctx.kind, at: at ? at.id : null };
  emit(st, events, { k: "died", a: st.dead.at });
}
// After a death the player starts again in the same world: a new rank F party in the guild town. The places, people,
// band, map and clock stay; what the old party carried and took on does not.
// `spec`: the new hero made on the hero panel after the fall (`cleanHeroSpec`); none gives today's plain
// sellsword with the fallen hero's name.
export function restartParty(st, grid, spec) {
  if (!st.dead) return { ok: false, error: "not_dead" };
  const p = st.party;
  delete p.calling; delete p.calledAt; delete p.tendedAt; // the fallen hero's calling goes with them
  const town = placeById(st, st.guild.place);
  Object.assign(p, { rank: "F", level: 1, xp: 0, sheet: heroSheet("F", 1), kit: startKit("sellsword"), at: [town.x, town.y], dest: null, path: [], leg: 0, walked: 0, rest: null, stamina: RULES.stamina.max, tired: 0, over: 0, collapsed: false, rested: false, hungry: false, ate: st.clock.t, rations: RULES.rations.start, hp: RULES.hpMax, hpMax: RULES.hpMax, purse: RULES.purse, active: [], pts: 0, whetstone: false });
  st.ledger = emptyLedger(RULES.purse);
  st.debts = []; st.stays = [];
  // the new hero is a stranger to everyone: attitudes start again from the role
  for (const person of st.people) {
    if (person.soul) person.bond = bondFrom(person.soul);
    delete person.deeds;
  }
  p.living = initialLiving(st.clock.t);
  // nobody follows an unknown: the new hero starts alone, and the fighters at the guild are strangers again
  p.mates = [];
  st.fighters = [];
  refreshFighters(st);
  st.guild.board = st.guild.board.filter((c) => !c.done);
  for (const c of st.guild.board) c.taken = false;
  st.dead = null;
  st.pause = null;
  if (spec) {
    delete p.profile; // the new hero is somebody else: the old profile goes too
    applyHero(st, spec);
  }
  const events = [];
  emit(st, events, { k: "restart", a: town.id });
  reveal(st, grid, town.x, town.y);
  return { ok: true, events };
}
function applyFight(st, grid, events, strength, penalty, ctx) {
  const dice = [];
  const total = roll2d6(st, "fight", dice) + quickFightMod(st, strength) - penalty;
  const roll = { ...rollOf("fight", dice, total), band: bandOf(total) };
  return { ...settleFight(st, grid, events, bandOf(total), total, { strength, ...ctx }, null), roll };
}
// What a fight leaves behind, whichever way it was fought. `hpLeft` is the hero's share of health after a grid battle;
// null for the one-roll fight, which wounds by its band.
function settleFight(st, grid, events, band, total, ctx, hpLeft) {
  const p = st.party;
  const res = { band, total, loot: 0, dHp: 0, dPurse: 0, downed: false, died: false };
  const deadly = !!ctx.toEnd && band === "miss"; // fought to the end: a lost fight is death
  const hurt = (n) => {
    if (hpLeft !== null) return; // the battle has already counted the wounds
    p.hp = Math.max(0, p.hp - n);
    res.dHp -= n;
  };
  const lose = (frac) => {
    if (ctx.dungeon) return; // nobody robs a party in a dungeon: it pays in wounds
    const d = Math.ceil(p.purse * frac);
    money(st, "out", "robbed", d);
    res.dPurse -= d;
    res.lots = loseCargo(st, events, frac); // what was in the cart goes with the purse
  };
  if (hpLeft !== null) {
    const won = band === "yesbut" || band === "full";
    const left = Math.round(p.hpMax * Math.max(0, Math.min(1, num(hpLeft))));
    const after = won ? Math.max(1, left) : Math.min(p.hp, hpLeft > 0 ? Math.max(1, left) : 0);
    res.dHp = after - p.hp;
    p.hp = after;
  }
  const b = st.band;
  const r = rng(st.seed, "loot", st.rngN);
  if (deadly) {
    // no wounds to count: the party is gone
  } else if (band === "miss") {
    hurt(2);
    lose(0.5);
  } else if (band === "nobut") {
    hurt(1);
    lose(0.2);
  } else if (band === "yesbut") {
    hurt(1);
    res.loot = ["band", "robbers"].includes(ctx.kind) ? between(r, 5, 15) : 0;
  } else res.loot = ["band", "robbers"].includes(ctx.kind) ? between(r, 10, 25) : 0;
  const won = band === "yesbut" || band === "full";
  // the counts titles are read from
  tallyFight(st, events, ctx, ctx.fled ? "fled" : won ? "won" : "lost", { band, strength: ctx.strength != null ? ctx.strength : st.pause ? st.pause.strength : st.band && st.band.strength });
  if (!deadly) wearKits(st, events, ctx.fled ? null : band);
  // A counted road encounter is a fraction of the eight-person band reward.
  // (a hunt's fight is a share of a full one by the foes met, as the contract pays for the whole hunt)
  const rewardShare = ctx.kind === "robbers" && st.pause?.count ? Math.min(1, st.pause.count / 8) : ctx.hunt ? Math.min(1, Math.max(1, ctx.foes || 1) / 3) : 1;
  res.loot = Math.round(res.loot * rewardShare * (1 + titleWorld(st, "loot"))); // a title's share more
  // a lair of the map that falls pays its stash on top of the fight's loot
  const lairHere = won && ctx.lair ? lairById(st, ctx.lair) : null;
  const spoils = lairHere ? lairSpoils(st, lairHere) : null;
  if (spoils) res.loot += spoils.coins;
  const wounded = res.dHp < 0; // before a dressing: it must not take the Shields mark away
  const falls = [];
  for (const m of p.mates || []) {
    // a grid battle has counted theirs; in the one-roll fight a companion the blow leaves at the least health fell
    if (hpLeft === null) {
      if (RULES.mates.hurt[band] > 0 && m.hp - RULES.mates.hurt[band] <= RULES.mates.minHp) falls.push({ who: m.who });
      m.hp = clampHp(m.hp - RULES.mates.hurt[band]);
    }
    if (won) deed(st, m.id, "shared_victory");
  }
  offerParting(st);
  if (won && ctx.kind === "band" && partyHasPerk(st, "cutpurse")) res.loot = Math.round(res.loot * RULES.perk.cutpurseShare);
  if (won && ctx.kind === "beasts" && ["wolves", "boars"].includes(ctx.family || "wolves") && partyHasPerk(st, "hunter")) res.loot += RULES.perk.hunterCoins;
  if (!deadly && p.hp > 0 && partyHasPerk(st, "field_dressing")) {
    const healed = Math.min(p.hpMax - p.hp, Math.ceil(p.hpMax * RULES.perk.dressingShare));
    p.hp += healed;
    res.dHp += healed;
  }
  money(st, "in", "loot", res.loot);
  if (won && ctx.kind === "beasts") dropTrophy(st, events, ctx.family || "wolves");
  if (ctx.kind === "band") {
    b.cooldown = st.clock.t + (band === "full" ? 48 : band === "yesbut" ? 24 : 8) * 60;
    if (band === "full") b.size = Math.max(2, b.size - 2);
    else if (band === "yesbut") b.size = Math.max(2, b.size - 1);
    // a beaten band starts its levels again; one that only gave way loses one
    if (band === "full" || band === "yesbut") {
      const was = roamLevel(st, b);
      b.born = st.clock.t;
      b.wins = band === "full" ? 0 : Math.max(0, was - 2);
    }
    if (band === "yesbut" || band === "full") {
      // a win ends the raid: any clear contract of a troubled village is done
      for (const c of st.guild.board.filter((x) => x.taken && !x.done && x.kind === "clear")) finishContract(st, events, c);
      for (const v of st.places) if (v.trouble > st.clock.t) v.trouble = st.clock.t;
    }
    const camp = st.places.find((x) => x.kind === "camp");
    const f = findPath(grid, b.at, [camp.x, camp.y]);
    b.path = f ? f.path : [];
    b.leg = 0;
    b.goal = { kind: "rest", place: camp.id, phase: f && f.path.length ? "go" : "stay" };
    b.until = b.cooldown;
  }
  const encounter = st.pause ? st.pause.t : st.clock.t;
  matesFought(st, events, encounter);
  const fought = gearOf(p.kit).skill || "brawl";
  markSkill(st, events, fought, encounter);
  const school = otherSchool(p.sheet, fought);
  if (school) markSkill(st, events, school, encounter);
  if (wounded && p.kit?.worn?.offhand?.base === "shield") markSkill(st, events, "shields", encounter);
  if (ctx.kind === "beasts" && ANIMALS.includes(ctx.family || "wolves")) {
    markSkill(st, events, "bestiary", encounter);
    if (band === "yesbut" || band === "full") markSkill(st, events, "hunting", encounter);
  }
  // the log's "a" tells the memory what was fought
  emit(st, events, { k: "fight", a: ctx.family === "dead" || ctx.family === "monsters" ? ctx.family : ctx.kind, b: band, n: res.loot });
  if (ctx.kind === "band") {
    const leader = personById(st, b.leader);
    deedTo(st, leader, "attacked_her");
    if (won) stirDanger(st, "bandwon");
    if (band === "yesbut" || band === "full") deedTo(st, leader, "impressed_her");
  }
  if (band === "yesbut" || band === "full") awardXp(st, events, Math.round(RULES.xpFight * rewardShare), "fight");
  // the lair of a taken contract is beaten: the contract is done
  // a hunt: the foes brought down count toward the need; the last one ends the contract and the circle with it
  if (won && ctx.hunt) for (const c of st.guild.board.filter((x) => x.id === ctx.hunt && x.kind === "hunt" && x.taken && !x.done)) {
    c.got = Math.min(c.need, (c.got || 0) + Math.max(1, ctx.foes || 1));
    if (c.got >= c.need) finishContract(st, events, c);
  }
  if (won && ctx.lair) for (const c of st.guild.board.filter((x) => x.id === ctx.lair && x.kind === "remove" && x.taken && !x.done)) finishContract(st, events, c);
  if (lairHere) clearLair(st, events, lairHere, spoils);
  if (won && ctx.prowler) {
    st.prowlers = (st.prowlers || []).filter((x) => x.id !== ctx.prowler);
    stirDanger(st, "won");
  }
  // whoever got away, or was beaten, is left alone for a day
  else if (ctx.prowler) for (const w of st.prowlers || []) if (w.id === ctx.prowler) w.cd = st.clock.t + RULES.prowlers.letBe;
  if (ctx.rescue) {
    if (won) {
      money(st, "in", "thanks", RULES.waylay.reward);
      res.thanks = RULES.waylay.reward;
      awardXp(st, events, RULES.xpDefend, "defend");
      emit(st, events, { k: "rescued", a: ctx.victim });
    } else loseTraveller(st, grid, events, ctx.rescue);
  }
  if (won && ctx.site) {
    const s = siteById(st, ctx.site);
    if (s && s.foe) {
      s.foe = null;
      siteNote(st, s, "cleared");
      const spoils = searchSite(st, events, s);
      if (spoils.found === "coins") res.loot += spoils.n;
    }
  }
  // a raiding party beaten is gone (the village's trouble stays until it runs out)
  if (won && ctx.sortie && (st.raids || []).some((x) => x.id === ctx.sortie)) {
    const down = st.raids.find((x) => x.id === ctx.sortie);
    st.raids = st.raids.filter((x) => x.id !== ctx.sortie);
    emit(st, events, { k: "sortiedown" });
    stirDanger(st, "won");
    // the village it went for is grateful
    if (placeById(st, down.place)) {
      shiftPlace(st, down.place, RULES.lairs.raidThanks);
      deedTo(st, headOf(st, down.place), "cared_for_kin");
    }
  }
  // who fell is hurt (CHARACTER-SHEET section 4): the grid battle names them, the one-roll fight its own falls
  if (!(deadly || (p.hp <= 0 && ctx.toEnd))) {
    if (hpLeft !== null) for (const [who, how] of Object.entries(ctx.fallen && typeof ctx.fallen === "object" ? ctx.fallen : {})) falls.push({ who, lighter: how && how.cover ? 1 : 0 });
    else if (p.hp <= 0) falls.unshift({ who: "hero" });
    const wounds = woundFallen(st, events, falls, hpLeft === null && falls.length ? quickSpare(st) : 0);
    if (wounds.length) res.injuries = wounds;
  }
  if (deadly || p.hp <= 0) {
    if (ctx.toEnd) {
      res.died = true;
      die(st, events, ctx);
    } else {
      res.downed = true;
      downed(st, grid, events);
    }
  }
  return res;
}
// A quest's size fits its frame: an assembled quest (frame "gen") may be a matter, a hand-written frame has no matter yet.
export const questSizeFits = (frame, size) => (frame === "gen" ? RULES.questGenSizes : RULES.questSizes).includes(size);
// The player's choice at a pause. Returns what happened for the screen. Clears the pause.
// `opts.toEnd`: the player chose to fight this encounter to the end, so a lost fight kills.
export function resolve(st, grid, choice, opts) {
  const ps = st.pause;
  if (!ps) return { ok: false, error: "no pause" };
  if (ps.kind === "site") {
    if (choice !== "explore" && choice !== "pass") return { ok: false, error: "bad choice" };
    st.pause = null;
    const events = [], s = siteById(st, ps.site);
    if (choice === "pass" || !s || s.gone || s.used) return { ok: true, result: { kind: "pass" }, events };
    const K = SITE_KINDS[s.kind];
    if (rng(st.seed, "site-guard", s.id)() < K.guard) {
      settleSite(st, s, siteFoe(st, s));
      s.cd = st.clock.t + RULES.sites.cd;
      st.pause = siteFight(st, grid, s);
      emit(st, events, { k: s.foe.kind });
      return { ok: true, result: { kind: "ambush" }, events };
    }
    const got = searchSite(st, events, s);
    if (got.found === "quest") siteQuest(st, events);
    return { ok: true, result: { kind: "site", site: s.id, ...got }, events };
  }
  if (ps.rescue && choice === "pass") {
    const events = [];
    st.pause = null;
    loseTraveller(st, grid, events, ps.rescue);
    return { ok: true, result: { kind: "pass" }, events };
  }
  // a text quest: "pass" lets it go; "accept" keeps the world paused while the quest runs (`opts.frame`, `opts.size`:
  // the quest plugin's pick for this invitation) until `settleQuest`
  if (ps.kind === "quest") {
    if (choice === "pass") {
      st.pause = null;
      return { ok: true, result: { kind: "pass" }, events: [] };
    }
    if (choice !== "accept") return { ok: false, error: "bad choice" };
    if (ps.size) return { ok: true, result: { kind: "accept" }, events: [] }; // a repeat after a reload
    const frame = opts && typeof opts.frame === "string" && /^[a-z]{2,16}$/.test(opts.frame) ? opts.frame : null;
    const size = frame && questSizeFits(frame, opts.size) ? opts.size : null;
    if (!size || !frame) return { ok: false, error: "bad quest" };
    ps.size = size;
    ps.frame = frame;
    return { ok: true, result: { kind: "accept" }, events: [] };
  }
  const toEnd = !!(opts && opts.toEnd);
  const events = [];
  const p = st.party;
  const b = st.band;
  let result = null;
  if (ps.kind === "band") {
    if (choice === "pay") {
      const toll = tollOf(st);
      if (p.purse < toll) return { ok: false, error: "cannot_pay" };
      money(st, "out", "toll", toll);
      b.cooldown = st.clock.t + 12 * 60;
      b.mood = Math.min(3, b.mood + 1);
      emit(st, events, { k: "paid", a: "band", n: toll });
      deedTo(st, personById(st, b.leader), "deferred_to_her");
      result = { kind: "pay", toll };
    } else if (choice === "flee") {
      const dice = [];
      const total = roll2d6(st, "flee", dice) + 1 + checkMod(p.sheet, "stealth") + titleWorld(st, "flee");
      const roll = rollOf("flee", dice, total, 8);
      if (total >= 8) {
        b.cooldown = st.clock.t + 6 * 60;
        deedTo(st, personById(st, b.leader), "acted_cowardly");
        emit(st, events, { k: "fled", a: "band" });
        tallyFight(st, events, { kind: "band" }, "fled");
        result = { kind: "flee", ok: true, total, roll };
      } else {
        const f = applyFight(st, grid, events, b.strength, 1, { kind: "band", toEnd });
        result = { kind: "flee", ok: false, total, roll, fight: f };
      }
    } else if (choice === "fight") result = { kind: "fight", fight: applyFight(st, grid, events, b.strength, 0, { kind: "band", toEnd }) };
    else return { ok: false, error: "bad choice" };
  } else if (ps.kind === "beasts" || ps.kind === "robbers") {
    if (choice === "flee") {
      const dice = [];
      const total = roll2d6(st, "flee", dice) + 1 + checkMod(p.sheet, "stealth") + titleWorld(st, "flee");
      const roll = rollOf("flee", dice, total, 7);
      if (total >= 7) {
        tallyFight(st, events, { kind: ps.kind, family: ps.family }, "fled");
        result = { kind: "flee", ok: true, total, roll };
      }
      else result = { kind: "flee", ok: false, total, roll, fight: applyFight(st, grid, events, ps.strength, 1, { kind: ps.kind, family: ps.family, toEnd, lair: ps.lair, sortie: ps.sortie, prowler: ps.prowler, rescue: ps.rescue, victim: ps.victim, site: ps.site, hunt: ps.hunt, foes: ps.count }) };
    } else if (choice === "fight") result = { kind: "fight", fight: applyFight(st, grid, events, ps.strength, 0, { kind: ps.kind, family: ps.family, toEnd, lair: ps.lair, sortie: ps.sortie, prowler: ps.prowler, rescue: ps.rescue, victim: ps.victim, site: ps.site, hunt: ps.hunt, foes: ps.count }) };
    else return { ok: false, error: "bad choice" };
  } else if (ps.kind === "raid") {
    const cool = (h) => { b.cooldown = Math.max(b.cooldown, st.clock.t + h * 60); };
    if (choice === "defend") {
      const f = applyFight(st, grid, events, b.strength, 0, { kind: "band", toEnd });
      const won = f.band === "yesbut" || f.band === "full";
      if (won && !f.downed && !f.died) {
        money(st, "in", "thanks", RULES.raidLoot);
        f.thanks = RULES.raidLoot;
        emit(st, events, { k: "thanks", a: ps.place, n: RULES.raidLoot });
        deedTo(st, headOf(st, ps.place), "protected_her", "significant");
        awardXp(st, events, RULES.xpDefend, "defend");
      } else p.rest = null; // beaten, the party does not go back to sleep
      result = { kind: "defend", fight: f };
    } else if (choice === "hide") {
      p.rest = null; // the paid night is lost
      const lost = !partyHasPerk(st, "shadow") && rng(st.seed, "hide", st.clock.t)() < RULES.raidHide.chance ? Math.ceil(p.purse * RULES.raidHide.frac) : 0;
      money(st, "out", "hide", lost);
      cool(6);
      emit(st, events, { k: "hid", a: ps.place, n: lost });
      deedTo(st, headOf(st, ps.place), "ignored_her_need");
      result = { kind: "hide", lost };
    } else if (choice === "flee") {
      p.rest = null;
      deedTo(st, headOf(st, ps.place), "abandoned_her");
      const dice = [];
      const total = roll2d6(st, "flee", dice) + 1 + checkMod(p.sheet, "stealth") + titleWorld(st, "flee");
      const roll = rollOf("flee", dice, total, 8);
      if (total >= 8) {
        cool(6);
        emit(st, events, { k: "fled", a: "band" });
        tallyFight(st, events, { kind: "band" }, "fled");
        result = { kind: "flee", ok: true, total, roll };
      } else result = { kind: "flee", ok: false, total, roll, fight: applyFight(st, grid, events, b.strength, 1, { kind: "band", toEnd }) };
    } else return { ok: false, error: "bad choice" };
  } else if (ps.kind === "traveller") {
    if (choice !== "talk" && choice !== "pass") return { ok: false, error: "bad choice" };
    result = { kind: choice, person: ps.person };
  }
  if ((choice === "flee" && result.ok) || (ps.kind === "raid" && choice === "hide")) markSkill(st, events, "stealth", ps.t);
  // the field book: whatever the choice, the party has met them; a won fight counts toward what it learns
  if (ps.kind === "beasts") result.book = noteMeeting(st, { family: ps.family, strength: ps.strength, count: ps.count, t: ps.t, ground: ps.terrain, won: !!(result.fight && ["yesbut", "full"].includes(result.fight.band)) });
  st.pause = null;
  return { ok: true, result, events };
}
// ---------- companions ----------
// A fighter is a person with a soul and a bond (`st.fighters`, apart from the province's people); `party.mates` says
// which of them walk with the hero and on what terms: "first" (the two a new game starts with, until the parting),
// "trial" (a share of each job, gone when the job is paid), "hired" (a fee and a weekly wage), "member" (stays for a
// share). Falling in a fight wounds a companion; death comes with the mark (a later step of the issue).
export const MATE_TERMS = ["first", "trial", "hired", "member"];
export const FIGHTER_CALLINGS = { line: "sellsword", spear: "deserter", arch: "hunter", mage: "witch", skirm: "peddler" };
const FIGHTER_TYPES = Object.keys(FIGHTER_CALLINGS);
const clampHp = (n) => Math.max(RULES.mates.minHp, Math.min(1, Math.round((Number.isFinite(Number(n)) ? Number(n) : 1) * 100) / 100));
const rankNo = (rank) => Math.max(0, RULES.ranks.indexOf(rank));
const mateOf = (st, id) => (st.party.mates || []).find((m) => m.id === id) || null;
// anyone who can walk with the hero: a fighter at the guild, or a townsman the hero has met
const fighterById = (st, id) => (st.fighters || []).find((p) => p.id === id) || folkById(st, id);
const folkById = (st, id) => (st.folk || []).find((p) => p.id === id) || null;
const isFolk = (p) => p?.role === "townsfolk";
export const mateSlots = (st) => RULES.mates.slots[st.party.rank] || 1;
// A guild fee; a guild that thinks well of the party asks less, one that does not asks more (pass P06).
export const mateFee = (p, st) => {
  const fee = RULES.mates.fee[rankNo(p?.fighter?.rank)];
  if (!st || !fee) return fee;
  return Math.max(1, Math.round((fee * (100 - RULES.standing.guildFeePct * standingTier(factionStanding(st, "guild")))) / 100));
};
// A sellsword hero pays companions less: the wage is fixed when they are hired.
export const mateWage = (p, st) => {
  const wage = RULES.mates.wage[rankNo(p?.fighter?.rank)];
  return st && heroCalling(st) === "sellsword" ? Math.round(wage * RULES.calling.sellswordWage) : wage;
};
export const atGuild = (st) => {
  const town = placeById(st, st.guild.place);
  return cheb(st.party.at, [town.x, town.y]) === 0;
};
function makeFighter(st, type, rank, name) {
  st.mateSeq = (st.mateSeq || 0) + 1;
  const id = `f${st.mateSeq}`;
  const r = rng(st.seed, "fighter", id);
  let sex = null;
  if (!name) {
    sex = pick(rng(st.seed, "fighter-sex", id), ["f", "m"]);
    name = freeName(r, "human", st.lang, sex, everyName(st), st.mateSeq);
  }
  const a = pick(r, TRAITS);
  let b = pick(r, TRAITS);
  while (b === a) b = pick(r, TRAITS);
  const p = { id, name, sex: sex || sexFor(st, { id, name }), role: "fighter", place: st.guild.place, faction: "folk", traits: [a, b], ties: [], level: "stub", met: false, fighter: { type, rank, until: st.clock.t + RULES.mates.waitDays * 1440, jobs: 0, offer: null, refused: -1, wants: false } };
  p.soul = rollSoul(st.seed, p);
  p.bond = bondFrom(p.soul);
  st.fighters.push(p);
  return p;
}
function addMate(st, p, terms, extra) {
  const used = (st.party.mates || []).map((m) => num(m.who.slice(1)));
  const n = Math.max(st.whoSeq || 0, 0, ...used) + 1;
  st.whoSeq = n; // never reused: the party talk keeps a card by this id
  const m = { who: `c${n}`, id: p.id, terms, w: 0, wage: 0, due: null, owed: null, hp: 1, since: st.clock.t, from: p.fighter.jobs, away: null, warned: false, asked: false, ...extra };
  st.party.mates.push(m);
  p.place = null;
  p.met = true;
  p.fighter.offer = null;
  return m;
}
// The two a new game starts with: an archer and a hedge witch, with names none of the province's people carry.
function startPair(st) {
  st.party.mates = [];
  st.fighters = [];
  st.folk = [];
  st.folkSeq = 0;
  st.helpAt = null;
  st.mateSeq = 0;
  st.whoSeq = 0;
  const taken = new Set(st.people.filter((x) => x.role !== "traveller").map((x) => x.name));
  const free = names(st.lang).people.filter((n) => !taken.has(n));
  const [a, b] = drawNames(rng(st.seed, "companions"), free, 2);
  addMate(st, makeFighter(st, "arch", "F", a), "first");
  addMate(st, makeFighter(st, "mage", "F", b), "first");
}
function offerParting(st) {
  for (const m of st.party.mates || []) if (m.terms === "first") m.asked = true;
}
export const partingDue = (st) => (st.party.mates || []).some((m) => m.terms === "first" && m.asked);
// Strangers at the guild: those the party never met move on, and new ones of the hero's rank take their places.
export function refreshFighters(st) {
  if (!Array.isArray(st.fighters)) st.fighters = [];
  const t = st.clock.t;
  const known = (p) => p.met || p.fighter.jobs > 0;
  const idle = st.fighters.filter((p) => !mateOf(st, p.id));
  const old = new Set(idle.filter(known).slice(0, Math.max(0, idle.filter(known).length - RULES.mates.knownMax)).map((p) => p.id));
  st.fighters = st.fighters.filter((p) => mateOf(st, p.id) || (known(p) ? !old.has(p.id) : p.fighter.until > t && p.fighter.rank === st.party.rank));
  let fresh = st.fighters.filter((p) => !mateOf(st, p.id) && !known(p)).length;
  for (; fresh < RULES.mates.candidates; fresh++) {
    const r = rng(st.seed, "recruit", (st.mateSeq || 0) + 1);
    makeFighter(st, pick(r, FIGHTER_TYPES), st.party.rank);
  }
}
export const recruitsOf = (st) => (st.fighters || []).filter((p) => !mateOf(st, p.id));
const offerOf = (st, p) => (p.fighter.offer && st.clock.t - p.fighter.offer.t < RULES.mates.retryDays * 1440 ? p.fighter.offer : null);
export const mateOffer = (st, id) => {
  const p = fighterById(st, id);
  return p ? offerOf(st, p) : null;
};
// The share of a job's coins a partner of weight `w` takes when they are the only one: 50 for equal, 60 for 1.5.
export const sharePercent = (w) => Math.round((w / (1 + w)) * 100);
function recruitHere(st, id) {
  if (st.dead) return { error: "dead" };
  if (!atGuild(st)) return { error: "not_here" };
  const p = fighterById(st, id);
  if (!p || mateOf(st, id)) return { error: "no_one" };
  return { p };
}
const fail = (error) => ({ ok: false, error });
// Settle the share before the first job. The roll stands for `retryDays`.
export function haggleMate(st, id) {
  const { p, error } = recruitHere(st, id);
  if (error) return fail(error);
  if (p.fighter.rank !== st.party.rank) return fail("rank");
  if (offerOf(st, p)) return fail("offered");
  const events = [];
  const dice = [];
  const total = roll2d6(st, "share", dice) + checkMod(st.party.sheet, "haggling");
  markSkill(st, events, "haggling");
  p.fighter.offer = { w: total >= RULES.mates.haggle ? 1 : RULES.mates.ask, t: st.clock.t };
  p.met = true;
  return { ok: true, events, total, w: p.fighter.offer.w, roll: rollOf("share", dice, total, RULES.mates.haggle) };
}
// Take them on a trial job for the share just settled.
export function takeMate(st, id) {
  const { p, error } = recruitHere(st, id);
  if (error) return fail(error);
  const offer = offerOf(st, p);
  if (!offer) return fail("no_offer");
  if (p.fighter.rank !== st.party.rank) return fail("rank");
  if (st.party.mates.length >= mateSlots(st)) return fail("full");
  addMate(st, p, "trial", { w: offer.w });
  const events = [];
  emit(st, events, { k: "mategot", a: p.id });
  return { ok: true, events };
}
// Plain hire for money: a fee now and a wage a week. Nobody above the hero's rank comes at all.
export function hireMate(st, id) {
  const { p, error } = recruitHere(st, id);
  if (error) return fail(error);
  if (rankNo(p.fighter.rank) > rankNo(st.party.rank)) return fail("rank");
  if (st.party.mates.length >= mateSlots(st)) return fail("full");
  const fee = mateFee(p, st);
  if (st.party.purse < fee) return fail("no_coins");
  money(st, "out", "wages", fee);
  addMate(st, p, "hired", { wage: mateWage(p, st), due: st.clock.t + RULES.livingWeekDays * 1440 });
  const events = [];
  emit(st, events, { k: "mategot", a: p.id });
  return { ok: true, events };
}
function leaveMate(st, events, m, why) {
  const p = fighterById(st, m.id);
  st.party.mates = st.party.mates.filter((x) => x !== m);
  if (!p) return;
  p.place = isFolk(p) ? p.folk.home : st.guild.place;
  p.fighter.until = st.clock.t + RULES.mates.waitDays * 1440;
  emit(st, events, { k: "mateleft", a: p.id, b: why });
  if (!returnGear(st, p)) emit(st, events, { k: "mategear", a: p.id });
}
export function partWays(st, who) {
  if (st.dead) return fail("dead");
  const m = (st.party.mates || []).find((x) => x.who === who);
  if (!m) return fail("no_one");
  const events = [];
  // parting by choice never loses the party's things: make room first
  if (!gearFits(st, fighterById(st, m.id))) return fail("bag_full");
  if (m.terms === "member") deed(st, m.id, "cold_shoulder", "significant");
  leaveMate(st, events, m, "parted");
  return { ok: true, events };
}
// After the first fight the two who came along offer to stay for a wage; `who` stays (null: both go their way).
export function keepFirst(st, who) {
  if (st.dead) return fail("dead");
  if (!partingDue(st)) return fail("no_parting");
  const first = st.party.mates.filter((m) => m.terms === "first");
  const kept = who == null ? null : first.find((m) => m.who === who);
  if (who != null && !kept) return fail("no_one");
  const events = [];
  for (const m of first) if (m !== kept) leaveMate(st, events, m, "parted");
  if (kept) Object.assign(kept, { terms: "hired", wage: mateWage(fighterById(st, kept.id), st), due: st.clock.t + RULES.livingWeekDays * 1440, asked: false });
  return { ok: true, events };
}
// May the hero ask this one to stay for good? The reason it cannot, or null.
export function joinBlock(st, id) {
  const p = fighterById(st, id);
  if (!p) return "no_one";
  const m = mateOf(st, id);
  if (m && (m.terms === "member" || m.terms === "first")) return "no_one";
  if (!m && isFolk(p)) return folkJoinBlock(st, p);
  if (!m && !atGuild(st)) return "not_here";
  if (!p.fighter.wants) {
    if (p.fighter.jobs < RULES.mates.joinJobs) return "jobs";
    if (standingOf(p.bond).tier < 1) return "bond";
    if (p.fighter.refused >= p.fighter.jobs) return "later";
  }
  if (!m && st.party.mates.length >= mateSlots(st)) return "full";
  return null;
}
export function askJoin(st, id) {
  if (st.dead) return fail("dead");
  const block = joinBlock(st, id);
  if (block) return fail(block);
  const p = fighterById(st, id);
  const events = [];
  const sure = p.fighter.wants;
  const folk = isFolk(p) && !mateOf(st, id);
  const dice = [];
  const total = sure ? null : roll2d6(st, "join", dice) + standingOf(p.bond).tier + (folk ? p.folk.helps : Math.floor((p.fighter.jobs - RULES.mates.joinJobs) / 2));
  const need = folk ? RULES.folk.joinTarget : RULES.mates.joinTarget;
  const roll = sure ? {} : { roll: rollOf("join", dice, total, need) };
  if (!sure && total < need) {
    p.fighter.refused = folk ? p.folk.helps : p.fighter.jobs;
    emit(st, events, { k: "matesaidno", a: p.id });
    return { ok: true, events, joined: false, total, ...roll };
  }
  const m = mateOf(st, id) || addMate(st, p, "member");
  Object.assign(m, { terms: "member", w: m.terms === "trial" && m.w ? m.w : 1, wage: 0, due: null, owed: null, away: null, warned: false });
  p.fighter.wants = false;
  emit(st, events, { k: "matejoined", a: p.id });
  return { ok: true, events, joined: true, total, ...roll };
}
// ---------- townsfolk ----------
// A walking figure in a town is a person once the hero talks to it: `key` is the quarter and the figure's number there,
// so the same figure is the same person every day. What they do for a living comes from the figurine; it decides how
// they would fight if they ever came along (a child never does). `st.folk` holds them, apart from the province's people.
export const FOLK_KINDS = {
  bard: ["skirm", "Bard", "Бард"], beggar: ["skirm", "Beggar", "Жебрак"], child: [null, "Child", "Дитина"], elder: ["mage", "Elder", "Старійшина"],
  farmer: ["spear", "Farmer", "Селянин"], guard: ["spear", "Guard", "Вартовий"], innkeeper: ["line", "Innkeeper", "Шинкар"], man: ["line", "Townsman", "Містянин"],
  merchant: ["skirm", "Merchant", "Купець"], noble: ["line", "Noble", "Шляхтич"], porter: ["line", "Porter", "Носій"], priest: ["mage", "Priest", "Жрець"],
  smith: ["line", "Smith", "Коваль"], soldier: ["line", "Soldier", "Солдат"], traveller: ["arch", "Traveller", "Мандрівник"], woman: ["arch", "Townswoman", "Містянка"],
  // the keepers of the crafts' buildings: made at their door, never walking the streets (`WALKER_KINDS`)
  baker: ["skirm", "Baker", "Пекар"], dyer: ["skirm", "Dyer", "Фарбувальник"], herbalist: ["mage", "Herbalist", "Знахар"],
  potter: ["line", "Potter", "Гончар"], scribe: ["skirm", "Scribe", "Писар"],
};
const KEEPER_ONLY = ["baker", "dyer", "herbalist", "potter", "scribe"];
/** The trades a figure walking the streets may wear: the closed list the town view draws from. A keeper's trade is not in
 *  it, so adding a trade of a building never changes which figurine an unmet walker wears. */
export const WALKER_KINDS = Object.keys(FOLK_KINDS).filter((k) => !KEEPER_ONLY.includes(k));
// what weighs on them; each is a help quest of the quest plugin (a frame of the same name)
export const TROUBLES = ["debt", "strays"];
// What weighs on a townsman now: a premise for an assembled quest (the quest plugin's `assembleQuest`).
// Code picks it, so no two neighbours carry the same one; the model only tells the scenes from it. Each: id, title, the
// trouble in the person's own words (first person, no past tense that has a gender), the truth the scenes bring out (the
// person does not know it), each [en, uk]. Small and local, and true whatever way the quest ends. Some fit one kind of
// place (`in`) or a few trades (`k`, FOLK_KINDS); the rest fit anyone. Sixty in all; a model writes
// a townsman's own trouble when the page can ask for one, and these stand in when it cannot.
export const FOLK_TROUBLES = [
  { id: "bell", t: ["The silent bell", "Мовчазний дзвін"], w: ["The chapel bell has gone missing, and the old folk call it an ill omen.", "Зник дзвін із каплиці, і старі кажуть, що то лихий знак."], x: ["A boy took the clapper to mend a sled, hid it, and is too frightened to say so.", "Хлопчак узяв язика дзвона, щоб полагодити санчата, сховав його і боїться признатися."] },
  { id: "pages", t: ["The torn pages", "Вирвані сторінки"], w: ["Someone tore pages from my account book, and now the neighbours say I cheated them.", "Хтось вирвав сторінки з моєї книги обліку, і тепер сусіди кажуть, що я їх ошукав."], x: ["A rival tore them out to ruin my name; the pages lie in his cellar.", "Суперник вирвав їх, щоб зіпсувати мені ім'я, і сторінки лежать у нього в погребі."] },
  { id: "well", t: ["The foul well", "Зіпсована криниця"], w: ["Our well has turned foul, and I think someone spoiled it on purpose.", "Наша криниця зіпсувалась, і мені здається, що хтось зробив це навмисно."], x: ["No one spoiled it: a dead animal fell in through the rotten cover.", "Ніхто її не псував: крізь трухляву накривку впала дохла тварина."] },
  { id: "ring", t: ["The lost ring", "Загублений перстень"], w: ["My mother's ring has gone missing somewhere in the market, and I cannot face my family.", "Перстень моєї матері десь зник на торгу, і я не смію глянути рідні в очі."], x: ["A pedlar picked it up without knowing whose it was and took the road out of town.", "Крамар-рознощик підняв його, не знаючи чий він, і пішов дорогою з міста."] },
  { id: "dog", t: ["The missing dog", "Зниклий пес"], w: ["My dog has not come home since the storm.", "Мій пес не вертається додому після бурі."], x: ["It is lame and hiding in the old lime kiln, afraid of the noise.", "Він кульгає й сховався в старій вапнярці, наляканий гуркотом."] },
  { id: "letter", t: ["The lost letter", "Загублений лист"], w: ["A letter to my sister, paid for and given to a carter, never reached her.", "Лист до сестри, за доставку якого заплачено візникові, так і не дійшов."], x: ["The carter dropped it in a ford and is too ashamed to say so.", "Візник упустив його в броді й соромиться признатися."] },
  { id: "cart", t: ["The broken cart", "Розбитий віз"], w: ["My cart stands wrecked on the road, and the goods in it are spoiling.", "Мій віз стоїть розбитий на дорозі, а товар у ньому псується."], x: ["A rival knocked out the axle pin, and now offers to buy the goods cheap.", "Чеку з осі вибив суперник, який тепер пропонує викупити товар за безцінь."] },
  { id: "fever", t: ["The herb for the fever", "Трава від гарячки"], w: ["My child burns with fever, and the herb that would help grows where I am afraid to go.", "Моя дитина горить у гарячці, а потрібна трава росте там, куди мені страшно йти."], x: ["It grows by the old mill, where wasps have built a nest as big as a barrel.", "Вона росте коло старого млина, де оси звили гніздо завбільшки з діжку."] },
  { id: "stone", t: ["The moved stone", "Зсунутий межовий камінь"], w: ["Someone has moved the boundary stone between my plot and my neighbour's.", "Хтось зсунув межовий камінь між моєю ділянкою й сусідовою."], x: ["The spring flood shifted it, and both neighbours are too proud to admit it.", "Його зсунула весняна повідь, а обидва сусіди надто гонорові, щоб це визнати."] },
  { id: "tally", t: ["The lender's tally", "Лічба лихваря"], w: ["I cannot pay the lender, and his patience has run out.", "Мені нічим віддати лихвареві, а його терпець урвався."], x: ["The lender counts more than is owed: there is a mistake in his records.", "Лихвар рахує більше, ніж належить: у його записах помилка."] },
  { id: "rumour", t: ["The false tale", "Облудна поговірка"], w: ["A rumour says my wares are spoiled, and no one comes near my door.", "Ходить поговір, що мій товар зіпсований, і до мене ніхто не підходить."], x: ["A sick rival started it, afraid of losing his own trade.", "Його пустив хворий суперник, що боїться втратити власний ремісничий прибуток."] },
  { id: "tools", t: ["The missing tools", "Зниклі інструменти"], w: ["My tools have vanished from the shed, and without them I cannot work.", "З комори зникли мої інструменти, а без них мені не працювати."], x: ["My apprentice pawned them to buy medicine for his mother.", "Підмайстер заклав їх, щоб купити ліки для матері."] },
  { id: "stranger", t: ["The stranger in the loft", "Чужинець на горищі"], w: ["A stranger took the room above and has not come out in two days.", "Чужинець найняв кімнату нагорі й другу добу не виходить."], x: ["He is a sick courier hiding a sealed message for someone in the next town.", "Це хворий посланець, що ховає запечатаного листа для когось у сусідньому місті."] },
  { id: "swarm", t: ["The swarm", "Рій"], w: ["A swarm of my bees flew off and settled somewhere beyond the wall.", "Мій рій бджіл полетів і сів десь за муром."], x: ["It hangs in a hollow oak above the stream.", "Він висить у дуплястому дубі над струмком."] },
  { id: "knife", t: ["The pawned knife", "Заставлений ніж"], w: ["My grandfather's knife lies with a pawnbroker, and I have nothing to redeem it.", "Дідів ніж лежить у заставі, і викупити його нічим."], x: ["The pawnbroker has already sold it to a traveller who left for the next town.", "Заставник уже продав його подорожньому, що пішов до сусіднього міста."] },
  { id: "brothers", t: ["The brothers' quarrel", "Сварка братів"], w: ["My two sons have stopped speaking over a field, and one means to leave.", "Двоє моїх синів посварилися через поле й не розмовляють, а один збирається піти."], x: ["The field is not the cause: one of them hides a debt.", "Справа не в полі: один із них приховує борг."] },
  { id: "grain", t: ["The night thief", "Нічний злодій"], w: ["Something takes grain from my store at night.", "Щось ночами забирає зерно з моєї комори."], x: ["It is a neighbour's hungry children, too ashamed to beg.", "Це голодні сусідські діти, яким соромно просити."] },
  { id: "roof", t: ["The leaking roof", "Протікає дах"], w: ["Rain pours through my roof, and the roofer swears the work is sound.", "Дощ ллється крізь мій дах, а покрівельник божиться, що робота добра."], x: ["He used half the nails and sold the rest; the loose slates show it from the yard.", "Він поклав половину цвяхів, а решту продав, і з двору видно розхитану черепицю."] },
  { id: "hens", in: "village", t: ["The vanishing hens", "Зникають кури"], w: ["Every night one of my hens is gone, and not a feather is left.", "Щоночі зникає одна з моїх курей, і жодної пір'їнки не лишається."], x: ["The miller's boy keeps a tame fox, and it slips through a gap under my fence.", "Мельників хлопець тримає ручного лиса, і той пролазить у шпарину під моїм тином."] },
  { id: "ale", k: ["innkeeper"], t: ["The sour ale", "Скисле пиво"], w: ["Every barrel I open has gone sour, and my guests go to the other inn.", "Кожна бочка, яку відкриваю, скисла, і гості йдуть до іншої корчми."], x: ["The cooper patched the barrels with green wood, and it spoils the ale.", "Бондар залатав бочки сирим деревом, і воно псує пиво."] },
  { id: "shoes", k: ["smith"], t: ["The cracked horseshoes", "Тріснуті підкови"], w: ["Horses that I shoe come back lame, and people say my hand has lost its skill.", "Коні, яких я кую, вертаються кульгаві, і люди кажуть, що моя рука вже не та."], x: ["The new trader's iron is brittle: he sells bad bars as good.", "Залізо нового торговця крихке: він продає погані штаби як добрі."] },
  { id: "weights", in: "town", k: ["merchant"], t: ["The false weights", "Фальшиві гирі"], w: ["The market warden says my weights are false, and I may lose my stall.", "Ринковий наглядач каже, що мої гирі фальшиві, і я можу втратити місце на торгу."], x: ["Someone swapped my weights at night; the true ones stand on a rival's stall.", "Хтось уночі підмінив мої гирі, а справжні стоять на прилавку суперника."] },
  { id: "songs", k: ["bard"], t: ["The stolen songs", "Вкрадені пісні"], w: ["A singer at the inn sings my songs as his own, and the crowd pays him.", "Співець у корчмі співає мої пісні як свої, і люди платять йому."], x: ["He learnt them from my notebook, which my landlord sold him for my rent.", "Він вивчив їх із мого зошита, який господар продав йому за мою плату за житло."] },
  { id: "postern", in: "town", k: ["guard", "soldier"], t: ["The open postern", "Відчинена хвіртка"], w: ["Someone opens the postern gate at night on my watch, and the captain blames me.", "Хтось уночі на моїй варті відчиняє хвіртку в мурі, і капітан винить мене."], x: ["An old woman slips out to her son's grave; she has kept a key since he served there.", "Стара жінка ходить на могилу сина, і в неї ще з тих часів, коли він служив, є свій ключ."] },
  { id: "pay", k: ["soldier", "guard"], t: ["The missing pay", "Зникла платня"], w: ["My pay has not come for two months, and the quartermaster only shrugs.", "Платні нема вже два місяці, а інтендант лише знизує плечима."], x: ["The quartermaster's clerk loses it at dice and mends the book with false marks.", "Писар інтенданта програє її в кості й підправляє книгу фальшивими позначками."] },
  { id: "candle", k: ["priest"], t: ["The silver candlestick", "Срібний свічник"], w: ["The silver candlestick is gone from the altar, and the faithful whisper about me.", "Срібний свічник зник із вівтаря, і парафіяни шепочуться про мене."], x: ["The sexton dented it, took it to be mended, and is afraid to tell.", "Паламар пом'яв його, відніс лагодити й боїться сказати."] },
  { id: "bundle", k: ["porter"], t: ["The lost bundle", "Загублений клунок"], w: ["A merchant's bundle given to me to carry is gone, and he wants me to pay for it.", "Купецький клунок, доручений мені, зник, і купець вимагає заплатити за нього."], x: ["It never came to me: his own servant left it at the wrong house.", "До мене він і не потрапляв: купців слуга залишив його не в тій хаті."] },
  { id: "spot", in: "town", k: ["beggar"], t: ["The place by the church", "Місце біля церкви"], w: ["New beggars drive me from my place by the church, and winter is close.", "Нові жебраки виганяють мене з мого місця біля церкви, а зима близько."], x: ["They are no beggars: a fence pays them to watch the houses.", "Це не жебраки: скупник краденого платить їм, щоб стежили за хатами."] },
  { id: "seal", k: ["noble"], t: ["The missing seal", "Зникла печатка"], w: ["My family seal is gone, and anyone could sign in my name.", "Моя родова печатка зникла, і будь-хто може підписатися моїм іменем."], x: ["My steward's son borrowed it to impress a girl and lost it at a dice table.", "Син мого управителя позичив її, щоб похизуватися перед дівчиною, і програв у кості."] },
  { id: "pack", k: ["traveller"], t: ["The stolen pack", "Вкрадена торба"], w: ["My pack was taken at the inn, and in it the letters I carry.", "У корчмі вкрали мою торбу, а в ній листи, які я несу."], x: ["A stable boy took it for the buckle and threw the letters into the hayloft.", "Стайничий хлопчик узяв її заради пряжки, а листи закинув на сінник."] },
  { id: "kite", k: ["child"], t: ["The lost kite", "Загублений змій"], w: ["My kite flew away over the roofs, and I cannot find it anywhere.", "Мій змій полетів понад дахами, і я ніде не можу його знайти."], x: ["It hangs in the widow's pear tree, and she keeps it to see who comes asking.", "Він висить на груші у вдовиному саду, і вдова береже його, щоб глянути, хто прийде."] },
  { id: "loan", k: ["elder"], t: ["The forgotten loan", "Забута позика"], w: ["Long ago my coins went out as a loan, I cannot recall to whom, and now I need them.", "Колись давно мої гроші пішли в позику, кому, не згадати, а тепер вони потрібні."], x: ["The borrower paid it back to my grandson years ago, and he kept it.", "Позичальник давно віддав борг моєму онукові, а той лишив гроші собі."] },
  { id: "barley", in: "village", k: ["farmer"], t: ["The trampled barley", "Витоптаний ячмінь"], w: ["Something tramples my barley every night, and the harvest is close.", "Щось щоночі топче мій ячмінь, а жнива близько."], x: ["The neighbour's horse breaks its tether and grazes there; he knows and keeps quiet.", "Сусідів кінь зриває прив'язь і пасеться там, а сусід знає й мовчить."] },
  { id: "cow", in: "village", k: ["farmer", "woman", "man"], t: ["The sick cow", "Хвора корова"], w: ["My cow gives no milk and will not eat, and a neighbour talks of the evil eye.", "Моя корова не дає молока й не їсть, а сусідка каже, що то пристріт."], x: ["She eats a poison weed on the meadow where the new shepherd takes the herd.", "Вона їсть отруйне зілля на луці, куди новий пастух гонить череду."] },
  { id: "dress", k: ["woman", "man", "merchant"], t: ["The ruined dress", "Зіпсована сукня"], w: ["The wedding dress I sew for a neighbour is ruined, and the wedding is in three days.", "Весільна сукня, яку я шию для сусідки, зіпсована, а весілля за три дні."], x: ["Moths came in with a pedlar's wool, and the same wool lies in half the street.", "Міль прийшла з вовною рознощика, і та сама вовна лежить у пів вулиці."] },
  { id: "light", t: ["The light at night", "Світло вночі"], w: ["A light moves in the empty house across from mine every night.", "Щоночі в порожній хаті навпроти блукає світло."], x: ["Two young lovers meet there, hiding from their families.", "Там зустрічаються двоє закоханих, що ховаються від рідних."] },
  { id: "fence", t: ["The broken fence", "Поламаний тин"], w: ["Every morning my fence lies broken, though no one hears a thing at night.", "Щоранку мій тин поламаний, хоча вночі ніхто нічого не чує."], x: ["The night watch takes the stakes for their fire rather than fetch wood.", "Нічна сторожа бере кілки на багаття, бо лінується ходити по дрова."] },
  { id: "cat", t: ["The house cat", "Хатній кіт"], w: ["My old cat is gone, and the children cry every night.", "Мого старого кота нема, і діти щовечора плачуть."], x: ["He is shut in the cooper's shed, and the cooper's daughter feeds him there.", "Він замкнений у бондаревій повітці, і бондарева донька його там годує."] },
  { id: "match", t: ["The broken match", "Розладнане сватання"], w: ["My daughter's match is called off, and no one will say why.", "Сватання моєї доньки розладналося, і ніхто не каже чому."], x: ["A rejected suitor spread a lie about the dowry.", "Відкинутий залицяльник пустив брехню про посаг."] },
  { id: "chestkey", t: ["The lost key", "Загублений ключ"], w: ["The key to my chest is gone, and the chest holds all that I own.", "Ключ від моєї скрині зник, а в скрині все моє добро."], x: ["My grandchild hid it in a bird's nest for a game and forgot.", "Онук сховав його в пташине гніздо для гри й забув."] },
  { id: "chimney", t: ["The smoking chimney", "Задимлений комин"], w: ["My chimney fills the house with smoke, and the sweep will not come.", "Мій комин задимлює всю хату, а сажотрус не хоче прийти."], x: ["Jackdaws nest in it, and the sweep is afraid of heights since a fall.", "У ньому гніздо галок, а сажотрус після падіння боїться висоти."] },
  { id: "runaway", k: ["smith", "merchant", "innkeeper"], t: ["The runaway apprentice", "Утеклий учень"], w: ["My apprentice ran off in the night, and the week's takings are gone too.", "Мій учень утік уночі, і тижневого виторгу теж нема."], x: ["He stole nothing: he fled a bully, and the takings fell behind the chest.", "Він нічого не крав: утік від кривдника, а виторг завалився за скриню."] },
  { id: "mill", in: "village", t: ["The stopped mill", "Зупинений млин"], w: ["The village mill has stopped, and my flour is running out.", "Сільський млин став, і в мене закінчується борошно."], x: ["The miller dammed the stream upstream to fill his own fishpond.", "Мельник загатив струмок вище, щоб наповнити свій ставок."] },
  { id: "nets", in: "village", t: ["The torn nets", "Порвані сіті"], w: ["Someone tears my fishing nets by the river, and I cannot feed my family.", "Хтось рве мої сіті на річці, і мені нічим годувати родину."], x: ["Otters tear them, drawn by the fish left in them overnight.", "Їх рвуть видри, яких приваблює риба, що лишається в сітях на ніч."] },
  { id: "oven", k: ["innkeeper", "woman", "man"], t: ["The cracked oven", "Тріснута піч"], w: ["My oven cracked, and without bread to sell the week is lost.", "Моя піч тріснула, і без хліба на продаж пропаде весь тиждень."], x: ["The potter's clay is mixed with sand, and the potter knows it.", "Гончарева глина змішана з піском, і гончар про це знає."] },
  { id: "bill", k: ["innkeeper"], t: ["The unpaid bill", "Несплачений рахунок"], w: ["A guest rode off without paying for a month of room and board.", "Гість поїхав, не заплативши за місяць постою й харчів."], x: ["He left the money with the stable boy, who spent it.", "Він лишив гроші стайничому хлопцеві, а той їх розтринькав."] },
  { id: "graves", k: ["priest", "elder", "guard"], t: ["The disturbed graves", "Потривожені могили"], w: ["Someone digs in the churchyard at night, and people fear the dead.", "Хтось уночі копає на цвинтарі, і люди бояться мерців."], x: ["An old man looks for coins that his father buried there in a war.", "Старий шукає монети, які його батько закопав там у війну."] },
  { id: "sheep", in: "village", k: ["farmer"], t: ["The missing sheep", "Зниклі вівці"], w: ["Three of my sheep are gone from the common pasture.", "З громадського пасовиська зникли три мої вівці."], x: ["The young shepherd sold them to drovers to pay a debt at dice.", "Молодий пастух продав їх гуртівникам, щоб сплатити борг у кості."] },
  { id: "badge", k: ["soldier", "guard"], t: ["The lost badge", "Загублений знак"], w: ["My company badge is gone, and without it I can be taken for a deserter.", "Мій знак загону зник, а без нього мене можуть узяти за втікача."], x: ["The washerwoman found it in my coat and keeps it until her bill is paid.", "Праля знайшла його в моєму каптані й тримає, доки їй не заплатять."] },
  { id: "lute", k: ["bard"], t: ["The broken lute", "Розбита лютня"], w: ["My lute was smashed at the inn, and I earn nothing without it.", "Мою лютню розбили в корчмі, а без неї мені нема заробітку."], x: ["A drunk merchant broke it and paid the innkeeper to keep quiet.", "Її розбив п'яний купець і заплатив шинкареві, щоб той мовчав."] },
  { id: "window", in: "town", t: ["The walled window", "Заступлене вікно"], w: ["My neighbour builds a wall that will block my only window.", "Сусід зводить стіну, яка закриє моє єдине вікно."], x: ["He does not know about the window: his builder never looked.", "Він і не знає про вікно: його будівничий навіть не глянув."] },
  { id: "flour", k: ["merchant", "innkeeper", "woman", "man"], t: ["The spoiled flour", "Зіпсоване борошно"], w: ["A sack of flour from the trader is full of weevils, and the seller denies it.", "Мішок борошна від торговця повний довгоносиків, а продавець не визнає."], x: ["The sacks lay in a damp barn by the river, and the seller never checked.", "Мішки лежали в сирій клуні біля річки, і продавець не перевіряв."] },
  { id: "plank", in: "village", k: ["farmer"], t: ["The washed-out footbridge", "Знесена кладка"], w: ["The footbridge over the stream is gone, and my field is on the other side.", "Кладку через струмок знесло, а моє поле на тому боці."], x: ["Beavers gnawed the posts, and the planks lie a little downstream.", "Бобри підгризли палі, а дошки лежать трохи нижче за течією."] },
  { id: "bird", k: ["child", "woman", "elder"], t: ["The silent bird", "Замовкла пташка"], w: ["My songbird no longer sings and will not eat.", "Моя співоча пташка замовкла й не їсть."], x: ["The seed from the market is mouldy; on fresh seed the bird will mend.", "Зерно з торгу запліснявіле, а на свіжому пташка одужає."] },
  { id: "washing", t: ["The stolen washing", "Вкрадена білизна"], w: ["My washing vanishes from the line, a shirt at a time.", "Моя білизна зникає з мотузки, по сорочці за раз."], x: ["A boy from the poorhouse takes it for his younger brothers.", "Хлопець із притулку бере її для молодших братів."] },
  { id: "fine", in: "town", k: ["smith", "merchant", "porter"], t: ["The guild fine", "Цехова кара"], w: ["The guild fines me for work that was never mine, and I cannot pay.", "Цех накладає на мене кару за роботу, якої не було, і заплатити нічим."], x: ["A clerk mixed up two names in the guild book.", "Писар переплутав два імені в цеховій книзі."] },
  { id: "chest", k: ["innkeeper"], t: ["The guest's chest", "Скриня постояльця"], w: ["A guest vanished and left a locked chest, and his friends demand it.", "Постоялець зник і лишив замкнену скриню, а його друзі вимагають її віддати."], x: ["The friends are his lenders, and he hides with his aunt across the square.", "Ті друзі його позикодавці, а сам він ховається в тітки через майдан."] },
  { id: "ditch", in: "village", t: ["The blocked ditch", "Загачена канава"], w: ["Water floods my yard since the ditch is blocked.", "Мій двір заливає, відколи загатило канаву."], x: ["The neighbour's pig rooted the bank down; no one did it on purpose.", "Сусідська свиня підрила берег, і навмисне ніхто нічого не робив."] },
  { id: "name", in: "town", t: ["The borrowed name", "Чуже ім'я"], w: ["Someone in town borrows money in my name.", "Хтось у місті позичає гроші від мого імені."], x: ["A cousin who looks much like me does it, to pay for his wife's cure.", "Двоюрідний брат, дуже на мене схожий, робить це, щоб заплатити за ліки дружині."] },
  { id: "coins", k: ["child"], t: ["The bread money", "Гроші на хліб"], w: ["Mother sent me with coins for bread, and they are gone.", "Мама послала мене з грошима по хліб, а їх нема."], x: ["They fell through a crack in the footbridge and lie on the bank below.", "Вони провалилися крізь щілину в кладці й лежать на березі внизу."] },
];
// The trouble a townsman gets: not one that another townsman of the same place already carries, nor the one they had.
// A premise is kept as the world's language, resolved here, so the talk and the quest tell the same story.
// A world from before this was added: every townsman holds a premise of the catalogue, whatever trouble they had.
function ensureTroubles(st) {
  for (const p of st.folk || []) {
    const pr = p.folk.premise;
    const keep = p.folk.trouble === "gen" && pr ? (pr.id === OWN_TROUBLE ? ownTrouble(pr) : FOLK_TROUBLES.some((x) => x.id === pr.id) ? troublePremise(pr.id, st.lang) : null) : null;
    p.folk.trouble = "gen";
    p.folk.premise = keep || pickTrouble(st, p.folk.home, p.id, p.folk.helps, p.folk.kind, p.folk.had);
  }
}
// A trouble of the catalogue fits the person: its place kind (`in`, town or village) and its trades (`k`), when it names
// them. A person never gets a trouble they had (`had`), and the catalogue prefers one no other townsman in the world
// carries, then one no neighbour carries, then any that fits (the same troubles in every town).
export function pickTrouble(st, placeId, personId, helps, kind, had) {
  const place = placeById(st, placeId);
  const past = new Set((had || []).map((h) => h.id));
  const fits = FOLK_TROUBLES.filter((x) => (!x.in || !place || x.in === place.kind) && (!x.k || x.k.includes(kind)) && !past.has(x.id));
  const others = (st.folk || []).filter((x) => x.id !== personId && x.folk.premise);
  const world = new Set(others.map((x) => x.folk.premise.id));
  const near = new Set(others.filter((x) => x.folk.home === placeId).map((x) => x.folk.premise.id));
  const pool = [fits.filter((x) => !world.has(x.id)), fits.filter((x) => !near.has(x.id)), fits, FOLK_TROUBLES.filter((x) => !past.has(x.id)), FOLK_TROUBLES].find((x) => x.length);
  const r = rng(st.seed, "trouble", personId, helps);
  // how the place lives weighs the pick: a trouble tagged for a state that holds there weighs more
  const W = RULES.econ.trouble.w;
  const states = econPlaceStates(st, placeId);
  const weight = (x) => Math.max(1, ...states.filter((k) => ECON_TROUBLE_TAGS[k].includes(x.id)).map((k) => W[k]));
  if (!states.length) return troublePremise(pick(r, pool).id, st.lang);
  const total = pool.reduce((a, x) => a + weight(x), 0);
  let at = r() * total;
  for (const x of pool) {
    at -= weight(x);
    if (at < 0) return troublePremise(x.id, st.lang);
  }
  return troublePremise(pool[pool.length - 1].id, st.lang);
}
// The troubles of the catalogue that a state of the place makes likelier.
const ECON_TROUBLE_TAGS = {
  hungry: ["grain", "mill", "flour", "hens", "coins", "oven", "sheep", "barley", "nets"],
  debt: ["tally", "loan", "fine", "pay", "name", "bill", "knife", "pages"],
  unrest: ["brothers", "fence", "washing", "postern", "graves", "stranger", "light", "stone", "window"],
  road: ["cart", "letter", "bundle", "pack", "weights", "shoes", "tools"],
};
/** The states of a place's economy that colour its people: "hungry" (bread is dear), "debt" (it
 *  owes its lord or pays more than the fair tax), "unrest" (order under RULES.econ.trouble.unrest), "road" (a caravan
 *  of it was lost in the last `factDays` days), "rich" (prosper at RULES.econ.drift.rich or more). None without the
 *  economy. */
export function econPlaceStates(st, placeId) {
  const E = RULES.econ;
  const node = st.econ && placeId ? econNode(st, placeId) : null;
  if (!node) return [];
  const out = [];
  if (node.hungry) out.push("hungry");
  if ((node.owes || 0) > 0 || (node.tax || 0) > E.tax.fair) out.push("debt");
  if ((node.order || 0) < E.trouble.unrest) out.push("unrest");
  const since = st.clock.t - E.factDays * 1440;
  if ((st.econ.facts || []).some((f) => f.k === "caravan_lost" && f.place === placeId && f.t >= since)) out.push("road");
  if ((node.prosper || 0) >= E.drift.rich) out.push("rich");
  return out;
}
// A trouble a model wrote for this person (the voice plugin's `trouble` call): its texts, checked for length only.
export const OWN_TROUBLE = "own";
const HAD_MAX = 40;
function ownTrouble(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = text(raw.title, 60), trouble = text(raw.trouble, 240), truth = text(raw.truth, 240);
  return title && trouble && truth ? { id: OWN_TROUBLE, title, trouble, truth } : null;
}
const sameTitle = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
// The trouble is over (helped, or an errand of theirs closed): it joins what they had, and they get another.
function turnTrouble(st, p) {
  const pr = p.folk.premise;
  if (pr) p.folk.had = [...(p.folk.had || []), { id: pr.id, title: text(pr.title, 60) }].slice(-HAD_MAX);
  p.folk.trouble = "gen";
  p.folk.premise = pickTrouble(st, p.folk.home, p.id, p.folk.helps, p.folk.kind, p.folk.had);
  delete p.folk.asked;
}
/** Is this townsman's trouble still one of the catalogue that no model was asked to replace? Then the page asks the
 *  voice for one of their own. */
export function troubleDue(st, id) {
  const p = folkById(st, id);
  return !!(p && p.folk.premise && p.folk.premise.id !== OWN_TROUBLE && p.folk.asked !== p.folk.premise.id);
}
/** The trouble a model wrote for this townsman: it takes the place of the catalogue's, unless it is one they had or one
 *  a neighbour carries. `raw` null: the call failed, and the catalogue's stays (asked once per trouble). */
export function setFolkTrouble(st, id, raw) {
  const p = folkById(st, id);
  if (!p || !p.folk.premise || p.folk.premise.id === OWN_TROUBLE) return fail("no_one");
  const asked = p.folk.premise.id;
  const own = ownTrouble(raw);
  const taken = own && ((p.folk.had || []).some((h) => sameTitle(h.title, own.title)) || (st.folk || []).some((x) => x.id !== p.id && x.folk.premise && sameTitle(x.folk.premise.title, own.title)));
  if (!own || taken) {
    p.folk.asked = asked;
    return fail(own ? "taken" : "bad_trouble");
  }
  p.folk.premise = own;
  delete p.folk.asked;
  return { ok: true, events: [] };
}
export function troublePremise(id, lang) {
  const i = langOf(lang) === "uk" ? 1 : 0;
  const x = FOLK_TROUBLES.find((y) => y.id === id);
  return x ? { id: x.id, title: x.t[i], trouble: x.w[i], truth: x.x[i] } : null;
}
export const folkTrade = (kind, lang) => (FOLK_KINDS[kind] || FOLK_KINDS.man)[langOf(lang) === "uk" ? 2 : 1];
const FOLK_KEY = /^[a-z0-9_-]{1,24}:\d{1,3}$/;
export const folkAt = (st, placeId, key) => (st.folk || []).find((p) => p.folk.home === placeId && p.folk.key === key) || null;
const inPlace = (st, placeId) => placeAtCell(st, st.party.at[0], st.party.at[1])?.id === placeId;
// The figurine a walking figure was drawn as, `<sheet>|<x>|<y>` (`spriteKey` of the town plugin): kept on the person at the
// first talk, so a person keeps their own picture whatever is added to the pack later.
const FIG = /^[A-Za-z0-9_./ -]{1,60}\|\d{1,5}\|\d{1,5}$/;
const figOf = (v) => (typeof v === "string" && FIG.test(v) ? v : null);
// The sex of a townsman: the trade's own word, else what the figurine can be (`sexes`, the art notes), else either;
// where it can be either, the seed says.
function folkSex(st, placeId, key, kind, sexes) {
  if (kind === "woman") return "f";
  if (kind === "man") return "m";
  const can = Array.isArray(sexes) ? sexes.filter((x) => x === "f" || x === "m") : [];
  return can.length === 1 ? can[0] : pick(rng(st.seed, "sex", placeId, key), ["f", "m"]);
}
export function meetFolk(st, placeId, key, kind, fig, figure) {
  if (st.dead) return fail("dead");
  const place = placeById(st, placeId);
  if (!place || !SETTLED.includes(place.kind) || !FOLK_KINDS[kind] || !FOLK_KEY.test(String(key))) return fail("no_one");
  if (!inPlace(st, placeId)) return fail("not_here");
  if (!Array.isArray(st.folk)) st.folk = [];
  const known = folkAt(st, placeId, key);
  if (known) {
    // a person met before the figurine was kept adopts the one on screen, if it is of their trade
    if (!known.folk.fig && figOf(fig) && known.folk.kind === kind) known.folk.fig = figOf(fig);
    return { ok: true, events: [], id: known.id };
  }
  return { ok: true, events: [], id: meetFolkAt(st, place, key, kind, fig, figure) };
}
// A new person of `st.folk` at `place` with `key`; returns the id.
function meetFolkAt(st, place, key, kind, fig, figure) {
  const placeId = place.id;
  if (!Array.isArray(st.folk)) st.folk = [];
  // a full list forgets the oldest passer-by the hero never helped
  if (st.folk.length >= RULES.folk.max) {
    // a keeper's key has a hyphen (`smithy-old:0`, from the page's `talkToKeeper`): a shop's trader stays
    const drop = st.folk.find((p) => !p.folk.helps && !mateOf(st, p.id) && !p.folk.key.includes("-"));
    if (drop) st.folk = st.folk.filter((p) => p !== drop);
  }
  st.folkSeq = (st.folkSeq || 0) + 1;
  const id = `t${st.folkSeq}`;
  const r = rng(st.seed, "folk", placeId, key);
  const sex = folkSex(st, placeId, key, kind, figure && figure.sexes);
  const name = freeName(r, raceOf(place.race), st.lang, sex, everyName(st), st.folkSeq);
  const a = pick(r, TRAITS);
  let b = pick(r, TRAITS);
  while (b === a) b = pick(r, TRAITS);
  const p = {
    id, name, sex, role: "townsfolk", place: placeId, faction: "folk", traits: [a, b], ties: [], level: "stub", met: true,
    folk: { home: placeId, key, kind, helps: 0, tried: null, trouble: "gen", premise: pickTrouble(st, placeId, id, 0, kind, []) },
    fighter: { type: FOLK_KINDS[kind][0] || "skirm", rank: "F", until: 0, jobs: 0, offer: null, refused: -1, wants: false },
  };
  if (figOf(fig)) p.folk.fig = figOf(fig);
  if (figure && figure.old) p.folk.old = 1; // a figure with a white beard is not thirty, whatever the trade
  p.soul = rollSoul(st.seed, p);
  p.bond = bondFrom(p.soul);
  st.folk.push(p);
  return id;
}
// ---------- people on the road ----------
// Anyone walking a road can be spoken to once the party stands next to them and sees them: the speaker of a caravan, of
// a village's outing, a pilgrim, a patrol, another company or a lord's men. Like a townsman, the speaker is a person
// once the hero talks to them (`st.folk`), kept by their round (`road_<id>:0`), so the same caravan has the same merchant
// every time. Their home is a settlement their round touches (else the nearest one); they stand in no place
// (`place: null`), so a talk with them opens as an encounter's does. A caravan's merchant trades while the party stays
// where the talk began (`folk.road`, `RULES.traffic.trade` minutes).
const ROAD_KIND = { caravan: "merchant", villagers: "farmer", pilgrim: "traveller", patrol: "guard", warband: "soldier", company: "traveller" };
const ROAD_ID = /^[a-z0-9-]{1,40}$/i;
const roadKey = (id) => `road_${String(id).toLowerCase().replace(/[^a-z0-9]/g, "")}`.slice(0, 22) + ":0";
/** The person who speaks for traveller `m` if the hero has talked to them before, else null. */
export const roadFolk = (st, m) => (st.folk || []).find((p) => p.folk && p.folk.key === roadKey(m.id)) || null;
// The settlement a traveller belongs to: its own home, a settled stop of its round, else the settlement nearest to it.
function roadHome(st, grid, m) {
  const settled = (id) => { const p = id && placeById(st, id); return p && SETTLED.includes(p.kind) ? p : null; };
  const own = settled(m.home);
  if (own) return own;
  const r = rounds(st, grid).find((x) => x.id === m.id);
  for (const s of r ? r.tour.stops : []) if (settled(s.place)) return settled(s.place);
  const at = [Math.round(m.at[0]), Math.round(m.at[1])];
  return st.places.filter((p) => SETTLED.includes(p.kind)).sort((a, b) => cheb(at, cellOfPlace(a)) - cheb(at, cellOfPlace(b)) || (a.id < b.id ? -1 : 1))[0] || null;
}
/** Whether the party can speak to traveller `m` now: null, or the reason it cannot. */
export function roadBlock(st, grid, m) {
  if (st.dead) return "dead";
  if (st.pause) return "busy";
  if (!m || !ROAD_KIND[m.kind]) return "no_one";
  if (!inSight(st, grid, m.at)) return "unseen";
  if (cheb(st.party.at, [Math.round(m.at[0]), Math.round(m.at[1])]) > RULES.traffic.reach) return "far";
  return null;
}
/** Talk to traveller `id` (one of `travellers`): makes their speaker a person the first time and returns `{ ok, id }`. */
export function meetTraveller(st, grid, id) {
  const m = ROAD_ID.test(String(id)) ? travellers(st, grid).find((x) => x.id === id) : null;
  const block = m ? roadBlock(st, grid, m) : "no_one";
  if (block) return fail(block);
  const home = roadHome(st, grid, m);
  if (!home) return fail("no_one");
  const kind = ROAD_KIND[m.kind];
  const known = roadFolk(st, m);
  const p = known || (() => {
    const r = meetFolkAt(st, home, roadKey(m.id), kind);
    return r && personById(st, r);
  })();
  if (!p) return fail("no_one");
  p.place = null;
  p.folk.road = { id: m.id, at: st.party.at.slice(), t: st.clock.t, ...(m.rec ? { co: m.rec } : {}) }; // which company they ride with
  return { ok: true, events: [], id: p.id };
}
// Whether a road trader is still with the party: it has not moved since the talk began, and not long ago.
const roadWith = (st, p) => {
  const w = p.folk && p.folk.road;
  return !!w && w.at[0] === st.party.at[0] && w.at[1] === st.party.at[1] && st.clock.t - w.t <= RULES.traffic.trade;
};
// How the hero's own words land, as the model reads them from a closed list; one of each a day (`deed`).
export const TONES = { warm: "thanked_her", honest: "told_truth", interest: "asked_her_advice", rude: "cold_shoulder", threat: "threat", flirt: "flirted" };
export const talkTone = (st, personId, tone) => (Object.prototype.hasOwnProperty.call(TONES, tone) ? deed(st, personId, TONES[tone]) : null);
/** A talk opens: the person's talks with the hero are counted (the first piece of the people's records): `first`
 *  and `last` are the first and this talk's times, `prev` the talk before this one, `n` how many talks. Then the greeting
 *  is a deed. */
export function greet(st, personId) {
  const p = personById(st, personId);
  if (p) {
    const t = st.clock.t;
    const s = p.seen;
    p.seen = s && s.n ? { first: s.first, prev: s.last, last: t, n: s.n + 1 } : { first: t, last: t, n: 1 };
    heroFeat(st, [], ["talks"]); // a talk, counted for titles
  }
  return deed(st, personId, "introduced_self");
}
// ---------- social checks in talk ----------
// The player arms an intent before the line is sent; code rolls first and the voice only words the decided band
// (code decides, the model tells). Only "persuade" exists now, rolled with Oratory.
export const TALK_INTENTS = { persuade: "oratory" };
// A deed per band; a miss costs trust. A nobut moves nothing.
const TALK_DEEDS = { persuade: { full: ["impressed_her", "significant"], yesbut: ["impressed_her", "routine"], nobut: null, miss: ["manipulated_her", "routine"] } };
// May the hero try `intent` on this person now? The reason it cannot, or null. A copy of the page's `canTalk` reach:
// the person stands in a place within one cell of the party.
export function talkCheckBlock(st, personId, intent) {
  if (!Object.prototype.hasOwnProperty.call(TALK_INTENTS, intent)) return "bad_intent";
  if (st.dead) return "dead";
  if (st.pause) return "busy";
  const p = personById(st, personId);
  if (!p) return "no_one";
  const pl = p.place ? placeById(st, p.place) : null;
  if (!pl || Math.max(Math.abs(st.party.at[0] - pl.x), Math.abs(st.party.at[1] - pl.y)) > 1) return "not_here";
  const last = st.persuaded && st.persuaded[p.id];
  if (last != null && clockOf(last).day === clockOf(st.clock.t).day) return "today";
  return null;
}
// ---------- the talk's vibe ----------
// One talk's mood, kept by the page in its talk and gone when the talk closes; the standing (`bond`) is what lasts.
// It opens at the standing (past dealings) and moves by closed words only: the tone the model picked for the player's
// line, weighed by this person's temperament (`toneTaste`); how the line landed on them (the model's `land`, which
// reads their card and memories); the topic chip; a check's band. The same kind words that charm one person leave
// another flat or annoy them, and a tone said again in one talk counts for less each time.
const VIBE_WORDS = ["offended", "cold", "cold", "cool", "cool", "neutral", "warm", "warm", "fond", "fond", "charmed"];
const has = (table, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(table, k);
const round2 = (x) => Math.round(x * 100) / 100;
/** The vibe held to its scale (a fraction; the page and the rules read its level). */
export const vibeOf = (v) => {
  const V = RULES.talk.vibe;
  const x = Number(v);
  return Number.isFinite(x) ? Math.max(V.min, Math.min(V.max, x)) : 0;
};
/** The vibe's whole step, rounded away from zero at a half, so the scale reads the same both ways. */
export const vibeLevel = (v) => {
  const x = vibeOf(v);
  return Math.sign(x) * Math.round(Math.abs(x)) || 0;
};
/** The vibe's word: offended (the talk is over), cold, cool, neutral, warm, fond, charmed. */
export const vibeWord = (v) => VIBE_WORDS[vibeLevel(v) - RULES.talk.vibe.min];
/** The person ends the talk at this vibe. */
export const vibeEnds = (v) => vibeLevel(v) <= RULES.talk.vibe.min;
/** Where a talk opens: the person's standing toward the hero, `start` per tier, held to `startMax` either way. */
export function vibeStart(st, personId) {
  const p = personById(st, personId);
  const V = RULES.talk.vibe;
  if (!p) return 0;
  // the hero's titles: a coward, a grim scarred face, is trusted less from the first word; one who came
  // looking for the hero because of their name (pass P31) opens warmer
  const sought = p.sought ? RULES.fame.soughtVibe : 0;
  // how their place lives: cooler where bread is dear or people are restless, warmer where it is rich
  const M = RULES.econ.mood;
  const mood = econPlaceStates(st, p.place || (p.folk && p.folk.home) || null).reduce((a, k) => a + (M[k] || 0), 0);
  // the calling's quirks: a lord's man who knows the deserter's face, a village that fears the witch
  const C = RULES.calling;
  const quirk = (knowsHeroFace(st, p) ? C.deserter.vibe : 0) + (fearsHero(st, p.place || (p.folk && p.folk.home) || null) ? C.witch.vibe : 0);
  return round2(Math.max(-V.startMax, Math.min(V.startMax, standingOf(p.bond || bondFrom(p.soul)).tier * V.start + titleWorld(st, "vibe") + sought + mood + quirk)));
}
/** How much a tone moves this person, 1 for anyone plain: the temperament numbers (`lean`, from 50 either way) and
 *  the card's cues on the tone's deed (a curious person prizes being asked, a bitter one feels a cold shoulder more).
 *  Below 0 a kind tone backfires: a suspicious, reserved person hears warm words as flattery. A harsh one always hurts. */
export function toneTaste(soul, tone) {
  const V = RULES.talk.vibe;
  if (!has(V.lean, tone)) return 1;
  const s = soul || {};
  const num0 = (part, k) => (s[part] && Number.isFinite(s[part][k]) ? s[part][k] : 50);
  let x = 1;
  for (const [k, w] of Object.entries(V.lean[tone])) x += (w * (num0(SPECTRA.includes(k) ? "spectra" : "traits", k) - 50)) / 50;
  let cue = 1;
  for (const c of [...(s.triggers || []), ...(s.values || [])]) if (c && c.event === TONES[tone] && num(c.x) > cue) cue = num(c.x);
  return round2(Math.max(V.tone[tone] < 0 ? V.harsh : V.taste[0], Math.min(V.taste[1], x * cue)));
}
/** The vibe after one exchange. `tone`: the model's word or none; `taste`: `toneTaste` for this person; `seen`: how
 *  many times this tone was already heard in this talk; `land`: the model's well, flat or badly; `topic`: the chip's,
 *  given the first time only; `band`: a check's. One exchange moves it `rise` up and `fall` down at most. */
export function vibeStep(v, { tone, taste = 1, seen = 0, land, topic, band } = {}) {
  const V = RULES.talk.vibe;
  let d = has(V.tone, tone) ? V.tone[tone] * Math.max(V.tone[tone] < 0 ? V.harsh : V.taste[0], Math.min(V.taste[1], Number(taste) || 0)) : 0;
  if (d > 0) d *= V.fade ** Math.max(0, Math.floor(Number(seen) || 0));
  if (has(V.land, land)) d = d * V.land[land][0] + V.land[land][1];
  d += (has(V.topic, topic) ? V.topic[topic] : 0) + (has(V.band, band) ? V.band[band] : 0);
  return round2(vibeOf(vibeOf(v) + Math.max(-V.fall, Math.min(V.rise, d))));
}
/** One exchange for this person: the step with their taste and the talk's tally of tones and topics (`said`),
 *  returned anew. */
export function talkVibe(st, personId, v, said, { tone, land, topic, band } = {}) {
  const p = personById(st, personId);
  const tally = said && typeof said === "object" ? { ...said } : {};
  const firstTopic = has(RULES.talk.vibe.topic, topic) && !tally[`topic:${topic}`];
  const vibe = vibeStep(v, { tone, taste: p ? toneTaste(p.soul, tone) : 1, seen: has(TONES, tone) ? tally[tone] || 0 : 0, land, topic: firstTopic ? topic : undefined, band });
  if (has(TONES, tone)) tally[tone] = (tally[tone] || 0) + 1;
  if (firstTopic) tally[`topic:${topic}`] = 1;
  // the hero's manner and charm, counted for titles
  if (p && has(TONES, tone)) heroFeat(st, [], ["tone", tone]);
  if (p && vibeWord(vibe) === "charmed" && vibeWord(v) !== "charmed") heroFeat(st, [], ["charmed"]);
  return { vibe, said: tally };
}
/** The modifier of a check: the skill, the base difficulty, the person's standing toward the hero and the talk's vibe. */
export function talkMod(st, personId, intent, vibe = 0) {
  const p = personById(st, personId);
  const skill = TALK_INTENTS[intent];
  if (!p || !skill) return 0;
  const T = RULES.talk;
  const tier = Math.max(-T.tierMax, Math.min(T.tierMax, standingOf(p.bond).tier));
  return checkMod(st.party.sheet, skill) - T.persuade + Math.round(tier * T.tierStep) + T.vibe.mod[vibeWord(vibe)] + Math.round(titleWorld(st, "persuade"));
}
/** What the page shows on the toggle: the modifier and the chance of each band. */
export const talkOdds = (st, personId, intent, vibe = 0) => {
  const mod = talkMod(st, personId, intent, vibe);
  return { mod, odds: bandOdds(mod) };
};
/** The person ends the talk (the vibe fell to its bottom): the hero's offence is a deed, as a humiliation. */
export function talkOffended(st, personId) {
  const p = personById(st, personId);
  if (!p) return fail("no_one");
  const steps = deed(st, p.id, "humiliated_her", "routine");
  const events = [];
  emit(st, events, { k: "offended", a: p.id });
  return { ok: true, events, steps };
}
export function talkCheck(st, personId, intent, vibe = 0) {
  const block = talkCheckBlock(st, personId, intent);
  if (block) return fail(block);
  const p = personById(st, personId);
  const events = [];
  const dice = [];
  const total = roll2d6(st, "talk", dice) + talkMod(st, p.id, intent, vibe);
  const band = bandOf(total);
  markSkill(st, events, TALK_INTENTS[intent]);
  st.persuaded = { ...(st.persuaded || {}), [p.id]: st.clock.t };
  p.met = true;
  const d = TALK_DEEDS[intent][band];
  const steps = d ? deed(st, p.id, d[0], d[1]) : null;
  if (band === "full" || band === "yesbut") heroFeat(st, events, ["persuaded"]);
  else if (band === "miss") heroFeat(st, events, ["rebuffed"]);
  return { ok: true, events, intent, band, steps, roll: { ...rollOf("talk", dice, total), band } };
}
// ---------- flirting and the heart ----------
// Anyone may be flirted with: a townsman, a guild fighter, a traveller met on the road, a companion. Everyone is open
// to the hero for now (openness first; vows that turn a married hero away come with marriage). The player
// arms "Flirt" before a line, code rolls 2d6 with the hero's Presence, the standing, the attraction already there and
// the talk's vibe, and the voice only words the band. Two who are drawn to each other may become lovers: one more
// roll, asked by the hero. A lover who walks with the party minds the hero flirting with someone else.
/** Presence alone, as a skill check reads its attribute (`checkMod` without a skill). */
const presenceMod = (sheet) => Math.floor((attrNow(sheet, "pre") - 3) / 2);
export const loverOf = (p) => !!(p && p.lover && Number.isFinite(p.lover.since));
// Lovers may be anyone: the province's people, a guild fighter, a townsman.
export const heroLovers = (st) => [...st.people, ...(st.fighters || []), ...(st.folk || [])].filter(loverOf);
/** A child (the folk kind that never fights) or anyone whose bound look is under 18. The heart never touches them:
 *  no flirt, no asking, no line of the voice. */
export function minorOf(p) {
  if (!p) return false;
  if (p.folk && p.folk.kind === "child") return true;
  return !!(p.look && Number.isFinite(p.look.age) && p.look.age < 18);
}
/** May the hero flirt with this person now? The reason not, or null. A person in a place within one cell, a companion
 *  or the one met on the road (the pause names them). One roll per person and world day. */
export function flirtBlock(st, personId) {
  if (st.dead) return "dead";
  const p = personById(st, personId);
  if (!p) return "no_one";
  if (minorOf(p)) return "minor";
  const met = st.pause && st.pause.person === p.id;
  if (st.pause && !met) return "busy";
  if (!met && !mateOf(st, p.id)) {
    const pl = p.place ? placeById(st, p.place) : null;
    if (!pl || Math.max(Math.abs(st.party.at[0] - pl.x), Math.abs(st.party.at[1] - pl.y)) > 1) return "not_here";
  }
  const last = st.flirted && st.flirted[p.id];
  if (last != null && clockOf(last).day === clockOf(st.clock.t).day) return "today";
  return null;
}
/** The flirt's modifier: Presence, the standing tier, the attraction already felt, the talk's vibe; a stranger is a
 *  little harder, a lover easier. */
export function flirtMod(st, personId, vibe = 0) {
  const p = personById(st, personId);
  if (!p) return 0;
  const H = RULES.heart;
  const bond = p.bond || bondFrom(p.soul);
  const tier = Math.max(-H.tierMax, Math.min(H.tierMax, standingOf(bond).tier));
  const pull = Math.max(-H.pullMax, Math.min(H.pullMax, Math.floor(num(bond.attraction) / H.pullStep)));
  const stranger = !p.seen || p.seen.n <= 1 ? H.stranger : 0;
  return presenceMod(st.party.sheet) - H.flirt + Math.round(tier * H.tierStep) + pull + stranger + (loverOf(p) ? H.lover : 0) + RULES.talk.vibe.mod[vibeWord(vibe)];
}
export const flirtOdds = (st, personId, vibe = 0) => {
  const mod = flirtMod(st, personId, vibe);
  return { mod, odds: bandOdds(mod) };
};
const FLIRT_DEEDS = { full: ["flirted", "significant"], yesbut: ["flirted", "routine"], nobut: null, miss: ["flirt_rebuffed", "routine"] };
/** Lovers who walk with the party and are not `personId`: they see the hero flirt. Each minds it once a day. */
function jealousy(st, events, personId) {
  for (const l of heroLovers(st)) {
    if (l.id === personId || !mateOf(st, l.id)) continue;
    if (deed(st, l.id, "jealous", "routine")) emit(st, events, { k: "jealous", a: l.id, b: personId });
  }
}
/** The dice of a flirt the player may make in this line without arming the toggle (the model reads the hint): rolled
 *  ahead and not kept, so the voice can word the outcome in the same call. Null when no flirt may be rolled now.
 *  `flirtCheck` with these dice keeps the roll once the voice says the line was a flirt. */
export function flirtPeek(st, personId, vibe = 0) {
  if (flirtBlock(st, personId)) return null;
  const r = rng(st.seed, "flirt", st.rngN);
  const dice = [1 + Math.floor(r() * 6), 1 + Math.floor(r() * 6)];
  return { dice, band: bandOf(dice[0] + dice[1] + flirtMod(st, personId, vibe)) };
}
const DIE = (d) => Number.isInteger(d) && d >= 1 && d <= 6;
export function flirtCheck(st, personId, vibe = 0, peeked = null) {
  const block = flirtBlock(st, personId);
  if (block) return fail(block);
  const p = personById(st, personId);
  const events = [];
  const dice = [];
  let rolled;
  if (Array.isArray(peeked) && peeked.length === 2 && peeked.every(DIE)) {
    dice.push(peeked[0], peeked[1]);
    rolled = peeked[0] + peeked[1];
    st.rngN += 1; // the peek read this stream's next roll; keeping it moves the stream on, as a roll would
  } else rolled = roll2d6(st, "flirt", dice);
  const total = rolled + flirtMod(st, p.id, vibe);
  const band = bandOf(total);
  st.flirted = { ...(st.flirted || {}), [p.id]: st.clock.t };
  p.met = true;
  const d = FLIRT_DEEDS[band];
  const steps = d ? deed(st, p.id, d[0], d[1]) : null;
  if (band === "full" || band === "yesbut") jealousy(st, events, p.id);
  return { ok: true, events, intent: "flirt", band, steps, roll: { ...rollOf("flirt", dice, total), band } };
}
/** The model heard a flirt in the player's line without a roll: a light deed, and a lover in the party sees it. */
export function flirtTone(st, personId) {
  if (minorOf(personById(st, personId))) return { steps: 0, events: [] };
  const steps = deed(st, personId, "flirted");
  const events = [];
  if (steps) jealousy(st, events, personId);
  return { steps, events };
}
/** Drawn to each other: the attraction, affection and trust of Roleplay's romance (`stageOf` 3). */
export const drawnTo = (bond) => num(bond && bond.attraction) >= 40 && num(bond && bond.affection) >= 40 && num(bond && bond.trust) >= 20;
/** May the hero ask this person to be together? The reason not, or null. */
export function togetherBlock(st, personId) {
  if (st.dead) return "dead";
  const p = personById(st, personId);
  if (!p) return "no_one";
  if (minorOf(p)) return "minor";
  if (loverOf(p)) return "already";
  if (!drawnTo(p.bond)) return "not_ready";
  const last = st.askedOut && st.askedOut[p.id];
  if (last != null && st.clock.t - last < RULES.heart.askRetryDays * 1440) return "wait";
  return null;
}
/** The modifier of asking to be together: the standing tier, a point per `pullStep` of attraction past 40, Presence,
 *  less `ask`. A yesbut or better is a yes. */
export function togetherMod(st, personId) {
  const p = personById(st, personId);
  if (!p) return 0;
  const H = RULES.heart;
  return standingOf(p.bond).tier + Math.floor(Math.max(0, num(p.bond.attraction) - 40) / H.pullStep) + presenceMod(st.party.sheet) - H.ask;
}
/** The hero asks to be together. A yes makes them lovers (a pivotal deed); a no is no offence, and the hero may ask
 *  again after `askRetryDays`. The hero's other lovers mind it. */
export function askTogether(st, personId) {
  const block = togetherBlock(st, personId);
  if (block) return fail(block);
  const p = personById(st, personId);
  const events = [];
  const dice = [];
  const total = roll2d6(st, "together", dice) + togetherMod(st, p.id);
  st.askedOut = { ...(st.askedOut || {}), [p.id]: st.clock.t };
  const band = bandOf(total);
  const yes = band === "full" || band === "yesbut";
  let steps = null;
  if (yes) {
    for (const l of heroLovers(st)) if (deed(st, l.id, "jealous", "significant")) emit(st, events, { k: "jealous", a: l.id, b: p.id });
    p.lover = { since: st.clock.t };
    steps = deed(st, p.id, "became_lovers", "pivotal");
    emit(st, events, { k: "lovers", a: p.id });
  } else emit(st, events, { k: "notyet", a: p.id });
  return { ok: true, events, yes, steps, roll: { ...rollOf("together", dice, total), band } };
}
/** The hero ends it. It hurts them. */
export function endTogether(st, personId) {
  const p = personById(st, personId);
  if (!p) return fail("no_one");
  if (!loverOf(p)) return fail("not_lovers");
  delete p.lover;
  const steps = deed(st, p.id, "left_her", "significant");
  const events = [];
  emit(st, events, { k: "parted", a: p.id });
  return { ok: true, events, steps };
}
/** A lover from a snapshot: only the day it began, never in the future. */
// ---------- gifts ----------
// What kind of thing an item is to a person who receives it, and what each card trait likes and dislikes.
const GIFT_KIND = {
  fine: ["jewellery", "gems", "talisman", "cloth", "fur"],
  sweet: ["honey", "drink", "provisions"],
  useful: ["herbs", "salve", "bandage", "draught", "wool", "tableware", "sack", "ore", "hide"],
  curio: ["feathers", "fang"],
  dress: ["clothes", "cloak", "boots", "gloves"],
};
export const giftKind = (base) => Object.keys(GIFT_KIND).find((k) => GIFT_KIND[k].includes(base)) || (ITEMS[base] ? "arms" : null);
export const TASTE = {
  greedy: [["fine"], []], honest: [["useful"], []], proud: [["fine", "dress"], ["useful"]], fearful: [["useful"], ["arms"]],
  cunning: [["fine", "curio"], []], kind: [["sweet", "useful"], []], stubborn: [["arms"], ["dress"]], bitter: [["sweet"], ["fine"]],
  jovial: [["sweet", "dress"], []], devout: [["useful"], ["fine"]], curious: [["curio", "fine"], []], cold: [["arms"], ["sweet"]],
};
/** How a gift of `base` (quality `q`) sits with this person: "liked", "plain" or "disliked", from their card traits. */
export function giftTaste(p, base, q = 1) {
  const kind = giftKind(base);
  if (!p || !kind) return "plain";
  const H = RULES.heart;
  const traits = p.traits || [];
  const value = valueOf(base, q);
  let score = 0;
  for (const t of traits) {
    const [likes, dislikes] = TASTE[t] || [[], []];
    if (likes.includes(kind)) score++;
    if (dislikes.includes(kind)) score--;
  }
  if (value < H.giftCheap && (traits.includes("greedy") || traits.includes("proud"))) score--;
  if (value >= H.giftRich && traits.includes("greedy")) score++;
  return score > 0 ? "liked" : score < 0 ? "disliked" : "plain";
}
/** May the hero give this person a gift now? Near them, as for a flirt, but any day. The reason not, or null. */
export function giftBlock(st, personId) {
  if (st.dead) return "dead";
  const p = personById(st, personId);
  if (!p) return "no_one";
  const met = st.pause && st.pause.person === p.id;
  if (st.pause && !met) return "busy";
  if (!met && !mateOf(st, p.id)) {
    const pl = p.place ? placeById(st, p.place) : null;
    if (!pl || Math.max(Math.abs(st.party.at[0] - pl.x), Math.abs(st.party.at[1] - pl.y)) > 1) return "not_here";
  }
  return null;
}
/** Gives an item from the party's bag. The taste picks the deed; a second gift within `giftDays` is a plain one. A
 *  child may be given a gift too: no deed of it touches attraction. */
export function giveGift(st, personId, itemId) {
  const block = giftBlock(st, personId);
  if (block) return fail(block);
  const p = personById(st, personId);
  let given = null;
  const out = kitMove(st, (kit) => {
    const f = findItem(kit, itemId);
    if (!f || f.where !== "bag") return { error: "no_item" };
    if (jobHeld(st, f.item)) return { error: "quest_item" };
    given = f.item;
    takeOut(kit, f);
    return {};
  });
  if (!out.ok) return out;
  const last = st.gifted && st.gifted[p.id];
  const soon = last != null && st.clock.t - last < RULES.heart.giftDays * 1440;
  const taste = soon ? "plain" : giftTaste(p, given.base, given.q);
  st.gifted = { ...(st.gifted || {}), [p.id]: st.clock.t };
  p.met = true;
  const steps = deed(st, p.id, taste === "liked" ? "gift_liked" : taste === "disliked" ? "gift_disliked" : "gift", taste === "liked" ? "significant" : "routine");
  const events = [];
  emit(st, events, { k: "gave", a: p.id, b: given.base, c: taste });
  return { ok: true, events, taste, base: given.base, steps };
}
// ---------- pet names ----------
// A lover or a close friend (standing tier `petTier` or more) may have a pet name for the hero, which the voice picks
// once, and the player may give them one. Kept on the person as `pet: { me, they }`, short plain words only.
const PET_WORD = /^[A-Za-zÀ-ɏЀ-ӿ'’ -]{1,24}$/; // the game's scripts (the sandbox has no Unicode property escapes)
export const cleanPetWord = (raw) => (typeof raw === "string" && PET_WORD.test(raw.trim()) ? raw.trim() : "");
/** Close enough for pet names: a lover, or standing tier 3 or more; never a child. */
export const petOk = (p) => !!p && !minorOf(p) && (loverOf(p) || standingOf(p.bond || {}).tier >= 3);
/** The player names what the hero calls them ("" clears it). */
export function setPetName(st, personId, word) {
  const p = personById(st, personId);
  if (!p) return fail("no_one");
  if (!petOk(p)) return fail("not_close");
  const w = cleanPetWord(word);
  p.pet = { me: (p.pet && p.pet.me) || "", they: w };
  return { ok: true, events: [] };
}
/** The voice picked what they call the hero: kept once, never replaced by a later answer. */
export function keepPetName(st, personId, word) {
  const p = personById(st, personId);
  if (!petOk(p) || (p.pet && p.pet.me)) return false;
  const w = cleanPetWord(word);
  if (!w) return false;
  p.pet = { me: w, they: (p.pet && p.pet.they) || "" };
  return true;
}
function cleanPet(raw, prev) {
  if (raw === undefined) return prev && (prev.me || prev.they) ? { me: prev.me || "", they: prev.they || "" } : undefined;
  if (!raw || typeof raw !== "object") return undefined;
  const me = cleanPetWord(raw.me), they = cleanPetWord(raw.they);
  return me || they ? { me, they } : undefined;
}
function cleanLover(raw, t, prev) {
  if (raw === undefined) return prev && Number.isFinite(prev.since) ? { since: prev.since } : undefined;
  if (!raw || typeof raw !== "object" || !Number.isFinite(Number(raw.since))) return undefined;
  return { since: clamp(raw.since, 0, t) };
}
// ---------- patience ----------
// How many lines a settled person talks with the hero in a world day, and a companion in half a day. Travellers and band
// leaders are not held to it. `st.patience[id]` is { day, used, back }; a new day starts it afresh.
const PATIENT_ROLES = ["guildmaster", "lord", "head", "townsfolk"];
const patient = (st, id) => {
  const p = personById(st, id);
  return p && (PATIENT_ROLES.includes(p.role) || mateOf(st, p.id)) ? p : null;
};
// A settled person's row is good for the world day it was made in; a companion's for `mate.recover` minutes from `at`.
const rowLive = (st, id, row) => !!row && (mateOf(st, id) ? Number.isFinite(row.at) && row.at <= st.clock.t && st.clock.t - row.at < RULES.patience.mate.recover : row.day === clockOf(st.clock.t).day);
const patienceRow = (st, id) => {
  const row = st.patience && st.patience[id];
  return rowLive(st, id, row) ? row : { day: clockOf(st.clock.t).day, at: st.clock.t, used: 0, back: 0 };
};
export function patienceMax(st, id) {
  const p = patient(st, id);
  if (!p) return null;
  const P = RULES.patience;
  if (mateOf(st, id)) return P.mate.lines;
  const spectrum = p.soul && p.soul.spectra && p.soul.spectra.introvert_extrovert;
  const lean = Number.isFinite(spectrum) ? spectrum - 50 : 0;
  const trait = lean >= P.lean ? P.trait : lean <= -P.lean ? -P.trait : 0;
  return Math.max(P.min, P.base + P.tier * standingOf(p.bond).tier + trait);
}
/** Lines left today, or null when this person is not held to a limit. */
export function patienceLeft(st, id) {
  const max = patienceMax(st, id);
  if (max == null) return null;
  const row = patienceRow(st, id);
  return Math.max(0, max - row.used + row.back);
}
/** One line said: the lines left after it. */
export function spendPatience(st, id) {
  if (patienceMax(st, id) == null) return null;
  const row = patienceRow(st, id);
  st.patience = { ...(st.patience || {}), [id]: { ...row, used: row.used + 1 } };
  return patienceLeft(st, id);
}
/** The line landed well (the model's closed word): a line comes back, up to the day's share. */
export function refundPatience(st, id, land) {
  const max = patienceMax(st, id);
  if (max == null) return null;
  const P = RULES.patience;
  const row = patienceRow(st, id);
  if (land === "well" && row.back < Math.floor(max * P.refundShare)) st.patience = { ...(st.patience || {}), [id]: { ...row, back: row.back + P.refund } };
  return patienceLeft(st, id);
}
// The page's record, kept for today only and for people the world knows.
function cleanPatience(raw, st) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  const today = clockOf(st.clock.t).day;
  for (const id of Object.keys(raw).slice(0, 200)) {
    const r = raw[id];
    if (!ID.test(id) || !personById(st, id) || !r || !rowLive(st, id, { ...r, at: Number(r.at) })) continue;
    out[id] = { day: Number.isFinite(Number(r.day)) ? clamp(r.day, 0, today) : today, at: Number.isFinite(Number(r.at)) ? clamp(r.at, 0, st.clock.t) : 0, used: clamp(r.used, 0, 100), back: clamp(r.back, 0, 100) };
  }
  return out;
}
// The page's record of who was persuaded (or flirted with, or asked to be together) when, kept for the last `days`
// world days only and for people the world knows.
function cleanPersuaded(raw, st, days = 1) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  const today = clockOf(st.clock.t).day;
  for (const id of Object.keys(raw).slice(0, 200)) {
    if (!ID.test(id) || !personById(st, id)) continue;
    const t = clamp(raw[id], 0, st.clock.t);
    if (today - clockOf(t).day <= days) out[id] = t;
  }
  return out;
}
// May the hero offer to help with their trouble now? The reason it cannot, or null.
export function helpBlock(st, id) {
  const p = folkById(st, id);
  if (!p || mateOf(st, id)) return "no_one";
  // their own errand on hand: its quest is the errand's, and a done one is handed in in a talk, so the help
  // with their trouble waits until it is closed
  if (st.job && st.job.giver === id) return st.job.stage === "back" ? "handin" : "errand";
  if (st.pause) return "busy";
  if (!inPlace(st, p.folk.home)) return "not_here";
  if (warmth(p.bond) < RULES.folk.trust) return "trust";
  // one help a day in all: a town of neighbours is not a well of experience
  if (st.helpAt != null && clockOf(st.helpAt).day === clockOf(st.clock.t).day) return "today";
  if (p.folk.tried != null && st.clock.t - p.folk.tried < RULES.folk.helpEvery) return "later";
  return null;
}
// The help is a text quest: the world pauses on its invitation, as on the road, until it is played or passed.
export function offerHelp(st, id) {
  if (st.dead) return fail("dead");
  const block = helpBlock(st, id);
  if (block) return fail(block);
  const p = folkById(st, id);
  const t = st.clock.t;
  st.pause = { kind: "quest", t, id: `q${t}${id}`, for: id, frame: p.folk.trouble, ...(p.folk.trouble === "gen" ? { premise: p.folk.premise } : {}), entry: questEntry(st, `q${t}${id}`, id) };
  return { ok: true, events: [] };
}
function folkJoinBlock(st, p) {
  if (!FOLK_KINDS[p.folk.kind]?.[0]) return "child";
  if (!inPlace(st, p.folk.home)) return "not_here";
  if (!p.folk.helps) return "helps";
  if (warmth(p.bond) < RULES.folk.joinWarmth) return "bond";
  if (p.fighter.refused >= p.folk.helps) return "later";
  if (st.party.mates.length >= mateSlots(st)) return "full";
  return null;
}
// A help quest is over: kept, given up, or tried and not managed.
function settleHelp(st, events, id, helped, walked) {
  const p = folkById(st, id);
  if (!p) return false;
  p.folk.tried = st.clock.t;
  st.helpAt = st.clock.t;
  if (helped) {
    p.folk.helps += 1;
    deed(st, id, "kept_promise", "pivotal");
    deed(st, id, "cared_for_kin", "pivotal");
    turnTrouble(st, p);
    emit(st, events, { k: "folkhelped", a: id });
  } else if (walked) {
    deed(st, id, "broke_promise", "routine");
    emit(st, events, { k: "folklet", a: id });
  }
  return helped;
}
// ---------- a job asked for in a talk ----------
// The giver (the guild master, a lord, a village head or a townsman) asks in a talk for help with a trouble the model made
// up (`title`, `trouble`, `truth`) and names a task from a closed list and one of the villages code offers. Code keeps the
// rest: the size (the task's), the pay, the days. On arrival the village asks for the party as a road quest would, an
// assembled one whose premise is the job's three texts; ending it settles the job. The model never sees a number.
// A job taken in the layered mode keeps the model's design (`design`, opaque here): its quest is built from
// the design by the quest plugin, and an assembled one stands in when the design is missing or unusable. Its quest done
// (won or done in part), the job is not paid yet: it goes back to the giver (`stage` "back") until `due`, and the giver
// pays at the hand-in with one of the rewards code offers (`handInOffer`, `handInJob`), the model picking in the talk.
// A job's item is a real catalogue item tagged with the job's id (`quest`): goods to deliver, given when the job is
// taken; the thing to fetch or find, given when the quest is done. It cannot be sold or thrown away while the job is
// open. A dark ending (the party kept the gain) or a missed day breaks the promise; the giver remembers it.
export const JOB_TASKS = { fetch: "adventure", deliver: "trifle", find: "adventure", guard: "adventure", settle: "trifle", investigate: "adventure" };
const JOB_ROLES = ["guildmaster", "lord", "head", "townsfolk"];
// Why this person cannot ask for a job now, or null.
export function jobBlock(st, personId) {
  if (st.dead) return "dead";
  if (st.job) return "open";
  if (st.pause) return "busy";
  const p = personById(st, personId);
  if (!p || !JOB_ROLES.includes(p.role) || mateOf(st, p.id)) return "no_one";
  const home = p.role === "townsfolk" ? p.folk && p.folk.home : p.place;
  if (!home || !inPlace(st, home)) return "not_here";
  if (warmth(p.bond) < RULES.job.trust) return "trust";
  // the gap after a job is the giver's alone: their neighbours may ask at once
  if (st.jobAt != null && st.jobFrom === personId && st.clock.t - st.jobAt < RULES.job.gap) return "later";
  return null;
}
// The villages a job may send the party to: found, not the giver's own place, near enough to walk to and far enough to be
// a trip; the nearest few, nearest first.
export function jobPlaces(st, personId) {
  const p = personById(st, personId);
  if (!p) return [];
  const home = p.role === "townsfolk" ? p.folk && p.folk.home : p.place;
  const [lo, hi] = RULES.job.near;
  return st.places
    .filter((x) => x.kind === "village" && x.found && x.id !== home && cheb(st.party.at, [x.x, x.y]) >= lo && cheb(st.party.at, [x.x, x.y]) <= hi)
    .sort((a, b) => cheb(st.party.at, [a.x, a.y]) - cheb(st.party.at, [b.x, b.y]))
    .slice(0, RULES.job.places);
}
/** What the page may let a giver offer now: the ids of the villages to choose from, or null when no job may be asked for.
 *  A talk below warm (vibe below `jobFrom`) or younger than `jobAfter` exchanges offers none; a fond or charmed one
 *  (`richFrom`) offers a rich one. `exchanges`: the exchanges of this talk already done. */
// Has this talk gone on long and warm enough for a quest to be asked or offered in it (no errand at the
// third line; the help with a townsman's trouble waits for the same)?
export function talkRipe(vibe = 0, exchanges = 0) {
  const V = RULES.talk.vibe;
  return vibeLevel(vibe) >= V.jobFrom && Number(exchanges) >= V.jobAfter;
}
export function jobOffer(st, personId, vibe = 0, exchanges = 0) {
  if (jobBlock(st, personId)) return null;
  const V = RULES.talk.vibe;
  if (!talkRipe(vibe, exchanges)) return null;
  const places = jobPlaces(st, personId);
  return places.length ? { places: places.map((x) => x.id), ...(vibeLevel(vibe) >= V.richFrom ? { rich: true } : {}) } : null;
}
// Take the job a giver offered in a talk. `raw` is the voice route's `job`: texts, a task and a village, all checked here.
// `rich`: the offer came from a charmed giver (the page's `jobOffer` said so when the job was asked for). `mode`
// "layered": its quest is to be designed by a model; the page adds the design with `setJobDesign`.
/** The errand code asks for when the player is looking for one and the model named none:
 *  a townsman's own trouble, sent to the first village offered. Null for people with no trouble of their own. */
export function troubleJob(st, personId, offer) {
  const p = folkById(st, personId);
  const premise = p && p.folk.premise;
  const place = offer && Array.isArray(offer.places) ? offer.places[0] : null;
  if (!premise || !premise.trouble || !premise.truth || !place || jobBlock(st, personId)) return null;
  const task = rng(st.seed, "trouble-job", personId, premise.title)() < 0.5 ? "investigate" : "find";
  return { title: premise.title, trouble: premise.trouble, truth: premise.truth, task, place };
}
/** May this person ever give an errand (by their trade in the world)? The page shows its toggle for these only. */
export const givesJobs = (p) => !!p && JOB_ROLES.includes(p.role);
/** @param {string | null} [mode] the page's quest mode (`questMode`) */
/** @param {*} st @param {string} personId @param {*} raw @param {boolean} [rich] @param {string | null} [mode] */
export function takeJob(st, personId, raw, rich = false, mode = null) {
  const block = jobBlock(st, personId);
  if (block) return fail(block);
  const o = raw && typeof raw === "object" ? raw : {};
  const place = jobPlaces(st, personId).find((x) => x.id === o.place);
  const task = Object.prototype.hasOwnProperty.call(JOB_TASKS, o.task) ? o.task : null;
  const title = text(o.title, 60), trouble = text(o.trouble, 240), truth = text(o.truth, 240);
  if (!place || !task || !title || !trouble || !truth) return fail("bad_job");
  const J = RULES.job;
  const size = JOB_TASKS[task];
  st.seq += 1;
  const id = `j${st.seq}`;
  const step = Math.max(0, RULES.ranks.indexOf(st.party.rank || "F")) + 1;
  const reward = Math.round(between(rng(st.seed, "job-reward", id), ...J.reward[size]) * step * (rich ? J.rich : 1));
  const days = J.days[size] + Math.ceil(cheb(st.party.at, [place.x, place.y]) / J.perDay);
  st.job = { id, giver: personId, place: place.id, task, size, title, trouble, truth, reward, t: st.clock.t, due: st.clock.t + days * 1440, ...(rich ? { rich: true } : {}), ...(mode === "layered" ? { mode } : {}) };
  const events = [];
  emit(st, events, { k: "jobtaken", a: personId, b: place.id });
  if (mode === "layered" && task === "deliver") {
    const goods = Object.keys(ITEMS).filter((k) => ITEMS[k].slot === "goods");
    st.job.item = grantJobItem(st, events, pick(rng(st.seed, "job-goods", id), goods), id);
  }
  return { ok: true, events, job: st.job };
}
/** A layered job's design, before its quest begins: kept as it came, the quest plugin checks it. */
export function setJobDesign(st, jobId, design) {
  const j = st.job;
  if (!j || j.id !== jobId || j.mode !== "layered") return fail("no_job");
  if (st.pause && st.pause.job === jobId && st.pause.run) return fail("busy");
  const d = designKept(design);
  if (!d) return fail("bad_design");
  j.design = d;
  if (JOB_BRINGS.includes(j.task) && jobBringable(d.bring)) j.bring = d.bring;
  if (st.pause && st.pause.job === jobId) st.pause.design = d;
  return { ok: true, events: [] };
}
// Give the job up: the giver counts it as a broken promise.
export function dropJob(st) {
  if (!st.job) return fail("no_job");
  if (st.pause && st.pause.job === st.job.id) return fail("busy");
  const events = [];
  deedTo(st, personById(st, st.job.giver), "broke_promise", st.job.stage === "back" ? "significant" : "routine");
  emit(st, events, { k: "jobdropped", a: st.job.giver });
  dropJobItem(st, events, st.job, true);
  closeJob(st);
  return { ok: true, events };
}
// The village asks for the party: the quest is assembled (frame `gen`) from the job's texts, of the size the task gave.
function jobPause(st, j) {
  const t = st.clock.t;
  const id = `q${t}j`;
  return { kind: "quest", t, id, frame: "gen", job: j.id, giver: j.giver, want: j.size, premise: { id: "talk", title: j.title, trouble: j.trouble, truth: j.truth }, ...(j.design ? { design: j.design } : {}), entry: questEntry(st, id, null, { giver: j.giver, place: j.place }) };
}
/** The party stands in the job's village and nothing else is happening: the quest begins (the arrival does this by itself;
 *  this is for a party that was busy or walked away from it). */
export function startJob(st) {
  const j = st.job;
  if (!j) return fail("no_job");
  if (st.dead) return fail("dead");
  if (st.pause) return fail("busy");
  if (j.stage === "back") return fail("done");
  if (!inPlace(st, j.place)) return fail("not_here");
  st.party.rest = null;
  st.pause = jobPause(st, j);
  const events = [];
  emit(st, events, { k: "questoffer" });
  return { ok: true, events };
}
// A job's quest is over. Walked away from: kept (the village asks again at the next arrival). Failed (a plain failure, a
// `fail` or a refusal): closed with nothing, a delivery's goods lost on the way. Dark (the party kept the gain): closed as
// a broken promise, and the job's item is the party's now. Played out: an assembled job is paid and closed; a layered one
// goes back to the giver (`stage` "back"), a delivery's goods handed over in the village, the thing to fetch or find in
// the bag, and the giver pays at the hand-in. The giver's own trust moved with the quest's other currencies.
export const JOB_LOST = ["fail", "refused"];
function settleJob(st, events, jobId, failed, walked, finish) {
  const j = st.job;
  if (!j || j.id !== jobId || walked) return 0;
  const giver = personById(st, j.giver);
  if (finish === "dark") {
    closeJob(st);
    dropJobItem(st, events, j, false);
    deedTo(st, giver, "broke_promise", "significant");
    emit(st, events, { k: "jobbetrayed", a: j.giver });
    return 0;
  }
  if (failed || JOB_LOST.includes(finish)) {
    closeJob(st);
    dropJobItem(st, events, j, true);
    emit(st, events, { k: "joblost", a: j.giver });
    return 0;
  }
  if (j.mode === "layered") {
    dropJobItem(st, events, j, true);
    delete j.item;
    if (JOB_BRINGS.includes(j.task)) j.item = grantJobItem(st, events, jobBringable(j.bring) ? j.bring : pick(rng(st.seed, "job-bring", j.id), JOB_BRING_BASES()), j.id);
    j.stage = "back";
    j.ending = finish === "part" ? "part" : "win";
    emit(st, events, { k: "jobback", a: j.giver });
    return 0;
  }
  closeJob(st, true);
  money(st, "in", "job", j.reward);
  deedTo(st, giver, "kept_promise", "significant");
  emit(st, events, { k: "jobdone", a: j.giver, n: j.reward });
  return j.reward;
}
// A job closes, whatever its end. A townsman's errand was their own trouble told in the talk: it is over with the job, so
// their help quest does not tell the same story again. They have a new trouble, asked about after `helpEvery`, as after
// a help quest; a handed-in errand counts as a help done.
function closeJob(st, helped = false) {
  const p = st.job && folkById(st, st.job.giver);
  st.jobFrom = st.job ? st.job.giver : null;
  st.job = null;
  st.jobAt = st.clock.t;
  if (!p) return;
  p.folk.tried = st.clock.t;
  if (helped) p.folk.helps += 1;
  turnTrouble(st, p);
}
// The tasks whose quest ends with a thing to bring back, and the catalogue it may be from (what is worn or kept to sell;
// no consumable). The design may name one (`bring`); code picks one otherwise.
const JOB_BRINGS = ["fetch", "find"];
const JOB_BRING_BASES = () => Object.keys(ITEMS).filter((k) => ITEMS[k].slot !== "belt" && k !== "clothes");
export const jobBringable = (base) => typeof base === "string" && JOB_BRING_BASES().includes(base);
/** The catalogue a job's design may pick its thing to bring from: the page passes it to the voice. */
export const jobBringList = () => JOB_BRING_BASES();
const JOB_ID = /^j\d{1,7}$/;
// a job's item, given in plain quality and known; it goes in the bag even when the bag is full (one over at most)
function grantJobItem(st, events, base, jobId) {
  st.seq += 1;
  const item = { id: `it${st.seq}`, base, q: 1, known: true, quest: jobId };
  st.party.kit.bag.push(item);
  emit(st, events, about("itemgot", item));
  return item.id;
}
// The job's item leaves the kit (`away`: handed over, lost or given back) or stays as the party's own (its tag goes).
function dropJobItem(st, events, j, away) {
  if (!j || !j.item) return;
  const kit = st.party.kit;
  const f = findItem(kit, j.item);
  if (!f || f.item.quest !== j.id) return;
  if (away) takeOut(kit, f);
  else delete f.item.quest;
}
const jobHeld = (st, item) => !!(item && item.quest && st.job && st.job.id === item.quest);
// The hand-in of a layered job. The rewards the giver may pay with: the whole pay in coins, or a share of
// it in coins and one more thing, as a contract's pay kinds (an item, lodging in the giver's place, a rumour, an IOU).
// A job done in part pays `RULES.job.part` of its pay.
export const JOB_REWARDS = ["coins", "item", "stay", "rumour", "debt"];
function jobPay(st, j, home) {
  const reward = Math.round(j.reward * (j.ending === "part" ? RULES.job.part : 1));
  return { id: j.id, kind: "job", rank: st.party.rank, target: home, reward, pay: { coins: Math.ceil(reward * RULES.payCoinFraction) } };
}
const JOB_REWARD_OK = {
  coins: () => true,
  item: () => true,
  stay: (st, c) => SETTLED.includes(placeById(st, c.target)?.kind) && st.stays.length < RULES.staysMax,
  rumour: (st) => st.places.some((p) => !p.found && ["ruins", "dungeon"].includes(p.kind)),
  debt: (st, c) => st.debts.length < RULES.debtsMax && c.reward - c.pay.coins > 0,
};
const giverHome = (p) => (p ? (p.role === "townsfolk" ? p.folk && p.folk.home : p.place) : null);
/** What this person may pay for the job the party brings back, for the voice to pick from: the ending, the job's item
 *  and the rewards with their coins; null when nothing is to be handed in to them here and now. */
export function handInOffer(st, personId) {
  const j = st.job;
  if (!j || j.stage !== "back" || j.giver !== personId || st.pause || st.dead) return null;
  const home = giverHome(personById(st, personId));
  if (!home || !inPlace(st, home)) return null;
  const c = jobPay(st, j, home);
  const f = j.item ? findItem(st.party.kit, j.item) : null;
  return {
    ending: j.ending, title: j.title,
    ...(f ? { item: f.item.base } : {}),
    rewards: JOB_REWARDS.filter((k) => JOB_REWARD_OK[k](st, c)).map((k) => ({ id: k, coins: k === "coins" ? c.reward : c.pay.coins })),
  };
}
/** Hand the job in: its item goes to the giver, the giver pays with `rewardId` (the coins when it is not on offer) and
 *  counts the promise kept. */
export function handInJob(st, personId, rewardId) {
  const offer = handInOffer(st, personId);
  if (!offer) return fail(st.job && st.job.stage === "back" ? "not_here" : "no_job");
  const j = st.job;
  const events = [];
  const pick = offer.rewards.find((r) => r.id === rewardId) || offer.rewards[0];
  const c = jobPay(st, j, giverHome(personById(st, personId)));
  dropJobItem(st, events, j, true);
  closeJob(st, true);
  let coins = c.reward, kind = "coins";
  if (pick.id !== "coins") {
    const spec = PAY_KINDS.find((k) => k.kind === pick.id);
    if (spec && spec.grant(st, events, c)) {
      coins = c.pay.coins;
      kind = pick.id;
    }
  }
  money(st, "in", "job", coins);
  deedTo(st, personById(st, personId), "kept_promise", "significant");
  emit(st, events, { k: "jobdone", a: personId, n: coins, ...(kind !== "coins" ? { b: kind } : {}) });
  return { ok: true, events, reward: kind, coins };
}
// The page's job, clamped against bugs only: a giver and a village that exist, a known task, short texts, the pay and the
// days within what the rules can give.
function cleanJob(raw, st) {
  if (!raw || typeof raw !== "object") return null;
  const task = Object.prototype.hasOwnProperty.call(JOB_TASKS, raw.task) ? raw.task : null;
  const place = typeof raw.place === "string" && st.places.some((x) => x.id === raw.place && x.kind === "village") ? raw.place : null;
  const giver = typeof raw.giver === "string" && personById(st, raw.giver) ? raw.giver : null;
  const title = text(raw.title, 60), trouble = text(raw.trouble, 240), truth = text(raw.truth, 240);
  if (!task || !place || !giver || !title || !trouble || !truth || !/^j\d{1,7}$/.test(String(raw.id))) return null;
  const J = RULES.job;
  const top = Math.ceil(Math.max(...Object.values(J.reward).map((r) => r[1])) * RULES.ranks.length * J.rich);
  const t = clamp(raw.t, 0, st.clock.t);
  return { id: raw.id, giver, place, task, size: JOB_TASKS[task], title, trouble, truth, reward: Math.round(clamp(raw.reward, 0, top)), t, due: clamp(raw.due, t, t + 60 * 1440), ...(raw.rich === true ? { rich: true } : {}), ...(raw.mode === "layered" ? { mode: "layered" } : {}), ...(designKept(raw.design) ? { design: designKept(raw.design) } : {}), ...(jobBringable(raw.bring) ? { bring: raw.bring } : {}), ...(typeof raw.item === "string" && ID.test(raw.item) ? { item: raw.item } : {}), ...(raw.mode === "layered" && raw.stage === "back" ? { stage: "back", ending: raw.ending === "part" ? "part" : "win" } : {}) };
}
// A layered job's design from a model, opaque here: the quest plugin checks every word of it when the quest
// is built. Kept only as a plain object of at most 24,576 characters.
function designKept(d) {
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const s = JSON.stringify(d);
  return s.length <= 24576 ? JSON.parse(s) : null;
}
// The troubles a townsman had, as ids and titles.
function cleanHad(raw) {
  return (Array.isArray(raw) ? raw : []).filter((h) => h && typeof h.id === "string" && /^[a-z]{2,12}$/.test(h.id)).slice(-HAD_MAX).map((h) => ({ id: h.id, title: text(h.title, 60) }));
}
// A page's townsfolk, clamped against bugs only; null when it sent none.
function cleanFolk(raw, st, prev) {
  if (!Array.isArray(raw)) return null;
  const t = st.clock.t;
  const seen = new Set();
  const places = new Set(st.places.filter((x) => SETTLED.includes(x.kind)).map((x) => x.id));
  return raw.slice(0, RULES.folk.max + 4)
    .filter((p) => p && /^t\d{1,7}$/.test(p.id) && p.folk && FOLK_KINDS[p.folk.kind] && places.has(p.folk.home) && FOLK_KEY.test(String(p.folk.key)) && !seen.has(p.id) && seen.add(p.id))
    .map((p) => {
      const old = (prev || []).find((x) => x.id === p.id);
      const f = p.folk;
      const fighter = p.fighter || {};
      const out = {
        id: p.id, name: old ? old.name : text(p.name, 60), role: "townsfolk", place: p.place === f.home ? f.home : null, faction: "folk",
        traits: (Array.isArray(p.traits) ? p.traits : []).filter((x) => TRAITS.includes(x)).slice(0, 2), ties: [],
        level: p.level === "card" ? "card" : "stub", met: true,
        folk: { home: f.home, key: f.key, kind: f.kind, helps: clamp(f.helps, 0, 1000), tried: f.tried == null ? null : clamp(f.tried, 0, t), trouble: "gen", premise: (f.premise && (f.premise.id === OWN_TROUBLE ? ownTrouble(f.premise) : troublePremise(String(f.premise.id), st.lang))) || (old && old.folk && old.folk.premise) || pickTrouble(st, f.home, p.id, clamp(f.helps, 0, 1000), f.kind, cleanHad(f.had)) },
        fighter: { type: FOLK_KINDS[f.kind][0] || "skirm", rank: "F", until: 0, jobs: clamp(fighter.jobs, 0, 10000), offer: null, refused: clamp(fighter.refused, -1, 10000), wants: false },
      };
      Object.assign(out.fighter, cleanGrowth(fighter, old && old.fighter));
      if (out.fighter.xp != null) out.fighter.rank = progressOf(out.fighter.xp).rank;
      const fig = (old && old.folk && old.folk.fig) || figOf(f.fig);
      if (fig) out.folk.fig = fig;
      const had = cleanHad(f.had);
      if (had.length) out.folk.had = had;
      if (typeof f.asked === "string" && f.asked === (out.folk.premise && out.folk.premise.id)) out.folk.asked = f.asked;
      const sex = (old && old.sex) || (p.sex === "f" || p.sex === "m" ? p.sex : null);
      if (sex) out.sex = sex;
      if ((old && old.folk && old.folk.old) || f.old) out.folk.old = 1;
      // met on the road: which round, and where and when the talk began
      const w = f.road;
      if (w && ROAD_ID.test(String(w.id)) && Array.isArray(w.at) && w.at.length === 2) out.folk.road = { id: String(w.id), at: [clamp(w.at[0], 0, 4096), clamp(w.at[1], 0, 4096)], t: clamp(w.t, 0, t), ...(typeof w.co === "string" && ID.test(w.co) ? { co: w.co } : {}) };
      const look = cleanLook(p.look, old && old.look);
      if (look) out.look = look;
      out.soul = old ? old.soul : rollSoul(st.seed, out);
      out.bond = cleanBond(p.bond, { soul: out.soul, bond: old?.bond });
      out.deeds = cleanDeeds(p.deeds, t);
      const seen = cleanSeen(p.seen, t, old && old.seen);
      if (seen) out.seen = seen;
      const lover = cleanLover(p.lover, t, old && old.lover);
      if (lover) out.lover = lover;
      const pet = cleanPet(p.pet, old && old.pet);
      if (pet) out.pet = pet;
      return out;
    });
}
// A job done together counts for everyone walking with the hero, and brings them closer.
function jobWithMates(st, events) {
  for (const m of st.party.mates || []) {
    const p = fighterById(st, m.id);
    if (!p) continue;
    p.fighter.jobs += 1;
    deed(st, p.id, "shared_victory", "pivotal");
    deed(st, p.id, "kept_promise", "pivotal");
    if (m.terms !== "member" && m.terms !== "first" && !p.fighter.wants && p.fighter.jobs >= RULES.mates.askJobs && standingOf(p.bond).tier >= 1) {
      p.fighter.wants = true;
      emit(st, events, { k: "matewants", a: p.id });
    }
  }
}
// Pay is split before anyone leaves: the hero counts 1, each partner on a share `w`.
function shareOut(st, events, coins) {
  const partners = (st.party.mates || []).filter((m) => m.w > 0 && (m.terms === "trial" || m.terms === "member"));
  const total = 1 + partners.reduce((n, m) => n + m.w, 0);
  for (const m of partners) {
    const part = Math.min(st.party.purse, Math.floor((coins * m.w) / total));
    money(st, "out", "wages", part);
    emit(st, events, { k: "mateshare", a: m.id, n: part });
  }
}
// A trial partner goes on the return to town after a job done together: paid first; a client who
// refuses leaves them with nothing, and does not keep them waiting.
function endTrials(st, events) {
  for (const m of [...(st.party.mates || [])]) {
    if (m.terms === "trial" && (fighterById(st, m.id)?.fighter.jobs || 0) > m.from) leaveMate(st, events, m, "done");
  }
}
const inSettlement = (st) => SETTLED.includes(placeAtCell(st, st.party.at[0], st.party.at[1])?.kind);
// Once a world day: wounds close, wages fall due, a trial partner tires of the wilds.
function matesDay(st, events) {
  const t = st.clock.t;
  for (const m of [...(st.party.mates || [])]) {
    m.hp = clampHp(m.hp + RULES.mates.healDay);
    if (m.terms === "trial") {
      if (inSettlement(st)) Object.assign(m, { away: null, warned: false });
      else if (m.away == null) m.away = t;
      else if (t - m.away >= RULES.mates.awayLeave * 1440) { leaveMate(st, events, m, "away"); continue; }
      else if (!m.warned && t - m.away >= RULES.mates.awayWarn * 1440) { m.warned = true; emit(st, events, { k: "matewarn", a: m.id }); }
    }
    if (m.terms === "hired" && m.due != null && t >= m.due) {
      if (st.party.purse >= m.wage) {
        money(st, "out", "wages", m.wage);
        emit(st, events, { k: "matepaid", a: m.id, n: m.wage });
        m.due += RULES.livingWeekDays * 1440;
        m.owed = null;
        deed(st, m.id, "kept_promise");
      } else if (m.owed == null) {
        m.owed = t;
        emit(st, events, { k: "mateowed", a: m.id, n: m.wage });
      } else if (t - m.owed >= RULES.mates.wageGrace * 1440) {
        deed(st, m.id, "broke_promise", "significant");
        leaveMate(st, events, m, "unpaid");
      }
    }
  }
  refreshFighters(st);
}
// A page's fighters and mates, clamped against bugs only; null when it sent none.
function cleanFighters(raw, st, prev, room = 0) {
  if (!Array.isArray(raw)) return null;
  const t = st.clock.t;
  const seen = new Set();
  return raw.slice(0, 20).filter((p) => p && /^f\d{1,7}$/.test(p.id) && !seen.has(p.id) && seen.add(p.id)).map((p) => {
    const old = (prev || []).find((x) => x.id === p.id);
    const f = p.fighter || {};
    const out = {
      id: p.id, name: old ? old.name : text(p.name, 60), role: "fighter", place: p.place === st.guild.place ? st.guild.place : null, faction: "folk",
      traits: (Array.isArray(p.traits) ? p.traits : []).filter((x) => TRAITS.includes(x)).slice(0, 2), ties: [],
      level: p.level === "card" ? "card" : "stub", met: !!p.met,
      sex: (old && old.sex) || (p.sex === "f" || p.sex === "m" ? p.sex : sexOfName(p.name) || pick(rng(st.seed, "sex", p.id), ["f", "m"])),
      fighter: {
        type: FIGHTER_TYPES.includes(f.type) ? f.type : "line", rank: RULES.ranks.includes(f.rank) ? f.rank : "F",
        until: clamp(f.until, 0, 1e8), jobs: clamp(f.jobs, 0, 10000),
        offer: f.offer ? { w: f.offer.w === 1 ? 1 : RULES.mates.ask, t: clamp(f.offer.t, 0, t) } : null,
        refused: clamp(f.refused, -1, 10000), wants: !!f.wants,
      },
    };
    const feats = cleanFeats(f.feats, old && old.fighter && old.fighter.feats, room);
    if (feats) out.fighter.feats = feats;
    Object.assign(out.fighter, cleanGrowth(f, old && old.fighter));
    // A guild fighter keeps the face bound at the first talk, as townsfolk do.
    const look = cleanLook(p.look, old && old.look);
    if (look) out.look = look;
    out.soul = old ? old.soul : rollSoul(st.seed, out);
    out.bond = cleanBond(p.bond, { soul: out.soul, bond: old?.bond });
    out.deeds = cleanDeeds(p.deeds, t);
    const seen = cleanSeen(p.seen, t, old && old.seen);
    if (seen) out.seen = seen;
    const lover = cleanLover(p.lover, t, old && old.lover);
    if (lover) out.lover = lover;
    const pet = cleanPet(p.pet, old && old.pet);
    if (pet) out.pet = pet;
    return out;
  });
}
// What the player wrote about the hero on the Profile tab: free words, Roleplay's text limits. An object replaces the
// stored one (so a field can be emptied); a snapshot without one keeps it.
const HERO_PROFILE = { look: 1500, manner: 1500, wants: 1500, backstory: 3000 };
function cleanHeroProfile(raw) {
  if (!raw || typeof raw !== "object") return null;
  return Object.fromEntries(Object.entries(HERO_PROFILE).map(([k, max]) => [k, text(raw[k], max)]).filter(([, v]) => v));
}
function cleanPartyMates(raw, st) {
  if (!Array.isArray(raw)) return null;
  const seen = new Set();
  const t = st.clock.t;
  return raw
    .filter((m) => m && /^c\d{1,7}$/.test(m.who) && MATE_TERMS.includes(m.terms) && fighterById(st, m.id) && !seen.has(m.who) && !seen.has(m.id) && seen.add(m.who) && seen.add(m.id))
    .slice(0, 4)
    .map((m) => ({
      who: m.who, id: m.id, terms: m.terms,
      w: m.terms === "trial" || m.terms === "member" ? Math.max(0, Math.min(RULES.mates.ask, num(m.w))) : 0,
      wage: m.terms === "hired" ? clamp(m.wage, 0, 1000) : 0,
      due: m.due == null ? null : clamp(m.due, 0, 1e8 + RULES.livingWeekDays * 1440),
      owed: m.owed == null ? null : clamp(m.owed, 0, t),
      hp: clampHp(m.hp), since: clamp(m.since, 0, t), from: clamp(m.from, 0, 10000),
      away: m.away == null ? null : clamp(m.away, 0, t), warned: !!m.warned, asked: !!m.asked,
    }));
}
// ---------- a companion's growth and kit ----------
// Kept on the person (`p.fighter`), so it outlives a parting and a new hire: XP on the hero's own ladder, a sheet like
// the hero's (attributes, skill marks and ranks, perk picks) and the worn gear. The bag stays the party's one.
export const TYPE_SKILL = { line: "blades", spear: "polearms", arch: "bows", mage: "arcana", skirm: "knives" };
/** The total XP that stands at level 1 of a guild rank: where a companion of that rank starts. */
export function xpFloorOf(rank) {
  let n = 0;
  for (let r = 0; r < rankNo(rank); r++) for (let l = 1; l <= RULES.levelsPerRank; l++) n += xpToNext(RULES.ranks[r], l);
  return n;
}
export const mateXpOf = (p) => (Number.isFinite(p?.fighter?.xp) ? p.fighter.xp : xpFloorOf(p?.fighter?.rank));
const startSheet = (p) => newSheet(FIGHTER_CALLINGS[p.fighter.type], { attrs: false });
const hpMaxAt = (rank, level) => RULES.hpMax + Math.floor((rankNo(rank) * RULES.levelsPerRank + level - 1) / RULES.hpLevels);
const mateRecord = (st, who) => {
  const m = (st.party.mates || []).find((x) => x.who === who);
  const p = m ? fighterById(st, m.id) : null;
  return p?.fighter ? p : null;
};
// A companion from before this had none of the three: they get the start values the moment something changes them.
function ensureGrowth(p) {
  const f = p.fighter;
  f.xp = mateXpOf(p);
  f.sheet = f.sheet || startSheet(p);
  f.kit = f.kit || emptyKit();
  return f;
}
function markMate(st, events, p, k, type, key) {
  const f = ensureGrowth(p);
  if (!markSheet(f.sheet, k, type, key)) return;
  for (const [skill, n] of raiseSkills(f.sheet, progressOf(f.xp).rank)) emit(st, events, { k: "mateskill", a: p.id, b: skill, n });
}
// What each companion fought with practises: the weapon worn, else the one of their trade; a shield when they carry one;
// a mage's other school too.
function matesFought(st, events, encounter) {
  const key = clamp(encounter, 0, 1e8);
  for (const m of st.party.mates || []) {
    const p = fighterById(st, m.id);
    if (!p?.fighter) continue;
    const kit = ensureGrowth(p).kit;
    const fought = gearOf(kit).skill || TYPE_SKILL[p.fighter.type];
    markMate(st, events, p, fought, "encounter", key);
    // a mage companion's other school grows too (`otherSchool`)
    const school = otherSchool(p.fighter.sheet, fought);
    if (school) markMate(st, events, p, school, "encounter", key);
    if (kit.worn.offhand?.base === "shield" || (!kit.worn.weapon && p.fighter.type === "line")) markMate(st, events, p, "shields", "encounter", key);
  }
}
// The XP the hero gains, everyone walking with them gains too.
function matesXp(st, events, gain) {
  if (!(gain > 0)) return;
  for (const m of st.party.mates || []) {
    const p = fighterById(st, m.id);
    if (!p?.fighter) continue;
    const f = ensureGrowth(p);
    const before = progressOf(f.xp);
    f.xp = clamp(f.xp + gain, 0, 1e9);
    const after = progressOf(f.xp);
    if (after.rank === before.rank && after.level === before.level) continue;
    const points = pointsAt(after.rank, after.level) - pointsAt(before.rank, before.level);
    if (points > 0) f.sheet.free = clamp(f.sheet.free + points, 0, 100);
    if (rankNo(after.rank) > rankNo(f.rank)) f.rank = after.rank;
    emit(st, events, { k: "mateup", a: p.id, n: after.level });
    for (const [skill, n] of raiseSkills(f.sheet, after.rank)) emit(st, events, { k: "mateskill", a: p.id, b: skill, n });
  }
}
// One move between the party's bag and a companion's body. A refused move changes nothing.
function mateMove(st, who, change) {
  if (st.dead) return { ok: false, error: "dead" };
  const p = mateRecord(st, who);
  if (!p) return { ok: false, error: "no_one" };
  const f = ensureGrowth(p);
  const kit = JSON.parse(JSON.stringify(st.party.kit));
  const own = JSON.parse(JSON.stringify(f.kit));
  const out = change(kit, own);
  if (out.error) return { ok: false, error: out.error };
  if (kit.bag.length > RULES.items.bagMax) return { ok: false, error: "bag_full" };
  if (kitLoad(kit) > loadCap(st.party.sheet) && kitLoad(kit) > kitLoad(st.party.kit)) return { ok: false, error: "too_heavy" };
  if (kitLoad(own) > loadCap(f.sheet) && kitLoad(own) > kitLoad(f.kit)) return { ok: false, error: "too_heavy" };
  st.party.kit = kit;
  f.kit = own;
  const events = [];
  emit(st, events, out.ev);
  return { ok: true, events };
}
export function equipMate(st, who, id, slot) {
  return mateMove(st, who, (kit, own) => {
    const i = kit.bag.findIndex((x) => x.id === id);
    if (i < 0) return { error: "no_item" };
    const item = kit.bag[i];
    const it = ITEMS[item.base];
    if (it.slot === "belt") {
      const free = own.belt.indexOf(null);
      if (free < 0) return { error: "belt_full" };
      kit.bag.splice(i, 1);
      own.belt[free] = item;
      item.known = true;
      return { ev: about("belted", item) };
    }
    const to = slot || it.slot;
    if (!WORN_SLOTS.includes(to) || !slotsOf(item.base).includes(slotKind(to))) return { error: "wrong_slot" };
    if (jobHeld(st, item)) return { error: "quest_item" };
    const off = setSlot("offhand", slotSet(to));
    if (to === off && twoHanded(own.worn[setSlot("weapon", slotSet(to))])) return { error: "two_handed" };
    kit.bag.splice(i, 1);
    if (own.worn[to]) kit.bag.push(own.worn[to]);
    if (it.hands === 2 && own.worn[off]) {
      kit.bag.push(own.worn[off]);
      own.worn[off] = null;
    }
    own.worn[to] = item;
    item.known = true;
    return { ev: about("equip", item) };
  });
}
export function unequipMate(st, who, slot) {
  return mateMove(st, who, (kit, own) => {
    if (!WORN_SLOTS.includes(slot)) return { error: "wrong_slot" };
    const item = own.worn[slot];
    if (!item) return { error: "no_item" };
    own.worn[slot] = null;
    kit.bag.push(item);
    return { ev: about("unequip", item) };
  });
}
// Makes weapon set `n` (2 or 3) the first, between fights: its weapon and off hand trade places with the
// first set's, so it is in hand when the next battle starts. `who`: a companion's id, or the hero.
export function swapSet(st, n, who = "hero") {
  const k = Math.round(num(n));
  if (!(k >= 2 && k <= WEAPON_SETS)) return { ok: false, error: "wrong_slot" };
  const swap = (kit) => {
    const w = setSlot("weapon", k), o = setSlot("offhand", k);
    const item = kit.worn[w] || kit.worn[o];
    if (!item) return { error: "no_item" };
    [kit.worn.weapon, kit.worn[w]] = [kit.worn[w] || null, kit.worn.weapon || null];
    [kit.worn.offhand, kit.worn[o]] = [kit.worn[o] || null, kit.worn.offhand || null];
    return { ev: about("equip", item) };
  };
  return who === "hero" ? kitMove(st, swap) : mateMove(st, who, (kit, own) => swap(own));
}
// A companion's belt: the hero's moves, between the party's bag and their own places.
function beltMate(st, who, id, at) {
  return mateMove(st, who, (kit, own) => {
    const from = own.belt.findIndex((x) => x && x.id === id);
    const i = kit.bag.findIndex((x) => x.id === id);
    const item = from >= 0 ? own.belt[from] : kit.bag[i];
    if (!item) return { error: "no_item" };
    if (ITEMS[item.base].slot !== "belt") return { error: "wrong_slot" };
    if (at === null) {
      if (from < 0) return { error: "no_item" };
      own.belt[from] = null;
      kit.bag.push(item);
      return { ev: about("unequip", item) };
    }
    if (!Number.isInteger(at) || at < 0 || at >= RULES.items.beltSize) return { error: "wrong_slot" };
    const old = own.belt[at];
    if (from >= 0) own.belt[from] = old;
    else {
      kit.bag.splice(i, 1);
      if (old) kit.bag.push(old);
    }
    own.belt[at] = item;
    item.known = true;
    return { ev: about("belted", item) };
  });
}
const mateUsed = (st, p, item, share) => {
  const { rank, level } = progressOf(mateXpOf(p));
  return { k: "mateused", a: p.id, b: item.base, c: String(item.q), n: Math.max(1, Math.round(share * hpMaxAt(rank, level))) };
};
// A consumable for a companion outside a fight: from their belt or the party's bag.
function useMate(st, who, id) {
  const m = (st.party.mates || []).find((x) => x.who === who);
  let healed = 0;
  const out = mateMove(st, who, (kit, own) => {
    const from = own.belt.findIndex((x) => x && x.id === id);
    const i = kit.bag.findIndex((x) => x.id === id);
    const item = from >= 0 ? own.belt[from] : kit.bag[i];
    if (!item) return { error: "no_item" };
    const share = itemStats(item).heal;
    if (!share) return { error: "not_usable" };
    if (st.pause && ["band", "beasts", "raid", "robbers"].includes(st.pause.kind)) return { error: "in_battle" };
    if (m.hp >= 1) return { error: "full_health" };
    healed = Math.min(1 - m.hp, share);
    if (from >= 0) own.belt[from] = null;
    else kit.bag.splice(i, 1);
    return { ev: mateUsed(st, fighterById(st, m.id), item, healed) };
  });
  if (out.ok) m.hp = clampHp(m.hp + healed);
  return out;
}
const wornBy = (p) => (p?.fighter?.kit ? [...SLOTS.map((s) => p.fighter.kit.worn[s]), ...p.fighter.kit.belt].filter(Boolean) : []);
const gearFits = (st, p) => {
  const worn = wornBy(p);
  return st.party.kit.bag.length + worn.length <= RULES.items.bagMax && kitLoad(st.party.kit) + worn.reduce((n, i) => n + weightOf(i), 0) <= loadCap(st.party.sheet);
};
// Who leaves hands the party's things back; what has no room stays with them, and comes back if they are hired again.
function returnGear(st, p) {
  let all = true;
  const kit = st.party.kit;
  const own = p.fighter?.kit;
  if (!own) return all;
  for (const [places, at] of [...SLOTS.map((s) => [own.worn, s]), ...own.belt.map((_, i) => [own.belt, i])]) {
    const item = places[at];
    if (!item) continue;
    if (kit.bag.length < RULES.items.bagMax && kitLoad(kit) + weightOf(item) <= loadCap(st.party.sheet)) {
      kit.bag.push(item);
      places[at] = null;
    } else all = false;
  }
  return all;
}
// A page's growth of one companion, clamped against bugs only. XP never goes back: an older page keeps the stored sheet.
function cleanGrowth(f, old) {
  const out = {};
  const had = old && Number.isFinite(old.xp) ? old.xp : null;
  const sent = Number.isFinite(f.xp) ? clamp(f.xp, 0, 1e9) : null;
  const stale = had != null && (sent == null || sent < had);
  const xp = stale ? had : sent;
  if (xp != null) out.xp = xp;
  const sheet = keepWounds(cleanSheet(stale ? old.sheet : f.sheet) || cleanSheet(old && old.sheet), stale ? old.sheet : f.sheet, old && old.sheet);
  if (sheet) out.sheet = sheet;
  const kit = cleanKit(stale ? old.kit : f.kit, sheet) || (old && old.kit);
  if (kit) out.kit = kit;
  return out;
}
// Who goes into a grid battle beside the hero, with the share of health each has left.
export function companionsOf(st) {
  return (st.party.mates || []).flatMap((m) => {
    const p = fighterById(st, m.id);
    if (!p) return [];
    const xp = mateXpOf(p);
    const { rank, level } = progressOf(xp);
    const sheet = p.fighter.sheet || startSheet(p);
    const gear = gearOf(p.fighter.kit || emptyKit());
    const sets = setsOf(p.fighter.kit || emptyKit());
    // `edge`: ranks of the weapon's skill past the first add to their blows, as the hero's do to theirs
    const edge = Math.max(0, skillRank(sheet, gear.skill || TYPE_SKILL[p.fighter.type]) - 1);
    return [{ who: m.who, id: m.id, name: p.name, sex: sexFor(st, p), type: p.fighter.type, hp: m.hp, sheet, titles: titlesOf(p.fighter.feats, "c"), gear, ...(sets.length ? { sets } : {}), edge, xp, rank, level, hpMax: hpMaxAt(rank, level), belt: beltDraughts(p.fighter.kit, m.who) }];
  });
}
// The party as the grid battle takes it; the Hero screen reads the figures' numbers from the same shape.
export function partyOf(st) {
  const p = st.party;
  const worn = gearOf(p.kit);
  const sets = setsOf(p.kit); // the other weapon sets, switched to in the battle
  // `known`: the creatures whose field book entry is full; the party hits them harder
  return { mod: battleMod(p.sheet, p.rank, p.level, worn.skill), hpShare: p.hpMax ? p.hp / p.hpMax : 1, hpMax: p.hpMax, heroName: p.name || null, sheet: p.sheet, gear: worn, ...(sets.length ? { sets } : {}), companions: companionsOf(st), known: bookFull(st), titles: heroTitles(st) };
}
// What the grid battle (plugins/battle) is set up from at this pause: the ground of the cell, the foe, the party.
// Null when the pause is not a fight.
export function battleSetup(st, grid) {
  const ps = st.pause;
  if (!ps || !["band", "beasts", "raid", "robbers"].includes(ps.kind)) return null;
  const p = st.party;
  const [x, y] = p.at;
  let river = false;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (inGrid(grid, x + dx, y + dy) && isRiver(grid, x + dx, y + dy)) river = true;
  const beasts = ps.kind === "beasts";
  return {
    seed: `${st.seed}|battle|${ps.t}`,
    ground: terrainAt(grid, x, y),
    river,
    raid: ps.kind === "raid",
    deploy: ps.kind !== "raid", // a night raid leaves no time to form up
    ...(nightAt(ps.t) ? { night: true } : {}),
    ...(ps.rescue ? { ambush: true } : {}), // stepping in against prowlers busy with their victims: they did not see you
    foe: beasts ? { kind: "beasts", strength: ps.strength, ...(ps.level > 1 ? { level: ps.level } : {}), family: ps.family || "wolves", creatures: creaturesOf(ps.family || "wolves"), ...(ps.count ? { count: ps.count } : {}), ...(namedMonster(st, ps) ? { named: namedMonster(st, ps) } : {}) } : ps.kind === "robbers" ? { kind: "band", strength: ps.strength, ...(ps.level > 1 ? { level: ps.level } : {}), ...(ps.count ? { count: ps.count } : { size: ps.size }) } : { kind: "band", strength: st.band.strength, ...(roamLevel(st, st.band) > 1 ? { level: roamLevel(st, st.band) } : {}), size: st.band.size, leaderName: personById(st, st.band.leader)?.name || null },
    party: { ...partyOf(st), belt: beltDraughts(p.kit), purse: p.purse },
  };
}
// What one figure can drink in a grid battle: their belt only, with the same share of health `useItem` gives. `who`
// marks a companion's; the hero's entries carry none.
function beltDraughts(kit, who) {
  return (kit?.belt || [])
    .filter((x) => x && ITEMS[x.base]?.effects.heal)
    .map((x) => ({ id: x.id, base: x.base, heal: itemStats(x).heal, ...(who ? { who } : {}) }));
}
// What was drunk in a grid battle leaves the belt, and counts as health the hero had: a lost or fled fight must not
// take back what the potion gave. A companion's health comes back from the fight itself (`outcome.allies`).
function drinkBelt(st, events, ids) {
  const p = st.party;
  for (const id of Array.isArray(ids) ? ids.slice(0, 4 * RULES.items.beltSize) : []) {
    const i = p.kit.belt.findIndex((x) => x && x.id === id && ITEMS[x.base]?.effects.heal);
    if (i < 0) {
      for (const m of p.mates || []) {
        const f = fighterById(st, m.id);
        const j = f?.fighter?.kit ? f.fighter.kit.belt.findIndex((x) => x && x.id === id && ITEMS[x.base]?.effects.heal) : -1;
        if (j < 0) continue;
        const item = f.fighter.kit.belt[j];
        f.fighter.kit.belt[j] = null;
        emit(st, events, mateUsed(st, f, item, itemStats(item).heal));
        break;
      }
      continue;
    }
    const item = p.kit.belt[i];
    const n = Math.min(p.hpMax - p.hp, Math.max(1, Math.round(p.hpMax * itemStats(item).heal)));
    p.hp += n;
    p.kit.belt[i] = null;
    emit(st, events, { k: "used", a: item.base, b: String(item.q), ...(item.look ? { c: item.look } : {}), n });
  }
}
// What else the grid battle's figures struck with (the battle's `outcome.used`: who -> weapon skills): another weapon set,
// the weapon in the off hand, an archer's close blow with the fists (to 436). Each trains as the weapon in hand
// does; `markSkill` counts a skill once a fight, so the held weapon's mark is not doubled.
function usedSkills(st, events, used, encounter) {
  if (!used || typeof used !== "object") return;
  const fair = (s) => WEAPON_SKILLS.includes(s) || MAGIC_SCHOOLS.includes(s);
  for (const [who, list] of Object.entries(used).slice(0, 6)) {
    const skills = (Array.isArray(list) ? list : []).filter(fair).slice(0, 6);
    if (who === "hero") for (const s of skills) markSkill(st, events, s, encounter);
    else {
      const m = (st.party.mates || []).find((x) => x.who === who);
      const p = m && fighterById(st, m.id);
      if (p?.fighter) for (const s of skills) markMate(st, events, p, s, "encounter", clamp(encounter, 0, 1e8));
    }
  }
}
// The end of a grid battle: `outcome` is the battle plugin's `outcomeOf`. Clears the pause like `resolve`.
export function resolveBattle(st, grid, outcome, opts) {
  const ps = st.pause;
  if (!ps || !["band", "beasts", "raid", "robbers"].includes(ps.kind)) return { ok: false, error: "no pause" };
  if (!outcome || !BANDS.includes(outcome.band)) return { ok: false, error: "bad choice" };
  const events = [];
  const p = st.party;
  st.rngN += 1; // the loot of this fight is its own roll
  const ctx = { kind: ps.kind === "beasts" ? "beasts" : ps.kind === "robbers" ? "robbers" : "band", family: ps.family, toEnd: !!(opts && opts.toEnd), lair: ps.lair, sortie: ps.sortie, prowler: ps.prowler, rescue: ps.rescue, victim: ps.victim, site: ps.site, hunt: ps.hunt, foes: ps.count, fled: !!outcome.fled, fallen: outcome.fallen };
  drinkBelt(st, events, outcome.drunk);
  // the coins Buy them off gave a foe to leave the field
  if (num(outcome.paid) > 0) money(st, "out", "bribe", Math.min(p.purse, num(outcome.paid)));
  for (const m of p.mates || []) if (outcome.allies && outcome.allies[m.who] != null) m.hp = clampHp(outcome.allies[m.who]);
  const f = settleFight(st, grid, events, outcome.band, null, ctx, num(outcome.hero));
  usedSkills(st, events, outcome.used, ps.t);
  if (outcome.band === "yesbut" || outcome.band === "full") markSkill(st, events, "tactics", ps.t);
  if (companionsOf(st).length) markSkill(st, events, "leadership", ps.t);
  if (ps.kind === "raid") {
    const won = f.band === "yesbut" || f.band === "full";
    if (won && !f.downed && !f.died) {
      money(st, "in", "thanks", RULES.raidLoot);
      f.thanks = RULES.raidLoot;
      emit(st, events, { k: "thanks", a: ps.place, n: RULES.raidLoot });
      deedTo(st, headOf(st, ps.place), "protected_her", "significant");
      awardXp(st, events, RULES.xpDefend, "defend");
    } else p.rest = null;
  }
  if (ps.kind === "beasts") f.book = noteMeeting(st, { family: ps.family, strength: ps.strength, count: ps.count, t: ps.t, ground: ps.terrain, won: !outcome.fled && (f.band === "yesbut" || f.band === "full"), seen: outcome.seen });
  st.pause = null;
  return { ok: true, result: { kind: "battle", fled: !!outcome.fled, fight: f }, events };
}
// ---------- dungeons ----------
// plugins/dungeon makes a plan from the seed and holds the rules of walking it; land keeps the runs and pays what they
// return, because plugins cannot import each other. The page calls the dungeon plugin (src/shared/dungeon.js) and hands
// every result to `applyDungeon`; a fight is set up by `dungeonBattleSetup` and settled by `resolveDungeonBattle`.
const DUNGEON_RANKS = ["F", "E", "D", "C", "B"];
const DUNGEON_FLOORS_MAX = 4;
// The rank of a dungeon: by how deep in the wild its entrance lies, with a seeded step. Rank F is the near ones.
export function dungeonRank(st, grid, place) {
  const d = dangerAt(st, grid, place.x, place.y);
  const step = Math.floor(rng(st.seed, "dungeon-rank", place.id)() * 3);
  return DUNGEON_RANKS[clamp(d - 2 + step, 0, DUNGEON_RANKS.length - 1)];
}
// What `dungeonPlan` of the dungeon plugin takes.
export function dungeonInput(st, grid, placeId, floor) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "dungeon") return null;
  return { seed: st.seed, place: { id: place.id }, rank: dungeonRank(st, grid, place), ground: terrainAt(grid, place.x, place.y), floor: Math.max(1, Math.min(DUNGEON_FLOORS_MAX, Math.round(num(floor)) || 1)) };
}
// The state a dungeon keeps in the world: the floor the party is on, and a run (the plugin's small JSON) for each floor
// it has seen. `carry` is minutes not yet given to the clock (the clock moves in whole substeps).
export function dungeonSlot(st, placeId) {
  if (!st.dungeons || typeof st.dungeons !== "object") st.dungeons = {};
  if (!st.dungeons[placeId]) st.dungeons[placeId] = { floor: 1, runs: {}, carry: 0, deepest: 1 };
  return st.dungeons[placeId];
}
// May the party go in now? It must stand on the entrance, be alive and not in the middle of a pause.
export function enterDungeon(st, grid, placeId) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "dungeon") return { ok: false, error: "no place" };
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused" };
  if (place.cleared) return { ok: false, error: "cleared" };
  if (cheb(st.party.at, [place.x, place.y]) > 0) return { ok: false, error: "far" };
  if (st.party.hp <= 0) return { ok: false, error: "hurt" };
  const slot = dungeonSlot(st, placeId);
  const regrown = regrowDungeon(st, placeId, slot);
  return { ok: true, input: dungeonInput(st, grid, placeId, slot.floor), slot, floor: slot.floor, ...(regrown ? { regrown } : {}) };
}
// The rooms the party cleared fill again while it is away: each with the chance (days away) /
// `RULES.dungeonLife.full`, after `regrow` days, seeded by the room and the day the party came out. The boss's room never
// counts, since a dungeon whose boss fell is cleared and closed. Returns how many rooms filled.
export function regrowDungeon(st, placeId, slot) {
  const D = RULES.dungeonLife;
  if (!Number.isFinite(slot.out)) return 0;
  const days = Math.floor((st.clock.t - slot.out) / 1440);
  if (days < D.regrow) return 0;
  let n = 0;
  for (const [floor, run] of Object.entries(slot.runs || {})) {
    if (run.done) continue;
    for (const [room, state] of Object.entries(run.r || {})) {
      if (state !== "cleared" || rng(st.seed, "regrow", placeId, floor, room, slot.out)() >= days / D.full) continue;
      run.r[room] = "visited";
      n++;
    }
  }
  delete slot.out;
  return n;
}
// The item of a box: a base the rank can hold and a quality the box's tier lifts a step, from the box's own stream.
function dungeonItem(st, placeId, rank, spec, key) {
  const r = rng(st.seed, "dungeon-item", placeId, key);
  const rn = clamp(Math.max(0, DUNGEON_RANKS.indexOf(rank)), 0, 4);
  const itemRank = Math.max(0, Math.min(RULES.ranks.length - 1, num(spec && spec.rank)));
  const reach = Math.max(rn, itemRank);
  const base = pick(r, Object.keys(ITEMS).filter((id) => ITEMS[id].rank && RULES.ranks.indexOf(ITEMS[id].rank) <= reach));
  const weights = RULES.items.rankQuality[Math.min(reach, RULES.items.rankQuality.length - 1)];
  let left = r() * weights.reduce((a, b) => a + b, 0), q = 0;
  while (q < QUALITY.length - 1 && left >= weights[q]) left -= weights[q++];
  q = Math.min(QUALITY.length - 1, q + Math.max(0, Math.min(2, Math.round(num(spec && spec.tier)))));
  st.seq += 1;
  return { id: `it${st.seq}`, base, q, known: false };
}
/**
 * Pay what an action of the dungeon plugin returned (`res`): wounds (never below 1 hp: a trap does not kill), the heal
 * of a spring, the minutes (the clock, whole substeps), the loot of a box (coins, things), and the reward and the XP of
 * a boss. `ctx`: { rank, floor, box?: id of the box }. Returns what the screen needs. A cleared dungeon is marked on
 * its place, so every filter that looks at places can leave it out.
 */
export function applyDungeon(st, grid, placeId, res, ctx) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "dungeon" || !res || typeof res !== "object") return { ok: false, error: "no dungeon", events: [] };
  const events = [];
  const p = st.party;
  const out = { ok: true, events, dHp: 0, coins: 0, items: 0, minutes: 0, cleared: false, pause: null };
  const rank = DUNGEON_RANKS.includes(ctx && ctx.rank) ? ctx.rank : "F";
  const slot = dungeonSlot(st, placeId);
  const hurt = Math.max(0, Math.min(20, Math.round(num(res.hurt))));
  if (hurt > 0) {
    const n = Math.min(hurt, Math.max(0, p.hp - 1));
    p.hp -= n;
    out.dHp -= n;
    emit(st, events, { k: "trapped", a: placeId, n: hurt });
  }
  const heal = Math.max(0, Math.min(1, num(res.heal)));
  if (heal > 0) {
    const n = Math.min(p.hpMax - p.hp, Math.ceil(p.hpMax * heal));
    p.hp += n;
    out.dHp += n;
    emit(st, events, { k: "springed", a: placeId, n });
  }
  const loot = res.loot && typeof res.loot === "object" ? res.loot : null;
  if (loot) {
    const coins = Math.max(0, Math.min(1e4, Math.round(num(loot.coins))));
    if (coins) { money(st, "in", "loot", coins); out.coins += coins; }
    const things = (Array.isArray(loot.items) ? loot.items : []).slice(0, 6);
    things.forEach((spec, i) => {
      grantItem(st, events, dungeonItem(st, placeId, rank, spec, `${(ctx && ctx.floor) || 1}|${(ctx && ctx.box) || "x"}|${i}`));
      out.items++;
    });
    emit(st, events, { k: "dungloot", a: placeId, n: out.coins, b: String(out.items) });
  }
  // the rooms seen on the first floor, as the page counted them (`status` of the dungeon plugin): a taken `survey` asks for a share
  const sv = ctx && ctx.status && typeof ctx.status === "object" && Math.round(num(ctx.floor)) === 1 ? ctx.status : null;
  if (sv) {
    const rooms = Math.round(clamp(sv.rooms, 1, 200)), visited = Math.round(clamp(sv.visited, 0, rooms));
    slot.survey = { rooms, visited: Math.max(visited, (slot.survey && slot.survey.rooms === rooms && slot.survey.visited) || 0) };
    if (slot.survey.visited >= Math.ceil(rooms * RULES.board.surveyShare)) for (const c of st.guild.board.filter((x) => x.kind === "survey" && x.taken && !x.done && x.target === placeId)) finishContract(st, events, c);
  }
  const reward = res.reward && typeof res.reward === "object" ? res.reward : null;
  if (reward && !place.cleared) {
    const coins = Math.max(0, Math.min(1e4, Math.round(num(reward.coins))));
    if (coins) { money(st, "in", "loot", coins); out.coins += coins; }
    place.cleared = Math.max(1, st.clock.t); // a time, never 0: 0 would read as not cleared
    awardXp(st, events, RULES.xpClear, "dungeon");
    markSkill(st, events, "lore");
    emit(st, events, { k: "dungclear", a: placeId, n: coins });
    out.cleared = true;
    // the boss fell: a taken `delve` is done, and a survey of a place that has left the map is void (no mark)
    for (const c of st.guild.board.filter((x) => x.kind === "delve" && x.taken && !x.done && x.target === placeId)) finishContract(st, events, c);
    st.guild.board = st.guild.board.filter((x) => x.done || x.kind !== "survey" || x.target !== placeId);
    st.party.active = st.party.active.filter((id) => st.guild.board.some((c) => c.id === id));
  }
  if (res.down) {
    // a floor pays once: going up and down again earns nothing
    const to = Math.max(1, Math.round(num(res.to)));
    if (to > (slot.deepest || 1)) {
      slot.deepest = Math.min(DUNGEON_FLOORS_MAX, to);
      awardXp(st, events, RULES.xpFloor, "dungeon");
    }
    emit(st, events, { k: "dungdown", a: placeId, n: Math.max(1, Math.round(num(res.to))) });
  }
  const minutes = Math.max(0, Math.min(1440, Math.round(num(res.minutes))));
  if (minutes > 0) {
    slot.carry = Math.max(0, num(slot.carry)) + minutes;
    const whole = Math.floor(slot.carry / RULES.substep) * RULES.substep;
    if (whole > 0) {
      slot.carry -= whole;
      const a = advance(st, grid, whole);
      for (const e of a.events) events.push(e);
      out.minutes = a.used;
      out.pause = a.pause || null;
    }
  }
  return out;
}
// What the grid battle (plugins/battle) is set up from at a fight of the dungeon plugin (`spec` is its `fightOf`): a room
// board, the foe by the room's family and strength, the party as it stands. `theme` and `boss` shape the room.
export function dungeonBattleSetup(st, grid, placeId, spec, theme) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "dungeon" || !spec || typeof spec !== "object") return null;
  const family = FAMILIES.includes(spec.family) ? spec.family : "vermin";
  const strength = Math.round(clamp(spec.strength, 1, 12));
  const foe = { kind: "beasts", strength, family, creatures: creaturesOf(family) };
  if (!spec.boss) foe.count = Math.round(clamp(spec.count, 1, 3));
  const p = st.party;
  return {
    seed: `${st.seed}|battle|${placeId}|${st.rngN}|${spec.room || "r"}`,
    ground: terrainAt(grid, place.x, place.y),
    river: false,
    raid: false,
    deploy: true,
    dungeon: { theme: String(theme || "ruin").slice(0, 12), boss: !!spec.boss },
    foe,
    party: { ...partyOf(st), belt: beltDraughts(p.kit) },
  };
}
// The end of a fight in a dungeon. `outcome` is the battle plugin's `outcomeOf`. Wounds, XP, trophies and the belt are
// settled as for a fight on the road; a lost fight does not take the purse (the party only falls back a step: the
// dungeon plugin's `afterFight`). A hero who is down is carried out to the guild town as on the road.
export function resolveDungeonBattle(st, grid, placeId, spec, outcome) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "dungeon") return { ok: false, error: "no dungeon" };
  if (!outcome || !BANDS.includes(outcome.band)) return { ok: false, error: "bad choice" };
  const events = [];
  const p = st.party;
  st.rngN += 1;
  const family = spec && FAMILIES.includes(spec.family) ? spec.family : "vermin";
  drinkBelt(st, events, outcome.drunk);
  for (const m of p.mates || []) if (outcome.allies && outcome.allies[m.who] != null) m.hp = clampHp(outcome.allies[m.who]);
  const won = !outcome.fled && (outcome.band === "yesbut" || outcome.band === "full");
  // a lost or fled fight in a dungeon costs wounds, not coins: the purse stays
  const f = settleFight(st, grid, events, outcome.band, null, { kind: "beasts", family, toEnd: false, dungeon: true, strength: num(spec && spec.strength), fallen: outcome.fallen }, num(outcome.hero));
  // the field book: the room's creatures, as `dungeonBattleSetup` built them (a boss room is a full pack)
  f.book = noteMeeting(st, { family, strength: Math.round(clamp(spec && spec.strength, 1, 12)), count: spec && !spec.boss ? Math.round(clamp(spec.count, 1, 3)) : 0, t: st.clock.t, ground: "d", won, seen: outcome.seen });
  if (won) markSkill(st, events, "tactics", st.clock.t);
  if (companionsOf(st).length) markSkill(st, events, "leadership", st.clock.t);
  // a hero who was carried out is no longer inside: every floor's run stands at its entrance, without a fight pending
  if (f.downed) {
    for (const run of Object.values(dungeonSlot(st, placeId).runs)) { run.fight = null; run.left = true; }
    dungeonSlot(st, placeId).out = st.clock.t;
  }
  return { ok: true, won, fled: !!outcome.fled, downed: !!f.downed, died: !!f.died, fight: f, events };
}
// The party walks out of the dungeon for good (or for now): clears the pointer to the floor. A dungeon is only ever
// "left" by the dungeon plugin's `leave`; this keeps the floor the party was on so a return starts there.
export function leaveDungeon(st, placeId, floor) {
  const place = placeById(st, placeId);
  if (!place || place.kind !== "dungeon") return { ok: false, error: "no place" };
  const slot = dungeonSlot(st, placeId);
  slot.floor = Math.max(1, Math.min(DUNGEON_FLOORS_MAX, Math.round(num(floor)) || 1));
  slot.out = st.clock.t; // when the party came out: the rooms it cleared fill again from it
  return { ok: true, floor: slot.floor, cleared: !!place.cleared };
}
// The page's runs, clamped against bugs and stale pages only: ids that exist, cells inside the map, short
// strings, bounded lists. The plan is never stored, so there is nothing else to check.
const RUN_MAPS = ["d", "t", "b", "r", "f"];
function cleanRun(raw, grid) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.at)) return null;
  const w = 60, h = 40; // the largest plan of the plugin is 50 x 34
  const at = (c) => (Array.isArray(c) && c.length === 2 ? [Math.round(clamp(c[0], 0, w - 1)), Math.round(clamp(c[1], 0, h - 1))] : [0, 0]);
  const seen = (Array.isArray(raw.seen) ? raw.seen : []).slice(0, h).filter((r) => typeof r === "string" && r.length <= w && /^[01]*$/.test(r));
  const run = { v: 1, id: text(raw.id, 20), at: at(raw.at), back: at(raw.back), n: Math.round(clamp(raw.n, 0, 1e7)), floor: Math.round(clamp(raw.floor, 1, DUNGEON_FLOORS_MAX)), light: Math.round(clamp(raw.light, 0, 1e5)), minutes: Math.round(clamp(raw.minutes, 0, 1e7)), seen, keys: (Array.isArray(raw.keys) ? raw.keys : []).slice(0, 8).map((k) => text(k, 8)), fight: raw.fight && typeof raw.fight === "object" ? { room: text(raw.fight.room, 8), ...(raw.fight.box ? { box: text(raw.fight.box, 8) } : {}) } : null, done: !!raw.done, paid: !!raw.paid, left: !!raw.left };
  for (const k of RUN_MAPS) {
    run[k] = {};
    const src = raw[k] && typeof raw[k] === "object" ? raw[k] : {};
    for (const key of Object.keys(src).slice(0, 400)) if (/^[a-z0-9:]{1,12}$/.test(key) && typeof src[key] === "string") run[k][key] = text(src[key], 10);
  }
  return run;
}
function cleanDungeons(raw, st, grid) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of Object.keys(raw).slice(0, 12)) {
    const place = st.places.find((x) => x.id === id && x.kind === "dungeon");
    const s = raw[id];
    if (!place || !s || typeof s !== "object") continue;
    const runs = {};
    for (const f of Object.keys(s.runs && typeof s.runs === "object" ? s.runs : {}).slice(0, DUNGEON_FLOORS_MAX)) {
      if (!/^[1-9]$/.test(f) || Number(f) > DUNGEON_FLOORS_MAX) continue;
      const run = cleanRun(s.runs[f], grid);
      if (run) runs[f] = run;
    }
    out[id] = { floor: Math.round(clamp(s.floor, 1, DUNGEON_FLOORS_MAX)), runs, deepest: Math.round(clamp(Math.max(num(s.deepest) || 1, ...Object.keys(runs).map(Number)), 1, DUNGEON_FLOORS_MAX)), carry: Math.max(0, Math.min(RULES.substep, num(s.carry))), ...(Number.isFinite(Number(s.out)) && s.out != null ? { out: clamp(s.out, 0, st.clock.t) } : {}), ...(s.survey && typeof s.survey === "object" ? { survey: { rooms: Math.round(clamp(s.survey.rooms, 1, 200)), visited: Math.round(clamp(s.survey.visited, 0, clamp(s.survey.rooms, 1, 200))) } } : {}) };
  }
  return out;
}
// What a topic of talk does in the world (code decides; the model only words the answer): a traveller who is asked
// about the road tells of one place still hidden, once.
export function topicEffect(st, person, topic) {
  if (person && (topic === "work" || topic === "road")) deed(st, person.id, "asked_her_advice");
  if (!person || topic !== "road" || person.role !== "traveller" || person.told) return null;
  person.told = true;
  let best = null;
  for (const p of st.places) if (!p.found && (p.kind === "ruins" || p.kind === "dungeon") && (!best || cheb(st.party.at, [p.x, p.y]) < cheb(st.party.at, [best.x, best.y]))) best = p;
  if (!best) return null;
  foundByWord(st, [], best, "talk");
  return { found: best.id };
}
// The plain toll (band size and a perk), then the band's standing: a hostile band asks more, a friendly one less (pass P06). A toll bargained at the open pause (`ps.toll`, pass A2) stands in place of all of it.
export const tollOf = (st) => {
  const ps = st.pause;
  if (ps && ps.kind === "band" && Number.isFinite(ps.toll)) return Math.max(0, Math.round(ps.toll));
  const base = Math.max(5, st.band.size * 2);
  const toll = partyHasPerk(st, "toll_talker") ? Math.ceil(base * RULES.perk.tollShare) : base;
  const tier = standingTier(factionStanding(st, "band"));
  const pct = tier < RULES.standing.passTier ? RULES.standing.tollPct[tier + 2] + nickTollPct(st) : -100; // the hero's nickname (pass P31)
  return Math.max(1, Math.round((toll * (100 + pct)) / 100));
};

// ---------- the world's day ----------
// The board's contracts and the talk's job that ran out of time by this dawn.
function expireWork(st, events) {
  const t = st.clock.t;
  const g = st.guild;
  for (const c of g.board.filter((x) => x.due <= t && x.taken && !x.done)) {
    emit(st, events, { k: "expired", a: c.id });
    econHaulFailed(st, c);
    st.party.active = st.party.active.filter((x) => x !== c.id);
  }
  g.board = g.board.filter((c) => c.done || c.due > t);
  // a job from a talk that was not done in time: the giver counts it broken (not while its quest is being played)
  // (a job done but not handed in by then breaks it harder, and its item stays with the party)
  if (st.job && st.job.due <= t && !(st.pause && st.pause.job === st.job.id)) {
    const j = st.job;
    deedTo(st, personById(st, j.giver), "broke_promise", j.stage === "back" ? "significant" : "routine");
    emit(st, events, { k: "jobexpired", a: j.giver });
    dropJobItem(st, events, j, false);
    closeJob(st);
  }
}
function dayStart(st, grid, events) {
  const t = st.clock.t;
  processLiving(st, events);
  woundsDay(st, events); // injuries are tended and heal (CHARACTER-SHEET section 4)
  econDay(st, grid); // the province economy's day, before the DM's, so the DM sees it fresh
  dangerDay(st); // the province's danger fades and follows its economy
  holdingsPay(st, events); // what the party's stakes earned (phase 7)
  for (const p of st.places) if (p.kind === "town" && p.found && fairIn(st, p.id) === 0 && !fairOn(st, p.id, Math.floor(t / 1440) - 1)) emit(st, events, { k: "fairopen", a: p.id });
  dmDay(st, grid);
  driftStanding(st);
  updateFame(st, events); // standing fades, and fame with it
  expireWork(st, events);
  sweepDay(st, events); // a lord's guard may clear a lair near a seat
  companiesDay(st); // a broken company's round gets a new one
  lairsDay(st, grid);
  sitesDay(st, grid);
  prowlersDay(st, grid);
  raidSpawn(st, grid);
  refillBoard(st, grid);
  if (st.party.hp < st.party.hpMax) st.party.hp += 1;
  matesDay(st, events);
}

// ---------- a province the party left lives its missed days ----------
// Provinces the party is not in are paused in their files. When the party comes back, the province lives the days it
// missed in one pass, with the same world steps the clock runs (`stepOnce` and `dayStart`) minus everything that is the
// party's: the band, the lairs' raiding parties and the prowlers move and strike, caravans are set upon, the economy, the
// DM's fronts, danger, standing's drift, the board, lairs, sites and prowlers have their dawns. Nobody meets the party
// (it was away), its wounds, wages, meals and living bill are not touched, and its stakes in the province only accrue
// (`holdingsDay` inside the economy): the first dawn after the return pays them. Background life of every province
// while the party is elsewhere is phase 5b.
// A province dawn without the party: dayStart's province steps, in its order.
function awayDay(st, grid, events) {
  econDay(st, grid);
  dangerDay(st);
  dmDay(st, grid);
  driftStanding(st);
  expireWork(st, events);
  sweepDay(st, events);
  companiesDay(st);
  lairsDay(st, grid);
  sitesDay(st, grid);
  prowlersDay(st, grid);
  raidSpawn(st, grid);
  refillBoard(st, grid);
}
// One substep of a province without the party: the world half of `stepOnce`.
function stepAway(st, grid, events) {
  st.clock.t += RULES.substep;
  const t = st.clock.t;
  bandStep(st, grid, events);
  raidsStep(st, grid, events, true);
  prowlersStep(st, grid, events, true);
  if (st.sites) fillSites(st, grid, RULES.sites.away);
  if (t % 30 === 0) {
    waylay(st, grid, events, true);
    companiesStep(st, grid, events);
  }
  if (t % 1440 === 0) awayDay(st, grid, events);
}
/** Where a return's catch-up starts: the time the province was left, or `capDays` before now for a longer gap. */
export function awayFrom(left, now) {
  const S = RULES.substep;
  if (!Number.isFinite(left) || !Number.isFinite(now) || left >= now) return now;
  const from = Math.max(left, now - RULES.away.capDays * 1440);
  return Math.ceil(from / S) * S; // whole substeps, so dawns and half hours fall where the clock has them
}
/**
 * The province in `st` lives from `left` (the time the party left it) to the world's clock, at most `RULES.away.capDays`
 * world days. Changes `st` in place; the clock ends where it was. What reaches the party (`RULES.away.told`: a contract or
 * a job that ran out, fame) goes to its log stamped at the return; the province's own news (raids, a lair swept) stays out
 * of the log, as any fact the party did not see. Returns `{ days, from, events }`; nothing when no time passed.
 */
export function liveAway(st, grid, left) {
  const now = st.clock.t;
  const from = awayFrom(left, now);
  if (from >= now || st.dead) return { days: 0, from: now, events: [] };
  ensureDm(st);
  ensureEcon(st, grid);
  ensureLairs(st, grid);
  ensureSites(st, grid);
  ensureCompanies(st);
  const log0 = st.log.length;
  const events = [];
  st.clock.t = from;
  while (st.clock.t < now) stepAway(st, grid, events);
  st.clock.t = now;
  // the log: only the party's own news, as heard on the way back in
  const added = st.log.splice(log0);
  for (const e of added) if (RULES.away.told.includes(e.k)) st.log.push({ ...e, t: now });
  if (st.log.length > RULES.logMax) st.log.splice(0, st.log.length - RULES.logMax);
  return { days: Math.round(((now - from) / 1440) * 10) / 10, from, events: events.map((e) => (RULES.away.told.includes(e.k) ? { ...e, t: now } : e)) };
}

// ---------- world actives ----------
// Seven actives of the world skills, learned by rank like the battle's (no pick) and used from the Hero screen. The
// party may use one when the hero or a companion who travels with it has the rank (as `partyHasPerk` reads a passive).
// One wait per active, on the party: `perkUsed[id]` is the world time of its last use; a daily one is ready again
// `RULES.perkCooldown.daily` later, a weekly one `weekly` later. What an active does is kept on the party with the time it
// ends (`perkFx[id]`), so it runs out by the clock; Read the land's report is `readLand`, Recall's fact `recalled`.
export const WORLD_ACTIVES = PERKS.filter((p) => p.where === "world" && p.kind === "active" && p.ready).map((p) => p.id);
const perkCooldownOf = (id) => RULES.perkCooldown[RULES.worldActive.weekly.includes(id) ? "weekly" : "daily"];
// Who of the party knows an active: "hero", a present companion's `who`, or null.
function activeHolder(st, id) {
  const perk = PERKS.find((p) => p.id === id);
  if (!perk || !SKILL_READY[perk.skill]) return null;
  const p = st && st.party;
  if (!p) return null;
  if (skillRank(p.sheet, perk.skill) >= perk.rank) return "hero";
  for (const m of p.mates || []) {
    if (m.away != null) continue;
    const f = fighterById(st, m.id);
    if (f?.fighter && skillRank(f.fighter.sheet || startSheet(f), perk.skill) >= perk.rank) return m.who;
  }
  return null;
}
export const partyKnowsActive = (st, id) => WORLD_ACTIVES.includes(id) && activeHolder(st, id) != null;
// The end time of an active's effect, or 0; `fxOn` is true while it lasts.
export const perkFxUntil = (st, id) => num(st.party && st.party.perkFx && st.party.perkFx[id]) || 0;
export const fxOn = (st, id, t) => perkFxUntil(st, id) > (t == null ? st.clock.t : t);
/** The world actives the party knows: `{ id, ready, readyAt?, by, until? }` (`until`: its effect lasts until then). */
export function worldActives(st) {
  const out = [];
  for (const id of WORLD_ACTIVES) {
    const by = activeHolder(st, id);
    if (!by) continue;
    const used = st.party.perkUsed && st.party.perkUsed[id];
    const readyAt = used == null ? null : num(used) + perkCooldownOf(id);
    const ready = readyAt == null || st.clock.t >= readyAt;
    const until = perkFxUntil(st, id);
    out.push({ id, ready, by, ...(ready ? {} : { readyAt }), ...(until > st.clock.t ? { until } : {}) });
  }
  return out;
}
// The end of the coming night: the next `RULES.nightEnd` o'clock after t (t = 0 is 06:00).
const nightEndAfter = (t) => {
  const at = (((RULES.nightEnd - 6) % 24) + 24) % 24 * 60;
  const day = Math.floor(t / 1440) * 1440;
  return day + at > t ? day + at : day + 1440 + at;
};
const COMPASS = ["e", "se", "s", "sw", "w", "nw", "n", "ne"];
// Eight ways from one cell to another (y grows to the south).
const compassOf = (from, to) => (from[0] === to[0] && from[1] === to[1] ? "here" : COMPASS[(Math.round(Math.atan2(to[1] - from[1], to[0] - from[0]) / (Math.PI / 4)) + 8) % 8]);
/**
 * Read the land: the next `readHours` of the party's planned walk, or the land around it when it is not walking. Read
 * from what the world holds now, nothing rolled: the worst ground (`dangerAt`), lairs within a cell of the way (their
 * folk come out at a party that close), prowlers that would sense it, whether the band could reach the way before the
 * party passes, and whether the walk runs into the night. `level` 0..3 is the worst ground plus one for each kind of foe.
 */
export function readTheLand(st, grid) {
  const p = st.party, W = RULES.worldActive, t0 = st.clock.t;
  const span = W.readHours * 60;
  const cells = []; // [cell, minutes from now]
  let night = false;
  if (p.path && p.path.length) {
    let at = p.at, e = -Math.min(num(p.leg), 1e3);
    const march = fxOn(st, "forced_march") ? W.march : 1;
    for (const next of p.path) {
      if (!passable(grid, next[0], next[1])) break;
      const slow = nightAt(t0 + Math.max(0, e)) ? RULES.nightMul : 1;
      if (slow > 1) night = true;
      e += partyStepCost(st, grid, at, next) * slow / march;
      if (e > span) break;
      cells.push([next, Math.max(0, e)]);
      at = next;
    }
  }
  const route = cells.length > 0;
  if (!route) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const x = p.at[0] + dx, y = p.at[1] + dy;
      if (inGrid(grid, x, y) && passable(grid, x, y)) cells.push([[x, y], 0]);
    }
    for (let m = 0; m < span; m += 60) if (nightAt(t0 + m)) night = true;
  } else cells.unshift([p.at, 0]);
  let worst = 0;
  for (const [c] of cells) worst = Math.max(worst, dangerAt(st, grid, c[0], c[1]));
  const lairs = (st.lairs || []).filter((l) => cells.some(([c]) => cheb(c, [l.x, l.y]) <= 1));
  const prowlers = (st.prowlers || []).filter((w) => cells.some(([c]) => cheb(c, w.at) <= RULES.prowlers.sense));
  const b = st.band;
  const band = !!b && !fxOn(st, "vanish") && cells.some(([c, e]) => b.cooldown <= t0 + e + 60 && cheb(c, b.at) <= 1 + Math.floor((e + 60) / 60 * W.bandReach) && safeCellFor(st, c, 1));
  const notes = [];
  if (band) notes.push({ k: "band" });
  if (lairs.length) notes.push({ k: lairs.every((l) => l.foe.kind === "robbers") ? "hideout" : "lair", n: lairs.length });
  if (prowlers.length) notes.push({ k: "prowlers", n: prowlers.length });
  if (night && route) notes.push({ k: "night" });
  if (worst >= 2) notes.push({ k: "rough" });
  const level = clamp(worst + (band ? 1 : 0) + (lairs.length ? 1 : 0) + (prowlers.length ? 1 : 0), 0, 3);
  return { t: t0, until: t0 + span, level, route, cells: route ? cells.length - 1 : 0, notes };
}
// What Recall brings back, from a closed list, by what is nearest and not yet known: a lair, then a place, then a spot
// worth a look (each marked on the map), else a fact of the nearest settlement (its cheapest or dearest good, or who
// rules it), picked by the world's seed and the clock. `{ k: "nothing" }` when the world holds none of these.
function recallFact(st, events) {
  const p = st.party, R = RULES.worldActive.recallRadius;
  const near = (list, at) => list.map((x) => [x, cheb(p.at, at(x))]).filter(([, d]) => d <= R).sort((a, b) => a[1] - b[1])[0]?.[0] || null;
  const lair = near((st.lairs || []).filter((l) => !l.found), (l) => [l.x, l.y]);
  if (lair) {
    lair.found = true;
    emit(st, events, { k: "lairfound", a: lair.id });
    return { k: lair.foe.kind === "robbers" ? "hideout" : "lair", a: lair.id, dir: compassOf(p.at, [lair.x, lair.y]), d: cheb(p.at, [lair.x, lair.y]) };
  }
  const place = near(st.places.filter((x) => !x.found), (x) => [x.x, x.y]);
  if (place) {
    foundByWord(st, events, place, "recall");
    return { k: "place", a: place.id, dir: compassOf(p.at, [place.x, place.y]), d: cheb(p.at, [place.x, place.y]) };
  }
  const site = near((st.sites || []).filter((s) => !s.found && !s.gone), (s) => [s.x, s.y]);
  if (site) {
    site.found = true;
    siteNote(st, site, "found");
    emit(st, events, { k: "sitefound", a: site.id });
    return { k: "site", a: site.id, dir: compassOf(p.at, [site.x, site.y]), d: cheb(p.at, [site.x, site.y]) };
  }
  const town = st.places.filter((x) => ECON_KINDS.includes(x.kind)).map((x) => [x, cheb(p.at, [x.x, x.y])]).sort((a, b) => a[1] - b[1])[0]?.[0];
  const node = town ? econNode(st, town.id) : null;
  if (!node) return { k: "nothing" };
  const goods = ECON_GOODS.filter((g) => Number.isFinite(node.price[g]));
  const ruler = node.liege && personById(st, node.liege) ? node.liege : null;
  const options = [];
  if (goods.length) {
    options.push({ k: "cheap", a: town.id, good: goods.reduce((a, g) => (node.price[g] < node.price[a] ? g : a), goods[0]) });
    options.push({ k: "dear", a: town.id, good: goods.reduce((a, g) => (node.price[g] > node.price[a] ? g : a), goods[0]) });
  }
  if (ruler) options.push({ k: "ruler", a: town.id, who: ruler });
  return options.length ? pick(rng(st.seed, "recall", st.clock.t), options) : { k: "nothing" };
}
/**
 * Use a world active the party knows. `{ ok: true, events, id, until?, report?, fact? }` or `{ ok: false, error }`:
 * "unknown" (not a world active), "not_learned" (nobody of the party has the rank), "cooldown" (with `readyAt`),
 * "dead", "paused_by_event" (an encounter is open), "not_now" (the party has collapsed: no march to force).
 */
export function useWorldActive(st, grid, id) {
  if (!WORLD_ACTIVES.includes(id)) return { ok: false, error: "unknown" };
  if (st.dead) return { ok: false, error: "dead" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  const by = activeHolder(st, id);
  if (!by) return { ok: false, error: "not_learned" };
  const p = st.party, t = st.clock.t, W = RULES.worldActive;
  const used = p.perkUsed && p.perkUsed[id];
  if (used != null && t < num(used) + perkCooldownOf(id)) return { ok: false, error: "cooldown", readyAt: num(used) + perkCooldownOf(id) };
  if (id === "forced_march" && p.collapsed) return { ok: false, error: "not_now" };
  const events = [];
  const fx = p.perkFx || (p.perkFx = {});
  const out = { ok: true, events, id, by };
  if (id === "read_the_land") out.report = p.readLand = readTheLand(st, grid);
  else if (id === "recall") out.fact = p.recalled = { t, ...recallFact(st, events) };
  else {
    const until = id === "hidden_camp" ? nightEndAfter(t)
      : t + 60 * (id === "forced_march" ? W.marchHours : id === "name_your_price" ? W.priceHours : id === "vanish" ? W.vanishHours : W.livingDays * 24);
    fx[id] = until;
    out.until = until;
  }
  (p.perkUsed || (p.perkUsed = {}))[id] = t;
  emit(st, events, { k: "perkused", a: id, ...(out.fact && out.fact.a ? { b: out.fact.a } : {}), ...(out.report ? { n: out.report.level } : {}) });
  return out;
}
// Each substep: an effect whose time is up is dropped; a forced march that ends leaves the party tired.
function perkTick(st, events) {
  const fx = st.party.perkFx;
  if (!fx) return;
  const t = st.clock.t;
  for (const id of Object.keys(fx)) {
    if (num(fx[id]) > t) continue;
    delete fx[id];
    if (id === "forced_march") {
      const p = st.party, K = RULES.stamina;
      p.stamina = Math.min(staminaOf(p), K.warn);
      p.rested = false;
      if (!p.tired) p.tired = 1;
      emit(st, events, { k: "marchend" });
    }
  }
  if (st.party.readLand && st.party.readLand.until <= t) delete st.party.readLand;
}
// A snapshot's record of the world actives: known ids only, times within the world's clock, lasting no longer than
// each can. A missing field (an old save, an old page) keeps nothing, which reads as never used.
function cleanPerkUsed(raw, t) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  for (const id of WORLD_ACTIVES) if (raw[id] != null && Number.isFinite(Number(raw[id]))) out[id] = clamp(raw[id], 0, t);
  return out;
}
function cleanPerkFx(raw, used, t) {
  const out = {};
  if (!raw || typeof raw !== "object") return out;
  const W = RULES.worldActive;
  const most = { forced_march: W.marchHours * 60, hidden_camp: 1440, live_off_the_land: W.livingDays * 1440, name_your_price: W.priceHours * 60, vanish: W.vanishHours * 60 };
  for (const [id, len] of Object.entries(most)) if (raw[id] != null && used[id] != null && num(raw[id]) > t) out[id] = clamp(raw[id], t, used[id] + len);
  return out;
}
const READ_NOTES = ["band", "lair", "hideout", "prowlers", "night", "rough"];
function cleanReadLand(raw, t) {
  if (!raw || typeof raw !== "object" || !(num(raw.until) > t)) return null;
  const notes = (Array.isArray(raw.notes) ? raw.notes : []).filter((n) => n && READ_NOTES.includes(n.k)).slice(0, READ_NOTES.length).map((n) => ({ k: n.k, ...(n.n != null ? { n: clamp(n.n, 0, 99) } : {}) }));
  return { t: clamp(raw.t, 0, t), until: clamp(raw.until, t, t + RULES.worldActive.readHours * 60), level: Math.round(clamp(raw.level, 0, 3)), route: !!raw.route, cells: Math.round(clamp(raw.cells, 0, 999)), notes };
}
const RECALL_KINDS = ["lair", "hideout", "place", "site", "cheap", "dear", "ruler", "nothing"];
function cleanRecalled(raw, st) {
  if (!raw || typeof raw !== "object" || !RECALL_KINDS.includes(raw.k)) return null;
  const id = (v) => (typeof v === "string" && ID.test(v) ? v : null);
  return {
    t: clamp(raw.t, 0, st.clock.t), k: raw.k,
    ...(id(raw.a) ? { a: raw.a } : {}),
    ...(COMPASS.includes(raw.dir) || raw.dir === "here" ? { dir: raw.dir, d: Math.round(clamp(raw.d, 0, 999)) } : {}),
    ...(ECON_GOODS.includes(raw.good) ? { good: raw.good } : {}),
    ...(id(raw.who) ? { who: raw.who } : {}),
  };
}

// ---------- one substep and the advance ----------
function enterCell(st, grid, events) {
  const p = st.party;
  reveal(st, grid, p.at[0], p.at[1]);
  paySeen(st, events);
  discover(st, grid, events);
  seeSites(st, events);
  const at = placeAtCell(st, p.at[0], p.at[1]);
  if (at) {
    collectDebts(st, at.id, events);
    if (at.id === st.guild.place) turnIn(st, events);
    hearClues(st, at, events);
    if (!(p.visited || []).includes(at.id)) {
      p.visited = (p.visited || []).concat(at.id);
      if (at.kind === "ruins" || at.kind === "dungeon") { awardXp(st, events, RULES.xpEnter, "enter"); markSkill(st, events, "lore"); }
    }
    if ((p.leads || []).includes(at.id)) {
      p.leads = p.leads.filter((x) => x !== at.id);
      awardXp(st, events, RULES.xpLead, "lead");
      markSkill(st, events, "scouting");
    }
    for (const c of st.guild.board.filter((x) => x.taken && !x.done && x.target === at.id && (x.kind === "carry" || x.kind === "scout"))) finishContract(st, events, c);
    for (const c of st.guild.board.filter((x) => x.taken && !x.done && x.target === at.id && (x.kind === "haul" || x.kind === "tax"))) econErrandAt(st, events, c, at);
    // a quest on the board: its place asks for the party, as a road invitation would
    const ask = st.pause ? null : st.guild.board.find((x) => x.taken && !x.done && x.kind === "quest" && x.target === at.id);
    if (ask) {
      p.rest = null;
      // assembled from blocks like a road quest: the model invents the one who posted it
      st.pause = { kind: "quest", t: st.clock.t, id: `q${st.clock.t}`, board: ask.id, frame: "gen", entry: questEntry(st, `q${st.clock.t}`) };
      emit(st, events, { k: "questoffer" });
    } else if (!st.pause && st.job && st.job.place === at.id && st.job.stage !== "back" && !st.dead) {
      // a job asked for in a talk: its village asks for the party
      p.rest = null;
      st.pause = jobPause(st, st.job);
      emit(st, events, { k: "questoffer" });
    }
  }
  // the lair of a taken contract: the party that comes within a cell of it meets what lives there
  // a lair of the map, named by a contract or not: the party that comes within a cell of it meets what lives there
  if (!st.pause) {
    const l = (st.lairs || []).find((x) => (x.cd || 0) <= st.clock.t && cheb(p.at, [x.x, x.y]) <= 1);
    if (l) {
      l.cd = st.clock.t + RULES.board.lairGap;
      l.found = true;
      p.rest = null;
      st.pause = lairPause(st, grid, l, st.clock.t);
      emit(st, events, { k: l.foe.kind });
    }
  }
  if (!st.pause) {
    const lair = st.guild.board.find((x) => x.taken && !x.done && x.kind === "remove" && !x.lairId && x.at && x.foe && (x.cd || 0) <= st.clock.t && cheb(p.at, x.at) <= 1);
    if (lair) {
      lair.cd = st.clock.t + RULES.board.lairGap;
      const f = lair.foe;
      p.rest = null;
      st.pause = { kind: f.kind, t: st.clock.t, strength: f.strength, terrain: terrainAt(grid, p.at[0], p.at[1]), lair: lair.id, ...(f.kind === "beasts" ? { family: f.family } : { size: f.size }) };
      emit(st, events, { k: f.kind });
    }
  }
  enterSite(st, grid, events);
}
function replanParty(st, grid, events) {
  const p = st.party;
  const f = p.dest && planPath(st, grid, [p.dest.x, p.dest.y]);
  // the minutes already walked toward the next cell stay in `leg`: a replan loses no time (stopParty zeroes it)
  if (f && f.path.length) {
    p.path = f.path.slice(0, RULES.pathMax);
    return true;
  }
  const at = placeAtCell(st, p.at[0], p.at[1]);
  stopParty(st);
  emit(st, events, { k: "stuck", a: at ? at.id : null });
  return false;
}
function pathBlocked(st, grid) {
  let at = st.party.at;
  for (const next of st.party.path) {
    const blocked = (x, y) => isSeen(st, x, y) && !passable(grid, x, y);
    if (blocked(next[0], next[1]) || (at[0] !== next[0] && at[1] !== next[1] &&
      (blocked(next[0], at[1]) || blocked(at[0], next[1])))) return true;
    at = next;
  }
  return false;
}
function stepOnce(st, grid, events) {
  const S = RULES.substep;
  st.clock.t += S;
  const t = st.clock.t;
  const p = st.party;
  let moving = false;
  if (p.path.length && !p.rest) {
    moving = true;
    p.leg += S / (nightAt(t - S) ? RULES.nightMul : 1) * (staminaOf(p) <= 0 ? RULES.stamina.spentMarch : 1) * (fxOn(st, "forced_march", t - S) ? RULES.worldActive.march : 1);
    p.walked += S;
    wearOut(st, t - S, events);
    while (p.path.length) {
      if (!passable(grid, p.path[0][0], p.path[0][1])) {
        reveal(st, grid, p.path[0][0], p.path[0][1]);
        if (!replanParty(st, grid, events)) break;
        continue;
      }
      const cost = partyStepCost(st, grid, p.at, p.path[0]);
      if (p.leg < cost) break;
      p.leg -= cost;
      p.at = p.path.shift();
      enterCell(st, grid, events);
      if (st.pause) break; // a lair or a board quest has stopped the party
      if (pathBlocked(st, grid) && !replanParty(st, grid, events)) break;
    }
    if (!p.path.length && p.dest) {
      p.leg = 0;
      const at = placeAtCell(st, p.at[0], p.at[1]);
      p.dest = null;
      if (at) emit(st, events, { k: "arrive", a: at.id });
    }
  }
  const rest = p.rest;
  if (!moving && !rest) {
    const K = RULES.stamina;
    p.stamina = Math.min(K.max, staminaOf(p) + K.max / (K.idleHours * 60) * S);
    recovered(p);
  }
  if (t % 60 === 0) mealClock(st, events);
  perkTick(st, events);
  if (rest && t > rest.started && (t - rest.started) % 60 === 0) {
    const hp = p.hp;
    restStamina(p, rest, st);
    healHour(p, rest, st);
    if (rest.kind === "camp") sharpenHour(st, rest);
    // one mark a rest, not one an hour: a night at the inn gave up to eight Healing marks for sleeping
    if (p.hp > hp) markSkill(st, events, "healing", rest.started);
    for (const m of p.mates || []) m.hp = clampHp(m.hp + 1 / (RULES.restHours[rest.kind] || RULES.restHours.camp));
  }
  bandStep(st, grid, events);
  raidsStep(st, grid, events);
  prowlersStep(st, grid, events);
  if (st.sites) fillSites(st, grid, RULES.sites.away);
  if (t % 30 === 0) {
    waylay(st, grid, events);
    companiesStep(st, grid, events); // other companies delve and take lairs
  }
  if (t % 1440 === 0) dayStart(st, grid, events);
  if (rest && t >= rest.until) {
    if (rest.kind === "camp" && t - rest.started >= 360 && Array.from({ length: Math.ceil((t - rest.started) / 60) }, (_, i) => rest.started + i * 60).some(nightAt)) markSkill(st, events, "survival", nightKey(t));
    sharpened(st, rest, events);
    endRest(st); emit(st, events, { k: "woke" });
  }
  // a raid on the village where the party sleeps at the inn: it wakes and chooses. An inn in a town is safe (walls,
  // a guild); the band raids only villages.
  if (rest && rest.kind === "inn" && t >= st.band.cooldown && st.band.goal.kind === "raid" && cheb(p.at, st.band.at) <= 1) {
    const here = placeAtCell(st, p.at[0], p.at[1]);
    if (here && here.kind === "village" && st.band.goal.place === here.id) {
      st.pause = { kind: "raid", t, place: here.id };
      emit(st, events, { k: "raidnight", a: here.id });
      return;
    }
  }
  // the band met
  if (partyHasPerk(st, "tracker") && bandVisible(st, grid)) st.band.seen = st.band.at.slice();
  // Vanish: for its day the band has lost the party's track and does not fall on it
  if (!st.pause && (!rest || rest.kind !== "inn") && t >= st.band.cooldown && cheb(p.at, st.band.at) <= 1 && safeCellFor(st, p.at, 1) && !fxOn(st, "vanish")) {
    if (rest && rest.kind === "camp" && fxOn(st, "hidden_camp") && rng(st.seed, "hidden-band", t)() >= RULES.worldActive.campShare) {
      // a Hidden camp: the band passes by without seeing it, and does not look again for a while
      st.band.cooldown = t + RULES.perk.quietMinutes;
      emit(st, events, { k: "campunseen", a: st.band.id });
    } else if (nightAt(t) && partyHasPerk(st, "quiet_feet") && rng(st.seed, "quiet", t)() < RULES.perk.quietChance) {
      st.band.cooldown = t + RULES.perk.quietMinutes;
      emit(st, events, { k: "slipped", a: st.band.id });
    } else if (standingTier(factionStanding(st, "band")) >= RULES.standing.passTier) {
      // an allied band lets the party by (pass P06): no pause, a word in the log
      st.band.cooldown = t + RULES.standing.wavedHours * 60;
      emit(st, events, { k: "waved", a: st.band.id });
    } else {
      p.rest = null;
      st.pause = { kind: "band", t };
      st.band.met = clamp(num(st.band.met) + 1, 0, 1e6); // how often the party has met the band: voice tells the model, so no past is invented
      emit(st, events, { k: "band", a: st.band.id });
      return;
    }
  }
  // a roadside event, at most once per walked hour
  if (t % 60 === 0) {
    if (p.rest && p.rest.kind === "camp") {
      const d = dangerAt(st, grid, p.at[0], p.at[1]);
      const base = RULES.danger[d] * RULES.campDanger * (fxOn(st, "hidden_camp") ? RULES.worldActive.campShare : 1), roll = rng(st.seed, "camp", t)();
      if (roll < base * campFx(p).danger) {
        p.rest = null;
        st.pause = roadFoe(st, grid, t, "camp", 3 + d);
        emit(st, events, { k: st.pause.kind });
      } else if (roll < base) {
        // the same roll without the watch would have brought the visitors: a posted watch saw them and the camp lay still
        // (the watch report is a real event, from the camp's own stream, so nothing else moves)
        emit(st, events, { k: "watchsaw" });
      }
    }
    // walking inside the circle of a taken hunt may meet what it asks for, in place of the road's roll
    if (p.walked >= 30 && !rest && !st.pause && !(moving && (huntMeet(st, grid, events, t) || roamMeet(st, grid, events, t)))) {
      const r = rng(st.seed, "road", t);
      const d = dangerAt(st, grid, p.at[0], p.at[1]);
      if (moving && r() < roadChance(st, grid, t - S)) {
        const fame = fameFx(st); // the better known the hero, the more people come instead of foes (pass P31); not for an ill name
        if (r() < 0.7 - fame.foeLess) {
          const strength = 3 + d + (r() < 0.3 ? 1 : 0);
          st.pause = roadFoe(st, grid, t, "road", strength);
          emit(st, events, { k: st.pause.kind });
        } else if (st.questAt == null || t - st.questAt >= RULES.questGap) {
          // a text quest instead of a traveller, at most once per rolling day; the time is kept when it is offered, so a
          // refusal or a reload does not bring another one sooner
          st.questAt = t;
          // assembled from blocks: the page asks voice for the stranger and the trouble (`premise`)
          st.pause = { kind: "quest", t, id: `q${t}`, frame: "gen", entry: questEntry(st, `q${t}`) };
          emit(st, events, { k: "questoffer" });
        } else {
          const tsex = pick(rng(st.seed, "trav-sex", t), ["f", "m"]);
          const tp = { id: freePersonId(st), name: freeName(rng(st.seed, "trav", t), "human", st.lang, tsex, everyName(st), st.people.length + 1), sex: tsex, role: "traveller", place: null, faction: "folk", traits: [pick(r, TRAITS), pick(r, TRAITS)], ties: [], level: "stub", met: false };
          tp.soul = rollSoul(st.seed, tp);
          tp.bond = bondFrom(tp.soul);
          if (rng(st.seed, "sought", t)() < fame.sought) tp.sought = 1; // came looking for the hero
          st.people.push(tp);
          st.pause = { kind: "traveller", t, person: tp.id };
          emit(st, events, { k: "traveller", a: tp.id });
        }
      }
    }
    p.walked = 0;
  }
}
// An hour of walking inside a taken hunt's circle: a seeded chance of one to three of its foes. True when it made a pause.
function huntMeet(st, grid, events, t) {
  const p = st.party, B = RULES.board;
  const c = st.guild.board.find((x) => x.kind === "hunt" && x.taken && !x.done && x.area && x.foe && Math.hypot(p.at[0] - x.area.x, p.at[1] - x.area.y) <= x.area.r);
  if (!c || rng(st.seed, "hunt", t)() >= B.huntChance) return false;
  const r = rng(st.seed, "hunt-group", t);
  let roll = r() * B.huntCounts.reduce((a, b) => a + b, 0);
  const count = 1 + B.huntCounts.findIndex((n) => (roll -= n) < 0);
  st.pause = { kind: "beasts", t, strength: c.foe.strength, terrain: terrainAt(grid, p.at[0], p.at[1]), family: c.foe.family, count: Math.min(3, count), hunt: c.id };
  emit(st, events, { k: "beasts" });
  return true;
}
// Whose sheet a lesson goes to: the hero's, or a companion's. A companion learns only what their own sheet holds.
function pupilOf(st, who) {
  if (who === "hero") return { sheet: st.party.sheet, p: null };
  const p = mateRecord(st, who);
  return p ? { sheet: p.fighter.sheet || startSheet(p), p } : null;
}
/** What the guild's trainer offers in a skill, or null; `here`: the party stands in the guild town. */
export function trainOffer(st, skill, who = "hero") {
  const pupil = SKILL_READY[skill] ? pupilOf(st, who) : null;
  if (!pupil || (pupil.p && !pupil.sheet.skills?.[skill])) return null;
  const rank = skillRank(pupil.sheet, skill);
  if (rank >= RULES.sheet.trainMax) return null;
  const next = rank + 1;
  return { next, price: next * RULES.sheet.trainCoins, days: next * RULES.sheet.trainDays, here: atGuild(st) };
}
// Train at the guild. Simulate time on a copy so an unexpected interruption cannot charge for an unfinished lesson.
export function trainSkill(st, grid, skill, who = "hero") {
  if (st.dead) return { ok: false, error: "dead" };
  if (!SKILL_READY[skill]) return { ok: false, error: "bad skill" };
  const pupil = pupilOf(st, who);
  if (!pupil) return { ok: false, error: "no_one" };
  if (pupil.p && !pupil.sheet.skills?.[skill]) return { ok: false, error: "bad skill" };
  if (st.pause) return { ok: false, error: "paused_by_event" };
  if (st.party.path.length || st.party.dest || st.party.rest) return { ok: false, error: "busy" };
  if (!atGuild(st)) return { ok: false, error: "not_here" };
  const rank = skillRank(pupil.sheet, skill);
  if (rank >= RULES.sheet.trainMax) return { ok: false, error: "at max" };
  const next = rank + 1, price = next * RULES.sheet.trainCoins, minutes = next * RULES.sheet.trainDays * 1440;
  if (st.party.purse < price) return { ok: false, error: "no_coins" };
  const copy = JSON.parse(JSON.stringify(st));
  money(copy, "out", "training", price);
  const events = [];
  let left = minutes;
  while (left > 0) {
    const out = advance(copy, grid, Math.min(left, RULES.maxAdvance));
    events.push(...out.events);
    left -= out.used;
    if (out.pause || out.used === 0) return { ok: false, error: "training_interrupted" };
  }
  // one who left while the days passed is not charged for
  const mate = pupil.p ? mateRecord(copy, who) : null;
  if (pupil.p && !mate) return { ok: false, error: "training_interrupted" };
  const sh = mate ? ensureGrowth(mate).sheet : copy.party.sheet;
  const x = sh.skills[skill] || (sh.skills[skill] = { rank: 0, marks: 0 });
  x.rank = Math.max(x.rank, next);
  emit(copy, events, mate ? { k: "mateskill", a: mate.id, b: skill, n: x.rank } : { k: "skillup", a: skill, n: x.rank });
  for (const k of Object.keys(st)) delete st[k];
  Object.assign(st, copy);
  return { ok: true, events, price, minutes };
}
// Move the world by whole substeps (at most RULES.maxAdvance minutes). Stops early at an event that needs the
// player: `st.pause` is then set and `advance` does nothing until `resolve` clears it.
// `out.walkEnded` is set when the party's walk ended in this call (it reached its destination or got stuck). With
// `opts.stopWhenWalkEnds` the call also stops on that substep, so the page's clock can halt where the party stands
// rather than run on past the arrival; the simulator and the catch-up leave it off.
// `out.restEnded` is set the same way when a camp or an inn night ran out in this call; `opts.stopWhenRestEnds` stops
// on that substep, so the page's clock halts when the party wakes.
export function advance(st, grid, minutes, opts) {
  const out = { events: [], used: 0, pause: st.pause || null, walkEnded: false, restEnded: false };
  if (st.pause || st.dead) return out;
  ensureDm(st);
  ensureEcon(st, grid); // a world from before the economy gets one built from its places and people
  openBuiltRoads(st, grid, out.events); // a road the party paid for stands from its day
  ensureLairs(st, grid);
  ensureSites(st, grid);
  accountMeetings(st, out.events);
  updateFame(st, out.events);
  const steps = Math.floor(Math.min(Math.max(0, num(minutes)), RULES.maxAdvance) / RULES.substep);
  for (let i = 0; i < steps; i++) {
    const walking = !!st.party.dest;
    const resting = !!st.party.rest;
    stepOnce(st, grid, out.events);
    out.used += RULES.substep;
    if (walking && !st.party.dest) out.walkEnded = true;
    if (resting && !st.party.rest) out.restEnded = true;
    if (st.pause) {
      out.pause = st.pause;
      break;
    }
    if (out.walkEnded && opts && opts.stopWhenWalkEnds) break;
    if (out.restEnded && opts && opts.stopWhenRestEnds) break;
  }
  return out;
}

// ---------- plain words: events, places, people, talk, encounters ----------
// Copy of pluralForm from src/lib/plural.ts: plugins cannot import.
// Two forms are English one and other; three are Ukrainian one (1, 21), few (2 to 4, 22 to 24) and many.
function pluralForm(n, forms) {
  const a = Math.abs(num(n));
  if (forms.length < 3) return a === 1 ? forms[0] : forms[forms.length - 1];
  if (a % 10 === 1 && a % 100 !== 11) return forms[0];
  if (a % 10 >= 2 && a % 10 <= 4 && (a % 100 < 12 || a % 100 > 14)) return forms[1];
  return forms[2];
}
const coinsEn = (n) => `${n} ${pluralForm(n, ["coin", "coins"])}`;
const coinsUk = (n) => `${n} ${pluralForm(n, ["монета", "монети", "монет"])}`;
// Where an odd job is worked (`RULES.work.jobs`), for the log line.
const WORK_WHERE = {
  en: { smith: "at the smithy", merchant: "for a merchant", innkeeper: "at the inn", priest: "at the shrine, tending the sick", porter: "hauling loads" },
  uk: { smith: "у кузні", merchant: "у крамаря", innkeeper: "у заїзді", priest: "при святині, доглядаючи хворих", porter: "носієм вантажів" },
};
const EV = {
  en: {
    start: (s, e) => `A new life begins in ${nameOf(s, e.a)}.`,
    mategot: (s, e) => `${nameOf(s, e.a)} joins you.`,
    mateleft: (s, e) => `${nameOf(s, e.a)} ${({ done: "takes their share and goes: the job is done", away: "will not wander any longer and leaves", unpaid: "was not paid and leaves", parted: "goes their own way" })[e.b] || "leaves"}.`,
    mateshare: (s, e) => `${nameOf(s, e.a)}'s share: ${coinsEn(e.n)}.`,
    matepaid: (s, e) => `Wage for ${nameOf(s, e.a)}: ${coinsEn(e.n)}.`,
    mateowed: (s, e) => `${nameOf(s, e.a)} is owed ${coinsEn(e.n)} and will not wait long.`,
    matewarn: (s, e) => `${nameOf(s, e.a)} is tired of the wilds and talks of leaving.`,
    injured: (s, e) => `${e.a === "hero" ? "You are" : `${nameOf(s, e.a)} is`} ${({ light: "lightly", serious: "seriously", grave: "gravely" })[e.b] || ""} injured: ${ATTR_EN[e.c] || e.c} −${e.n} until it heals${e.b === "grave" ? ", and it will not heal until someone treats it" : ""}.`,
    treated: (s, e) => `${e.a === "hero" ? "Your" : `${nameOf(s, e.a)}'s`} injury is treated: it is ${e.b} now and heals faster.`,
    healed: (s, e) => `${e.a === "hero" ? "Your" : `${nameOf(s, e.a)}'s`} injury has healed (${ATTR_EN[e.c] || e.c}).`,
    scarred: (s, e) => `${e.a === "hero" ? "Your" : `${nameOf(s, e.a)}'s`} injury has healed, but it left a scar: ${ATTR_EN[e.c] || e.c} −1 for good.`,
    matewants: (s, e) => `${nameOf(s, e.a)} would like to stay with you.`,
    title: (s, e) => (e.a === "hero" ? `You are called ${titleName(e.b, "en")} now.` : `${nameOf(s, e.a)} is called ${titleName(e.b, "en")} now.`),
    titlelost: (s, e) => (e.a === "hero" ? `Nobody calls you ${titleName(e.b, "en")} any more.` : `Nobody calls ${nameOf(s, e.a)} ${titleName(e.b, "en")} any more.`),
    repute: (s, e) => (num(e.n) < 0 ? "Word of you turns ill: people trust you less, and prices rise for you." : "The ill talk of you dies down."),
    fame: (s, e) => (num(e.n) < 0 ? `Talk of you fades. Fame: ${fameWord(FAME_TIERS.indexOf(e.a), "en")}.` : `Word of you spreads. Fame: ${fameWord(FAME_TIERS.indexOf(e.a), "en")}.${e.b ? ` People call you ${nickPhrase(s, "en", e.b)}.` : ""}`),
    nick: (s, e) => `People call you ${nickPhrase(s, "en", e.b)} now.`,
    matejoined: (s, e) => `${nameOf(s, e.a)} stays with you for good.`,
    matesaidno: (s, e) => `${nameOf(s, e.a)} is not ready to stay.`,
    mateup: (s, e) => `${nameOf(s, e.a)} reaches level ${e.n}.`,
    mateskill: (s, e) => `${nameOf(s, e.a)}: ${SKILL_NAMES[e.b]?.en || "a skill"} improved to rank ${e.n}.`,
    mategear: (s, e) => `No room in the bag: ${nameOf(s, e.a)} takes some of the gear along.`,
    mateused: (s, e) => `${nameOf(s, e.a)} uses ${itemTitle(e.b, e.c, "en")} (+${e.n} health).`,
    folkhelped: (s, e) => `You helped ${nameOf(s, e.a)}; they will remember it.`,
    folklet: (s, e) => `You left ${nameOf(s, e.a)} to manage alone.`,
    jobtaken: (s, e) => `You took ${nameOf(s, e.a)}'s errand: ${nameOf(s, e.b)} is waiting.`,
    jobdone: (s, e) => `${nameOf(s, e.a)}'s errand is done${e.n > 0 ? `: +${coinsEn(e.n)}` : ""}.`,
    joblost: (s, e) => `${nameOf(s, e.a)}'s errand came to nothing.`,
    jobexpired: (s, e) => `You did not make ${nameOf(s, e.a)}'s errand in time.`,
    jobdropped: (s, e) => `You gave up ${nameOf(s, e.a)}'s errand.`,
    jobback: (s, e) => `Done. Now back to ${nameOf(s, e.a)} with the news.`,
    jobbetrayed: (s, e) => `You kept the gain of ${nameOf(s, e.a)}'s errand for yourselves. It will not be forgotten.`,
    offended: (s, e) => `Offended, they ended the talk: ${nameOf(s, e.a)}.`,
    lovers: (s, e) => `You and ${nameOf(s, e.a)} are together now.`,
    notyet: (s, e) => `${nameOf(s, e.a)} is not ready for that yet.`,
    jealous: (s, e) => `${nameOf(s, e.a)} saw you with ${nameOf(s, e.b)} and did not like it.`,
    parted: (s, e) => `You ended it with ${nameOf(s, e.a)}.`,
    gave: (s, e) => `You gave ${nameOf(s, e.a)} ${itemName(e.b, "en").toLowerCase()}: ${({ liked: "much to their taste", disliked: "not to their taste" })[e.c] || "they thank you"}.`,
    found: (s, e) => `Found: ${nameOf(s, e.a)}.`,
    lairfound: (s, e) => { const l = lairById(s, e.a); return l && l.foe.kind === "robbers" ? "You spot a robbers' hideout." : "You spot a lair."; },
    lairdone: (s, e) => `The lair is cleared: the stash holds ${coinsEn(e.n)}.`,
    lairraid: (s, e) => `Raiders from a lair hit ${nameOf(s, e.a)}.`,
    sortiedown: () => "The raiders from the lair are beaten.",
    lairswept: () => "A lord's men cleared out a lair you had marked.",
    lairtaken: (s, e) => `${((companyById(s, e.a) || {}).name || "another company").replace(/^./, (c) => c.toUpperCase())} cleared out a lair you had marked.`,
    sitefound: (s, e) => `You come upon a spot worth a look: ${(siteById(s, e.a) || {}).name || "a ruin"}.`,
    sitedone: (s, e) => `You searched: ${(siteById(s, e.a) || {}).name || "the spot"}.`,
    tended: (s, e) => `The keepers of ${(siteById(s, e.a) || {}).name || "the shrine"} know a novice when they see one: they tend your wounds.`,
    waylaid: (s, e) => ({ caravan: "A caravan was set upon on the road.", villagers: "Villagers were set upon in the fields.", pilgrim: "A traveller was set upon on the road." })[e.a] || "Someone was set upon on the road.",
    rescued: () => "You drove the attackers off; they thank you.",
    arrive: (s, e) => `Arrived at ${nameOf(s, e.a)}.`,
    raid: (s, e) => `Raiders hit ${nameOf(s, e.a)}.`,
    skillup: (s, e) => `${SKILL_NAMES[e.a]?.en || "Skill"} improved to rank ${e.n}.`,
    raidnight: (s, e) => `Raiders reach ${nameOf(s, e.a)} while you sleep.`,
    slipped: (s) => `You slip past ${s.band.name} in the dark.`,
    perkused: (s, e) => ({
      read_the_land: () => `You read the land ahead: ${["it looks quiet", "some danger", "dangerous", "deadly"][clamp(e.n, 0, 3)]}.`,
      forced_march: () => "You set a forced march: a day at a harder pace, then rest.",
      hidden_camp: () => "You pick a hidden spot for tonight's camp.",
      live_off_the_land: () => "You live off the land: no living bill this week.",
      name_your_price: () => "You name your price: the next contract pays more.",
      vanish: () => `You cover your tracks: ${s.band.name} lose your trail for a day.`,
      recall: () => (e.b && (placeById(s, e.b) || personById(s, e.b)) ? `Something comes back to you about ${nameOf(s, e.b)}.` : "Something you once heard comes back to you."),
    })[e.a]?.() || "You use a skill.",
    marchend: () => "The forced march is over: the party is worn out.",
    campunseen: (s) => `${s.band.name} pass close by and never find your camp.`,
    waved: (s) => `${s.band.name} know you and wave the party through.`,
    thanks: (s, e) => `${nameOf(s, e.a)} thanks you: +${coinsEn(e.n)}.`,
    died: () => "Your party has fallen.",
    restart: (s, e) => `A new party sets out from ${nameOf(s, e.a)}.`,
    hid: (s, e) => (e.n ? `You hide while ${nameOf(s, e.a)} is raided, and lose ${coinsEn(e.n)}.` : `You hide while ${nameOf(s, e.a)} is raided.`),
    band: (s) => `You meet ${s.band.name}.`,
    beasts: () => "Beasts on the road.",
    robbers: () => "Robbers on the road.",
    traveller: (s, e) => `You meet a traveller, ${nameOf(s, e.a)}.`,
    questoffer: () => "Something on the road asks for a choice.",
    questdone: (s, e) => `A matter on the road is behind you${e.n > 0 ? `: +${coinsEn(e.n)}` : e.n < 0 ? `: -${coinsEn(-e.n)}` : ""}.`,
    done: () => "Contract completed; collect the pay at the guild.",
    contractpay: (s, e) => `Contract pay: +${coinsEn(e.n)}.`,
    refused: () => "The client refuses to pay; choose how to respond.",
    debtpaid: (s, e) => `An IOU is paid: +${coinsEn(e.n)}.`,
    debtdefault: () => "An IOU has been defaulted on.",
    debtleft: () => "You accept an IOU for the disputed payment.",
    presslost: () => "The dispute ends without payment.",
    livingpaid: (s, e) => `Living costs: ${coinsEn(e.n)}.`,
    livingwarn: (s, e) => `Living costs are due in two days: ${coinsEn(e.n)} needed.`,
    livingdrop: (s, e) => `Your living standard falls to ${e.a}.`,
    expired: () => "A contract ran out of time.",
    stuck: () => "The way is blocked.",
    level: (s, e) => `Level ${e.a} reached.`,
    rank: (s, e) => `Rank ${e.a} reached.`,
    camped: () => "You make camp.",
    tired: (s, e) => `The party is tired: ${e.n}% of its strength is left. Time to think of a camp.`,
    watchsaw: () => "The watch saw something move in the dark. The camp lay still until it passed.",
    spent: () => "The party is spent. The march is slow and the road is more dangerous. Make camp.",
    overmarch: (s, e) => `The party marches on past its strength (-${e.n}%). The companions trust you less.`,
    collapsed: () => "No one can take another step. The party stops until it has rested.",
    hungry: (s, e) => (e.b === "rations" ? "The rations ran out: not everyone ate today. The party is hungry." : "Nobody has eaten properly for a day. The party is hungry."),
    rations: (s, e) => `You buy ${e.b} ${pluralForm(num(e.b), ["ration", "rations"])} for the road: ${coinsEn(e.n)}.`,
    work: (s, e) => `${e.c === "ask" ? "You ask for more and work" : "You work"} a stint ${WORK_WHERE.en[e.a] || "in town"}${e.b === "miss" ? ", and get nothing for it." : `: +${coinsEn(e.n)}.`}`,
    rationslow: (s, e) => (num(e.n) > 0 ? `The rations will last ${e.n} more ${pluralForm(e.n, ["day", "days"])}.` : "The rations will not last another day."),
    supper: (s, e) => (e.a === "provisions" ? "The party eats its provisions." : e.a === "hunt" ? (e.b === "1" ? "The hunt brought game: there is supper." : "The hunt found nothing: the party goes to sleep hungry.") : "Nobody cooks tonight."),
    stew: () => "The pot gives a hot stew.",
    woke: () => "You finish resting.",
    lodged: (s, e) => `You rest at the inn: ${coinsEn(e.n)}.`,
    bathed: (s, e) => `You wash and rest a while: ${coinsEn(e.n)}.`,
    lotsbought: (s, e) => `You buy ${lotWords(e.a, num(e.c), "en")} in ${nameOf(s, e.b)} for ${coinsEn(e.n)}.`,
    lotssold: (s, e) => `You sell ${lotWords(e.a, num(e.c), "en")} in ${nameOf(s, e.b)} for ${coinsEn(e.n)}.`,
    taxcollected: (s, e) => `The dues of ${nameOf(s, e.a)} go to its lord: ${coinsEn(e.n)}.`,
    stakepaid: (s, e) => `Your stakes in the province bring in ${coinsEn(e.n)}.`,
    stakelost: (s, e) => `A caravan you hold a share in was set upon: ${coinsEn(e.n)} of your share are gone.`,
    workfunded: (s, e) => `You fund ${econWorkName(e.b, "en")} in ${nameOf(s, e.a)} for ${coinsEn(e.n)}.`,
    sharebought: (s, e) => `You put ${coinsEn(e.n)} into the caravan between ${nameOf(s, e.a)} and ${nameOf(s, e.b)}.`,
    sharesold: (s, e) => `You take your share out of the caravan between ${nameOf(s, e.a)} and ${nameOf(s, e.b)}: ${coinsEn(e.n)}.`,
    plotbought: (s, e) => `You buy a plot in ${nameOf(s, e.a)} for ${coinsEn(e.n)}.`,
    plotsold: (s, e) => `You sell your plot in ${nameOf(s, e.a)} for ${coinsEn(e.n)}.`,
    plotbuilt: (s, e) => `You put up ${plotBuildName(e.b, "en")} on your plot in ${nameOf(s, e.a)} for ${coinsEn(e.n)}.`,
    stored: (s, e) => `You leave ${lotWords(e.b, num(e.n), "en")} in your store in ${nameOf(s, e.a)}.`,
    storetaken: (s, e) => `You load ${lotWords(e.b, num(e.n), "en")} from your store in ${nameOf(s, e.a)}.`,
    slepthome: (s, e) => `You sleep in your own house in ${nameOf(s, e.a)}.`,
    roadbegun: (s, e) => `You pay ${coinsEn(e.n)} to clear a road from ${nameOf(s, e.a)} to ${nameOf(s, e.b)}.`,
    roadopened: (s, e) => `The road from ${nameOf(s, e.a)} to ${nameOf(s, e.b)} is open.`,
    fairopen: (s, e) => `The fair opens in ${nameOf(s, e.a)}.`,
    duespaid: (s, e) => `You pay what ${nameOf(s, e.a)} owes its lord: ${coinsEn(e.n)}.`,
    fedplace: (s, e) => `${nameOf(s, e.a)} will remember the bread you brought in a hungry time.`,
    cartbought: (s, e) => `You buy a cart in ${nameOf(s, e.a)} for ${coinsEn(e.n)}.`,
    cartsold: (s, e) => `You sell the cart in ${nameOf(s, e.a)} for ${coinsEn(e.n)}.`,
    cargolost: (s, e) => `The robbers take ${e.n === 1 ? "one lot" : `${e.n} lots`} of goods from the cart.`,
    downed: (s, e) => `You are carried to ${nameOf(s, e.a)}, beaten.`,
    paid: (s, e) => `You paid ${coinsEn(e.n)}.`,
    fled: () => "You slip away.",
    itemgot: (s, e) => (e.a ? `You received: ${itemTitle(e.a, e.b, "en", e.c)}.` : "You received an unidentified item."),
    trapped: (s, e) => `A trap in ${nameOf(s, e.a)} hurts you.`,
    springed: (s, e) => `A spring in ${nameOf(s, e.a)} eases your wounds.`,
    dungloot: (s, e) => `In ${nameOf(s, e.a)}: ${e.n ? coinsEn(e.n) : "no coins"}${Number(e.b) ? `, ${e.b} ${Number(e.b) === 1 ? "thing" : "things"}` : ""}.`,
    dungclear: (s, e) => `${nameOf(s, e.a)} is cleared${e.n ? `: +${coinsEn(e.n)}` : ""}.`,
    dungdown: (s, e) => `You go down to floor ${e.n} of ${nameOf(s, e.a)}.`,
    itemsold: (s, e) => `No room for it; sold: ${itemTitle(e.a, e.b, "en", e.c)}, +${coinsEn(e.n)}.`,
    sold: (s, e) => `Sold: ${itemTitle(e.a, e.b, "en", e.c)}, +${coinsEn(e.n)}.`,
    bought: (s, e) => `Bought: ${itemTitle(e.a, e.b, "en", e.c)}, -${coinsEn(e.n)}.`,
    worn: (s, e) => `${e.d === "hero" ? "Your" : `${nameOf(s, e.d)}'s`} ${e.a ? itemTitle(e.a, e.b, "en", e.c) : "gear"} is badly worn: a smith can mend it.`,
    broke: (s, e) => `${e.d === "hero" ? "Your" : `${nameOf(s, e.d)}'s`} ${e.a ? itemTitle(e.a, e.b, "en", e.c) : "gear"} is broken and gives nothing until a smith mends it.`,
    repaired: (s, e) => `The smith mends ${e.b === "1" ? "a piece" : `${e.b} pieces`}, -${coinsEn(e.n)}.`,
    healerpaid: (s, e) => `The healer is paid, -${coinsEn(e.n)}.`,
    whetbought: (s, e) => `You buy a whetstone for the camp, -${coinsEn(e.n)}.`,
    sharpened: (s, e) => `By morning the weapons at the whetstone are sharper: +${e.n} to their condition.`,
    equip: (s, e) => `Put on: ${itemTitle(e.a, e.b, "en", e.c)}.`,
    unequip: (s, e) => (e.a ? `Put away: ${itemTitle(e.a, e.b, "en", e.c)}.` : "Put away an unidentified item."),
    belted: (s, e) => `On the belt: ${itemTitle(e.a, e.b, "en", e.c)}.`,
    discard: (s, e) => (e.a ? `Thrown away: ${itemTitle(e.a, e.b, "en", e.c)}.` : "Thrown away an unidentified item."),
    itemlost: (s, e) => (e.a ? `Lost on the way: ${itemTitle(e.a, e.b, "en", e.c)}.` : "An unidentified item was lost on the way."),
    used: (s, e) => `Used: ${itemTitle(e.a, e.b, "en", e.c)} (+${e.n} health).`,
    fight: (s, e) => ({ miss: "You lose the fight.", nobut: "A bad fight; you get away.", yesbut: "You win, at a price.", full: "A clean win." })[e.b] || "A fight.",
  },
  uk: {
    start: (s, e) => `Нове життя починається: ${nameOf(s, e.a)}.`,
    mategot: (s, e) => `У загоні новий боєць: ${nameOf(s, e.a)}.`,
    mateleft: (s, e) => `${({ done: "Справу зроблено, частку отримано, і загін покидає", away: "Набридло блукати, і загін покидає", unpaid: "Без платні загін покидає", parted: "Далі своєю дорогою йде" })[e.b] || "Загін покидає"}: ${nameOf(s, e.a)}.`,
    mateshare: (s, e) => `Частка (${nameOf(s, e.a)}): ${coinsUk(e.n)}.`,
    matepaid: (s, e) => `Платня (${nameOf(s, e.a)}): ${coinsUk(e.n)}.`,
    mateowed: (s, e) => `Борг по платні (${nameOf(s, e.a)}): ${coinsUk(e.n)}. Довго чекати не будуть.`,
    matewarn: (s, e) => `Супутник втомився від бездоріжжя й говорить про відхід: ${nameOf(s, e.a)}.`,
    injured: (s, e) => `${e.a === "hero" ? "Вас поранено" : `Поранено (${nameOf(s, e.a)})`}. Травма ${({ light: "легка", serious: "тяжка", grave: "небезпечна" })[e.b] || ""}: ${ATTR_UK[e.c] || e.c} −${e.n}, доки не загоїться${e.b === "grave" ? "; без лікування вона не гоїться" : ""}.`,
    treated: (s, e) => `${e.a === "hero" ? "Вашу травму" : `Травму (${nameOf(s, e.a)})`} оброблено: тепер вона ${({ light: "легка", serious: "тяжка", grave: "небезпечна" })[e.b] || ""} і гоїться швидше.`,
    healed: (s, e) => `${e.a === "hero" ? "Ваша травма" : `Травма (${nameOf(s, e.a)})`} загоїлася (${ATTR_UK[e.c] || e.c}).`,
    scarred: (s, e) => `${e.a === "hero" ? "Ваша травма" : `Травма (${nameOf(s, e.a)})`} загоїлася, але лишила шрам: ${ATTR_UK[e.c] || e.c} −1 назавжди.`,
    matewants: (s, e) => `Хоче залишитися з вами: ${nameOf(s, e.a)}.`,
    title: (s, e) => (e.a === "hero" ? `Тепер вас звуть так: ${titleName(e.b, "uk")}.` : `Нове звання (${nameOf(s, e.a)}): ${titleName(e.b, "uk")}.`),
    titlelost: (s, e) => (e.a === "hero" ? `Вас більше не звуть так: ${titleName(e.b, "uk")}.` : `Звання більше нема (${nameOf(s, e.a)}): ${titleName(e.b, "uk")}.`),
    repute: (s, e) => (num(e.n) < 0 ? "Про вас пішла лиха слава: вам менше вірять, і ціни для вас ростуть." : "Лихі розмови про вас стихають."),
    fame: (s, e) => (num(e.n) < 0 ? `Про вас говорять дедалі менше. Слава: ${fameWord(FAME_TIERS.indexOf(e.a), "uk")}.` : `Про вас пішла слава. Слава: ${fameWord(FAME_TIERS.indexOf(e.a), "uk")}.${e.b ? ` Люди звуть вас ${nickPhrase(s, "uk", e.b)}.` : ""}`),
    nick: (s, e) => `Тепер люди звуть вас ${nickPhrase(s, "uk", e.b)}.`,
    matejoined: (s, e) => `Тепер із вами назовсім: ${nameOf(s, e.a)}.`,
    matesaidno: (s, e) => `Поки не готові залишитися: ${nameOf(s, e.a)}.`,
    mateup: (s, e) => `${nameOf(s, e.a)}: новий рівень ${e.n}.`,
    mateskill: (s, e) => `${nameOf(s, e.a)}: ${SKILL_NAMES[e.b]?.uk || "навичка"}, рівень ${e.n}.`,
    mategear: (s, e) => `У торбі немає місця: ${nameOf(s, e.a)} забирає частину речей із собою.`,
    mateused: (s, e) => `${nameOf(s, e.a)}: у діло пішло «${itemTitle(e.b, e.c, "uk")}» (+${e.n} здоров'я).`,
    folkhelped: (s, e) => `Допомогу не забудуть: ${nameOf(s, e.a)}.`,
    folklet: (s, e) => `Без допомоги: ${nameOf(s, e.a)}.`,
    jobtaken: (s, e) => `Ви взяли доручення від ${nameOf(s, e.a)}: на вас чекають у ${nameOf(s, e.b)}.`,
    jobdone: (s, e) => `Доручення від ${nameOf(s, e.a)} виконано${e.n > 0 ? `: +${coinsUk(e.n)}` : ""}.`,
    joblost: (s, e) => `Доручення від ${nameOf(s, e.a)} закінчилося нічим.`,
    jobexpired: (s, e) => `Ви не встигли з дорученням від ${nameOf(s, e.a)}.`,
    jobdropped: (s, e) => `Ви відмовилися від доручення ${nameOf(s, e.a)}.`,
    jobback: (s, e) => `Зроблено. Тепер назад до ${nameOf(s, e.a)} з новиною.`,
    jobbetrayed: (s, e) => `Ви забрали собі вигоду з доручення від ${nameOf(s, e.a)}. Цього не забудуть.`,
    offended: (s, e) => `Розмову обірвано, ви образили: ${nameOf(s, e.a)}.`,
    lovers: (s, e) => `Тепер ви разом: ${nameOf(s, e.a)}.`,
    notyet: (s, e) => `${nameOf(s, e.a)} ще не готові до цього.`,
    jealous: (s, e) => `${nameOf(s, e.a)} бачить вас із ${nameOf(s, e.b)}, і це їм не до душі.`,
    parted: (s, e) => `Ви розійшлися: ${nameOf(s, e.a)}.`,
    gave: (s, e) => `${nameOf(s, e.a)} отримує подарунок: ${itemName(e.b, "uk").toLowerCase()}, ${({ liked: "дуже до смаку", disliked: "не до смаку" })[e.c] || "з подякою"}.`,
    found: (s, e) => `Знайдено: ${nameOf(s, e.a)}.`,
    lairfound: (s, e) => { const l = lairById(s, e.a); return l && l.foe.kind === "robbers" ? "Ви помітили криївку розбійників." : "Ви помітили лігво."; },
    lairdone: (s, e) => `Лігво зачищено: у сховку ${coinsUk(e.n)}.`,
    lairraid: (s, e) => `Загін із лігва напав: ${nameOf(s, e.a)}.`,
    sortiedown: () => "Загін із лігва розбито.",
    lairswept: () => "Люди лорда зачистили позначене вами лігво.",
    lairtaken: (s, e) => `Інший загін${(companyById(s, e.a) || {}).name ? ` («${companyById(s, e.a).name}»)` : ""} зачистив позначене вами лігво.`,
    sitefound: (s, e) => `Вам трапилося місце, яке варто оглянути: ${(siteById(s, e.a) || {}).name || "руїна"}.`,
    sitedone: (s, e) => `Оглянуто: ${(siteById(s, e.a) || {}).name || "місце"}.`,
    tended: (s, e) => `Доглядачі місця «${(siteById(s, e.a) || {}).name || "святилище"}» впізнають послушника й перев'язують ваші рани.`,
    waylaid: (s, e) => ({ caravan: "На караван напали в дорозі.", villagers: "На селян напали в полі.", pilgrim: "На мандрівника напали в дорозі." })[e.a] || "На когось напали в дорозі.",
    rescued: () => "Нападників відігнано, вам дякують.",
    arrive: (s, e) => `Прибуття: ${nameOf(s, e.a)}.`,
    raid: (s, e) => `Розбійники напали: ${nameOf(s, e.a)}.`,
    skillup: (s, e) => `${SKILL_NAMES[e.a]?.uk || "Навичка"}: рівень ${e.n}.`,
    raidnight: (s, e) => `Розбійники прийшли, поки ви спали: ${nameOf(s, e.a)}.`,
    slipped: (s) => `У темряві ви прослизнули повз: ${s.band.name}.`,
    perkused: (s, e) => ({
      read_the_land: () => `Ви читаєте місцевість попереду: ${["усе спокійно", "є небезпека", "небезпечно", "смертельно небезпечно"][clamp(e.n, 0, 3)]}.`,
      forced_march: () => "Ви рушаєте форсованим маршем: день у важчому темпі, потім відпочинок.",
      hidden_camp: () => "Ви обираєте приховане місце для нічного табору.",
      live_off_the_land: () => "Ви живете з землі: цього тижня без витрат на життя.",
      name_your_price: () => "Ви назвали свою ціну: наступний контракт заплатить більше.",
      vanish: () => `Ви замітаєте сліди: ${s.band.name} на день втрачають ваш слід.`,
      recall: () => (e.b && (placeById(s, e.b) || personById(s, e.b)) ? `Ви дещо пригадали: ${nameOf(s, e.b)}.` : "Вам пригадалося дещо колись почуте."),
    })[e.a]?.() || "Ви застосували навичку.",
    marchend: () => "Форсований марш скінчився: загін вибився з сил.",
    campunseen: (s) => `Ваш табір не помітили, хоч пройшли зовсім поруч: ${s.band.name}.`,
    waved: (s) => `${s.band.name} знають вас і пропускають загін.`,
    thanks: (s, e) => `${nameOf(s, e.a)} дякує: +${coinsUk(e.n)}.`,
    died: () => "Ваш загін загинув.",
    restart: (s, e) => `Новий загін вирушає з: ${nameOf(s, e.a)}.`,
    hid: (s, e) => (e.n ? `Ви сховалися, поки грабували: ${nameOf(s, e.a)}, і втратили ${coinsUk(e.n)}.` : `Ви сховалися, поки грабували: ${nameOf(s, e.a)}.`),
    band: (s) => `Зустріч: ${s.band.name}.`,
    beasts: () => "Звірі на дорозі.",
    robbers: () => "Розбійники на дорозі.",
    traveller: (s, e) => `Ви зустріли мандрівника: ${nameOf(s, e.a)}.`,
    questoffer: () => "Дорога ставить вас перед вибором.",
    questdone: (s, e) => `Пригода в дорозі позаду${e.n > 0 ? `: +${coinsUk(e.n)}` : e.n < 0 ? `: -${coinsUk(-e.n)}` : ""}.`,
    done: () => "Контракт виконано; заберіть оплату в гільдії.",
    contractpay: (s, e) => `Оплата контракту: +${coinsUk(e.n)}.`,
    refused: () => "Замовник відмовляється платити; оберіть відповідь.",
    debtpaid: (s, e) => `Боргову розписку сплачено: +${coinsUk(e.n)}.`,
    debtdefault: () => "Борг за розпискою не сплачено.",
    debtleft: () => "Ви прийняли розписку за спірну оплату.",
    presslost: () => "Суперечка завершилася без оплати.",
    livingpaid: (s, e) => `Витрати на життя: ${coinsUk(e.n)}.`,
    livingwarn: (s, e) => `За два дні оплата витрат на життя: потрібно ${coinsUk(e.n)}.`,
    livingdrop: (s, e) => `Ваш рівень життя знижено: ${ { rough: "скромний", modest: "помірний", comfortable: "комфортний" }[e.a] || e.a }.`,
    expired: () => "Строк контракту вийшов.",
    stuck: () => "Шлях заблоковано.",
    level: (s, e) => `Досягнуто рівня ${e.a}.`,
    rank: (s, e) => `Досягнуто рангу ${e.a}.`,
    camped: () => "Ви розбили табір.",
    tired: (s, e) => `Загін втомився: лишилося ${e.n}% сил. Час думати про табір.`,
    watchsaw: () => "Варта помітила в темряві рух. Табір лежав тихо, доки воно не минуло.",
    spent: () => "Загін виснажений. Марш повільний, а дорога небезпечніша. Розбийте табір.",
    overmarch: (s, e) => `Загін іде понад силу (-${e.n}%). Супутники довіряють вам менше.`,
    collapsed: () => "Ніхто не може зробити ні кроку. Загін стоїть, доки не відпочине.",
    hungry: (s, e) => (e.b === "rations" ? "Пайки скінчилися: сьогодні поїли не всі. Загін голодний." : "Добу ніхто не їв як слід. Загін голодний."),
    rations: (s, e) => `Ви купуєте ${e.b} ${pluralForm(num(e.b), ["пайок", "пайки", "пайків"])} у дорогу: ${coinsUk(e.n)}.`,
    work: (s, e) => `${e.c === "ask" ? "Ви просите більше й відпрацьовуєте" : "Ви відпрацьовуєте"} зміну ${WORK_WHERE.uk[e.a] || "у поселенні"}${e.b === "miss" ? ", але нічого за неї не отримуєте." : `: +${coinsUk(e.n)}.`}`,
    rationslow: (s, e) => (num(e.n) > 0 ? `Пайків вистачить ще на ${e.n} ${pluralForm(e.n, ["день", "дні", "днів"])}.` : "Пайків не вистачить і на день."),
    supper: (s, e) => (e.a === "provisions" ? "Загін їсть свої припаси." : e.a === "hunt" ? (e.b === "1" ? "Полювання вдалося: буде вечеря." : "Полювання нічого не дало: загін лягає спати голодним.") : "Сьогодні ніхто не готує."),
    stew: () => "У казанку вариться гаряча юшка.",
    woke: () => "Відпочинок завершено.",
    lodged: (s, e) => `Ви відпочиваєте в заїзді: ${coinsUk(e.n)}.`,
    bathed: (s, e) => `Ви миєтеся й трохи відпочиваєте: ${coinsUk(e.n)}.`,
    lotsbought: (s, e) => `Ви купуєте в ${nameOf(s, e.b)} ${lotWords(e.a, num(e.c), "uk")} за ${coinsUk(e.n)}.`,
    lotssold: (s, e) => `Ви продаєте в ${nameOf(s, e.b)} ${lotWords(e.a, num(e.c), "uk")} за ${coinsUk(e.n)}.`,
    taxcollected: (s, e) => `Данина поселення ${nameOf(s, e.a)} іде панові: ${coinsUk(e.n)}.`,
    stakepaid: (s, e) => `Ваші вклади в провінції приносять ${coinsUk(e.n)}.`,
    stakelost: (s, e) => `На караван, у якому ваша частка, напали: частка поменшала на ${coinsUk(e.n)}.`,
    workfunded: (s, e) => `Ви оплачуєте нову справу (${econWorkName(e.b, "uk")}) у поселенні ${nameOf(s, e.a)}: ${coinsUk(e.n)}.`,
    sharebought: (s, e) => `Ви вкладаєте ${coinsUk(e.n)} у караван між ${nameOf(s, e.a)} і ${nameOf(s, e.b)}.`,
    sharesold: (s, e) => `Ви забираєте частку з каравану між ${nameOf(s, e.a)} і ${nameOf(s, e.b)}: ${coinsUk(e.n)}.`,
    plotbought: (s, e) => `Ви купуєте ділянку в місті ${nameOf(s, e.a)} за ${coinsUk(e.n)}.`,
    plotsold: (s, e) => `Ви продаєте ділянку в місті ${nameOf(s, e.a)} за ${coinsUk(e.n)}.`,
    plotbuilt: (s, e) => `Ви ставите ${plotBuildName(e.b, "uk")} на своїй ділянці в місті ${nameOf(s, e.a)}: ${coinsUk(e.n)}.`,
    stored: (s, e) => `Ви лишаєте на своєму складі в місті ${nameOf(s, e.a)} ${lotWords(e.b, num(e.n), "uk")}.`,
    storetaken: (s, e) => `Ви забираєте зі свого складу в місті ${nameOf(s, e.a)} ${lotWords(e.b, num(e.n), "uk")}.`,
    slepthome: (s, e) => `Ви ночуєте у власному домі в місті ${nameOf(s, e.a)}.`,
    roadbegun: (s, e) => `Ви платите ${coinsUk(e.n)}, щоб прокласти дорогу з ${nameOf(s, e.a)} до ${nameOf(s, e.b)}.`,
    roadopened: (s, e) => `Дорога з ${nameOf(s, e.a)} до ${nameOf(s, e.b)} відкрита.`,
    fairopen: (s, e) => `У місті ${nameOf(s, e.a)} починається ярмарок.`,
    duespaid: (s, e) => `Ви сплачуєте борг поселення ${nameOf(s, e.a)} його панові: ${coinsUk(e.n)}.`,
    fedplace: (s, e) => `${nameOf(s, e.a)} запам'ятає хліб, який ви привезли в голодний час.`,
    cartbought: (s, e) => `Ви купуєте віз у ${nameOf(s, e.a)} за ${coinsUk(e.n)}.`,
    cartsold: (s, e) => `Ви продаєте віз у ${nameOf(s, e.a)} за ${coinsUk(e.n)}.`,
    cargolost: (s, e) => `Грабіжники забирають із воза ${e.n} ${pluralForm(e.n, ["партію", "партії", "партій"])} товару.`,
    downed: (s, e) => `Побитого, вас занесли до: ${nameOf(s, e.a)}.`,
    paid: (s, e) => `Ви заплатили ${coinsUk(e.n)}.`,
    fled: () => "Ви вислизнули.",
    itemgot: (s, e) => (e.a ? `Ви отримали: ${itemTitle(e.a, e.b, "uk", e.c)}.` : "Ви отримали неопізнану річ."),
    trapped: (s, e) => `Пастка в ${nameOf(s, e.a)} вас поранила.`,
    springed: (s, e) => `Джерело в ${nameOf(s, e.a)} гоїть ваші рани.`,
    dungloot: (s, e) => `У ${nameOf(s, e.a)}: ${e.n ? coinsUk(e.n) : "без монет"}${Number(e.b) ? `, ${e.b} ${pluralForm(Number(e.b), ["річ", "речі", "речей"])}` : ""}.`,
    dungclear: (s, e) => `${nameOf(s, e.a)} зачищено${e.n ? `: +${coinsUk(e.n)}` : ""}.`,
    dungdown: (s, e) => `Ви спускаєтесь на поверх ${e.n} місця ${nameOf(s, e.a)}.`,
    itemsold: (s, e) => `Для речі немає місця; продано: ${itemTitle(e.a, e.b, "uk", e.c)}, +${coinsUk(e.n)}.`,
    sold: (s, e) => `Продано: ${itemTitle(e.a, e.b, "uk", e.c)}, +${coinsUk(e.n)}.`,
    bought: (s, e) => `Куплено: ${itemTitle(e.a, e.b, "uk", e.c)}, -${coinsUk(e.n)}.`,
    worn: (s, e) => `${e.a ? itemTitle(e.a, e.b, "uk", e.c) : "Спорядження"}${e.d === "hero" ? "" : ` (${nameOf(s, e.d)})`}: сильно зношено, коваль може полагодити.`,
    broke: (s, e) => `${e.a ? itemTitle(e.a, e.b, "uk", e.c) : "Спорядження"}${e.d === "hero" ? "" : ` (${nameOf(s, e.d)})`}: зламано, нічого не дає, доки коваль не полагодить.`,
    repaired: (s, e) => `Коваль лагодить ${e.b === "1" ? "річ" : `речі: ${e.b}`}, -${coinsUk(e.n)}.`,
    healerpaid: (s, e) => `Цілителю заплачено, -${coinsUk(e.n)}.`,
    whetbought: (s, e) => `Ви купуєте точило для табору, -${coinsUk(e.n)}.`,
    sharpened: (s, e) => `До ранку зброю біля точила підгострили: +${e.n} до стану.`,
    equip: (s, e) => `Споряджено: ${itemTitle(e.a, e.b, "uk", e.c)}.`,
    unequip: (s, e) => (e.a ? `Покладено в сумку: ${itemTitle(e.a, e.b, "uk", e.c)}.` : "Неопізнану річ покладено в сумку."),
    belted: (s, e) => `На поясі: ${itemTitle(e.a, e.b, "uk", e.c)}.`,
    discard: (s, e) => (e.a ? `Викинуто: ${itemTitle(e.a, e.b, "uk", e.c)}.` : "Неопізнану річ викинуто."),
    itemlost: (s, e) => (e.a ? `Загублено в дорозі: ${itemTitle(e.a, e.b, "uk", e.c)}.` : "Неопізнану річ загублено в дорозі."),
    used: (s, e) => `Використано: ${itemTitle(e.a, e.b, "uk", e.c)} (+${e.n} здоров’я).`,
    fight: (s, e) => ({ miss: "Бій програно.", nobut: "Кепський бій; ви втекли.", yesbut: "Перемога, але дорога.", full: "Чиста перемога." })[e.b] || "Бій.",
  },
};
// A title's name in a language; a kind's by the kind it hunts.
export function titleName(id, lang) {
  const i = lang === "uk" ? 1 : 0;
  const m = kindTitle(id);
  if (m) return KIND_NAMES[m[2]] ? KIND_NAMES[m[2]][(m[1] === "dread" ? 2 : 0) + i] : String(id);
  return TITLES[id] ? (i ? TITLES[id].uk : TITLES[id].en) : String(id);
}
// Named monsters: a closed list per family, [en, uk]; `namedMonster` picks one by the encounter's seed.
const MONSTER_NAMES = {
  wolves: [["Greyfang", "Сіре Ікло"], ["Ragged-ear", "Драновух"], ["Moonhowl", "Місяцевий Вий"]],
  boars: [["Ironbristle", "Залізна Щетина"], ["the Tusker of the Marsh", "Болотяний Іклань"], ["Rootgrinder", "Корінногриз"]],
  vermin: [["King Gnawer", "Король Гризун"], ["Fat Matron", "Товста Матрона"], ["Bald Tail", "Лисий Хвіст"]],
  dead: [["the Hollow Reeve", "Порожній Війт"], ["Grandfather Bones", "Дід Кістяк"], ["the Bride of the Mound", "Могильна Наречена"]],
  monsters: [["Gullet", "Пащека"], ["the Thing in the Reeds", "Те, що в очереті"], ["Many-Eyes", "Багатоокий"]],
  goblins: [["Snot-King", "Шмарклячий Король"], ["Knucklebones", "Кісточка"], ["Grub the Clever", "Хробак Мудрагель"]],
  spiders: [["Mother of Webs", "Мати Павутин"], ["the Weaver Below", "Ткаля з Глибин"], ["Silkteeth", "Шовкозуб"]],
  orcs: [["Gorrak Skull-taker", "Горрак Черепоніс"], ["Ugra the Red", "Угра Червона"], ["Broken-Tusk", "Щербоікл"]],
  golems: [["the Old Wall", "Стара Стіна"], ["Clay-Father", "Глиняний Батько"], ["Hearthstone", "Вогнищевий Камінь"]],
  folk: [["the Leshy of the Black Wood", "Лісовик Чорного Лісу"], ["the Weeping Mavka", "Плачлива Мавка"], ["Old Bolotnyk", "Старий Болотяник"]],
  mythic: [["the Three-headed Zmiy", "Триголовий Змій"], ["the Firebird's Shadow", "Тінь Жар-птиці"], ["Chudo-Yudo", "Чудо-Юдо"]],
};
/** A named monster's name in a language, from its id "<family>:<n>"; null for anything else. */
export function monsterName(id, lang) {
  const m = /^([a-z]+):([0-9])$/.exec(String(id || ""));
  const row = m && MONSTER_NAMES[m[1]] && MONSTER_NAMES[m[1]][Number(m[2])];
  return row ? row[lang === "uk" ? 1 : 0] : null;
}
// The attributes by name, for the log's injury lines (the screen's own words are hero.attr.* in src/lib/strings.ts).
const ATTR_EN = { mig: "Might", agi: "Agility", end: "Endurance", wit: "Wits", pre: "Presence", wil: "Will" };
const ATTR_UK = { mig: "Сила", agi: "Спритність", end: "Витривалість", wit: "Кмітливість", pre: "Вплив", wil: "Воля" };
function nameOf(st, id) {
  const p = placeById(st, id) || personById(st, id);
  return p ? p.name : "?";
}
export function eventText(st, ev, lang) {
  const f = EV[langOf(lang || st.lang)][ev.k];
  return f ? f(st, ev) : ev.k;
}
export function plainPlaceWords(st, grid, place, lang) {
  const l = langOf(lang || st.lang);
  const around = {};
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) around[terrainAt(grid, place.x + dx, place.y + dy)] = (around[terrainAt(grid, place.x + dx, place.y + dy)] || 0) + 1;
  const top = Object.keys(around).filter((c) => c !== "w" || around[c] > 6).sort((a, b) => around[b] - around[a])[0] || ".";
  const land = T[l].land[top];
  const kind = T[l].kind[place.kind];
  const w = {
    en: {
      town: `${place.name}, a market town among ${land}. The guild keeps a board of work here.`,
      village: `${place.name}, a small village among ${land}.`,
      castle: `${place.name}, a castle among ${land}, seat of a lord.`,
      fortress: `${place.name}, a ${kind} on the border, among ${land}.`,
      ruins: `${place.name}: old ruins among ${land}. Nobody lives here.`,
      dungeon: `${place.name}: a dark way down, among ${land}. Only the entrance can be seen.`,
      camp: `${place.name}: a hidden camp among ${land}.`,
    },
    uk: {
      town: `${place.name}, торгове містечко серед місцевості: ${land}. Гільдія тримає тут дошку замовлень.`,
      village: `${place.name}, невелике село, довкола: ${land}.`,
      castle: `${place.name}, замок, довкола: ${land}; тут сидить лорд.`,
      fortress: `${place.name}, ${kind} на кордоні, довкола: ${land}.`,
      ruins: `${place.name}: давні руїни, довкола: ${land}. Тут ніхто не живе.`,
      dungeon: `${place.name}: темний хід униз, довкола: ${land}. Видно лише вхід.`,
      camp: `${place.name}: схований табір, довкола: ${land}.`,
    },
  };
  return w[l][place.kind] || place.name;
}
export function plainCard(st, person, lang) {
  const l = langOf(lang || st.lang);
  const tr = person.traits.map((x) => T[l].trait[x]).join(", ");
  const home = placeById(st, person.place);
  return l === "uk"
    ? { look: `${person.name}, ${T[l].role[person.role]}${home ? ` (${home.name})` : ""}.`, manner: `Людина ${tr}.`, wants: "Спокою на своїй землі.", speech: "коротко й по ділу" }
    : { look: `${person.name}, ${T[l].role[person.role]}${home ? ` (${home.name})` : ""}.`, manner: `A ${tr} person.`, wants: "Peace on their own ground.", speech: "short and to the point" };
}
export const TOPICS = ["hello", "work", "road", "want", "toll", "me"];
const TALK = {
  en: {
    hello: { lord: "State your business. I am busy.", guildmaster: "Welcome. The board is on the wall.", head: "Travellers are rare here. What brings you?", bandit: "You walk on our ground.", traveller: "Fair road to you.", townsfolk: "Good day. Do I know you?", fighter: "Looking for another blade?" },
    work: { lord: "Work? Ask at the guild. They post what I need done.", guildmaster: "Rank F: letters and scouting, mostly. Take what you can finish.", head: "Ask the guild. They know who pays.", bandit: "Work? Your purse will do.", traveller: "I carry no work, only a tired back.", townsfolk: "No work to give. Troubles, I have.", fighter: "I came here for work myself." },
    road: { lord: "Keep to the roads. The border is not quiet.", guildmaster: "Raiders have been seen. Watch the forest roads.", head: "Wolves in the woods, and worse. Keep to the road.", bandit: "The road is ours to watch.", traveller: "Safer by road than through the woods, mostly.", townsfolk: "I hardly go past the wall these days.", fighter: "Stick to the road unless you like a fight." },
    want: { bandit: "Your purse, mostly. And a little respect.", traveller: "Nothing you would care about." },
    toll: { bandit: "Coin, and you walk on. Or we settle it the other way.", traveller: "I ask nothing of you." },
  },
  uk: {
    hello: { lord: "Кажи, що треба. Я зайнятий.", guildmaster: "Ласкаво просимо. Дошка висить на стіні.", head: "Подорожні тут рідкість. Що вас привело?", bandit: "Ти йдеш по нашій землі.", traveller: "Щасливої дороги.", townsfolk: "Добридень. Ми знайомі?", fighter: "Шукаєте ще один клинок?" },
    work: { lord: "Робота? Питай у гільдії. Там пишуть, що мені потрібно.", guildmaster: "Для рангу F: листи й розвідка, здебільшого. Бери те, що встигнеш.", head: "Питай у гільдії. Вони знають, хто платить.", bandit: "Робота? Нам вистачить твого гаманця.", traveller: "У мене немає роботи, лише втомлена спина.", townsfolk: "Роботи не дам, а от клопіт маю.", fighter: "Ми тут самі чекаємо на роботу." },
    road: { lord: "Тримайся доріг. На кордоні неспокійно.", guildmaster: "Бачили розбійників. Стережись лісових доріг.", head: "У лісі вовки, а то й гірше. Тримайся шляху.", bandit: "Цю дорогу стережемо ми.", traveller: "Дорогою безпечніше, ніж лісом, здебільшого.", townsfolk: "За мур я тепер майже не ходжу.", fighter: "Тримайтеся дороги, якщо не хочете бійки." },
    want: { bandit: "Здебільшого твій гаманець. І трохи поваги.", traveller: "Нічого, що тебе обходило б." },
    toll: { bandit: "Заплати й іди собі. Або владнаємо це інакше.", traveller: "Я нічого від тебе не прошу." },
  },
};
// a townsman's trouble, as they say it without a model
const TROUBLE_SAYS = {
  en: { debt: "I owe a lender money I do not have, and his patience is gone.", strays: "My goat got through the fence and has not come back." },
  uk: { debt: "Винен лихвареві гроші, яких не маю, а терпець у нього урвався.", strays: "Коза вилізла крізь пліт і досі не вернулася." },
};
const HEARD_NONE = { en: "I have not heard much of you.", uk: "Про вас я мало чув." };
// How a person takes their leave when their time for the talk is up and the model is late, failed, or did not do it
// itself: a statement, never a question, by role. `n` varies the line from talk to talk.
const FAREWELL = {
  en: {
    lord: ["That is enough. I have a house to run.", "My time is spent. Go with your business."],
    guildmaster: ["The board will not read itself, and I have ledgers to close. Come back another time.", "That is all I can spare today. The door is open tomorrow."],
    head: ["I must see to my own work now. Walk well.", "That is all for today. The village will not wait on me."],
    bandit: ["Enough talk. Walk on while you still can.", "We are done here. Mind the road."],
    traveller: ["I should be on my way. Fair road to you.", "The day is wearing on, and so am I. Be well."],
    townsfolk: ["I must get back to my work now. Another day.", "That is all the time I have today. Keep well."],
    fighter: ["I have things to see to. Another time.", "That is enough for now. Stay sharp."],
    mate: ["Let us leave it there for now. We have a road to walk.", "That is enough talk for a while. Back to it."],
  },
  uk: {
    lord: ["Годі. У мене двір, який треба вести.", "Мій час вийшов. Ідіть у своїх справах."],
    guildmaster: ["Книги самі не зведуться. Заходьте іншим разом.", "Більше не маю часу. Двері відчинені й завтра."],
    head: ["Мушу вже до своїх справ. Щасти вам.", "На сьогодні досить. Село на мене не чекатиме."],
    bandit: ["Годі балачок. Ідіть, поки можете.", "Ми закінчили. Пильнуйте дорогу."],
    traveller: ["Мені пора рушати. Щасливої дороги.", "День минає, і я теж. Будьте здорові."],
    townsfolk: ["Мушу вертатися до роботи. До іншого разу.", "На сьогодні більше часу не маю. Бувайте."],
    fighter: ["Маю справи. Іншим разом.", "На сьогодні досить. Тримайте клинок гострим."],
    mate: ["Облишмо це поки що. Нас чекає дорога.", "Досить розмов на якийсь час. До діла."],
  },
};
export function plainFarewell(st, person, lang, mate = false, n = 0) {
  const l = langOf(lang || st.lang);
  const list = FAREWELL[l][mate ? "mate" : FAREWELL[l][person.role] ? person.role : "traveller"];
  return list[Math.abs(Number(n) || 0) % list.length];
}
/** The closed word a talk's remaining lines give the voice: "" (plenty), "low" (a couple left) or "last" (this one is
 *  the last, so they take their leave in it). `left`: the lines left after the one being sent, or null when nothing
 *  limits this talk. */
export function leaveWord(left) {
  if (left == null) return "";
  return left <= 0 ? "last" : left <= RULES.patience.low ? "low" : "";
}
export function plainTalk(st, person, topic, lang) {
  const l = langOf(lang || st.lang);
  if (topic === "work" && person.role === "townsfolk" && TROUBLE_SAYS[l][person.folk?.trouble]) return TROUBLE_SAYS[l][person.folk.trouble];
  // the first line and "what do they say about me" carry what the place has heard (pass P06): one fact from code
  if (topic === "me") return heardLine(st, person, l) || HEARD_NONE[l];
  const t = TALK[l][TOPICS.includes(topic) ? topic : "hello"];
  const base = t[person.role] || t.traveller;
  if (topic !== "hello" && TOPICS.includes(topic)) return base;
  const heard = heardLine(st, person, l);
  return heard ? `${base} ${heard}` : base;
}
const SCENE = {
  en: {
    band: (s) => `${s.band.name} step out of the trees: about ${s.band.size} armed men. Their leader, ${nameOf(s, s.band.leader)}, holds up a hand.`,
    beasts: (t, family) => `Something stirs in the ${T.en.land[t] || "brush"}. ${{ boars: "Wild boars", vermin: "A swarm of vermin", dead: "The dead are walking", monsters: "Something out of the old tales", goblins: "A goblin gang", spiders: "Giant spiders", folk: "Spirits of the wild", orcs: "Orcs", golems: "Golems", mythic: "Beasts of legend" }[family] || "Beasts"}, and they have seen you.`,
    robbers: () => "Armed robbers step out onto the road.",
    traveller: (s, id) => `A traveller, ${nameOf(s, id)}, walks toward you along the road.`,
    raid: (s, id) => `Shouts and torchlight in ${nameOf(s, id)}: ${s.band.name} are raiding the village, and the inn door shakes.`,
  },
  uk: {
    band: (s) => `${s.band.name} виходять з-за дерев: близько ${s.band.size} озброєних людей. Їхній ватажок, ${nameOf(s, s.band.leader)}, підіймає руку.`,
    beasts: (t, family) => `Щось ворушиться: ${T.uk.land[t] || "хащі"}. ${{ boars: "Це дикі кабани, і вони вас помітили", vermin: "Це гаддя, і воно вас помітило", dead: "Це мерці, і вони вас помітили", monsters: "Це щось зі старих казок, і воно вас помітило", goblins: "Це гобліни, і вони вас помітили", spiders: "Це велетенські павуки, і вони вас помітили", folk: "Це нечисть із глушини, і вона вас помітила", orcs: "Це орки, і вони вас помітили", golems: "Це ґолеми, і вони вас помітили", mythic: "Це звірі з легенд, і вони вас помітили" }[family] || "Це звірі, і вони вас помітили"}.`,
    robbers: () => "Озброєні розбійники виходять на дорогу.",
    traveller: (s, id) => `Дорогою назустріч іде мандрівник, ${nameOf(s, id)}.`,
    raid: (s, id) => `Село: ${nameOf(s, id)}. ${s.band.name} грабують його: надворі крики й смолоскипи, двері заїзду ходять ходором.`,
  },
};
export function plainEncounter(st, lang) {
  const l = langOf(lang || st.lang);
  const ps = st.pause;
  if (!ps) return "";
  if (ps.kind === "band") return SCENE[l].band(st);
  if (ps.kind === "site") return l === "uk" ? "Ви зупиняєтесь і роздивляєтесь. Тут давно нікого не було, чи так лише здається." : "You stop and look about. Nobody has been here for a long time, or so it seems.";
  if (ps.rescue) return l === "uk" ? "Поруч крик: на людей напали. Ви ще встигаєте втрутитися." : "A shout close by: people are under attack. There is still time to step in.";
  // a lair of a contract is told as a lair, not as a meeting on the road
  if (ps.kind === "beasts") return SCENE[l].beasts(ps.terrain, ps.family) + (ps.lair ? (l === "uk" ? " Це їхнє лігво." : " This is their lair.") : "");
  if (ps.kind === "robbers") return ps.lair ? (l === "uk" ? "Розбійники у своїй криївці помічають вас і хапаються за зброю." : "The robbers in their hideout spot you and reach for their weapons.") : SCENE[l].robbers();
  if (ps.kind === "raid") return SCENE[l].raid(st, ps.place);
  return SCENE[l].traveller(st, ps.person);
}

// A page's sheet may move points (free to an attribute) but not make them: attributes and free points together grow
// only by what the levels gained since the stored sheet are worth. Otherwise the stored attributes stay, with those
// points free.
const sheetPoints = (sheet) => ATTRS.reduce((sum, a) => sum + attrOf(sheet, a), 0) + num(sheet.free);
const boundPoints = (next, stored, gained) =>
  sheetPoints(next) <= sheetPoints(stored) + gained ? next : { ...next, attrs: stored.attrs, free: clamp(stored.free + gained, 0, 100) };
// A page's skills may carry only the marks its clock could have earned since the stored state, the way `markSkill`
// counts them: per skill, one for each game hour after the last hour that already counted, and one for each encounter
// after the last counted one (at most the encounter the clock stands at plus one per hour opened since). The page's
// last-counted keys only move forward. Ranks never come from the page: the stored rank stays and `refreshSkills`
// raises it from the marks; training and callings set ranks on the plugin's side. Skills without a rule stay stored.
const hourOf = (t) => Math.floor(t / 60);
function boundSkills(next, stored, oldT, newT) {
  const skills = {}, uses = {};
  const was = stored.skillUses || {}, sent = next.skillUses || {};
  for (const k of SKILLS) {
    const s = stored.skills[k];
    const before = { hour: was[k] ? was[k].hour : -1, encounter: was[k] ? was[k].encounter : -1 };
    let marks = s ? s.marks : 0;
    if (SKILL_READY[k]) {
      const after = {
        hour: clamp(sent[k] ? sent[k].hour : -1, before.hour, Math.max(before.hour, hourOf(newT))),
        encounter: clamp(sent[k] ? sent[k].encounter : -1, before.encounter, Math.max(before.encounter, newT)),
      };
      const hours = Math.max(0, after.hour - Math.max(before.hour, hourOf(oldT) - 1));
      const encounters = after.encounter > before.encounter ? 1 + Math.max(0, hourOf(after.encounter) - hourOf(Math.max(before.encounter, oldT))) : 0;
      marks = clamp(next.skills[k] ? next.skills[k].marks : 0, marks, marks + hours + encounters);
      if (after.hour >= 0 || after.encounter >= 0) uses[k] = after;
    } else if (was[k]) uses[k] = before;
    const rank = s ? s.rank : 0;
    if (rank || marks) skills[k] = { rank, marks };
  }
  const { skillUses, ...rest } = next;
  return { ...rest, skills, ...(Object.keys(uses).length ? { skillUses: uses } : {}) };
}

// ---------- the only door for a saved snapshot ----------
// The page runs the clock and sends its state back; the plugin keeps the world's fixed parts (places, kinds,
// positions, ids) from the stored state and takes only the mutable fields, clamped.
const cell = (grid, c, fallback) => (Array.isArray(c) && passable(grid, clamp(c[0], 0, grid.w - 1), clamp(c[1], 0, grid.h - 1)) ? [clamp(c[0], 0, grid.w - 1), clamp(c[1], 0, grid.h - 1)] : fallback);
const cells = (grid, list) => (Array.isArray(list) ? list.slice(0, RULES.pathMax).map((c) => cell(grid, c, null)).filter(Boolean) : []);
// The stranger and the trouble a model told for a road quest, as voice's `cleanPremise` gives them, cut to
// its bounds; null when there is no title, asker or trouble. Words only: nothing in it moves a number.
function cleanRoadPremise(pr) {
  if (!pr || typeof pr !== "object") return null;
  const s = (v, n) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
  const asker = pr.asker && typeof pr.asker === "object" ? { name: s(pr.asker.name, 40), who: s(pr.asker.who, 80) } : null;
  const out = { id: "road", title: s(pr.title, 60), asker, trouble: s(pr.trouble, 240), truth: s(pr.truth, 240), place: s(pr.place, 80) };
  out.people = (Array.isArray(pr.people) ? pr.people : []).filter((x) => x && s(x.name, 40)).slice(0, 3).map((x) => ({ name: s(x.name, 40), who: s(x.who, 80) }));
  return out.title && asker && asker.name && out.trouble ? out : null;
}
// A quest pause from a page snapshot: its id and time, the entry clamped, the accepted frame and size, and the quest and
// run the page keeps there so a reload resumes (opaque here: the quest plugin checks them; at most 60,000 characters).
// A road invitation or a board quest is assembled from blocks and keeps the premise the model told for
// it, and the layered design when one came.
function cleanQuestPause(ps, st) {
  const t = clamp(ps.t, 0, 1e8);
  const e = ps.entry && typeof ps.entry === "object" ? ps.entry : {};
  // a help quest for a townsman keeps whom it is for, and its frame before it is accepted
  const helps = folkById(st, ps.for) ? ps.for : null;
  const posted = typeof ps.board === "string" && st.guild.board.some((x) => x.id === ps.board && x.kind === "quest") ? ps.board : null;
  // a job from a talk: its texts, giver and size are the stored job's, whatever the page sends
  const job = st.job && ps.job === st.job.id ? st.job : null;
  const id = `q${t}${helps || (job ? "j" : "")}`;
  const base = questEntry(st, id, helps, job ? { giver: job.giver, place: job.place } : null);
  const out = {
    kind: "quest", t, id,
    ...(posted ? { board: posted } : {}),
    ...(job ? { job: job.id, giver: job.giver, want: job.size, frame: "gen", premise: { id: "talk", title: job.title, trouble: job.trouble, truth: job.truth }, ...(job.design ? { design: job.design } : {}) } : {}),
    ...(helps ? { for: helps, ...(TROUBLES.includes(ps.frame) ? { frame: ps.frame } : {}), ...(ps.frame === "gen" ? { frame: "gen", premise: folkById(st, helps).folk.premise || null } : {}) } : {}),
    // a stranger's quest (the road's, or a board contract's): assembled from blocks, with the premise the model told for
    // it, and the model's layered design when the page asked for one (opaque here, the quest plugin checks it)
    ...(!helps && !job ? { frame: "gen", ...(cleanRoadPremise(ps.premise) ? { premise: cleanRoadPremise(ps.premise) } : {}), ...(designKept(ps.design) ? { design: designKept(ps.design) } : {}) } : {}),
    entry: { ...base, purse: clamp(e.purse, 0, 1e6), hp: clamp(e.hp, 1, base.hpMax), M: clamp(e.M, 1, base.M * 4), xpRef: clamp(e.xpRef, 0, base.xpRef * 4) },
  };
  if (typeof ps.frame === "string" && /^[a-z]{2,16}$/.test(ps.frame) && questSizeFits(ps.frame, ps.size)) {
    out.size = ps.size;
    out.frame = ps.frame;
  }
  for (const k of ["quest", "run"]) {
    if (ps[k] && typeof ps[k] === "object" && !Array.isArray(ps[k])) {
      const s = JSON.stringify(ps[k]);
      if (s.length <= 60000) out[k] = JSON.parse(s);
    }
  }
  return out;
}
// A scout contract's hint and a lair contract's spot, foe and cooldown, from a page's snapshot: the shape and the map's bounds
// only (a lair needs a cell on the map and a foe of a known kind).
function cleanHint(h, grid) {
  if (!h || typeof h !== "object") return null;
  if (h.k === "exact") return { k: "exact" };
  if (h.k !== "area") return null;
  return { k: "area", x: Math.round(clamp(h.x, 0, grid.w - 1)), y: Math.round(clamp(h.y, 0, grid.h - 1)), r: Math.round(clamp(h.r, 1, 12)) };
}
function cleanLair(c, grid) {
  const at = c.at, f = c.foe;
  if (!Array.isArray(at) || at.length !== 2 || !Number.isFinite(Number(at[0])) || !Number.isFinite(Number(at[1])) || !f || typeof f !== "object") return null;
  if (f.kind !== "beasts" && f.kind !== "robbers") return null;
  const foe = { kind: f.kind, strength: Math.round(clamp(f.strength, 1, 12)), ...(f.kind === "beasts" ? { family: FAMILIES.includes(f.family) ? f.family : "wolves" } : { size: Math.round(clamp(f.size, 2, 12)) }) };
  return { at: [Math.round(clamp(at[0], 0, grid.w - 1)), Math.round(clamp(at[1], 0, grid.h - 1))], foe, cd: clamp(c.cd, 0, 1e8) };
}
// The lairs of the map from a page's snapshot: each one a cell on the map, a rank, a foe of a known kind and two
// flags; a bad one is dropped, the count is capped, and the counters only move forward. Without any, the stored ones stay.
function cleanLairs(raw, prev, grid, cap = RULES.lairs.maxRank) {
  if (!Array.isArray(raw)) return Array.isArray(prev) ? prev : undefined;
  const seen = new Set();
  const out = [];
  for (const l of raw.slice(0, RULES.lairs.savedMax)) {
    if (!l || typeof l !== "object" || typeof l.id !== "string" || !ID.test(l.id) || seen.has(l.id)) continue;
    const f = cleanLair({ at: [l.x, l.y], foe: l.foe, cd: l.cd }, grid);
    if (!f) continue;
    seen.add(l.id);
    out.push({ id: l.id, x: f.at[0], y: f.at[1], ri: Math.round(clamp(l.ri, 0, cap)), foe: f.foe, found: !!l.found, cd: f.cd });
  }
  return out;
}
// The raiding parties from a page's snapshot: a known lair-less foe is fine (its lair may have fallen), a village to go to,
// a cell and a path on the map, a phase; a bad one is dropped, the list is cut at `raidsMax`.
function cleanRaids(raw, prev, grid, places) {
  if (!Array.isArray(raw)) return Array.isArray(prev) ? prev : [];
  const seen = new Set(), out = [];
  for (const r of raw.slice(0, RULES.lairs.raidsMax)) {
    if (!r || typeof r !== "object" || typeof r.id !== "string" || !ID.test(r.id) || seen.has(r.id)) continue;
    const f = cleanLair({ at: r.at, foe: r.foe, cd: r.cd }, grid);
    if (!f || !places.some((x) => x.id === r.place && x.kind === "village") || !["go", "stay", "back"].includes(r.phase)) continue;
    seen.add(r.id);
    out.push({ id: r.id, lair: typeof r.lair === "string" && ID.test(r.lair) ? r.lair : "", foe: f.foe, count: Math.round(clamp(r.count, 1, 3)), at: f.at, home: cell(grid, r.home, f.at), path: cells(grid, r.path), leg: Math.max(0, Math.min(1000, num(r.leg))), place: r.place, phase: r.phase, until: clamp(r.until, 0, 1e8), cd: f.cd, ...roamClean(r) });
  }
  return out;
}
function cleanSites(raw, prev, grid) {
  if (!Array.isArray(raw)) return prev;
  const seen = new Set(), out = [];
  for (const q of raw.slice(-RULES.sites.kept)) {
    if (!q || typeof q !== "object" || typeof q.id !== "string" || !/^x\d{1,7}$/.test(q.id) || seen.has(q.id) || !Object.prototype.hasOwnProperty.call(SITE_KINDS, q.kind)) continue;
    seen.add(q.id);
    const at = cell(grid, [q.x, q.y], [0, 0]);
    const lived = q.foe ? cleanLair({ at, foe: q.foe }, grid) : null;
    out.push({ ...(q.until ? { until: clamp(q.until, 0, 1e8) } : {}), id: q.id, x: at[0], y: at[1], kind: q.kind, name: text(q.name, 60), found: !!q.found, used: !!q.used, gone: !!q.gone, foe: lived ? lived.foe : null, cd: clamp(q.cd, 0, 1e8), log: (Array.isArray(q.log) ? q.log.slice(-6) : []).filter((e) => e && ["found", "searched", "den", "cleared"].includes(e.k)).map((e) => ({ t: clamp(e.t, 0, 1e8), k: e.k })) });
  }
  return out;
}
// A roaming party's level from a snapshot: when it turned up and its wins.
const roamClean = (x) => (Number.isFinite(Number(x.born)) ? { born: clamp(x.born, 0, 1e8), wins: clamp(x.wins, 0, RULES.roam.max) } : {});
// Stored companies and lords' households from a snapshot. Names are the page's own (code's list, or the
// model's when it renames one later), cut to a line.
const cleanCoDeeds = (log) => (Array.isArray(log) ? log.slice(-RULES.companies.log) : []).filter((e) => e && COMPANY_DEEDS.includes(e.k)).map((e) => ({ t: clamp(e.t, 0, 1e8), k: e.k, ...(typeof e.p === "string" && ID.test(e.p) ? { p: e.p } : {}) }));
function cleanCompanies(raw, prev, places) {
  const list = Array.isArray(raw) ? raw : Array.isArray(prev) ? prev : [];
  const seen = new Set(), slots = new Set(), out = [];
  const R = RULES.roam;
  for (const c of list.slice(0, 2 * RULES.traffic.companies + 2)) {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !ID.test(c.id) || seen.has(c.id)) continue;
    const slot = clamp(c.slot, 0, RULES.traffic.companies - 1);
    const broken = c.broken != null && Number.isFinite(Number(c.broken));
    if (!broken && slots.has(slot)) continue; // one live company a round
    seen.add(c.id);
    if (!broken) slots.add(slot);
    const quiet = c.quiet && typeof c.quiet === "object" && typeof c.quiet.p === "string" && places.some((x) => x.id === c.quiet.p) ? { quiet: { p: c.quiet.p, u: clamp(c.quiet.u, 0, 1e8) } } : {};
    out.push({
      id: c.id, kind: "company", slot, gen: clamp(c.gen, 0, 1e4), name: text(c.name, 60), home: typeof c.home === "string" && places.some((x) => x.id === c.home) ? c.home : null,
      size: clamp(c.size, 1, 8), figs: (Array.isArray(c.figs) ? c.figs : []).filter((f) => COMPANY_FIGS.includes(f)).slice(0, 8),
      born: clamp(c.born, -1e8, 1e8), wins: clamp(c.wins, -R.max * 3 * R.storedWins, R.max * R.storedWins), log: cleanCoDeeds(c.log),
      ...(broken ? { broken: clamp(c.broken, 0, 1e8) } : {}), ...(c.delved != null ? { delved: clamp(c.delved, 0, 1e8) } : {}), ...(c.lairDay != null ? { lairDay: clamp(c.lairDay, 0, 1e6) } : {}), ...quiet,
    });
  }
  return out;
}
function cleanHouses(raw, prev, people) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : prev && typeof prev === "object" ? prev : {};
  const out = {};
  for (const [id, h] of Object.entries(src)) {
    if (!h || typeof h !== "object" || !people.some((p) => p.id === id && p.role === "lord")) continue;
    out[id] = { kind: "house", born: clamp(h.born, -1e8, 1e8), wins: clamp(h.wins, -RULES.roam.max * 3 * RULES.roam.storedWins, RULES.roam.max * RULES.roam.storedWins), log: cleanCoDeeds(h.log) };
  }
  return out;
}
function cleanProwlers(raw, prev, grid) {
  if (!Array.isArray(raw)) return Array.isArray(prev) ? prev : [];
  const seen = new Set(), out = [];
  for (const w of raw.slice(0, RULES.prowlers.max)) {
    if (!w || typeof w !== "object" || typeof w.id !== "string" || !ID.test(w.id) || seen.has(w.id)) continue;
    const f = cleanLair({ at: w.at, foe: w.foe, cd: w.cd }, grid);
    if (!f) continue;
    seen.add(w.id);
    out.push({ id: w.id, foe: f.foe, count: Math.round(clamp(w.count, 1, 3)), at: f.at, home: cell(grid, w.home, f.at), path: cells(grid, w.path), leg: Math.max(0, Math.min(1000, num(w.leg))), wait: clamp(w.wait, 0, 1e8), cd: f.cd, until: clamp(w.until, 0, 1e8), fed: clamp(w.fed, 0, 1e8), ...roamClean(w) });
  }
  return out;
}
// A hunt's circle, foe (a pack of one family) and count, from a page's snapshot.
function cleanHunt(c, grid) {
  const a = c.area, f = c.foe;
  if (!a || typeof a !== "object" || !f || typeof f !== "object" || f.kind !== "beasts" || !Number.isFinite(Number(a.x)) || !Number.isFinite(Number(a.y))) return null;
  const need = Math.round(clamp(c.need, 1, 20));
  return { area: { x: Math.round(clamp(a.x, 0, grid.w - 1)), y: Math.round(clamp(a.y, 0, grid.h - 1)), r: Math.round(clamp(a.r, 1, 12)) }, foe: { kind: "beasts", strength: Math.round(clamp(f.strength, 1, 12)), family: FAMILIES.includes(f.family) ? f.family : "wolves" }, need, got: Math.round(clamp(c.got, 0, need)) };
}
export function mergeSnapshot(prev, raw, grid) {
  if (!raw || typeof raw !== "object") return null;
  const st = migrateProgress(JSON.parse(JSON.stringify(prev)));
  const storedT = st.clock.t;
  st.rngN = clamp(raw.rngN, 0, 1e9);
  st.seq = clamp(raw.seq, 0, 1e6);
  st.clock = { t: clamp(raw.clock && raw.clock.t, 0, 1e8) };
  st.speed = clamp(raw.speed, 0, RULES.speeds.length - 1);
  const rp = raw.party || {};
  const p = st.party;
  p.name = text(rp.name, 40);
  p.sex = rp.sex === "f" || rp.sex === "m" ? rp.sex : rp.sex === undefined ? p.sex || "" : ""; // the hero's sex, chosen at the start
  const written = cleanHeroProfile(rp.profile);
  if (written) p.profile = written;
  p.at = cell(grid, rp.at, p.at);
  p.path = cells(grid, rp.path);
  p.leg = Math.max(0, Math.min(1000, num(rp.leg)));
  const rest = rp.rest;
  p.rest = rest && ["camp", "inn"].includes(rest.kind) && num(rest.until) > st.clock.t
    ? { kind: rest.kind, started: clamp(rest.started, 0, st.clock.t), until: clamp(rest.until, st.clock.t, Math.min(1e8, st.clock.t + RULES.campMaxHours * 60)), units: clamp(rest.units, 0, 1e6), ...(rest.unitScale === RULES.restUnitScale ? { unitScale: RULES.restUnitScale } : {}), ...(rest.supper && typeof rest.supper === "object" ? { supper: { how: ["provisions", "hunt", "skip"].includes(rest.supper.how) ? rest.supper.how : "skip", ok: !!rest.supper.ok } } : {}), ...(num(rest.whet) > 0 ? { whet: Math.min(1000, Math.round(num(rest.whet) * 10) / 10) } : {}) } : null;
  p.walked = clamp(rp.walked, 0, 1e5);
  p.stamina = rp.stamina == null || !Number.isFinite(Number(rp.stamina)) ? staminaOf(p) : Math.max(-RULES.stamina.max, Math.min(RULES.stamina.max, Number(rp.stamina)));
  p.tired = Math.round(clamp(rp.tired, 0, 2));
  p.over = Math.round(clamp(rp.over, 0, RULES.stamina.max / RULES.stamina.overStep));
  p.collapsed = !!rp.collapsed && p.stamina <= 0;
  p.rested = !!rp.rested;
  p.hungry = rp.hungry == null ? !!p.hungry : !!rp.hungry;
  p.ate = rp.ate == null ? (Number.isFinite(p.ate) ? p.ate : st.clock.t) : clamp(rp.ate, 0, st.clock.t);
  // party rations: a page from before them keeps the stored count; never above what the party carries
  p.rations = rp.rations == null ? rationsOf(st) : Math.min(clamp(rp.rations, 0, 1e4), Math.max(rationsOf(st), rationCap(st)));
  // the day of the last odd job (`work`): set by its route; a page cannot move it back to work twice in a day
  if (p.worked != null || rp.worked != null) p.worked = Math.round(clamp(rp.worked, num(p.worked), clockOf(st.clock.t).day));
  const pointsBefore = pointsAt(p.rank, p.level);
  p.xp = rp.xp == null ? clamp(rp.pts, 0, 1e6) * RULES.xpLegacyPerContract : clamp(rp.xp, 0, 1e9);
  updateProgress(st);
  p.hp = clamp(rp.hp, 0, p.hpMax);
  if (rp.tendedAt != null && p.calling === "novice") p.tendedAt = clamp(rp.tendedAt, num(p.tendedAt), st.clock.t); // a shrine's care
  const sheet = cleanSheet(rp.sheet);
  if (sheet) {
    const stored = p.sheet;
    p.sheet = keepWounds(boundSkills(boundPoints(sheet, stored, Math.max(0, pointsAt(p.rank, p.level) - pointsBefore)), stored, storedT, st.clock.t), rp.sheet, stored);
    // Choices are made by the perk route; a page snapshot cannot add, remove, or replace one. Their skills keep the
    // stored rank, so the choices stay valid.
    const oldPicks = cleanSheet(stored)?.perks || [];
    if (oldPicks.length || Array.isArray(p.sheet.perks)) p.sheet.perks = oldPicks;
    refreshSkills(st, []);
    if (p.sheet.perks) p.sheet.perks = cleanSheet(p.sheet).perks;
  }
  // the page's kit is taken, clamped against bugs and stale pages only; without one the stored kit stays
  p.kit = cleanKit(rp.kit, p.sheet) || p.kit;
  p.living = cleanLiving(rp.living, st.clock.t);
  // the world actives: a page from before them sends none, and the stored record stays
  if (rp.perkUsed !== undefined) p.perkUsed = cleanPerkUsed(rp.perkUsed, st.clock.t);
  if (rp.perkFx !== undefined) p.perkFx = cleanPerkFx(rp.perkFx, p.perkUsed || {}, st.clock.t);
  if (rp.readLand !== undefined) {
    const read = cleanReadLand(rp.readLand, st.clock.t);
    if (read) p.readLand = read;
    else delete p.readLand;
  }
  if (rp.recalled !== undefined) {
    const fact = cleanRecalled(rp.recalled, st);
    if (fact) p.recalled = fact;
    else delete p.recalled;
  }
  p.cargo = rp.cargo === undefined ? p.cargo || emptyCargo() : cleanCargo(rp.cargo); // lots of the province's goods
  // the party's whetstone: a page from before it sends none, and the stored one stays
  if (rp.whetstone !== undefined) p.whetstone = rp.whetstone === true;
  p.camp = { jobs: campJobs({ mates: p.mates, whetstone: p.whetstone, camp: rp.camp && typeof rp.camp === "object" ? { jobs: rp.camp.jobs && typeof rp.camp.jobs === "object" ? rp.camp.jobs : {} } : p.camp }) };
  p.purse = clamp(rp.purse, 0, 1e6);
  st.ledger = cleanLedger(raw.ledger, p.purse);
  st.mateSeq = clamp(raw.mateSeq, st.mateSeq || 0, 1e7);
  st.whoSeq = clamp(raw.whoSeq, st.whoSeq || 0, 1e7);
  const featRoom = 2 + Math.max(0, Math.ceil((st.clock.t - storedT) / 30)); // a fight takes more than half an hour, at most
  st.fighters = cleanFighters(raw.fighters, st, st.fighters, featRoom) || st.fighters || [];
  const feats = cleanFeats(rp.feats, p.feats, featRoom);
  if (feats) p.feats = feats;
  st.folkSeq = clamp(raw.folkSeq, st.folkSeq || 0, 1e7);
  st.folk = cleanFolk(raw.folk, st, st.folk) || st.folk || [];
  st.helpAt = raw.helpAt == null ? st.helpAt ?? null : clamp(raw.helpAt, 0, st.clock.t);
  st.persuaded = cleanPersuaded(raw.persuaded, st);
  st.flirted = cleanPersuaded(raw.flirted, st);
  st.askedOut = cleanPersuaded(raw.askedOut, st, RULES.heart.askRetryDays);
  st.gifted = cleanPersuaded(raw.gifted, st, RULES.heart.giftDays);
  if (raw.patience !== undefined) st.patience = cleanPatience(raw.patience, st);
  st.shopSeq = clamp(raw.shopSeq, st.shopSeq || 0, 1e7);
  if (raw.shops !== undefined || st.shops) st.shops = cleanShops(raw.shops, st, st.shops);
  p.mates = cleanPartyMates(rp.mates, st) || p.mates || [];
  st.debts = (Array.isArray(raw.debts) ? raw.debts : []).slice(0, RULES.debtsMax).filter((d) => d && ID.test(d.id) && prev.places.some((pl) => pl.id === d.place)).map((d) => ({ id: d.id, place: d.place, amount: clamp(d.amount, 0, 1e6), due: clamp(d.due, 0, 1e8), chance: Math.max(0, Math.min(1, num(d.chance))), defaulted: !!d.defaulted }));
  st.stays = (Array.isArray(raw.stays) ? raw.stays : []).slice(0, RULES.staysMax).filter((v) => v && ID.test(v.id) && prev.places.some((pl) => pl.id === v.place && pl.kind === "village")).map((v) => ({ id: v.id, place: v.place, until: clamp(v.until, 0, 1e8), discount: !!v.discount }));
  p.pts = clamp(rp.pts, 0, 1e6);
  const d = rp.dest;
  p.dest = d && typeof d === "object" && passable(grid, clamp(d.x, 0, grid.w - 1), clamp(d.y, 0, grid.h - 1)) ? { x: clamp(d.x, 0, grid.w - 1), y: clamp(d.y, 0, grid.h - 1), place: typeof d.place === "string" && ID.test(d.place) ? d.place : null } : null;
  p.visited = (Array.isArray(rp.visited) ? rp.visited : []).filter((x) => prev.places.some((q) => q.id === x)).slice(0, 40);
  if (Array.isArray(raw.seen) && raw.seen.length === grid.h && raw.seen.every((r) => typeof r === "string" && r.length === grid.w && /^[01]+$/.test(r))) st.seen = raw.seen.slice();
  p.seenPaid = Number.isFinite(Number(rp.seenPaid)) && rp.seenPaid != null ? clamp(rp.seenPaid, 0, grid.w * grid.h) : seenCount(st);
  p.leads = (Array.isArray(rp.leads) ? rp.leads : []).filter((x) => prev.places.some((q) => q.id === x) && !p.visited.includes(x)).slice(0, 40);
  for (const pl of st.places) {
    const r = (raw.places || []).find((x) => x && x.id === pl.id);
    if (r) {
      pl.found = !!r.found;
      pl.trouble = clamp(r.trouble, 0, 1e8);
      if (pl.kind === "dungeon" && r.cleared) pl.cleared = Math.max(1, clamp(r.cleared, 0, st.clock.t));
      else if (pl.kind === "dungeon") delete pl.cleared;
      if (pl.kind === "village" && r.burnt) pl.burnt = clamp(r.burnt, 0, 1e8);
      else delete pl.burnt;
    }
  }
  for (const pe of st.people) {
    const r = (raw.people || []).find((x) => x && x.id === pe.id);
    if (r) {
      pe.met = !!r.met;
      pe.xpMet = rp.xp == null ? pe.met : !!r.xpMet;
      pe.told = !!r.told;
      pe.level = r.level === "card" ? "card" : "stub";
      const look = cleanLook(r.look, pe.look);
      if (look) pe.look = look;
      pe.bond = cleanBond(r.bond, pe);
      pe.deeds = cleanDeeds(r.deeds, st.clock.t);
      const seen = cleanSeen(r.seen, st.clock.t, pe.seen);
      if (seen) pe.seen = seen;
      else delete pe.seen;
      const lover = cleanLover(r.lover, st.clock.t, pe.lover);
      if (lover) pe.lover = lover;
      else delete pe.lover;
      const pet = cleanPet(r.pet, pe.pet);
      if (pet) pe.pet = pet;
      else delete pe.pet;
    }
  }
  // people met on the road are new records: keep them, cleaned, within a cap
  for (const r of Array.isArray(raw.people) ? raw.people.slice(0, 60) : []) {
    if (!r || typeof r.id !== "string" || !ID.test(r.id) || st.people.some((x) => x.id === r.id) || st.people.length >= 60) continue;
    if (r.role !== "traveller") continue;
    const tp = { id: r.id, name: text(r.name, 60), role: "traveller", place: null, faction: "folk", traits: (Array.isArray(r.traits) ? r.traits : []).filter((x) => TRAITS.includes(x)).slice(0, 2), ties: [], level: r.level === "card" ? "card" : "stub", met: !!r.met, xpMet: rp.xp == null ? !!r.met : !!r.xpMet, told: !!r.told };
    const tlook = cleanLook(r.look, null);
    if (tlook) tp.look = tlook;
    if (r.sought) tp.sought = 1; // came looking for the hero (pass P31)
    tp.sex = sexFor(st, { ...tp, sex: r.sex });
    tp.soul = rollSoul(st.seed, tp);
    tp.bond = cleanBond(r.bond, tp);
    tp.deeds = cleanDeeds(r.deeds, st.clock.t);
    const tseen = cleanSeen(r.seen, st.clock.t, null);
    if (tseen) tp.seen = tseen;
    const tlover = cleanLover(r.lover, st.clock.t, null);
    if (tlover) tp.lover = tlover;
    const tpet = cleanPet(r.pet, null);
    if (tpet) tp.pet = tpet;
    st.people.push(tp);
  }
  const rb = raw.band || {};
  const b = st.band;
  b.size = clamp(rb.size, 1, 30);
  b.strength = clamp(rb.strength, 1, 12);
  b.at = cell(grid, rb.at, b.at);
  b.path = cells(grid, rb.path);
  b.leg = clamp(rb.leg, 0, 400);
  b.until = clamp(rb.until, 0, 1e8);
  b.cooldown = clamp(rb.cooldown, 0, 1e8);
  b.mood = clamp(rb.mood, -3, 3);
  b.met = Math.max(clamp(prev.band && prev.band.met, 0, 1e6), clamp(rb.met, 0, 1e6)); // a count only grows
  b.lie = clamp(rb.lie, 0, 1e8);
  if (rb.fed != null) b.fed = clamp(rb.fed, 0, 1e8);
  Object.assign(b, roamClean(rb));
  if (rb.seen) b.seen = cell(grid, rb.seen, b.at);
  else delete b.seen;
  const rg = rb.goal || {};
  b.goal = { kind: ["raid", "prowl", "rest"].includes(rg.kind) ? rg.kind : "rest", place: typeof rg.place === "string" && prev.places.some((x) => x.id === rg.place) ? rg.place : null, phase: rg.phase === "go" ? "go" : "stay" };
  st.lairs = cleanLairs(raw.lairs, prev.lairs, grid, lairRankCap(prev)); // a dangerous province holds lairs above C
  st.raids = cleanRaids(raw.raids, prev.raids, grid, prev.places);
  st.raidSeq = clamp(raw.raidSeq, prev.raidSeq || 0, 1e6);
  st.prowlers = cleanProwlers(raw.prowlers, prev.prowlers, grid);
  st.prowlerSeq = clamp(raw.prowlerSeq, prev.prowlerSeq || 0, 1e7);
  st.companies = cleanCompanies(raw.companies, st.companies, prev.places); // st: the save, migrated (an old one gets them)
  st.houses = cleanHouses(raw.houses, st.houses, prev.people);
  st.sites = cleanSites(raw.sites, prev.sites, grid);
  st.siteSeq = clamp(raw.siteSeq, prev.siteSeq || 0, 1e7);
  st.lost = Object.fromEntries(Object.entries(raw.lost && typeof raw.lost === "object" ? raw.lost : prev.lost || {}).slice(0, 40).filter(([k]) => ID.test(k)).map(([k, v]) => [k, clamp(v, 0, 1e8)]));
  st.job = raw.job === undefined ? (prev.job ? cleanJob(prev.job, st) : null) : cleanJob(raw.job, st);
  st.jobAt = raw.jobAt == null ? (prev.jobAt ?? null) : clamp(raw.jobAt, 0, st.clock.t);
  const from = raw.jobFrom === undefined ? prev.jobFrom : raw.jobFrom;
  st.jobFrom = typeof from === "string" && personById(st, from) ? from : null;
  if (Array.isArray(st.lairs)) {
    st.lairSeq = clamp(raw.lairSeq, prev.lairSeq || 0, 1e6);
    st.lairNext = raw.lairNext == null ? null : clamp(raw.lairNext, 0, 1e8);
  }
  const rgd = raw.guild || {};
  const day = Math.floor(st.clock.t / 1440);
  st.guild.nextPostDay = rgd.nextPostDay == null ? day : Math.round(clamp(rgd.nextPostDay, day, day + RULES.postGapMax));
  st.guild.quietReason = QUIET_REASONS.includes(rgd.quietReason) ? rgd.quietReason : null;
  st.guild.board = (Array.isArray(rgd.board) ? rgd.board.slice(0, RULES.boardMaxSaved) : [])
    .filter((c) => c && typeof c.id === "string" && ID.test(c.id) && ["carry", "scout", "clear", "remove", "quest", "hunt", "survey", "delve", "haul", "tax"].includes(c.kind) && (c.kind !== "haul" || ECON_GOODS.includes(c.good)) && (c.kind !== "tax" || (typeof c.lord === "string" && ID.test(c.lord))) && prev.places.some((x) => x.id === c.target && (!["survey", "delve"].includes(c.kind) || x.kind === "dungeon")) && (c.kind !== "remove" || cleanLair(c, grid)) && (c.kind !== "hunt" || cleanHunt(c, grid)))
    .map((c) => {
      const reward = clamp(c.reward, 0, 500);
      const kind = PAY_KINDS.some((x) => x.kind === c.pay?.kind) ? c.pay.kind : "coins";
      return { ...(c.kind === "scout" && cleanHint(c.hint, grid) ? { hint: cleanHint(c.hint, grid) } : {}), ...(c.kind === "remove" ? cleanLair(c, grid) : {}), ...(c.kind === "remove" && typeof c.lairId === "string" && ID.test(c.lairId) ? { lairId: c.lairId } : {}), ...(c.kind === "hunt" ? cleanHunt(c, grid) : {}), ...(c.kind === "haul" ? { good: c.good, need: clamp(c.need, 1, 20), got: clamp(c.got, 0, 20) } : {}), ...(c.kind === "tax" ? { lord: c.lord } : {}), id: c.id, kind: c.kind, target: c.target, rank: RULES.ranks.includes(c.rank) ? c.rank : "F", reward, due: clamp(c.due, 0, 1e8), taken: !c.done && !!c.taken, done: !!c.done, refused: c.done && ["gone", "broke", "dispute"].includes(c.refused) ? c.refused : null, pay: { kind, coins: contractCoins(kind, reward) }, ...(c.priced && c.taken || c.priced && c.done ? { priced: 1 } : {}) };
    });
  p.active = st.guild.board.filter((c) => c.taken).map((c) => c.id).slice(0, RULES.maxActive);
  if (raw.field !== undefined || st.field) st.field = cleanField(raw.field, st.field, storedT, st.clock.t);
  const rd = raw.dead;
  st.dead = rd && typeof rd === "object" ? { t: clamp(rd.t, 0, 1e8), by: ["beasts", "robbers"].includes(rd.by) ? rd.by : "band", at: typeof rd.at === "string" && prev.places.some((x) => x.id === rd.at) ? rd.at : null } : null;
  const ps = raw.pause;
  st.questAt = raw.questAt == null ? (prev.questAt ?? null) : clamp(raw.questAt, 0, 1e8);
  st.pause = ps && ps.kind === "quest" ? cleanQuestPause(ps, st) : ps && ["band", "beasts", "robbers", "traveller", "raid", "site"].includes(ps.kind) && (ps.kind !== "site" || (st.sites || []).some((x) => x.id === ps.site)) && (ps.kind !== "raid" || (typeof ps.place === "string" && prev.places.some((x) => x.id === ps.place && x.kind === "village")))
    ? { kind: ps.kind, t: clamp(ps.t, 0, 1e8), strength: clamp(ps.strength, 1, 12), ...(ps.level != null && ["band", "raid", "beasts", "robbers"].includes(ps.kind) ? { level: clamp(ps.level, 1, RULES.roam.max) } : {}), terrain: typeof ps.terrain === "string" ? ps.terrain.slice(0, 1) : ".", person: typeof ps.person === "string" && ID.test(ps.person) ? ps.person : null, ...(ps.kind === "raid" ? { place: ps.place } : {}), ...(ps.kind === "beasts" ? { family: FAMILIES.includes(ps.family) ? ps.family : "wolves" } : {}), ...(["beasts", "robbers"].includes(ps.kind) && ps.count != null ? { count: Math.round(clamp(ps.count, 1, 3)) } : {}), ...(ps.kind === "robbers" && ps.count == null && ps.size != null ? { size: Math.round(clamp(ps.size, 2, 12)) } : {}), ...(["beasts", "robbers"].includes(ps.kind) && typeof ps.lair === "string" && (st.guild.board.some((x) => x.id === ps.lair && x.kind === "remove") || (st.lairs || []).some((x) => x.id === ps.lair)) ? { lair: ps.lair } : {}), ...(["beasts", "robbers"].includes(ps.kind) && typeof ps.sortie === "string" && (st.raids || []).some((x) => x.id === ps.sortie) ? { sortie: ps.sortie } : {}), ...(["beasts", "robbers"].includes(ps.kind) && typeof ps.prowler === "string" && (st.prowlers || []).some((x) => x.id === ps.prowler) ? { prowler: ps.prowler } : {}), ...(typeof ps.site === "string" && (st.sites || []).some((x) => x.id === ps.site) ? { site: ps.site } : {}), ...(typeof ps.rescue === "string" && ID.test(ps.rescue) ? { rescue: ps.rescue, victim: TRAVELLERS.includes(ps.victim) ? ps.victim : "caravan" } : {}), ...(ps.kind === "beasts" && typeof ps.hunt === "string" && st.guild.board.some((x) => x.id === ps.hunt && x.kind === "hunt") ? { hunt: ps.hunt } : {}) } : null;
  st.dm = cleanDm(raw.dm, prev.dm, st);
  st.standing = cleanStanding(raw.standing, prev.standing, st);
  st.econ = cleanEcon(raw.econ, prev.econ, st, grid);
  // the province's danger moves in the page's clock: its heat and the economy's first-day means come
  // from the snapshot, bounded; the number is settled here again from them, never taken as sent
  if (st.province && Number.isFinite(st.province.danger) && raw.province && typeof raw.province === "object") {
    const rp = raw.province;
    const hm = RULES.provDanger.heat.max;
    if (Number.isFinite(rp.heat) && rp.heat !== 0) st.province.heat = clampF(rp.heat, -hm, hm);
    else delete st.province.heat;
    if (rp.econ0 && Number.isFinite(rp.econ0.p) && Number.isFinite(rp.econ0.o)) st.province.econ0 = { p: clampF(rp.econ0.p, 0, 100), o: clampF(rp.econ0.o, 0, 100) };
    settleDanger(st);
  }
  // the party's stakes in the province (phase 7): checked against the economy just cleaned
  const holdings = cleanHoldings(raw.party && raw.party.holdings !== undefined ? raw.party.holdings : prev.party && prev.party.holdings, st);
  if (holdings) st.party.holdings = holdings;
  else delete st.party.holdings;
  st.fame = cleanFame(raw.fame, prev.fame, st);
  st.dungeons = cleanDungeons(raw.dungeons, st, grid);
  st.log = (Array.isArray(raw.log) ? raw.log.slice(-RULES.logMax) : []).filter((e) => e && typeof e.k === "string" && /^[a-z]{2,12}$/.test(e.k)).map((e) => ({ t: clamp(e.t, 0, 1e8), k: e.k, ...(typeof e.a === "string" ? { a: text(e.a, 20) } : {}), ...(typeof e.b === "string" ? { b: text(e.b, 20) } : {}), ...(typeof e.c === "string" ? { c: text(e.c, 40) } : {}), ...(e.n != null ? { n: clamp(e.n, -1e6, 1e6) } : {}) }));
  return st;
}

// ---------- files and routes ----------
const SAVE_ID = /^[a-z][a-z0-9]{0,19}$/;
const INDEX = "saves/index.json";
function readJson(host, path) {
  try {
    return JSON.parse(host.fs.read(path));
  } catch (e) {
    return null;
  }
}
const writeJson = (host, path, v) => host.fs.write(path, JSON.stringify(v));
const bad = (status, error, more) => ({ status, json: { error, ...(more || {}) } });
// The list of worlds the start screen shows, newest played first: enough to tell one from another without opening it.
// `name` is the model's name of the province where the voice wrote one (words.json beside the save), else the plain one.
export function indexEntry(st, words) {
  const p = st.party || {};
  const named = words && words.province && typeof words.province.name === "string" ? text(words.province.name, 60) : "";
  const spec = st.province && st.province.spec;
  return {
    id: st.id,
    name: named || st.province.name,
    t: st.clock.t,
    lang: st.lang,
    hero: text(p.name, 40),
    calling: (p.sheet && p.sheet.calling) || "",
    rank: p.rank || "F",
    level: num(p.level) || 1,
    ...(st.dead ? { dead: true } : {}),
    ...(spec && spec.archetype ? { archetype: spec.archetype } : {}),
    ...(st.province && st.province.world ? { provinces: num(st.province.world.size) || 1, kingdoms: num(st.province.world.kingdoms) || 1 } : {}),
  };
}
function writeIndex(host, st) {
  const idx = readJson(host, INDEX) || { saves: [] };
  idx.saves = [indexEntry(st, readJson(host, `saves/${st.id}/words.json`))].concat(idx.saves.filter((x) => x.id !== st.id));
  writeJson(host, INDEX, idx);
}
// ---------- the encyclopedia's base (the design notes) ----------
// What a kind of thing is, as typed entries with stable ids, for the kinds generation needs: places, people's roles,
// places of interest, groups, goods, buildings (the works of a node), crafts and province archetypes. Code decides: each entry fills one of
// the engine's mechanical slots (`slot`, a key of a closed list in this file) and its numbers are read from the tables
// here (`RULES.econ`, `RULES.prov`), so the built-in pack can never disagree with the rules. A world book record points
// at an entry by `ref` (the dm plugin); the encyclopedia never points at the book. An id is opaque (`pack:slug`): code never takes one apart, it looks one up with `dexRef(kind, slot)`. Player packs, their layers, the
// save's snapshot of the entries it used and export are not built.
// The full catalogue: creatures, their families, items, peoples (races) and the five figure types of a
// battle, read from CREATURES, PACKS, ITEMS, RACES and FIGHTER_CALLINGS the same way. The player's own pack (an app
// file beside the saves, `packs/player.json`) layers over the built-in one, later wins by id, and is edited on the
// admin screen (Settings, src/ui/dex). Play does not read the player's pack yet: the save's snapshot and the candidate
// lists that would bring its entries into a world are still to come.
export const DEX_KINDS = ["place", "site", "role", "group", "good", "building", "craft", "province", "creature", "family", "item", "race", "figure"];
// Kinds a player may add new entries to (a slot the engine does not have); the others fill the engine's closed lists.
export const DEX_OPEN = ["creature", "family", "item"];
// The battle's damage kinds (`DAMAGE_KINDS` in plugins/battle), the keys of a creature's `resist`.
export const DEX_DAMAGE = ["cut", "pierce", "crush", "fire", "water", "earth", "air", "arcana", "curses"];
// The parts of an entry's text, each a line per language, for screens and prompts (the design notes section 1).
export const DEX_TEXT = ["about", "look", "habits", "weakness"];
const DEX_SLUG = /^[a-z0-9][a-z0-9_.-]{0,39}$/;
export const DEX_ROLES = ["lord", "guildmaster", "head", "bandit", "traveller"];
export const DEX_GROUPS = ["band", "guild", "company", "house"]; // the last two: other companies and lords' households
const DEX_PACK = "core";
const DEX_ID = /^[a-z][a-z0-9_-]{0,30}:[a-z0-9_.-]{1,80}$/;
const DEX_NAMES = {
  place: {
    town: ["town", "місто"], village: ["village", "село"], castle: ["castle", "замок"], fortress: ["fortress", "фортеця"],
    ruins: ["ruins", "руїни"], dungeon: ["dungeon", "підземелля"], camp: ["raiders' camp", "табір розбійників"],
  },
  role: { lord: ["lord", "володар"], guildmaster: ["guild master", "голова гільдії"], head: ["village head", "старійшина села"], bandit: ["leader of the raiders", "ватажок розбійників"], traveller: ["traveller", "мандрівник"] },
  group: { band: ["raiders", "розбійники"], guild: ["guild", "гільдія"], company: ["adventuring company", "загін шукачів пригод"], house: ["lord's household", "двір володаря"] },
  building: {
    mill: ["mill", "млин"], smithy: ["smithy", "кузня"], tannery: ["tannery", "чинбарня"], mine: ["mine", "копальня"],
    fishery: ["fishery", "рибальня"], market: ["market", "ринок"], weaver: ["weaver's shop", "ткацька"], sawmill: ["sawmill", "лісопилка"],
    saltpan: ["salt pan", "солеварня"], palisade: ["palisade", "частокіл"],
  },
  province: { breadbasket: ["breadbasket", "житниця"], mining: ["mining country", "гірничий край"], border: ["border march", "прикордоння"], trade_crossing: ["trade crossing", "торгове роздоріжжя"], wild: ["wild land", "дика земля"] },
  // the same words as the page's battle.beast.* (src/lib/strings.ts)
  creature: {
    wolf: ["Wolf", "Вовк"], bear: ["Bear", "Ведмідь"], boar: ["Boar", "Кабан"], vermin: ["Vermin", "Гадина"], dead: ["Walking dead", "Мрець"],
    monster: ["Monster", "Чудовисько"], goblin: ["Goblin", "Гоблін"], "goblin-chief": ["Goblin chief", "Ватажок гоблінів"], spider: ["Giant spider", "Павук"],
    "spider-queen": ["Spider queen", "Королева павуків"], orc: ["Orc", "Орк"], "orc-chief": ["Orc chieftain", "Ватажок орків"], golem: ["Golem", "Ґолем"],
    "golem-big": ["Great golem", "Великий ґолем"], folk: ["Wild spirit", "Нечисть"], "folk-big": ["Elder spirit", "Старша нечисть"],
    mythic: ["Mythic beast", "Міфічний звір"], "mythic-big": ["Legendary beast", "Легендарна почвара"],
  },
  // the same words as the start screen's start.people.*
  race: { human: ["Humans", "Люди"], elf: ["Elves", "Ельфи"], dwarf: ["Dwarves", "Дварфи"], demon: ["Demons", "Демони"], beastfolk: ["Beastfolk", "Звіролюди"] },
  // the same words as the page's battle.type.*
  figure: { line: ["Line fighter", "Лінійний боєць"], spear: ["Spearman", "Списник"], arch: ["Archer", "Лучник"], mage: ["Mage", "Маг"], skirm: ["Skirmisher", "Застрільник"] },
};
const dexSlots = () => ({
  place: KINDS,
  site: Object.keys(SITE_KINDS),
  role: DEX_ROLES,
  group: DEX_GROUPS,
  good: ECON_GOODS,
  building: ECON_WORKS,
  craft: Object.entries(RULES.econ.crafts).flatMap(([w, list]) => list.map((c) => `${w}.${c.out}`)),
  province: ECON_ARCHETYPES,
  creature: Object.keys(CREATURES),
  family: FAMILIES,
  item: Object.keys(ITEMS),
  race: RACES,
  figure: Object.keys(FIGHTER_CALLINGS),
});
/** The id of the built-in entry that fills a slot of a kind, or null when the engine has no such slot. */
export function dexRef(kind, slot) {
  const slots = dexSlots()[kind];
  return slots && slots.includes(slot) ? `${DEX_PACK}:${kind}.${slot}` : null;
}
const dexName = (kind, slot) => {
  const n = kind === "good" ? [GOOD_NAMES.en[slot], GOOD_NAMES.uk[slot]]
    : kind === "site" ? [SITE_NAMES.en.kind[slot], SITE_NAMES.uk.kind[slot]]
    : kind === "family" ? [LAIR_FOES.en[slot], LAIR_FOES.uk[slot]]
    : kind === "item" ? [ITEM_NAMES.en[slot], ITEM_NAMES.uk[slot]]
    : (DEX_NAMES[kind] || {})[slot];
  return n ? { en: n[0], uk: n[1] } : { en: slot, uk: slot };
};
const goodRefs = (obj) => Object.fromEntries(Object.entries(obj || {}).map(([g, v]) => [dexRef("good", g), v]));
/** The built-in pack: every slot of every kind as an entry, its numbers read from the rules. Pure. */
export function dexCore() {
  const E = RULES.econ;
  const P = RULES.prov;
  const entries = [];
  const put = (kind, slot, fields) => entries.push({ id: dexRef(kind, slot), kind, slot, by: DEX_PACK, name: dexName(kind, slot), ...fields });
  const full = Object.fromEntries(ECON_GOODS.map((g) => [g, 99]));
  const worksAt = (kind) => (ECON_KINDS.includes(kind) ? startWorks({ kind }, full) : []);
  for (const k of KINDS) put("place", k, { node: ECON_KINDS.includes(k), works: worksAt(k).map((w) => dexRef("building", w)) });
  for (const [k, K] of Object.entries(SITE_KINDS)) put("site", k, { lasting: !!K.lasting, deep: !!K.deep, coins: [...K.coins], guard: K.guard });
  for (const r of DEX_ROLES) put("role", r, {});
  for (const g of DEX_GROUPS) put("group", g, {});
  for (const g of ECON_GOODS) put("good", g, { worth: E.worth[g] || 0 });
  for (const w of ECON_WORKS) {
    put("building", w, {
      at: KINDS.filter((k) => worksAt(k).includes(w)).map((k) => dexRef("place", k)),
      boost: goodRefs(E.workBoost[w]),
      crafts: (E.crafts[w] || []).map((c) => dexRef("craft", `${w}.${c.out}`)),
    });
  }
  for (const [w, list] of Object.entries(E.crafts)) for (const c of list) put("craft", `${w}.${c.out}`, { building: dexRef("building", w), out: dexRef("good", c.out), share: c.share, in: goodRefs(c.in) });
  for (const a of ECON_ARCHETYPES) {
    const c = P.counts[a];
    put("province", a, {
      counts: Object.fromEntries(Object.entries(c).map(([k, r]) => [k, [...r]])),
      look: cleanShape(P.shape[a]), // as newWorld reads it
      ties: { ...P.ties[a] },
    });
  }
  const familyOf = (c) => FAMILIES.find((f) => PACKS[f].includes(c));
  for (const [id, c] of Object.entries(CREATURES)) {
    put("creature", id, {
      family: dexRef("family", familyOf(id)), rank: c.rank, attrs: { ...c.attrs }, armour: c.armour, resist: { ...c.resist }, skills: c.skills.slice(),
      trophy: c.trophy.map((t) => dexRef("item", t)), hp: c.hp, atk: c.atk,
    });
  }
  for (const f of FAMILIES) {
    const p = RULES.family.packs[f];
    put("family", f, {
      many: dexRef("creature", PACKS[f][0]), big: dexRef("creature", PACKS[f][1]), strength: p ? [p[0], p[1]] : null, share: p ? p[2] : 0,
      night: f === "dead", animal: ANIMALS.includes(f),
    });
  }
  for (const [id, it] of Object.entries(ITEMS)) {
    put("item", id, {
      wear: it.slot, rank: it.rank, weight: it.weight, value: it.value, effects: JSON.parse(JSON.stringify(it.effects)),
      ...(it.skill ? { skill: it.skill, hands: it.hands } : {}), ...(it.cls ? { cls: it.cls } : {}),
    });
  }
  for (const r of RACES) put("race", r, { settles: SETTLED.map((k) => dexRef("place", k)) });
  for (const [ty, calling] of Object.entries(FIGHTER_CALLINGS)) put("figure", ty, { calling, skills: Object.keys(QUICK_GEAR_TYPES).filter((s) => QUICK_GEAR_TYPES[s] === ty) });
  return { v: 1, id: DEX_PACK, name: { en: "Freemarch, built in", uk: "Фрімарш, вбудований" }, entries };
}
/**
 * One entry as a pack may give it (will load packs through this): a known kind, an id of the `pack:slug`
 * shape, a slot the engine has, names cut to 60 characters, numbers clamped, references kept only when they have the
 * id's shape. Fields the engine does not read are kept as they came (for the round trip), within 2000 characters each.
 * Null when it is not an entry.
 */
export function cleanDexEntry(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const kind = DEX_KINDS.includes(raw.kind) ? raw.kind : null;
  const id = typeof raw.id === "string" && DEX_ID.test(raw.id) ? raw.id : null;
  const slot = typeof raw.slot === "string" ? raw.slot : "";
  if (!kind || !id || !(dexRef(kind, slot) || (DEX_OPEN.includes(kind) && DEX_SLUG.test(slot)))) return null;
  const ref = (v) => (typeof v === "string" && DEX_ID.test(v) ? v : null);
  const refs = (a) => (Array.isArray(a) ? a.map(ref).filter(Boolean).slice(0, 40) : []);
  const nums = (o, lo, hi) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k]) => ref(k)).map(([k, v]) => [k, clampF(v, lo, hi)]).slice(0, 20));
  const name = {};
  for (const l of ["en", "uk"]) if (raw.name && text(raw.name[l], 60)) name[l] = text(raw.name[l], 60);
  const out = { id, kind, slot, by: ["core", "player", "dm"].includes(raw.by) ? raw.by : "player", name };
  const rank = (v, open) => (RULES.ranks.includes(v) ? v : open ? null : "F");
  const words = (v) => {
    const o = {};
    for (const l of ["en", "uk"]) if (v && text(v[l], 400)) o[l] = text(v[l], 400);
    return Object.keys(o).length ? o : null;
  };
  if (kind === "place") Object.assign(out, { node: !!raw.node, works: refs(raw.works) });
  if (kind === "good") out.worth = clampF(raw.worth, 0, 100);
  if (kind === "site") {
    const c = Array.isArray(raw.coins) ? raw.coins : [0, 0];
    const lo = clamp(c[0], 0, 500);
    Object.assign(out, { lasting: !!raw.lasting, deep: !!raw.deep, coins: [lo, clamp(c[1], lo, 500)], guard: clampF(raw.guard, 0, 1) });
  }
  if (kind === "building") Object.assign(out, { at: refs(raw.at), boost: nums(raw.boost, 0, 5), crafts: refs(raw.crafts) });
  if (kind === "craft") Object.assign(out, { building: ref(raw.building), out: ref(raw.out), share: clampF(raw.share, 0, 1), in: nums(raw.in, 0, 10) });
  if (kind === "province") {
    const counts = {};
    for (const k of ["towns", "castles", "villages", "fortresses"]) {
      const r = raw.counts && Array.isArray(raw.counts[k]) ? raw.counts[k] : [RULES.prov.min[k], RULES.prov.min[k]];
      const lo = clamp(r[0], RULES.prov.min[k], RULES.prov.max[k]);
      counts[k] = [lo, clamp(r[1], lo, RULES.prov.max[k])];
    }
    const ties = {};
    for (const k of ["rival", "pact", "kin"]) ties[k] = clampF(raw.ties && raw.ties[k], 0, 10);
    Object.assign(out, { counts, look: cleanShape(raw.look) || {}, ties });
  }
  if (kind === "creature") {
    const a = raw.attrs && typeof raw.attrs === "object" ? raw.attrs : {};
    const attrs = Object.fromEntries(ATTRS.map((k) => [k, clamp(a[k] ?? 3, 1, 10)]));
    const resist = {};
    for (const k of DEX_DAMAGE) if (raw.resist && Number.isFinite(Number(raw.resist[k])) && clamp(raw.resist[k], -3, 3)) resist[k] = clamp(raw.resist[k], -3, 3);
    const skills = (Array.isArray(raw.skills) ? raw.skills : []).filter((s, i, all) => (CREATURE_SKILLS[s] || QUICK_BATTLE_ACTIVES[s]) && all.indexOf(s) === i).slice(0, 4);
    Object.assign(out, {
      family: ref(raw.family), rank: rank(raw.rank), attrs, armour: clamp(raw.armour, 0, 10), resist, skills, trophy: refs(raw.trophy).slice(0, 6),
      // derived, as `beast` makes them, so an entry can never carry health or attack its attributes do not give
      hp: Math.round((1 + RULES.beastAttr * (attrs.end - 3)) * 1000) / 1000, atk: Math.round((1 + RULES.beastAttr * (attrs.mig - 3)) * 1000) / 1000,
    });
  }
  if (kind === "family") {
    const st = Array.isArray(raw.strength) ? raw.strength : null;
    const lo = st ? clamp(st[0], 1, 12) : 0;
    Object.assign(out, {
      many: ref(raw.many), big: ref(raw.big), strength: st ? [lo, clamp(st[1], lo, 12)] : null, share: clampF(raw.share, 0, 100),
      night: !!raw.night, animal: !!raw.animal,
    });
  }
  if (kind === "item") {
    const wear = [...SLOTS, "belt", "goods"].includes(raw.wear) ? raw.wear : "goods";
    const e = raw.effects && typeof raw.effects === "object" ? raw.effects : {};
    const effects = {};
    if (e.atk != null) effects.atk = clampF(e.atk, 0, 3);
    if (e.armour != null) effects.armour = clamp(e.armour, 0, 20);
    if (e.attr && ATTRS.includes(e.attr.attr)) effects.attr = { attr: e.attr.attr, n: clamp(e.attr.n, -3, 3) };
    if (e.heal != null) effects.heal = clampF(e.heal, 0, 1);
    Object.assign(out, { wear, rank: rank(raw.rank, true), weight: clamp(raw.weight, 0, 50), value: clamp(raw.value, 0, 10000), effects });
    if (wear === "weapon") Object.assign(out, { skill: SKILL_NAMES[raw.skill] ? raw.skill : "blades", hands: raw.hands === 2 ? 2 : 1 });
    if (wear === "armour") out.cls = ARMOUR_CLASS[raw.cls] ? raw.cls : "light";
  }
  if (kind === "race") out.settles = refs(raw.settles);
  if (kind === "figure") Object.assign(out, { calling: text(raw.calling, 40) || FIGHTER_CALLINGS[slot], skills: (Array.isArray(raw.skills) ? raw.skills : []).filter((s, i, all) => SKILL_NAMES[s] && all.indexOf(s) === i) });
  if (raw.text && typeof raw.text === "object") {
    const t = {};
    for (const k of DEX_TEXT) if (words(raw.text[k])) t[k] = words(raw.text[k]);
    if (Object.keys(t).length) out.text = t;
  }
  for (const [k, v] of Object.entries(raw)) {
    if (k in out || k === "slot" || k === "text") continue;
    const j = JSON.stringify(v);
    if (j && j.length <= 2000) out[k] = JSON.parse(j);
  }
  return out;
}

// The player's own pack: one app file beside the saves, so a new world or a deleted one leaves it alone
// (an app's `data/` is never merged by an engine update, the design notes). Written only by the admin screen.
const DEX_PLAYER_FILE = "packs/player.json";
const DEX_PLAYER_MAX = 2000;
const DEX_PLAYER_NAME = { en: "My entries", uk: "Мої записи" };
/**
 * The player's pack as the file or the admin screen gives it: every entry through the clean function, the first of an
 * id kept, at most 2000. A copy of a built-in entry keeps its id (so it wins over the built-in one) and becomes the
 * player's. `refused` counts what was dropped. Pure.
 */
export function cleanDexPack(raw) {
  const entries = [];
  const seen = new Set();
  let refused = 0;
  const list = raw && Array.isArray(raw.entries) ? raw.entries : [];
  for (const e of list.slice(0, DEX_PLAYER_MAX)) {
    const c = cleanDexEntry(e);
    if (!c || seen.has(c.id)) {
      refused++;
      continue;
    }
    if (c.by === "core") c.by = "player";
    seen.add(c.id);
    entries.push(c);
  }
  return { v: 1, id: "player", name: { ...DEX_PLAYER_NAME }, entries, refused: refused + Math.max(0, list.length - DEX_PLAYER_MAX) };
}
/**
 * The encyclopedia in layers: the built-in pack, then the player's, later wins by id. Each entry says the pack it came
 * from (`layer`) and, when it replaces a built-in one, `over: true`. Pure.
 */
export function dexLayers(core, player) {
  const all = new Map(core.entries.map((e) => [e.id, { ...e, layer: core.id }]));
  for (const e of player.entries) all.set(e.id, { ...e, layer: player.id, ...(all.has(e.id) ? { over: true } : {}) });
  return {
    v: 1,
    packs: [core, player].map((p) => ({ id: p.id, name: p.name, count: p.entries.length })),
    entries: [...all.values()],
  };
}

// ---------- the towns a save keeps ----------
// The page makes a town (graph and plans, plugins/town) and sends it here once; from then on the save owns it and a new
// version of the generator cannot change it. Written once per part: the first graph and the first plan of a quarter win, a
// later PUT only adds quarters it does not have yet. Only the shape is checked (the page that made a plan is trusted; the
// check keeps a bug from writing a file nobody can read).
const TOWN_FILE_MAX = 600000;
const TOWN_QUARTERS_MAX = 16;
const townFile = (id, place) => `saves/${id}/towns/${place}.json`;
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
function townGraphOk(g) {
  return isObj(g) && Array.isArray(g.quarters) && g.quarters.length >= 1 && g.quarters.length <= TOWN_QUARTERS_MAX && g.quarters.every((q) => isObj(q) && typeof q.id === "string" && q.id.length <= 40);
}
function townPlanOk(p) {
  return isObj(p) && Array.isArray(p.buildings) && Number.isFinite(p.w) && Number.isFinite(p.h) && p.w >= 1 && p.w <= 300 && p.h >= 1 && p.h <= 300;
}
/** The saved town of a place with what the page sent added; null when what was sent is not a town. Pure. */
export function mergeTown(st, saved, sent) {
  const old = saved && saved.v === 1 && saved.seed === st.seed && townGraphOk(saved.graph) ? saved : null;
  const graph = old ? old.graph : sent && townGraphOk(sent.graph) ? sent.graph : null;
  if (!graph) return null;
  const ids = new Set(graph.quarters.map((q) => q.id));
  const plans = {};
  const offered = sent && isObj(sent.plans) ? sent.plans : {};
  for (const k of Object.keys(offered)) if (ids.has(k) && townPlanOk(offered[k])) plans[k] = offered[k];
  if (old) for (const k of Object.keys(old.plans || {})) if (ids.has(k) && townPlanOk(old.plans[k])) plans[k] = old.plans[k];
  return { v: 1, seed: st.seed, graph, plans };
}
export function handleRoute(req, host) {
  const path = `/${String(req.path || "").replace(/^\/+/, "")}`;
  if (path === "/land/dex") return req.method === "GET" ? { status: 200, json: dexCore() } : bad(405, "method not allowed"); // the built-in encyclopedia (phase 8)
  // the encyclopedia in layers and the player's own pack: the admin screen reads both and writes the second
  if (path === "/land/dex/all") return req.method === "GET" ? { status: 200, json: dexLayers(dexCore(), cleanDexPack(readJson(host, DEX_PLAYER_FILE))) } : bad(405, "method not allowed");
  if (path === "/land/dex/player") {
    if (req.method === "GET") return { status: 200, json: cleanDexPack(readJson(host, DEX_PLAYER_FILE)) };
    if (req.method !== "PUT") return bad(405, "method not allowed");
    const sent = req.body && typeof req.body === "object" && Array.isArray(req.body.entries) ? req.body : null;
    if (!sent) return bad(400, "an entries list is required");
    const pack = cleanDexPack(sent);
    writeJson(host, DEX_PLAYER_FILE, { v: pack.v, id: pack.id, name: pack.name, entries: pack.entries });
    return { status: 200, json: pack };
  }
  if (path !== "/land/saves" && !path.startsWith("/land/saves/")) return null;
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const parts = path.split("/").slice(3);
  if (!parts.length) {
    if (req.method === "GET") return { status: 200, json: { saves: (readJson(host, INDEX) || { saves: [] }).saves } };
    if (req.method !== "POST") return bad(405, "method not allowed");
    const id = typeof body.id === "string" ? body.id : "w1";
    if (!SAVE_ID.test(id)) return bad(400, "bad save id");
    if (readJson(host, `saves/${id}/state.json`) && !body.replace) return bad(409, "a world with this id exists; send replace: true to overwrite it");
    const seed = text(body.seed, 60) || `${id}|${new Date().toISOString()}`;
    const shape = cleanShape(body.shape);
    const sent = body.province && typeof body.province === "object" ? body.province : null;
    // a world of many provinces when the setup is sent: its skeleton first, then the start province drawn
    // from its record, with what the player changed on the start screen; none keeps one province, as before
    const world = body.world && typeof body.world === "object" ? makeWorld(seed, body.world, langOf(body.lang)) : null;
    const draw = world ? drawSpecOf(world, world.start, sent) : null;
    // a province spec is optional: none gives today's province
    const w = draw
      ? newWorld({ seed, lang: body.lang, shape, terms: body.terms, province: draw.province, races: draw.races, seat: draw.seat, capital: draw.capital, danger: draw.danger })
      : newWorld({ seed, lang: body.lang, shape, terms: body.terms, province: sent });
    w.grid.shape = shape;
    w.state.id = id;
    applyHero(w.state, cleanHeroSpec(body.hero)); // the hero made on the start screen; none keeps today's
    if (world) {
      const rec = provinceOf(world, world.start);
      if (shape) rec.shape = shape; // the land the direction asked for is the land drawn
      noteDrawn(world, world.start, w.state);
      w.state.province.world = { size: world.provinces.length, kingdoms: world.kingdoms.length, kingdom: rec.kingdom, start: world.start, ...(rec.capital ? { capital: true } : {}) };
      w.state.province.exits = provinceExits(world, world.start, w.grid, w.state.places); // the borders to cross (phase 2)
    }
    writeJson(host, `saves/${id}/grid.json`, w.grid);
    writeJson(host, `saves/${id}/state.json`, w.state);
    if (world) writeJson(host, `saves/${id}/world.json`, world);
    else host.fs.remove(`saves/${id}/world.json`);
    host.fs.remove(`saves/${id}/words.json`);
    host.fs.remove(`saves/${id}/portraits.json`);
    host.fs.remove(`saves/${id}/talks`);
    host.fs.remove(`saves/${id}/towns`);
    host.fs.remove(`saves/${id}/provinces`);
    host.fs.remove(`saves/${id}/book.json`);
    for (const f of ["memory", "said", "vectors", "embed"]) host.fs.remove(`saves/${id}/${f}.json`);
    writeIndex(host, w.state);
    return { status: 201, json: { state: w.state, grid: w.grid, world } };
  }
  const id = parts[0];
  if (!SAVE_ID.test(id)) return bad(400, "bad save id");
  const st = migrateProgress(readJson(host, `saves/${id}/state.json`));
  const grid = readJson(host, `saves/${id}/grid.json`);
  if (!st || !grid) return bad(404, "no such world");
  ensureEcon(st, grid); // a world from before the economy: built here, where the land is at hand
  // a world of many provinces from before phase 2: its province gets its border crossings
  if (st.province && st.province.world && !Array.isArray(st.province.exits) && ensureExits(st, grid, readJson(host, `saves/${id}/world.json`))) writeJson(host, `saves/${id}/state.json`, st);
  layBuiltRoads(st, grid); // the roads the party opened live in the state, not in grid.json
  if (parts.length === 1) {
    if (req.method === "GET") return { status: 200, json: { state: st, grid } };
    if (req.method === "DELETE") {
      host.fs.remove(`saves/${id}`);
      const idx = readJson(host, INDEX) || { saves: [] };
      idx.saves = idx.saves.filter((x) => x.id !== id);
      writeJson(host, INDEX, idx);
      return { status: 200, json: { ok: true } };
    }
    return bad(405, "method not allowed");
  }
  const act = parts[1];
  // the world's skeleton: null for a world of one province made before it
  if (act === "world" && parts.length === 2) {
    if (req.method !== "GET") return bad(405, "method not allowed");
    return { status: 200, json: { world: readJson(host, `saves/${id}/world.json`) } };
  }
  // the party crosses a border into a neighbour: the province left goes to its own file, the next is
  // loaded, or drawn from its record on the first visit
  if (act === "cross" && parts.length === 2) {
    if (req.method !== "POST") return bad(405, "method not allowed");
    const world = readJson(host, `saves/${id}/world.json`);
    const load = (pid) => {
      const kept = readJson(host, `saves/${id}/provinces/${pid}/state.json`);
      const kg = readJson(host, `saves/${id}/provinces/${pid}/grid.json`);
      return kept && kept.part && kg ? { grid: kg, part: kept.part, party: kept.party || {}, seqs: {}, t: kept.t } : null;
    };
    const r = crossInto(st, grid, world, typeof body.to === "string" ? body.to : "", load);
    if (r.error) return bad(r.error === "no_world" || r.error === "not_a_neighbour" ? 404 : 409, r.error);
    writeJson(host, `saves/${id}/provinces/${r.from}/state.json`, r.out);
    writeJson(host, `saves/${id}/provinces/${r.from}/grid.json`, r.outGrid);
    writeJson(host, `saves/${id}/grid.json`, r.grid);
    writeJson(host, `saves/${id}/state.json`, st);
    writeJson(host, `saves/${id}/world.json`, world);
    writeIndex(host, st);
    return { status: 200, json: { state: st, grid: r.grid, world } };
  }
  if (act === "state" && req.method === "PUT") {
    const before = (st.folk || []).map((p) => p.id);
    const merged = mergeSnapshot(st, body.state, grid);
    if (!merged) return bad(400, "a state object is required");
    writeJson(host, `saves/${id}/state.json`, merged);
    // a passer-by the full list forgot (`meetFolk`) takes their talk and its recaps along
    const gone = before.filter((pid) => !(merged.folk || []).some((p) => p.id === pid));
    if (gone.length) {
      const recapsFile = `saves/${id}/talks/recaps.json`;
      const recaps = readJson(host, recapsFile);
      for (const pid of gone) {
        host.fs.remove(`saves/${id}/talks/${pid}.json`);
        if (recaps && typeof recaps === "object") delete recaps[pid];
      }
      if (recaps && typeof recaps === "object") writeJson(host, recapsFile, recaps);
    }
    writeIndex(host, merged);
    return { status: 200, json: { ok: true, t: merged.clock.t } };
  }
  if (act === "town" && parts.length === 3) {
    const place = st.places.find((p) => p.id === parts[2] && (p.kind === "town" || p.kind === "village"));
    if (!place) return bad(404, "no such settlement");
    const file = townFile(id, place.id);
    const saved = readJson(host, file);
    if (req.method === "GET") return { status: 200, json: { town: saved && saved.v === 1 && saved.seed === st.seed ? saved : null } };
    if (req.method !== "PUT") return bad(405, "method not allowed");
    const merged = mergeTown(st, saved, body);
    if (!merged) return bad(400, "a town needs a graph with quarters");
    if (JSON.stringify(merged).length > TOWN_FILE_MAX) return bad(413, "the town is too large to keep");
    writeJson(host, file, merged);
    return { status: 200, json: { town: merged } };
  }
  if (req.method !== "POST") return bad(405, "method not allowed");
  // the reserve path (decision 1): the plugin runs the same rules, for tests and for an `onTick` later
  if (act === "advance") {
    const out = advance(st, grid, body.minutes);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { used: out.used, events: out.events, pause: out.pause, state: st } };
  }
  if (act === "resolve") {
    const out = resolve(st, grid, body.choice, { toEnd: body.toEnd === true });
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "restart") {
    const out = restartParty(st, grid, cleanHeroSpec(body.hero)); // the hero panel after the fall
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    writeIndex(host, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "travel") {
    const out = travelTo(st, grid, clamp(body.x, 0, grid.w - 1), clamp(body.y, 0, grid.h - 1));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "camp" || act === "lodge" || act === "wake") {
    const out = act === "camp" ? campParty(st, body.hours) : act === "lodge" ? lodge(st) : wakeParty(st);
    if (!out.ok) return bad(409, out.error);
    if (act === "camp" && typeof body.meal === "string") {
      const meal = supper(st, grid, body.meal);
      if (meal.ok) { out.events.push(...meal.events); out.meal = meal.meal; }
    }
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "rations") {
    const out = buyRations(st, body.n);
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "supper") {
    const out = supper(st, grid, typeof body.meal === "string" ? body.meal : "auto");
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "living") {
    const out = setLiving(st, String(body.level || ""));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "perk") {
    const out = choosePerk(st, String(body.id || ""));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "face") {
    const out = chooseLook(st, String(body.person || ""), String(body.face || ""));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "work") {
    const out = work(st, grid, String(body.job || ""), !!body.ask);
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "train") {
    const out = trainSkill(st, grid, String(body.skill || ""), String(body.who || "hero"));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "buy" || act === "haggle" || act === "repair" || act === "heal" || act === "whetstone") {
    const trader = String(body.trader || "");
    const out = act === "buy" ? buyOffer(st, trader, typeof body.offer === "string" ? body.offer : Number(body.offer))
      : act === "repair" ? repairItems(st, trader, typeof body.item === "string" ? body.item : null)
        : act === "heal" ? payHealer(st, trader)
          : act === "whetstone" ? buyWhetstone(st, trader)
            : haggleShop(st, trader);
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (["equip", "unequip", "belt", "discard", "use", "sell", "swapset"].includes(act)) {
    const item = String(body.item || "");
    const out = act === "swapset" ? swapSet(st, Number(body.set))
      : act === "equip" ? equipItem(st, item, typeof body.slot === "string" ? body.slot : null)
      : act === "unequip" ? unequipSlot(st, String(body.slot || ""))
        : act === "belt" ? beltItem(st, item, body.at === undefined ? NaN : body.at)
          : act === "discard" ? discardItem(st, item)
            : act === "sell" ? sellItem(st, item, String(body.trader || ""))
              : useItem(st, item);
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "point") {
    const out = spendPoint(st, String(body.attr || ""));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "settle") {
    const out = settleContract(st, String(body.contract || ""), String(body.choice || ""));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ...out, state: st } };
  }
  if (act === "take" || act === "drop") {
    const out = act === "take" ? takeContract(st, String(body.contract || "")) : dropContract(st, String(body.contract || ""));
    if (!out.ok) return bad(409, out.error);
    writeJson(host, `saves/${id}/state.json`, st);
    return { status: 200, json: { ok: true, state: st } };
  }
  return bad(404, "no such route");
}
