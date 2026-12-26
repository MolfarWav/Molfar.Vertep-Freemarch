// What a walk costs, before it is started: the time, the rations eaten on the way and how dangerous
// the road is, by the same rules the walk itself uses. A tapped cell (`previewTo` in store.ts) and the card of a chosen
// place show the same line.
import * as L from "@/shared/land.js";

export interface Trip {
  path: number[][];
  minutes: number;
  /** Part of the way lies in land nobody has seen: the time and the danger are guesses. */
  guess: boolean;
  /** Rations the party eats on the way, and whether it carries fewer. */
  rations: number;
  short: boolean;
  /** 0 quiet, 1 some danger, 2 dangerous, 3 deadly. */
  danger: number;
}

/** The chance of trouble on the whole way that each word of danger starts from. */
export const DANGER_FROM = [0, 0.05, 0.15, 0.35];

const nightAt = (t: number): boolean => {
  const h = L.clockOf(t).hour;
  return h >= L.RULES.nightStart || h < L.RULES.nightEnd;
};

/** The walk from where the party stands to a cell; null when there is no way, an empty path when it is there already. */
export function tripTo(st: any, grid: any, to: [number, number]): Trip | null {
  const f = L.planPath(st, grid, to);
  if (!f) return null;
  const R = L.RULES;
  let t: number = st.clock.t, calm = 1, guess = false, from = st.party.at;
  const spent = (st.party.stamina ?? R.stamina.max) <= 0 ? R.stamina.spentDanger : 1;
  for (const cell of f.path as number[][]) {
    const seen = L.isSeen(st, cell[0], cell[1]);
    if (!seen) guess = true;
    // the ground under the fog is not given away: it counts as middling, for the time and for the danger
    const minutes = seen ? L.partyStepCost(st, grid, from, cell) : R.unknownStep * (from[0] !== cell[0] && from[1] !== cell[1] ? 1.4142 : 1);
    const hourly = R.danger[seen ? L.dangerAt(st, grid, cell[0], cell[1]) : 1] * (nightAt(t) ? R.nightDanger : 1) * spent;
    calm *= Math.pow(1 - Math.min(0.95, hourly), minutes / 60);
    t += minutes;
    from = cell;
  }
  const trouble = 1 - calm;
  // a meal every `rations.every` hours since the last one (land's `mealClock`)
  const ate = Number.isFinite(st.party.ate) ? st.party.ate : st.clock.t;
  const meals = Math.floor((st.clock.t + f.minutes - ate) / (R.rations.every * 60));
  const rations = Math.max(0, meals) * L.partyHeads(st);
  const have = L.rationsOf(st) + L.carried(st.party.kit).filter((i: any) => i.base === "provisions").length;
  return { path: f.path, minutes: f.minutes, guess, rations, short: rations > have, danger: DANGER_FROM.filter((x) => trouble >= x).length - 1 };
}
