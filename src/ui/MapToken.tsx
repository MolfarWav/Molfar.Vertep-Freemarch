// Who is on the flat map, as a round token with a painted picture (no emoji on the map). The pictures are
// the game's own: the icon atlases, the town's wagon, and for beasts the figurine of the creature itself, so a wolf pack is
// told from spiders. On the isometric board the same people stand as miniatures (MapMinis.tsx, MapLife.tsx).
import { forwardRef, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as L from "@/shared/land.js";
import sheet from "@/ui/art/sheet-icons.json";
import sheetUrl from "@/ui/art/sheet-icons.webp";
import battle from "@/ui/art/battle-icons.json";
import battleUrl from "@/ui/art/battle-icons.webp";
import town from "@/ui/art/town-atlas.json";
import propsUrl from "@/ui/art/town-props.webp";
import places from "@/ui/art/place-icons.json";
import placesUrl from "@/ui/art/place-icons.webp";
import { atlasReady } from "@/ui/art/figure-atlas";
import { figureArt } from "@/ui/battle/art";
import { image } from "@/ui/town/party";

/** A piece of a picture: its address and its x, y, width and height there. */
export interface Glyph { src: string; rect: number[] }
type Grid = { cell: number; cols: number; icons: Record<string, number> };
const cellOf = (src: string, atlas: Grid, id: string): Glyph => {
  const i = atlas.icons[id];
  return { src, rect: [(i % atlas.cols) * atlas.cell, Math.floor(i / atlas.cols) * atlas.cell, atlas.cell, atlas.cell] };
};
const icon = (id: string) => cellOf(sheetUrl, sheet as Grid, id);
const fight = (id: string) => cellOf(battleUrl, battle as Grid, id);
const prop = (id: string): Glyph => ({ src: propsUrl, rect: [...(town.props as Record<string, number[]>)[id], town.propSize, town.propSize] });
const place = (id: string): Glyph => ({ src: placesUrl, rect: [...(places.icons as Record<string, number[][]>)[id][0].map((n) => n * places.size), places.size, places.size] });

/** What stands for each kind of people on the road, the band, and a border's crossing. */
export const GLYPHS: Record<string, Glyph> = {
  caravan: prop("wagon"), villagers: icon("forager"), pilgrim: icon("pathfinder"), patrol: icon("shields"), company: icon("blades"), warband: icon("morale"),
  robbers: icon("stealth"), beasts: icon("scouting"), band: fight("enemy"),
  road: { ...prop("signpost"), rect: [...prop("signpost").rect.slice(0, 2), 180, 192] }, // its cell holds the edge of the next prop
  ford: place("ford"), pass: fight("hill"),
};

/** The picture of a pack: the figurine of its big creature, or the paw print until the figures are loaded or when it has none. */
export function useFoeGlyph(foe: { kind?: string; family?: string } | null | undefined): Glyph {
  const [, bump] = useState(0);
  const beast = foe && foe.kind !== "robbers" ? foe.family || "wolves" : null;
  useEffect(() => { if (beast) void atlasReady().then(() => bump((x) => x + 1)); }, [beast]);
  if (!beast) return GLYPHS.robbers;
  const art = figureArt({ side: "them", cmd: true, who: null, hero: false, type: "line", beast: L.creaturesOf(beast)?.big.id ?? null, v: 0 }, {});
  return art?.rect ? { src: art.src, rect: art.rect } : GLYPHS.beasts;
}

/** One picture, fitted into a square of `size` pixels. */
export function GlyphPic({ glyph, size }: { glyph: Glyph; size: number }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const [n, bump] = useState(0);
  const px = size * 3; // sharp on a phone's screen
  const key = `${glyph.src}:${glyph.rect.join()}`;
  useEffect(() => {
    const ctx = cv.current?.getContext("2d");
    const img = image(glyph.src, () => bump((x) => x + 1));
    if (!ctx || !img) return;
    const [x, y, w, h] = glyph.rect, k = px / Math.max(w, h);
    ctx.clearRect(0, 0, px, px);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, x, y, w, h, (px - w * k) / 2, (px - h * k) / 2, w * k, h * k);
  }, [key, px, n]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={cv} width={px} height={px} style={{ width: size, height: size }} aria-hidden="true" />;
}

interface Props { glyph: Glyph; colour: string; label: string; className?: string; style?: CSSProperties; children?: ReactNode }
/** The token: the picture on a parchment disc (the figurines are dark) with a ring in the colour of its kind, its middle on the element's own point. */
export const MapToken = forwardRef<HTMLDivElement, Props>(function MapToken({ glyph, colour, label, className = "", style, children }, ref) {
  return (
    <div ref={ref} className={`km-token ${className}`} role="img" aria-label={label} title={label} style={style}>
      <span className="km-disc" style={{ borderColor: colour }}><GlyphPic glyph={glyph} size={30} /></span>
      {children}
    </div>
  );
});
/** A token of foes: a raid out of a lair, a prowling pack, or the sign of a contract's quarry. */
export const FoeToken = forwardRef<HTMLDivElement, Omit<Props, "glyph" | "colour"> & { foe: any; colour: string }>(function FoeToken({ foe, ...rest }, ref) {
  return <MapToken ref={ref} glyph={useFoeGlyph(foe)} {...rest} />;
});
