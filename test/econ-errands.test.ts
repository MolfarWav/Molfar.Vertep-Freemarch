// The province economy, phase 6: its facts travel as the DM's and reach talk; troubles and moods follow
// how a place lives; the guild posts errands from shortages and debts.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";
import * as D from "../plugins/dm/plugin.js";

const E = L.RULES.econ;
function world(seed = "errands") {
  const { state: st, grid } = L.newWorld({ seed, lang: "en" });
  return { st, grid };
}
const nodeOf = (st: any, kind: string) => st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === kind);
const words = { places: {}, people: {} } as any;

describe("economy facts travel as the DM's", () => {
  test("a shortage becomes a DM fact with its good, told at the gate and written in the chronicle", () => {
    const { st, grid } = world();
    const v = nodeOf(st, "village");
    const place = L.placeById(st, v.place);
    place.found = true;
    for (const p of st.places) p.found = true;
    v.price.grain = E.hungry + 0.5;
    v.stock.grain = 0;
    const day = Math.floor(st.clock.t / 1440);
    st.clock.t = (day + 1) * 1440;
    L.econDay(st, grid);
    const f = (st.dm.facts || []).find((x: any) => L.FACT_KINDS.includes(x.k) && ["shortage", "glut"].includes(x.k) && x.where === v.place);
    expect(f).toBeTruthy();
    expect(L.RULES.econ.rumour[f.k]).toBe("local");
    // the chronicle has a line for every economy kind, in both languages
    for (const k of ["shortage", "glut", "tax_raise", "caravan_lost", "prosper", "relief", "extort", "pact"]) {
      expect(D.plainLine(st, words, { ...f, k }, "en")).not.toBe("");
      expect(D.plainLine(st, words, { ...f, k }, "uk")).not.toBe("");
    }
    // the gate's rumours speak every economy kind
    for (const k of ["shortage", "glut", "tax_raise", "caravan_lost", "prosper", "relief", "extort", "pact"]) {
      const [en] = V.plainRumours([{ k, place: "Oakford", who: "", good: "salt" }], "en");
      const [uk] = V.plainRumours([{ k, place: "Oakford", who: "", good: "salt" }], "uk");
      expect(en.length).toBeGreaterThan(10);
      expect(uk.length).toBeGreaterThan(10);
    }
  });
  test("the same kind of fact of the same place is not told again within the gap", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    L.ensureDm(st);
    const first = L.econRumour(st, { t: st.clock.t, k: "shortage", place: v.place, good: "salt" });
    expect(first).toBeTruthy();
    expect(L.econRumour(st, { t: st.clock.t + 1440, k: "shortage", place: v.place, good: "salt" })).toBeNull();
    expect(L.econRumour(st, { t: st.clock.t + (E.rumourGap + 1) * 1440, k: "shortage", place: v.place, good: "salt" })).toBeTruthy();
  });
});

describe("how a place lives colours its people", () => {
  test("states of a place: hungry, debt, unrest, rich", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    v.hungry = true;
    v.owes = 5;
    v.order = 10;
    expect(L.econPlaceStates(st, v.place)).toEqual(expect.arrayContaining(["hungry", "debt", "unrest"]));
    v.hungry = false;
    v.owes = 0;
    v.tax = 0;
    v.order = 80;
    v.prosper = 90;
    expect(L.econPlaceStates(st, v.place)).toEqual(["rich"]);
    expect(L.econPlaceStates(st, "p999")).toEqual([]);
  });
  test("a talk opens cooler where bread is short, warmer where the place is rich", () => {
    const { st } = world();
    const p = st.people.find((x: any) => x.place && L.econNode(st, x.place) && x.role !== "lord");
    expect(p).toBeTruthy();
    const node = L.econNode(st, p.place);
    node.hungry = false; node.owes = 0; node.tax = 0; node.order = 60; node.prosper = 50;
    const plain = L.vibeStart(st, p.id);
    node.hungry = true;
    expect(L.vibeStart(st, p.id)).toBeLessThan(plain);
    node.hungry = false;
    node.prosper = 95;
    expect(L.vibeStart(st, p.id)).toBeGreaterThanOrEqual(plain);
  });
  test("a talk knows how the place lives, in one line", () => {
    const { st } = world();
    const v = nodeOf(st, "village");
    v.hungry = true;
    v.tax = 0.2;
    const line = V.econLine(st, v.place);
    expect(line).toContain("bread is short");
    expect(line).toContain("tax");
    v.hungry = false; v.tax = 0; v.owes = 0; v.order = 60;
    for (const g of Object.keys(v.price)) v.price[g] = 1;
    expect(V.econLine(st, v.place)).toBe("");
  });
  test("where bread is short, the troubles of hunger come up more often", () => {
    const tags = ["grain", "mill", "flour", "hens", "coins", "oven", "sheep", "barley", "nets"];
    const { st } = world();
    const v = nodeOf(st, "village");
    v.hungry = false; v.owes = 0; v.tax = 0; v.order = 60; v.prosper = 50;
    const count = () => {
      let n = 0;
      for (let i = 0; i < 300; i++) if (tags.includes(L.pickTrouble(st, v.place, `x${i}`, 0, "farmer", []).id)) n++;
      return n;
    };
    const calm = count();
    v.hungry = true;
    const hungry = count();
    expect(hungry).toBeGreaterThan(calm * 1.5);
  });
});

describe("errands from the flows", () => {
  function boardWorld(seed = "haul") {
    const { st, grid } = world(seed);
    for (const p of st.places) p.found = true;
    const town = L.placeById(st, st.guild.place);
    const home = L.econNode(st, town.id);
    for (const n of st.econ.nodes) { n.hungry = false; n.owes = 0; for (const g of Object.keys(n.price)) n.price[g] = 1; }
    const v = st.econ.nodes.find((n: any) => L.placeById(st, n.place).kind === "village");
    v.price.salt = 2.5;
    home.price.salt = 0.9;
    st.guild.board = [];
    st.guild.nextPostDay = 0;
    st.guild.quietReason = null;
    return { st, grid, v, home };
  }
  test("a place short of a good the town sells cheaper asks for a haul; a village in debt asks for its dues", () => {
    let haul: any = null, tax: any = null, st0: any = null;
    for (let i = 0; i < 20 && !(haul && tax); i++) {
      const { st, grid, v } = boardWorld(`haul${i}`);
      v.owes = E.errand.tax.min + 3;
      st.clock.t = (Math.floor(st.clock.t / 1440) + i) * 1440 + 600;
      st.guild.nextPostDay = 0;
      L.refillBoard(st, grid);
      st0 = st;
      haul = haul || st.guild.board.find((c: any) => c.kind === "haul");
      tax = tax || st.guild.board.find((c: any) => c.kind === "tax");
    }
    expect(haul).toBeTruthy();
    expect(L.ECON_GOODS).toContain(haul.good);
    expect(haul.need).toBeGreaterThanOrEqual(E.errand.haul.need[0]);
    expect(tax).toBeTruthy();
    expect(typeof tax.lord).toBe("string");
    expect(L.contractText(st0, haul, "en")).toContain("lots");
    expect(L.contractText(st0, tax, "uk").length).toBeGreaterThan(10);
  });
  test("lots sold where the haul asks for them close it; the dues go to the lord", () => {
    const { st, v } = boardWorld();
    const place = L.placeById(st, v.place);
    st.party.at = [place.x, place.y];
    st.party.path = [];
    st.party.dest = null;
    st.pause = null;
    st.seq += 1;
    const c = { id: `c${st.seq}`, kind: "haul", target: v.place, rank: "F", reward: 20, due: st.clock.t + 5 * 1440, taken: true, done: false, good: "salt", need: 2, pay: { kind: "coins", coins: 20 } };
    st.guild.board.push(c);
    st.party.active.push(c.id);
    st.party.cargo = { cart: false, lots: { salt: 3 } };
    v.needs.salt = 50;
    v.stock.salt = 0;
    const one = L.tradeLots(st, v.place, "salt", 1, "sell");
    expect(one.ok).toBe(true);
    expect(c.got).toBe(1);
    expect(c.done).toBe(false);
    const events: any[] = [];
    L.econErrandAt(st, events, c, place);
    expect(c.done).toBe(true);
    expect(st.party.cargo.lots.salt).toBe(1);
    // dues: half while bread is dear
    st.seq += 1;
    v.owes = 10;
    v.hungry = true;
    const lord = v.liege || Object.keys(st.econ.lords)[0];
    v.liege = lord;
    const coin = st.econ.lords[lord].coin;
    const t = { id: `c${st.seq}`, kind: "tax", target: v.place, rank: "F", reward: 10, due: st.clock.t + 5 * 1440, taken: true, done: false, lord, pay: { kind: "coins", coins: 10 } };
    st.guild.board.push(t);
    L.econErrandAt(st, events, t, place);
    expect(t.done).toBe(true);
    expect(v.owes).toBe(5);
    expect(st.econ.lords[lord].coin).toBeCloseTo(coin + 5, 5);
    expect(events.some((e) => e.k === "taxcollected")).toBe(true);
  });
  test("a haul and a tax errand survive a save, cleaned", () => {
    const { st, grid, v } = boardWorld();
    const lord = Object.keys(st.econ.lords)[0];
    st.guild.board = [
      { id: "c900", kind: "haul", target: v.place, rank: "F", reward: 20, due: st.clock.t + 1440, taken: true, done: false, good: "salt", need: 2, got: 1, pay: { kind: "coins", coins: 20 } },
      { id: "c901", kind: "tax", target: v.place, rank: "F", reward: 10, due: st.clock.t + 1440, taken: false, done: false, lord, pay: { kind: "coins", coins: 10 } },
      { id: "c902", kind: "haul", target: v.place, rank: "F", reward: 20, due: st.clock.t + 1440, taken: false, done: false, good: "gold", need: 2, pay: { kind: "coins", coins: 20 } },
    ];
    const back = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    const kinds = back.guild.board.map((c: any) => c.id);
    expect(kinds).toEqual(["c900", "c901"]);
    expect(back.guild.board[0]).toMatchObject({ good: "salt", need: 2, got: 1 });
    expect(back.guild.board[1].lord).toBe(lord);
  });
});
