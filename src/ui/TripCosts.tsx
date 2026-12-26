// The price of a walk (src/game/trip.ts) as the game's row of costs: on the card of a chosen place, in the phone's peek and
// over the "Go" button of a tapped cell.
import { useMemo } from "react";
import * as L from "@/shared/land.js";
import { useGame } from "@/game/store";
import { tripTo, type Trip } from "@/game/trip";
import { currentLang, translate as t } from "@/lib/i18n";
import { Costs, Why, type Tone } from "@/ui/Price";

const TONES: Tone[] = ["good", "warn", "bad", "bad"];

/** The walk to a place, or null when none is chosen, it is unknown or there is no way. Counted again when the party moves on. */
export function useTrip(placeId: string | null): Trip | null {
  const { st, grid } = useGame();
  const p = placeId && st ? L.placeById(st, placeId) : null;
  const hour = st ? Math.floor(st.clock.t / 60) : 0;
  return useMemo(() => (p && grid ? tripTo(st, grid, [p.x, p.y]) : null), [st, grid, p?.id, st?.party.at[0], st?.party.at[1], hour]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** `rest`: without the time, which the button beside it says. */
export function TripCosts({ trip, chips, rest }: { trip: Trip | null; chips?: boolean; rest?: boolean }) {
  if (!trip) return <Why>{t("travel.cant")}</Why>;
  return (
    <Costs chips={chips} list={[
      !rest && { icon: "clock", text: t(trip.guess ? "travel.timeEst" : "travel.time", { time: L.durationWords(trip.minutes, currentLang()) }) },
      trip.rations > 0 && { icon: "food", text: t(trip.short ? "travel.rationsShort" : "travel.rations", { n: trip.rations }), tone: trip.short ? "bad" : undefined },
      { icon: "foe", text: t(`travel.danger.${trip.danger}`), tone: TONES[trip.danger] },
    ]} />
  );
}
