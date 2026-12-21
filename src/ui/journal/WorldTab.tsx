// The Journal's World page: the map of the world, coloured by kingdom, the premise, and each
// kingdom with its ruler, capital, size and ties to the others. A world of one province, made before this was added, says so.
import { useEffect, useMemo, useRef } from "react";
import * as L from "@/shared/land.js";
import { provinceName, useGame } from "@/game/store";
import { translate as t } from "@/lib/i18n";
import { Pages } from "@/ui/journal/Pages";
import { drawWorldMap, kingdomColour, rasterOf } from "@/ui/worldMap";

/** The word for a tie between two kingdoms, from its number (-100..100). */
export const relationWord = (v: number): "hostile" | "cold" | "neutral" | "friendly" | "allied" => (v <= -40 ? "hostile" : v < 0 ? "cold" : v < 20 ? "neutral" : v < 45 ? "friendly" : "allied");

/** The word for a province's danger, from its number (1..10). */
export const dangerWord = (n: number): "calm" | "uneasy" | "risky" | "dangerous" | "deadly" => (n <= 2 ? "calm" : n <= 4 ? "uneasy" : n <= 6 ? "risky" : n <= 8 ? "dangerous" : "deadly");

export function WorldView({ world, here, hereName, seatName, exits, hereDanger }: { world: any; here: string; hereName?: string; seatName?: string; exits?: any[]; hereDanger?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const raster = useMemo(() => rasterOf(world), [world]);
  useEffect(() => {
    if (raster && canvas.current) drawWorldMap(canvas.current, world, raster, here);
  }, [world, raster, here]);
  const prov = (pid: string) => world.provinces.find((p: any) => p.id === pid);
  // the lord seated where the party is goes by the drawn lord's name, as the game shows it
  const name = (fid: string) => (seatName && fid === prov(here)?.lord ? seatName : world.people.find((f: any) => f.id === fid)?.name || "—");
  // the province the party is in goes by the name the game shows (the world step may have renamed it since)
  const provName = (pid: string) => (pid === here && hereName ? hereName : prov(pid)?.name || "—");
  const rec = prov(here);
  // the danger here moves with what happens in the province: the drawn province holds it now
  const danger = Number.isFinite(hereDanger) ? (hereDanger as number) : rec?.danger;
  const king = rec ? world.kingdoms.find((k: any) => k.id === rec.kingdom) : null;
  return (
    <section className="km-chronicle km-worldpage" aria-label={t("book.world")}>
      <h3>{t("book.world")}</h3>
      {raster && <canvas ref={canvas} className="km-worldmap" aria-label={t("start.worldMapLabel")} />}
      <p className="km-sub">{t("world.size", { p: world.provinces.length, k: world.kingdoms.length })}</p>
      {rec && king && <p>{t(rec.capital ? "world.hereCapital" : "world.here", { name: provName(rec.id), kingdom: king.name })}</p>}
      {rec && Number.isFinite(danger) && <p className="km-sub">{t("world.danger", { n: danger, word: t(`world.dangerWord.${dangerWord(danger)}`) })}</p>}
      <p className="km-story">{world.premise || L.plainPremise(world)}</p>
      {exits && exits.length > 0 && (
        <>
          <h4>{t("world.borders")}</h4>
          <ul className="km-kingdoms">
            {exits.map((e: any) => {
              const p = prov(e.to);
              const k = p ? world.kingdoms.find((x: any) => x.id === p.kingdom) : null;
              return (
                <li key={e.to}>
                  <span>{t("world.borderTo", { name: provName(e.to), kingdom: k?.name || "—", kind: t(`world.cross.${e.kind}`) })}</span>
                  {p && Number.isFinite(p.danger) && <span className="km-sub">{t("world.danger", { n: p.danger, word: t(`world.dangerWord.${dangerWord(p.danger)}`) })}</span>}
                  {p?.drawn && <span className="km-sub">{t("world.visited")}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <ul className="km-kingdoms">
        {world.kingdoms.map((k: any) => {
          const held = world.provinces.filter((p: any) => p.kingdom === k.id).length;
          const ties = world.kingdoms.filter((o: any) => o.id !== k.id);
          return (
            <li key={k.id}>
              <strong>
                <span className="km-dot" style={{ background: kingdomColour(world, k.id) }} />
                {k.name}
              </strong>
              {k.line && <span className="km-story">{k.line}</span>}
              <span className="km-sub">
                {t("world.ruler", { name: name(k.ruler) })}
                {" · "}
                {t("world.seat", { name: provName(k.capital) })}
                {" · "}
                {t("world.held", { n: held })}
              </span>
              {ties.length > 0 && (
                <span className="km-sub">
                  {t("world.ties")}: {ties.map((o: any) => `${o.name} (${t(`world.rel.${relationWord(k.relations?.[o.id] || 0)}`)})`).join(", ")}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function WorldTab({ paged }: { paged: boolean }) {
  const g = useGame();
  const world = g.world;
  // the province the party is in (it may have crossed a border)
  const here = world ? g.st?.province?.id || world.start : "";
  const seat = world ? world.provinces.find((p: any) => p.id === here)?.seat : "";
  const seatName = seat ? g.words.people?.[seat]?.name || g.st?.people?.find((p: any) => p.id === seat)?.name : undefined;
  return (
    <Pages paged={paged}>
      {world ? <WorldView world={world} here={here} hereName={provinceName()} seatName={seatName} exits={g.st?.province?.exits} hereDanger={g.st?.province?.danger} /> : <p className="km-empty">{t("world.none")}</p>}
    </Pages>
  );
}
