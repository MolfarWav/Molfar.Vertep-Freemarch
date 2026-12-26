// Compare styles without a model. Empty-purse days are sampled at the bot's hourly decisions and encounters.
// Run: bun scripts/economy.ts [days=30] [seeds=6]
// The province economy: bun scripts/economy.ts --prices [days=60] [seeds=6] lives only the economy's days of
// fresh worlds and prints every node's prices (the goods off 1) and grain stock every 20 days and on the last one.
// The headless run also prints the province's side (phase 3): caravans lost on the roads, the lords' coin and men, the
// villages' debts to their lords and the nodes whose bread is dear (price 1.5 or more). The investor bot (phase 7)
// puts its coins over a reserve into the province; `stakes` shows where the party's money went.
import { forcedWounds, play, type BotStyle } from "./headless";
import * as L from "../plugins/land/plugin.js";

const args = process.argv.slice(2);
const pricesFlag = args.indexOf("--prices");
if (pricesFlag >= 0) {
  args.splice(pricesFlag, 1);
  const days = Number(args[0] || 60);
  const count = Number(args[1] || 6);
  if (!Number.isInteger(days) || days < 1 || !Number.isInteger(count) || count < 1 || count > 100) throw new Error("days and seeds must be positive integers; at most 100 seeds");
  const seeds = ["kingmaker", ...Array.from({ length: count - 1 }, (_, i) => i < 26 ? String.fromCharCode(97 + i) : `seed${i + 1}`)];
  for (const seed of seeds) {
    const { state: st, grid } = L.newWorld({ seed, lang: "en" });
    const day0 = Math.floor(st.clock.t / 1440);
    for (let d = 0; d <= days; d++) {
      st.clock.t = (day0 + d) * 1440;
      L.econDay(st, grid);
      if (d % 20 !== 0 && d !== days) continue;
      for (const n of st.econ.nodes) {
        const p = L.placeById(st, n.place);
        const prices = Object.fromEntries(Object.entries(n.price as Record<string, number>).filter(([, v]) => Math.abs(v - 1) >= 0.05).map(([g, v]) => [g, Math.round(v * 100) / 100]));
        console.log(JSON.stringify({ seed, archetype: st.econ.spec.archetype, day: d, place: p.kind, pop: n.pop, grain: Math.round(n.stock.grain || 0), prices }));
      }
    }
  }
  process.exit(0);
}
const flag = args.indexOf("--shape");
const shape = flag < 0 ? null : JSON.parse(args.splice(flag, 2)[1]);
const days = Number(args[0] || 30);
const count = Number(args[1] || 6);
if (!Number.isInteger(days) || days < 1 || !Number.isInteger(count) || count < 1 || count > 100) throw new Error("days and seeds must be positive integers; at most 100 seeds");
const seeds = ["kingmaker", ...Array.from({ length: count - 1 }, (_, i) => i < 26 ? String.fromCharCode(97 + i) : `seed${i + 1}`)];
for (const style of ["cautious", "brawler", "spender", "investor"] as BotStyle[]) {
  for (const seed of seeds) {
    const { st, grid, stats } = play(seed, days, "en", false, style, shape);
    const e = st.econ;
    const econ = e && {
      caravansLost: e.facts.filter((f: any) => f.k === "caravan_lost").length,
      lords: Object.values(e.lords).map((l: any) => `${Math.round(l.coin)}c/${l.garrison}m`).join(" "),
      owes: e.nodes.reduce((s: number, n: any) => s + (n.owes || 0), 0),
      dearBread: e.nodes.filter((n: any) => n.price.grain >= 1.5).length,
    };
    // where the party's money went (phase 7): stakes in works, shares in caravans, a plot
    const h = st.party.holdings;
    const stakes = h && { works: h.works.map((w: any) => w.work).join(" "), shares: h.shares.reduce((a: number, x: any) => a + x.coins, 0), plot: h.plot ? h.plot.coins : 0 };
    console.log(JSON.stringify({ econ, stakes, days, style, seed, attempt: grid.attempt, rivers: grid.rivers.length, firstContractDay: stats.firstContractDay, purse: st.party.purse, emptyDays: stats.emptyDays, maxEmptyDays: stats.maxEmptyDays, income: st.ledger.in, spending: st.ledger.out, contracts: stats.contractsDone, rank: st.party.rank, level: st.party.level, downed: stats.downs, ...(process.env.BOT_INJURY ? { wounds: { ...forcedWounds }, open: L.healerList(st).length } : {}) }));
  }
}
