// The phone's bottom sheet with a draggable grip. A tap on the grip still toggles, as before; a drag
// follows the finger and comes to rest at a stop picked by `snapSheet` (src/lib/sheet-snap.ts). The place sheet has
// three stops (peek, half, full) and a drag below the peek lets the place go; a section sheet (Guild, People,
// Journal) is full only and a drag down closes it back to the map. Pointer events, so touch, pen and mouse alike.
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { snapSheet, type SheetRest, type SheetStop } from "@/lib/sheet-snap";

const HALF = 0.58; // the same share as `.km-sheet.half` in styles.css
const MOVE = 6; // px before a press becomes a drag
const PEEK_GUESS = 116;

export function Sheet({ mode, stops, label, gripLabel, expanded, onTap, onRest, peek, body }: {
  mode: SheetStop;
  stops: SheetStop[];
  label: string;
  gripLabel: string;
  expanded: boolean;
  onTap: () => void;
  onRest: (rest: SheetRest) => void;
  peek?: ReactNode;
  body: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const peekH = useRef(PEEK_GUESS);
  const drag = useRef<{ y0: number; h0: number; moved: boolean; samples: { t: number; y: number }[] } | null>(null);
  const skipClick = useRef(false);
  const [live, setLive] = useState<number | null>(null);

  // the peek's height is its content's; remember it while it shows, for the stops of a later drag
  useLayoutEffect(() => {
    if (mode === "peek" && live === null && box.current) peekH.current = box.current.offsetHeight || PEEK_GUESS;
  });

  const room = () => (box.current?.parentElement?.clientHeight ?? window.innerHeight);

  const down = (e: React.PointerEvent<HTMLButtonElement>) => {
    skipClick.current = false;
    if (e.button !== 0 || !box.current) return;
    drag.current = { y0: e.clientY, h0: box.current.offsetHeight, moved: false, samples: [{ t: e.timeStamp, y: e.clientY }] };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // capture is a nicety: without it a drag that leaves the grip just ends early
    }
  };
  const move = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < MOVE) return;
    d.moved = true;
    d.samples.push({ t: e.timeStamp, y: e.clientY });
    while (d.samples.length > 2 && e.timeStamp - d.samples[0].t > 100) d.samples.shift();
    setLive(Math.max(0, Math.min(room(), d.h0 - dy)));
  };
  const up = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.moved) return setLive(null);
    skipClick.current = true;
    const first = d.samples[0];
    const dt = e.timeStamp - first.t;
    const velocity = dt > 0 ? (first.y - e.clientY) / dt : 0;
    const max = room();
    const all: Record<SheetStop, number> = { peek: peekH.current, half: max * HALF, full: max };
    const own: Partial<Record<SheetStop, number>> = {};
    for (const s of stops) own[s] = all[s];
    const lowest = Math.min(...stops.map((s) => all[s]));
    const height = Math.max(0, Math.min(max, d.h0 - (e.clientY - d.y0)));
    setLive(null);
    onRest(snapSheet({ stops: own, height, velocity, closeBelow: stops.length === 1 ? lowest * 0.7 : lowest * 0.6 }));
  };
  const cancel = () => {
    drag.current = null;
    setLive(null);
  };

  const showBody = mode !== "peek" || (live !== null && live > peekH.current + 24);
  return (
    <section ref={box} className={`km-sheet wood ${mode}${live !== null ? " dragging" : ""}`} style={live !== null ? { height: live } : undefined} aria-label={label} data-section="" tabIndex={-1}>
      <button
        className="km-grip"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={cancel}
        onClick={() => {
          if (skipClick.current) {
            skipClick.current = false;
            return;
          }
          onTap();
        }}
        aria-expanded={expanded}
        aria-label={gripLabel}
      >
        <span />
      </button>
      {showBody ? <div className="km-body">{body}</div> : peek}
    </section>
  );
}
