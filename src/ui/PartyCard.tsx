// The party in words, opened from the HUD's numbers: what each icon there counts, how much of it there is
// and what it does. On a phone, where the pill has no captions, it is the only place that says so.
import type { ReactNode } from "react";
import * as L from "@/shared/land.js";
import { useGame } from "@/game/store";
import { useT } from "@/lib/i18n";
import { xpView } from "@/lib/xp";
import { InfoPopup } from "@/ui/InfoPopup";
import { CampIcon } from "@/ui/camp/CampIcon";
import { Icon } from "@/ui/icons";

export function PartyCard({ onClose }: { onClose: () => void }) {
  const t = useT();
  const st = useGame().st;
  const p = st.party;
  const xp = xpView(p.xp ?? 0);
  const sta = Math.round(p.stamina ?? L.RULES.stamina.max);
  const n: number = L.rationsOf(st), d: number = L.rationDays(st);
  const row = (icon: ReactNode, name: string, value: string, what: string, tone = "") => (
    <li className={tone}>{icon}<span><b>{name}</b><small>{what}</small></span><strong>{value}</strong></li>
  );
  return (
    <InfoPopup title={t("vitals.title")} onClose={onClose} className="pc">
      <ul className="pc-list">
        {row(<Icon name="heart" size={24} line />, t("vitals.hp"), `${p.hp}/${p.hpMax}`, t("vitals.hp.what"), p.hp * 2 <= p.hpMax ? "bad" : "")}
        {row(<CampIcon id="stamina" size={26} />, t("vitals.sta"), `${sta}/${L.RULES.stamina.max}`, p.hungry ? t("vitals.sta.hungry") : p.rested ? t("vitals.sta.rested") : t("vitals.sta.what"), sta <= L.RULES.stamina.warn ? "warn" : "")}
        {row(<CampIcon id="provisions" size={26} />, t("vitals.rations"), String(n), t("vitals.rations.what", { d }), d < L.RULES.rations.low ? "warn" : "")}
        {row(<Icon name="coin" size={24} line />, t("vitals.coins"), String(p.purse), t("vitals.coins.what"))}
        {row(<Icon name="win" size={24} line />, t("top.rank", { rank: xp.rank, level: xp.level }), xp.max ? "" : `${xp.into}/${xp.need}`, xp.max ? t("top.xpMax") : t("vitals.xp.what"))}
      </ul>
    </InfoPopup>
  );
}
