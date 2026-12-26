// The dungeon on screen: a board of squares drawn by code (the painted tiles replace the fills
// later), the party's light, a small map of what is known, a short log and the buttons for what stands next to the party.
// The view is `view(plan, run)` of the dungeon plugin: it never shows a trap or a secret door nobody found.
import { useEffect, useRef, useState } from "react";
import * as L from "@/shared/land.js";
import { closeDungeon, descend, disarm, halt, leave, nearby, setZoom, ZOOM, zoomNow, openBox, search, stepBy, stepOnto, toggleMore, unlock, useDungeon, drinkSpring, viewOf, walkTo, dungeon as getDungeon, type Dungeon, wayOut } from "@/game/dungeon";
import { useGame } from "@/game/store";
import { dialogOpen } from "@/lib/use-dialog";
import { translate as t } from "@/lib/i18n";
import { Icon } from "@/ui/icons";
import { boxTile, doorTile, floorTile, litterTile, paintReady, springTile, stairsTile, trapTile, wallTile } from "./paint";
import { drawIso, isoFrameOf, unproj as isoUnproj } from "./iso";
import { isoReady } from "./iso-art";
import { setMapView, useMapView } from "@/game/map-view";
import { usePartyMinis, type Mini } from "@/ui/MapMinis";
import "./dungeon.css";

const MIN_CELL = 22, MAX_CELL = 44;
const COLOUR = {
  floor: ["#4a443d", "#7a7166"], corridor: ["#433e38", "#6a6259"], wall: ["#26221f", "#3a3530"], line: "rgba(0,0,0,0.22)",
  wood: "#8a5a2b", locked: "#8d3030", gold: "#c99a3b", spent: "#6b6257", spring: "#4fc3d8", trap: "#d9534a", party: "#33d0e0", sand: "#e5c277",
};
interface Frame { cs: number; ox: number; oy: number; w: number; h: number }
const frameOf = (d: Dungeon, w: number, h: number, pan: [number, number] = [0, 0]): Frame => {
  const base = Math.max(MIN_CELL, Math.min(MAX_CELL, Math.floor(Math.min(w, h * 1.1) / 13)));
  const cs = Math.round(base * zoomNow());
  const [x, y] = d.run.at as [number, number];
  return { cs, ox: Math.round(w / 2 - (x + 0.5) * cs + pan[0]), oy: Math.round(h / 2 - (y + 0.5) * cs + pan[1]), w, h };
};

let repaint: () => void = () => {};
/** The painted board: ground, walls with a shade along them, then what stands on it; remembered squares are dimmed once at the end. */
function paintAll(c: CanvasRenderingContext2D, d: Dungeon, v: any, f: Frame, r: { x0: number; x1: number; y0: number; y1: number }): void {
  const { cs } = f;
  const theme: string = d.plan.theme;
  const at = (x: number, y: number): [number, number] => [f.ox + x * cs, f.oy + y * cs];
  const wall = (x: number, y: number) => y < 0 || x < 0 || y >= v.h || x >= v.w || v.rows[y][x] === "#" || v.rows[y][x] === " ";
  const used = new Set<number>();
  const mark = (o: { x: number; y: number }) => used.add(o.y * v.w + o.x);
  [...v.doors, ...v.boxes, ...v.traps, ...v.features].forEach(mark);
  if (v.stairs) mark(v.stairs);
  mark({ x: d.plan.entry[0], y: d.plan.entry[1] });
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
    const ch = v.rows[y][x];
    if (ch === " ") continue;
    const [px, py] = at(x, y);
    if (ch === "#") {
      wallTile(c, theme, x, y, px, py, cs);
      continue;
    }
    floorTile(c, theme, x, y, px, py, cs);
    if (ch === "." && !used.has(y * v.w + x)) litterTile(c, theme, x, y, px, py, cs);
    // the wall's shade falls on the floor beside it: strongest under the northern and western walls (light from the upper left)
    const shade = (x0: number, y0: number, x1: number, y1: number, a: number) => {
      const g = c.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(10,6,4,${a})`);
      g.addColorStop(1, "rgba(10,6,4,0)");
      c.fillStyle = g;
      c.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0) || cs, Math.abs(y1 - y0) || cs);
    };
    if (wall(x, y - 1)) shade(px, py, px, py + cs * 0.34, 0.55);
    if (wall(x - 1, y)) shade(px, py, px + cs * 0.3, py, 0.45);
    if (wall(x + 1, y)) shade(px + cs, py, px + cs * 0.78, py, 0.3);
    if (wall(x, y + 1)) shade(px, py + cs, px, py + cs * 0.82, 0.3);
  }
  const [ex, ey] = at(d.plan.entry[0], d.plan.entry[1]);
  if (v.rows[d.plan.entry[1]][d.plan.entry[0]] !== " ") {
    c.strokeStyle = COLOUR.sand;
    c.lineWidth = 2;
    c.strokeRect(ex + 3, ey + 3, cs - 6, cs - 6);
    c.lineWidth = 1;
  }
  for (const s of v.features) {
    springTile(c, ...at(s.x, s.y), cs);
    if (s.used) dimCell(c, at(s.x, s.y), cs, 0.4);
  }
  if (v.stairs) {
    stairsTile(c, ...at(v.stairs.x, v.stairs.y), cs);
    if (!v.stairs.open) dimCell(c, at(v.stairs.x, v.stairs.y), cs, 0.35);
  }
  for (const tr of v.traps) trapTile(c, tr.kind, tr.state === "found", ...at(tr.x, tr.y), cs);
  for (const door of v.doors) {
    const across = wall(door.x - 1, door.y) && wall(door.x + 1, door.y); // walls left and right: the passage runs up and down
    doorTile(c, door, !across, ...at(door.x, door.y), cs);
  }
  for (const b of v.boxes) {
    boxTile(c, b.kind, b.state === "open", ...at(b.x, b.y), cs);
    const [px, py] = at(b.x, b.y);
    if (b.locked) { c.fillStyle = COLOUR.gold; c.beginPath(); c.arc(px + cs * 0.78, py + cs * 0.24, cs * 0.07, 0, 7); c.fill(); }
    if (b.trap) { c.fillStyle = COLOUR.trap; c.beginPath(); c.arc(px + cs * 0.22, py + cs * 0.24, cs * 0.08, 0, 7); c.fill(); }
  }
  // what the party remembers but does not see now is dimmer
  for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
    if (v.rows[y][x] !== " " && v.lit[y][x] !== "1") dimCell(c, at(x, y), cs, v.rows[y][x] === "#" ? 0.3 : 0.5); // walls stay readable
  }
}
function dimCell(c: CanvasRenderingContext2D, p: [number, number], cs: number, a: number): void {
  c.fillStyle = `rgba(8,6,5,${a})`;
  c.fillRect(p[0], p[1], cs, cs);
}

function draw(cv: HTMLCanvasElement, d: Dungeon, v: any, f: Frame): void {
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(f.w * dpr);
  cv.height = Math.round(f.h * dpr);
  const c = cv.getContext("2d")!;
  c.scale(dpr, dpr);
  c.fillStyle = "#0c0a09";
  c.fillRect(0, 0, f.w, f.h);
  const { cs } = f;
  const x0 = Math.max(0, Math.floor(-f.ox / cs)), x1 = Math.min(v.w - 1, Math.ceil((f.w - f.ox) / cs));
  const y0 = Math.max(0, Math.floor(-f.oy / cs)), y1 = Math.min(v.h - 1, Math.ceil((f.h - f.oy) / cs));
  const at = (x: number, y: number) => [f.ox + x * cs, f.oy + y * cs];
  const lit = (x: number, y: number) => v.lit[y][x] === "1";
  const art = paintReady(() => repaint());
  if (art) paintAll(c, d, v, f, { x0, x1, y0, y1 });
  else {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const ch = v.rows[y][x];
      if (ch === " ") continue;
      const [px, py] = at(x, y);
      const i = lit(x, y) ? 1 : 0;
      c.fillStyle = ch === "#" ? COLOUR.wall[i] : ch === "," ? COLOUR.corridor[i] : COLOUR.floor[i];
      c.fillRect(px, py, cs, cs);
      if (ch !== "#") {
        c.strokeStyle = COLOUR.line;
        c.strokeRect(px + 0.5, py + 0.5, cs - 1, cs - 1);
      }
    }
    const dim = (x: number, y: number) => (lit(x, y) ? 1 : 0.55);
    // the way out
    const [ex, ey] = at(d.plan.entry[0], d.plan.entry[1]);
    if (v.rows[d.plan.entry[1]][d.plan.entry[0]] !== " ") {
      c.strokeStyle = COLOUR.sand;
      c.lineWidth = 2;
      c.strokeRect(ex + 3, ey + 3, cs - 6, cs - 6);
      c.lineWidth = 1;
    }
    for (const door of v.doors) {
      const [px, py] = at(door.x, door.y);
      c.globalAlpha = dim(door.x, door.y);
      c.fillStyle = door.state === "locked" ? COLOUR.locked : COLOUR.wood;
      if (door.state === "open") c.fillRect(px + cs * 0.4, py + cs * 0.1, cs * 0.2, cs * 0.8);
      else c.fillRect(px + cs * 0.1, py + cs * 0.1, cs * 0.8, cs * 0.8);
      if (door.kind === "boss") {
        c.strokeStyle = COLOUR.gold;
        c.lineWidth = 2;
        c.strokeRect(px + 2, py + 2, cs - 4, cs - 4);
        c.lineWidth = 1;
      }
      if (door.state === "locked") {
        c.fillStyle = COLOUR.gold;
        c.beginPath();
        c.arc(px + cs / 2, py + cs / 2, cs * 0.12, 0, 7);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    for (const tr of v.traps) {
      const [px, py] = at(tr.x, tr.y);
      c.globalAlpha = dim(tr.x, tr.y);
      c.fillStyle = tr.state === "found" ? COLOUR.trap : COLOUR.spent;
      c.beginPath();
      c.moveTo(px + cs / 2, py + cs * 0.18);
      c.lineTo(px + cs * 0.84, py + cs * 0.8);
      c.lineTo(px + cs * 0.16, py + cs * 0.8);
      c.closePath();
      c.fill();
      c.globalAlpha = 1;
    }
    for (const b of v.boxes) {
      const [px, py] = at(b.x, b.y);
      c.globalAlpha = dim(b.x, b.y);
      c.fillStyle = b.state === "open" ? COLOUR.spent : COLOUR.gold;
      c.fillRect(px + cs * 0.2, py + cs * 0.3, cs * 0.6, cs * 0.45);
      c.fillStyle = "rgba(0,0,0,0.35)";
      c.fillRect(px + cs * 0.2, py + cs * 0.3, cs * 0.6, cs * 0.12);
      if (b.locked) {
        c.fillStyle = "#2a1d12";
        c.fillRect(px + cs * 0.45, py + cs * 0.45, cs * 0.1, cs * 0.14);
      }
      if (b.trap) {
        c.fillStyle = COLOUR.trap;
        c.beginPath();
        c.arc(px + cs * 0.8, py + cs * 0.3, cs * 0.1, 0, 7);
        c.fill();
      }
      c.globalAlpha = 1;
    }
    for (const s of v.features) {
      const [px, py] = at(s.x, s.y);
      c.globalAlpha = dim(s.x, s.y);
      c.fillStyle = s.used ? COLOUR.spent : COLOUR.spring;
      c.beginPath();
      c.arc(px + cs / 2, py + cs / 2, cs * 0.3, 0, 7);
      c.fill();
      c.globalAlpha = 1;
    }
    if (v.stairs) {
      const [px, py] = at(v.stairs.x, v.stairs.y);
      c.globalAlpha = dim(v.stairs.x, v.stairs.y);
      c.fillStyle = v.stairs.open ? "#e8e2d0" : COLOUR.spent;
      c.fillRect(px + cs * 0.15, py + cs * 0.15, cs * 0.7, cs * 0.7);
      c.fillStyle = "#26221f";
      for (let k = 0; k < 3; k++) c.fillRect(px + cs * 0.2, py + cs * (0.25 + k * 0.2), cs * (0.6 - k * 0.15), cs * 0.1);
      c.globalAlpha = 1;
    }

  }
  // the path in hand
  c.fillStyle = COLOUR.party;
  for (const [x, y] of d.path) {
    const [px, py] = at(x, y);
    c.globalAlpha = 0.6;
    c.beginPath();
    c.arc(px + cs / 2, py + cs / 2, cs * 0.1, 0, 7);
    c.fill();
  }
  c.globalAlpha = 1;
  const [qx, qy] = at(d.run.at[0], d.run.at[1]);
  c.fillStyle = COLOUR.party;
  c.strokeStyle = "#fff";
  c.lineWidth = 2;
  c.beginPath();
  c.arc(qx + cs / 2, qy + cs / 2, cs * 0.3, 0, 7);
  c.fill();
  c.stroke();
  c.lineWidth = 1;
  if (v.dark) {
    const g = c.createRadialGradient(qx + cs / 2, qy + cs / 2, cs * 0.8, qx + cs / 2, qy + cs / 2, cs * 3.2);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.75)");
    c.fillStyle = g;
    c.fillRect(0, 0, f.w, f.h);
  }
}
/** The isometric board; the caller has checked that both atlases are loaded. */
function drawIsoBoard(cv: HTMLCanvasElement, d: Dungeon, v: any, f: Frame, pan: [number, number], minis: Mini[]): void {
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(f.w * dpr);
  cv.height = Math.round(f.h * dpr);
  const c = cv.getContext("2d")!;
  c.scale(dpr, dpr);
  c.fillStyle = "#0c0a09";
  c.fillRect(0, 0, f.w, f.h);
  drawIso(c, d, v, isoFrameOf(f.cs, d.run.at as [number, number], f.w, f.h, pan), minis);
}
function drawMini(cv: HTMLCanvasElement, d: Dungeon, v: any): void {
  const k = 3;
  cv.width = v.w * k;
  cv.height = v.h * k;
  const c = cv.getContext("2d")!;
  for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) {
    const ch = v.rows[y][x];
    if (ch === " ") continue;
    c.fillStyle = ch === "#" ? "#2a2622" : ch === "," ? "#6a6259" : "#9a9084";
    c.fillRect(x * k, y * k, k, k);
  }
  c.fillStyle = COLOUR.gold;
  for (const b of v.boxes) c.fillRect(b.x * k, b.y * k, k, k);
  c.fillStyle = COLOUR.party;
  c.fillRect(d.run.at[0] * k - 1, d.run.at[1] * k - 1, k + 2, k + 2);
}

export function DungeonBoard() {
  const d = useDungeon();
  const g = useGame();
  const stage = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLCanvasElement>(null);
  const mini = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 360, h: 520 });
  const [, setTick] = useState(0);
  useEffect(() => {
    repaint = () => setTick((n) => n + 1); // the painted atlas has loaded: draw again
    return () => { repaint = () => {}; };
  }, []);
  const [pan, setPan] = useState<[number, number]>([0, 0]);
  const iso = useMapView() === "iso";
  const minis = usePartyMinis(g.st);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ moved: false, pinch: 0, startZoom: 1 });
  const at = d ? `${d.plan.floor}:${d.run.at[0]},${d.run.at[1]}` : "";
  useEffect(() => setPan([0, 0]), [at]); // the camera follows the party again when it moves
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  const v = d ? viewOf(d) : null;
  useEffect(() => {
    if (!d || !v || !board.current) return;
    const fr = frameOf(d, size.w, size.h, pan);
    // the isometric board once both atlases are there; until then (or if one fails) the top-down one
    if (iso && isoReady(() => repaint()) && paintReady(() => repaint())) drawIsoBoard(board.current, d, v, fr, pan, minis);
    else draw(board.current, d, v, fr);
    if (mini.current) drawMini(mini.current, d, v);
  });
  // the arrow keys and WASD step; Escape closes (the party stays where it stands)
  useEffect(() => {
    if (!d) return;
    const key = (e: KeyboardEvent) => {
      if (g.talk || g.encounter || d.fight || g.tab !== "place" || e.defaultPrevented || dialogOpen()) return; // an open section has the keys
      const dir = ({ ArrowUp: [0, -1], w: [0, -1], ArrowDown: [0, 1], s: [0, 1], ArrowLeft: [-1, 0], a: [-1, 0], ArrowRight: [1, 0], d: [1, 0] } as Record<string, number[]>)[e.key];
      if (e.key === "Escape") halt() || closeDungeon();
      else if (e.key === "+" || e.key === "=") setZoom(zoomNow() * ZOOM.step);
      else if (e.key === "-") setZoom(zoomNow() / ZOOM.step);
      else if (dir && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        stepBy(dir[0], dir[1]);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [!!d, !!g.talk, !!g.encounter, !!d?.fight]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!d || !v) return null;
  const f = frameOf(d, size.w, size.h, pan);
  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    gesture.current = { moved: false, pinch: 0, startZoom: zoomNow() };
  };
  const move = (e: React.PointerEvent) => {
    const m = pointers.current.get(e.pointerId);
    if (!m) return;
    const dx = e.clientX - m.x, dy = e.clientY - m.y;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (!gesture.current.pinch) gesture.current.pinch = dist;
      else setZoom(gesture.current.startZoom * (dist / gesture.current.pinch));
      gesture.current.moved = true;
    } else if (pointers.current.size === 1 && (gesture.current.moved || Math.hypot(dx, dy) > 0)) {
      // a drag shifts the camera; a tap that hardly moves is still a tap
      const g = gesture.current as any;
      g.travel = (g.travel || 0) + Math.hypot(dx, dy);
      if (g.travel > 8) {
        g.moved = true;
        setPan((p) => [p[0] + dx, p[1] + dy]);
      }
    }
  };
  const up = (e: React.PointerEvent) => {
    const known = pointers.current.delete(e.pointerId);
    if (!known || gesture.current.moved) {
      if (!pointers.current.size) gesture.current = { moved: false, pinch: 0, startZoom: zoomNow() };
      return;
    }
    tap(e);
  };
  const tap = (e: React.PointerEvent) => {
    if (halt()) return; // a tap while walking only stops the walk
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    let x = Math.floor((e.clientX - r.left - f.ox) / f.cs), y = Math.floor((e.clientY - r.top - f.oy) / f.cs);
    if (iso && isoReady() && paintReady()) {
      const [gx, gy] = isoUnproj(isoFrameOf(f.cs, d.run.at as [number, number], size.w, size.h, pan), e.clientX - r.left, e.clientY - r.top);
      x = Math.floor(gx);
      y = Math.floor(gy);
    }
    const cur = getDungeon();
    if (!cur || x < 0 || y < 0 || x >= v.w || y >= v.h || v.rows[y][x] === " " || v.rows[y][x] === "#") return;
    walkTo([x, y]);
  };
  const near = nearby(d, v);
  const out = near.entrance || d.path.length ? null : wayOut(d);
  const lines = d.log.slice(d.more ? -12 : -3);
  const light = Math.max(0, Math.min(100, Math.round((v.light / (d.plan.floors * 240)) * 100)));
  const hp = g.st.party;
  return (
    <div className="dg-stage" ref={stage}>
      <canvas ref={board} className="dg-board" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onWheel={(e) => setZoom(zoomNow() * (e.deltaY < 0 ? ZOOM.step : 1 / ZOOM.step))} aria-label={t("dg.board")} />
      <canvas ref={mini} className="dg-mini" style={{ width: v.w * 2, height: v.h * 2 }} aria-hidden />
      <div className="dg-top">
        <span className="dg-chip dg-name"><strong>{d.place.name}</strong> · {t("dg.floor", { n: d.plan.floor, total: d.plan.floors })}</span>
        <span className="dg-chip" title={t("dg.light")}>
          <Icon name="sun" size={14} line />
          <span className={`dg-light${v.dark ? " dark" : ""}`}><i style={{ width: `${light}%` }} /></span>
          {v.dark ? t("dg.dark") : t("dg.minutes", { n: v.light })}
        </span>
        <span className="dg-chip"><Icon name="heart" size={14} line /> {hp.hp}/{hp.hpMax}</span>
        {v.keys.length > 0 && <span className="dg-chip">🗝 {v.keys.length}</span>}
        {/* not a cross: folding the board away leaves the party where it stands */}
        <button className="dg-fold" onClick={closeDungeon}><Icon name="map" size={18} line /><span>{t("dg.fold")}<small>{t("dg.waits")}</small></span></button>
      </div>
      <div className="dg-zoom">
        <button className="dg-round" onClick={() => setZoom(zoomNow() * ZOOM.step)} aria-label={t("dg.zoomIn")}>+</button>
        <button className="dg-round" onClick={() => setZoom(zoomNow() / ZOOM.step)} aria-label={t("dg.zoomOut")}>−</button>
        <button className="dg-round" onClick={() => setMapView(iso ? "flat" : "iso")} aria-label={t(iso ? "map.viewFlat" : "map.viewIso")} title={t(iso ? "map.viewFlat" : "map.viewIso")}>{iso ? "2D" : "3D"}</button>
        {(pan[0] || pan[1]) ? <button className="dg-round" onClick={() => setPan([0, 0])} aria-label={t("dg.centre")}><Icon name="aim" size={18} /></button> : null}
      </div>
      <div className="dg-foot">
        <ul className={`dg-log${d.more ? " more" : ""}`} onClick={toggleMore} aria-live="polite">
          {lines.map((l, i) => <li key={i} className={l.tone}>{l.text}</li>)}
          {d.roll && <li className="roll">{d.roll}</li>}
        </ul>
        <div className="dg-acts">
          {near.boxes.map((b: any) => (
            <button key={b.id} className="btn cta" onClick={() => openBox(b.id, b.trap)}>{b.trap ? t("dg.openForce") : t("dg.open", { kind: t(`dg.box.${b.kind}`) })}</button>
          ))}
          {near.doors.map((x: any) => <button key={x.id} className="btn cta" onClick={() => unlock(x.id)}>{t("dg.unlock")}</button>)}
          {near.traps.map((x: any) => (
            <span key={x.id} className="dg-acts">
              <button className="btn cta" onClick={() => disarm(x.id)}>{t("dg.disarm", { kind: t(`dg.trap.${x.kind}`) })}</button>
              <button className="btn" onClick={() => stepOnto([x.x, x.y])}>{t("dg.force")}</button>
            </span>
          ))}
          {near.springs.map((x: any) => <button key={x.id} className="btn cta" onClick={() => drinkSpring(x.id)}>{t("dg.drink")}</button>)}
          {near.stairs && <button className="btn cta" disabled={!near.stairs.open} onClick={descend}>{near.stairs.open ? t("dg.down") : t("dg.guarded")}</button>}
          {near.entrance && <button className="btn cta" onClick={leave}>{d.plan.floor > 1 ? t("dg.up") : t("dg.leave")}</button>}
          {out && <button className="btn dg-out" onClick={() => walkTo(d.plan.entry)}><Icon name="leave" size={18} line />{t(d.plan.floor > 1 ? "dg.toStairs" : "dg.toExit", { n: out.minutes })}</button>}
          {d.path.length > 0 && <button className="btn cta" onClick={halt}>{t("dg.stop")}</button>}
          <button className="btn" onClick={search}>{t("dg.search")}</button>
        </div>
      </div>
    </div>
  );
}
