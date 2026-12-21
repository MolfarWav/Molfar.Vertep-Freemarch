// A person's five attitude numbers drawn as a constellation: one star on each ray (the farther from the centre, the
// warmer; the dashed ring is zero), joined by the lines of the mix the Dashboard names (CONSTELLATION_STATS).
// Copied and adapted from MolfarWav/Molfar.Vertep-Roleplay 1f91f1fc: src/components/dashboard/constellation.tsx (the
// drawing), src/lib/dashboard.ts (`CONSTELLATION_STATS`, the radii, `starRadius`) and src/lib/soul.ts (`STAT_COLORS`).
// Tailwind classes became CSS in hero.css; the previous-snapshot trail is left out (this game keeps no history).
import { useId } from "react";
import { BOND_STATS, type BondStat } from "@/game/hero";
import { useT } from "@/lib/i18n";

const STAT_COLORS: Record<BondStat, string> = { trust: "#5f93c9", comfort: "#5fae86", attraction: "#d4577f", respect: "#a07bc9", affection: "#e083a3" };
const GOLD = "#f2c27a";
const ZERO_RING = "#538796";
const COLD_STAR = "#6aa3b5";
const ZERO_RADIUS = 21.5;
const EDGE_RADIUS = 43;
const LINES: Record<string, readonly BondStat[]> = {
  contempt: ["respect"],
  hatred: ["trust", "affection"],
  grudging_respect: ["respect"],
  fear: ["comfort", "respect"],
  betrayed: ["trust", "affection"],
  love_hate: ["attraction", "affection"],
  not_that_way: ["attraction", "affection"],
  passion: ["trust", "comfort", "attraction", "affection"],
  romance: ["trust", "attraction", "affection"],
  dangerous_pull: ["trust", "attraction"],
  honor_without_trust: ["trust", "respect"],
  infatuation: ["trust", "attraction"],
  resentment: ["affection"],
  uneasy_respect: ["comfort", "respect"],
  devoted: ["trust", "comfort", "affection"],
  admiration: ["trust", "respect", "affection"],
  loyal: ["trust", "attraction", "respect"],
  family: ["comfort", "attraction", "affection"],
  friendship: ["trust", "comfort", "affection"],
  outsider: ["trust", "comfort"],
  wary: ["trust", "comfort"],
  distant: ["trust", "affection"],
  cautious_warmth: ["trust", "affection"],
  ease: ["trust", "comfort"],
  friendly: ["trust", "comfort", "affection"],
  strangers: ["trust", "comfort", "attraction", "respect", "affection"],
  unsettled: [],
};
/** -100 at the centre, 0 on the dashed ring, +100 at the edge. */
function starRadius(v: number): number {
  const c = Math.max(-100, Math.min(100, v));
  const k = Math.sqrt(Math.abs(c) / 100);
  return c >= 0 ? ZERO_RADIUS + k * (EDGE_RADIUS - ZERO_RADIUS) : ZERO_RADIUS - k * ZERO_RADIUS;
}

export function Constellation({ stats, mix, label, size, labels }: { stats: Record<BondStat, number>; mix: string; label: string; size: number; labels?: boolean }) {
  const t = useT();
  const glow = `glow-${useId().replace(/:/g, "")}`;
  const at = (stat: BondStat, r: number) => {
    const a = ((BOND_STATS.indexOf(stat) * 72 - 90) * Math.PI) / 180;
    return { x: 50 + Math.cos(a) * r, y: 50 + Math.sin(a) * r, a };
  };
  const joined = (LINES[mix] ?? []).map((s) => at(s, starRadius(stats[s])));
  const path = joined.length >= 2 ? joined.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ") + (joined.length >= 3 ? " Z" : "") : "";
  return (
    <svg className="hs-const" viewBox={labels ? "-20 -4 140 108" : "0 0 100 100"} width={labels ? Math.round(size * 1.3) : size} height={size} role="img" aria-label={label}>
      <defs>
        <filter id={glow} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2" /></filter>
      </defs>
      {BOND_STATS.map((s) => {
        const e = at(s, EDGE_RADIUS);
        return <line key={s} x1={50} y1={50} x2={e.x} y2={e.y} stroke="currentColor" strokeWidth={0.4} opacity={0.25} />;
      })}
      <circle cx={50} cy={50} r={ZERO_RADIUS} fill="none" stroke={ZERO_RING} strokeWidth={0.4} strokeDasharray="1.5 1.5" />
      {BOND_STATS.map((s) => {
        const v = stats[s];
        const p = at(s, starRadius(v));
        if (v <= 0) return <circle key={s} cx={p.x} cy={p.y} r={1.8} fill="none" stroke={COLD_STAR} strokeWidth={0.6}><title>{`${t(`soul.stat.${s}`)}: ${v}`}</title></circle>;
        const r = 1.6 + (2.4 * v) / 100;
        return (
          <g key={s}>
            <title>{`${t(`soul.stat.${s}`)}: ${v}`}</title>
            <circle cx={p.x} cy={p.y} r={r} fill={STAT_COLORS[s]} opacity={0.6} filter={`url(#${glow})`} />
            <circle cx={p.x} cy={p.y} r={r} fill={STAT_COLORS[s]} />
          </g>
        );
      })}
      {path && <path d={path} fill="none" stroke={GOLD} strokeWidth={0.7} strokeOpacity={0.9} />}
      {labels && BOND_STATS.map((s) => {
        const e = at(s, EDGE_RADIUS + 5);
        const c = Math.cos(e.a);
        return <text key={s} x={e.x} y={e.y} fontSize={5.4} fill="currentColor" opacity={0.85} textAnchor={Math.abs(c) < 0.3 ? "middle" : c > 0 ? "start" : "end"} dominantBaseline="middle">{t(`soul.stat.${s}`)}</text>;
      })}
    </svg>
  );
}
export { STAT_COLORS };
