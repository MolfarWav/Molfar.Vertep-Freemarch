// The province economy's follow-ups: what stands on the town plot (a workshop, a store, a house), roads
// the party pays for, and the towns' fairs.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const E = L.RULES.econ;
const P = E.invest.plot;
function world(seed = "plot") {
  const { state: st, grid } = L.newWorld({ seed, lang: "en" });
  return { st, grid };
}
function standAt(st: any, placeId: string, purse = 2000) {
  const p = L.placeById(st, placeId);
  st.party.at = [p.x, p.y];
  st.party.path = [];
  st.party.dest = null;
  st.pause = null;
  st.party.purse = purse;
  st.ledger = undefined;
}
const town = (st: any) => L.placeById(st, st.guild.place);
const sumLedger = (st: any) => st.ledger.opening + Object.values(st.ledger.in).reduce((a: number, n: any) => a + n, 0) - Object.values(st.ledger.out).reduce((a: number, n: any) => a + n, 0);

describe("building on the plot", () => {
  test("each building once, only on the party's own plot, paid from the purse", () => {
    const { st } = world();
    const tw = town(st);
    standAt(st, tw.id);
    expect(L.plotBuild(st, tw.id, "house").error).toBe("no_plot");
    expect(L.tradePlot(st, tw.id, "buy").ok).toBe(true);
    const purse = st.party.purse;
    for (const k of Object.keys(P.build)) expect(L.plotBuild(st, tw.id, k).ok).toBe(true);
    expect(st.party.purse).toBe(purse - Object.values(P.build).reduce((a: number, n: any) => a + n, 0));
    expect(L.plotBuild(st, tw.id, "house").error).toBe("has_build");
    expect(L.plotBuild(st, tw.id, "castle").error).toBe("bad_build");
    expect(sumLedger(st)).toBe(st.party.purse);
  });
  test("selling the plot sells what stands on it too, but not with goods in the store", () => {
    const { st } = world();
    const tw = town(st);
    standAt(st, tw.id);
    L.tradePlot(st, tw.id, "buy");
    L.plotBuild(st, tw.id, "store");
    const worth = L.plotWorth(st.party.holdings.plot);
    expect(worth).toBe(st.party.holdings.plot.coins + P.build.store);
    st.party.cargo = { cart: true, lots: { salt: 3 } };
    expect(L.plotStore(st, tw.id, "salt", 3, "put").ok).toBe(true);
    expect(L.tradePlot(st, tw.id, "sell").error).toBe("store_full");
    expect(L.plotStore(st, tw.id, "salt", 3, "take").ok).toBe(true);
    const purse = st.party.purse;
    expect(L.tradePlot(st, tw.id, "sell").ok).toBe(true);
    expect(st.party.purse).toBe(purse + Math.round(worth * P.back));
    expect(st.party.holdings.plot).toBeNull();
  });
  test("a workshop earns at the week's end as a work in the town does; the bare plot earns nothing", () => {
    const { st, grid } = world();
    const tw = town(st);
    standAt(st, tw.id);
    L.tradePlot(st, tw.id, "buy");
    const node = L.econNode(st, tw.id);
    const weekEnd = (from: number) => Math.ceil((from + 1) / E.week) * E.week;
    let day = weekEnd(Math.floor(st.clock.t / 1440));
    st.econ.day = day - 1;
    st.clock.t = day * 1440;
    L.econDay(st, grid);
    expect(st.party.holdings.due).toBe(0);
    L.plotBuild(st, tw.id, "workshop");
    node.prosper = 100;
    delete node.hungry;
    day = weekEnd(day);
    st.econ.day = day - 1;
    st.clock.t = day * 1440;
    L.econDay(st, grid);
    expect(st.party.holdings.due).toBeCloseTo(P.build.workshop * E.invest.yield * L.econNode(st, tw.id).prosper / 100 * (E.invest.prosperMul[1] - E.invest.prosperMul[0]) + P.build.workshop * E.invest.yield * E.invest.prosperMul[0], 1);
  });
  test("the store keeps lots apart from the cart, up to its room", () => {
    const { st } = world();
    const tw = town(st);
    standAt(st, tw.id);
    L.tradePlot(st, tw.id, "buy");
    st.party.cargo = { cart: true, lots: { grain: E.lot.cart.cap } };
    expect(L.plotStore(st, tw.id, "grain", 1, "put").error).toBe("no_store");
    L.plotBuild(st, tw.id, "store");
    expect(L.plotStore(st, tw.id, "salt", 1, "put").error).toBe("none_carried");
    expect(L.plotStore(st, tw.id, "grain", 5, "put").ok).toBe(true);
    expect(st.party.cargo.lots.grain).toBe(E.lot.cart.cap - 5);
    expect(st.party.holdings.plot.lots.grain).toBe(5);
    expect(L.plotStored(st)).toBe(5);
    // the room is the store's: what does not fit stays on the cart
    st.party.cargo.lots = { grain: 20, salt: 20 };
    L.plotStore(st, tw.id, "grain", 20, "put");
    L.plotStore(st, tw.id, "salt", 20, "put");
    expect(L.plotStored(st)).toBe(P.storeCap);
    expect(L.plotStore(st, tw.id, "salt", 1, "put").error).toBe("store_full");
    // taking back fills the cart no further than it holds
    expect(L.plotStore(st, tw.id, "grain", 99, "take").ok).toBe(true);
    expect(L.cargoLots(st.party.cargo)).toBeLessThanOrEqual(L.cargoCap(st));
    // away from the town nothing moves
    const v = st.places.find((p: any) => p.kind === "village");
    standAt(st, v.id);
    expect(L.plotStore(st, v.id, "salt", 1, "take").ok).toBe(false);
  });
  test("a house gives a free bed in its town only", () => {
    const { st } = world();
    const tw = town(st);
    standAt(st, tw.id);
    expect(L.innPrice(st, tw)).toBeGreaterThan(0);
    L.tradePlot(st, tw.id, "buy");
    L.plotBuild(st, tw.id, "house");
    expect(L.innPrice(st, tw)).toBe(0);
    const v = st.places.find((p: any) => p.kind === "village");
    expect(L.innPrice(st, v)).toBeGreaterThan(0);
    const purse = st.party.purse;
    const r = L.lodge(st);
    expect(r.ok).toBe(true);
    expect(st.party.purse).toBe(purse);
    expect(r.events.map((e: any) => e.k)).toContain("slepthome");
  });
  test("the plot survives a save: buildings and stored lots cleaned, no lots without a store", () => {
    const { st, grid } = world();
    const tw = town(st);
    st.party.holdings = { works: [], shares: [], plot: { place: tw.id, coins: 150, built: { store: 80, palace: 9 }, lots: { grain: 25, salt: 25, gold: 3 } }, due: 0, hit: 0 };
    const back = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(back.party.holdings.plot.built).toEqual({ store: 80 });
    expect(L.cargoLots(back.party.holdings.plot)).toBe(P.storeCap);
    expect(back.party.holdings.plot.lots.gold).toBeUndefined();
    st.party.holdings.plot.built = { house: 100 };
    const noStore = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(noStore.party.holdings.plot.lots).toEqual({});
  });
});

// a world and a node with a road the party could open from it
function roadWorld() {
  for (let i = 0; i < 12; i++) {
    const { st, grid } = world(`road${i}`);
    for (const p of st.places) p.found = true;
    for (const n of st.econ.nodes) {
      const opts = L.roadOptions(st, grid, n.place);
      if (opts.length) return { st, grid, from: n.place, opt: opts[0] };
    }
  }
  throw new Error("no world with a road to open");
}

describe("opening a road", () => {
  test("only to a found settlement with no road to it, within reach, priced by the walk", () => {
    const { st, grid, from, opt } = roadWorld();
    const R = E.road;
    expect(opt.km).toBeLessThanOrEqual(R.maxKm);
    expect(opt.cost).toBe(Math.round(R.base + R.perKm * opt.km));
    expect(opt.cells[0]).toBe(L.placeById(st, from).y * grid.w + L.placeById(st, from).x);
    const to = L.placeById(st, opt.to);
    expect(opt.cells[opt.cells.length - 1]).toBe(to.y * grid.w + to.x);
    for (const l of st.econ.links) {
      const other = l.a === from ? l.b : l.b === from ? l.a : null;
      if (other) expect(L.roadOptions(st, grid, from).some((o: any) => o.to === other)).toBe(false);
    }
    to.found = false;
    expect(L.roadOptions(st, grid, from).some((o: any) => o.to === opt.to)).toBe(false);
  });
  test("paid now, it stands after its days: laid on the grid, traded, a caravan of its own, the old caravans keep their names", () => {
    const { st, grid, from, opt } = roadWorld();
    standAt(st, from);
    const before = st.econ.links.map((l: any) => [l.a, l.b, L.econCaravan(st, l.a, l.b)]);
    const roads = grid.roads.length;
    const purse = st.party.purse;
    const r = L.openRoad(st, grid, from, opt.to);
    expect(r.ok).toBe(true);
    expect(st.party.purse).toBe(purse - opt.cost);
    expect(st.econ.built).toHaveLength(1);
    expect(L.roadOptions(st, grid, from).some((o: any) => o.to === opt.to)).toBe(false);
    expect(L.openRoad(st, grid, from, opt.to).error).toBe("bad_road");
    // not yet
    L.advance(st, grid, 0);
    expect(grid.roads.length).toBe(roads);
    expect(L.econCaravan(st, from, opt.to)).toBeNull();
    // its day comes
    st.clock.t = st.econ.built[0].ready;
    const out = L.advance(st, grid, 0);
    expect(grid.roads.length).toBe(roads + 1);
    expect(st.econ.built[0].opened).toBe(1);
    expect(out.events.some((e: any) => e.k === "roadopened")).toBe(true);
    expect(st.econ.links.some((l: any) => (l.a === from && l.b === opt.to) || (l.b === from && l.a === opt.to))).toBe(true);
    expect(st.econ.ties.some((x: any) => x.kind === "trade" && [x.a, x.b].includes(`place:${from}`) && [x.a, x.b].includes(`place:${opt.to}`))).toBe(true);
    expect(L.econCaravan(st, from, opt.to)).toBe(`cv${L.settleLinks(st.places, st.province && st.province.spec).length}`);
    for (const [a, b, cv] of before) expect(L.econCaravan(st, a, b)).toBe(cv);
    const to = L.placeById(st, opt.to);
    const mid = opt.cells[Math.floor(opt.cells.length / 2)];
    expect(L.isRoad(grid, mid % grid.w, Math.floor(mid / grid.w))).toBe(true);
    expect(to).toBeTruthy();
    // a second advance does not lay it twice or tell it again
    expect(L.advance(st, grid, 0).events.some((e: any) => e.k === "roadopened")).toBe(false);
    expect(grid.roads.length).toBe(roads + 1);
  });
  test("a fresh grid from its file gets the road from the state; a forged road is dropped", () => {
    const { st, grid, from, opt } = roadWorld();
    const file = JSON.parse(JSON.stringify(grid));
    standAt(st, from);
    L.openRoad(st, grid, from, opt.to);
    st.clock.t = st.econ.built[0].ready;
    L.advance(st, grid, 0);
    const fresh = JSON.parse(JSON.stringify(file));
    const back = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), fresh);
    expect(back.econ.built).toHaveLength(1);
    expect(fresh.roads.length).toBe(file.roads.length + 1);
    expect(back.econ.links.length).toBe(st.econ.links.length);
    // a road with a gap in its walk, or that ends elsewhere, is not taken from a page
    const raw = JSON.parse(JSON.stringify(st));
    const cells = raw.econ.built[0].cells;
    raw.econ.built = [{ ...raw.econ.built[0], cells: [cells[0], cells[cells.length - 1]] }];
    const prev = JSON.parse(JSON.stringify(st));
    prev.econ.built = [];
    const forged = L.mergeSnapshot(prev, raw, JSON.parse(JSON.stringify(file)));
    expect(forged.econ.built).toBeUndefined();
  });
});

describe("fairs", () => {
  test("a town holds its fair a few days of each cycle; other places hold none", () => {
    const { st } = world("fair");
    const tw = town(st);
    const F = E.fair;
    let on = 0;
    for (let d = 0; d < F.every; d++) if (L.fairOn(st, tw.id, d)) on++;
    expect(on).toBe(F.days);
    const v = st.places.find((p: any) => p.kind === "village");
    expect(L.fairIn(st, v.id)).toBeNull();
    const n = L.fairIn(st, tw.id);
    expect(n).toBeGreaterThanOrEqual(0);
    expect(n).toBeLessThan(F.every);
    expect(L.fairOn(st, tw.id)).toBe(n === 0);
  });
  test("on a fair day the town's prices come toward the plain one", () => {
    const { st, grid } = world("fair");
    const tw = town(st);
    const F = E.fair;
    const base = Math.floor(st.clock.t / 1440) + 1;
    let fairDay = base, plainDay = base;
    while (!L.fairOn(st, tw.id, fairDay)) fairDay++;
    while (L.fairOn(st, tw.id, plainDay)) plainDay++;
    const gap = (day: number) => {
      const s = JSON.parse(JSON.stringify(st));
      L.econNode(s, tw.id).price.salt = 2.5;
      s.econ.day = day - 1;
      s.clock.t = day * 1440;
      L.econDay(s, grid);
      return Math.abs(L.econNode(s, tw.id).price.salt - 1);
    };
    expect(gap(fairDay)).toBeLessThan(gap(plainDay));
    expect(F.pull).toBeGreaterThan(0);
  });
  test("the town's fair puts several hauls on the board at once, with no posting day", () => {
    let seen = 0;
    for (let i = 0; i < 6; i++) {
      const { st, grid } = world(`fairboard${i}`);
      const tw = town(st);
      for (const p of st.places) p.found = true;
      let day = Math.floor(st.clock.t / 1440) + 1;
      while (!L.fairOn(st, tw.id, day)) day++;
      st.clock.t = day * 1440 + 60;
      st.guild.board = [];
      st.guild.nextPostDay = day + 50; // no posting day
      L.econNode(st, tw.id).price.grain = 0.8;
      for (const n of st.econ.nodes) if (n.place !== tw.id && L.placeById(st, n.place).kind === "village") (n.hungry = 1), (n.price.grain = 2.2);
      L.refillBoard(st, grid);
      seen = Math.max(seen, st.guild.board.filter((c: any) => c.kind === "haul").length);
    }
    expect(seen).toBeGreaterThan(1);
    expect(seen).toBeLessThanOrEqual(E.fair.hauls);
  });
  test("the plate tells of a fair on now or soon", () => {
    const { st } = world("fair");
    const tw = town(st);
    const n = L.fairIn(st, tw.id);
    const plate = L.placePlate(st, tw.id);
    if (n <= E.fair.soon) expect(plate.fair).toBe(n);
    else expect(plate.fair).toBeNull();
  });
});
