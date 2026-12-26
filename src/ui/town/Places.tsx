// The settlement's places by quarter: one tap walks the party to the door and opens what is there.
// On a wide screen the list is a wooden panel over the board, on a phone it fills the sheet.
import { useMemo } from "react";
import { game, placeName, useGame } from "@/game/store";
import { KEEPERS } from "@/game/keepers";
import { goToPlace, goToQuarter, showPlaces, townPlaces, useTown, type PlaceRow, type QuarterPlaces, type Town } from "@/game/town";
import { useT } from "@/lib/i18n";
import { Icon, type IconName } from "@/ui/icons";
import { buildingLine, buildingName, quarterName } from "./names";

// what a keeper's trade offers, in a word or two; a building without a line here says its own (`BUILDINGS` of the town plugin)
const OFFER: Record<string, IconName> = { inn: "moon", tavern: "food", bathhouse: "heart", smith: "fight", merchant: "bag", priest: "heart", baker: "food", herbalist: "heart", dyer: "bag" };
const RANK: IconName[] = ["quests", "moon", "fight", "bag", "food", "heart", "guild", "people"];
const offerKey = (kind: string): string => (OFFER[kind] ? kind : KEEPERS[kind] && OFFER[KEEPERS[kind]] ? KEEPERS[kind] : "");
export function placeIcon(kind: string): IconName {
  if (kind === "guild") return "quests";
  const key = offerKey(kind);
  return key ? OFFER[key] : ["townhall", "manor", "keep", "barracks", "tower"].includes(kind) ? "guild" : "people";
}
/** The quarter tile's marks: the three most useful kinds of place in it. */
export const quarterIcons = (q: QuarterPlaces): IconName[] =>
  RANK.filter((icon) => icon !== "people" && q.places.some((p) => placeIcon(p.kind) === icon)).slice(0, 3);
export function usePlaces(town: Town | null): QuarterPlaces[] {
  // the plans are kept with the visit, so only a new town, a new quarter or a changed plan reads them again
  return useMemo(() => (town ? townPlaces(town) : []), [town?.place.id, town?.quarter, town?.plan]); // eslint-disable-line react-hooks/exhaustive-deps
}
export const jobsWaiting = (): number => game().st.guild.board.filter((c: any) => !c.taken && !c.done).length;

export function Places() {
  const t = useT();
  const town = useTown();
  const list = usePlaces(town);
  const st = useGame().st;
  if (!town || !st) return null;
  const still = !!st.party.rest || !!st.pause;
  const row = (quarter: string, p: PlaceRow) => {
    const jobs = p.kind === "guild" ? jobsWaiting() : 0;
    const key = offerKey(p.kind);
    return (
      <li key={p.id}>
        <button type="button" disabled={still} onClick={() => goToPlace(quarter, p.id)}>
          <Icon name={placeIcon(p.kind)} size={30} />
          <span>
            <strong>{buildingName(p.kind)}{p.twin ? ` ${p.twin}` : ""}</strong>
            <span className="km-sub">{p.kind === "guild" ? t("guild.waiting", { n: jobs }) : key ? t(`places.${key}`) : buildingLine(p.kind)}</span>
          </span>
          {jobs > 0 && <b aria-hidden="true">{jobs}</b>}
          <Icon name="next" size={16} line />
        </button>
      </li>
    );
  };
  return (
    <div className="tw-placelist">
      <header>
        <h2>{t("places.title")}</h2>
        <button type="button" className="town-close" onClick={() => showPlaces(false)} aria-label={t("town.close")}>×</button>
      </header>
      {still && <p className="km-sub">{t("town.noWalk")}</p>}
      {list.map((q) => (
        <section key={q.quarter}>
          {q.quarter === town.quarter ? (
            <h3>{list.length > 1 ? t("places.here", { quarter: quarterName(town, q.quarter) }) : placeName(town.place.id)}</h3>
          ) : (
            <h3><button type="button" disabled={still} onClick={() => goToQuarter(q.quarter)}>{quarterName(town, q.quarter)}<Icon name="next" size={14} line /></button></h3>
          )}
          {q.places.length > 0 && <ul>{q.places.map((p) => row(q.quarter, p))}</ul>}
        </section>
      ))}
    </div>
  );
}
