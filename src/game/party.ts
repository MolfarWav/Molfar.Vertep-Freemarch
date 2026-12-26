// The party's own voice: the chat with the companions and the short barks shown in a corner of the map
// while the party walks. Code decides when the party speaks, about what (a cause from the voice plugin's closed list)
// and who answers first; the voice plugin (routes `mate`, `party`, `banter`) only words the lines, and each call has
// a plain line from that plugin (`plainBanter`, `plainParty`) when the model fails or is late. Nothing here touches
// the world's numbers, and no model call sits in the clock: a bark is a background promise the tick only starts.
import { useSyncExternalStore } from "react";
import * as L from "@/shared/land.js";
import * as V from "@/shared/voice.js";
import { call } from "@/lib/api";
import { currentLang } from "@/lib/i18n";
import { SAVE_ID, eventLine, game, notify, stillIn, worldNow } from "@/game/store";
import { BARK_SHOW, OUTCOME_CAUSE, causeOf, barkDue, barkMs, type BarkClock, type Chatter } from "@/lib/barks";

export type { Chatter };

export interface Mate { who: string; name: string; type: string }
export interface Bark { id: number; who: string; name: string; text: string; shown: number; until: number }

// ---------- the companions ----------
export function mates(): Mate[] {
  const st = game().st;
  return st ? (L.companionsOf(st) as Mate[]) : [];
}
export const mateName = (who: string): string => mates().find((m) => m.who === who)?.name || who;
export type MateCard = { look: string; manner: string; wants: string; speech?: string; fears?: string; backstory?: string };
/** A companion's written card, their blanks from the card they had before they were hired; null when there is none. */
export function mateCardOwn(who: string): Partial<MateCard> | null {
  const g = game();
  const m = mates().find((x) => x.who === who) as (Mate & { id?: string }) | undefined;
  const own = m?.id && g.words.people[m.id]?.card, party = g.words.party?.[who]?.card;
  return own || party ? { ...(own || {}), ...Object.fromEntries(Object.entries(party ?? {}).filter(([, x]) => String(x ?? "").trim())) } : null;
}
/** The hero's own profile words. */
export const heroCard = (): Record<string, string> => game().st?.party?.profile || {};
export function mateCard(who: string): MateCard {
  const own = mateCardOwn(who);
  if (own?.look && own.manner) return own as MateCard;
  const m = mates().find((x) => x.who === who);
  return { ...V.plainMate(m?.type || "", currentLang()), ...own };
}
const cardsAsked = new Set<string>();
let cardsWorld = -1; // the world `cardsAsked` is for: companions' `who` (c1, c2) repeat across worlds
/** Ask once a session for each companion's card that is missing; the plain card stands in meanwhile. */
export async function ensureMateCards(): Promise<void> {
  const mine = worldNow();
  if (mine !== cardsWorld) {
    cardsWorld = mine;
    cardsAsked.clear();
  }
  for (const m of mates()) {
    const g = game();
    if (!stillIn(mine)) return;
    if ((g.words.party?.[m.who]?.card?.look && g.words.party[m.who]?.card?.manner) || cardsAsked.has(m.who)) continue;
    cardsAsked.add(m.who);
    try {
      const r = await call<{ card?: any }>("POST", `/voice/${SAVE_ID}/mate`, { mate: m });
      if (!stillIn(mine)) return; // a card for the world left is dropped; it is asked again there
      if (r.card) {
        g.words.party = { ...(g.words.party || {}), [m.who]: { name: m.name, type: m.type, card: r.card } };
        notify();
      }
    } catch {
      // the plain card stays
    }
  }
}
/** The last few things that happened, worded as the journal words them. */
export const recentWords = (n = 4): string[] => (game().st?.log || []).slice(-n).map((e: any) => eventLine(e));

// ---------- the chatter setting (kept in the page, not in the world) ----------
const CHATTER_KEY = "freemarch:chatter";
let chatter: Chatter = (() => {
  try {
    const v = localStorage.getItem(CHATTER_KEY);
    return v === "rare" || v === "off" ? v : "often";
  } catch {
    return "often";
  }
})();
export const getChatter = (): Chatter => chatter;
export function setChatter(v: Chatter): void {
  chatter = v;
  try {
    localStorage.setItem(CHATTER_KEY, v);
  } catch {
    // not kept across visits
  }
  if (v === "off") clearBarks();
  changed();
}

// ---------- barks ----------
let barks: Bark[] = [];
let queue: { who: string; text: string }[] = [];
let seq = 0;
let pick = Math.floor(Math.random() * 1000);
let busy = false;
// the first walk bark comes about half a gap after the page opens, not at the first step
const clock: BarkClock = { lastReal: -35_000, lastGame: -Infinity };
let clockWorld = -1; // the world `clock.lastGame` is of: a younger world's clock would wait for the days of the one left
const subs = new Set<() => void>();
let rev = 0;
function changed(): void {
  rev++;
  subs.forEach((s) => s());
}
export function useBarks(): { barks: Bark[]; chatter: Chatter } {
  useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => rev,
  );
  return { barks, chatter };
}
const TIMEOUT_MS = 15_000;
const blocked = (): boolean => {
  const g = game();
  return !g.st || g.phase !== "ready" || !!g.encounter || !!g.talk || !!g.st.pause || !!g.st.dead;
};
export function clearBarks(): void {
  barks = [];
  queue = [];
  changed();
}
let pump: ReturnType<typeof setTimeout> | null = null;
function showNext(): void {
  pump = null;
  const now = performance.now();
  barks = barks.filter((b) => b.until > now);
  const next = queue.shift();
  if (next && !blocked()) {
    barks = barks.concat({ id: ++seq, who: next.who, name: mateName(next.who), text: next.text, shown: now, until: now + barkMs(next.text) }).slice(-BARK_SHOW.keep);
  } else if (blocked()) queue = [];
  changed();
  if (queue.length) pump = setTimeout(showNext, BARK_SHOW.gapMs);
  else if (barks.length) pump = setTimeout(showNext, Math.max(200, Math.min(...barks.map((b) => b.until)) - now + 50));
}
function enqueue(lines: { who: string; text: string }[]): void {
  queue = queue.concat(lines).slice(-4);
  if (!pump) showNext();
}
/** Start a bark for this cause if the rules allow it now; the words arrive later (model, or the plain line). */
export function bark(cause: string, about = "", chance = 1): boolean {
  const g = game();
  if (!g.st) return false;
  if (clockWorld !== worldNow()) {
    clockWorld = worldNow();
    clock.lastGame = -Infinity;
  }
  const due = barkDue({ mode: chatter, clock, nowReal: performance.now(), nowGame: g.st.clock.t, walking: g.st.party.path.length > 0 && !g.st.party.rest, busy, blocked: blocked(), cause, chance, roll: Math.random() });
  if (!due) return false;
  clock.lastReal = performance.now();
  clock.lastGame = g.st.clock.t;
  busy = true;
  void ensureMateCards();
  const ms = mates();
  const lang = currentLang();
  const mine = worldNow();
  const ask = call<{ lines?: { who: string; text: string }[] }>("POST", `/voice/${SAVE_ID}/banter`, { cause, about, mates: ms, recent: recentWords() });
  const late = new Promise<null>((res) => setTimeout(() => res(null), TIMEOUT_MS));
  void Promise.race([ask.catch(() => null), late]).then((r) => {
    busy = false;
    // a bark that comes back into an encounter or a talk is dropped, not shown out of place (a late one cannot be:
    // TIMEOUT_MS answers with the plain line; world time is no measure, a rest runs the clock at the top speed)
    if (blocked() || !game().st || !stillIn(mine)) return;
    enqueue(r && r.lines && r.lines.length ? r.lines : V.plainBanter(cause, ms, lang, pick++));
  });
  return true;
}

// ---------- hooks the store calls ----------
/** The clock moved: a walking party may say something. */
export function partyTick(): void {
  if (chatter !== "off") bark("walk");
}
/** World events from `advance` (or a rest): some of them start a bark. */
export function partyEvents(events: any[]): void {
  for (let i = events.length - 1; i >= 0; i--) {
    const c = causeOf(events[i]);
    if (c) {
      const g = game();
      const about = events[i].k === "found" && events[i].a ? eventLine(events[i]) : "";
      if (!g.st) return;
      bark(c.cause, about, c.chance);
      return;
    }
  }
}
/** An encounter was closed after its outcome: the party reacts to how it went. */
export function partyAfterEncounter(log: any[]): void {
  const tail = log.slice(-4);
  for (const k of OUTCOME_CAUSE) {
    const e = tail.find((x) => x.k === k);
    if (e) {
      // the encounter closes just before this runs; let the page settle a moment so the bark is not hidden by it
      setTimeout(() => { if (game().st) bark(k, eventLine(e)); }, 400); // the world may be left meanwhile
      return;
    }
  }
}
export function partyContract(about: string): void {
  bark("contract", about, 0.5);
}
/** A walk inside a village or town (the town layer, calls this as its token moves). */
export function partyTown(about = ""): void {
  bark("town", about, 0.5);
}
