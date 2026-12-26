// Every building that stands in a settlement has a use: the crafts and the offices have a keeper
// (a shop where the trade has one), the households a speaker at the door, the bathhouse a wash. Outbuildings stay scenery.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as T from "../plugins/town/plugin.js";
import { HOMES, KEEPERS } from "../src/game/keepers";
import { packOf } from "../src/ui/town/packs";

setDefaultTimeout(60_000);

const world = (seed = "building-use") => L.newWorld({ seed, lang: "en" }).state;
const town = (st: any) => st.places.find((p: any) => p.kind === "town");
const standAt = (st: any, p: any) => { st.party.at = [p.x, p.y]; st.party.path = []; };

describe("keepers of the crafts and offices", () => {
  test("every keeper's trade is a known trade, and a shop trade has a shop", () => {
    for (const [building, kind] of Object.entries(KEEPERS)) expect(L.FOLK_KINDS[kind], `${building} -> ${kind}`).toBeTruthy();
    for (const building of ["bakery", "alchemist", "dyer"]) expect(Object.keys(L.SHOPS)).toContain(KEEPERS[building]);
    for (const building of ["potter", "scribe"]) expect(Object.keys(L.SHOPS)).not.toContain(KEEPERS[building]);
  });
  test("the trades of the buildings never walk the streets, and the walkers are the list that was", () => {
    for (const kind of ["baker", "dyer", "herbalist", "potter", "scribe"]) expect(L.WALKER_KINDS).not.toContain(kind);
    expect([...L.WALKER_KINDS].sort()).toEqual(["bard", "beggar", "child", "elder", "farmer", "guard", "innkeeper", "man", "merchant", "noble", "porter", "priest", "smith", "soldier", "traveller", "woman"]);
  });
  test("a baker is made at the bakery door, stays the same one, and trades in bread", () => {
    const st = world();
    const place = town(st);
    standAt(st, place);
    const a: any = L.meetFolk(st, place.id, "bakery-market:0", "baker");
    expect(a.ok).toBe(true);
    expect(L.meetFolk(st, place.id, "bakery-market:0", "baker").id).toBe(a.id);
    const p = L.personById(st, a.id);
    expect(L.hasShop(p)).toBe(true);
    expect(L.SHOPS.baker.sells).toContain("provisions");
    expect(p.folk.kind).toBe("baker");
  });
  test("a scribe is a person to talk to, with no shop", () => {
    const st = world();
    const place = town(st);
    standAt(st, place);
    const r: any = L.meetFolk(st, place.id, "scribe-crafts:0", "scribe");
    expect(r.ok).toBe(true);
    expect(L.hasShop(L.personById(st, r.id))).toBe(false);
  });
});

describe("households", () => {
  test("a knock at a house makes a speaker, the same one each time, and the oldest of the forty makes room", () => {
    const st = world();
    const place = town(st);
    standAt(st, place);
    expect(HOMES.has("house") && HOMES.has("cottage") && HOMES.has("farmhouse")).toBe(true);
    const first: any = L.meetFolk(st, place.id, "househomes:0", "woman");
    expect(L.personById(st, first.id).sex).toBe("f");
    expect(L.meetFolk(st, place.id, "househomes:0", "woman").id).toBe(first.id);
    for (let i = 1; i <= L.RULES.folk.max + 2; i++) expect((L.meetFolk(st, place.id, `househomes:${i}`, "man") as any).ok).toBe(true);
    expect(st.folk.length).toBeLessThanOrEqual(L.RULES.folk.max);
  });
  test("the keys the page makes are valid for every house of a generated settlement", () => {
    const human = packOf("human");
    const key = /^[a-z0-9_-]{1,24}:\d{1,3}$/;
    for (let s = 0; s < 20; s++) {
      const input: any = { seed: `k${s}`, place: { id: "p1", kind: s % 3 ? "town" : "village", capital: false }, guild: !!(s % 3), roads: [s % 8], river: false, residents: [], sprites: human.sprites };
      const graph = T.townGraph(input);
      for (const q of graph.quarters) {
        const plan = T.townPlan(input, q.id, graph);
        for (const b of plan.buildings.filter((x: any) => HOMES.has(x.kind) || KEEPERS[x.kind])) {
          const n = Math.max(0, plan.buildings.filter((x: any) => x.kind === b.kind).indexOf(b));
          const k = HOMES.has(b.kind) ? `${b.kind}${q.id.replace(/[^a-z0-9]/g, "")}`.slice(0, 22) + `:${n}` : `${b.kind}-${q.id}:${n}`;
          expect(k, k).toMatch(key);
        }
      }
    }
  });
});

describe("the bathhouse", () => {
  test("a wash costs a few coins, rests the party for a short while at the inn's rate, and ends by itself", () => {
    const st = world();
    const place = town(st);
    standAt(st, place);
    st.party.hp = 1;
    const purse = st.party.purse, t = st.clock.t;
    const r: any = L.bathe(st);
    expect(r.ok).toBe(true);
    expect(st.party.purse).toBe(purse - L.RULES.bath.cost);
    expect(st.party.rest).toMatchObject({ kind: "inn", started: t, until: t + L.RULES.bath.hours * 60 });
    expect((L.bathe(st) as any).error).toBe("resting");
    const grid = (L as any).newWorld({ seed: "building-use", lang: "en" }).grid;
    L.advance(st, grid, L.RULES.bath.hours * 60);
    expect(st.party.rest).toBeNull();
    expect(st.party.hp).toBeGreaterThan(1);
    expect(L.eventText(st, r.events[0], "en")).toContain("coin");
    expect(L.eventText(st, r.events[0], "uk")).toContain("Ви миєтеся");
  });
  test("it answers no_coins and not_here", () => {
    const st = world();
    standAt(st, town(st));
    st.party.purse = 0;
    expect((L.bathe(st) as any).error).toBe("no_coins");
    st.party.purse = 20;
    st.party.at = [0, 0];
    expect((L.bathe(st) as any).error).toBe("not_here");
  });
});
