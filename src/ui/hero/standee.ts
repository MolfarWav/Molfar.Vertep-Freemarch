// The figure a person of the party stands as outside a battle: on the hero sheet, and as a bust in the HUD's ring.
import { companionOf, figureOf, heroSex, partyFigure } from "@/game/hero";
import type { Figure } from "@/ui/battle/art";

export const standee = (st: any, who: string, name: string): Figure => ({
  id: who, side: "us", type: figureOf(st, who)?.type || "line", name, cmd: true, hero: who === "hero", beast: null, who,
  ...partyFigure(st.seed, who, figureOf(st, who)?.type || "line", who === "hero" ? heroSex(st) : companionOf(st, who)?.sex),
  count: 1, max: 1, hp: 1, morale: 70, guard: false, braced: false, c: 0, r: 0,
});
