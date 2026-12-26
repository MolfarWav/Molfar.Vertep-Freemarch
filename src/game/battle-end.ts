// What the end of a grid battle says: how each of ours came out of it, and what became of the enemy by
// name. Read from the battle's own units; nothing here changes them.
import * as B from "@/shared/battle.js";

export type End = "whole" | "hurt" | "fell" | "fled";
export interface OurEnd { id: string; name: string; end: End; left: number; of: number }
export interface TheirEnd { name: string; n: number; fell: number; fled: number; left: number }

const endOf = (u: any): End => (u.gone === "fell" ? "fell" : u.gone ? "fled" : B.hpShare(u) < 1 ? "hurt" : "whole");

export function tally(b: any, nameOf: (u: any) => string): { ours: OurEnd[]; theirs: TheirEnd[] } {
  const ours: OurEnd[] = [];
  const theirs = new Map<string, TheirEnd>();
  for (const u of b.units) {
    const end = endOf(u);
    // a squad is counted in its men, a figure in its points
    if (u.side === "us") ours.push({ id: u.id, name: nameOf(u), end, left: u.max > 1 ? u.count : Math.max(0, Math.ceil(u.pool)), of: u.max > 1 ? u.max : u.per });
    else {
      const name = nameOf(u);
      const row = theirs.get(name) || { name, n: 0, fell: 0, fled: 0, left: 0 };
      row.n += u.max;
      const men = u.max > 1 ? u.count : 1;
      if (end === "fell") row.fell += u.max;
      else {
        row.fell += u.max - men;
        if (end === "fled") row.fled += men;
        else row.left += men;
      }
      theirs.set(name, row);
    }
  }
  return { ours, theirs: [...theirs.values()] };
}
