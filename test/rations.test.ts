import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

// Party rations: bought at an inn or a tavern, one a person a day on the road.
const R = L.RULES.rations;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function at(seed: string) {
  const w = L.newWorld({ seed, lang: "en" });
  const st: any = w.state;
  st.band.cooldown = 1e8;
  const stops = st.places.filter((p: any) => ["town", "village"].includes(p.kind));
  const home = stops.find((p: any) => p.id === st.guild.place);
  return { grid: w.grid, st, home };
}
// A cell next to the town, so no settlement's table feeds the party.
const offRoad = (st: any, home: any) => {
  st.party.at = [home.x + 1, home.y];
  if (L.placeAtCell(st, home.x + 1, home.y)) st.party.at = [home.x - 1, home.y];
};
const noBagFood = (st: any) => {
  st.party.kit.bag = st.party.kit.bag.filter((i: any) => i.base !== "provisions");
  st.party.kit.belt = st.party.kit.belt.map((i: any) => (i && i.base === "provisions" ? null : i));
};

describe("buying rations", () => {
  test("a new hero starts with a few, and the cap is so many a person", () => {
    const { st } = at("rat-new");
    expect(st.party.rations).toBe(R.start);
    expect(L.partyHeads(st)).toBe(1 + st.party.mates.filter((m: any) => m.away == null).length);
    expect(L.rationCap(st)).toBe(R.perHead * L.partyHeads(st));
    st.party.cargo = { cart: true, lots: {} };
    expect(L.rationCap(st)).toBe(R.perHead * L.partyHeads(st) + R.cart);
  });
  test("at the town's inn they cost the standard price, go to the ledger and stop at the cap", () => {
    const { st } = at("rat-buy");
    st.party.purse = 500;
    const before = st.party.purse;
    const out: any = L.buyRations(st, 4);
    expect(out.ok).toBe(true);
    expect(out.bought).toBe(4);
    expect(st.party.rations).toBe(R.start + 4);
    expect(st.party.purse).toBe(before - 4 * R.price);
    expect(st.ledger.out.food).toBe(4 * R.price);
    expect(out.events[0]).toMatchObject({ k: "rations", b: "4", n: 4 * R.price });
    const all: any = L.buyRations(st, 9999);
    expect(all.ok).toBe(true);
    expect(st.party.rations).toBe(L.rationCap(st));
    expect(L.buyRations(st, 1)).toEqual({ ok: false, error: "rations_full" });
  });
  test("the purse limits the count; nothing is sold off a settlement", () => {
    const { st, home } = at("rat-purse");
    st.party.rations = 0;
    st.party.purse = 2 * R.price + 1;
    expect((L.buyRations(st, 10) as any).bought).toBe(2);
    expect(st.party.purse).toBe(1);
    expect(L.buyRations(st, 1)).toEqual({ ok: false, error: "no_coins" });
    expect(L.buyRations(st, 0)).toEqual({ ok: false, error: "bad_count" });
    offRoad(st, home);
    st.party.purse = 100;
    expect(L.buyRations(st, 1)).toEqual({ ok: false, error: "not_here" });
  });
});

describe("eating them", () => {
  test("on the road a day comes due after the last meal: one a person", () => {
    const { grid, st, home } = at("rat-road");
    offRoad(st, home);
    noBagFood(st);
    const heads = L.partyHeads(st);
    st.party.rations = 3 * heads;
    st.clock.t = 10 * 60;
    st.party.ate = st.clock.t;
    L.advance(st, grid, (R.every - 1) * 60);
    expect(st.party.rations).toBe(3 * heads);
    L.advance(st, grid, 2 * 60);
    expect(st.party.rations).toBe(2 * heads);
    expect(st.party.hungry).toBe(false);
    // the next day only once the next `every` hours have passed
    L.advance(st, grid, 60);
    expect(st.party.rations).toBe(2 * heads);
  });
  test("a day at a settlement's table eats none", () => {
    const { grid, st } = at("rat-town");
    st.party.rations = 5;
    st.clock.t = 10 * 60;
    st.party.ate = 0;
    L.advance(st, grid, 3 * R.every * 60);
    expect(st.party.rations).toBe(5);
    expect(st.party.hungry).toBe(false);
  });
  test("short: what is left is eaten, the party goes hungry and the companions grumble", () => {
    const { grid, st, home } = at("rat-short");
    offRoad(st, home);
    noBagFood(st);
    const heads = L.partyHeads(st);
    expect(heads).toBeGreaterThan(1);
    st.party.rations = heads - 1;
    st.clock.t = 10 * 60;
    st.party.ate = st.clock.t - R.every * 60;
    const events = L.advance(st, grid, 60).events;
    expect(st.party.rations).toBe(0);
    expect(st.party.hungry).toBe(true);
    expect(events.find((e: any) => e.k === "hungry")).toMatchObject({ b: "rations" });
  });
  test("a Provisions item of the bag stands in for a missing ration", () => {
    const { grid, st, home } = at("rat-bag");
    offRoad(st, home);
    noBagFood(st);
    const heads = L.partyHeads(st);
    st.party.rations = heads - 1;
    st.party.kit.bag.push({ id: "fp0", base: "provisions", q: 1, known: true });
    st.clock.t = 10 * 60;
    st.party.ate = st.clock.t - R.every * 60;
    L.advance(st, grid, 60);
    expect(st.party.rations).toBe(0);
    expect(st.party.kit.bag.some((i: any) => i.base === "provisions")).toBe(false);
    expect(st.party.hungry).toBe(false);
  });
  test("the page is warned when fewer than `low` days are left", () => {
    const { grid, st, home } = at("rat-low");
    offRoad(st, home);
    noBagFood(st);
    const heads = L.partyHeads(st);
    st.party.rations = 2 * heads;
    st.clock.t = 10 * 60;
    st.party.ate = st.clock.t - R.every * 60;
    const events = L.advance(st, grid, 60).events;
    expect(events.find((e: any) => e.k === "rationslow")).toMatchObject({ n: 1 });
    expect(L.eventText(st, { t: st.clock.t, k: "rationslow", n: 1 }, "uk")).toContain("1 день");
    expect(L.eventText(st, { t: st.clock.t, k: "rations", b: "5", n: 10 }, "uk")).toBe("Ви купуєте 5 пайків у дорогу: 10 монет.");
  });
});

describe("the snapshot", () => {
  test("keeps the count, an old page keeps the stored one, a page never carries more than the party can", () => {
    const { grid, st } = at("rat-snap");
    st.party.rations = 7;
    expect(L.mergeSnapshot(st, clone(st), grid)!.party.rations).toBe(7);
    const old = clone(st);
    delete old.party.rations;
    expect(L.mergeSnapshot(st, old, grid)!.party.rations).toBe(7);
    const greedy = clone(st);
    greedy.party.rations = 9999;
    expect(L.mergeSnapshot(st, greedy, grid)!.party.rations).toBe(L.rationCap(st));
  });
});
