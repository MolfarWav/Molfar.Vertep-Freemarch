// Which pictures a province's map is drawn from, by its climate (`CLIMATES` in plugins/land). Every
// country is cut by scripts/iso-atlas.py into the same pools and tags as the temperate atlas, so the code that picks a
// picture does not care which country it is. Only addresses are imported here: a page is about 51 MB once decoded, so it is
// loaded when a province of its country is shown, and the page of the country before it is let go.
import plainIso from "@/ui/art/map-iso.json";
import plainPage from "@/ui/art/map-iso-0.webp";
import plainEdge from "@/ui/art/map-iso-edge.webp";
import plainAtlas from "@/ui/art/map-atlas.json";
import plainGround from "@/ui/art/map-ground.webp";
import snowIso from "@/ui/art/map-iso-snow.json";
import snowPage from "@/ui/art/map-iso-snow-0.webp";
import snowEdge from "@/ui/art/map-iso-snow-edge.webp";
import snowTiles from "@/ui/art/ground-snow.json";
import snowGround from "@/ui/art/ground-snow.webp";
import desertIso from "@/ui/art/map-iso-desert.json";
import desertPage from "@/ui/art/map-iso-desert-0.webp";
import desertEdge from "@/ui/art/map-iso-desert-edge.webp";
import desertTiles from "@/ui/art/ground-desert.json";
import desertGround from "@/ui/art/ground-desert.webp";
import jungleIso from "@/ui/art/map-iso-jungle.json";
import junglePage from "@/ui/art/map-iso-jungle-0.webp";
import jungleEdge from "@/ui/art/map-iso-jungle-edge.webp";
import jungleTiles from "@/ui/art/ground-jungle.json";
import jungleGround from "@/ui/art/ground-jungle.webp";
import steppeIso from "@/ui/art/map-iso-steppe.json";
import steppePage from "@/ui/art/map-iso-steppe-0.webp";
import steppeEdge from "@/ui/art/map-iso-steppe-edge.webp";
import steppeTiles from "@/ui/art/ground-steppe.json";
import steppeGround from "@/ui/art/ground-steppe.webp";
import badlandsIso from "@/ui/art/map-iso-badlands.json";
import badlandsPage from "@/ui/art/map-iso-badlands-0.webp";
import badlandsEdge from "@/ui/art/map-iso-badlands-edge.webp";
import badlandsTiles from "@/ui/art/ground-badlands.json";
import badlandsGround from "@/ui/art/ground-badlands.webp";
import ashIso from "@/ui/art/map-iso-ash.json";
import ashPage from "@/ui/art/map-iso-ash-0.webp";
import ashEdge from "@/ui/art/map-iso-ash-edge.webp";
import ashTiles from "@/ui/art/ground-ash.json";
import ashGround from "@/ui/art/ground-ash.webp";

/** One picture of an isometric atlas: its place on the page, and where the ground under it is (fractions of its size). */
export interface Pic { tag: string; run: number; page: number; x: number; y: number; w: number; h: number; fx: number; fy: number }
/** A kind of wood: the single trees and the groves it is drawn with, and its share of the woods. */
export interface Wood { share: number; trees: string[]; groves: string[] }
/** One strip of the side of the board: what it is cut through, and its place on the page. */
export interface Strip { tag: string; run: number; x: number; y: number; w: number; h: number }
export interface Country {
  id: string;
  pools: Record<string, Pic[]>;
  page: { url: string; w: number; h: number };
  ground: { url: string; tiles: Record<string, number[][]>; size: number };
  /** The strips of the board's side (map-edge.ts). */
  edge: { url: string; strips: Strip[] };
  /** Woods come in patches of one kind, the way they grow. */
  woods: Wood[];
  /** The colour of a river's line. */
  river: string;
  /** A colour laid over the road's texture, for a country whose road is the colour of its ground (a sledge track on snow). */
  roadTint: string | null;
  /** The flat map takes its trees, hills and peaks from the isometric page: no flat sprites of this country were painted. */
  flatFromIso: boolean;
}

const poolsOf = (atlas: { sprites: unknown }) => atlas.sprites as Record<string, Pic[]>;
export const TEMPERATE: Country = {
  id: "temperate",
  pools: poolsOf(plainIso),
  page: { url: plainPage, w: plainIso.pages[0].w, h: plainIso.pages[0].h },
  ground: { url: plainGround, tiles: plainAtlas.ground as Record<string, number[][]>, size: plainAtlas.groundSize },
  edge: { url: plainEdge, strips: plainIso.edge.strips },
  woods: [
    { share: 0.4, trees: ["oak", "linden", "birch", "oak", "linden"], groves: ["broadleaf", "oak", "mossy", "mixed"] },
    { share: 0.35, trees: ["pine", "pine2", "spruce", "fir", "spruce"], groves: ["pine", "spruce", "darkspruce"] },
    { share: 0.15, trees: ["birch", "birch", "linden", "sapling"], groves: ["birch", "young"] },
    { share: 0.1, trees: ["autumn", "birch", "oak"], groves: ["autumn", "mixed"] },
  ],
  river: "#4388ad",
  roadTint: null,
  flatFromIso: false,
};
type Iso = { sprites: unknown; pages: { w: number; h: number }[]; edge: { strips: Strip[] } };
type Tiles = { ground: unknown; groundSize: number };
const painted = (id: string, iso: Iso, page: string, edge: string, tiles: Tiles, ground: string, river: string, roadTint: string | null, woods: Wood[]): Country => ({
  id, woods, river, roadTint,
  pools: poolsOf(iso),
  page: { url: page, w: iso.pages[0].w, h: iso.pages[0].h },
  ground: { url: ground, tiles: tiles.ground as Record<string, number[][]>, size: tiles.groundSize },
  edge: { url: edge, strips: iso.edge.strips },
  flatFromIso: true,
});

// A tag is the temperate slot's name; what it holds in a country is said beside it (the art notes has the whole lists).
// mostly needle woods; bare and frosted broadleaf trees and a few larches between them
const SNOW = painted("snow", snowIso, snowPage, snowEdge, snowTiles, snowGround, "#5f93b0", "rgba(104, 78, 54, 0.55)", [
  { share: 0.65, trees: ["pine", "pine2", "spruce", "fir", "spruce", "sapling"], groves: ["pine", "spruce", "darkspruce", "young"] },
  { share: 0.15, trees: ["birch", "birch", "linden"], groves: ["birch", "mixed"] },
  { share: 0.12, trees: ["oak", "linden", "oak"], groves: ["broadleaf", "oak"] },
  { share: 0.08, trees: ["autumn", "spruce"], groves: ["autumn"] },
]);
const DESERT = painted("desert", desertIso, desertPage, desertEdge, desertTiles, desertGround, "#3f8f9a", "rgba(122, 82, 44, 0.45)", [
  { share: 0.35, trees: ["birch", "pine", "willow", "sapling"], groves: ["pine", "young", "mossy"] }, // palms
  { share: 0.25, trees: ["oak", "linden", "oak"], groves: ["broadleaf", "oak", "birch"] }, // acacia and olive
  { share: 0.25, trees: ["spruce", "spruce", "pine2"], groves: ["spruce", "autumn"] }, // cactus and dry scrub
  { share: 0.15, trees: ["fir", "birch"], groves: ["mixed", "darkspruce"] }, // an oasis, cypresses
]);
// the sheets gave no autumn, darkspruce, mossy, oak or orchard groves
const JUNGLE = painted("jungle", jungleIso, junglePage, jungleEdge, jungleTiles, jungleGround, "#3d8a86", null, [
  { share: 0.5, trees: ["oak", "linden", "oak", "apple"], groves: ["broadleaf", "mixed"] }, // kapok and banyan
  { share: 0.2, trees: ["spruce"], groves: ["spruce"] }, // bamboo
  { share: 0.2, trees: ["pine", "pine2", "fir", "sapling"], groves: ["young", "pine"] }, // palms and tree ferns
  { share: 0.1, trees: ["birch", "birch", "autumn"], groves: ["birch"] },
]);
const STEPPE = painted("steppe", steppeIso, steppePage, steppeEdge, steppeTiles, steppeGround, "#4b86a6", "rgba(92, 58, 32, 0.7)", [
  { share: 0.4, trees: ["oak", "linden", "birch", "oak"], groves: ["broadleaf", "oak", "mixed", "mossy"] },
  { share: 0.25, trees: ["pine", "fir"], groves: ["darkspruce"] }, // poplars
  { share: 0.2, trees: ["pine2", "spruce"], groves: ["pine", "spruce"] }, // wind-bent pines, juniper
  { share: 0.15, trees: ["birch", "autumn"], groves: ["birch", "autumn"] },
]);
const BADLANDS = painted("badlands", badlandsIso, badlandsPage, badlandsEdge, badlandsTiles, badlandsGround, "#6f8a72", "rgba(72, 42, 28, 0.6)", [
  { share: 0.35, trees: ["pine2", "oak", "linden"], groves: ["darkspruce", "broadleaf", "oak"] }, // juniper and scrub oak
  { share: 0.3, trees: ["pine", "pine2"], groves: ["pine"] },
  { share: 0.2, trees: ["spruce", "dead"], groves: ["spruce", "mossy"] }, // pillars of rock
  { share: 0.15, trees: ["birch", "autumn", "sapling"], groves: ["birch", "autumn"] },
]);
// its water is lava: the ground's water texture, the shore pieces and the islets are painted so
const ASH = painted("ash", ashIso, ashPage, ashEdge, ashTiles, ashGround, "#e2601c", "rgba(58, 38, 32, 0.7)", [
  { share: 0.35, trees: ["oak", "birch", "sapling"], groves: ["broadleaf", "darkspruce", "birch", "young"] }, // bare and bleached
  { share: 0.3, trees: ["fir", "pine2", "pine"], groves: ["pine", "oak"] }, // scorched needle trees
  { share: 0.15, trees: ["spruce"], groves: ["spruce"] }, // obsidian
  { share: 0.2, trees: ["autumn", "linden"], groves: ["autumn", "mossy"] },
]);

/** The country of every climate of the rules. Taiga is the snow country's needle woods: its terrain card is what differs; lava
 *  is the ash country with more mountains. */
const BY_CLIMATE: Record<string, Country> = { snow: SNOW, taiga: SNOW, temperate: TEMPERATE, steppe: STEPPE, desert: DESERT, jungle: JUNGLE, ash: ASH, lava: ASH };
// badlands are no climate of the rules: dry land of these archetypes looks so (about one province in eleven)
const BROKEN: Record<string, string> = { steppe: "border", desert: "mining" };
export const COUNTRIES: Country[] = [TEMPERATE, SNOW, DESERT, JUNGLE, STEPPE, BADLANDS, ASH];
/** The country a province's record in the world is drawn as. A world of one province has no record: temperate. */
export function countryOf(rec: { climate?: unknown; archetype?: unknown } | null | undefined): Country {
  const c = rec?.climate;
  if (typeof c !== "string" || !Object.hasOwn(BY_CLIMATE, c)) return TEMPERATE;
  return Object.hasOwn(BROKEN, c) && BROKEN[c] === rec!.archetype ? BADLANDS : BY_CLIMATE[c];
}
/** The country of the province the party is in. */
export const countryHere = (g: { world: any; st: any }): Country => countryOf(g.world?.provinces?.find((p: any) => p.id === g.st?.province?.id));

/** A loader that keeps the last picture asked for and lets the one before it go. Resolves to null when it cannot be loaded. */
export function lastImage(): (url: string) => Promise<HTMLImageElement | null> {
  let url = "", image: Promise<HTMLImageElement | null> | null = null;
  return (next) => {
    if (!image || next !== url) {
      url = next;
      image = new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = next; });
    }
    return image;
  };
}
/** The isometric page of the country shown; the flat map of a country without flat sprites reads it too. */
export const loadPage = lastImage();
