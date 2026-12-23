// The Hero screen's pictures: the painted icons (an atlas built by scripts/sheet-atlas.py), the item pictures (an atlas
// built by scripts/item-atlas.py), the painted figure behind the slots, and line glyphs for empty slots and items that
// have no picture. The glyphs are copied from the design mock.
import items from "@/ui/art/items.json";
import itemsUrl from "@/ui/art/items.webp";
import itemsUrlSmall from "@/ui/art/items-96.webp";
import icons from "@/ui/art/sheet-icons.json";
import iconsUrl from "@/ui/art/sheet-icons.webp";
import miniF from "@/ui/art/doll-mini-f.webp";
import miniM from "@/ui/art/doll-mini-m.webp";
import silF from "@/ui/art/doll-silhouette-f.webp";
import silM from "@/ui/art/doll-silhouette-m.webp";
import { spellImage } from "@/ui/spell-art";

export const DOLL_ART = { sil: { f: silF, m: silM }, mini: { f: miniF, m: miniM } };

// Skills that have no picture of their own yet borrow a perk's picture (tactics, hunting and bestiary have no perks of
// their own to take one from); a drawn picture of their own replaces the borrowed one when it is added to the atlas.
const BORROWED: Record<string, string> = { tactics: "orders", hunting: "hunter", bestiary: "beast_lore" };

/** One icon by id: the painted one, else a spell's or a school's drawn one; an id with no picture shows the wrapped parcel. */
export function SheetIcon({ id, size }: { id: string; size?: number }) {
  const at = icons.icons as Record<string, number>;
  const drawn = at[id] === undefined ? spellImage(id) : null;
  if (drawn) return <span className="hs-pi" aria-hidden="true" style={{ ...(size ? { width: size, height: size } : {}), backgroundImage: drawn, backgroundSize: "contain" }} />;
  const i = at[id] ?? at[BORROWED[id]] ?? at.unknown;
  const col = i % icons.cols, row = Math.floor(i / icons.cols);
  return (
    <span
      className="hs-pi"
      aria-hidden="true"
      style={{
        ...(size ? { width: size, height: size } : {}),
        backgroundImage: `url(${iconsUrl})`,
        backgroundSize: `${icons.cols * 100}% ${icons.rows * 100}%`,
        backgroundPosition: `${(col / (icons.cols - 1)) * 100}% ${(row / (icons.rows - 1)) * 100}%`,
      }}
    />
  );
}

const GLYPHS: Record<string, string> = {
  blades: '<path d="M20 4v5L9.5 19.5 4.5 14.5 15 4z"/><path d="M6 12l6 6M3 21l3-3"/>',
  mace: '<circle cx="16" cy="8" r="4"/><path d="M13 11 4 20M16 2v2M22 8h-2M20 4l-1 1"/>',
  polearms: '<path d="M4 20 18 6M18 6l2-4-4 2zM14 7l3 3"/>',
  bows: '<path d="M8 3c8 4 8 14 0 18"/><path d="M8 3v18"/><path d="M3 12h17M17 9l3 3-3 3M3 12l2-2M3 12l2 2"/>',
  shields: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
  arcana: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/><path d="M19 3v3M17.5 4.5h3"/>',
  helmet: '<path d="M4 15a8 8 0 0 1 16 0v4H4z"/><path d="M12 7v8M8 15h8"/>',
  cloak: '<path d="M8 3h8l4 18H4z"/><path d="M10 3l2 3 2-3"/>',
  armour: '<path d="M8 3l4 2 4-2 4 3-2 4v11H6V10L4 6z"/>',
  clothes: '<path d="M8 3l4 3 4-3 5 4-3 3-1-1v12H7V9l-1 1-3-3z"/>',
  gloves: '<path d="M7 21v-8L5 9a1.5 1.5 0 0 1 3-1l1 2V4a1.5 1.5 0 0 1 3 0v6V3a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v9c0 4-2 7-5 7z"/>',
  boots: '<path d="M7 3h6v10l6 3v5H5v-5l2-3z"/>',
  trinket: '<path d="M6 3c0 6 3 9 6 9s6-3 6-9"/><path d="M12 12l4 5-4 4-4-4z"/>',
  flask: '<path d="M10 3h4v4l3 4v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8l3-4z"/><path d="M7 14h10"/>',
  bandage: '<rect x="4" y="8" width="16" height="8" rx="4"/><path d="M10 8v8M14 8v8"/>',
  javelin: '<path d="M4 20 20 4M20 4l-1 4M20 4l-4 1M7 20 21 6M4 17 18 3"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
};
const BASE_GLYPH: Record<string, string> = {
  knife: "blades", sword: "blades", axe: "blades", greatsword: "blades", club: "mace", mace: "mace", knuckles: "mace",
  spear: "polearms", halberd: "polearms", bow: "bows", crossbow: "bows", javelins: "javelin", staff: "arcana",
  shield: "shields", gambeson: "armour", lamellar: "armour", scale: "armour", mail: "armour", brigandine: "armour",
  plate: "armour", helmet: "helmet", gloves: "gloves", boots: "boots", cloak: "cloak", clothes: "clothes",
  talisman: "trinket", draught: "flask", bandage: "bandage",
};
/** The glyph an empty slot shows. */
export const SLOT_GLYPH: Record<string, string> = {
  helmet: "helmet", cloak: "cloak", trinket: "trinket", armour: "armour", clothes: "clothes", gloves: "gloves",
  weapon: "blades", offhand: "shields", boots: "boots",
};

export function Glyph({ id }: { id: string }) {
  return <svg className="hs-glyph" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: GLYPHS[id] || "" }} />;
}
/**
 * Which cell of the item atlas shows this item: its own look if the catalogue named one (an armour picture), else one of
 * the pictures of its base and quality, picked by the item's id so that nothing new is saved and the item keeps its
 * picture. A variant name (`look`) that the catalogue tied to pictures narrows that pick to them (`variants` in items.json,
 * from the art notes); the pictures must also be of the item's quality, so a name that fits two tiers
 * and has pictures for one still draws something for the other.
 */
export function itemCell(item: { id: string; base: string; q: number; look?: string }): number | null {
  const ids = items.ids as Record<string, number>;
  if (item.look && ids[item.look] !== undefined) return ids[item.look];
  const pool = (items.pools as Record<string, number[]>)[`${item.base}:${item.q}`];
  if (!pool?.length) return null;
  const own = item.look ? (items.variants as Record<string, number[]>)[item.look]?.filter((c) => pool.includes(c)) : undefined;
  const from = own?.length ? own : pool;
  let h = 2166136261;
  for (const ch of item.id + item.base) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return from[(h >>> 0) % from.length];
}

/**
 * The item atlas for this screen: the 96 px cells on a phone (the shorter side of the screen up to 600 CSS px), the 128 px
 * ones elsewhere. Both files have the same layout, so the CSS below does not change; only the one in use is fetched.
 */
export function itemsAtlasUrl(shortSide: number = typeof screen === "undefined" ? 1024 : Math.min(screen.width, screen.height)): string {
  return shortSide <= 600 ? itemsUrlSmall : itemsUrl;
}

/** An item's picture; the wrapped parcel while the party does not know what it is, its base's glyph if none is drawn. */
export function ItemArt({ item }: { item: { id: string; base: string; q: number; known: boolean; look?: string } }) {
  if (!item.known) return <SheetIcon id="unknown" />;
  const i = itemCell(item);
  if (i === null) return <Glyph id={BASE_GLYPH[item.base] || "armour"} />;
  const col = i % items.cols, row = Math.floor(i / items.cols);
  return (
    <span
      className="hs-item"
      aria-hidden="true"
      style={{
        backgroundImage: `url(${itemsAtlasUrl()})`,
        backgroundSize: `${items.cols * 100}% ${items.rows * 100}%`,
        backgroundPosition: `${(col / (items.cols - 1)) * 100}% ${(row / (items.rows - 1)) * 100}%`,
      }}
    />
  );
}
