// Stored road companies and lords' households: how fast they grow and what they do in a world left to itself.
// For each seed a world lives `days` days with no hero acting (every pause is let go); then the companies' and the
// households' levels, their deeds, the broken companies, and the guards' road odds against prowlers by level.
//   bun scripts/company-pace.ts [worlds] [days]
import { RULES, advance, guardOdds, newWorld, roamLevel } from "../plugins/land/plugin.js";

const WORLDS = Number(process.argv[2] || 8);
const DAYS = Number(process.argv[3] || 60);
const DAY = 1440;
const marks = [15, 30, DAYS];
const levels: Record<number, number[]> = {}, houses: Record<number, number[]> = {};
const deeds: Record<string, number> = {};
let broken = 0, formed = 0, lairsTaken = 0, prowlersHeld = 0;
const t0 = Date.now();
for (let w = 0; w < WORLDS; w++) {
  const { state: st, grid }: any = newWorld({ seed: `company-pace-${w}` });
  const start = st.clock.t;
  for (const d of marks) {
    const end = start + d * DAY;
    while (st.clock.t < end) {
      const out: any = advance(st, grid, Math.min(720, end - st.clock.t));
      for (const e of out.events || []) if (e.k === "lairtaken") lairsTaken++;
      if (out.pause) st.pause = null;
      else if (!out.used) break;
    }
    (levels[d] ||= []).push(...st.companies.filter((c: any) => c.broken == null).map((c: any) => roamLevel(st, c)));
    (houses[d] ||= []).push(...Object.values(st.houses).map((h: any) => roamLevel(st, h)));
  }
  for (const c of st.companies) {
    formed += c.gen > 0 ? 1 : 0;
    for (const e of c.log) deeds[e.k] = (deeds[e.k] || 0) + 1;
    if (c.broken != null) broken++;
  }
  for (const h of Object.values(st.houses) as any[]) for (const e of h.log) { deeds[`house ${e.k}`] = (deeds[`house ${e.k}`] || 0) + 1; if (e.k === "won") prowlersHeld++; }
}
const stats = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b);
  return s.length ? `min ${s[0]}, median ${s[Math.floor(s.length / 2)]}, max ${s[s.length - 1]} (n ${s.length})` : "none";
};
console.log(`${WORLDS} worlds, ${DAYS} days each, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
for (const d of marks) console.log(`day ${d}: companies ${stats(levels[d])}; households ${stats(houses[d])}`);
console.log(`deeds in the kept logs (last ${RULES.companies.log} a record):`, deeds);
console.log(`companies broken at the end: ${broken}; rounds with a re-formed company: ${formed}; lairs taken by companies (events): ${lairsTaken}; household wins kept: ${prowlersHeld}`);
console.log("road odds against a prowler (guard level 1 / 5 / 10):");
for (const kind of ["company", "patrol", "warband"]) {
  for (const strength of [3, 5, 7]) {
    for (const foeLevel of [1, 5, 10]) {
      const f: any = { foe: { kind: "beasts", strength }, born: 0, wins: foeLevel - 1 };
      const st: any = { clock: { t: 0 }, band: null };
      console.log(`  ${kind} vs str ${strength} lvl ${foeLevel}: ${[1, 5, 10].map((l) => guardOdds(st, kind, f, l).toFixed(2)).join(" / ")}`);
    }
  }
}
