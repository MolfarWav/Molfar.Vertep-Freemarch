// The rules of the party's barks, kept apart from src/game/party.ts so they are tested without a page:
// how often the party talks on its own, which events may start a bark, and how long a bark stays.
export type Chatter = "often" | "rare" | "off";

// How often the party talks on its own. `walkMinutes`: world time between barks on the move; `realGapMs`: real time
// between any two barks (the fast speeds pass three world hours in seconds); `eventGapMs`: an event may speak sooner.
export const CHATTER = {
  often: { walkMinutes: 180, realGapMs: 70_000, eventGapMs: 20_000, chance: 1 },
  rare: { walkMinutes: 480, realGapMs: 200_000, eventGapMs: 60_000, chance: 0.5 },
} as const;
// Which world events may start a bark, and how likely (before the chatter's own chance).
export const EVENT_CAUSE: Record<string, { cause: string; chance: number }> = {
  found: { cause: "found", chance: 0.6 },
  done: { cause: "done", chance: 0.7 },
  camped: { cause: "camp", chance: 0.7 },
  lodged: { cause: "inn", chance: 0.7 },
  woke: { cause: "woke", chance: 0.35 },
  hungry: { cause: "hungry", chance: 1 },
  tired: { cause: "tired", chance: 0.6 },
  rank: { cause: "rank", chance: 1 },
  watchsaw: { cause: "watch", chance: 1 },
};
/** The cause an event speaks about: most by its kind (`EVENT_CAUSE`); the evening supper by how it went. */
export function causeOf(e: { k: string; a?: string; b?: string }): { cause: string; chance: number } | null {
  if (e.k === "supper") {
    if (e.a === "hunt" && e.b === "1") return { cause: "feast", chance: 0.8 };
    if (e.a === "skip" || e.a === "hunt") return { cause: "lean", chance: 0.8 };
    return null;
  }
  return EVENT_CAUSE[e.k] || null;
}
// What an encounter's outcome speaks about, by the last log entry it left (the most notable first).
export const OUTCOME_CAUSE = ["downed", "hid", "paid", "fled", "fight"];
export const BARK_SHOW = { gapMs: 1600, baseMs: 3800, perCharMs: 45, maxMs: 9000, keep: 2 };

export interface BarkClock { lastReal: number; lastGame: number }
/** Whether a bark may start now. Pure, so the rules are tested without a page. */
export function barkDue(o: { mode: Chatter; clock: BarkClock; nowReal: number; nowGame: number; walking: boolean; busy: boolean; blocked: boolean; cause: string; chance?: number; roll?: number }): boolean {
  if (o.mode === "off" || o.busy || o.blocked) return false;
  const c = CHATTER[o.mode];
  const sinceReal = o.nowReal - o.clock.lastReal;
  if (o.cause === "walk") return o.walking && sinceReal >= c.realGapMs && o.nowGame - o.clock.lastGame >= c.walkMinutes;
  return sinceReal >= c.eventGapMs && (o.roll ?? 0) < (o.chance ?? 1) * c.chance;
}
/** How long one bark stays, by its length. */
export const barkMs = (s: string): number => Math.min(BARK_SHOW.maxMs, BARK_SHOW.baseMs + BARK_SHOW.perCharMs * s.length);
