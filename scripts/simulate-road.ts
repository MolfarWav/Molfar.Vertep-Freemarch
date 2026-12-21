// Walks many journeys between settlements and counts what stops the party, so road danger is measured and not guessed.
// Run: bun scripts/simulate-road.ts [worlds=200] [legs=6] [rates=d0,d1,d2,d3]
// `rates` tries other roadside chances per walked hour by danger without editing RULES.
import * as L from "../plugins/land/plugin.js";

const WORLDS = Number(process.argv[2]) || 200;
const LEGS = Number(process.argv[3]) || 6;
const FIGHTS = ["band", "beasts", "robbers"];
if (process.argv[4]) L.RULES.danger.splice(0, 4, ...process.argv[4].split(",").map(Number));

type Policy = { name: string; campAtNight: boolean };
const POLICIES: Policy[] = [
  { name: "walks by day, camps at night", campAtNight: true },
  { name: "walks day and night", campAtNight: false },
];

const night = (t: number) => {
  const h = L.clockOf(t).hour;
  return h >= L.RULES.nightStart || h < L.RULES.nightEnd;
};

function journeys(policy: Policy) {
  const legs: { hours: number; walked: number; fights: number; stops: number }[] = [];
  const pauses: Record<string, number> = {};
  const hoursBy = { danger: [0, 0, 0, 0], wild: [0, 0, 0], road: 0, camp: 0, total: 0 };
  const foes: Record<string, number> = {};
  const bands: Record<string, number> = {};
  let fights = 0, hurt = 0, downed = 0, loot = 0, lost = 0;
  const gaps: number[] = [];

  for (let w = 0; w < WORLDS; w++) {
    const { grid, state } = L.newWorld({ seed: `road|${w}` });
    const st: any = state;
    const stops = st.places.filter((p: any) => ["town", "village", "castle", "fortress"].includes(p.kind));
    const r = L.rng("road-sim", w);
    let lastFight: number | null = null;
    for (let leg = 0; leg < LEGS; leg++) {
      const away = stops.filter((p: any) => p.x !== st.party.at[0] || p.y !== st.party.at[1]);
      const dest = away[Math.floor(r() * away.length)];
      const log = { hours: 0, walked: 0, fights: 0, stops: 0 };
      const from = st.clock.t;
      let walkedMinutes = 0;
      for (let guard = 0; guard < 2000; guard++) {
        if (st.pause) {
          const ps = st.pause;
          pauses[ps.kind] = (pauses[ps.kind] || 0) + 1;
          log.stops++;
          let choice = "pass";
          if (ps.kind === "band") choice = "flee";
          else if (ps.kind === "beasts" || ps.kind === "robbers") choice = "fight";
          else if (ps.kind === "raid") choice = "hide";
          const key = ps.kind === "beasts" || ps.kind === "robbers" ? `${ps.kind} x${ps.count ?? "full"}` : ps.kind;
          if (FIGHTS.includes(ps.kind)) {
            foes[key] = (foes[key] || 0) + 1;
            log.fights++;
            if (lastFight !== null) gaps.push((ps.t - lastFight) / 60);
            lastFight = ps.t;
          }
          const out: any = L.resolve(st, grid, choice);
          if (!out.ok) throw new Error(`${ps.kind}/${choice}: ${out.error}`);
          const f = out.result?.fight;
          if (f) {
            fights++;
            bands[f.band] = (bands[f.band] || 0) + 1;
            if (f.dHp < 0) hurt++;
            if (f.downed) downed++;
            loot += f.loot;
            lost += -f.dPurse;
          }
          continue;
        }
        if (st.party.at[0] === dest.x && st.party.at[1] === dest.y) break;
        if (policy.campAtNight && night(st.clock.t)) {
          if (!st.party.rest) L.campParty(st);
        } else if (!st.party.path.length) {
          if (st.party.rest) L.wakeParty(st);
          if (!L.travelTo(st, grid, dest.x, dest.y).ok) break;
        }
        const resting = !!st.party.rest;
        const [x, y] = st.party.at;
        const out = L.advance(st, grid, 60);
        const h = out.used / 60;
        if (resting) hoursBy.camp += h;
        else {
          walkedMinutes += out.used;
          hoursBy.total += h;
          hoursBy.danger[L.dangerAt(st, grid, x, y)] += h;
          hoursBy.wild[L.wildness(grid, x, y)] += h;
          if (L.isRoad(grid, x, y)) hoursBy.road += h;
        }
      }
      L.stopParty(st);
      log.hours = (st.clock.t - from) / 60;
      log.walked = walkedMinutes / 60;
      legs.push(log);
    }
  }
  return { legs, pauses, hoursBy, foes, bands, fights, hurt, downed, loot, lost, gaps };
}

const pct = (n: number, of: number) => `${((100 * n) / Math.max(1, of)).toFixed(1)}%`;
const quant = (list: number[], q: number) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
};

for (const policy of POLICIES) {
  const j = journeys(policy);
  const walked = j.hoursBy.total;
  const days = j.legs.reduce((n, l) => n + l.hours, 0) / 24;
  const nFights = Object.values(j.foes).reduce((a, b) => a + b, 0);
  console.log(`\n== ${policy.name}: ${WORLDS} worlds, ${j.legs.length} legs`);
  console.log(`leg hours (walking): median ${quant(j.legs.map((l) => l.walked), 0.5).toFixed(0)}, p90 ${quant(j.legs.map((l) => l.walked), 0.9).toFixed(0)}`);
  console.log(`walking hours by danger 0..3: ${j.hoursBy.danger.map((h) => pct(h, walked)).join(" ")}; on a road ${pct(j.hoursBy.road, walked)}`);
  console.log(`walking hours beside road / off / deep: ${j.hoursBy.wild.map((h) => pct(h, walked)).join(" ")}`);
  console.log(`pauses: ${JSON.stringify(j.pauses)}`);
  console.log(`hostile meetings: ${nFights} = ${(nFights / days).toFixed(2)} per world day, ${((24 * nFights) / walked).toFixed(2)} per 24 walking hours`);
  console.log(`legs with none: ${pct(j.legs.filter((l) => !l.fights).length, j.legs.length)}, with two or more: ${pct(j.legs.filter((l) => l.fights > 1).length, j.legs.length)}`);
  console.log(`hours between meetings: median ${quant(j.gaps, 0.5).toFixed(0)}, p10 ${quant(j.gaps, 0.1).toFixed(0)}`);
  console.log(`foes: ${JSON.stringify(j.foes)}`);
  console.log(`fights ${j.fights}: ${JSON.stringify(j.bands)}; hero hurt ${pct(j.hurt, j.fights)}, downed ${pct(j.downed, j.fights)}; coins won ${j.loot}, lost ${j.lost}`);
}
