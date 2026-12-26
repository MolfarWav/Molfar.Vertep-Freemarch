// What may be done for or asked of a townsman the hero has talked to: help with their trouble (assembled
// quests only), and ask them to come along. Shown in the talk and on their card in the town.
import * as L from "@/shared/land.js";
import { askFolk, attackHere, extortHere, helpFolk } from "@/game/folk";
import { questMode } from "@/game/quest";
import { useGame } from "@/game/store";
import { currentLang, translate as t, refusal } from "@/lib/i18n";
import { Why } from "@/ui/Price";

export function FolkActions({ p }: { p: any }) {
  const st = useGame().st;
  if (p.role !== "townsfolk") return null;
  if (st.party.mates.some((m: any) => m.id === p.id)) return <p className="km-sub">{t("folk.walks")}</p>;
  // the help with their trouble as a quest of code's blocks is the old way only: with quests designed
  // by a model the trouble comes as the errand they ask for in a talk, so this card offers no help button
  const blocks = questMode() === "assembled";
  const help: string | null = blocks ? L.helpBlock(st, p.id) : null;
  const join: string | null = L.joinBlock(st, p.id);
  // crimes in a settlement: squeeze a merchant, or attack anyone; the watch answers
  const squeeze: string | null | undefined = p.folk.kind === "merchant" ? L.extortBlock(st, p.id) : undefined;
  const attack: string | null = L.attackBlock(st, p.id);
  const act = (label: string, block: string | null, run: () => void, note?: string) => (
    <div className="km-folkact">
      <button className={`btn${note ? " danger" : ""}`} disabled={!!block} onClick={run}>{label}</button>
      {block ? <Why>{refusal("folk.err", block)}</Why> : note && <small>{note}</small>}
    </div>
  );
  return (
    <div className="km-folk">
      <p className="km-sub km-folkline">{t("folk.standing", { word: L.tierName(L.standingOf(p.bond).tier, currentLang()) })}{p.folk.helps > 0 && ` ${t("folk.helps", { n: p.folk.helps })}`}</p>
      {/* each button carries its own reason, with what to do about it */}
      {blocks && act(t("folk.help"), help, () => helpFolk(p.id))}
      {join !== "child" && act(t("folk.ask"), join, () => askFolk(p.id))}
      {/* the crimes stand apart, at the bottom, in the colour of danger, and say what they bring */}
      <div className="km-crimes">
        <span className="km-crimes-head">{t("folk.crimes")}</span>
        {squeeze !== undefined && act(t("folk.extort"), squeeze, () => extortHere(p.id), t("folk.extortNote"))}
        {act(t("folk.attack"), attack, () => attackHere(p.id), t("folk.attackNote"))}
      </div>
    </div>
  );
}
