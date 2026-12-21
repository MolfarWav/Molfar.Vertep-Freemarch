// The picture beside an encounter: the foes drawn in ink on a sheet of parchment, like a sketch of the scene on a scroll
// (idea, no new art needed). The figures are the battle board's own figurines (battle-figures atlas,
// the same pools the battle draws), turned to face the party, taken down to one brown ink with CSS and multiplied onto the
// paper. The pool is picked by the pause's kind and family; a figure is placed by the pause's turn `t` so the same
// encounter always looks the same.
// The rects are fitted to the image that really loaded (src/ui/art/figure-atlas.ts), so a json and an image that do not
// match never show one figure's legs under another's head.
import { useEffect, useState, type CSSProperties } from "react";
import * as L from "@/shared/land.js";
import { POOLS, atlasReady, figuresUrl, fitFigure, realSize, usable } from "@/ui/art/figure-atlas";

/** Which pools make the scene: [pool, height in px, x in %] back to front. */
function cast(kind: string, family: string): [string, number, number][] {
  if (kind === "beasts") {
    const c = L.creaturesOf(family || "wolves");
    const many = `beast-${c.many.id}`;
    const big = POOLS[`beast-${c.big.id}-big`] ? `beast-${c.big.id}-big` : `beast-${c.big.id}`;
    return [[many, 72, 25], [many, 76, 75], [big, 112, 50]];
  }
  if (kind === "traveller") return [["us-folk", 120, 50]];
  // robbers, a band, raiders: a leader in front of two of their own
  return [["them-spear", 76, 25], ["them-skirm", 78, 75], ["them-boss", 112, 50]];
}

export function FoeScene({ kind, family, t, tone }: { kind: string; family?: string; t: number; tone?: string }) {
  const [real, setReal] = useState(realSize);
  useEffect(() => {
    if (!real) void atlasReady().then((r) => r && setReal(r));
  }, [real]);
  const parts = cast(kind, family || "wolves").map(([pool, h, x]) => ({ pool, h, x, rects: usable(POOLS[pool], real) })).filter((p) => p.rects.length);
  return (
    <div className={`en-scene${tone ? ` ${tone}` : ""}`} aria-hidden="true">
      <svg className="en-hills" viewBox="0 0 200 120" preserveAspectRatio="none">
        <path d="M0 78 Q30 56 56 70 T112 62 T200 74" /><path d="M0 92 Q40 78 80 88 T200 84" /><path d="M20 70 l6 -12 l6 12 M150 66 l7 -14 l7 14 M168 70 l5 -10 l5 10" />
      </svg>
      {parts.map(({ h, x, rects }, i) => {
        const fit = fitFigure(rects[(t + i * 3) % rects.length], real)!;
        const [rx, ry, rw, rh] = fit.rect;
        const [AW, AH] = fit.total;
        // sized by the container: the design is 196 wide and 300 tall; the width (container units) and the height (percent of the scene, which a size container can only give as a percent) both cap it, the smaller wins, so a wide
        // strip (a phone) spreads the figures out instead of blowing them up
        const style = {
          left: `${x}%`,
          height: `min(${(h / 1.96).toFixed(2)}cqw, ${(h / 3).toFixed(2)}%)`,
          aspectRatio: `${rw} / ${rh}`,
          bottom: `${i === 2 ? 6 : 30 + (i % 2) * 4}%`,
          backgroundImage: `url(${figuresUrl})`,
          backgroundSize: `${(AW / rw) * 100}% ${(AH / rh) * 100}%`,
          backgroundPosition: `${(rx / (AW - rw)) * 100}% ${(ry / (AH - rh)) * 100}%`,
          zIndex: i === 2 ? 3 : 2,
        } as CSSProperties;
        return <span key={i} className="en-fig" style={style} />;
      })}
      <span className="en-ground" />
    </div>
  );
}
