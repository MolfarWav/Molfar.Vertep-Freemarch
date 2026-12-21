// Where a dragged bottom sheet comes to rest. Pure: the page measures the heights, this picks the stop.
// A slow release goes to the nearest stop; a flick goes to the next stop in its direction. Below `closeBelow` (or a
// flick down past the lowest stop) the sheet closes, when closing is allowed at all.
export type SheetStop = "peek" | "half" | "full";
export type SheetRest = SheetStop | "close";

/** A flick: faster than this, in px per ms. */
export const FLICK = 0.5;

export interface SnapInput {
  /** The stops this sheet has, each with its height in px. At least one. */
  stops: Partial<Record<SheetStop, number>>;
  /** The sheet's height at release, px. */
  height: number;
  /** Release speed in px per ms, positive when the sheet grows (finger up). */
  velocity: number;
  /** Heights under this close the sheet; null: the sheet never closes by drag. */
  closeBelow: number | null;
}

export function snapSheet({ stops, height, velocity, closeBelow }: SnapInput): SheetRest {
  const list = (Object.entries(stops) as [SheetStop, number][]).filter(([, h]) => Number.isFinite(h)).sort((a, b) => a[1] - b[1]);
  if (!list.length) return closeBelow === null ? "peek" : "close";
  const canClose = closeBelow !== null;
  if (Math.abs(velocity) >= FLICK) {
    if (velocity > 0) {
      const up = list.find(([, h]) => h > height + 1);
      return (up ?? list[list.length - 1])[0];
    }
    const down = [...list].reverse().find(([, h]) => h < height - 1);
    if (down) return down[0];
    return canClose ? "close" : list[0][0];
  }
  if (canClose && height < closeBelow) return "close";
  let best = list[0];
  for (const s of list) if (Math.abs(s[1] - height) < Math.abs(best[1] - height)) best = s;
  return best[0];
}
