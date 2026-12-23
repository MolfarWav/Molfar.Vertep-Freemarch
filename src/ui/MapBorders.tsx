// The borders of the province on the map: a sign at each crossing toward a neighbouring province, and
// a button to cross when the party stands at one. The sign is not a button: a tap on its cell walks there like any cell.
import * as L from "@/shared/land.js";
import { crossBorder, useGame } from "@/game/store";
import { translate as t } from "@/lib/i18n";
import { GLYPHS, GlyphPic } from "@/ui/MapToken";

const nameOf = (world: any, pid: string): string => world?.provinces.find((p: any) => p.id === pid)?.name || pid;

/** The signs, drawn inside the board (`pt` turns a cell into board pixels). */
export function MapBorders({ pt }: { pt: (x: number, y: number) => [number, number] }) {
  const g = useGame();
  const exits: any[] = g.st?.province?.exits || [];
  if (!g.world || !exits.length) return null;
  return (
    <>
      {exits.map((e) => {
        const [x, y] = pt(e.x, e.y);
        const label = t("map.borderTo", { name: nameOf(g.world, e.to) });
        return (
          <div key={e.to} className="km-border" role="img" aria-label={label} title={label} style={{ left: x, top: y }}>
            <span><GlyphPic glyph={["ford", "pass"].includes(e.kind) ? GLYPHS[e.kind] : GLYPHS.road} size={30} /></span>
            <em>{nameOf(g.world, e.to)}</em>
          </div>
        );
      })}
    </>
  );
}

/** The button to cross, by the thumb, while the party stands at a crossing and goes nowhere. */
export function CrossChip() {
  const g = useGame();
  const st = g.st;
  if (!g.world || !st || st.pause || g.encounter || st.party.path.length) return null;
  const e = L.exitAt(st);
  if (!e) return null;
  return (
    <div className="km-gochip" data-map-ctl>
      <button className="btn cta" onClick={() => void crossBorder(e.to)}>{t("cross.go", { name: nameOf(g.world, e.to) })}</button>
    </div>
  );
}
