// The province map: terrain drawn by code from the hidden grid (the "painted map" of the first slice, decision 3
// of the design notes; `picture` in the state is reserved for a map-pack or image-model picture later), fog over
// the cells nobody has seen, the engine's painted place icons over it, the party and the band as markers.
// Pan, pinch and wheel follow MolfarWav/Molfar.Vertep-Roleplay 167575b7, src/components/chat/place-map-board.tsx
// (the gesture logic, simplified: no node drag, no levels).
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { lairPic, lairStyle } from "@/ui/lair-art";
import { enterTown, settlementKind } from "@/game/town";
import { clearPreview, game as getGame, goPreview, previewTo, select, stopParty, useGame, placeName } from "@/game/store";
import { PlaceIcon } from "@/lib/icons";
import { Icon } from "@/ui/icons";
import { translate as t } from "@/lib/i18n";
import { currentLang } from "@/lib/i18n";
import { drawTerrain, drawRivers, drawRoads, drawCrossings } from "@/ui/map-terrain";
import { paintExtras, paintStanding, paintTiles } from "@/ui/map-tiles";
import { AT_GATE, settlementExtras, drawnKinds } from "@/ui/map-settle";
import { PLACE_POOL, paintIso, placeExtras } from "@/ui/map-iso-art";
import { countryHere } from "@/ui/map-country";
import { HH, HW, TOP, boardSize, groundMatrix, proj, unproj } from "@/ui/map-iso";
import { DEEP, edgeTop, paintEdge, rimKey, rimOf } from "@/ui/map-edge";
import { coverStacks, fronts } from "@/ui/map-depth";
import { setMapView, setProvLayer, useLook, useMapView, useProvLayer } from "@/game/map-view";
import { useIsPhone } from "@/lib/use-phone";
import { ProvinceLines, provPinClass, ProvinceKey } from "@/ui/econ/ProvinceLayer";
import { FOE, LevelTag, MiniStack, RaidMini, useBandMinis, usePartyMinis } from "@/ui/MapMinis";
import { FoeToken, GLYPHS, MapToken } from "@/ui/MapToken";
import { EscortStrip } from "@/ui/Escort";
import { MapLife, MoverChip } from "@/ui/MapLife";
import { Ambient, MapSites } from "@/ui/MapSites";
import { CrossChip, MapBorders } from "@/ui/MapBorders";
import { TripCosts, useTrip } from "@/ui/TripCosts";

const CELL = 16; // board units per grid cell
const PX = 8; // canvas pixels per grid cell (the canvas is shown stretched and smooth: a soft, painted look)
const RIM = 5; // cells the fog reaches past the board: over the tops of the trees at the far rim and the slab at the near one
const TAP_SLOP = 8;
const MIN_K = 0.3;
const MAX_K = 3;
const SPRITE_RES = 1.5; // canvas pixels per world pixel for what stands up on the isometric board

interface View { x: number; y: number; k: number }
type Gesture = { type: "pan"; sx: number; sy: number; vx: number; vy: number; moved: boolean; tapId?: string; mover?: string; site?: string } | { type: "pinch"; d0: number; k0: number; px: number; py: number };
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// A steady number from 0 to 1 for a cell, so the clouds do not move when the fog is drawn again.
const speck = (x: number, y: number) => {
  const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const canvasOf = (w: number, h: number) => {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return cv;
};
// Unexplored land lies under cloud (UI plan 003). One round puff per unseen cell gives the edge its shape; a trip
// through a quarter-size copy softens it; the cloud is then kept only where the puffs are.
function drawFog(cv: HTMLCanvasElement, grid: any, seen: string[]): void {
  const w = (grid.w + RIM * 2) * PX;
  const h = (grid.h + RIM * 2) * PX;
  cv.width = w;
  cv.height = h;
  const puffs = canvasOf(w, h);
  const pc = puffs.getContext("2d")!;
  // past the rim it is as at the nearest cell
  for (let y = -RIM; y < grid.h + RIM; y++) {
    for (let x = -RIM; x < grid.w + RIM; x++) {
      if (seen[clamp(y, 0, grid.h - 1)][clamp(x, 0, grid.w - 1)] === "1") continue;
      pc.beginPath();
      pc.arc((x + RIM + 0.5) * PX, (y + RIM + 0.5) * PX, PX * (0.72 + speck(x, y) * 0.16), 0, Math.PI * 2);
      pc.fill();
    }
  }
  const soft = canvasOf(Math.max(1, w >> 2), Math.max(1, h >> 2));
  soft.getContext("2d")!.drawImage(puffs, 0, 0, soft.width, soft.height);
  const ctx = cv.getContext("2d")!;
  ctx.fillStyle = "#1e273c";
  ctx.fillRect(0, 0, w, h);
  // the banks stay clear of the board's rim, so the board ends in the same flat colour as the screen around it
  const banks = Math.round((grid.w * grid.h) / 14);
  for (let i = 0; i < banks; i++) {
    const r = PX * (2 + speck(i, 3) * 5);
    const x = RIM * PX + r + speck(i, 1) * (grid.w * PX - r * 2);
    const y = RIM * PX + r + speck(i, 2) * (grid.h * PX - r * 2);
    const bank = ctx.createRadialGradient(x, y, 0, x, y, r);
    bank.addColorStop(0, speck(i, 4) > 0.4 ? "rgba(92,108,138,0.34)" : "rgba(10,14,26,0.34)");
    bank.addColorStop(1, "rgba(30,39,60,0)");
    ctx.fillStyle = bank;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = "destination-in";
  ctx.globalAlpha = 0.98;
  ctx.drawImage(soft, 0, 0, w, h);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
export function MapBoard() {
  const g = useGame();
  const st = g.st;
  const grid = g.grid;
  const country = countryHere(g); // whose pictures the province is drawn from
  const stageRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const terrainRef = useRef<HTMLCanvasElement>(null);
  const riverRef = useRef<HTMLCanvasElement>(null);
  const roadsRef = useRef<HTMLCanvasElement>(null);
  const crossingsRef = useRef<HTMLCanvasElement>(null);
  const fogRef = useRef<HTMLCanvasElement>(null);
  const standRef = useRef<HTMLCanvasElement>(null);
  const townsRef = useRef<HTMLCanvasElement>(null);
  const edgeRef = useRef<HTMLCanvasElement>(null);
  const iso = useMapView() === "iso";
  const prov = useProvLayer();
  const isoRef = useRef(iso);
  isoRef.current = iso;
  const partyMinis = usePartyMinis(st);
  const bandMinis = useBandMinis(st?.band?.size ?? 3);
  const partyRef = useRef<HTMLDivElement>(null);
  const bandRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture | null>(null);
  const centered = useRef(false);
  const phone = useIsPhone();
  const [layers, setLayers] = useState(false); // a phone: the small menu of the map's layers
  const [picked, setPicked] = useState<string | null>(null); // whose name a tap on the map shows

  const seenN = st ? st.seen.join("") : "";
  useEffect(() => {
    if (terrainRef.current && grid) drawTerrain(terrainRef.current, grid);
    if (roadsRef.current && grid) drawRoads(roadsRef.current, grid);
    if (!grid) return;
    // the painted tiles replace the plain colours (and the plain roads) once the art has loaded
    let live = true;
    const places = (getGame().st?.places || []).filter((p: any) => !p.cleared).map((p: any) => ({ x: p.x, y: p.y, kind: p.kind }));
    // on the isometric board the ground is laid flat and the trees, hills and peaks stand up on a canvas of their own
    paintTiles(grid, places, !iso, country).then((art) => {
      const cv = terrainRef.current, roads = roadsRef.current;
      if (!live || !art || !cv) return;
      cv.width = art.width;
      cv.height = art.height;
      cv.getContext("2d")!.drawImage(art, 0, 0);
      if (roads) roads.getContext("2d")!.clearRect(0, 0, roads.width, roads.height);
    });
    return () => { live = false; };
  }, [grid, iso, country]);
  // what stands up on the isometric board: trees, hills and peaks under the fog, and the buildings of the settlements found
  // so far over it (a place that was found shows through the fog, as its icon does on the flat map)
  const drawnHere = (kind: string) => drawnKinds.includes(kind) || kind in PLACE_POOL;
  const foundSettlements = st ? st.places.filter((p: any) => p.found && !p.cleared && drawnHere(p.kind)).map((p: any) => p.id).join() : "";
  const [built, setBuilt] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const up = standRef.current;
    if (!iso || !grid || !up) return;
    const places = (getGame().st?.places || []).filter((p: any) => !p.cleared).map((p: any) => ({ x: p.x, y: p.y, kind: p.kind }));
    let live = true;
    fronts.set("land", []);
    const size = boardSize(grid);
    up.width = Math.round(size.width * SPRITE_RES);
    up.height = Math.round(size.height * SPRITE_RES);
    // the isometric pictures; the flat view's own sprites stand in if the atlas cannot load
    void paintIso(up, grid, places, (x, y) => proj(grid, x, y), SPRITE_RES, 1, country, () => live, (list) => fronts.set("land", list)).then((ok) => ok || paintStanding(up, grid, places, (x, y) => proj(grid, x, y), SPRITE_RES, HW * 2, 1));
    return () => { live = false; };
  }, [grid, iso, country]);
  useEffect(() => {
    const cv = townsRef.current;
    if (!iso || !grid || !cv) { setBuilt(new Set()); return; }
    let live = true;
    const found = (getGame().st?.places || []).filter((p: any) => !p.cleared && p.found && drawnHere(p.kind));
    const size = boardSize(grid), at = (x: number, y: number) => proj(grid, x, y);
    Promise.all([settlementExtras(found, at), placeExtras(found, at, country)]).then(([towns, others]) => {
      if (!live) return;
      cv.width = Math.round(size.width * SPRITE_RES);
      cv.height = Math.round(size.height * SPRITE_RES);
      paintExtras(cv, [...towns.extras, ...others.extras], SPRITE_RES);
      // a figure among the houses stands behind the ones before it; a building is at most as tall as it is wide and a half
      fronts.set("places", [...towns.extras, ...others.extras].flatMap((e) => {
        if (!e.box) return [];
        const [x, y] = at(e.box[0], e.box[1]), wide = e.box[2];
        return [{ depth: e.depth, x0: x - wide, y0: y - wide * 2, x1: x + wide, y1: y + wide, draw: (c: CanvasRenderingContext2D) => e.draw(c, 1) }];
      }));
      setBuilt(new Set([...towns.drawn, ...others.drawn]));
    });
    return () => { live = false; };
  }, [grid, iso, foundSettlements, country]);
  useEffect(() => {
    if (riverRef.current && grid && st) drawRivers(riverRef.current, grid, st.seen, country.river);
    if (crossingsRef.current && grid && st) drawCrossings(crossingsRef.current, grid, st.seen);
  }, [grid, seenN, country]); // eslint-disable-line react-hooks/exhaustive-deps
  const rim = iso && grid && st ? rimKey(rimOf(grid, st.seen)) : "";
  useEffect(() => {
    if (!iso || !edgeRef.current || !grid || !st) return;
    let live = true;
    void paintEdge(edgeRef.current, grid, st.seen, country, SPRITE_RES, () => live);
    return () => { live = false; };
  }, [grid, iso, rim, country]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (fogRef.current && grid && st) drawFog(fogRef.current, grid, st.seen);
  }, [grid, seenN]); // eslint-disable-line react-hooks/exhaustive-deps

  const centerOn = useCallback((cx: number, cy: number, k?: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const kk = k ?? viewRef.current.k;
    const [px, py] = isoRef.current ? proj(getGame().grid, cx, cy) : [cx * CELL, cy * CELL];
    setView({ k: kk, x: stage.clientWidth / 2 - px * kk, y: stage.clientHeight / 2 - py * kk });
  }, []);
  const firstK = (stage: HTMLElement) => (isoRef.current ? (stage.clientWidth < 600 ? 0.9 : 1.1) : stage.clientWidth < 600 ? 1.5 : 2);
  const switchView = () => {
    const next = iso ? "flat" : "iso";
    isoRef.current = next === "iso";
    setMapView(next);
    const stage = stageRef.current, cur = getGame().st;
    if (stage && cur) centerOn(cur.party.at[0] + 0.5, cur.party.at[1] + 0.5, firstK(stage));
  };
  // first view: the party in the middle, a size where places read
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !st) return;
    const tryCenter = () => {
      if (centered.current || !stage.clientWidth) return;
      centered.current = true;
      centerOn(st.party.at[0] + 0.5, st.party.at[1] + 0.5, firstK(stage));
    };
    tryCenter();
    const ro = new ResizeObserver(tryCenter);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [centerOn, st]);

  const look = useLook();
  const looked = useRef(look.n); // what was asked for before this board opened is not asked again
  useEffect(() => {
    const p = look.n !== looked.current && getGame().st ? L.placeById(getGame().st, look.place) : null;
    looked.current = look.n;
    if (p) centerOn(p.x + 0.5, p.y + 0.5);
  }, [look, centerOn]);

  const zoomAt = useCallback((factor: number, cx?: number, cy?: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const px = cx ?? stage.clientWidth / 2;
    const py = cy ?? stage.clientHeight / 2;
    setView((v) => {
      const k = clamp(v.k * factor, MIN_K, MAX_K);
      return { k, x: px - (px - v.x) * (k / v.k), y: py - (py - v.y) * (k / v.k) };
    });
  }, []);
  // the wheel listener must not be passive, or the page behind would scroll
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const on = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, [zoomAt]);

  // the markers of the party and the band move with the frame, not with the page's four redraws a second
  useEffect(() => {
    let id = 0;
    const tick = () => {
      id = requestAnimationFrame(tick);
      const cur = getGame().st;
      const grid2 = getGame().grid;
      if (!cur || !grid2) return;
      const atGate = (c: number[]) => cur.places.some((p: any) => p.x === c[0] && p.y === c[1] && p.found && !p.cleared && drawnKinds.includes(p.kind));
      const put = (el: HTMLDivElement | null, o: { at: number[]; path: number[][]; leg: number }, show: boolean, stepOf: (from: number[], to: number[]) => number) => {
        if (!el) return;
        el.style.display = show ? "" : "none";
        if (!show) return;
        let fx = o.at[0];
        let fy = o.at[1];
        let gate = el === partyRef.current && atGate(o.at) ? 1 : 0; // how much of the way from the middle of a town to its gate
        if (o.path.length) {
          const cost = stepOf(o.at, o.path[0]);
          const f = Math.min(1, o.leg / cost);
          fx += (o.path[0][0] - o.at[0]) * f;
          fy += (o.path[0][1] - o.at[1]) * f;
          gate = gate * (1 - f) + (el === partyRef.current && atGate(o.path[0]) ? f : 0);
        }
        const [px, py] = isoRef.current ? proj(grid2, fx + 0.5 + gate * AT_GATE[0], fy + 0.5 + gate * AT_GATE[1]) : [(fx + 0.5) * CELL, (fy + 0.5) * CELL];
        el.style.left = `${px}px`;
        el.style.top = `${py}px`;
      };
      put(partyRef.current, cur.party, true, (a, b) => L.partyStepCost(cur, grid2, a, b));
      put(bandRef.current, cur.band, L.bandVisible(cur, grid2), (a, b) => L.stepCost(grid2, a, b));
      if (isoRef.current) coverStacks(Math.pow(1 / viewRef.current.k, 0.6));
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, []);

  const cellAt = (clientX: number, clientY: number): [number, number] => {
    const r = stageRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const lx = (clientX - r.left - v.x) / v.k, ly = (clientY - r.top - v.y) / v.k;
    if (isoRef.current) {
      const [gx, gy] = unproj(getGame().grid, lx, ly);
      return [Math.floor(gx), Math.floor(gy)];
    }
    return [Math.floor(lx / CELL), Math.floor(ly / CELL)];
  };
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if ((e.target as HTMLElement).closest("[data-map-ctl]")) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stageRef.current!.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const r = stageRef.current!.getBoundingClientRect();
      const v = viewRef.current;
      const cx = (a.x + b.x) / 2 - r.left;
      const cy = (a.y + b.y) / 2 - r.top;
      gesture.current = { type: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, k0: v.k, px: (cx - v.x) / v.k, py: (cy - v.y) / v.k };
      return;
    }
    if (pointers.current.size > 2) return;
    const pin = (e.target as HTMLElement).closest<HTMLElement>("[data-place]");
    gesture.current = { type: "pan", sx: e.clientX, sy: e.clientY, vx: viewRef.current.x, vy: viewRef.current.y, moved: false, tapId: pin?.dataset.place, mover: (e.target as HTMLElement).closest<HTMLElement>("[data-mover]")?.dataset.mover, site: (e.target as HTMLElement).closest<HTMLElement>("[data-site]")?.dataset.site };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const gs = gesture.current;
    if (!gs) return;
    if (gs.type === "pinch") {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const r = stageRef.current!.getBoundingClientRect();
      const k = clamp(gs.k0 * (Math.hypot(a.x - b.x, a.y - b.y) / gs.d0), MIN_K, MAX_K);
      const cx = (a.x + b.x) / 2 - r.left;
      const cy = (a.y + b.y) / 2 - r.top;
      setView({ k, x: cx - gs.px * k, y: cy - gs.py * k });
      return;
    }
    if (!gs.moved && Math.hypot(e.clientX - gs.sx, e.clientY - gs.sy) < TAP_SLOP) return;
    gs.moved = true;
    setView((v) => ({ ...v, x: gs.vx + (e.clientX - gs.sx), y: gs.vy + (e.clientY - gs.sy) }));
  };
  // a place chosen by a tap or from the keyboard; a second choice of the settlement the party stands in goes inside
  const choosePlace = (id: string) => {
    const cur = getGame(), place = L.placeById(cur.st, id);
    if (cur.selected === id && place && settlementKind(place.kind) && cur.st.party.at[0] === place.x && cur.st.party.at[1] === place.y) return void enterTown(place);
    select(id);
  };
  const end = (e: React.PointerEvent) => {
    if (!pointers.current.delete(e.pointerId)) return;
    const gs = gesture.current;
    if (pointers.current.size > 0) {
      if (gs?.type === "pinch") gesture.current = null;
      return;
    }
    gesture.current = null;
    if (!gs || gs.type === "pinch" || gs.moved || e.type === "pointercancel") return;
    setPicked(gs.mover || gs.site || null);
    if (gs.mover) return;
    // a tap on a site names it and offers the way there
    const site = gs.site && L.siteById(getGame().st, gs.site);
    if (site) return void previewTo(site.x, site.y);
    if (gs.tapId) return choosePlace(gs.tapId);
    const [cx, cy] = cellAt(e.clientX, e.clientY);
    if (cx < 0 || cy < 0 || cx >= grid.w || cy >= grid.h) return clearPreview();
    previewTo(cx, cy);
  };

  const toChosen = useTrip(g.selected);
  const found = st ? st.places.filter((p: any) => p.found && !p.cleared) : []; // a cleared dungeon leaves the map
  if (!st || !grid) return null;
  const inv = 1 / view.k;
  const labelOn = view.k >= 0.6;
  // a grid place (a cell's middle is x + 0.5) as a point of the board: flat cells are CELL wide, isometric ones lie on the diamond
  const pt = (x: number, y: number): [number, number] => (iso ? proj(grid, x + 0.5, y + 0.5) : [(x + 0.5) * CELL, (y + 0.5) * CELL]);
  const pathPts = (from: number[], path: number[][]) => [from, ...path].map((c) => pt(c[0], c[1]).join(",")).join(" ");
  const party = st.party;
  const pv = g.preview;
  // the way to a tapped cell, or to the chosen place while its card shows the price of the walk: one dotted line for both
  const way = pv || (st.escort || (party.dest && party.dest.place === g.selected) ? null : toChosen);
  const lastSeen = L.bandLastSeen(g.st, grid);
  const bandLvl = L.roamLevel(st, st.band); // over the band's heads
  const area = (r: number): [number, number] => (iso ? [r * HW * Math.SQRT2, r * HH * Math.SQRT2] : [r * CELL, r * CELL]);
  const jobs: any[] = (st.guild?.board || []).filter((c: any) => c.taken && !c.done);
  const board = iso ? boardSize(grid) : { width: grid.w * CELL, height: grid.h * CELL };
  // the flat layers lie on the isometric board under one matrix; the fog goes over what stands up
  const flat = iso ? { width: grid.w * CELL, height: grid.h * CELL, transform: groundMatrix(grid, CELL) } : { width: grid.w * CELL, height: grid.h * CELL };
  const layer = { width: grid.w * CELL, height: grid.h * CELL };
  const dest = pv ? pt(pv.x, pv.y) : [0, 0];
  const seenAt = lastSeen ? pt(lastSeen[0], lastSeen[1]) : [0, 0];
  return (
    <div className={`km-stage${iso ? " km-iso" : ""}`} ref={stageRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end} role="application" aria-label={t("map.label")}>
      <div className="km-world" ref={worldRef} style={{ width: board.width, height: board.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, ["--inv" as string]: inv, ["--mk" as string]: Math.pow(inv, 0.6) }}>
        <div className="km-flat" style={flat}>
          <canvas ref={terrainRef} className="km-terrain" style={layer} />
          <canvas ref={riverRef} className="km-rivers" style={layer} />
          <canvas ref={roadsRef} className="km-rivers" style={layer} />
          <canvas ref={crossingsRef} className="km-rivers" style={layer} />
        </div>
        {iso && <canvas ref={edgeRef} className="km-stand" style={{ top: edgeTop(grid), width: board.width, height: (grid.w + grid.h) * HH + TOP + DEEP - edgeTop(grid) }} />}
        {iso && <canvas ref={standRef} className="km-stand" style={{ width: board.width, height: board.height }} />}
        <div className="km-flat" style={flat}>
          <canvas ref={fogRef} className="km-fog" style={{ left: -RIM * CELL, top: -RIM * CELL, width: (grid.w + RIM * 2) * CELL, height: (grid.h + RIM * 2) * CELL }} />
        </div>
        {iso && <canvas ref={townsRef} className="km-stand" style={{ width: board.width, height: board.height }} />}
        <svg className="km-paths" width={board.width} height={board.height} aria-hidden="true">
          {/* where a taken scout contract says to search, until its place is found; a circle of cells is an ellipse on the isometric board */}
          {jobs.filter((c: any) => c.kind === "hunt" && c.area).map((c: any) => {
            const [cx, cy] = pt(c.area.x, c.area.y);
            return <ellipse key={c.id} cx={cx} cy={cy} rx={area(c.area.r)[0]} ry={area(c.area.r)[1]} className="km-area km-hunt"><title>{t("map.hunt", { got: c.got || 0, need: c.need })}</title></ellipse>;
          })}
          {jobs.filter((c: any) => c.kind === "scout" && c.hint?.k === "area" && !L.placeById(st, c.target)?.found).map((c: any) => {
            const [cx, cy] = pt(c.hint.x, c.hint.y);
            return <ellipse key={c.id} cx={cx} cy={cy} rx={area(c.hint.r)[0]} ry={area(c.hint.r)[1]} className="km-area"><title>{t("map.area")}</title></ellipse>;
          })}
          {prov && <ProvinceLines st={st} pt={pt} />}
          {/* each line twice: a dark frame under the bright one */}
          {["km-casing", ""].map((frame) => (
            <g key={frame}>
              {party.path.length > 0 && <polyline points={pathPts(party.at, party.path)} className={`km-route ${frame}`} />}
              {way && <polyline points={pathPts(party.at, way.path)} className={`km-route km-ghost ${frame}`} />}
              {pv && <ellipse cx={dest[0]} cy={dest[1]} rx={5} ry={iso ? 2.5 : 5} className={`km-dest ${frame}`} />}
            </g>
          ))}
        </svg>
        {found.map((p: any) => {
          const sel = g.selected === p.id;
          const [px, py] = pt(p.x, p.y);
          return (
            <button key={p.id} className={`km-pin km-pin-${p.kind}${sel ? " sel" : ""}${iso && built.has(p.id) ? " km-drawn" : ""}${prov ? provPinClass(st, p.id) : ""}`} data-place={p.id} style={{ left: px, top: py }} onClick={(e) => { if (e.detail === 0) choosePlace(p.id); /* Enter or Space; a tap is the stage's own */ }} aria-label={`${placeName(p.id)}, ${L.kindName(p.kind, currentLang())}`}>
              {iso && built.has(p.id) ? <span className="km-clusterhit" /> : <PlaceIcon kind={p.kind} id={p.id} />}
              {(labelOn || sel) && <span className="km-pinname">{placeName(p.id)}</span>}
            </button>
          );
        })}
        {/* the lairs the party has seen: robbers' hideouts and the dens of packs */}
        {(st.lairs || []).filter((l: any) => l.found).map((l: any) => {
          const [lx, ly] = pt(l.x, l.y);
          // a named monster's lair goes by its name once the party has stood before it
          const boss = L.monsterName(L.lairBossKnown(st, l), currentLang());
          const name = boss ? t("map.lairOf", { name: boss }) : t(l.foe?.kind === "robbers" ? "map.lairRobbers" : "map.lairBeasts");
          const family = l.foe?.kind === "robbers" ? "robbers" : l.foe?.family || "wolves";
          const pic = lairPic(iso ? "lair" : "lairIcon", family, l.id);
          const title = `${name} · ${L.RULES.ranks[l.ri] || "F"}`;
          // a painted lair stands on the board and grows with the zoom, as the sprites of the ground do; the token is the fallback
          return pic
            ? <Fragment key={l.id}>
                <div className={`km-lairpic km-lair-${family}`} role="img" aria-label={name} title={title} style={{ left: lx, top: ly, ...lairStyle(pic, iso ? 64 : 30) }} />
                {boss && <span className="km-lairname" style={{ left: lx, top: ly }}>{boss}</span>}
              </Fragment>
            : <FoeToken key={l.id} foe={l.foe} colour={FOE} label={title} style={{ left: lx, top: ly }} />;
        })}
        {/* a raiding party out of a lair, while the party can see it */}
        {/* on the isometric board it stands as figures, like the party and the band (the emoji was an old sign) */}
        {(st.raids || []).filter((r: any) => L.raidVisible(st, r, grid)).map((r: any) => {
          const [rx, ry] = pt(r.at[0], r.at[1]);
          const lvl = L.roamLevel(st, r);
          const label = `${t("map.sortie")} · ${t("map.level", { n: lvl })}`;
          if (iso) return <RaidMini key={r.id} raid={r} label={label} style={{ left: rx, top: ry }} level={lvl} />;
          return <FoeToken key={r.id} foe={r.foe} colour={FOE} label={label} style={{ left: rx, top: ry }}><LevelTag n={lvl} /></FoeToken>;
        })}
        {/* a contract of an old save that names a cell but no lair of the map */}
        {jobs.filter((c: any) => c.kind === "remove" && c.at && !c.lairId).map((c: any) => {
          const [lx, ly] = pt(c.at[0], c.at[1]);
          return <FoeToken key={c.id} foe={c.foe} colour={FOE} label={t(c.foe?.kind === "robbers" ? "map.lairRobbers" : "map.lairBeasts")} style={{ left: lx, top: ly }} />;
        })}
        <Ambient places={st.places} pt={pt} width={board.width} height={board.height} />
        <MapSites sites={st.sites || []} country={country} iso={iso} pt={pt} picked={picked} />
        <MapBorders pt={pt} />
        <MapLife iso={iso} pt={pt} picked={picked} />
        {iso ? (
          <>
            <MiniStack ref={bandRef} minis={bandMinis} label={`${t("map.band")} · ${t("map.level", { n: bandLvl })}`} style={{ display: "none" }}><LevelTag n={bandLvl} /></MiniStack>
            {lastSeen && <MiniStack minis={bandMinis} label={t("map.bandSeen")} className="km-ghosted" style={{ left: seenAt[0], top: seenAt[1] }} />}
            <MiniStack ref={partyRef} minis={partyMinis} label={t("map.you")} party />
          </>
        ) : (
          <>
            <MapToken ref={bandRef} glyph={GLYPHS.band} colour={FOE} label={`${t("map.band")} · ${t("map.level", { n: bandLvl })}`} style={{ display: "none" }}><LevelTag n={bandLvl} /></MapToken>
            {lastSeen && <MapToken glyph={GLYPHS.band} colour={FOE} label={t("map.bandSeen")} style={{ left: (lastSeen[0] + 0.5) * CELL, top: (lastSeen[1] + 0.5) * CELL, opacity: 0.45 }} />}
            <div className="km-party" ref={partyRef} aria-label={t("map.you")}><span /></div>
          </>
        )}
      </div>
      {pv && (
        <div className="km-gochip km-tripchip" data-map-ctl>
          <TripCosts trip={pv} rest />
          <button className="btn cta" onClick={goPreview}>{t(pv.guess ? "travel.goEst" : "travel.go", { time: L.durationWords(pv.minutes, currentLang()) })}</button>
          <button className="ib danger" onClick={clearPreview} aria-label={t("common.cancel")}><Icon name="close" size={18} /></button>
        </div>
      )}
      {/* stopping the walk is here, by the thumb, not in the clock */}
      {!pv && party.path.length > 0 && !st.escort && (
        <div className="km-gochip" data-map-ctl>
          <button className="btn danger km-stop" onClick={stopParty}><Icon name="stop" size={18} />{t("top.stop")}</button>
        </div>
      )}
      {/* a guarded caravan leads the party: its strip stands where the stop was, and a chip of the road above it */}
      {st.escort && <EscortStrip />}
      {!pv && picked && (!party.path.length || !!st.escort) && <MoverChip key={picked} id={picked} onClose={() => setPicked(null)} />}
      {!pv && !st.escort && <CrossChip />}
      {prov && <ProvinceKey />}
      <div className="km-zoom" data-map-ctl>
        {!phone && <button className="ib" onClick={() => zoomAt(1.3)} aria-label={t("map.zoomIn")}>+</button>}
        {!phone && <button className="ib" onClick={() => zoomAt(1 / 1.3)} aria-label={t("map.zoomOut")}>−</button>}
        <button className="ib" onClick={() => centerOn(party.at[0] + 0.5, party.at[1] + 0.5)} aria-label={t("map.center")}><Icon name="aim" size={20} /></button>
        {!phone && <button className={`ib km-provbtn${prov ? " on" : ""}`} onClick={() => setProvLayer(!prov)} aria-pressed={prov} aria-label={t("prov.layer")} title={t("prov.layerHint")}><Icon name="map" size={20} /></button>}
        {!phone && <button className="ib km-viewbtn" onClick={switchView} aria-label={t(iso ? "map.viewFlat" : "map.viewIso")} title={t(iso ? "map.viewFlat" : "map.viewIso")}>{iso ? "2D" : "3D"}</button>}
        {/* a phone zooms with two fingers, so the edge of the map keeps two buttons */}
        {phone && <button className={`ib km-provbtn${prov || layers ? " on" : ""}`} onClick={() => setLayers(!layers)} aria-expanded={layers} aria-label={t("map.layers")}><Icon name="map" size={20} /></button>}
        {phone && layers && (
          <div className="km-layers" role="group" aria-label={t("map.layers")}>
            <button className="btn" aria-pressed={prov} onClick={() => { setProvLayer(!prov); setLayers(false); }}><Icon name="guild" size={18} line />{t("prov.layer")}</button>
            <button className="btn" onClick={() => { switchView(); setLayers(false); }}><Icon name="map" size={18} line />{t(iso ? "map.viewFlat" : "map.viewIso")}</button>
          </div>
        )}
      </div>
    </div>
  );
}
