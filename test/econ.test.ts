// The province economy and its ties. Phase 1: the data is built from a world's places, people and land,
// kept through a page's snapshot, and built for a world from before it.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

function fakeHost() {
  const files = new Map<string, string>();
  return {
    files,
    fs: {
      read: (p: string) => { if (!files.has(p)) throw new Error(`no file ${p}`); return files.get(p) as string; },
      write: (p: string, v: string) => void files.set(p, v),
      remove: (p: string) => { for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k); },
    },
    llm: { results: {} as any, request() {} },
  };
}
const call = (host: any, method: string, path: string, body?: any) => L.handleRoute({ method, path, body, query: {} }, host);

// What every province must hold, whatever its seed (the invariants of the concept's generation section).
function checkInvariants(st: any) {
  const e = st.econ;
  expect(e.v).toBe(1);
  const lords = st.people.filter((p: any) => p.role === "lord").map((p: any) => p.id);
  const nodeKinds = st.econ.nodes.map((n: any) => L.placeById(st, n.place).kind);
  // every settlement and stronghold is a node, once
  const want = st.places.filter((p: any) => L.ECON_KINDS.includes(p.kind)).map((p: any) => p.id).sort();
  expect(e.nodes.map((n: any) => n.place).sort()).toEqual(want);
  expect(nodeKinds).toContain("town");
  for (const n of e.nodes) {
    const kind = L.placeById(st, n.place).kind;
    if (kind === "village") expect(lords).toContain(n.liege);
    expect(n.pop).toBeGreaterThan(0);
    expect(n.tax).toBeGreaterThanOrEqual(0);
    expect(n.tax).toBeLessThanOrEqual(L.RULES.econ.taxMax);
    for (const g of Object.keys(n.stock)) expect(L.ECON_GOODS).toContain(g);
    for (const g of L.ECON_GOODS) {
      expect(n.price[g]).toBeGreaterThanOrEqual(L.RULES.econ.price.min);
      expect(n.price[g]).toBeLessThanOrEqual(L.RULES.econ.price.max);
    }
    for (const w of n.works) expect(L.ECON_WORKS).toContain(w);
    // every node is reached by at least one road that carries goods
    expect(e.links.some((l: any) => l.a === n.place || l.b === n.place)).toBe(true);
  }
  for (const id of lords) {
    expect(e.lords[id].person).toBe(id);
    expect(L.ECON_POLICIES).toContain(e.lords[id].policy);
    expect(L.placeById(st, e.lords[id].seat)).not.toBeNull();
  }
  for (const t of e.ties) expect(L.ECON_TIES).toContain(t.kind);
}

describe("the province economy, phase 1", () => {
  test("a new world has an economy that holds the invariants, on many seeds", () => {
    for (const seed of ["kingmaker", "a", "b", "c", "d", "e", "f", "g"]) {
      const { state: st } = L.newWorld({ seed, lang: "en" });
      checkInvariants(st);
      // a small record: about 4 KB a province was the concept's guess
      expect(JSON.stringify(st.econ).length).toBeLessThan(8000);
    }
  });

  test("the same seed gives the same economy", () => {
    const a = L.newWorld({ seed: "same", lang: "en" }).state.econ;
    const b = L.newWorld({ seed: "same", lang: "uk" }).state.econ;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  test("seed ties: villages and the town are bound to their liege, the lords are rivals, the guild has a pact", () => {
    const { state: st } = L.newWorld({ seed: "kingmaker", lang: "en" });
    const ties = st.econ.ties;
    for (const n of st.econ.nodes.filter((n: any) => L.placeById(st, n.place).kind === "village")) {
      expect(ties.some((t: any) => t.kind === "liege" && t.a === `place:${n.place}` && t.b === `lord:${n.liege}`)).toBe(true);
      expect(ties.some((t: any) => t.kind === "trade" && (t.a === `place:${n.place}` || t.b === `place:${n.place}`))).toBe(true);
    }
    expect(ties.filter((t: any) => t.kind === "rival")).toHaveLength(1);
    expect(ties.some((t: any) => t.kind === "pact" && t.a === "guild")).toBe(true);
  });

  test("a lord's policy follows their traits", () => {
    expect(L.lordPolicy({ traits: ["honest", "greedy"] })).toBe("greedy");
    expect(L.lordPolicy({ traits: ["kind", "proud"] })).toBe("generous");
    expect(L.lordPolicy({ traits: ["honest", "curious"] })).toBe("fair");
  });

  test("a price is need over stock, within its bounds", () => {
    const P = L.RULES.econ.price;
    expect(L.priceOf(10, 10 * P.targetDays)).toBe(1);
    expect(L.priceOf(10, 0)).toBe(P.max);
    expect(L.priceOf(10, 1e6)).toBe(P.min);
    expect(L.priceOf(0, 50)).toBe(P.min);
    expect(L.priceOf(0, 0)).toBe(1);
  });

  test("a world from before the economy gets the same one built when it moves", () => {
    const { state: fresh, grid } = L.newWorld({ seed: "old", lang: "en" });
    const old = JSON.parse(JSON.stringify(fresh));
    delete old.econ;
    L.advance(old, grid, 5);
    expect(JSON.stringify(old.econ)).toBe(JSON.stringify(fresh.econ));
  });

  test("a world from before the economy opens with one through the route", () => {
    const host = fakeHost();
    expect(call(host, "POST", "/land/saves", { seed: "route", lang: "en" }).status).toBe(201);
    const st = JSON.parse(host.files.get("saves/w1/state.json") as string);
    delete st.econ;
    host.files.set("saves/w1/state.json", JSON.stringify(st));
    const got = call(host, "GET", "/land/saves/w1").json;
    checkInvariants(got.state);
  });

  test("a page snapshot keeps the economy, clamps its numbers and cannot invent nodes or lords", () => {
    const { state: st, grid } = L.newWorld({ seed: "clamp", lang: "en" });
    // a snapshot of an older page, with no economy: the stored one stays
    const noEcon = JSON.parse(JSON.stringify(st));
    delete noEcon.econ;
    expect(JSON.stringify(L.mergeSnapshot(st, noEcon, grid).econ)).toBe(JSON.stringify(st.econ));
    // a snapshot that lies
    const raw = JSON.parse(JSON.stringify(st));
    const village = raw.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village");
    village.pop = 1e9;
    village.prosper = -50;
    village.tax = 0.9;
    village.stock.grain = -10;
    village.stock.gold = 5;
    village.price.grain = 99;
    village.works.push("castle", "mill");
    village.liege = "n99";
    raw.econ.nodes.push({ place: "p999", pop: 5 });
    raw.econ.nodes.push({ place: st.places.find((p: any) => p.kind === "ruins").id, pop: 5 });
    raw.econ.lords.n99 = { person: "n99", coin: 5 };
    const lordId = Object.keys(raw.econ.lords)[0];
    raw.econ.lords[lordId].coin = -5;
    raw.econ.lords[lordId].policy = "mad";
    raw.econ.ties.push({ a: "place:p999", b: "guild", kind: "trade", score: 5, since: 0 }, { a: "guild", b: "band", kind: "love", score: 5, since: 0 }, { a: "guild", b: "band", kind: "feud", score: 500, since: 1e9 });
    raw.econ.links = [];
    const e = L.mergeSnapshot(st, raw, grid).econ;
    const v = e.nodes.find((n: any) => n.place === village.place);
    expect(v.pop).toBe(5000);
    expect(v.prosper).toBe(0);
    expect(v.tax).toBe(L.RULES.econ.taxMax);
    expect(v.stock.grain).toBe(0);
    expect(v.stock.gold).toBeUndefined();
    expect(v.price.grain).toBe(L.RULES.econ.price.max);
    expect(v.works.filter((w: string) => w === "mill")).toHaveLength(1);
    expect(v.works).not.toContain("castle");
    expect(v.liege).toBeNull();
    expect(e.nodes.map((n: any) => n.place).sort()).toEqual(st.econ.nodes.map((n: any) => n.place).sort());
    expect(e.lords.n99).toBeUndefined();
    expect(e.lords[lordId].coin).toBe(0);
    expect(e.lords[lordId].policy).toBe("fair");
    expect(e.ties.some((t: any) => t.a === "place:p999" || t.kind === "love")).toBe(false);
    const feud = e.ties.find((t: any) => t.kind === "feud");
    expect(feud.score).toBe(100);
    expect(feud.since).toBe(st.clock.t);
    // the roads are the grid's, never the page's
    expect(e.links).toEqual(st.econ.links);
  });
});

// Phase 2: the economy's day. Fresh worlds live only the economy's days, so the numbers are the rules' own.
function liveEcon(seed: string, days: number) {
  const { state: st, grid } = L.newWorld({ seed, lang: "en" });
  const day0 = Math.floor(st.clock.t / 1440);
  for (let d = 1; d <= days; d++) { st.clock.t = (day0 + d) * 1440; L.econDay(st, grid); }
  return { st, grid, day0 };
}
describe("the economy's day", () => {
  const seeds = ["kingmaker", "a", "b", "c", "d", "e", "f", "g"];
  test("sixty days keep prices in bounds, stock whole and no node short of bread", () => {
    const P = L.RULES.econ.price;
    for (const seed of seeds) {
      const { st } = liveEcon(seed, 60);
      for (const n of st.econ.nodes) {
        for (const v of Object.values(n.price) as number[]) { expect(v).toBeGreaterThanOrEqual(P.min); expect(v).toBeLessThanOrEqual(P.max); }
        for (const v of Object.values(n.stock) as number[]) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThanOrEqual(0); }
        // the trade along the roads feeds every node: bread never sits at its dearest
        expect(n.price.grain).toBeLessThan(2);
        expect(n.stock.grain).toBeGreaterThan(0);
      }
      expect(JSON.stringify(st.econ).length).toBeLessThan(8000);
      checkInvariants(st);
    }
  });
  test("the same seed lives the same days", () => {
    expect(JSON.stringify(liveEcon("kingmaker", 30).st.econ)).toBe(JSON.stringify(liveEcon("kingmaker", 30).st.econ));
  });
  test("a day is lived once, and a long absence catches up at most catchUpDays", () => {
    const { st, grid, day0 } = liveEcon("kingmaker", 5);
    const once = JSON.stringify(st.econ);
    L.econDay(st, grid);
    expect(JSON.stringify(st.econ)).toBe(once);
    st.clock.t = (day0 + 500) * 1440;
    L.econDay(st, grid);
    expect(st.econ.day).toBe(day0 + 500);
    // only the last catchUpDays days are lived: the same as a world that had already seen the day before them
    const other = liveEcon("kingmaker", 5);
    other.st.econ.day = day0 + 500 - L.RULES.econ.catchUpDays;
    other.st.clock.t = (day0 + 500) * 1440;
    L.econDay(other.st, other.grid);
    expect(JSON.stringify(other.st.econ)).toBe(JSON.stringify(st.econ));
  });
  test("a node makes what its land gives and uses what its people eat", () => {
    const { state: st } = L.newWorld({ seed: "kingmaker", lang: "en" });
    const village = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village" && n.makes.some((m: any) => m.good === "grain"));
    const made = L.econMaking(village);
    expect(made.grain).toBeGreaterThan(0);
    const use = L.econUse(village, L.placeById(st, village.place), null);
    expect(use.grain).toBe(village.pop * L.RULES.econ.needs.grain);
  });
  test("a raided road end trades nothing that day and takes nothing in, and a lost caravan buys nothing", () => {
    const base = liveEcon("kingmaker", 10);
    const village = base.st.places.find((p: any) => p.kind === "village");
    const town = base.st.places.find((p: any) => p.kind === "town");
    const cv = L.econCaravan(base.st, town.id, village.id);
    expect(cv).toMatch(/^cv\d+$/);
    const run = (spoil: (st: any, t: number) => void) => {
      const { st, grid, day0 } = liveEcon("kingmaker", 10);
      st.clock.t = (day0 + 11) * 1440;
      const cart = st.econ.carts[cv as string];
      // yesterday's load on this road: drop what it brings the village, to see the village's own day
      if (cart) cart[cart.b === village.id ? "ab" : "ba"] = {};
      spoil(st, st.clock.t);
      const before = { ...st.econ.nodes.find((n: any) => n.place === village.id).stock };
      L.econDay(st, grid);
      return { st, before, after: st.econ.nodes.find((n: any) => n.place === village.id).stock };
    };
    const quiet = run(() => {});
    const burnt = run((st, t) => { st.places.find((p: any) => p.id === village.id).burnt = t + 1440; });
    const lost = run((st, t) => { (st.lost ||= {})[cv as string] = t + 1440; });
    // the village alone (no trade) ends the day the same whether it burnt or its caravan was lost
    expect(JSON.stringify(burnt.after)).toBe(JSON.stringify(lost.after));
    expect(JSON.stringify(quiet.after)).not.toBe(JSON.stringify(lost.after));
    // neither loads the caravan that day
    expect(lost.st.econ.carts[cv as string]).toBeUndefined();
    expect(burnt.st.econ.carts[cv as string]).toBeUndefined();
  });
});

// Phase 3: what the caravans carry, what the roads lose, and the lords' purses.
describe("caravans, tax and the lords' purses", () => {
  const seeds = ["kingmaker", "a", "b", "c", "d", "e", "f", "g"];
  test("what a road's caravan buys rides with it that day and reaches the other end the next", () => {
    const { st, grid, day0 } = liveEcon("kingmaker", 10);
    const t = st.clock.t;
    const [cv, cart] = Object.entries(st.econ.carts).find(([, c]: any) => Object.keys(c.ab).length || Object.keys(c.ba).length) as [string, any];
    expect(cart.day).toBe(day0 + 10);
    const cargo = L.econCargo(st, cv, t + 600);
    expect(cargo).not.toBeNull();
    // the caravan on the road shows it, and only on that day
    expect(L.econCargo(st, cv, t + 1440)).toBeNull();
    const v = L.travellers(st, grid).find((m: any) => m.id === cv);
    if (v) expect(v.cargo).toEqual(cargo);
    // the next day it is in the buyer's store: more there than in the same world whose cart came empty
    const [key, to] = Object.keys(cart.ab).length ? ["ab", cart.b] : ["ba", cart.a];
    const [g] = Object.entries(cart[key])[0] as [string, number];
    const empty = liveEcon("kingmaker", 10);
    empty.st.econ.carts[cv][key] = {};
    for (const w of [{ st, grid }, empty]) { w.st.clock.t = (day0 + 11) * 1440; L.econDay(w.st, w.grid); }
    const stockAt = (w: any) => w.st.econ.nodes.find((x: any) => x.place === to).stock[g] || 0;
    expect(stockAt({ st })).toBeGreaterThan(stockAt(empty));
    expect(st.econ.carts[cv]?.day ?? day0 + 11).toBe(day0 + 11);
  });
  test("a caravan waylaid on the road loses its load, and its end's price stays dearer than without the loss", () => {
    // a real attack in a headless world: a prowler on top of a laden caravan, the party far away
    const setup = () => {
      const { state: st, grid } = L.newWorld({ seed: "kingmaker", lang: "en" });
      const day0 = Math.floor(st.clock.t / 1440);
      for (let d = 1; d <= 10; d++) { st.clock.t = (day0 + d) * 1440; L.econDay(st, grid); }
      st.clock.t += 300;
      st.band.cooldown = 1e12;
      st.prowlers = [];
      const v = L.travellers(st, grid).find((m: any) => m.kind === "caravan" && m.cargo && m.moving);
      return { st, grid, v, day0 };
    };
    const hit = setup();
    expect(hit.v).toBeTruthy();
    const cart = JSON.parse(JSON.stringify(hit.st.econ.carts[hit.v.id]));
    const bound = Object.keys(cart.ab).length >= Object.keys(cart.ba).length ? { key: "ab", to: cart.b } : { key: "ba", to: cart.a };
    const good = Object.entries(cart[bound.key]).sort((a: any, b: any) => b[1] - a[1])[0][0];
    const at = [Math.round(hit.v.at[0]), Math.round(hit.v.at[1])];
    hit.st.party.at = [at[0] > 30 ? 2 : 60, at[1] > 20 ? 2 : 36];
    hit.st.prowlers = [{ id: "w1", foe: { kind: "beasts", family: "wolves", strength: 3 }, count: 2, at, home: at, path: [], leg: 0, wait: 1e8, cd: 0, until: 1e8 }];
    const t0 = hit.st.clock.t;
    while (hit.st.clock.t < t0 + 30 && !hit.st.pause) L.advance(hit.st, hit.grid, 5);
    expect(hit.st.lost[hit.v.id]).toBeGreaterThan(hit.st.clock.t);
    // the load is gone, and the place it was bound for hears of it
    expect(L.econCargo(hit.st, hit.v.id, hit.st.clock.t)).toBeNull();
    expect(hit.st.econ.facts.some((f: any) => f.k === "caravan_lost" && [cart.a, cart.b].includes(f.place))).toBe(true);
    // the same world with the caravan left alone
    const calm = setup();
    const price = (st: any, grid: any, day0: number) => {
      for (let d = 11; d <= 13; d++) { st.clock.t = (day0 + d) * 1440; L.econDay(st, grid); }
      const n = st.econ.nodes.find((x: any) => x.place === bound.to);
      return { price: n.price[good], stock: n.stock[good] || 0 };
    };
    const lostEnd = price(hit.st, hit.grid, hit.day0), calmEnd = price(calm.st, calm.grid, calm.day0);
    expect(lostEnd.stock).toBeLessThan(calmEnd.stock);
    expect(lostEnd.price).toBeGreaterThan(calmEnd.price);
  });
  test("every week the villages and the town pay their liege, and the lords pay their garrisons", () => {
    const { st, grid, day0 } = liveEcon("kingmaker", 1);
    const E = L.RULES.econ;
    // run up to the day before a week's end
    let d = 1;
    while ((day0 + d + 1) % E.week !== 0) { d++; st.clock.t = (day0 + d) * 1440; L.econDay(st, grid); }
    const village = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village" && n.liege);
    village.sold = 100;
    village.owes = 0;
    village.price.grain = 1;
    const purse = st.econ.lords[village.liege];
    const coin = purse.coin, men = purse.garrison;
    st.clock.t = (day0 + d + 1) * 1440;
    L.econDay(st, grid);
    expect(village.sold).toBe(0);
    // the lord got the village's share (and maybe others'), paid the men and kept them all
    const paidIn = Math.floor(100 * village.tax + 0.0001);
    expect(paidIn).toBeGreaterThan(0);
    expect(purse.coin + men * E.wage).toBeGreaterThanOrEqual(coin + paidIn - 0.01);
    expect(purse.garrison).toBe(men);
  });
  test("a hungry village pays half and owes the rest; an unpaid garrison melts and order falls", () => {
    const { st, grid, day0 } = liveEcon("kingmaker", 1);
    const E = L.RULES.econ;
    let d = 1;
    while ((day0 + d + 1) % E.week !== 0) { d++; st.clock.t = (day0 + d) * 1440; L.econDay(st, grid); }
    const village = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village" && n.liege && n.tax > 0);
    const purse = st.econ.lords[village.liege];
    const seat = st.econ.nodes.find((n: any) => n.place === purse.seat);
    // nothing else comes in this week
    for (const n of st.econ.nodes) { n.sold = 0; n.owes = 0; }
    village.owes = 8;
    village.price.grain = 2.5;
    purse.coin = 0;
    purse.garrison = 12;
    const order = { seat: seat.order, village: village.order };
    st.clock.t = (day0 + d + 1) * 1440;
    L.econDay(st, grid);
    // half of 8 came in, the rest is still owed
    expect(village.owes).toBe(4);
    // the lord could pay 4 coins of wages; the rest of the men left, never below the floor
    expect(purse.garrison).toBe(Math.max(E.garrisonMin, Math.floor(4 / E.wage)));
    expect(purse.coin).toBe(0);
    // the day's drift (phase 6) may move order by a step either way on top of the week's fall
    expect(Math.abs(seat.order - Math.max(0, order.seat - E.unpaidOrder))).toBeLessThanOrEqual(E.drift.step);
    expect(Math.abs(village.order - Math.max(0, order.village - E.unpaidOrder))).toBeLessThanOrEqual(E.drift.step);
  });
  test("eighty-four days keep the lords' purses whole, the garrisons in range and the seats fed", () => {
    const E = L.RULES.econ;
    for (const seed of seeds) {
      const { st } = liveEcon(seed, 84);
      for (const purse of Object.values(st.econ.lords) as any[]) {
        expect(Number.isFinite(purse.coin)).toBe(true);
        expect(purse.coin).toBeGreaterThan(0);
        expect(purse.garrison).toBeGreaterThanOrEqual(E.garrisonMin);
        expect(purse.garrison).toBeLessThanOrEqual(E.garrison.fortress[1]);
      }
      for (const n of st.econ.nodes) {
        expect(n.price.grain).toBeLessThan(2);
        expect(n.owes).toBeLessThan(10);
      }
      expect(JSON.stringify(st.econ).length).toBeLessThan(9000);
      checkInvariants(st);
    }
  });
  test("a page snapshot keeps the carts and the week's sales, clamped, and cannot invent a cart", () => {
    const { st, grid } = liveEcon("kingmaker", 10);
    const raw = JSON.parse(JSON.stringify(st));
    const [cv] = Object.keys(raw.econ.carts);
    raw.econ.carts.cv999 = { day: 1, a: "nowhere", b: raw.econ.carts[cv].b, ab: { grain: 5 }, ba: {} };
    raw.econ.carts[cv].ab = { grain: 1e9, dragons: 3 };
    raw.econ.nodes[0].sold = -5;
    raw.econ.lords[Object.keys(raw.econ.lords)[0]].coin = 12.345;
    const merged: any = L.mergeSnapshot(st, raw, grid);
    expect(merged.econ.carts.cv999).toBeUndefined();
    expect(merged.econ.carts[cv].ab.grain).toBeLessThanOrEqual(2 * L.RULES.econ.haul);
    expect(merged.econ.carts[cv].ab.dragons).toBeUndefined();
    expect(merged.econ.nodes[0].sold).toBe(0);
    expect(merged.econ.lords[Object.keys(raw.econ.lords)[0]].coin).toBe(12.345);
  });
  test("the same seed lives the same weeks", () => {
    expect(JSON.stringify(liveEcon("b", 30).st.econ)).toBe(JSON.stringify(liveEcon("b", 30).st.econ));
  });
});
