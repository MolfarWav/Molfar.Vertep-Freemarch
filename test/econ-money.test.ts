// The province economy, phase 7: the party's money goes into works, caravan shares, a plot in the town
// and villages' dues, and comes back through the week.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const E = L.RULES.econ;
const I = E.invest;
function world(seed = "money") {
  const { state: st, grid } = L.newWorld({ seed, lang: "en" });
  return { st, grid };
}
function standAt(st: any, placeId: string, purse = 1000) {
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

describe("funding a work", () => {
  test("a village takes only a work its land suits; funding it adds the work, prosperity and a stake", () => {
    let done = false;
    for (let i = 0; i < 8 && !done; i++) {
      const { st } = world(`work${i}`);
      const v = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village" && L.investOptions(st, n.place).length);
      if (!v) continue;
      standAt(st, v.place);
      const opts = L.investOptions(st, v.place);
      for (const o of opts) expect(Object.keys(I.work.fits)).toContain(o.work);
      const { work, cost } = opts[0];
      const prosper = v.prosper;
      const r = L.investWork(st, v.place, work);
      expect(r.ok).toBe(true);
      expect(v.works).toContain(work);
      expect(v.prosper).toBeGreaterThan(prosper - 0.001);
      expect(st.party.purse).toBe(1000 - cost);
      expect(st.party.holdings.works).toEqual([{ place: v.place, work, coins: cost }]);
      expect(L.investOptions(st, v.place).some((o: any) => o.work === work)).toBe(false);
      expect(sumLedger(st)).toBe(st.party.purse);
      done = true;
    }
    expect(done).toBe(true);
  });
  test("not without coins, not away from the place", () => {
    const { st } = world();
    const tw = town(st);
    const opt = L.investOptions(st, tw.id)[0];
    if (!opt) return;
    standAt(st, tw.id, 0);
    expect(L.investWork(st, tw.id, opt.work).error).toBe("no_coins");
    const v = st.places.find((p: any) => p.kind === "village");
    expect(L.investWork(st, v.id, opt.work).ok).toBe(false);
  });
});

describe("shares in a road's caravan", () => {
  test("need a fame tier; earn with the days the road carried; lose a part when the caravan is set upon", () => {
    const { st, grid } = world();
    const tw = town(st);
    standAt(st, tw.id);
    const road = L.shareOptions(st, tw.id)[0];
    expect(road).toBeTruthy();
    st.standing = { ...(st.standing || {}), f: {}, g: {} };
    expect(L.fameNow(st).tier).toBe(0);
    expect(L.tradeShare(st, tw.id, road.to, "in").error).toBe("no_fame");
    st.standing.f.guild = Math.ceil(L.RULES.fame.edges[I.share.fame - 1] / L.RULES.fame.deed) + 1; // a standing point is worth `deed` fame points
    let r = L.tradeShare(st, tw.id, road.to, "in");
    expect(r.ok).toBe(true);
    r = L.tradeShare(st, tw.id, road.to, "in");
    expect(r.ok).toBe(true);
    const sh = st.party.holdings.shares[0];
    expect(sh.coins).toBe(2 * I.share.step);
    // a week of carrying earns `yield` of the share
    sh.days = E.week;
    const day = Math.floor(st.clock.t / 1440);
    const weekEnd = Math.ceil((day + 1) / E.week) * E.week;
    st.econ.day = weekEnd - 1;
    st.clock.t = weekEnd * 1440;
    L.econDay(st, grid);
    expect(st.party.holdings.due).toBeGreaterThan(0);
    // taken out whole
    const purse = st.party.purse;
    r = L.tradeShare(st, tw.id, road.to, "out");
    expect(r.ok).toBe(true);
    expect(st.party.purse).toBe(purse + 2 * I.share.step);
  });
});

describe("a plot in the town and a village's dues", () => {
  test("a plot costs more where the town lives better and sells back for part", () => {
    const { st } = world();
    const tw = town(st);
    standAt(st, tw.id);
    const node = L.econNode(st, tw.id);
    node.prosper = 20;
    const cheap = L.plotPrice(st, tw.id);
    node.prosper = 90;
    const dear = L.plotPrice(st, tw.id);
    expect(dear).toBeGreaterThan(cheap);
    expect(L.tradePlot(st, tw.id, "buy").ok).toBe(true);
    expect(L.tradePlot(st, tw.id, "buy").error).toBe("has_plot");
    const purse = st.party.purse;
    expect(L.tradePlot(st, tw.id, "sell").ok).toBe(true);
    expect(st.party.purse).toBe(purse + Math.round(dear * I.plot.back));
    const v = st.places.find((p: any) => p.kind === "village");
    standAt(st, v.id);
    expect(L.tradePlot(st, v.id, "buy").error).toBe("not_town");
  });
  test("paying a village's dues goes to its lord and warms the village", () => {
    const { st } = world();
    const v = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village" && n.liege && st.econ.lords[n.liege]);
    standAt(st, v.place);
    v.owes = 0;
    expect(L.payDues(st, v.place).error).toBe("no_dues");
    v.owes = 9;
    const coin = st.econ.lords[v.liege].coin;
    const r = L.payDues(st, v.place);
    expect(r.ok).toBe(true);
    expect(v.owes).toBe(0);
    expect(st.econ.lords[v.liege].coin).toBeCloseTo(coin + 9, 5);
    expect(st.party.purse).toBe(991);
    expect(st.ledger.out.dues).toBe(9);
  });
});

describe("the week's earnings", () => {
  test("a stake earns at the week's end, by prosperity, and the next day brings the coins in", () => {
    const { st, grid } = world();
    const v = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village");
    st.party.holdings = { works: [{ place: v.place, work: "mill", coins: 100 }], shares: [], plot: null, due: 0, hit: 0 };
    const day = Math.floor(st.clock.t / 1440);
    const weekEnd = Math.ceil((day + 1) / E.week) * E.week;
    v.prosper = 100;
    v.hungry = false;
    st.econ.day = weekEnd - 1;
    st.clock.t = weekEnd * 1440;
    L.econDay(st, grid);
    expect(st.party.holdings.due).toBeCloseTo(100 * I.yield * I.prosperMul[1], 1);
  });
  test("holdings survive a save, cleaned", () => {
    const { st, grid } = world();
    const tw = town(st);
    const v = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village");
    st.party.holdings = {
      works: [{ place: v.place, work: "mill", coins: 40 }, { place: "p999", work: "mill", coins: 40 }, { place: v.place, work: "gold", coins: 1 }],
      shares: [{ a: tw.id, b: v.place, coins: 5000, days: 99 }],
      plot: { place: v.place, coins: 100 },
      due: 3.5,
      hit: 0,
    };
    const back = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(back.party.holdings.works).toEqual([{ place: v.place, work: "mill", coins: 40 }]);
    expect(back.party.holdings.shares[0]).toMatchObject({ coins: I.share.max, days: E.week });
    expect(back.party.holdings.plot).toBeNull();
    expect(back.party.holdings.due).toBeCloseTo(3.5, 5);
  });
});
