// A caravan guarded for pay: the terms of the job, how long the way still is, the strip over the map while the
// party walks beside the wagon, and the way out of it, which asks twice. The rules are land's (`st.escort`). How many
// attacks the way brings is land's secret: nothing here reads `spots`.
import { useState } from "react";
import * as L from "@/shared/land.js";
import { leaveEscort, placeName, useGame } from "@/game/store";
import { currentLang, translate as t } from "@/lib/i18n";

/** Where to, how many days, for how much, in one line (`offer`: land's `escortOffer`). */
export const escortTerms = (offer: any): string =>
  [t("escort.to", { place: placeName(offer.to) }), t("escort.days", { n: offer.days }), t("quests.errandPay", { n: offer.reward })].join(" · ");

/** World minutes to the end of the caravan's way: what is left to walk at its pace, and its nights between. */
export function escortMinutes(st: any, grid: any): number {
  const p = st.party, { day, caravanPace } = L.RULES.traffic;
  let cost = -(p.leg || 0), at = p.at;
  for (const c of p.path) {
    cost += L.stepCost(grid, at, c);
    at = c;
  }
  let walk = Math.max(0, cost) / caravanPace, tod = st.clock.t % 1440, all = 0;
  if (tod >= day) {
    all = 1440 - tod;
    tod = 0;
  }
  while (walk > day - tod) {
    walk -= day - tod;
    all += 1440 - tod;
    tod = 0;
  }
  return Math.round(all + walk);
}
export const escortTime = (st: any, grid: any): string => L.durationWords(escortMinutes(st, grid), currentLang());

/** The way out: the first press asks, in place, and says what it costs; the second leaves. `ask`: open on the question. */
export function LeaveEscort({ ask = false }: { ask?: boolean }) {
  const [sure, setSure] = useState(ask);
  const st = useGame().st;
  if (!sure) return <button type="button" className="btn danger" onClick={() => setSure(true)}>{t("escort.leave")}</button>;
  return (
    <span className="km-sure" role="group" aria-label={t("escort.leave")}>
      <span>{t("escort.sure")}{st?.escort?.contract ? ` ${t("escort.sureGuild")}` : ""}</span>
      <button type="button" className="btn danger" onClick={() => { setSure(false); leaveEscort(); }}>{t("escort.leaveYes")}</button>
      <button type="button" className="btn" onClick={() => setSure(false)}>{t("escort.stay")}</button>
    </span>
  );
}

/** The strip by the thumb, where the walk's "Stop" stands otherwise. */
export function EscortStrip() {
  const g = useGame();
  const e = g.st?.escort;
  if (!e) return null;
  return (
    <div className="km-gochip km-escort" data-map-ctl>
      <span className="km-escortline">{t("escort.strip", { place: placeName(e.to), time: escortTime(g.st, g.grid) })}</span>
      <LeaveEscort />
    </div>
  );
}
