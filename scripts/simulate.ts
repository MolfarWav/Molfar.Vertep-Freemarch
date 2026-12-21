// Plays many reigns with simple bots and prints how they end, so balance is measured and not guessed.
// Run: bun scripts/simulate.ts [runs=400] [turns=60]
import { DEEDS_PER_TURN, bandOdds, canPay, dawn, dusk, heirs, modFor, newGame, resolve } from "../plugins/realm/plugin.js";

type Bot = "random" | "cautious" | "greedy" | "bold";
const RUNS = Number(process.argv[2]) || 400;
const TURNS = Number(process.argv[3]) || 60;

// What one effect is worth to a bot, in rough "wealth" units. A heuristic, not part of the rules.
function worth(st: any, e: any[]): number {
  const [k, a, b, c] = e;
  if (k === "res") return b * ({ wealth: 1, supply: 0.8, force: 1.6, sway: 2.2 } as any)[a];
  if (k === "loy") return b * (a === "all" ? 5 * st.people.length : 6);
  if (k === "stance") return b * 6;
  if (k === "clock") return -b * 9;
  if (k === "income") return b * c * 0.9;
  if (k === "promise") return -a * 0.8;
  if (k === "holding") return 70;
  if (k === "unseat") return -10;
  if (k === "person") return st.offices.some((o: any) => !o.holder) ? 30 : 8;
  return 0;
}
const sum = (st: any, list: any[]) => list.reduce((n, e) => n + worth(st, e), 0);
function value(st: any, o: any, mode: string): number {
  const cost = Object.keys(o.cost).reduce((n, k) => n + worth(st, ["res", k, -o.cost[k]]), 0);
  if (!o.check) return cost + sum(st, o.win);
  const p = bandOdds(modFor(st, o.check, mode) - o.hard);
  const amp = mode === "deed" ? 1.5 : 1;
  const wound = mode === "deed" ? (p.miss + 1 / 36) * -(30 + 40 * st.ruler.wounds.length) : 0;
  return cost + (p.full + p.yesbut) * sum(st, o.win) * amp + p.yesbut * sum(st, o.part) + p.miss * sum(st, o.lose) + wound;
}
function orders(st: any, bot: Bot, rnd: () => number) {
  const out: any = {};
  let deeds = 0;
  const plans = st.matters.map((m: any) => {
    const choices: any[] = [];
    for (const o of m.options) {
      if (!canPay(st, o)) continue;
      for (const mode of o.check ? o.modes : ["office"]) {
        if (mode === "deed" && bot === "cautious") continue;
        choices.push({ opt: o.id, mode, v: value(st, o, mode) + (bot === "bold" && mode === "deed" ? 12 : 0) });
      }
    }
    return { m, choices: choices.sort((a, b) => b.v - a.v) };
  });
  for (const { m, choices } of plans) {
    if (!choices.length) continue;
    if (bot === "random") {
      if (rnd() < 0.15) continue; // sometimes leaves a matter to the court
      const c = choices[Math.floor(rnd() * choices.length)];
      if (c.mode === "deed" && deeds++ >= DEEDS_PER_TURN) continue;
      out[m.id] = c;
      continue;
    }
    const c = choices.find((x) => x.mode !== "deed" || deeds < DEEDS_PER_TURN);
    if (!c || c.v < -15) continue;
    if (c.mode === "deed") deeds++;
    out[m.id] = c;
  }
  return out;
}

function play(seed: string, bot: Bot) {
  const st: any = newGame(seed);
  let s = 1;
  const rnd = () => ((s = (s * 48271) % 2147483647), s / 2147483647);
  const rankAt: number[] = [];
  for (let t = 0; t < TURNS && !st.fallen; t++) {
    dawn(st);
    resolve(st, orders(st, bot, rnd));
    const d = dusk(st);
    if (d.rose) rankAt[st.rank] = st.turn;
  }
  return { fell: st.fallen ? st.fallen.how : null, turn: st.turn, rank: st.rank, rankAt, heir: st.fallen ? heirs(st).length > 0 : null, marks: st.ruler.marks, res: st.res };
}
const median = (a: number[]) => (a.length ? a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);
const pct = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}%`;

for (const bot of ["random", "cautious", "greedy", "bold"] as Bot[]) {
  const runs = Array.from({ length: RUNS }, (_, i) => play(`sim-${i}`, bot));
  const fell = runs.filter((r) => r.fell);
  const how: Record<string, number> = {};
  for (const r of fell) how[r.fell as string] = (how[r.fell as string] || 0) + 1;
  const alive = (t: number) => runs.filter((r) => !r.fell || r.turn > t).length;
  const marks: Record<string, number> = {};
  for (const r of runs) for (const m of r.marks) marks[m] = (marks[m] || 0) + 1;
  console.log(`\n== ${bot} (${RUNS} reigns, ${TURNS} turns)`);
  console.log(`alive after turn 10/20/40/${TURNS}: ${pct(alive(10), RUNS)} ${pct(alive(20), RUNS)} ${pct(alive(40), RUNS)} ${pct(RUNS - fell.length, RUNS)}`);
  console.log(`fell by: ${Object.entries(how).map(([k, v]) => `${k} ${pct(v, RUNS)}`).join(", ") || "none"}; median turn of a fall: ${median(fell.map((r) => r.turn))}; an heir was there: ${pct(fell.filter((r) => r.heir).length, fell.length)}`);
  console.log(`rank reached (0-4): ${[0, 1, 2, 3, 4].map((k) => pct(runs.filter((r) => r.rank === k).length, RUNS)).join(" ")}`);
  console.log(`median turn of reaching rank 1/2/3/4: ${[1, 2, 3, 4].map((k) => median(runs.filter((r) => r.rankAt[k]).map((r) => r.rankAt[k]))).join(" / ")}`);
  console.log(`names earned: ${Object.entries(marks).map(([k, v]) => `${k} ${pct(v, RUNS)}`).join(", ") || "none"}`);
  const end = runs.filter((r) => !r.fell);
  if (end.length) console.log(`survivors' median wealth/supply/force/sway: ${["wealth", "supply", "force", "sway"].map((k) => median(end.map((r) => r.res[k].val))).join(" / ")}`);
}
