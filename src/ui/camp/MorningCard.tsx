// The card that ends a camp night: one painted vignette for what the night was (a good hunt, an empty pot, a
// watch that saw something, or a quiet morning), a line about it and where the party stands. The pictures are sheet C6 of
// the art notes. It only reports; nothing here changes the game.
import { dismissMorning, useGame } from "@/game/store";
import * as L from "@/shared/land.js";
import { translate as t } from "@/lib/i18n";
import { GameWindow } from "@/ui/GameWindow";
import empty from "@/ui/art/camp/vignette-empty.webp";
import hunt from "@/ui/art/camp/vignette-hunt.webp";
import morning from "@/ui/art/camp/vignette-morning.webp";
import watch from "@/ui/art/camp/vignette-watch.webp";

const PICTURE: Record<string, string> = { hunt, empty, watch, morning };

export function MorningCard() {
  const g = useGame();
  const m = g.morning;
  if (!m) return null;
  const p = g.st.party;
  const max = L.RULES.stamina.max;
  return (
    <GameWindow label={t("morning.title")} className="camp-win wood camp-morning" onClose={dismissMorning}>
      <div className="camp-head"><h2>{t("morning.title")}</h2></div>
      <img className="camp-vignette" src={PICTURE[m.pic] || morning} alt="" />
      <p className="camp-note" role="status">{t(`morning.${m.pic}`)}</p>
      <p className="camp-sub">{t("morning.state", { a: Math.round(p.stamina ?? max), b: max, c: p.hp, d: p.hpMax })}</p>
      <button type="button" className="btn cta" autoFocus onClick={dismissMorning}>{t("morning.go")}</button>
    </GameWindow>
  );
}
