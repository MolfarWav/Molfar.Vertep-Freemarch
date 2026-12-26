// The card of the first steps (src/game/first-steps.ts): what is done is read from the world.
import { beforeEach, expect, test } from "bun:test";
import * as L from "../plugins/land/plugin.js";

const store = new Map<string, string>();
(globalThis as any).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
const F = await import("../src/game/first-steps");

const world = (): any => (L.newWorld({ seed: "first", lang: "en" }) as any).state;
beforeEach(() => F.forgetFirstSteps("w1"));

test("a new world starts at the first step; the visit, a talk and a job move it on", () => {
  const st = world();
  expect(F.firstSteps(st, "w1")).toBe(0);
  F.firstTownSeen("w1");
  expect(F.firstSteps(st, "w1")).toBe(1);
  st.people[0].seen = { n: 1, first: 0 };
  expect(F.firstSteps(st, "w1")).toBe(2);
  st.guild.board.push({ id: "x", taken: true });
  expect(F.firstSteps(st, "w1")).toBeNull();
});
test("a talk counts for the visit before it", () => {
  const st = world();
  st.people[0].seen = { n: 1, first: 0 };
  expect(F.firstSteps(st, "w1")).toBe(2);
});
test("a closed card stays closed, and only in its own world", () => {
  const st = world();
  F.closeFirstSteps("w1");
  expect(F.firstSteps(st, "w1")).toBeNull();
  expect(F.firstSteps(st, "w2")).toBe(0);
  F.forgetFirstSteps("w1"); // a new world under the same id
  expect(F.firstSteps(st, "w1")).toBe(0);
});
test("a world that is a week old, or whose hero fell, shows none", () => {
  const st = world();
  st.clock.t += 8 * 1440;
  expect(F.firstSteps(st, "w1")).toBeNull();
  const fallen = world();
  fallen.dead = { t: 0 };
  expect(F.firstSteps(fallen, "w1")).toBeNull();
});
