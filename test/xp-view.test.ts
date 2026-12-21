// The numbers the HUD and the board show of experience match the plugin's ladder.
import { describe, expect, test } from "bun:test";
import * as L from "../src/shared/land.js";
import { xpView } from "../src/lib/xp";

describe("xpView", () => {
  test("a new party is rank F level 1 with an empty bar", () => {
    expect(xpView(0)).toEqual({ rank: "F", level: 1, into: 0, need: L.xpToNext("F", 1), max: false, pct: 0 });
  });
  test("the bar is the share of the current level", () => {
    const need = L.xpToNext("F", 1);
    const v = xpView(need + Math.floor(L.xpToNext("F", 2) / 2));
    expect(v.level).toBe(2);
    expect(v.pct).toBe(50);
  });
  test("the first level of E comes after all twenty levels of F", () => {
    let xp = 0;
    for (let l = 1; l <= L.RULES.levelsPerRank; l++) xp += L.xpToNext("F", l);
    expect(xpView(xp - 1).rank).toBe("F");
    expect(xpView(xp)).toMatchObject({ rank: "E", level: 1, into: 0 });
  });
  test("the top level shows a full bar", () => {
    expect(xpView(1e9)).toMatchObject({ rank: "S", level: 20, max: true, pct: 100 });
  });
});
