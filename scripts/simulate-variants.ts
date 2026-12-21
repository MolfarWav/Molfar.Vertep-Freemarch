// Balance of item variants: the same battles, with the same seeds, for the hero wearing one item with a variant
// name against the hero wearing the plain item of the same base and quality. A variant is meant as a sidegrade, so its win
// rate should sit near the plain item's, and a name that wins clearly more must cost for it (weight, coins, another number).
//   bun scripts/simulate-variants.ts [battles per row] [strength] [--base=<base>] [--out=<file.json>]
// The fight: the rank F start sheet alone against a band of two (strength 4 by default), where the plain sword wins about
// half of them, so a change of a few points shows. Worn pieces are tested twice: on the bare start kit and on a "mid" kit
// (padded coat, helmet, gloves, boots, cloak, shield, all plain), because armour counts in steps (RULES.armour.tiers).
// Only what the battle reads can show here: attack, armour and attribute points. Weight, worth and healing are checked by
// the table at the end (power next to price), not by fighting.
import * as B from "../plugins/battle/plugin.js";
import * as L from "../plugins/land/plugin.js";

const num = (i: number, d: number) => Number(process.argv.filter((a) => !a.startsWith("--"))[i] ?? d);
const N = num(2, 300), STRENGTH = num(3, 4);
const only = process.argv.find((a) => a.startsWith("--base="))?.slice(7);
const outFile = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
const GROUNDS = [".", "f", "h", "s"];

function fight(gear: any, sheet: any, mod: number) {
  let won = 0, left = 0;
  for (let i = 0; i < N; i++) {
    const b = B.createBattle({
      seed: `var|${i}`,
      ground: GROUNDS[i % GROUNDS.length],
      foe: { kind: "band", size: 6, count: 2, strength: STRENGTH },
      party: { mod, hpShare: 1, sheet, gear, companions: [] },
    });
    if (b.phase === "deploy") { B.autoDeploy(b); B.startBattle(b); }
    for (let turn = 0; turn < 2000 && b.phase === "fight"; turn++) B.autoTurn(b);
    const o = B.outcomeOf(b);
    if (b.winner === "us") won++;
    left += o.hero;
  }
  return { win: won / N, left: left / N };
}

const sheet = L.newSheet("sellsword", { attrs: false });
const MID: Record<string, string> = { armour: "gambeson", helmet: "helmet", gloves: "gloves", boots: "boots", cloak: "cloak", offhand: "shield" };
function row(base: string, q: number, look?: string, mid = false) {
  const kit: any = L.startKit("sellsword");
  const slot = L.slotsOf(base)[0];
  if (mid) for (const [s, b] of Object.entries(MID)) if (s !== slot) kit.worn[s] = { id: `bg${s}`, base: b, q: 1, known: true };
  kit.worn[slot] = { id: "simitem", base, q, known: true, ...(look ? { look } : {}) };
  const gear = L.gearOf(kit);
  return { gear, ...fight(gear, sheet, L.battleMod(sheet, "F", 1, gear.skill)) };
}

const V = L.VARIANTS as Record<string, { base: string; qs: number[]; name: { en: string }; mods: any }>;
const bases = [...new Set(Object.values(V).map((v) => v.base))].filter((b) => !only || b === only);
const report: any[] = [];
const pts = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)}`.padStart(6);
for (const base of bases) {
  const battleMods = (m: any) => m && (m.atk || m.armour || Object.keys(m.attr || {}).length);
  const slotsHit = ["weapon", "offhand", "armour", "helmet", "gloves", "boots", "cloak", "clothes", "trinket"];
  if (!slotsHit.includes(L.slotsOf(base)[0])) continue;
  const wearable = !["weapon", "trinket", "clothes"].includes(L.slotsOf(base)[0]);
  for (const mid of wearable ? [false, true] : [false]) for (let q = 0; q < 4; q++) {
    const names = Object.entries(V).filter(([, v]) => v.base === base && v.qs.includes(q));
    if (!names.length) continue;
    const plain = row(base, q, undefined, mid);
    console.log(`${base} q${q}${mid ? " (mid kit)" : ""}: plain win ${(plain.win * 100).toFixed(0)}%  hero left ${plain.left.toFixed(2)}  (atk ${plain.gear.atk.toFixed(2)}, armour ${plain.gear.armour})`);
    const deltas: number[] = [];
    for (const [id, v] of names) {
      if (!battleMods(v.mods)) continue;
      const r = row(base, q, id, mid);
      const d = r.win - plain.win;
      deltas.push(d);
      report.push({ id, q, mid, plain: plain.win, win: r.win, dWin: d, dLeft: r.left - plain.left, value: v.mods.value ?? 1, weight: v.mods.weight ?? 0 });
      console.log(`   ${v.name.en.padEnd(28)} win ${pts(d)} pts  hero left ${(r.left - plain.left >= 0 ? "+" : "") + (r.left - plain.left).toFixed(2)}  worth x${v.mods.value ?? 1}  weight ${v.mods.weight ?? 0}`);
    }
    if (deltas.length) console.log(`   mean ${pts(deltas.reduce((a, b) => a + b, 0) / deltas.length)} pts over ${deltas.length}`);
  }
}
if (outFile) await Bun.write(outFile, JSON.stringify(report));
