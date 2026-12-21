// The notices of what came to the party, what left it and what it earned: coins with their reason,
// things, XP, levels, skills, perks to pick, titles and fame, in a stack of their own right above the companions'
// barks (src/ui/Barks.tsx). Nothing in the world calls this: it watches every redraw of the store, compares the party
// with the last look (src/lib/haul.ts) and gathers the changes of one burst (a trade, a won fight, a supper) into one
// notice. Notices wait while an encounter or a text quest is open (its own screen lists what moved) and show when it
// closes. A new world, a reload or a restart after death starts a new look without a notice.
import { useSyncExternalStore } from "react";
import { game, onGameChange } from "@/game/store";
import { HAUL_SHOW, haulBetween, haulMs, stockMoved, stockOf, type Haul, type Stock } from "@/lib/haul";

export interface HaulPop extends Haul { id: number; shown: number; until: number }

let pops: HaulPop[] = [];
let seq = 0;
let rev = 0;
const subs = new Set<() => void>();
function changed(): void {
  rev++;
  subs.forEach((s) => s());
}
export function useHaul(): HaulPop[] {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => rev,
    () => rev,
  );
  return pops;
}

let last: Stock | null = null; // the last look at what the party holds
let from: Stock | null = null; // what it held before the burst now being gathered
let firstAt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const held = (): boolean => {
  const g = game();
  return !!g.encounter || !!g.st?.pause || !!g.st?.dead;
};
function forget(): void {
  last = null;
  from = null;
  if (timer) clearTimeout(timer);
  timer = null;
}
function flush(): void {
  timer = null;
  if (!from || !last) return;
  // an open encounter or quest keeps the burst; it shows when the screen closes
  if (held()) {
    timer = setTimeout(flush, 500);
    return;
  }
  const h = haulBetween(from, last);
  from = null;
  if (!h.rows.length && !h.more) return;
  const now = performance.now();
  pops = pops.filter((p) => p.until > now).concat({ ...h, id: ++seq, shown: now, until: now + haulMs(h) }).slice(-HAUL_SHOW.keep);
  changed();
  setTimeout(() => {
    const t = performance.now();
    pops = pops.filter((p) => p.until > t);
    changed();
  }, haulMs(h) + 50);
}
function look(): void {
  const g = game();
  if (g.phase !== "ready" || !g.st) return forget();
  const now = stockOf(g.st);
  // the first look of a world, and the party that starts again after a death, show nothing
  if (!last || (last.dead && !now.dead)) {
    forget();
    last = now;
    return;
  }
  if (!stockMoved(last, now)) {
    last = now;
    return;
  }
  if (!from) {
    from = last;
    firstAt = performance.now();
  }
  last = now;
  // a burst settles after a short quiet, but a long one (a shop spree) still shows in time
  if (timer) clearTimeout(timer);
  const wait = Math.max(0, Math.min(HAUL_SHOW.settleMs, firstAt + HAUL_SHOW.maxWaitMs - performance.now()));
  timer = setTimeout(flush, wait);
}
onGameChange(look);
