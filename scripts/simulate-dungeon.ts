// Measures the dungeons of plugins/dungeon: what a plan holds by rank, and what a thorough bot meets walking one.
// Run after any change to `RULES` there:  bun scripts/simulate-dungeon.ts [seeds]
import * as D from "../plugins/dungeon/plugin.js";

const seeds = Number(process.argv[2]) || 200;
const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const f1 = (n: number) => n.toFixed(1);
console.log(`whole dungeons by rank (all floors added up), ${seeds} seeds, 5 themes each (mods: scouting 1, thievery 1 = a rank F hero's first points)`);
console.log("rank  rooms fights boxes locked trapped mimics vault secret  coins items  hurt/run minutes found% springs");
for (const rank of D.RANKS) {
  const rows: Record<string, number[]> = {};
  const add = (k: string, v: number) => (rows[k] ||= []).push(v);
  for (let s = 0; s < seeds; s++) for (const theme of D.THEMES) {
    const tot: Record<string, number> = {};
    const sum = (k: string, v: number) => (tot[k] = (tot[k] || 0) + v);
    for (let floor = 1; floor <= D.floorsOf(rank); floor++) {
    const plan = D.dungeonPlan({ seed: `sim${s}`, place: { id: "p1" }, rank, theme, floor });
    sum("rooms", plan.rooms.length);
    sum("fights", plan.rooms.filter((r: any) => r.foe).length);
    sum("boxes", plan.boxes.length);
    sum("locked", plan.boxes.filter((b: any) => b.locked).length);
    sum("trapped", plan.boxes.filter((b: any) => b.trapped).length + plan.traps.filter((t: any) => !t.box).length);
    sum("mimics", plan.boxes.filter((b: any) => b.mimic).length);
    sum("vault", plan.rooms.some((r: any) => r.kind === "vault") ? 1 : 0);
    sum("secret", plan.rooms.some((r: any) => r.kind === "secret") ? 1 : 0);
    sum("coins", plan.boxes.reduce((n: number, b: any) => n + b.loot.coins, 0) + (plan.reward ? plan.reward.coins : 0));
    sum("items", plan.boxes.reduce((n: number, b: any) => n + b.loot.items.length, 0));
    // a bot that steps through every room's middle, taking every trap on the way as it comes, counts the harm and the time
    const run = D.newRun(plan, { light: 1e6 });
    const mods = { scouting: 1, thievery: 1 };
    let hurt = 0, glimpsed = 0, sprung = 0;
    for (let guard = 0; guard < 3000; guard++) {
      if (run.fight) { D.afterFight(plan, run, { band: "full" }); continue; }
      const todo = plan.rooms.filter((r: any) => !run.r[r.id]).map((r: any) => [r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2)]);
      let moved = false;
      for (const c of todo) {
        const path = D.pathTo(plan, run, c);
        if (!path) continue;
        const res = D.step(plan, run, path[0], mods, { force: true });
        hurt += res.hurt;
        sprung += res.events.filter((e: any) => e.k === "trap").length;
        moved = true;
        break;
      }
      if (!moved) {
        const edge: number[][] = [];
        for (let y = 0; y < plan.h; y++) for (let x = 0; x < plan.w; x++) if (D.isSeen(run, x, y) && D.cellOf(plan, x, y) !== "#" && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !D.isSeen(run, x + dx, y + dy))) edge.push([x, y]);
        const target = edge.find((c) => (c[0] !== run.at[0] || c[1] !== run.at[1]) && D.pathTo(plan, run, c));
        if (!target) break;
        const res = D.step(plan, run, D.pathTo(plan, run, target)![0], mods, { force: true });
        hurt += res.hurt;
        sprung += res.events.filter((e: any) => e.k === "trap").length;
      }
    }
    const hidden = plan.traps.filter((t: any) => !t.box).length;
    glimpsed = plan.traps.filter((t: any) => !t.box && (run.t[t.id] === "found" || run.t[t.id] === "off")).length;
    sum("hurt", hurt);
    sum("minutes", run.minutes);
    if (hidden) sum("found", glimpsed / hidden * 100 / D.floorsOf(rank));
    sum("springs", sprung);
    }
    for (const [k, v] of Object.entries(tot)) add(k, k === "vault" || k === "secret" ? (v > 0 ? 1 : 0) : v);
  }
  const m = (k: string) => f1(mean(rows[k] || [0]));
  const pad = (v: string, n: number) => v.padStart(n);
  console.log(`${rank}   ${pad(m("rooms"), 6)}${pad(m("fights"), 7)}${pad(m("boxes"), 6)}${pad(m("locked"), 7)}${pad(m("trapped"), 8)}${pad(m("mimics"), 7)}${pad(f1(mean(rows.vault) * 100) + "%", 6)}${pad(f1(mean(rows.secret) * 100) + "%", 7)}${pad(m("coins"), 8)}${pad(m("items"), 6)}${pad(m("hurt"), 7)}${pad(m("minutes"), 8)}${pad(m("found"), 6)}${pad(m("springs"), 7)}`);
}
