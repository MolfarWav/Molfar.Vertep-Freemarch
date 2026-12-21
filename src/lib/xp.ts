// What the screens show of the party's experience: rank, level and how far the bar is to the next level.
// The numbers are the plugin's (`progressOf`, `xpToNext`); this only shapes them for display.
import * as L from "@/shared/land.js";

export interface XpView { rank: string; level: number; into: number; need: number; max: boolean; pct: number }

export function xpView(xp: number): XpView {
  const p = L.progressOf(xp);
  const max = p.rank === L.RULES.ranks[L.RULES.ranks.length - 1] && p.level === L.RULES.levelsPerRank;
  const need = L.xpToNext(p.rank, p.level);
  return { rank: p.rank, level: p.level, into: p.remaining, need, max, pct: max ? 100 : Math.max(0, Math.min(100, Math.round((p.remaining / need) * 100))) };
}
