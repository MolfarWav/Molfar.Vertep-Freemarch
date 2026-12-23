// The spell book (the spells apart from the quick actions, each with a picture of its own):
// the actives of the magic schools, a page per school, in the order of their ranks. The hero sheet shows a whole page with
// what is still to learn, the battle only what the figure can cast.
import * as L from "@/shared/land.js";

export interface SpellPage {
  school: string;
  spells: { id: string; rank: number; known: boolean }[];
}
const SCHOOLS = L.MAGIC_SCHOOLS as string[];
const SPELLS = (L.PERKS as any[]).filter((p) => p.kind === "active" && p.where === "battle" && SCHOOLS.includes(p.skill));
const IDS = new Set<string>(SPELLS.map((p) => p.id));

/** Whether a learned active belongs in the spell book and not among the quick actions. */
export const isSpell = (id: string): boolean => IDS.has(id);

/** The pages of the schools with at least one learned spell; `all` keeps the spells not learned yet. */
export function spellPages(learned: string[], all = false): SpellPage[] {
  return SCHOOLS.map((school) => ({
    school,
    spells: SPELLS.filter((p) => p.skill === school)
      .map((p) => ({ id: p.id as string, rank: p.rank as number, known: learned.includes(p.id) }))
      .sort((a, b) => a.rank - b.rank),
  }))
    .filter((page) => page.spells.some((s) => s.known))
    .map((page) => (all ? page : { ...page, spells: page.spells.filter((s) => s.known) }));
}
