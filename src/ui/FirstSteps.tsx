// The card of the first steps: three plain things to do in a new world, on the parchment tag of the
// notices. A wide screen over the map shows all three; a phone and the town show the one to do now, in one line.
import { useEffect } from "react";
import * as L from "@/shared/land.js";
import { SAVE_ID, placeName, select, useGame } from "@/game/store";
import { STEPS, closeFirstSteps, firstSteps, firstTownSeen, useFirstSteps, type Step } from "@/game/first-steps";
import { showPlaces, useTown } from "@/game/town";
import { showOnMap } from "@/game/map-view";
import { useT } from "@/lib/i18n";
import { Icon } from "@/ui/icons";
import "./first-steps.css";

export function FirstSteps({ phone }: { phone: boolean }) {
  const t = useT();
  const st = useGame().st;
  const town = useTown();
  useFirstSteps();
  const guildTown = st?.guild?.place;
  const here = !!town && town.place.id === guildTown;
  useEffect(() => {
    if (here) firstTownSeen(SAVE_ID);
  }, [here]);
  const done = firstSteps(st, SAVE_ID);
  if (done === null || !L.placeById(st, guildTown)) return null;
  const text = (s: Step): string => t(`first.${s}`, { town: placeName(guildTown) });
  const show = () => {
    if (town) return showPlaces(true);
    select(guildTown);
    showOnMap(guildTown);
  };
  const go = (
    <button type="button" className="btn km-first-go" onClick={show}>
      <Icon name="aim" size={16} line />
      <span>{t(town ? "first.places" : "log.show")}</span>
    </button>
  );
  const close = (
    <button type="button" className="km-toast-x" onClick={() => closeFirstSteps(SAVE_ID)} aria-label={t("first.close")}><Icon name="close" size={14} line /></button>
  );
  if (phone || town) {
    return (
      <section className={`km-first one${town ? " in-town" : ""}`} aria-label={t("first.title")}>
        <Icon name={done === 0 ? "gate" : done === 1 ? "talk" : "quests"} size={32} />
        <p><small>{t("first.count", { n: done + 1, of: STEPS.length })}</small>{text(STEPS[done])}</p>
        {(!town || here) && go}
        {close}
      </section>
    );
  }
  return (
    <section className="km-first" aria-label={t("first.title")}>
      <h2>{t("first.title")}<small>{t("first.done", { n: done, of: STEPS.length })}</small>{close}</h2>
      <ol>
        {STEPS.map((s, i) => (
          <li key={s} className={i < done ? "done" : i > done ? "later" : ""} aria-current={i === done ? "step" : undefined}>
            <i>{i < done ? "✓" : i + 1}</i>
            <span>{text(s)}</span>
            {i === done && go}
          </li>
        ))}
      </ol>
    </section>
  );
}
