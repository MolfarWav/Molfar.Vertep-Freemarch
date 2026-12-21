import { expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

test("one road robber pays a fraction of the full group on the field", () => {
    const results = [1, 8].map((count) => {
      const { state, grid } = L.newWorld({ seed: "road-rewards" });
      const st: any = state;
      st.pause = { kind: "robbers", t: st.clock.t, strength: 4, count, terrain: "." };
      const xp = st.party.xp;
      const out = L.resolveBattle(st, grid, { band: "full", hero: 1 });
      return { loot: out.result.fight.loot, xp: st.party.xp - xp };
    });
    expect(results[0].loot).toBeLessThan(results[1].loot);
    expect(results[0].xp).toBeLessThan(results[1].xp);
});

test("a quick victory over one road robber uses the same fraction", () => {
  const { state, grid } = L.newWorld({ seed: "road-rewards" });
  const st: any = state;
  st.pause = { kind: "robbers", t: st.clock.t, strength: 4, count: 1, terrain: "." };
  const xp = st.party.xp;
  const out = L.resolve(st, grid, "fight");
  expect(["yesbut", "full"]).toContain(out.result.fight.band);
  expect(out.result.fight.loot).toBeLessThanOrEqual(3);
  expect(st.party.xp - xp).toBe(Math.round(L.RULES.xpFight / 8));
});
