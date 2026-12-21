import { describe, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v));
function fixture(seed = "living") {
  const { state, grid } = L.newWorld({ seed });
  state.band.cooldown = 1e8;
  return { state, grid };
}
function run(st: any, grid: any, minutes: number, chunk = 1440) {
  let left = minutes;
  while (left > 0) { const out = L.advance(st, grid, Math.min(left, chunk)); left -= out.used; if (st.pause) L.resolve(st, grid, ["traveller", "quest", "site"].includes(st.pause.kind) ? "pass" : st.pause.kind === "raid" ? "hide" : "fight"); if (!out.used && !st.pause) break; }
}
describe("living costs", () => {
  test("a selected level starts at the next charge, once per week", () => {
    const { state: st, grid } = fixture();
    expect(L.setLiving(st, "comfortable").ok).toBe(true);
    expect(st.party.living).toMatchObject({ level: "modest", next: "comfortable", due: 10080 });
    st.party.purse = 100; st.ledger.opening = 100;
    run(st, grid, 10080);
    expect(st.party.living).toMatchObject({ level: "comfortable", next: "comfortable", due: 20160 });
    expect(st.ledger.out.living).toBe(45);
    const restored = L.mergeSnapshot(st, copy(st), grid);
    run(restored, grid, 1440);
    expect(restored.ledger.out.living).toBe(45);
  });
  test("an unaffordable request warns, falls back, and never blocks travel", () => {
    const { state: st, grid } = fixture("living-poor");
    st.party.purse = 2; st.ledger.opening = 2;
    run(st, grid, 5 * 1440);
    expect(st.log.filter((e: any) => e.k === "livingwarn")).toHaveLength(1);
    const saved = L.mergeSnapshot(st, copy(st), grid);
    run(saved, grid, 2 * 1440);
    expect(saved.party.living.level).toBe("rough");
    expect(saved.party.purse).toBe(2);
    expect(saved.ledger.out.living).toBe(0);
    expect(saved.log.some((e: any) => e.k === "livingdrop")).toBe(true);
    const village = saved.places.find((p: any) => p.kind === "village");
    expect(L.travelTo(saved, grid, village.x, village.y).ok).toBe(true);
  });
  test("fallback picks the highest affordable level and reports an actual drop once", () => {
    const { state: st, grid } = fixture("living-fallback");
    st.party.living.level = "comfortable"; st.party.living.next = "comfortable";
    st.party.purse = 20; st.ledger.opening = 20;
    st.clock.t = st.party.living.due - 5;
    L.advance(st, grid, 5);
    expect(st.party.living.level).toBe("modest");
    expect(st.party.purse).toBe(5);
    expect(st.log.filter((e: any) => e.k === "livingdrop")).toHaveLength(1);
    st.clock.t = st.party.living.due - 5;
    L.advance(st, grid, 5);
    expect(st.party.living.level).toBe("rough");
    expect(st.log.filter((e: any) => e.k === "livingdrop")).toHaveLength(2);
    st.clock.t = st.party.living.due - 5;
    L.advance(st, grid, 5);
    expect(st.log.filter((e: any) => e.k === "livingdrop")).toHaveLength(2);
  });
  test("a stay lowers the next weekly cost and is consumed once", () => {
    const { state: st, grid } = fixture("living-stay");
    const village = st.places.find((p: any) => p.kind === "village");
    st.stays = [{ id: "c99", place: village.id, until: st.clock.t + 7 * 1440, discount: true }];
    run(st, grid, 7 * 1440);
    expect(st.ledger.out.living).toBe(0);
    expect(st.stays.some((x: any) => x.discount)).toBe(false);
    run(st, grid, 7 * 1440);
    expect(st.ledger.out.living).toBe(L.RULES.livingPrices.modest);
  });
  test("a broke party uses a stay discount once, then drops to rough", () => {
    const { state: st, grid } = fixture("living-stay-poor");
    const village = st.places.find((p: any) => p.kind === "village");
    st.stays = [{ id: "c99", place: village.id, until: 0, discount: true }];
    st.party.purse = 0; st.ledger.opening = 0;
    run(st, grid, 7 * 1440);
    expect(st.ledger.out.living).toBe(0);
    expect(st.party.living.level).toBe("modest");
    expect(st.stays.some((x: any) => x.discount)).toBe(false);
    run(st, grid, 7 * 1440);
    expect(st.party.living.level).toBe("rough");
  });
  test("camp healing changes with living level, including old rest units", () => {
    const { state, grid } = fixture("living-heal");
    const rough = copy(state), comfortable = copy(state);
    rough.party.living.level = "rough"; comfortable.party.living.level = "comfortable";
    rough.party.hp = comfortable.party.hp = 1;
    L.campParty(rough, 4); L.campParty(comfortable, 4);
    run(rough, grid, 240); run(comfortable, grid, 240);
    expect(comfortable.party.hp).toBeGreaterThan(rough.party.hp);
    const old = copy(state); old.party.hp = 1; old.party.rest = { kind: "camp", started: 0, until: 240, units: 8 };
    const restored = L.mergeSnapshot(state, old, grid);
    run(restored, grid, 60);
    expect(restored.party.hp).toBe(1);
    expect(restored.party.rest.units).toBe(28); // old 8/16 plus 6/16 equals 28/32
  });
  test("downed time jump crosses a due date without paying twice", () => {
    const { state: st, grid } = fixture("living-jump");
    st.clock.t = st.party.living.due - 1440;
    st.party.hp = 1; st.pause = { kind: "beasts", strength: 12, terrain: ".", t: st.clock.t };
    const due = st.party.living.due;
    expect(L.resolveBattle(st, grid, { band: "miss", hero: 0 }).result.fight.downed).toBe(true);
    expect(st.party.living.due).toBe(due + 7 * 1440);
    const spent = st.ledger.out.living;
    const saved = L.mergeSnapshot(st, copy(st), grid);
    run(saved, grid, 1440);
    expect(saved.ledger.out.living).toBe(spent);
  });
  test("chunking and old-save defaults preserve the schedule", () => {
    const { state, grid } = fixture("living-chunks");
    const old = copy(state); delete old.party.living;
    expect(L.mergeSnapshot(state, old, grid).party.living.level).toBe("modest");
    const a = copy(state), b = copy(state);
    run(a, grid, 15 * 1440); run(b, grid, 15 * 1440, 5);
    expect(a).toEqual(b);
    expect(L.setLiving(a, "invalid").ok).toBe(false);
  });
});
