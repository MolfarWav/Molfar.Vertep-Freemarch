// The figurine atlas (battle-figures.webp) and its table of rects (battle-figures.json), kept honest.
// The json is written in the pixels of the atlas it was cut with. If the page ever pairs it with a different image (an
// older atlas has fewer rows: 2400x2200, 2800 and 3600 tall in turn), every figure shows a neighbour's part, e.g. the
// legs and the base of one figure with the head of another below it. So the drawing code asks `fitFigure` with the real
// size of the loaded image: it scales the rect (when the whole image is a scaled copy) and drops a rect that falls
// outside the image instead of drawing garbage.
import figures from "@/ui/art/battle-figures.json";
import figuresUrl from "@/ui/art/battle-figures.webp";

export const POOLS = figures.figures as unknown as Record<string, number[][]>;
/** The size the json was cut with. */
export const ATLAS_SIZE = figures.size as [number, number];
export { figuresUrl };

/** A rect as it must be drawn: in the pixels of the real image, with that image's real size. */
export interface Fit { rect: number[]; total: [number, number] }

/** `real` is the loaded image's size, or null while it is not known yet (the json is trusted until then). A rect keeps its
 *  extra numbers (base centre and width) in the json's pixels: they only say where the base is, in the figure's own scale. */
export function fitFigure(rect: number[], real: [number, number] | null, json: [number, number] = ATLAS_SIZE): Fit | null {
  if (!real) return { rect, total: json };
  const s = real[0] / json[0]; // one factor for both axes: rows are appended below, so only a scaled copy changes it
  const [x, y, w, h] = rect.slice(0, 4).map((v) => v * s);
  if (x < -0.5 || y < -0.5 || x + w > real[0] + 0.5 || y + h > real[1] + 0.5) return null;
  return { rect: [x, y, w, h, ...rect.slice(4)], total: real };
}

/** The rects of a pool that the real image has. */
export const usable = (pool: number[][] | undefined, real: [number, number] | null): number[][] => (pool || []).filter((r) => fitFigure(r, real));

let real: [number, number] | null = null;
let loading: Promise<[number, number] | null> | undefined;
/** The loaded image's size, or null before the first load finished (or when it failed). */
export const realSize = () => real;
/** Loads the atlas once, remembers its real size and says so in the console when it is not the one the json was cut with. */
export function atlasReady(): Promise<[number, number] | null> {
  return loading ??= new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      real = [img.naturalWidth, img.naturalHeight];
      if (real[0] !== ATLAS_SIZE[0] || real[1] !== ATLAS_SIZE[1]) {
        console.warn(`battle-figures.webp is ${real[0]}x${real[1]} but battle-figures.json was cut for ${ATLAS_SIZE[0]}x${ATLAS_SIZE[1]}: the figures are fitted to the image (a stale copy?)`);
      }
      resolve(real);
    };
    img.onerror = () => resolve(null);
    img.src = figuresUrl;
  });
}
