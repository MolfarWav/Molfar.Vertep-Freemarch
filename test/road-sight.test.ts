// Only who the party sees is on its map (sight, with mountains and thick forest in the way), and anyone
// walking a road can be spoken to from next to them; a caravan's merchant trades while the party stays where the talk began.
import { describe, expect, test } from "bun:test";
import * as L from "../src/shared/land.js";

const world = (seed = "roads") => {
  const w: any = L.newWorld({ seed });
  return { grid: w.grid, st: w.state };
};
// a plain square grid with a few cells set: `cells` maps "x,y" to a terrain letter
const flat = (n: number, cells: Record<string, string> = {}) => ({
  w: n,
  h: n,
  rows: Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => cells[`${x},${y}`] || ".").join("")),
});

describe("line of sight on the map", () => {
  test("within sight on open ground, out of it beyond", () => {
    const { st } = world();
    const R = L.sightOf(st);
    const g = flat(40);
    st.party.at = [10, 10];
    expect(L.inSight(st, g, [10 + R, 10])).toBe(true);
    expect(L.inSight(st, g, [10 + R + 1, 10])).toBe(false);
    // the round the fog is lifted in: a far corner of the square is out
    expect(L.inSight(st, g, [10 + R, 10 + R])).toBe(false);
  });
  test("a mountain between hides; a peak under the party's feet sees over it", () => {
    const { st } = world();
    st.party.at = [10, 10];
    const g = flat(40, { "11,10": "m" });
    expect(L.inSight(st, g, [13, 10])).toBe(false);
    expect(L.inSight(st, g, [13, 12])).toBe(true); // a line that passes beside it
    expect(L.inSight(st, flat(40, { "11,10": "m", "10,10": "^" }), [13, 10])).toBe(true);
  });
  test("two forest cells between hide, one does not; from hills the party looks over the trees", () => {
    const { st } = world();
    st.party.at = [10, 10];
    expect(L.inSight(st, flat(40, { "11,10": "f" }), [13, 10])).toBe(true);
    const wood = { "11,10": "f", "12,10": "f" };
    expect(L.inSight(st, flat(40, wood), [13, 10])).toBe(false);
    expect(L.inSight(st, flat(40, { ...wood, "10,10": "h" }), [13, 10])).toBe(true);
    // somebody standing in the wood itself is seen from its edge
    expect(L.inSight(st, flat(40, wood), [12, 10])).toBe(true);
  });
  test("travellers, prowlers and raids out of sight are not shown, even on explored land", () => {
    const { st, grid } = world();
    st.clock.t = 300;
    const m = L.travellers(st, grid)[0];
    st.seen = st.seen.map((row: string) => "1".repeat(row.length)); // the whole map explored
    const at = [Math.round(m.at[0]), Math.round(m.at[1])];
    st.party.at = [at[0] < grid.w / 2 ? grid.w - 2 : 1, at[1] < grid.h / 2 ? grid.h - 2 : 1];
    expect(L.travellerSeen(st, m, grid)).toBe(false);
    expect(L.prowlerVisible(st, { at }, grid)).toBe(false);
    expect(L.raidVisible(st, { at }, grid)).toBe(false);
    st.party.at = at;
    expect(L.travellerSeen(st, m, grid)).toBe(true);
  });
});

// A traveller on the road and the party standing on its cell.
function nextTo(kind?: string) {
  for (let i = 0; i < 20; i++) {
    const { st, grid } = world(`talk-${i}`);
    for (let t = 60; t < 1440 * 3; t += 30) {
      st.clock.t = t;
      const m = L.travellers(st, grid).find((x: any) => (!kind || x.kind === kind) && x.moving);
      if (!m) continue;
      st.party.at = [Math.round(m.at[0]), Math.round(m.at[1])];
      st.pause = null;
      return { st, grid, m };
    }
  }
  throw new Error("no traveller");
}

describe("talking on the road", () => {
  test("anyone walking a road can be spoken to from next to them, and is the same person the next time", () => {
    for (const kind of ["caravan", "villagers", "pilgrim", "patrol"]) {
      const { st, grid, m } = nextTo(kind);
      expect(L.roadBlock(st, grid, m)).toBeNull();
      const r: any = L.meetTraveller(st, grid, m.id);
      expect(r.ok).toBe(true);
      const p: any = L.personById(st, r.id);
      expect(p.role).toBe("townsfolk");
      expect(p.place).toBeNull();
      expect(p.folk.road.id).toBe(m.id);
      expect(L.SETTLED).toContain(L.placeById(st, p.folk.home).kind);
      const again: any = L.meetTraveller(st, grid, m.id);
      expect(again.id).toBe(r.id);
      expect(st.folk.filter((x: any) => x.id === r.id).length).toBe(1);
    }
  });
  test("too far, out of sight, a pause or an unknown id: no talk", () => {
    const { st, grid, m } = nextTo();
    const at = st.party.at;
    st.party.at = [at[0] + 3 < grid.w ? at[0] + 3 : at[0] - 3, at[1]];
    const far: any = L.meetTraveller(st, grid, m.id);
    expect(far.ok).toBe(false);
    expect(["far", "unseen"]).toContain(far.error);
    st.party.at = at;
    st.pause = { kind: "beasts", t: st.clock.t };
    expect(L.meetTraveller(st, grid, m.id).error).toBe("busy");
    st.pause = null;
    expect(L.meetTraveller(st, grid, "nobody").error).toBe("no_one");
    expect(L.meetTraveller(st, grid, "../x").error).toBe("no_one");
  });
  test("a caravan's merchant trades while the party stays where the talk began", () => {
    const { st, grid, m } = nextTo("caravan");
    const r: any = L.meetTraveller(st, grid, m.id);
    const p: any = L.personById(st, r.id);
    expect(L.hasShop(p)).toBe(true);
    expect(L.shopBlock(st, r.id) === null || L.shopBlock(st, r.id) === "cold").toBe(true);
    st.party.at = [st.party.at[0] + 1, st.party.at[1]];
    expect(L.shopBlock(st, r.id)).toBe("not_here");
    st.party.at = [st.party.at[0] - 1, st.party.at[1]];
    st.clock.t += L.RULES.traffic.trade + 1;
    expect(L.shopBlock(st, r.id)).toBe("not_here");
  });
  test("a page's snapshot keeps where a road talk began", () => {
    const { st, grid, m } = nextTo();
    const r: any = L.meetTraveller(st, grid, m.id);
    const raw = JSON.parse(JSON.stringify(st));
    const merged: any = L.mergeSnapshot(st, raw, grid);
    const p = merged.folk.find((x: any) => x.id === r.id);
    expect(p.folk.road).toEqual({ id: m.id, at: st.party.at, t: st.clock.t });
    expect(p.place).toBeNull();
  });
});
