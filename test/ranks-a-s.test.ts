// Ranks A and S: the ladder past B, every table a rank indexes, the board's dungeons for a party above B, and
// the rank line of a talk.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";
import * as V from "../plugins/voice/plugin.js";

setDefaultTimeout(120_000);
const R: any = L.RULES;

describe("ranks A and S", () => {
  test("the ladder runs F to S and every rank table has a row for each rank", () => {
    expect(R.ranks).toEqual(["F", "E", "D", "C", "B", "A", "S"]);
    const n = R.ranks.length;
    for (const table of [R.xpRankSteps, R.xpContractShare, R.items.rankQuality, R.mates.fee, R.mates.wage]) expect(table.length).toBe(n);
    for (const r of R.ranks) {
      expect(R.sheet.skillCaps[r]).toBeGreaterThan(0);
      expect(R.mates.slots[r]).toBeGreaterThan(0);
    }
    for (const row of R.items.rankQuality) expect(row.reduce((a: number, b: number) => a + b, 0)).toBe(100);
    // each rank costs more XP than the one below, and A and S keep the old pace's shape (about twice the rank below)
    const total = (r: string) => Array.from({ length: R.levelsPerRank }, (_, i) => L.xpToNext(r, i + 1)).reduce((a, b) => a + b, 0);
    for (let i = 1; i < n; i++) expect(total(R.ranks[i])).toBeGreaterThan(total(R.ranks[i - 1]));
    expect(total("A") / total("B")).toBeGreaterThan(1.8);
    expect(total("S") / total("A")).toBeGreaterThan(1.7);
  });

  test("XP carries the party past B to S, and S20 is the cap", () => {
    let xp = 0;
    for (const r of R.ranks) for (let l = 1; l <= R.levelsPerRank; l++) xp += L.xpToNext(r, l);
    expect(L.progressOf(xp)).toMatchObject({ rank: "S", level: 20 });
    expect(L.progressOf(xp * 2)).toMatchObject({ rank: "S", level: 20 });
    let b = 0;
    for (const r of ["F", "E", "D", "C", "B"]) for (let l = 1; l <= R.levelsPerRank; l++) b += L.xpToNext(r, l);
    expect(L.progressOf(b)).toMatchObject({ rank: "A", level: 1 });
  });

  test("companions of A and S have a fee and a wage, and their skills stop at 5", () => {
    for (const [rank, fee, wage] of [["A", 520, 190], ["S", 800, 290]] as const) {
      expect(L.mateFee({ fighter: { rank } })).toBe(fee);
      expect(L.mateWage({ fighter: { rank } })).toBe(wage);
      expect(L.skillCap(rank)).toBe(5);
    }
  });

  test("a party of A or S is still offered dungeon work, in the two highest dungeon ranks (B and C)", () => {
    for (const rank of ["A", "S"]) {
      let found: any = null;
      for (let i = 0; i < 200 && !found; i++) {
        const w: any = L.newWorld({ seed: `ranks-as-delve-${rank}-${i}` });
        const place = w.state.places.find((p: any) => p.kind === "dungeon");
        if (!place || !["C", "B"].includes(L.dungeonRank(w.state, w.grid, place))) continue;
        w.state.party.rank = rank;
        for (const p of w.state.places) p.found = true;
        w.state.guild.nextPostDay = 0; w.state.guild.quietReason = null;
        for (let day = 0; day < 40 && !found; day++) {
          w.state.clock.t = day * 1440; w.state.guild.board = []; L.refillBoard(w.state, w.grid);
          found = w.state.guild.board.find((x: any) => x.kind === "survey" || x.kind === "delve") || null;
        }
        if (found) {
          expect(["C", "B"]).toContain(found.rank);
          // the next refill keeps it: the board's reach for dungeons stops at B
          w.state.clock.t += 1440; L.refillBoard(w.state, w.grid);
          expect(w.state.guild.board.some((x: any) => x.id === found.id)).toBe(true);
        }
      }
      expect(found).not.toBeNull();
    }
  });

  test("a talk hears the party's rank and a standing word for it", () => {
    const { state } = L.newWorld({ seed: "ranks-as-talk" });
    for (const r of R.ranks) {
      state.party.rank = r;
      const line = V.rankFact(state);
      expect(line).toContain(`rank ${r}`);
      expect(line).toContain(V.RANK_STANDING[r]);
    }
    state.party.rank = "Z";
    expect(V.rankFact(state)).toBe("");
  });
});
