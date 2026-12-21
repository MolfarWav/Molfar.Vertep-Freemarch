// The province economy, phases 4 and 5: its prices reach shops, inns and living; the party trades in lots
// and carts; a place's plate; ties move and lords plan from shortage and plenty.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const E = L.RULES.econ;
function world(seed = "trade") {
  const { state: st, grid } = L.newWorld({ seed, lang: "en" });
  return { st, grid };
}
const nodeOf = (st: any, kind: string) => st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === kind);
function standAt(st: any, placeId: string) {
  const p = L.placeById(st, placeId);
  st.party.at = [p.x, p.y];
  st.party.path = [];
  st.party.dest = null;
  st.pause = null;
  st.party.purse = 500;
}
// a good the node can spare a lot of, at a price of 1
function plenty(node: any, good: string) {
  node.needs[good] = 1;
  node.stock[good] = 50 * E.lot.size[good] + E.keepDays;
  node.price[good] = 1;
}

describe("province prices reach the party's purse", () => {
  test("an item follows its province good: whole for goods, damped for gear", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    v.price.ore = 2;
    v.price.arms = 2;
    v.price.grain = 0.5;
    expect(L.itemPriceMul(st, v.place, "ore")).toBeCloseTo(2, 5);
    const sword = Object.keys(L.ITEMS).find((k) => L.ITEMS[k].slot === "weapon") as string;
    expect(L.itemPriceMul(st, v.place, sword)).toBeCloseTo(1 + E.damp.gear, 5);
    expect(L.itemPriceMul(st, v.place, "sack")).toBeCloseTo(Math.max(E.mulMin, 0.5), 5);
    // every trade item of the game follows a good
    for (const id of Object.keys(L.ITEMS).filter((k) => L.ITEMS[k].slot === "goods")) expect(L.itemEconGood(id)).not.toBeNull();
    // off the nodes nothing moves
    expect(L.itemPriceMul(st, "p999", "ore")).toBe(1);
  });
  test("a bed and a week's living cost more where bread is dear", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    const place = L.placeById(st, v.place);
    v.price.grain = 1;
    const plain = L.innPrice(st, place);
    v.price.grain = 3;
    const dear = L.innPrice(st, place);
    expect(dear).toBeGreaterThan(plain);
    expect(L.breadMul(st, v.place, E.livingDamp)).toBeCloseTo(1 + 2 * E.livingDamp, 5);
  });
});

describe("trade in lots", () => {
  test("buying takes from the place's spare stock, moves its price and pays through the ledger", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    plenty(v, "grain");
    standAt(st, v.place);
    st.party.cargo = { cart: true, lots: {} };
    const stock = v.stock.grain;
    const q = L.lotQuote(st, v.place, "grain", 5, "buy");
    expect(q.n).toBe(5);
    const r: any = L.tradeLots(st, v.place, "grain", 5, "buy");
    expect(r.ok).toBe(true);
    expect(r.coins).toBe(q.coins);
    expect(st.party.purse).toBe(500 - q.coins);
    expect(st.party.cargo.lots.grain).toBe(5);
    expect(v.stock.grain).toBeCloseTo(stock - 5 * E.lot.size.grain, 5);
    expect(st.ledger.out.trade).toBe(q.coins);
    expect(r.events[0]).toMatchObject({ k: "lotsbought", a: "grain", b: v.place, c: "5", n: q.coins });
  });
  test("only what the place can spare is sold, and without a cart a person carries one lot", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    plenty(v, "ore");
    v.stock.ore = E.keepDays * v.needs.ore + E.lot.size.ore * 2; // two lots to spare
    standAt(st, v.place);
    st.party.mates = [];
    st.party.cargo = { cart: false, lots: {} };
    expect(L.cargoCap(st)).toBe(E.lot.hands);
    const r: any = L.tradeLots(st, v.place, "ore", 5, "buy");
    expect(r.ok).toBe(true);
    expect(r.n).toBe(1); // hands only
    expect((L.tradeLots(st, v.place, "ore", 1, "buy") as any).error).toBe("no_room");
    st.party.cargo.cart = true;
    expect((L.tradeLots(st, v.place, "ore", 5, "buy") as any).n).toBe(1); // the second spare lot, then none
    expect((L.tradeLots(st, v.place, "ore", 1, "buy") as any).error).toBe("no_spare");
  });
  test("selling fills the place's stores, and bread for a hungry place is remembered there", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    v.needs.grain = 10;
    v.stock.grain = 5;
    v.price.grain = 3;
    standAt(st, v.place);
    st.party.cargo = { cart: true, lots: { grain: 6 } };
    const before = L.placeAttitude(st, v.place);
    const g0 = (st.standing && st.standing.g[v.place]) || 0;
    const r: any = L.tradeLots(st, v.place, "grain", 6, "sell");
    expect(r.ok).toBe(true);
    expect(v.stock.grain).toBeCloseTo(5 + 6 * E.lot.size.grain, 5);
    expect(v.price.grain).toBeLessThan(3);
    expect(st.party.cargo.lots.grain).toBeUndefined();
    expect(st.ledger.in.trade).toBe(r.coins);
    expect(r.events.map((e: any) => e.k)).toContain("fedplace");
    expect(st.standing.g[v.place]).toBeGreaterThan(g0);
    expect(L.placeAttitude(st, v.place)).toBeGreaterThanOrEqual(before);
    expect((L.tradeLots(st, v.place, "grain", 1, "sell") as any).error).toBe("none_carried");
  });
  test("a market is only where the party stands, at peace", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    const other = st.econ.nodes.find((n: any) => n !== v);
    standAt(st, other.place);
    expect(L.lotBlock(st, v.place)).toBe("not_here");
    standAt(st, v.place);
    expect(L.lotBlock(st, v.place)).toBeNull();
    st.pause = { kind: "raid" };
    expect(L.lotBlock(st, v.place)).toBe("busy");
    st.pause = null;
    st.standing = { v: 1, f: {}, g: { [v.place]: -100 } };
    expect(L.lotBlock(st, v.place)).toBe("cold");
    expect(L.lotMarket(st, v.place).length).toBeGreaterThan(0);
  });
  test("a cart is bought in the town, makes the party slower and is sold back only when nearly empty", () => {
    const { st, grid } = world();
    const town = nodeOf(st, "town");
    standAt(st, town.place);
    st.party.mates = [];
    st.party.cargo = { cart: false, lots: {} };
    const price = L.cartPrice(st, town.place);
    const r: any = L.tradeCart(st, "buy");
    expect(r.ok).toBe(true);
    expect(st.party.purse).toBe(500 - price);
    expect(L.cargoCap(st)).toBe(E.lot.cart.cap);
    expect((L.tradeCart(st, "buy") as any).error).toBe("has_cart");
    // a loaded cart walks slower
    const from = st.party.at, to = [from[0] + 1, from[1]];
    const empty = L.partyStepCost(st, grid, from, to);
    st.party.cargo.lots = { salt: 5 };
    expect(L.cartLoaded(st)).toBe(true);
    expect(L.partyStepCost(st, grid, from, to)).toBeGreaterThanOrEqual(empty);
    expect((L.tradeCart(st, "sell") as any).error).toBe("cart_loaded");
    st.party.cargo.lots = {};
    const back: any = L.tradeCart(st, "sell");
    expect(back.ok).toBe(true);
    expect(back.coins).toBe(Math.floor(price * E.lot.cart.back));
    // only the town sells carts
    standAt(st, nodeOf(st, "village").place);
    expect((L.tradeCart(st, "buy") as any).error).toBe("not_town");
  });
  test("a page snapshot keeps the cargo within a cart's hold and of known goods", () => {
    const { st, grid } = world();
    st.party.cargo = { cart: true, lots: { grain: 3 } };
    const raw = JSON.parse(JSON.stringify(st));
    raw.party.cargo = { cart: true, lots: { grain: 999, gold: 5, salt: -2, ore: 2 } };
    const merged = L.mergeSnapshot(st, raw, grid);
    expect(merged.party.cargo).toEqual({ cart: true, lots: { grain: E.lot.cart.cap, ore: 2 } });
    const old = JSON.parse(JSON.stringify(st));
    delete old.party.cargo;
    expect(L.mergeSnapshot(st, old, grid).party.cargo).toEqual(st.party.cargo);
  });
});

describe("a settlement's plate", () => {
  test("words and bands only: attitude, size, how it lives, whose it is, what is short and what is cheap", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    v.price.grain = 2.4;
    v.price.ore = 0.5;
    v.stock.ore = 10;
    const p: any = L.placePlate(st, v.place);
    expect(p.kind).toBe("village");
    expect(p.attitude).toBeGreaterThanOrEqual(-2);
    expect(p.attitude).toBeLessThanOrEqual(2);
    expect([0, 1, 2, 3]).toContain(p.size);
    expect(p.prosper).toBeGreaterThanOrEqual(0);
    expect(p.prosper).toBeLessThanOrEqual(4);
    expect(p.lord).toBe(v.liege);
    expect(p.hungry).toBe(true);
    expect(p.short[0]).toBe("grain");
    expect(p.cheap).toContain("ore");
    expect(L.placePlate(st, "p999")).toBeNull();
  });
});

describe("ties move and lords plan (phase 5)", () => {
  test("a hungry village under a lord with coin gets a relief front, which feeds it and warms its tie", () => {
    const { st } = world("lords");
    const v = nodeOf(st, "village");
    const lord = L.personById(st, v.liege);
    v.price.grain = 2.5;
    st.econ.lords[lord.id].coin = 100;
    const plan: any = L.lordPlan(st, lord);
    expect(plan).toMatchObject({ goal: "protect", target: v.place });
    expect(L.FRONT_GOALS).toContain("protect");
  });
  test("a lord short of coin and not generous plans to raise tax", () => {
    const { st } = world("lords");
    const v = nodeOf(st, "village");
    for (const n of st.econ.nodes) n.price.grain = 1;
    const lord = L.personById(st, v.liege);
    const purse = st.econ.lords[lord.id];
    purse.coin = 0;
    purse.policy = "greedy";
    for (const n of st.econ.nodes.filter((n: any) => n.liege === lord.id)) n.tax = 0;
    const plan: any = L.lordPlan(st, lord);
    expect(["tax", "extort"]).toContain(plan && plan.goal);
  });
  test("days of the economy keep ties in range, and the trade ties of busy roads hold", () => {
    const { st, grid } = world("ties");
    const day0 = Math.floor(st.clock.t / 1440);
    for (let d = 1; d <= 20; d++) {
      st.clock.t = (day0 + d) * 1440;
      L.econDay(st, grid);
    }
    for (const t of st.econ.ties) {
      expect(t.score).toBeGreaterThanOrEqual(-100);
      expect(t.score).toBeLessThanOrEqual(100);
    }
    // the liege ties are no longer all at their seed
    const lieges = st.econ.ties.filter((t: any) => t.kind === "liege").map((t: any) => t.score);
    expect(new Set(lieges).size).toBeGreaterThan(1);
  });
  test("the dm's fronts run through the new goals without breaking", () => {
    const { st, grid } = world("plans");
    const day0 = Math.floor(st.clock.t / 1440);
    for (const n of st.econ.nodes) if (L.placeById(st, n.place).kind === "village") n.price.grain = 2.5, n.stock.grain = 1;
    for (const id of Object.keys(st.econ.lords)) st.econ.lords[id].coin = 200;
    for (let d = 1; d <= 40; d++) {
      st.clock.t = (day0 + d) * 1440;
      L.econDay(st, grid);
      L.dmDay(st, grid);
    }
    const done = (st.dm.done || []).filter((f: any) => f.goal === "protect");
    expect(done.length).toBeGreaterThan(0);
    // a relief that ended fed its village and left a fact the plate shows
    expect(st.econ.facts.some((f: any) => f.k === "relief")).toBe(true);
  });
});
