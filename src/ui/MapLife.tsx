// The life of the roads on the province map: caravans, villagers, pilgrims, patrols, other companies,
// a lord's men and prowlers, and the smoke over a village that was raided or burned. Who is where comes from the rules
// (`travellers`, `st.prowlers`); this only draws it. Figures are placed every frame, as the party's is.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { game as getGame, placeName, previewTo, setOutEscort, useGame } from "@/game/store";
import { robOnRoad, talkOnRoad } from "@/game/folk";
import { translate as t, refusal } from "@/lib/i18n";
import { FOE, LevelTag, MiniStack, useFoeMinis, type Mini } from "@/ui/MapMinis";
import { FoeToken, GLYPHS, MapToken } from "@/ui/MapToken";
import { escortTerms } from "@/ui/Escort";
import { figureArt } from "@/ui/battle/art";
import { atlasReady } from "@/ui/art/figure-atlas";
import { image } from "@/ui/town/party";
import { PEOPLES, packOf, peopleOf } from "@/ui/town/packs";
import propsUrl from "@/ui/art/town-props.webp";
import townAtlas from "@/ui/art/town-atlas.json";

interface Folk { chase?: boolean; id: string; kind: string; at: number[]; next: number[]; moving?: boolean; to?: string | null; home?: string | null; lord?: string; goal?: string; phase?: string; n?: number; foe?: any; count?: number; level?: number; name?: string; figs?: string[]; escorted?: boolean }

const COLOUR: Record<string, string> = { caravan: "#a9781f", villagers: "#5f7f34", pilgrim: "#7d6f5c", patrol: "#2f6f6a", company: "#6a4a8f", warband: "#35528f" };
// who walks in each kind, by the townsfolk trades of the town packs
const TRADES: Record<string, string[]> = { caravan: ["merchant", "porter"], villagers: ["farmer", "woman"], pilgrim: ["traveller"], patrol: ["guard", "guard"], warband: ["soldier", "soldier", "guard"] };
const SPOTS: [number, number][] = [[0, 0], [-15, -7], [15, -7], [-8, 8], [8, 8]];
const TALL = 0.4; // board units per atlas pixel of a townsman
const seedOf = (s: string) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

function useFolkMinis(folk: Folk, people: string): Mini[] {
  const [n, bump] = useState(0);
  useEffect(() => { void atlasReady().then(() => bump((x) => x + 1)); }, []);
  return useMemo(() => {
    const loaded = () => bump((x) => x + 1);
    const colour = COLOUR[folk.kind];
    const seed = seedOf(folk.id);
    if (folk.kind === "company") {
      // the stored company's own members; an old save's three
      return (folk.figs && folk.figs.length ? folk.figs.slice(0, SPOTS.length) : ["line", "arch", "mage"]).map((type, i) => {
        const art = figureArt({ side: "us", cmd: false, who: null, hero: false, type, beast: null, v: (folk.n || 0) + i + 1 }, {});
        const img = art && image(art.src, loaded);
        return { look: art && img ? { img, art } : null, colour, kind: i, dx: SPOTS[i][0], dy: SPOTS[i][1] };
      });
    }
    const all = packOf(people).sprites.filter((s: any) => s.kind.startsWith("folk-"));
    const minis: Mini[] = (TRADES[folk.kind] || TRADES.pilgrim).map((trade, i) => {
      const fit = all.filter((s: any) => s.kind === `folk-${trade}`);
      const pool = fit.length ? fit : all;
      const s: any = pool[(seed + i * 7) % pool.length];
      const img = s && image(PEOPLES[s.from].url, loaded);
      const art = s && { src: PEOPLES[s.from].url, rect: [s.x, s.y, s.w, s.h], x: -s.fx * TALL, y: -s.fy * TALL, w: s.w * TALL, h: s.h * TALL };
      return { look: img ? { img, art } : null, colour, kind: i, dx: SPOTS[i][0], dy: SPOTS[i][1] };
    });
    if (folk.kind === "caravan") {
      const img = image(propsUrl, loaded);
      const [x, y] = (townAtlas as any).props.wagon, s = (townAtlas as any).propSize;
      minis.push({ look: img ? { img, art: { src: propsUrl, rect: [x, y, s, s], x: -30, y: -48, w: 60, h: 60 } } : null, colour, kind: 0, dx: 24, dy: 2 });
    }
    return minis;
  }, [folk.id, folk.kind, folk.n, (folk.figs || []).join(), people, n]);
}

/** What a tap on somebody says. */
function who(st: any, f: Folk): string {
  if (f.foe) {
    const name = t(f.foe.kind === "robbers" ? "map.prowlRobbers" : "map.prowlBeasts");
    return (f.level || 1) > 1 ? `${name} · ${t("map.level", { n: f.level || 1 })}` : name;
  }
  const person = (id?: string) => (id ? L.personById(st, id)?.name || "" : "");
  // after the party: a patrol or a lord's men giving chase, a company hunting a bounty
  if (f.chase) {
    const co = f.kind === "company" && f.name ? (st.lang === "uk" ? `«${f.name}»` : f.name.replace(/^./, (c) => c.toUpperCase())) : "";
    return co ? t("map.who.hunters", { name: co }) : t(f.kind === "warband" ? "map.who.chaseMen" : "map.who.chasePatrol", { lord: person(f.lord) });
  }
  // a guard on the road shows its level as a prowler does
  const lvl = (s: string) => ((f.level || 1) > 1 ? `${s} · ${t("map.level", { n: f.level || 1 })}` : s);
  if (f.kind === "company") return lvl(t("map.who.company", { name: f.name ? (st.lang === "uk" ? `«${f.name}»` : f.name.replace(/^./, (c) => c.toUpperCase())) : t(`map.company${(f.n || 0) % 3}`) }));
  if (f.kind === "warband") {
    if (f.phase === "home") return lvl(t("map.who.warbandHome", { lord: person(f.lord) }));
    return lvl(f.goal === "hunt" ? t("map.who.warbandHunt", { lord: person(f.lord), band: st.band.name }) : t("map.who.warbandFeud", { lord: person(f.lord), to: placeName(f.to!) }));
  }
  if (f.kind === "patrol") return lvl(t("map.who.patrol", { home: placeName(f.home!) }));
  if (f.escorted) return t("map.who.caravanOurs"); // the one the party guards
  if (f.kind === "villagers") return t("map.who.villagers", { home: placeName(f.home!) });
  // a caravan or a traveller: the name of where it goes is said only once that place is known
  const to = f.to && L.placeById(st, f.to)?.found ? placeName(f.to) : "";
  return to ? t(`map.who.${f.kind}To`, { to }) : t(`map.who.${f.kind}`);
}

// One figure on the board. The world moves in 5-minute steps and the page asks for them a few times a second, so a figure
// set at the place the rules give would stand, then jump (it moved in jerks). The places the rules gave
// are kept with their time, and the figure is shown where it was `LAG` ms ago, on the straight line between two of them:
// the same gait at every speed, half a second behind the world.
interface Spot { el: HTMLDivElement; hist: [number, number, number][]; gx: number; gy: number; px: number; py: number }
type Put = (id: string, el: HTMLDivElement | null) => void;
const LAG = 500; // ms
const SNAP = 3; // cells: a jump further than this (a figure that came out of a place, a huge step) is not walked
const fresh = (el: HTMLDivElement): Spot => ({ el, hist: [], gx: NaN, gy: NaN, px: NaN, py: NaN });
/** Where the figure is shown at `at` ms: the cell, and whether it is still on its way. */
function shownAt(h: [number, number, number][], at: number): [number, number, boolean] {
  const last = h[h.length - 1];
  if (at >= last[0]) return [last[1], last[2], false];
  let i = h.length - 1;
  while (i > 0 && h[i - 1][0] > at) i--;
  if (i === 0) return [h[0][1], h[0][2], false];
  const a = h[i - 1], b = h[i], k = (at - a[0]) / Math.max(1, b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, true];
}

function Walker({ folk, iso, label, named, put }: { folk: Folk; iso: boolean; label: string; named: boolean; put: Put }) {
  const home = folk.home ? L.placeById(getGame().st, folk.home) : null;
  const minis = useFolkMinis(folk, peopleOf(home?.race));
  const inner = (
    <>
      <button className="km-moverhit" data-mover={folk.id} aria-label={label} />
      {GUARDS.includes(folk.kind) && <LevelTag n={folk.level || 1} />}
      {named && <span className="km-movername">{label}</span>}
    </>
  );
  const ref = useCallback((el: HTMLDivElement | null) => put(folk.id, el), [put, folk.id]);
  return iso
    ? <MiniStack ref={ref} minis={minis} label={label} className="km-mover">{inner}</MiniStack>
    : <MapToken ref={ref} glyph={GLYPHS[folk.kind] || GLYPHS.pilgrim} colour={COLOUR[folk.kind] || COLOUR.pilgrim} label={label} className="km-mover">{inner}</MapToken>;
}
// who fights for others on the road and so carries a level
const GUARDS = ["company", "patrol", "warband"];
function Prowler({ folk, iso, label, named, put }: { folk: Folk; iso: boolean; label: string; named: boolean; put: Put }) {
  const beast = folk.foe.kind === "robbers" ? null : folk.foe.family || "wolves";
  const minis = useFoeMinis(folk.count || 1, beast);
  const inner = (
    <>
      <button className="km-moverhit" data-mover={folk.id} aria-label={label} />
      <LevelTag n={folk.level || 1} />
      {named && <span className="km-movername">{label}</span>}
    </>
  );
  const ref = useCallback((el: HTMLDivElement | null) => put(folk.id, el), [put, folk.id]);
  return iso
    ? <MiniStack ref={ref} minis={minis} label={label} className="km-mover">{inner}</MiniStack>
    : <FoeToken ref={ref} foe={folk.foe} colour={FOE} label={label} className="km-mover">{inner}</FoeToken>;
}

const onMap = (): Folk[] => {
  const { st, grid } = getGame();
  if (!st || !grid) return [];
  // only who the party sees now: within its sight, and nothing high or thick between
  const folk: Folk[] = L.travellers(st, grid).filter((m: any) => L.travellerSeen(st, m, grid));
  // a prowler keeps its cell and the share of the step it has walked (`leg`), as the party and the band do
  const loose: Folk[] = (st.prowlers || []).filter((w: any) => L.prowlerVisible(st, w, grid)).map((w: any) => {
    const ahead = w.path[0] || w.at;
    const f = w.path[0] ? Math.min(1, w.leg / Math.max(1, L.stepCost(grid, w.at, ahead))) : 0;
    return { id: w.id, kind: "prowler", at: [w.at[0] + (ahead[0] - w.at[0]) * f, w.at[1] + (ahead[1] - w.at[1]) * f], next: ahead, foe: w.foe, count: w.count, level: L.roamLevel(st, w) };
  });
  // who is after the party: seen like anyone else on the road
  const chasing: Folk[] = (st.chasers || []).filter((c: any) => L.inSight(st, grid, c.at)).map((c: any) => {
    const co = c.kind === "bounty" ? L.companyById(st, c.co) : null;
    return { id: c.id, chase: true, kind: c.kind === "bounty" ? "company" : c.kind, at: c.at, next: c.path?.[0] || c.at, moving: !!c.path?.length, lord: c.lord || undefined, level: c.level, name: co?.name, figs: co?.figs };
  });
  return [...folk, ...loose, ...chasing];
};
const keyOf = (list: Folk[]) => list.map((f) => `${f.id}:${f.phase || ""}:${f.to || ""}:${f.level || ""}:${f.name || ""}:${f.escorted ? "ours" : ""}`).join();

export function MapLife({ iso, pt, picked }: { iso: boolean; pt: (x: number, y: number) => [number, number]; picked: string | null }) {
  const [list, setList] = useState<Folk[]>(onMap);
  const spots = useRef(new Map<string, Spot>());
  const ptRef = useRef(pt);
  ptRef.current = pt;
  // stable: a new function on each redraw (four a second) would make React drop and set the figure's ref every time, and
  // its shown place would start again from nothing
  const put = useCallback<Put>((id, el) => {
    if (!el) return void spots.current.delete(id);
    if (spots.current.get(id)?.el !== el) spots.current.set(id, fresh(el));
  }, []);
  useEffect(() => {
    let frame = 0, shown = "";
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const next = onMap(), key = keyOf(next);
      if (key !== shown) {
        shown = key;
        setList(next);
      }
      for (const f of next) {
        const s = spots.current.get(f.id);
        if (!s) continue;
        const [gx, gy] = f.at;
        if (gx !== s.gx || gy !== s.gy) {
          // the first placing, and a jump too far to walk, are not steps: the figure is shown there at once
          const far = s.hist.length === 0 || Math.hypot(gx - s.gx, gy - s.gy) > SNAP;
          if (far) s.hist = [[now - LAG, gx, gy]];
          else {
            s.hist.push([now, gx, gy]);
            while (s.hist.length > 2 && s.hist[1][0] < now - LAG - 1000) s.hist.shift();
          }
          s.gx = gx;
          s.gy = gy;
        }
        const [sx, sy] = shownAt(s.hist, now - LAG);
        const [x, y] = ptRef.current(sx, sy);
        if (x !== s.px || y !== s.py) {
          s.px = x;
          s.py = y;
          s.el.style.left = `${x}px`;
          s.el.style.top = `${y}px`;
          const ahead = ptRef.current(f.next[0], f.next[1])[0];
          if (Math.abs(ahead - x) > 1) s.el.style.setProperty("--face", ahead < x ? "-1" : "1");
        }
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  // a switch of the view makes new elements: they are placed by the next frame
  const st = getGame().st;
  if (!st) return null;
  return (
    <>
      {st.places.filter((p: any) => p.found && p.kind === "village" && (p.trouble > st.clock.t || p.burnt > st.clock.t)).map((p: any) => {
        const [x, y] = pt(p.x, p.y);
        return <div key={p.id} className="km-smoke" aria-hidden="true" style={{ left: x, top: y }}><i /><i /><i /></div>;
      })}
      {list.map((f) => {
        const Body = f.foe ? Prowler : Walker;
        return <Body key={`${f.id}-${iso}`} folk={f} iso={iso} label={who(st, f)} named={picked === f.id || f.kind === "warband"} put={put} />;
      })}
    </>
  );
}

/** What the party can do with the one a tap picked: talk to anyone on the road who stands next to it,
 *  catch up with them first, go at a prowler, or guard a caravan for pay. Shown by the thumb, like the walk's chip; gone once they are out of sight. */
export function MoverChip({ id, onClose }: { id: string; onClose: () => void }) {
  useGame();
  const [, tick] = useState(0);
  useEffect(() => {
    const h = setInterval(() => tick((x) => x + 1), 400);
    return () => clearInterval(h);
  }, []);
  const { st, grid } = getGame();
  if (!st || !grid) return null;
  const f = onMap().find((x) => x.id === id);
  if (!f) return null;
  const cell = (c: number[]) => [Math.round(c[0]), Math.round(c[1])];
  const go = (c: number[]) => {
    const [x, y] = cell(c);
    previewTo(x, y);
    onClose();
  };
  if (f.foe) {
    return (
      <div className="km-gochip km-moverchip" data-map-ctl>
        <span className="km-moverwho">{who(st, f)}</span>
        {!st.escort && <button className="btn danger" onClick={() => go(f.at)}>{t("road.attack")}</button>}
      </div>
    );
  }
  // who is after the party has nothing to say: the chip only names them
  if (f.chase) return <div className="km-gochip km-moverchip" data-map-ctl><span className="km-moverwho">{who(st, f)}</span></div>;
  const block = L.roadBlock(st, grid, f);
  // a caravan, a village's outing or a pilgrim next to the party may be robbed
  const robbable = !block && L.robBlock(st, grid, f) === null;
  // a caravan beside the party may want guards: the terms stand in the chip before the button is pressed, and
  // of the reasons against it only two are the caravan's own words
  const offer: any = f.kind === "caravan" && !block && !f.escorted ? L.escortOffer(st, grid, f.id) : null;
  const note = !offer ? "" : !offer.error ? escortTerms(offer) : ["no_need", "ill_name"].includes(offer.error) ? refusal("escort.err", offer.error) : "";
  return (
    <div className={`km-gochip km-moverchip${note ? " km-hire" : ""}`} data-map-ctl>
      <span className="km-moverwho">{who(st, f)}</span>
      {block === "far"
        ? !st.escort && <button className="btn" onClick={() => go(f.moving === false ? f.at : f.next)} title={t("road.far")}>{t("road.catch")}</button>
        : <button className={`btn${offer && !offer.error ? "" : " cta"}`} disabled={!!block} onClick={() => { talkOnRoad(f.id); onClose(); }}>{t("road.talk")}</button>}
      {offer && !offer.error && <button className="btn cta" onClick={() => { setOutEscort(f.id); onClose(); }}>{t("escort.guard")}</button>}
      {robbable && <button className="btn danger" title={t("road.rob.note")} onClick={() => { robOnRoad(f.id); onClose(); }}>{t("road.rob")}</button>}
      {note && <span className="km-chipnote">{note}</span>}
    </div>
  );
}
