// Roaming parties' levels and each foe's own roll: grid-battle wins of the start
// party (hero and the two start companions) against a prowler, stray robbers and the band at levels 1, 4, 7 and 10, with
// and without the roll, next to the one-roll fight's chance with the level's modifier (`levelFightMod`).
//   bun scripts/level-pace.ts [battles per row]
import * as B from "../plugins/battle/plugin.js";
import { RULES, bandOdds, creaturesOf, levelFightMod, newSheet, quickCountAdjustment } from "../plugins/land/plugin.js";

const N = Number(process.argv[2] || 300);
const GROUNDS = [".", "f", "h", "s"];
const COMPANIONS = [
  { who: "n1", name: "A", type: "arch", sheet: newSheet("hunter", { attrs: false }) },
  { who: "n2", name: "B", type: "mage", sheet: newSheet("witch", { attrs: false }) },
];
const ROWS = [
  { label: "wolves x3, str 4", foe: { kind: "beasts", family: "wolves", strength: 4, count: 3, creatures: creaturesOf("wolves") }, foes: 3 },
  { label: "dead x3, str 6", foe: { kind: "beasts", family: "dead", strength: 6, count: 3, creatures: creaturesOf("dead") }, foes: 3 },
  { label: "robbers x3, str 5", foe: { kind: "band", strength: 5, count: 3 }, foes: 3 },
  { label: "band of 8, str 6", foe: { kind: "band", strength: 6, size: 8 }, foes: 8 },
];
const MOD = 0;
function wins(foe: any, level: number, vary: boolean) {
  const keep = { ...B.RULES.level.vary };
  if (!vary) Object.assign(B.RULES.level.vary, { hp: 0, rest: 0 });
  let won = 0;
  for (let i = 0; i < N; i++) {
    const b = B.createBattle({ seed: `lv|${i}`, ground: GROUNDS[i % 4], foe: { ...foe, level }, party: { mod: MOD, hpShare: 1, companions: COMPANIONS } });
    if (b.phase === "deploy") { B.autoDeploy(b); B.startBattle(b); }
    for (let turn = 0; turn < 2000 && b.phase === "fight"; turn++) B.autoTurn(b);
    if (b.winner === "us") won++;
  }
  Object.assign(B.RULES.level.vary, keep);
  return won;
}
const pct = (n: number) => `${Math.round((n / N) * 100)}%`.padStart(4);
for (const row of ROWS) {
  for (const level of [1, 4, 7, 10]) {
    const odds = bandOdds(MOD - (row.foe.strength - 6) - levelFightMod(level) + quickCountAdjustment(row.foes, 3));
    console.log(`${row.label.padEnd(20)} lv ${String(level).padStart(2)}: grid ${pct(wins(row.foe, level, true))} (no roll ${pct(wins(row.foe, level, false))}), quick ${Math.round((odds.yesbut + odds.full) * 100)}%`);
  }
}
void RULES;
