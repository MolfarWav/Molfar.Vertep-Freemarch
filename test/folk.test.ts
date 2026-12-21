import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as Q from "../plugins/quest/plugin.js";

// A world with the party standing in the guild town, and one passer-by met there.
function town(kind = "smith") {
  const w = L.newWorld({ seed: "folk-1", lang: "en" });
  const st = w.state;
  const place = L.placeById(st, st.guild.place);
  st.party.at = [place.x, place.y];
  const r = L.meetFolk(st, place.id, "market:3", kind);
  return { st, grid: w.grid, place, p: L.personById(st, r.id), id: r.id as string };
}
const warm = (p: any, n: number) => Object.assign(p.bond, { trust: n, respect: n, affection: n });
const play = (st: any, grid: any, helped: boolean, walked = false) =>
  L.settleQuest(st, grid, { coins: 0, hp: 0, xp: 0, minutes: 30, records: helped ? ["helped"] : [] }, { optOut: walked });
const accept = (st: any, grid: any) => L.resolve(st, grid, "accept", { frame: st.pause.frame, size: "trifle" });

describe("townsfolk", () => {
  test("the same figure is the same person; a figure elsewhere is another", () => {
    const { st, place, id } = town();
    expect(L.meetFolk(st, place.id, "market:3", "smith").id).toBe(id);
    expect(L.meetFolk(st, place.id, "market:4", "smith").id).not.toBe(id);
    expect(st.folk).toHaveLength(2);
    expect(L.personById(st, id).role).toBe("townsfolk");
    expect(st.people.some((p: any) => p.id === id)).toBe(false);
  });
  test("nobody is met from afar, and only a settlement has townsfolk", () => {
    const { st, place } = town();
    st.party.at = [place.x + 3, place.y];
    expect(L.meetFolk(st, place.id, "market:5", "smith")).toMatchObject({ ok: false, error: "not_here" });
    expect(L.meetFolk(st, "nowhere", "market:5", "smith")).toMatchObject({ ok: false, error: "no_one" });
  });
  test("the hero's words move the bond once a day, and only from the closed list", () => {
    const { st, p, id } = town();
    warm(p, 0);
    expect(L.talkTone(st, id, "warm")).not.toBeNull();
    expect(L.talkTone(st, id, "warm")).toBeNull();
    expect(L.talkTone(st, id, "adore")).toBeNull();
    expect(L.talkTone(st, id, "constructor")).toBeNull();
  });
  test("help is offered after first trust, as a quest of their trouble", () => {
    const { st, p, id } = town();
    warm(p, 0);
    expect(L.helpBlock(st, id)).toBe("trust");
    warm(p, 2);
    expect(L.helpBlock(st, id)).toBeNull();
    expect(L.offerHelp(st, id).ok).toBe(true);
    expect(p.folk.trouble).toBe("gen");
    expect(st.pause).toMatchObject({ kind: "quest", for: id, frame: "gen", premise: p.folk.premise });
    expect(L.FOLK_TROUBLES.some((x: any) => x.id === p.folk.premise.id)).toBe(true);
  });
  test("neighbours of one place carry different troubles, whatever the draw", () => {
    const { st, place } = town();
    for (let i = 0; i < 12; i++) L.meetFolk(st, place.id, `market:${10 + i}`, "man");
    const ids = st.folk.map((x: any) => x.folk.premise.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  test("the trouble is told in the world's language, with a hidden truth the person does not state", () => {
    const w = L.newWorld({ seed: "folk-uk", lang: "uk" });
    const place = L.placeById(w.state, w.state.guild.place);
    w.state.party.at = [place.x, place.y];
    const p = L.personById(w.state, L.meetFolk(w.state, place.id, "market:1", "smith").id);
    const x = L.FOLK_TROUBLES.find((y: any) => y.id === p.folk.premise.id);
    expect(p.folk.premise).toMatchObject({ title: x.t[1], trouble: x.w[1], truth: x.x[1] });
  });
  test("a townsman of the two old troubles (a lender, a goat) gets one of the catalogue when the world loads", () => {
    const { st, grid, p } = town();
    p.folk.trouble = "strays";
    delete p.folk.premise;
    const stored = L.mergeSnapshot(JSON.parse(JSON.stringify(st)), JSON.parse(JSON.stringify(st)), grid);
    expect(stored.folk[0].folk.trouble).toBe("gen");
    expect(L.FOLK_TROUBLES.some((x: any) => x.id === stored.folk[0].folk.premise.id)).toBe(true);
  });
  // the talk prompt promises no more than this (TROUBLE_FACT in the voice plugin): change both together
  test("a help quest pays a coin at most, and a debtor none", () => {
    const most = (frame: string) => {
      const m = Q.makeManifest(frame, "trifle", { purse: 1000, hpMax: 20, M: 500, xpRef: 100 });
      return Math.max(0, ...Object.values(m.endings).map((e: any) => e.effects.coins || 0));
    };
    expect(most("strays")).toBe(1);
    expect(most("debt")).toBe(0);
  });
  // the same promise holds for the assembled quests that townsfolk now ask for (the voice plugin's `troubleFact`)
  test("an assembled help quest of the trifle size pays two coins at most, whatever its blocks", () => {
    const { st, id } = town();
    for (let i = 0; i < 60; i++) {
      const { manifest } = Q.assembleQuest({ ...L.questEntry(st, `q${i}`, id), seed: `pay${i}` }, { size: "trifle", key: `k${i}` });
      for (const e of Object.values(manifest.endings) as any[]) expect(e.effects.coins || 0).toBeLessThanOrEqual(2);
    }
  });
  test("a kept word counts, brings them closer and changes the trouble; then a pause of days", () => {
    const { st, grid, p, id } = town();
    warm(p, 2);
    const trouble = p.folk.premise.id;
    L.offerHelp(st, id);
    accept(st, grid);
    const r = play(st, grid, true);
    expect(r.result).toMatchObject({ for: id, helped: true });
    expect(p.folk.helps).toBe(1);
    expect(p.folk.premise.id).not.toBe(trouble);
    expect(p.bond.trust).toBeGreaterThan(2);
    expect(L.helpBlock(st, id)).toBe("today");
    st.clock.t += 1440;
    expect(L.helpBlock(st, id)).toBe("later");
  });
  test("walking away from a help is a broken word and no help", () => {
    const { st, grid, p, id } = town();
    warm(p, 10);
    L.offerHelp(st, id);
    accept(st, grid);
    play(st, grid, false, true);
    expect(p.folk.helps).toBe(0);
    expect(p.bond.trust).toBeLessThan(10);
  });
  test("asked to come along only after a help and enough trust; they join for a share", () => {
    const { st, p, id } = town();
    st.party.mates = [];
    warm(p, 30);
    expect(L.joinBlock(st, id)).toBe("helps");
    p.folk.helps = 3;
    warm(p, 2);
    expect(L.joinBlock(st, id)).toBe("bond");
    warm(p, 60);
    expect(L.joinBlock(st, id)).toBeNull();
    let r: any;
    for (let i = 0; i < 20; i++) {
      p.fighter.refused = -1;
      r = L.askJoin(st, id);
      if (r.joined) break;
    }
    expect(r.joined).toBe(true);
    expect(p.place).toBeNull();
    expect(L.companionsOf(st)).toMatchObject([{ id, type: "line" }]);
    expect(st.party.mates[0]).toMatchObject({ terms: "member", w: 1 });
    // parted, they go home
    L.partWays(st, st.party.mates[0].who);
    expect(p.place).toBe(p.folk.home);
  });
  test("a child never comes along", () => {
    const { st, p, id } = town("child");
    p.folk.helps = 5;
    warm(p, 80);
    expect(L.joinBlock(st, id)).toBe("child");
  });
  test("a full list forgets the oldest passer-by who was never helped", () => {
    const { st, place, id } = town();
    L.personById(st, id).folk.helps = 1;
    const second = L.meetFolk(st, place.id, "market:4", "man").id;
    for (let i = 5; i < 5 + L.RULES.folk.max; i++) L.meetFolk(st, place.id, `market:${i}`, "man");
    expect(st.folk).toHaveLength(L.RULES.folk.max);
    expect(L.personById(st, id)).not.toBeNull();
    expect(L.personById(st, second)).toBeNull();
  });
  test("the snapshot keeps them, the walking one and the help quest included", () => {
    const { st, grid, p, id } = town();
    warm(p, 5);
    L.offerHelp(st, id);
    const page = JSON.parse(JSON.stringify(st));
    const stored = L.mergeSnapshot(JSON.parse(JSON.stringify(st)), page, grid);
    expect(stored.folk).toHaveLength(1);
    expect(stored.folk[0]).toMatchObject({ id, role: "townsfolk", folk: { key: "market:3", kind: "smith" } });
    expect(stored.pause).toMatchObject({ kind: "quest", for: id, frame: "gen", premise: p.folk.premise });
    expect(stored.folk[0].bond.trust).toBe(5);
  });
});

describe("a quest waits for a long, warm talk", () => {
  test("talkRipe needs a warm talk of the errand's length, the same rule as jobOffer", () => {
    const V = L.RULES.talk.vibe;
    expect(L.talkRipe(V.jobFrom, 0)).toBe(false);
    expect(L.talkRipe(V.jobFrom, V.jobAfter - 1)).toBe(false);
    expect(L.talkRipe(V.jobFrom - 1, V.jobAfter)).toBe(false);
    expect(L.talkRipe(V.jobFrom, V.jobAfter)).toBe(true);
  });
});
