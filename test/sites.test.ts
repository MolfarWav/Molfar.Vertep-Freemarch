import { describe, expect, test } from "bun:test";
import * as L from "../src/shared/land.js";
import * as D from "../src/shared/dm.js";

const world = (seed = "sites") => {
  const w: any = L.newWorld({ seed, lang: "uk" });
  const grid = w.grid, st = w.state;
  L.ensureSites(st, grid);
  return { grid, st };
};
const stand = (st: any, s: any) => {
  st.party.at = [s.x, s.y];
  st.pause = { kind: "site", t: st.clock.t, site: s.id };
};

describe("places of interest", () => {
  test("a province gets named sites off the roads, the same for the same seed", () => {
    const { grid, st } = world();
    expect(st.sites.length).toBeGreaterThan(8);
    for (const s of st.sites) {
      expect(s.name.length).toBeGreaterThan(3);
      expect(L.isRoad(grid, s.x, s.y)).toBe(false);
    }
    expect(world().st.sites).toEqual(st.sites);
  });
  test("searching a one-off find removes it from the map; a lasting spot stays", () => {
    const { grid, st } = world();
    for (const s of st.sites) {
      stand(st, s);
      const out: any = L.resolve(st, grid, "explore");
      expect(out.ok).toBe(true);
      if (out.result.kind === "ambush") {
        expect(st.pause.site).toBe(s.id);
        expect(L.resolveBattle(st, grid, { band: "full", hero: st.party.hp, allies: {}, drunk: [] }).ok).toBe(true);
        expect(s.foe).toBe(null);
      }
      // a matter found at a place is assembled like one met on the road
      // (or a person who asks to be seen to a town)
      if (st.pause) expect(st.pause).toMatchObject(out.result.found === "guest" ? { kind: "guest" } : { kind: "quest", frame: "gen" });
      expect(s.used).toBe(true);
      expect(s.gone).toBe(!(L.SITE_KINDS as any)[s.kind].lasting);
      st.pause = null;
      st.party.hp = st.party.hpMax;
    }
  });
  test("a find that is gone is made up by another somewhere else, out of sight", () => {
    const { grid, st } = world();
    const live = () => st.sites.filter((s: any) => !s.gone && !s.until);
    const finds = () => live().filter((s: any) => !(L.SITE_KINDS as any)[s.kind].lasting);
    expect(live()).toHaveLength(L.RULES.sites.count);
    expect(finds()).toHaveLength(L.RULES.sites.finds);
    const gone = finds().slice(0, 3);
    for (const s of gone) s.gone = true;
    st.party.at = [gone[0].x, gone[0].y];
    st.band.cooldown = 1e8;
    st.prowlers = [];
    L.advance(st, grid, 5);
    expect(live()).toHaveLength(L.RULES.sites.count);
    expect(finds()).toHaveLength(L.RULES.sites.finds);
    for (const s of finds().filter((q: any) => q.id > `x${L.RULES.sites.count}`)) expect(Math.max(Math.abs(s.x - gone[0].x), Math.abs(s.y - gone[0].y))).toBeGreaterThan(L.RULES.sites.away);
  });
  test("walking past leaves the site as it was", () => {
    const { grid, st } = world();
    const s = st.sites[0];
    stand(st, s);
    expect((L.resolve(st, grid, "pass") as any).ok).toBe(true);
    expect(s).toMatchObject({ used: false, gone: false });
    expect(st.pause).toBe(null);
  });
  test("the world book keeps what the party has seen, with its history", () => {
    const { st } = world();
    const s = st.sites[0];
    s.found = true;
    s.log = [{ t: 100, k: "found" }, { t: 200, k: "den" }];
    const book: any = D.seedBook(null, st, {});
    expect(book.records[s.id]).toMatchObject({ kind: "place", name: s.name });
    expect(book.records[s.id].lines.map((l: any) => l.text)).toEqual(["Загін натрапив на це місце.", "Тут хтось оселився."]);
    expect(book.records[st.sites[1].id]).toBeUndefined();
  });
  test("a page's snapshot keeps the sites and the pause on one", () => {
    const { grid, st } = world();
    const s = st.sites[0];
    stand(st, s);
    const raw = JSON.parse(JSON.stringify(st));
    raw.sites.push({ id: "x999", kind: "palace", x: 1, y: 1 });
    const merged: any = L.mergeSnapshot(st, raw, grid);
    expect(merged.sites.map((q: any) => q.id)).toEqual(st.sites.slice(0, -1).map((q: any) => q.id).concat(st.sites.at(-1).id));
    expect(merged.pause).toMatchObject({ kind: "site", site: s.id });
  });
});

describe("attacks on the road", () => {
  // a prowler put on top of a caravan, with the party far away or beside it
  const ambush = (near: boolean) => {
    const { grid, st } = world("roads");
    st.clock.t = 300;
    st.band.cooldown = 1e8;
    const v = L.travellers(st, grid).find((m: any) => m.kind === "caravan");
    const at = [Math.round(v.at[0]), Math.round(v.at[1])];
    st.party.at = near ? [Math.max(0, at[0] - 2), at[1]] : [at[0] > 30 ? 2 : 60, at[1] > 20 ? 2 : 36];
    st.prowlers = [{ id: "w1", foe: { kind: "beasts", family: "wolves", strength: 3 }, count: 2, at, home: at, path: [], leg: 0, wait: 1e8, cd: 0, until: 1e8 }];
    return { grid, st, v };
  };
  const run = (st: any, grid: any) => {
    const events: any[] = [];
    while (st.clock.t < 330 && !st.pause) events.push(...L.advance(st, grid, 5).events);
    return events;
  };
  test("with nobody near, the caravan is lost for a while", () => {
    const { grid, st, v } = ambush(false);
    run(st, grid);
    expect(st.lost[v.id]).toBeGreaterThan(st.clock.t);
    expect(L.travellers(st, grid).some((m: any) => m.id === v.id)).toBe(false);
  });
  test("a party close by may step in and win, or walk past", () => {
    for (const choice of ["win", "pass"]) {
      const { grid, st, v } = ambush(true);
      run(st, grid);
      expect(st.pause).toMatchObject({ rescue: v.id, victim: "caravan", prowler: "w1" });
      // the game can be saved while the party is making up its mind
      expect((L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid) as any).pause).toMatchObject({ rescue: v.id, victim: "caravan", prowler: "w1" });
      const coins = st.party.purse;
      if (choice === "win") {
        expect(L.resolveBattle(st, grid, { band: "full", hero: st.party.hp, allies: {}, drunk: [] }).ok).toBe(true);
        expect(st.party.purse).toBeGreaterThanOrEqual(coins + L.RULES.waylay.reward);
        expect(st.lost?.[v.id]).toBeUndefined();
      } else {
        expect((L.resolve(st, grid, "pass") as any).ok).toBe(true);
        expect(st.lost[v.id]).toBeGreaterThan(st.clock.t);
      }
    }
  });
});
