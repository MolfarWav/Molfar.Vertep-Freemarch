// The pace of skills: the headless bot plays a few seeds and styles; this prints, per skill, the marks and rank the
// hero has on the day rank E is reached and at the last day, and how many skills already stand at the rank's cap.
// Run: bun scripts/skill-pace.ts [days=120] [seeds=4]
import * as L from "../plugins/land/plugin.js";
import { play, type BotStyle } from "./headless.ts";

const days = Number(process.argv[2] || 120);
const seeds = Number(process.argv[3] || 4);
const styles: BotStyle[] = ["default", "brawler", "cautious"];
const ready = L.SKILLS.filter((k: string) => L.SKILL_READY[k]);
const marksAt: Record<string, number[]> = {}, atE: Record<string, number[]> = {};
const eDays: number[] = [], capE: number[] = [], capEnd: number[] = [];
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
console.log(`thresholds ${JSON.stringify(L.RULES.sheet.skillThresholds)} caps ${JSON.stringify(L.RULES.sheet.skillCaps)}; ${days} days, ${seeds} seeds x ${styles.join("/")}`);
for (let i = 0; i < seeds; i++) for (const style of styles) {
  // the hero's marks at the hour rank E arrives: played to that day once, then the whole run again (seeded, so equal)
  const full: any = play(`skill-${i + 1}`, days, "en", false, style);
  const eDay = full.reached.E;
  const sheet = full.st.party.sheet;
  const rankEnd = full.st.party.rank;
  let onE: any = null;
  if (eDay != null) { eDays.push(eDay); onE = (play(`skill-${i + 1}`, Math.ceil(eDay), "en", false, style) as any).st.party.sheet; }
  const capOf = (r: string) => L.skillCap(r);
  const atCap = (sh: any, r: string) => ready.filter((k: string) => (sh.skills[k]?.rank || 0) >= capOf(r)).length;
  if (onE) capE.push(atCap(onE, "E"));
  capEnd.push(atCap(sheet, rankEnd));
  for (const k of ready) {
    (marksAt[k] ||= []).push(sheet.skills[k]?.marks || 0);
    if (onE) (atE[k] ||= []).push(onE.skills[k]?.marks || 0);
  }
  const top = ready.map((k: string) => [k, sheet.skills[k]?.marks || 0, sheet.skills[k]?.rank || 0]).filter((x: any) => x[1] > 0).sort((a: any, b: any) => b[1] - a[1]).slice(0, 6);
  console.log(`skill-${i + 1} ${style.padEnd(8)} E on d${eDay?.toFixed(0) ?? "-"} | end ${rankEnd}${full.st.party.level} | at cap: on E ${onE ? atCap(onE, "E") : "-"}, end ${atCap(sheet, rankEnd)} | top ${top.map((x: any) => `${x[0]} ${x[1]}m r${x[2]}`).join(", ")}`);
}
console.log(`rank E median day ${med(eDays).toFixed(0)} (${eDays.length}/${seeds * styles.length}); skills at the cap: on reaching E median ${med(capE)}, at day ${days} median ${med(capEnd)}`);
console.log(`median marks per skill (on reaching E -> day ${days}): ${ready.map((k: string) => [k, med(atE[k] || []), med(marksAt[k])] as const).filter((x) => x[2] > 0).sort((a, b) => b[2] - a[2]).map((x) => `${x[0]} ${x[1]}->${x[2]}`).join(", ")}`);
