// The party and the band on the isometric map as miniatures: the figurines that stand on the battle board
// and walk the town, in place of the cyan dot and the crossed swords. A stack is one anchor (the map moves it every frame)
// with a small canvas for each figure, the one in front last. Without a picture a figure is the plain standee.
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import * as L from "@/shared/land.js";
import { figureOf } from "@/game/hero";
import { usePictures } from "@/game/pictures";
import { atlasReady } from "@/ui/art/figure-atlas";
import { figureArt } from "@/ui/battle/art";
import { PARTY, miniature, standee } from "@/ui/town/paint.js";
import { image, partyLooks, type Look } from "@/ui/town/party";
import { addStack, type Front, type Stack } from "@/ui/map-depth";

const W = 64, H = 96; // a figure's canvas in CSS pixels; its base is at (W / 2, H - 16)
const SCALE = 2; // canvas pixels per CSS pixel
const MINI = 0.8; // board units to canvas units: the same as in the town, where a quarter's cell is the same size
export const FOE = "#8f2a26";

export interface Mini { look: Look | null; colour: string; kind: number; dx: number; dy: number }

// back to front on screen: the leader stands in front, the others a little behind and to the sides
const SPOTS: [number, number][] = [[0, 0], [-19, -7], [19, -7]];

/** The hero as a miniature: the map shows the party by its leader alone. */
export function usePartyMinis(st: any): Mini[] {
  const pictures = usePictures();
  const [n, bump] = useState(0);
  useEffect(() => { void atlasReady().then(() => bump((x) => x + 1)); }, []);
  const sig = st ? figureOf(st, "hero")?.type || "" : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => !st ? [] : partyLooks(st, pictures, () => bump((x) => x + 1), 0).map((look, i) => ({ look, colour: PARTY[i % PARTY.length], kind: i, dx: SPOTS[i][0], dy: SPOTS[i][1] })), [sig, pictures, n]);
}

/** A band's figures: its chief with one or two of its fighters behind, by how many men it has. */
export function useBandMinis(size: number): Mini[] {
  return useFoeMinis(Math.round(size / 3) + 1, null);
}
/** One to three foe figures: robbers when `beast` is null, else a pack of that family (its big one in front, when it
 *  has one). A family without figures stands as the plain standee. */
export function useFoeMinis(n0: number, beast: string | null): Mini[] {
  const [n, bump] = useState(0);
  useEffect(() => { void atlasReady().then(() => bump((x) => x + 1)); }, []);
  const count = Math.max(1, Math.min(3, Math.round(n0)));
  return useMemo(() => Array.from({ length: count }, (_, i) => {
    // a pack is named by its family ("goblins"), the figure pools by the creature ("goblin")
    const pack = beast ? L.creaturesOf(beast) : null;
    const art = figureArt({ side: "them", cmd: i === 0, who: null, hero: false, type: beast && i === 0 ? "line" : beast ? "skirm" : "line", beast: pack ? (i === 0 ? pack.big.id : pack.many.id) : null, v: i }, {});
    const img = art && image(art.src, () => bump((x) => x + 1));
    return { look: art && img ? { img, art } : null, colour: FOE, kind: 0, dx: SPOTS[i][0], dy: SPOTS[i][1] };
  }), [count, beast, n]);
}

const HIDE = 0.45, HIDE_PARTY = 0.25; // how much of a figure goes where something nearer covers it
let veil: HTMLCanvasElement | null = null; // what covers one figure, gathered first so that ten trees hide no more than one

interface Props { minis: Mini[]; label: string; className?: string; style?: CSSProperties; children?: ReactNode; party?: boolean }
export const MiniStack = forwardRef<HTMLDivElement, Props>(function MiniStack({ minis, label, className = "", style, children, party }, ref) {
  const cvs = useRef<(HTMLCanvasElement | null)[]>([]);
  // the figures farthest from the viewer first: the ones behind are drawn under the one in front
  const order = useMemo(() => minis.map((m, i) => i).sort((a, b) => minis[a].dy - minis[b].dy), [minis]);
  const root = useRef<HTMLDivElement | null>(null);
  const paint = useCallback((over: Front[], px: number, py: number, scale: number) => {
    minis.forEach((m, i) => {
      const cv = cvs.current[i], ctx = cv?.getContext("2d");
      if (!cv || !ctx) return;
      ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (m.look) miniature(ctx, m.look.img, m.look.art, W / 2, H - 16, m.colour, MINI);
      else standee(ctx, W / 2, H - 16, m.colour, m.kind, 1.15);
      if (!over.length) return;
      if (!veil) { veil = document.createElement("canvas"); veil.width = W * SCALE; veil.height = H * SCALE; }
      const vc = veil.getContext("2d")!, k = SCALE / scale;
      vc.setTransform(1, 0, 0, 1, 0, 0);
      vc.clearRect(0, 0, veil.width, veil.height);
      // a board pixel as a pixel of this figure's canvas; a mover that faces left is mirrored by CSS round its middle
      const flip = root.current?.style.getPropertyValue("--face") === "-1" ? -1 : 1;
      vc.setTransform(k * flip, 0, 0, k, SCALE * (W / 2) - flip * (px * k + SCALE * m.dx), SCALE * (H - 16 - m.dy) - py * k);
      for (const f of over) f.draw(vc);
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = party ? HIDE_PARTY : HIDE;
      ctx.drawImage(veil, 0, 0);
      ctx.restore();
    });
  }, [minis, party]);
  useEffect(() => {
    paint([], 0, 0, 1);
    const el = root.current;
    if (!el) return;
    const xs = minis.map((m) => m.dx), ys = minis.map((m) => m.dy);
    const stack: Stack = { el, paint, last: "", covered: false, box: [Math.min(...xs) - W / 2, Math.min(...ys) - H + 16, Math.max(...xs) + W / 2, Math.max(...ys) + 16] };
    return addStack(stack);
  }, [minis, paint]);
  const take = useCallback((el: HTMLDivElement | null) => {
    root.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  }, [ref]);
  return (
    <div ref={take} className={`km-mini ${className}`} style={style} role="img" aria-label={label}>
      {order.map((i) => (
        <canvas key={i} ref={(el) => { cvs.current[i] = el; }} width={W * SCALE} height={H * SCALE} style={{ marginLeft: minis[i].dx, marginTop: minis[i].dy }} />
      ))}
      {children}
    </div>
  );
});

/** A raiding party out of a lair on the isometric map: its figures, in place of the old emoji sign. */
export function RaidMini({ raid, label, style, level }: { raid: any; label: string; style?: CSSProperties; level?: number }) {
  const beast = raid.foe?.kind === "robbers" ? null : raid.foe?.family || "wolves";
  const minis = useFoeMinis(raid.count || 1, beast);
  return <MiniStack minis={minis} label={label} className="km-raid" style={style}>{level ? <LevelTag n={level} /> : null}</MiniStack>;
}
/** The level of a roaming party over its heads (where is it seen?). */
export function LevelTag({ n }: { n: number }) {
  return <span className="km-lvl" aria-hidden="true">{n}</span>;
}
