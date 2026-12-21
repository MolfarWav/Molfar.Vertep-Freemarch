// A province the party left lives the days it missed when the party comes back: the world steps
// of the clock without the party, at most RULES.away.capDays world days, the party's own news stamped at the return.
import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const DAY = 1440;
const world = L.makeWorld("away", { provinces: 12 }, "en");
const spec = L.drawSpecOf(world, world.start, null)!;
/** The start province drawn as a new world: its state and grid. */
function fresh() {
  const w = L.newWorld({ seed: "away", province: spec.province, races: spec.races, seat: spec.seat, capital: spec.capital, danger: spec.danger });
  w.state.province.exits = L.provinceExits(world, world.start, w.grid, w.state.places);
  return w;
}
const clone = (x: any) => JSON.parse(JSON.stringify(x));

describe("where a return's catch-up starts", () => {
  test("the time the province was left, whole substeps", () => {
    expect(L.awayFrom(1000, 5000)).toBe(1000);
    expect(L.awayFrom(1003, 5000)).toBe(1005);
  });
  test("at most capDays before now", () => {
    const now = 100 * DAY;
    expect(L.awayFrom(0, now)).toBe(now - L.RULES.away.capDays * DAY);
    expect(L.RULES.away.capDays).toBe(30);
  });
  test("no time passed, a clock that went back or a missing time gives nothing", () => {
    expect(L.awayFrom(5000, 5000)).toBe(5000);
    expect(L.awayFrom(6000, 5000)).toBe(5000);
    expect(L.awayFrom(NaN, 5000)).toBe(5000);
  });
});

describe("a province lives its missed days", () => {
  test("nothing moves when no time passed", () => {
    const { state, grid } = fresh();
    const before = clone(state);
    expect(L.liveAway(state, grid, state.clock.t)).toEqual({ days: 0, from: state.clock.t, events: [] });
    expect(state).toEqual(before);
  });

  test("ten days: the economy, the DM and the dawns catch up, the clock ends where it was, the party is untouched", () => {
    const { state, grid } = fresh();
    L.advance(state, grid, 60); // the economy, lairs and sites exist as in play
    const left = state.clock.t;
    const now = left + 10 * DAY;
    state.clock.t = now; // the world's clock went on while the party was elsewhere
    const party = clone(state.party);
    const day0 = state.econ.day;
    const fronts0 = clone(state.dm.fronts);
    const r = L.liveAway(state, grid, left);
    expect(r.days).toBe(10);
    expect(r.from).toBe(left);
    expect(state.clock.t).toBe(now);
    expect(state.econ.day).toBe(Math.floor(now / DAY));
    expect(state.econ.day).toBeGreaterThan(day0);
    // the DM's fronts rolled their clocks (a front may also have ended and another begun)
    expect(JSON.stringify(state.dm.fronts)).not.toBe(JSON.stringify(fronts0));
    // the board was filled again at a dawn, and nothing on it is past its time
    expect(state.guild.board.every((c: any) => c.done || c.due > now)).toBe(true);
    // nobody met the party, and its own body and purse did not live those days
    expect(state.pause).toBeFalsy();
    expect(state.party).toEqual(party);
  });

  test("the same days give the same province", () => {
    const a = fresh();
    const b = fresh();
    for (const w of [a, b]) {
      L.advance(w.state, w.grid, 60);
      w.state.clock.t += 6 * DAY;
    }
    const left = a.state.clock.t - 6 * DAY;
    L.liveAway(a.state, a.grid, left);
    L.liveAway(b.state, b.grid, left);
    expect(a.state).toEqual(b.state);
  });

  test("a long absence lives only its last capDays", () => {
    const { state, grid } = fresh();
    L.advance(state, grid, 60);
    const left = state.clock.t;
    const now = left + 90 * DAY;
    state.clock.t = now;
    const r = L.liveAway(state, grid, left);
    expect(r.days).toBe(L.RULES.away.capDays);
    expect(r.from).toBe(now - L.RULES.away.capDays * DAY);
    expect(state.clock.t).toBe(now);
    expect(state.econ.day).toBe(Math.floor(now / DAY));
  });

  test("danger fades and settles in the days away", () => {
    const { state, grid } = fresh();
    L.advance(state, grid, 60);
    if (L.dangerOf(state) == null) return; // a province with no danger is untouched by it
    state.province.heat = 2.5;
    const left = state.clock.t;
    state.clock.t = left + 20 * DAY;
    L.liveAway(state, grid, left);
    expect(Number(state.province.heat || 0)).toBeLessThan(2.5); // faded, though raids in those days add some back
    expect(L.dangerOf(state)).toBeGreaterThanOrEqual(1);
    expect(L.dangerOf(state)).toBeLessThanOrEqual(10);
  });

  test("the party's own news reaches its log at the return, the province's news does not", () => {
    const { state, grid } = fresh();
    L.advance(state, grid, 60);
    // a taken contract that runs out while the party is away
    const c = state.guild.board.find((x: any) => !x.taken);
    expect(c).toBeTruthy();
    c.taken = true;
    const left = state.clock.t;
    c.due = left + 2 * DAY;
    const now = left + 12 * DAY;
    state.clock.t = now;
    const log0 = state.log.length;
    const r = L.liveAway(state, grid, left);
    const added = state.log.slice(log0);
    expect(added.some((e: any) => e.k === "expired" && e.a === c.id)).toBe(true);
    expect(added.every((e: any) => L.RULES.away.told.includes(e.k) && e.t === now)).toBe(true);
    expect(state.guild.board.some((x: any) => x.id === c.id)).toBe(false);
    // the returned events hold the province's news too (raids, a lair swept), for whoever wants them
    expect(r.events.find((e: any) => e.k === "expired")!.t).toBe(now);
  });

  test("raiding parties and prowlers never pause the world for a party that was away", () => {
    const { state, grid } = fresh();
    L.advance(state, grid, 60);
    // put the party in the open next to a prowler: in play it would be met at once
    const w = (state.prowlers || [])[0];
    if (w) state.party.at = w.at.slice();
    const left = state.clock.t;
    state.clock.t = left + 5 * DAY;
    L.liveAway(state, grid, left);
    expect(state.pause).toBeFalsy();
  });
});

describe("crossing back", () => {
  test("a kept province lives the days the party spent in the neighbour; a province drawn now does not", () => {
    const { state: st, grid } = fresh();
    L.advance(st, grid, 60);
    const ex = st.province.exits[0];
    st.party.at = [ex.x, ex.y];
    const store: any = {};
    const r: any = L.crossInto(st, grid, world, ex.to, (pid: string) => store[pid] || null);
    expect(r.error).toBeUndefined();
    expect(r.lived).toBe(0);
    store[r.from] = { grid: r.outGrid, part: r.out.part, party: r.out.party, t: r.out.t };
    const leftDay = r.out.part.econ.day;
    // eight days in the neighbour
    st.clock.t += 8 * DAY;
    const back = st.province.exits.find((e: any) => e.to === world.start);
    st.party.at = [back.x, back.y];
    const purse = st.party.purse;
    const r2: any = L.crossInto(st, r.grid, world, world.start, (pid: string) => store[pid] || null);
    expect(r2.error).toBeUndefined();
    expect(r2.lived).toBe(8);
    expect(st.province.id).toBe(world.start);
    expect(st.econ.day).toBe(Math.floor(st.clock.t / DAY));
    expect(st.econ.day).toBeGreaterThan(leftDay);
    expect(st.party.purse).toBe(purse);
    expect(st.party.at).toEqual([st.province.exits.find((e: any) => e.to === ex.to).x, st.province.exits.find((e: any) => e.to === ex.to).y]);
    expect(st.pause).toBeFalsy();
    // the world record reads the danger the province has now
    if (L.dangerOf(st) != null) expect(L.provinceOf(world, world.start)!.danger).toBe(L.dangerOf(st));
  });
  test("a kept file without its time does not live (a file from before phase 5a)", () => {
    const { state: st, grid } = fresh();
    L.advance(st, grid, 60);
    const ex = st.province.exits[0];
    st.party.at = [ex.x, ex.y];
    const store: any = {};
    const r: any = L.crossInto(st, grid, world, ex.to, (pid: string) => store[pid] || null);
    store[r.from] = { grid: r.outGrid, part: r.out.part, party: r.out.party };
    st.clock.t += 8 * DAY;
    const back = st.province.exits.find((e: any) => e.to === world.start);
    st.party.at = [back.x, back.y];
    const r2: any = L.crossInto(st, r.grid, world, world.start, (pid: string) => store[pid] || null);
    expect(r2.lived).toBe(0);
    expect(st.econ.day).toBe(r.out.part.econ.day);
  });
});
