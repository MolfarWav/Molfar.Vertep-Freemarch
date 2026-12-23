// Threats and lies in talk (pass B13) and what a missed check brings (pass B49, failing forward).
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

// One world for all of them, copied; `turn` moves its dice and its day, so a loop does not build a province each time.
const world = L.newWorld({ seed: "intent-1", lang: "en" });
function town(turn = 0) {
  const st: any = structuredClone(world.state);
  st.rngN = (st.rngN || 0) + turn;
  st.clock.t += turn * 1440;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const id = L.meetFolk(st, place.id, "market:3", "smith").id as string;
  const p: any = L.personById(st, id);
  return { st, place, p, id };
}
const part = (st: any, id: string, intent: string, k: string, vibe = 0) => (L.talkParts(st, id, intent, vibe) as any[]).find((x) => x.k === k)?.n || 0;
const calm = (p: any) => Object.assign(p.soul.traits, { confidence: 50, shyness: 50 });
/** The first world of many where the check ends in `band`. */
function until(intent: string, band: string) {
  for (let i = 0; i < 200; i++) {
    const x = town(i);
    const before = { bond: { ...x.p.bond }, purse: x.st.party.purse, g: x.st.standing?.g?.[x.place.id] || 0 };
    const r: any = L.talkCheck(x.st, x.id, intent);
    if (r.band === band) return { ...x, r, before };
  }
  throw new Error(`no ${band} of ${intent}`);
}

describe("a threat is weighed by what the person sees", () => {
  test("Intimidation and Deceit are ready skills, and a try marks its own", () => {
    for (const [intent, skill] of [["intimidate", "intimidation"], ["deceive", "deceit"]]) {
      const { st, id } = town();
      expect(L.SKILL_READY[skill]).toBe(true);
      const marks = st.party.sheet.skills[skill]?.marks || 0;
      expect((L.talkCheck(st, id, intent) as any).ok).toBe(true);
      expect(st.party.sheet.skills[skill].marks).toBe(marks + 1);
    }
  });
  test("companions count up to two, wounds and bare hands count against", () => {
    const { st, id, p } = town();
    calm(p);
    st.party.mates = [];
    expect(part(st, id, "intimidate", "mates")).toBe(0);
    st.party.mates = [{}, {}, {}];
    expect(part(st, id, "intimidate", "mates")).toBe(L.RULES.talk.threat.mates);
    st.party.mates = [];
    st.party.hp = st.party.hpMax;
    expect(part(st, id, "intimidate", "hurt")).toBe(0);
    st.party.hp = Math.floor(st.party.hpMax / 2) - 1;
    expect(part(st, id, "intimidate", "hurt")).toBe(-1);
    for (const k of Object.keys(st.party.kit.worn)) st.party.kit.worn[k] = null;
    expect(part(st, id, "intimidate", "gear")).toBe(-1);
  });
  test("a bold person is harder, a timid one easier, within the bound", () => {
    const { st, id, p } = town();
    Object.assign(p.soul.traits, { confidence: 95, shyness: 5 });
    expect(part(st, id, "intimidate", "nerve")).toBe(-2);
    Object.assign(p.soul.traits, { confidence: 30, shyness: 55 });
    expect(part(st, id, "intimidate", "nerve")).toBe(1);
  });
  test("an ill name helps; liking and the vibe do not", () => {
    const { st, id, p, place } = town();
    calm(p);
    const base = L.talkMod(st, id, "intimidate");
    Object.assign(p.bond, { trust: 60, respect: 60, affection: 60 });
    expect(L.talkMod(st, id, "intimidate", 5)).toBe(base);
    st.standing = { ...(st.standing || {}), g: { [place.id]: L.RULES.fame.bad - 5 }, f: {} };
    expect(part(st, id, "intimidate", "feared")).toBe(1);
  });
  test("the page's parts add up to the modifier, for every intent", () => {
    const { st, id } = town();
    for (const intent of Object.keys(L.TALK_INTENTS)) for (const v of [-4, 0, 5]) expect((L.talkParts(st, id, intent, v) as any[]).reduce((a, x) => a + x.n, 0)).toBe(L.talkMod(st, id, intent, v));
    expect(L.talkParts(st, id, "constructor")).toEqual([]);
  });
  test("a child is never threatened", () => {
    const { st, place } = town();
    const kid = L.meetFolk(st, place.id, "market:9", "child").id;
    expect(L.talkCheckBlock(st, kid, "intimidate")).toBe("minor");
    expect(L.talkCheckBlock(st, kid, "persuade")).toBeNull();
  });
  test("the day's one try is shared by the three intents", () => {
    const { st, id } = town();
    L.talkCheck(st, id, "intimidate");
    expect(L.talkCheckBlock(st, id, "persuade")).toBe("today");
    expect(L.talkCheckBlock(st, id, "deceive")).toBe("today");
  });
});

describe("what a check leaves", () => {
  test("a threat costs goodwill even when it works", () => {
    const { p, before } = until("intimidate", "full");
    expect(p.bond.comfort).toBeLessThan(before.bond.comfort);
    expect(p.bond.trust).toBeLessThan(before.bond.trust);
  });
  test("a lie seen through costs trust and is held against the next one", () => {
    const { st, id, p, before } = until("deceive", "miss");
    expect(p.bond.trust).toBeLessThan(before.bond.trust);
    expect(part(st, id, "deceive", "caught")).toBe(-1);
  });
  test("only a miss brings a complication, one, with a line in the journal", () => {
    for (const intent of Object.keys(L.TALK_INTENTS)) {
      for (const band of ["full", "yesbut", "nobut"]) expect(until(intent, band).r.twist).toBeNull();
      const { r } = until(intent, "miss");
      expect(Object.keys(L.RULES.talk.twist[intent])).toContain(r.twist);
      const e = r.events.filter((x: any) => x.k.startsWith("talk"));
      expect(e.map((x: any) => x.k)).toEqual([`talk${r.twist}`]);
    }
  });
  test("each complication does what it says", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 400 && seen.size < 4; i++) {
      for (const intent of ["persuade", "intimidate"]) {
        const { st, id, place } = town(i);
        const other: any = L.personById(st, L.meetFolk(st, place.id, "market:4", "man").id);
        other.met = true;
        const b4 = { purse: st.party.purse, trust: other.bond.trust, g: st.standing?.g?.[place.id] || 0 };
        const r: any = L.talkCheck(st, id, intent);
        if (!r.twist) continue;
        seen.add(r.twist);
        const [lo, hi] = L.RULES.talk.fine;
        const paid = b4.purse - st.party.purse;
        if (r.twist === "fine") { expect(paid).toBeGreaterThanOrEqual(Math.min(lo, b4.purse)); expect(paid).toBeLessThanOrEqual(hi); } else expect(paid).toBe(0);
        if (r.twist === "gossip") expect(st.standing.g[place.id]).toBe(b4.g + L.RULES.talk.gossip);
        if (r.twist === "heard" && r.events.some((e: any) => e.b === other.id)) expect(other.bond.trust).toBe(b4.trust + L.RULES.talk.heard);
        if (r.twist === "shut") {
          expect(L.spendPatience(st, id)).toBe(0); // the line being said is the last
          expect(L.refundPatience(st, id, "well")).toBe(0);
        }
      }
    }
    expect([...seen].sort()).toEqual(["fine", "gossip", "heard", "shut"]);
  });
  test("an empty purse is never fined", () => {
    const { st, id } = town();
    let misses = 0;
    for (let i = 0; i < 60; i++) {
      st.clock.t += 1440;
      st.party.purse = 0;
      st.party.sheet.skills.intimidation = { rank: 0, marks: 0 }; // sixty tries would teach the skill
      const r: any = L.talkCheck(st, id, "intimidate");
      if (r.band === "miss") misses++;
      expect(r.twist).not.toBe("fine");
      expect(st.party.purse).toBe(0);
    }
    expect(misses).toBeGreaterThan(3);
  });
});

describe("the voice is told", () => {
  test("each intent has words of its own, and a miss its complication", () => {
    const line = (intent: string, band: string, twist?: string) => V.checkLine(V.cleanCheck({ intent, band, twist }) as any);
    expect(line("intimidate", "full")).toContain("frightened");
    expect(line("deceive", "full")).toContain("never hint");
    expect(line("intimidate", "miss", "fine")).toContain("watch");
    expect(new Set(["persuade", "intimidate", "deceive"].map((i) => line(i, "miss"))).size).toBe(3);
  });
  test("a complication is taken only with a miss, and only a known one", () => {
    expect(V.cleanCheck({ intent: "deceive", band: "full", twist: "shut" })).toEqual({ intent: "deceive", band: "full" });
    expect(V.cleanCheck({ intent: "deceive", band: "miss", twist: "toString" })).toEqual({ intent: "deceive", band: "miss" });
    expect(V.cleanCheck({ intent: "deceive", band: "miss", twist: "shut" })).toEqual({ intent: "deceive", band: "miss", twist: "shut" });
    expect(V.cleanCheck({ intent: "flirt", band: "miss", twist: "shut" })).toEqual({ intent: "flirt", band: "miss" });
  });
  test("a yes hands over no goods, whatever was asked", () => {
    for (const intent of Object.keys(L.TALK_INTENTS)) for (const band of ["full", "yesbut"]) expect(V.checkLine({ intent, band })).toContain("no goods and no coins");
    expect(V.checkLine({ intent: "flirt", band: "full" })).not.toContain("no goods");
  });
  test("every complication of the rules has a line", () => {
    for (const row of Object.values(L.RULES.talk.twist) as any[]) for (const twist of Object.keys(row)) expect((V.cleanCheck({ intent: "persuade", band: "miss", twist }) as any).twist).toBe(twist);
  });
});
