// The pace of fame: the headless bot plays a few seeds and styles, and this prints the day each fame tier
// was first reached with the party's rank on that day, and the points at a few days.
// Run: bun scripts/fame-pace.ts [days=60] [seeds=4]
import * as L from "../plugins/land/plugin.js";
import { play, type BotStyle } from "./headless.ts";

const days = Number(process.argv[2] || 60);
const seeds = Number(process.argv[3] || 4);
const styles: BotStyle[] = ["default", "brawler", "cautious"];
const marks = [10, 20, 30, 45, 60, 90, 120].filter((d) => d <= days);
const words = (t: number) => L.fameWord(t, "en");
const firstAt: Record<number, number[]> = {};
console.log(`fame edges ${JSON.stringify(L.RULES.fame.edges)}; ${days} days, ${seeds} seeds x ${styles.join("/")}`);
for (let i = 0; i < seeds; i++) {
  for (const style of styles) {
    const { fameDays } = play(`fame-${i + 1}`, days, "en", false, style) as any;
    const tiers = [1, 2, 3, 4].map((t) => {
      const hit = fameDays.find((f: any) => f.tier >= t);
      if (hit) (firstAt[t] ||= []).push(hit.day);
      return hit ? `${words(t)} d${hit.day} (${hit.rank})` : `${words(t)} -`;
    });
    const pts = marks.map((d) => { const f = fameDays.find((x: any) => x.day >= d) || fameDays[fameDays.length - 1]; return `d${d} ${f.pts}${f.rank}`; });
    const last = fameDays[fameDays.length - 1];
    console.log(`fame-${i + 1} ${style.padEnd(8)} end ${words(last.tier)} rank ${last.rank} | ${tiers.join(", ")} | pts ${pts.join(" ")}`);
  }
}
const runs = seeds * styles.length;
console.log(`tier first reached, median day (runs that reached it / ${runs}): ${[1, 2, 3, 4].map((t) => { const a = (firstAt[t] || []).sort((x, y) => x - y); return `${words(t)} ${a.length ? `d${a[Math.floor(a.length / 2)]}` : "-"} (${a.length})`; }).join(", ")}`);
