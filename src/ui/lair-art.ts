// The pictures of the lairs on the province map: the atlas of scripts/lair-atlas.py, from the sheets L1 to L3
// (the art notes). A lair is shown by the family of foe that lives in it; of the several pictures of a family the
// lair's own id picks one, so a lair always looks the same. `lair` is the isometric picture, `lairIcon` the simpler one for the
// flat view.
import type { CSSProperties } from "react";
import atlasJson from "@/ui/art/lairs.json";
import pageUrl from "@/ui/art/lairs.webp";
import { hashId } from "@/lib/icons";

export interface LairPic { tag: string; run: number; x: number; y: number; w: number; h: number; fx: number; fy: number }
const POOLS = atlasJson.sprites as unknown as Record<string, LairPic[]>;
const PAGE = atlasJson.pages[0];

/** The picture of a lair's family, picked by the lair's id; the family's other pool, then any robbers' one, when it has none. */
export function lairPic(pool: "lair" | "lairIcon", family: string, id: string): LairPic | null {
  for (const p of [pool, pool === "lair" ? "lairIcon" : "lair"]) {
    for (const tag of [family, "robbers"]) {
      const list = (POOLS[p] || []).filter((x) => x.tag === tag);
      if (list.length) return list[hashId(id) % list.length];
    }
  }
  return null;
}

/** The style that shows a picture `width` board pixels wide, its ground point on the element's own left/top corner. */
export function lairStyle(pic: LairPic, width: number): CSSProperties {
  const k = width / pic.w;
  return {
    width,
    height: pic.h * k,
    marginLeft: -pic.fx * width,
    marginTop: -pic.fy * pic.h * k,
    backgroundImage: `url(${pageUrl})`,
    backgroundSize: `${PAGE.w * k}px ${PAGE.h * k}px`,
    backgroundPosition: `${-pic.x * k}px ${-pic.y * k}px`,
  };
}
