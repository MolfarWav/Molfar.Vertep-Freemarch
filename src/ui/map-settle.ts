// Settlements on the isometric province map as the little towns they are: a few of the town view's own
// buildings, from the picture pack of the settlement's people, standing round the place's cell on a patch of beaten earth,
// in place of the flat painted icon. They are laid out from the place's id, so a settlement looks the same every time.
// Places that are not settlements (ruins, dungeons, camps) keep their icon.
import { STAND_IN } from "@/shared/town.js";
import { hashId } from "@/lib/icons";
import { loadArt, packOf, peopleOf, type Art } from "@/ui/town/packs";
import { packSprite } from "@/ui/town/paint.js";
import { HW, HH } from "@/ui/map-iso";
import type { Extra } from "@/ui/map-tiles";

/** One building: its kind in the pack, where it stands from the place's middle (in cells), and how wide its base is on the board. */
export interface Slot { kind: string; dx: number; dy: number; width: number }
const S = (kind: string, dx: number, dy: number, width: number): Slot => ({ kind, dx, dy, width });

// A cell is 2 * HW = 40 world pixels across; a house's base is about a cell, a hall's or a keep's a cell and a half.
const LAYOUT: Record<string, Slot[]> = {
  village: [S("house", -0.6, -0.5, 52), S("cottage", 0.35, -0.75, 50), S("farmhouse", 0.85, 0, 54), S("house", -0.8, 0.4, 52), S("barn", 0.1, 0.55, 56), S("well", -0.1, 0, 22)],
  town: [
    S("temple", 0, -1, 74), S("house", -1.05, -0.55, 52), S("house", 1.0, -0.6, 52), S("townhall", 0, 0, 78), S("tavern", 1.15, 0.3, 58), S("merchant", -1.2, 0.2, 56),
    S("house", -0.5, 0.95, 52), S("workshop", 0.55, 1.0, 54), S("house", -1.35, 1.0, 50), S("house", 1.45, 1.05, 50), S("well", 0.05, 0.55, 22),
  ],
  castle: [S("keep", 0, 0, 100), S("tower", -1.1, -1.1, 46), S("tower", 1.1, -1.1, 46), S("tower", -1.1, 1.1, 46), S("tower", 1.1, 1.1, 46), S("gatehouse", 0.1, 1.45, 60)],
  fortress: [S("keep", 0, -0.2, 70), S("tower", -0.9, 0.4, 42), S("tower", 0.9, 0.4, 42), S("gatehouse", 0, 0.95, 56)],
};
/** Where the party stands when it is in a settlement, from the place's middle (in cells): before the houses, left of the name,
 *  so neither hides the other. */
export const AT_GATE: [number, number] = [0.15, 1.65];
/** The kinds of place drawn this way. */
export const drawnKinds = Object.keys(LAYOUT);
export const layoutOf = (kind: string): Slot[] => LAYOUT[kind] || [];

/** The pictures of a pack that draw a kind of building, as indices into its sprites: its own, else a stand-in's. */
export function spritesOf(pack: { sprites: any[] }, kind: string, ready: (s: any) => boolean = () => true): number[] {
  for (const k of [kind, ...((STAND_IN as Record<string, string[]>)[kind] || [])]) {
    const found = pack.sprites.map((s, i) => (s.kind === k && ready(s) ? i : -1)).filter((i) => i >= 0);
    if (found.length) return found;
  }
  return [];
}

export interface SettlementPlace { id: string; x: number; y: number; kind: string; race?: unknown }

const arts = new Map<string, Promise<Art>>();
const artOf = (people: string): Promise<Art> => {
  let a = arts.get(people);
  if (!a) arts.set(people, (a = loadArt(people)));
  return a;
};

/** The buildings of every settlement given, ready to be put on the upright canvas, and the ids of the places they stand for
 *  (a place whose people has no picture of its own kinds keeps its icon). `at` maps a place on the grid to a board pixel. */
export async function settlementExtras(places: SettlementPlace[], at: (x: number, y: number) => number[]): Promise<{ extras: Extra[]; drawn: Set<string> }> {
  const extras: Extra[] = [];
  const drawn = new Set<string>();
  for (const p of places) {
    const slots = layoutOf(p.kind);
    if (!slots.length) continue;
    const art = await artOf(peopleOf(p.race));
    const cx = p.x + 0.5, cy = p.y + 0.5;
    // the beaten earth first, under everything: a soft diamond a little wider than the buildings
    const r = p.kind === "town" || p.kind === "castle" ? 2.1 : 1.5;
    extras.push({ depth: -1e9, draw: (ctx, res) => {
      const [x, y] = at(cx, cy);
      ctx.save();
      ctx.translate(x * res, y * res);
      ctx.scale(1, HH / HW);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * HW * res);
      g.addColorStop(0, "rgba(128,100,64,0.62)");
      g.addColorStop(0.7, "rgba(128,100,64,0.4)");
      g.addColorStop(1, "rgba(128,100,64,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r * HW * res, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } });
    slots.forEach((slot, n) => {
      const h = (hashId(`${p.id}:${n}`) % 1000) / 1000;
      const options = spritesOf(art.pack, slot.kind, (s) => !!art.images[s.from]);
      if (!options.length) return;
      const i = options[Math.floor(h * options.length)], s = art.pack.sprites[i];
      const mirrored = (hashId(`${p.id}:m${n}`) & 1) === 1;
      drawn.add(p.id);
      extras.push({ depth: cx + slot.dx + cy + slot.dy, box: [cx + slot.dx, cy + slot.dy, slot.width], draw: (ctx, res) => {
        const [x, y] = at(cx + slot.dx, cy + slot.dy);
        ctx.save();
        ctx.scale(res, res);
        packSprite(ctx, art, i, x, y, slot.width / (s.a + s.b), mirrored);
        ctx.restore();
      } });
    });
  }
  return { extras, drawn };
}

/** For a test: which kinds of the layout a people can draw at all. */
export const missingKinds = (people: string): string[] => {
  const pack = packOf(people);
  return [...new Set(Object.values(LAYOUT).flat().map((s) => s.kind))].filter((k) => !spritesOf(pack, k).length);
};
