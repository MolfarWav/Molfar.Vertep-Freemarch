// What may be done for or asked of a townsman the hero has talked to: help with their trouble (assembled
// quests only), and ask them to come along. Shown in the talk and on their card in the town.
import * as L from "@/shared/land.js";
import { askFolk, attackHere, extortHere, helpFolk } from "@/game/folk";
import { questMode } from "@/game/quest";
import { useGame } from "@/game/store";
import { currentLang, translate as t } from "@/lib/i18n";

export function FolkActions({ p }: { p: any }) {
  const st = useGame().st;
  if (p.role !== "townsfolk") return null;
  if (st.party.mates.some((m: any) => m.id === p.id)) return <p className="km-sub">{t("folk.walks")}</p>;
  // the help with their trouble as a quest of code's blocks is the old way only: with quests designed
  // by a model the trouble comes as the errand they ask for in a talk, so this card offers no help button
  const blocks = questMode() === "assembled";
  const help: string | null = blocks ? L.helpBlock(st, p.id) : null;
  const join: string | null = L.joinBlock(st, p.id);
  // one line of why not: the join's once they have been helped, the help's before that
  const stays = join !== "child" ? join : null;
  const why = p.folk.helps || !blocks ? stays || help : help || stays;
  // crimes in a settlement: squeeze a merchant, or attack anyone; the watch answers
  const squeeze: string | null | undefined = p.folk.kind === "merchant" ? L.extortBlock(st, p.id) : undefined;
  const attack: string | null = L.attackBlock(st, p.id);
  return (
    <div className="km-folk">
      <div className="km-rowbtns">
        {blocks && <button className="btn" disabled={!!help} onClick={() => helpFolk(p.id)}>{t("folk.help")}</button>}
        {join !== "child" && <button className="btn" disabled={!!join} onClick={() => askFolk(p.id)}>{t("folk.ask")}</button>}
        {squeeze !== undefined && <button className="btn danger" disabled={!!squeeze} title={t(squeeze ? `folk.err.${squeeze}` : "folk.extortNote")} onClick={() => extortHere(p.id)}>{t("folk.extort")}</button>}
        <button className="btn danger" disabled={!!attack} title={t(attack ? `folk.err.${attack}` : "folk.attackNote")} onClick={() => attackHere(p.id)}>{t("folk.attack")}</button>
      </div>
      <div className="km-sub km-folkline">
        <span>{L.tierName(L.standingOf(p.bond).tier, currentLang())} · {t("folk.helps", { n: p.folk.helps })}</span>
        {why && <span className="km-why">{t(`folk.err.${why}`)}</span>}
      </div>
    </div>
  );
}
