import { describe, expect, test } from "bun:test";
import * as L from "../src/shared/land.js";

const world = () => {
  const w: any = L.newWorld({ seed: "roads" });
  return { grid: w.grid, st: w.state };
};
/** Run `days`, letting every pause go by. */
const live = (st: any, grid: any, days: number) => {
  const end = st.clock.t + days * 1440;
  while (st.clock.t < end) {
    const out = L.advance(st, grid, Math.min(720, end - st.clock.t));
    if (out.pause) st.pause = null;
    else if (!out.used) break;
  }
};

describe("the life of the roads", () => {
  test("travellers follow from the world and the clock: the same minute, the same people, nothing changed", () => {
    const { grid, st } = world();
    st.clock.t = 300;
    const before = JSON.stringify(st);
    const a = L.travellers(st, grid), b = L.travellers(st, grid);
    expect(a.length).toBeGreaterThan(4);
    expect(b).toEqual(a);
    expect(JSON.stringify(st)).toBe(before);
    for (const m of a) expect(L.passable(grid, Math.round(m.at[0]), Math.round(m.at[1])) || m.moving).toBe(true);
    st.clock.t = 330;
    expect(L.travellers(st, grid)).not.toEqual(a);
  });
  test("a walker is placed between two cells, so the page can show it moving smoothly (not a whole cell at a time)", () => {
    const { grid, st } = world();
    const frac = (m: any) => Math.abs(m.at[0] - Math.round(m.at[0])) > 0.01 || Math.abs(m.at[1] - Math.round(m.at[1])) > 0.01;
    let between = 0, samples = 0;
    for (let t = 300; t < 900; t += 5) {
      st.clock.t = t;
      for (const m of L.travellers(st, grid)) if (m.moving) { samples++; if (frac(m)) between++; }
    }
    expect(samples).toBeGreaterThan(100);
    // a cell takes many five-minute steps, so most steps of a walker end between two cells
    expect(between / samples).toBeGreaterThan(0.5);
  });
  test("caravans do not set out for a village that was just raided", () => {
    const { grid, st } = world();
    st.clock.t = 300;
    const village = st.places.find((p: any) => p.kind === "village");
    const going = () => L.travellers(st, grid).filter((m: any) => m.kind === "caravan" && m.to === village.id).length;
    village.trouble = 1e7;
    for (let t = 0; t < 6000; t += 60) {
      st.clock.t = t;
      expect(going()).toBe(0);
    }
  });
  test("a lord's mustered men are on the map, and go home when the front ends", () => {
    const { grid, st } = world();
    const lord = st.people.find((p: any) => p.role === "lord");
    const camp = st.places.find((p: any) => p.kind === "camp");
    st.clock.t = 3000;
    const front = { id: "f1", owner: lord.id, goal: "hunt", target: "band", place: lord.place, size: 8, clock: 4, since: 0, half: true, mustered: 2900, status: "active" };
    st.dm = { v: 1, seq: 1, fronts: [front], done: [], facts: [], rest: {} };
    const out = L.travellers(st, grid).find((m: any) => m.kind === "warband");
    expect(out).toMatchObject({ lord: lord.id, to: camp.id, phase: "out" });
    st.dm.fronts = [];
    st.dm.done = [{ ...front, status: "done", end: 3000 }];
    st.clock.t = 3030;
    expect(L.travellers(st, grid).find((m: any) => m.kind === "warband")).toMatchObject({ phase: "home", to: lord.place });
    st.clock.t = 3000 + 20 * 1440;
    expect(L.travellers(st, grid).some((m: any) => m.kind === "warband")).toBe(false);
  });
  test("prowlers turn up by day, meet the party, and a beaten one is gone", () => {
    const { grid, st } = world();
    live(st, grid, 3);
    expect(st.prowlers.length).toBeGreaterThan(0);
    expect(st.prowlers.length).toBeLessThanOrEqual(L.RULES.prowlers.max);
    const w = st.prowlers[0];
    st.pause = null;
    st.party.at = w.at.slice();
    st.party.rest = null;
    w.cd = 0;
    L.prowlersStep(st, grid, []);
    expect(st.pause).toMatchObject({ prowler: expect.any(String), count: expect.any(Number) });
    const met = st.pause.prowler;
    const done: any = L.resolveBattle(st, grid, { band: "full", hero: st.party.hp, allies: {}, drunk: [] });
    expect(done.ok).toBe(true);
    expect(st.prowlers.some((x: any) => x.id === met)).toBe(false);
  });
  test("a page's snapshot keeps the prowlers and drops what is not one", () => {
    const { grid, st } = world();
    live(st, grid, 3);
    const raw = JSON.parse(JSON.stringify(st));
    raw.prowlers.push({ id: "bad", foe: { kind: "dragon" }, at: [1, 1] });
    const merged: any = L.mergeSnapshot(st, raw, grid);
    expect(merged.prowlers.map((x: any) => x.id)).toEqual(st.prowlers.map((x: any) => x.id));
  });
});
