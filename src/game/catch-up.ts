// The world while the screen is closed (owner's default: catch-up on return, cap 3 world
// days). Pure: no DOM, no storage. The page writes a stamp (the world's seed, its clock and the real time) whenever it
// is shown and when it closes; on return, the real time since the stamp is world time (one to one), capped, and the
// world runs the same `advance` the clock uses. A stamp that does not match the loaded world (another world, a save
// made elsewhere, a save that never landed) gives no catch-up: the world then simply waits, as before.
export const CATCH_UP = {
  capMinutes: 3 * 1440, // at most three world days
  minRealMs: 10 * 60_000, // a reload or a short look away changes nothing
  stampEveryMs: 30_000, // how often the shown page refreshes its stamp
};

export interface Stamp {
  seed: string;
  t: number; // world minutes of the state the stamp belongs to
  at: number; // real ms (Date.now) when the screen was last seen open
}

export function parseStamp(raw: string | null): Stamp | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw);
    if (s && typeof s.seed === "string" && Number.isFinite(s.t) && Number.isFinite(s.at)) return { seed: s.seed, t: s.t, at: s.at };
  } catch {
    // a broken stamp is no stamp
  }
  return null;
}

/** World minutes to run on return: whole substeps, 0 when the stamp is not this world's or the absence was short. */
export function catchUpMinutes(stamp: Stamp | null, st: { seed: string; clock: { t: number } }, now: number, substep = 5): number {
  if (!stamp || stamp.seed !== st.seed || stamp.t !== st.clock.t) return 0;
  const ms = now - stamp.at;
  if (!(ms >= CATCH_UP.minRealMs)) return 0;
  const m = Math.min(CATCH_UP.capMinutes, Math.floor(ms / 60_000));
  return m - (m % substep);
}

type Advance = (st: any, grid: any, minutes: number) => { used: number; events: any[] };

/** Runs `minutes` of world time in calls of at most `maxAdvance`; stops early when an event pauses the world. */
export function runCatchUp(advance: Advance, st: any, grid: any, minutes: number, maxAdvance: number): { used: number; events: any[] } {
  let used = 0;
  const events: any[] = [];
  while (used < minutes && !st.pause) {
    const out = advance(st, grid, Math.min(maxAdvance, minutes - used));
    used += out.used;
    events.push(...out.events);
    if (out.used <= 0) break;
  }
  return { used, events };
}
