// The battle screen's painted emblems (src/ui/art/battle-icons.webp, cut by scripts/battle-art.py from the sheets of
// the art notes) and which one stands for what.
import atlas from "@/ui/art/battle-icons.json";
import url from "@/ui/art/battle-icons.webp";

export const ICON_ATLAS = { url, cell: atlas.cell, cols: atlas.cols, rows: atlas.rows };
/** The column and row of an emblem in the atlas. */
export function iconAt(id: string): [number, number] {
  const i = (atlas.icons as Record<string, number>)[id] ?? 0;
  return [i % atlas.cols, Math.floor(i / atlas.cols)];
}

// Weapons and abilities carry their own names in the atlas, as do most orders and conditions.
export const WEAPON_ICON: Record<string, string> = { line: "line", spear: "spear", arch: "arch", mage: "mage", skirm: "skirm" };
export const ABILITY_ICON: Record<string, string> = { wall: "wall", brace: "brace", volley: "volley", support: "support", flank: "flank" };
/** By `mood()`: broken, wavering, holding. */
export const MOOD_ICON = ["morale_broken", "morale_wavering", "morale_high"];
