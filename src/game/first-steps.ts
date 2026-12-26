// The first steps of a new world: into the town with the guild, a talk with somebody, a job. What is
// done is read from the world itself; only the first visit to the town and the closed card are kept on the device.
import { useSyncExternalStore } from "react";
import * as L from "@/shared/land.js";

export type Step = "town" | "talk" | "job";
export const STEPS: readonly Step[] = ["town", "talk", "job"];
const KEY = "km.first";
const LAST_DAY = 7; // an older world has found its own way
type Kept = { town?: boolean; off?: boolean };

const subs = new Set<() => void>();
let rev = 0;
function all(): Record<string, Kept> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
// a private window keeps it until the page closes
const page: Record<string, Kept> = {};
const keptOf = (save: string): Kept => ({ ...all()[save], ...page[save] });
function keep(save: string, change: Kept): void {
  page[save] = { ...page[save], ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all(), [save]: keptOf(save) }));
  } catch {
    /* no storage */
  }
  rev++;
  subs.forEach((fn) => fn());
}
export const closeFirstSteps = (save: string): void => keep(save, { off: true });
export function firstTownSeen(save: string): void {
  if (!keptOf(save).town) keep(save, { town: true });
}
/** A new world may take the id of a deleted one: it starts with nothing kept. */
export function forgetFirstSteps(save: string): void {
  keep(save, { town: false, off: false });
}

/** The steps done, in order; a later one done counts for those before it. */
export function stepsDone(st: any, inTown: boolean): number {
  const job = st.guild.board.some((c: any) => c.taken || c.done) || num(st.party.pts) > 0;
  const talk = [...st.people, ...(st.folk || [])].some((p: any) => p.seen && num(p.seen.n) > 0);
  return job ? 3 : talk ? 2 : inTown ? 1 : 0;
}
const num = (v: unknown): number => Number(v) || 0;
/** How many steps are done, or null when the card is not shown: closed, all done, or the world is no longer new. */
export function firstSteps(st: any, save: string): number | null {
  if (!st?.guild || st.dead || L.clockOf(st.clock.t).day > LAST_DAY) return null;
  const kept = keptOf(save);
  const done = stepsDone(st, !!kept.town);
  return kept.off || done >= STEPS.length ? null : done;
}
export const useFirstSteps = (): number => useSyncExternalStore((cb) => (subs.add(cb), () => void subs.delete(cb)), () => rev, () => rev);
