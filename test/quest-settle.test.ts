// Land settles an assembled quest's other currencies: a companion's wound and trust, the giver's trust, a
// place's gratitude, an item gained or lost and the skills rolled, each held to the size's limit whatever the page sends.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
// A world in the guild town with the two first companions and a quest pause of the given size already accepted.
function paused(size = "matter", forId?: string) {
  const w = L.newWorld({ seed: "settle-1", lang: "uk" });
  const st = w.state;
  const town = L.placeById(st, st.guild.place);
  st.party.at = [town.x, town.y];
  const t = st.clock.t;
  const id = `q${t}${forId || ""}`;
  st.pause = { kind: "quest", t, id, ...(forId ? { for: forId } : {}), frame: "gen", size, entry: L.questEntry(st, id, forId) };
  return { st, grid: w.grid, town };
}
const trust = (st: any, id: string) => L.personById(st, id).bond.trust;
const gratitude = (st: any, place: string) => Number(st.standing?.g?.[place]) || 0;

describe("the entry an assembled quest reads", () => {
  test("the first companion in hundredths, the nearest settlement, the bag and the skill ranks; no caps of its own", () => {
    const { st, town } = paused();
    const e = st.pause.entry;
    const mate = st.party.mates[0];
    expect(e.mate).toEqual({ who: mate.who, hp: Math.round(mate.hp * 100), hpMax: 100 });
    expect(e.place).toBe(town.id);
    expect(e.bag).toBe(st.party.kit.bag.length);
    expect(typeof e.skills).toBe("object");
    for (const v of Object.values(e.skills) as number[]) expect(v).toBeGreaterThan(0);
    expect(e.caps).toEqual([]);
    expect(e.giver).toBeUndefined();
  });
  test("land's entry builds and checks an assembled quest in every size", () => {
    const { st } = paused();
    for (const size of ["trifle", "adventure", "matter"]) {
      for (let n = 0; n < 20; n++) {
        const g = Q.assembleQuest(st.pause.entry, { size, key: `k${n}` });
        expect(Q.checkQuest(g.quest, g.manifest, st.pause.entry).errors).toEqual([]);
      }
    }
  });
});

describe("settling the new currencies", () => {
  test("everything sent too big is cut to the matter limits", () => {
    const { st, grid, town } = paused("matter");
    const mate = st.party.mates[0];
    st.party.kit.bag.push({ id: "itx1", base: "gambeson", q: 1, known: true });
    const bag = st.party.kit.bag.length;
    const trust0 = trust(st, mate.id);
    const g0 = gratitude(st, town.id);
    const out: any = L.settleQuest(st, grid, { mateHp: -1000, bond: 10, standing: 100, items: { in: 5, out: 5 }, marks: ["stealth", "bogus", "stealth", "oratory", "scouting", "lore"] });
    expect(out.ok).toBe(true);
    const r = out.result;
    expect(r.mateHp).toBeGreaterThanOrEqual(-50);
    expect(r.mateHp).toBeLessThan(0);
    expect(mate.hp).toBeGreaterThanOrEqual(L.RULES.mates.minHp);
    expect(r.bond).toBeGreaterThan(0);
    expect(r.bond).toBeLessThanOrEqual(3);
    expect(trust(st, mate.id)).toBeGreaterThan(trust0);
    expect(r.standing).toBe(12);
    expect(gratitude(st, town.id)).toBe(Math.min(L.RULES.standing.gMax, g0 + 12));
    expect(r.items).toEqual({ in: 1, out: 1 });
    expect(r.marks.length).toBeLessThanOrEqual(3);
    expect(r.marks).not.toContain("bogus");
    expect(new Set(r.marks).size).toBe(r.marks.length);
    // one new item in (or sold where it lands) and one out of the bag
    const gotIn = st.log.some((e: any) => e.k === "itemgot" || e.k === "itemsold");
    expect(gotIn).toBe(true);
    expect(st.party.kit.bag.length).toBeLessThanOrEqual(bag);
    expect(st.log.some((e: any) => e.k === "itemlost")).toBe(true);
  });
  test("a trifle gives no item and moves gratitude by 3 at most; a loss is cut the same way", () => {
    const { st, grid, town } = paused("trifle");
    const g0 = gratitude(st, town.id);
    const r: any = L.settleQuest(st, grid, { standing: -50, items: { in: 1 }, bond: -9 }).result;
    expect(r.standing).toBe(-3);
    expect(gratitude(st, town.id)).toBe(Math.max(L.RULES.standing.gMin, g0 - 3));
    expect(r.items.in).toBe(0);
    expect(r.bond).toBeGreaterThanOrEqual(-1);
  });
  test("a hand-written quest's summary moves none of them", () => {
    const { st, grid, town } = paused("adventure");
    const mate = clone(st.party.mates[0]);
    const g0 = gratitude(st, town.id);
    const r: any = L.settleQuest(st, grid, { coins: 0, hp: 0, xp: 0, minutes: 10 }).result;
    expect(r).toMatchObject({ mateHp: 0, bond: 0, giver: 0, standing: 0, items: { in: 0, out: 0 }, marks: [] });
    expect(st.party.mates[0].hp).toBe(mate.hp);
    expect(gratitude(st, town.id)).toBe(g0);
  });
  test("an empty bag loses nothing; no companion moves no companion", () => {
    const { st, grid } = paused("adventure");
    st.party.kit.bag = [];
    st.party.mates = [];
    st.pause.entry = L.questEntry(st, st.pause.id);
    expect(st.pause.entry.mate).toBeUndefined();
    const r: any = L.settleQuest(st, grid, { mateHp: -20, bond: -2, items: { out: 1 } }).result;
    expect(r).toMatchObject({ mateHp: 0, bond: 0, items: { in: 0, out: 0 } });
  });
  test("a quest for a townsman moves their trust, and their home's gratitude", () => {
    const w = L.newWorld({ seed: "settle-1", lang: "uk" });
    const town = L.placeById(w.state, w.state.guild.place);
    w.state.party.at = [town.x, town.y];
    const met = L.meetFolk(w.state, town.id, "market:3", "smith");
    const st = w.state;
    const t = st.clock.t;
    const id = `q${t}${met.id}`;
    st.pause = { kind: "quest", t, id, for: met.id, frame: "gen", size: "adventure", entry: L.questEntry(st, id, met.id) };
    expect(st.pause.entry.giver).toBe(met.id);
    expect(st.pause.entry.place).toBe(town.id);
    const before = trust(st, met.id);
    const r: any = L.settleQuest(w.state, w.grid, { giver: -5, standing: 2 }).result;
    expect(r.giver).toBeLessThan(0);
    expect(r.giver).toBeGreaterThanOrEqual(-2);
    expect(trust(st, met.id)).toBeLessThan(before);
    expect(r.standing).toBe(2);
  });
  test("a lost item is named in both languages", () => {
    const { st } = paused();
    const e = { t: st.clock.t, k: "itemlost", a: "gambeson", b: "1" };
    expect(L.eventText(st, e, "uk")).toContain("Загублено");
    expect(L.eventText(st, e, "en")).toContain("Lost");
    expect(L.eventText(st, { t: 0, k: "itemlost" }, "uk")).toContain("Неопізнану");
  });
});

describe("a whole assembled quest through land", () => {
  test("random play of 60 quests settles within land's limits every time", () => {
    for (let n = 0; n < 60; n++) {
      const size = ["trifle", "adventure", "matter"][n % 3];
      const { st, grid, town } = paused(size);
      const e = st.pause.entry;
      const { manifest: m, quest: q } = Q.assembleQuest(e, { size, key: `play${n}` });
      let run = Q.newRun(q, m, e);
      const pick = Q.rng(`sp${n}`, "pick");
      while (!run.done) {
        const open = Q.choicesAt(run, q, m).filter((c: any) => !c.locked);
        const c = open[Math.floor(pick() * open.length)];
        run = Q.stepRun(run, q, m, { action: c.action, rev: run.rev }).run;
      }
      const g0 = gratitude(st, town.id);
      const out: any = L.settleQuest(st, grid, run.done, { optOut: run.done.ending === "refused" });
      expect(out.ok).toBe(true);
      const mv = L.RULES.questMoves[size];
      expect(Math.abs(out.result.standing)).toBeLessThanOrEqual(mv.standing);
      expect(Math.abs(out.result.bond)).toBeLessThanOrEqual(mv.bond);
      expect(-out.result.mateHp).toBeLessThanOrEqual(Math.round(mv.mateHp * 100));
      expect(out.result.standing).toBe(run.done.standing);
      expect(gratitude(st, town.id) - g0).toBe(Math.max(L.RULES.standing.gMin, Math.min(L.RULES.standing.gMax, g0 + out.result.standing)) - g0);
      expect(st.party.mates[0].hp).toBeGreaterThanOrEqual(L.RULES.mates.minHp);
      expect(st.pause).toBeNull();
    }
  }, 60000);
});
