// What putting an item on would change: its numbers beside those of what is worn in its place now. The
// numbers are `itemFacts`, so the trader's list and the Hero screen say the same thing the battle counts with.
import * as L from "@/shared/land.js";
import { itemFacts, kitOf, sheetOf, type Item } from "@/game/hero";

export interface Diff {
  k: "atk" | "armour" | "attr" | "skill" | "weight";
  id: string; // the attribute or the skill
  was?: string; // the skill of the weapon in hand now
  now: number;
  next: number;
  good: boolean | null; // null: the same
}
export interface Compared {
  slot: string;
  worn: Item[]; // what comes off for it: a two-handed weapon takes the off hand too
  hidden: boolean; // something worn is not recognised yet, so its numbers are not told
  blocked: boolean; // a two-handed weapon holds the off hand
  diffs: Diff[]; // what the item does, then what is lost with the old one, the weight last
}
const round = (n: number): number => Math.round(n * 100) / 100;

/** The item against what `who` wears in its slot; null for what is not worn (a belt's flask, goods) or not recognised. */
export function compareItem(st: any, who: string, item: Item): Compared | null {
  const kit = kitOf(st, who);
  const f = itemFacts(item);
  if (!kit || !item.known || !(L.WORN_SLOTS as string[]).includes(f.slot)) return null;
  const main = kit.worn[L.setSlot("weapon", 1)], off = kit.worn[L.setSlot("offhand", 1)];
  const blocked = f.slot === "offhand" && !!main && itemFacts(main).hands === 2;
  const worn = [kit.worn[f.slot], f.hands === 2 ? off : null].filter((x): x is Item => !!x && x.id !== item.id);
  const hidden = worn.some((x) => !x.known);
  const old = worn.map((x) => itemFacts(x));
  const sum = (get: (x: ReturnType<typeof itemFacts>) => number | null | undefined): number => round(old.reduce((n, x) => n + (get(x) || 0), 0));
  const diffs: Diff[] = [];
  const add = (k: Diff["k"], id: string, now: number, next: number, less = false) => {
    if (!now && !next) return;
    diffs.push({ k, id, now, next: round(next), good: round(next) === now ? null : next > now !== less });
  };
  add("atk", "", sum((x) => x.atk), f.atk || 0);
  add("armour", "", sum((x) => x.armour), f.armour || 0);
  const bonus = (x: ReturnType<typeof itemFacts>, a: string) => x.attrs.find((y) => y.attr === a)?.n;
  for (const a of L.ATTRS as string[]) add("attr", a, sum((x) => bonus(x, a)), bonus(f, a) || 0);
  // a weapon is as good as the hand that holds it: the rank in its skill, when it is another one than now
  const held = old.find((x) => x.skill)?.skill;
  if (f.skill && held && held !== f.skill) {
    const sheet = sheetOf(st, who);
    const now = L.skillRank(sheet, held), next = L.skillRank(sheet, f.skill);
    diffs.push({ k: "skill", id: f.skill, was: held, now, next, good: next === now ? null : next > now });
  }
  add("weight", "", sum((x) => x.weight), f.weight, true);
  return { slot: f.slot, worn, hidden, blocked, diffs };
}
