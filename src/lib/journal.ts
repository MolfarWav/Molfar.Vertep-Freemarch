// The Journal's events by kind: which filter each belongs to and which icon marks it (icons for the
// events, a scroll, a filter). A kind this table does not know lands in "other": it shows under All and has no filter.
import type { IconName } from "@/ui/icons";

export const CATS = ["travel", "fights", "jobs", "people", "growth", "goods"] as const;
export type Cat = (typeof CATS)[number];
export interface Look { cat: Cat | "other"; icon: IconName; big?: boolean }

// kind: [filter, icon, a milestone drawn larger]
const KIND: Record<string, [Cat, IconName, boolean?]> = {
  start: ["travel", "newworld", true], arrive: ["travel", "gate"], found: ["travel", "map"], camped: ["travel", "camp"], woke: ["travel", "sun"], supper: ["travel", "camp"], stew: ["travel", "camp"], hungry: ["travel", "worry"], watchsaw: ["travel", "worry"], tired: ["travel", "worry"], spent: ["travel", "worry"], overmarch: ["travel", "anger"], collapsed: ["travel", "worry"],
  lodged: ["travel", "moon"], bathed: ["travel", "moon"], stuck: ["travel", "leave"],
  rations: ["goods", "pay"], rationslow: ["travel", "worry"], // party rations
  work: ["jobs", "pay"], // odd jobs in a settlement
  sitefound: ["travel", "map"], sitedone: ["travel", "map"], tended: ["people", "help"], waylaid: ["fights", "foe"], rescued: ["people", "help"],
  lairfound: ["travel", "map"], lairdone: ["fights", "fight", true], lairraid: ["fights", "foe"], sortiedown: ["fights", "fight"], lairswept: ["fights", "fight"], lairtaken: ["fights", "fight"],
  raid: ["fights", "foe"], raidnight: ["fights", "foe"], slipped: ["fights", "run"], waved: ["fights", "run"], hid: ["fights", "hide"], band: ["fights", "foe"], beasts: ["fights", "foe"],
  robbers: ["fights", "foe"], fled: ["fights", "run"], fight: ["fights", "fight"], downed: ["fights", "loss"], died: ["fights", "loss", true], restart: ["fights", "newworld", true], paid: ["fights", "pay"],
  questoffer: ["jobs", "journal"], questdone: ["jobs", "guild"], done: ["jobs", "guild"], contractpay: ["jobs", "pay"], refused: ["jobs", "loss"], debtpaid: ["jobs", "pay"],
  debtdefault: ["jobs", "loss"], debtleft: ["jobs", "leave"], expired: ["jobs", "moon"], presslost: ["jobs", "loss"],
  jobtaken: ["jobs", "journal"], jobdone: ["jobs", "guild"], joblost: ["jobs", "loss"], jobexpired: ["jobs", "moon"], jobdropped: ["jobs", "leave"], jobback: ["jobs", "journal"], jobbetrayed: ["jobs", "loss"],
  guestask: ["people", "talk"], guestjoin: ["jobs", "join"], guesthome: ["jobs", "guild"], guesthurt: ["fights", "loss"], guestlost: ["jobs", "loss"], guestlate: ["jobs", "moon"], guestleft: ["jobs", "leave"], // somebody seen to a place
  escortgo: ["jobs", "journal"], escortnight: ["travel", "camp"], escortheld: ["fights", "defend"], escorthome: ["jobs", "guild"], escortlost: ["jobs", "loss"], escortleft: ["jobs", "leave"], // a caravan guarded for pay
  mategot: ["people", "join"], mateleft: ["people", "leave"], mateshare: ["people", "pay"], matepaid: ["people", "pay"], mateowed: ["people", "worry"], matewarn: ["people", "worry"],
  askprice: ["people", "coin"], askbed: ["people", "help"], askloan: ["people", "coin"], vowmade: ["people", "quill"], vowkept: ["people", "help"], vowbroken: ["people", "loss"], // passes A4 and 473
  matewants: ["people", "smile"], matejoined: ["people", "help", true], matesaidno: ["people", "wary"], folkhelped: ["people", "help"], folklet: ["people", "leave"], offended: ["people", "anger"], talkshut: ["people", "wary"], talkgossip: ["people", "talk"], talkfine: ["people", "coin"], talkheard: ["people", "wary"], lovers: ["people", "smile", true], notyet: ["people", "wary"], jealous: ["people", "anger"], parted: ["people", "leave"], gave: ["people", "smile"], traveller: ["people", "party"], thanks: ["people", "help"],
  level: ["growth", "win", true], rank: ["growth", "win", true], skillup: ["growth", "quick"], mateup: ["growth", "quick"], mateskill: ["growth", "quick"], mategear: ["people", "worry"], mateused: ["goods", "bag"],
  title: ["growth", "win"], titlelost: ["growth", "loss"],
  injured: ["fights", "loss"], treated: ["people", "help"], healed: ["people", "help"], scarred: ["fights", "loss"], // injuries (step 6)
  perkused: ["growth", "quick"], marchend: ["travel", "worry"], campunseen: ["fights", "hide"], // world actives
  fame: ["growth", "win", true], nick: ["growth", "talk"], // pass P31
  repute: ["people", "wary"], // The name turns ill or clears
  robbed: ["fights", "coin"], robfailed: ["fights", "run"], guards: ["fights", "foe"], finepaid: ["fights", "pay"], fined: ["fights", "loss"], // crimes and guards
  chased: ["fights", "foe"], chaselost: ["fights", "run"], bounty: ["fights", "worry", true], bountytaken: ["fights", "worry"], bountyoff: ["people", "help"], bountypaid: ["fights", "pay"], bountyclaimed: ["fights", "loss"], hunters: ["fights", "foe"], // the chase and bounties
  jailed: ["fights", "loss"], escaped: ["fights", "run"], released: ["fights", "loss"], brokeout: ["fights", "foe"], extorted: ["fights", "coin"], extortrefused: ["fights", "loss"], extortcalled: ["fights", "foe"], // capture and crimes in a settlement
  itemgot: ["goods", "bag"], itemsold: ["goods", "pay"], sold: ["goods", "pay"], bought: ["goods", "pay"], worn: ["goods", "loss"], broke: ["goods", "loss"], repaired: ["goods", "coin"], healerpaid: ["people", "coin"], whetbought: ["goods", "coin"], sharpened: ["goods", "help"], equip: ["goods", "hero"], unequip: ["goods", "hero"], belted: ["goods", "bag"],
  discard: ["goods", "bag"], itemlost: ["goods", "loss"], used: ["goods", "bag"], livingpaid: ["goods", "pay"], livingwarn: ["goods", "worry"], livingdrop: ["goods", "loss"],
  // dungeons: a trap hurts, a spring heals, a box pays, a boss falls, a floor is reached
  trapped: ["fights", "loss"], springed: ["goods", "help"], dungloot: ["goods", "bag"], dungclear: ["fights", "win", true], dungdown: ["travel", "gate"],
  // trade in lots
  lotsbought: ["goods", "coin"], lotssold: ["goods", "pay"], cartbought: ["goods", "coin"], cartsold: ["goods", "pay"], cargolost: ["fights", "loss"], fedplace: ["people", "help"], taxcollected: ["jobs", "coin"], stakepaid: ["goods", "pay"], stakelost: ["goods", "loss"], workfunded: ["goods", "coin"], sharebought: ["goods", "coin"], sharesold: ["goods", "pay"], plotbought: ["goods", "coin"], plotsold: ["goods", "pay"], duespaid: ["people", "coin"],
  // the plot, new roads and fairs
  plotbuilt: ["goods", "coin"], stored: ["goods", "bag"], storetaken: ["goods", "bag"], slepthome: ["travel", "moon"],
  roadbegun: ["goods", "coin"], roadopened: ["travel", "map", true], fairopen: ["goods", "coin"],
};

export function lookOf(kind: string): Look {
  const k = Object.prototype.hasOwnProperty.call(KIND, kind) ? KIND[kind] : null;
  return k ? { cat: k[0], icon: k[1], big: !!k[2] } : { cat: "other", icon: "quill", big: false };
}

/** How many events of each filter there are. */
export function countCats(log: { k: string }[]): Record<Cat, number> {
  const out = Object.fromEntries(CATS.map((c) => [c, 0])) as Record<Cat, number>;
  for (const e of log) {
    const c = lookOf(e.k).cat;
    if (c !== "other") out[c]++;
  }
  return out;
}

/** The events a set of filters lets through, kept in order; no filter on means all of them. */
export function filterLog<T extends { k: string }>(log: T[], on: ReadonlySet<Cat>): T[] {
  return on.size ? log.filter((e) => on.has(lookOf(e.k).cat as Cat)) : log;
}

/** Newest first, cut into days: [{ day, items }]. `dayOf` reads the day number of an event. */
export function byDay<T>(log: T[], dayOf: (e: T) => number): { day: number; items: T[] }[] {
  const out: { day: number; items: T[] }[] = [];
  for (const e of log) {
    const d = dayOf(e);
    const last = out[out.length - 1];
    if (last && last.day === d) last.items.push(e);
    else out.push({ day: d, items: [e] });
  }
  return out;
}

/** A run of the same line said again and again: the newest event stands for it, `n` is how many there were. */
export interface Run<T> { e: T; line: string; n: number }

/**
 * Glue neighbouring events that read the same (same kind, same line) into one run. `items` are in the order shown, so the
 * first of a run is the newest; `lineOf` is read once per event (squeeze and glue repeats).
 */
export function squash<T extends { k: string }>(items: T[], lineOf: (e: T) => string): Run<T>[] {
  const out: Run<T>[] = [];
  const kinds: string[] = [];
  for (const e of items) {
    const line = lineOf(e);
    const prev = out[out.length - 1];
    if (prev && kinds[kinds.length - 1] === e.k && prev.line === line) prev.n++;
    else {
      out.push({ e, line, n: 1 });
      kinds.push(e.k);
    }
  }
  return out;
}
