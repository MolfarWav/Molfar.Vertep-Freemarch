// Plays the first slice's world with no screen and no model: a simple bot walks the province and takes guild
// contracts, and the log it leaves should read like a small living province.
// Run: bun scripts/headless.ts [days=30] [seed=kingmaker] [lang=en]
import * as L from "../plugins/land/plugin.js";

export type BotStyle = "default" | "cautious" | "brawler" | "spender" | "investor";
export type Bot = { emptyDays: number; maxEmptyDays: number; fights: number; pays: number; flees: number; downs: number; contractsDone: number; events: number; raidNights: number; inns: number; camps: number; rations: number; hungry: number; firstContractDay: number | null };

// One decision of the bot at a pause: talk to a traveller, pay a small toll, fight when healthy, flee when hurt.
function choose(st: any, style: BotStyle): string {
  if (st.pause.kind === "traveller") return "talk";
  if (st.pause.kind === "site") return "explore";
  if (st.pause.kind === "guest") return "accept";
  if (st.pause.kind === "quest") return "pass"; // the bot plays no text quests
  if (style === "brawler") return st.pause.kind === "raid" ? "defend" : "fight";
  if (st.pause.kind === "raid") return st.party.hp >= 4 ? "defend" : "hide";
  if (style === "cautious" && st.pause.kind === "band" && st.party.purse >= L.tollOf(st)) return "pay";
  if (st.pause.kind === "band" && st.party.purse >= L.tollOf(st) && st.party.purse > 30) return "pay";
  return st.party.hp >= 4 ? "fight" : "flee";
}
// The bot's errand: take work at the guild, walk to what a contract names, come back.
// The investor: coins over a reserve go into the province where it stands: a village's dues, the
// cheapest work the place takes, a plot in the town, a share in a road's caravan.
const RESERVE = 120;
function invest(st: any) {
  if (st.pause || st.party.path.length) return;
  const at = L.placeAtCell(st, st.party.at[0], st.party.at[1]);
  if (!at || !L.econNode(st, at.id) || L.lotBlock(st, at.id)) return;
  const spare = () => st.party.purse - RESERVE;
  const node = L.econNode(st, at.id);
  if (node.owes >= 1 && spare() >= node.owes) L.payDues(st, at.id);
  const work = L.investOptions(st, at.id).sort((a: any, b: any) => a.cost - b.cost)[0];
  if (work && spare() >= work.cost) L.investWork(st, at.id, work.work);
  if (at.kind === "town" && !(st.party.holdings && st.party.holdings.plot) && spare() >= L.plotPrice(st, at.id)) L.tradePlot(st, at.id, "buy");
  for (const r of L.shareOptions(st, at.id)) if (spare() >= L.RULES.econ.invest.share.step) L.tradeShare(st, at.id, r.to, "in");
}
// Upkeep in a settlement: a piece worn to `MEND_AT` (the spender: any wear) goes to the smith, and a
// grave or serious injury nobody in the party can treat goes to the priest, when the purse keeps `UPKEEP_RESERVE` after.
const MEND_AT = 50, UPKEEP_RESERVE = 10;
function upkeep(st: any, style: BotStyle) {
  if (st.pause || st.party.path.length || st.party.rest) return;
  const at = L.placeAtCell(st, st.party.at[0], st.party.at[1]);
  if (!at || !["town", "village"].includes(at.kind)) return;
  const worn = L.repairList(st, null).filter((x: any) => style === "spender" || x.hp <= MEND_AT);
  const cost = worn.reduce((n: number, x: any) => n + x.price, 0);
  if (worn.length && st.party.purse - cost >= UPKEEP_RESERVE) {
    const smith = L.meetFolk(st, at.id, "smithy-bot:0", "smith");
    if (smith.ok) for (const x of worn) L.repairItems(st, smith.id, x.id);
  }
  const hurt = L.healerList(st).filter((x: any) => style === "spender" || x.sev !== "light");
  const fee = hurt.reduce((n: number, x: any) => n + x.price, 0);
  if (hurt.length && st.party.purse - fee >= UPKEEP_RESERVE) {
    const priest = L.meetFolk(st, at.id, "chapel-bot:0", "priest");
    if (priest.ok) L.payHealer(st, priest.id);
  }
}
// A haul, only with BOT_HAUL=1, so the default runs and their baselines stay as they were: the bot buys the
// lots still owed at the nearest place that can spare them (a cart from the town first when its hands cannot hold them),
// walks to the place that asked, and land sells them on arrival (`econErrandAt`). It gives the haul up when no place
// can spare the good or the purse cannot pay for it.
const HAUL_BOT = process.env.BOT_HAUL === "1";
// Forced injuries, only with BOT_INJURY=<days>: every that many world days the hero takes one fall's injury
// roll (light, serious or grave, as a fight would roll it), so a run shows the bot paying a healer (`spending.healer`).
const INJURY_EVERY = Number(process.env.BOT_INJURY || 0);
export const forcedWounds: Record<string, number> = {}; // the forced rolls by severity, for the summary
export const haulDrops: Record<string, number> = {}; // why the bot gave hauls up, for the summary
const giveUp = (st: any, c: any, why: string) => { haulDrops[why] = (haulDrops[why] || 0) + 1; haulsLeft.add(c.id); L.dropContract(st, c.id); };
// the nearest found place, not the one that asked, that can spare `want` lots of the good for at most `coins`
function haulSource(st: any, c: any, want: number, coins: number): { x: any; q: { n: number; coins: number } } | null {
  const at = st.party.at;
  const far = (x: any) => Math.max(Math.abs(x.x - at[0]), Math.abs(x.y - at[1]));
  return st.places
    .filter((x: any) => x.id !== c.target && x.found && L.econNode(st, x.id))
    .map((x: any) => ({ x, q: L.lotQuote(st, x.id, c.good, want, "buy") }))
    .filter((s: any) => s.q.n >= want && s.q.coins <= coins)
    .sort((a: any, b: any) => far(a.x) - far(b.x))[0] || null;
}
// whether the bot takes a haul from the board: a place spares the lots and the purse pays for them and for a cart when
// the party's hands cannot hold them; a haul it gave up once is not taken again
const haulsLeft = new Set<string>();
function canHaul(st: any, c: any, town: any): boolean {
  if (haulsLeft.has(c.id)) return false;
  const cargo = L.cargoOf(st);
  const want = c.need - (c.got || 0);
  const cart = !cargo.cart && L.cargoCap(st) - L.cargoLots(cargo) < want ? L.cartPrice(st, town.id) : 0;
  if (cargo.cart && L.cargoCap(st) - L.cargoLots(cargo) < want) return false;
  const src = haulSource(st, c, want, st.party.purse - cart);
  return !!src;
}
// a walk the haul needs; a place the party cannot walk to ends the haul
function go(st: any, grid: any, c: any, to: any): void {
  const r: any = L.travelTo(st, grid, to.x, to.y);
  if (!r.ok) giveUp(st, c, `no way: ${r.error}`);
}
function haulErrand(st: any, grid: any, c: any, town: any): void {
  const p = st.party;
  const left = c.need - (c.got || 0);
  const cargo = L.cargoOf(st);
  const have = cargo.lots[c.good] || 0;
  const target = L.placeById(st, c.target);
  const here = L.placeAtCell(st, p.at[0], p.at[1]);
  if (have >= left) {
    // standing there already (arrival sold nothing then): sell where it is asked
    if (here?.id === target.id) { if (!(L.tradeLots(st, target.id, c.good, left, "sell") as any).ok) giveUp(st, c, "sell refused"); }
    else go(st, grid, c, target);
    return;
  }
  const want = left - have;
  // no room for the lots: a cart from the town, or the haul is given up
  if (L.cargoCap(st) - L.cargoLots(cargo) < want) {
    if (cargo.cart) return giveUp(st, c, "cart full");
    if (here?.id !== town.id) return go(st, grid, c, town);
    if (p.purse < L.cartPrice(st, town.id)) giveUp(st, c, "no coins for a cart");
    else if (!(L.tradeCart(st, "buy") as any).ok) giveUp(st, c, "cart refused");
    return;
  }
  const src = haulSource(st, c, want, p.purse);
  if (!src) return giveUp(st, c, "no place spares it");
  if (here?.id === src.x.id) {
    const r: any = L.tradeLots(st, src.x.id, c.good, want, "buy");
    if (!r.ok) giveUp(st, c, `buy refused: ${r.error}`);
    return;
  }
  go(st, grid, c, src.x);
}
function errand(st: any, grid: any) {
  const p = st.party;
  if (p.path.length || p.rest) return;
  const town = L.placeById(st, st.guild.place);
  const atTown = p.at[0] === town.x && p.at[1] === town.y;
  const active = st.guild.board.filter((c: any) => c.taken);
  if (st.escort) return; // the caravan leads
  if (active.length) {
    const c = active[0];
    if (c.kind === "haul") return haulErrand(st, grid, c, town);
    if (c.kind === "escort") {
      if (!atTown) L.travelTo(st, grid, town.x, town.y);
      else if (!(L.startEscort(st, grid, c.id) as any).ok) L.dropContract(st, c.id);
      return;
    }
    const target = L.placeById(st, c.target);
    // a lair is a spot of its own; a scout contract with a circle sends the bot to the circle's middle first, as a player
    // would, and on to the place once it stands there and has not seen it; a hidden place with no hint (an old save) is
    // walked toward from a distance the party can see
    let goal = [target.x, target.y];
    if (c.kind === "remove" && c.at) goal = c.at;
    else if (c.kind === "hunt" && c.area) {
      // inside the circle the bot walks a ring round its middle, an hour at a time, as a hunter would
      const a = c.area, k = L.clockOf(st.clock.t).hour % 4, off = [[1, 0], [0, 1], [-1, 0], [0, -1]][k];
      const x = Math.max(0, Math.min(grid.w - 1, a.x + Math.round(off[0] * a.r / 2))), y = Math.max(0, Math.min(grid.h - 1, a.y + Math.round(off[1] * a.r / 2)));
      goal = L.passable(grid, x, y) ? [x, y] : [a.x, a.y];
    } else if (c.kind === "scout" && c.hint?.k === "area" && !target.found && !(p.at[0] === c.hint.x && p.at[1] === c.hint.y)) goal = [c.hint.x, c.hint.y];
    L.travelTo(st, grid, goal[0], goal[1]);
    return;
  }
  if (!atTown) {
    L.travelTo(st, grid, town.x, town.y);
    return;
  }
  // scouting first, then letters; every fifth errand is a walk into the fog instead
  if (p.pts > 0 && p.pts % 5 === 0 && !p.wandered) {
    p.wandered = true;
    // a place a rumour pointed to comes before a walk into the fog
    const lead = (p.leads || []).map((id: string) => L.placeById(st, id)).find((x: any) => x);
    if (lead && L.travelTo(st, grid, lead.x, lead.y).ok) return;
    let best: number[] | null = null;
    let bd = 1e9;
    for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) if (!L.isSeen(st, x, y) && L.passable(grid, x, y)) {
      const d = Math.max(Math.abs(x - p.at[0]), Math.abs(y - p.at[1]));
      if (d > 6 && d < bd) { bd = d; best = [x, y]; }
    }
    if (best && L.travelTo(st, grid, best[0], best[1]).ok) return;
  }
  if (p.pts % 5 !== 0) p.wandered = false;
  const rank: any = { scout: 0, carry: 1, tax: 1, haul: 1, clear: 2, remove: 3, quest: 4, hunt: 5, escort: 6 };
  if (process.env.BOT_FIRST && rank[process.env.BOT_FIRST] != null) rank[process.env.BOT_FIRST] = -1; // a check of one kind: the bot takes it before the others
  // the bot does not go underground: dungeon contracts stay on the board for a person; hauls too, unless BOT_HAUL=1
  const skip = HAUL_BOT ? ["survey", "delve"] : ["survey", "delve", "haul"];
  for (const c of st.guild.board.filter((x: any) => !x.taken && !x.done && !skip.includes(x.kind) && (x.kind !== "haul" || canHaul(st, x, town))).sort((x: any, y: any) => rank[x.kind] - rank[y.kind]).slice(0, 2)) L.takeContract(st, c.id);
}

export function play(seed: string, days: number, lang: string, print: boolean, style: BotStyle = "default", shape: any = null) {
  const { state: st, grid } = L.newWorld({ seed, lang, shape, diagnostics: true });
  st.xpBy = {}; // XP by source, for the summary (not saved)
  if (style === "spender") L.setLiving(st, "comfortable");
  const stats: Bot = { emptyDays: 0, maxEmptyDays: 0, fights: 0, pays: 0, flees: 0, downs: 0, contractsDone: 0, events: 0, raidNights: 0, inns: 0, camps: 0, rations: 0, hungry: 0, firstContractDay: null };
  const said = (e: any) => `${print ? "    " : ""}${L.eventText(st, e, lang)}`;
  const near = (cell: number[]) => {
    const p = st.places.reduce((b: any, x: any) => (b == null || Math.max(Math.abs(x.x - cell[0]), Math.abs(x.y - cell[1])) < Math.max(Math.abs(b.x - cell[0]), Math.abs(b.y - cell[1])) ? x : b), null);
    const d = Math.max(Math.abs(p.x - cell[0]), Math.abs(p.y - cell[1]));
    return d === 0 ? p.name : `${d} cells from ${p.name}`;
  };
  const reached: Record<string, number> = { F: 0 }, contracts: Record<string, number> = { F: 0, E: 0, D: 0, C: 0, B: 0 };
  let activeRank = "F";
  const skillReached: Record<string, Record<number, number>> = {};
  const offeredKind = new Map<string, string>();
  const kinds: { offered: Record<string, number>; done: Record<string, number> } = { offered: {}, done: {} };
  const tally = (e: any) => { if (e.k === "done") { const kind = offeredKind.get(e.a) || "?"; kinds.done[kind] = (kinds.done[kind] || 0) + 1; } if (e.k === "skillup") { const times = skillReached[e.a] ||= {}; for (let n = 2; n <= e.n; n++) times[n] ??= e.t / 1440; } if (e.k === "raidnight") stats.raidNights++; if (e.k === "hungry") stats.hungry++; if (e.k === "done") { contracts[activeRank]++; if (stats.firstContractDay === null) stats.firstContractDay = e.t / 1440; } if (e.k === "rank") { activeRank = e.a; reached[e.a] = e.t / 1440; } };
  const emptyDays = new Set<number>();
  // every contract the board ever offered, by its pay kind
  const offered = new Map<string, string>();
  const sampleBoard = () => { for (const c of st.guild.board) if (c.pay) { offered.set(c.id, c.pay.kind); if (!offeredKind.has(c.id)) { offeredKind.set(c.id, c.kind); kinds.offered[c.kind] = (kinds.offered[c.kind] || 0) + 1; } } };
  const samplePurse = () => { if (st.party.purse === 0) emptyDays.add(L.clockOf(st.clock.t).day); };
  const boardDays = new Map<number, boolean>();
  // fame by world day: points, tier and the party's rank at each day's first hour, for the pace of fame
  const fameDays: { day: number; pts: number; tier: number; rank: string }[] = [];
  let lastDay = 0;
  const end = days * 1440;
  let woundDay = Math.floor(st.clock.t / 1440);
  for (const k of Object.keys(forcedWounds)) delete forcedWounds[k]; // one run's own rolls
  while (st.clock.t < end) {
    samplePurse();
    const today = Math.floor(st.clock.t / 1440);
    if (INJURY_EVERY > 0 && !st.pause && !st.dead && today - woundDay >= INJURY_EVERY) {
      woundDay = today;
      for (const w of L.woundFallen(st, [], [{ who: "hero" }])) forcedWounds[w.sev] = (forcedWounds[w.sev] || 0) + 1;
    }
    const guild = L.placeById(st, st.guild.place);
    if (!st.pause && st.party.at[0] === guild.x && st.party.at[1] === guild.y) {
      for (const c of st.guild.board.filter((x: any) => x.done && x.refused)) L.settleContract(st, c.id, style === "brawler" ? "press" : style === "spender" ? "leave" : "half");
    }
    if (!st.party.rest && !st.pause) {
      const at = L.placeAtCell(st, st.party.at[0], st.party.at[1]);
      const injured = st.party.hp < st.party.hpMax;
      const freeStay = at && (st.stays || []).some((x: any) => x.place === at.id && x.until > st.clock.t);
      const cost = at && (at.kind === "town" || at.kind === "village") ? (freeStay ? 0 : L.innPrice(st, at)) : Infinity;
      const canLodge = st.party.purse >= cost;
      // party rations: a bot in a town or village tops its food up to four days, keeping ten coins
      if (at && (at.kind === "town" || at.kind === "village")) {
        const want = Math.min(L.rationCap(st), 4 * L.partyHeads(st)) - L.rationsOf(st);
        const n = Math.min(want, Math.floor((st.party.purse - 10) / L.RULES.rations.price));
        if (n > 0 && L.buyRations(st, n).ok) stats.rations += n;
      }
      if (canLodge && injured && (freeStay || style === "spender" || st.party.purse > cost) && (style !== "brawler" || st.party.hp < st.party.hpMax / 2)) L.lodge(st);
      else if (L.clockOf(st.clock.t).hour === 21 && (style === "cautious" ? st.party.hp < st.party.hpMax * 0.75 : style === "spender" ? injured : st.party.hp < st.party.hpMax / 2)) L.campParty(st);
    }
    // A spent bot sleeps at a table when one is under its feet, else it camps and eats (provisions, or the hunt)
    if (!st.party.rest && !st.pause && st.party.stamina <= L.RULES.stamina.warn) {
      const here = L.placeAtCell(st, st.party.at[0], st.party.at[1]);
      const price = here && (here.kind === "town" || here.kind === "village") ? L.innPrice(st, here) : Infinity;
      if (st.party.purse >= price && L.lodge(st).ok) stats.inns++;
      else if (L.campParty(st, L.RULES.stamina.restHours.camp).ok) { L.supper(st, grid, L.rationsOf(st) > 0 || L.carried(st.party.kit).some((i: any) => i.base === "provisions") ? "auto" : "hunt"); stats.camps++; }
    }
    const hasClaim = st.guild.board.some((c: any) => c.done && !c.refused);
    if (hasClaim && st.party.at[0] === guild.x && st.party.at[1] === guild.y) {
      // Re-entering the guild triggers turn-in; finished work normally reaches it by walking back.
      const next = L.findPath(grid, st.party.at, [guild.x + 1, guild.y]);
      if (next?.path.length && !st.party.path.length) L.travelTo(st, grid, next.path[0][0], next.path[0][1]);
    }
    if (style === "investor") invest(st);
    if (process.env.BOT_UPKEEP !== "0") upkeep(st, style);
    errand(st, grid);
    samplePurse();
    // after the first fight the bot keeps one of the two who came along, as a player short of friends would
    if (!st.pause && L.partingDue(st)) L.keepFirst(st, st.party.mates[0].who);
    const out = L.advance(st, grid, 60);
    samplePurse();
    for (const e of out.events) {
      tally(e);
      stats.events++;
      if (e.k === "done") stats.contractsDone++;
      if (e.k === "downed") stats.downs++;
      if (print && e.k !== "start") console.log(`  d${L.clockOf(e.t).day} ${String(L.clockOf(e.t).hour).padStart(2, "0")}:00  ${said(e)}`);
    }
    if (st.pause) {
      const choice = choose(st, style);
      if (st.pause.kind === "band" || st.pause.kind === "raid") stats[choice === "defend" ? "fights" : choice === "hide" ? "flees" : choice === "pay" ? "pays" : choice === "flee" ? "flees" : "fights"]++;
      const ps = st.pause;
      // a quest from the board is played as a trifle with no gain and no loss; a road quest is passed
      if (ps.kind === "quest" && ps.board) {
        L.resolve(st, grid, "accept", { frame: "toll", size: "trifle" });
        const done: any = L.settleQuest(st, grid, { coins: 0 });
        for (const e of done.events || []) {
          tally(e);
          stats.events++;
          if (e.k === "done") stats.contractsDone++;
        }
        continue;
      }
      const res: any = L.resolve(st, grid, choice);
      // asked about the road, a traveller tells of a hidden place once (the screen's talk does the same)
      if (ps.kind === "traveller" && choice === "talk") L.topicEffect(st, L.personById(st, ps.person), "road");
      if (print && res.ok) console.log(`      -> ${choice}${res.result && res.result.fight ? ` (${res.result.fight.band})` : ""}`);
      for (const e of res.events || []) {
        tally(e);
        stats.events++;
        if (e.k === "done") stats.contractsDone++;
        if (e.k === "downed") stats.downs++;
      }
    }
    samplePurse();
    sampleBoard();
    const day = L.clockOf(st.clock.t).day;
    boardDays.set(day, st.guild.board.some((c: any) => !c.done && !c.taken));
    if (!fameDays.length || fameDays[fameDays.length - 1].day !== day) { const f = L.fameNow(st); fameDays.push({ day, pts: f.pts, tier: f.tier, rank: st.party.rank }); }
    if (print && day !== lastDay) {
      lastDay = day;
      console.log(`day ${day}: party ${near(st.party.at)} | purse ${st.party.purse} hp ${st.party.hp}/${st.party.hpMax} | band ${st.band.goal.kind} ${near(st.band.at)} | board ${st.guild.board.length} (${st.guild.board.filter((c: any) => c.taken).length} taken)`);
    }
  }
  const sorted = [...emptyDays].sort((a, b) => a - b);
  stats.emptyDays = sorted.length;
  let run = 0, previous = -2;
  for (const day of sorted) { run = day === previous + 1 ? run + 1 : 1; previous = day; stats.maxEmptyDays = Math.max(stats.maxEmptyDays, run); }
  const payKinds: Record<string, number> = {};
  for (const kind of offered.values()) payKinds[kind] = (payKinds[kind] || 0) + 1;
  return { st, grid, stats, reached, contracts, skillReached, payKinds, boardDays, kinds, fameDays };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = args.indexOf("--shape");
  const shape = flag < 0 ? null : JSON.parse(args.splice(flag, 2)[1]);
  const days = Number(args[0] || 30);
  const seed = args[1] || "kingmaker";
  const lang = args[2] || "en";
  const t0 = performance.now();
  const { st, stats, reached, skillReached, payKinds, boardDays, kinds } = play(seed, days, lang, true, "default", shape);
  const found = st.places.filter((p: any) => p.found).length;
  const seen = st.seen.join("").split("1").length - 1;
  console.log(`\n${st.province.name} (${seed}): ${days} days in ${Math.round(performance.now() - t0)} ms`);
  console.log(`places found ${found}/${st.places.length}, cells seen ${seen}/${L.RULES.w * L.RULES.h}, contracts done ${stats.contractsDone}, rank ${st.party.rank}${st.party.level} xp ${st.party.xp}, band meetings: pay ${stats.pays} fight ${stats.fights} flee ${stats.flees}, downed ${stats.downs}, raids at the inn ${stats.raidNights}, inns ${stats.inns}, camps ${stats.camps}, rations bought ${stats.rations}, hungry ${stats.hungry}, purse ${st.party.purse}, log ${st.log.length} lines`);
  const by = Object.entries(st.xpBy || {}).sort((a: any, b: any) => b[1] - a[1]);
  console.log(`xp by source: ${by.map(([k, v]: any) => `${k} ${v} (${Math.round((100 * v) / Math.max(1, st.party.xp))}%)`).join(", ")}`);
  console.log(`contracts by kind, offered / done: ${Object.keys({ ...kinds.offered, ...kinds.done }).sort().map((k) => `${k} ${kinds.offered[k] || 0}/${kinds.done[k] || 0}`).join(", ")}`);
  if (HAUL_BOT) console.log(`hauls given up: ${Object.entries(haulDrops).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}`);
  console.log(`pay kinds offered: ${Object.entries(payKinds).sort().map(([k, n]) => `${k} ${n}`).join(", ")}`);
  console.log(`board empty at daily sample: ${[...boardDays.values()].filter((x) => !x).length}/${boardDays.size}; contract coins ${st.ledger.in.contract}; rank E day ${reached.E?.toFixed(1) ?? "not reached"}; rank B day ${reached.B?.toFixed(1) ?? "not reached"}`);
  const kit: any = st.party.kit;
  if (kit) {
    const name = (it: any) => (it ? `${it.base}${it.q === 1 ? "" : ` q${it.q}`}${it.known ? "" : " ?"}` : "-");
    console.log(`kit: ${Object.entries(kit.worn).filter(([, it]) => it).map(([slot, it]) => `${slot} ${name(it)}`).join(", ")} | belt ${kit.belt.map(name).join(", ")} | bag ${kit.bag.map(name).join(", ") || "-"}`);
  }
  console.log(`skill ranks 2/3/4, first game day: ${L.SKILLS.filter((id: string) => L.SKILL_READY[id]).map((id: string) => `${id} ${( [2, 3, 4].map((rank) => skillReached[id]?.[rank]?.toFixed(1) ?? "—")).join("/")}`).join(", ")}`);
}
