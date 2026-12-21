// A province's danger, 1 to 10: set in the world record, read by the drawn province for its lairs,
// prowlers and band. A province with no danger keeps today's numbers.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const worlds = ["a", "b", "c"].map((s) => L.makeWorld(s, { provinces: 40 }, "en"));
const drawn = (world: any, rec: any, danger?: number) => {
  const d = L.drawSpecOf(world, rec.id, null)!;
  return L.newWorld({ seed: `${world.seed}|${rec.id}`, province: d.province, races: d.races, seat: d.seat, capital: d.capital, ...(danger !== undefined ? { danger } : { danger: d.danger }) }).state;
};

describe("danger in the world record", () => {
  test("every province has a danger of 1 to 10, and they differ", () => {
    for (const w of worlds) {
      const ds = w.provinces.map((p: any) => p.danger);
      expect(ds.every((d: number) => Number.isInteger(d) && d >= 1 && d <= 10)).toBe(true);
      expect(new Set(ds).size).toBeGreaterThan(4);
    }
  });
  test("a poor, lawless province is more dangerous than a rich, orderly one of the same kind", () => {
    const base = { id: "v01", archetype: "border", climate: "temperate" };
    expect(L.provinceDanger("x", { ...base, wealth: 30, order: 30 })).toBeGreaterThan(L.provinceDanger("x", { ...base, wealth: 70, order: 70 }));
    expect(L.provinceDanger("x", { ...base, wealth: 50, order: 50, climate: "lava" })).toBeGreaterThan(L.provinceDanger("x", { ...base, wealth: 50, order: 50, archetype: "breadbasket" }));
  });
  test("the start code picks is no harder than before danger; one the player picks keeps its own", () => {
    for (const w of worlds) expect(L.provinceOf(w, w.start)!.danger).toBeLessThanOrEqual(L.RULES.provDanger.plain);
    const w = worlds[0];
    const hard = w.provinces.find((p: any) => p.danger > L.RULES.provDanger.plain && !p.capital)!;
    const picked = L.makeWorld("a", { provinces: 40, start: hard.id }, "en");
    expect(L.provinceOf(picked, hard.id)!.danger).toBe(hard.danger);
  });
  test("danger draws on its own stream: the rest of the world is as before", () => {
    const w = worlds[0];
    const strip = (x: any) => JSON.stringify({ ...x, provinces: x.provinces.map(({ danger, ...p }: any) => p) });
    expect(strip(L.makeWorld("a", { provinces: 40 }, "en"))).toBe(strip(w));
  });
});

describe("danger in a drawn province", () => {
  const w = worlds[0];
  const rec = w.provinces[0];
  test("more danger: more lairs, harder lairs, a higher rank cap, more prowlers", () => {
    const calm = drawn(w, rec, 1);
    const deadly = drawn(w, rec, 10);
    expect(calm.province.danger).toBe(1);
    expect(deadly.lairs.length).toBeGreaterThan(calm.lairs.length);
    const mean = (st: any) => st.lairs.reduce((n: number, l: any) => n + l.foe.strength, 0) / st.lairs.length;
    expect(mean(deadly)).toBeGreaterThan(mean(calm));
    expect(L.lairRankCap(deadly)).toBeGreaterThan(L.lairRankCap(calm));
    expect(Math.max(...deadly.lairs.map((l: any) => l.ri))).toBeGreaterThan(L.RULES.lairs.maxRank);
    expect(L.prowlerMax(deadly)).toBeGreaterThan(L.prowlerMax(calm));
    expect(deadly.band.strength).toBeGreaterThanOrEqual(calm.band.strength);
  });
  test("at the plain danger a province is as before; with none it is exactly as before", () => {
    const plain = drawn(w, rec, L.RULES.provDanger.plain);
    expect(plain.lairs.length).toBe(L.RULES.lairs.count);
    expect(L.lairRankCap(plain)).toBe(L.RULES.lairs.maxRank);
    expect(L.prowlerMax(plain)).toBe(L.RULES.prowlers.max);
    const old = L.newWorld({ seed: "plain" }).state;
    expect(old.province.danger).toBeUndefined();
    expect(old.lairs.length).toBe(L.RULES.lairs.count);
    expect(L.lairRankCap(old)).toBe(L.RULES.lairs.maxRank);
  });
  test("a page snapshot keeps lairs above rank C", () => {
    const st = drawn(w, rec, 10);
    const grid = (() => { const d = L.drawSpecOf(w, rec.id, null)!; return L.newWorld({ seed: `${w.seed}|${rec.id}`, province: d.province, races: d.races, seat: d.seat, capital: d.capital, danger: 10 }).grid; })();
    const merged = L.mergeSnapshot(st, JSON.parse(JSON.stringify(st)), grid);
    expect(merged.lairs.map((l: any) => l.ri)).toEqual(st.lairs.map((l: any) => l.ri));
    expect(merged.province.danger).toBe(10);
  });
  test("the province drawn on a crossing takes its record's danger", () => {
    const d = L.drawSpecOf(w, w.start, null)!;
    const st = L.newWorld({ seed: w.seed, province: d.province, races: d.races, seat: d.seat, capital: d.capital, danger: d.danger }).state;
    const to = L.provinceOf(w, w.start)!.neighbours[0];
    const r = L.drawProvince(w, to, st)!;
    expect(r.part.province.danger).toBe(L.provinceOf(w, to)!.danger);
  });
});

// Stage 2: danger moves. Attacks add heat, clear-outs take it away, heat fades by the day, the economy's
// slumps and booms past its rest count, and spawning follows the number.
describe("danger moves", () => {
  const w = worlds[0];
  const rec = w.provinces.find((p: any) => p.danger >= 4 && p.danger <= 6)!;
  const world = (danger: number) => {
    const d = L.drawSpecOf(w, rec.id, null)!;
    return L.newWorld({ seed: `${w.seed}|${rec.id}`, province: d.province, races: d.races, seat: d.seat, capital: d.capital, danger });
  };
  const H = L.RULES.provDanger.heat;
  test("raids and attacks raise it bit by bit; clear-outs lower it; heat stays within its bounds", () => {
    const st: any = world(5).state;
    L.settleDanger(st);
    for (let i = 0; i < 4; i++) L.stirDanger(st, "raid");
    expect(st.province.heat).toBeCloseTo(4 * H.raid, 5);
    expect(st.province.danger).toBe(Math.round(5 + 4 * H.raid));
    for (let i = 0; i < 40; i++) L.stirDanger(st, "burn");
    expect(st.province.heat).toBe(H.max);
    expect(st.province.danger).toBe(5 + H.max);
    for (let i = 0; i < 40; i++) L.stirDanger(st, "lairdone");
    expect(st.province.heat).toBe(-H.max);
    expect(st.province.danger).toBe(5 - H.max);
    expect(st.province.danger0).toBe(5);
  });
  test("heat fades by the day, and danger goes back to the province's own", () => {
    const st: any = world(5).state;
    for (let i = 0; i < 10; i++) L.stirDanger(st, "burn");
    expect(st.province.danger).toBe(8);
    for (let day = 0; day < 120; day++) L.dangerDay(st);
    expect(st.province.heat ?? 0).toBeLessThan(0.05);
    expect(st.province.danger).toBe(5);
  });
  test("the economy counts past both its first day and its rest point, and not between them", () => {
    const st: any = world(5).state;
    L.settleDanger(st);
    const e0 = st.province.econ0;
    const R = L.RULES.econ.drift;
    const setAll = (p: number, o: number) => st.econ.nodes.forEach((n: any) => { n.prosper = p; n.order = o; });
    // between the first day's means and the rest: no step
    setAll((e0.p + R.prosper.base) / 2, (e0.o + R.order.base) / 2);
    expect(L.settleDanger(st)).toBe(5);
    // a slump well below both: more dangerous; a boom well above both: calmer
    const low = (base: number, start: number, by: number) => Math.min(base, start) - by;
    setAll(low(R.prosper.base, e0.p, 2 * L.RULES.provDanger.econ.prosper), low(R.order.base, e0.o, 0));
    expect(L.settleDanger(st)).toBe(7);
    setAll(Math.max(R.prosper.base, e0.p) + L.RULES.provDanger.econ.prosper, Math.max(R.order.base, e0.o) + L.RULES.provDanger.econ.order);
    expect(L.settleDanger(st)).toBe(3);
  });
  test("a province with no danger is left alone by all of it", () => {
    const st: any = L.newWorld({ seed: "plain" }).state;
    L.stirDanger(st, "raid");
    L.dangerDay(st);
    expect(st.province.danger).toBeUndefined();
    expect(st.province.heat).toBeUndefined();
    expect(L.spawnRate(st)).toBe(1);
  });
  test("spawning follows danger: as before at plain, faster when dangerous, slower when calm", () => {
    expect(L.spawnRate(world(L.RULES.provDanger.plain).state)).toBe(1);
    expect(L.spawnRate(world(10).state)).toBeGreaterThan(1.5);
    expect(L.spawnRate(world(1).state)).toBeLessThan(1);
    // a lair falls in each: the dangerous province grows it back sooner
    const next = (d: number) => {
      const { state: st, grid } = world(d) as any;
      st.lairs.pop();
      st.province.danger = d;
      L.advance(st, grid, 1440, {});
      if (st.pause) st.pause = null;
      return st.lairNext ?? Infinity;
    };
    expect(next(10)).toBeLessThan(next(1));
  });
  test("a page snapshot carries heat and the first-day means, bounded, and danger is settled again from them", () => {
    const { state: st, grid } = world(5) as any;
    L.settleDanger(st);
    const sent = JSON.parse(JSON.stringify(st));
    sent.province.heat = 99;
    sent.province.danger = 1; // never taken as sent
    const merged = L.mergeSnapshot(st, sent, grid);
    expect(merged.province.heat).toBe(H.max);
    expect(merged.province.danger).toBe(5 + H.max);
    expect(merged.province.danger0).toBe(5);
  });
  test("the world record keeps the danger the party leaves a province with", () => {
    const wd = L.makeWorld("moves", { provinces: 12 }, "en");
    const d = L.drawSpecOf(wd, wd.start, null)!;
    const made = () => L.newWorld({ seed: "moves", province: d.province, races: d.races, seat: d.seat, capital: d.capital, danger: d.danger });
    const { state: st, grid } = made() as any;
    st.province.id = wd.start;
    st.province.exits = L.provinceExits(wd, wd.start, grid, st.places);
    for (let i = 0; i < 10; i++) L.stirDanger(st, "burn");
    const now = st.province.danger;
    expect(now).toBeGreaterThan(d.danger!);
    const ex = st.province.exits[0];
    st.party.at = [ex.x, ex.y];
    const r: any = L.crossInto(st, grid, wd, ex.to, () => null);
    expect(r.error).toBeUndefined();
    expect(L.provinceOf(wd, wd.start)!.danger).toBe(now);
    expect(r.out.part.province.danger).toBe(now);
  });
  test("a lord's guard sweeps a lair near a seat, and danger falls", () => {
    const { state: st } = world(5) as any;
    const seat = st.places.find((p: any) => p.kind === "castle" || p.kind === "fortress");
    expect(seat).toBeTruthy();
    st.lairs.push({ id: "lz", x: seat.x + 1, y: seat.y, ri: 0, foe: st.lairs[0].foe, found: true, cd: 0 });
    const keep = L.RULES.provDanger.sweep.chance;
    L.RULES.provDanger.sweep.chance = 10; // every dawn
    try {
      const events: any[] = [];
      const before = st.lairs.length;
      L.sweepDay(st, events);
      expect(st.lairs.length).toBe(before - 1);
      expect(st.province.heat).toBeCloseTo(H.swept, 5);
    } finally {
      L.RULES.provDanger.sweep.chance = keep;
    }
  });
});
