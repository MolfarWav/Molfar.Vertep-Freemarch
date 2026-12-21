// Generated provinces: a province spec builds a province from the same code as today's, by archetype
// and seed, and starts it lived in (the economy's and the DM's warm-up). The invariants are the concept's ("Generation
// from the skeleton"): every village has a lord who exists, every node is on the road net, no node goes without grain for
// more than three days after the warm-up, the nodes' households meet the record's, and the same seed gives the same province.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as D from "../plugins/dm/plugin.js";

const ARCHES = L.ECON_ARCHETYPES as string[];
const kinds = (st: any, k: string) => st.places.filter((p: any) => p.kind === k);

function connected(st: any) {
  const nodes = st.econ.nodes.map((n: any) => n.place);
  const adj = new Map<string, string[]>(nodes.map((n: string) => [n, []]));
  for (const l of st.econ.links) { adj.get(l.a)?.push(l.b); adj.get(l.b)?.push(l.a); }
  const seen = new Set([nodes[0]]);
  const todo = [nodes[0]];
  while (todo.length) for (const x of adj.get(todo.pop()) || []) if (!seen.has(x)) { seen.add(x); todo.push(x); }
  return nodes.filter((n: string) => !seen.has(n));
}

function checkProvince(st: any, grid: any) {
  const lords = st.people.filter((p: any) => p.role === "lord");
  // a lord for every castle and fortress, seated there
  expect(lords.length).toBe(kinds(st, "castle").length + kinds(st, "fortress").length);
  for (const l of lords) expect(["castle", "fortress"]).toContain(L.placeById(st, l.place).kind);
  // every village has a head whose lord exists, and its node names the same lord
  for (const v of kinds(st, "village")) {
    const head = st.people.find((p: any) => p.role === "head" && p.place === v.id);
    const tie = head.ties.find((t: any) => t.kind === "vassal");
    expect(lords.some((l: any) => l.id === tie.to)).toBe(true);
    expect(L.econNode(st, v.id).liege).toBe(tie.to);
  }
  // every town has a liege lord who exists
  for (const t of kinds(st, "town")) expect(lords.some((l: any) => l.id === L.econNode(st, t.id).liege)).toBe(true);
  // every node is reachable over the roads that carry goods, and each such road has its caravan
  expect(connected(st)).toEqual([]);
  for (const l of st.econ.links) expect(L.econCaravan(st, l.a, l.b)).toMatch(/^cv\d+$/);
  // the DM's starting state is one a snapshot keeps
  const kept = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
  expect(kept.dm).toEqual(st.dm);
  expect(kept.econ.ties).toEqual(st.econ.ties);
}

// Days of the economy and the DM after the start, with no party: no node may lack grain for more than three days running.
function hungerRun(st: any, grid: any, days: number) {
  const zero: Record<string, number> = {};
  let worst = 0;
  for (let d = 0; d < days; d++) {
    st.clock.t = d * 1440;
    L.econDay(st, grid);
    L.dmDay(st, grid);
    for (const n of st.econ.nodes) {
      zero[n.place] = (n.stock.grain || 0) <= 0 ? (zero[n.place] || 0) + 1 : 0;
      worst = Math.max(worst, zero[n.place]);
    }
  }
  return worst;
}

describe("province generation", () => {
  test("no spec is today's province: one town, one castle, four villages, one fortress, no warm-up", () => {
    const { state: st } = L.newWorld({ seed: "legacy" });
    expect([1, 1, 4, 1]).toEqual(["town", "castle", "village", "fortress"].map((k) => kinds(st, k).length));
    expect(st.province.spec).toBeUndefined();
    expect(st.dm.fronts).toEqual([]);
    const lords = st.people.filter((p: any) => p.role === "lord");
    expect(lords.map((l: any) => l.ties.map((t: any) => t.kind))).toEqual([["rival"], ["rival"]]);
  }, 60_000);

  test("20 seeds of every archetype give valid provinces", () => {
    for (const a of ARCHES) for (let i = 0; i < 20; i++) {
      const { state: st, grid } = L.newWorld({ seed: `gen${i}`, province: { id: "v01", archetype: a } });
      expect(st.province.spec.archetype).toBe(a);
      const P = L.RULES.prov;
      const c = st.province.spec.counts;
      for (const [k, kind] of [["towns", "town"], ["castles", "castle"], ["villages", "village"], ["fortresses", "fortress"]]) {
        const n = kinds(st, kind).length;
        expect(n).toBe(c[k]);
        expect(n).toBeGreaterThanOrEqual(P.min[k]);
        expect(n).toBeLessThanOrEqual(Math.max(P.counts[a][k][1], k === "villages" ? P.max.villages : 0));
      }
      // the land feeds its strongholds and towns
      expect(c.villages).toBeGreaterThanOrEqual(P.feed * (c.castles + c.fortresses) + P.feedTown * (c.towns - 1));
      checkProvince(st, grid);
    }
  }, 60_000);

  test("no node goes without grain for more than three days after the warm-up", () => {
    for (const a of ARCHES) for (let i = 0; i < 10; i++) {
      const { state: st, grid } = L.newWorld({ seed: `hunger${i}`, province: { id: "v02", archetype: a } });
      expect(hungerRun(st, grid, 40)).toBeLessThanOrEqual(3);
    }
  }, 60_000);

  test("the same seed gives the same province; another id another one", () => {
    const one = L.newWorld({ seed: "w", province: { id: "v03", archetype: "mining" } });
    const two = L.newWorld({ seed: "w", province: { id: "v03", archetype: "mining" } });
    expect(JSON.stringify(two)).toBe(JSON.stringify(one));
    const other = L.newWorld({ seed: "w", province: { id: "v04", archetype: "mining" } });
    expect(other.state.seed).not.toBe(one.state.seed);
    expect(JSON.stringify(other.grid.rows)).not.toBe(JSON.stringify(one.grid.rows));
  }, 60_000);

  test("counts and households come from the record, clamped to what the grid holds", () => {
    const { state: st, grid } = L.newWorld({ seed: "rec", province: { id: "v05", archetype: "border", towns: 2, castles: 2, villages: 30, fortresses: 0, pop: 900 } });
    expect(st.province.spec.counts).toEqual({ towns: 2, castles: 2, villages: L.RULES.prov.max.villages, fortresses: 0 });
    const pop = st.econ.nodes.reduce((s: number, n: any) => s + n.pop, 0);
    expect(Math.abs(pop - 900)).toBeLessThanOrEqual(st.econ.nodes.length);
    checkProvince(st, grid);
    // no lord at all is not a province: a castle is added
    expect(L.cleanProvSpec({ castles: 0, fortresses: 0 }, "x")!.counts.castles).toBe(1);
  }, 60_000);

  test("the archetype leans the province: a wild band is stronger, a border lord keeps more men", () => {
    const wild = L.newWorld({ seed: "lean", province: { id: "v06", archetype: "wild", warm: 0 } }).state;
    const plain = L.newWorld({ seed: "lean", province: { id: "v06", archetype: "trade_crossing", warm: 0 } }).state;
    expect(wild.band.base - L.RULES.prov.lean.wild.band[0]).toBeGreaterThanOrEqual(5);
    expect(wild.band.baseSize).toBeGreaterThanOrEqual(6 + L.RULES.prov.lean.wild.band[1]);
    expect(plain.band.base).toBeLessThanOrEqual(7);
    // a trade crossing lays roads between neighbouring villages as well (where two lie close enough)
    let between = 0;
    for (let i = 0; i < 10; i++) {
      const st = L.newWorld({ seed: `cross${i}`, province: { id: "v06", archetype: "trade_crossing", warm: 0 } }).state;
      between += L.settleLinks(st.places, st.province.spec).filter(([a, b]: any) => a.kind === "village" && b.kind === "village").length;
    }
    expect(between).toBeGreaterThan(5);
  }, 60_000);

  test("the warm-up starts the DM: fronts under way or rumours of the days before, and the clock back at the start", () => {
    let fronts = 0, facts = 0;
    for (let i = 0; i < 10; i++) {
      const { state: st } = L.newWorld({ seed: `dm${i}`, province: { id: "v07", archetype: "border" } });
      expect(st.clock.t).toBe(0);
      expect(st.econ.day).toBe(-1);
      fronts += st.dm.fronts.length;
      facts += st.dm.facts.length;
      for (const f of st.dm.facts) expect(f.t).toBe(0); // kept as the start, as a snapshot would
    }
    expect(fronts).toBeGreaterThan(0);
    expect(facts).toBeGreaterThan(0);
    // no warm-up asked: an empty DM, as today's province has
    expect(L.newWorld({ seed: "dm0", province: { id: "v07", archetype: "border", warm: 0 } }).state.dm.fronts).toEqual([]);
  }, 60_000);

  test("the world book carries each place's economy, as the code runs it", () => {
    const { state: st } = L.newWorld({ seed: "book", province: { id: "v09", archetype: "trade_crossing" } });
    const book = D.seedBook(null, st, {});
    for (const p of st.places.filter((x: any) => ["town", "village", "castle", "fortress"].includes(x.kind))) {
      const rec = book.records[p.id];
      const node = L.econNode(st, p.id);
      expect(rec.econ.pop).toBe(node.pop);
      expect(rec.econ.liege).toBe(node.liege);
      expect(rec.text).toContain(`${node.pop} households`);
      expect(rec.text.length).toBeLessThanOrEqual(D.RECORD_TEXT);
    }
    // a second town is a market town, not the guild's
    const other = st.places.find((x: any) => x.kind === "town" && x.id !== st.guild.place);
    expect(book.records[other.id].text.startsWith("a market town")).toBe(true);
  }, 60_000);

  test("the new-world route takes a province spec", () => {
    const files = new Map<string, string>();
    const host: any = { fs: { read: (p: string) => { if (!files.has(p)) throw new Error("no"); return files.get(p); }, write: (p: string, v: string) => void files.set(p, v), remove: () => {} }, llm: { results: {}, request() {} } };
    const res: any = L.handleRoute({ method: "POST", path: "/land/saves", body: { id: "w1", seed: "route", province: { id: "v08", archetype: "breadbasket" } }, query: {} }, host);
    expect(res.status).toBe(201);
    expect(res.json.state.province.spec.archetype).toBe("breadbasket");
    expect(kinds(res.json.state, "village").length).toBeGreaterThanOrEqual(6);
  }, 60_000);
});
