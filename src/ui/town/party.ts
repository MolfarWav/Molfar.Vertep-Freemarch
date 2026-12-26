// The party on the town board: the same miniatures that stand on the battle board and the Hero screen.
import * as L from "@/shared/land.js";
import { companionOf, figureOf, heroSex, partyFigure } from "@/game/hero";
import { figureArt, type FigureArt, type Pictures } from "@/ui/battle/art";

export interface Look { img: HTMLImageElement; art: FigureArt }

// pictures by address, kept for the session; one that fails stays unloaded and the member keeps the plain standee
const images = new Map<string, HTMLImageElement>();
export function image(src: string, loaded: () => void): HTMLImageElement | null {
  let img = images.get(src);
  if (!img) {
    img = new Image();
    img.onload = loaded;
    img.src = src;
    images.set(src, img);
    return img.complete && img.naturalWidth ? img : null;
  }
  if (img.complete) return img.naturalWidth ? img : null; // done: it is here, or it failed and nobody is to be told
  // many miniatures share one sheet, and each of them is told when it arrives
  img.addEventListener("load", loaded, { once: true });
  return null;
}

/** The leader and up to two companions, in walking order. `loaded` is called when a picture arrives. */
export function partyLooks(st: any, pictures: Pictures, loaded: () => void, companions = 2): (Look | null)[] {
  const whos = ["hero", ...(L.companionsOf(st) as { who: string }[]).slice(0, companions).map((c) => c.who)];
  return whos.map((who) => {
    const type = figureOf(st, who)?.type || "line";
    const art = figureArt({ side: "us", cmd: true, who, hero: who === "hero", type, beast: null, ...partyFigure(st.seed, who, type, who === "hero" ? heroSex(st) : companionOf(st, who)?.sex) }, pictures);
    const img = art && image(art.src, loaded);
    return art && img ? { img, art } : null;
  });
}
