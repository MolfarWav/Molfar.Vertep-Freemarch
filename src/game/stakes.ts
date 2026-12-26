// What each choice of a stop on the road may cost, read before the choice: the chance of the roll and
// what going badly takes. The numbers are the rules' own (`fightOdds`, `fleeMod`, `threatMod`, `fightToll`, `raidHide`);
// nothing here rolls or changes the world.
import * as L from "@/shared/land.js";

export interface Stake {
  /** 0..1, for a choice that rolls. */
  chance?: number;
  /** What going badly brings: a fight, health and coins at worst, the jail, the caravan, the paid night. */
  fight?: boolean;
  hp?: number;
  coins?: number;
  jail?: boolean;
  wagon?: boolean;
  night?: boolean;
  /** "Fight to the end" is on: a lost fight kills. */
  death?: boolean;
}

/** A chance as "N in 10"; 0 and 10 are kept for what cannot happen and what cannot fail. */
export const inTen = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 10 : Math.max(1, Math.min(9, Math.round(p * 10))));

/** The stakes of the choices of a stop, by the id `chooseEncounter` takes. `win` is the quick fight's chance. */
export function stakesOf(st: any, toEnd: boolean, win: number): Record<string, Stake> {
  const ps = st.pause;
  if (!ps) return {};
  const jail = !toEnd && (ps.guards !== undefined || !!ps.town) && !ps.rob;
  const wagon = !!ps.escort;
  const lost: Stake = { ...(toEnd ? { death: true } : { coins: L.fightToll(st, "miss") }), ...(jail ? { jail } : {}), ...(wagon ? { wagon } : {}) };
  const quick: Stake = { chance: win, ...lost, ...(toEnd ? {} : { hp: L.FIGHT_COST.miss.hp }) };
  return {
    battle: lost,
    fight: quick,
    defend: quick,
    flee: { chance: L.rollChance(L.fleeNeed(ps), L.fleeMod(st)), fight: true, ...(wagon ? { wagon } : {}) },
    threaten: ps.rob ? { chance: L.rollChance(((L.RULES.crime.rob as Record<string, { need: number }>)[ps.victim] || L.RULES.crime.rob.pilgrim).need, L.threatMod(st)), fight: true } : {},
    hide: ps.kind === "raid" ? { night: true, coins: L.partyHasPerk(st, "shadow") ? 0 : Math.ceil(st.party.purse * L.RULES.raidHide.frac) } : {},
  };
}

/** What leaving a grid battle takes: it is settled as a fight half lost, and the wounds stay. */
export function retreatCost(st: any): { coins: number; cargo: boolean; wagon: boolean } {
  return { coins: L.fightToll(st, "nobut"), cargo: !!st.pause && !st.pause.rob && Object.keys(st.party.cargo?.lots || {}).length > 0, wagon: !!st.escort };
}

/** The haggle's chance, 0..1, and by how many percent a lost one worsens the prices. */
export function haggleOdds(st: any): { chance: number; worse: number; days: number } {
  const S = L.RULES.shop;
  return { chance: L.rollChance(S.haggle, L.checkMod(st.party.sheet, "haggling")), worse: Math.round((S.lose.buy - 1) * 100), days: S.haggleDays };
}
