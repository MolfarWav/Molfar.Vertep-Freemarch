// What a stop on the road changed, read by comparing the party before it and after: the days that went
// by, rations, coins, health, each companion's health, experience and what was practised. The outcome screen shows it as
// chips; the sentences beside them tell only what a number cannot. The last lines of a fallen party are here too.
import * as L from "@/shared/land.js";

export interface PartySnap { t: number; hp: number; coins: number; rations: number; xp: number; mates: { who: string; name: string; hp: number; hurt: number }[]; hurt: number; marks: Record<string, number> }

const marksOf = (sheet: any): Record<string, number> => Object.fromEntries(Object.entries(sheet?.skills || {}).map(([k, v]: [string, any]) => [k, Number(v?.marks) || 0]));
const wounds = (sheet: any): number => sheet?.injuries?.length || 0;

/** `nameOf`: a companion's name in the page's language, by the person's id. */
export function snapParty(st: any, nameOf: (id: string) => string): PartySnap {
  const p = st.party;
  return {
    t: st.clock.t, hp: p.hp, coins: p.purse, rations: L.rationsOf(st), xp: p.xp || 0, hurt: wounds(p.sheet), marks: marksOf(p.sheet),
    mates: (p.mates || []).filter((m: any) => m.away == null).map((m: any) => ({ who: m.who, name: nameOf(m.id), hp: m.hp, hurt: wounds(L.personById(st, m.id)?.fighter?.sheet ?? L.companionsOf(st).find((c: any) => c.who === m.who)?.sheet) })),
  };
}

export interface Change { k: "time" | "hp" | "coins" | "rations" | "xp" | "mate" | "hurt" | "mateHurt" | "skills"; n: number; who?: string; skills?: string[]; was?: number; now?: number }

/** The changes worth a chip, in reading order. Minutes count from an hour on. */
export function changesOf(a: PartySnap, b: PartySnap): Change[] {
  const out: Change[] = [];
  const add = (k: Change["k"], n: number, more: Partial<Change> = {}) => { if (n) out.push({ k, n, ...more }); };
  if (b.t - a.t >= 60) add("time", b.t - a.t);
  add("hp", b.hp - a.hp, { was: a.hp, now: b.hp }); // both ends: a lost fight takes some, the days in bed give some back
  add("hurt", Math.max(0, b.hurt - a.hurt));
  for (const m of b.mates) {
    const was = a.mates.find((x) => x.who === m.who);
    if (!was) continue;
    if (m.hurt > was.hurt) add("mateHurt", m.hurt - was.hurt, { who: m.name });
    else add("mate", Math.min(0, Math.round((m.hp - was.hp) * 100)), { who: m.name });
  }
  add("coins", b.coins - a.coins);
  add("rations", b.rations - a.rations);
  add("xp", b.xp - a.xp);
  const skills = Object.keys(b.marks).filter((k) => b.marks[k] > (a.marks[k] || 0));
  add("skills", skills.length, { skills });
  return out;
}

/** What is said of a fallen party: the days it lived (null when the log no longer reaches its start), and what took it where. */
export function fallenOf(st: any): { days: number | null; by: string; at: string | null } | null {
  if (!st.dead) return null;
  const log: any[] = st.log || [];
  const start = log.filter((e) => e.k === "restart").at(-1)?.t ?? (log.length < L.RULES.logMax ? 0 : null);
  return { days: start === null ? null : Math.floor((st.dead.t - start) / 1440) + 1, by: String(st.dead.by || ""), at: st.dead.at || null };
}
