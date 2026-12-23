// Somebody who asks to be seen to a place: the terms land set, under their words in the encounter window, and
// the row on a settlement's page.
import * as L from "@/shared/land.js";
import { placeName, select, takeGuestAlong, useGame } from "@/game/store";
import { currentLang, translate as t } from "@/lib/i18n";
import { PlateButton } from "@/ui/PlateButton";

/** Where to, how many days, for how much, and what it means to take them along. */
export function GuestTerms({ guest }: { guest: any }) {
  const st = useGame().st;
  return (
    <>
      <p className="km-note">{[t("guest.to", { place: placeName(guest.to) }), t("guest.days", { n: L.guestDays(st, guest) }), t("quests.errandPay", { n: L.guestPay(guest) })].join(" · ")}</p>
      <p className="km-note">{t("guest.note")}</p>
    </>
  );
}
/** Whoever asks for company in the town or village the party stands in. */
export function GuestAsk() {
  const g = useGame();
  const ask = g.st ? L.guestAskHere(g.st) : null;
  if (!ask) return null;
  return (
    <>
      <h3>{t("guest.asks")}</h3>
      <p><b>{ask.name}, {L.guestTitle(ask, currentLang())}</b><br />“{L.guestStory(ask, currentLang())}”</p>
      <GuestTerms guest={ask} />
      <div className="km-actions">
        <PlateButton icon="help" label={t("guest.take")} cta disabled={!!g.st.pause} onClick={takeGuestAlong} />
        <PlateButton icon="map" label={t("guest.show")} onClick={() => select(ask.to)} />
      </div>
    </>
  );
}
