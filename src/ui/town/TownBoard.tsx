// The town on screen: the diorama of the quarter the party is in, the small plan of the quarters with the
// party's dot, and the way out. Camera, drag, pinch, wheel and what a tap does are copied from the design mock, the mock the look was agreed on. Changed: the board leaves
// room for the HUD and for a phone's sheet, and the companions are the party's own.
import { useCallback, useEffect, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import * as T from "@/shared/town.js";
import { goThrough, goToQuarter, leaveTown, showCard, showInfo, showPlaces, town as getTown, useTown, walkTo, type Town } from "@/game/town";
import { game, placeName, useGame } from "@/game/store";
import { keptFigures } from "@/lib/kept";
import { currentLang, translate as t } from "@/lib/i18n";
import * as Iso from "./iso.js";
import { label } from "./paint.js";
import { bareArt, loadArt, type Art } from "./packs";
import { partyLooks } from "./party";
import { usePictures } from "@/game/pictures";
import { Icon } from "@/ui/icons";
import { buildingName, gateName, quarterName } from "./names";
import { quarterIcons, usePlaces } from "./Places";
import "./town.css";

// `own`: the player has dragged or zoomed it, so it stays where it was put
interface Cam { x: number; y: number; s: number; own?: boolean }
// townsfolk who walk with the hero are no longer on the street of their quarter
const walkingWithUs = (st: any, t_: Town): Set<number> =>
  new Set<number>((st.folk || []).filter((p: any) => !p.place && p.folk.home === t_.place.id && p.folk.key.startsWith(`${t_.quarter}:`)).map((p: any) => Number(p.folk.key.split(":")[1])));
const MIN_S = 0.2, MAX_S = 5, TAP_SLOP = 8;
// how much of the board the phone's half sheet covers (`.km-sheet.half` in styles.css)
const SHEET = 0.58;
// how far from the card's edge a tapped spot is brought, in screen pixels: beside the drawer, and above the phone's
// sheet, where the strip left over is short and the quarter plan fills its upper half
const CLEAR = 120, LIFT = 56;

const DWELLINGS = ["house", "cottage"];
export function TownBoard({ covered, phone }: { covered: boolean; phone: boolean }) {
  const town = useTown();
  const places = usePlaces(town);
  const g = useGame();
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLElement>(null);
  const [art, setArt] = useState<Art | null>(null);
  const [homesOpen, setHomesOpen] = useState(false); // the list of dwellings for a keyboard
  const cams = useRef(new Map<string, Cam>());
  const size = useRef({ w: 0, h: 0, dpr: 1, top: 0 });
  const dirty = useRef(true);
  const tapped = useRef<[number, number] | null>(null); // where on the board the tap that opened a card fell
  const slid = useRef<{ cam: Cam; from: [number, number]; to: [number, number] } | null>(null); // the board moved for a card
  const scene = useRef<any>(null);
  const coveredRef = useRef(covered);
  coveredRef.current = covered;
  const artRef = useRef(art);
  artRef.current = art;
  const pictures = usePictures();
  const picturesRef = useRef(pictures);
  picturesRef.current = pictures;

  const people = town?.people;
  useEffect(() => {
    if (!people) return;
    let live = true;
    setArt(bareArt(people)); // plain colours and drawn roofs, until the pictures are in
    void loadArt(people).then((a) => live && setArt(a));
    return () => {
      live = false;
    };
  }, [people]);

  const key = town ? `${town.place.id}|${town.quarter}` : "";
  const leader = (t_: Town) => t_.walk.trail[t_.walk.trail.length - 1];
  // what of the board is free of the HUD above and, on a phone, of the sheet below
  const view = () => {
    const { w, h, top } = size.current;
    const dock = stage.current ? parseFloat(getComputedStyle(stage.current).getPropertyValue("--dock")) || 0 : 0;
    return { w, top, bottom: coveredRef.current ? h * (1 - SHEET) - dock : h };
  };
  const camera = useCallback((reset = false): Cam | null => {
    const t_ = getTown();
    if (!t_ || !size.current.w) return null;
    const id = `${t_.place.id}|${t_.quarter}`;
    let cam = cams.current.get(id);
    if (cam && !reset) return cam;
    const b = Iso.bounds(t_.plan);
    const { w, h, top } = size.current;
    if (w < 700) {
      const [x, y] = Iso.toWorld(leader(t_)[0] + 0.5, leader(t_)[1] + 0.5);
      const v = view();
      const s = Math.max(w / 540, 0.6);
      cam = { s, x, y: y + (h / 2 - (v.top + v.bottom) / 2) / s };
    } else {
      const s = Math.min(w / b.w, (h - top) / b.h);
      cam = { s, x: b.x + b.w / 2, y: b.y + b.h / 2 - top / (2 * s) };
    }
    cams.current.set(id, cam);
    return cam;
  }, []);
  // keep the party inside the middle of what is seen while it walks
  const follow = () => {
    const t_ = getTown(), cam = camera();
    if (!t_ || !cam) return;
    const { w, h } = size.current, v = view();
    const [x, y] = Iso.toWorld(leader(t_)[0] + 0.5, leader(t_)[1] + 0.5);
    const mx = (w / cam.s) * 0.22, my = ((v.bottom - v.top) / cam.s) * 0.22;
    const shift = ((v.top + v.bottom) / 2 - h / 2) / cam.s;
    cam.x = Math.min(Math.max(cam.x, x - mx), x + mx);
    cam.y = Math.min(Math.max(cam.y, y - my - shift), y + my - shift);
  };

  useEffect(() => {
    const el = stage.current, cv = canvas.current;
    if (!el || !cv) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const hud = el.parentElement?.querySelector<HTMLElement>(".km-hud")?.getBoundingClientRect();
      size.current = { w: r.width, h: r.height, dpr, top: hud ? Math.max(0, hud.bottom - r.top) : 0 };
      el.style.setProperty("--town-top", `${size.current.top}px`); // the quarter plan hangs under the HUD
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
      // a view nobody has touched is fitted anew; the player's own stays (a card opening narrows the HUD and lands here)
      for (const [id, cam] of cams.current) if (!cam.own) cams.current.delete(id);
      dirty.current = true;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const hud = el.parentElement?.querySelector(".km-hud");
    if (hud) ro.observe(hud); // it wraps to a second line on a narrow desktop
    return () => ro.disconnect();
  }, [!!town]);

  // the sheet opened over the party: bring it back into what is seen. Not for a tapped card, whose own spot is
  // kept in sight below, and not on closing: the board stays where the player was looking.
  useEffect(() => {
    if (covered && !(town?.card && tapped.current)) follow();
    dirty.current = true;
  }, [covered]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    dirty.current = true;
  }, [art, key, town?.target, g.words, pictures]);

  // the card of what was tapped must not lie over it: slide the board just far enough that the spot is seen
  useEffect(() => {
    const was = slid.current;
    const untouched = !!was && was.cam.x === was.to[0] && was.cam.y === was.to[1];
    if (!town?.card) {
      // closed: back to where the player had it, unless it has been moved since
      slid.current = null;
      if (was && untouched) { [was.cam.x, was.cam.y] = was.from; dirty.current = true; }
      return;
    }
    const at = tapped.current;
    if (!at) return;
    const timer = setTimeout(() => {
      tapped.current = null;
      const cam = camera(), el = stage.current;
      const over = el?.parentElement?.querySelector<HTMLElement>(".km-drawer, .km-sheet");
      if (!cam || !el || !over) return;
      const o = over.getBoundingClientRect(), r = el.getBoundingClientRect();
      const { w, h, top } = size.current;
      // a card that is narrow stands beside the board (desktop), a wide one rises from below (phone)
      const beside = o.width < w * 0.7;
      const x = w / 2 + (at[0] - cam.x) * cam.s, y = h / 2 + (at[1] - cam.y) * cam.s;
      const dx = beside ? Math.max(0, x - Math.max(w * 0.15, o.left - r.left - CLEAR)) : 0;
      const dy = beside ? 0 : Math.max(0, y - Math.max(top + LIFT, o.top - r.top - LIFT));
      if (!dx && !dy) return;
      const from: [number, number] = was && untouched && was.cam === cam ? was.from : [cam.x, cam.y];
      cam.x += dx / cam.s;
      cam.y += dy / cam.s;
      cam.own = true;
      slid.current = { cam, from, to: [cam.x, cam.y] };
      dirty.current = true;
    }, 250); // after the phone's sheet has risen
    return () => clearTimeout(timer);
  }, [town?.card, camera]);

  // one frame loop: the board is redrawn while the party walks, about twenty times a second while anyone else is out,
  // and otherwise only when something changed
  useEffect(() => {
    let raf = 0, drawn = 0, hourSeen = -1;
    const redraw = () => void (dirty.current = true); // one function: a picture on its way keeps each listener once
    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      const t_ = getTown(), cv = canvas.current, a = artRef.current, st = game().st;
      if (!t_ || !cv || !a || !st || !size.current.w || a.pack.people !== t_.people) return;
      const hour = L.clockOf(st.clock.t).hour;
      let sc = scene.current;
      const type = t_.graph.quarters.find((q: any) => q.id === t_.quarter)?.type;
      if (!sc || sc.plan !== t_.plan || sc.art !== a) {
        sc = scene.current = Iso.prepare(t_.plan, a, T.crowdSize(type, hour), keptFigures(st, t_.place.id, t_.quarter));
        hourSeen = hour;
        dirty.current = true;
      } else if (hour !== hourSeen) {
        sc.folk = Iso.townsfolk(t_.plan, a, T.crowdSize(type, hour), keptFigures(st, t_.place.id, t_.quarter));
        hourSeen = hour;
        dirty.current = true;
      }
      const walking = T.walking(t_.walk);
      if (walking) {
        follow();
        dirty.current = true;
      }
      if (sc.folk.length && time - drawn > 45) dirty.current = true;
      if (!dirty.current) return;
      const cam = camera();
      if (!cam) return;
      drawn = time;
      dirty.current = false;
      const ctx = cv.getContext("2d")!;
      const { w, h, dpr } = size.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      Iso.drawTable(ctx, w, h);
      const k = cam.s * dpr;
      ctx.setTransform(k, 0, 0, k, cv.width / 2 - cam.x * k, cv.height / 2 - cam.y * k);
      const party = 1 + Math.min(2, (L.companionsOf(st) as any[]).length);
      const members = Array.from({ length: party }, (_, i) => T.behind(t_.walk, i * 1.15));
      const looks = partyLooks(st, picturesRef.current, redraw);
      // the signs keep a readable size on the screen when the board is zoomed out
      const signs = Math.max(1, 1 / cam.s);
      Iso.draw(ctx, sc, { members, looks, time, target: t_.target, away: walkingWithUs(st, t_), name: (b: any) => buildingName(b.kind), labelSize: 12.5 * signs });
      for (const gate of t_.plan.gates) {
        const [x, y] = Iso.signAt(t_.plan, gate);
        label(ctx, `→ ${gateName(t_, gate)}`, x, y, 13 * signs);
      }
      // the party's marker for the barks and for assistive technology, over the leader
      const [lx, ly] = leader(t_);
      const [wx, wy] = Iso.toWorld(lx + 0.5, ly + 0.5);
      if (marker.current) marker.current.style.transform = `translate(${w / 2 + (wx - cam.x) * cam.s}px, ${h / 2 + (wy - cam.y) * cam.s}px)`;
      // the red dot on the small town plan
      if (dot.current) {
        const b = Iso.bounds(t_.plan), [dx, dy] = Iso.toWorld(lx, ly);
        dot.current.style.left = `${10 + 80 * Math.max(0, Math.min(1, (dx - b.x) / b.w))}%`;
        dot.current.style.top = `${54 + 36 * Math.max(0, Math.min(1, (dy - b.y) / b.h))}%`;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [camera]);

  // ---------- drag, pinch, wheel, tap ----------
  const touches = useRef(new Map<number, [number, number]>());
  const moved = useRef(0);
  const point = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = stage.current!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const zoomAt = useCallback((px: number, py: number, factor: number) => {
    const cam = camera();
    if (!cam) return;
    const next = Math.max(MIN_S, Math.min(MAX_S, cam.s * factor));
    const dx = px - size.current.w / 2, dy = py - size.current.h / 2;
    cam.x += dx / cam.s - dx / next;
    cam.y += dy / cam.s - dy / next;
    cam.s = next;
    cam.own = true;
    dirty.current = true;
  }, [camera]);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = point(e);
      zoomAt(x, y, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoomAt, !!town]);

  const tap = (px: number, py: number) => {
    const t_ = getTown(), cam = camera(), sc = scene.current;
    if (!t_ || !cam || !sc) return;
    const wx = cam.x + (px - size.current.w / 2) / cam.s, wy = cam.y + (py - size.current.h / 2) / cam.s;
    // a sign stays a finger wide however far the board is zoomed out
    const sign = t_.plan.gates.find((gate: any) => {
      const [x, y] = Iso.signAt(t_.plan, gate);
      return Math.abs(wx - x) < Math.max(60, 22 / cam.s) && Math.abs(wy - y) < Math.max(18, 22 / cam.s);
    });
    const open = (card: any) => {
      tapped.current = [wx, wy];
      showCard(card);
    };
    tapped.current = null;
    if (sign) return open({ gate: sign.side });
    const man = Iso.hitFolk(sc, wx, wy, performance.now(), walkingWithUs(game().st, t_), 14 / cam.s);
    if (man) return open({ folk: man.i, kind: man.kind, fig: man.fig, sexes: man.sexes, old: man.old });
    const b = Iso.hit(sc, wx, wy);
    if (b) return open({ building: b.id });
    showCard(null);
    const [x, y] = Iso.toCell(wx, wy);
    if (x < 0 || y < 0 || x >= t_.plan.w || y >= t_.plan.h) return;
    const gate = t_.plan.gates.find((item: any) => item.cells.some(([gx, gy]: number[]) => Math.hypot(gx - x, gy - y) < 1.6));
    if (gate) open({ gate: gate.side });
    else walkTo(T.nearestWalk(t_.plan, [x, y]) as [number, number]);
  };
  const down = (e: React.PointerEvent) => {
    if ((e.pointerType === "mouse" && e.button !== 0) || (e.target as HTMLElement).closest("[data-map-ctl]")) return;
    try {
      stage.current!.setPointerCapture(e.pointerId);
    } catch {
      // a pointer that is already gone
    }
    touches.current.set(e.pointerId, point(e));
    if (touches.current.size === 1) moved.current = 0;
  };
  const move = (e: React.PointerEvent) => {
    const old = touches.current.get(e.pointerId);
    const cam = camera();
    if (!old || !cam) return;
    const now = point(e);
    if (touches.current.size === 1) {
      moved.current += Math.hypot(now[0] - old[0], now[1] - old[1]);
      if (moved.current > TAP_SLOP) cam.own = true;
      cam.x -= (now[0] - old[0]) / cam.s;
      cam.y -= (now[1] - old[1]) / cam.s;
    } else {
      const other = [...touches.current].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(old[0] - other[0], old[1] - other[1]) || 1;
      zoomAt((now[0] + other[0]) / 2, (now[1] + other[1]) / 2, Math.hypot(now[0] - other[0], now[1] - other[1]) / before);
      moved.current = 99;
    }
    touches.current.set(e.pointerId, now);
    dirty.current = true;
  };
  const lift = (e: React.PointerEvent) => {
    if (!touches.current.delete(e.pointerId)) return;
    if (e.type === "pointerup" && !touches.current.size && moved.current < TAP_SLOP) tap(...point(e));
  };

  if (!town) return null;
  const { graph } = town;
  // a kind that stands more than once is numbered: forty "House" buttons tell a screen reader nothing
  const homes = town.plan.buildings.filter((b: any) => DWELLINGS.includes(b.kind));
  const keyOf = (b: any) => {
    const twins = town.plan.buildings.filter((o: any) => o.kind === b.kind);
    return <li key={b.id}><button onClick={() => showCard({ building: b.id })}>{buildingName(b.kind)}{twins.length > 1 ? ` ${twins.indexOf(b) + 1}` : ""}</button></li>;
  };
  const reset = () => {
    camera(true);
    dirty.current = true;
  };
  return (
    <div className="town-stage" ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={lift} onPointerCancel={lift} role="application" aria-label={t("town.board", { name: placeName(town.place.id) })}>
      <canvas ref={canvas} />
      <div className="town-marker" ref={marker}><div className="km-party" aria-label={t("map.you")} /></div>
      {/* a phone has no room for the plan: the quarter's name opens the list of places, which has the other quarters too */}
      {graph.quarters.length > 1 && phone && (
        <button className="btn town-quarter" data-map-ctl aria-haspopup="dialog" onClick={() => showPlaces(true)}><Icon name="map" size={16} line /><span>{quarterName(town, town.quarter)}</span></button>
      )}
      {graph.quarters.length > 1 && !phone && (
        <nav className="town-quarters" data-map-ctl aria-label={t("town.quartersPlan")}>
          {graph.quarters.map((q: any) => (
            <button key={q.id} style={{ gridColumn: q.at[0] + 1, gridRow: q.at[1] + 1 }} aria-pressed={q.id === town.quarter} onClick={() => goToQuarter(q.id)}>
              {quarterName(town, q.id)}
              <span className="q" aria-hidden="true">{quarterIcons(places.find((x) => x.quarter === q.id)!).map((icon) => <Icon key={icon} name={icon} size={16} line />)}</span>
              {q.id === town.quarter && <i ref={dot} />}
            </button>
          ))}
        </nav>
      )}
      <div className="km-zoom" data-map-ctl>
        {!phone && <button className="ib" onClick={() => zoomAt(size.current.w / 2, size.current.h / 2, 1.3)} aria-label={t("map.zoomIn")}>+</button>}
        {!phone && <button className="ib" onClick={() => zoomAt(size.current.w / 2, size.current.h / 2, 1 / 1.3)} aria-label={t("map.zoomOut")}>−</button>}
        <button className="ib" onClick={reset} aria-label={t("map.center")}><Icon name="aim" size={20} /></button>
      </div>
      <div className="town-foot" data-map-ctl>
        <button className={`btn${town.places ? " on" : ""}`} aria-expanded={town.places} onClick={() => showPlaces(!town.places)}><Icon name="map" size={26} /><span>{t("places.title")}</span></button>
        <button className="btn town-name" onClick={() => showInfo(true)} aria-label={t("town.about", { name: placeName(town.place.id) })}><Icon name="gate" size={26} /><span>{placeName(town.place.id)}</span></button>
        <button className="btn" onClick={leaveTown}><Icon name="leave" size={26} /><span>{t(phone ? "town.leaveShort" : "town.leave")}</span></button>
      </div>
      {/* the gates once more, for a keyboard: the signs on the canvas cannot be focused */}
      <ul className="town-keys" data-map-ctl>
        {town.plan.gates.map((gate: any) => (
          <li key={gate.side}><button onClick={() => goThrough(gate.side)}>{`→ ${gateName(town, gate)}`}</button></li>
        ))}
        {/* the buildings with a trade first; the dwellings, twenty of them and more, wait behind one button */}
        {town.plan.buildings.filter((b: any) => !DWELLINGS.includes(b.kind)).map(keyOf)}
        {homes.length > 0 && <li><button aria-expanded={homesOpen} onClick={() => setHomesOpen(!homesOpen)}>{t("town.homes", { n: homes.length })}</button></li>}
        {homesOpen && homes.map(keyOf)}
      </ul>
    </div>
  );
}
