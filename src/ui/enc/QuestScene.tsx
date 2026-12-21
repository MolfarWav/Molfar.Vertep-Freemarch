// The drawing beside a quest: a spot by the road, sketched in one brown ink on the same parchment as the foes of an
// encounter (FoeScene). The pieces are the town's painted props, so no new art is needed. The quest's turn `t` picks
// them: every quest gets its own corner of the road and keeps it from the invitation to the outcome.
import type { CSSProperties } from "react";
import atlas from "@/ui/art/town-atlas.json";
import propsUrl from "@/ui/art/town-props.webp";

type Prop = keyof typeof atlas.props;
const MAIN: Prop[] = ["signpost", "well", "shrine", "cart", "wagon", "stall", "sacks", "barrel", "crate", "log", "stump", "hay", "trough"];
const BACK: Prop[] = ["pine", "oak"];
const FRONT: Prop[] = ["bush", "rock", "rocks"];
// three cells carry a sliver of the next cell along their right edge (measured on the sheet): cut there, in cell pixels
const CUT: Partial<Record<Prop, number>> = { signpost: 150, stump: 175, trough: 176 };
const XS = Object.values(atlas.props);
const SHEET_W = Math.max(...XS.map(([x]) => x)) + atlas.propSize;
const SHEET_H = Math.max(...XS.map(([, y]) => y)) + atlas.propSize;

/** A steady pick from a list: the same turn and slot always give the same piece. */
function pick<T>(list: T[], t: number, slot: number): T {
  let h = Math.imul((t | 0) ^ (slot * 0x9e3779b9), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return list[((h ^ (h >>> 16)) >>> 0) % list.length];
}

/** What stands on the sheet, back to front. */
export function questCast(t: number): { prop: Prop; x: number; bottom: number; size: number; flip: boolean }[] {
  const left = pick([true, false], t, 1);
  return [
    { prop: pick(BACK, t, 2), x: left ? 30 : 70, bottom: 34, size: 62, flip: false },
    { prop: pick(MAIN, t, 3), x: left ? 56 : 44, bottom: 10, size: 74, flip: pick([true, false], t, 4) },
    { prop: pick(FRONT, t, 5), x: left ? 22 : 78, bottom: 4, size: 36, flip: false },
  ];
}

export function QuestScene({ t, tone }: { t: number; tone?: string }) {
  return (
    <div className={`en-scene qv-scene${tone ? ` ${tone}` : ""}`} aria-hidden="true">
      <svg className="en-hills" viewBox="0 0 200 120" preserveAspectRatio="none">
        <path d="M0 78 Q30 56 56 70 T112 62 T200 74" /><path d="M0 92 Q40 78 80 88 T200 84" /><path d="M20 70 l6 -12 l6 12 M150 66 l7 -14 l7 14 M168 70 l5 -10 l5 10" />
      </svg>
      {questCast(t).map(({ prop, x, bottom, size, flip }, i) => {
        const [px, py] = atlas.props[prop];
        const style = {
          left: `${x}%`,
          bottom: `${bottom}%`,
          // the width of the sheet and its height both cap a piece, so a wide strip (a phone) does not blow it up
          width: `min(${size}cqw, ${size}cqh)`,
          backgroundImage: `url(${propsUrl})`,
          backgroundSize: `${(SHEET_W / atlas.propSize) * 100}% ${(SHEET_H / atlas.propSize) * 100}%`,
          backgroundPosition: `${(px / (SHEET_W - atlas.propSize)) * 100}% ${(py / (SHEET_H - atlas.propSize)) * 100}%`,
          clipPath: CUT[prop] ? `inset(0 ${100 - (CUT[prop]! / atlas.propSize) * 100}% 0 0)` : undefined,
          transform: `translateX(-50%)${flip ? " scaleX(-1)" : ""}`,
        } as CSSProperties;
        return <span key={i} className="qv-prop" style={style} />;
      })}
      <span className="en-ground" />
    </div>
  );
}
