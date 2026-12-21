// The province layer of the map: the roads of trade coloured by how their trade goes, dashed lines
// from each village to its lord's seat coloured by how the village bears him, rings round the pins by the place's word of
// the party, and small marks: bread short, a caravan lost lately, a lord gathering men. Only places the party has found;
// no numbers (decision 2). The data is land's (`st.econ`, `placeAttitude`, the DM's fronts).
import type { ReactElement } from "react";
import * as L from "@/shared/land.js";
import { translate as t } from "@/lib/i18n";

type Pt = (x: number, y: number) => [number, number];
type Tone = "good" | "mid" | "bad";
const tierTone = (score: number): Tone => {
  const n = L.standingTier(score);
  return n < 0 ? "bad" : n === 0 ? "mid" : "good";
};
const tieOf = (st: any, a: string, b: string, kind: string): any =>
  (st.econ?.ties || []).find((x: any) => x.kind === kind && ((x.a === a && x.b === b) || (x.a === b && x.b === a))) || null;

/** The ring a pin wears on the province layer: friendly, unfriendly, or none. */
export function provPinClass(st: any, placeId: string): string {
  if (!L.econNode(st, placeId)) return "";
  const att = L.placeAttitude(st, placeId);
  return att >= 1 ? " pv-friend" : att <= -1 ? " pv-cool" : "";
}

/** What the province layer draws inside the map's svg. */
export function ProvinceLines({ st, pt }: { st: any; pt: Pt }) {
  const e = st.econ;
  if (!e) return null;
  const at = (id: string): any => {
    const p = L.placeById(st, id);
    return p && p.found && !p.cleared ? p : null;
  };
  const xy = (p: any) => pt(p.x, p.y);
  const roads = (e.links || []).map((l: any) => {
    const a = at(l.a), b = at(l.b);
    if (!a || !b) return null;
    const tie = tieOf(st, `place:${l.a}`, `place:${l.b}`, "trade");
    const [x1, y1] = xy(a), [x2, y2] = xy(b);
    return <line key={`r${l.a}${l.b}`} x1={x1} y1={y1} x2={x2} y2={y2} className={`pv-road ${tie ? tierTone(tie.score) : "mid"}`} strokeWidth={3} opacity={0.75}><title>{t("prov.road")}</title></line>;
  });
  const lieges = (e.nodes || []).map((n: any) => {
    const v = at(n.place);
    const seatId = n.liege && e.lords?.[n.liege]?.seat;
    const seat = seatId ? at(seatId) : null;
    if (!v || !seat || seat.id === v.id) return null;
    const tie = tieOf(st, `place:${n.place}`, `lord:${n.liege}`, "liege");
    const [x1, y1] = xy(v), [x2, y2] = xy(seat);
    return <line key={`l${n.place}`} x1={x1} y1={y1} x2={x2} y2={y2} className={`pv-liege ${tie ? tierTone(tie.score) : "mid"}`} strokeWidth={2} />;
  });
  const since = st.clock.t - L.RULES.econ.factDays * 1440;
  const marks: ReactElement[] = [];
  const mark = (p: any, kind: string, sign: string, i: number, title: string) => {
    const [x, y] = xy(p);
    marks.push(
      <g key={`${kind}${p.id}`} className={`pv-mark ${kind}`} transform={`translate(${x + 16 + i * 14}, ${y - 18})`}>
        <circle r={7} />
        <text>{sign}</text>
        <title>{title}</title>
      </g>,
    );
  };
  for (const n of e.nodes || []) {
    const p = at(n.place);
    if (!p) continue;
    let i = 0;
    if ((n.price?.grain || 1) >= L.RULES.econ.hungry) mark(p, "hungry", "!", i++, t("prov.key.hungry"));
    if ((e.facts || []).some((f: any) => f.k === "caravan_lost" && f.place === n.place && f.t >= since)) mark(p, "lost", "×", i++, t("prov.key.lost"));
  }
  // a lord's front the land already talks of: once it is half done its men are seen gathering (as the rumours say)
  for (const f of st.dm?.fronts || []) {
    if (f.status !== "active" || !f.half || !f.place) continue;
    const p = at(f.place);
    if (p) mark(p, "front", "⚑", 2, t("prov.key.front"));
  }
  return <g className="pv-layer">{roads}{lieges}{marks}</g>;
}

/** The layer's key, in the map's corner. */
export function ProvinceKey() {
  return (
    <div className="km-provkey" data-map-ctl aria-label={t("prov.layer")}>
      <span className="km-chip good">{t("prov.key.friend")}</span>
      <span className="km-chip bad">{t("prov.key.cool")}</span>
      <span className="km-chip mid">{t("prov.key.hungry")}</span>
      <span className="km-chip bad">{t("prov.key.lost")}</span>
      <span className="km-chip place">{t("prov.key.front")}</span>
    </div>
  );
}
